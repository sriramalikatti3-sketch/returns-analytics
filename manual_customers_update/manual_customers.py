"""Manually added customers: create / read / update / delete.

A separate, additive feature. It never touches the scored customers, the model results or the transactions.
A manual customer is a business record (ID + name + notes) stored in the same database as the investigation
records (INVESTIGATIONS_DB_URL, else DB_URL, else a local SQLite file). Table: `manual_customers`.

Manual customers have no purchase history, so they have no segment and no anomaly score. They can be put on
the investigation list with POST /api/manual-customers/{id}/investigate.
"""
import re
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import BigInteger, Column, DateTime, String, Table, Text, delete, func, insert, or_, select, update

import analytics as A
import investigations as inv

router = APIRouter(prefix="/api")

table = Table(
    "manual_customers", inv.metadata,
    Column("customer_id", BigInteger, primary_key=True, autoincrement=False),
    Column("name", String(120), nullable=False),
    Column("notes", Text, nullable=True),
    Column("created_at", DateTime, nullable=False),
    Column("updated_at", DateTime, nullable=False),
)
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")
MAX_ID = 999_999_999


def engine():
    return inv.engine()  # creates every table on the shared metadata, including this one


def _clean_name(v: str) -> str:
    v = _CONTROL.sub(" ", v or "")
    v = re.sub(r"\s+", " ", v).strip()
    if not v:
        raise ValueError("Enter a customer name.")
    return v


class NewCustomer(BaseModel):
    customer_id: int = Field(..., gt=0, le=MAX_ID)
    name: str = Field(..., max_length=120)
    notes: Optional[str] = Field(None, max_length=500)


    @field_validator("name")
    @classmethod
    def _n(cls, v):
        return _clean_name(v)


class Changes(BaseModel):
    name: Optional[str] = Field(None, max_length=120)
    notes: Optional[str] = Field(None, max_length=500)

    @field_validator("name")
    @classmethod
    def _n(cls, v):
        return None if v is None else _clean_name(v)


class InvestigateBody(BaseModel):
    notes: Optional[str] = Field(None, max_length=500)


def _row(r, latest=None, count=0):
    return {
        "customer_id": int(r.customer_id), "name": r.name, "notes": r.notes or "",
        "created_at": r.created_at.strftime("%Y-%m-%d %H:%M:%S"),
        "updated_at": r.updated_at.strftime("%Y-%m-%d %H:%M:%S"),
        "investigation": ({"anomaly_id": latest.anomaly_id, "status": latest.status} if latest else None),
        "investigation_records": int(count),
    }


def _investigation_info(c, ids):
    """Latest investigation record and record count per customer id."""
    out = {}
    if not ids:
        return out
    t = inv.table
    for r in c.execute(select(t).where(t.c.customer_id.in_(ids)).order_by(t.c.anomaly_id)).all():
        prev = out.get(int(r.customer_id), (None, 0))
        out[int(r.customer_id)] = (r, prev[1] + 1)  # ascending id, so the last one wins
    return out


@router.get("/manual-customers")
def list_customers(q: Optional[str] = Query(None, max_length=100), limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)):
    """Search by customer ID, name or text in the notes."""
    cond = []
    if q and q.strip():
        t = q.strip()
        like = f"%{t.lower()}%"
        parts = [func.lower(table.c.name).like(like), func.lower(table.c.notes).like(like)]
        if t.isdigit():
            parts.append(table.c.customer_id == int(t))
        cond.append(or_(*parts))
    with engine().connect() as c:
        total = c.execute(select(func.count()).select_from(table).where(*cond)).scalar_one()
        rows = c.execute(select(table).where(*cond).order_by(table.c.created_at.desc(), table.c.customer_id.desc()).limit(limit).offset(offset)).all()
        info = _investigation_info(c, [int(r.customer_id) for r in rows])
    return {"storage": inv.BACKEND, "total": int(total), "offset": offset, "limit": limit,
            "results": [_row(r, *info.get(int(r.customer_id), (None, 0))) for r in rows]}


@router.post("/manual-customers", status_code=201)
def add_customer(body: NewCustomer):
    if body.customer_id in A.customer_ml_lookup.index:
        raise HTTPException(409, f"Customer {body.customer_id} already exists in the transaction data. Use the Customer Explorer for it.")
    now = datetime.now().replace(microsecond=0)
    with engine().begin() as c:
        if c.execute(select(table.c.customer_id).where(table.c.customer_id == body.customer_id)).first():
            raise HTTPException(409, f"Customer {body.customer_id} was already added.")
        c.execute(insert(table).values(customer_id=body.customer_id, name=body.name, notes=(body.notes or "").strip() or None, created_at=now, updated_at=now))
        r = c.execute(select(table).where(table.c.customer_id == body.customer_id)).one()
    return _row(r)


@router.patch("/manual-customers/{customer_id}")
def change_customer(customer_id: int, body: Changes):
    values = {k: v for k, v in body.model_dump().items() if v is not None}
    if not values:
        raise HTTPException(422, "Send a name or notes to update.")
    if "notes" in values:
        values["notes"] = values["notes"].strip() or None
    values["updated_at"] = datetime.now().replace(microsecond=0)
    with engine().begin() as c:
        if not c.execute(update(table).where(table.c.customer_id == customer_id).values(**values)).rowcount:
            raise HTTPException(404, f"Manual customer {customer_id} was not found.")
        r = c.execute(select(table).where(table.c.customer_id == customer_id)).one()
        latest, n = _investigation_info(c, [customer_id]).get(customer_id, (None, 0))
    return _row(r, latest, n)


@router.delete("/manual-customers/{customer_id}")
def remove_customer(customer_id: int, cascade: bool = False):
    """Delete a manual customer. If it has investigation records, delete them too only when cascade=true."""
    t = inv.table
    with engine().begin() as c:
        if not c.execute(select(table.c.customer_id).where(table.c.customer_id == customer_id)).first():
            raise HTTPException(404, f"Manual customer {customer_id} was not found.")
        n = c.execute(select(func.count()).select_from(t).where(t.c.customer_id == customer_id)).scalar_one()
        if n and not cascade:
            raise HTTPException(409, f"Customer {customer_id} has {n} investigation record(s). Confirm to delete them as well.")
        if n:
            c.execute(delete(t).where(t.c.customer_id == customer_id))
        c.execute(delete(table).where(table.c.customer_id == customer_id))
    return {"deleted": customer_id, "investigation_records_deleted": int(n)}


@router.post("/manual-customers/{customer_id}/investigate", status_code=201)
def investigate(customer_id: int, body: Optional[InvestigateBody] = None):
    """Put a manual customer on the investigation list (status OPEN), same rules as /api/investigations."""
    t = inv.table
    now = datetime.now().replace(microsecond=0)
    with engine().begin() as c:
        if not c.execute(select(table.c.customer_id).where(table.c.customer_id == customer_id)).first():
            raise HTTPException(404, f"Manual customer {customer_id} was not found.")
        dup = c.execute(select(t.c.anomaly_id).where(t.c.customer_id == customer_id, t.c.status != "RESOLVED")).first()
        if dup:
            raise HTTPException(409, f"Customer {customer_id} is already on the list (record #{dup.anomaly_id}).")
        note = ((body.notes if body else None) or "").strip() or inv.DEFAULT_NOTE
        rid = c.execute(insert(t).values(customer_id=customer_id, detection_date=now, status="OPEN", notes=note, updated_at=now)).inserted_primary_key[0]
        r = c.execute(select(t).where(t.c.anomaly_id == rid)).one()
    return inv._row(r)
