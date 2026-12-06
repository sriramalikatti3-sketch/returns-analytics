/* Anomaly Watchlist: flagged customers, sortable / filterable / paged. State lives in the URL query. */
import { h, api, link, icon, clear, debounce, fmtInt, fmtMoney, fmtPct } from "../core.js";
import { card, errorState, emptyState, pill, segmented, pager, skeleton } from "../ui.js";

const PAGE = 25;
const SORTS = ["score", "cancellation_rate", "cancellation_invoices", "cancelled_value", "spending", "purchases", "customer_id"];
const COLS = [
  { label: "Customer", sort: "customer_id" },
  { label: "Anomaly score", sort: "score" },
  { label: "Purchases", sort: "purchases" },
  { label: "Spending", sort: "spending" },
  { label: "Cancellations", sort: "cancellation_invoices" },
  { label: "Cancelled value", sort: "cancelled_value" },
  { label: "Rate", sort: "cancellation_rate" },
];

export default function anomaliesPage(ctx) {
  const st = {
    sort: SORTS.includes(ctx.query.sort) ? ctx.query.sort : "score",
    order: ctx.query.order === "asc" ? "asc" : "desc",
    segment: /^\d+$/.test(ctx.query.segment ?? "") ? ctx.query.segment : "all",
    q: (ctx.query.q ?? "").replace(/\D/g, "").slice(0, 10),
    page: Math.max(0, Number(ctx.query.page) || 0),
  };
  let segData = null, hiSeg = -1, ticket = 0, last = null;
  const results = h("div", null, skeleton("", { height: "560px", borderRadius: "14px" }));
  const count = h("span", { class: "num an-count" });
  const controls = h("div", { class: "row an-controls" });

  const sync = () => ctx.replaceQuery({ sort: st.sort === "score" ? null : st.sort, order: st.order === "desc" ? null : st.order, segment: st.segment === "all" ? null : st.segment, q: st.q, page: st.page ? st.page : null });

  function fetchRows() {
    const my = ++ticket;
    const p = new URLSearchParams({ sort: st.sort, order: st.order, limit: String(PAGE), offset: String(st.page * PAGE) });
    if (st.segment !== "all") p.set("segment", st.segment);
    if (st.q) p.set("q", st.q);
    api.anomalies(p.toString()).then((d) => { if (my === ticket) { last = d; paint(d); } },
      (err) => { if (my === ticket) clear(results).append(errorState(err, fetchRows)); });
  }

  function header(c) {
    const active = st.sort === c.sort;
    const th = h("th", { scope: "col", "aria-sort": active ? (st.order === "asc" ? "ascending" : "descending") : "none" },
      h("button", { class: active ? "on" : "", onClick: () => {
        st.order = active && st.order === "desc" ? "asc" : "desc"; st.sort = c.sort; st.page = 0; sync(); fetchRows();
        // re-paint headers right away with the old rows
        if (last) paint(last);
      } }, c.label, active ? icon(st.order === "asc" ? "arrowUp" : "arrowDown", 13) : null));
    return th;
  }

  function paint(d) {
    count.textContent = `${fmtInt(d.matching)} of ${fmtInt(d.total_flagged)} flagged customers`;
    clear(results);
    if (d.results.length === 0) {
      results.append(card(null, emptyState("search", "No flagged customers match", "Try a shorter ID or another segment.",
        h("button", { class: "link", onClick: () => { st.sort = "score"; st.order = "desc"; st.segment = "all"; st.q = ""; st.page = 0; qInput.value = ""; segCtl.set("all"); sync(); fetchRows(); } }, "Clear filters"))));
      return;
    }
    results.append(card({ class: "clip" },
      h("div", { class: "table-wrap" }, h("table", { class: "tbl an-tbl" },
        h("thead", null, h("tr", null, ...COLS.map(header), h("th", { scope: "col" }, "Segment"))),
        h("tbody", null, ...d.results.map((r) => h("tr", null,
          h("td", null, link(`/customers/${r.customer_id}`, { class: "link" }, String(r.customer_id))),
          h("td", null, r.anomaly_score.toFixed(3)),
          h("td", null, fmtInt(r.purchase_invoices)),
          h("td", null, fmtMoney(r.total_spending)),
          h("td", null, fmtInt(r.cancellation_invoices)),
          h("td", null, fmtMoney(r.cancellation_value)),
          h("td", null, fmtPct(r.cancellation_rate_percent)),
          h("td", null, pill(r.segment === hiSeg ? "accent" : "neutral", `Segment ${r.segment}`))))))),
      pager({ offset: d.offset, shown: d.results.length, total: d.matching, limit: d.limit,
        onPrev: () => { st.page = Math.max(0, st.page - 1); sync(); fetchRows(); window.scrollTo({ top: 0 }); },
        onNext: () => { st.page += 1; sync(); fetchRows(); window.scrollTo({ top: 0 }); } })));
  }

  const qInput = h("input", { class: "input an-q", inputmode: "numeric", maxlength: 10, placeholder: "Customer ID starts with…", "aria-label": "Customer ID starts with", value: st.q });
  const onQ = debounce(() => { st.q = qInput.value; st.page = 0; sync(); fetchRows(); }, 250);
  qInput.addEventListener("input", () => { const v = qInput.value.replace(/\D/g, ""); if (v !== qInput.value) qInput.value = v; onQ(); });
  const field = h("label", { class: "field an-field" }, h("span", { class: "sr-only" }, "Customer ID starts with"), icon("search", 15), qInput);

  let segCtl = segmented({ label: "Segment", value: st.segment, options: [{ value: "all", label: "All segments" }], onChange: () => {} });
  const buildSeg = (segments) => {
    segCtl = segmented({ label: "Segment", value: st.segment, options: [{ value: "all", label: "All segments" }, ...segments.map((x) => ({ value: String(x.segment), label: `Segment ${x.segment}` }))],
      onChange: (v) => { st.segment = v; st.page = 0; sync(); fetchRows(); } });
    clear(controls).append(field, segCtl.el, count);
  };
  clear(controls).append(field, segCtl.el, count);

  api.segments().then((s) => {
    segData = s;
    hiSeg = [...s.segments].sort((a, b) => b.avg_cancellation_rate_percent - a.avg_cancellation_rate_percent)[0].segment;
    buildSeg(s.segments);
    if (last) paint(last);
  }).catch(() => { /* filter by segment is simply unavailable */ });

  fetchRows();
  return h("div", { class: "stack" },
    h("div", null, h("h1", { class: "page-title" }, "Anomaly Watchlist"),
      h("p", { class: "lede" }, "Customers whose purchase and cancellation pattern Isolation Forest scored as unusual. A flag is a reason to look closer, not a finding. Open a customer to see their history. Customers with 0 purchases and a 100% rate only have cancellation records in this dataset.")),
    controls, results);
}
