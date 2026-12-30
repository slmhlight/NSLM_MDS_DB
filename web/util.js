// Shared UI helpers: the desktop's text lookups, a small DOM builder,
// Qt-style tooltips, toasts and modal dialogs.
import { STR } from "./i18n.js";
import { pyLen, pyStr, truthy } from "./py.js";

// mds_dialog._T: the English string for a lang.py key.
export function T(key, fallback = key) {
  return Object.hasOwn(STR, key) ? STR[key] : fallback;
}

// lang.tr_db's tables. They quote the database, so they arrive encrypted
// with each release (data/archive/ui/) rather than in this file.
let dbExact = {};
let dbPatterns = [];

export function setDbTranslations(exact, patterns) {
  dbExact = exact && typeof exact === "object" ? exact : {};
  dbPatterns = Array.isArray(patterns) ? patterns : [];
}

// lang.tr_db for English: whole-value match first, then substring fallbacks.
export function trDb(value) {
  if (typeof value !== "string" || !value) return value;
  if (Object.hasOwn(dbExact, value)) return dbExact[value];
  let out = value;
  for (const [ko, en] of dbPatterns) if (out.includes(ko)) out = out.split(ko).join(en);
  return out;
}

// "<b>Category:</b>" -> "Category:" (lang.py keeps Qt rich-text tags).
export function plain(s) {
  return String(s).replace(/<[^>]+>/g, "");
}

export function padEnd(s, w) { return s + " ".repeat(Math.max(0, w - pyLen(s))); }
export function padStart(s, w) { return " ".repeat(Math.max(0, w - pyLen(s))) + s; }

// html.escape(str(s)), quote=True
export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" }[c]));
}

export function isHttpUrl(u) {
  return typeof u === "string" && /^https?:\/\//i.test(u.trim());
}

// A vendor cell the sheet prints as a minimum ("≥620 MPa") keeps the value
// and _value_ranges[key] = [value, null]; such a cell is shown as "≥value".
const MIN_RANGE_KEY = { yield_MPa: "yield_MPa_xy", yield_z_MPa: "yield_MPa_z",
                        uts_xy_MPa: "tensile_MPa_xy", uts_z_MPa: "tensile_MPa_z",
                        elongation_xy_pct: "elongation_pct_xy", elongation_z_pct: "elongation_pct_z",
                        hardness_HV: "hardness_HV" };
export function minMark(vd, field) {
  const r = vd?._value_ranges?.[MIN_RANGE_KEY[field]];
  return Array.isArray(r) && r.length === 2 && r[0] !== null && r[1] === null && r[0] === vd[field] ? "≥" : "";
}

// ASTM E140 Table 1 (non-austenitic steels): HV for HRC 20, 21 ... 68.
const HRC_HV = [238, 243, 248, 254, 260, 266, 272, 279, 286, 294, 302, 310, 318, 327, 336, 345, 354, 363, 372, 382,
                392, 402, 412, 423, 434, 446, 458, 471, 484, 498, 513, 528, 544, 560, 577, 595, 613, 633, 653, 674,
                697, 720, 746, 772, 800, 832, 865, 900, 940];

export function hrcToHv(hrc) {
  if (!(hrc >= 20 && hrc <= 68)) return null;
  const i = Math.floor(hrc) - 20, f = hrc - Math.floor(hrc);
  return Math.round(f ? HRC_HV[i] + (HRC_HV[i + 1] - HRC_HV[i]) * f : HRC_HV[i]);
}

// A vendor entry's Vickers hardness: the printed HV, else the printed HRC
// (_hardness_HRC, a number or a text like "≥42") converted with that table.
// -> {value, mark, hrc}: mark is "≥" for a printed minimum and "≈" for a
// converted figure; hrc is the printed HRC it came from, else null.
export function hardnessHv(vd) {
  const hv = vd?.hardness_HV;
  if (truthy(hv)) return { value: hv, mark: minMark(vd, "hardness_HV"), hrc: null };
  const m = /^\s*([≥≤<>]?)\s*(\d+(?:\.\d+)?)\s*$/.exec(String(vd?._hardness_HRC ?? ""));
  const value = m ? hrcToHv(Number(m[2])) : null;
  return value === null ? { value: null, mark: "", hrc: null } : { value, mark: `${m[1]}≈`, hrc: m[1] + m[2] };
}
export const HRC_NOTE = "converted from HRC with the ASTM E140 steel table; approximate for other alloys";

// What tells two entries of one maker, machine, post-treatment and layer
// apart: _variant_label, else the vendor key's last bracket when that is not
// the layer ("... @ as-built (60μm) (param set C)" -> "param set C").
export function variantOf(key, vd) {
  if (truthy(vd?._variant_label)) return pyStr(vd, "_variant_label");
  const m = /\(([^()]*)\)\s*$/.exec(String(key));
  return m && !/^(?:[\d.]+\s*μm|layer \?)$/.test(m[1].trim()) ? m[1].trim() : "";
}

// h("div", {class: "x", onclick: fn}, child, "text", [nested, [lists]], ...)
export function h(tag, attrs, ...children) {
  const el = tag.startsWith("svg:")
    ? document.createElementNS("http://www.w3.org/2000/svg", tag.slice(4))
    : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "class") el.setAttribute("class", v);
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k === "tip") el.dataset.tip = v;
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// Open an external page without telling it where the click came from.
export function openExternal(url) {
  if (!isHttpUrl(url)) return false;
  const a = h("a", { href: url.trim(), target: "_blank", rel: "noopener noreferrer" });
  document.body.append(a);
  a.click();
  a.remove();
  return true;
}

export function storageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function storageSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* private mode: not remembered */ }
}

// ---- tooltips: any element with data-tip. Hover on a mouse, long-press on
// touch, styled like the desktop's QToolTip.
let tipEl = null;
let tipTimer = 0;
let tipOwner = null;

function showTip(owner, x, y) {
  if (!tipEl) tipEl = h("div", { class: "tooltip", role: "tooltip" });
  tipEl.textContent = owner.dataset.tip;
  document.body.append(tipEl);
  tipOwner = owner;
  const pad = 8;
  const r = tipEl.getBoundingClientRect();
  let left = x + 14;
  let top = y + 18;
  if (left + r.width > innerWidth - pad) left = Math.max(pad, innerWidth - pad - r.width);
  if (top + r.height > innerHeight - pad) top = Math.max(pad, y - r.height - 10);
  tipEl.style.left = `${left}px`;
  tipEl.style.top = `${top}px`;
}

export function hideTip() {
  clearTimeout(tipTimer);
  tipEl?.remove();
  tipOwner = null;
}

export function installTooltips() {
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse") return;
    const owner = e.target.closest?.("[data-tip]");
    if (owner === tipOwner) return;
    hideTip();
    if (!owner) return;
    const { clientX: x, clientY: y } = e;
    tipTimer = setTimeout(() => showTip(owner, x, y), 450);
  });
  document.addEventListener("pointerdown", (e) => {
    hideTip();
    if (e.pointerType === "mouse") return;
    const owner = e.target.closest?.("[data-tip]");
    if (!owner) return;
    const { clientX: x, clientY: y } = e;
    tipTimer = setTimeout(() => showTip(owner, x, y), 500);
  });
  for (const ev of ["pointerup", "pointercancel"]) {
    document.addEventListener(ev, (e) => { if (e.pointerType !== "mouse") clearTimeout(tipTimer); });
  }
  document.addEventListener("scroll", hideTip, true);
  // A long-press must not also open the browser's context menu.
  document.addEventListener("contextmenu", (e) => {
    if (tipOwner && e.target.closest?.("[data-tip]") === tipOwner) e.preventDefault();
  });
}

// ---- toast: a short confirmation that does not need an OK click.
export function toast(text, ms = 3200) {
  const el = h("div", { class: "toast", role: "status" }, text);
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => { el.classList.remove("show"); setTimeout(() => el.remove(), 300); }, ms);
}

// ---- modal dialog. build(close) returns the body; resolves with close(value).
// closable: Escape closes it; backdrop: so does a click beside it (off for
// dialogs holding typed input, where a stray click would lose it).
export function modal(title, build, { closable = true, wide = false, backdrop = true } = {}) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    let done = false;
    const close = (value) => {
      if (done) return;
      done = true;
      back.remove();
      document.removeEventListener("keydown", onKey, true);
      prevFocus?.focus?.();
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === "Escape" && closable) { e.stopPropagation(); close(undefined); }
    };
    const dlg = h("div", { class: `dialog${wide ? " wide" : ""}`, role: "dialog", "aria-modal": "true",
                           "aria-label": title },
      h("div", { class: "dialog-title" }, title),
      h("div", { class: "dialog-body" }, build(close)));
    const back = h("div", { class: "dialog-back" }, dlg);
    if (closable && backdrop) back.addEventListener("mousedown", (e) => { if (e.target === back) close(undefined); });
    document.addEventListener("keydown", onKey, true);
    document.body.append(back);
    (dlg.querySelector("[autofocus]") || dlg.querySelector("button"))?.focus();
  });
}

// A download in progress: set(bytesSoFar, total), then close().
export function progressDialog(title) {
  let done = null;
  const text = h("div", { class: "progress-text" }, "Downloading…");
  const bar = h("progress", { max: "1", value: "0" });
  modal(title, (close) => { done = close; return [text, bar]; }, { closable: false });
  const mb = (n) => (n / 1048576).toFixed(1);
  return {
    set(got, total) {
      if (total && got >= total) {
        text.textContent = "Decrypting…";
        bar.removeAttribute("value");
        return;
      }
      text.textContent = total ? `Downloading… ${mb(got)} / ${mb(total)} MB` : `Downloading… ${mb(got)} MB`;
      if (total) bar.value = got / total;
    },
    close: () => done?.(undefined),
  };
}

// QMessageBox.information / .warning
export function messageBox(title, text, kind = "info") {
  return modal(title, (close) => [
    h("div", { class: `msg ${kind}` }, h("span", { class: "msg-icon" }, kind === "info" ? "i" : "!"),
      h("div", { class: "msg-text" }, text)),
    h("div", { class: "dialog-buttons" },
      h("button", { class: "btn default", autofocus: true, onclick: () => close(true) }, "OK")),
  ]);
}
