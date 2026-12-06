"""Manually added products: create / read / update / delete.

A separate, additive feature. It never touches the transaction data, the product features or the model results.
A manual product is a business record (stock code, description, unit price, category, notes) stored in the same
database as the investigation records (INVESTIGATIONS_DB_URL, else DB_URL, else a local SQLite file).
Table: `manual_products`. Manual products have no sales yet, so they have no sales or cancellation figures.
"""
import re
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import Column, DateTime, Numeric, String, Table, Text, delete, func, insert, or_, select, update

import analytics as A
import investigations as inv

router = APIRouter(prefix="/api")

table = Table(
    "manual_products", inv.metadata,
    Column("stock_code", String(30), primary_key=True),
    Column("description", String(200), nullable=False),
    Column("unit_price", Numeric(12, 2), nullable=True),
    Column("category", String(80), nullable=True),
    Column("notes", Text, nullable=True),
    Column("created_at", DateTime, nullable=False),
    Column("updated_at", DateTime, nullable=False),
)
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")
_CODE = re.compile(r"^[A-Z0-9][A-Z0-9._-]{0,29}$")


def engine():
    return inv.engine()


def _text(v: Optional[str]) -> str:
    return re.sub(r"\s+", " ", _CONTROL.sub(" ", v or "")).strip()


def _code(v: str) -> str:
    v = _text(v).upper()
    if not _CODE.match(v):
        raise ValueError("Stock code: use letters, numbers, dot, dash or underscore, up to 30 characters, with no spaces.")
    return v


def _desc(v: str) -> str:
    v = _text(v)
    if not v:
        raise ValueError("Enter a product description.")
    return v


class NewProduct(BaseModel):
    stock_code: str = Field(..., max_length=30)
    description: str = Field(..., max_length=200)
    unit_price: Optional[float] = Field(None, ge=0, le=1_000_000)
    category: Optional[str] = Field(None, max_length=80)
    notes: Optional[str] = Field(None, max_length=500)

    @field_validator("stock_code")
    @classmethod
    def _c(cls, v):
        return _code(v)

    @field_validator("description")
    @classmethod
    def _d(cls, v):
        return _desc(v)


class Changes(BaseModel):
    description: Optional[str] = Field(None, max_length=200)
    unit_price: Optional[float] = Field(None, ge=0, le=1_000_000)
    category: Optional[str] = Field(None, max_length=80)
    notes: Optional[str] = Field(None, max_length=500)

    @field_validator("description")
    @classmethod
    def _d(cls, v):
        return None if v is None else _desc(v)


def _row(r):
    return {
        "stock_code": r.stock_code, "description": r.description,
        "unit_price": None if r.unit_price is None else float(r.unit_price),
        "category": r.category or "", "notes": r.notes or "",
        "created_at": r.created_at.strftime("%Y-%m-%d %H:%M:%S"),
        "updated_at": r.updated_at.strftime("%Y-%m-%d %H:%M:%S"),
    }


_dataset_codes = None


def _in_dataset(code: str) -> bool:
    global _dataset_codes
    if _dataset_codes is None:
        _dataset_codes = set(A.df["StockCode"].astype(str).str.strip().str.upper())
    return code in _dataset_codes


@router.get("/manual-products")
def list_products(q: Optional[str] = Query(None, max_length=100), limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)):
    """Search by stock code, description, category or notes."""
    cond = []
    if q and q.strip():
        like = f"%{q.strip().lower()}%"
        cond.append(or_(*[func.lower(c).like(like) for c in (table.c.stock_code, table.c.description, table.c.category, table.c.notes)]))
    with engine().connect() as c:
        total = c.execute(select(func.count()).select_from(table).where(*cond)).scalar_one()
        rows = c.execute(select(table).where(*cond).order_by(table.c.created_at.desc(), table.c.stock_code).limit(limit).offset(offset)).all()
    return {"storage": inv.BACKEND, "total": int(total), "offset": offset, "limit": limit, "results": [_row(r) for r in rows]}


@router.post("/manual-products", status_code=201)
def add_product(body: NewProduct):
    if _in_dataset(body.stock_code):
        raise HTTPException(409, f"Stock code {body.stock_code} already exists in the transaction data. Use the Product Explorer for it.")
    now = datetime.now().replace(microsecond=0)
    with engine().begin() as c:
        if c.execute(select(table.c.stock_code).where(table.c.stock_code == body.stock_code)).first():
            raise HTTPException(409, f"Stock code {body.stock_code} was already added.")
        c.execute(insert(table).values(
            stock_code=body.stock_code, description=body.description, unit_price=body.unit_price,
            category=_text(body.category) or None, notes=_text(body.notes) or None, created_at=now, updated_at=now))
        r = c.execute(select(table).where(table.c.stock_code == body.stock_code)).one()
    return _row(r)


@router.patch("/manual-products/{stock_code}")
def change_product(stock_code: str, body: Changes):
    sent = body.model_dump(exclude_unset=True)
    if not sent:
        raise HTTPException(422, "Send at least one field to update.")
    values = dict(sent)
    for k in ("category", "notes"):
        if k in values:
            values[k] = _text(values[k]) or None
    if values.get("description") is None:
        values.pop("description", None)
    values["updated_at"] = datetime.now().replace(microsecond=0)
    code = stock_code.strip().upper()
    with engine().begin() as c:
        if not c.execute(update(table).where(table.c.stock_code == code).values(**values)).rowcount:
            raise HTTPException(404, f"Manual product {code} was not found.")
        r = c.execute(select(table).where(table.c.stock_code == code)).one()
    return _row(r)


@router.delete("/manual-products/{stock_code}")
def remove_product(stock_code: str):
    code = stock_code.strip().upper()
    with engine().begin() as c:
        if not c.execute(delete(table).where(table.c.stock_code == code)).rowcount:
            raise HTTPException(404, f"Manual product {code} was not found.")
    return {"deleted": code}
