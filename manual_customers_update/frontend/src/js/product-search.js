/* Search box with live suggestions. Enter opens the result list; picking a suggestion opens that product. */
import { h, icon, clear, api, navigate, fmtInt, debounce } from "./core.js";
import { pill } from "./ui.js";

let seq = 0;

export function productSearch({ initial = "", autoFocus = false } = {}) {
  const listId = `pr-list-${++seq}`;
  let items = [], total = 0, active = -1, open = false, shownFor = "", token = 0;

  const input = h("input", {
    class: "pr-input", role: "combobox", "aria-expanded": "false", "aria-controls": listId, "aria-autocomplete": "list",
    "aria-label": "Search products by code or name", placeholder: "Product code or name", autocomplete: "off", value: initial,
  });
  const spinner = h("span", { class: "pr-spin", hidden: true }, icon("loader", 16));
  const submitBtn = h("button", { type: "button", class: "pr-go", onClick: () => submit() }, "Search");
  const list = h("ul", { id: listId, role: "listbox", class: "pr-list", hidden: true });
  const wrap = h("div", { class: "pr-search" },
    h("div", { class: "pr-box" }, icon("search", 18), input, spinner, submitBtn), list);

  const go = (to) => { open = false; paint(); navigate(to); };
  const submit = () => { const t = input.value.trim(); if (t) go(`/products?q=${encodeURIComponent(t)}`); };

  function paint() {
    const show = open && shownFor && items !== null;
    list.hidden = !show;
    input.setAttribute("aria-expanded", String(show && items.length > 0));
    if (!show) return;
    clear(list);
    if (items.length === 0) list.append(h("li", { class: "pr-none" }, `No product matches “${shownFor}”.`));
    items.forEach((r, i) => list.append(h("li", { role: "option", "aria-selected": String(i === active) },
      h("button", {
        type: "button", tabindex: "-1", class: ["pr-opt", i === active ? "on" : ""],
        onMouseenter: () => { active = i; list.querySelectorAll(".pr-opt").forEach((b, j) => b.classList.toggle("on", j === i)); },
        onMousedown: (e) => e.preventDefault(),
        onClick: () => go(`/products/${encodeURIComponent(r.stock_code)}`),
      },
        h("span", { class: "pr-code" }, r.stock_code),
        h("span", { class: "pr-desc" }, r.description),
        r.kind === "non_product" ? pill("neutral", "Not a product") : null,
        h("span", { class: "pr-sold num" }, `${fmtInt(r.units_sold)} sold`)))));
    if (total > items.length) list.append(h("li", { class: "pr-more" }, `Showing ${items.length} of ${fmtInt(total)}. Press Enter to see all.`));
  }

  const fetchSuggestions = debounce(async () => {
    const t = input.value.trim();
    if (!t) { items = []; shownFor = ""; spinner.hidden = true; paint(); return; }
    const mine = ++token;
    spinner.hidden = false;
    try {
      const d = await api.suggest(t, 8);
      if (mine !== token) return;
      items = d.results; total = d.total_matches; shownFor = t; active = -1;
    } catch { if (mine !== token) return; items = []; total = 0; shownFor = ""; }
    spinner.hidden = true;
    paint();
  }, 200);

  input.addEventListener("input", () => { open = true; active = -1; fetchSuggestions(); });
  input.addEventListener("focus", () => { open = true; paint(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); open = true; active = Math.min(active + 1, items.length - 1); paint(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(active - 1, -1); paint(); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (open && active >= 0 && items[active]) go(`/products/${encodeURIComponent(items[active].stock_code)}`);
      else submit();
    } else if (e.key === "Escape") { open = false; paint(); }
  });
  wrap.addEventListener("focusout", (e) => { if (!wrap.contains(e.relatedTarget)) { open = false; paint(); } });

  if (initial) fetchSuggestions();
  if (autoFocus) queueMicrotask(() => input.focus());
  return wrap;
}
