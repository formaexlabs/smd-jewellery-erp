"""No database, price feed or ERP posting. Run: python -m unittest -v v2.tests.test_trade_contracts"""
import unittest
from decimal import Decimal as D
from dataclasses import replace
from v2.core.trade_contracts import (
 BookUnit, DiamondParcel, JournalLine, MetalStageEvidence, Origin, TradeError,
 merge_parcels, split_parcel, verify_journal_draft,
)


def p(id,pcs,ct,cost,origin=Origin.NATURAL,owner='SMD',holder='SMD'):
 return DiamondParcel(id,owner,holder,origin,pcs,D(ct),cost)

class TradeContractTests(unittest.TestCase):
 def test_split_conserves_pieces_carats_cost_and_retires_parent(self):
  one=p('P-1',20,'10.5000',100000)
  tx=split_parcel(one,[p('P-2',9,'4.5000',40000),p('P-3',11,'6.0000',60000)],evidence_ref='SPLIT-101')
  self.assertEqual(tx.retired_parents,('P-1',));self.assertEqual(len(tx.new_children),2)
  self.assertEqual(sum(x.pieces for x in tx.new_children),20)
 def test_split_rejects_missing_carat(self):
  with self.assertRaises(TradeError):split_parcel(p('P1',20,'10.5000',100000),[p('P2',9,'4.5000',40000),p('P3',11,'5.9999',60000)],evidence_ref='S')
 def test_split_rejects_cost_loss(self):
  with self.assertRaises(TradeError):split_parcel(p('P1',20,'10.5000',100000),[p('P2',9,'4.5000',40000),p('P3',11,'6.0000',59999)],evidence_ref='S')
 def test_split_rejects_duplicate_child_id(self):
  with self.assertRaises(TradeError):split_parcel(p('P1',20,'10.5000',100000),[p('P2',9,'4.5000',40000),p('P2',11,'6.0000',60000)],evidence_ref='S')
 def test_split_rejects_origin_or_holder_change(self):
  with self.assertRaises(TradeError):split_parcel(p('P1',20,'10.5000',100000),[p('P2',9,'4.5000',40000,Origin.LAB_GROWN),p('P3',11,'6.0000',60000)],evidence_ref='S')
 def test_merge_retires_both_parents(self):
  tx=merge_parcels([p('A',3,'0.2500',1000),p('B',7,'0.7500',2000)],p('C',10,'1.0000',3000),evidence_ref='MERGE-1')
  self.assertEqual(tx.retired_parents,('A','B'))
 def test_merge_rejects_mixed_origin(self):
  with self.assertRaises(TradeError):merge_parcels([p('A',3,'0.2500',1000),p('B',7,'0.7500',2000,Origin.LAB_GROWN)],p('C',10,'1.0000',3000),evidence_ref='M')
 def test_merge_rejects_duplicate_parent_id(self):
  with self.assertRaises(TradeError):merge_parcels([p('A',3,'0.2500',1000),p('A',7,'0.7500',2000)],p('C',10,'1.0000',3000),evidence_ref='M')
 def test_rejects_float_in_carats(self):
  with self.assertRaises(TradeError):DiamondParcel('A','SMD','SMD',Origin.NATURAL,1,0.25,1000)
 def test_rejects_false_origin(self):
  with self.assertRaises(TradeError):DiamondParcel('A','SMD','SMD','Natural',1,D('0.25'),1000)
 def test_rejects_five_place_carat_precision(self):
  with self.assertRaises(TradeError):p('P1',1,'0.00001',100)
 def test_balanced_inr_and_gold_are_independent(self):
  j=verify_journal_draft('PUR-1',[
   JournalLine('CASH',BookUnit.INR,'DR',D('100.00')),
   JournalLine('PAYABLE',BookUnit.INR,'CR',D('100.00')),
   JournalLine('GOLD_ON_HAND',BookUnit.GOLD_FINE_GRAM,'DR',D('10.2500')),
   JournalLine('GOLD_FROM_SUPPLIER',BookUnit.GOLD_FINE_GRAM,'CR',D('10.2500'))])
  self.assertTrue(j.requires_human_posting)
 def test_cross_unit_offset_cannot_balance(self):
  with self.assertRaises(TradeError):verify_journal_draft('BAD-1',[
   JournalLine('GOLD',BookUnit.GOLD_FINE_GRAM,'DR',D('2.0000')),
   JournalLine('CASH',BookUnit.INR,'CR',D('2.00'))])
 def test_inr_three_decimal_places_rejected(self):
  with self.assertRaises(TradeError):JournalLine('INR',BookUnit.INR,'DR',D('0.001'))
 def test_missing_source_rejected(self):
  with self.assertRaises(TradeError):verify_journal_draft('',[
   JournalLine('A',BookUnit.INR,'DR',D('1')),
   JournalLine('B',BookUnit.INR,'CR',D('1'))])
 def test_material_reconciled_without_loss(self):
  MetalStageEvidence('BAG-1',D('24.5000'),D('24.3800'),D('0.1200'),D('0')).reconcile()
 def test_material_loss_requires_evidence_approval(self):
  with self.assertRaises(TradeError):MetalStageEvidence('BAG-1',D('24.5000'),D('24.3800'),D('0.0600'),D('0.0600')).reconcile()
 def test_material_loss_with_evidence_reconciles(self):
  MetalStageEvidence('BAG-1',D('24.5000'),D('24.3800'),D('0.0600'),D('0.0600'),'QC-1','SUPERVISOR').reconcile()
 def test_material_undocumented_shortage_rejected(self):
  with self.assertRaises(TradeError):MetalStageEvidence('BAG-1',D('24.5000'),D('24.3800'),D('0.0600'),D('0.0100'),'QC-1','SUPERVISOR').reconcile()

if __name__=='__main__': unittest.main()
