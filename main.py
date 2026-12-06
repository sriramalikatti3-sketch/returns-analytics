
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
import pandas as pd
import numpy as np

from analytics import (
    product_analysis_with_ml,
    customer_analysis_with_ml
)
from insights import router as insights_router, match_info, norm_code
from investigations import router as investigations_router
from manual_customers import router as manual_customers_router
from manual_products import router as manual_products_router

app = FastAPI(
    title="Product Return and Cancellation Pattern Analysis",
    description="Analytics and ML-based customer behaviour analysis",
    version="1.0"
)

# Allow frontend communication
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"]
)

# New read-only portfolio endpoints (overview, ...). Existing routes are unchanged.
app.include_router(insights_router)
app.include_router(investigations_router)
app.include_router(manual_customers_router)
app.include_router(manual_products_router)

# Convert Pandas and NumPy values into JSON-safe values
def make_json_safe(value):

    if isinstance(value, dict):
        return {
            str(k): make_json_safe(v)
            for k, v in value.items()
        }

    if isinstance(value, (list, tuple)):
        return [make_json_safe(v) for v in value]

    if isinstance(value, (np.integer, np.floating, np.bool_)):
        value = value.item()

    if isinstance(value, pd.Timestamp):
        return value.isoformat()

    if value is None:
        return None

    if pd.isna(value):
        return None

    return value


# Home API
@app.get("/")
def home():
    return {
        "message": "Product Return and Cancellation Analysis API is running!"
    }



# Validation errors: one readable message instead of FastAPI's nested list
@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    loc = exc.errors()[0].get("loc", ()) if exc.errors() else ()
    field = loc[-1] if loc else ""
    if field == "customer_id":
        msg = "Customer ID must be a whole number, for example 14911."
    elif field in ("query", "q"):
        msg = "Enter a product code or part of a product name (up to 100 characters)."
    elif field:
        msg = f"Invalid value for \u201c{field}\u201d."
    else:
        msg = "The request was not valid."
    return JSONResponse(status_code=422, content={"detail": msg})


# Product Analysis API
# Success responses keep their original shape. Additions: a "match" object, and
# StockCodes is de-duplicated ignoring case (85123A / 85123a). Errors are now real
# HTTP errors (404 / 422) instead of HTTP 200 with a "Not Found" body.
@app.get("/api/product")
def get_product_analysis(query: str):

    if not query.strip():
        raise HTTPException(
            status_code=422,
            detail="Enter a product code or part of a product name."
        )

    if len(query) > 100:
        raise HTTPException(
            status_code=422,
            detail="Search text is too long (100 characters maximum)."
        )

    try:
        result = product_analysis_with_ml(query)

        if not result or result.get("status") != "Success":
            raise HTTPException(
                status_code=404,
                detail="No product matches \u201c" + query.strip() + "\u201d."
            )

        details = result.get("product_details", {})
        if "StockCodes" in details:
            details["StockCodes"] = sorted({norm_code(c) for c in details["StockCodes"]})

        result["match"] = match_info(query)

        return make_json_safe(result)

    except HTTPException:
        raise

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=str(e)
        )


# Customer Behaviour Analysis API
# Errors are now real HTTP errors: 404 when the ID has no records, 422 when invalid.
@app.get("/api/customer/{customer_id}")
def get_customer_analysis(customer_id: int):

    if customer_id <= 0:
        raise HTTPException(
            status_code=422,
            detail="Customer ID must be a positive whole number, for example 14911."
        )

    try:
        result = customer_analysis_with_ml(customer_id)

        if not result or result.get("status") == "Not Found":
            raise HTTPException(
                status_code=404,
                detail=f"No customer with ID {customer_id} in this dataset."
            )

        if result.get("status") != "Success":
            raise HTTPException(
                status_code=422,
                detail=result.get("message", "Invalid customer ID.")
            )

        return make_json_safe(result)

    except HTTPException:
        raise

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=str(e)
        )
