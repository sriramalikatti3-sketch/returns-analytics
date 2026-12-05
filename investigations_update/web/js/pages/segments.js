/* Segments & Models: K-Means segment profiles, silhouette scores, Isolation Forest summary. */
import { h, api, link, fmtInt, fmtMoney, fmtPct } from "../core.js";
import { card, cardHeader, infoTip, load, pill, skeleton } from "../ui.js";
import { legend, tipBox, xyChart } from "../charts.js";

function segmentCard(s, high) {
  const rows = [
    ["Purchase invoices", s.avg_purchases.toFixed(2)],
    ["Spending", fmtMoney(s.avg_spending)],
    ["Distinct products", s.avg_products.toFixed(1)],
    ["Cancellation invoices", s.avg_cancellations.toFixed(2)],
    ["Cancelled units", s.avg_cancelled_units.toFixed(1)],
    ["Cancellation rate", fmtPct(s.avg_cancellation_rate_percent)],
  ];
  const line = (k, v) => h("div", { class: "sg-line" }, h("dt", null, k), h("dd", { class: "num" }, v));
  return card(null,
    h("div", { class: "sg-head" },
      h("div", { class: "sg-head-text" },
        h("div", { class: "sg-seg" }, h("span", { class: ["dot", high ? "accent" : ""] }), `Segment ${s.segment}`),
        h("h2", null, s.label)),
      pill(high ? "accent" : "neutral", `${fmtPct(s.customer_share_percent)} of customers`)),
    h("div", { class: "sg-count num" }, fmtInt(s.customers), h("span", null, " customers")),
    h("dl", { class: "sg-list" },
      h("div", { class: "sg-sub" }, "Average per customer"),
      ...rows.map(([k, v]) => line(k, v)),
      line("Total cancelled value", fmtMoney(s.cancellation_value)),
      h("div", { class: "sg-line" }, h("dt", null, "Flagged as anomalies"),
        h("dd", { class: "num" }, fmtInt(s.anomalies), " ", h("span", { class: "faint" }, `(${fmtPct(s.anomaly_share_percent)})`)))));
}

function content(d) {
  const high = [...d.segments].sort((a, b) => b.avg_cancellation_rate_percent - a.avg_cancellation_rate_percent)[0].segment;
  const lo = d.segments.find((s) => s.segment !== high);
  const hi = d.segments.find((s) => s.segment === high);
  const f = d.isolation_forest;
  const second = [...d.kmeans.silhouette].filter((x) => x.k !== d.kmeans.chosen_k).sort((a, b) => b.score - a.score)[0];
  const totalCancelValue = d.segments.reduce((t, s) => t + s.cancellation_value, 0);

  const silhouette = xyChart({
    data: d.kmeans.silhouette, x: (r) => String(r.k), height: 250, yMax: 0.5, yTicks: 5, margin: { l: 40, b: 44 },
    yFmt: (v) => v.toFixed(1), xTitle: "Number of segments (K)", ariaLabel: "Silhouette score for each number of segments",
    layers: [{ type: "bar", value: (r) => r.score, color: "accent", opacityFn: (r) => (r.k === d.kmeans.chosen_k ? 1 : 0.35), maxBar: 34 }],
    tooltip: (r) => tipBox(`K = ${r.k}`, [["Silhouette", r.score.toFixed(4)]]),
  });
  const hist = xyChart({
    data: f.histogram, x: (r) => r.from.toFixed(2), height: 250, margin: { l: 44, b: 44 }, xTitle: "Anomaly score",
    yFmt: (v) => fmtInt(v), ariaLabel: "Number of customers at each anomaly score",
    layers: [
      { type: "bar", stack: "s", value: (r) => r.normal, color: "accent", opacityFn: () => 0.35, maxBar: 40, radius: 0 },
      { type: "bar", stack: "s", value: (r) => r.anomaly, color: "cancel", maxBar: 40, radius: 3 },
    ],
    tooltip: (r) => tipBox(`Score ${r.from.toFixed(3)} to ${r.to.toFixed(3)}`, [["Normal", fmtInt(r.normal)], ["Anomaly", fmtInt(r.anomaly)]]),
  });

  return h("div", { class: "stack" },
    h("div", null,
      h("h1", { class: "page-title" }, "Segments & Models"),
      h("p", { class: "lede" },
        `K-Means split ${fmtInt(f.customers)} customers into ${d.segments.length} groups, and Isolation Forest flagged ${fmtInt(f.anomalies)} of them as unusual (${fmtPct(f.anomaly_percent)}). These are the results already computed for this project; nothing is retrained here.`)),

    h("div", { class: "grid cols-2" }, ...d.segments.map((s) => segmentCard(s, s.segment === high))),
    h("p", { class: "note" },
      `Segment names describe each group’s averages in the table above; they are not produced by the model. The “${hi.label.toLowerCase()}” group is ${fmtPct(hi.customer_share_percent)} of customers and holds ${fmtPct((100 * hi.cancellation_value) / totalCancelValue)} of cancelled value attributed to customers.`),

    h("div", { class: "grid xl-2 start" },
      card(null,
        cardHeader("Why two segments",
          `K = ${d.kmeans.chosen_k} has the highest silhouette score (${d.kmeans.chosen_silhouette.toFixed(3)}); the next best is K = ${second.k} at ${second.score.toFixed(3)}.`,
          infoTip("Silhouette score runs from −1 to 1. Higher means customers sit closer to their own group than to others. K was picked by the highest score from K = 2 to 10.")),
        h("div", { class: "chart-pad" }, silhouette)),
      card(null,
        cardHeader("Isolation Forest anomaly scores",
          `Customers scoring above 0 are flagged. ${fmtInt(f.normal)} normal, ${fmtInt(f.anomalies)} anomalous.`,
          infoTip(`Isolation Forest was set to expect about ${fmtPct(f.contamination * 100, 0)} of customers to be unusual. Flag rule: ${f.flag_rule.toLowerCase()}.`)),
        h("div", { class: "chart-pad" }, hist),
        legend([{ label: "Normal", color: "rgb(var(--accent) / .4)" }, { label: "Anomaly", color: "cancel" }]))),

    card(null,
      cardHeader("How to read this"),
      h("div", { class: "sg-read" },
        h("p", null, h("b", null, "Segments."), ` Customers were grouped on their purchase and cancellation behaviour. ${lo.label} customers average ${lo.avg_purchases.toFixed(2)} purchase invoices; ${hi.label.toLowerCase()} customers average ${hi.avg_purchases.toFixed(2)}.`),
        h("p", null, h("b", null, "Anomalies."), ` A flag means a customer looks unusual compared with the rest, not that they did anything wrong. ${hi.anomalies} of the ${fmtInt(f.anomalies)} flagged customers are in the higher-cancellation group. `, link("/anomalies", { class: "link" }, "See the watchlist"), "."))));
}

export default function page() {
  const host = h("div");
  const sk = h("div", { class: "stack" }, skeleton("", { height: "64px", width: "50%" }),
    h("div", { class: "grid cols-2" }, skeleton("", { height: "420px" }), skeleton("", { height: "420px" })), skeleton("", { height: "300px" }));
  load(host, () => api.segments(), content, { skeleton: sk });
  return host;
}
