"""Fictional workbench snapshot contracts. No real SMD stock or web server."""
import unittest
from pathlib import Path
import tempfile

from v2.operator.generate_demo import build_fictional_snapshot, OUTPUT


class OperatorSnapshotTests(unittest.TestCase):
    def test_generated_snapshot_is_complete_and_exact(self):
        snap = build_fictional_snapshot()
        self.assertEqual(snap["schema"], "smd-v2-pilot-workbench-v1")
        self.assertIs(snap["fictional_only"], True)
        self.assertEqual(snap["tenant_ref"], "FICTION")
        self.assertEqual(len(snap["stock"]), 60)
        self.assertEqual(len(snap["movements"]), 19)  # 12 ISSUE + 7 RETURN
        self.assertEqual(len(snap["voucher_lines"]), 16)  # 12 issued + 4 draft
        self.assertEqual(snap["stock"][0]["recorded_cost_paise"], "136001")
        self.assertEqual(snap["stock"][0]["photo"]["status"], "NOT_RECORDED")
        self.assertEqual(sum(x["custody"] == "WITH_PARTY" for x in snap["stock"]), 5)

    def test_all_movement_tags_exist_in_catalogue(self):
        snap=build_fictional_snapshot()
        tags={row["tag"] for row in snap["stock"]}
        self.assertTrue(all(row["tag"] in tags for row in snap["movements"]))
        self.assertTrue(all(row["tag"] in tags for row in snap["voucher_lines"] if row["tag"]))

    def test_no_fake_dates_or_verified_sources(self):
        snap=build_fictional_snapshot()
        for event in snap["movements"]:
            self.assertNotIn("created_at",event)
            self.assertTrue(event["source_ref"].startswith("FICTIONAL-"))
        for item in snap["stock"]:
            self.assertIsNone(item["gross_g"])
            self.assertIsNone(item["purity"])
            self.assertIsNone(item["location"])

    def test_generated_file_is_outside_existing_erp_path(self):
        self.assertEqual(OUTPUT.name,"pilot-data.json")
        self.assertEqual(OUTPUT.parent.name,"public")
        self.assertTrue("v2" in OUTPUT.parts)
        # Creation is only via disposable DB fixture. Never read the real
        # SMD_DB_PATH or local application stock directory.


if __name__=="__main__":
    unittest.main()
