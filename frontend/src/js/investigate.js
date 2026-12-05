/* Shared "add this customer to the investigation list" button. */
import { h, icon, investigations, navigate } from "./core.js";
import { toast } from "./ui.js";

export function addButton(customerId, { onAdded, label = "Add to investigations" } = {}) {
  const btn = h("button", { class: "btn primary", type: "button" }, icon("plus", 15), label);
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    try {
      const r = await investigations.add(customerId);
      toast(`Customer ${r.customer_id} added to investigations (record #${r.anomaly_id}).`);
      onAdded?.(r);
    } catch (e) {
      toast(e.message, "error");
    } finally { btn.disabled = false; }
  });
  return btn;
}
