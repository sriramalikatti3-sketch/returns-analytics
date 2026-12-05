/* Cancellation Analytics: monthly views + product rankings. */
import { h, api, link, clear, icon, fmtCompact, fmtInt, fmtMoney, fmtMoneyCompact, fmtMonthLong, fmtMonthShort, fmtPct } from "../core.js";
import { card, cardHeader, errorState, infoTip, load, pill, segmented, skeleton } from "../ui.js";
import { tipBox, xyChart } from "../charts.js";

const MINS = [0, 20, 100, 500];
const measure = (r, by) => (by === "units" ? r.cancelled_units : by === "value" ? r.cancellation_value : (r.cancellation_rate_percent ?? 0));

/* ---------------------------------------------------------------- monthly views */
function monthTip(m, lead) {
  const strong = (on, text) => (on ? h("strong", null, text) : text);
  return tipBox(
    h("span", { class: "ca-tip-title" }, fmtMonthLong(m.month), m.spike ? pill("cancel", "Flagged") : null),
    [
      ["Cancelled value", strong(lead === "value", fmtMoney(m.cancellation_value))],
      ["Units cancelled", fmtInt(m.cancelled_units)],
      ["Units sold", fmtInt(m.units_sold)],
      ["Cancelled / sold", strong(lead === "rate", fmtPct(m.cancellation_rate_percent, 2))],
    ],
    m.partial ? "Partial month: data ends on the 9th." : null,
  );
}

function monthlyViews(o) {
  const tick = (_l, _i, d) => fmtMonthShort(d.month) + (d.partial ? "*" : "");
  const hiRate = [...o.monthly].sort((a, b) => (b.cancellation_rate_percent ?? 0) - (a.cancellation_rate_percent ?? 0))[0];
  const hiVal = [...o.monthly].sort((a, b) => b.cancellation_value - a.cancellation_value)[0];

  const valueChart = xyChart({
    data: o.monthly, x: (d) => d.month, xTick: tick, height: 250, margin: { l: 52 },
    yFmt: (v) => fmtMoneyCompact(v), ariaLabel: "Cancelled value by month",
    layers: [{ type: "bar", value: (d) => d.cancellation_value, color: "cancel", opacityFn: (d) => (d.partial ? 0.6 : 1), dashFn: (d) => d.partial }],
    tooltip: (d) => monthTip(d, "value"),
  });
  const rateChart = xyChart({
    data: o.monthly, x: (d) => d.month, xTick: tick, height: 250, margin: { l: 44 },
    yFmt: (v) => `${v}%`, ariaLabel: "Cancelled units as a share of units sold, by month",
    layers: [{ type: "line", value: (d) => d.cancellation_rate_percent ?? 0, color: "cancel", dots: true }],
    tooltip: (d) => monthTip(d, "rate"),
  });
  return h("div", { class: "grid xl-2 start" },
    card(null,
      cardHeader("Cancelled value by month", `${fmtMonthLong(hiVal.month)} was the largest month at ${fmtMoney(hiVal.cancellation_value)}.`),
      h("div", { class: "chart-pad" }, valueChart)),
    card(null,
      cardHeader("Cancelled units as a share of units sold", `Highest in ${fmtMonthLong(hiRate.month)} at ${fmtPct(hiRate.cancellation_rate_percent, 2)}. The last month is partial.`),
      h("div", { class: "chart-pad" }, rateChart)));
}

/* ---------------------------------------------------------------- rankings */
function rankings(ctx) {
  const readState = () => {
    const q = ctx.query;
    const by = ["units", "value", "rate"].includes(q.by) ? q.by : "units";
    const kind = q.kind === "non_product" ? "non_product" : "product";
    const minRaw = q.min == null || q.min === "" ? NaN : Number(q.min); // never Number(null): that is 0
    const min = MINS.includes(minRaw) ? minRaw : by === "rate" ? 100 : 0;
    const limit = q.limit === "50" ? 50 : 20;
    return { by, kind, min, limit };
  };
  let st = readState();

  const sub = h("p", { class: "card-sub" });
  const body = h("div", { class: "ca-body" });
  const tipHost = h("span");
  const select = h("select", { class: "ca-select", "aria-label": "Minimum units sold", onChange: (e) => update({ min: e.target.value }) },
    ...MINS.map((n) => h("option", { value: n }, n === 0 ? "No minimum" : `${n}+`)));

  const bySeg = segmented({ label: "Rank by", value: st.by, onChange: (v) => update({ by: v, min: null }),
    options: [{ value: "units", label: "Units" }, { value: "value", label: "Value" }, { value: "rate", label: "Rate" }] });
  const kindSeg = segmented({ label: "Kind", value: st.kind, onChange: (v) => update({ kind: v }),
    options: [{ value: "product", label: "Products" }, { value: "non_product", label: "Non-product lines" }] });

  function update(patch) {
    ctx.replaceQuery(patch);
    st = readState();
    paint();
  }
  function paintControls() {
    sub.textContent = st.kind === "product"
      ? "Real catalogue products only. Postage, discounts, fees and similar lines are listed separately."
      : "Lines whose stock code is not a catalogue number, such as postage, discounts, manual entries and fees.";
    select.value = String(st.min);
    clear(tipHost).append(infoTip(st.by === "rate"
      ? "A rate is only defined when something was sold, and tiny sales make rates swing widely. 100+ is a sensible start; change it to see more or fewer products."
      : "Hide products that sold fewer units than this. Useful for the rate ranking, where tiny sales make rates swing widely."));
  }

  function renderResults(d) {
    const { by, kind, limit } = st;
    const max = Math.max(1, ...d.results.map((r) => (by === "rate" ? Math.min(measure(r, by), 100) : measure(r, by))));
    const topShare = by === "units" && kind === "product" ? d.results.slice(0, 10).reduce((t, r) => t + r.share_of_all_cancelled_units_percent, 0) : null;
    const label = by === "units" ? "Cancelled units" : by === "value" ? "Cancelled value" : "Cancellation rate";

    const summary = h("p", { class: "ca-summary" },
      `${fmtInt(d.total_matching)} ${kind === "product" ? "products" : "lines"} match${d.total_matching === 1 ? "es" : ""}.`,
      topShare != null ? [" The top 10 account for ", h("strong", null, fmtPct(topShare, 0)), " of all cancelled units."] : null);

    if (d.results.length === 0) return h("div", null, summary, h("p", { class: "ca-none" }, "Nothing matches these filters. Lower the minimum units sold."));

    const th = (text, cls) => h("th", { class: cls }, text);
    const head = h("tr", null,
      th("#", "ca-rank"), th("Product"), th(label, "ca-measure"), th("Units sold", "r"),
      by !== "units" ? th("Units cancelled", "r") : null,
      by !== "value" ? th("Cancelled value", "r") : null,
      by !== "rate" ? th("Rate", "r") : null,
      th("Busiest month", "r"));

    const rows = d.results.map((r) => {
      const v = measure(r, by);
      const shown = by === "units" ? fmtInt(v) : by === "value" ? fmtMoney(v) : r.units_sold === 0 ? "No sales" : fmtPct(v);
      const w = by === "rate" ? Math.min(v, 100) : v;
      return h("tr", null,
        h("td", { class: "ca-rank faint" }, r.rank),
        h("td", { class: "ca-product" },
          link(`/products/${encodeURIComponent(r.stock_code)}`, { class: "ca-pname" }, r.description),
          h("span", { class: "ca-code" }, r.stock_code)),
        h("td", { class: "ca-measure" },
          h("div", { class: "ca-meter" },
            h("span", { class: "ca-mval" }, shown),
            h("div", { class: "ca-bar" }, h("div", { style: { width: `${Math.max((w / max) * 100, 1.5)}%` } }))),
          by === "rate" && r.rate_exceeds_100 ? h("div", { class: "ca-flag" }, pill("cancel", "More cancelled than sold")) : null),
        h("td", { class: "r" }, fmtInt(r.units_sold)),
        by !== "units" ? h("td", { class: "r" }, fmtInt(r.cancelled_units)) : null,
        by !== "value" ? h("td", { class: "r" }, fmtMoney(r.cancellation_value)) : null,
        by !== "rate" ? h("td", { class: "r" },
          r.units_sold === 0 ? h("span", { class: "faint" }, "No sales")
            : h("span", { class: "ca-rate" }, fmtPct(r.cancellation_rate_percent), r.rate_exceeds_100 ? pill("cancel", ">100%") : null)) : null,
        h("td", { class: "r ca-peak" }, r.peak_month
          ? [fmtMonthShort(r.peak_month), h("span", { class: "faint" }, ` · ${fmtCompact(r.peak_month_cancelled_units)}`)]
          : "–"));
    });

    const more = d.total_matching > limit
      ? h("div", { class: "ca-more" }, h("button", { class: "link", onClick: () => update({ limit: limit === 20 ? "50" : null }) },
          limit === 20 ? `Show top ${Math.min(50, d.total_matching)}` : "Show top 20"))
      : null;

    return h("div", null, summary,
      h("div", { class: "table-wrap" }, h("table", { class: "tbl ca-table" }, h("thead", null, head), h("tbody", null, ...rows))),
      more);
  }

  function paint() {
    paintControls();
    bySeg.set(st.by); kindSeg.set(st.kind);
    const { by, kind, limit, min } = st;
    load(body, () => api.topCancelled({ by, kind, limit, min }), renderResults,
      { skeleton: h("div", { class: "ca-skel" }, ...[0, 1, 2, 3, 4].map(() => skeleton("ca-skel-row"))) });
  }

  const el = card(null,
    cardHeader("Products ranked by cancellations", null),
    h("div", { class: "ca-controls" },
      bySeg.el, kindSeg.el,
      h("label", { class: "ca-min" }, "Minimum units sold", select, tipHost)),
    body);
  el.querySelector(".card-head-text").append(sub);
  paint();
  return el;
}

/* ---------------------------------------------------------------- page */
export default function page(ctx) {
  const monthly = h("div");
  load(monthly, () => api.overview(), monthlyViews, { skeleton: skeleton("", { height: "330px", width: "100%" }) });
  return h("div", { class: "stack" },
    h("div", null,
      h("h1", { class: "page-title" }, "Cancellation Analytics"),
      h("p", { class: "lede" }, "When cancellations happen and which products they concentrate in. Rankings can be ordered by units, value or rate.")),
    monthly,
    rankings(ctx));
}
