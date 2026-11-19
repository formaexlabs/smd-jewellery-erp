"""Read-only SMD v2 operator queries over an *isolated fictional* Jangad pilot.

NO HTTP route or auth interface. The caller supplies seed fixture operator IDs,
which are NOT secure identity proofs. This must never be used on real customer
records or exposed to a browser/network before authenticated access is built.
"""
from __future__ import annotations

from contextlib import contextmanager
from pathlib import Path
import sqlite3
from typing import Iterator

from v2.persistence.jangad_store import JangadPilotStore, StockConflict, _id


_SORTS = {
    "tag": ("s.tag",),
    "holder": ("s.holder_id", "s.tag"),
    "cost": ("s.recorded_cost_paise", "s.tag"),
}
_STATUSES = {"DRAFT", "ISSUED", "PARTIAL", "CLOSED"}

_PROFILE_FIELDS = (
    "jewellery_type", "category", "metal", "purity", "design_code", "collection",
    "gross_weight_g", "net_weight_g", "location", "hallmark",
    "stone_origin", "stone_shape", "stone_count", "stone_colour", "stone_clarity",
    "certificate_lab", "certificate_number",
)


class InventoryReadModel:
    """No writes: opens the recognized SQLite file with URI mode=ro/query_only."""

    def __init__(self, pilot_path: str | Path):
        # Refuses nonexistent, legacy and unknown databases using the same
        # marker contract as the transactional pilot.
        self.path = JangadPilotStore(pilot_path).path

    @contextmanager
    def _snapshot(self, tenant_id: str, operator_id: str) -> Iterator[sqlite3.Connection]:
        tenant, actor = _id(tenant_id), _id(operator_id)
        # Path.as_uri is correctly escaped for Windows drive letters and spaces.
        db = sqlite3.connect(self.path.as_uri() + "?mode=ro", uri=True, timeout=5)
        try:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA query_only=ON")
            db.execute("BEGIN")  # same read snapshot for page + total
            marker = db.execute("SELECT value FROM meta WHERE key='marker'").fetchone()
            if not marker or marker["value"] != "SMD_V2_ISOLATED_JANGAD_PILOT_V1":
                raise StockConflict("The database is not a recognized isolated pilot")
            operator = db.execute(
                "SELECT active FROM operators WHERE tenant_id=? AND actor_id=?",
                (tenant, actor),
            ).fetchone()
            if not operator or operator["active"] != 1:
                raise StockConflict("No active pilot operator for this tenant")
            yield db
        finally:
            db.rollback()
            db.close()

    @staticmethod
    def _page(offset: int, limit: int) -> None:
        if (type(offset) is not int or type(limit) is not int
                or offset < 0 or offset > 100_000 or not 1 <= limit <= 100):
            raise StockConflict("Pagination requires offset 0-100000 and page size 1-100")

    @staticmethod
    def _profiles_for_tags(db: sqlite3.Connection, tenant: str, tags: list[str]) -> dict[str, dict]:
        """Tenant-scoped, read-only catalogue lookup; works with older pilot files."""
        if not tags:
            return {}
        available = db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='catalogue_profiles'"
        ).fetchone()
        if not available:
            return {}
        profiles: dict[str, dict] = {}
        allowed_columns = "tag," + ",".join(_PROFILE_FIELDS)
        for offset in range(0, len(tags), 400):
            batch = tags[offset:offset + 400]
            marks = ",".join("?" for _ in batch)
            rows = db.execute(
                f"SELECT {allowed_columns} FROM catalogue_profiles WHERE tenant_id=? AND tag IN ({marks})",
                [tenant, *batch],
            ).fetchall()
            for row in rows:
                profiles[row["tag"]] = {key: row[key] for key in _PROFILE_FIELDS}
        return profiles

    @staticmethod
    def _private_photo_tags(db: sqlite3.Connection, tenant: str, tags: list[str]) -> set[str]:
        """Only presence is exposed; never a private photo storage key or its bytes."""
        if not tags or not db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='catalogue_photo_manifest'"
        ).fetchone():
            return set()
        found: set[str] = set()
        for offset in range(0, len(tags), 400):
            batch = tags[offset:offset + 400]
            marks = ",".join("?" for _ in batch)
            for row in db.execute(
                f"SELECT DISTINCT tag FROM catalogue_photo_manifest "
                f"WHERE tenant_id=? AND role='PRIMARY' AND tag IN ({marks})",
                [tenant, *batch],
            ):
                found.add(row["tag"])
        return found

    @classmethod
    def _stock_records(cls, db: sqlite3.Connection, tenant: str, rows: list[sqlite3.Row]) -> list[dict]:
        tags = [row["tag"] for row in rows]
        profiles = cls._profiles_for_tags(db, tenant, tags)
        photos = cls._private_photo_tags(db, tenant, tags)
        return [cls._stock_record(row, profiles.get(row["tag"]), row["tag"] in photos) for row in rows]

    @staticmethod
    def _stock_record(row: sqlite3.Row, profile: dict | None = None, has_private_photo: bool = False) -> dict:
        # Do not infer gross mass, kind, HUID, actual diamond origin, location,
        # certifications, image availability or sale value from missing columns.
        return {
            "tag": row["tag"], "owner_id": row["owner_id"],
            "holder_id": row["holder_id"],
            "custody": "IN_OWNERS_CUSTODY" if row["owner_id"] == row["holder_id"] else "WITH_PARTY",
            "recorded_cost_paise": str(row["recorded_cost_paise"]),
            "fine_gold_g": row["fine_gold_g"], "diamond_ct": row["diamond_ct"],
            "gross_g": None, "article_type": None, "purity": None,
            # Only recorded presence is disclosed; never private media paths or bytes.
            "photo": {"status": "RECORDED_PRIVATE" if has_private_photo else "NOT_RECORDED"},
            "profile": profile, "location": None,
            "outstanding_voucher": row["outstanding_voucher"],
        }

    def stock_page(
        self, tenant_id: str, operator_id: str, *,
        query: str = "", holder_id: str = "", custody: str = "",
        sort_by: str = "tag", descending: bool = False,
        offset: int = 0, limit: int = 50,
    ) -> dict:
        self._page(offset, limit)
        if sort_by not in _SORTS or type(descending) is not bool:
            raise StockConflict("Unsupported sort")
        if not isinstance(query, str) or len(query) > 120:
            raise StockConflict("Search must be at most 120 characters")
        if not isinstance(holder_id, str) or len(holder_id) > 64:
            raise StockConflict("Holder filter must be at most 64 characters")
        if custody not in ("", "IN_OWNERS_CUSTODY", "WITH_PARTY"):
            raise StockConflict("Unsupported custody filter")
        where = ["s.tenant_id=?"]
        parameters: list[object] = [_id(tenant_id)]
        if query.strip():
            # Literal substring search: '%' and '_' have NO wildcard power.
            escaped = query.strip().upper().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            where.append("(s.tag LIKE ? ESCAPE '\\' OR s.owner_id LIKE ? ESCAPE '\\' OR s.holder_id LIKE ? ESCAPE '\\')")
            parameters.extend(["%" + escaped + "%"] * 3)
        if holder_id.strip():
            where.append("s.holder_id=?")
            parameters.append(_id(holder_id))
        if custody:
            where.append("s.owner_id=s.holder_id" if custody == "IN_OWNERS_CUSTODY"
                         else "s.owner_id<>s.holder_id")
        predicate = " AND ".join(where)
        direction = "DESC" if descending else "ASC"
        order = ", ".join(column + " " + direction for column in _SORTS[sort_by])
        with self._snapshot(tenant_id, operator_id) as db:
            total = db.execute(f"SELECT COUNT(*) FROM stock s WHERE {predicate}", parameters).fetchone()[0]
            rows = db.execute(
                f"""SELECT s.*, vt.voucher_id AS outstanding_voucher
                    FROM stock s
                    LEFT JOIN voucher_tags vt ON vt.tenant_id=s.tenant_id
                       AND vt.tag=s.tag AND vt.issued=1 AND vt.returned=0
                    WHERE {predicate} ORDER BY {order} LIMIT ? OFFSET ?""",
                [*parameters, limit, offset],
            ).fetchall()
            return {
                "total": total, "offset": offset, "limit": limit,
                "items": self._stock_records(db, _id(tenant_id), rows),
                "sort_by": sort_by, "descending": descending,
            }

    def stock_detail(self, tenant_id: str, operator_id: str, tag: str) -> dict:
        identity = _id(tag)
        with self._snapshot(tenant_id, operator_id) as db:
            row = db.execute(
                """SELECT s.*, vt.voucher_id AS outstanding_voucher
                   FROM stock s LEFT JOIN voucher_tags vt
                     ON vt.tenant_id=s.tenant_id AND vt.tag=s.tag
                     AND vt.issued=1 AND vt.returned=0
                   WHERE s.tenant_id=? AND s.tag=?""",
                (_id(tenant_id), identity),
            ).fetchone()
            if row is None:
                raise StockConflict("Tag not found for this tenant")
            events = db.execute(
                """SELECT sequence,event_id,voucher_id,kind,from_holder,to_holder,
                          actor_id,source_ref
                   FROM custody_events WHERE tenant_id=? AND tag=?
                   ORDER BY sequence DESC LIMIT 101""",
                (_id(tenant_id), identity),
            ).fetchall()
            result = self._stock_records(db, _id(tenant_id), [row])[0]
            result["movements"] = [dict(ev) for ev in events[:100]]
            result["movements_truncated"] = len(events) > 100
            result["note"] = "No dated or signed source proof in this pilot; actor IDs are fixtures"
            return result

    def voucher_page(self, tenant_id: str, operator_id: str, *,
                     status: str = "", offset: int = 0, limit: int = 50) -> dict:
        self._page(offset, limit)
        if status not in ("", *_STATUSES):
            raise StockConflict("Unknown voucher status")
        where = "WHERE v.tenant_id=?" + (" AND v.status=?" if status else "")
        args = [_id(tenant_id)] + ([status] if status else [])
        with self._snapshot(tenant_id, operator_id) as db:
            total = db.execute(f"SELECT COUNT(*) FROM vouchers v {where}", args).fetchone()[0]
            rows = db.execute(
                f"""SELECT v.voucher_id,v.party_id,v.status,v.version,v.source_ref,
                           COUNT(vt.tag) AS lines,
                           COALESCE(SUM(vt.issued),0) AS issued,
                           COALESCE(SUM(vt.returned),0) AS returned,
                           COALESCE(SUM(CASE WHEN vt.issued=1 AND vt.returned=0
                                        THEN 1 ELSE 0 END),0) AS outstanding
                    FROM vouchers v LEFT JOIN voucher_tags vt
                     ON vt.tenant_id=v.tenant_id AND vt.voucher_id=v.voucher_id
                    {where} GROUP BY v.voucher_id ORDER BY v.voucher_id
                    LIMIT ? OFFSET ?""",
                [*args, limit, offset],
            ).fetchall()
            return {"total": total, "offset": offset, "limit": limit,
                    "items": [dict(row) for row in rows]}

    def voucher_detail(self, tenant_id: str, operator_id: str, voucher_id: str) -> dict:
        voucher = _id(voucher_id)
        with self._snapshot(tenant_id, operator_id) as db:
            row = db.execute(
                "SELECT voucher_id,party_id,status,version,source_ref FROM vouchers WHERE tenant_id=? AND voucher_id=?",
                (_id(tenant_id), voucher),
            ).fetchone()
            if row is None:
                raise StockConflict("Voucher not found for this tenant")
            lines = db.execute(
                """SELECT vt.tag,vt.issued,vt.returned,vt.line_no,
                          s.owner_id,s.holder_id,s.recorded_cost_paise,
                          s.fine_gold_g,s.diamond_ct
                   FROM voucher_tags vt JOIN stock s
                     ON s.tenant_id=vt.tenant_id AND s.tag=vt.tag
                   WHERE vt.tenant_id=? AND vt.voucher_id=? ORDER BY vt.line_no""",
                (_id(tenant_id), voucher),
            ).fetchall()
            total_cost_paise = sum(line["recorded_cost_paise"] for line in lines)
            return {
                **dict(row), "lines": [dict(line) for line in lines],
                "outstanding_tags": [line["tag"] for line in lines if line["issued"] and not line["returned"]],
                "recorded_owned_cost_paise": str(total_cost_paise),
                "commercial_charge_paise": 0,
                "stock_effect": "Custody only; ownership, recorded cost, and money ledger unchanged",
                "review_only": True,
            }

    def offline_snapshot(self, tenant_id: str, operator_id: str, *, max_records: int = 5000) -> dict:
        """Complete fictional pilot export for an offline UI. Never page silently."""
        if type(max_records) is not int or not 1 <= max_records <= 5000:
            raise StockConflict("Export cap must be 1-5000 records")
        # One snapshot keeps stock, voucher and event projections consistent.
        with self._snapshot(tenant_id, operator_id) as db:
            tenant = _id(tenant_id)
            count = db.execute("SELECT COUNT(*) FROM stock WHERE tenant_id=?", (tenant,)).fetchone()[0]
            if count > max_records:
                raise StockConflict("Export would be incomplete: stock exceeds pilot cap")
            event_count = db.execute("SELECT COUNT(*) FROM custody_events WHERE tenant_id=?", (tenant,)).fetchone()[0]
            if event_count > 10000:
                raise StockConflict("Export would truncate movement history")
            voucher_count = db.execute("SELECT COUNT(*) FROM vouchers WHERE tenant_id=?", (tenant,)).fetchone()[0]
            if voucher_count > 5000:
                raise StockConflict("Export would truncate vouchers")
            voucher_line_count = db.execute(
                "SELECT COUNT(*) FROM voucher_tags WHERE tenant_id=?", (tenant,),
            ).fetchone()[0]
            if voucher_line_count > 10000:
                raise StockConflict("Export would include too many voucher lines")
            stock = db.execute(
                """SELECT s.*, vt.voucher_id AS outstanding_voucher
                   FROM stock s LEFT JOIN voucher_tags vt
                    ON vt.tenant_id=s.tenant_id AND vt.tag=s.tag
                    AND vt.issued=1 AND vt.returned=0
                   WHERE s.tenant_id=? ORDER BY s.tag""", (tenant,),
            ).fetchall()
            vouchers = db.execute(
                """SELECT v.voucher_id,v.party_id,v.status,v.version,v.source_ref,
                          vt.tag,vt.line_no,vt.issued,vt.returned
                   FROM vouchers v LEFT JOIN voucher_tags vt
                     ON vt.tenant_id=v.tenant_id AND vt.voucher_id=v.voucher_id
                   WHERE v.tenant_id=? ORDER BY v.voucher_id,vt.line_no""",
                (tenant,),
            ).fetchall()
            events = db.execute(
                """SELECT sequence,event_id,voucher_id,kind,tag,from_holder,
                          to_holder,actor_id,source_ref
                   FROM custody_events WHERE tenant_id=? ORDER BY sequence DESC""",
                (tenant,),
            ).fetchall()
            return {
                "schema": "smd-v2-pilot-workbench-v1",
                "fictional_only": True,
                "auth_status": "seeded identity only; not authenticated",
                "tenant_ref": tenant,
                "stock": self._stock_records(db, tenant, stock),
                "voucher_lines": [dict(line) for line in vouchers],
                "movements": [dict(event) for event in events],
            }
