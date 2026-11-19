"""Catalogue read-contract tests use only disposable fictional SQLite stock.

This pilot has no authenticated media-serving route or real photo imports.
"""
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from v2.operator.generate_demo import build_fictional_snapshot
from v2.operator.read_model import InventoryReadModel
from v2.persistence.jangad_store import JangadPilotStore, PilotArticle


class CatalogueWorkbenchTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="smd-v2-catalogue-")
        self.addCleanup(self.temp.cleanup)
        self.store = JangadPilotStore.create_new(Path(self.temp.name) / "fictional.sqlite")
        self.store.seed_fictional_tenant(
            "FIC", "OWNER", [PilotArticle("ONE-001", "SMD", 12345, "4.8075", "0.5000")]
        )
        self.reader = InventoryReadModel(self.store.path)

    def test_missing_profile_and_photo_are_explicit(self):
        item = self.reader.stock_detail("FIC", "OWNER", "ONE-001")
        self.assertIsNone(item["profile"])
        self.assertEqual(item["photo"], {"status": "NOT_RECORDED"})
        self.assertEqual(item["recorded_cost_paise"], "12345")

    def test_profile_flows_through_page_detail_and_offline_snapshot(self):
        with self.store._connection() as db:
            db.execute(
                """INSERT INTO catalogue_profiles
                (tenant_id,tag,jewellery_type,category,metal,purity,design_code,
                 stone_origin,stone_shape,stone_count)
                VALUES (?,?,?,?,?,?,?,?,?,?)""",
                ("FIC","ONE-001","DIAMOND_STUDDED","RING","GOLD","18K","DESIGN-FIC",
                 "NATURAL","ROUND",5),
            )
        for item in (
            self.reader.stock_page("FIC", "OWNER")["items"][0],
            self.reader.stock_detail("FIC", "OWNER", "ONE-001"),
            self.reader.offline_snapshot("FIC", "OWNER")["stock"][0],
        ):
            self.assertEqual(item["profile"]["category"], "RING")
            self.assertEqual(item["profile"]["metal"], "GOLD")
            self.assertEqual(item["profile"]["stone_count"], 5)
            self.assertEqual(item["fine_gold_g"], "4.8075")
            self.assertEqual(item["recorded_cost_paise"], "12345")

    def test_reject_unknown_stock_and_invalid_jewellery_class(self):
        with self.store._connection() as db:
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute(
                    "INSERT INTO catalogue_profiles(tenant_id,tag,category) VALUES (?,?,?)",
                    ("FIC","DOES-NOT-EXIST","RING"),
                )
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute(
                    "INSERT INTO catalogue_profiles(tenant_id,tag,jewellery_type) VALUES (?,?,?)",
                    ("FIC","ONE-001","UNVERIFIED-FINANCIAL-GRADE"),
                )

    def test_private_photo_manifest_not_leaked_through_static_snapshot(self):
        with self.store._connection() as db:
            db.execute(
                """INSERT INTO catalogue_photo_manifest
                (tenant_id,tag,media_id,role,sha256,mime_type,byte_length,private_storage_key)
                VALUES (?,?,?,?,?,?,?,?)""",
                ("FIC","ONE-001","MEDIA-1","PRIMARY","a"*64,"image/jpeg",2048,"PRIVATE-NEVER-EXPOSE"),
            )
        result = self.reader.offline_snapshot("FIC", "OWNER")
        self.assertEqual(result["stock"][0]["photo"], {"status": "RECORDED_PRIVATE"})
        self.assertNotIn("PRIVATE-NEVER-EXPOSE", json.dumps(result))
        with self.store._connection() as db:
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute(
                    """INSERT INTO catalogue_photo_manifest
                    (tenant_id,tag,media_id,role,sha256,mime_type,byte_length,private_storage_key)
                    VALUES (?,?,?,?,?,?,?,?)""",
                    ("FIC","ONE-001","MEDIA-2","PRIMARY","b"*64,"image/jpeg",2048,"OTHER"),
                )

    def test_generated_60_piece_fixture_has_recorded_fictional_categories(self):
        snapshot = build_fictional_snapshot()
        self.assertEqual(len(snapshot["stock"]), 60)
        plain, diamond = snapshot["stock"][0], snapshot["stock"][2]
        self.assertEqual(plain["profile"]["metal"], "GOLD")
        self.assertEqual(plain["profile"]["jewellery_type"], "PLAIN_GOLD")
        self.assertEqual(diamond["profile"]["jewellery_type"], "DIAMOND_STUDDED")
        self.assertEqual(diamond["profile"]["stone_count"], 5)
        self.assertIsNone(diamond["profile"]["certificate_number"])
        self.assertEqual(diamond["photo"]["status"], "NOT_RECORDED")


if __name__ == "__main__":
    unittest.main()
