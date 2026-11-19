"""Isolated transactional SQLite proofs; all records synthetic and disposable."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, contextmanager
from unittest.mock import patch
from pathlib import Path
import sqlite3
import tempfile
import unittest
from v2.persistence.jangad_store import JangadPilotStore, PilotArticle, StockConflict


def fictional(count=50):
    return [PilotArticle(f"RNG-{i:04}", "SMD", 1234500,
                         fine_gold_g="4.8075", diamond_ct="0.5000")
            for i in range(1, count+1)]


class JangadSqlitePilotTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "isolated_v2_pilot.db"
        self.db = JangadPilotStore.create_new(self.path)
        self.db.seed_fictional_tenant("T-A", "OWNER", fictional())

    def draft(self, voucher="JNG-01", tags=None, request="REQ-DRAFT"):
        return self.db.create_draft("T-A", "OWNER", voucher, "RAJESH", tags or ["RNG-0001"], request)

    def issue(self, voucher="JNG-01", request="REQ-ISSUE"):
        review = self.db.review_issue("T-A", "OWNER", voucher)
        return self.db.post_issue("T-A", "OWNER", voucher, review["review_hash"], "PAPER-MEMO-1", request)

    def receive(self, tags, voucher="JNG-01", request="REQ-RETURN"):
        review = self.db.review_return("T-A", "OWNER", voucher, tags)
        return self.db.receive_return("T-A", "OWNER", voucher, tags, review["review_hash"], "PAPER-RETURN-1", request)

    def test_50_issue_45_return_5_outstanding_with_cost_unchanged(self):
        tags = [x.tag for x in fictional()]
        before = self.db.list_stock("T-A", "OWNER")
        self.draft(tags=tags)
        preview = self.db.review_issue("T-A", "OWNER", "JNG-01")
        self.assertEqual(preview["recorded_owned_cost_paise"], 50 * 1234500)
        issued = self.issue()
        self.assertEqual(len(issued["outstanding"]), 50)
        self.assertEqual(issued["charge_paise"], 0)
        returned = self.receive(tags[:45])
        self.assertEqual((returned["issued"], returned["returned"], len(returned["outstanding"])), (50, 45, 5))
        self.assertEqual(returned["status"], "PARTIAL")
        after = self.db.list_stock("T-A", "OWNER")
        for old,new in zip(before,after):
            for field in ("owner_id", "recorded_cost_paise", "fine_gold_g", "diamond_ct"):
                self.assertEqual(old[field], new[field])
        self.assertEqual(sum(x["holder_id"]=="SMD" for x in after), 45)
        self.assertEqual(sum(x["holder_id"]=="RAJESH" for x in after), 5)
        self.assertEqual(self.db.audit("T-A","OWNER"), {"items":50, "outstanding":5,"events":95,"balanced":True})

    def test_draft_does_not_change_stock_or_emit_event(self):
        self.draft()
        self.assertEqual(self.db.position("T-A", "OWNER", "JNG-01")["status"], "DRAFT")
        self.assertEqual(self.db.audit("T-A", "OWNER")["events"], 0)
        self.assertEqual(self.db.list_stock("T-A", "OWNER")[0]["holder_id"], "SMD")

    def test_replay_same_request_is_idempotent(self):
        self.draft()
        review=self.db.review_issue("T-A", "OWNER", "JNG-01")
        x=self.db.post_issue("T-A","OWNER","JNG-01",review["review_hash"],"PAPER-MEMO-1","POST-1")
        y=self.db.post_issue("T-A","OWNER","JNG-01",review["review_hash"],"PAPER-MEMO-1","POST-1")
        self.assertEqual(x,y)
        self.assertEqual(self.db.audit("T-A","OWNER")["events"],1)
        receipt=self.db.review_return("T-A","OWNER","JNG-01",["RNG-0001"])
        a=self.db.receive_return("T-A","OWNER","JNG-01",["RNG-0001"],receipt["review_hash"],"RETURN-1","RETURN-1")
        b=self.db.receive_return("T-A","OWNER","JNG-01",["RNG-0001"],receipt["review_hash"],"RETURN-1","RETURN-1")
        self.assertEqual(a,b)
        self.assertEqual(self.db.audit("T-A","OWNER")["events"],2)

    def test_conflicting_reuse_of_idempotency_key_fails(self):
        self.draft()
        with self.assertRaises(StockConflict):
            self.db.create_draft("T-A", "OWNER", "JNG-02", "RAJESH", ["RNG-0002"], "REQ-DRAFT")

    def test_duplicate_casefolded_tags_rejected(self):
        with self.assertRaises(StockConflict):
            self.draft(tags=["RNG-0001", "rng-0001"])

    def test_unrecognized_database_is_refused(self):
        other=Path(self.temp.name)/"legacy.db"
        with closing(sqlite3.connect(other)) as con, con:
            con.execute("CREATE TABLE stock (id TEXT)")
        with self.assertRaises((StockConflict, sqlite3.OperationalError)):
            JangadPilotStore(other)

    def test_cannot_overwrite_even_existing_pilot_file(self):
        with self.assertRaises(FileExistsError):
            JangadPilotStore.create_new(self.path)

    def test_stale_issue_preview_rejected_without_partial_write(self):
        self.draft()
        old=self.db.review_issue("T-A", "OWNER", "JNG-01")
        with closing(sqlite3.connect(self.path)) as con, con:
            con.execute("UPDATE stock SET holder_id='ANOTHER' WHERE tenant_id='T-A' AND tag='RNG-0001'")
        with self.assertRaises(StockConflict):
            self.db.post_issue("T-A","OWNER","JNG-01",old["review_hash"],"PAPER-MEMO-1","ISSUE-1")
        self.assertEqual(self.db.position("T-A","OWNER","JNG-01")["status"],"DRAFT")
        with self.assertRaises(StockConflict): self.db.audit("T-A", "OWNER")  # tampered holder diverges from event history

    def test_second_issue_of_outstanding_tag_rejected(self):
        self.draft();self.issue()
        with self.assertRaises(StockConflict):
            self.db.create_draft("T-A","OWNER","JNG-02","OTHER-PARTY",["RNG-0001"],"DRAFT-2")
        self.assertEqual(self.db.audit("T-A","OWNER")["outstanding"],1)

    def test_wrong_voucher_return_and_double_return_rejected(self):
        self.draft();self.issue();self.receive(["RNG-0001"])
        with self.assertRaises(StockConflict):
            self.db.review_return("T-A","OWNER","JNG-01",["RNG-0001"])
        with self.assertRaises(StockConflict):
            self.db.review_return("T-A","OWNER","OTHER",["RNG-0001"])

    def test_stale_return_review_invalid_after_other_receipt(self):
        self.draft(tags=["RNG-0001","RNG-0002"]);self.issue()
        stale=self.db.review_return("T-A","OWNER","JNG-01",["RNG-0002"])
        self.receive(["RNG-0001"])
        with self.assertRaises(StockConflict):
            self.db.receive_return("T-A","OWNER","JNG-01",["RNG-0002"],stale["review_hash"],"PAPER-RETURN-2","RETURN-2")
        self.assertEqual(self.db.position("T-A","OWNER","JNG-01")["outstanding"],["RNG-0002"])

    def test_operator_is_tenant_scoped_and_viewer_cannot_post(self):
        self.db.seed_fictional_tenant("T-B","OWNER-B",[PilotArticle("RNG-0001","OTHER",9999)])
        self.assertEqual(len(self.db.list_stock("T-B","OWNER-B")),1)
        with self.assertRaises(StockConflict):self.db.list_stock("T-B","OWNER")
        with closing(sqlite3.connect(self.path)) as con, con:
            con.execute("INSERT INTO operators VALUES('T-A','VIEWER','VIEWER',1)")
        with self.assertRaises(StockConflict):
            self.db.create_draft("T-A","VIEWER","JNG-VIEW","RAJESH",["RNG-0001"],"REQUEST-X")
        self.assertEqual(len(self.db.list_stock("T-A","VIEWER")),50)

    def test_transaction_rolls_back_all_50_issues_on_midstream_error(self):
        tags=[x.tag for x in fictional()]
        self.draft(tags=tags)
        review=self.db.review_issue("T-A","OWNER","JNG-01")
        with closing(sqlite3.connect(self.path)) as con, con:
            con.execute("""CREATE TRIGGER simulate_disk_error BEFORE INSERT ON custody_events
              WHEN NEW.tag='RNG-0025' BEGIN SELECT RAISE(ABORT,'Injected failure'); END;""")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.post_issue("T-A","OWNER","JNG-01",review["review_hash"],"PAPER-MEMO-1","ISSUE-1")
        self.assertEqual(self.db.position("T-A","OWNER","JNG-01")["status"],"DRAFT")
        self.assertEqual(self.db.audit("T-A","OWNER"),{"items":50,"outstanding":0,"events":0,"balanced":True})
        self.assertTrue(all(x["holder_id"]=="SMD" for x in self.db.list_stock("T-A","OWNER")))

    def test_concurrent_duplicate_issue_only_one_wins(self):
        self.draft("V-1",["RNG-0001"],"D-1")
        self.draft("V-2",["RNG-0001"],"D-2")
        v1=self.db.review_issue("T-A","OWNER","V-1")
        v2=self.db.review_issue("T-A","OWNER","V-2")
        def post(i):
            try:
                return self.db.post_issue("T-A","OWNER",f"V-{i}",[v1,v2][i-1]["review_hash"],"PAPER",f"P-{i}")
            except StockConflict as error:
                return str(error)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results=list(pool.map(post,[1,2]))
        self.assertEqual(sum(isinstance(x,dict) for x in results),1)
        self.assertEqual(self.db.audit("T-A","OWNER")["events"],1)

    def test_read_after_close_and_reopen(self):
        self.draft();self.issue();self.receive(["RNG-0001"])
        reopened=JangadPilotStore(self.path)
        self.assertEqual(reopened.position("T-A","OWNER","JNG-01")["status"],"CLOSED")
        self.assertTrue(reopened.audit("T-A","OWNER")["balanced"])

    def test_immutable_evidence_events(self):
        self.draft();self.issue()
        with closing(sqlite3.connect(self.path)) as con, con:
            with self.assertRaises(sqlite3.IntegrityError):
                con.execute("DELETE FROM custody_events")
        self.assertTrue(self.db.audit("T-A","OWNER")["balanced"])

    def test_audit_detects_custody_tampering(self):
        self.draft();self.issue()
        with closing(sqlite3.connect(self.path)) as con, con:
            con.execute("UPDATE stock SET holder_id='GHOST' WHERE tag='RNG-0001'")
        with self.assertRaises(StockConflict):self.db.audit("T-A","OWNER")

    def test_audit_detects_voucher_line_tampering(self):
        self.draft();self.issue()
        with closing(sqlite3.connect(self.path)) as con, con:
            con.execute("UPDATE voucher_tags SET returned=1 WHERE voucher_id='JNG-01'")
        with self.assertRaises(StockConflict):self.db.audit("T-A","OWNER")

    def test_illegal_stock_cost_update_blocked(self):
        with closing(sqlite3.connect(self.path)) as con, con:
            with self.assertRaises(sqlite3.IntegrityError):
                con.execute("UPDATE stock SET recorded_cost_paise=0 WHERE tag='RNG-0001'")

    def test_backup_is_new_verified_file_and_never_overwrites(self):
        self.draft(); self.issue(); self.receive(["RNG-0001"])
        backup=Path(self.temp.name)/"snapshot.db"
        result=self.db.backup_verified_new(backup,"T-A","OWNER")
        self.assertEqual(result["audit"]["events"],2)
        self.assertEqual(len(result["sha256"]),64)
        reopened=JangadPilotStore(backup)
        self.assertTrue(reopened.audit("T-A","OWNER")["balanced"])
        with self.assertRaises(FileExistsError):
            self.db.backup_verified_new(backup,"T-A","OWNER")

    def test_backup_does_not_export_another_tenant(self):
        self.db.seed_fictional_tenant("T-B", "OWNER-B", [PilotArticle("RNG-0001", "OTHER", 200)])
        dest = Path(self.temp.name) / "forbidden.db"
        with self.assertRaises(StockConflict):
            self.db.backup_verified_new(dest, "T-A", "OWNER")
        self.assertFalse(dest.exists())

    def test_viewer_cannot_backup_tenant_stock(self):
        with closing(sqlite3.connect(self.path)) as con, con:
            con.execute("INSERT INTO operators VALUES('T-A','VIEWER','VIEWER',1)")
        dest = Path(self.temp.name) / "viewer.db"
        with self.assertRaises(StockConflict):
            self.db.backup_verified_new(dest, "T-A", "VIEWER")
        self.assertFalse(dest.exists())

    def test_audit_rejects_voucher_party_tampering(self):
        self.draft(); self.issue()
        with closing(sqlite3.connect(self.path)) as con, con:
            con.execute("UPDATE vouchers SET party_id='OTHER' WHERE tenant_id='T-A' AND voucher_id='JNG-01'")
        with self.assertRaises(StockConflict):
            self.db.audit("T-A", "OWNER")

    def test_audit_rejects_closed_voucher_physical_tag_swap(self):
        self.draft(); self.issue(); self.receive(["RNG-0001"])
        self.assertTrue(self.db.audit("T-A", "OWNER")["balanced"])
        # Both voucher lines remain 1 issued, 1 returned, with zero outstanding.
        # Changing the tag previously fooled a count-only audit.
        with closing(sqlite3.connect(self.path)) as con, con:
            con.execute("UPDATE voucher_tags SET tag='RNG-0002' WHERE tenant_id='T-A' AND voucher_id='JNG-01'")
        with self.assertRaises(StockConflict):
            self.db.audit("T-A", "OWNER")
        dest = Path(self.temp.name) / "tampered-backup.db"
        with self.assertRaises(StockConflict):
            self.db.backup_verified_new(dest, "T-A", "OWNER")
        self.assertFalse(dest.exists())

    def test_backup_rejects_tenant_committed_between_check_and_copy(self):
        target = Path(self.temp.name) / "race-backup.db"
        original_connection = self.db._connection
        database_path = self.path
        inserted = []
        class SourceConnectionProxy:
            def __init__(self, conn):
                self.conn = conn
            def execute(self, statement, params=()):
                cursor = self.conn.execute(statement, params)
                if statement == "SELECT COUNT(*) FROM tenants" and not inserted:
                    # Commit the new tenant AFTER count's cursor is fully consumed
                    # and before SQLite backup begins; avoid holding a read lock.
                    class AfterCountCursor:
                        def fetchone(inner):
                            answer = cursor.fetchone()
                            cursor.close()
                            inserted.append(True)
                            other = JangadPilotStore(database_path)
                            other.seed_fictional_tenant("T-B", "OWNER-B", [PilotArticle("RNG-0001", "OTHER", 9999)])
                            return answer
                    return AfterCountCursor()
                return cursor
            def __getattr__(self, name):
                return getattr(self.conn, name)
        @contextmanager
        def injected_connection():
            with original_connection() as conn:
                yield SourceConnectionProxy(conn)
        # A tenant appears AFTER the permission check, BEFORE the snapshot.
        with patch.object(self.db, "_connection", injected_connection):
            with self.assertRaises(StockConflict):
                self.db.backup_verified_new(target, "T-A", "OWNER")
        self.assertEqual(inserted, [True])
        self.assertFalse(target.exists())
        self.assertEqual(len(self.db.list_stock("T-B", "OWNER-B")), 1)

    def test_valid_reissue_after_return_preserves_both_voucher_histories(self):
        self.draft(); self.issue(); self.receive(["RNG-0001"])
        self.draft("JNG-02", ["RNG-0001"], "DRAFT-2")
        review = self.db.review_issue("T-A", "OWNER", "JNG-02")
        position = self.db.post_issue("T-A", "OWNER", "JNG-02", review["review_hash"], "MEMO-2", "POST-2")
        self.assertEqual(position["outstanding"], ["RNG-0001"])
        self.assertEqual(self.db.position("T-A", "OWNER", "JNG-01")["outstanding"], [])
        self.assertEqual(self.db.audit("T-A", "OWNER")["events"], 3)

    def test_cannot_issue_to_same_legal_owner(self):
        self.db.create_draft("T-A","OWNER","JNG-SMD","SMD",["RNG-0001"],"D-SMD")
        with self.assertRaises(StockConflict):self.db.review_issue("T-A","OWNER","JNG-SMD")

    def test_seed_rejects_invalid_weight_precision(self):
        with self.assertRaises(StockConflict):PilotArticle("TAG","SMD",5,fine_gold_g="0.12345")
        with self.assertRaises(StockConflict):PilotArticle("TAG","SMD",5,diamond_ct="NaN")

    def test_large_2000_tag_stock_book_can_be_audited(self):
        # Separate tenant avoids altering the first fictional scenario.
        self.db.seed_fictional_tenant("T-C","OWNER-C",fictional(2000))
        result=self.db.audit("T-C","OWNER-C")
        self.assertEqual((result["items"], result["events"]),(2000,0))


if __name__ == "__main__":
    unittest.main()
