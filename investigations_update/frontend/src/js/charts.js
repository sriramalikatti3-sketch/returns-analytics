/* Hand-drawn SVG charts (no libraries). Colours come from CSS variables, so a theme switch recolours them with no redraw.
 *
 *   xyChart({ data, x, layers, ... })  -> area / bar / line layers on a shared category axis, with hover tooltip + sync groups
 *   hbarChart({ rows, ... })           -> ranked horizontal bars (HTML, not SVG)
 */
import { h, s, prefersReducedMotion } from "./core.js";

const COLORS = { accent: "rgb(var(--accent))", cancel: "rgb(var(--cancel))", muted: "rgb(var(--muted))", ink3: "rgb(var(--ink-3))" };
const col = (c) => COLORS[c] || c;

/** Round-number axis: returns {max, ticks[]} for a data maximum. */
export function niceScale(maxVal, count = 4) {
  if (!(maxVal > 0)) return { max: 1, ticks: [0, 1] };
  const raw = maxVal / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const max = Math.ceil(maxVal / step) * step;
  const ticks = [];
  for (let v = 0; v <= max + step / 2; v += step) ticks.push(+v.toFixed(10));
  return { max, ticks };
}

const groups = new Map(); // sync group -> Set of {setActive}
let uid = 0;

/**
 * opts:
 *  data[], x:(d)=>string, xTick:(label,i,d)=>string, height, margin:{t,r,b,l}, yFmt, yMax?, yTicks=4, showX=true, xTitle?
 *  layers:[{ type:"bar"|"area"|"line", value:(d)=>number, color, colorFn?:(d,i)=>css, opacityFn?, dashFn?:(d,i)=>bool,
 *            stack?:string, radius=4, maxBar=30, dots=false, strokeWidth=2 }]
 *  refLines:[{ y, label, color, dash }]
 *  tooltip:(d,i)=>Node|null    -> pass null/undefined for a chart that only shows the synced crosshair
 *  group:string                -> hover state is shared by charts with the same group
 *  ariaLabel:string
 */
export function xyChart(opts) {
  const { data, layers, height = 200, margin: m0, yFmt = (v) => String(v), yTicks = 4, showX = true, refLines = [], ariaLabel } = opts;
  const M = { t: 8, r: 16, b: showX ? 26 : 4, l: 48, ...(m0 || {}) };
  const reduce = prefersReducedMotion();
  const gid = `g${++uid}`;
  const wrap = h("div", { class: "xy", style: { height: height + "px" } });
  const tip = h("div", { class: "tt", hidden: true });
  wrap.append(tip);
  let svg = null, W = 0, active = -1, geo = null;

  // y domain: stacked layers add up
  const stacks = {};
  const valueAt = (L, d, i) => Number(L.value(d, i)) || 0;
  let dataMax = 0;
  data.forEach((d, i) => {
    const st = {};
    layers.forEach((L) => {
      const v = valueAt(L, d, i);
      const k = L.stack || `__${layers.indexOf(L)}`;
      st[k] = (st[k] || 0) + v;
    });
    Object.values(st).forEach((v) => { if (v > dataMax) dataMax = v; });
  });
  refLines.forEach((r) => { if (r.y > dataMax) dataMax = r.y; });
  const scale = opts.yMax != null ? { max: opts.yMax, ticks: niceScale(opts.yMax, yTicks).ticks.filter((t) => t <= opts.yMax) } : niceScale(dataMax, yTicks);

  function draw() {
    W = Math.max(wrap.clientWidth, 120);
    const iw = W - M.l - M.r, ih = height - M.t - M.b;
    const n = data.length || 1;
    const band = iw / n;
    const X = (i) => M.l + band * i + band / 2;
    const Y = (v) => M.t + ih - (v / scale.max) * ih;
    geo = { X, band, iw, ih, n };

    const next = s("svg", { width: W, height, viewBox: `0 0 ${W} ${height}`, role: "img", "aria-label": ariaLabel || "Chart", class: "xy-svg" });
    // grid + y labels
    scale.ticks.forEach((t) => {
      next.append(s("line", { x1: M.l, x2: W - M.r, y1: Y(t), y2: Y(t), class: "grid-line" }));
      next.append(s("text", { x: M.l - 8, y: Y(t) + 4, "text-anchor": "end", class: "tick" }, yFmt(t)));
    });
    // x axis line + labels
    if (showX) {
      next.append(s("line", { x1: M.l, x2: W - M.r, y1: M.t + ih, y2: M.t + ih, class: "axis-line" }));
      const labels = data.map((d, i) => (opts.xTick ? opts.xTick(opts.x(d, i), i, d) : opts.x(d, i)));
      const maxLen = Math.max(...labels.map((l) => String(l).length), 1);
      const need = maxLen * 6.4 + 14;
      const every = Math.max(1, Math.ceil(need / band));
      labels.forEach((lab, i) => {
        const keep = i % every === 0;
        if (keep) next.append(s("text", { x: X(i), y: M.t + ih + 17, "text-anchor": "middle", class: "tick" }, lab));
      });
      if (opts.xTitle) next.append(s("text", { x: M.l + iw / 2, y: height - 2, "text-anchor": "middle", class: "tick axis-title" }, opts.xTitle));
    }
    // layers
    const stackBase = {};
    layers.forEach((L, li) => {
      const key = L.stack || `__${li}`;
      stackBase[key] = stackBase[key] || new Array(n).fill(0);
      const bottom = stackBase[key];
      const tops = data.map((d, i) => bottom[i] + valueAt(L, d, i));
      if (L.type === "bar") {
        const bw = Math.min(L.maxBar ?? 30, Math.max(2, band * 0.78));
        const r = L.radius ?? 4;
        const g = s("g", { class: "layer-bar" });
        data.forEach((d, i) => {
          const v = valueAt(L, d, i);
          if (v <= 0) return;
          const y1 = Y(tops[i]), y0 = Y(bottom[i]);
          const hgt = Math.max(0, y0 - y1 - (L.stack && bottom[i] > 0 ? 2 : 0)); // 2px gap between stacked parts
          const rr = Math.min(r, hgt / 2, bw / 2);
          const x = X(i) - bw / 2;
          const yTop = y1;
          const path = `M${x},${yTop + hgt} V${yTop + rr} Q${x},${yTop} ${x + rr},${yTop} H${x + bw - rr} Q${x + bw},${yTop} ${x + bw},${yTop + rr} V${yTop + hgt} Z`;
          const fill = L.colorFn ? L.colorFn(d, i) : col(L.color);
          const dashed = L.dashFn && L.dashFn(d, i);
          const el = s("path", { d: path, style: `fill:${fill};fill-opacity:${L.opacityFn ? L.opacityFn(d, i) : 1}${dashed ? `;stroke:${fill};stroke-width:1.5;stroke-dasharray:3 3` : ""}` });
          if (!reduce) { el.style.transformOrigin = `${X(i)}px ${y0}px`; el.style.animation = `grow .55s cubic-bezier(.2,.7,.2,1) ${Math.min(i * 12, 300)}ms both`; }
          g.append(el);
        });
        next.append(g);
      } else {
        const pts = data.map((d, i) => [X(i), Y(tops[i])]);
        const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
        if (L.type === "area") {
          const id = `${gid}-${li}`;
          const defs = s("defs", null, s("linearGradient", { id, x1: 0, y1: 0, x2: 0, y2: 1 },
            s("stop", { offset: "0%", style: `stop-color:${col(L.color)};stop-opacity:.22` }),
            s("stop", { offset: "100%", style: `stop-color:${col(L.color)};stop-opacity:0` })));
          next.append(defs);
          if (pts.length) next.append(s("path", { d: `${line} L${pts[pts.length - 1][0]},${M.t + ih} L${pts[0][0]},${M.t + ih} Z`, style: `fill:url(#${id})` }));
        }
        next.append(s("path", { d: line, fill: "none", style: `stroke:${col(L.color)};stroke-width:${L.strokeWidth ?? 2};stroke-linejoin:round;stroke-linecap:round`, class: reduce ? "" : "draw" }));
        if (L.dots) pts.forEach((p) => next.append(s("circle", { cx: p[0], cy: p[1], r: 3, style: `fill:${col(L.color)};stroke:rgb(var(--surface));stroke-width:2` })));
      }
      tops.forEach((t, i) => { bottom[i] = t; });
    });
    // reference lines
    refLines.forEach((r) => {
      next.append(s("line", { x1: M.l, x2: W - M.r, y1: Y(r.y), y2: Y(r.y), style: `stroke:${col(r.color || "ink3")};stroke-width:1.2;${r.dash === false ? "" : "stroke-dasharray:4 4"}` }));
      if (r.label) next.append(s("text", { x: M.l + 4, y: Y(r.y) - 5, class: "tick ref-label" }, r.label));
    });
    // hover crosshair + markers (filled in by paintActive)
    next.append(s("g", { class: "hover-layer" }));
    if (svg) svg.replaceWith(next); else wrap.append(next);
    svg = next;
    paintActive();
  }

  function paintActive() {
    if (!svg || !geo) return;
    const layer = svg.querySelector(".hover-layer");
    layer.replaceChildren();
    if (active < 0 || active >= data.length) { tip.hidden = true; return; }
    const { X, band, ih } = geo;
    const x = X(active);
    layer.append(s("rect", { x: x - band / 2, y: M.t, width: band, height: ih, class: "hover-band" }));
    const hasLine = layers.some((L) => L.type !== "bar");
    if (hasLine) layer.append(s("line", { x1: x, x2: x, y1: M.t, y2: M.t + ih, class: "hover-line" }));
    // dots on line/area layers
    let cum = {};
    layers.forEach((L, li) => {
      const k = L.stack || `__${li}`; cum[k] = (cum[k] || 0) + valueAt(L, data[active], active);
      if (L.type !== "bar") {
        const Y = (v) => M.t + ih - (v / scale.max) * ih;
        layer.append(s("circle", { cx: x, cy: Y(cum[k]), r: 5, style: `fill:${col(L.color)};stroke:rgb(var(--surface));stroke-width:2` }));
      }
    });
    if (opts.tooltip) {
      const node = opts.tooltip(data[active], active);
      if (node) {
        tip.replaceChildren(node); tip.hidden = false;
        const tw = tip.offsetWidth;
        const left = x + 14 + tw > W ? x - 14 - tw : x + 14;
        tip.style.left = Math.max(0, left) + "px"; tip.style.top = "6px";
      } else tip.hidden = true;
    }
  }

  function setActive(i, fromSelf) {
    if (i === active) return;
    active = i; paintActive();
    if (fromSelf && opts.group) groups.get(opts.group)?.forEach((c) => { if (c !== api) c.setActive(i, false); });
  }
  const api = { setActive };

  wrap.addEventListener("pointermove", (e) => {
    if (!geo) return;
    const r = wrap.getBoundingClientRect();
    const i = Math.floor((e.clientX - r.left - M.l) / geo.band);
    setActive(i >= 0 && i < data.length ? i : -1, true);
  });
  wrap.addEventListener("pointerleave", () => setActive(-1, true));

  if (opts.group) { if (!groups.has(opts.group)) groups.set(opts.group, new Set()); groups.get(opts.group).add(api); }
  const ro = new ResizeObserver(() => { if (wrap.clientWidth !== W) draw(); });
  ro.observe(wrap);
  // detach when removed from the page
  const mo = new MutationObserver(() => { if (!wrap.isConnected) { ro.disconnect(); mo.disconnect(); if (opts.group) groups.get(opts.group)?.delete(api); } });
  queueMicrotask(() => { draw(); mo.observe(document.body, { childList: true, subtree: true }); });
  return wrap;
}

/**
 * Ranked horizontal bars (HTML).
 *  rows:[{ name, value, color?, tip?:string }], color, fmt:(n)=>string, nameWidth=120, maxValue?
 */
export function hbarChart({ rows, color = "accent", fmt = String, nameWidth = 120, maxValue, ariaLabel }) {
  const max = maxValue ?? Math.max(...rows.map((r) => r.value), 1);
  return h("div", { class: "hbar", role: "list", "aria-label": ariaLabel || "Ranked bars", style: { "--name-w": nameWidth + "px" } },
    ...rows.map((r) => h("div", { class: "hbar-row", role: "listitem", title: r.tip || `${r.name}: ${fmt(r.value)}` },
      h("div", { class: "hbar-name" }, r.name),
      h("div", { class: "hbar-track" }, h("div", { class: "hbar-fill", style: { width: `${Math.max(0, (r.value / max) * 100)}%`, background: r.color ? col(r.color) : col(color) } })),
      h("div", { class: "hbar-val num" }, fmt(r.value)))));
}

/** Small legend row: items [{label, color}] */
export const legend = (items) => h("div", { class: "legend" }, ...items.map((i) => h("span", null, h("i", { style: { background: col(i.color) } }), i.label)));

/** Floating-tooltip content helper: title + rows [[label, value]] + optional footnote. */
export function tipBox(title, rows, note) {
  return h("div", { class: "tt-box" },
    h("div", { class: "tt-title" }, title),
    h("dl", { class: "tt-rows num" }, ...rows.map(([k, v]) => h("div", null, h("dt", null, k), h("dd", null, v)))),
    note ? h("p", { class: "tt-note" }, note) : null);
}
