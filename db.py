"""Optional MySQL source. If the DB_URL environment variable is set, tables are read from
the database; otherwise the original CSV files are read exactly as before.

    DB_URL="mysql+pymysql://USER:PASSWORD@HOST:3306/retail"

Table name = CSV file name without ".csv" (e.g. data/sales_transactions.csv -> sales_transactions).
"""
import os
import pandas as pd

DB_URL = os.environ.get("DB_URL")
_engine = None


def read_table(path, parse_dates=None, dtype=None, **_):
    if not DB_URL:
        return pd.read_csv(path, parse_dates=parse_dates, dtype=dtype)
    global _engine
    if _engine is None:
        from sqlalchemy import create_engine
        _engine = create_engine(DB_URL, pool_pre_ping=True)
    table = os.path.splitext(os.path.basename(path))[0]
    out = pd.read_sql_query(f"SELECT * FROM `{table}`", _engine, parse_dates=parse_dates)
    if dtype:
        out = out.astype({k: v for k, v in dtype.items() if k in out.columns})
    return out
