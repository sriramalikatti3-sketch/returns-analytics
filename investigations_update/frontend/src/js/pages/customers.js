/* Customer Explorer: ID lookup + shortcuts to the most unusual customers. */
import { h, api, link, navigate, icon, fmtInt, clear } from "../core.js";
import { card, cardHeader, skeleton } from "../ui.js";

export default function customersPage() {
  const err = h("p", { id: "cust-err", role: "alert", class: "cu-err", hidden: true });
  const input = h("input", { class: "cu-input", inputmode: "numeric", "aria-label": "Customer ID", placeholder: "Customer ID", autocomplete: "off", autofocus: true });
  const box = h("div", { class: "cu-box" }, icon("search", 18), input, h("button", { type: "submit", class: "cu-go" }, "Look up"));

  const setErr = (msg) => {
    err.hidden = !msg; err.textContent = msg || "";
    box.classList.toggle("bad", !!msg);
    input.setAttribute("aria-invalid", msg ? "true" : "false");
    if (msg) input.setAttribute("aria-describedby", "cust-err"); else input.removeAttribute("aria-describedby");
  };
  input.addEventListener("input", () => setErr(""));

  const form = h("form", { class: "cu-form", novalidate: true, onSubmit: (e) => {
    e.preventDefault();
    const t = input.value.trim();
    if (!/^\d+$/.test(t) || Number(t) <= 0) { setErr("Enter a customer ID using digits only, for example 14911."); return; }
    setErr(""); navigate(`/customers/${t}`);
  } }, box, err);

  const list = h("ul", { class: "cu-list" }, skeleton("cu-sk"), skeleton("cu-sk"), skeleton("cu-sk"));
  api.overview().then((o) => {
    clear(list);
    o.top_anomalies.slice(0, 6).forEach((a) => list.append(h("li", null,
      link(`/customers/${a.customer_id}`, { class: "cu-item num" },
        h("span", { class: "cu-id" }, a.customer_id),
        h("span", { class: "muted" }, `${fmtInt(a.cancellation_invoices)} cancellation invoices · score ${a.anomaly_score.toFixed(3)}`)))));
  }).catch(() => clear(list));

  setTimeout(() => input.focus(), 0);
  return h("div", null,
    h("h1", { class: "page-title" }, "Customer Explorer"),
    h("p", { class: "lede" }, "Look up a customer by ID to see their buying and cancellation history, which segment they belong to and whether the anomaly model flags them."),
    form,
    card({ class: "cu-start" }, cardHeader("Start from the most unusual", "Customers with the highest anomaly scores from the Isolation Forest model."), list));
}
