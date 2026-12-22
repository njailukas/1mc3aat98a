// GhostAI design system: theme tokens, base styles and small UI building blocks shared by every GhostAI node.
// Import from a node extension:  import { injectGhostTheme, h, ghostIcon, sectionHead, segmented, chip, ghostButton } from "./ghost_ui.js";

const CSS = String.raw`
.gx{
  --gx-w-rgb:255,255,255; --gx-hi:#fff; --gx-bg-img:none;   /* light themes flip these (see THEMES) */
  --gx-bg:#05060a; --gx-deep:#07080c; --gx-panel:#0a0c11; --gx-raise:rgba(var(--gx-w-rgb),.025);
  --gx-bg-rgb:5,6,10; --gx-acc-rgb:220,240,255; --gx-acc2-rgb:170,215,255; --gx-glow-rgb:200,232,255;
  --gx-fig-1:#0d1118; --gx-fig-2:#090b10; --gx-fig-3:#0e131b;
  --gx-line:rgba(var(--gx-acc-rgb),.09); --gx-line-2:rgba(var(--gx-acc-rgb),.17); --gx-line-3:rgba(var(--gx-acc-rgb),.32);
  --gx-text:#e8f0fb; --gx-dim:#8a94a6; --gx-faint:#555e6e;
  --gx-ecto:#eef7ff; --gx-ecto-2:#bfe3ff;
  --gx-glow:0 0 10px rgba(var(--gx-glow-rgb),.38),0 0 28px rgba(var(--gx-acc2-rgb),.14);
  --gx-glow-soft:0 0 8px rgba(var(--gx-glow-rgb),.18);
  --gx-ease:cubic-bezier(.22,.8,.24,1);
  --gx-mono:var(--gx-sans);
  --gx-sans:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI Variable Text","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
  position:relative; box-sizing:border-box; width:100%; height:100%; overflow:hidden;
  color:var(--gx-text); font:12px/1.35 var(--gx-sans); letter-spacing:0; font-feature-settings:'tnum' 1,'ss01' 1;
  background:var(--gx-bg); background-image:var(--gx-bg-img); border:1px solid var(--gx-line-2); border-radius:14px;
  box-shadow:inset 0 0 0 1px rgba(var(--gx-w-rgb),.02), inset 0 0 60px rgba(var(--gx-acc2-rgb),.05), 0 0 24px rgba(var(--gx-acc2-rgb),.06);
  user-select:none; -webkit-font-smoothing:antialiased;
}
.gx *,.gx *::before,.gx *::after{box-sizing:border-box}
/* drifting spectral fog + grain */
.gx-fog{position:absolute; inset:-30%; pointer-events:none; z-index:0; opacity:.9;
  background:
    radial-gradient(38% 30% at 18% 22%, rgba(var(--gx-acc2-rgb),.075), transparent 70%),
    radial-gradient(30% 26% at 82% 18%, rgba(var(--gx-acc-rgb),.05), transparent 70%),
    radial-gradient(42% 34% at 70% 86%, rgba(var(--gx-acc2-rgb),.06), transparent 70%),
    radial-gradient(34% 30% at 26% 80%, rgba(var(--gx-acc-rgb),.04), transparent 70%);
  animation:gx-drift 38s ease-in-out infinite alternate; filter:blur(6px)}
.gx-grain{position:absolute; inset:0; pointer-events:none; z-index:0; opacity:.07; mix-blend-mode:screen;
  background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .55 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")}
@keyframes gx-drift{0%{transform:translate3d(-2%,-1%,0) scale(1)}50%{transform:translate3d(2%,1.5%,0) scale(1.05)}100%{transform:translate3d(-1%,2%,0) scale(1.02)}}
/* glowing corner brackets */
.gx-corner{position:absolute; width:14px; height:14px; z-index:3; pointer-events:none; border-color:var(--gx-line-3); border-style:solid; filter:drop-shadow(0 0 4px rgba(var(--gx-glow-rgb),.5)); animation:gx-breathe 5.5s ease-in-out infinite}
.gx-corner.tl{top:7px;left:7px;border-width:1px 0 0 1px;border-top-left-radius:6px}
.gx-corner.tr{top:7px;right:7px;border-width:1px 1px 0 0;border-top-right-radius:6px}
.gx-corner.bl{bottom:7px;left:7px;border-width:0 0 1px 1px;border-bottom-left-radius:6px}
.gx-corner.br{bottom:7px;right:7px;border-width:0 1px 1px 0;border-bottom-right-radius:6px}
@keyframes gx-breathe{0%,100%{opacity:.55}50%{opacity:1}}
.gx-body{position:relative; z-index:1; height:100%; display:flex; flex-direction:column}

/* header */
.gx-head{display:flex; align-items:center; gap:12px; padding:14px 18px 12px; border-bottom:1px solid var(--gx-line)}
.gx-mark{width:30px; height:30px; color:var(--gx-ecto); filter:drop-shadow(0 0 6px rgba(var(--gx-glow-rgb),.55)); animation:gx-float 4.8s ease-in-out infinite}
@keyframes gx-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
.gx-brand{display:flex; flex-direction:column; gap:2px}
.gx-brand b{font:600 13px/1 var(--gx-mono); letter-spacing:.16em; color:var(--gx-ecto); text-shadow:0 0 10px rgba(var(--gx-glow-rgb),.35)}
.gx-brand span{font:500 10.5px/1 var(--gx-mono); letter-spacing:.12em; color:var(--gx-dim); text-transform:uppercase}
.gx-head .gx-spacer{flex:1}
.gx-badge{font:600 10.5px/1 var(--gx-mono); letter-spacing:.09em; text-transform:uppercase; color:var(--gx-ecto);
  padding:6px 9px; border:1px solid var(--gx-line-2); border-radius:7px; background:rgba(var(--gx-w-rgb),.03); box-shadow:var(--gx-glow-soft)}
.gx-badge.dim{color:var(--gx-dim); box-shadow:none}

/* section header */
.gx-sec{display:flex; align-items:center; gap:10px; margin:0 0 9px}
.gx-sec .n{font:600 10.5px/1 var(--gx-mono); color:var(--gx-ecto-2); letter-spacing:.06em; opacity:.85}
.gx-sec .t{font:600 10.5px/1 var(--gx-mono); color:var(--gx-dim); letter-spacing:.12em; text-transform:uppercase; white-space:nowrap}
.gx-sec .rule{flex:1; height:1px; background:linear-gradient(90deg,var(--gx-line-2),transparent)}
.gx-sec .r{font:500 10.5px/1 var(--gx-mono); color:var(--gx-faint); letter-spacing:.07em; text-transform:uppercase}

/* segmented control with sliding thumb */
.gx-seg{position:relative; display:grid; grid-auto-flow:column; grid-auto-columns:1fr; padding:3px; border-radius:10px;
  background:rgba(var(--gx-w-rgb),.025); border:1px solid var(--gx-line)}
.gx-seg .thumb{position:absolute; top:3px; bottom:3px; left:3px; border-radius:8px; background:var(--gx-ecto);
  box-shadow:var(--gx-glow); transition:transform .38s var(--gx-ease), width .38s var(--gx-ease)}
.gx-seg button{position:relative; z-index:1; appearance:none; border:0; background:transparent; cursor:pointer; height:30px;
  font:600 10.5px/1 var(--gx-mono); letter-spacing:.08em; text-transform:uppercase; color:var(--gx-dim); transition:color .3s var(--gx-ease)}
.gx-seg button:hover{color:var(--gx-text)}
.gx-seg button.on{color:var(--gx-bg)}

/* trait chip */
.gx-chip{position:relative; overflow:hidden; appearance:none; cursor:pointer; border-radius:999px; height:22px; padding:0 9px;
  font:600 10px/1 var(--gx-mono); letter-spacing:.07em; text-transform:uppercase; color:var(--gx-dim);
  background:transparent; border:1px solid var(--gx-line-2);
  transition:color .22s var(--gx-ease), background .22s var(--gx-ease), border-color .22s var(--gx-ease), box-shadow .3s var(--gx-ease), transform .12s var(--gx-ease)}
.gx-chip::before{content:""; display:inline-block; width:5px; height:5px; margin-right:6px; border-radius:50%; vertical-align:1px;
  background:currentColor; opacity:.35; transition:opacity .2s, box-shadow .3s}
.gx-chip:hover:not(:disabled){color:var(--gx-text); border-color:var(--gx-line-3)}
.gx-chip:active:not(:disabled){transform:scale(.94)}
.gx-chip.on{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gx-chip.on::before{opacity:1; box-shadow:0 0 6px rgba(var(--gx-bg-rgb),.4)}
.gx-chip:disabled{opacity:.28; cursor:default}
.gx-chip .ripple{position:absolute; border-radius:50%; pointer-events:none; background:rgba(var(--gx-w-rgb),.55); transform:scale(0); animation:gx-ripple .55s var(--gx-ease) forwards}
@keyframes gx-ripple{to{transform:scale(3.2); opacity:0}}

/* buttons */
.gx-btn{appearance:none; cursor:pointer; height:32px; padding:0 14px; border-radius:9px; border:1px solid var(--gx-line-2);
  background:rgba(var(--gx-w-rgb),.03); color:var(--gx-text); font:600 10px/1 var(--gx-mono); letter-spacing:.11em; text-transform:uppercase;
  transition:border-color .25s var(--gx-ease), box-shadow .3s var(--gx-ease), background .25s var(--gx-ease), transform .12s var(--gx-ease)}
.gx-btn:hover{border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft); background:rgba(var(--gx-w-rgb),.05)}
.gx-btn:active{transform:scale(.97)}
.gx-btn.ghost{background:transparent; border-color:transparent; color:var(--gx-dim); height:22px; padding:0 6px; font-size:10px}
.gx-btn.ghost:hover{color:var(--gx-ecto); box-shadow:none; background:transparent}
.gx-btn.small{height:24px; padding:0 11px; font-size:10px; letter-spacing:.1em; color:var(--gx-text); border-color:var(--gx-line-3); background:rgba(var(--gx-w-rgb),.05)}
.gx-btn.small:hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}

/* text fields */
.gx-field{width:100%; background:rgba(var(--gx-w-rgb),.02); border:1px solid var(--gx-line); border-radius:9px; color:var(--gx-text);
  font:500 11px/1.45 var(--gx-sans); padding:8px 10px; outline:none; resize:none; transition:border-color .25s, box-shadow .3s}
.gx-field::placeholder{color:var(--gx-faint)}
.gx-field:focus{border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gx-line{width:100%; background:transparent; border:0; border-bottom:1px solid var(--gx-line); color:var(--gx-text);
  font:500 10.5px/1 var(--gx-sans); padding:6px 2px; outline:none; transition:border-color .25s}
.gx-line::placeholder{color:var(--gx-faint)}
.gx-line:focus{border-color:var(--gx-line-3)}
.gx-line:disabled{opacity:.3}

/* on/off switch */
.gx-switch{position:relative; flex:none; appearance:none; padding:0; width:34px; height:20px; border-radius:999px; cursor:pointer;
  border:1px solid var(--gx-line-2); background:rgba(var(--gx-w-rgb),.04); transition:background .25s var(--gx-ease), border-color .25s, box-shadow .3s}
.gx-switch::after{content:""; position:absolute; top:2px; left:2px; width:14px; height:14px; border-radius:50%; background:var(--gx-dim);
  transition:transform .32s var(--gx-ease), background .25s}
.gx-switch:hover{border-color:var(--gx-line-3)}
.gx-switch.on{background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gx-switch.on::after{transform:translateX(14px); background:var(--gx-bg)}
.gx-seg.off{opacity:.3; pointer-events:none}

/* tokens that materialize */
.gx-token{display:inline-flex; align-items:center; gap:6px; height:22px; padding:0 9px; border-radius:7px;
  border:1px solid var(--gx-line-2); background:rgba(var(--gx-w-rgb),.03); font:600 10px/1 var(--gx-mono); letter-spacing:.07em; color:var(--gx-dim); text-transform:uppercase}
.gx-token b{color:var(--gx-ecto); font-weight:600; text-shadow:0 0 8px rgba(var(--gx-glow-rgb),.35)}
.gx-token.live{border-color:var(--gx-line-3)}
.gx-token.flash{animation:gx-materialize .5s var(--gx-ease)}
@keyframes gx-materialize{0%{opacity:0; filter:blur(4px); transform:translateY(4px)}100%{opacity:1; filter:blur(0); transform:none}}
`;

// ---- moving around the canvas over GhostAI panels: drag an empty spot of a panel (or hold Space and drag anywhere)
// to pan, scroll to zoom like on the bare canvas. Controls (buttons, tiles, sliders, fields) keep working.
const HOT_CURSORS = new Set(["pointer", "text", "grab", "grabbing", "move", "crosshair", "ew-resize", "ns-resize",
  "col-resize", "row-resize", "copy", "cell", "zoom-in", "zoom-out"]);
const FIELDS = "input,textarea,select,button,a,label,[contenteditable],[draggable=true]";

function lgCanvas() {
  const c = window.app?.canvas || window.comfyAPI?.app?.app?.canvas;
  return c?.ds ? c : null;
}

function isControl(el, panel) {
  for (let e = el; e && e !== panel; e = e.parentElement) {
    if (e.matches?.(FIELDS)) return true;
    if (HOT_CURSORS.has(getComputedStyle(e).cursor)) return true;
  }
  return false;
}

function canScroll(el, panel, dy, dx) {
  for (let e = el; e && e !== panel; e = e.parentElement) {
    const s = getComputedStyle(e);
    if (dy && /(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1) {
      if ((dy < 0 && e.scrollTop > 0) || (dy > 0 && e.scrollTop + e.clientHeight < e.scrollHeight - 1)) return true;
    }
    if (dx && /(auto|scroll)/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1) {
      if ((dx < 0 && e.scrollLeft > 0) || (dx > 0 && e.scrollLeft + e.clientWidth < e.scrollWidth - 1)) return true;
    }
  }
  return false;
}

let panInstalled = false;
function installPanning() {
  if (panInstalled) return;
  panInstalled = true;
  let space = false, pan = null, swallowClick = false;
  const typing = () => document.activeElement?.matches?.("input,textarea,[contenteditable]");
  window.addEventListener("keydown", (e) => { if (e.code === "Space" && !typing()) space = true; }, true);
  window.addEventListener("keyup", (e) => { if (e.code === "Space") space = false; }, true);
  window.addEventListener("blur", () => { space = false; });

  document.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    const c = lgCanvas();
    if (!c) return;
    if (e.target === c.canvas && e.button === 0 && !space && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // the title bar of a pinned node: pan instead of doing nothing (pinned nodes can't be dragged)
      const r = c.canvas.getBoundingClientRect();
      const x = (e.clientX - r.left) / c.ds.scale - c.ds.offset[0];   // screen -> graph (CSS pixels)
      const y = (e.clientY - r.top) / c.ds.scale - c.ds.offset[1];
      const th = window.LiteGraph?.NODE_TITLE_HEIGHT || 30;
      const n = c.graph?.getNodeOnPos?.(x, y);
      if (!n?.flags?.pinned) return;
      if (y < n.pos[1]) {
        if (x <= n.pos[0] + th) return;                       // collapse dot
      } else if (n.flags.collapsed || n.getWidgetOnPos?.(x, y, true) || n.getSlotInPosition?.(x, y)) {
        return;                                               // a widget or a connection dot: leave it to ComfyUI
      }
    } else {
      const panel = e.target.closest?.(".gx");
      if (!panel) return;
      if (!(space || e.button === 1) && isControl(e.target, panel)) return;
    }
    pan = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId, c };
    e.preventDefault();
    e.stopPropagation();
  }, true);
  document.addEventListener("pointermove", (e) => {
    if (!pan || e.pointerId !== pan.id) return;
    const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < 3) return;
    pan.moved = true;
    const ds = pan.c.ds;
    ds.offset[0] += dx / ds.scale;
    ds.offset[1] += dy / ds.scale;
    pan.x = e.clientX; pan.y = e.clientY;
    pan.c.setDirty(true, true);
    document.body.style.cursor = "grabbing";
    e.preventDefault();
  }, true);
  const end = (e) => {
    if (!pan || e.pointerId !== pan.id) return;
    swallowClick = pan.moved;
    pan = null;
    document.body.style.cursor = "";
  };
  document.addEventListener("pointerup", end, true);
  document.addEventListener("pointercancel", end, true);
  document.addEventListener("click", (e) => {
    if (swallowClick) { swallowClick = false; e.stopPropagation(); e.preventDefault(); }
  }, true);

  // scroll over a panel = the canvas's own scroll (zoom or pan, as set in ComfyUI), unless a list in it can scroll
  document.addEventListener("wheel", (e) => {
    const panel = e.target.closest?.(".gx");
    const c = lgCanvas();
    if (!panel || !c || e.__gxFwd) return;
    if (!e.ctrlKey && canScroll(e.target, panel, e.deltaY, e.deltaX)) return;
    e.preventDefault();
    e.stopPropagation();
    const ev = new WheelEvent("wheel", { deltaX: e.deltaX, deltaY: e.deltaY, deltaZ: e.deltaZ, deltaMode: e.deltaMode,
      clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY, ctrlKey: e.ctrlKey,
      metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey, bubbles: true, cancelable: true });
    ev.__gxFwd = true;
    c.canvas.dispatchEvent(ev);
  }, { capture: true, passive: false });
}

installPanning();   // ComfyUI loads this file on every page, so panning works in any workflow, GhostAI nodes or not

export function injectGhostTheme() {
  if (document.getElementById("gx-theme")) return;
  const s = document.createElement("style");
  s.id = "gx-theme";
  s.textContent = CSS;
  document.head.appendChild(s);
}

/** Tiny hyperscript: h("div", {class: "a", onclick: f}, child, "text") */
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

const GHOST_PATH = "M4.5 10.1C4.5 5.8 7.6 2.5 12 2.5s7.5 3.3 7.5 7.6v10.4q-1.25 1.6-2.5 0t-2.5 0-2.5 0-2.5 0-2.5 0-2.5 0Z";
export function ghostIcon(cls = "gx-mark") {
  const el = h("span", { class: cls });
  el.innerHTML = `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="${GHOST_PATH}" fill="currentColor"/>`
    + `<ellipse cx="9.4" cy="10.4" rx="1.25" ry="1.55" style="fill:var(--gx-bg)"/><ellipse cx="14.6" cy="10.4" rx="1.25" ry="1.55" style="fill:var(--gx-bg)"/></svg>`;
  return el;
}

/** Root panel with fog, grain and corner brackets. Returns {root, body}. */
export function ghostPanel() {
  injectGhostTheme();
  const body = h("div", { class: "gx-body" });
  const root = h("div", { class: "gx" }, h("div", { class: "gx-fog" }), h("div", { class: "gx-grain" }),
    ...["tl", "tr", "bl", "br"].map((c) => h("i", { class: `gx-corner ${c}` })), body);
  for (const ev of ["keydown", "keyup", "keypress"]) root.addEventListener(ev, (e) => {
    if (e.target.matches("input,textarea")) e.stopPropagation();
  });
  return { root, body };
}

export function sectionHead(num, title, right = null) {
  return h("div", { class: "gx-sec" }, h("span", { class: "n" }, num), h("span", { class: "t" }, title),
    h("span", { class: "rule" }), right == null ? null : (right instanceof Node ? right : h("span", { class: "r" }, right)));
}

/** Segmented control: options [{value,label}] -> {el, set(value)} */
export function segmented(options, value, onChange) {
  const thumb = h("span", { class: "thumb" });
  const btns = options.map((o, i) => h("button", { type: "button", onclick: () => { set(o.value); onChange?.(o.value); } }, o.label));
  const el = h("div", { class: "gx-seg" }, thumb, ...btns);
  function set(v) {
    const i = Math.max(0, options.findIndex((o) => o.value === v));
    thumb.style.width = `calc((100% - 6px) / ${options.length})`;
    thumb.style.transform = `translateX(${i * 100}%)`;
    btns.forEach((b, j) => b.classList.toggle("on", j === i));
  }
  set(value);
  return { el, set };
}

/** Toggle chip -> {el, set(on, enabled)} */
export function chip(label, title, onToggle) {
  const el = h("button", { type: "button", class: "gx-chip", title }, label);
  el.addEventListener("click", (e) => {
    if (el.disabled) return;
    const r = el.getBoundingClientRect(), d = Math.max(r.width, r.height);
    const rip = h("span", { class: "ripple", style: { width: `${d}px`, height: `${d}px`, left: `${e.clientX - r.left - d / 2}px`, top: `${e.clientY - r.top - d / 2}px` } });
    el.append(rip);
    setTimeout(() => rip.remove(), 600);
    onToggle?.();
  });
  return { el, set(on, enabled = true) { el.classList.toggle("on", !!on && enabled); el.disabled = !enabled; } };
}

/** On/off switch -> {el, set(on)} */
export function toggle(on, onChange) {
  const el = h("button", { type: "button", class: "gx-switch", "aria-pressed": "false" });
  const set = (v) => { el.classList.toggle("on", !!v); el.setAttribute("aria-pressed", v ? "true" : "false"); };
  el.addEventListener("click", () => { const v = !el.classList.contains("on"); set(v); onChange?.(v); });
  set(on);
  return { el, set };
}

export function ghostButton(label, onClick, variant = "") {
  return h("button", { type: "button", class: `gx-btn ${variant}`.trim(), onclick: onClick }, label);
}

/**
 * Popup menus close on a click anywhere outside them (also outside the node: canvas, other nodes) or on Escape.
 * Returns arm(): call it right after opening. It listens on the whole page while the menu is open and stops
 * listening by itself once the menu is closed (by this or any other way).
 */
export function dismissable(isOpen, inside, close) {
  let on = false;
  const off = () => {
    if (!on) return;
    on = false;
    document.removeEventListener("pointerdown", down, true);
    document.removeEventListener("keydown", key, true);
  };
  const down = (e) => {
    if (!isOpen()) return off();
    if (inside().some((el) => el && el.contains(e.target))) return;
    close(); off();
  };
  const key = (e) => {
    if (!isOpen()) return off();
    if (e.key === "Escape") { close(); off(); }
  };
  return () => {
    if (on) return;
    on = true;
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
  };
}

/** Hide a LiteGraph widget but keep it serialized. */
// The character's name from the face file's name, or "" when it has none: "Mia Front 5.png", "Mia Body Front.png",
// "ghostai_edit_Mia Front (1).png", "Mia_00001_.png", "Mia_real_00001_.png", "Leo.png" -> the name; camera / generated
// names (IMG_2041, ComfyUI_00001_, ghostai_headshot_00001_, hashes) -> "". Shared by the Body Builder and the
// Character Sheet. Must match name_from_file (and GENERIC) in ghostai_body.py.
const GENERIC = new Set(["comfyui", "img", "image", "photo", "picture", "pic", "screenshot", "untitled", "download", "dsc", "dscn",
  "pxl", "mvimg", "gopr", "face", "body", "front", "headshot", "portrait", "selfie", "character", "new character", "ghostai"]);
export const DEFAULT_NAME = "Character"; // no name in the file: saved as "Character Body Front.png"
export function nameFromFile(fn) {
  if (!fn || fn === "none") return "";
  let b = String(fn).replace(/\\/g, "/").split("/").pop().replace(/\.[^.]*$/, "").trim();
  while (/^ghostai_edit_/i.test(b)) b = b.slice(13);
  b = b.replace(/\s*\(\d+\)$/, "").trim();
  const counted = /_\d{5}_?$/.test(b);
  b = b.replace(/_\d{5}_?$/, "").replace(/_real$/i, "").replace(/\s+\d+$/, "").trim();
  const m = b.match(/^(.*?)\s+(?:body\s+)?front$/i);
  let ok;
  if (m) { b = m[1].trim(); ok = /\p{L}/u.test(b); }
  else if (counted) ok = /^[\p{L}\p{N}]+(?:[ \-][\p{L}\p{N}]+)*$/u.test(b) && /\p{L}/u.test(b);
  else ok = /^\p{L}+(?:[ .'\-]\p{L}+)*$/u.test(b);
  if (!ok || GENERIC.has(b.toLowerCase())) return "";
  return b.replace(/[\\/:*?"<>|\x00-\x1f]+/g, "").trim().replace(/\s+/g, " ").slice(0, 80);
}
// GhostAI panels show their own images. Their files also go to ComfyUI's Assets panel (the node's "images" output),
// which would make ComfyUI draw its default preview under the panel: this switches that preview off for one node.
export function noDefaultPreview(node) {
  node.hideOutputImages = true;
  node.onDrawBackground = function () {
    const i = this.widgets?.findIndex((w) => w.name === "$$canvas-image-preview") ?? -1;
    if (i > -1) { this.widgets[i].onRemove?.(); this.widgets.splice(i, 1); }
    if (this.imgs) this.imgs = undefined;
  };
}

export function hideWidget(w) {
  if (!w) return;
  w.hidden = true;
  w.computeSize = () => [0, -4];
  w.options = { ...(w.options || {}), hidden: true };
}

// ---------------------------------------------------------------------------------------------------------------
// Themes: every GhostAI panel reads CSS variables; a theme overrides them, and recolours the workflow's nodes and
// boxed groups by role. The GhostAI Workflow node picks the theme and saves it with the workflow.
export const THEMES = {
  ghost: { label: "Ghost", vars: { bg: "#05060a", deep: "#07080c", panel: "#0a0c11", "bg-rgb": "5,6,10", "acc-rgb": "220,240,255",
      "acc2-rgb": "170,215,255", "glow-rgb": "200,232,255", text: "#e8f0fb", dim: "#8a94a6", faint: "#555e6e", ecto: "#eef7ff",
      "ecto-2": "#bfe3ff", "fig-1": "#0d1118", "fig-2": "#090b10", "fig-3": "#0e131b" },
    groups: { frame: "#1b212c", setup: "#2a3342", io: "#323c4e", engine: "#222a37" },
    nodes: { io: ["#1d2431", "#0c0f16"], engine: ["#151a23", "#080a0f"], panel: ["#0b0d12", "#05060a"] } },
  sunburst: { label: "Dune", vars: { bg: "#0b0805", deep: "#0e0a06", panel: "#120d08", "bg-rgb": "11,8,5", "acc-rgb": "255,232,190",
      "acc2-rgb": "255,184,86", "glow-rgb": "255,214,140", text: "#fbf1e2", dim: "#a89a86", faint: "#6b5f50", ecto: "#fff1d6",
      "ecto-2": "#ffd27a", "fig-1": "#19130b", "fig-2": "#0f0b06", "fig-3": "#1b140c" },
    groups: { frame: "#2a2114", setup: "#3a2c18", io: "#4a3819", engine: "#2f2413" },
    nodes: { io: ["#2a1f12", "#120c06"], engine: ["#1f170d", "#0d0905"], panel: ["#120d07", "#0b0805"] } },
  // Amethyst (key "pastel", so saved choices keep working): a dark purple theme with lavender text and pastel-pink
  // accents over a faint violet gradient. Replaced the light Pastel on 2026-12-04 (its text was hard to read).
  pastel: { label: "Amethyst", vars: { bg: "#130b1d", deep: "#100818", panel: "#181024", "bg-rgb": "19,11,29",
      "bg-img": "linear-gradient(135deg, rgba(150,110,255,.10) 0%, rgba(19,11,29,0) 50%, rgba(255,140,200,.08) 100%)",
      "acc-rgb": "236,222,255", "acc2-rgb": "255,160,212", "glow-rgb": "200,170,255", text: "#f5eeff", dim: "#b6a6cc",
      faint: "#7c6d92", ecto: "#efe2ff", "ecto-2": "#ffb3dc", "fig-1": "#1e1430", "fig-2": "#130b1d", "fig-3": "#221836" },
    groups: { frame: "#2c1f3f", setup: "#3b2954", io: "#4a3263", engine: "#322446" },
    nodes: { io: ["#30223f", "#150d21"], engine: ["#251a34", "#100818"], panel: ["#1b1228", "#130b1d"] } },
  ocean: { label: "Ocean", vars: { bg: "#03080b", deep: "#050c10", panel: "#071016", "bg-rgb": "3,8,11", "acc-rgb": "200,246,255",
      "acc2-rgb": "70,200,230", "glow-rgb": "140,228,250", text: "#e3f7fb", dim: "#7e9ea8", faint: "#4b636b", ecto: "#d6faff",
      "ecto-2": "#6fe0f5", "fig-1": "#0a171d", "fig-2": "#060d11", "fig-3": "#0c1a21" },
    groups: { frame: "#13232b", setup: "#1a323d", io: "#20404d", engine: "#162a33" },
    nodes: { io: ["#142a33", "#071217"], engine: ["#0e1e25", "#050c10"], panel: ["#08131a", "#03080b"] } },
  moss: { label: "Moss", vars: { bg: "#050905", deep: "#070c07", panel: "#0a110a", "bg-rgb": "5,9,5", "acc-rgb": "220,250,206",
      "acc2-rgb": "130,210,110", "glow-rgb": "180,240,160", text: "#eaf7e4", dim: "#8ea688", faint: "#56684f", ecto: "#e6fcda",
      "ecto-2": "#a8e890", "fig-1": "#0f180e", "fig-2": "#080d07", "fig-3": "#111b10" },
    groups: { frame: "#1a2619", setup: "#233522", io: "#2c442a", engine: "#1e2d1d" },
    nodes: { io: ["#1c2b1b", "#0b120a"], engine: ["#142013", "#070c07"], panel: ["#0c140b", "#050905"] } },
};
export const THEME_KEYS = Object.keys(THEMES);
let currentTheme = "ghost";
export const getTheme = () => currentTheme;

// role lookup: any theme's colour -> its role, so a workflow can move between themes in any order
const GROUP_ROLE = {}, NODE_ROLE = {};
// earlier Pastel colours (the first dark one, then the light one of 2026-12-04), so workflows saved in them still map
const LEGACY = [{ groups: { frame: "#241d2c", setup: "#33283d", io: "#3f3149", engine: "#2a2232" },
  nodes: { io: ["#261e2e", "#100c14"], engine: ["#1c1622", "#0b080e"], panel: ["#110d15", "#09070c"] } },
  { groups: { frame: "#b9c4ea", setup: "#c9b9e6", io: "#e8b9d4", engine: "#bccde8" },
  nodes: { io: ["#8d97d8", "#eef1fd"], engine: ["#a79bd6", "#f2effc"], panel: ["#7f8bd6", "#f3f6ff"] } }];
for (const t of [...Object.values(THEMES), ...LEGACY]) {
  for (const [role, c] of Object.entries(t.groups)) GROUP_ROLE[c.toLowerCase()] = role;
  for (const [role, [c, bg]] of Object.entries(t.nodes)) NODE_ROLE[`${c}|${bg}`.toLowerCase()] = role;
}

/** Set the panels' colours (CSS variables on every .gx panel). */
export function applyThemeCss(key) {
  const t = THEMES[key] || THEMES.ghost;
  currentTheme = THEMES[key] ? key : "ghost";
  injectGhostTheme();
  let el = document.getElementById("gx-theme-live");
  if (!el) { el = document.createElement("style"); el.id = "gx-theme-live"; document.head.appendChild(el); }
  el.textContent = `.gx.gx{${Object.entries(t.vars).map(([k, v]) => `--gx-${k}:${v}`).join(";")}}`;
}

/** Recolour the workflow's boxed groups and GhostAI-coloured nodes to the theme (by role). */
export function recolourGraph(graph, key) {
  const t = THEMES[key] || THEMES.ghost;
  if (!graph) return;
  for (const g of graph.groups || graph._groups || []) {
    const role = GROUP_ROLE[(g.color || "").toLowerCase()];
    if (role) g.color = t.groups[role];
  }
  for (const n of graph.nodes || graph._nodes || []) {
    const role = NODE_ROLE[`${n.color || ""}|${n.bgcolor || ""}`.toLowerCase()];
    if (role) { n.color = t.nodes[role][0]; n.bgcolor = t.nodes[role][1]; }
  }
  graph.setDirtyCanvas?.(true, true);
}

/** Dark node chrome so the canvas around the DOM panel matches (in the current theme). */
export function ghostNodeChrome(node) {
  const [c, bg] = (THEMES[currentTheme] || THEMES.ghost).nodes.panel;
  node.color = c;
  node.bgcolor = bg;
}
