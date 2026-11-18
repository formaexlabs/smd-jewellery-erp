"""Golden tests for SMD v2 domain experiments. Never mutate the legacy ERP."""
import unittest
from decimal import Decimal
from v2.core.domain import (
    DomainError, ItemKind, Jangad, Quantity, StockItem, Unit,
    issue_returnable_jangad, receive_jangad_return,
)


def sample_stock(total=50):
    return {
        f"TAG-{i:04d}": StockItem(
            tag=f"TAG-{i:04d}", kind=ItemKind.JEWELLERY,
            owner_id="SMD", holder_id="SMD",
            recorded_cost_paise=123456,
            gross_grams=Decimal("5.2500"), fine_gold_grams=Decimal("4.8075"),
            diamond_carats=Decimal("0.5000"),
        )
        for i in range(1, total + 1)
    }


class StockContractTests(unittest.TestCase):
    def test_returnable_jangad_50_issued_45_returned_5_outstanding(self):
        original = sample_stock()
        out, voucher = issue_returnable_jangad(
            original, voucher_id="JNG-100", party_id="RAJESH",
            selected_tags=list(original), owner_id="SMD"
        )
        self.assertEqual(len(voucher.outstanding_tags), 50)
        self.assertEqual(voucher.commercial_charge_paise, 0)
        self.assertEqual({x.holder_id for x in out.values()}, {"RAJESH"})
        self.assertEqual({x.owner_id for x in out.values()}, {"SMD"})
        self.assertEqual(original["TAG-0001"].holder_id, "SMD")
        returned, voucher = receive_jangad_return(
            out, voucher, list(original)[:45], owner_id="SMD"
        )
        self.assertEqual(len(voucher.outstanding_tags), 5)
        self.assertEqual(len(voucher.returned_tags), 45)
        self.assertEqual({x.holder_id for x in list(returned.values())[:45]}, {"SMD"})
        self.assertEqual({x.holder_id for x in list(returned.values())[45:]}, {"RAJESH"})
        for tag, new in returned.items():
            self.assertEqual(new.owner_id, original[tag].owner_id)
            self.assertEqual(new.recorded_cost_paise, original[tag].recorded_cost_paise)
            self.assertEqual(new.fine_gold_grams, original[tag].fine_gold_grams)
            self.assertEqual(new.diamond_carats, original[tag].diamond_carats)

    def test_reject_duplicate_issue(self):
        with self.assertRaises(DomainError):
            issue_returnable_jangad(sample_stock(),voucher_id="J",party_id="P",
                                    selected_tags=["TAG-0001","TAG-0001"],owner_id="SMD")

    def test_reject_unknown_item(self):
        with self.assertRaises(DomainError):
            issue_returnable_jangad(sample_stock(),voucher_id="J",party_id="P",
                                    selected_tags=["MISSING"],owner_id="SMD")

    def test_reject_reissue_while_with_party(self):
        out, _=issue_returnable_jangad(sample_stock(),voucher_id="J",party_id="P",
                                    selected_tags=["TAG-0001"],owner_id="SMD")
        with self.assertRaises(DomainError):
            issue_returnable_jangad(out,voucher_id="J2",party_id="Q",
                                    selected_tags=["TAG-0001"],owner_id="SMD")

    def test_reject_duplicate_or_unissued_return(self):
        out, voucher=issue_returnable_jangad(sample_stock(),voucher_id="J",party_id="P",
                                          selected_tags=["TAG-0001"],owner_id="SMD")
        with self.assertRaises(DomainError):
            receive_jangad_return(out,voucher,["TAG-0002"],owner_id="SMD")
        returned, voucher=receive_jangad_return(out,voucher,["TAG-0001"],owner_id="SMD")
        with self.assertRaises(DomainError):
            receive_jangad_return(returned,voucher,["TAG-0001"],owner_id="SMD")

    def test_quantity_units_never_mix(self):
        self.assertEqual((Quantity(Decimal("1.2500"),Unit.GRAM)+Quantity(Decimal("0.7500"),Unit.GRAM)).value,Decimal("2.0000"))
        with self.assertRaises(DomainError):
            _=Quantity(Decimal("1"),Unit.GRAM)+Quantity(Decimal("1"),Unit.CARAT)
        with self.assertRaises(DomainError):
            Quantity(1.25,Unit.GRAM)

    def test_fine_gold_is_not_inferred_from_mixed_gross(self):
        item=sample_stock(1)["TAG-0001"]
        self.assertEqual(item.fine_gold_grams,Decimal("4.8075"))
        self.assertNotEqual(item.fine_gold_grams,item.gross_grams * Decimal(".916"))

    def test_reject_float_or_negative_value(self):
        with self.assertRaises(DomainError):
            StockItem(tag="X",kind=ItemKind.JEWELLERY,owner_id="SMD",holder_id="SMD", recorded_cost_paise=0,gross_grams=5.25)
        with self.assertRaises(DomainError):
            StockItem(tag="X",kind=ItemKind.JEWELLERY,owner_id="SMD",holder_id="SMD", recorded_cost_paise=-1)

    def test_return_custody_conflict_rollback(self):
        stock, voucher=issue_returnable_jangad(sample_stock(),voucher_id="J",party_id="P",selected_tags=["TAG-0001"],owner_id="SMD")
        bad=dict(stock)
        bad["TAG-0001"]=StockItem(tag="TAG-0001",kind=ItemKind.JEWELLERY,owner_id="SMD",holder_id="OTHER",recorded_cost_paise=123456)
        with self.assertRaises(DomainError):
            receive_jangad_return(bad,voucher,["TAG-0001"],owner_id="SMD")
        self.assertEqual(bad["TAG-0001"].holder_id,"OTHER")


if __name__ == "__main__":
    unittest.main()
