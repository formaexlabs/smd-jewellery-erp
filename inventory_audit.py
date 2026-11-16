"""Read-only integrity audit for SMD desktop stock, custody and financial journals.

Reports exceptions; never changes stock, ownership, weights, or vouchers.
Usage: python inventory_audit.py [--db path] [--json]
"""
from __future__ import annotations
import argparse
import json
import sqlite3
from collections import defaultdict
from decimal import Decimal, InvalidOperation
from pathlib import Path
from recovery import local_source_paths, RecoveryError, _healthy_sqlite


def audit_database(database: Path) -> dict:
    db_path = Path(database).expanduser().resolve()
    if not db_path.is_file():
        raise RecoveryError('No SMD inventory database was found')
    _healthy_sqlite(db_path)
    issues = []
    def issue(code, tag, detail):
        issues.append({'code': code, 'tag': tag, 'detail': detail})
    with sqlite3.connect(db_path.as_uri() + '?mode=ro', uri=True) as db:
        db.row_factory = sqlite3.Row
        items = [dict(x) for x in db.execute('''SELECT i.*,l.kind AS location_kind
          FROM items i JOIN locations l ON l.id=i.location_id ORDER BY i.tag''')]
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
        for row in db.execute('''SELECT l.voucher_id,l.unit,l.side,l.amount
          FROM ledger_lines l ORDER BY l.voucher_id,l.id'''):
            key = (row['voucher_id'], row['unit'])
            try:
                amount = Decimal(row['amount'])
                if not amount.is_finite() or amount <= 0:
                    raise InvalidOperation()
                running[key] += amount if row['side'] == 'DR' else -amount
            except (InvalidOperation, TypeError):
                issue('BAD_JOURNAL_AMOUNT',row['voucher_id'],'Invalid ledger amount')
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
