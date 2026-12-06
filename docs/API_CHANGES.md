# API changes (review against the baseline commit `b99d7e3`)

`git diff b99d7e3 -- main.py analytics.py insights.py` shows every backend change.

## Existing endpoints: success responses keep their shape

| Endpoint | Change |
|---|---|
| `GET /api/product?query=` | **Added** key `match` `{type, matched_products, ambiguous, kind}`. `product_details.StockCodes` is now de-duplicated ignoring case (`85123A`, not `["85123A","85123a"]`). All other keys unchanged. |
| `GET /api/customer/{id}` | Success body unchanged. |

## Existing endpoints: errors are now real HTTP errors

| Case | Before | Now |
|---|---|---|
| Unknown product | HTTP 200 `{"status":"Not Found"}` | **404** `{"detail": "..."}` |
| Unknown customer | HTTP 200 `{"status":"Not Found", ...}` | **404** `{"detail": "..."}` |
| Empty / over-long product query | 200 or 500 | **422** `{"detail": "..."}` |
| Non-numeric or non-positive customer ID | FastAPI nested 422 list / 200 | **422** `{"detail": "<one readable sentence>"}` |

## Bug fixes in `analytics.py` (2 lines)
* Product ML block matched stock codes case-sensitively, so searching `85123a` scored only some of the product's customers. Now case-insensitive, like the sales/cancellation side.
* Product ML block searched names as a regular expression (`GIN + TONIC` found nothing, `(` raised a 500). Now plain-text, like the sales/cancellation side.

## New read-only endpoints (`insights.py`)
* `GET /api/overview` – KPIs, monthly trend, segments, top anomalies, top cancelled products.
* `GET /api/search/suggest?q=&limit=` – distinct products matching a code or name (best match first, case-variant codes merged, non-product codes tagged `kind: "non_product"`).

Non-product codes (postage, discounts, manual entries, fees, gift vouchers: anything not starting with a 5-digit number) are tagged, never deleted.

## Phase 3 read-only endpoints
* `GET /api/products/top-cancelled?by=units|value|rate&kind=product|non_product&limit=&min_units_sold=` – rankings. Real products and non-product lines are kept apart; rate ranking requires at least one unit sold (use `min_units_sold` to avoid tiny samples); rates above 100% are returned as-is with `rate_exceeds_100`.
* `GET /api/countries` – per-country sales, cancellations and customer distribution. This is a sixth endpoint beyond the five originally approved; it is required by the approved Country Analytics page. Customers are counted once, in the country where they have the most transaction lines (8 customers appear in more than one country). Reconciles exactly with `/api/overview` totals (5,645,017 units sold, 275,560 cancelled, 4,372 customers, 219 anomalies).
* `transaction_lines` (536,641) = sales lines (526,052) + cancellation lines (9,251) + 1,338 other lines (negative quantity without a cancellation invoice, e.g. stock adjustments), which belong to neither group.

## Phase 4 read-only endpoints
* `GET /api/segments` – K-Means segment profiles (from `customer_cluster_profile.csv`, plus anomaly counts and cancelled value per segment), silhouette scores K = 2..10 (`kmeans_silhouette_results.csv`) and an Isolation Forest summary with a score histogram. Nothing is recomputed or retrained; contamination 0.05 and the "score > 0" flag rule are taken from the notebook / verified against the data.
* `GET /api/anomalies?sort=&order=&segment=&q=&limit=&offset=` – the flagged customers from `integrated_customer_ml_results.csv`, sortable, filterable by segment or customer-ID prefix, paginated. Invalid parameters return 422.

## Optional MySQL source (`db.py`)
* Set `DB_URL` (e.g. `mysql+pymysql://USER:PASSWORD@HOST:3306/retail`) to read every table from MySQL instead of the CSV files; leave it unset to keep reading CSVs exactly as before. Table name = CSV file name. Fill the database once with `python load_to_mysql.py`. API responses are identical in both modes, except that `InvoiceNo` in `/api/customer/{id}` history is a string in MySQL mode (numeric in CSV mode, because pandas infers a mixed type for that column).
* Fix: `/api/countries` invoice counts now compare invoice numbers as text. Reading the CSV let pandas treat some numbers as integers and others as text, which double-counted 2 UK sales invoices (18,786 → 18,784).


## Investigation records (CRUD) - `investigations.py`

New, additive router. It does not touch model results or any existing endpoint.

Table `anomaly_investigations` (auto-created): `anomaly_id` (PK, auto), `customer_id`, `detection_date`, `status` (OPEN / UNDER_REVIEW / RESOLVED), `notes`, `updated_at`.
Storage: MySQL when `DB_URL` is set, otherwise a local SQLite file `investigations.db`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/investigations?q=&status=&limit=&offset=` | list / search |
| POST | `/api/investigations` `{customer_id, notes?}` | add (409 if an unresolved record exists; 404 if customer unknown) |
| PATCH | `/api/investigations/{id}` `{status?, notes?}` | update |
| DELETE | `/api/investigations/{id}` | delete |

Check in MySQL: `SELECT * FROM anomaly_investigations ORDER BY anomaly_id DESC;`

## Manual customers - `manual_customers.py`

New, additive router (one `include_router` line in `main.py`). Stores customers that are not in the transaction data. It never touches the scored customers or model results. Same database as the investigation records (`INVESTIGATIONS_DB_URL`, else `DB_URL`, else local SQLite).

Table `manual_customers`: `customer_id` (PK, typed by the user), `name`, `notes`, `created_at`, `updated_at`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/manual-customers?q=&limit=&offset=` | list / search by ID, name, notes; each row includes its latest investigation status |
| POST | `/api/manual-customers` `{customer_id, name, notes?}` | add (409 if the ID is in the transaction data or already added) |
| PATCH | `/api/manual-customers/{id}` `{name?, notes?}` | update |
| DELETE | `/api/manual-customers/{id}?cascade=` | delete (409 if it has investigation records unless `cascade=true`, which deletes them too) |
| POST | `/api/manual-customers/{id}/investigate` | add to the investigation list (OPEN; 409 if already listed) |

Check in MySQL: `SELECT * FROM manual_customers ORDER BY created_at DESC;`

## Added products - `manual_products.py`

New, additive router (one `include_router` line in `main.py`). Stores products that are not in the transaction data. It never touches the transaction data, product features or model results. Same database as the investigation records (`INVESTIGATIONS_DB_URL`, else `DB_URL`, else local SQLite).

Table `manual_products`: `stock_code` (PK, upper-cased), `description`, `unit_price` (optional), `category`, `notes`, `created_at`, `updated_at`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/manual-products?q=&limit=&offset=` | list / search by code, description, category, notes |
| POST | `/api/manual-products` | add (409 if the code is in the transaction data or already added) |
| PATCH | `/api/manual-products/{code}` | update description, price, category, notes |
| DELETE | `/api/manual-products/{code}` | delete |

Check in MySQL: `SELECT * FROM manual_products ORDER BY created_at DESC;`
