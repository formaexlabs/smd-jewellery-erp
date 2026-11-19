"""Isolated v2 Jangad SQLite pilot, never connected to legacy SMD storage.

Explicit create-new file; tenant-scoped, audited, transactional issue/receipt.
Operator IDs here are locally seeded identities, NOT authenticated login proofs.
Do not route untrusted HTTP requests to this class before an authentication layer.
"""
from __future__ import annotations

from dataclasses import dataclass
from contextlib import contextmanager, closing
from decimal import Decimal, InvalidOperation
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sqlite3
from typing import Callable, Iterable

from v2.catalogue.schema import CATALOGUE_SCHEMA


class StockConflict(ValueError):
    """Rejected request, stale review, or unbalanced stock custody."""


_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_./-]{0,63}$")
_MARKER = "SMD_V2_ISOLATED_JANGAD_PILOT_V1"


def _id(value: str) -> str:
    if not isinstance(value, str) or not _ID.fullmatch(value):
        raise StockConflict("Identifiers must be 1-64 simple characters")
    return value.upper()


def _required(value: str, name: str) -> str:
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > 256:
        raise StockConflict(f"{name} must be present and at most 256 characters")
    return value.strip()


def _tags(tags: Iterable[str]) -> tuple[str, ...]:
    if isinstance(tags, (str, bytes)):
        raise StockConflict("A list of tags is required")
    values = tuple(_id(t) for t in tags)
    if not values or len(values) > 250 or len(values) != len(set(values)):
        raise StockConflict("Select 1-250 distinct physical tags")
    return values


def _hash(data: object) -> str:
    return sha256(json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


_SCHEMA = """
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE tenants (tenant_id TEXT PRIMARY KEY);
CREATE TABLE operators (
    tenant_id TEXT NOT NULL REFERENCES tenants(tenant_id), actor_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('OWNER','STOCK_MANAGER','VIEWER')),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
    PRIMARY KEY(tenant_id,actor_id));
CREATE TABLE stock (
    tenant_id TEXT NOT NULL REFERENCES tenants(tenant_id),
    tag TEXT NOT NULL, owner_id TEXT NOT NULL, initial_holder_id TEXT NOT NULL,
    holder_id TEXT NOT NULL, recorded_cost_paise INTEGER NOT NULL
      CHECK(recorded_cost_paise>=0),
    fine_gold_g TEXT, diamond_ct TEXT,
    PRIMARY KEY(tenant_id,tag));
CREATE TABLE vouchers (
    tenant_id TEXT NOT NULL REFERENCES tenants(tenant_id), voucher_id TEXT NOT NULL,
    party_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('DRAFT','ISSUED','PARTIAL','CLOSED')),
    version INTEGER NOT NULL DEFAULT 0, source_ref TEXT,
    PRIMARY KEY(tenant_id,voucher_id));
CREATE TABLE voucher_tags (
    tenant_id TEXT NOT NULL, voucher_id TEXT NOT NULL, tag TEXT NOT NULL,
    line_no INTEGER NOT NULL, issued INTEGER NOT NULL DEFAULT 0 CHECK(issued IN (0,1)),
    returned INTEGER NOT NULL DEFAULT 0 CHECK(returned IN (0,1)),
    PRIMARY KEY(tenant_id,voucher_id,tag),
    UNIQUE(tenant_id,voucher_id,line_no),
    FOREIGN KEY(tenant_id,voucher_id) REFERENCES vouchers(tenant_id,voucher_id),
    FOREIGN KEY(tenant_id,tag) REFERENCES stock(tenant_id,tag));
CREATE UNIQUE INDEX only_one_outstanding_jangad
 ON voucher_tags(tenant_id,tag) WHERE issued=1 AND returned=0;
CREATE TABLE custody_events (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL, event_id TEXT NOT NULL, voucher_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('ISSUE','RETURN')),
    tag TEXT NOT NULL, owner_id TEXT NOT NULL,
    from_holder TEXT NOT NULL, to_holder TEXT NOT NULL,
    actor_id TEXT NOT NULL, source_ref TEXT NOT NULL,
    commercial_charge_paise INTEGER NOT NULL DEFAULT 0 CHECK(commercial_charge_paise=0),
    UNIQUE(tenant_id,event_id),
    FOREIGN KEY(tenant_id,voucher_id) REFERENCES vouchers(tenant_id,voucher_id));
CREATE TABLE commands (
    tenant_id TEXT NOT NULL, request_id TEXT NOT NULL, operation TEXT NOT NULL,
    fingerprint TEXT NOT NULL, result_json TEXT NOT NULL,
    PRIMARY KEY(tenant_id,request_id));
CREATE TRIGGER stock_owner_cost_locked BEFORE UPDATE OF owner_id,recorded_cost_paise,
 fine_gold_g,diamond_ct,initial_holder_id ON stock
 BEGIN SELECT RAISE(ABORT,'Custody command cannot modify stock value or legal owner'); END;
CREATE TRIGGER custody_event_locked_update BEFORE UPDATE ON custody_events
 BEGIN SELECT RAISE(ABORT,'Custody evidence events are append only'); END;
CREATE TRIGGER custody_event_locked_delete BEFORE DELETE ON custody_events
 BEGIN SELECT RAISE(ABORT,'Custody evidence events are append only'); END;
"""


@dataclass(frozen=True)
class PilotArticle:
    tag: str
    owner_id: str
    recorded_cost_paise: int
    fine_gold_g: str | None = None
    diamond_ct: str | None = None

    def __post_init__(self):
        for field in ("fine_gold_g", "diamond_ct"):
            raw = getattr(self, field)
            if raw is None:
                continue
            if not isinstance(raw, str):
                raise StockConflict(f"{field} must be explicit decimal text")
            try:
                value = Decimal(raw)
            except (InvalidOperation, ValueError):
                raise StockConflict(f"{field} must be a decimal value") from None
            if (not value.is_finite() or value < 0
                    or value != value.quantize(Decimal("0.0001"))):
                raise StockConflict(f"{field} must be non-negative with at most four decimals")


class JangadPilotStore:
    """SQLite transactional proof, NOT a public API or an authenticated ERP."""

    def __init__(self, path: str | Path):
        self.path = Path(path).expanduser().resolve()
        if not self.path.is_file():
            raise StockConflict("Open an explicitly created isolated pilot database")
        with self._connection() as db:
            try:
                marker = db.execute("SELECT value FROM meta WHERE key='marker'").fetchone()
            except sqlite3.DatabaseError:
                marker = None
            if not marker or marker[0] != _MARKER:
                raise StockConflict("Refusing to open non-pilot or unrecognized database")

    @classmethod
    def create_new(cls, path: str | Path) -> JangadPilotStore:
        dest = Path(path).expanduser().resolve()
        if not dest.parent.is_dir():
            raise StockConflict("Pilot parent directory must already exist")
        # O_EXCL prevents accidental overwrite of real stock, including unknown files.
        fd = os.open(dest, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        os.close(fd)
        try:
            with closing(sqlite3.connect(str(dest))) as db:
                db.execute("PRAGMA foreign_keys=ON")
                db.executescript(_SCHEMA)
                db.executescript(CATALOGUE_SCHEMA)
                db.execute("INSERT INTO meta(key,value) VALUES('marker',?)", (_MARKER,))
                db.commit()
            return cls(dest)
        except Exception:
            dest.unlink(missing_ok=True)
            raise

    @contextmanager
    def _connection(self):
        db = sqlite3.connect(str(self.path), timeout=8, isolation_level=None)
        try:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("PRAGMA busy_timeout=8000")
            db.execute("PRAGMA synchronous=FULL")
            yield db
        finally:
            db.close()

    def backup_verified_new(self, destination: str | Path, tenant_id: str, actor_id: str) -> dict:
        """SQLite snapshot to a brand-new file; never overwrite another database.

        This demo backup is NOT encrypted. Protect it with encrypted disk storage.
        """
        tenant, actor = _id(tenant_id), _id(actor_id)
        with self._connection() as src:
            self._actor(src, tenant, actor)
            operator = src.execute(
                "SELECT role FROM operators WHERE tenant_id=? AND actor_id=?",
                (tenant, actor),
            ).fetchone()
            # The SQLite backup API copies the WHOLE database, not one tenant.
            # Until tenant-scoped backup/restore exists, fail closed on shared DBs.
            total_tenants = src.execute("SELECT COUNT(*) FROM tenants").fetchone()[0]
            if not operator or operator["role"] != "OWNER" or total_tenants != 1:
                raise StockConflict("Only the owner may back up a single-tenant pilot database")
            target = Path(destination).expanduser().resolve()
            if not target.parent.is_dir():
                raise StockConflict("Backup parent directory must exist")
            fd = os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            os.close(fd)
            try:
                with closing(sqlite3.connect(str(target))) as dest:
                    src.backup(dest)
                    # A different tenant may have committed after the earlier
                    # count: verify the ACTUAL database image we would export.
                    copied_tenants = [
                        row[0] for row in dest.execute("SELECT tenant_id FROM tenants")
                    ]
                    if copied_tenants != [tenant]:
                        raise StockConflict("Backup contains data outside the authorized tenant")
                    if dest.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                        raise StockConflict("Backup failed SQLite integrity check")
                    if dest.execute("PRAGMA foreign_key_check").fetchall():
                        raise StockConflict("Backup has invalid foreign keys")
                isolated = JangadPilotStore(target)
                checked = isolated.audit(tenant, actor)
                return {"path": str(target), "sha256": sha256(target.read_bytes()).hexdigest(),
                        "audit": checked}
            except Exception:
                target.unlink(missing_ok=True)
                raise

    def _actor(self, db: sqlite3.Connection, tenant: str, actor: str, *, write=False) -> None:
        row = db.execute("SELECT role,active FROM operators WHERE tenant_id=? AND actor_id=?",
                         (tenant, actor)).fetchone()
        if not row or not row["active"]:
            raise StockConflict("No active operator in the requested tenant")
        if write and row["role"] not in ("OWNER", "STOCK_MANAGER"):
            raise StockConflict("This role cannot modify stock custody")

    def _read(self, tenant_id: str, actor_id: str, fn: Callable) -> object:
        tenant, actor = _id(tenant_id), _id(actor_id)
        with self._connection() as db:
            self._actor(db, tenant, actor)
            db.execute("BEGIN")  # consistent snapshot for multi-query reviews and audits
            try:
                result = fn(db, tenant)
                db.rollback()
                return result
            except Exception:
                db.rollback()
                raise

    def _command(self, tenant_id: str, actor_id: str, request_id: str,
                 operation: str, payload: dict, fn: Callable) -> dict:
        tenant, actor, request = _id(tenant_id), _id(actor_id), _id(request_id)
        fingerprint = _hash({"actor": actor, "operation": operation, "payload": payload})
        with self._connection() as db:
            db.execute("BEGIN IMMEDIATE")
            try:
                self._actor(db, tenant, actor, write=True)
                prior = db.execute("SELECT fingerprint,result_json FROM commands WHERE tenant_id=? AND request_id=?",
                                   (tenant, request)).fetchone()
                if prior:
                    if prior["fingerprint"] != fingerprint:
                        raise StockConflict("Idempotency key already used for different request")
                    db.commit()
                    return json.loads(prior["result_json"])
                result = fn(db, tenant, actor, request)
                db.execute("INSERT INTO commands VALUES(?,?,?,?,?)",
                           (tenant, request, operation, fingerprint, json.dumps(result, sort_keys=True)))
                db.commit()
                return result
            except Exception:
                db.rollback()
                raise

    def seed_fictional_tenant(self, tenant_id: str, actor_id: str, articles: Iterable[PilotArticle]) -> None:
        """Fixture-only initial stock. Not an importer for customer jewellery records."""
        tenant, actor = _id(tenant_id), _id(actor_id)
        values = tuple(articles)
        if not values or len(values) > 5000:
            raise StockConflict("Seed requires 1-5000 fictional pieces")
        with self._connection() as db:
            db.execute("BEGIN IMMEDIATE")
            try:
                db.execute("INSERT INTO tenants VALUES(?)", (tenant,))
                db.execute("INSERT INTO operators VALUES(?,?,?,1)", (tenant, actor, "OWNER"))
                for article in values:
                    if not isinstance(article, PilotArticle):
                        raise StockConflict("Only explicit PilotArticle fixtures are accepted")
                    tag, owner = _id(article.tag), _id(article.owner_id)
                    if type(article.recorded_cost_paise) is not int or article.recorded_cost_paise < 0:
                        raise StockConflict("Cost must be exact non-negative integer paise")
                    db.execute("INSERT INTO stock VALUES(?,?,?,?,?,?,?,?)",
                               (tenant, tag, owner, owner, owner, article.recorded_cost_paise,
                                (format(Decimal(article.fine_gold_g), ".4f") if article.fine_gold_g is not None else None),
                                (format(Decimal(article.diamond_ct), ".4f") if article.diamond_ct is not None else None)))
                db.commit()
            except Exception:
                db.rollback()
                raise

    def create_draft(self, tenant_id: str, actor_id: str, voucher_id: str,
                     party_id: str, tags: Iterable[str], request_id: str) -> dict:
        voucher, party, chosen = _id(voucher_id), _id(party_id), _tags(tags)
        def action(db, tenant, actor, request):
            if db.execute("SELECT 1 FROM vouchers WHERE tenant_id=? AND voucher_id=?", (tenant, voucher)).fetchone():
                raise StockConflict("Jangad voucher already exists")
            db.execute("INSERT INTO vouchers(tenant_id,voucher_id,party_id,status) VALUES(?,?,?,'DRAFT')",
                       (tenant, voucher, party))
            for n, tag in enumerate(chosen, 1):
                row = db.execute("SELECT * FROM stock WHERE tenant_id=? AND tag=?", (tenant, tag)).fetchone()
                if not row or row["holder_id"] != row["owner_id"]:
                    raise StockConflict(f"Tag unavailable for draft: {tag}")
                db.execute("INSERT INTO voucher_tags(tenant_id,voucher_id,tag,line_no) VALUES(?,?,?,?)",
                           (tenant, voucher, tag, n))
            return {"voucher": voucher, "status": "DRAFT", "tags": list(chosen), "charge_paise": 0}
        return self._command(tenant_id, actor_id, request_id, "DRAFT", {"voucher":voucher,"party":party,"tags":chosen}, action)

    def _voucher(self, db, tenant, voucher) -> sqlite3.Row:
        row = db.execute("SELECT * FROM vouchers WHERE tenant_id=? AND voucher_id=?", (tenant, voucher)).fetchone()
        if not row:
            raise StockConflict("Voucher not found within tenant")
        return row

    def _lines(self, db, tenant, voucher):
        return db.execute("SELECT vt.*,s.owner_id,s.holder_id,s.recorded_cost_paise FROM voucher_tags vt JOIN stock s ON s.tenant_id=vt.tenant_id AND s.tag=vt.tag WHERE vt.tenant_id=? AND vt.voucher_id=? ORDER BY line_no",
                          (tenant,voucher)).fetchall()

    def _issue_review(self, db, tenant, voucher) -> dict:
        row = self._voucher(db,tenant,voucher)
        if row["status"] != "DRAFT":
            raise StockConflict("Only draft vouchers may be issued")
        lines = self._lines(db,tenant,voucher)
        if not lines:
            raise StockConflict("No tagged pieces in draft")
        for item in lines:
            if row["party_id"] == item["owner_id"] or item["holder_id"] != item["owner_id"] or item["issued"]:
                raise StockConflict("Draft stock became unavailable: "+item["tag"])
        preview = {"voucher":voucher,"party":row["party_id"],"version":row["version"],
                   "tags":[x["tag"] for x in lines], "recorded_owned_cost_paise":sum(x["recorded_cost_paise"] for x in lines),
                   "owner_and_holder":[(x["owner_id"], x["holder_id"]) for x in lines],
                   "charge_paise":0,"effect":"holder-only; no sale, no receivable, no change to owned value"}
        preview["review_hash"] = _hash(preview)
        return preview

    def review_issue(self, tenant_id: str, actor_id: str, voucher_id: str) -> dict:
        voucher = _id(voucher_id)
        return self._read(tenant_id,actor_id,lambda db,tenant:self._issue_review(db,tenant,voucher))

    def post_issue(self, tenant_id: str, actor_id: str, voucher_id: str, review_hash: str,
                   source_ref: str, request_id: str) -> dict:
        voucher, source = _id(voucher_id), _required(source_ref,"Issue source reference")
        def action(db, tenant, actor, request):
            preview=self._issue_review(db,tenant,voucher)
            if review_hash != preview["review_hash"]:
                raise StockConflict("Draft or stock position changed after review")
            for n, tag in enumerate(preview["tags"], 1):
                row=db.execute("SELECT owner_id,holder_id FROM stock WHERE tenant_id=? AND tag=?",(tenant,tag)).fetchone()
                updated=db.execute("UPDATE stock SET holder_id=? WHERE tenant_id=? AND tag=? AND holder_id=owner_id",
                                   (preview["party"],tenant,tag)).rowcount
                if updated!=1:
                    raise StockConflict("Stock changed before issue: "+tag)
                db.execute("UPDATE voucher_tags SET issued=1 WHERE tenant_id=? AND voucher_id=? AND tag=?",
                           (tenant,voucher,tag))
                db.execute("INSERT INTO custody_events(tenant_id,event_id,voucher_id,kind,tag,owner_id,from_holder,to_holder,actor_id,source_ref) VALUES(?,?,?,?,?,?,?,?,?,?)",
                           (tenant,request+"-"+str(n),voucher,"ISSUE",tag,row["owner_id"],row["holder_id"],preview["party"],actor,source))
            db.execute("UPDATE vouchers SET status='ISSUED',version=version+1,source_ref=? WHERE tenant_id=? AND voucher_id=?",
                       (source,tenant,voucher))
            return self._position(db,tenant,voucher)
        return self._command(tenant_id,actor_id,request_id,"ISSUE",{"voucher":voucher,"hash":review_hash,"source":source},action)

    def _position(self, db, tenant, voucher):
        row=self._voucher(db,tenant,voucher)
        lines=self._lines(db,tenant,voucher)
        return {"voucher":voucher,"party":row["party_id"],"status":row["status"],
                "issued":sum(x["issued"] for x in lines),"returned":sum(x["returned"] for x in lines),
                "outstanding":[x["tag"] for x in lines if x["issued"] and not x["returned"]],
                "charge_paise":0,"recorded_owned_cost_paise":sum(x["recorded_cost_paise"] for x in lines)}

    def position(self, tenant_id: str, actor_id: str, voucher_id: str) -> dict:
        v=_id(voucher_id)
        return self._read(tenant_id,actor_id,lambda db,t:self._position(db,t,v))

    def _return_review(self, db, tenant, voucher, selected) -> dict:
        row=self._voucher(db,tenant,voucher)
        if row["status"] not in ("ISSUED","PARTIAL"):
            raise StockConflict("Voucher is not outstanding")
        lines={x["tag"]:x for x in self._lines(db,tenant,voucher)}
        for tag in selected:
            item=lines.get(tag)
            if not item or not item["issued"] or item["returned"] or item["holder_id"]!=row["party_id"]:
                raise StockConflict("Tag not outstanding with this party: "+tag)
        snap={"voucher":voucher,"party":row["party_id"],"version":row["version"],
              "tags":list(selected),"owner_and_holder":[(lines[t]["owner_id"],lines[t]["holder_id"]) for t in selected],
              "charge_paise":0,"effect":"holder returned; owned value and ledger remain unchanged"}
        snap["review_hash"]=_hash(snap)
        return snap

    def review_return(self, tenant_id: str, actor_id: str, voucher_id: str, tags: Iterable[str]) -> dict:
        v,chosen=_id(voucher_id),_tags(tags)
        return self._read(tenant_id,actor_id,lambda db,t:self._return_review(db,t,v,chosen))

    def receive_return(self, tenant_id: str, actor_id: str, voucher_id: str, tags: Iterable[str],
                       review_hash: str, source_ref: str, request_id: str) -> dict:
        v,chosen,source=_id(voucher_id),_tags(tags),_required(source_ref,"Return source reference")
        def action(db, tenant, actor, request):
            preview=self._return_review(db,tenant,v,chosen)
            if review_hash!=preview["review_hash"]:
                raise StockConflict("Outstanding stock changed after review")
            for n,tag in enumerate(chosen,1):
                row=db.execute("SELECT owner_id,holder_id FROM stock WHERE tenant_id=? AND tag=?",(tenant,tag)).fetchone()
                updated=db.execute("UPDATE stock SET holder_id=owner_id WHERE tenant_id=? AND tag=? AND holder_id=?",
                                   (tenant,tag,preview["party"])).rowcount
                if updated!=1:
                    raise StockConflict("Stock changed before return: "+tag)
                db.execute("UPDATE voucher_tags SET returned=1 WHERE tenant_id=? AND voucher_id=? AND tag=? AND returned=0",
                           (tenant,v,tag))
                db.execute("INSERT INTO custody_events(tenant_id,event_id,voucher_id,kind,tag,owner_id,from_holder,to_holder,actor_id,source_ref) VALUES(?,?,?,?,?,?,?,?,?,?)",
                           (tenant,request+"-"+str(n),v,"RETURN",tag,row["owner_id"],row["holder_id"],row["owner_id"],actor,source))
            remaining=db.execute("SELECT COUNT(*) FROM voucher_tags WHERE tenant_id=? AND voucher_id=? AND issued=1 AND returned=0",(tenant,v)).fetchone()[0]
            db.execute("UPDATE vouchers SET status=?,version=version+1 WHERE tenant_id=? AND voucher_id=?",
                       ("PARTIAL" if remaining else "CLOSED",tenant,v))
            return self._position(db,tenant,v)
        return self._command(tenant_id,actor_id,request_id,"RETURN",{"voucher":v,"tags":chosen,"hash":review_hash,"source":source},action)

    def list_stock(self, tenant_id: str, actor_id: str) -> list[dict]:
        return self._read(tenant_id,actor_id,lambda db,t:[dict(x) for x in db.execute("SELECT * FROM stock WHERE tenant_id=? ORDER BY tag",(t,))])

    def audit(self, tenant_id: str, actor_id: str) -> dict:
        """Independent checks against opening stock, vouchers and append-only events."""
        def action(db,t):
            stock={x["tag"]:x for x in db.execute("SELECT * FROM stock WHERE tenant_id=?",(t,))}
            current={tag:r["initial_holder_id"] for tag,r in stock.items()}
            outstanding={}
            voucher_parties={
                row["voucher_id"]:row["party_id"]
                for row in db.execute("SELECT voucher_id,party_id FROM vouchers WHERE tenant_id=?",(t,))
            }
            event_line_counts={}
            for ev in db.execute("SELECT * FROM custody_events WHERE tenant_id=? ORDER BY sequence",(t,)):
                tag=ev["tag"]
                if tag not in current or current[tag]!=ev["from_holder"] or stock[tag]["owner_id"]!=ev["owner_id"]:
                    raise StockConflict("Custody event chain mismatch at "+tag)
                party=voucher_parties.get(ev["voucher_id"])
                if party is None:
                    raise StockConflict("Custody event has no source voucher")
                if ev["kind"]=="ISSUE":
                    if tag in outstanding or ev["from_holder"]!=ev["owner_id"] or ev["to_holder"]!=party:
                        raise StockConflict("Invalid issue event chain or voucher party")
                    outstanding[tag]=ev["voucher_id"]
                elif ev["kind"]=="RETURN":
                    if outstanding.get(tag)!=ev["voucher_id"] or ev["to_holder"]!=ev["owner_id"] or ev["from_holder"]!=party:
                        raise StockConflict("Invalid return event chain or voucher party")
                    del outstanding[tag]
                else:
                    raise StockConflict("Unknown custody event type")
                line_key=(ev["voucher_id"],tag,ev["kind"])
                event_line_counts[line_key]=event_line_counts.get(line_key,0)+1
                current[tag]=ev["to_holder"]
            if any(stock[tag]["holder_id"]!=value for tag,value in current.items()):
                raise StockConflict("Current holder diverges from event replay")
            recorded={x["tag"]:x["voucher_id"] for x in db.execute(
                "SELECT tag,voucher_id FROM voucher_tags WHERE tenant_id=? AND issued=1 AND returned=0",(t,))}
            if recorded!=outstanding:
                raise StockConflict("Voucher outstanding does not match custody events")
            expected_event_counts={}
            for line in db.execute("SELECT voucher_id,tag,issued,returned FROM voucher_tags WHERE tenant_id=?",(t,)):
                if line["returned"] and not line["issued"]:
                    raise StockConflict("Voucher return exists without issue")
                for kind,flag in (("ISSUE",line["issued"]),("RETURN",line["returned"])):
                    if flag:
                        key=(line["voucher_id"],line["tag"],kind)
                        expected_event_counts[key]=expected_event_counts.get(key,0)+1
            if event_line_counts!=expected_event_counts:
                raise StockConflict("Voucher tag identities do not match immutable movement evidence")
            for v in db.execute("SELECT * FROM vouchers WHERE tenant_id=?",(t,)):
                p=self._position(db,t,v["voucher_id"])
                expected=("DRAFT" if not p["issued"] else "CLOSED" if not p["outstanding"] else "PARTIAL" if p["returned"] else "ISSUED")
                if expected!=p["status"]:
                    raise StockConflict("Voucher status disagrees with source transactions")
            return {"items":len(stock),"outstanding":len(outstanding),"events":db.execute(
                "SELECT COUNT(*) FROM custody_events WHERE tenant_id=?",(t,)).fetchone()[0],"balanced":True}
        return self._read(tenant_id,actor_id,action)
