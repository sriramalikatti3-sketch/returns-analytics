/* API client for manually added customers. Kept separate so existing modules stay untouched. */
import { ApiError } from "./core.js";

async function call(method, path, body) {
  let res;
  try {
    res = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new ApiError(0, "Can’t reach the analytics API. Check that the backend is running."); }
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new ApiError(res.status, typeof data?.detail === "string" ? data.detail : `Request failed (${res.status})`);
  return data;
}

export const manualCustomers = {
  list: (qs) => call("GET", `/api/manual-customers?${qs}`),
  add: (customerId, name, notes) => call("POST", "/api/manual-customers", { customer_id: Number(customerId), name, notes: notes || undefined }),
  update: (id, changes) => call("PATCH", `/api/manual-customers/${id}`, changes),
  remove: (id, cascade = false) => call("DELETE", `/api/manual-customers/${id}${cascade ? "?cascade=true" : ""}`),
  investigate: (id) => call("POST", `/api/manual-customers/${id}/investigate`, {}),
};

export const manualProducts = {
  list: (qs) => call("GET", `/api/manual-products?${qs}`),
  add: (p) => call("POST", "/api/manual-products", p),
  update: (code, changes) => call("PATCH", `/api/manual-products/${encodeURIComponent(code)}`, changes),
  remove: (code) => call("DELETE", `/api/manual-products/${encodeURIComponent(code)}`),
};
