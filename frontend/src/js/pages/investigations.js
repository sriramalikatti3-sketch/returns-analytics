/* Investigations: look up a customer, add them to the investigation list, then search / update / delete records. */
import { h, api, ApiError, investigations, link, icon, clear, debounce, fmtInt, fmtMoney, fmtPct, highRiskSegment, segmentInfo } from "../core.js";
import { card, cardHeader, errorState, emptyState, pill, segmented, pager, skeleton, toast, infoTip } from "../ui.js";
import { addButton } from "../investigate.js";
import { manualCustomers } from "../manual-api.js";
import { noPurchasesNotice } from "../no-purchases.js";

const PAGE = 25;
const STATUS = [["OPEN", "Open"], ["UNDER_REVIEW", "Under review"], ["RESOLVED", "Resolved"]];
const tone = (s) => (s === "OPEN" ? "cancel" : s === "UNDER_REVIEW" ? "accent" : "neutral");

export default function investigationsPage(ctx) {
  let q = ctx.query.q || "", status = ctx.query.status || "all", page = Math.max(0, Number(ctx.query.page) || 0);
  const tableHost = h("div");
  const resultHost = h("div", { class: "iv-result" });

  /* ---------------- analyser ---------------- */
  const idInput = h("input", { class: "input", inputmode: "numeric", maxlength: 10, placeholder: "Customer ID, for example 17850", "aria-label": "Customer ID" });
  const analyse = async () => {
    const id = idInput.value.replace(/\D/g, "");
    if (!id) { clear(resultHost).append(h("p", { class: "faint iv-hint" }, "Enter a customer ID to analyse.")); return; }
    clear(resultHost).append(skeleton("iv-sk"));
    try {
      const [c, o] = await Promise.all([api.customer(id), api.overview()]);
      const d = c.customer_details, ml = c.ml_insights || {};
      const info = segmentInfo(o, ml.customer_segment);
      const flagged = ml.anomaly_status === "Anomaly";
      clear(resultHost).append(h("div", { class: "iv-summary rise" },
        h("div", { class: "row between" },
          h("div", null,
            h("div", { class: "strong" }, link(`/customers/${d.Customer_ID}`, { class: "link" }, `Customer ${d.Customer_ID}`)),
            h("div", { class: "row iv-pills" },
              ...(ml.customer_segment != null ? [pill(ml.customer_segment === highRiskSegment(o) ? "accent" : "neutral", `Segment ${ml.customer_segment}${info ? ` · ${info.label}` : ""}`)] : []),
              ...(ml.anomaly_status ? [flagged ? pill("cancel", icon("triangleAlert", 13), ` Anomaly · score ${ml.anomaly_score?.toFixed(3)}`) : pill("neutral", icon("shieldCheck", 13), " Normal")] : []),
              ...c.investigation_flags.map((f) => pill("cancel", f)))),
          addButton(d.Customer_ID, { onAdded: () => { page = 0; loadRecords(); } })),
        h("dl", { class: "iv-facts num" },
          fact("Purchase invoices", fmtInt(d.Total_Purchase_Invoices)),
          fact("Spending", fmtMoney(d.Total_Spending)),
          fact("Cancellation invoices", fmtInt(d.Cancellation_Invoices)),
          fact("Cancellation rate", fmtPct(d.Cancellation_Rate_Percent)))));
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        try {  // not in the transaction data: maybe a manually added customer
          const m = (await manualCustomers.list(`q=${id}&limit=20`)).results.find((r) => String(r.customer_id) === String(Number(id)));
          if (m) {
            const listed = m.investigation && m.investigation.status !== "RESOLVED" ? m.investigation : null;
            const box = h("div", null, noPurchasesNotice({ customer: m, record: listed, created: false }));
            if (!listed) {
              const btn = h("button", { class: "btn primary mc-add-inv", type: "button" }, icon("plus", 15), "Add to investigations");
              btn.addEventListener("click", async () => {
                btn.disabled = true;
                try { const x = await manualCustomers.investigate(m.customer_id); toast(`Customer ${m.customer_id} added to investigations (record #${x.anomaly_id}).`); btn.remove(); page = 0; loadRecords(); }
                catch (e3) { toast(e3.message, "error"); btn.disabled = false; }
              });
              box.append(btn);
            }
            clear(resultHost).append(box);
            return;
          }
        } catch (e2) { e = e2; }
      }
      clear(resultHost).append(h("p", { class: "iv-error", role: "alert" }, e.message));
    }
  };
  const fact = (k, v) => h("div", null, h("dt", null, k), h("dd", null, v));
  idInput.addEventListener("keydown", (e) => { if (e.key === "Enter") analyse(); });

  const analyser = card(null,
    cardHeader("Analyse a customer", "Check a customer’s segment and anomaly result, then add them to the investigation list."),
    h("div", { class: "card-body" },
      h("div", { class: "row iv-form" }, idInput, h("button", { class: "btn primary", type: "button", onClick: analyse }, "Analyse customer")),
      resultHost));
  resultHost.append(h("p", { class: "faint iv-hint" }, "Enter a customer ID to analyse."));

  /* ---------------- records ---------------- */
  const search = h("input", { class: "input", value: q, placeholder: "Search customer ID, status or notes", "aria-label": "Search records", maxlength: 100 });
  const seg = segmented({ label: "Status", value: status, options: [{ value: "all", label: "All" }, ...STATUS.map(([v, l]) => ({ value: v, label: l }))],
    onChange: (v) => { status = v; page = 0; sync(); loadRecords(); } });
  const sync = () => ctx.replaceQuery({ q: q || null, status: status === "all" ? null : status, page: page ? page : null });
  search.addEventListener("input", debounce(() => { q = search.value.trim(); page = 0; sync(); loadRecords(); }, 300));

  let seq = 0;
  async function loadRecords() {
    const mine = ++seq;
    const p = new URLSearchParams({ limit: PAGE, offset: page * PAGE });
    if (q) p.set("q", q);
    if (status !== "all") p.set("status", status);
    try {
      const d = await investigations.list(p.toString());
      if (mine !== seq) return;
      renderTable(d);
    } catch (e) {
      if (mine !== seq) return;
      clear(tableHost).append(errorState(e, loadRecords));
    }
  }

  function renderTable(d) {
    clear(tableHost);
    const where = d.storage === "mysql" ? "MySQL" : "a local SQLite file (set DB_URL to use MySQL)";
    const foot = h("p", { class: "note iv-store" }, `${fmtInt(d.total)} investigation record${d.total === 1 ? "" : "s"}. Stored in ${where}.`);
    if (!d.results.length) {
      tableHost.append(emptyState("clipboard", q || status !== "all" ? "No records match" : "No investigation records yet",
        q || status !== "all" ? "Try another search or status." : "Analyse a customer above and add them to start the list."), foot);
      return;
    }
    const rows = d.results.map((r) => {
      const sel = h("select", { class: "input iv-select", "aria-label": `Status of record ${r.anomaly_id}` },
        ...STATUS.map(([v, l]) => h("option", { value: v, selected: v === r.status }, l)));
      sel.value = r.status;
      const notes = h("input", { class: "input", value: r.notes, maxlength: 500, "aria-label": `Notes for record ${r.anomaly_id}` });
      const saveBtn = h("button", { class: "btn primary iv-save", type: "button" }, "Save");
      const delBtn = h("button", { class: "btn iv-del", type: "button" }, "Delete");
      saveBtn.addEventListener("click", async () => {
        saveBtn.disabled = true;
        try { await investigations.update(r.anomaly_id, { status: sel.value, notes: notes.value }); toast("Investigation record updated."); }
        catch (e) { toast(e.message, "error"); }
        finally { saveBtn.disabled = false; }
      });
      delBtn.addEventListener("click", async () => {
        if (!window.confirm(`Delete investigation record #${r.anomaly_id} for customer ${r.customer_id}?`)) return;
        try { await investigations.remove(r.anomaly_id); toast("Investigation record deleted."); loadRecords(); }
        catch (e) { toast(e.message, "error"); }
      });
      return h("tr", null,
        h("td", null, r.anomaly_id),
        h("td", null, link(`/customers/${r.customer_id}`, { class: "link" }, r.customer_id)),
        h("td", { class: "iv-date" }, r.detection_date),
        h("td", null, sel), h("td", { class: "iv-notes" }, notes),
        h("td", { class: "iv-actions" }, saveBtn, delBtn));
    });
    tableHost.append(
      h("div", { class: "table-wrap" }, h("table", { class: "tbl iv-table" },
        h("thead", null, h("tr", null, ...["ID", "Customer", "Detected", "Status", "Notes", "Actions"].map((t) => h("th", { scope: "col" }, t)))),
        h("tbody", null, ...rows))),
      ...(d.total > PAGE ? [pager({ offset: d.offset, shown: d.results.length, total: d.total, limit: PAGE,
        onPrev: () => { page = Math.max(0, page - 1); sync(); loadRecords(); }, onNext: () => { page += 1; sync(); loadRecords(); } })] : []),
      foot);
  }

  const records = card({ class: "clip" },
    cardHeader("Investigation records", "Search, update and delete saved customer investigations.",
      h("div", { class: "row" }, infoTip("Records are notes kept by you. They do not change the model results or the transactions."),
        h("button", { class: "btn", type: "button", onClick: loadRecords }, icon("rotate", 14), "Refresh"))),
    h("div", { class: "row iv-filters" }, h("label", { class: "field iv-search" }, icon("search", 15), search), seg.el),
    tableHost);

  tableHost.append(skeleton("iv-sk-table"));
  loadRecords();
  return h("div", { class: "stack" },
    h("div", null, h("h1", { class: "page-title" }, "Investigations"),
      h("p", { class: "lede" }, "Keep a list of customers to look into. Add a customer, set a status (open, under review or resolved), write notes, and every change is saved to the database.")),
    analyser, records);
}
