"""Anomaly investigation records: create / read / update / delete.

Stored in MySQL when the DB_URL environment variable is set (table `anomaly_investigations`, created
automatically on first use). Without DB_URL a local SQLite file (investigations.db) is used, so the feature
also works on a laptop with no database server.

These records are business notes about customers. They never change the model results or the transactions.
"""
import os
from urllib.parse import urlparse
from datetime import datetime
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import BigInteger, Column, DateTime, Integer, MetaData, String, Table, Text, create_engine, func, or_, select, delete, update, insert

import analytics as A

router = APIRouter(prefix="/api")

HERE = os.path.dirname(os.path.abspath(__file__))
# INVESTIGATIONS_DB_URL (records only) wins over DB_URL (data + records); with neither, a local SQLite file is used.
DB_URL = os.environ.get("INVESTIGATIONS_DB_URL") or os.environ.get("DB_URL") or f"sqlite:///{os.path.join(HERE, 'investigations.db')}"
BACKEND = "mysql" if DB_URL.startswith("mysql") else "sqlite"
_engine = None
metadata = MetaData()
table = Table(
    "anomaly_investigations", metadata,
    Column("anomaly_id", Integer, primary_key=True, autoincrement=True),
    Column("customer_id", BigInteger, nullable=False, index=True),
    Column("detection_date", DateTime, nullable=False),
    Column("status", String(20), nullable=False, default="OPEN"),
    Column("notes", Text, nullable=True),
    Column("updated_at", DateTime, nullable=False),
)
STATUSES = ("OPEN", "UNDER_REVIEW", "RESOLVED")
DEFAULT_NOTE = "Manually added by business user"


def _mysql_args():
    """Hosted MySQL (TiDB Cloud, Aiven...) needs TLS; local MySQL does not."""
    kw = {"pool_pre_ping": True, "pool_recycle": 1800}
    host = (urlparse(DB_URL).hostname or "").lower()
    if host not in ("localhost", "127.0.0.1", "::1") and os.environ.get("INVESTIGATIONS_DB_SSL", "1") != "0":
        import ssl
        kw["connect_args"] = {"ssl": ssl.create_default_context()}
    return kw


def engine():
    global _engine
    if _engine is None:
        kw = {"connect_args": {"check_same_thread": False}} if BACKEND == "sqlite" else _mysql_args()
        _engine = create_engine(DB_URL, **kw)
        metadata.create_all(_engine)
    return _engine


def _row(r):
    return {
        "anomaly_id": r.anomaly_id, "customer_id": int(r.customer_id),
        "detection_date": r.detection_date.strftime("%Y-%m-%d %H:%M:%S"),
        "status": r.status, "notes": r.notes or "",
        "updated_at": r.updated_at.strftime("%Y-%m-%d %H:%M:%S"),
    }


class NewRecord(BaseModel):
    customer_id: int = Field(..., gt=0)
    notes: Optional[str] = Field(None, max_length=500)


class Changes(BaseModel):
    status: Optional[Literal["OPEN", "UNDER_REVIEW", "RESOLVED"]] = None
    notes: Optional[str] = Field(None, max_length=500)


@router.get("/investigations")
def list_records(
    q: Optional[str] = Query(None, max_length=100),
    status: Optional[Literal["OPEN", "UNDER_REVIEW", "RESOLVED"]] = None,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """Search by customer ID, status or text in the notes."""
    cond = []
    if status:
        cond.append(table.c.status == status)
    if q and q.strip():
        t = q.strip()
        like = f"%{t.lower()}%"
        parts = [func.lower(table.c.notes).like(like), func.lower(table.c.status).like(like.replace(" ", "_"))]
        if t.isdigit():
            parts.append(table.c.customer_id == int(t))
        cond.append(or_(*parts))
    with engine().connect() as c:
        total = c.execute(select(func.count()).select_from(table).where(*cond)).scalar_one()
        rows = c.execute(select(table).where(*cond).order_by(table.c.anomaly_id.desc()).limit(limit).offset(offset)).all()
    return {"storage": BACKEND, "total": int(total), "offset": offset, "limit": limit, "results": [_row(r) for r in rows]}


@router.post("/investigations", status_code=201)
def add_record(body: NewRecord):
    """Add a scored customer to the investigation list (status OPEN)."""
    if body.customer_id not in A.customer_ml_lookup.index:
        raise HTTPException(404, f"Customer {body.customer_id} was not found in the scored customers.")
    now = datetime.now().replace(microsecond=0)
    with engine().begin() as c:
        dup = c.execute(select(table.c.anomaly_id).where(table.c.customer_id == body.customer_id, table.c.status != "RESOLVED")).first()
        if dup:
            raise HTTPException(409, f"Customer {body.customer_id} is already on the list (record #{dup.anomaly_id}).")
        res = c.execute(insert(table).values(
            customer_id=body.customer_id, detection_date=now, status="OPEN",
            notes=(body.notes or "").strip() or DEFAULT_NOTE, updated_at=now))
        rid = res.inserted_primary_key[0]
        r = c.execute(select(table).where(table.c.anomaly_id == rid)).one()
    return _row(r)


@router.patch("/investigations/{anomaly_id}")
def change_record(anomaly_id: int, body: Changes):
    values = {k: v for k, v in body.model_dump().items() if v is not None}
    if not values:
        raise HTTPException(422, "Send a status or notes to update.")
    values["updated_at"] = datetime.now().replace(microsecond=0)
    with engine().begin() as c:
        n = c.execute(update(table).where(table.c.anomaly_id == anomaly_id).values(**values)).rowcount
        if not n:
            raise HTTPException(404, f"Investigation record {anomaly_id} was not found.")
        r = c.execute(select(table).where(table.c.anomaly_id == anomaly_id)).one()
    return _row(r)


@router.delete("/investigations/{anomaly_id}")
def remove_record(anomaly_id: int):
    with engine().begin() as c:
        n = c.execute(delete(table).where(table.c.anomaly_id == anomaly_id)).rowcount
    if not n:
        raise HTTPException(404, f"Investigation record {anomaly_id} was not found.")
    return {"deleted": anomaly_id}
