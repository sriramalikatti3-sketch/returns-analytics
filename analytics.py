
import pandas as pd
import numpy as np
import os

# Project directory
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
from db import read_table  # CSV by default; MySQL when DB_URL is set

# Load cleaned transactions
df = read_table(
    os.path.join(BASE_DIR, "data", "cleaned_transactions.csv"),
    parse_dates=["InvoiceDate"]
)

# Load sales transactions
sales_df = read_table(
    os.path.join(BASE_DIR, "data", "sales_transactions.csv"),
    parse_dates=["InvoiceDate"]
)

# Load cancellation transactions
cancellation_df = read_table(
    os.path.join(BASE_DIR, "data", "cancellation_transactions.csv"),
    parse_dates=["InvoiceDate"]
)

# Load product features
product_features = read_table(
    os.path.join(BASE_DIR, "data", "product_features.csv")
)

# Load integrated customer ML results
customer_ml_features = read_table(
    os.path.join(BASE_DIR, "data", "integrated_customer_ml_results.csv")
)

# Create customer ML lookup
customer_ml_lookup = customer_ml_features.set_index("Customer ID")

print("All datasets loaded successfully!")


def clean_value(value):

    if pd.isna(value):
        return None

    if isinstance(value, (np.integer,)):
        return int(value)

    if isinstance(value, (np.floating,)):
        return float(value)

    if isinstance(value, pd.Timestamp):
        return value.strftime("%Y-%m-%d %H:%M:%S")

    return value

def dataframe_to_records(data):

    return [
        {
            key: clean_value(value)
            for key, value in row.items()
        }
        for row in data.to_dict(orient="records")
    ]

def product_analysis(search_value):

    search_value = str(search_value).strip()

    # Search by exact StockCode first
    product = df[
        df["StockCode"].astype("string").str.strip().str.upper()
        == search_value.upper()
    ]

    # If StockCode is not found, search by product name
    if product.empty:

        product = df[
            df["Description"].str.contains(
                search_value,
                case=False,
                na=False,
                regex=False
            )
        ]

    if product.empty:

        return {
            "status": "Not Found",
            "message": "No matching product found."
        }

    # Get matching product codes
    product_codes = product["StockCode"].dropna().unique()

    # Filter sales and cancellation records
    product_sales = sales_df[
        sales_df["StockCode"].isin(product_codes)
    ].copy()

    product_cancellations = cancellation_df[
        cancellation_df["StockCode"].isin(product_codes)
    ].copy()

    # Basic product information
    product_names = product["Description"].dropna().unique()

    product_name = (
        product_names[0] if len(product_names) > 0 else "Unknown"
    )

    # Sales metrics
    total_units_sold = product_sales["Quantity"].sum()

    total_sales_value = (
        product_sales["Quantity"] * product_sales["Price"]
    ).sum()

    sales_invoices = product_sales["InvoiceNo"].nunique()

    purchasing_customers = (
        product_sales["Customer ID"].nunique()
    )

    # Cancellation metrics
    cancelled_units = abs(
        product_cancellations["Quantity"].sum()
    )

    cancellation_value = (
        abs(
            product_cancellations["Quantity"]
            * product_cancellations["Price"]
        )
    ).sum()

    cancellation_invoices = (
        product_cancellations["InvoiceNo"].nunique()
    )

    cancellation_customers = (
        product_cancellations["Customer ID"].nunique()
    )

    # Cancellation rate
    if total_units_sold > 0:

        cancellation_rate = (
            cancelled_units / total_units_sold
        ) * 100

    else:
        cancellation_rate = 0

    # Net sales value
    net_sales = total_sales_value - cancellation_value

    # Monthly sales trend
    monthly_sales = (
        product_sales.groupby(
            product_sales["InvoiceDate"].dt.to_period("M")
        )["Quantity"].sum()
    )

    # Monthly cancellation trend
    monthly_cancellations = (
        product_cancellations.groupby(
            product_cancellations["InvoiceDate"].dt.to_period("M")
        )["Quantity"].apply(lambda x: abs(x).sum())
    )

    monthly_trend = pd.DataFrame({
        "Units_Sold": monthly_sales,
        "Cancelled_Units": monthly_cancellations
    }).fillna(0)

    monthly_trend.index = monthly_trend.index.astype(str)

    monthly_trend = monthly_trend.reset_index(
        names="Month"
    )

    # Customers who purchased and cancelled this product
    purchase_customer_ids = set(
        product_sales["Customer ID"].dropna().unique()
    )

    cancellation_customer_ids = set(
        product_cancellations["Customer ID"].dropna().unique()
    )

    customers_in_both = len(
        purchase_customer_ids & cancellation_customer_ids
    )

    # Investigation flags
    investigation_flags = []

    if cancellation_rate >= 30 and cancelled_units >= 20:

        investigation_flags.append(
            "High product cancellation rate"
        )

    if cancellation_invoices >= 10:

        investigation_flags.append(
            "High number of cancellation invoices"
        )

    if not investigation_flags:

        investigation_flags.append(
            "No major rule-based alert"
        )

    # Final structured result
    result = {

        "status": "Success",

        "product_details": {

            "Product_Name": product_name,

            "StockCodes": [
                clean_value(code) for code in product_codes
            ],

            "Total_Units_Sold": clean_value(total_units_sold),

            "Cancelled_Units": clean_value(cancelled_units),

            "Cancellation_Rate_Percent": round(
                cancellation_rate, 2
            ),

            "Sales_Invoices": clean_value(sales_invoices),

            "Cancellation_Invoices": clean_value(
                cancellation_invoices
            ),

            "Purchasing_Customers": clean_value(
                purchasing_customers
            ),

            "Customers_With_Cancellations": clean_value(
                cancellation_customers
            ),

            "Customers_In_Both_Groups": customers_in_both,

            "Total_Sales_Value": round(
                float(total_sales_value), 2
            ),

            "Cancellation_Value": round(
                float(cancellation_value), 2
            ),

            "Net_Sales_Value": round(
                float(net_sales), 2
            )
        },

        "monthly_trend": dataframe_to_records(
            monthly_trend
        ),

        "investigation_flags": investigation_flags
    }

    return result


def customer_analysis(customer_id):

    try:
        customer_id = float(customer_id)

    except (ValueError, TypeError):

        return {
            "status": "Invalid Customer ID",
            "message": "Please enter a valid numeric Customer ID."
        }

    # Get customer records
    customer_data = df[
        df["Customer ID"] == customer_id
    ].copy()

    if customer_data.empty:

        return {
            "status": "Not Found",
            "message": "Customer ID not found."
        }

    # Purchase records
    purchases = sales_df[
        sales_df["Customer ID"] == customer_id
    ].copy()

    # Cancellation records
    cancellations = cancellation_df[
        cancellation_df["Customer ID"] == customer_id
    ].copy()

    # Purchase metrics
    total_invoices = purchases["InvoiceNo"].nunique()

    total_units_purchased = purchases["Quantity"].sum()

    total_spending = (
        purchases["Quantity"] * purchases["Price"]
    ).sum()

    unique_products = purchases["StockCode"].nunique()

    # Cancellation metrics
    cancellation_count = (
        cancellations["InvoiceNo"].nunique()
    )

    cancellation_records = len(cancellations)

    cancelled_units = abs(
        cancellations["Quantity"].sum()
    )

    cancellation_value = (
        abs(
            cancellations["Quantity"]
            * cancellations["Price"]
        )
    ).sum()

    # Customer cancellation rate
    total_transactions = total_invoices + cancellation_count

    if total_transactions > 0:

        cancellation_rate = (
            cancellation_count / total_transactions
        ) * 100

    else:
        cancellation_rate = 0

    # Frequently purchased products
    frequent_products = (
        purchases.groupby("Description")
        .agg(
            Total_Quantity=("Quantity", "sum"),
            Purchase_Invoices=("InvoiceNo", "nunique")
        )
        .sort_values(
            "Total_Quantity",
            ascending=False
        )
        .head(10)
        .reset_index()
    )

    # Purchase history
    purchase_history = purchases[
        [
            "InvoiceNo",
            "StockCode",
            "Description",
            "Quantity",
            "InvoiceDate",
            "Price"
        ]
    ].sort_values(
        "InvoiceDate",
        ascending=False
    )

    # Cancellation history
    cancellation_history = cancellations[
        [
            "InvoiceNo",
            "StockCode",
            "Description",
            "Quantity",
            "InvoiceDate",
            "Price"
        ]
    ].sort_values(
        "InvoiceDate",
        ascending=False
    )

    # Purchase and cancellation dates
    first_purchase = (
        purchases["InvoiceDate"].min()
        if not purchases.empty else None
    )

    last_purchase = (
        purchases["InvoiceDate"].max()
        if not purchases.empty else None
    )

    if pd.notna(first_purchase) and pd.notna(last_purchase):

        purchase_duration = (
            last_purchase - first_purchase
        ).days

    else:
        purchase_duration = 0

    # Behaviour investigation flags
    investigation_flags = []

    if cancellation_count >= 3:

        investigation_flags.append(
            "Repeated cancellation invoices"
        )

    if cancellation_rate >= 30 and cancellation_count > 0:

        investigation_flags.append(
            "High customer cancellation rate"
        )

    if not investigation_flags:

        investigation_flags.append(
            "No major rule-based alert"
        )

    # Final structured result
    result = {

        "status": "Success",

        "customer_details": {

            "Customer_ID": clean_value(customer_id),

            "Total_Purchase_Invoices": clean_value(
                total_invoices
            ),

            "Total_Units_Purchased": clean_value(
                total_units_purchased
            ),

            "Total_Spending": round(
                float(total_spending), 2
            ),

            "Unique_Products": clean_value(
                unique_products
            ),

            "Cancellation_Invoices": clean_value(
                cancellation_count
            ),

            "Cancellation_Records": clean_value(
                cancellation_records
            ),

            "Cancelled_Units": clean_value(
                cancelled_units
            ),

            "Cancellation_Value": round(
                float(cancellation_value), 2
            ),

            "Cancellation_Rate_Percent": round(
                cancellation_rate, 2
            ),

            "Purchase_Duration_Days": clean_value(
                purchase_duration
            ),

            "First_Purchase": clean_value(first_purchase),

            "Last_Purchase": clean_value(last_purchase)
        },

        "frequent_products": dataframe_to_records(
            frequent_products
        ),

        "purchase_history": dataframe_to_records(
            purchase_history.head(20)
        ),

        "cancellation_history": dataframe_to_records(
            cancellation_history
        ),

        "investigation_flags": investigation_flags
    }

    return result


def product_analysis_with_ml(search_value):

    # Step 1: Get existing product analytics
    result = product_analysis(search_value)

    # Step 2: Find matching product codes
    search_text = str(search_value).strip()

    # Case-insensitive, like product_analysis() (85123a == 85123A)
    exact_match = df[
        df["StockCode"].astype(str).str.strip().str.upper() == search_text.upper()
    ]

    if not exact_match.empty:
        product_codes = exact_match["StockCode"].unique()
    else:
        description_match = df[
            df["Description"].astype(str).str.contains(
                search_text, case=False, na=False, regex=False
            )
        ]

        product_codes = description_match["StockCode"].unique()

    if len(product_codes) == 0:
        return result

    # Step 3: Find customers associated with this product
    product_transactions = df[
        df["StockCode"].isin(product_codes)
    ]

    customer_ids = (
        product_transactions["Customer ID"]
        .dropna()
        .unique()
    )

    # Step 4: Get ML results of those customers
    related_customers = customer_ml_features[
        customer_ml_features["Customer ID"].isin(customer_ids)
    ].copy()

    # Step 5: Calculate segment distribution
    segment_distribution = (
        related_customers["Customer_Segment"]
        .value_counts()
        .to_dict()
    )

    # Step 6: Count anomalous customers
    anomaly_count = (
        related_customers["Anomaly_Status"] == "Anomaly"
    ).sum()

    normal_count = (
        related_customers["Anomaly_Status"] == "Normal"
    ).sum()

    # Step 7: Get top unusual customers
    unusual_customers = related_customers[
        related_customers["Anomaly_Status"] == "Anomaly"
    ].sort_values(
        "Anomaly_Score", ascending=False
    )

    customer_columns = [
        "Customer ID",
        "Customer_Segment",
        "Cancellation_Invoices",
        "Cancellation_Rate_Percent",
        "Anomaly_Status",
        "Anomaly_Score"
    ]

    unusual_customer_records = unusual_customers[
        customer_columns
    ].head(10).to_dict(orient="records")

    # Step 8: Add ML results to product analytics
    result["ml_customer_insights"] = {
        "associated_customers": int(len(related_customers)),
        "segment_distribution": {
            str(k): int(v)
            for k, v in segment_distribution.items()
        },
        "normal_customers": int(normal_count),
        "anomalous_customers": int(anomaly_count),
        "top_unusual_customers": unusual_customer_records
    }

    return result

def customer_analysis_with_ml(customer_id):

    # Step 1: Get existing customer analytics
    result = customer_analysis(customer_id)

    # Step 2: Find customer in ML results
    try:
        customer_id = float(customer_id)
    except (ValueError, TypeError):
        return result

    ml_result = customer_ml_features[
        customer_ml_features["Customer ID"] == customer_id
    ]

    if ml_result.empty:
        result["ml_insights"] = {
            "message": "ML results not available for this customer."
        }
        return result

    # Step 3: Get the customer's ML information
    customer = ml_result.iloc[0]

    result["ml_insights"] = {
        "customer_segment": int(customer["Customer_Segment"]),
        "anomaly_status": customer["Anomaly_Status"],
        "anomaly_score": float(customer["Anomaly_Score"]),
        "cancellation_rate": float(
            customer["Cancellation_Rate_Percent"]
        ),
        "purchase_invoices": int(customer["Purchase_Invoices"]),
        "cancellation_invoices": int(
            customer["Cancellation_Invoices"]
        )
    }

    return result

