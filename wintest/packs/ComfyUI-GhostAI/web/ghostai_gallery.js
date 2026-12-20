// GhostAI Gallery: shows the saved takes (1-4) with download and regenerate, in the Ghost UI style.
// Edit results also get Compare: a before/after slider against the image that was edited.
// Content Generator (2026-12-14): "All images" lists every image, in the LoRA dataset or not (/ghostai/content_images),
// with tabs All / In dataset / Not in dataset; each image has a ✓ Dataset toggle (moves it into or out of
// output/datasets/<character>/ with its caption), the big view shows its caption to edit, and Download dataset zips it.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { injectGhostTheme, h, ghostIcon, ghostPanel, sectionHead, ghostButton, hideWidget, ghostNodeChrome, noDefaultPreview, toggle } from "./ghost_ui.js";

// Queue only part of the workflow: the given output nodes and everything they read from. A workflow can hold the
// Content Generator and the Upscaler side by side; each button runs its own part only (2026-12-14).
export async function queueOnly(ids) {
  const p = await app.graphToPrompt();
  const keep = {}, todo = ids.map(String).filter((id) => p.output[id]);
  while (todo.length) {
    const id = todo.pop();
    if (keep[id] || !p.output[id]) continue;
    keep[id] = p.output[id];
    for (const v of Object.values(p.output[id].inputs || {})) if (Array.isArray(v) && v.length === 2) todo.push(String(v[0]));
  }
  return api.queuePrompt(0, { output: keep, workflow: p.workflow });
}
export const onlyPart = (out, ids) => {
  const keep = {}, todo = ids.map(String);
  while (todo.length) {
    const id = todo.pop();
    if (keep[id] || !out[id]) continue;
    keep[id] = out[id];
    for (const v of Object.values(out[id].inputs || {})) if (Array.isArray(v) && v.length === 2) todo.push(String(v[0]));
  }
  return keep;
};

const GAL_W = 660, GAL_H = 760, HIST_H = 690;
// the newest results always get this height: it used to take what was left of the panel, and when the panel had been
// sized before the Earlier pages switched on, nothing was left and the results shrank to a thin strip (2026-12-11)
const STAGE_H = 572;   // HIST_H: the "Earlier" pages (Content Generator only)
// the Content Generator's gallery is wider, with bigger images (2026-12-14): 3 x 2 a page, the caption beside the big view
const CW = 1000, C_STAGE = 640, C_HIST = 900, C_PER = 6;
const PER_PAGE = 8, HIST_SHUT = 60;   // HIST_SHUT: Earlier folded away (only its heading)                               // Earlier: 4 x 2 cards a page, arrows to turn

const CSS = String.raw`
.gxgal .strip{display:none; align-items:center; gap:9px; font:600 10.5px/1 var(--gx-mono); letter-spacing:.09em; text-transform:uppercase; color:var(--gx-dim); cursor:pointer}
.gxgal.has-strip .strip{display:flex}
.gxgal .strip.on{color:var(--gx-ecto)}
.gxgal .gx-main{flex:1; min-height:0; display:flex; flex-direction:column; padding:16px 18px 18px}
.gxgal .stage{position:relative; flex:none; height:${STAGE_H}px; border-radius:12px; border:1px solid var(--gx-line); background:var(--gx-deep); overflow:hidden}
.gxgal .grid{position:absolute; inset:0; display:grid; gap:8px; padding:8px}
.gxgal .grid.n1{grid-template-columns:1fr} .gxgal .grid.n2{grid-template-columns:1fr 1fr; align-content:center}
.gxgal .grid.n3, .gxgal .grid.n4{grid-template-columns:1fr 1fr; grid-template-rows:1fr 1fr}
.gxgal .tile{position:relative; min-height:0; border-radius:9px; overflow:hidden; background:var(--gx-bg); border:1px solid var(--gx-line); cursor:zoom-in;
  transition:border-color .3s var(--gx-ease), box-shadow .35s var(--gx-ease)}
.gxgal .grid.n2 .tile{aspect-ratio:1/1}
.gxgal .tile:hover{border-color:var(--gx-line-3); box-shadow:0 0 18px rgba(var(--gx-acc2-rgb),.12)}
.gxgal .tile img, .gxgal .big img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain; opacity:0; filter:blur(6px);
  transition:opacity .5s var(--gx-ease), filter .6s var(--gx-ease)}
.gxgal .tile img.in, .gxgal .big img.in{opacity:1; filter:none}
.gxgal .num{position:absolute; top:8px; left:9px; z-index:2; font:600 10.5px/1 var(--gx-sans); letter-spacing:.06em; color:var(--gx-ecto);
  text-shadow:0 0 8px rgba(0,0,0,.85)}
.gxgal .tbtns{position:absolute; right:8px; bottom:8px; z-index:2; display:flex; gap:6px; opacity:0; transform:translateY(4px); transition:opacity .2s, transform .2s}
.gxgal .tile:hover .tbtns, .gxgal .big .tbtns{opacity:1; transform:none}
.gxgal .dl{height:26px; padding:0 10px; font-size:10px; letter-spacing:.08em; background:rgba(var(--gx-bg-rgb),.7); transition:background .2s, color .2s, box-shadow .3s}
.gxgal .dl:hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxgal .dl.sent{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxgal .big{position:absolute; inset:0; z-index:3; background:var(--gx-bg); opacity:0; pointer-events:none; transition:opacity .25s var(--gx-ease)}
.gxgal .big.open{opacity:1; pointer-events:auto; cursor:zoom-out}
.gxgal .big .back{position:absolute; top:8px; right:8px; z-index:2; height:26px; padding:0 10px; font-size:10px; letter-spacing:.08em; background:rgba(var(--gx-bg-rgb),.7)}
.gxgal .cmp{position:absolute; inset:0; z-index:4; background:var(--gx-bg); opacity:0; pointer-events:none; transition:opacity .25s var(--gx-ease);
  cursor:ew-resize; touch-action:none; --x:50%}
.gxgal .cmp.open{opacity:1; pointer-events:auto}
.gxgal .cmp img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain; pointer-events:none; user-select:none; -webkit-user-drag:none}
.gxgal .cmp .after{clip-path:inset(0 0 0 var(--x))}
.gxgal .cmp .handle{position:absolute; top:0; bottom:0; left:var(--x); width:0; border-left:1.5px solid var(--gx-ecto);
  filter:drop-shadow(0 0 6px rgba(var(--gx-glow-rgb),.7)); pointer-events:none}
.gxgal .cmp .knob{position:absolute; top:50%; left:0; transform:translate(-50%,-50%); width:32px; height:32px; border-radius:50%;
  background:rgba(var(--gx-bg-rgb),.8); border:1.5px solid var(--gx-ecto); box-shadow:var(--gx-glow); display:flex; align-items:center; justify-content:center;
  color:var(--gx-ecto); font:600 13px/1 var(--gx-sans); letter-spacing:2px}
.gxgal .cmp .lab{position:absolute; bottom:10px; z-index:2; padding:5px 8px; border-radius:6px; font:600 9.5px/1 var(--gx-sans); letter-spacing:.14em;
  text-transform:uppercase; color:var(--gx-ecto); background:rgba(var(--gx-bg-rgb),.72); border:1px solid var(--gx-line-2); pointer-events:none}
.gxgal .cmp .lab.l{left:10px} .gxgal .cmp .lab.r{right:10px}
.gxgal .cmp .back{position:absolute; top:8px; right:8px; z-index:2; height:26px; padding:0 10px; font-size:10px; letter-spacing:.08em; background:rgba(var(--gx-bg-rgb),.7)}
.gxgal .cmp .hint{position:absolute; top:12px; left:12px; z-index:2; font:600 9px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-dim); pointer-events:none}
.gxgal .wait{position:absolute; inset:0; display:flex; flex-direction:column; gap:10px; align-items:center; justify-content:center;
  font:600 10px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-faint)}
.gxgal .wait .bar{width:120px; height:2px; border-radius:2px; background:var(--gx-line); overflow:hidden; opacity:0}
.gxgal .wait .bar i{display:block; width:40%; height:100%; background:var(--gx-ecto); box-shadow:var(--gx-glow); animation:gxgal-run 1.2s ease-in-out infinite}
.gxgal.busy .wait .bar{opacity:1}
/* while rendering: the Character Sheet's highlight slide sweeps across the results */
.gxgal .stage::after{content:""; position:absolute; inset:0; z-index:4; pointer-events:none; opacity:0; transition:opacity .4s var(--gx-ease);
  background:linear-gradient(100deg, transparent 30%, rgba(var(--gx-acc-rgb),.16) 50%, transparent 70%); background-size:250% 100%}
.gxgal.busy .stage::after{opacity:1; animation:gxgal-sh 1.3s linear infinite}
@keyframes gxgal-sh{from{background-position:120% 0}to{background-position:-120% 0}}
@media (prefers-reduced-motion: reduce){.gxgal.busy .stage::after{animation:none}}
@keyframes gxgal-run{0%{transform:translateX(-100%)}100%{transform:translateX(260%)}}
.gxgal .actions{display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:12px}
.gxgal .actions .gx-btn{height:36px; font-size:10.5px; letter-spacing:.1em}
.gxgal .regen{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxgal .regen:hover{background:var(--gx-hi); color:var(--gx-bg)}
.gxgal .regen:disabled, .gxgal .dlall:disabled{opacity:.35; cursor:default; box-shadow:none}
/* Earlier: every previous result of this gallery, newest first (Content Generator), 8 cards a page with arrows */
.gxgal .hist{display:none; margin-top:18px} .gxgal.has-hist .hist{display:block}
.gxgal .hist .gx-sec{gap:10px}
.gxgal .hist .htools{display:flex; align-items:center; gap:6px}
.gxgal .hist .htools .r{margin-right:6px}
.gxgal .hist .htools .gx-btn{height:24px; padding:0 10px; font-size:9.5px; letter-spacing:.1em}
.gxgal .hist .htools .delall:not(:disabled):hover{color:#fff; background:#a8323a; border-color:#a8323a}
.gxgal .hist .htools .delall.sure{color:#fff; background:#c0392b; border-color:#c0392b}
.gxgal .hist .htools .delall:disabled{opacity:.35; cursor:default}
.gxgal.hist-shut .hgrid, .gxgal.hist-shut .pager{display:none}
.gxgal .hgrid{display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); grid-template-rows:repeat(2, minmax(0,1fr)); gap:12px 10px; height:${HIST_H - 165}px}
.gxgal .ht{position:relative; min-height:0; display:flex; flex-direction:column; gap:6px; transition:opacity .3s}
.gxgal .ht.gone{opacity:0; pointer-events:none}
.gxgal .ht .ti{position:relative; flex:1; min-height:0; border-radius:9px; overflow:hidden; background:var(--gx-deep); border:1px solid var(--gx-line); cursor:zoom-in;
  transition:border-color .25s var(--gx-ease), box-shadow .3s var(--gx-ease)}
.gxgal .ht .ti:hover{border-color:var(--gx-line-3); box-shadow:0 0 16px rgba(var(--gx-acc2-rgb),.12)}
.gxgal .ht.on .ti{border-color:var(--gx-ecto); box-shadow:var(--gx-glow-soft)}
.gxgal .ht img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain; opacity:0; transition:opacity .4s var(--gx-ease)}
.gxgal .ht img.in{opacity:1}
.gxgal .ht .x2{position:absolute; top:6px; left:6px; z-index:1; padding:4px 6px; border-radius:5px; font:700 9.5px/1 var(--gx-sans); letter-spacing:.06em;
  color:var(--gx-bg); background:var(--gx-ecto)}
.gxgal .ht .hb{display:flex; gap:6px}
.gxgal .ht .hb .gx-btn{flex:1; height:28px; padding:0 6px; font-size:10px; letter-spacing:.08em}
.gxgal .ht .hb .get:hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxgal .ht .hb .del:hover{color:#fff; background:#a8323a; border-color:#a8323a}
.gxgal .ht .hb .del.sure{color:#fff; background:#c0392b; border-color:#c0392b}
.gxgal .hempty{grid-column:1/-1; grid-row:1/-1; display:flex; align-items:center; justify-content:center; border:1px dashed var(--gx-line-2); border-radius:10px;
  font:600 10px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-faint)}
.gxgal .pager{display:flex; align-items:center; justify-content:center; gap:14px; margin-top:14px}
.gxgal .pager .arr{width:44px; height:34px; padding:0; font:400 22px/1 var(--gx-sans); display:flex; align-items:center; justify-content:center}
.gxgal .pager .arr:not(:disabled):hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxgal .pager .arr:disabled{opacity:.3; cursor:default}
.gxgal .pager .pg{min-width:150px; text-align:center; font:600 10.5px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-dim)}
.gxgal .pager .pg b{color:var(--gx-text); font-weight:600}
.gxgal .pager .dots{display:flex; gap:5px; justify-content:center; margin-top:7px}
.gxgal .pager .dots i{width:5px; height:5px; border-radius:50%; background:var(--gx-line-2); cursor:pointer}
.gxgal .pager .dots i.on{background:var(--gx-ecto); box-shadow:var(--gx-glow-soft)}
/* the big view, opened from Earlier: arrows step through every earlier result */
.gxgal .big .nav{position:absolute; top:50%; z-index:2; transform:translateY(-50%); width:40px; height:40px; padding:0; border-radius:50%;
  font:400 22px/1 var(--gx-sans); display:none; align-items:center; justify-content:center; background:rgba(var(--gx-bg-rgb),.72)}
.gxgal .big.hist-on .nav{display:flex}
.gxgal .big .nav.l{left:10px} .gxgal .big .nav.r{right:10px}
.gxgal .big .nav:not(:disabled):hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxgal .big .nav:disabled{opacity:.25; cursor:default}
.gxgal .big .pos{position:absolute; top:14px; left:14px; z-index:2; display:none; font:600 10px/1 var(--gx-sans); letter-spacing:.12em; color:var(--gx-dim);
  text-shadow:0 0 8px rgba(0,0,0,.8)}
.gxgal .big.hist-on .pos{display:block}
/* the LoRA dataset (Content Generator): a round ✓ on images in the dataset, icons on hover, two tabs */
.gxgal .dsp{position:absolute; top:7px; left:7px; z-index:3; width:24px; height:24px; border-radius:50%; display:flex; align-items:center; justify-content:center;
  cursor:pointer; color:var(--gx-text); background:rgba(var(--gx-bg-rgb),.75); border:1.5px solid rgba(255,255,255,.55); opacity:0;
  transition:opacity .2s, background .2s, color .2s, box-shadow .3s, transform .15s}
.gxgal .dsp svg{width:13px; height:13px}
.gxgal .dsp:hover{transform:scale(1.1); border-color:var(--gx-ecto); color:var(--gx-ecto)}
.gxgal .dsp.on{opacity:1; color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow-soft)}
.gxgal .dsp.on:hover{color:var(--gx-bg)}
.gxgal .ht:hover .dsp, .gxgal .tile:hover .dsp{opacity:1}
.gxgal .tile .dsp{left:auto; right:7px}
.gxgal .dsp.busy{opacity:.5; pointer-events:none}
.gxgal .dsp.none{display:none}
.gxgal .big .dsp{opacity:1; width:auto; height:28px; padding:0 12px; gap:6px; border-radius:8px; font:600 10px/1 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase}
.gxgal .big .dsp:hover{transform:none}
.gxgal .big.cnt .pos{display:none}
.gxgal .ic{position:absolute; bottom:7px; z-index:3; width:26px; height:26px; border-radius:7px; display:flex; align-items:center; justify-content:center; cursor:pointer;
  color:var(--gx-text); background:rgba(var(--gx-bg-rgb),.78); border:1px solid var(--gx-line-2); opacity:0; transition:opacity .2s, background .2s, color .2s}
.gxgal .ic svg{width:13px; height:13px}
.gxgal .ic.get{right:38px} .gxgal .ic.del{right:7px}
.gxgal .ht:hover .ic{opacity:1}
.gxgal .ic.get:hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto)}
.gxgal .ic.del:hover, .gxgal .ic.del.sure{opacity:1; color:#fff; background:#c0392b; border-color:#c0392b}
.gxgal .filt{display:flex; align-items:center; gap:6px; margin:2px 0 12px}
.gxgal .filt .gx-btn{height:28px; padding:0 12px; font-size:10px; letter-spacing:.1em; white-space:nowrap}
.gxgal .filt .gx-btn b{margin-left:6px; font-weight:600; opacity:.6}
.gxgal .filt .gx-btn.on{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow-soft)}
.gxgal .filt .sp{flex:1}
.gxgal .filt .zipb:hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxgal .capbox{position:absolute; left:8px; right:8px; bottom:44px; z-index:2; display:none; padding:8px 10px; border-radius:9px;
  background:rgba(var(--gx-bg-rgb),.86); border:1px solid var(--gx-line-2)}
.gxgal .big.has-cap .capbox{display:block}
.gxgal .capbox textarea{display:block; width:100%; height:54px; resize:none; border:none; outline:none; background:transparent; color:var(--gx-text);
  font:400 11px/1.45 var(--gx-sans); padding:0}
.gxgal.content .stage{height:${C_STAGE}px}
.gxgal.content .hgrid{grid-template-columns:repeat(3, minmax(0,1fr)); gap:14px 12px; height:${C_HIST - 165}px}
.gxgal.content .ht .ti{border-radius:11px}
.gxgal.content .filt .gx-btn{height:32px; padding:0 15px; font-size:11px}
.gxgal.content .dsp{width:28px; height:28px} .gxgal.content .dsp svg{width:15px; height:15px}
.gxgal.content .ic{width:30px; height:30px} .gxgal.content .ic svg{width:15px; height:15px} .gxgal.content .ic.get{right:43px}
.gxgal .big .bkeep{position:absolute; top:14px; left:14px; z-index:4; height:40px; padding:0 18px; border-radius:10px; display:flex; align-items:center; gap:8px;
  cursor:pointer; font:600 13px/1 var(--gx-sans); letter-spacing:.02em; color:var(--gx-text); background:rgba(var(--gx-bg-rgb),.86);
  border:1px solid var(--gx-line-3); white-space:nowrap; transition:background .2s, color .2s, box-shadow .3s}
.gxgal .big .bkeep svg{width:17px; height:17px; flex:none}
.gxgal .big .bkeep:hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxgal .big .bkeep.on{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto)}
.gxgal .big .bkeep.on:hover{color:#fff; background:#a8323a; border-color:#a8323a; box-shadow:none}
.gxgal .big .bkeep.busy{opacity:.5; pointer-events:none}
.gxgal .big .bkeep.none{display:none}
.gxgal.content .big .back{top:14px; right:14px; height:36px; padding:0 16px; font-size:11px}
.gxgal.content .big .capbox{top:62px}
/* All images: on hover a bar of big buttons: Add to dataset / In dataset, download, delete */
.gxgal .bar{position:absolute; left:8px; right:8px; bottom:8px; z-index:3; display:flex; gap:6px; opacity:0; transition:opacity .2s}
.gxgal .ht:hover .bar{opacity:1}
.gxgal .bar .keep{flex:1; min-width:0; height:36px; border-radius:9px; display:flex; align-items:center; justify-content:center; gap:7px; cursor:pointer;
  font:600 11.5px/1 var(--gx-sans); letter-spacing:.04em; color:var(--gx-text); background:rgba(var(--gx-bg-rgb),.86); border:1px solid var(--gx-line-3);
  white-space:nowrap; transition:background .2s, color .2s, box-shadow .3s}
.gxgal .bar .keep svg{width:15px; height:15px; flex:none}
.gxgal .bar .keep:hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxgal .bar .keep.on{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto)}
.gxgal .bar .keep.on:hover{color:#fff; background:#a8323a; border-color:#a8323a; box-shadow:none}
.gxgal .bar .keep.busy{opacity:.5; pointer-events:none}
.gxgal .bar .keep.none{display:none}
.gxgal .bar .ic{position:static; flex:none; width:36px; height:36px; border-radius:9px; opacity:1; background:rgba(var(--gx-bg-rgb),.86)}
.gxgal .bar .ic svg{width:17px; height:17px}
.gxgal .ht .dsp:not(.on){display:none}
/* the big view: the image on the left, its caption beside it */
.gxgal .big.has-cap img{width:calc(100% - 330px)}
.gxgal .big.has-cap .nav.r{right:340px}
.gxgal .big.has-cap .tbtns{right:340px}
.gxgal .big .capbox{top:50px; right:12px; bottom:12px; left:auto; width:306px; flex-direction:column; gap:10px; padding:14px 16px; border-radius:12px;
  background:rgba(var(--gx-w-rgb),.03); border:1px solid var(--gx-line-2)}
.gxgal .big.has-cap .capbox{display:flex}
.gxgal .capbox .ch{font:600 11px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-dim)}
.gxgal .big .capbox textarea{flex:1; height:auto; font:400 14px/1.6 var(--gx-sans); color:var(--gx-text)}
.gxgal .meta{margin-top:10px; display:flex; justify-content:space-between; font:600 10px/1 var(--gx-sans); letter-spacing:.08em; text-transform:uppercase; color:var(--gx-dim)}
`;

function injectCss() {
  injectGhostTheme();
  if (document.getElementById("gxgal-css")) return;
  document.head.appendChild(h("style", { id: "gxgal-css" }, CSS));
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
const thumbUrl = (img, w = 320) => api.apiURL(`/ghostai/thumb?filename=${encodeURIComponent(img.filename)}&type=${img.type || "output"}&subfolder=${encodeURIComponent(img.subfolder || "")}&w=${w}&v=${Math.round(img.mtime || 0)}&i=1`);
const viewUrl = (img) => api.apiURL(`/view?filename=${encodeURIComponent(img.filename)}&type=${img.type || "output"}&subfolder=${encodeURIComponent(img.subfolder || "")}`);
// what the panel shows: a JPEG of at most w px (a 16 MP take is ~20 MB as PNG, slow through a cloud proxy); Download
// still gets the full file
const largeUrl = (img, w = 2400) => api.apiURL(`/ghostai/thumb?filename=${encodeURIComponent(img.filename)}&type=${img.type || "output"}&subfolder=${encodeURIComponent(img.subfolder || "")}&w=${w}&v=${Math.round(img.mtime || 0)}`);
const SVG = {
  check: '<path d="M5 12.5l4.2 4.2L19 7"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  dl: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>', trash: '<path d="M4.5 7h15M10 4h4M6.5 7l1 12.5h9l1-12.5"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${SVG[k]}</svg>`;
const keyOf = (it) => `${(it.subfolder || "").replace(/\\/g, "/")}/${it.filename}`;
const postJson = async (route, data) => {
  const r = await api.fetchApi(route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  if (!r.ok) throw new Error(await r.text());
  return r.json();
};
function download(img) {
  const a = h("a", { href: viewUrl(img), download: img.filename, style: { display: "none" } });
  document.body.append(a); a.click(); a.remove();
}

function setupGallery(node) {
  injectCss();
  ghostNodeChrome(node);
  hideWidget(node.widgets.find((x) => x.name === "filename_prefix"));
  const { root, body } = ghostPanel();
  root.classList.add("gxgal");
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
  // Upscale: the image goes to the Realism Upscaler in this workflow (when it has one) and the view moves there
  const upscaler = () => app.graph?._nodes?.find((n) => n.type === "GhostAIRealism" && n._gxUse);
  const bigUp = ghostButton("Upscale ↓", (e) => {
    e.stopPropagation();
    const u = upscaler();
    if (!u || !bigItem) return;
    u._gxUse(`${bigItem.subfolder ? bigItem.subfolder + "/" : ""}${bigItem.filename} [${bigItem.type || "output"}]`);
    closeBig();
    const c = app.canvas, ds = c.ds;   // the upscaler at a readable zoom, its top left near the screen's
    ds.scale = 0.7;
    ds.offset[0] = -u.pos[0] + 60 / ds.scale; ds.offset[1] = -u.pos[1] + 110 / ds.scale; c.setDirty(true, true);
  }, "dl");
  const bigCmp = ghostButton("Compare", (e) => { e.stopPropagation(); if (bigItem) openCompare(bigItem); }, "dl");
  const navL = ghostButton("‹", (e) => { e.stopPropagation(); stepBig(-1); }, "nav l"), navR = ghostButton("›", (e) => { e.stopPropagation(); stepBig(1); }, "nav r");
  navL.title = "Newer"; navR.title = "Older";
  const bigPos = h("span", { class: "pos" }, "");
  // the big view's dataset button: a normal-size button, top left (2026-12-14)
  const bigPill = h("span", { class: "bkeep" }, "");
  bigPill.addEventListener("mouseenter", () => { if (bigItem?.in_dataset) bigPill.lastChild.textContent = "Remove from dataset"; });
  bigPill.addEventListener("mouseleave", () => { if (bigItem) paintPill(bigPill, bigItem); });
  bigPill.addEventListener("click", (e) => { e.stopPropagation(); if (bigItem) toggleDataset(bigItem); });
  const capTa = h("textarea", { spellcheck: "false" });
  capTa.addEventListener("keydown", (e) => e.stopPropagation());
  capTa.addEventListener("click", (e) => e.stopPropagation());
  capTa.addEventListener("change", async () => {
    const it = bigItem;
    if (!it) return;
    try { await postJson("/ghostai/content_caption", { filename: it.filename, subfolder: it.subfolder || "", caption: capTa.value }); it.caption = capTa.value.trim(); flash("Caption saved"); }
    catch (err) { flash(`Couldn't save the caption: ${err.message || err}`); }
  });
  const capBox = h("div", { class: "capbox" }, h("div", { class: "ch" }, "Caption · click to edit"), capTa);
  capBox.addEventListener("click", (e) => e.stopPropagation());
  const big = h("div", { class: "big" }, bigImg, back, bigPos, navL, navR, bigPill, capBox, h("div", { class: "tbtns" }, bigCmp, bigEdit, bigUp, bigDl));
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
  const regen = ghostButton("Regenerate", () => { if (!regen.disabled) queueOnly([node.id]).catch(() => {}); }, "regen");
  const dlAll = ghostButton("Download all", () => items.forEach((it, i) => setTimeout(() => download(it), i * 250)), "dlall");
  dlAll.disabled = true;
  const metaL = h("span", {}, ""), metaR = h("span", {}, "");
  // ---- Earlier: the previous results of this gallery's prefix, newest first; click to view, Download, Delete
  const prefix = () => node.widgets?.find((x) => x.name === "filename_prefix")?.value || "";
  const histOn = () => prefix().startsWith("ghostai_content");
  const galW = () => (histOn() ? CW : GAL_W);
  node._gxW = galW;
  const hgrid = h("div", { class: "hgrid" }), hcount = h("span", { class: "r" }, "");
  let hlist = [], page = 0;
  const perPage = () => (histOn() ? C_PER : PER_PAGE);
  const pages = () => Math.max(1, Math.ceil(hlist.length / perPage()));
  const prev = ghostButton("‹", () => showPage(page - 1), "arr"), next = ghostButton("›", () => showPage(page + 1), "arr");
  prev.title = "Newer results"; next.title = "Older results";
  const pgTxt = h("div", { class: "pg" }), dots = h("div", { class: "dots" });
  const pager = h("div", { class: "pager" }, prev, h("div", {}, pgTxt, dots), next);
  node.properties = node.properties || {};
  const histShut = () => !!node.properties.gx_hist_shut;
  const foldBtn = ghostButton("Hide", (e) => {
    e.stopPropagation();
    node.properties.gx_hist_shut = !histShut(); showFold();
    node.setSize([Math.max(galW(), node.size[0]), node.computeSize()[1]]); app.graph?.setDirtyCanvas?.(true, true);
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
      if (contentOn()) await postJson("/ghostai/content_delete", { files: hlist.map((x) => ({ filename: x.filename, subfolder: x.subfolder || "" })) });
      else {
        const r = await api.fetchApi("/ghostai/results_delete", { method: "POST", body: JSON.stringify({ prefix: prefix(), filenames: hlist.map((x) => x.filename) }) });
        if (!r.ok) throw new Error(await r.text());
      }
      if (bigFromHist) closeBig();
    } catch (err) { console.error(err); }
    delAll.textContent = "Delete all";
    await loadHistory();
  }, "delall");
  delAll.title = "Delete every image listed here, with its caption (click twice)";
  // Content: which images the grid shows, and the dataset(s) with their zip
  node.properties.gx_filter = node.properties.gx_filter || "all";
  const FILTERS = [["all", "All"], ["in", "Dataset"]];
  const fBtns = FILTERS.map(([k, t]) => {
    const b = ghostButton("", (e) => { e.stopPropagation(); node.properties.gx_filter = k; applyFilter(); }, "");
    b.dataset.k = k; b._t = t;
    return b;
  });
  const zipBox = h("span", { class: "zip" });
  const filt = h("div", { class: "filt" }, ...fBtns, h("span", { class: "sp" }), zipBox);
  const histTitle = h("span", {}, "Earlier");
  const hist = h("div", { class: "hist" }, sectionHead("02", histTitle, h("span", { class: "htools" }, delAll, foldBtn)), filt, hgrid, pager);
  // the Content gallery has no "Delete all": one image at a time, and even that goes to the trash folder (2026-12-14)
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
    const del = h("span", { class: "ic del", title: "Delete (click twice) · goes to output/.ghostai_trash" });
    del.innerHTML = svg("trash");
    del.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (!del.classList.contains("sure")) {   // two clicks: the first one asks
        del.classList.add("sure"); del.title = "Click again to delete";
        clearTimeout(del._t); del._t = setTimeout(() => { del.classList.remove("sure"); del.title = "Delete (click twice)"; }, 2500);
        return;
      }
      try {
        if (contentOn()) {
          const d = await postJson("/ghostai/content_delete", { files: [{ filename: it.filename, subfolder: it.subfolder || "" }] });
          if (!d.deleted?.length) throw new Error("not deleted");
        } else {
          const r = await api.fetchApi("/ghostai/results_delete", { method: "POST", body: JSON.stringify({ prefix: prefix(), filename: it.filename }) });
          if (!r.ok) throw new Error(await r.text());
        }
        if (bigItem?.filename === it.filename) closeBig();
        tile.classList.add("gone");
        setTimeout(() => { hall = hall.filter((x) => x !== it); hlist = hlist.filter((x) => x !== it); showPage(page); drawTabs(); }, 300);
      } catch (err) { console.error(err); }
    });
    const dlBtn = h("span", { class: "ic get", title: "Download" });
    dlBtn.innerHTML = svg("dl");
    dlBtn.addEventListener("click", (e) => { e.stopPropagation(); download(it); });
    const keep = h("span", { class: "keep" });
    keep._it = it;
    const paintKeep = () => {
      keep.classList.toggle("on", !!it.in_dataset);
      keep.classList.toggle("none", !it.in_dataset && !it.caption);
      keep.innerHTML = it.in_dataset ? `${svg("check")}<span>In dataset</span>` : `${svg("plus")}<span>Add to dataset</span>`;
      keep.title = it.in_dataset ? "Click to take it out of the dataset (it stays here)" : "Put this image in the dataset, with its caption";
    };
    paintKeep();
    keep.addEventListener("mouseenter", () => { if (it.in_dataset) keep.lastChild.textContent = "Remove from dataset"; });
    keep.addEventListener("mouseleave", paintKeep);
    keep.addEventListener("click", (e) => { e.stopPropagation(); toggleDataset(it); });
    const bar = h("div", { class: "bar" }, contentOn() ? keep : h("span", { style: { flex: "1" } }), dlBtn, del);
    const ti = h("div", { class: "ti" }, im, it.upscaled ? h("span", { class: "x2" }, "×2") : null, contentOn() ? pill(it) : null, bar);
    const tile = h("div", { class: "ht", "data-f": it.filename }, ti);
    ti.addEventListener("click", () => openBig(it, true));
    return tile;
  }
  function showPage(p) {
    page = Math.min(pages() - 1, Math.max(0, p));
    const n = hlist.length;
    hcount.textContent = contentOn() ? "" : n ? `${n} result${n > 1 ? "s" : ""}` : "";
    delAll.disabled = !n;
    if (!n) hgrid.replaceChildren(h("div", { class: "hempty" }, contentOn() && node.properties.gx_filter === "in" ? "No images in the dataset yet" : "Your images show up here"));
    else hgrid.replaceChildren(...hlist.slice(page * perPage(), (page + 1) * perPage()).map(histTile));
    pager.style.visibility = n > perPage() ? "" : "hidden";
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
    histTitle.textContent = contentOn() ? (curChar() ? `${curChar()} · images` : "All images") : "Earlier";
    root.classList.toggle("content", contentOn());
    filt.style.display = contentOn() ? "" : "none";
    delAll.style.display = contentOn() ? "none" : "";
    root.classList.toggle("has-hist", on);
    // the node's height always follows the panel (a node sized before the Earlier pages switched on was 600 px short)
    requestAnimationFrame(() => {
      const want = node.computeSize()[1];
      if (Math.abs(node.size[1] - want) > 2) { node.setSize([Math.max(galW(), node.size[0]), want]); app.graph?.setDirtyCanvas?.(true, true); }
    });
    if (!on || histBusy) return;
    histBusy = true;
    try {
      if (contentOn()) {
        const r = await api.fetchApi("/ghostai/content_images", { cache: "no-store" });
        const d = r.ok ? await r.json() : { items: [], datasets: {}, triggers: {} };
        dsData = d;
        const byKey = new Map(d.items.map((x) => [keyOf(x), x]));
        items = items.map((x) => byKey.get(keyOf(x)) || x);   // the newest takes share the listing's state (✓ Dataset, caption)
        // only the character picked in the Content Generator: their images, their dataset (2026-12-14)
        const cur = norm(curChar());
        hall = d.items.filter((x) => !cur || norm(charOf(x)) === cur);
        renderResults(); drawDatasets(); applyFilter(true);
      } else {
        const r = await api.fetchApi(`/ghostai/results?prefix=${encodeURIComponent(prefix())}`);
        const now = new Set(items.map((x) => x.filename));
        hlist = r.ok ? (await r.json()).filter((x) => !now.has(x.filename)) : [];
        showPage(0);
      }
    } catch (err) { console.error(err); }
    histBusy = false;
  }
  node._gxRefreshHistory = loadHistory;
  // Content: the newest results come from the server's history, not only from ComfyUI's "executed" message: that one
  // goes to the browser connection that queued the job, and over a ~10 min render through a cloud proxy the
  // connection is often new by then, so the finished image never showed (2026-12-14)
  const sameImgs = (a, b) => (a || []).map(keyOf).join("|") === (b || []).map(keyOf).join("|");
  node._gxCatchUp = async () => {
    if (!contentOn()) return;
    try {
      const hist = await (await api.fetchApi("/history?max_items=6", { cache: "no-store" })).json();
      const done = (v) => Math.max(0, ...((v?.status?.messages || []).map((m) => m?.[1]?.timestamp || 0)));
      const best = Object.values(hist).filter((v) => v?.outputs?.[String(node.id)]?.gx_images?.length).sort((a, b) => done(b) - done(a))[0];
      const o = best?.outputs?.[String(node.id)];
      if (o && !sameImgs(o.gx_images, lastRes?.images)) {
        const res = { images: o.gx_images, size: o.gx_size?.[0], clean: !!o.gx_clean?.[0], before: null };
        node.properties.gx_last = res;
        node._gxShow(res);
      }
    } catch (err) { console.error(err); }
    loadHistory();
  };

  // ---- the LoRA dataset (Content Generator)
  const contentOn = histOn;
  let hall = [], dsData = { datasets: {}, triggers: {} };
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  // the character an image belongs to: its dataset folder, its kept caption's name, or its file name
  // ("Holly_00003_.png", "Character-1_00001_.png", "Holly_c2e8bb37_001.png")
  const charOf = (x) => x.dataset || x.filename.replace(/(_[0-9a-f]{8})?_\d+_?\.png$/i, "");
  // the character picked in the Content Generator that feeds this gallery
  function curChar() {
    const l = node.inputs?.find((i) => i.name === "images")?.link;
    const src = l != null ? app.graph?.getNodeById(app.graph.links[l]?.origin_id) : null;
    try { return JSON.parse(src?.widgets?.find((w) => w.name === "character")?.value || "{}").name || ""; } catch { return ""; }
  }
  function applyFilter(keepPage = false) {
    const f = node.properties.gx_filter || "all";
    fBtns.forEach((b) => b.classList.toggle("on", b.dataset.k === f));
    hlist = f === "in" ? hall.filter((x) => x.in_dataset) : hall;
    drawTabs();
    showPage(keepPage ? page : 0);
  }
  function drawTabs() {
    const n = { all: hall.length, in: hall.filter((x) => x.in_dataset).length };
    fBtns.forEach((b) => b.replaceChildren(b._t, h("b", {}, String(n[b.dataset.k]))));
  }
  function drawDatasets() {
    const cur = norm(curChar());
    const ds = Object.entries(dsData.datasets || {}).filter(([n]) => !cur || norm(n) === cur).slice(0, 1);
    zipBox.replaceChildren(...ds.map(([n]) => {
      const b = ghostButton("↓ Download dataset", (e) => { e.stopPropagation(); downloadZip(n, b); }, "zipb");
      b.title = `${n}'s dataset: every image with its caption, in one zip`;
      return b;
    }));
    drawTabs();
  }
  async function downloadZip(n, b) {
    const t = b.textContent;
    b.textContent = "Packing…"; b.disabled = true;
    try {
      const r = await fetch(api.apiURL(`/ghostai/dataset_zip?name=${encodeURIComponent(n)}&sheet=0`), { cache: "no-store" });
      if (!r.ok) throw new Error(await r.text());
      const a = h("a", { href: URL.createObjectURL(await r.blob()), download: `${n.replace(/[^\w-]+/g, "-")}_dataset.zip` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    } catch (err) { flash(`Couldn't pack the zip: ${err.message || err}`); }
    b.textContent = t; b.disabled = false;
  }
  function paintPill(el, it) {
    el.classList.toggle("on", !!it.in_dataset);
    el.classList.toggle("none", !it.in_dataset && !it.caption);   // made before captions: it can't go in
    if (el === bigPill) el.innerHTML = `${svg(it.in_dataset ? "check" : "plus")}<span>${it.in_dataset ? "In dataset" : "Add to dataset"}</span>`;
    else el.innerHTML = svg(it.in_dataset ? "check" : "plus");
    el.title = it.in_dataset ? "In the dataset · click to take it out" : "Add to the dataset";
  }
  function pill(it) {
    const el = h("span", { class: "dsp" }, "");
    el._it = it;
    paintPill(el, it);
    el.addEventListener("click", (e) => { e.stopPropagation(); toggleDataset(el._it); });
    return el;
  }
  let flashT = null;
  function flash(t) { metaL.textContent = t; clearTimeout(flashT); flashT = setTimeout(() => { flashT = null; renderMeta(); }, 4000); }
  async function toggleDataset(it) {
    const on = !it.in_dataset, k = keyOf(it);
    root.querySelectorAll(".dsp, .keep, .bkeep").forEach((p) => { if (p._it === it || (p === bigPill && bigItem === it)) p.classList.add("busy"); });
    try {
      const d = await postJson("/ghostai/content_dataset", { filename: it.filename, subfolder: it.subfolder || "", in_dataset: on });
      Object.assign(it, { filename: d.filename ?? it.filename, subfolder: d.subfolder ?? it.subfolder, in_dataset: d.in_dataset,
        caption: d.caption ?? it.caption, dataset: d.dataset ?? it.dataset });
      flash(on ? "Added to the dataset" : "Taken out of the dataset");
      if (k !== keyOf(it) && bigItem === it) bigImg.src = largeUrl(it);
    } catch (err) { flash(String(err.message || err)); }
    root.querySelectorAll(".dsp, .keep, .bkeep").forEach((p) => p.classList.remove("busy"));
    if (bigItem === it) paintBig(it);
    await loadHistory();
  }
  function paintBig(it) {
    const c = contentOn() && it;
    bigPill.style.display = c ? "" : "none";
    big.classList.toggle("cnt", !!c);
    if (c) paintPill(bigPill, it);
    big.classList.toggle("has-cap", !!(c && it.caption));
    if (c) capTa.value = it.caption || "";
  }

  let bigFromHist = false;
  function openBig(it, fromHist = false) {
    bigFromHist = fromHist;
    bigEdit.style.display = editor() ? "" : "none"; bigUp.style.display = upscaler() ? "" : "none"; bigCmp.style.display = before && !fromHist ? "" : "none";
    bigItem = it; bigImg.classList.remove("in"); bigImg.src = largeUrl(it); big.classList.add("open");
    paintBig(it);
    big.classList.toggle("hist-on", fromHist);
    if (fromHist) {
      const i = hlist.indexOf(it);
      bigPos.textContent = `Earlier · ${i + 1} / ${hlist.length}`;
      navL.disabled = i <= 0; navR.disabled = i >= hlist.length - 1;
      if (Math.floor(i / perPage()) !== page) showPage(Math.floor(i / perPage()));
      markOn(it);
    }
  }
  function stepBig(d) {
    if (!bigFromHist) return;
    const i = hlist.indexOf(bigItem) + d;
    if (i >= 0 && i < hlist.length) openBig(hlist[i], true);
  }
  function closeBig() { big.classList.remove("open", "hist-on"); bigItem = null; bigFromHist = false; markOn(null); }

  let lastRes = null;
  node._gxShow = (res) => {
    lastRes = res;
    items = res?.images || [];
    before = res?.before || null;
    closeBig(); closeCompare();
    renderResults();
  };
  function renderMeta(force = false) {
    if (flashT && !force) return;   // a message is showing: it clears itself
    const res = lastRes;
    metaL.textContent = items.length ? (contentOn()
      ? ""
      : `Saved${res?.clean ? " without metadata" : ""} · ${items.map((x) => x.filename).join(", ")}`) : "";
  }
  function renderResults() {
    const res = lastRes;
    grid.replaceChildren();
    grid.className = `grid n${Math.min(4, Math.max(1, items.length))}`;
    items.forEach((it, i) => {
      const im = h("img", { alt: "" });
      im.addEventListener("load", () => im.classList.add("in"));
      im.src = largeUrl(it, 1200);
      const dl = ghostButton("Download", (e) => { e.stopPropagation(); download(it); }, "dl");
      const ed = editor() ? editButton(() => it) : null;
      const cb = before ? ghostButton("Compare", (e) => { e.stopPropagation(); openCompare(it); }, "dl") : null;
      const tile = h("div", { class: "tile", title: "Click to view large" }, im, h("span", { class: "num" }, String(i + 1).padStart(2, "0")),
        contentOn() ? pill(it) : null, h("div", { class: "tbtns" }, cb, ed, dl));
      tile.addEventListener("click", () => openBig(it));
      grid.append(tile);
    });
    wait.style.display = items.length ? "none" : "";
    dlAll.disabled = !items.length;
    badge.textContent = items.length ? (items.length === 1 ? "1 take" : `${items.length} takes`) : "No takes yet";
    badge.classList.toggle("dim", !items.length);
    renderMeta();
    metaR.textContent = res?.size ? res.size.replace("x", " × ") : "";
  }
  node._gxBusy = (on) => {
    root.classList.toggle("busy", on);
    regen.disabled = on;
    regen.textContent = on ? "Generating…" : "Regenerate";
    if (on && !items.length) waitTxt.textContent = "Generating…";
    if (!on) waitTxt.textContent = "Run to see your results";
  };
  const galH = () => GAL_H + (histOn() ? C_STAGE - STAGE_H + (histShut() ? HIST_SHUT : C_HIST) : 0);
  node.addDOMWidget("ghostai_panel", "ghostai_panel", root, { serialize: false, getMinHeight: galH, getMaxHeight: galH });
  node.setSize([Math.max(galW(), node.size[0]), node.computeSize()[1]]);
  node._gxShow(null);
}

// the queue changed (a job finished or started), or the connection came back: the Content galleries look again
let catchT = null;
for (const ev of ["status", "reconnected"]) {
  api.addEventListener(ev, () => {
    clearTimeout(catchT);
    catchT = setTimeout(() => app.graph?._nodes?.forEach((n) => n._gxCatchUp?.()), 1500);
  });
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
  name: "GhostAI.Gallery",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== "GhostAIGallery") return;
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
      setTimeout(() => { this._gxSyncStrip?.(); this._gxShow?.(this.properties?.gx_last); this._gxRefreshHistory?.(); this._gxCatchUp?.(); this.setSize([Math.max(this._gxW?.() || GAL_W, this.size[0]), this.computeSize()[1]]); }, 0);
      return r;
    };
  },
});
