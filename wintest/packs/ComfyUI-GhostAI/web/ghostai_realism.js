// GhostAI Realism Upscaler panel: the photo (upload, drop or one of your Content results), the realism passes
// (Overall, Skin, Eyes, Hands, Camera grain: Off / Subtle / Natural / Strong), the size (1x = detail passes only) and
// the Upscale button. Also the GhostAI Result panel (before/after slider) that shows what it made.
// Real values live in hidden widgets (image, scale, overall, skin, eyes, hands, grain, take: a new one per Upscale);
// see ghostai_realism.py.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { queueOnly } from "./ghostai_gallery.js";
import { injectGhostTheme, h, ghostIcon, ghostPanel, sectionHead, segmented, hideWidget, ghostNodeChrome, dismissable, noDefaultPreview } from "./ghost_ui.js";

const PANEL_W = 1000, PANEL_H = 700;
const LEVELS = [{ value: "off", label: "Off" }, { value: "subtle", label: "Subtle" }, { value: "natural", label: "Natural" }, { value: "strong", label: "Strong" }];
const PASSES = [
  { key: "overall", name: "Overall", desc: "The whole photo: hair strands, fabric, skin on the body, the background" },
  { key: "skin", name: "Skin", desc: "The face: fine natural skin texture, brows, a real glow, no airbrushing" },
  { key: "eyes", name: "Eyes", desc: "Iris detail, single lashes, natural catchlights, eye colour kept" },
  { key: "hands", name: "Hands", desc: "Real skin, knuckles, nails and crisp fingers; the hand's pose kept" },
  { key: "grain", name: "Camera grain", desc: "A fine sensor grain so the bigger photo doesn't look too clean" },
];
const SCALES = [{ value: "1x", label: "1× · detail" }, { value: "1.5x", label: "1.5×" }, { value: "2x", label: "2×" }];
const MAX_LONG = 6144;   // as in ghostai_realism.py

const ICONS = {
  up: '<path d="M12 20V9M7 13.5l5-5 5 5M5 4h14"/>', play: '<path d="M8 5.5v13l10-6.5z"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  chev: '<path d="M6 9l6 6 6-6"/>', grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
};
const icon = (k, cls = "ico") => {
  const el = document.createElement("span");
  el.className = cls;
  el.innerHTML = `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
  return el;
};

const CSS = String.raw`
.gxrz .ico{display:inline-block; flex:none; width:13px; height:13px; opacity:.85}
.gxrz .gx-main{flex:1; min-height:0; display:grid; grid-template-columns:330px 1fr; gap:28px; padding:18px 20px 20px}
.gxrz .col{display:flex; flex-direction:column; gap:12px; min-height:0}
.gxrz .drop{position:relative; flex:1; min-height:300px; border-radius:12px; overflow:hidden; cursor:pointer; background:var(--gx-deep);
  border:1px dashed var(--gx-ecto); box-shadow:0 0 22px rgba(var(--gx-acc2-rgb),.14); transition:border-color .3s, box-shadow .35s}
.gxrz .drop.has{border-style:solid; border-color:var(--gx-line); box-shadow:none}
.gxrz .drop.over{border-color:var(--gx-ecto); box-shadow:inset 0 0 40px rgba(var(--gx-glow-rgb),.2)}
.gxrz .drop img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain}
.gxrz .drop .ph{position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; text-align:center; padding:0 28px}
.gxrz .drop .ph .ico{width:22px; height:22px; color:var(--gx-ecto)}
.gxrz .drop .ph b{font:600 14px/1.25 var(--gx-sans); color:var(--gx-ecto)}
.gxrz .drop .ph span{font:500 11px/1.5 var(--gx-sans); color:var(--gx-dim)}
.gxrz .xbtn{position:absolute; right:8px; top:8px; z-index:3; width:26px; height:26px; border-radius:7px; display:flex; align-items:center; justify-content:center;
  color:var(--gx-dim); background:rgba(var(--gx-bg-rgb),.8); border:1px solid var(--gx-line-2); cursor:pointer}
.gxrz .xbtn:hover{color:#ff7b7b} .gxrz .xbtn .ico{width:13px; height:13px}
.gxrz .brow{display:grid; grid-template-columns:1fr 1fr; gap:8px; position:relative}
.gxrz .brow .gx-btn{display:flex; align-items:center; justify-content:center; gap:7px; height:34px; padding:0 8px; font-size:9.5px; letter-spacing:.06em; white-space:nowrap}
.gxrz .meta{display:flex; justify-content:space-between; align-items:baseline}
.gxrz .meta b{font:300 19px/1 var(--gx-sans); color:var(--gx-ecto); font-variant-numeric:tabular-nums; white-space:nowrap}
.gxrz .meta b em{font-style:normal; color:var(--gx-faint); margin:0 5px; font-size:13px}
.gxrz .meta span{font:600 9px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-dim)}
.gxrz .menu{position:absolute; bottom:calc(100% + 8px); left:0; right:0; z-index:12; max-height:430px; overflow:auto; padding:8px; border-radius:12px;
  border:1px solid var(--gx-line-3); background:rgba(var(--gx-bg-rgb),.97); box-shadow:0 12px 32px rgba(0,0,0,.6), var(--gx-glow-soft); display:none}
.gxrz .menu.on{display:block; animation:gx-materialize .2s var(--gx-ease)}
.gxrz .menu .hd{padding:4px 4px 8px; font:600 9px/1 var(--gx-sans); letter-spacing:.14em; text-transform:uppercase; color:var(--gx-faint)}
.gxrz .menu .grid{display:grid; grid-template-columns:repeat(3,1fr); gap:6px}
.gxrz .menu .it{position:relative; aspect-ratio:3/4; border-radius:8px; overflow:hidden; cursor:pointer; border:1px solid var(--gx-line); background:var(--gx-deep)}
.gxrz .menu .it img{width:100%; height:100%; object-fit:cover}
.gxrz .menu .it:hover{border-color:var(--gx-ecto); box-shadow:var(--gx-glow-soft)}
.gxrz .menu .it span{position:absolute; left:0; right:0; bottom:0; padding:4px 5px; font:600 8.5px/1.2 var(--gx-sans); color:var(--gx-text);
  background:linear-gradient(180deg, transparent, rgba(var(--gx-bg-rgb),.9)); white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.gxrz .menu .none{padding:18px 6px; text-align:center; font:500 11px/1.5 var(--gx-sans); color:var(--gx-dim)}
.gxrz .passes{display:flex; flex-direction:column; gap:10px}
.gxrz .pass{display:grid; grid-template-columns:1fr 330px; align-items:center; gap:18px; padding:13px 16px; border-radius:12px;
  background:var(--gx-raise); border:1px solid var(--gx-line); transition:border-color .35s var(--gx-ease), box-shadow .45s var(--gx-ease)}
.gxrz .pass.on{border-color:var(--gx-line-3); box-shadow:0 0 18px rgba(var(--gx-acc2-rgb),.08)}
.gxrz .pass .nm{font:600 13px/1.2 var(--gx-sans); color:var(--gx-text)}
.gxrz .pass:not(.on) .nm{color:var(--gx-dim)}
.gxrz .pass .ds{font:500 10.5px/1.4 var(--gx-sans); color:var(--gx-faint); margin-top:4px}
.gxrz .pass .gx-seg button{height:30px; font-size:10px; letter-spacing:.06em}
.gxrz .sizer{display:grid; grid-template-columns:200px 1fr; gap:18px; align-items:center; margin-top:4px}
.gxrz .sizer .gx-seg button{height:32px}
.gxrz .runb{display:flex; align-items:center; justify-content:center; gap:9px; height:46px; width:100%; margin-top:auto; font-size:11.5px;
  color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxrz .runb:hover{background:var(--gx-hi)} .gxrz .runb .ico{width:14px; height:14px; opacity:1}
.gxrz .runb:disabled{background:transparent; color:var(--gx-dim); border-color:var(--gx-line); box-shadow:none; cursor:default}
.gxrz .runb.busy{position:relative; overflow:hidden}
.gxrz .runb.busy::after{content:""; position:absolute; inset:0; background:linear-gradient(100deg, transparent 30%, rgba(var(--gx-acc-rgb),.25) 50%, transparent 70%);
  background-size:250% 100%; animation:gxrz-sh 1.2s linear infinite}
@keyframes gxrz-sh{from{background-position:120% 0}to{background-position:-120% 0}}
.gxrz .status{min-height:16px; font:500 11px/1.4 var(--gx-sans); color:var(--gx-faint); text-align:center}
.gxrz .status.warn{color:#ffb4a8}
`;

const parseRef = (v) => {
  const m = /^(.*?)(?:\s*\[(input|output|temp)\])?$/.exec(v || "");
  const path = m[1], type = m[2] || "input", i = path.lastIndexOf("/");
  return { filename: i >= 0 ? path.slice(i + 1) : path, subfolder: i >= 0 ? path.slice(0, i) : "", type };
};
const viewUrl = (r) => api.apiURL(`/view?filename=${encodeURIComponent(r.filename)}&type=${r.type || "output"}&subfolder=${encodeURIComponent(r.subfolder || "")}`);
const thumbUrl = (r, w) => api.apiURL(`/ghostai/thumb?filename=${encodeURIComponent(r.filename || "")}&type=${r.type || "output"}&subfolder=${encodeURIComponent(r.subfolder || "")}&w=${w}`);
async function upload(file) {
  const body = new FormData();
  body.append("image", file);
  const r = await api.fetchApi("/upload/image", { method: "POST", body });
  if (r.status !== 200) throw new Error(`upload failed (${r.status})`);
  const d = await r.json();
  return d.subfolder ? `${d.subfolder}/${d.name}` : d.name;
}

function setup(node) {
  injectGhostTheme();
  if (!document.getElementById("gxrz-css")) document.head.appendChild(h("style", { id: "gxrz-css" }, CSS));
  ghostNodeChrome(node);
  const W = (n) => node.widgets?.find((x) => x.name === n);
  const setW = (n, v) => { const x = W(n); if (x) { x.value = v; x.callback?.(v); } };
  ["image", "scale", "overall", "skin", "eyes", "hands", "grain", "take"].forEach((n) => W(n) && hideWidget(W(n)));
  let running = false, progress = null, noteText = "";

  const { root, body } = ghostPanel();
  root.classList.add("gxrz");
  body.append(h("div", { class: "gx-head" }, ghostIcon(), h("span", { class: "gx-spacer" }), h("span", { class: "gx-badge" }, "Krea 2 · Realism")));

  // ---------- 01 the photo
  const img = h("img", { alt: "", draggable: "false" });
  // the panel shows a quick thumbnail; the photo's real size is read from the full file in the background
  let natural = { src: "", w: 0, h: 0 };
  const readSize = (v) => {
    const full = new Image();
    full.onload = () => { if ((W("image")?.value || "") === v) { natural = { src: v, w: full.naturalWidth, h: full.naturalHeight }; refresh(); } };
    full.src = viewUrl(parseRef(v));
  };
  const ph = h("div", { class: "ph" }, icon("up"), h("b", {}, "Drop the photo to upscale"),
    h("span", {}, "Or click to upload, or pick one of your Content results below. Any photo works."));
  const x = h("span", { class: "xbtn", title: "Remove" }, icon("x"));
  const pick = h("input", { type: "file", accept: "image/*", style: { display: "none" } });
  const drop = h("div", { class: "drop" }, img, ph, x, pick);
  const take = async (f) => {
    if (!f || !f.type.startsWith("image/")) return;
    try { setW("image", await upload(f)); noteText = ""; } catch (e) { noteText = String(e.message || e); }
    refresh();
  };
  drop.addEventListener("click", () => pick.click());
  pick.addEventListener("change", () => { take(pick.files[0]); pick.value = ""; });
  x.addEventListener("click", (e) => { e.stopPropagation(); setW("image", ""); refresh(); });
  drop.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.remove("over"); take(e.dataTransfer.files[0]); });

  const upBtn = h("button", { type: "button", class: "gx-btn" }, icon("up"), h("span", {}, "Upload"));
  upBtn.addEventListener("click", () => pick.click());
  const resBtn = h("button", { type: "button", class: "gx-btn" }, icon("grid"), h("span", {}, "Your results"), icon("chev"));
  const menu = h("div", { class: "menu" });
  const closeMenu = () => menu.classList.remove("on");
  const armMenu = dismissable(() => menu.classList.contains("on"), () => [menu, resBtn], closeMenu);
  resBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (menu.classList.contains("on")) return closeMenu();
    menu.replaceChildren(h("div", { class: "hd" }, "Your Content results · newest first"), h("div", { class: "none" }, "Loading…"));
    menu.classList.add("on");
    armMenu();
    let items = [];
    try { items = (await (await api.fetchApi("/ghostai/content_images", { cache: "no-store" })).json()).items || []; } catch {}
    const grid = h("div", { class: "grid" }, ...items.slice(0, 60).map((it) => {
      const el = h("div", { class: "it", title: it.filename }, h("img", { src: thumbUrl(it, 240), alt: "", loading: "lazy" }), h("span", {}, it.filename.replace(/_?\.png$/, "")));
      el.addEventListener("click", (ev) => { ev.stopPropagation(); setW("image", `${it.subfolder ? it.subfolder + "/" : ""}${it.filename} [output]`); closeMenu(); refresh(); });
      return el;
    }));
    menu.replaceChildren(h("div", { class: "hd" }, "Your Content results · newest first"),
      items.length ? grid : h("div", { class: "none" }, "No Content results yet. Upload any photo instead."));
  });
  const inSize = h("b", {}, "—");
  const left = h("div", { class: "col" }, sectionHead("01", "Photo"), drop,
    h("div", { class: "brow" }, upBtn, resBtn, menu), h("div", { class: "meta" }, inSize, h("span", {}, "Photo")));

  // ---------- 02 realism passes, 03 size
  const rows = PASSES.map((p) => {
    const seg = segmented(LEVELS, W(p.key)?.value || "natural", (v) => { setW(p.key, v); refresh(); });
    const row = h("div", { class: "pass" }, h("div", {}, h("div", { class: "nm" }, p.name), h("div", { class: "ds" }, p.desc)), seg.el);
    return { p, row, seg };
  });
  const scaleSeg = segmented(SCALES, W("scale")?.value || "2x", (v) => { setW("scale", v); refresh(); });
  const outSize = h("b", {}, "—");
  const runBtn = h("button", { type: "button", class: "gx-btn runb" }, icon("spark"), h("span", {}, "Upscale"));
  const status = h("div", { class: "status" }, "");
  runBtn.addEventListener("click", () => {
    if (!W("image").value) { noteText = "Pick a photo first."; return refresh(); }
    noteText = ""; running = true; progress = null; refresh();
    setW("take", Math.floor(Math.random() * 2 ** 31));   // every Upscale is a new take (never ComfyUI's cached one)
    const outs = app.graph._nodes.filter((n) => n.type === "GhostAIResult" && n.inputs?.some((i) => i.link != null && app.graph.links[i.link]?.origin_id === node.id)).map((n) => n.id);
    queueOnly([node.id, ...outs]).catch((err) => { running = false; noteText = `Couldn't start: ${err.message || err}`; refresh(); });
  });
  const right = h("div", { class: "col" }, sectionHead("02", "Realism"), h("div", { class: "passes" }, ...rows.map((r) => r.row)),
    sectionHead("03", "Size"), h("div", { class: "sizer" }, scaleSeg.el, h("div", { class: "meta" }, outSize, h("span", {}, "Result"))),
    runBtn, status);
  body.append(h("div", { class: "gx-main" }, left, right));

  api.addEventListener("progress", (e) => {
    const d = e?.detail;
    if (running && d && String(d.node) === String(node.id)) { progress = d.max ? d.value / d.max : null; refresh(); }
  });
  node._gxBusy = (on) => { if (!on && running) { running = false; progress = null; } refresh(); };

  let shown = null;
  function refresh() {
    const v = W("image")?.value || "";
    if (v !== shown) {
      shown = v;
      if (v) { img.src = thumbUrl(parseRef(v), 720); img.style.display = ""; readSize(v); } else { img.removeAttribute("src"); img.style.display = "none"; }
    }
    drop.classList.toggle("has", !!v);
    ph.style.display = v ? "none" : "";
    x.style.display = v ? "" : "none";
    const nw = v && natural.src === v ? natural.w : 0, nh = v && natural.src === v ? natural.h : 0;
    inSize.replaceChildren(...(nw ? [String(nw), h("em", {}, "×"), String(nh)] : ["—"]));
    const k = Math.min(parseFloat(W("scale")?.value || "2"), nw ? MAX_LONG / Math.max(nw, nh) : 9);
    outSize.replaceChildren(...(nw ? [String(Math.round(nw * k)), h("em", {}, "×"), String(Math.round(nh * k))] : ["—"]));
    for (const r of rows) {
      const lv = W(r.p.key)?.value || "natural";
      r.seg.set(lv); r.row.classList.toggle("on", lv !== "off");
    }
    scaleSeg.set(W("scale")?.value || "2x");
    runBtn.disabled = running;
    runBtn.classList.toggle("busy", running);
    runBtn.lastChild.textContent = running ? (progress != null ? `Upscaling… ${Math.round(progress * 100)}%` : "Upscaling…") : "Upscale";
    status.textContent = running ? "A 2× upscale of a 4 MP photo takes a few minutes (the first one a little longer: the models load)"
      : noteText || (v ? "" : "Pick a photo first.");
    status.classList.toggle("warn", !!noteText);
  }

  node.addDOMWidget("ghostai_panel", "ghostai_panel", root, { serialize: false, getMinHeight: () => PANEL_H, getMaxHeight: () => PANEL_H });
  node._gxRefresh = refresh;
  node._gxUse = (ref) => { setW("image", ref); noteText = ""; refresh(); };   // the Gallery's "Upscale" button
  refresh();
  node.setSize([Math.max(PANEL_W, node.size[0]), node.computeSize()[1]]);
}


// ---------------------------------------------------------------- GhostAI Result (before / after)
const RES_W = 760, RES_H = 1010;
const RES_CSS = String.raw`
.gxres .gx-main{flex:1; min-height:0; padding:16px 18px 18px}
.gxres .viewer{position:relative; aspect-ratio:3/4; max-width:100%; max-height:860px; margin:0 auto; border-radius:12px; overflow:hidden; background:var(--gx-deep); border:1px solid var(--gx-line);
  cursor:ew-resize; touch-action:none; --pos:50%}
.gxres .viewer img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain; user-select:none; -webkit-user-drag:none; pointer-events:none;
  opacity:0; transition:opacity .5s var(--gx-ease), transform .35s var(--gx-ease); transform-origin:var(--ox,50%) var(--oy,50%)}
.gxres .viewer.zoom img{transform:scale(3)}
.gxres .hint{margin-top:8px; text-align:center; font:500 10px/1.3 var(--gx-sans); color:var(--gx-faint)}
.gxres .viewer img.in{opacity:1}
.gxres .viewer .before{clip-path:inset(0 calc(100% - var(--pos)) 0 0)}
.gxres .viewer .line{position:absolute; top:0; bottom:0; left:var(--pos); width:1.5px; margin-left:-.75px; background:var(--gx-ecto);
  box-shadow:0 0 10px rgba(var(--gx-glow-rgb),.7); pointer-events:none}
.gxres .viewer .knob{position:absolute; top:50%; left:var(--pos); width:34px; height:34px; margin:-17px 0 0 -17px; border-radius:50%;
  background:rgba(var(--gx-bg-rgb),.7); border:1.5px solid var(--gx-ecto); box-shadow:var(--gx-glow); pointer-events:none;
  display:flex; align-items:center; justify-content:center; color:var(--gx-ecto); font:600 12px/1 var(--gx-sans); letter-spacing:-1px}
.gxres .viewer .lbl{position:absolute; top:10px; font:600 9.5px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase;
  color:var(--gx-ecto); padding:5px 8px; border-radius:6px; background:rgba(var(--gx-bg-rgb),.55); border:1px solid var(--gx-line-2); pointer-events:none}
.gxres .viewer .lbl.l{left:10px} .gxres .viewer .lbl.r{right:10px}
.gxres .viewer .wait{position:absolute; inset:0; display:flex; align-items:center; justify-content:center; font:600 10px/1 var(--gx-sans);
  letter-spacing:.12em; text-transform:uppercase; color:var(--gx-faint)}
.gxres .viewer.empty .line, .gxres .viewer.empty .knob, .gxres .viewer.empty .lbl{display:none}
.gxres .viewer:not(.empty) .wait{display:none}
.gxres .meta{margin-top:12px; display:flex; justify-content:space-between; align-items:center; gap:10px}
.gxres .meta span{font:600 10px/1 var(--gx-sans); letter-spacing:.08em; text-transform:uppercase; color:var(--gx-dim); white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.gxres .meta b{font:300 18px/1 var(--gx-sans); color:var(--gx-ecto); font-variant-numeric:tabular-nums; white-space:nowrap}
`;
const resViewUrl = (img) => api.apiURL(`/view?filename=${encodeURIComponent(img.filename)}&type=${img.type || "output"}&subfolder=${encodeURIComponent(img.subfolder || "")}&rand=${Math.random()}`);

function setupResult(node) {
  injectGhostTheme();
  if (!document.getElementById("gxres-css")) document.head.appendChild(h("style", { id: "gxres-css" }, RES_CSS));
  ghostNodeChrome(node);
  hideWidget(node.widgets.find((x) => x.name === "filename_prefix"));
  const { root, body } = ghostPanel();
  root.classList.add("gxres");
  const sizeBadge = h("span", { class: "gx-badge dim" }, "No result yet");
  body.append(h("div", { class: "gx-head" }, ghostIcon(), h("span", { class: "gx-spacer" }), sizeBadge));

  const after = h("img", { class: "after", alt: "" }), before = h("img", { class: "before", alt: "" });
  for (const im of [after, before]) im.addEventListener("load", () => im.classList.add("in"));
  const viewer = h("div", { class: "viewer empty" }, after, before, h("div", { class: "line" }), h("div", { class: "knob" }, "‹›"),
    h("span", { class: "lbl l" }, "Before"), h("span", { class: "lbl r" }, "After"), h("div", { class: "wait" }, "Run to see the result"));
  const setPos = (e) => {
    const r = viewer.getBoundingClientRect();
    viewer.style.setProperty("--pos", `${Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))}%`);
  };
  let drag = false;
  viewer.addEventListener("pointerdown", (e) => { drag = true; viewer.setPointerCapture(e.pointerId); setPos(e); e.stopPropagation(); });
  viewer.addEventListener("pointermove", (e) => { if (drag) setPos(e); });
  viewer.addEventListener("pointerup", () => { drag = false; });
  // double-click: 3x zoom where you click (the slider keeps working), double-click again to zoom out
  viewer.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    const r = viewer.getBoundingClientRect();
    viewer.style.setProperty("--ox", `${((e.clientX - r.left) / r.width) * 100}%`);
    viewer.style.setProperty("--oy", `${((e.clientY - r.top) / r.height) * 100}%`);
    viewer.classList.toggle("zoom");
  });
  for (const im of [after, before]) im.addEventListener("load", () => {
    if (im === after && im.naturalWidth) {   // the photo's own shape, at most 860 px tall
      viewer.style.aspectRatio = `${im.naturalWidth} / ${im.naturalHeight}`;
      viewer.style.width = `min(100%, ${Math.round(860 * im.naturalWidth / im.naturalHeight)}px)`;
    }
  });
  const fileOut = h("span", {}, "The upscaled photo is saved to output");
  const sizeOut = h("b", {}, "");
  const openBtn = h("a", { class: "gx-btn", target: "_blank", style: { display: "none", height: "30px", alignItems: "center", padding: "0 12px", textDecoration: "none" } }, "Full size ↗");
  body.append(h("div", { class: "gx-main" }, sectionHead("01", "Before / After"), viewer,
    h("div", { class: "hint" }, "Drag to compare · double-click to zoom in 3× (and out again)"),
    h("div", { class: "meta" }, fileOut, h("span", { style: { flex: "1" } }), openBtn, sizeOut)));

  node._gxShow = (res) => {
    if (!res?.after) return;
    after.classList.remove("in"); before.classList.remove("in");
    after.src = resViewUrl(res.after);
    viewer.classList.remove("zoom");
    openBtn.href = resViewUrl(res.after); openBtn.style.display = "flex";
    if (res.before) before.src = resViewUrl(res.before);
    viewer.classList.remove("empty");
    viewer.style.setProperty("--pos", "50%");
    fileOut.textContent = `Saved · ${res.after.filename}`;
    sizeOut.textContent = res.size ? res.size.replace("x", " × ") : "";
    sizeBadge.textContent = "Upscaled"; sizeBadge.classList.remove("dim");
  };
  node.addDOMWidget("ghostai_panel", "ghostai_panel", root, { serialize: false, getMinHeight: () => RES_H, getMaxHeight: () => RES_H });
  node.setSize([Math.max(RES_W, node.size[0]), node.computeSize()[1]]);
}

app.registerExtension({
  name: "GhostAI.Realism",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name === "GhostAIResult") {
      const created = nodeType.prototype.onNodeCreated;
      nodeType.prototype.onNodeCreated = function () { const r = created?.apply(this, arguments); setupResult(this); noDefaultPreview(this); return r; };
      const executed = nodeType.prototype.onExecuted;
      nodeType.prototype.onExecuted = function (msg) {
        const r = executed?.apply(this, arguments);
        const res = { after: msg?.gx_after?.[0], before: msg?.gx_before?.[0], size: msg?.gx_size?.[0] };
        this.properties = this.properties || {};
        this.properties.gx_last = res;  // remembered with the workflow so the last result shows again on reload
        this._gxShow?.(res);
        return r;
      };
      const configured = nodeType.prototype.onConfigure;
      nodeType.prototype.onConfigure = function () {
        const r = configured?.apply(this, arguments);
        setTimeout(() => { this.setSize([Math.max(RES_W, this.size[0]), this.computeSize()[1]]); this._gxShow?.(this.properties?.gx_last); }, 0);
        return r;
      };
      return;
    }
    if (nodeData.name !== "GhostAIRealism") return;
    const created = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () { const r = created?.apply(this, arguments); setup(this); return r; };
    const configured = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function (info) {
      const r = configured?.apply(this, arguments);
      // saved before the Hands pass (2026-12-14): 7 values, put back by name
      const v = info?.widgets_values;
      if (Array.isArray(v) && v.length === 7)
        ["image", "scale", "overall", "skin", "eyes", "grain", "take"].forEach((n, i) => { const w = this.widgets?.find((x) => x.name === n); if (w) w.value = v[i]; });
      setTimeout(() => { this.setSize([Math.max(PANEL_W, this.size[0]), this.computeSize()[1]]); this._gxRefresh?.(); }, 0);
      return r;
    };
  },
});
