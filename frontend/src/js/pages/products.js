/* Product Explorer: search landing + pick-list for ambiguous searches. */
import { h, api, link, fmtInt, fmtPct } from "../core.js";
import { card, cardHeader, emptyState, load, pill, skeleton } from "../ui.js";
import { productSearch } from "../product-search.js";
import { manualProducts } from "../manual-api.js";

export function rateCell(item) {
  if (item.units_sold === 0) return h("span", { class: "faint" }, "No sales");
  return h("span", { class: "pr-rate" }, fmtPct(item.cancellation_rate_percent), item.rate_exceeds_100 ? pill("cancel", "Above 100%") : null);
}

export default function page(ctx) {
  const q = (ctx.query.q || "").trim();
  const body = h("div");
  if (q) pickList(body, q); else landing(body);
  return h("div", null,
    h("div", { class: "pr-titlerow" },
      h("h1", { class: "page-title" }, "Product Explorer"),
      link("/manual-products?add=1", { class: "btn primary" }, icon("plus", 15), "Add new product")),
    h("p", { class: "lede" }, "Look up a product by stock code or name to see its sales, cancellations, the customers involved and how unusual they are."),
    h("div", { class: "pr-searchwrap" }, productSearch({ initial: q, autoFocus: !q })),
    body);
}

function landing(host) {
  load(host, () => api.overview(), (o) => card({ class: "pr-landing" },
    cardHeader("Start from the most cancelled", "The six products with the most cancelled units, excluding postage, discounts and other non-product lines."),
    h("ul", { class: "pr-top" }, ...o.top_cancelled_products.map((p) =>
      h("li", null, link(`/products/${encodeURIComponent(p.stock_code)}`, { class: "pr-toprow" },
        h("span", { class: "pr-topname" }, p.description, h("span", { class: "pr-mono" }, p.stock_code)),
        h("span", { class: "num pr-topn" }, `${fmtInt(p.cancelled_units)} cancelled`)))))),
  { skeleton: card({ class: "pr-landing" }, h("div", { class: "pr-sk" }, skeleton("pr-sk-row"), skeleton("pr-sk-row"), skeleton("pr-sk-row"))) });
}

function pickList(host, q) {
  host.classList.add("pr-pick");
  load(host, () => api.suggest(q, 50), (d) => {
    if (d.total_matches === 1 || d.exact_code) { location.replace(`#/products/${encodeURIComponent(d.results[0].stock_code)}`); return h("div"); }
    if (d.total_matches === 0) {
      return addedMatches(q, emptyState("searchX", `No product matches “${q}”`, "Check the spelling, or try a shorter part of the name or the first digits of the stock code. To add a product that isn’t in the data, use Add new product."));
    }
    const found = card({ class: "clip" },
      cardHeader(`${fmtInt(d.total_matches)} products match “${q}”`,
        d.total_matches > d.results.length ? `Showing the ${d.results.length} best matches, with the most units sold first within each match type.` : "Pick one to open its analysis.",
        link(`/products/group?q=${encodeURIComponent(q)}`, { class: "pr-group" }, h("span", { class: "pr-ic" }, iconLayers()), `Analyse all ${fmtInt(d.total_matches)} together`)),
      h("div", { class: "table-wrap pr-tablewrap" }, h("table", { class: "pr-tbl num" },
        h("thead", null, h("tr", null, h("th", null, "Product"), h("th", { class: "r" }, "Units sold"), h("th", { class: "r" }, "Units cancelled"), h("th", { class: "r" }, "Cancel rate"))),
        h("tbody", null, ...d.results.map((r) => h("tr", null,
          h("td", null, link(`/products/${encodeURIComponent(r.stock_code)}`, { class: "pr-name" }, r.description), h("span", { class: "pr-mono" }, r.stock_code),
            r.kind === "non_product" ? h("span", { class: "pr-np" }, pill("neutral", "Not a product")) : null),
          h("td", { class: "r" }, fmtInt(r.units_sold)), h("td", { class: "r" }, fmtInt(r.cancelled_units)), h("td", { class: "r" }, rateCell(r))))))));
    return h("div", { class: "stack" }, found, addedMatches(q, null));
  }, { skeleton: h("div", { class: "pr-sk" }, ...[0, 1, 2, 3].map(() => skeleton("pr-sk-row tall"))) });
}

/** Products added by hand that match the search. They have no sales, so they are listed apart from the data results. */
function addedMatches(q, whenNone) {
  const slot = h("div");
  manualProducts.list(`q=${encodeURIComponent(q)}&limit=5`).then((m) => {
    if (!m.results.length) { if (whenNone) slot.append(whenNone); return; }
    slot.append(card({ class: "clip" },
      cardHeader(`${m.total} added product${m.total === 1 ? "" : "s"} match “${q}”`, "Added manually. They haven’t been sold yet, so there are no sales or cancellations to analyse."),
      h("ul", { class: "pr-top" }, ...m.results.map((r) => h("li", null, link(`/manual-products?q=${encodeURIComponent(r.stock_code)}`, { class: "pr-toprow" },
        h("span", { class: "pr-topname" }, r.description, h("span", { class: "pr-mono" }, r.stock_code)), pill("neutral", "No sales yet")))))));
  }).catch(() => { if (whenNone) slot.append(whenNone); });
  return slot;
}

import { icon } from "../core.js";
const iconLayers = () => icon("layers", 15);
