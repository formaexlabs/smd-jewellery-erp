"""Read-only, typed stock query contracts over disposable fictional SQLite files."""
import sqlite3
import tempfile
import unittest
from pathlib import Path

from v2.operator.read_model import InventoryReadModel
from v2.persistence.jangad_store import JangadPilotStore, PilotArticle, StockConflict


class StockWorkbenchReadTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="smd-v2-query-")
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "fictional.db"
        self.store = JangadPilotStore.create_new(self.path)
        self.store.seed_fictional_tenant(
            "T-ONE", "OWNER",
            [PilotArticle(f"TAG-{i:04d}", "SMD", i * 123456, "4.8075", "0.5000")
             for i in range(1, 51)],
        )
        self.reader = InventoryReadModel(self.path)

    def _issue(self, tags=None):
        chosen = tags or ["TAG-0001", "TAG-0002"]
        self.store.create_draft("T-ONE","OWNER","JNG-100","RAJESH",chosen,"DRAFT-100")
        review = self.store.review_issue("T-ONE","OWNER","JNG-100")
        self.store.post_issue("T-ONE","OWNER","JNG-100",review["review_hash"],"SIGNED-FICTIONAL-MEMO","POST-100")

    def test_50_stock_tags_and_no_invented_metadata(self):
        page=self.reader.stock_page("T-ONE","OWNER")
        self.assertEqual((page["total"],len(page["items"])),(50,50))
        first=page["items"][0]
        self.assertEqual(first["tag"],"TAG-0001")
        self.assertEqual(first["fine_gold_g"],"4.8075")
        self.assertEqual(first["diamond_ct"],"0.5000")
        self.assertEqual(first["recorded_cost_paise"],"123456")
        self.assertIsNone(first["gross_g"])
        self.assertIsNone(first["article_type"])
        self.assertEqual(first["photo"]["status"],"NOT_RECORDED")
        self.assertEqual(first["custody"],"IN_OWNERS_CUSTODY")

    def test_sorting_is_stable_and_pagination_exact(self):
        p=self.reader.stock_page("T-ONE","OWNER",offset=10,limit=5,sort_by="tag")
        self.assertEqual((p["total"],p["items"][0]["tag"],p["items"][-1]["tag"]), (50,"TAG-0011","TAG-0015"))
        reverse=self.reader.stock_page("T-ONE","OWNER",offset=0,limit=3,sort_by="cost",descending=True)
        self.assertEqual([x["tag"] for x in reverse["items"]],["TAG-0050","TAG-0049","TAG-0048"])

    def test_search_treats_wildcards_as_literal(self):
        self.assertEqual(self.reader.stock_page("T-ONE","OWNER",query="TAG-001")["total"],10)
        for user_input in ("%", "_", "\\"):
            self.assertEqual(self.reader.stock_page("T-ONE","OWNER",query=user_input)["total"],0)

    def test_custody_filter_after_issue(self):
        self._issue()
        away=self.reader.stock_page("T-ONE","OWNER",custody="WITH_PARTY")
        self.assertEqual((away["total"],[x["tag"] for x in away["items"]]),(2,["TAG-0001","TAG-0002"]))
        self.assertEqual(away["items"][0]["outstanding_voucher"],"JNG-100")
        in_shop=self.reader.stock_page("T-ONE","OWNER",custody="IN_OWNERS_CUSTODY")
        self.assertEqual(in_shop["total"],48)

    def test_inspector_has_exact_source_references_and_no_fake_date(self):
        self._issue(["TAG-0001"])
        item=self.reader.stock_detail("T-ONE","OWNER","TAG-0001")
        self.assertEqual(item["holder_id"],"RAJESH")
        self.assertEqual(item["outstanding_voucher"],"JNG-100")
        self.assertEqual(len(item["movements"]),1)
        self.assertEqual(item["movements"][0]["source_ref"],"SIGNED-FICTIONAL-MEMO")
        self.assertNotIn("created_at",item["movements"][0])
        self.assertEqual(item["note"].startswith("No dated"),True)

    def test_voucher_draft_and_partial_return_honestly_reflected(self):
        self._issue()
        self.assertEqual(self.reader.voucher_page("T-ONE","OWNER")["total"],1)
        position=self.reader.voucher_detail("T-ONE","OWNER","JNG-100")
        self.assertEqual(position["status"],"ISSUED")
        self.assertEqual(position["outstanding_tags"],["TAG-0001","TAG-0002"])
        self.assertEqual(position["recorded_owned_cost_paise"],str(123456 + 2*123456))
        self.assertEqual(position["commercial_charge_paise"],0)
        review=self.store.review_return("T-ONE","OWNER","JNG-100",["TAG-0001"])
        self.store.receive_return("T-ONE","OWNER","JNG-100",["TAG-0001"],review["review_hash"],"FICTIONAL-RETURN","RECEIVE-100")
        position=self.reader.voucher_detail("T-ONE","OWNER","JNG-100")
        self.assertEqual(position["outstanding_tags"],["TAG-0002"])
        self.assertEqual(self.reader.voucher_page("T-ONE","OWNER",status="PARTIAL")["items"][0]["returned"],1)

    def test_tenant_and_operator_scoped(self):
        self.store.seed_fictional_tenant("T-TWO","OWNER-2",[PilotArticle("TAG-0001","OTHER",9876)])
        self.assertEqual(self.reader.stock_page("T-TWO","OWNER-2")["total"],1)
        with self.assertRaises(StockConflict):
            self.reader.stock_page("T-TWO","OWNER")
        with self.assertRaises(StockConflict):
            self.reader.stock_detail("T-TWO","OWNER","TAG-0002")
        self.assertEqual(len(self.reader.offline_snapshot("T-ONE","OWNER")["stock"]),50)
        self.assertEqual(len(self.reader.offline_snapshot("T-TWO","OWNER-2")["stock"]),1)

    def test_connection_is_sqlite_read_only(self):
        with self.reader._snapshot("T-ONE","OWNER") as db:
            with self.assertRaises(sqlite3.OperationalError):
                db.execute("UPDATE stock SET holder_id='OTHER' WHERE tag='TAG-0001'")
        self.assertEqual(self.store.list_stock("T-ONE","OWNER")[0]["holder_id"],"SMD")

    def test_reject_unknown_database_and_invalid_input(self):
        missing=Path(self.tmp.name)/"missing.db"
        with self.assertRaises(StockConflict): InventoryReadModel(missing)
        for kwargs in ({"offset":-1},{"limit":0},{"limit":101},{"sort_by":"tag;DROP TABLE stock"},
                       {"query":"x"*121},{"custody":"SOLD"},{"descending":1}):
            with self.assertRaises(StockConflict):
                self.reader.stock_page("T-ONE","OWNER",**kwargs)
        for query in ("",):
            with self.assertRaises(StockConflict):
                self.reader.stock_detail("T-ONE","OWNER",query)

    def test_complete_snapshot_contains_real_event_and_draft_lines(self):
        self._issue(["TAG-0001"])
        snap=self.reader.offline_snapshot("T-ONE","OWNER")
        self.assertEqual(snap["schema"],"smd-v2-pilot-workbench-v1")
        self.assertTrue(snap["fictional_only"])
        self.assertEqual((len(snap["stock"]),len(snap["voucher_lines"]),len(snap["movements"])),(50,1,1))
        self.assertEqual(snap["stock"][0]["recorded_cost_paise"],"123456")
        self.assertEqual(snap["movements"][0]["tag"],"TAG-0001")
        with self.assertRaises(StockConflict):
            self.reader.offline_snapshot("T-ONE","OWNER",max_records=5)

    def test_can_query_2000_items_without_discarding_rows(self):
        self.store.seed_fictional_tenant(
            "T-LARGE", "OWNER-2",
            [PilotArticle(f"BULK-{i:04d}","SMD",101) for i in range(1,2001)]
        )
        self.assertEqual(self.reader.stock_page("T-LARGE","OWNER-2")["total"],2000)
        self.assertEqual(len(self.reader.offline_snapshot("T-LARGE","OWNER-2")["stock"]),2000)


if __name__=="__main__":
    unittest.main()
