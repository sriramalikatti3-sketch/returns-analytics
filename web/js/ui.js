/* Reusable UI building blocks. Each function returns a DOM node. Styles live in css/base.css. */
import { h, icon, link, clear, ApiError } from "./core.js";

export const card = (props, ...kids) => h("section", { ...props, class: ["card", props?.class] }, ...kids);

export function cardHeader(title, subtitle, right) {
  return h("header", { class: "card-head" },
    h("div", { class: "card-head-text" },
      h("h2", { class: "card-title" }, title),
      subtitle ? h("p", { class: "card-sub" }, subtitle) : null),
    right || null);
}

export const skeleton = (cls = "", style) => h("div", { class: ["skeleton", cls], style, "aria-hidden": "true" });

export function errorState(error, onRetry) {
  return h("div", { role: "alert", class: "state-box" },
    h("div", { class: "state-icon cancel" }, icon("alertCircle", 20)),
    h("h2", null, "This page couldn’t load its data"),
    h("p", null, error?.message || "Something went wrong."),
    onRetry ? h("button", { class: "btn primary", onClick: onRetry }, icon("rotate", 15), " Try again") : null);
}

export function emptyState(iconName, title, text, action) {
  return h("div", { class: "state-box" },
    h("div", { class: "state-icon" }, icon(iconName, 20)),
    h("h2", null, title),
    text ? h("p", null, text) : null,
    action ? h("div", { class: "state-action" }, action) : null);
}

/** Small inline explanation: shows on hover and keyboard focus. */
export function infoTip(text) {
  return h("span", { class: "tip" },
    h("button", { type: "button", class: "tip-btn", "aria-label": text }, icon("info", 14)),
    h("span", { role: "tooltip", class: "tip-pop" }, text));
}

export const pill = (tone, ...kids) => h("span", { class: ["pill", tone && tone !== "neutral" ? tone : ""] }, ...kids);

export function metric({ label, value, sub, dot, wide }) {
  return h("div", { class: ["metric", wide ? "wide" : ""] },
    h("div", { class: "metric-label" }, dot ? h("span", { class: ["dot", dot] }) : null, label),
    h("div", { class: "metric-value num" }, value),
    sub ? h("div", { class: "metric-sub" }, sub) : null);
}
/** cols: "c6" (6 on xl) | "c4" | "c3" | "c5". */
export function metricGrid(metrics, cols = "c6") {
  return card({ class: "metric-card" }, h("div", { class: ["metric-grid", cols] }, ...metrics));
}

/** Thin segmented bar with a 2px gap between parts. parts: [{key,value,color}] */
export function segBar(parts, label) {
  const total = parts.reduce((t, p) => t + p.value, 0) || 1;
  return h("div", { class: "segbar", role: "img", "aria-label": label },
    ...parts.filter((p) => p.value > 0).map((p) => h("div", { style: { width: `${(p.value / total) * 100}%`, background: p.color } })));
}

export const backLink = (to, text) => link(to, { class: "backlink" }, "← ", text);

/** Segmented control (radio-group semantics). Returns {el, set(value)}. */
export function segmented({ label, value, options, onChange }) {
  let cur = value;
  const el = h("div", { role: "radiogroup", "aria-label": label, class: "seg" });
  const paint = () => {
    clear(el);
    options.forEach((o) => el.append(h("button", {
      type: "button", role: "radio", "aria-checked": String(cur === o.value), class: cur === o.value ? "on" : "",
      onClick: () => { if (cur !== o.value) { cur = o.value; paint(); onChange(cur); } },
    }, o.label)));
  };
  paint();
  return { el, set(v) { cur = v; paint(); }, get: () => cur };
}

/** Pager: "1–25 of 219" with Previous/Next. */
export function pager({ offset, shown, total, limit, onPrev, onNext }) {
  return h("div", { class: "pager" },
    h("span", { class: "num" }, `${offset + 1}–${offset + shown} of ${total.toLocaleString("en-GB")}`),
    h("div", { class: "pager-btns" },
      h("button", { class: "btn", disabled: offset === 0, onClick: onPrev }, "Previous"),
      h("button", { class: "btn", disabled: offset + limit >= total, onClick: onNext }, "Next")));
}

/**
 * Show a skeleton, load data, then render. Replaces the contents of `host`.
 *   load(host, () => api.overview(), (data) => node, { skeleton: node })
 * A newer load() on the same host cancels the older one.
 */
export function load(host, fetcher, render, opts = {}) {
  const token = Symbol();
  host._loadToken = token;
  const run = () => {
    clear(host).append(opts.skeleton || skeleton("sk-block"));
    fetcher().then(
      (data) => { if (host._loadToken !== token) return; clear(host).append(render(data)); },
      (err) => { if (host._loadToken !== token) return; clear(host).append(errorState(err instanceof Error ? err : new ApiError(0, String(err)), run)); },
    );
  };
  run();
}

/** Brief confirmation message at the bottom of the screen. tone: "ok" | "error". */
export function toast(message, tone = "ok") {
  let host = document.getElementById("toasts");
  if (!host) { host = h("div", { id: "toasts", class: "toasts", role: "status", "aria-live": "polite" }); document.body.append(host); }
  const t = h("div", { class: ["toast", tone === "error" ? "error" : ""] }, message);
  host.append(t);
  setTimeout(() => t.remove(), 3500);
}
