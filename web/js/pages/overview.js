/* Overview page */
import { h, s, icon, link, api, fmtCompact, fmtCompactKpi, fmtDate, fmtInt, fmtMoney, fmtMoneyCompact, fmtMonthLong, fmtMonthShort, fmtPct } from "../core.js";
import { card, cardHeader, infoTip, pill, metric, skeleton, load } from "../ui.js";
import { xyChart, niceScale, tipBox } from "../charts.js";

const rise = (i, node) => { node.classList.add("rise"); node.style.animationDelay = `${i * 70}ms`; return node; };
const ACCENT = "rgb(var(--accent))";
const MUTED = "rgb(var(--ink-3) / .45)";
const hiSegment = (d) => [...d.segments].sort((a, b) => b.avg_cancellation_rate_percent - a.avg_cancellation_rate_percent)[0].segment;

/* ------------------------------------------------------------ KPI strip */
function kpiStrip(d) {
  const k = d.kpis;
  return card({ class: "metric-card" }, h("div", { class: "metric-grid c5" },
    metric({ dot: "accent", label: "Units sold", value: fmtCompactKpi(k.units_sold), sub: `${fmtMoneyCompact(k.sales_value)} in sales value` }),
    metric({ dot: "cancel", label: "Units cancelled", value: fmtCompactKpi(k.cancelled_units), sub: `${fmtPct(k.cancellation_rate_percent, 2)} of units sold` }),
    metric({ dot: "cancel", label: "Cancelled value", value: fmtMoneyCompact(k.cancellation_value), sub: `${fmtPct(k.cancellation_value_rate_percent)} of sales value` }),
    metric({ label: "Net value", value: fmtMoneyCompact(k.net_value), sub: "Sales value minus cancelled value" }),
    metric({ wide: true, label: "Anomalous customers", value: fmtInt(k.anomalous_customers), sub: `${fmtPct(k.anomalous_customer_percent)} of ${fmtInt(d.meta.customers_scored)} scored customers` })));
}

/* ------------------------------------------------------------ Trend: two aligned panels, one axis each */
function monthTip(m, focus) {
  const row = (k, v, strong) => h("div", null, h("dt", null, k), h("dd", { class: strong ? "strong" : "" }, v));
  return h("div", { class: "tt-box ov-tt" },
    h("div", { class: "ov-tt-head" }, h("span", { class: "tt-title" }, fmtMonthLong(m.month)), m.spike ? pill("cancel", "Flagged") : null),
    h("dl", { class: "tt-rows num" },
      row("Units sold", fmtInt(m.units_sold), focus === "sold"),
      row("Units cancelled", fmtInt(m.cancelled_units), focus === "cancelled"),
      row("Cancelled / sold", fmtPct(m.cancellation_rate_percent, 2)),
      row("Sales value", fmtMoney(m.sales_value)),
      row("Cancelled value", fmtMoney(m.cancellation_value))),
    m.partial ? h("p", { class: "tt-note" }, "Partial month: data ends on the 9th.") : null);
}

/** Adds the value label above each flagged bar (redone whenever the chart redraws). */
function labelSpikes(wrap, d, margin, height, thr) {
  const dataMax = Math.max(...d.monthly.map((m) => m.cancelled_units), thr);
  const scale = niceScale(dataMax, 4);
  const paint = () => {
    const svg = wrap.querySelector("svg");
    if (!svg || svg.querySelector(".ov-spike-label-thr")) return;
    const W = svg.viewBox.baseVal.width, ih = height - margin.t - 26;
    const band = (W - margin.l - margin.r) / d.monthly.length;
    const ty = margin.t + ih - (thr / scale.max) * ih - 6;
    const th = s("text", { x: margin.l + band * 2.1, y: ty, class: "tick ref-label ov-spike-label-thr" });
    th.textContent = `Flag threshold ${fmtCompact(thr)}`;
    svg.append(th);
    d.monthly.forEach((m, i) => {
      if (!m.spike) return;
      const x = margin.l + band * i + band / 2;
      const y = margin.t + ih - (m.cancelled_units / scale.max) * ih - 7;
      const t = s("text", { x, y, "text-anchor": "middle", class: "ov-spike-label num" });
      t.textContent = fmtCompact(m.cancelled_units);
      svg.append(t);
    });
  };
  new MutationObserver(paint).observe(wrap, { childList: true });
  queueMicrotask(() => queueMicrotask(paint));
}

function trend(d) {
  const byMonth = new Map(d.monthly.map((m) => [m.month, m]));
  const flagged = d.monthly.filter((m) => m.spike);
  const flaggedShare = (flagged.reduce((t, m) => t + m.cancelled_units, 0) / d.kpis.cancelled_units) * 100;
  const thr = d.meta.spike_threshold_units;
  const tick = (ym) => fmtMonthShort(ym) + (byMonth.get(ym)?.partial ? "*" : "");

  const sold = xyChart({
    data: d.monthly, x: (m) => m.month, height: 168, showX: false, margin: { t: 8, r: 16, l: 52 }, yFmt: fmtCompact, group: "monthly",
    ariaLabel: "Units sold per month",
    layers: [{ type: "area", value: (m) => m.units_sold, color: "accent" }],
  });
  const cancelHeight = 212, cm = { t: 22, r: 16, l: 52 };
  const cancelled = xyChart({
    data: d.monthly, x: (m) => m.month, xTick: tick, height: cancelHeight, margin: cm, yFmt: fmtCompact, group: "monthly",
    ariaLabel: "Units cancelled per month, with the flag threshold",
    layers: [{ type: "bar", value: (m) => m.cancelled_units, color: "cancel", maxBar: 30, opacityFn: (m) => (m.partial ? 0.6 : 1), dashFn: (m) => m.partial }],
    refLines: [{ y: thr, color: "muted" }], // its label is drawn by labelSpikes so it can sit clear of the Jan bar
    tooltip: (m) => monthTip(m, "cancelled"),
  });
  labelSpikes(cancelled, d, cm, cancelHeight, thr);

  return card({},
    cardHeader("Monthly sales and cancellations",
      `${flagged.map((m) => fmtMonthShort(m.month)).join(" and ")} together hold ${fmtPct(flaggedShare, 0)} of all cancelled units. Both are flagged by the notebook’s rule: above the monthly mean plus 2 standard deviations.`,
      infoTip(`Rule: ${d.meta.spike_rule} (${fmtInt(thr)} units). Months marked * end on 9 Dec 2011, so they are partial.`)),
    h("div", { class: "chart-pad" },
      h("div", { class: "chart-label" }, h("span", { class: "dot accent" }), "Units sold"), sold,
      h("div", { class: "chart-label ov-second" }, h("span", { class: "dot cancel" }), "Units cancelled"), cancelled));
}

/* ------------------------------------------------------------ Segments */
function segments(d) {
  const segs = [...d.segments].sort((a, b) => a.avg_cancellation_rate_percent - b.avg_cancellation_rate_percent);
  const hi = segs[segs.length - 1];
  const tone = (x) => (x.segment === hi.segment ? ACCENT : MUTED);
  const stat = (k, v) => h("div", null, h("dt", null, k), h("dd", null, v));
  return card({ class: "ov-col" },
    cardHeader("Who the cancellations come from",
      `Segment ${hi.segment} is ${fmtPct(hi.customer_share_percent, 0)} of customers but ${fmtPct(hi.cancellation_value_share_percent, 0)} of cancelled value traced to a known customer.`,
      infoTip("K-Means returns only numbered segments (0 and 1). The descriptive names are derived from the cluster profile table, not produced by the model.")),
    h("div", { class: "ov-seg-top" },
      h("div", { class: "ov-cap" }, "Share of cancelled value by segment"),
      h("div", { class: "ov-bar", role: "img", "aria-label": segs.map((x) => `Segment ${x.segment}: ${fmtPct(x.cancellation_value_share_percent)}`).join(", ") },
        ...segs.map((x) => h("div", { style: { width: `${x.cancellation_value_share_percent}%`, background: tone(x) } }))),
      h("div", { class: "ov-bar-legend num" },
        ...segs.map((x) => h("span", null, h("i", { style: { background: tone(x) } }), `Segment ${x.segment} · ${fmtPct(x.cancellation_value_share_percent)}`)))),
    h("div", { class: "ov-seg-list" },
      ...[...segs].reverse().map((x) => h("div", { class: "ov-seg" },
        h("div", { class: "ov-seg-name" }, h("i", { style: { background: tone(x) } }), `Segment ${x.segment}`, h("span", { class: "muted ov-normal" }, `· ${x.label}`)),
        h("dl", { class: "ov-stats num" },
          stat("Customers", fmtInt(x.customers)), stat("Avg purchases", x.avg_purchases.toFixed(1)),
          stat("Avg spend", fmtMoney(x.avg_spending)), stat("Avg cancel rate", fmtPct(x.avg_cancellation_rate_percent)))))));
}

/* ------------------------------------------------------------ Top products */
function topProducts(d) {
  const rows = d.top_cancelled_products;
  const max = Math.max(...rows.map((r) => r.cancelled_units));
  const top2 = rows.slice(0, 2).reduce((t, r) => t + r.share_of_all_cancelled_units_percent, 0);
  return card({},
    cardHeader("Most cancelled products",
      `The top two alone make up ${fmtPct(top2, 0)} of all cancelled units. Postage, discounts and other non-product lines are excluded from this ranking.`,
      link("/cancellations", { class: "ov-more" }, "All rankings", icon("arrowUpRight", 14))),
    h("ul", { class: "ov-prod-list" },
      ...rows.map((r) => h("li", null,
        h("div", { class: "ov-prod-head" },
          link(`/products/${encodeURIComponent(r.stock_code)}`, { class: "ov-prod-name" }, r.description, h("span", { class: "ov-code" }, r.stock_code)),
          h("span", { class: "num ov-prod-val" }, fmtInt(r.cancelled_units))),
        h("div", { class: "ov-track" }, h("div", { style: { width: `${Math.max((r.cancelled_units / max) * 100, 1.5)}%` } })),
        h("div", { class: "ov-prod-meta num" },
          h("span", null, `${fmtPct(r.cancellation_rate_percent)} of ${fmtInt(r.units_sold)} units sold`),
          r.peak_month && r.peak_month_cancelled_units != null ? h("span", null, `Peak ${fmtMonthShort(r.peak_month)}: ${fmtInt(r.peak_month_cancelled_units)}`) : null,
          r.rate_exceeds_100 ? pill("cancel", "More cancelled than sold") : null)))));
}

/* ------------------------------------------------------------ Anomalies */
function topAnomalies(d) {
  const hi = hiSegment(d);
  const segs = [...d.segments].sort((a, b) => a.segment - b.segment);
  const total = segs.reduce((t, x) => t + x.anomalies, 0);
  const tone = (x) => (x.segment === hi ? ACCENT : MUTED);
  return card({ class: "ov-col" },
    cardHeader("Most unusual customers",
      "Highest Isolation Forest anomaly scores. A higher score means the customer’s purchase and cancellation pattern is more unusual.",
      link("/anomalies", { class: "ov-more" }, "Watchlist", icon("arrowUpRight", 14))),
    h("div", { class: "table-wrap ov-table" },
      h("table", { class: "ov-tbl num" },
        h("thead", null, h("tr", null,
          h("th", { class: "ov-l" }, "Customer"), h("th", null, "Segment"), h("th", { class: "ov-r" }, "Score"),
          h("th", { class: "ov-r" }, "Cancel invoices"), h("th", { class: "ov-r" }, "Cancel rate"), h("th", { class: "ov-r ov-last" }, "Spend"))),
        h("tbody", null, ...d.top_anomalies.map((a) => h("tr", null,
          h("td", { class: "ov-l" }, link(`/customers/${a.customer_id}`, { class: "ov-cust" }, String(a.customer_id))),
          h("td", null, pill(a.segment === hi ? "accent" : "neutral", `Segment ${a.segment}`)),
          h("td", { class: "ov-r strong" }, a.anomaly_score.toFixed(3)),
          h("td", { class: "ov-r" }, fmtInt(a.cancellation_invoices)),
          h("td", { class: "ov-r" }, fmtPct(a.cancellation_rate_percent)),
          h("td", { class: "ov-r ov-last" }, fmtMoney(a.total_spending))))))),
    h("div", { class: "ov-anom-foot" },
      h("div", { class: "ov-cap" }, `Where the ${fmtInt(total)} flagged customers sit`),
      h("div", { class: "ov-bar", role: "img", "aria-label": segs.map((x) => `Segment ${x.segment}: ${x.anomalies} flagged`).join(", ") },
        ...segs.map((x) => h("div", { style: { width: `${(x.anomalies / total) * 100}%`, background: tone(x) } }))),
      h("ul", { class: "ov-anom-list num" },
        ...segs.map((x) => h("li", null,
          h("span", null, h("i", { style: { background: tone(x) } }), `Segment ${x.segment}: ${fmtInt(x.anomalies)} flagged`),
          h("span", { class: "faint" }, `${fmtPct((x.anomalies / x.customers) * 100)} of its ${fmtInt(x.customers)} customers`))))));
}

/* ------------------------------------------------------------ Notes + page */
function notes(d) {
  return card({ class: "ov-notes" },
    h("h2", { class: "card-title" }, "How to read these numbers"),
    h("ul", null,
      h("li", null, `Totals and the monthly chart cover every stock code. Non-product lines (postage, discounts, manual entries) make up ${fmtPct(d.kpis.non_product_share_of_cancelled_units_percent)} of cancelled units.`),
      h("li", null, `Data ends on ${fmtDate(d.meta.date_to)}, so the last month is partial and marked with an asterisk.`),
      h("li", null, "A cancellation rate can pass 100% for a product when more units were cancelled than sold inside this period."),
      h("li", null, "Segment cancellation shares only count customers with an ID. Transactions without a customer ID cannot be assigned to a segment.")));
}

const loading = () => h("div", { class: "stack", "aria-busy": "true", "aria-label": "Loading overview" },
  skeleton("", { height: "36px", width: "288px" }), skeleton("", { height: "112px" }),
  h("div", { class: "grid ov-main" }, skeleton("", { height: "470px" }), skeleton("", { height: "470px" })));

export default function page() {
  const host = h("div");
  load(host, () => api.overview(), (d) => h("div", { class: "stack" },
    rise(0, h("div", null,
      h("h1", { class: "page-title" }, "Overview"),
      h("p", { class: "lede" }, `${fmtInt(d.kpis.cancelled_units)} of ${fmtInt(d.kpis.units_sold)} units sold were cancelled (${fmtPct(d.kpis.cancellation_rate_percent, 2)}), across ${fmtInt(d.meta.products_with_sales)} products, ${fmtInt(d.meta.customers_scored)} identified customers and ${d.meta.countries} countries.`))),
    rise(1, h("div", null, kpiStrip(d))),
    rise(2, h("div", { class: "grid ov-main" }, trend(d), segments(d))),
    rise(3, h("div", { class: "grid ov-lower" }, topProducts(d), topAnomalies(d))),
    rise(4, h("div", null, notes(d)))), { skeleton: loading() });
  return host;
}
