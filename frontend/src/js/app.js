/* Entry point: hash router. Each page module default-exports  page(ctx) -> Node  */
import { theme, parseHash, h, clear, qs } from "./core.js";
import { mountShell } from "./shell.js";
import { emptyState } from "./ui.js";
import { link } from "./core.js";

theme.init();

const ROUTES = [
  { re: /^\/$/, load: () => import("./pages/overview.js") },
  { re: /^\/products$/, load: () => import("./pages/products.js") },
  { re: /^\/products\/group$/, load: () => import("./pages/product-detail.js") },
  { re: /^\/products\/([^/]+)$/, load: () => import("./pages/product-detail.js"), params: ["code"] },
  { re: /^\/customers$/, load: () => import("./pages/customers.js") },
  { re: /^\/customers\/([^/]+)$/, load: () => import("./pages/customer-detail.js"), params: ["id"] },
  { re: /^\/cancellations$/, load: () => import("./pages/cancellations.js") },
  { re: /^\/countries$/, load: () => import("./pages/countries.js") },
  { re: /^\/segments$/, load: () => import("./pages/segments.js") },
  { re: /^\/anomalies$/, load: () => import("./pages/anomalies.js") },
  { re: /^\/investigations$/, load: () => import("./pages/investigations.js") },
  { re: /^\/manual-products$/, load: () => import("./pages/manual-products.js") },
  { re: /^\/manual-customers$/, load: () => import("./pages/manual-customers.js") },
];

const main = mountShell(document.getElementById("app"));
let cleanups = [];
let skipNext = false; // set when a page rewrites its own query string

async function render() {
  if (skipNext) { skipNext = false; return; }
  cleanups.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
  cleanups = [];
  const { path, query } = parseHash();
  let route = null, params = {};
  for (const r of ROUTES) {
    const m = path.match(r.re);
    if (m) { route = r; (r.params || []).forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); }); break; }
  }
  window.scrollTo(0, 0);
  if (!route) { location.replace("#/"); return; }
  const ctx = {
    params, query,
    /** Update the URL query without re-rendering the page (for filters/sorting). */
    replaceQuery(obj) {
      const merged = { ...ctx.query, ...obj };
      Object.keys(merged).forEach((k) => { if (merged[k] == null || merged[k] === "") delete merged[k]; });
      ctx.query = merged;
      skipNext = true;
      history.replaceState(null, "", `#${path}${qs(merged)}`);
      setTimeout(() => { skipNext = false; }, 0);
    },
    onCleanup(fn) { cleanups.push(fn); },
  };
  try {
    const mod = await route.load();
    const node = mod.default(ctx);
    clear(main).append(node);
  } catch (err) {
    console.error(err);
    clear(main).append(emptyState("alertCircle", "Something went wrong", String(err?.message || err), link("/", { class: "btn primary" }, "Back to overview")));
  }
}
window.addEventListener("hashchange", render);
render();
