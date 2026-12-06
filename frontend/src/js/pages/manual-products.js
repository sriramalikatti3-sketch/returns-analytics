/* Added products: add a product that is not in the transaction data, then edit or delete it. */
import { h, link, icon, clear, debounce, fmtInt, fmtMoney } from "../core.js";
import { card, cardHeader, errorState, emptyState, pill, pager, skeleton, toast, infoTip } from "../ui.js";
import { manualProducts } from "../manual-api.js";

const PAGE = 25;
/** "4.5", "4,50" or "" -> number | null | NaN (invalid) */
const parsePrice = (t) => {
  const v = t.trim().replace(",", ".");
  if (v === "") return null;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(v)) return NaN;
  return Number(v);
};

export default function manualProductsPage(ctx) {
  let q = ctx.query.q || "", page = Math.max(0, Number(ctx.query.page) || 0);
  const tableHost = h("div");

  /* ---------------- add form ---------------- */
  const input = (label, attrs) => { const el = h("input", { class: "input", autocomplete: "off", "aria-label": label, ...attrs }); return el; };
  const codeIn = input("Stock code", { maxlength: 30, placeholder: "e.g. TEA-001" });
  const descIn = input("Product description", { maxlength: 200, placeholder: "Product name" });
  const priceIn = input("Unit price", { inputmode: "decimal", maxlength: 10, placeholder: "e.g. 4.50" });
  const catIn = input("Category", { maxlength: 80, placeholder: "Category (optional)" });
  const notesIn = input("Notes", { maxlength: 500, placeholder: "Notes (optional)" });
  const err = h("p", { class: "mc-error", role: "alert", hidden: true });
  const addBtn = h("button", { class: "btn primary", type: "submit" }, icon("plus", 15), "Add product");
  const showErr = (m) => { err.textContent = m || ""; err.hidden = !m; };
  const field = (t, el, cls = "") => h("label", { class: `mc-field ${cls}` }, h("span", null, t), el);

  const form = h("form", { class: "mp-form", novalidate: true },
    field("Stock code", codeIn), field("Description", descIn, "mp-desc"), field("Unit price", priceIn),
    field("Category", catIn), field("Notes", notesIn, "mp-notes"),
    h("div", { class: "mc-submit mp-submit" }, addBtn));
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); showErr("");
    const code = codeIn.value.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/.test(code)) return showErr("Enter a stock code with letters, numbers, dot, dash or underscore and no spaces, for example TEA-001.");
    if (!descIn.value.trim()) return showErr("Enter a product description.");
    const price = parsePrice(priceIn.value);
    if (Number.isNaN(price)) return showErr("Enter the unit price as a number, for example 4.50, or leave it empty.");
    addBtn.disabled = true;
    try {
      const r = await manualProducts.add({ stock_code: code, description: descIn.value, unit_price: price, category: catIn.value.trim() || undefined, notes: notesIn.value.trim() || undefined });
      toast(`${r.description} added as ${r.stock_code}.`);
      [codeIn, descIn, priceIn, catIn, notesIn].forEach((i) => { i.value = ""; });
      q = ""; search.value = ""; page = 0; sync(); loadList();
    } catch (ex) { showErr(ex.message); }
    finally { addBtn.disabled = false; }
  });
  const adder = card(null,
    cardHeader("Add a new product", "For a product that is not in the transaction data. The record is saved to the database."),
    h("div", { class: "card-body" }, form, err));

  /* ---------------- list ---------------- */
  const search = h("input", { class: "input", value: q, placeholder: "Search code, description, category or notes", "aria-label": "Search added products", maxlength: 100 });
  const sync = () => ctx.replaceQuery({ q: q || null, page: page || null });
  search.addEventListener("input", debounce(() => { q = search.value.trim(); page = 0; sync(); loadList(); }, 300));

  let seq = 0;
  async function loadList() {
    const mine = ++seq;
    const p = new URLSearchParams({ limit: PAGE, offset: page * PAGE });
    if (q) p.set("q", q);
    try { const d = await manualProducts.list(p.toString()); if (mine === seq) renderTable(d); }
    catch (e) { if (mine === seq) clear(tableHost).append(errorState(e, loadList)); }
  }

  function renderTable(d) {
    clear(tableHost);
    const where = d.storage === "mysql" ? "MySQL" : "a local SQLite file (set INVESTIGATIONS_DB_URL or DB_URL to use MySQL)";
    const foot = h("p", { class: "note iv-store" }, `${fmtInt(d.total)} added product${d.total === 1 ? "" : "s"}. Stored in ${where}.`);
    if (!d.results.length) {
      tableHost.append(emptyState("package", q ? "No products match" : "No added products yet",
        q ? "Try another code, name or category." : "Add a product above to create the first record."), foot);
      return;
    }
    const rows = d.results.map((r) => {
      const dI = h("input", { class: "input", value: r.description, maxlength: 200, "aria-label": `Description of ${r.stock_code}` });
      const pI = h("input", { class: "input mp-price", value: r.unit_price == null ? "" : r.unit_price.toFixed(2), inputmode: "decimal", maxlength: 10, placeholder: "none", "aria-label": `Unit price of ${r.stock_code}` });
      const cI = h("input", { class: "input", value: r.category, maxlength: 80, "aria-label": `Category of ${r.stock_code}` });
      const nI = h("input", { class: "input", value: r.notes, maxlength: 500, "aria-label": `Notes for ${r.stock_code}` });
      const save = h("button", { class: "btn primary iv-save", type: "button" }, "Save");
      const del = h("button", { class: "btn iv-del", type: "button" }, "Delete");
      save.addEventListener("click", async () => {
        if (!dI.value.trim()) return toast("Enter a product description.", "error");
        const price = parsePrice(pI.value);
        if (Number.isNaN(price)) return toast("Enter the unit price as a number, for example 4.50.", "error");
        save.disabled = true;
        try {
          const u = await manualProducts.update(r.stock_code, { description: dI.value, unit_price: price, category: cI.value, notes: nI.value });
          dI.value = u.description; pI.value = u.unit_price == null ? "" : u.unit_price.toFixed(2); toast("Product record updated.");
        } catch (e) { toast(e.message, "error"); } finally { save.disabled = false; }
      });
      del.addEventListener("click", async () => {
        if (!window.confirm(`Delete ${r.description} (${r.stock_code})?`)) return;
        try { await manualProducts.remove(r.stock_code); toast("Product deleted."); loadList(); } catch (e) { toast(e.message, "error"); }
      });
      return h("tr", null,
        h("td", { class: "mp-code" }, r.stock_code), h("td", { class: "mc-name" }, dI), h("td", { class: "mp-pricecell" }, pI),
        h("td", { class: "mp-cat" }, cI), h("td", { class: "mc-notes" }, nI),
        h("td", { class: "iv-date" }, r.created_at.slice(0, 10)),
        h("td", { class: "iv-actions" }, save, del));
    });
    tableHost.append(
      h("div", { class: "table-wrap" }, h("table", { class: "tbl mp-table" },
        h("thead", null, h("tr", null, ...["Stock code", "Description", "Unit price", "Category", "Notes", "Added", "Actions"].map((t) => h("th", { scope: "col" }, t)))),
        h("tbody", null, ...rows))),
      ...(d.total > PAGE ? [pager({ offset: d.offset, shown: d.results.length, total: d.total, limit: PAGE,
        onPrev: () => { page = Math.max(0, page - 1); sync(); loadList(); }, onNext: () => { page += 1; sync(); loadList(); } })] : []),
      foot);
  }

  const list = card({ class: "clip" },
    cardHeader("Added products", "Search, edit and delete products you added.",
      h("div", { class: "row" },
        infoTip("Added products have no sales yet, so they have no sales or cancellation figures and don’t appear in the charts or rankings."),
        h("button", { class: "btn", type: "button", onClick: loadList }, icon("rotate", 14), "Refresh"))),
    h("div", { class: "row iv-filters" }, h("label", { class: "field iv-search" }, icon("search", 15), search)),
    tableHost);

  tableHost.append(skeleton("iv-sk-table"));
  loadList();
  if (ctx.query.add) setTimeout(() => codeIn.focus(), 50);
  return h("div", { class: "stack" },
    h("div", null, h("h1", { class: "page-title" }, "Added products"),
      h("p", { class: "lede" }, "Add a product that isn’t in the transaction data, with its price, category and notes. Every change is saved to the database. To look up a product from the data, use the Product Explorer.")),
    adder, list,
    h("p", { class: "note" }, link("/products", { class: "link" }, "← Back to the Product Explorer")));
}
