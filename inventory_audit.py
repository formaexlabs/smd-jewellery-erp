"""Read-only integrity audit for SMD desktop stock, custody and financial journals.

Reports exceptions; never changes stock, ownership, weights, or vouchers.
Usage: python inventory_audit.py [--db path] [--json]
"""
from __future__ import annotations
import argparse
import json
import sqlite3
from collections import defaultdict
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
from recovery import local_source_paths, RecoveryError, _healthy_sqlite


def audit_database(database: Path) -> dict:
    db_path = Path(database).expanduser().resolve()
    if not db_path.is_file():
        raise RecoveryError('No SMD inventory database was found')
    # A repair audit diagnoses orphaned references; backup and restore still
    # require fully valid relationships. Damaged SQLite pages or missing core
    # ERP tables continue to stop the audit immediately.
    _healthy_sqlite(db_path, allow_broken_references=True)
    issues = []
    def issue(code, tag, detail):
        issues.append({'code': code, 'tag': tag, 'detail': detail})
    with sqlite3.connect(db_path.as_uri() + '?mode=ro', uri=True) as db:
        db.row_factory = sqlite3.Row
        # PRAGMA foreign_key_check is read-only and catches orphaned vouchers,
        # image records, parts, orders and stock even when SQLite's FK switch
        # was disabled by a historical import or external editing tool.
        fk_issues = list(db.execute('PRAGMA foreign_key_check'))
        for table, rowid, parent, constraint in fk_issues:
            issue('BROKEN_FOREIGN_KEY', str(table) + ':' + str(rowid),
                  f'Expected parent table {parent}; foreign-key index {constraint}')
        items = [dict(x) for x in db.execute('''SELECT i.*,l.kind AS location_kind
          FROM items i LEFT JOIN locations l ON l.id=i.location_id ORDER BY i.tag''')]
        for item in items:
            if item['location_kind'] is None:
                issue('UNKNOWN_STOCK_LOCATION',item['tag'],
                      'Stock tag refers to a missing physical or external location')
        # Component values must reconcile to each physical tag. Metal fineness is
        # not a sale/wastage allowance; stone carats are kept in separate units.
        components = defaultdict(list)
        for row in db.execute('SELECT * FROM components ORDER BY item_id,id'):
            components[row['item_id']].append(dict(row))
        def quantity(value):
            try:
                result = Decimal(str(value))
                if not result.is_finite() or result < 0 or result != result.quantize(Decimal('0.0001')):
                    raise InvalidOperation()
                return result
            except (InvalidOperation, ValueError, TypeError):
                return None
        reservations = defaultdict(list)
        for row in db.execute('''SELECT r.item_id,r.order_id,o.status FROM item_reservations r
          JOIN sales_orders o ON o.id=r.order_id'''):
            reservations[row['item_id']].append(dict(row))
        custody = defaultdict(list)
        for row in db.execute('''SELECT c.item_id,c.id,d.to_party_id FROM party_custody_lines c
          JOIN party_custody_documents d ON d.id=c.document_id WHERE c.status='OUTSTANDING' '''):
            custody[row['item_id']].append(dict(row))
        jobs = defaultdict(list)
        for row in db.execute("SELECT item_id,party_id FROM job_bags WHERE status='ISSUED'"):
            jobs[row['item_id']].append(dict(row))
        production = defaultdict(list)
        for row in db.execute("SELECT item_id,order_no FROM production_orders WHERE status='OPEN'"):
            production[row['item_id']].append(row['order_no'])
        for item in items:
            tag = item['tag']; ident = item['id']; state = item['custody']
            reserved = reservations[ident]; held = custody[ident]; active_jobs = jobs[ident]
            gross = quantity(item['gross_g'])
            fine_weight = quantity(item['fine_g'])
            diamonds = quantity(item['diamond_ct'])
            purity = quantity(item['purity'])
            if any(x is None for x in (gross, fine_weight, diamonds, purity)) or purity > 100:
                issue('INVALID_ITEM_QUANTITY',tag,'Invalid gross/fine weight, diamond carats or purity')
            else:
                if fine_weight > gross:
                    issue('FINE_EXCEEDS_GROSS',tag,'Recorded fine weight exceeds gross weight')
                if item['metal'] == 'NONE' and not components[ident] and fine_weight != 0:
                    issue('NONMETAL_FINE_WEIGHT',tag,'Item without metal/components has nonzero fine weight')
            if components[ident]:
                sum_fine = Decimal(0); sum_metal_gross = Decimal(0)
                sum_diamond = Decimal(0); sum_gemstone = Decimal(0)
                valid_components = True
                for comp in components[ident]:
                    c_gross = quantity(comp['gross_g']); c_fine = quantity(comp['fine_g'])
                    c_purity = quantity(comp['purity']); c_carats = quantity(comp['carats'])
                    if (any(x is None for x in (c_gross,c_fine,c_purity,c_carats))
                            or c_purity > 100):
                        issue('INVALID_COMPONENT_QUANTITY',tag,'Component '+comp['id']+' contains an invalid weight, purity or carat quantity')
                        valid_components = False
                        continue
                    if comp['type'] == 'METAL':
                        if comp['metal'] not in ('GOLD','SILVER','PLATINUM') or c_carats:
                            issue('INVALID_METAL_COMPONENT',tag,'Metal component has an invalid metal or stone carats')
                        expected_fine = (c_gross*c_purity/Decimal(100)).quantize(Decimal('0.0001'),rounding=ROUND_HALF_UP)
                        if c_fine != expected_fine:
                            issue('COMPONENT_FINE_MISMATCH',tag,'Stored component fine grams disagree with gross weight and purity')
                        sum_fine += expected_fine; sum_metal_gross += c_gross
                    else:
                        if c_fine or c_purity or comp['metal'] not in ('NONE',None):
                            issue('INVALID_STONE_COMPONENT',tag,'Nonmetal component contains metal fine weight or purity')
                        if comp['type'] == 'DIAMOND':
                            sum_diamond += c_carats
                        elif comp['type'] == 'GEMSTONE':
                            sum_gemstone += c_carats
                        elif c_carats:
                            issue('INVALID_OTHER_COMPONENT',tag,'Other component contains stone carats')
                if valid_components:
                    if fine_weight is not None and sum_fine != fine_weight:
                        issue('ITEM_FINE_MISMATCH',tag,'Item fine weight does not match its individual metal components')
                    if diamonds is not None and sum_diamond != diamonds:
                        issue('ITEM_DIAMOND_MISMATCH',tag,'Item diamond carats do not match its diamond components')
                    if gross is not None and (sum_metal_gross+(sum_diamond+sum_gemstone)/Decimal(5)) > gross+Decimal('0.0001'):
                        issue('COMPONENT_GROSS_EXCEEDED',tag,'Metal and gemstone components exceed total gross jewellery weight')
            if item['kind'] == 'JEWELLERY' and item['pieces'] != 1:
                issue('MULTI_PIECE_JEWELLERY',tag,'Finished jewellery requires one unique tag per piece')
            if state == 'OWN_STOCK' and (item['ownership'] != 'OWNED' or
                   item['location_kind'] == 'EXTERNAL' or item['custodian_party_id'] is not None):
                issue('OWN_STOCK_INCONSISTENT',tag,'Company stock has conflicting owner, site or holder')
            if state == 'SOLD' and (item['ownership'] != 'THIRD_PARTY' or
                   item['location_kind'] != 'EXTERNAL'):
                issue('SOLD_STATE_INCONSISTENT',tag,'Sold item ownership/location does not agree')
            if len(held) > 1:
                issue('MULTIPLE_OUTSTANDING_HOLDERS',tag,'More than one active custody record')
            if held:
                if (state != 'JANGAD_OUT' or item['ownership'] != 'OWNED' or
                     item['custodian_party_id'] != held[0]['to_party_id'] or
                     item['location_kind'] != 'EXTERNAL'):
                    issue('PARTY_CUSTODY_INCONSISTENT',tag,'Current holder differs from outstanding custody voucher')
            elif state == 'JANGAD_OUT':
                issue('UNLINKED_JANGAD',tag,'Outgoing Jangad item lacks an active custody voucher')
            if len(active_jobs) > 1:
                issue('MULTIPLE_ARTISAN_JOBS',tag,'More than one open job bag for the same piece')
            if active_jobs:
                if state != 'AT_KARIGAR' or item['custodian_party_id'] != active_jobs[0]['party_id']:
                    issue('KARIGAR_CUSTODY_INCONSISTENT',tag,'Open job bag does not match recorded artisan')
            elif state == 'AT_KARIGAR':
                issue('UNLINKED_KARIGAR',tag,'Artisan custody lacks an active job bag')
            if reserved:
                if len(reserved) > 1 or any(r['status'] != 'CONFIRMED' for r in reserved):
                    issue('RESERVATION_ORDER_INCONSISTENT',tag,'Reservation not linked to one confirmed order')
                if state != 'OWN_STOCK' or item['ownership'] != 'OWNED' or held or active_jobs:
                    issue('RESERVATION_STOCK_INCONSISTENT',tag,'Reserved item is not available in company stock')
            if production[ident] and (state != 'OWN_STOCK' or reserved or held or active_jobs):
                issue('PRODUCTION_CONFLICT',tag,'Open production conflicts with another stock commitment')
        # Journal totals must balance separately in every unit. Never add INR and grams.
        running = defaultdict(lambda: Decimal(0))
        line_counts = defaultdict(int)
        # Preserve orphaned ledger lines when diagnosing broken references:
        # they still count toward voucher completeness and arithmetic totals.
        # The foreign-key check above reports the missing account separately.
        for row in db.execute('''SELECT l.voucher_id,l.unit,l.side,l.amount,
          a.unit AS account_unit FROM ledger_lines l LEFT JOIN ledger_accounts a
          ON a.id=l.account_id ORDER BY l.voucher_id,l.id'''):
            key = (row['voucher_id'], row['unit'])
            line_counts[row['voucher_id']] += 1
            if row['account_unit'] is not None and row['unit'] != row['account_unit']:
                issue('JOURNAL_UNIT_MISMATCH',row['voucher_id'],
                      'Ledger line unit disagrees with its account denomination')
            if row['side'] not in ('DR','CR'):
                issue('BAD_JOURNAL_SIDE',row['voucher_id'],'Ledger line has an invalid debit/credit direction')
                continue
            try:
                amount = Decimal(row['amount'])
                if not amount.is_finite() or amount <= 0:
                    raise InvalidOperation()
                running[key] += amount if row['side'] == 'DR' else -amount
            except (InvalidOperation, TypeError):
                issue('BAD_JOURNAL_AMOUNT',row['voucher_id'],'Invalid ledger amount')
        for row in db.execute('SELECT id FROM ledger_vouchers'):
            if line_counts[row['id']] < 2:
                issue('INCOMPLETE_VOUCHER',row['id'],'Posted voucher has fewer than two journal lines')
        for (voucher_id,unit),difference in running.items():
            if difference:
                issue('UNBALANCED_VOUCHER',voucher_id,f'{unit}: debit/credit difference {difference}')
        item_count = len(items)
    return {'database': str(db_path), 'items_checked': item_count,
            'issues_count': len(issues), 'issues': issues, 'read_only': True}


def main():
    parser = argparse.ArgumentParser(description='Read-only inventory and ledger consistency check')
    parser.add_argument('--db',type=Path,help='SMD SQLite database; defaults to the desktop application data directory')
    parser.add_argument('--json',action='store_true',help='Output machine-readable diagnostics')
    args = parser.parse_args()
    database, _ = local_source_paths(args.db)
    try:
        report = audit_database(database)
    except RecoveryError as exc:
        parser.exit(2, 'Cannot inspect stock database: '+str(exc)+'\n')
    if args.json:
        print(json.dumps(report,indent=2))
    else:
        print(f"Checked {report['items_checked']} unique stock records. {report['issues_count']} exception(s).")
        for problem in report['issues'][:100]:
            print(f"- {problem['code']} [{problem['tag']}]: {problem['detail']}")
        if len(report['issues']) > 100:
            print('Additional exceptions omitted; use --json to review all')
        print('Read-only audit: no stock records or ledger entries were changed.')
    if report['issues_count']:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
