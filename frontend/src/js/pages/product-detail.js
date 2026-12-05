/* Product detail: /products/:code (one product) and /products/group?q=... (all matches combined). */
import { h, icon, api, ApiError, link, fmtInt, fmtMoney, fmtPct, fmtMonthShort, fmtMonthLong, highRiskSegment, segColor, segmentInfo } from "../core.js";
import { card, cardHeader, emptyState, infoTip, load, metric, metricGrid, pill, segBar, skeleton, backLink } from "../ui.js";
import { xyChart, tipBox } from "../charts.js";

const RULES = "Rule-based flags come from fixed thresholds, not from a model. Products are flagged when at least 30% of units sold were cancelled (with 20 or more units cancelled), or when there are 10 or more cancellation invoices.";

/** Merge sparse per-month data onto the dataset's full month axis (missing months = 0). */
export function toPairRows(axis, data) {
  const by = new Map(data.map((d) => [d.Month.slice(0, 7), d]));
  return axis.map((m) => {
    const d = by.get(m.month);
    return { month: m.month, sold: d?.Units_Sold ?? 0, cancelled: d?.Cancelled_Units ?? 0, partial: m.partial };
  });
}

/** Two aligned panels, one axis each: units sold (area) above units cancelled (bars), with a shared crosshair. */
export function monthlyPair(rows, { soldHeight = 150, cancelHeight = 170 } = {}) {
  const group = `pr-pair-${Math.random().toString(36).slice(2, 7)}`;
  const yFmt = (v) => (Number.isInteger(v) ? (v >= 1000 ? fmtCompactSafe(v) : String(v)) : "");
  const tick = (ym, i, d) => fmtMonthShort(ym) + (d.partial ? "*" : "");
  return h("div", { class: "pr-pair chart-pad" },
    h("div", { class: "chart-label" }, h("span", { class: "dot accent" }), "Units sold"),
    xyChart({ data: rows, x: (d) => d.month, height: soldHeight, showX: false, margin: { t: 8, r: 16, b: 4, l: 48 }, yFmt, group,
      layers: [{ type: "area", value: (d) => d.sold, color: "accent" }], ariaLabel: "Units sold per month" }),
    h("div", { class: "chart-label pr-gap" }, h("span", { class: "dot cancel" }), "Units cancelled"),
    xyChart({ data: rows, x: (d) => d.month, xTick: tick, height: cancelHeight, margin: { t: 8, r: 16, b: 26, l: 48 }, yFmt, group,
      layers: [{ type: "bar", value: (d) => d.cancelled, color: "cancel", opacityFn: (d) => (d.partial ? 0.6 : 1), dashFn: (d) => d.partial, maxBar: 30 }],
      tooltip: (r) => tipBox(fmtMonthLong(r.month), [
        ["Units sold", fmtInt(r.sold)], ["Units cancelled", fmtInt(r.cancelled)],
        ["Cancelled / sold", r.sold > 0 ? fmtPct((r.cancelled / r.sold) * 100) : "no sales"]],
        r.partial ? "Partial month: data ends on the 9th." : null),
      ariaLabel: "Units cancelled per month" }));
}
const fmtCompactSafe = (v) => new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 }).format(v);

function flags(list) {
  const none = list.length === 0 || list.every((f) => f.startsWith("No major"));
  return h("div", { class: "pr-flags" },
    none ? pill("neutral", icon("shieldCheck", 13), " No rule-based alert") : list.map((f) => pill("cancel", icon("triangleAlert", 13), " ", f)),
    infoTip(RULES));
}
const banner = (...kids) => h("div", { class: "pr-banner" }, icon("info", 16), h("div", null, ...kids));
const crow = (k, v) => h("div", { class: "pr-crow" }, h("dt", null, k), h("dd", null, fmtInt(v)));

function detailSkeleton() {
  return h("div", { class: "stack", "aria-busy": "true", "aria-label": "Loading product" },
    skeleton("pr-sk-title"), skeleton("pr-sk-metrics"), h("div", { class: "pr-split" }, skeleton("pr-sk-card"), skeleton("pr-sk-card")));
}

export default function page(ctx) {
  const isGroup = location.hash.split("?")[0].endsWith("/group");
  const query = isGroup ? (ctx.query.q || "") : (ctx.params.code || "");
  if (!query.trim()) { location.replace("#/products"); return h("div"); }
  const host = h("div");
  load(host, async () => {
    const [d, overview] = await Promise.all([
      api.product(query).catch((e) => (e instanceof ApiError && e.status === 404 ? { notFound: e } : Promise.reject(e))),
      api.overview().catch(() => null),
    ]);
    return { d, overview };
  }, ({ d, overview }) => {
    if (d.notFound) {
      return h("div", null, backLink("/products", "Product search"),
        emptyState("searchX", "Product not found", d.notFound.message, link("/products", { class: "btn primary" }, "Search again")));
    }
    return detail(d, query, isGroup, overview);
  }, { skeleton: detailSkeleton() });
  return host;
}

function detail(d, query, isGroup, overview) {
  const p = d.product_details, m = d.match, ml = d.ml_customer_insights;
  const noSales = p.Total_Units_Sold === 0;
  const above = !noSales && p.Cancellation_Rate_Percent > 100;
  const hi = overview ? highRiskSegment(overview) : -1;

  const head = h("div", null,
    backLink(isGroup ? `/products?q=${encodeURIComponent(query)}` : "/products", isGroup ? "Back to matches" : "Product search"),
    h("div", { class: "pr-head" },
      h("div", { class: "pr-headtext" },
        h("h1", { class: "page-title pr-h1" }, isGroup ? `All products matching “${query}”` : p.Product_Name),
        h("div", { class: "pr-codes" }, isGroup ? h("span", null, `Combined across ${fmtInt(m?.matched_products ?? p.StockCodes.length)} products`) : p.StockCodes.map((c) => h("span", { class: "pr-chip" }, c)))),
      flags(d.investigation_flags)));

  const out = [head];
  if (m?.kind === "non_product" && !isGroup) out.push(banner("This stock code is a service or adjustment line (for example postage, a discount or a manual entry), not a catalogue product. It is excluded from product rankings."));
  if (isGroup) out.push(banner(`These figures add up every product whose name contains “${query}”. Open a single product from the match list for its own analysis.`));

  out.push(metricGrid([
    metric({ dot: "accent", label: "Units sold", value: fmtInt(p.Total_Units_Sold), sub: `${fmtInt(p.Sales_Invoices)} sales invoices` }),
    metric({ dot: "cancel", label: "Units cancelled", value: fmtInt(p.Cancelled_Units), sub: `${fmtInt(p.Cancellation_Invoices)} cancellation invoices` }),
    metric({ dot: "cancel", label: "Cancellation rate", value: noSales ? "n/a" : fmtPct(p.Cancellation_Rate_Percent, 2),
      sub: noSales ? "No units sold in this period" : above ? pill("cancel", "More cancelled than sold") : "of units sold" }),
    metric({ label: "Sales value", value: fmtMoney(p.Total_Sales_Value) }),
    metric({ label: "Cancelled value", value: fmtMoney(p.Cancellation_Value) }),
    metric({ label: "Net value", value: fmtMoney(p.Net_Sales_Value), sub: "Sales minus cancelled" }),
  ]));

  const chartBody = overview ? monthlyPair(toPairRows(overview.monthly, d.monthly_trend)) : skeleton("pr-sk-chart");
  out.push(h("div", { class: "pr-split" },
    card(null, cardHeader("Sales and cancellations by month", "Months with no activity show as zero. The last month is partial: data ends on 9 Dec 2011."), chartBody),
    card(null, cardHeader("Customers involved", "Distinct customers with an ID."),
      h("dl", { class: "pr-crows num" }, crow("Bought this product", p.Purchasing_Customers), crow("Cancelled this product", p.Customers_With_Cancellations), crow("Did both", p.Customers_In_Both_Groups)),
      p.Purchasing_Customers > 0 ? h("p", { class: "pr-bothnote num" }, `${fmtPct((p.Customers_In_Both_Groups / p.Purchasing_Customers) * 100)} of the customers who bought this product also cancelled it.`) : null)));

  if (ml) {
    const segEntries = Object.entries(ml.segment_distribution);
    out.push(h("div", { class: "pr-split pr-split-b" },
      card({ class: "pr-mlcard" },
        cardHeader("Who is attached to this product", `${fmtInt(ml.associated_customers)} identified customers bought or cancelled it.`,
          infoTip("Segments come from K-Means and the anomaly flag from Isolation Forest, both computed on each customer’s whole history, not just this product.")),
        h("div", { class: "pr-mlbody" },
          h("div", { class: "pr-sub" }, "By segment"),
          segBar(segEntries.map(([k, v]) => ({ key: k, value: v, color: segColor(overview, Number(k)) })), "Customers by segment"),
          h("ul", { class: "pr-legendlist num" }, ...segEntries.sort(([a], [b]) => Number(a) - Number(b)).map(([k, v]) => {
            const si = segmentInfo(overview, Number(k));
            return h("li", null, h("span", { class: "pr-lk" }, h("i", { class: "pr-sw", style: { background: segColor(overview, Number(k)) } }), `Segment ${k}${si ? ` · ${si.label}` : ""}`), h("span", { class: "pr-lv" }, fmtInt(v)));
          })),
          h("div", { class: "pr-sub pr-sub2" }, "By anomaly status"),
          segBar([{ key: "n", value: ml.normal_customers, color: "rgb(var(--ink-3) / .45)" }, { key: "a", value: ml.anomalous_customers, color: "rgb(var(--accent))" }], "Normal versus anomalous customers"),
          h("ul", { class: "pr-legendlist num pr-last" },
            h("li", null, h("span", { class: "pr-lk" }, h("i", { class: "pr-sw", style: { background: "rgb(var(--ink-3) / .45)" } }), "Normal"), h("span", { class: "pr-lv" }, fmtInt(ml.normal_customers))),
            h("li", null, h("span", { class: "pr-lk" }, h("i", { class: "pr-sw", style: { background: "rgb(var(--accent))" } }), "Anomalous"),
              h("span", { class: "pr-lv" }, `${fmtInt(ml.anomalous_customers)} (${fmtPct((ml.anomalous_customers / Math.max(ml.associated_customers, 1)) * 100)})`))))),
      card(null, cardHeader("Most unusual customers for this product", "Highest anomaly scores among the customers above."),
        ml.top_unusual_customers.length === 0 ? h("p", { class: "pr-empty" }, "No scored customers.") :
          h("div", { class: "table-wrap pr-tablewrap" }, h("table", { class: "pr-tbl pr-tbl-ml num" },
            h("thead", null, h("tr", null, h("th", null, "Customer"), h("th", null, "Segment"), h("th", { class: "r" }, "Score"), h("th", { class: "r" }, "Cancel invoices"), h("th", { class: "r" }, "Cancel rate"))),
            h("tbody", null, ...ml.top_unusual_customers.map((c) => h("tr", null,
              h("td", null, link(`/customers/${c["Customer ID"]}`, { class: "pr-custid" }, String(c["Customer ID"]))),
              h("td", null, pill(c.Customer_Segment === hi ? "accent" : "neutral", `Segment ${c.Customer_Segment}`)),
              h("td", { class: "r strong" }, c.Anomaly_Score.toFixed(3)), h("td", { class: "r" }, fmtInt(c.Cancellation_Invoices)), h("td", { class: "r" }, fmtPct(c.Cancellation_Rate_Percent))))))))));
  }
  return h("div", { class: "stack" }, ...out);
}
