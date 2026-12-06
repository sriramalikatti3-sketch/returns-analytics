/* Core helpers: DOM builder, formatting, API client, router utilities, theme. Plain JavaScript (ES modules). */

/* ------------------------------------------------------------------ DOM */
const SVG_NS = "http://www.w3.org/2000/svg";

function applyProps(el, props, isSvg) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.setAttribute("class", Array.isArray(v) ? v.filter(Boolean).join(" ") : v);
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k === "html") el.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "value" && !isSvg) el.value = v;
    else if (k === "checked" || k === "disabled" || k === "hidden") { if (v) el.setAttribute(k, ""); }
    else el.setAttribute(k, v === true ? "" : v);
  }
}
function appendKids(el, kids) {
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
/** h("div", {class:"x", onClick: fn}, child, "text", [more]) */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  applyProps(el, props, false);
  appendKids(el, kids);
  return el;
}
/** SVG element builder. */
export function s(tag, props, ...kids) {
  const el = document.createElementNS(SVG_NS, tag);
  applyProps(el, props, true);
  appendKids(el, kids);
  return el;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

/* ------------------------------------------------------------------ formatting */
export const CURRENCY = "£"; // assumption: the Online Retail data is UK retail, priced in pounds
const int = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });
const compact0 = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 0 });
const compact2 = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 2 });
const dec2 = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nil = (n) => n == null || Number.isNaN(n);

export const fmtInt = (n) => (nil(n) ? "–" : int.format(n));
export const fmtCompact = (n) => (nil(n) ? "–" : compact.format(n));
export const fmtCompact2 = (n) => (nil(n) ? "–" : compact2.format(n));
export const fmtMoney = (n) => (nil(n) ? "–" : `${CURRENCY}${int.format(n)}`);
export const fmtMoney2 = (n) => (nil(n) ? "–" : `${CURRENCY}${dec2.format(n)}`);
/** 2 decimals from millions up (£9.75m), none below (£894k). */
export const fmtMoneyCompact = (n) => (nil(n) ? "–" : `${CURRENCY}${(Math.abs(n) >= 1e6 ? compact2 : compact0).format(n)}`);
/** 2 decimals from millions up (5.65m), 1 below (275.6k). */
export const fmtCompactKpi = (n) => (nil(n) ? "–" : (Math.abs(n) >= 1e6 ? compact2 : compact).format(n));
export const fmtPct = (n, d = 1) => (nil(n) ? "–" : `${n.toFixed(d)}%`);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2011-01" -> "Jan ’11" */
export const fmtMonthShort = (ym) => { const [y, m] = ym.split("-"); return `${MONTHS[Number(m) - 1]} ’${y.slice(2)}`; };
/** "2011-01" -> "January 2011" */
export const fmtMonthLong = (ym) => { const [y, m] = ym.split("-"); return new Date(Number(y), Number(m) - 1, 1).toLocaleString("en-GB", { month: "long", year: "numeric" }); };
/** "2011-12-09" -> "9 Dec 2011" */
export const fmtDate = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
/** "2011-12-08 15:54:00" -> "8 Dec 2011" */
export const fmtDateStr = (str) => (str ? fmtDate(str.slice(0, 10)) : "–");

/* ------------------------------------------------------------------ API client */
export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const cache = new Map(); // path -> { t, p }
const STALE_MS = 5 * 60_000;

async function request(path) {
  let res;
  try { res = await fetch(path); }
  catch { throw new ApiError(0, "Can’t reach the analytics API. Check that the backend is running."); }
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try { const body = await res.json(); if (typeof body?.detail === "string") detail = body.detail; } catch { /* keep default */ }
    throw new ApiError(res.status, detail);
  }
  return res.json();
}
/** GET with a 5-minute in-memory cache. Failed requests are never cached. */
export function get(path) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.t < STALE_MS) return hit.p;
  const p = request(path);
  cache.set(path, { t: Date.now(), p });
  p.catch(() => cache.delete(path));
  return p;
}
const q = encodeURIComponent;
export const api = {
  overview: () => get("/api/overview"),
  suggest: (text, limit = 12) => get(`/api/search/suggest?q=${q(text)}&limit=${limit}`),
  topCancelled: (p) => get(`/api/products/top-cancelled?by=${p.by}&kind=${p.kind}&limit=${p.limit}&min_units_sold=${p.min}`),
  countries: () => get("/api/countries"),
  segments: () => get("/api/segments"),
  anomalies: (qs) => get(`/api/anomalies?${qs}`),
  product: (query) => get(`/api/product?query=${q(query)}`),
  customer: (id) => get(`/api/customer/${q(String(id))}`),
};

/** Non-GET request (JSON body). Throws ApiError with the server's message. Never cached. */
async function send(method, path, body) {
  let res;
  try {
    res = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new ApiError(0, "Can’t reach the analytics API. Check that the backend is running."); }
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new ApiError(res.status, typeof data?.detail === "string" ? data.detail : `Request failed (${res.status})`);
  return data;
}
export const investigations = {
  list: (qs) => request(`/api/investigations?${qs}`),
  add: (customerId, notes) => send("POST", "/api/investigations", { customer_id: Number(customerId), notes: notes || undefined }),
  update: (id, changes) => send("PATCH", `/api/investigations/${id}`, changes),
  remove: (id) => send("DELETE", `/api/investigations/${id}`),
};

/* ------------------------------------------------------------------ router utilities (hash routing: works on any static host) */
export function parseHash() {
  const raw = location.hash.slice(1) || "/";
  const i = raw.indexOf("?");
  const path = i < 0 ? raw : raw.slice(0, i);
  const query = Object.fromEntries(new URLSearchParams(i < 0 ? "" : raw.slice(i + 1)));
  return { path: path || "/", query };
}
export const href = (to) => "#" + to;
export const navigate = (to) => { location.hash = "#" + to; };
export const link = (to, props, ...kids) => h("a", { href: href(to), ...props }, ...kids);
/** Build "?a=1&b=2" from an object, skipping empty values. */
export const qs = (obj) => {
  const u = new URLSearchParams();
  Object.entries(obj).forEach(([k, v]) => { if (v != null && v !== "") u.set(k, String(v)); });
  const t = u.toString();
  return t ? "?" + t : "";
};

/* ------------------------------------------------------------------ theme */
const listeners = new Set();
export const theme = {
  get() { return document.documentElement.classList.contains("dark") ? "dark" : "light"; },
  init() {
    let t = "light";
    try { t = localStorage.getItem("theme") === "dark" ? "dark" : "light"; } catch { /* storage unavailable */ }
    document.documentElement.classList.toggle("dark", t === "dark");
  },
  toggle() {
    const el = document.documentElement;
    el.classList.add("theme-fade");
    const next = theme.get() === "dark" ? "light" : "dark";
    el.classList.toggle("dark", next === "dark");
    try { localStorage.setItem("theme", next); } catch { /* storage unavailable */ }
    setTimeout(() => el.classList.remove("theme-fade"), 300);
    listeners.forEach((fn) => fn(next));
  },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
export const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ------------------------------------------------------------------ icons (small inline set, lucide-style strokes) */
const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  package: '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
  trendDown: '<path d="m22 17-8.5-8.5-5 5L2 7"/><path d="M16 17h6v-6"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',
  shieldAlert: '<path d="M20 13c0 5-3.5 7.5-7.7 8.9a1 1 0 0 1-.6 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.6 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4M12 16h.01"/>',
  shieldCheck: '<path d="M20 13c0 5-3.5 7.5-7.7 8.9a1 1 0 0 1-.6 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.6 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  searchX: '<path d="m13.5 8.5-5 5M8.5 8.5l5 5"/><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2m-7.1-17.1 1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4 1.4-1.4"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  alertCircle: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
  triangleAlert: '<path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3z"/><path d="M12 9v4M12 17h.01"/>',
  rotate: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  arrowUp: '<path d="m5 12 7-7 7 7M12 19V5"/>',
  arrowDown: '<path d="M12 5v14m7-7-7 7-7-7"/>',
  arrowUpRight: '<path d="M7 7h10v10M7 17 17 7"/>',
  enter: '<path d="M20 4v7a4 4 0 0 1-4 4H4"/><path d="m9 10-5 5 5 5"/>',
  hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  hourglass: '<path d="M5 22h14M5 2h14"/><path d="M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22"/><path d="M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4a2 2 0 0 0 .6-1.4V2"/>',
  userX: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m17 8 5 5M22 8l-5 5"/>',
  loader: '<path d="M21 12a9 9 0 1 1-6.2-8.6"/>',
  clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
};
export function icon(name, size = 16, strokeWidth = 1.9) {
  const svg = s("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": strokeWidth, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", class: "icon" });
  svg.innerHTML = ICONS[name] || "";
  return svg;
}

/* ------------------------------------------------------------------ page-level utilities */
/** Debounce keyed on a function. */
export function debounce(fn, ms = 250) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/* ------------------------------------------------------------------ shared data hooks */
export const highRiskSegment = (o) => [...o.segments].sort((a, b) => b.avg_cancellation_rate_percent - a.avg_cancellation_rate_percent)[0].segment;
export const segmentInfo = (o, id) => o?.segments.find((x) => x.segment === id);
/** Segment colour: accent for the high-cancellation segment, muted otherwise. */
export const segColor = (o, id) => (o && id === highRiskSegment(o) ? "rgb(var(--accent))" : "rgb(var(--ink-3) / .45)");
