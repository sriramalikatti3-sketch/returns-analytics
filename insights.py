"""
Read-only portfolio-level endpoints for the redesigned frontend.

Design rules
------------
* Nothing here changes an existing endpoint or response shape (main.py /
  analytics.py keep serving /api/product and /api/customer/{id} as before).
* Every number is computed from data the project already has: the monthly
  CSVs, product_features.csv, integrated_customer_ml_results.csv and the
  cluster-profile CSV produced by the notebook. No new model is trained.
* Non-product stock codes (postage, discounts, manual adjustments, fees, gift
  vouchers ...) are *categorised*, never silently dropped: they are tagged
  ``kind = "non_product"`` and excluded only from product rankings.
"""
from __future__ import annotations

import calendar
import os
import re
from functools import lru_cache

import numpy as np
import pandas as pd
from typing import Literal

from fastapi import APIRouter, Query

from db import read_table
import analytics as A  # already loads every dataset once at start-up

BASE_DIR = A.BASE_DIR
router = APIRouter(prefix="/api", tags=["insights"])

# A real catalogue item starts with a five-digit number (85123A, 15056BL ...).
# Everything else in the data (POST, D, M, C2, BANK CHARGES, AMAZONFEE, gift_*,
# DCGS*, ...) is a service / adjustment line, not a product.
_PRODUCT_CODE = re.compile(r"^\d{5}")


def is_product_code(code: str) -> bool:
    return bool(_PRODUCT_CODE.match(str(code).strip()))


def norm_code(code) -> str:
    """Normalise stock codes (85123a == 85123A)."""
    return str(code).strip().upper()


def _f(x, nd=2):
    return None if x is None or (isinstance(x, float) and np.isnan(x)) else round(float(x), nd)


def _i(x):
    return int(x)


# ---------------------------------------------------------------------------
# Loading helpers
# ---------------------------------------------------------------------------
@lru_cache(maxsize=1)
def _monthly() -> pd.DataFrame:
    sales = read_table(os.path.join(BASE_DIR, "monthly_sales.csv"), parse_dates=["InvoiceDate"])
    canc = read_table(os.path.join(BASE_DIR, "monthly_cancellations.csv"), parse_dates=["InvoiceDate"])
    s = sales.groupby("InvoiceDate")[["Units_Sold", "Sales_Value"]].sum()
    c = canc.groupby("InvoiceDate")[["Cancelled_Units", "Cancellation_Value"]].sum()
    m = s.join(c, how="outer").fillna(0).sort_index()
    return m


@lru_cache(maxsize=1)
def _products() -> pd.DataFrame:
    """product_features.csv with codes normalised and case-duplicates merged."""
    p = read_table(os.path.join(BASE_DIR, "data", "product_features.csv"), dtype={"StockCode": str}).copy()
    p["Code"] = p["StockCode"].map(norm_code)
    sums = [
        "Total_Units_Sold", "Sales_Transactions", "Gross_Sales",
        "Cancelled_Units", "Cancellation_Transactions", "Cancellation_Value",
    ]
    desc = p.dropna(subset=["Description"]).groupby("Code")["Description"].first()
    g = p.groupby("Code")[sums].sum()
    g["Description"] = desc
    g["Description"] = g["Description"].fillna("(no description)")
    g["Rate"] = np.where(g["Total_Units_Sold"] > 0, g["Cancelled_Units"] / g["Total_Units_Sold"] * 100, np.nan)
    g["Kind"] = ["product" if is_product_code(c) else "non_product" for c in g.index]
    return g.reset_index()


def _segment_labels(profile: pd.DataFrame) -> dict[int, str]:
    """Descriptive names derived *from the cluster profile itself* (not model output)."""
    out: dict[int, str] = {}
    ordered = profile.sort_values("Average_Cancellation_Rate")
    ids = [int(x) for x in ordered["Customer_Segment"]]
    if len(ids) == 2:
        out[ids[0]] = "Low-volume, low-cancellation"
        out[ids[1]] = "High-volume, higher-cancellation"
    else:  # generic fallback if K is ever changed
        for rank, sid in enumerate(ids):
            out[sid] = f"Segment {sid} (cancellation rank {rank + 1} of {len(ids)})"
    return out


@lru_cache(maxsize=1)
def _profile() -> pd.DataFrame:
    return read_table(os.path.join(BASE_DIR, "customer_cluster_profile.csv"))


# ---------------------------------------------------------------------------
# /api/overview
# ---------------------------------------------------------------------------
@lru_cache(maxsize=1)
def _overview() -> dict:
    m = _monthly()
    cust = A.customer_ml_features
    prof = _profile()
    labels = _segment_labels(prof)
    prods = _products()

    last_date = pd.Timestamp(A.df["InvoiceDate"].max())
    first_date = pd.Timestamp(A.df["InvoiceDate"].min())

    # Same rule the notebook used for "investigation" months: mean + 2 SD.
    thr = float(m["Cancelled_Units"].mean() + 2 * m["Cancelled_Units"].std())

    months = []
    for ts, row in m.iterrows():
        partial = bool(ts.year == last_date.year and ts.month == last_date.month
                       and last_date.day < calendar.monthrange(ts.year, ts.month)[1])
        sold, canc = float(row["Units_Sold"]), float(row["Cancelled_Units"])
        months.append({
            "month": ts.strftime("%Y-%m"),
            "units_sold": _i(sold),
            "cancelled_units": _i(canc),
            "sales_value": _f(row["Sales_Value"]),
            "cancellation_value": _f(row["Cancellation_Value"]),
            "cancellation_rate_percent": _f(canc / sold * 100 if sold else None),
            "spike": bool(canc > thr),
            "partial": partial,
        })

    tot_sold, tot_canc = float(m["Units_Sold"].sum()), float(m["Cancelled_Units"].sum())
    tot_sales, tot_cval = float(m["Sales_Value"].sum()), float(m["Cancellation_Value"].sum())

    # share of cancelled units that sit on non-product lines (disclosed in the UI)
    np_canc = float(prods.loc[prods["Kind"] == "non_product", "Cancelled_Units"].sum())

    # segments
    seg_rows = []
    by_seg = cust.groupby("Customer_Segment")
    canc_val_total = float(cust["Cancellation_Value"].sum())
    for _, r in prof.iterrows():
        sid = int(r["Customer_Segment"])
        sub = by_seg.get_group(sid)
        seg_rows.append({
            "segment": sid,
            "label": labels[sid],
            "customers": _i(r["Customer_Count"]),
            "customer_share_percent": _f(r["Customer_Count"] / len(cust) * 100),
            "avg_purchases": _f(r["Average_Purchases"]),
            "avg_spending": _f(r["Average_Spending"]),
            "avg_cancellations": _f(r["Average_Cancellations"]),
            "avg_cancellation_rate_percent": _f(r["Average_Cancellation_Rate"]),
            "cancellation_value": _f(sub["Cancellation_Value"].sum()),
            "cancellation_value_share_percent": _f(sub["Cancellation_Value"].sum() / canc_val_total * 100),
            "anomalies": _i((sub["Anomaly_Status"] == "Anomaly").sum()),
        })

    anom = cust[cust["Anomaly_Status"] == "Anomaly"].sort_values("Anomaly_Score", ascending=False)
    top_anoms = [{
        "customer_id": _i(r["Customer ID"]),
        "segment": _i(r["Customer_Segment"]),
        "anomaly_score": _f(r["Anomaly_Score"], 4),
        "purchase_invoices": _i(r["Purchase_Invoices"]),
        "cancellation_invoices": _i(r["Cancellation_Invoices"]),
        "cancellation_rate_percent": _f(r["Cancellation_Rate_Percent"]),
        "total_spending": _f(r["Total_Spending"]),
    } for _, r in anom.head(9).iterrows()]

    elig = prods[prods["Kind"] == "product"].sort_values("Cancelled_Units", ascending=False).head(6)

    # busiest cancellation month per product, from monthly_cancellations.csv
    mc = read_table(os.path.join(BASE_DIR, "monthly_cancellations.csv"), parse_dates=["InvoiceDate"], dtype={"StockCode": str})
    mc["Code"] = mc["StockCode"].map(norm_code)

    def _peak(code: str):
        sub = mc[mc["Code"] == code].groupby("InvoiceDate")["Cancelled_Units"].sum()
        if sub.empty:
            return None, None
        return sub.idxmax().strftime("%Y-%m"), _i(sub.max())

    top_products = []
    for _, r in elig.iterrows():
        pm, pu = _peak(r["Code"])
        top_products.append({
            "stock_code": r["Code"],
            "description": r["Description"],
            "cancelled_units": _i(r["Cancelled_Units"]),
            "units_sold": _i(r["Total_Units_Sold"]),
            "cancellation_rate_percent": _f(r["Rate"]),
            "rate_exceeds_100": bool(pd.notna(r["Rate"]) and r["Rate"] > 100),
            "share_of_all_cancelled_units_percent": _f(r["Cancelled_Units"] / tot_canc * 100),
            "peak_month": pm,
            "peak_month_cancelled_units": pu,
        })

    return {
        "meta": {
            "date_from": first_date.strftime("%Y-%m-%d"),
            "date_to": last_date.strftime("%Y-%m-%d"),
            "transactions": _i(len(A.df)),
            "countries": _i(A.df["Country"].nunique()),
            "products_with_sales": _i((prods["Total_Units_Sold"] > 0).sum()),
            "customers_scored": _i(len(cust)),
            # Isolation Forest: customers with score > 0 are the flagged ones
            "anomaly_score_min": _f(cust["Anomaly_Score"].min(), 4),
            "anomaly_score_max": _f(cust["Anomaly_Score"].max(), 4),
            "anomaly_score_threshold": 0.0,
            "spike_rule": "Cancelled units above monthly mean + 2 standard deviations",
            "spike_threshold_units": _i(thr),
        },
        "kpis": {
            "units_sold": _i(tot_sold),
            "cancelled_units": _i(tot_canc),
            "cancellation_rate_percent": _f(tot_canc / tot_sold * 100),
            "sales_value": _f(tot_sales),
            "cancellation_value": _f(tot_cval),
            "net_value": _f(tot_sales - tot_cval),
            "cancellation_value_rate_percent": _f(tot_cval / tot_sales * 100),
            "anomalous_customers": _i(len(anom)),
            "anomalous_customer_percent": _f(len(anom) / len(cust) * 100),
            "non_product_share_of_cancelled_units_percent": _f(np_canc / tot_canc * 100),
        },
        "monthly": months,
        "segments": seg_rows,
        "top_anomalies": top_anoms,
        "top_cancelled_products": top_products,
    }


@router.get("/overview")
def get_overview():
    """Portfolio KPIs, monthly trend, segment summary, top anomalies and top cancelled products."""
    return _overview()


# ---------------------------------------------------------------------------
# /api/search/suggest  (product disambiguation)
# ---------------------------------------------------------------------------
def _product_row(r) -> dict:
    rate = r["Rate"]
    return {
        "stock_code": r["Code"],
        "description": r["Description"],
        "kind": r["Kind"],
        "units_sold": _i(r["Total_Units_Sold"]),
        "cancelled_units": _i(r["Cancelled_Units"]),
        "cancellation_rate_percent": _f(rate),
        "rate_exceeds_100": bool(pd.notna(rate) and rate > 100),
    }


@router.get("/search/suggest")
def suggest_products(q: str = Query(..., max_length=100), limit: int = Query(12, ge=1, le=100)):
    """
    List the distinct products matching a code or name, best match first:
    exact code, code prefix, name starts-with, name contains. Case-insensitive,
    case-variant codes (85123a / 85123A) are already merged.
    """
    from fastapi import HTTPException

    t = q.strip()
    if not t:
        raise HTTPException(status_code=422, detail="Enter a product code or part of a product name.")
    up = t.upper()
    p = _products()
    code = p["Code"]
    desc = p["Description"].str.upper()
    exact = code == up
    prefix = code.str.startswith(up) & ~exact
    dstart = desc.str.startswith(up) & ~exact & ~prefix
    dcont = desc.str.contains(up, regex=False, na=False) & ~exact & ~prefix & ~dstart
    mask = exact | prefix | dstart | dcont
    sub = p[mask].copy()
    sub["_rank"] = np.select([exact[mask], prefix[mask], dstart[mask]], [0, 1, 2], 3)
    sub = sub.sort_values(["_rank", "Total_Units_Sold"], ascending=[True, False])
    return {
        "query": t,
        "total_matches": _i(len(sub)),
        "exact_code": bool(exact.any()),
        "results": [_product_row(r) for _, r in sub.head(limit).iterrows()],
    }


def match_info(query: str) -> dict:
    """Additive metadata for /api/product describing how the query matched."""
    t = str(query).strip()
    p = _products()
    ex = p[p["Code"] == t.upper()]
    if not ex.empty:
        return {"type": "stock_code", "matched_products": 1, "ambiguous": False, "kind": ex["Kind"].iloc[0]}
    m = p[p["Description"].str.contains(t, case=False, regex=False, na=False)]
    kinds = set(m["Kind"])
    kind = "product" if kinds == {"product"} else "non_product" if kinds == {"non_product"} else "mixed"
    return {"type": "description", "matched_products": _i(len(m)), "ambiguous": len(m) > 1, "kind": kind}


# ---------------------------------------------------------------------------
# /api/products/top-cancelled
# ---------------------------------------------------------------------------
@lru_cache(maxsize=1)
def _peaks() -> dict:
    """Busiest cancellation month per normalised stock code (from monthly_cancellations.csv)."""
    mc = read_table(os.path.join(BASE_DIR, "monthly_cancellations.csv"), parse_dates=["InvoiceDate"], dtype={"StockCode": str})
    mc["Code"] = mc["StockCode"].map(norm_code)
    g = mc.groupby(["Code", "InvoiceDate"], as_index=False)["Cancelled_Units"].sum()
    top = g.loc[g.groupby("Code")["Cancelled_Units"].idxmax()].set_index("Code")
    return {c: (r["InvoiceDate"].strftime("%Y-%m"), _i(r["Cancelled_Units"])) for c, r in top.iterrows()}


@router.get("/products/top-cancelled")
def top_cancelled(
    by: Literal["units", "value", "rate"] = "units",
    kind: Literal["product", "non_product"] = "product",
    limit: int = Query(20, ge=1, le=100),
    min_units_sold: int = Query(0, ge=0),
):
    """
    Ranking of stock codes by cancelled units, cancelled value or cancellation rate.
    `kind` keeps real products and non-product lines (postage, discounts, fees ...) apart.
    Rate ranking only includes codes with at least max(min_units_sold, 1) units sold, because a
    rate is undefined without sales and tiny samples are noisy. Rates above 100% are returned as-is
    and flagged with `rate_exceeds_100`.
    """
    p = _products()
    tot_units = float(p["Cancelled_Units"].sum())
    tot_value = float(p["Cancellation_Value"].sum())
    sub = p[(p["Kind"] == kind) & (p["Cancelled_Units"] > 0)]
    floor = max(min_units_sold, 1) if by == "rate" else min_units_sold
    sub = sub[sub["Total_Units_Sold"] >= floor]
    key = {"units": "Cancelled_Units", "value": "Cancellation_Value", "rate": "Rate"}[by]
    sub = sub.sort_values([key, "Cancelled_Units"], ascending=False)
    peaks = _peaks()
    rows = []
    for rank, (_, r) in enumerate(sub.head(limit).iterrows(), start=1):
        pm = peaks.get(r["Code"])
        d = _product_row(r)
        d.update({
            "rank": rank,
            "cancellation_value": _f(r["Cancellation_Value"]),
            "share_of_all_cancelled_units_percent": _f(r["Cancelled_Units"] / tot_units * 100),
            "peak_month": pm[0] if pm else None,
            "peak_month_cancelled_units": pm[1] if pm else None,
        })
        rows.append(d)
    return {
        "by": by,
        "kind": kind,
        "min_units_sold": _i(floor),
        "total_matching": _i(len(sub)),
        "totals": {"cancelled_units_all_codes": _i(tot_units), "cancellation_value_all_codes": _f(tot_value)},
        "results": rows,
    }


# ---------------------------------------------------------------------------
# /api/countries
# ---------------------------------------------------------------------------
@lru_cache(maxsize=1)
def _countries() -> dict:
    s, k, allr = A.sales_df, A.cancellation_df, A.df
    sg = s.groupby("Country").agg(sales_units=("Quantity", "sum"), sales_value=("Sales_Amount", "sum"), sales_invoices=("InvoiceNo", lambda x: x.astype(str).nunique()))
    kk = k.assign(_q=k["Quantity"].abs(), _v=k["Cancellation_Amount"].abs())
    kg = kk.groupby("Country").agg(cancelled_units=("_q", "sum"), cancellation_value=("_v", "sum"), cancellation_invoices=("InvoiceNo", lambda x: x.astype(str).nunique()))
    g = sg.join(kg, how="outer").fillna(0)

    # A customer is assigned to the country where they have the most transaction lines.
    cc = (allr.dropna(subset=["Customer ID"]).assign(cid=lambda d: d["Customer ID"].astype(int))
          .groupby(["cid", "Country"]).size().reset_index(name="n")
          .sort_values(["cid", "n"], ascending=[True, False]).drop_duplicates("cid"))
    multi = int((allr.dropna(subset=["Customer ID"]).groupby("Customer ID")["Country"].nunique() > 1).sum())
    cust = A.customer_ml_features.assign(cid=lambda d: d["Customer ID"].astype(int)).merge(cc[["cid", "Country"]], on="cid", how="left")
    cg = cust.groupby("Country").agg(customers=("cid", "size"), anomalous=("Anomaly_Status", lambda x: int((x == "Anomaly").sum())))
    seg = cust.groupby(["Country", "Customer_Segment"]).size().unstack(fill_value=0)
    g = g.join(cg, how="left").fillna({"customers": 0, "anomalous": 0})

    tot_sv, tot_cv, tot_c = float(g["sales_value"].sum()), float(g["cancellation_value"].sum()), float(g["customers"].sum())
    rows = []
    for name, r in g.sort_values("sales_value", ascending=False).iterrows():
        su, cu = float(r["sales_units"]), float(r["cancelled_units"])
        sv, cv = float(r["sales_value"]), float(r["cancellation_value"])
        rows.append({
            "country": name,
            "sales_units": _i(su), "sales_value": _f(sv), "sales_invoices": _i(r["sales_invoices"]),
            "cancelled_units": _i(cu), "cancellation_value": _f(cv), "cancellation_invoices": _i(r["cancellation_invoices"]),
            "cancellation_rate_units_percent": _f(cu / su * 100) if su > 0 else None,
            "cancellation_rate_value_percent": _f(cv / sv * 100) if sv > 0 else None,
            "share_of_sales_value_percent": _f(sv / tot_sv * 100),
            "share_of_cancellation_value_percent": _f(cv / tot_cv * 100) if tot_cv else 0.0,
            "customers": _i(r["customers"]),
            "share_of_customers_percent": _f(r["customers"] / tot_c * 100) if tot_c else 0.0,
            "anomalous_customers": _i(r["anomalous"]),
            "customers_by_segment": {str(int(sid)): _i(seg.loc[name, sid]) for sid in seg.columns} if name in seg.index else {},
        })
    return {
        "meta": {
            "countries": len(rows),
            "countries_with_cancellations": _i((g["cancelled_units"] > 0).sum()),
            "transaction_lines": _i(len(allr)),
            "sales_lines": _i(len(s)),
            "cancellation_lines": _i(len(k)),
            "other_lines": _i(len(allr) - len(s) - len(k)),
            "customers_in_several_countries": multi,
            "customer_assignment": "Each customer is counted once, in the country where they have the most transaction lines.",
        },
        "countries": rows,
    }


@router.get("/countries")
def get_countries():
    """Sales, cancellations and customer distribution per country, from the existing transaction files."""
    return _countries()


# ---------------------------------------------------------------------------
# /api/segments  and  /api/anomalies  (Phase 4, read-only, precomputed results)
# ---------------------------------------------------------------------------
@lru_cache(maxsize=1)
def _silhouette() -> pd.DataFrame:
    return read_table(os.path.join(BASE_DIR, "kmeans_silhouette_results.csv"))


def _score_hist(scores: pd.Series, status: pd.Series, bins: int = 24) -> list[dict]:
    lo, hi = float(scores.min()), float(scores.max())
    edges = np.linspace(lo, hi, bins + 1)
    idx = np.clip(np.digitize(scores.to_numpy(), edges) - 1, 0, bins - 1)
    out = []
    for b in range(bins):
        m = idx == b
        out.append({
            "from": _f(edges[b], 4), "to": _f(edges[b + 1], 4),
            "normal": _i((m & (status == "Normal").to_numpy()).sum()),
            "anomaly": _i((m & (status == "Anomaly").to_numpy()).sum()),
        })
    return out


@lru_cache(maxsize=1)
def _segments() -> dict:
    prof, sil, ml = _profile(), _silhouette(), A.customer_ml_features
    labels = _segment_labels(prof)
    total = int(len(ml))
    an = ml[ml["Anomaly_Status"] == "Anomaly"]
    segs = []
    for _, r in prof.sort_values("Customer_Segment").iterrows():
        sid = int(r["Customer_Segment"])
        sub = ml[ml["Customer_Segment"] == sid]
        n_an = int((sub["Anomaly_Status"] == "Anomaly").sum())
        segs.append({
            "segment": sid, "label": labels[sid],
            "customers": _i(r["Customer_Count"]),
            "customer_share_percent": _f(100 * r["Customer_Count"] / total, 1),
            "avg_purchases": _f(r["Average_Purchases"]), "avg_spending": _f(r["Average_Spending"]),
            "avg_products": _f(r["Average_Products"]), "avg_cancellations": _f(r["Average_Cancellations"]),
            "avg_cancelled_units": _f(r["Average_Cancelled_Units"]),
            "avg_cancellation_rate_percent": _f(r["Average_Cancellation_Rate"]),
            "cancellation_value": _f(sub["Cancellation_Value"].sum()),
            "anomalies": n_an,
            "anomaly_share_percent": _f(100 * n_an / max(len(sub), 1), 1),
        })
    best = sil.loc[sil["Silhouette_Score"].idxmax()]
    return {
        "kmeans": {
            "chosen_k": int(best["K"]), "chosen_silhouette": _f(best["Silhouette_Score"], 4),
            "selection_rule": "K with the highest silhouette score among K = 2 to 10",
            "silhouette": [{"k": int(r.K), "score": _f(r.Silhouette_Score, 4)} for r in sil.itertuples()],
        },
        "segments": segs,
        "isolation_forest": {
            "customers": total, "anomalies": int(len(an)), "normal": total - int(len(an)),
            "anomaly_percent": _f(100 * len(an) / total, 1),
            "contamination": 0.05, "flag_rule": "Flagged as an anomaly when the anomaly score is above 0",
            "score_min": _f(ml["Anomaly_Score"].min(), 4), "score_max": _f(ml["Anomaly_Score"].max(), 4),
            "histogram": _score_hist(ml["Anomaly_Score"], ml["Anomaly_Status"]),
        },
    }


@router.get("/segments")
def get_segments():
    """K-Means segment profiles, silhouette scores and Isolation Forest summary (precomputed results)."""
    return _segments()


_ANOM_SORT = {
    "score": "Anomaly_Score", "cancellation_rate": "Cancellation_Rate_Percent",
    "cancellation_invoices": "Cancellation_Invoices", "cancelled_value": "Cancellation_Value",
    "spending": "Total_Spending", "purchases": "Purchase_Invoices", "customer_id": "Customer ID",
}


@router.get("/anomalies")
def get_anomalies(
    sort: Literal["score", "cancellation_rate", "cancellation_invoices", "cancelled_value", "spending", "purchases", "customer_id"] = "score",
    order: Literal["asc", "desc"] = "desc",
    segment: int | None = Query(None, ge=0),
    q: str | None = Query(None, max_length=10),
    limit: int = Query(25, ge=1, le=300),
    offset: int = Query(0, ge=0),
):
    """Customers flagged by Isolation Forest, sortable, filterable by segment or ID prefix, paginated."""
    ml = A.customer_ml_features
    df = ml[ml["Anomaly_Status"] == "Anomaly"]
    total_flagged = int(len(df))
    if segment is not None:
        df = df[df["Customer_Segment"] == segment]
    if q:
        q = q.strip()
        df = df[df["Customer ID"].astype(int).astype(str).str.startswith(q)]
    df = df.sort_values(_ANOM_SORT[sort], ascending=(order == "asc"), kind="stable")
    labels = _segment_labels(_profile())
    rows = [{
        "customer_id": int(r["Customer ID"]), "segment": int(r["Customer_Segment"]),
        "segment_label": labels.get(int(r["Customer_Segment"])),
        "anomaly_score": _f(r["Anomaly_Score"], 4),
        "purchase_invoices": _i(r["Purchase_Invoices"]), "total_spending": _f(r["Total_Spending"]),
        "cancellation_invoices": _i(r["Cancellation_Invoices"]), "cancelled_units": _i(r["Cancelled_Units"]),
        "cancellation_value": _f(r["Cancellation_Value"]),
        "cancellation_rate_percent": _f(r["Cancellation_Rate_Percent"], 1),
    } for _, r in df.iloc[offset:offset + limit].iterrows()]
    return {"total_flagged": total_flagged, "matching": int(len(df)), "offset": offset, "limit": limit, "results": rows}
