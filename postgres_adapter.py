"""Opt-in server-side PostgreSQL compatibility for the SMD ERP development server.

The application intentionally never gives database credentials to the browser.
A separate private `erp` schema must be initialized from sql/smd_erp_postgres.sql.
Do not use a shared Bankverto database or expose the development server to the internet.
"""
from __future__ import annotations
import sqlite3


def enabled():
    import os
    return bool(os.getenv('SMD_DATABASE_URL'))


class PostgreSQLConnection:
    def __init__(self):
        import os
        try:
            import psycopg
            from psycopg.rows import dict_row
        except ImportError as exc:
            raise RuntimeError('PostgreSQL mode requires pip install "psycopg[binary]"') from exc
        self.psycopg=psycopg
        self.conn=psycopg.connect(
            os.environ['SMD_DATABASE_URL'],autocommit=True,row_factory=dict_row,
            prepare_threshold=None,options='-c search_path=erp,public',connect_timeout=8)

    def execute(self, query, args=None):
        sql=query.strip()
        if sql.upper()=='BEGIN IMMEDIATE':
            sql='BEGIN ISOLATION LEVEL SERIALIZABLE'
        elif sql.startswith('INSERT OR IGNORE INTO '):
            sql=sql.replace('INSERT OR IGNORE INTO ', 'INSERT INTO ', 1).rstrip(';')+' ON CONFLICT DO NOTHING'
        # All source queries are constant, parameterized SQL using SQLite's `?` form.
        # No model- or user-supplied SQL is evaluated or interpolated here.
        sql=sql.replace('?', '%s')
        try:
            return self.conn.execute(sql, args or ())
        except (self.psycopg.errors.UniqueViolation,
                self.psycopg.errors.ForeignKeyViolation,
                self.psycopg.errors.CheckViolation) as exc:
            raise sqlite3.IntegrityError('Database uniqueness or relation violation') from exc

    def close(self):
        self.conn.close()

    def __enter__(self):
        return self

    def __exit__(self,typ,value,traceback):
        self.close()


def connect():
    return PostgreSQLConnection()
