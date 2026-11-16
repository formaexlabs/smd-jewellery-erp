#!/usr/bin/env python3
"""Explicit, one-time SQLite -> *empty dedicated* SMD PostgreSQL import.

Never operates on Bankverto or performs deletion/overwrite. Dry run by default.
Requires SMD_DATABASE_URL in the environment for --apply.
"""
from __future__ import annotations
import argparse
import os
import sqlite3
import sys
from pathlib import Path

TABLES = [
    'users','sessions','parties','locations','items','components','movements',
    'job_bags','audit_events','stock_counts','stock_count_expected','stock_scans',
    'diamond_profiles','sales_orders','sales_order_lines','item_reservations',
    'ledger_accounts','ledger_vouchers','ledger_lines','purchase_receipts',
    'sales_invoices','sales_invoice_items',
]
DEFAULT_LOCATIONS = {'vault-main','karigar-external','dispatch-external'}


def run():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sqlite_path',type=Path)
    parser.add_argument('--apply',action='store_true',help='Import into an EMPTY dedicated SMD database; requires SMD_DATABASE_URL')
    args=parser.parse_args()
    if not args.sqlite_path.is_file():
        parser.error('SQLite source not found')
    with sqlite3.connect(f'file:{args.sqlite_path.resolve()}?mode=ro',uri=True) as source:
        source.row_factory=sqlite3.Row
        existing={r['name'] for r in source.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        transfers=[]
        for table in TABLES:
            if table not in existing:
                continue
            rows=[dict(r) for r in source.execute(f'SELECT * FROM {table}')]
            if rows:
                transfers.append((table,rows))
        for table,rows in transfers:
            print(f'{table}: {len(rows)} rows')
        if not args.apply:
            print('DRY RUN: no cloud connection or import performed. Use --apply only after checking a NEW SMD project.')
            return
        if not os.getenv('SMD_DATABASE_URL'):
            parser.error('--apply requires SMD_DATABASE_URL for the separate SMD database')
        sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
        from postgres_adapter import connect
        with connect() as target:
            try:
                target.execute('BEGIN ISOLATION LEVEL SERIALIZABLE')
                # Empty destination contract; only predefined empty-schema location rows may exist.
                for table in TABLES:
                    if table=='locations':
                        others=target.execute("SELECT id FROM locations WHERE id NOT IN (%s,%s,%s)",
                                              tuple(DEFAULT_LOCATIONS)).fetchall()
                        if others:
                            raise RuntimeError('Target already contains custom locations; import cancelled')
                    elif target.execute(f'SELECT 1 FROM {table} LIMIT 1').fetchone():
                        raise RuntimeError(f'Target table {table} is not empty; import cancelled')
                for table,rows in transfers:
                    columns=list(rows[0])
                    names=','.join('"'+c+'"' for c in columns)
                    placeholders=','.join(['?']*len(columns))
                    query=f'INSERT INTO {table}({names}) VALUES({placeholders})'
                    if table=='locations':
                        query+=' ON CONFLICT (id) DO NOTHING'
                    for row in rows:
                        target.execute(query,tuple(row[c] for c in columns))
                target.execute('COMMIT')
                print('Import complete; all source rows inserted in one database transaction.')
            except Exception:
                target.execute('ROLLBACK')
                raise

if __name__=='__main__':
    run()
