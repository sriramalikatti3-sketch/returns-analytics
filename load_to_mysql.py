"""One-time: copy the project's CSV files into MySQL.
Usage:  DB_URL="mysql+pymysql://USER:PASSWORD@localhost:3306/retail" python load_to_mysql.py
(Create the database first:  CREATE DATABASE retail CHARACTER SET utf8mb4;)
"""
import os, sys
import pandas as pd
from sqlalchemy import create_engine

url = os.environ.get("DB_URL") or sys.exit("Set DB_URL first.")
eng = create_engine(url)
here = os.path.dirname(os.path.abspath(__file__))
files = {  # table: (path, date columns)
    "cleaned_transactions": ("data/cleaned_transactions.csv", ["InvoiceDate"]),
    "sales_transactions": ("data/sales_transactions.csv", ["InvoiceDate"]),
    "cancellation_transactions": ("data/cancellation_transactions.csv", ["InvoiceDate"]),
    "product_features": ("data/product_features.csv", []),
    "integrated_customer_ml_results": ("data/integrated_customer_ml_results.csv", []),
    "customer_cluster_profile": ("customer_cluster_profile.csv", []),
    "kmeans_silhouette_results": ("kmeans_silhouette_results.csv", []),
    "monthly_sales": ("monthly_sales.csv", ["InvoiceDate"]),
    "monthly_cancellations": ("monthly_cancellations.csv", ["InvoiceDate"]),
}
for table, (rel, dates) in files.items():
    df = pd.read_csv(os.path.join(here, rel), parse_dates=dates, dtype={"StockCode": str} if "StockCode" in pd.read_csv(os.path.join(here, rel), nrows=0).columns else None)
    df.to_sql(table, eng, if_exists="replace", index=False, chunksize=20000)
    print(f"{table}: {len(df):,} rows")
