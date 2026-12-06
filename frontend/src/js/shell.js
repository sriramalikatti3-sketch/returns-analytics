/* Application shell: sidebar, mobile drawer, top bar, command palette. */
import { h, s, icon, link, clear, api, theme, navigate, fmtDate, fmtInt } from "./core.js";

export const NAV = [
  { title: "Explore", items: [
    { to: "/", label: "Overview", icon: "dashboard", hint: "Portfolio KPIs and monthly trend" },
    { to: "/products", label: "Product Explorer", icon: "package", hint: "Look up a product by code or name" },
    { to: "/manual-products", label: "Added products", icon: "package", hint: "Add products by code and description, saved to the database" },
    { to: "/customers", label: "Customer Explorer", icon: "user", hint: "Look up a customer by ID" },
  ] },
  { title: "Analyse", items: [
    { to: "/cancellations", label: "Cancellation Analytics", icon: "trendDown", hint: "Rankings and spike months" },
    { to: "/countries", label: "Country Analytics", icon: "globe", hint: "Sales and cancellations by country" },
  ] },
  { title: "Models", items: [
    { to: "/segments", label: "Segments & Models", icon: "layers", hint: "K-Means segments and model quality" },
    { to: "/anomalies", label: "Anomaly Watchlist", icon: "shieldAlert", hint: "Customers flagged by Isolation Forest" },
    { to: "/investigations", label: "Investigations", icon: "clipboard", hint: "Add, update and close customer investigations" },
    { to: "/manual-customers", label: "Manual customers", icon: "user", hint: "Add customers by ID and name, saved to the database" },
  ] },
];
const ALL_NAV = NAV.flatMap((g) => g.items);

const brand = () => h("div", { class: "brand" },
  h("div", { class: "brand-mark" }, (() => {
    const svg = s("svg", { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true" });
    svg.innerHTML = '<path d="M5 16l4.5-5.5 3.5 2.8L19 6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="19" cy="6" r="1.6" fill="currentColor"/>';
    return svg;
  })()),
  h("div", null, h("div", { class: "brand-name" }, "Return & Cancellation"), h("div", { class: "brand-sub" }, "Pattern analysis")));

function sideNav(onNavigate) {
  return h("nav", { class: "nav", "aria-label": "Primary" },
    ...NAV.map((g) => h("div", { class: "nav-group" },
      h("div", { class: "nav-title" }, g.title),
      ...g.items.map((n) => link(n.to, { class: "nav-link", "data-to": n.to, onClick: onNavigate }, icon(n.icon, 17), n.label)))));
}

export function mountShell(root) {
  const main = h("main", { id: "main", tabindex: "-1" });
  const dateChip = h("span", { class: "date-chip num", hidden: true });
  const drawerHost = h("div");
  const paletteHost = h("div");

  const sidebar = h("aside", { class: "sidebar" }, brand(), sideNav(), h("div", { class: "side-foot" }, "Analysis of the Online Retail transactions, with K-Means segments and Isolation Forest anomalies."));

  const closeDrawer = () => clear(drawerHost);
  const openDrawer = () => {
    clear(drawerHost).append(h("div", { class: "drawer", role: "dialog", "aria-modal": "true", "aria-label": "Navigation" },
      h("div", { class: "drawer-scrim", onClick: closeDrawer }),
      h("aside", { class: "drawer-panel" },
        h("button", { class: "drawer-close", "aria-label": "Close navigation", onClick: closeDrawer }, icon("x", 18)),
        brand(), sideNav(closeDrawer))));
    markActive();
  };

  const themeBtn = h("button", { class: "icon-btn boxed theme-btn", onClick: () => theme.toggle() });
  const paintTheme = () => {
    const dark = theme.get() === "dark";
    themeBtn.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
    clear(themeBtn).append(icon(dark ? "sun" : "moon", 17));
  };
  paintTheme(); theme.onChange(paintTheme);

  const top = h("header", { class: "topbar" },
    h("button", { class: "icon-btn menu-btn", "aria-label": "Open navigation", onClick: openDrawer }, icon("menu", 20)),
    h("button", { class: "search-btn", onClick: () => openPalette() }, icon("search", 16), h("span", null, "Search products, customers, pages"), h("kbd", null, "⌘K")),
    dateChip, themeBtn);

  root.append(
    h("a", { class: "skip", href: "#main", onClick: (e) => { e.preventDefault(); main.focus(); } }, "Skip to content"),
    sidebar, drawerHost,
    h("div", { class: "content" }, top, main),
    paletteHost);

  api.overview().then((d) => {
    dateChip.textContent = `${fmtDate(d.meta.date_from)} – ${fmtDate(d.meta.date_to)} · ${fmtInt(d.meta.transactions)} transactions`;
    dateChip.hidden = false;
  }).catch(() => { /* the page itself shows the error */ });

  function markActive() {
    const path = (location.hash.slice(1) || "/").split("?")[0];
    document.querySelectorAll(".nav-link").forEach((a) => {
      const to = a.dataset.to;
      const on = to === "/" ? path === "/" : path === to || path.startsWith(to + "/");
      a.classList.toggle("active", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
  }
  window.addEventListener("hashchange", () => { closeDrawer(); markActive(); });
  markActive();

  /* ---------------- command palette ---------------- */
  let cmds = [], activeIdx = 0, input, listEl;
  function build(query) {
    const t = query.trim();
    const out = [];
    const go = (to) => () => { closePalette(); navigate(to); };
    if (/^\d{3,}$/.test(t)) out.push({ label: `Open customer ${t}`, hint: "Customer Explorer", icon: "hash", run: go(`/customers/${t}`) });
    if (t) out.push({ label: `Search products for “${t}”`, hint: "Product Explorer", icon: "search", run: go(`/products?q=${encodeURIComponent(t)}`) });
    ALL_NAV.filter((n) => !t || n.label.toLowerCase().includes(t.toLowerCase())).forEach((n) => out.push({ label: n.label, hint: n.hint, icon: n.icon, run: go(n.to) }));
    return out;
  }
  function paintList() {
    clear(listEl);
    if (!cmds.length) { listEl.append(h("li", { class: "palette-empty" }, `Nothing matches “${input.value}”.`)); return; }
    cmds.forEach((c, i) => listEl.append(h("li", null, h("button", {
      class: ["palette-item", i === activeIdx ? "on" : ""],
      onMouseEnter: () => { activeIdx = i; listEl.querySelectorAll(".palette-item").forEach((b, j) => b.classList.toggle("on", j === i)); },
      onClick: c.run,
    }, icon(c.icon, 17), h("span", { class: "pi-text" }, h("span", { class: "pi-label" }, c.label), h("span", { class: "pi-hint" }, c.hint)), i === activeIdx ? icon("enter", 14) : null))));
  }
  function openPalette() {
    input = h("input", { placeholder: "Product code or name, customer ID, or a page", "aria-label": "Search", autocomplete: "off", onInput: () => { cmds = build(input.value); activeIdx = 0; paintList(); } });
    listEl = h("ul", { class: "palette-list" });
    cmds = build(""); activeIdx = 0; paintList();
    clear(paletteHost).append(h("div", { class: "palette-scrim", onMousedown: closePalette },
      h("div", { class: "palette", role: "dialog", "aria-modal": "true", "aria-label": "Search and navigate", onMousedown: (e) => e.stopPropagation(),
        onKeydown: (e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); activeIdx = Math.min(activeIdx + 1, cmds.length - 1); paintList(); }
          else if (e.key === "ArrowUp") { e.preventDefault(); activeIdx = Math.max(activeIdx - 1, 0); paintList(); }
          else if (e.key === "Enter") { e.preventDefault(); cmds[activeIdx]?.run(); }
          else if (e.key === "Escape") closePalette();
        } },
        h("div", { class: "palette-input" }, icon("search", 17), input, h("kbd", null, "Esc")), listEl)));
    input.focus();
  }
  function closePalette() { clear(paletteHost); }
  window.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); paletteHost.childNodes.length ? closePalette() : openPalette(); }
  });
  return main;
}
