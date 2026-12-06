/* Result shown when a manually added customer is investigated: there are no purchases to analyse. */
import { h, icon } from "./core.js";
import { pill } from "./ui.js";

export function noPurchasesNotice({ customer, record, created, onDismiss }) {
  return h("div", { class: "mc-notice rise", role: "status" },
    h("div", { class: "mc-notice-icon" }, icon("info", 18)),
    h("div", { class: "mc-notice-body" },
      h("div", { class: "row mc-notice-head" },
        h("strong", null, `${customer.name} · customer ${customer.customer_id}`),
        pill("neutral", "No purchases yet")),
      h("p", null, "This customer hasn’t purchased anything yet, so there is nothing to investigate. There is no segment, anomaly score or cancellation rate until they have transactions."),
      h("p", { class: "faint" }, record
        ? (created ? `Added to the investigation list as record #${record.anomaly_id}, so you can follow up on it.` : `Already on the investigation list as record #${record.anomaly_id} (${record.status.replace("_", " ").toLowerCase()}).`)
        : "")),
    onDismiss ? h("button", { class: "btn mc-notice-x", type: "button", "aria-label": "Dismiss", onClick: onDismiss }, icon("x", 14)) : null);
}
