// GhostAI Face Builder: full custom panel (Ghost UI design system).
// Header: the character's name (results are saved as "<name> Front.png") and Create / Edit.
//   Create: up to 6 reference photos with tags -> a studio headshot (the 27B enhancer writes the prompt).
//   Edit:   a finished headshot + the change in plain words -> the same face with only that change (like the Body
//           Builder; Gallery takes have "Edit this"). Every value lives in the node's hidden widgets.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { injectGhostTheme, h, ghostIcon, ghostPanel, sectionHead, segmented, chip, ghostButton, hideWidget, ghostNodeChrome, dismissable } from "./ghost_ui.js";

const SLOTS = 6;
const NONE = "none";
const TRAITS = [["face", "Face"], ["hairstyle", "Hairstyle"], ["hair_color", "Hair color"], ["eye_color", "Eye color"], ["skin_tone", "Skin tone"]];
const ASPECTS = ["1:1", "4:5", "3:4", "2:3"];
const FIXED_MP = 4; // must match FIXED_MP in ghostai_nodes.py
const GENS = ["1", "2", "3", "4"];
const PANEL_W = 1060, PANEL_H = 940;
const ICONS = {
  run: '<path d="M8 5.5v13l10-6.5z"/>',
  user: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6"/>',
  create: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 16.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  edit: '<path d="M14.5 5.5l4 4L8 20H4v-4z"/><path d="M12.5 7.5l4 4"/>',
  take: '<path d="M19 12H5.5"/><path d="M11 6.5L5.5 12l5.5 5.5"/>',
};
const icon = (k) => {
  const el = document.createElement("span");
  el.className = "ico";
  el.innerHTML = `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
  return el;
};

const CSS = String.raw`
.gxfb .gx-main{flex:1; display:grid; grid-template-columns:1fr 300px; gap:18px; padding:16px 18px 18px; min-height:0}
.gxfb .left{display:flex; flex-direction:column; min-height:0; height:100%}
.gxfb .refs{display:grid; grid-template-columns:repeat(3,1fr); gap:12px}
.gxfb .card{position:relative; display:flex; flex-direction:column; gap:8px; padding:8px; border-radius:12px;
  background:var(--gx-raise); border:1px solid var(--gx-line);
  transition:border-color .35s var(--gx-ease), box-shadow .45s var(--gx-ease), transform .35s var(--gx-ease)}
.gxfb .card.live{border-color:var(--gx-line-3); box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.06), 0 0 22px rgba(var(--gx-acc2-rgb),.10); transform:translateY(-1px)}
.gxfb .drop{position:relative; flex:none; aspect-ratio:1/1; width:100%; border-radius:9px; overflow:hidden; cursor:pointer; background:var(--gx-deep);
  border:1px dashed var(--gx-line-2); display:flex; align-items:center; justify-content:center;
  transition:border-color .3s var(--gx-ease), box-shadow .35s var(--gx-ease)}
.gxfb .drop:hover{border-color:var(--gx-line-3); box-shadow:inset 0 0 30px rgba(var(--gx-acc2-rgb),.06)}
.gxfb .drop.filled{border-style:solid; border-color:var(--gx-line)}
.gxfb .drop.over{border-color:var(--gx-ecto); animation:gxfb-pulse 1.1s ease-in-out infinite}
@keyframes gxfb-pulse{0%,100%{box-shadow:inset 0 0 18px rgba(var(--gx-glow-rgb),.10),0 0 0 rgba(0,0,0,0)}50%{box-shadow:inset 0 0 42px rgba(var(--gx-glow-rgb),.22),0 0 18px rgba(var(--gx-glow-rgb),.25)}}
.gxfb .empty{display:flex; flex-direction:column; align-items:center; gap:10px; color:var(--gx-faint); pointer-events:none}
.gxfb .empty .txt{font:600 10px/1 var(--gx-mono); letter-spacing:.12em; text-transform:uppercase}
.gxfb .drop img{position:absolute; inset:0; width:100%; height:100%; object-fit:cover; object-position:50% 30%;
  opacity:0; filter:blur(6px) saturate(.9); transform:scale(1.04); transition:opacity .5s var(--gx-ease), filter .6s var(--gx-ease), transform .6s var(--gx-ease)}
.gxfb .drop img.in{opacity:1; filter:none; transform:none}
.gxfb .drop .shade{position:absolute; inset:0; pointer-events:none; background:linear-gradient(180deg,rgba(var(--gx-bg-rgb),.32),transparent 16%,transparent 86%,rgba(var(--gx-bg-rgb),.22))}
.gxfb .num{position:absolute; top:8px; left:9px; z-index:2; font:600 10.5px/1 var(--gx-mono); letter-spacing:.08em; color:var(--gx-ecto); text-shadow:0 0 8px rgba(0,0,0,.8)}
.gxfb .x{position:absolute; top:6px; right:6px; z-index:2; width:22px; height:22px; border-radius:7px; cursor:pointer;
  border:1px solid var(--gx-line-2); background:rgba(var(--gx-bg-rgb),.6); color:var(--gx-text); font:600 12px/1 var(--gx-mono);
  display:flex; align-items:center; justify-content:center; opacity:0; transform:scale(.85); transition:opacity .2s, transform .2s, border-color .2s}
.gxfb .card:hover .x{opacity:1; transform:none}
.gxfb .x:hover{border-color:var(--gx-ecto); box-shadow:var(--gx-glow-soft)}
.gxfb .swap{position:absolute; left:0; right:0; bottom:8px; z-index:2; text-align:center; font:600 10px/1 var(--gx-mono); letter-spacing:.12em;
  text-transform:uppercase; color:var(--gx-ecto); opacity:0; transform:translateY(4px); transition:opacity .25s, transform .25s}
.gxfb .drop.filled:hover .swap{opacity:.9; transform:none}
.gxfb .actions{display:grid; grid-template-columns:1fr 1fr; gap:6px}
.gxfb .actions.solo{grid-template-columns:1fr}
.gxfb .actions.solo .tagbtn{display:none}
.gxfb .actions .gx-btn{width:100%; height:28px; padding:0 8px; font-size:10px; letter-spacing:.08em}
.gxfb .tagbtn.open{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxfb .tags{display:flex; flex-wrap:wrap; gap:5px; align-content:flex-start; min-height:50px}
.gxfb .tags .none{font:500 10.5px/1.35 var(--gx-sans); color:var(--gx-faint); padding:3px 2px}
.gxfb .pill{display:inline-flex; align-items:center; gap:6px; height:22px; padding:0 3px 0 9px; border-radius:999px;
  background:var(--gx-ecto); color:var(--gx-bg); font:600 10.5px/1 var(--gx-sans); box-shadow:var(--gx-glow); animation:gx-materialize .35s var(--gx-ease)}
.gxfb .pill button{appearance:none; border:0; width:16px; height:16px; border-radius:50%; cursor:pointer; padding:0;
  background:rgba(var(--gx-bg-rgb),.12); color:var(--gx-bg); font:600 11px/1 var(--gx-sans); display:flex; align-items:center; justify-content:center; transition:background .2s}
.gxfb .pill button:hover{background:rgba(var(--gx-bg-rgb),.28)}
.gxfb .pill.custom{flex:1 1 100%; background:rgba(var(--gx-w-rgb),.04); color:var(--gx-text); border:1px solid var(--gx-line-3); box-shadow:none; padding-left:10px}
.gxfb .pill.custom input{flex:1; min-width:0; background:transparent; border:0; outline:none; color:var(--gx-text); font:500 10.5px/1 var(--gx-sans)}
.gxfb .pill.custom input::placeholder{color:var(--gx-faint)}
.gxfb .pill.custom button{background:rgba(var(--gx-w-rgb),.08); color:var(--gx-text)}
.gxfb .pill.custom button:hover{background:rgba(var(--gx-w-rgb),.18)}
.gxfb .menu{position:absolute; left:8px; right:8px; z-index:6; padding:5px; border-radius:11px; background:rgba(var(--gx-bg-rgb),.97);
  border:1px solid var(--gx-line-3); box-shadow:0 14px 40px rgba(0,0,0,.65), var(--gx-glow-soft); transform-origin:50% 100%;
  opacity:0; transform:translateY(6px) scale(.97); pointer-events:none; transition:opacity .16s var(--gx-ease), transform .22s var(--gx-ease)}
.gxfb .menu.open{opacity:1; transform:none; pointer-events:auto}
.gxfb .menu button{display:flex; width:100%; align-items:center; justify-content:space-between; height:28px; padding:0 10px; border:0;
  border-radius:7px; background:transparent; color:var(--gx-text); font:500 11.5px/1 var(--gx-sans); cursor:pointer; transition:background .15s}
.gxfb .menu button:hover:not(:disabled){background:rgba(var(--gx-acc-rgb),.08)}
.gxfb .menu button:disabled{color:var(--gx-faint); cursor:default}
.gxfb .menu button i{font-style:normal; font-size:10px; color:var(--gx-ecto-2)}
.gxfb .side{display:flex; flex-direction:column; gap:15px; min-height:0}
.gxfb .aspects{display:grid; grid-template-columns:repeat(4,1fr); gap:7px}
.gxfb .asp{appearance:none; cursor:pointer; height:52px; border-radius:10px; border:1px solid var(--gx-line); background:var(--gx-raise);
  display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; color:var(--gx-dim);
  font:600 10px/1 var(--gx-mono); letter-spacing:.06em;
  transition:border-color .25s var(--gx-ease), color .25s var(--gx-ease), box-shadow .35s var(--gx-ease), background .25s, transform .12s}
.gxfb .asp i{display:block; border:1.5px solid currentColor; border-radius:2px; transition:box-shadow .3s}
.gxfb .asp:hover{color:var(--gx-text); border-color:var(--gx-line-2)}
.gxfb .asp:active{transform:scale(.96)}
.gxfb .asp.on{color:var(--gx-ecto); border-color:var(--gx-line-3); background:rgba(var(--gx-acc-rgb),.06); box-shadow:var(--gx-glow-soft)}
.gxfb .asp.on i{box-shadow:0 0 8px rgba(var(--gx-glow-rgb),.6)}
.gxfb .preview{position:relative; height:176px; border-radius:11px; border:1px solid var(--gx-line); overflow:hidden;
  background-color:rgba(var(--gx-w-rgb),.012);
  background-image:radial-gradient(rgba(var(--gx-acc-rgb),.16) 1px, transparent 1.2px); background-size:12px 12px; background-position:6px 6px}
.gxfb .preview .tag{position:absolute; font:600 9.5px/1 var(--gx-mono); letter-spacing:.1em; color:var(--gx-faint); text-transform:uppercase}
.gxfb .preview .tag.tl{top:9px; left:10px} .gxfb .preview .tag.br{bottom:9px; right:10px; color:var(--gx-ecto-2)}
.gxfb .frame{position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); border:1.5px solid var(--gx-ecto); border-radius:3px;
  background:linear-gradient(180deg,rgba(var(--gx-acc-rgb),.07),rgba(var(--gx-acc-rgb),.02)); box-shadow:var(--gx-glow), inset 0 0 24px rgba(var(--gx-glow-rgb),.08);
  transition:width .55s var(--gx-ease), height .55s var(--gx-ease)}
.gxfb .frame::after{content:""; position:absolute; right:-3px; bottom:-3px; width:7px; height:7px; border-right:2px solid var(--gx-ecto); border-bottom:2px solid var(--gx-ecto)}
.gxfb .readout{display:flex; align-items:center; justify-content:space-between; margin-top:10px}
.gxfb .readout b{font:300 24px/1 var(--gx-sans); font-variant-numeric:tabular-nums; letter-spacing:.02em; color:var(--gx-ecto); text-shadow:0 0 14px rgba(var(--gx-glow-rgb),.3); white-space:nowrap}
.gxfb .readout b em{font-style:normal; color:var(--gx-faint); font-size:16px; margin:0 6px}
.gxfb .readout .meta{display:flex; flex-direction:column; align-items:flex-end; gap:4px}
.gxfb .readout .meta span{font:600 10px/1 var(--gx-mono); letter-spacing:.1em; color:var(--gx-dim); text-transform:uppercase}
.gxfb .readout .meta span + span{color:var(--gx-faint); font-size:8px}
.gxfb .notes-wrap{margin-top:auto; padding-top:16px}
.gxfb .gx-field.notes{height:78px; font-size:12px}
.gxfb .side .grow{flex:1; display:flex; flex-direction:column; min-height:0}
.gxfb .side .grow .aspects{margin-bottom:9px}
.gxfb .side .grow .preview{flex:1; height:auto; min-height:200px}
.gxfb .gx-head{gap:12px}
.gxfb .gx-head .gx-seg{width:210px}
.gxfb .gx-head .gx-seg button{display:flex; align-items:center; justify-content:center; gap:7px}
.gxfb .ico{display:inline-block; width:13px; height:13px; flex:none}
.gxfb .gx-head .namebox{display:flex; flex-direction:column; align-items:flex-start; gap:5px}
.gxfb .gx-head .namebox .nlab{padding-left:2px}
.gxfb .namebox .nlab{font:600 9px/1 var(--gx-sans); letter-spacing:.16em; text-transform:uppercase; color:var(--gx-dim)}
.gxfb .namefield{position:relative; display:flex; align-items:center}
.gxfb .namefield .ico{position:absolute; left:11px; width:15px; height:15px; color:var(--gx-ecto); opacity:.85; pointer-events:none}
.gxfb .namebox .nameIn{width:300px; height:40px; padding-left:34px; font:600 15.5px/1 var(--gx-sans); letter-spacing:.01em;
  background:rgba(var(--gx-acc-rgb),.05); border:1px solid var(--gx-line-3); box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.06), 0 0 16px rgba(var(--gx-acc2-rgb),.12)}
.gxfb .namebox .nameIn::placeholder{color:var(--gx-dim); font-weight:500}
.gxfb .namebox .nameIn:focus{border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxfb .namebox.noname .nameIn{animation:gxfb-namepulse 2.4s ease-in-out infinite}
@keyframes gxfb-namepulse{0%,100%{box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.06), 0 0 10px rgba(var(--gx-acc2-rgb),.08)}50%{box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.22), 0 0 22px rgba(var(--gx-glow-rgb),.35)}}
@media (prefers-reduced-motion: reduce){.gxfb .namebox.noname .nameIn{animation:none}}
.gxfb .run{width:100%; height:40px; margin-top:12px; display:flex; align-items:center; justify-content:center; gap:9px; font-size:11px; letter-spacing:.14em;
  color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxfb .run .ico{width:12px; height:12px; opacity:1}
.gxfb .run .ico svg{fill:currentColor}
.gxfb .run:hover{background:var(--gx-hi); color:var(--gx-bg); box-shadow:0 0 14px rgba(var(--gx-acc-rgb),.55), 0 0 34px rgba(var(--gx-acc2-rgb),.22)}
.gxfb .run:disabled{opacity:.45; cursor:default; box-shadow:none}
.gxfb .nameIn{width:240px; height:34px; background:rgba(var(--gx-w-rgb),.02); border:1px solid var(--gx-line); border-radius:9px; color:var(--gx-ecto);
  font:600 14px/1 var(--gx-sans); padding:0 11px; outline:none; transition:border-color .25s, box-shadow .3s}
.gxfb .nameIn:focus{border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gxfb .nameIn::placeholder{color:var(--gx-faint); font-weight:500}
.gxfb .fname{font:500 10px/1.3 var(--gx-sans); color:var(--gx-faint); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:260px}
.gxfb .gx-main.off{display:none}
.gxfb .ecard{position:relative; flex:1; min-height:0; display:flex; flex-direction:column; gap:8px; padding:8px; border-radius:12px; background:var(--gx-raise); border:1px solid var(--gx-line)}
.gxfb .ecard.live{border-color:var(--gx-line-3); box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.06), 0 0 22px rgba(var(--gx-acc2-rgb),.10)}
.gxfb .ecard .drop{flex:1; aspect-ratio:auto; min-height:0}
.gxfb .ecard .drop img{object-fit:contain; object-position:50% 50%}
.gxfb .ecard .x{opacity:1; transform:none}
.gxfb .ecard .empty .sub{font:500 11px/1.4 var(--gx-sans); color:var(--gx-faint); text-transform:none; letter-spacing:0; max-width:260px; text-align:center}
.gxfb .ewrap{display:grid; grid-template-columns:1fr 1fr; grid-template-rows:minmax(0,1.5fr) minmax(0,1fr); gap:16px; flex:1; min-height:0}
.gxfb .ewrap .askcol{grid-column:1 / -1}
.gxfb .opt{font:600 8.5px/1 var(--gx-sans); letter-spacing:.14em; text-transform:uppercase; color:var(--gx-faint); padding:4px 7px; border-radius:6px; border:1px solid var(--gx-line)}
.gxfb .rcard:not(.live){border-style:dashed; background:transparent}
.gxfb .rcard .link{position:absolute; left:-8px; top:50%; z-index:4; width:30px; height:30px; transform:translate(-50%,-50%); border-radius:50%;
  display:flex; align-items:center; justify-content:center; color:var(--gx-faint); background:var(--gx-bg); border:1px solid var(--gx-line-2); transition:all .3s var(--gx-ease)}
.gxfb .rcard .link .ico{width:15px; height:15px}
.gxfb .rcard .link.on{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxfb .askhint{margin-top:7px; font:500 11px/1.45 var(--gx-sans); color:var(--gx-faint); min-height:16px}
.gxfb .askhint b{color:var(--gx-dim); font-weight:600}
.gxfb .ecol{display:flex; flex-direction:column; min-height:0}
.gxfb .ask{flex:1; min-height:0; font-size:12.5px; line-height:1.55; padding:13px 14px; resize:none}
.gxfb .keeps{display:flex; flex-direction:column; gap:7px}
.gxfb .keeps span{display:flex; align-items:center; gap:9px; font:600 9.5px/1 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase; color:var(--gx-dim)}
.gxfb .keeps span::before{content:""; width:5px; height:5px; border-radius:50%; background:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxfb .sim{display:flex; flex-direction:column; gap:9px}
.gxfb .simrow{display:flex; align-items:baseline; justify-content:space-between; gap:10px}
.gxfb .simrow b{font:300 24px/1 var(--gx-sans); color:var(--gx-ecto); font-variant-numeric:tabular-nums; text-shadow:0 0 14px rgba(var(--gx-glow-rgb),.3)}
.gxfb .simrow span{font:600 9.5px/1.2 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase; color:var(--gx-dim); text-align:right}
.gxfb .simrange{appearance:none; -webkit-appearance:none; width:100%; height:4px; border-radius:4px; outline:none; cursor:pointer; margin:6px 0 2px;
  background:linear-gradient(90deg, var(--gx-ecto) 0%, var(--gx-ecto) var(--p,70%), var(--gx-line-2) var(--p,70%), var(--gx-line-2) 100%)}
.gxfb .simrange::-webkit-slider-thumb{-webkit-appearance:none; width:16px; height:16px; border-radius:50%; background:var(--gx-ecto); border:2px solid var(--gx-bg);
  box-shadow:0 0 0 1px var(--gx-ecto), var(--gx-glow); transition:transform .15s}
.gxfb .simrange::-webkit-slider-thumb:hover{transform:scale(1.15)}
.gxfb .simrange::-moz-range-thumb{width:14px; height:14px; border-radius:50%; background:var(--gx-ecto); border:2px solid var(--gx-bg); box-shadow:var(--gx-glow)}
.gxfb .simends{display:flex; justify-content:space-between; font:600 8.5px/1 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase; color:var(--gx-faint)}
.gxfb .hint{margin-top:8px; font:600 9.5px/1.3 var(--gx-mono); letter-spacing:.08em; text-transform:uppercase; color:var(--gx-faint)}
`;

function injectCss() {
  injectGhostTheme();
  if (document.getElementById("gxfb-css")) return;
  document.head.appendChild(h("style", { id: "gxfb-css" }, CSS));
}

function canvasSize(aspect, mp) {
  const [a, b] = aspect.split(":").map(Number);
  const area = Number(mp) * 1024 * 1024;
  const hh = Math.round(Math.sqrt(area * b / a) / 32) * 32;
  return [Math.round(hh * a / b / 32) * 32, hh];
}

function viewUrl(name) {
  const i = name.lastIndexOf("/");
  const sub = i >= 0 ? name.slice(0, i) : "";
  const file = i >= 0 ? name.slice(i + 1) : name;
  return api.apiURL(`/view?filename=${encodeURIComponent(file)}&type=input&subfolder=${encodeURIComponent(sub)}&rand=${Math.random()}`);
}

async function upload(file, overwrite = false) {
  const body = new FormData();
  body.append("image", file);
  if (overwrite) body.append("overwrite", "true");
  const r = await api.fetchApi("/upload/image", { method: "POST", body });
  if (r.status !== 200) throw new Error(`upload failed (${r.status})`);
  const d = await r.json();
  return d.subfolder ? `${d.subfolder}/${d.name}` : d.name;
}

function labelOutputs(node) {
  const names = { pe_input: "prompt input", instruction: "instruction", width: "width", height: "height" };
  node.outputs?.forEach((o) => {
    const l = names[o.name] || (o.name.startsWith("picture_") ? `photo ${o.name.slice(8)}` : null);
    if (l) { o.label = l; o.localized_name = l; }
  });
}

function fitNode(node) {
  const [w] = node.size;
  node.setSize([Math.max(PANEL_W, w), node.computeSize()[1]]);
}

function setup(node) {
  injectCss();
  ghostNodeChrome(node);
  const W = (name) => node.widgets.find((w) => w.name === name);
  const setW = (name, v) => { const w = W(name); if (w) { w.value = v; w.callback?.(v); } };

  // hide every real widget; the panel drives them
  for (let i = 1; i <= SLOTS; i++) [`image_${i}`, `${i}_other`, ...TRAITS.map(([k]) => `${i}_${k}`)].forEach((n) => hideWidget(W(n)));
  ["subject", "aspect_ratio", "megapixels", "extra", "generations", "name", "mode", "edit_image", "edit_text", "similarity", "edit_ref"].forEach((n) => hideWidget(W(n)));
  const mode = () => (W("mode")?.value === "edit" ? "edit" : "create");

  labelOutputs(node);

  const { root, body } = ghostPanel();
  root.classList.add("gxfb");

  // ---------- header: name + Create / Edit
  const refBadge = h("span", { class: "gx-badge dim" }, "0 / 6 refs");
  const nameIn = h("input", { class: "nameIn", spellcheck: "false", placeholder: "Name your character", title: "Results are saved as “<name> Front.png”" });
  const nameBox = h("div", { class: "namebox" }, h("span", { class: "nlab" }, "Character name"), h("div", { class: "namefield" }, icon("user"), nameIn));
  nameIn.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") nameIn.blur(); });
  nameIn.addEventListener("input", () => { setW("name", nameIn.value); showName(); });
  const fname = h("span", { class: "fname" }, "");
  const showName = () => {
    const n = (W("name")?.value || "").replace(/[\\/:*?"<>|]+/g, "").trim().replace(/\s+/g, " ");
    fname.textContent = n ? `Saved as “${n} Front.png”` : "Name it to save as “<name> Front.png”";
    nameBox.classList.toggle("noname", !n);   // not "empty": .gxfb .empty switches clicks off (photo cards)
  };
  const modeSeg = segmented([{ value: "create", label: [icon("create"), "Create"] }, { value: "edit", label: [icon("edit"), "Edit"] }], mode(),
    (v) => { setW("mode", v); refresh(); });
  body.append(h("div", { class: "gx-head" }, ghostIcon(), nameBox, fname,
    h("span", { class: "gx-spacer" }), modeSeg.el, h("span", { class: "gx-badge" }, "MiniMax H3")));

  // ---------- reference cards
  const cards = [];
  // an open tag menu closes on a click anywhere outside it (panel, canvas, other nodes) or on Escape
  const armTags = dismissable(() => cards.some((c) => c.menu.classList.contains("open")),
    () => cards.flatMap((c) => [c.menu, c.tagBtn]), () => cards.forEach((c) => c.close()));
  const refsGrid = h("div", { class: "refs" });
  for (let i = 1; i <= SLOTS; i++) {
    const input = h("input", { type: "file", accept: "image/*", style: { display: "none" } });
    const img = h("img", { alt: "" });
    img.addEventListener("load", () => img.classList.add("in"));
    const emptyTxt = h("span", { class: "txt" }, "Drop photo");
    const empty = h("div", { class: "empty" }, emptyTxt);
    const drop = h("div", { class: "drop", title: "Click or drop an image" }, empty, h("div", { class: "shade" }), h("span", { class: "swap" }, "Replace"));
    const x = h("button", { type: "button", class: "x", title: "Remove photo" }, "×");
    const up = ghostButton("Upload image", (e) => { e.stopPropagation(); input.click(); }, "up");
    const tagBtn = ghostButton("+ Add tag", (e) => { e.stopPropagation(); toggleMenu(); }, "tagbtn");
    const actions = h("div", { class: "actions solo" }, up, tagBtn);
    const tags = h("div", { class: "tags" });
    const menuItems = [...TRAITS, ["custom", "Custom…"]].map(([k, label]) => {
      const b = h("button", { type: "button" }, label, h("i", {}, ""));
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        if (k === "custom") { c.customOpen = true; c.focusCustom = true; } else setW(`${i}_${k}`, true);
        closeMenu(); refresh(false);
      });
      return [k, b];
    });
    const menu = h("div", { class: "menu" }, menuItems.map(([, b]) => b));
    const card = h("div", { class: "card" }, h("span", { class: "num" }, String(i).padStart(2, "0")), x, drop, input, actions, tags, menu);
    const c = { i, card, drop, up, tagBtn, actions, tags, menu, menuItems, img, empty, emptyTxt, shown: null, sig: null, customOpen: false };
    function closeMenu() { menu.classList.remove("open"); tagBtn.classList.remove("open"); }
    function toggleMenu() {
      if (menu.classList.contains("open")) return closeMenu();
      cards.forEach((o) => o !== c && o.close());
      for (const [k, b] of menuItems) {
        const on = k === "custom" ? c.customOpen || !!(W(`${i}_other`).value || "").trim() : !!W(`${i}_${k}`).value;
        b.disabled = on;
        b.lastChild.textContent = on ? "added" : "";
      }
      menu.style.bottom = `${card.offsetHeight - actions.offsetTop + 6}px`;
      menu.classList.add("open"); tagBtn.classList.add("open");
      armTags();
    }
    c.close = closeMenu;

    const setImage = (name) => {
      const w = W(`image_${i}`);
      if (name !== NONE && w.options?.values && !w.options.values.includes(name)) w.options.values.push(name);
      setW(`image_${i}`, name);
      if (name === NONE) { TRAITS.forEach(([k]) => setW(`${i}_${k}`, false)); setW(`${i}_other`, ""); c.customOpen = false; closeMenu(); }
      refresh();
    };
    const handleFile = async (file) => {
      if (!file || !file.type.startsWith("image/")) return;
      emptyTxt.textContent = "Uploading…";
      try { setImage(await upload(file)); } catch (e) { emptyTxt.textContent = String(e.message || e); }
    };
    drop.addEventListener("click", () => input.click());
    input.addEventListener("change", () => handleFile(input.files[0]));
    drop.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.remove("over"); handleFile(e.dataTransfer.files[0]); });
    x.addEventListener("click", (e) => { e.stopPropagation(); setImage(NONE); });
    refsGrid.append(card);
    cards.push(c);
  }
  const clearAll = ghostButton("Clear all", () => {
    for (const c of cards) { setW(`image_${c.i}`, NONE); TRAITS.forEach(([k]) => setW(`${c.i}_${k}`, false)); setW(`${c.i}_other`, ""); c.customOpen = false; c.close(); }
    refresh();
  }, "small");
  const notes = h("textarea", { class: "gx-field notes", placeholder: "Notes for the prompt — anything to add or avoid, e.g. matte skin, no shine, soft freckles…" });
  notes.addEventListener("input", () => setW("extra", notes.value));
  const left = h("div", { class: "left" }, sectionHead("01", "References", clearAll), refsGrid,
    h("div", { class: "notes-wrap" }, sectionHead("02", "Notes"), notes));

  // ---------- controls
  const aspBtns = ASPECTS.map((a) => {
    const [x, y] = a.split(":").map(Number), sc = 15 / Math.max(x, y);
    const b = h("button", { type: "button", class: "asp", onclick: () => { setW("aspect_ratio", a); refresh(); } },
      h("i", { style: { width: `${Math.round(x * sc)}px`, height: `${Math.round(y * sc)}px` } }), a);
    return [a, b];
  });
  const frame = h("div", { class: "frame" });
  const ratioTag = h("span", { class: "tag br" }, "1:1");
  const preview = h("div", { class: "preview" }, h("span", { class: "tag tl" }, "Output"), frame, ratioTag);
  const sizeOut = h("b", {}, "—");
  const mpOut = h("span", {}, "");
  const meta = h("div", { class: "meta" }, mpOut);
  const gens = segmented(GENS.map((g) => ({ value: g, label: g })), W("generations")?.value || "1", (v) => { setW("generations", v); refresh(); });
  const gensHint = h("div", { class: "hint" }, "");
  const runButton = () => {
    const b = h("button", { type: "button", class: "gx-btn run", title: "Run the workflow" }, icon("run"), h("span", {}, "Run"));
    b.addEventListener("click", () => { if (!b.disabled) app.queuePrompt(0, 1); });
    return b;
  };
  const runC = runButton(), runE = runButton();
  const simVal = h("b", {}, "70%"), simLab = h("span", {}, "");
  const simRange = h("input", { type: "range", class: "simrange", min: "0", max: "100", step: "5", value: "70",
    title: "How close the face is to your reference faces" });
  const simText = (v) => (v >= 85 ? "Near twin" : v >= 40 ? "Close · like a sister" : "New person · family resemblance");
  const showSim = (v) => { simVal.textContent = `${v}%`; simLab.textContent = simText(v); simRange.style.setProperty("--p", `${v}%`); };
  for (const ev of ["pointerdown", "mousedown", "keydown"]) simRange.addEventListener(ev, (e) => e.stopPropagation());
  simRange.addEventListener("input", () => { const v = Number(simRange.value); setW("similarity", v); showSim(v); });
  const right = h("div", { class: "side" },
    h("div", { class: "grow" }, sectionHead("03", "Frame"), h("div", { class: "aspects" }, aspBtns.map(([, b]) => b)),
      preview, h("div", { class: "readout" }, sizeOut, meta)),
    h("div", { class: "sim" }, sectionHead("04", "Similarity"), h("div", { class: "simrow" }, simVal, simLab), simRange,
      h("div", { class: "simends" }, h("span", {}, "New person"), h("span", {}, "Near twin"))),
    h("div", {}, sectionHead("05", "Generations"), gens.el, gensHint, runC));

  const createMain = h("div", { class: "gx-main" }, left, right);

  // ---------- EDIT: a finished headshot + the change in plain words
  const eFile = h("input", { type: "file", accept: "image/*", style: { display: "none" } });
  const eImg = h("img", { alt: "" });
  eImg.addEventListener("load", () => { eImg.classList.add("in"); refresh(); });
  const eTxt = h("span", { class: "txt" }, "Drop the image to edit");
  const eEmpty = h("div", { class: "empty" }, eTxt, h("span", { class: "sub" }, "Or press “Edit this” on a Gallery take"));
  const eDrop = h("div", { class: "drop", title: "Click or drop an image" }, eEmpty, h("span", { class: "swap" }, "Replace"));
  const eX = h("button", { type: "button", class: "x", title: "Remove" }, "×");
  const eUp = ghostButton("Upload image", (e) => { e.stopPropagation(); eFile.click(); }, "up");
  const eCard = h("div", { class: "ecard" }, eX, eDrop, eFile, eUp);
  let eShown = null;
  const setEdit = (name) => {
    const w = W("edit_image");
    if (name !== NONE && w.options?.values && !w.options.values.includes(name)) w.options.values.push(name);
    setW("edit_image", name); refresh();
  };
  const eHandle = async (f) => {
    if (!f || !f.type.startsWith("image/")) return;
    eTxt.textContent = "Uploading…";
    try { setEdit(await upload(f)); } catch (err) { eTxt.textContent = String(err.message || err); }
  };
  eDrop.addEventListener("click", () => eFile.click());
  eFile.addEventListener("change", () => { eHandle(eFile.files[0]); eFile.value = ""; });
  eDrop.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); eDrop.classList.add("over"); });
  eDrop.addEventListener("dragleave", () => eDrop.classList.remove("over"));
  eDrop.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); eDrop.classList.remove("over"); eHandle(e.dataTransfer.files[0]); });
  eX.addEventListener("click", (e) => { e.stopPropagation(); setEdit(NONE); });
  // ---------- optional reference photo: the feature to take (birthmark, scar, nose, hairstyle ...)
  const rFile = h("input", { type: "file", accept: "image/*", style: { display: "none" } });
  const rImg = h("img", { alt: "" });
  rImg.addEventListener("load", () => rImg.classList.add("in"));
  const rTxt = h("span", { class: "txt" }, "Drop a reference");
  const rEmpty = h("div", { class: "empty" }, rTxt, h("span", { class: "sub" }, "A photo of the exact feature you want: a birthmark, scar, nose shape, hairstyle… Only that comes over."));
  const rDrop = h("div", { class: "drop", title: "Click or drop the reference photo" }, rEmpty, h("span", { class: "swap" }, "Replace"));
  const rX = h("button", { type: "button", class: "x", title: "Remove the reference" }, "×");
  const rUp = ghostButton("Upload reference", (e) => { e.stopPropagation(); rFile.click(); }, "up");
  const rLink = h("span", { class: "link", title: "Takes the feature from the reference" }, icon("take"));
  const rCard = h("div", { class: "ecard rcard" }, rLink, rX, rDrop, rFile, rUp);
  let rShown = null;
  const setRef = (name) => {
    const w = W("edit_ref");
    if (!w) return;
    if (name !== NONE && w.options?.values && !w.options.values.includes(name)) w.options.values.push(name);
    setW("edit_ref", name); refresh();
  };
  const rHandle = async (f) => {
    if (!f || !f.type.startsWith("image/")) return;
    rTxt.textContent = "Uploading…";
    try { setRef(await upload(f)); } catch (err) { rTxt.textContent = String(err.message || err); }
  };
  rDrop.addEventListener("click", () => rFile.click());
  rFile.addEventListener("change", () => { rHandle(rFile.files[0]); rFile.value = ""; });
  rDrop.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); rDrop.classList.add("over"); });
  rDrop.addEventListener("dragleave", () => rDrop.classList.remove("over"));
  rDrop.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); rDrop.classList.remove("over"); rHandle(e.dataTransfer.files[0]); });
  rX.addEventListener("click", (e) => { e.stopPropagation(); setRef(NONE); });
  const ASK_PLAIN = "Describe what to change, in your own words…\ne.g. make the eyes emerald green · add a thin scar through the left eyebrow · change the hair to a short wavy bob";
  const ASK_REF = "Say what to take from the reference and where it goes…\ne.g. add the birthmark from the reference to her left cheek · give her the nose from the reference · give her the hairstyle from the reference";
  const askHint = h("div", { class: "askhint" });
  function showAskHint() {
    const rHas = (W("edit_ref")?.value || NONE) !== NONE, said = !!(W("edit_text")?.value || "").trim();
    askHint.innerHTML = !rHas ? ""
      : said ? "Only what you name comes from the reference. <b>The person stays the same.</b>"
      : "Name the feature and where it goes, or leave it empty to add <b>the feature shown in the reference</b> in the matching place.";
  }
  const ask = h("textarea", { class: "gx-field ask", spellcheck: "false", placeholder: ASK_PLAIN });
  ask.addEventListener("keydown", (e) => e.stopPropagation());
  ask.addEventListener("input", () => { setW("edit_text", ask.value); showAskHint(); });
  const clearAsk = ghostButton("Clear", () => { setW("edit_text", ""); refresh(); ask.focus(); }, "small");
  const eSize = h("b", {}, "—"), eMP = h("span", {}, "");
  const gensE = segmented(GENS.map((g) => ({ value: g, label: g })), W("generations")?.value || "1", (v) => { setW("generations", v); refresh(); });
  const gensHintE = h("div", { class: "hint" }, "");
  const editMain = h("div", { class: "gx-main off" },
    h("div", { class: "left" }, h("div", { class: "ewrap" },
      h("div", { class: "ecol" }, sectionHead("01", "Image to edit"), eCard),
      h("div", { class: "ecol" }, sectionHead("02", "Reference", h("span", { class: "opt" }, "optional")), rCard),
      h("div", { class: "ecol askcol" }, sectionHead("03", "What to change", clearAsk), ask, askHint))),
    h("div", { class: "side" },
      h("div", {}, sectionHead("04", "Output"), h("div", { class: "readout", style: { marginTop: "0" } }, eSize, h("div", { class: "meta" }, eMP)),
        h("div", { class: "hint" }, "Same size as the image you edit")),
      h("div", { class: "grow" }, sectionHead("05", "Kept unless you say so"),
        h("div", { class: "keeps" }, ["Face + identity", "Expression", "Hair + eye color", "Skin tone + texture", "Head angle + framing", "Background + light"].map((t) => h("span", {}, t)))),
      h("div", {}, sectionHead("06", "Generations"), gensE.el, gensHintE, runE)));
  body.append(createMain, editMain);

  // the Gallery's "Edit this" lands here; its Compare uses the image being edited
  node._gxAcceptEdit = async (img) => {
    const url = api.apiURL(`/view?filename=${encodeURIComponent(img.filename)}&type=${img.type || "output"}&subfolder=${encodeURIComponent(img.subfolder || "")}`);
    const blob = await (await fetch(url)).blob();
    const name = await upload(new File([blob], `ghostai_edit_${img.filename}`, { type: blob.type || "image/png" }), true);
    eShown = null;
    setW("mode", "edit");
    setEdit(name);
  };
  node._gxEditSource = () => {
    const name = W("edit_image")?.value || NONE;
    if (mode() !== "edit" || name === NONE) return null;
    const i = name.lastIndexOf("/");
    return { filename: i >= 0 ? name.slice(i + 1) : name, subfolder: i >= 0 ? name.slice(0, i) : "", type: "input" };
  };

  // ---------- state -> view
  function layoutFrame() {
    const [x, y] = W("aspect_ratio").value.split(":").map(Number);
    const pw = (preview.clientWidth || 264) - 60, ph = (preview.clientHeight || 200) - 50;
    const k = Math.min(pw / x, ph / y);
    frame.style.width = `${Math.round(x * k)}px`;
    frame.style.height = `${Math.round(y * k)}px`;
  }
  new ResizeObserver(() => layoutFrame()).observe(preview);

  function renderTags(c, has) {
    const i = c.i;
    const text = W(`${i}_other`).value || "";
    const custom = has && (c.customOpen || !!text.trim());
    const on = has ? TRAITS.filter(([k]) => !!W(`${i}_${k}`).value) : [];
    const sig = has ? on.map(([k]) => k).join(",") + (custom ? "|c" : "") : "-";
    if (sig !== c.sig) {
      c.tags.replaceChildren();
      if (has && !on.length && !custom) c.tags.append(h("span", { class: "none" }, "No tags — blends in everything the other tags don't cover"));
      for (const [k, label] of on) {
        const rm = h("button", { type: "button", title: "Remove tag" }, "×");
        rm.addEventListener("click", (e) => { e.stopPropagation(); setW(`${i}_${k}`, false); refresh(false); });
        c.tags.append(h("span", { class: "pill" }, label, rm));
      }
      if (custom) {
        const inp = h("input", { placeholder: "describe what to take from this photo…", value: text });
        inp.addEventListener("input", () => setW(`${i}_other`, inp.value));
        const rm = h("button", { type: "button", title: "Remove tag" }, "×");
        rm.addEventListener("click", (e) => { e.stopPropagation(); c.customOpen = false; setW(`${i}_other`, ""); refresh(false); });
        c.tags.append(h("span", { class: "pill custom" }, inp, rm));
        c.customInput = inp;
      } else c.customInput = null;
      c.sig = sig;
    } else if (c.customInput && document.activeElement !== c.customInput) c.customInput.value = text;
    if (c.focusCustom && c.customInput) { c.focusCustom = false; setTimeout(() => c.customInput?.focus(), 30); }
  }

  function refresh(full = true) {
    let used = 0;
    for (const c of cards) {
      const name = W(`image_${c.i}`).value || NONE, has = name !== NONE;
      if (c.shown !== name) {
        c.img.classList.remove("in");
        c.img.remove();
        if (has) {
          c.img.src = viewUrl(name);
          c.drop.prepend(c.img);
          if (c.img.complete && c.img.naturalWidth) requestAnimationFrame(() => c.img.classList.add("in"));
        }
        c.empty.style.display = has ? "none" : "";
        c.emptyTxt.textContent = "Drop photo";
        c.drop.classList.toggle("filled", has);
        c.up.textContent = has ? "Replace" : "Upload image";
        c.shown = name;
      }
      c.actions.classList.toggle("solo", !has);
      if (!has) c.close();
      renderTags(c, has);
      c.card.classList.toggle("live", has);
      if (has) used++;
    }
    refBadge.textContent = `${used} / ${SLOTS} refs`;
    refBadge.classList.toggle("dim", used === 0);
    if (!full) return;
    // header + mode
    if (document.activeElement !== nameIn) nameIn.value = W("name")?.value || "";
    showName();
    const m = mode();
    modeSeg.set(m);
    createMain.classList.toggle("off", m === "edit");
    editMain.classList.toggle("off", m !== "edit");
    // edit view
    const en = W("edit_image")?.value || NONE, eHas = en !== NONE;
    if (eShown !== en) {
      eImg.classList.remove("in"); eImg.remove();
      if (eHas) { eImg.src = viewUrl(en); eDrop.prepend(eImg); }
      eEmpty.style.display = eHas ? "none" : ""; eTxt.textContent = "Drop the image to edit";
      eDrop.classList.toggle("filled", eHas);
      eUp.textContent = eHas ? "Replace" : "Upload image";
      eShown = en;
    }
    eX.style.display = eHas ? "" : "none";
    eCard.classList.toggle("live", eHas);
    if (eHas && eImg.naturalWidth) {
      // Keep Detail hands the edit back at the original's resolution
      eSize.innerHTML = `${eImg.naturalWidth}<em>×</em>${eImg.naturalHeight}`;
      eMP.textContent = `${(eImg.naturalWidth * eImg.naturalHeight / 1e6).toFixed(1)} MP`;
    } else { eSize.textContent = "—"; eMP.textContent = ""; }
    const rn = W("edit_ref")?.value || NONE, rHas = rn !== NONE;
    if (rShown !== rn) {
      rImg.classList.remove("in"); rImg.remove();
      if (rHas) { rImg.src = viewUrl(rn); rDrop.prepend(rImg); }
      rEmpty.style.display = rHas ? "none" : ""; rTxt.textContent = "Drop a reference";
      rDrop.classList.toggle("filled", rHas);
      rUp.textContent = rHas ? "Replace" : "Upload reference";
      rShown = rn;
    }
    rX.style.display = rHas ? "" : "none";
    rCard.classList.toggle("live", rHas);
    rLink.classList.toggle("on", rHas && eHas);
    ask.placeholder = rHas ? ASK_REF : ASK_PLAIN;
    showAskHint();
    if (document.activeElement !== ask) ask.value = W("edit_text")?.value || "";
    const g = W("generations")?.value || "1";
    gens.set(g); gensE.set(g);
    const sv = Number(W("similarity")?.value ?? 70);
    if (document.activeElement !== simRange) simRange.value = String(sv);
    showSim(sv);
    gensHint.textContent = g === "1" ? "One render from the prompt" : `${g} different renders from the same prompt`;
    gensHintE.textContent = g === "1" ? "One edit" : `${g} different takes on the same edit`;
    const ar = W("aspect_ratio").value;
    aspBtns.forEach(([a, b]) => b.classList.toggle("on", a === ar));
    layoutFrame();
    ratioTag.textContent = ar;
    const [cw, chh] = canvasSize(ar, FIXED_MP);
    sizeOut.innerHTML = `${cw}<em>×</em>${chh}`;
    mpOut.textContent = `${(cw * chh / 1e6).toFixed(1)} MP`;
    if (document.activeElement !== notes) notes.value = W("extra").value || "";
  }

  const dom = node.addDOMWidget("ghostai_cards", "ghostai_cards", root, {
    serialize: false,
    getMinHeight: () => PANEL_H,
    getMaxHeight: () => PANEL_H,
  });
  // keep the panel where the old card widget sat (before "subject") so saved widget positions never shift
  const at = node.widgets.indexOf(dom), first = node.widgets.findIndex((w) => w.name === "subject");
  if (at > first && first >= 0) { node.widgets.splice(at, 1); node.widgets.splice(first, 0, dom); }

  node._gaiRefresh = refresh;
  node._gxBusy = (on) => {
    root.classList.toggle("busy", on);
    for (const b of [runC, runE]) { b.disabled = on; b.lastChild.textContent = on ? "Generating…" : "Run"; }
  };
  refresh();
  fitNode(node);
}

app.registerExtension({
  name: "GhostAI.FaceBuilder",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== "GhostAIFaceBuilder") return;
    const created = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const r = created?.apply(this, arguments);
      setup(this);
      return r;
    };
    const configured = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function () {
      const r = configured?.apply(this, arguments);
      setTimeout(() => { labelOutputs(this); fitNode(this); this._gaiRefresh?.(); }, 0);
      return r;
    };
  },
});
