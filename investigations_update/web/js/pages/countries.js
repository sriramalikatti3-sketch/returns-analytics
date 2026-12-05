/* Country Analytics. */
import { h, api, icon, clear, fmtCompact, fmtInt, fmtMoney, fmtMoneyCompact, fmtPct, highRiskSegment, segmentInfo } from "../core.js";
import { card, cardHeader, load, metric, metricGrid, skeleton } from "../ui.js";
import { hbarChart } from "../charts.js";

/* ---------------------------------------------------------------- customer distribution (stacked, local chart) */
function customerMix(rows, overview) {
  const hi = overview ? highRiskSegment(overview) : 1;
  const lo = hi === 1 ? 0 : 1;
  const data = rows.map((r) => ({ name: r.country, lo: r.customers_by_segment[String(lo)] ?? 0, hi: r.customers_by_segment[String(hi)] ?? 0, anomalous: r.anomalous_customers, total: r.customers }));
  const loName = segmentInfo(overview, lo)?.label ?? `Segment ${lo}`;
  const hiName = segmentInfo(overview, hi)?.label ?? `Segment ${hi}`;
  const max = Math.max(1, ...data.map((d) => d.total));
  return h("div", null,
    h("div", { class: "co-legend" },
      h("span", null, h("i", { style: { background: "rgb(var(--muted))" } }), `Segment ${lo} · ${loName}`),
      h("span", null, h("i", { style: { background: "rgb(var(--accent))" } }), `Segment ${hi} · ${hiName}`)),
    h("div", { class: "co-mix", role: "list", "aria-label": "Customers by country and segment" },
      ...data.map((r) => h("div", { class: "co-mix-row", role: "listitem",
        title: `${r.name}: ${fmtInt(r.total)} customers (Segment ${lo}: ${fmtInt(r.lo)}, Segment ${hi}: ${fmtInt(r.hi)}), ${fmtInt(r.anomalous)} anomalous` },
        h("div", { class: "co-mix-name" }, r.name),
        h("div", { class: "co-mix-track" },
          h("div", { class: "co-mix-stack", style: { width: `${(r.total / max) * 100}%` } },
            r.lo > 0 ? h("div", { style: { flex: r.lo, background: "rgb(var(--muted))" } }) : null,
            r.hi > 0 ? h("div", { style: { flex: r.hi, background: "rgb(var(--accent))" } }) : null)),
        h("div", { class: "co-mix-val num" }, fmtCompact(r.total))))));
}

/* ---------------------------------------------------------------- sortable table */
const COLS = [
  { key: "country", label: "Country" },
  { key: "sales_value", label: "Sales value", right: true },
  { key: "sales_units", label: "Units sold", right: true },
  { key: "sales_invoices", label: "Sales invoices", right: true },
  { key: "cancellation_value", label: "Cancelled value", right: true },
  { key: "cancellation_invoices", label: "Cancel invoices", right: true },
  { key: "cancellation_rate_value_percent", label: "Rate (value)", right: true },
  { key: "cancellation_rate_units_percent", label: "Rate (units)", right: true },
  { key: "customers", label: "Customers", right: true },
  { key: "anomalous_customers", label: "Anomalous", right: true },
];
const dash = () => h("span", { class: "faint" }, "–");

function countryTable(rows) {
  let key = "sales_value", dir = -1, f = "";
  const thead = h("thead"), tbody = h("tbody");
  const input = h("input", { placeholder: "Filter", "aria-label": "Filter countries", onInput: (e) => { f = e.target.value; paintBody(); } });

  function paintHead() {
    clear(thead).append(h("tr", null, ...COLS.map((c) => h("th", { class: c.right ? "r" : "", "aria-sort": key === c.key ? (dir === 1 ? "ascending" : "descending") : "none" },
      h("button", { class: key === c.key ? "on" : "", onClick: () => click(c.key) }, c.label, key === c.key ? icon(dir === 1 ? "arrowUp" : "arrowDown", 12) : null)))));
  }
  function paintBody() {
    const t = f.trim().toLowerCase();
    const r = t ? rows.filter((x) => x.country.toLowerCase().includes(t)) : rows;
    const list = [...r].sort((a, b) => {
      const av = a[key] ?? -1, bv = b[key] ?? -1;
      return typeof av === "string" && typeof bv === "string" ? av.localeCompare(bv) * dir : (av - bv) * dir;
    });
    clear(tbody);
    list.forEach((r2) => tbody.append(h("tr", null,
      h("td", { class: "strong" }, r2.country),
      h("td", { class: "r" }, fmtMoney(r2.sales_value)),
      h("td", { class: "r" }, fmtInt(r2.sales_units)),
      h("td", { class: "r muted" }, fmtInt(r2.sales_invoices)),
      h("td", { class: "r" }, r2.cancellation_value ? fmtMoney(r2.cancellation_value) : dash()),
      h("td", { class: "r muted" }, fmtInt(r2.cancellation_invoices)),
      h("td", { class: "r" }, r2.cancellation_rate_value_percent == null ? dash() : fmtPct(r2.cancellation_rate_value_percent)),
      h("td", { class: "r" }, r2.cancellation_rate_units_percent == null ? dash() : fmtPct(r2.cancellation_rate_units_percent)),
      h("td", { class: "r" }, fmtInt(r2.customers)),
      h("td", { class: "r" }, fmtInt(r2.anomalous_customers)))));
    if (!list.length) tbody.append(h("tr", null, h("td", { colspan: COLS.length, class: "co-none" }, `No country matches “${f}”.`)));
  }
  function click(k) {
    if (k === key) dir = dir === 1 ? -1 : 1; else { key = k; dir = k === "country" ? 1 : -1; }
    paintHead(); paintBody();
  }
  paintHead(); paintBody();
  return card(null,
    cardHeader("All countries", "Click a column to sort. Rates swing widely for countries with few invoices, so check the invoice counts before comparing.",
      h("div", { class: "co-filter" }, icon("search", 14), input)),
    h("div", { class: "table-wrap co-table-wrap" }, h("table", { class: "tbl co-table" }, thead, tbody)));
}

/* ---------------------------------------------------------------- page */
function content(data, overview) {
  const { meta, countries } = data;
  const top = countries[0]; // already sorted by sales value
  const others = countries.slice(1);

  const salesRows = others.slice(0, 10).map((r) => ({
    name: r.country, value: r.sales_value,
    tip: `${r.country}: ${fmtMoney(r.sales_value)} · ${fmtPct(r.share_of_sales_value_percent)} of all sales · ${fmtInt(r.sales_units)} units · ${fmtInt(r.sales_invoices)} invoices`,
  }));
  const rateRows = countries.slice(0, 12).map((r) => ({
    name: r.country, value: r.cancellation_rate_value_percent ?? 0,
    tip: `${r.country}: ${fmtPct(r.cancellation_rate_value_percent)} of sales value cancelled · ${fmtPct(r.cancellation_rate_units_percent)} of units · ${fmtMoney(r.cancellation_value)} · ${fmtInt(r.cancellation_invoices)} cancellation invoices vs ${fmtInt(r.sales_invoices)} sales`,
  }));
  const custRows = [...others].sort((a, b) => b.customers - a.customers).slice(0, 10);

  return h("div", { class: "stack" },
    h("div", null,
      h("h1", { class: "page-title" }, "Country Analytics"),
      h("p", { class: "lede" },
        `${top.country} accounts for ${fmtPct(top.share_of_sales_value_percent)} of sales value, ${fmtPct(top.share_of_customers_percent)} of customers and ${fmtPct(top.share_of_cancellation_value_percent)} of cancelled value. The other ${meta.countries - 1} countries share the rest.`)),

    metricGrid([
      metric({ label: "Countries", value: fmtInt(meta.countries), sub: `${fmtInt(meta.countries_with_cancellations)} with at least one cancellation` }),
      metric({ dot: "accent", label: `${top.country} sales value`, value: fmtMoneyCompact(top.sales_value), sub: `${fmtPct(top.share_of_sales_value_percent)} of all sales value` }),
      metric({ dot: "cancel", label: `${top.country} cancelled value`, value: fmtMoneyCompact(top.cancellation_value), sub: `${fmtPct(top.cancellation_rate_value_percent)} of its own sales value` }),
      metric({ label: `${top.country} customers`, value: fmtInt(top.customers), sub: `${fmtPct(top.share_of_customers_percent)} of ${fmtInt(countries.reduce((t, r) => t + r.customers, 0))} identified customers` }),
    ], "c4"),

    h("div", { class: "grid xl-2 start" },
      card(null,
        cardHeader(`Sales value outside ${top.country}`, `Top 10 other countries. ${top.country} (${fmtMoneyCompact(top.sales_value)}) is left out so the others stay readable.`),
        h("div", { class: "co-chart" }, hbarChart({ rows: salesRows, color: "accent", fmt: fmtMoneyCompact, nameWidth: 118, ariaLabel: "Sales value by country" }))),
      card(null,
        cardHeader("Share of sales value that was cancelled", `The 12 countries with the most sales value, including ${top.country}.`),
        h("div", { class: "co-chart" }, hbarChart({ rows: rateRows, color: "cancel", fmt: (n) => fmtPct(n), nameWidth: 118, ariaLabel: "Share of sales value cancelled by country" })))),

    card(null,
      cardHeader(`Customer distribution outside ${top.country}`, `Top 10 other countries by identified customers, split by K-Means segment. ${meta.customer_assignment}`),
      h("div", { class: "co-chart" }, customerMix(custRows, overview))),

    countryTable(countries),

    card({ class: "co-notes" },
      h("h2", { class: "card-title" }, "How to read these numbers"),
      h("ul", null,
        h("li", null, "Country names are shown exactly as they appear in the data, including labels such as “EIRE”, “Unspecified” and “European Community”."),
        h("li", null, `${fmtInt(meta.customers_in_several_countries)} customers appear under more than one country. Each is counted once, where they have the most transaction lines.`),
        h("li", null, `Of ${fmtInt(meta.transaction_lines)} transaction lines, ${fmtInt(meta.sales_lines)} are sales and ${fmtInt(meta.cancellation_lines)} are cancellations. The other ${fmtInt(meta.other_lines)} are negative-quantity lines without a cancellation invoice, such as stock adjustments, and belong to neither.`),
        h("li", null, "Customer counts only include customers with an ID. Lines without an ID still count towards sales and cancellation totals."))));
}

export default function page() {
  const host = h("div", { "aria-live": "polite" });
  const sk = h("div", { class: "stack", "aria-busy": "true", "aria-label": "Loading countries" },
    skeleton("", { height: "36px", width: "288px" }), skeleton("", { height: "110px" }),
    h("div", { class: "grid xl-2" }, skeleton("", { height: "380px" }), skeleton("", { height: "380px" })));
  load(host, async () => {
    const [data, overview] = await Promise.all([api.countries(), api.overview().catch(() => null)]);
    return { data, overview };
  }, ({ data, overview }) => content(data, overview), { skeleton: sk });
  return host;
}
