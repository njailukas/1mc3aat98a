// GhostAI Gallery: shows the saved takes (1-4) with download and regenerate, in the Ghost UI style.
// Edit results also get Compare: a before/after slider against the image that was edited.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { injectGhostTheme, h, ghostIcon, ghostPanel, sectionHead, ghostButton, hideWidget, ghostNodeChrome, noDefaultPreview, toggle } from "./ghost_ui.js";

const GAL_W = 1000, GAL_H = 1452, HIST_H = 600;
// the newest results always get this height: it used to take what was left of the panel, and when the panel had been
// sized before the Earlier pages switched on, nothing was left and the results shrank to a thin strip (2026-12-11)
const STAGE_H = 1264;   // HIST_H: the "Earlier" pages (Content Generator only)
const PER_PAGE = 8, HIST_SHUT = 60;   // HIST_SHUT: Earlier folded away (only its heading)                               // Earlier: 4 x 2 cards a page, arrows to turn

const CSS = String.raw`
.gxfgal .strip{display:none; align-items:center; gap:9px; font:600 10.5px/1 var(--gx-mono); letter-spacing:.09em; text-transform:uppercase; color:var(--gx-dim); cursor:pointer}
.gxfgal.has-strip .strip{display:flex}
.gxfgal .strip.on{color:var(--gx-ecto)}
.gxfgal .gx-main{flex:1; min-height:0; display:flex; flex-direction:column; padding:16px 18px 18px}
.gxfgal .stage{position:relative; flex:none; height:${STAGE_H}px; border-radius:12px; border:1px solid var(--gx-line); background:var(--gx-deep); overflow:hidden}
.gxfgal .grid{position:absolute; inset:0; display:grid; gap:8px; padding:8px}
.gxfgal .grid.n1{grid-template-columns:1fr} .gxfgal .grid.n2{grid-template-columns:1fr 1fr; align-content:center}
.gxfgal .grid.n3, .gxfgal .grid.n4{grid-template-columns:1fr 1fr; grid-template-rows:1fr 1fr}
.gxfgal .tile{position:relative; min-height:0; border-radius:9px; overflow:hidden; background:var(--gx-bg); border:1px solid var(--gx-line); cursor:zoom-in;
  transition:border-color .3s var(--gx-ease), box-shadow .35s var(--gx-ease)}
.gxfgal .grid.n2 .tile{aspect-ratio:1/1}
.gxfgal .tile:hover{border-color:var(--gx-line-3); box-shadow:0 0 18px rgba(var(--gx-acc2-rgb),.12)}
.gxfgal .tile img, .gxfgal .big img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain; opacity:0; filter:blur(6px);
  transition:opacity .5s var(--gx-ease), filter .6s var(--gx-ease)}
.gxfgal .tile img.in, .gxfgal .big img.in{opacity:1; filter:none}
.gxfgal .num{position:absolute; top:8px; left:9px; z-index:2; font:600 10.5px/1 var(--gx-sans); letter-spacing:.06em; color:var(--gx-ecto);
  text-shadow:0 0 8px rgba(0,0,0,.85)}
.gxfgal .tbtns{position:absolute; right:8px; bottom:8px; z-index:2; display:flex; gap:6px; opacity:0; transform:translateY(4px); transition:opacity .2s, transform .2s}
.gxfgal .tile:hover .tbtns, .gxfgal .big .tbtns{opacity:1; transform:none}
.gxfgal .dl{height:26px; padding:0 10px; font-size:10px; letter-spacing:.08em; background:rgba(var(--gx-bg-rgb),.7); transition:background .2s, color .2s, box-shadow .3s}
.gxfgal .dl:hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxfgal .dl.sent{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxfgal .big{position:absolute; inset:0; z-index:3; background:var(--gx-bg); opacity:0; pointer-events:none; transition:opacity .25s var(--gx-ease)}
.gxfgal .big.open{opacity:1; pointer-events:auto; cursor:zoom-out}
.gxfgal .big .back{position:absolute; top:8px; right:8px; z-index:2; height:26px; padding:0 10px; font-size:10px; letter-spacing:.08em; background:rgba(var(--gx-bg-rgb),.7)}
.gxfgal .cmp{position:absolute; inset:0; z-index:4; background:var(--gx-bg); opacity:0; pointer-events:none; transition:opacity .25s var(--gx-ease);
  cursor:ew-resize; touch-action:none; --x:50%}
.gxfgal .cmp.open{opacity:1; pointer-events:auto}
.gxfgal .cmp img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain; pointer-events:none; user-select:none; -webkit-user-drag:none}
.gxfgal .cmp .after{clip-path:inset(0 0 0 var(--x))}
.gxfgal .cmp .handle{position:absolute; top:0; bottom:0; left:var(--x); width:0; border-left:1.5px solid var(--gx-ecto);
  filter:drop-shadow(0 0 6px rgba(var(--gx-glow-rgb),.7)); pointer-events:none}
.gxfgal .cmp .knob{position:absolute; top:50%; left:0; transform:translate(-50%,-50%); width:32px; height:32px; border-radius:50%;
  background:rgba(var(--gx-bg-rgb),.8); border:1.5px solid var(--gx-ecto); box-shadow:var(--gx-glow); display:flex; align-items:center; justify-content:center;
  color:var(--gx-ecto); font:600 13px/1 var(--gx-sans); letter-spacing:2px}
.gxfgal .cmp .lab{position:absolute; bottom:10px; z-index:2; padding:5px 8px; border-radius:6px; font:600 9.5px/1 var(--gx-sans); letter-spacing:.14em;
  text-transform:uppercase; color:var(--gx-ecto); background:rgba(var(--gx-bg-rgb),.72); border:1px solid var(--gx-line-2); pointer-events:none}
.gxfgal .cmp .lab.l{left:10px} .gxfgal .cmp .lab.r{right:10px}
.gxfgal .cmp .back{position:absolute; top:8px; right:8px; z-index:2; height:26px; padding:0 10px; font-size:10px; letter-spacing:.08em; background:rgba(var(--gx-bg-rgb),.7)}
.gxfgal .cmp .hint{position:absolute; top:12px; left:12px; z-index:2; font:600 9px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-dim); pointer-events:none}
.gxfgal .wait{position:absolute; inset:0; display:flex; flex-direction:column; gap:10px; align-items:center; justify-content:center;
  font:600 10px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-faint)}
.gxfgal .wait .bar{width:120px; height:2px; border-radius:2px; background:var(--gx-line); overflow:hidden; opacity:0}
.gxfgal .wait .bar i{display:block; width:40%; height:100%; background:var(--gx-ecto); box-shadow:var(--gx-glow); animation:gxfgal-run 1.2s ease-in-out infinite}
.gxfgal.busy .wait .bar{opacity:1}
/* while rendering: the Character Sheet's highlight slide sweeps across the results */
.gxfgal .stage::after{content:""; position:absolute; inset:0; z-index:4; pointer-events:none; opacity:0; transition:opacity .4s var(--gx-ease);
  background:linear-gradient(100deg, transparent 30%, rgba(var(--gx-acc-rgb),.16) 50%, transparent 70%); background-size:250% 100%}
.gxfgal.busy .stage::after{opacity:1; animation:gxfgal-sh 1.3s linear infinite}
@keyframes gxfgal-sh{from{background-position:120% 0}to{background-position:-120% 0}}
@media (prefers-reduced-motion: reduce){.gxfgal.busy .stage::after{animation:none}}
@keyframes gxfgal-run{0%{transform:translateX(-100%)}100%{transform:translateX(260%)}}
.gxfgal .actions{display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:12px}
.gxfgal .actions .gx-btn{height:36px; font-size:10.5px; letter-spacing:.1em}
.gxfgal .regen{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxfgal .regen:hover{background:var(--gx-hi); color:var(--gx-bg)}
.gxfgal .regen:disabled, .gxfgal .dlall:disabled{opacity:.35; cursor:default; box-shadow:none}
/* Earlier: every previous result of this gallery, newest first (Content Generator), 8 cards a page with arrows */
.gxfgal .hist{display:none; margin-top:18px} .gxfgal.has-hist .hist{display:block}
.gxfgal .hist .gx-sec{gap:10px}
.gxfgal .hist .htools{display:flex; align-items:center; gap:6px}
.gxfgal .hist .htools .r{margin-right:6px}
.gxfgal .hist .htools .gx-btn{height:24px; padding:0 10px; font-size:9.5px; letter-spacing:.1em}
.gxfgal .hist .htools .delall:not(:disabled):hover{color:#fff; background:#a8323a; border-color:#a8323a}
.gxfgal .hist .htools .delall.sure{color:#fff; background:#c0392b; border-color:#c0392b}
.gxfgal .hist .htools .delall:disabled{opacity:.35; cursor:default}
.gxfgal.hist-shut .hgrid, .gxfgal.hist-shut .pager{display:none}
.gxfgal .hgrid{display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); grid-template-rows:repeat(2, minmax(0,1fr)); gap:12px 10px; height:${HIST_H - 112}px}
.gxfgal .ht{position:relative; min-height:0; display:flex; flex-direction:column; gap:6px; transition:opacity .3s}
.gxfgal .ht.gone{opacity:0; pointer-events:none}
.gxfgal .ht .ti{position:relative; flex:1; min-height:0; border-radius:9px; overflow:hidden; background:var(--gx-deep); border:1px solid var(--gx-line); cursor:zoom-in;
  transition:border-color .25s var(--gx-ease), box-shadow .3s var(--gx-ease)}
.gxfgal .ht .ti:hover{border-color:var(--gx-line-3); box-shadow:0 0 16px rgba(var(--gx-acc2-rgb),.12)}
.gxfgal .ht.on .ti{border-color:var(--gx-ecto); box-shadow:var(--gx-glow-soft)}
.gxfgal .ht img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain; opacity:0; transition:opacity .4s var(--gx-ease)}
.gxfgal .ht img.in{opacity:1}
.gxfgal .ht .x2{position:absolute; top:6px; left:6px; z-index:1; padding:4px 6px; border-radius:5px; font:700 9.5px/1 var(--gx-sans); letter-spacing:.06em;
  color:var(--gx-bg); background:var(--gx-ecto)}
.gxfgal .ht .hb{display:flex; gap:6px}
.gxfgal .ht .hb .gx-btn{flex:1; height:28px; padding:0 6px; font-size:10px; letter-spacing:.08em}
.gxfgal .ht .hb .get:hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxfgal .ht .hb .del:hover{color:#fff; background:#a8323a; border-color:#a8323a}
.gxfgal .ht .hb .del.sure{color:#fff; background:#c0392b; border-color:#c0392b}
.gxfgal .hempty{grid-column:1/-1; grid-row:1/-1; display:flex; align-items:center; justify-content:center; border:1px dashed var(--gx-line-2); border-radius:10px;
  font:600 10px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-faint)}
.gxfgal .pager{display:flex; align-items:center; justify-content:center; gap:14px; margin-top:14px}
.gxfgal .pager .arr{width:44px; height:34px; padding:0; font:400 22px/1 var(--gx-sans); display:flex; align-items:center; justify-content:center}
.gxfgal .pager .arr:not(:disabled):hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxfgal .pager .arr:disabled{opacity:.3; cursor:default}
.gxfgal .pager .pg{min-width:150px; text-align:center; font:600 10.5px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-dim)}
.gxfgal .pager .pg b{color:var(--gx-text); font-weight:600}
.gxfgal .pager .dots{display:flex; gap:5px; justify-content:center; margin-top:7px}
.gxfgal .pager .dots i{width:5px; height:5px; border-radius:50%; background:var(--gx-line-2); cursor:pointer}
.gxfgal .pager .dots i.on{background:var(--gx-ecto); box-shadow:var(--gx-glow-soft)}
/* the big view, opened from Earlier: arrows step through every earlier result */
.gxfgal .big .nav{position:absolute; top:50%; z-index:2; transform:translateY(-50%); width:40px; height:40px; padding:0; border-radius:50%;
  font:400 22px/1 var(--gx-sans); display:none; align-items:center; justify-content:center; background:rgba(var(--gx-bg-rgb),.72)}
.gxfgal .big.hist-on .nav{display:flex}
.gxfgal .big .nav.l{left:10px} .gxfgal .big .nav.r{right:10px}
.gxfgal .big .nav:not(:disabled):hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxfgal .big .nav:disabled{opacity:.25; cursor:default}
.gxfgal .big .pos{position:absolute; top:14px; left:14px; z-index:2; display:none; font:600 10px/1 var(--gx-sans); letter-spacing:.12em; color:var(--gx-dim);
  text-shadow:0 0 8px rgba(0,0,0,.8)}
.gxfgal .big.hist-on .pos{display:block}
.gxfgal .meta{margin-top:10px; display:flex; justify-content:space-between; font:600 10px/1 var(--gx-sans); letter-spacing:.08em; text-transform:uppercase; color:var(--gx-dim)}
`;

function injectCss() {
  injectGhostTheme();
  if (document.getElementById("gxfgal-css")) return;
  document.head.appendChild(h("style", { id: "gxfgal-css" }, CSS));
}
// a node on the canvas that takes a result for editing (e.g. GhostAI Body Builder)
const editor = () => app.graph?._nodes?.find((n) => n._gxAcceptEdit);
function editButton(getItem) {
  const b = ghostButton("Edit this", async (e) => {
    e.stopPropagation();
    const it = getItem(), ed = editor();
    if (!it || !ed) return;
    b.textContent = "Sending…";
    try { await ed._gxAcceptEdit(it); b.textContent = "In Edit ✓"; b.classList.add("sent"); }
    catch (err) { b.textContent = "Failed"; console.error(err); }
    setTimeout(() => { b.textContent = "Edit this"; b.classList.remove("sent"); }, 1800);
  }, "dl");
  b.title = "Send this take to Edit mode";
  return b;
}
const thumbUrl = (img, w = 320) => api.apiURL(`/ghostai_free/thumb?filename=${encodeURIComponent(img.filename)}&w=${w}&v=${Math.round(img.mtime || 0)}&i=1`);
const viewUrl = (img) => api.apiURL(`/view?filename=${encodeURIComponent(img.filename)}&type=${img.type || "output"}&subfolder=${encodeURIComponent(img.subfolder || "")}`);
// what the panel shows: a JPEG of at most w px (a 16 MP take is ~20 MB as PNG, slow through a cloud proxy); Download
// still gets the full file
const largeUrl = (img, w = 2400) => api.apiURL(`/ghostai_free/thumb?filename=${encodeURIComponent(img.filename)}&type=${img.type || "output"}&subfolder=${encodeURIComponent(img.subfolder || "")}&w=${w}&v=${Math.round(img.mtime || 0)}`);
function download(img) {
  const a = h("a", { href: viewUrl(img), download: img.filename, style: { display: "none" } });
  document.body.append(a); a.click(); a.remove();
}

function setupGallery(node) {
  injectCss();
  ghostNodeChrome(node);
  hideWidget(node.widgets.find((x) => x.name === "filename_prefix"));
  const { root, body } = ghostPanel();
  root.classList.add("gxfgal");
  const badge = h("span", { class: "gx-badge dim" }, "No takes yet");
  // Remove metadata (Content Generator): the takes are saved as plain PNGs, no prompt / workflow inside
  node.properties = node.properties || {};
  const stripW = () => node.widgets?.find((x) => x.name === "remove_metadata");
  hideWidget(stripW());
  const stripBox = h("span", { class: "strip", title: "On: every take is saved as a plain PNG with no metadata (no prompt, no workflow, nothing about how it was made), ready to post" }, "Remove metadata");
  const strip = toggle(false, (v) => {
    node.properties.gx_strip = v;
    const w = stripW(); if (w) w.value = v;
    stripBox.classList.toggle("on", v);
    app.graph?.setDirtyCanvas?.(true, true);
  });
  stripBox.append(strip.el);
  stripBox.addEventListener("click", (e) => { if (e.target === stripBox) strip.el.click(); });
  node._gxSyncStrip = () => {
    const w = stripW();
    const content = (node.widgets?.find((x) => x.name === "filename_prefix")?.value || "").startsWith("ghostai_content");
    if (w && content && node.properties.gx_strip === undefined) node.properties.gx_strip = true;  // content: clean by default
    if (w && node.properties.gx_strip !== undefined) w.value = !!node.properties.gx_strip;
    root.classList.toggle("has-strip", content && !!w);
    strip.set(!!w?.value); stripBox.classList.toggle("on", !!w?.value);
  };
  body.append(h("div", { class: "gx-head" }, ghostIcon(), h("span", { class: "gx-spacer" }), stripBox, badge));

  const grid = h("div", { class: "grid n1" });
  const bigImg = h("img", { alt: "" });
  bigImg.addEventListener("load", () => bigImg.classList.add("in"));
  let bigItem = null;
  const bigDl = ghostButton("Download", (e) => { e.stopPropagation(); if (bigItem) download(bigItem); }, "dl");
  const back = ghostButton("Back to all", (e) => { e.stopPropagation(); closeBig(); }, "back");
  const bigEdit = editButton(() => bigItem);
  const bigCmp = ghostButton("Compare", (e) => { e.stopPropagation(); if (bigItem) openCompare(bigItem); }, "dl");
  const navL = ghostButton("‹", (e) => { e.stopPropagation(); stepBig(-1); }, "nav l"), navR = ghostButton("›", (e) => { e.stopPropagation(); stepBig(1); }, "nav r");
  navL.title = "Newer"; navR.title = "Older";
  const bigPos = h("span", { class: "pos" }, "");
  const big = h("div", { class: "big" }, bigImg, back, bigPos, navL, navR, h("div", { class: "tbtns" }, bigCmp, bigEdit, bigDl));
  big.addEventListener("click", () => closeBig());
  const waitTxt = h("span", {}, "Run to see your results");
  const wait = h("div", { class: "wait" }, waitTxt, h("div", { class: "bar" }, h("i")));
  // ---- before / after compare (edit results only)
  let before = null;
  const cmpBefore = h("img", { alt: "", class: "before", draggable: "false" }), cmpAfter = h("img", { alt: "", class: "after", draggable: "false" });
  const cmpBack = ghostButton("Back", (e) => { e.stopPropagation(); closeCompare(); }, "back");
  const cmp = h("div", { class: "cmp" }, cmpBefore, cmpAfter, h("div", { class: "handle" }, h("div", { class: "knob" }, "‹›")),
    h("span", { class: "lab l" }, "Before"), h("span", { class: "lab r" }, "After"), h("span", { class: "hint" }, "Drag to compare"), cmpBack);
  let dragging = false;
  const slide = (e) => {
    const r = cmp.getBoundingClientRect();
    cmp.style.setProperty("--x", `${Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)).toFixed(2)}%`);
  };
  cmp.addEventListener("pointerdown", (e) => { if (e.target.closest(".back")) return; e.stopPropagation(); dragging = true; cmp.setPointerCapture(e.pointerId); slide(e); });
  cmp.addEventListener("pointermove", (e) => { if (dragging) { e.stopPropagation(); slide(e); } });
  for (const ev of ["pointerup", "pointercancel"]) cmp.addEventListener(ev, (e) => { dragging = false; try { cmp.releasePointerCapture(e.pointerId); } catch {} });
  function openCompare(it) {
    if (!before) return;
    cmpBefore.src = largeUrl(before); cmpAfter.src = largeUrl(it);
    cmp.style.setProperty("--x", "50%"); cmp.classList.add("open");
  }
  function closeCompare() { cmp.classList.remove("open"); }
  const stage = h("div", { class: "stage" }, wait, grid, big, cmp);

  let items = [];
  const regen = ghostButton("Regenerate", () => { if (!regen.disabled) app.queuePrompt(0, 1); }, "regen");
  const dlAll = ghostButton("Download all", () => items.forEach((it, i) => setTimeout(() => download(it), i * 250)), "dlall");
  dlAll.disabled = true;
  const metaL = h("span", {}, ""), metaR = h("span", {}, "");
  // ---- Earlier: the previous results of this gallery's prefix, newest first; click to view, Download, Delete
  const prefix = () => node.widgets?.find((x) => x.name === "filename_prefix")?.value || "";
  const histOn = () => false;   // (free version: no Earlier list)
  const hgrid = h("div", { class: "hgrid" }), hcount = h("span", { class: "r" }, "");
  let hlist = [], page = 0;
  const pages = () => Math.max(1, Math.ceil(hlist.length / PER_PAGE));
  const prev = ghostButton("‹", () => showPage(page - 1), "arr"), next = ghostButton("›", () => showPage(page + 1), "arr");
  prev.title = "Newer results"; next.title = "Older results";
  const pgTxt = h("div", { class: "pg" }), dots = h("div", { class: "dots" });
  const pager = h("div", { class: "pager" }, prev, h("div", {}, pgTxt, dots), next);
  node.properties = node.properties || {};
  const histShut = () => !!node.properties.gx_hist_shut;
  const foldBtn = ghostButton("Hide", (e) => {
    e.stopPropagation();
    node.properties.gx_hist_shut = !histShut(); showFold();
    node.setSize([Math.max(GAL_W, node.size[0]), node.computeSize()[1]]); app.graph?.setDirtyCanvas?.(true, true);
  }, "fold");
  foldBtn.title = "Show or hide your earlier results";
  // Delete all: every earlier result (not the newest takes above), two clicks, the second one says how many
  const delAll = ghostButton("Delete all", async (e) => {
    e.stopPropagation();
    if (!hlist.length) return;
    if (!delAll.classList.contains("sure")) {
      delAll.classList.add("sure"); delAll.textContent = `Delete ${hlist.length}? Click again`;
      clearTimeout(delAll._t); delAll._t = setTimeout(() => { delAll.classList.remove("sure"); delAll.textContent = "Delete all"; }, 3500);
      return;
    }
    clearTimeout(delAll._t); delAll.classList.remove("sure"); delAll.textContent = "Deleting…"; delAll.disabled = true;
    try {
      const r = await api.fetchApi("/ghostai_free/results_delete", { method: "POST", body: JSON.stringify({ prefix: prefix(), filenames: hlist.map((x) => x.filename) }) });
      if (!r.ok) throw new Error(await r.text());
      if (bigFromHist) closeBig();
    } catch (err) { console.error(err); }
    delAll.textContent = "Delete all";
    await loadHistory();
  }, "delall");
  delAll.title = "Delete every earlier result from the output folder (click twice)";
  const hist = h("div", { class: "hist" }, sectionHead("02", "Earlier", h("span", { class: "htools" }, hcount, delAll, foldBtn)), hgrid, pager);
  function showFold() {
    root.classList.toggle("hist-shut", histShut());
    foldBtn.textContent = histShut() ? "Show" : "Hide";
  }
  showFold();
  body.append(h("div", { class: "gx-main" }, sectionHead("01", "Results"), stage,
    h("div", { class: "actions" }, regen, dlAll), h("div", { class: "meta" }, metaL, metaR), hist));
  function histTile(it) {
    const im = h("img", { alt: "", loading: "lazy", draggable: "false" });
    im.addEventListener("load", () => im.classList.add("in"));
    im.src = thumbUrl(it, 400);
    const del = ghostButton("Delete", async (e) => {
      e.stopPropagation();
      if (!del.classList.contains("sure")) {   // two clicks: the first one asks
        del.classList.add("sure"); del.textContent = "Sure?";
        clearTimeout(del._t); del._t = setTimeout(() => { del.classList.remove("sure"); del.textContent = "Delete"; }, 2500);
        return;
      }
      try {
        const r = await api.fetchApi("/ghostai_free/results_delete", { method: "POST", body: JSON.stringify({ prefix: prefix(), filename: it.filename }) });
        if (!r.ok) throw new Error(await r.text());
        if (bigItem?.filename === it.filename) closeBig();
        tile.classList.add("gone");
        setTimeout(() => { hlist = hlist.filter((x) => x !== it); showPage(page); }, 300);
      } catch (err) { del.textContent = "Failed"; console.error(err); }
    }, "del");
    del.title = "Delete this result from the output folder (click twice)";
    const dlBtn = ghostButton("Download", (e) => { e.stopPropagation(); download(it); }, "get");
    const ti = h("div", { class: "ti", title: "Click to view large" }, im, it.upscaled ? h("span", { class: "x2" }, "×2") : null);
    const tile = h("div", { class: "ht", "data-f": it.filename }, ti, h("div", { class: "hb" }, dlBtn, del));
    ti.addEventListener("click", () => openBig(it, true));
    return tile;
  }
  function showPage(p) {
    page = Math.min(pages() - 1, Math.max(0, p));
    const n = hlist.length;
    hcount.textContent = n ? `${n} result${n > 1 ? "s" : ""}` : "";
    delAll.disabled = !n;
    if (!n) hgrid.replaceChildren(h("div", { class: "hempty" }, "Your earlier results show up here"));
    else hgrid.replaceChildren(...hlist.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map(histTile));
    pager.style.visibility = n > PER_PAGE ? "" : "hidden";
    prev.disabled = page === 0; next.disabled = page >= pages() - 1;
    pgTxt.innerHTML = `Page <b>${page + 1}</b> of <b>${pages()}</b>`;
    dots.replaceChildren(...(pages() <= 14 ? Array.from({ length: pages() }, (_, i) => {
      const d = h("i", { class: i === page ? "on" : "", title: `Page ${i + 1}` });
      d.addEventListener("click", () => showPage(i));
      return d;
    }) : []));
    if (bigItem) markOn(bigItem);
  }
  const markOn = (it) => hgrid.querySelectorAll(".ht").forEach((t) => t.classList.toggle("on", t.dataset.f === it?.filename));
  let histBusy = false;
  async function loadHistory() {
    const on = histOn();
    root.classList.toggle("has-hist", on);
    // the node's height always follows the panel (a node sized before the Earlier pages switched on was 600 px short)
    requestAnimationFrame(() => {
      const want = node.computeSize()[1];
      if (Math.abs(node.size[1] - want) > 2) { node.setSize([Math.max(GAL_W, node.size[0]), want]); app.graph?.setDirtyCanvas?.(true, true); }
    });
    if (!on || histBusy) return;
    histBusy = true;
    try {
      const r = await api.fetchApi(`/ghostai_free/results?prefix=${encodeURIComponent(prefix())}`);
      const now = new Set(items.map((x) => x.filename));
      hlist = r.ok ? (await r.json()).filter((x) => !now.has(x.filename)) : [];
      showPage(0);
    } catch (err) { console.error(err); }
    histBusy = false;
  }
  node._gxRefreshHistory = loadHistory;

  let bigFromHist = false;
  function openBig(it, fromHist = false) {
    bigFromHist = fromHist;
    bigEdit.style.display = editor() ? "" : "none"; bigCmp.style.display = before && !fromHist ? "" : "none";
    bigItem = it; bigImg.classList.remove("in"); bigImg.src = largeUrl(it); big.classList.add("open");
    big.classList.toggle("hist-on", fromHist);
    if (fromHist) {
      const i = hlist.indexOf(it);
      bigPos.textContent = `Earlier · ${i + 1} / ${hlist.length}`;
      navL.disabled = i <= 0; navR.disabled = i >= hlist.length - 1;
      if (Math.floor(i / PER_PAGE) !== page) showPage(Math.floor(i / PER_PAGE));
      markOn(it);
    }
  }
  function stepBig(d) {
    if (!bigFromHist) return;
    const i = hlist.indexOf(bigItem) + d;
    if (i >= 0 && i < hlist.length) openBig(hlist[i], true);
  }
  function closeBig() { big.classList.remove("open", "hist-on"); bigItem = null; bigFromHist = false; markOn(null); }

  node._gxShow = (res) => {
    items = res?.images || [];
    before = res?.before || null;
    closeBig(); closeCompare();
    grid.replaceChildren();
    grid.className = `grid n${Math.min(4, Math.max(1, items.length))}`;
    items.forEach((it, i) => {
      const im = h("img", { alt: "" });
      im.addEventListener("load", () => im.classList.add("in"));
      im.src = largeUrl(it, 1200);
      const dl = ghostButton("Download", (e) => { e.stopPropagation(); download(it); }, "dl");
      const ed = editor() ? editButton(() => it) : null;
      const cb = before ? ghostButton("Compare", (e) => { e.stopPropagation(); openCompare(it); }, "dl") : null;
      const tile = h("div", { class: "tile", title: "Click to view large" }, im, h("span", { class: "num" }, String(i + 1).padStart(2, "0")), h("div", { class: "tbtns" }, cb, ed, dl));
      tile.addEventListener("click", () => openBig(it));
      grid.append(tile);
    });
    wait.style.display = items.length ? "none" : "";
    dlAll.disabled = !items.length;
    badge.textContent = items.length ? (items.length === 1 ? "1 take" : `${items.length} takes`) : "No takes yet";
    badge.classList.toggle("dim", !items.length);
    metaL.textContent = items.length ? `Saved${res?.clean ? " without metadata" : ""} · ${items.map((x) => x.filename).join(", ")}` : "";
    metaR.textContent = res?.size ? res.size.replace("x", " × ") : "";
  };
  node._gxBusy = (on) => {
    root.classList.toggle("busy", on);
    regen.disabled = on;
    regen.textContent = on ? "Generating…" : "Regenerate";
    if (on && !items.length) waitTxt.textContent = "Generating…";
    if (!on) waitTxt.textContent = "Run to see your results";
  };
  const galH = () => GAL_H + (histOn() ? (histShut() ? HIST_SHUT : HIST_H) : 0);
  node.addDOMWidget("ghostai_panel", "ghostai_panel", root, { serialize: false, getMinHeight: galH, getMaxHeight: galH });
  node.setSize([Math.max(GAL_W, node.size[0]), node.computeSize()[1]]);
  node._gxShow(null);
}

// show a "generating" state on every gallery while a prompt runs
api.addEventListener("execution_start", (ev) => {
  if (window.__gxQuietRuns?.has(ev?.detail?.prompt_id)) return;   // the Content panel's Enhance job: nothing to show
  // remember what was being edited (if anything) so the finished takes can be compared against it
  const src = app.graph?._nodes?.find((n) => n._gxEditSource)?._gxEditSource?.() || null;
  app.graph?._nodes?.forEach((n) => { if (n._gxShow) n._gxPendingBefore = src; n._gxBusy?.(true); });
});
for (const ev of ["executing", "execution_error", "execution_interrupted"]) {
  api.addEventListener(ev, (e) => {
    // "executing" carries the running node (a plain id in newer ComfyUI, {node} in older); null = the run finished
    const d = e?.detail;
    const done = ev !== "executing" || d == null || (typeof d === "object" && d.node == null);
    if (done) app.graph?._nodes?.forEach((n) => n._gxBusy?.(false));
  });
}

app.registerExtension({
  name: "GhostAI.Gallery.free",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== "GhostAIFreeGallery") return;
    const created = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () { const r = created?.apply(this, arguments); setupGallery(this); noDefaultPreview(this); return r; };
    const executed = nodeType.prototype.onExecuted;
    nodeType.prototype.onExecuted = function (msg) {
      const r = executed?.apply(this, arguments);
      const res = { images: msg?.gx_images || [], size: msg?.gx_size?.[0], clean: !!msg?.gx_clean?.[0], before: this._gxPendingBefore || null };
      this.properties = this.properties || {};
      this.properties.gx_last = res;
      this._gxShow?.(res);
      this._gxRefreshHistory?.();
      return r;
    };
    const configured = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function () {
      const r = configured?.apply(this, arguments);
      setTimeout(() => { this._gxSyncStrip?.(); this._gxShow?.(this.properties?.gx_last); this._gxRefreshHistory?.(); this.setSize([Math.max(GAL_W, this.size[0]), this.computeSize()[1]]); }, 0);
      return r;
    };
  },
});
