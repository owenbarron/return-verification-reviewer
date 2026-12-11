// USEFULL admin panel shell for prototypes: sidebar (real nav, real icons), prototype bar with a
// scope switch, and small helpers for drawers, modals and messages. No dependencies.
import { ICONS } from "./icons.js";

export const NAV = [
  { group: "Main", items: [
    { key: "home", label: "Home", icon: "home" },
    { key: "users", label: "Users", icon: "users" },
    { key: "locations", label: "Locations", icon: "location" },
    { key: "assignments", label: "Assignments", icon: "assignment" },
    { key: "campus-settings", label: "Campus Settings", icon: "clients" },
    { key: "impact", label: "Master Impact Dashboard", icon: "nature" },
  ] },
  { group: "Inventory", items: [
    { key: "containers", label: "Containers", icon: "container" },
    { key: "boxes", label: "Delivery Boxes", icon: "box" },
  ] },
  { group: "", items: [
    { key: "reports", label: "Reports", icon: "report" },
    { key: "help", label: "Help", icon: "question" },
    { key: "settings", label: "Settings", icon: "gear" },
  ] },
];

export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function readStore(key, fallback) { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } }
function writeStore(key, value) { try { localStorage.setItem(key, value); } catch {} }

/**
 * Draw the admin shell into <body> and return the page container.
 * opts.active        nav key to highlight
 * opts.addNav        [{ group, after, key, label, icon (ICONS key or svg string), isNew }] new pages this prototype adds
 * opts.scopes        e.g. ["MVP", "North Star"]; omit for no switch
 * opts.storageKey    namespace for remembering the chosen scope
 * opts.dataNote      short line in the prototype bar, e.g. "Real clips, simulated scans"
 * opts.onScope(s)    called on load and whenever the scope changes
 * opts.nav           replaces the admin nav (for a separate app that only borrows the admin look)
 * opts.sidebarFooterHtml  html pinned to the bottom of the sidebar
 */
export function renderShell(opts) {
  const nav = structuredClone(opts.nav || NAV);
  for (const add of opts.addNav || []) {
    const group = nav.find((g) => g.group === add.group) || nav[0];
    const at = group.items.findIndex((i) => i.key === add.after);
    group.items.splice(at >= 0 ? at + 1 : group.items.length, 0, add);
  }
  const icon = (i) => (ICONS[i] || i || "");
  const menu = nav.map((g, gi) => `
      ${gi && !g.group ? '<div class="ant-menu-divider"></div>' : ""}
      ${g.group ? `<div class="ant-menu-item-group-title">${esc(g.group)}</div>` : ""}
      ${g.items.map((i) => `<div class="ant-menu-item ${i.key === opts.active ? "ant-menu-item-selected" : ""}" data-nav="${esc(i.key)}" title="${esc(i.label)}">
          <span class="ant-menu-item-icon">${icon(i.icon)}</span><span>${esc(i.label)}</span>
          ${i.isNew ? '<span class="ant-tag ant-tag-warning new-flag">New</span>' : ""}</div>`).join("")}`).join("");

  const scopes = opts.scopes || [];
  const key = `${opts.storageKey || "proto"}:scope`;
  const fromUrl = new URLSearchParams(location.search).get("scope");
  let scope = scopes.find((s) => s === fromUrl) || scopes.find((s) => s === readStore(key)) || scopes[0];

  document.body.innerHTML = `
    <div class="ant-layout">
      <aside class="sidebar">
        <div class="sidebar-header"><img class="sidebar__logo" src="kit/logo.svg" alt="USEFULL"><span class="ant-avatar">AM</span></div>
        <nav class="ant-menu" aria-label="Main navigation">${menu}</nav>
        ${opts.sidebarFooterHtml ? `<div class="sidebar-footer">${opts.sidebarFooterHtml}</div>` : ""}
      </aside>
      <main class="ant-layout-content">
        <div class="proto-bar"><strong>PROTOTYPE</strong><span>${esc(opts.dataNote || "")}</span><span class="spacer"></span>
          ${scopes.length ? `<span>Scope</span><div class="ant-segmented small" id="scope-switch">${scopes.map((s) =>
            `<button class="ant-segmented-item" data-scope="${esc(s)}">${esc(s)}</button>`).join("")}</div>` : ""}
        </div>
        <div class="page" id="page"></div>
      </main>
    </div>
    <div id="overlay-root"></div>
    <div class="ant-message" id="message" role="status" aria-live="polite"></div>`;

  const paint = () => $$("#scope-switch .ant-segmented-item").forEach((b) =>
    b.classList.toggle("ant-segmented-item-selected", b.dataset.scope === scope));
  $$("#scope-switch .ant-segmented-item").forEach((b) => b.addEventListener("click", () => {
    scope = b.dataset.scope; writeStore(key, scope); paint(); opts.onScope?.(scope);
  }));
  paint();
  queueMicrotask(() => opts.onScope?.(scope));
  return $("#page");
}

/** Open an antd-style Drawer. Returns { el, close }. footerHtml is optional. */
export function openDrawer({ title, extraHtml = "", bodyHtml, footerHtml = "", width, onClose }) {
  const root = $("#overlay-root");
  root.innerHTML = `<div class="ant-mask" data-close></div>
    <section class="ant-drawer" role="dialog" aria-label="${esc(title)}" ${width ? `style="width:min(${width}px,94vw)"` : ""}>
      <header class="ant-drawer-header"><button class="ant-close" data-close aria-label="Close">✕</button>
        <div class="ant-drawer-title">${esc(title)}</div>${extraHtml}</header>
      <div class="ant-drawer-body">${bodyHtml}</div>
      ${footerHtml ? `<footer class="ant-drawer-footer">${footerHtml}</footer>` : ""}
    </section>`;
  const close = () => { root.innerHTML = ""; document.removeEventListener("keydown", onKey); onClose?.(); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  $$("[data-close]", root).forEach((b) => b.addEventListener("click", close));
  return { el: $(".ant-drawer", root), close };
}

/** antd message.success() equivalent. */
export function message(text, ms = 2200) {
  const m = $("#message"); m.textContent = text; m.classList.add("show");
  clearTimeout(message.t); message.t = setTimeout(() => m.classList.remove("show"), ms);
}

export const fmtTime = (iso, opts = { hour: "numeric", minute: "2-digit", second: "2-digit" }) =>
  new Date(iso).toLocaleTimeString("en-US", opts);
export const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
