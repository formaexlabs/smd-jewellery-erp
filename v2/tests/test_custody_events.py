"""Tests source-evidence custody invariants, not database integration."""
import unittest
from dataclasses import dataclass
from v2.core.custody_events import CustodyEvent, CustodyError, replay_custody


@dataclass(frozen=True)
class SampleArticle:
    tag: str
    owner_id: str = "SMD"
    holder_id: str = "SMD"
    recorded_cost_paise: int = 14500000
    fine_grams: str = "4.8075"
    diamond_ct: str = "0.5000"


def sample_book(n=50):
    return {f"RNG-{i:04d}": SampleArticle(f"RNG-{i:04d}") for i in range(1, n + 1)}


def issue(tag, idx, voucher="JNG-0078", to="Rajesh Jewellers"):
    return CustodyEvent(f"EV-I-{idx}", voucher, "ISSUE", tag, "SMD", "SMD", to, "SIGNED-MEMO")


def receive(tag, idx, voucher="JNG-0078", source="SIGNED-RETURN"):
    return CustodyEvent(f"EV-R-{idx}", voucher, "RETURN", tag, "SMD", "Rajesh Jewellers", "SMD", source)


class CustodyEvidenceTests(unittest.TestCase):
    def test_50_issue_45_return_5_outstanding(self):
        opening = sample_book()
        issues = [issue(tag, i) for i, tag in enumerate(opening, 1)]
        returns = [receive(tag, i) for i, tag in enumerate(list(opening)[:45], 1)]
        result = replay_custody(opening, [*issues, *returns])
        self.assertEqual(len(result.outstanding("JNG-0078")), 5)
        self.assertEqual(result.outstanding("JNG-0078"), tuple(list(opening)[45:]))
        self.assertEqual(len(result.accepted_event_ids), 95)
        for tag, original in opening.items():
            actual = result.items[tag]
            self.assertEqual(actual.owner_id, original.owner_id)
            self.assertEqual(actual.recorded_cost_paise, original.recorded_cost_paise)
            self.assertEqual(actual.fine_grams, original.fine_grams)
            self.assertEqual(actual.diamond_ct, original.diamond_ct)
            self.assertEqual(actual.holder_id, "SMD" if tag not in result.outstanding("JNG-0078") else "Rajesh Jewellers")
        self.assertEqual(opening["RNG-0001"].holder_id, "SMD")

    def test_opening_book_rejects_case_insensitive_duplicate_tags(self):
        a = SampleArticle("RNG-0001")
        b = SampleArticle("rng-0001")
        with self.assertRaises(CustodyError): replay_custody({a.tag: a, b.tag: b}, [])

    def test_idempotent_duplicate_event(self):
        original = sample_book(1)
        e = issue("RNG-0001", 1)
        result = replay_custody(original, [e, e])
        self.assertEqual(result.accepted_event_ids, (e.event_id,))
        self.assertEqual(result.outstanding("JNG-0078"), ("RNG-0001",))

    def test_conflicting_duplicate_key_blocked(self):
        e = issue("RNG-0001", 1)
        bad = CustodyEvent(e.event_id, e.voucher_id, "ISSUE", e.tag, e.owner_id, e.from_holder, "Another Party", e.source_ref)
        with self.assertRaises(CustodyError): replay_custody(sample_book(1), [e, bad])

    def test_return_without_issue_blocked(self):
        with self.assertRaises(CustodyError): replay_custody(sample_book(1), [receive("RNG-0001", 1)])

    def test_unknown_tag_blocked(self):
        with self.assertRaises(CustodyError): replay_custody(sample_book(1), [issue("NOT-RECORDED", 1)])

    def test_reissue_while_outstanding_blocked(self):
        e = issue("RNG-0001", 1)
        e2 = CustodyEvent("EV-I-2", "JNG-NEW", "ISSUE", "RNG-0001", "SMD", "Rajesh Jewellers", "Different Party", "SIGNED-MEMO")
        with self.assertRaises(CustodyError): replay_custody(sample_book(1), [e, e2])

    def test_incorrect_owner_or_holder_blocked(self):
        with self.assertRaises(CustodyError): replay_custody(sample_book(1), [CustodyEvent("X", "JNG", "ISSUE", "RNG-0001", "OTHER", "SMD", "Rajesh Jewellers", "S")])

    def test_wrong_voucher_return_blocked(self):
        wrong = receive("RNG-0001", 2, voucher="OTHER-VOUCHER")
        with self.assertRaises(CustodyError): replay_custody(sample_book(1), [issue("RNG-0001", 1), wrong])

    def test_wrong_party_return_blocked(self):
        wrong = CustodyEvent("R", "JNG-0078", "RETURN", "RNG-0001", "SMD", "Another Party", "SMD", "SIGNED-RETURN")
        with self.assertRaises(CustodyError): replay_custody(sample_book(1), [issue("RNG-0001", 1), wrong])

    def test_double_return_blocked(self):
        with self.assertRaises(CustodyError): replay_custody(sample_book(1), [issue("RNG-0001", 1), receive("RNG-0001", 1), receive("RNG-0001", 2)])

    def test_charge_cannot_change_cost_or_create_sale(self):
        with self.assertRaises(CustodyError): CustodyEvent("X", "JNG", "ISSUE", "RNG-0001", "SMD", "SMD", "Rajesh Jewellers", "SIGNED", 100)
        result = replay_custody(sample_book(1), [issue("RNG-0001", 1)])
        self.assertFalse(hasattr(result, "journal_lines"))
        self.assertEqual(result.items["RNG-0001"].recorded_cost_paise, 14500000)

    def test_missing_evidence_blocked(self):
        with self.assertRaises(CustodyError): CustodyEvent("X", "JNG", "ISSUE", "RNG-0001", "SMD", "SMD", "Rajesh Jewellers", "")

    def test_voucher_party_must_be_consistent(self):
        with self.assertRaises(CustodyError): replay_custody(sample_book(2), [issue("RNG-0001", 1), issue("RNG-0002", 2, to="Wrong Party")])

    def test_reissue_after_return_with_new_voucher(self):
        first = issue("RNG-0001", 1)
        returned = receive("RNG-0001", 1)
        second = issue("RNG-0001", 2, voucher="JNG-NEW")
        result = replay_custody(sample_book(1), [first, returned, second])
        self.assertEqual(result.outstanding("JNG-0078"), ())
        self.assertEqual(result.outstanding("JNG-NEW"), ("RNG-0001",))

if __name__ == "__main__": unittest.main()
