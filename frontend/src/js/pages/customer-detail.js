/* Customer detail: profile, anomaly gauge, segment comparison, cancellations by month, history. */
import { h, api, ApiError, link, icon, clear, fmtInt, fmtMoney, fmtMoney2, fmtPct, fmtCompact, fmtDateStr, fmtMonthLong, fmtMonthShort, highRiskSegment, segmentInfo } from "../core.js";
import { card, cardHeader, skeleton, errorState, emptyState, infoTip, pill, metric, metricGrid, backLink } from "../ui.js";
import { xyChart, tipBox } from "../charts.js";
import { addButton } from "../investigate.js";

const RULES = "Rule-based flags come from fixed thresholds, not from a model. Customers are flagged for 3 or more cancellation invoices, or for a cancellation rate of 30% or more (with at least one cancellation).";

export default function customerDetailPage(ctx) {
  const id = ctx.params.id;
  const host = h("div");
  const run = () => {
    clear(host).append(h("div", { class: "stack", "aria-busy": "true", "aria-label": "Loading customer" },
      skeleton("", { height: "36px", width: "288px" }), skeleton("", { height: "110px" }),
      h("div", { class: "grid xl-2" }, skeleton("", { height: "300px" }), skeleton("", { height: "300px" }))));
    Promise.all([api.customer(id), api.overview().catch(() => undefined)]).then(
      ([d, o]) => { clear(host).append(detail(d, id, o)); },
      (err) => {
        if (err instanceof ApiError && (err.status === 404 || err.status === 422)) {
          clear(host).append(h("div", null, backLink("/customers", "Customer search"),
            emptyState("userX", err.status === 404 ? "Customer not found" : "That isn’t a valid customer ID", err.message,
              link("/customers", { class: "btn primary" }, "Search again"))));
        } else clear(host).append(errorState(err, run));
      });
  };
  run();
  return host;
}

function gauge(score, o) {
  const min = o?.meta.anomaly_score_min ?? -0.2, max = o?.meta.anomaly_score_max ?? 0.2;
  const pos = (v) => `${Math.min(Math.max(((v - min) / (max - min)) * 100, 0), 100)}%`;
  const flagged = score > 0;
  return h("div", null,
    h("div", { class: "cu-score num" }, h("span", null, score.toFixed(3)),
      flagged ? pill("cancel", icon("triangleAlert", 13), " Flagged as anomaly") : pill("neutral", icon("shieldCheck", 13), " Normal")),
    h("div", { class: "cu-gauge", role: "img", "aria-label": `Anomaly score ${score.toFixed(3)} on a scale from ${min} to ${max}. Scores above 0 are flagged.` },
      h("div", { class: "cu-g-left", style: { width: pos(0) } }),
      h("div", { class: "cu-g-right", style: { left: pos(0) } }),
      h("div", { class: "cu-g-zero", style: { left: pos(0) } }),
      h("div", { class: "cu-g-dot", style: { left: pos(score), background: flagged ? "rgb(var(--cancel))" : "rgb(var(--accent))" } })),
    h("div", { class: "cu-g-labels num" }, h("span", null, `${min.toFixed(2)} least unusual`), h("span", null, "Flag line at 0"), h("span", null, `${max.toFixed(2)} most unusual`)));
}

function compareRow(label, mine, avg, fmt) {
  const ratio = avg > 0 ? mine / avg : null;
  return h("tr", null, h("td", { class: "muted" }, label), h("td", { class: "r strong" }, fmt(mine)), h("td", { class: "r muted" }, fmt(avg)),
    h("td", { class: "r faint" }, ratio == null ? "–" : ratio >= 10 ? `${Math.round(ratio)}×` : `${ratio.toFixed(1)}×`));
}

function cancelMonths(rows, o) {
  if (rows.length === 0) return h("p", { class: "cu-none" }, "No cancellations on record.");
  const by = new Map();
  rows.forEach((r) => { const k = r.InvoiceDate.slice(0, 7); by.set(k, (by.get(k) ?? 0) + Math.abs(r.Quantity)); });
  const axis = o?.monthly.map((m) => m.month) ?? [...by.keys()].sort();
  const data = axis.map((m) => ({ month: m, units: by.get(m) ?? 0 }));
  return h("div", { class: "chart-pad" }, xyChart({
    data, x: (d) => d.month, xTick: (m) => fmtMonthShort(m), height: 230, margin: { l: 44 }, yFmt: fmtCompact, ariaLabel: "Units cancelled by month",
    layers: [{ type: "bar", value: (d) => d.units, color: "cancel" }],
    tooltip: (d) => tipBox(fmtMonthLong(d.month), [["Units cancelled", fmtInt(d.units)]]),
  }));
}

function historyTable(title, subtitle, rows, cancel) {
  let all = false, f = "";
  const body = h("div");
  const filter = rows.length > 8 ? h("input", { class: "input cu-filter", placeholder: "Filter", "aria-label": `Filter ${title}`, onInput: (e) => { f = e.target.value; paint(); } }) : null;
  function paint() {
    clear(body);
    if (rows.length === 0) { body.append(h("p", { class: "cu-none" }, "Nothing on record.")); return; }
    const t = f.trim().toLowerCase();
    const filtered = t ? rows.filter((r) => `${r.Description ?? ""} ${r.StockCode} ${r.InvoiceNo}`.toLowerCase().includes(t)) : rows;
    const shown = all ? filtered : filtered.slice(0, 8);
    const trs = shown.map((r) => h("tr", null,
      h("td", { class: "muted cu-nowrap" }, fmtDateStr(r.InvoiceDate)),
      h("td", { class: "cu-mono muted" }, r.InvoiceNo),
      h("td", { class: "cu-prod" }, link(`/products/${encodeURIComponent(r.StockCode)}`, { class: "cu-plink" }, r.Description ?? r.StockCode)),
      h("td", { class: ["r", cancel ? "cu-cancel" : ""] }, fmtInt(Math.abs(r.Quantity))),
      h("td", { class: "r" }, fmtMoney2(r.Price)),
      h("td", { class: "r strong" }, fmtMoney2(Math.abs(r.Quantity) * r.Price))));
    if (!trs.length) trs.push(h("tr", null, h("td", { colspan: 6, class: "cu-nomatch" }, `No rows match “${f}”.`)));
    body.append(h("div", { class: "table-wrap cu-tw" }, h("table", { class: "tbl cu-tbl" },
      h("thead", null, h("tr", null, h("th", null, "Date"), h("th", null, "Invoice"), h("th", null, "Product"), h("th", { class: "r" }, "Units"), h("th", { class: "r" }, "Unit price"), h("th", { class: "r" }, "Value"))),
      h("tbody", null, ...trs))));
    if (filtered.length > 8) body.append(h("div", { class: "cu-more" }, h("button", { class: "link", onClick: () => { all = !all; paint(); } }, all ? "Show fewer" : `Show all ${fmtInt(filtered.length)}`)));
  }
  paint();
  return card(null, cardHeader(title, subtitle, filter), body);
}

function detail(d, id, o) {
  const c = d.customer_details, ml = d.ml_insights;
  const seg = ml?.customer_segment;
  const info = seg != null ? segmentInfo(o, seg) : undefined;
  const hi = o ? highRiskSegment(o) : -1;
  const noneFlag = d.investigation_flags.length === 0 || d.investigation_flags.every((f) => f.startsWith("No major"));
  const maxQty = Math.max(1, ...d.frequent_products.map((p) => p.Total_Quantity));
  const cancelOnly = c.Total_Purchase_Invoices === 0;
  const n1 = (n) => n.toFixed(n % 1 ? 1 : 0);

  return h("div", { class: "stack" },
    h("div", null, backLink("/customers", "Customer search"),
      h("div", { class: "cu-head" },
        h("div", null,
          h("h1", { class: "page-title" }, "Customer ", h("span", { class: "cu-mono" }, id)),
          h("div", { class: "row cu-meta" },
            seg != null ? pill(seg === hi ? "accent" : "neutral", `Segment ${seg}${info ? ` · ${info.label}` : ""}`) : null,
            ml?.anomaly_status ? (ml.anomaly_status === "Anomaly" ? pill("cancel", icon("triangleAlert", 13), " Anomaly") : pill("neutral", icon("shieldCheck", 13), " Normal")) : null,
            h("span", { class: "faint cu-small" }, c.First_Purchase ? `Active ${fmtDateStr(c.First_Purchase)} to ${fmtDateStr(c.Last_Purchase)} (${fmtInt(c.Purchase_Duration_Days)} days)` : "No purchases on record"))),
        h("div", { class: "row" },
          addButton(c.Customer_ID),
          noneFlag ? pill("neutral", icon("shieldCheck", 13), " No rule-based alert") : d.investigation_flags.map((f) => pill("cancel", icon("triangleAlert", 13), " " + f)),
          infoTip(RULES)))),

    cancelOnly ? h("div", { class: "cu-notice" }, "This customer has cancellation records but no purchase invoices in the dataset, so their cancellation rate is 100% by construction.") : null,

    metricGrid([
      metric({ dot: "accent", label: "Total spending", value: fmtMoney(c.Total_Spending), sub: `${fmtInt(c.Total_Purchase_Invoices)} purchase invoices` }),
      metric({ dot: "accent", label: "Units purchased", value: fmtInt(c.Total_Units_Purchased), sub: `${fmtInt(c.Unique_Products)} different products` }),
      metric({ dot: "cancel", label: "Units cancelled", value: fmtInt(c.Cancelled_Units), sub: `${fmtInt(c.Cancellation_Invoices)} cancellation invoices` }),
      metric({ dot: "cancel", label: "Cancelled value", value: fmtMoney(c.Cancellation_Value), sub: `${fmtPct(c.Cancellation_Rate_Percent)} cancellation rate` }),
    ], "c4"),

    ml && ml.anomaly_score != null ? h("div", { class: "grid xl-2" },
      card(null, cardHeader("How unusual is this customer?", "Isolation Forest score from this customer’s purchase and cancellation behaviour. Scores above 0 are flagged.",
        infoTip("Higher scores mean the customer is easier to separate from everyone else, so their pattern is more unusual. A flag is a reason to look closer, not a verdict.")),
        h("div", { class: "cu-gauge-wrap" }, gauge(ml.anomaly_score, o))),
      info ? card(null, cardHeader(`Compared with Segment ${seg}`, `Against the average customer in this segment (${fmtInt(info.customers)} customers).`),
        h("div", { class: "table-wrap" }, h("table", { class: "tbl cu-cmp" },
          h("thead", null, h("tr", null, h("th", null, "Measure"), h("th", { class: "r" }, "This customer"), h("th", { class: "r" }, "Segment average"), h("th", { class: "r" }, "Multiple"))),
          h("tbody", null,
            compareRow("Purchase invoices", c.Total_Purchase_Invoices, info.avg_purchases, n1),
            compareRow("Total spending", c.Total_Spending, info.avg_spending, fmtMoney),
            compareRow("Cancellation invoices", c.Cancellation_Invoices, info.avg_cancellations, n1),
            compareRow("Cancellation rate", c.Cancellation_Rate_Percent, info.avg_cancellation_rate_percent, (n) => fmtPct(n)))))) : null) : null,
    ml?.message && ml.anomaly_score == null ? h("div", { class: "cu-notice plain" }, ml.message) : null,

    h("div", { class: "grid xl-2" },
      card(null, cardHeader("Cancellations by month", "Units cancelled across all of this customer’s cancellation records."), cancelMonths(d.cancellation_history, o)),
      card(null, cardHeader("Most bought products", "Top 10 by units purchased."),
        d.frequent_products.length === 0 ? h("p", { class: "cu-none" }, "No purchases on record.") :
          h("ul", { class: "cu-fp" }, ...d.frequent_products.map((p) => h("li", null,
            h("div", { class: "cu-fp-row" }, h("span", { class: "cu-fp-name" }, p.Description), h("span", { class: "num muted cu-fp-n" }, `${fmtInt(p.Total_Quantity)} units · ${fmtInt(p.Purchase_Invoices)} invoices`)),
            h("div", { class: "cu-fp-bar" }, h("div", { style: { width: `${Math.max((p.Total_Quantity / maxQty) * 100, 1.5)}%` } }))))))),

    historyTable("Cancellation history", `All ${fmtInt(d.cancellation_history.length)} cancelled lines, newest first.`, d.cancellation_history, true),
    historyTable("Recent purchases", `The latest ${fmtInt(d.purchase_history.length)} purchase lines.`, d.purchase_history, false));
}
