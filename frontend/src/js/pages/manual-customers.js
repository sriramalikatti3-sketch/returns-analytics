/* Manual customers: add a customer by ID and name, edit, delete, and put them on the investigation list. */
import { h, link, icon, clear, debounce, fmtInt } from "../core.js";
import { card, cardHeader, errorState, emptyState, pill, pager, skeleton, toast, infoTip } from "../ui.js";
import { manualCustomers } from "../manual-api.js";
import { noPurchasesNotice } from "../no-purchases.js";

const PAGE = 25;
const LABEL = { OPEN: "Open", UNDER_REVIEW: "Under review", RESOLVED: "Resolved" };

export default function manualCustomersPage(ctx) {
  let q = ctx.query.q || "", page = Math.max(0, Number(ctx.query.page) || 0);
  const tableHost = h("div");
  const noticeHost = h("div");
  const showNotice = (customer, record, created) => { clear(noticeHost).append(noPurchasesNotice({ customer, record, created, onDismiss: () => clear(noticeHost) })); };

  /* ---------------- add form ---------------- */
  const idIn = h("input", { class: "input", inputmode: "numeric", maxlength: 9, placeholder: "e.g. 900001", "aria-label": "New customer ID", autocomplete: "off" });
  const nameIn = h("input", { class: "input", maxlength: 120, placeholder: "Customer name", "aria-label": "New customer name", autocomplete: "off" });
  const notesIn = h("input", { class: "input", maxlength: 500, placeholder: "Notes (optional)", "aria-label": "Notes", autocomplete: "off" });
  const err = h("p", { class: "mc-error", role: "alert", hidden: true });
  const addBtn = h("button", { class: "btn primary", type: "submit" }, icon("plus", 15), "Add customer");
  const showErr = (m) => { err.textContent = m || ""; err.hidden = !m; };

  const form = h("form", { class: "mc-form", novalidate: true },
    h("label", { class: "mc-field" }, h("span", null, "Customer ID"), idIn),
    h("label", { class: "mc-field" }, h("span", null, "Name"), nameIn),
    h("label", { class: "mc-field" }, h("span", null, "Notes"), notesIn),
    h("div", { class: "mc-submit" }, addBtn));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    showErr("");
    const id = idIn.value.trim();
    if (!/^\d{1,9}$/.test(id) || Number(id) < 1) return showErr("Enter a whole-number customer ID, for example 900001.");
    if (!nameIn.value.trim()) return showErr("Enter the customer’s name.");
    addBtn.disabled = true;
    try {
      const r = await manualCustomers.add(id, nameIn.value, notesIn.value.trim());
      toast(`${r.name} added as customer ${r.customer_id}.`);
      idIn.value = nameIn.value = notesIn.value = "";
      q = ""; search.value = ""; page = 0; sync(); loadList();
    } catch (ex) { showErr(ex.message); }
    finally { addBtn.disabled = false; }
  });

  const adder = card(null,
    cardHeader("Add a new customer", "For a customer who is not in the transaction data. The record is saved to the database."),
    h("div", { class: "card-body" }, form, err));

  /* ---------------- list ---------------- */
  const search = h("input", { class: "input", value: q, placeholder: "Search ID, name or notes", "aria-label": "Search manual customers", maxlength: 100 });
  const sync = () => ctx.replaceQuery({ q: q || null, page: page || null });
  search.addEventListener("input", debounce(() => { q = search.value.trim(); page = 0; sync(); loadList(); }, 300));

  let seq = 0;
  async function loadList() {
    const mine = ++seq;
    const p = new URLSearchParams({ limit: PAGE, offset: page * PAGE });
    if (q) p.set("q", q);
    try {
      const d = await manualCustomers.list(p.toString());
      if (mine === seq) renderTable(d);
    } catch (e) {
      if (mine === seq) clear(tableHost).append(errorState(e, loadList));
    }
  }

  function renderTable(d) {
    clear(tableHost);
    const where = d.storage === "mysql" ? "MySQL" : "a local SQLite file (set INVESTIGATIONS_DB_URL or DB_URL to use MySQL)";
    const foot = h("p", { class: "note iv-store" }, `${fmtInt(d.total)} manual customer${d.total === 1 ? "" : "s"}. Stored in ${where}.`);
    if (!d.results.length) {
      tableHost.append(emptyState("user", q ? "No customers match" : "No manual customers yet",
        q ? "Try another ID, name or note." : "Add a customer above to create the first record."), foot);
      return;
    }
    const rows = d.results.map((r) => {
      const nameI = h("input", { class: "input", value: r.name, maxlength: 120, "aria-label": `Name of customer ${r.customer_id}` });
      const notesI = h("input", { class: "input", value: r.notes, maxlength: 500, "aria-label": `Notes for customer ${r.customer_id}` });
      const active = r.investigation && r.investigation.status !== "RESOLVED";
      const invCell = r.investigation
        ? pill(active ? "cancel" : "neutral", `${LABEL[r.investigation.status]} · #${r.investigation.anomaly_id}`)
        : h("span", { class: "faint" }, "Not listed");
      const save = h("button", { class: "btn primary iv-save", type: "button" }, "Save");
      const probe = h("button", { class: "btn", type: "button", title: "Investigate this customer" }, "Investigate");
      const del = h("button", { class: "btn iv-del", type: "button" }, "Delete");

      save.addEventListener("click", async () => {
        if (!nameI.value.trim()) return toast("Enter the customer’s name.", "error");
        save.disabled = true;
        try { const u = await manualCustomers.update(r.customer_id, { name: nameI.value, notes: notesI.value }); nameI.value = u.name; toast("Customer record updated."); }
        catch (e) { toast(e.message, "error"); }
        finally { save.disabled = false; }
      });
      probe.addEventListener("click", async () => {
        probe.disabled = true;
        try {
          if (active) { showNotice(r, r.investigation, false); }
          else { const x = await manualCustomers.investigate(r.customer_id); showNotice(r, x, true); loadList(); }
          noticeHost.scrollIntoView({ block: "nearest", behavior: "smooth" });
        } catch (e) { toast(e.message, "error"); }
        finally { probe.disabled = false; }
      });
      del.addEventListener("click", async () => {
        const n = r.investigation_records;
        const msg = n ? `Delete ${r.name} (customer ${r.customer_id}) and their ${n} investigation record${n === 1 ? "" : "s"}?` : `Delete ${r.name} (customer ${r.customer_id})?`;
        if (!window.confirm(msg)) return;
        try { await manualCustomers.remove(r.customer_id, n > 0); toast("Customer deleted."); loadList(); }
        catch (e) { toast(e.message, "error"); }
      });
      return h("tr", null,
        h("td", { class: "num" }, r.customer_id),
        h("td", { class: "mc-name" }, nameI), h("td", { class: "mc-notes" }, notesI),
        h("td", { class: "iv-date" }, r.created_at.slice(0, 10)),
        h("td", null, invCell),
        h("td", { class: "iv-actions" }, save, probe, del));
    });
    tableHost.append(
      h("div", { class: "table-wrap" }, h("table", { class: "tbl mc-table" },
        h("thead", null, h("tr", null, ...["ID", "Name", "Notes", "Added", "Investigation", "Actions"].map((t) => h("th", { scope: "col" }, t)))),
        h("tbody", null, ...rows))),
      ...(d.total > PAGE ? [pager({ offset: d.offset, shown: d.results.length, total: d.total, limit: PAGE,
        onPrev: () => { page = Math.max(0, page - 1); sync(); loadList(); }, onNext: () => { page += 1; sync(); loadList(); } })] : []),
      foot);
  }

  const list = card({ class: "clip" },
    cardHeader("Manual customers", "Search, edit and delete customers you added.",
      h("div", { class: "row" },
        infoTip("Manual customers have no purchase history, so they have no segment or anomaly score and don’t appear in the charts. Investigate adds them to the Investigations list."),
        h("button", { class: "btn", type: "button", onClick: loadList }, icon("rotate", 14), "Refresh"))),
    h("div", { class: "row iv-filters" }, h("label", { class: "field iv-search" }, icon("search", 15), search)),
    tableHost);

  tableHost.append(skeleton("iv-sk-table"));
  loadList();
  return h("div", { class: "stack" },
    h("div", null, h("h1", { class: "page-title" }, "Manual customers"),
      h("p", { class: "lede" }, "Add a customer that isn’t in the transaction data, with a name and notes. Every change is saved to the database. To look up a customer from the data, use the Customer Explorer.")),
    adder, noticeHost, list,
    h("p", { class: "note" }, link("/investigations", { class: "link" }, "Open the investigation records →")));
}
