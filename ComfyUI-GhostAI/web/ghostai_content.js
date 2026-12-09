// GhostAI Content Generator panel.
//   01 Character: pick a saved character (same folders as the Character Sheet) or upload its angles one by one into the
//      face / body rows. The section collapses to one line once everything is in.
//   02 Create: "From image" (a photo for inspiration: it's described in words, never copied, + an optional Outfit photo) or
//      "From prompt" (your own text). The frame picker on the right, with Images 1-4 and Create below it (like the
//      other GhostAI workflows); results land in the GhostAI Gallery.
// Real values live in hidden widgets (character, mode, scene_image, references, prompt, notes, aspect, generations, match).
//   From image rebuilds the photo from scratch with the character (studied in detail, then rendered new by H3; never
//   swapped). The "closeness" widget is unused and hidden.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { injectGhostTheme, h, ghostIcon, ghostPanel, sectionHead, segmented, hideWidget, ghostNodeChrome, dismissable } from "./ghost_ui.js";

const LABEL = {
  face_front: "Face front", face_3q_left: "Face 3/4 left", face_profile_left: "Profile left", face_3q_right: "Face 3/4 right",
  face_profile_right: "Profile right", body_front: "Body front", body_3q_left: "3/4 left", body_side_left: "Side left",
  body_3q_right: "3/4 right", body_side_right: "Side right", body_back: "Back", head_back: "Back of head",
};
const UPLOADS = ["face_front", "body_front"];
// the character's kept expressions (Character Sheet, Expressions page): the node shows H3 the one that fits the shot
const EXPR_LABEL = { expr_soft_smile: "Soft smile", expr_big_smile: "Big smile", expr_laugh: "Laughing", expr_smirk: "Smirk",
  expr_pout: "Pout", expr_sultry: "Sultry", expr_surprised: "Surprised", expr_tongue: "Tongue out" };
// the slots: two plain rows, each turning from the left side through the front to the right side (the back last)
const ROWS = { face: ["face_profile_left", "face_3q_left", "face_front", "face_3q_right", "face_profile_right", "head_back"],
  body: ["body_side_left", "body_3q_left", "body_front", "body_3q_right", "body_side_right", "body_back"] };
const ALL = Object.keys(LABEL);
// Only an Outfit reference is offered: pose, hair and the other tags made H3 copy the reference person (tested).
const OUTFIT_HINT = "Your character wears exactly this outfit (clothes, shoes and jewellery); the person in the photo is never copied.";
const ASPECTS = ["photo", "1:1", "4:5", "3:4", "2:3", "9:16", "16:9", "3:2"];
const AREA = 2048 * 2048;   // ~4 MP, same rounding as the node
const sizeFor = (w, h) => { const k = Math.sqrt(AREA / (w * h)); return [Math.max(32, Math.round(w * k / 32) * 32), Math.max(32, Math.round(h * k / 32) * 32)]; };
// From image renders at ~2 MP (multiple of 32) and restores at ~4 MP (multiple of 16), like ghostai_recreate.py
const snap = (w, h, area, m) => { const k = Math.sqrt(area / (w * h)); return [Math.max(m, Math.round(w * k / m) * m), Math.max(m, Math.round(h * k / m) * m)]; };
const exactSize = (w, h) => { const [a, b] = snap(w, h, 1448 * 1448, 32); return snap(a, b, 2048 * 2048, 16); };
const PANEL_W = 1180;
const H_OPEN = 1250, H_SHUT = 820;   // +60: Images and Create sit under the frame picker now

const ICONS = {
  people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><path d="M15.5 5.6a3 3 0 0 1 0 5.8M17.5 14.4c1.7.6 2.8 2.2 3 4.6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', chev: '<path d="M6 9l6 6 6-6"/>', check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
  trash: '<path d="M4.5 7h15M10 4h4M6.5 7l1 12.5h9l1-12.5M10 11v5.5M14 11v5.5"/>', up: '<path d="M12 20V9M7 13.5l5-5 5 5M5 4h14"/>',
  play: '<path d="M8 5.5v13l10-6.5z"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  photo: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-8 8"/>',
  text: '<path d="M5 6h14M5 11h14M5 16h9"/>',
};
const icon = (k, cls = "ico") => {
  const el = document.createElement("span");
  el.className = cls;
  el.innerHTML = `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
  return el;
};

const CSS = String.raw`
.gxct .ico{display:inline-block; flex:none; width:13px; height:13px; opacity:.85}
.gxct .gx-head{gap:14px}
.gxct .hbtn{display:flex; align-items:center; gap:8px; height:32px}
.gxct .hbtn:disabled{opacity:.35; cursor:default; box-shadow:none}
.gxct .nameIn{width:240px; height:34px; background:rgba(var(--gx-w-rgb),.02); border:1px solid var(--gx-line); border-radius:9px; color:var(--gx-ecto);
  font:600 14px/1 var(--gx-sans); padding:0 11px; outline:none; transition:border-color .25s, box-shadow .3s}
.gxct .nameIn:focus{border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gxct .path{font:500 10px/1.3 var(--gx-sans); color:var(--gx-faint); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:360px}
.gxct .path.warn{color:#ffb4a8}
.gxct .main{flex:1; display:flex; flex-direction:column; gap:16px; padding:14px 18px 18px; min-height:0}
/* menus */
.gxct .wrap{position:relative}
.gxct .menu{position:absolute; top:calc(100% + 8px); left:0; z-index:12; width:360px; max-height:440px; overflow:auto; padding:6px; border-radius:12px;
  border:1px solid var(--gx-line-3); background:rgba(var(--gx-bg-rgb),.97); box-shadow:0 12px 32px rgba(0,0,0,.6), var(--gx-glow-soft); display:none; flex-direction:column; gap:3px}
.gxct .menu.on{display:flex; animation:gx-materialize .2s var(--gx-ease)}
.gxct .menu .hd{padding:6px 8px 4px; font:600 9px/1 var(--gx-sans); letter-spacing:.14em; text-transform:uppercase; color:var(--gx-faint)}
.gxct .menu .sep{height:1px; margin:4px 6px; background:var(--gx-line)}
.gxct .menu .it{display:flex; align-items:center; gap:10px; min-height:46px; padding:5px 8px; border-radius:9px; cursor:pointer; color:var(--gx-text); font:600 11.5px/1.2 var(--gx-sans)}
.gxct .menu .it:hover{background:rgba(var(--gx-acc-rgb),.08)}
.gxct .menu .it.on{background:rgba(var(--gx-acc-rgb),.13); box-shadow:inset 0 0 0 1px var(--gx-line-3)}
.gxct .menu .it img, .gxct .menu .it .none{flex:none; width:36px; height:36px; border-radius:7px; object-fit:cover; object-position:50% 20%; border:1px solid var(--gx-line)}
.gxct .menu .it .none{display:flex; align-items:center; justify-content:center; border-style:dashed}
.gxct .menu .it .tx{display:flex; flex-direction:column; gap:4px; min-width:0}
.gxct .menu .it .tx span{overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.gxct .menu .it .tx small{font:600 8.5px/1.3 var(--gx-sans); letter-spacing:.08em; text-transform:uppercase; color:var(--gx-faint)}
.gxct .menu .it.add{color:var(--gx-ecto)} .gxct .menu .it.add .none{border-style:solid; border-color:var(--gx-line-3)}
.gxct .menu .it .del{margin-left:auto; flex:none; width:30px; height:30px; border-radius:8px; display:flex; align-items:center; justify-content:center; color:var(--gx-faint); opacity:0}
.gxct .menu .it:hover .del{opacity:1} .gxct .menu .it .del:hover{color:#ff7b7b; background:rgba(255,90,90,.12)}
.gxct .menu .empty{padding:8px 10px 10px; font:500 11px/1.4 var(--gx-sans); color:var(--gx-faint)}
/* 01 character */
.gxct .sec{border:1px solid var(--gx-line); border-radius:14px; background:rgba(var(--gx-w-rgb),.012); padding:12px 14px 14px}
.gxct .sechead{display:flex; align-items:center; gap:12px}
.gxct .sechead .gx-sec{flex:1; margin:0}
.gxct .count{font:600 10px/1 var(--gx-mono); letter-spacing:.08em; color:var(--gx-dim)}
.gxct .count b{color:var(--gx-ecto); font-weight:600}
.gxct .fold{display:flex; align-items:center; gap:6px; height:28px; padding:0 10px}
.gxct .fold .ico{transition:transform .25s var(--gx-ease)}
.gxct .sec.shut .fold .ico{transform:rotate(-90deg)}
.gxct .strip{display:none; gap:6px; align-items:center; margin-top:10px}
.gxct .sec.shut .strip{display:flex}
.gxct .strip img{width:34px; height:34px; border-radius:7px; object-fit:cover; object-position:50% 22%; border:1px solid var(--gx-line-2)}
.gxct .strip i{width:34px; height:34px; border-radius:7px; border:1px dashed var(--gx-line-2)}
.gxct .graph{display:flex; flex-direction:column; gap:14px; margin-top:12px}
.gxct .sec.shut .graph, .gxct .sec.shut .ghint{display:none}
.gxct .grow .glab{display:flex; align-items:center; gap:10px; margin-bottom:8px; font:600 9px/1 var(--gx-sans); letter-spacing:.28em; text-transform:uppercase; color:var(--gx-dim)}
.gxct .grow .glab::after{content:""; flex:1; height:1px; background:linear-gradient(90deg, var(--gx-line), transparent)}
.gxct .grow .glab b{font:600 10px/1 var(--gx-mono, ui-monospace, monospace); letter-spacing:.04em; color:var(--gx-text); opacity:.75}
.gxct .slots{display:flex; flex-wrap:wrap; gap:12px; justify-content:center}
.gxct .tile{position:relative; width:96px; border-radius:10px; overflow:hidden; background:var(--gx-deep); border:1px dashed var(--gx-line-2); cursor:pointer;
  transition:border-color .25s, box-shadow .3s, transform .2s var(--gx-ease)}
.gxct .tile:hover{transform:translateY(-2px); border-color:var(--gx-line-3)}
.gxct .tile.face{aspect-ratio:1/1} .gxct .tile.body{aspect-ratio:9/16}
.gxct .tile.has{border-style:solid; border-color:var(--gx-line-2)}
.gxct .tile.over{border-color:var(--gx-ecto); box-shadow:inset 0 0 30px rgba(var(--gx-glow-rgb),.2)}
.gxct .tile img{position:absolute; inset:0; width:100%; height:100%; object-fit:cover; object-position:50% 25%}
.gxct .tile .ph{position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:7px; padding:0 6px; text-align:center;
  font:600 8.5px/1.35 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase; color:var(--gx-faint)}
.gxct .tile .ph .ico{width:15px; height:15px; opacity:.6}
.gxct .tile .mark{position:absolute; left:6px; top:6px; width:18px; height:18px; border-radius:50%; display:flex; align-items:center; justify-content:center;
  background:var(--gx-ecto); color:var(--gx-bg); box-shadow:var(--gx-glow-soft)}
.gxct .tile .mark .ico{width:10px; height:10px; opacity:1}
.gxct .tile .ov{position:absolute; inset:0; display:flex; flex-direction:column; justify-content:flex-end; gap:3px; padding:8px;
  background:linear-gradient(180deg, transparent 40%, rgba(var(--gx-bg-rgb),.92)); opacity:0; transition:opacity .2s; pointer-events:none}
.gxct .tile:hover .ov{opacity:1}
.gxct .tile .ov b{font:600 10.5px/1.15 var(--gx-sans); color:var(--gx-ecto)}
.gxct .tile .ov span{font:600 8px/1.3 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase; color:var(--gx-dim)}
.gxct .tile.ex{width:84px}
.gxct .tile.ex .cap{position:absolute; left:0; right:0; bottom:0; padding:12px 6px 5px; font:600 9px/1.1 var(--gx-sans); color:var(--gx-ecto); text-align:center;
  background:linear-gradient(transparent, rgba(0,0,0,.7))}
.gxct .tile.ex:not(.has) .cap{color:var(--gx-faint); background:none}
.gxct .tile.ex:not(.has) img{display:none}
.gxct .grow .glab i{font:500 9px/1 var(--gx-sans); letter-spacing:.04em; text-transform:none; font-style:normal; color:var(--gx-faint)}
.gxct .tile.busy::after{content:""; position:absolute; inset:0; background:linear-gradient(100deg, transparent 30%, rgba(var(--gx-acc-rgb),.18) 50%, transparent 70%);
  background-size:250% 100%; animation:gxct-sh 1.2s linear infinite}
@keyframes gxct-sh{from{background-position:120% 0}to{background-position:-120% 0}}
.gxct .ghint{margin-top:10px; text-align:center; font:500 10.5px/1.4 var(--gx-sans); color:var(--gx-faint)}
/* 02 create */
.gxct .create{flex:1; min-height:0; display:flex; flex-direction:column}
.gxct .modes{width:380px}
.gxct .modes .gx-seg button{display:flex; align-items:center; justify-content:center; gap:7px}
.gxct .pane{display:none; flex:1; min-height:0; gap:32px; margin-top:22px}
.gxct .pane.on{display:flex}
.gxct .scene{position:relative; flex:none; width:290px; min-height:300px; border-radius:12px; border:1px dashed var(--gx-line-2); background:var(--gx-deep); overflow:hidden; cursor:pointer;
  transition:border-color .25s, box-shadow .3s}
.gxct .scene:hover{border-color:var(--gx-line-3)} .gxct .scene.has{border-style:solid}
.gxct .scene.over{border-color:var(--gx-ecto); box-shadow:inset 0 0 40px rgba(var(--gx-glow-rgb),.18)}
.gxct .scene:not(.has){border-color:var(--gx-ecto); box-shadow:0 0 22px rgba(var(--gx-acc2-rgb),.16)}
.gxct .scene img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain}
.gxct .scene .ph{position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; text-align:center; padding:0 26px}
.gxct .scene .ph .ico{width:22px; height:22px; color:var(--gx-ecto)}
.gxct .scene .ph b{font:600 14px/1.25 var(--gx-sans); color:var(--gx-ecto)}
.gxct .scene .ph span{font:500 11px/1.5 var(--gx-sans); color:var(--gx-dim)}
.gxct .scene .badge{position:absolute; left:10px; top:10px; padding:5px 8px; border-radius:6px; font:600 9px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase;
  color:var(--gx-ecto); background:rgba(var(--gx-bg-rgb),.75); border:1px solid var(--gx-line-2)}
.gxct .xbtn{position:absolute; right:8px; top:8px; z-index:3; width:26px; height:26px; border-radius:7px; display:flex; align-items:center; justify-content:center;
  color:var(--gx-dim); background:rgba(var(--gx-bg-rgb),.8); border:1px solid var(--gx-line-2); cursor:pointer}
.gxct .xbtn:hover{color:#ff7b7b} .gxct .xbtn .ico{width:13px; height:13px}
.gxct .side{flex:1; min-width:0; display:flex; flex-direction:column; gap:28px}
.gxct .blk{display:flex; flex-direction:column; gap:10px}
.gxct .lab{font:600 9.5px/1 var(--gx-sans); letter-spacing:.14em; text-transform:uppercase; color:var(--gx-faint)}
.gxct .lab em{font-style:normal; color:var(--gx-dim); letter-spacing:.04em; text-transform:none; font-weight:500}
.gxct .refs{display:grid; grid-template-columns:repeat(3,1fr); gap:10px}
.gxct .refs.one{grid-template-columns:1fr}
.gxct .refs.one .ref{flex-direction:row}
.gxct .refs.one .ref .pic{flex:0 0 140px; height:176px; border-bottom:0; border-right:1px solid var(--gx-line)}
.gxct .refs.one .ref .ctl{flex:1; min-width:0; justify-content:center; gap:10px; padding:14px 16px}
.gxct .ref{position:relative; display:flex; flex-direction:column; border-radius:11px; border:1px solid var(--gx-line); background:rgba(var(--gx-w-rgb),.015); overflow:hidden}
.gxct .ref .pic{position:relative; height:150px; background:var(--gx-deep); cursor:pointer; border-bottom:1px solid var(--gx-line)}
.gxct .ref .pic img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain}
.gxct .ref .pic .ph{position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:7px; font:600 9px/1.35 var(--gx-sans);
  letter-spacing:.1em; text-transform:uppercase; color:var(--gx-faint); text-align:center; padding:0 10px}
.gxct .ref .pic .ph .ico{width:15px; height:15px}
.gxct .ref .pic.over{box-shadow:inset 0 0 30px rgba(var(--gx-glow-rgb),.2)}
.gxct .ref .ctl{display:flex; flex-direction:column; gap:7px; padding:9px}
.gxct .ref.empty .ctl{opacity:.45; pointer-events:none}
.gxct .sel{appearance:none; height:30px; border-radius:8px; border:1px solid var(--gx-line-2); background:var(--gx-deep); color:var(--gx-ecto); padding:0 28px 0 10px;
  font:600 11px/1 var(--gx-sans); cursor:pointer; outline:none;
  background-image:linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%);
  background-position:calc(100% - 15px) 13px, calc(100% - 10px) 13px; background-size:5px 5px; background-repeat:no-repeat}
.gxct .sel option{background:#0b0d12; color:#e8eef7}
.gxct .inp{height:30px; border-radius:8px; border:1px solid var(--gx-line); background:rgba(var(--gx-w-rgb),.02); color:var(--gx-text); padding:0 10px;
  font:500 11px/1 var(--gx-sans); outline:none; min-width:0}
.gxct .inp:focus, .gxct .txt:focus{border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gxct .ref .hint{font:500 9.5px/1.35 var(--gx-sans); color:var(--gx-faint); min-height:13px}
.gxct .txt{flex:1; min-height:120px; resize:none; border-radius:11px; border:1px solid var(--gx-line-2); background:rgba(var(--gx-w-rgb),.02); color:var(--gx-text);
  padding:12px 14px; font:500 13px/1.55 var(--gx-sans); outline:none}
.gxct .pcol{flex:none; width:330px; display:flex; flex-direction:column; gap:10px}
.gxct .fcol{flex:none; width:310px; display:flex; flex-direction:column; gap:10px; min-height:0}
.gxct .fcol .lab.gap{margin-top:12px}
.gxct .match{display:flex; flex-direction:column; gap:8px; padding-bottom:4px}
.gxct .clorow{display:flex; align-items:baseline; justify-content:space-between; gap:10px}
.gxct .clorow b{font:300 22px/1 var(--gx-sans); color:var(--gx-ecto); font-variant-numeric:tabular-nums; text-shadow:0 0 14px rgba(var(--gx-glow-rgb),.3)}
.gxct .clorow span{font:600 9.5px/1.2 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase; color:var(--gx-dim)}
.gxct .clorange{appearance:none; -webkit-appearance:none; width:100%; height:4px; border-radius:4px; outline:none; cursor:pointer; margin:4px 0 0;
  background:linear-gradient(90deg, var(--gx-ecto) 0%, var(--gx-ecto) var(--p,50%), var(--gx-line-2) var(--p,50%), var(--gx-line-2) 100%)}
.gxct .clorange::-webkit-slider-thumb{-webkit-appearance:none; width:16px; height:16px; border-radius:50%; background:var(--gx-ecto); border:2px solid var(--gx-bg);
  box-shadow:0 0 0 1px var(--gx-ecto), var(--gx-glow); transition:transform .15s}
.gxct .clorange::-moz-range-thumb{width:14px; height:14px; border-radius:50%; background:var(--gx-ecto); border:2px solid var(--gx-bg); box-shadow:var(--gx-glow)}
.gxct .cloends{display:flex; justify-content:space-between; font:600 8.5px/1 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase; color:var(--gx-faint)}
.gxct .mhint{font:400 10.5px/1.45 var(--gx-sans); color:var(--gx-dim)}
.gxct .fcol.withmatch .asp{height:38px} .gxct .fcol.withmatch .preview{min-height:76px}
.gxct .aspects{display:grid; grid-template-columns:repeat(4,1fr); gap:8px}
.gxct .asp{appearance:none; cursor:pointer; height:64px; border-radius:10px; border:1px solid var(--gx-line); background:var(--gx-raise);
  display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; color:var(--gx-dim); font:600 11px/1 var(--gx-sans); letter-spacing:.05em;
  transition:border-color .25s var(--gx-ease), color .25s var(--gx-ease), box-shadow .35s var(--gx-ease), background .25s, transform .12s}
.gxct .asp i{display:block; border:1.5px solid currentColor; border-radius:2px; transition:box-shadow .3s}
.gxct .asp.on i{box-shadow:0 0 8px rgba(var(--gx-glow-rgb),.6)}
.gxct .asp i.ph{border-style:dashed}
.gxct .asp:hover{color:var(--gx-text); border-color:var(--gx-line-2)}
.gxct .asp:active{transform:scale(.96)}
.gxct .asp.on{color:var(--gx-ecto); border-color:var(--gx-line-3); background:rgba(var(--gx-acc-rgb),.06); box-shadow:var(--gx-glow-soft)}
.gxct .preview{position:relative; flex:1; min-height:110px; border-radius:11px; border:1px solid var(--gx-line); overflow:hidden; background-color:rgba(var(--gx-w-rgb),.012);
  background-image:radial-gradient(rgba(var(--gx-acc-rgb),.16) 1px, transparent 1.2px); background-size:12px 12px; background-position:6px 6px}
.gxct .preview .tag{position:absolute; font:600 9px/1 var(--gx-sans); letter-spacing:.1em; color:var(--gx-faint); text-transform:uppercase}
.gxct .preview .tag.tl{top:9px; left:10px} .gxct .preview .tag.br{bottom:9px; right:10px; color:var(--gx-ecto-2)}
.gxct .frame{position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); border:1.5px solid var(--gx-ecto); border-radius:3px;
  background:linear-gradient(180deg,rgba(var(--gx-acc-rgb),.07),rgba(var(--gx-acc-rgb),.02)); box-shadow:var(--gx-glow), inset 0 0 24px rgba(var(--gx-glow-rgb),.08);
  transition:width .55s var(--gx-ease), height .55s var(--gx-ease)}
.gxct .readout{display:flex; align-items:baseline; justify-content:space-between}
.gxct .readout b{font:300 19px/1 var(--gx-sans); color:var(--gx-ecto); font-variant-numeric:tabular-nums; text-shadow:0 0 14px rgba(var(--gx-glow-rgb),.3); white-space:nowrap}
.gxct .readout b em{font-style:normal; color:var(--gx-faint); font-size:13px; margin:0 5px}
.gxct .readout span{font:600 8.5px/1 var(--gx-sans); letter-spacing:.1em; color:var(--gx-dim); text-transform:uppercase}
.gxct .gens{width:100%}
.gxct .gens button{white-space:nowrap}
.gxct .gnhint{margin-top:-2px; font:600 9.5px/1.3 var(--gx-sans); letter-spacing:.08em; text-transform:uppercase; color:var(--gx-faint); text-align:left}
.gxct .runb{margin-top:6px; display:flex; align-items:center; justify-content:center; gap:9px; height:46px; width:100%; font-size:11.5px;
  color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxct .runb:hover{background:var(--gx-hi)} .gxct .runb .ico{width:14px; height:14px; opacity:1}
.gxct .runb:disabled{background:transparent; color:var(--gx-dim); border-color:var(--gx-line); box-shadow:none; cursor:default}
.gxct .runb.busy{position:relative; overflow:hidden}
.gxct .runb.busy::after{content:""; position:absolute; inset:0; background:linear-gradient(100deg, transparent 30%, rgba(var(--gx-acc-rgb),.25) 50%, transparent 70%);
  background-size:250% 100%; animation:gxct-sh 1.2s linear infinite}
.gxct .status{min-height:30px; font:500 11px/1.4 var(--gx-sans); color:var(--gx-faint); text-align:center}
.gxct .status.warn{color:#ffb4a8}
.gxct .modal{position:absolute; inset:0; z-index:20; display:none; align-items:center; justify-content:center; background:rgba(var(--gx-bg-rgb),.72); backdrop-filter:blur(3px)}
.gxct .modal.on{display:flex}
.gxct .modal .box{width:460px; padding:22px; border-radius:14px; border:1px solid var(--gx-line-3); background:var(--gx-panel); box-shadow:0 18px 50px rgba(0,0,0,.6)}
.gxct .modal .box b{display:block; font:600 16px/1.25 var(--gx-sans); color:var(--gx-ecto)}
.gxct .modal .box p{margin:10px 0 0; font:500 12px/1.55 var(--gx-sans); color:var(--gx-text)}
.gxct .modal .row{display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:18px}
.gxct .modal .row .gx-btn{height:38px}
.gxct .modal .row .go{color:#fff; background:#d9454a; border-color:#d9454a}
`;

const safeName = (n) => (n || "").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, " ").slice(0, 60) || "Character";
const parseRef = (v) => {
  const m = /^(.*?)(?:\s*\[(input|output|temp)\])?$/.exec(v || "");
  const path = m[1], type = m[2] || "input", i = path.lastIndexOf("/");
  return { filename: i >= 0 ? path.slice(i + 1) : path, subfolder: i >= 0 ? path.slice(0, i) : "", type };
};
const viewUrl = (r, v = "") => api.apiURL(`/view?filename=${encodeURIComponent(r.filename)}&type=${r.type || "output"}&subfolder=${encodeURIComponent(r.subfolder || "")}&v=${v}`);
// the character tiles show small cached JPEGs instead of the full PNGs (much faster to load)
const thumbUrl = (r, w, v = "") => api.apiURL(`/ghostai/thumb?filename=${encodeURIComponent(r.filename || "")}&type=${r.type || "output"}&subfolder=${encodeURIComponent(r.subfolder || "")}&w=${w}&v=${v}`);
const when = (m) => (m ? (m.slice(0, 10) === new Date().toISOString().slice(0, 10) ? m.slice(11, 16) : `${m.slice(5, 10).replace("-", "/")} ${m.slice(11, 16)}`) : "");
async function upload(file, extra = {}) {
  const body = new FormData();
  body.append("image", file);
  for (const [k, v] of Object.entries(extra)) body.append(k, v);
  const r = await api.fetchApi("/upload/image", { method: "POST", body });
  if (r.status !== 200) throw new Error(`upload failed (${r.status})`);
  const d = await r.json();
  return d.subfolder ? `${d.subfolder}/${d.name}` : d.name;
}
async function post(route, data) {
  const r = await api.fetchApi(route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}
const filePicker = (cb) => {
  const f = h("input", { type: "file", accept: "image/*", style: { display: "none" } });
  f.addEventListener("change", () => { if (f.files[0]) cb(f.files[0]); f.value = ""; });
  return f;
};
const droppable = (el, cb) => {
  el.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add("over"); });
  el.addEventListener("dragleave", () => el.classList.remove("over"));
  el.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); el.classList.remove("over"); const f = e.dataTransfer.files[0]; if (f) cb(f); });
};
const quiet = (el) => { el.addEventListener("keydown", (e) => e.stopPropagation()); return el; };

function setup(node) {
  injectGhostTheme();
  if (!document.getElementById("gxct-css")) document.head.appendChild(h("style", { id: "gxct-css" }, CSS));
  ghostNodeChrome(node);
  const W = (n) => node.widgets.find((x) => x.name === n);
  const setW = (n, v) => { const x = W(n); if (x) { x.value = v; x.callback?.(v); } };
  ["prompt_enhancer", "character", "mode", "scene_image", "references", "prompt", "notes", "aspect", "generations", "closeness"].forEach((n) => W(n) && hideWidget(W(n)));
  const exact = () => (W("mode").value || "recreate") === "recreate";
  node.properties = node.properties || {};

  let chars = [];
  let cur = null;          // the character shown: {name, files, canonical, updated} from /ghostai/characters
  let busyTiles = new Set();
  let running = false;
  const charJson = () => { try { return JSON.parse(W("character").value || "{}"); } catch { return {}; } };
  const curName = () => charJson().name || "";
  // only Outfit references are used now (older workflows may still hold other tags: those are ignored, like in the node)
  const refsOf = () => { try { const r = JSON.parse(W("references").value || "[]"); return Array.isArray(r) ? r.filter((x) => x && (x.tag || "outfit") === "outfit").slice(0, 1) : []; } catch { return []; } };
  const setRefs = (r) => setW("references", JSON.stringify(r));

  // ---------- frame + header
  const { root, body } = ghostPanel();
  root.classList.add("gxct");
  let noteText = "", noteT = null;
  const note = (t) => { noteText = t; clearTimeout(noteT); noteT = setTimeout(() => { noteText = ""; refresh(); }, 5000); refresh(); };
  const charBtn = h("button", { type: "button", class: "gx-btn hbtn", title: "Your saved characters" }, icon("people"), h("span", {}, "Characters"), icon("chev"));
  const charMenu = h("div", { class: "menu" });
  const nameIn = quiet(h("input", { class: "nameIn", spellcheck: "false", placeholder: "Pick or add a character", title: "Character name: type a new one and press Enter to rename" }));
  const path = h("span", { class: "path" }, "");
  body.append(h("div", { class: "gx-head" }, ghostIcon(), h("div", { class: "wrap" }, charBtn, charMenu), nameIn, path));

  // ---------- confirm dialog (deleting a character)
  const mTitle = h("b", {}, ""), mText = h("p", {}, "");
  const mCancel = h("button", { type: "button", class: "gx-btn" }, "Cancel"), mGo = h("button", { type: "button", class: "gx-btn go" }, "Delete character");
  const modal = h("div", { class: "modal" }, h("div", { class: "box" }, mTitle, mText, h("div", { class: "row" }, mCancel, mGo)));
  let onGo = null;
  const closeModal = () => { modal.classList.remove("on"); onGo = null; };
  mCancel.addEventListener("click", closeModal);
  mGo.addEventListener("click", () => { const fn = onGo; closeModal(); fn?.(); });
  modal.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") closeModal(); });

  // ---------- 01 character
  const tiles = {};
  function makeTile(k) {
    const kind = k.startsWith("body") ? "body" : "face";
    const img = h("img", { alt: "", draggable: "false" }), ph = h("div", { class: "ph" }), mark = h("span", { class: "mark" }, icon("check"));
    const ovS = h("span", {}, "");
    const picker = filePicker((f) => uploadAngle(k, f));
    const t = h("div", { class: `tile ${kind}`, title: LABEL[k] }, img, ph, mark, h("div", { class: "ov" }, h("b", {}, LABEL[k]), ovS), picker);
    t.addEventListener("click", () => picker.click());
    droppable(t, (f) => uploadAngle(k, f));
    tiles[k] = { t, img, ph, mark, ovS };
    return t;
  }
  const rowCount = {};
  const rowOf = (kind) => h("div", { class: `grow ${kind}` },
    h("div", { class: "glab" }, kind === "face" ? "Face" : "Body", (rowCount[kind] = h("b", {}, ""))),
    h("div", { class: "slots" }, ...ROWS[kind].map(makeTile)));
  // expressions: kept on the Character Sheet's Expressions page, or uploaded here (click or drop on a tile); an upload
  // counts as kept, so it's used straight away. The one that fits the shot is shown to the image model.
  const exprTiles = {};
  const exprRow = h("div", { class: "grow expr" },
    h("div", { class: "glab" }, "Expressions", (rowCount.expr = h("b", {}, "")), h("i", {}, "optional · click or drop a photo · the one that fits the shot is used")),
    h("div", { class: "slots" }, ...Object.entries(EXPR_LABEL).map(([k, lab]) => {
      const img = h("img", { alt: "", draggable: "false" }), ph = h("div", { class: "ph" }, icon("up"));
      const picker = filePicker((f) => uploadAngle(k, f));
      const t = h("div", { class: "tile face ex", title: lab }, img, ph, h("div", { class: "cap" }, lab), picker);
      t.addEventListener("click", () => picker.click());
      droppable(t, (f) => uploadAngle(k, f));
      exprTiles[k] = { t, img, ph };
      return t;
    })));
  const graph = h("div", { class: "graph" }, rowOf("face"), rowOf("body"), exprRow);
  const count = h("span", { class: "count" }, "");
  const foldBtn = h("button", { type: "button", class: "gx-btn fold", title: "Show or hide the angles" }, icon("chev"), h("span", {}, "Hide"));
  const strip = h("div", { class: "strip" });
  const ghint = h("div", { class: "ghint" }, "Click or drop an image on any angle. Face front and Body front matter most; the more angles, the better turned heads and bodies come out.");
  const charSec = h("div", { class: "sec" }, h("div", { class: "sechead" }, sectionHead("01", "Character"), count, foldBtn), strip, graph, ghint);
  foldBtn.addEventListener("click", () => { node.properties.gx_folded = !node.properties.gx_folded; refresh(); fitNode(); });

  // ---------- 02 create
  const modeSeg = segmented([{ value: "recreate", label: "From image" }, { value: "prompt", label: "From prompt" }], W("mode").value || "recreate",
    (v) => { setW("mode", v); refresh(); });
  modeSeg.el.classList.add("modes");
  [...modeSeg.el.querySelectorAll("button")].forEach((b, i) => b.prepend(icon(i ? "text" : "photo")));

  // from image: a photo for inspiration (described in words, never handed to the image model)
  const sceneImg = h("img", { alt: "", draggable: "false" });
  sceneImg.addEventListener("load", () => refresh());   // its shape drives the "Photo" frame
  const sceneHint = h("span", {}, "");
  const sceneTitle = h("b", {}, "");
  const scenePh = h("div", { class: "ph" }, icon("up"), sceneTitle, sceneHint);
  const sceneBadge = h("span", { class: "badge" }, "Inspiration");
  const sceneX = h("span", { class: "xbtn", title: "Remove" }, icon("x"));
  const scenePick = filePicker((f) => uploadScene(f));
  const scene = h("div", { class: "scene" }, sceneImg, scenePh, sceneBadge, sceneX, scenePick);
  scene.addEventListener("click", () => scenePick.click());
  sceneX.addEventListener("click", (e) => { e.stopPropagation(); setW("scene_image", ""); refresh(); });
  droppable(scene, (f) => uploadScene(f));

  // tagged references (both modes)
  const refEls = [0].map((i) => {
    const img = h("img", { alt: "", draggable: "false" });
    const ph = h("div", { class: "ph" }, icon("plus"), "Add an outfit photo");
    const x = h("span", { class: "xbtn", title: "Remove" }, icon("x"));
    const pick = filePicker((f) => uploadRef(i, f));
    const pic = h("div", { class: "pic" }, img, ph, x, pick);
    pic.addEventListener("click", () => pick.click());
    droppable(pic, (f) => uploadRef(i, f));
    const noteIn = quiet(h("input", { class: "inp", placeholder: "Note (optional), e.g. only the jacket", spellcheck: "false" }));
    const hint = h("div", { class: "hint" }, OUTFIT_HINT);
    const el = h("div", { class: "ref" }, pic, h("div", { class: "ctl" }, noteIn, hint));
    const edit = (fn) => { const r = refsOf(); while (r.length <= i) r.push(null); r[i] = r[i] ? fn({ ...r[i] }) : r[i]; setRefs(r.map((x) => x || { image: "", tag: "outfit", note: "" })); refresh(); };
    noteIn.addEventListener("change", () => edit((r) => ({ ...r, note: noteIn.value })));
    x.addEventListener("click", (e) => { e.stopPropagation(); edit((r) => ({ ...r, image: "" })); });
    return { el, img, ph, x, noteIn, hint };
  });
  const refsLab = h("div", { class: "lab" }, "Outfit ", h("em", {}, "· optional: a photo of the outfit to wear"));
  const refsBox = h("div", { class: "refs one" }, ...refEls.map((r) => r.el));
  const notesIn = quiet(h("input", { class: "inp", placeholder: "Notes (optional): small changes, e.g. “smiling with teeth”, “no glasses”", spellcheck: "false" }));
  notesIn.addEventListener("change", () => setW("notes", notesIn.value));
  // the frame picker (both tabs): ratio buttons, a live outline of the output and its exact size
  const aspBtns = ASPECTS.map((a) => {
    const [x, y] = a === "photo" ? [3, 4] : a.split(":").map(Number), sc = 22 / Math.max(x, y);
    const b = h("button", { type: "button", class: "asp", title: a === "photo" ? "The inspiration photo's own shape" : a },
      h("i", { class: a === "photo" ? "ph" : "", style: { width: `${Math.round(x * sc)}px`, height: `${Math.round(y * sc)}px` } }), a === "photo" ? "Photo" : a);
    b.dataset.a = a;
    b.addEventListener("click", () => { setW("aspect", a); refresh(); });
    return b;
  });
  const frame = h("div", { class: "frame" });
  const ratioTag = h("span", { class: "tag br" }, "");
  const preview = h("div", { class: "preview" }, h("span", { class: "tag tl" }, "Output"), frame, ratioTag);
  const sizeOut = h("b", {}, "—"), mpOut = h("span", {}, "4 MP");
  // how close the recreation stays to the photo (From image only): sets the re-render strength
  const cloVal = h("b", {}, "50"), cloLab = h("span", {}, "");
  const cloRange = h("input", { type: "range", class: "clorange", min: "0", max: "100", step: "5", value: "50",
    title: "How close the recreation stays to the photo" });
  const cloText = (v) => (v >= 75 ? "Very close" : v >= 40 ? "Close" : "Freer");
  const showClo = (v) => { cloVal.textContent = String(v); cloLab.textContent = cloText(v); cloRange.style.setProperty("--p", `${v}%`); };
  for (const ev of ["pointerdown", "mousedown", "keydown"]) cloRange.addEventListener(ev, (e) => e.stopPropagation());
  cloRange.addEventListener("input", () => { const v = Number(cloRange.value); setW("closeness", v); showClo(v); });
  const matchHint = h("div", { class: "mhint" }, "Higher keeps the photo's layout, light and pose tighter; lower lets more of your character's own body and look through.");
  const matchBox = h("div", { class: "match" }, h("div", { class: "lab" }, "Closeness to the photo"),
    h("div", { class: "clorow" }, cloVal, cloLab), cloRange, h("div", { class: "cloends" }, h("span", {}, "Freer"), h("span", {}, "Very close")), matchHint);
  const aspBox = h("div", { class: "aspects" }, ...aspBtns);
  const frameLab = h("div", { class: "lab" }, "Frame");
  const frameCol = h("div", { class: "fcol" }, matchBox, frameLab, aspBox, preview,
    h("div", { class: "readout" }, sizeOut, mpOut));
  new ResizeObserver(() => layoutFrame()).observe(preview);
  function outShape() {   // [ratio w, ratio h, label] of what will be rendered
    const a = W("aspect").value || "photo";   // From image too: "Photo" keeps the photo's shape, any other ratio reframes it
    if (a === "photo" || !ASPECTS.includes(a)) {
      if (W("mode").value === "recreate" && sceneImg.naturalWidth && W("scene_image").value) return [sceneImg.naturalWidth, sceneImg.naturalHeight, "Photo"];
      return [4, 5, W("mode").value === "recreate" ? "Photo" : "4:5"];
    }
    const [x, y] = a.split(":").map(Number);
    return [x, y, a];
  }
  function layoutFrame() {
    const [x, y, label] = outShape();
    const pw = (preview.clientWidth || 200) - 44, ph = (preview.clientHeight || 120) - 36;
    const k = Math.min(pw / x, ph / y);
    frame.style.width = `${Math.max(8, Math.round(x * k))}px`; frame.style.height = `${Math.max(8, Math.round(y * k))}px`;
    ratioTag.textContent = label;
    const [w, hh] = sizeFor(x, y);
    sizeOut.replaceChildren(String(w), h("em", {}, "×"), String(hh));
  }
  const recreatePane = h("div", { class: "pane" }, scene,
    h("div", { class: "side" }, h("div", { class: "blk" }, refsLab, refsBox), h("div", { class: "blk" }, h("div", { class: "lab" }, "Notes"), notesIn)));

  // from prompt
  const promptIn = quiet(h("textarea", { class: "txt", spellcheck: "false",
    placeholder: "Describe the image: where they are, what they wear and do, the light and the kind of photo.\nE.g. sitting at a café table in Paris, holding a coffee, beige trench coat, golden hour, candid phone photo" }));
  promptIn.addEventListener("change", () => setW("prompt", promptIn.value));
  promptIn.addEventListener("input", () => setW("prompt", promptIn.value));
  const refsBox2 = h("div", { class: "refs one" });
  const promptPane = h("div", { class: "pane" },
    h("div", { class: "pcol" }, h("div", { class: "lab" }, "Prompt"), promptIn),
    h("div", { class: "side" }, h("div", { class: "blk" }, h("div", { class: "lab" }, "Outfit ", h("em", {}, "· optional: a photo of the outfit to wear")), refsBox2)));

  const gens = segmented([1, 2, 3, 4].map((n) => ({ value: n, label: String(n) })), W("generations").value || 1,
    (v) => { setW("generations", v); refresh(); });
  const gensHint = h("div", { class: "gnhint" }, "");
  gens.el.classList.add("gens");
  const runBtn = h("button", { type: "button", class: "gx-btn runb" }, icon("play"), h("span", {}, "Create"));
  const status = h("div", { class: "status" }, "");
  runBtn.addEventListener("click", () => {
    const why = missing();
    if (why) return note(why);
    running = true; refresh();
    app.queuePrompt(0, 1);
  });
  // Images 1-4, Create and the status sit under the frame picker, like in the other GhostAI workflows
  frameCol.append(h("div", { class: "lab gap" }, "Images"), gens.el, gensHint, runBtn, status);
  const create = h("div", { class: "sec create" }, h("div", { class: "sechead" }, sectionHead("02", "Create"), modeSeg.el),
    recreatePane, promptPane);
  body.append(h("div", { class: "main" }, charSec, create), modal);

  // ---------- characters
  async function refreshList() { try { chars = await (await api.fetchApi("/ghostai/characters", { cache: "no-store" })).json(); } catch { chars = []; } }
  function useCharacter(c) {   // c: an entry of /ghostai/characters (or a new, empty one)
    cur = c;
    const angles = {};
    for (const [k, f] of Object.entries(c.files || {}))
      if (LABEL[k] || (EXPR_LABEL[k] && (c.kept || []).includes(k))) angles[k] = `${f.subfolder}/${f.filename} [output]`;
    setW("character", JSON.stringify({ name: c.name, angles }));
    refresh();
  }
  function adoptFromList() {
    const n = curName();
    const c = chars.find((x) => x.name === n);
    if (c) useCharacter(c);
    else if (n) useCharacter({ name: n, files: {} });
    else if (chars[0]) useCharacter(chars[0]);
    else refresh();
  }
  const isSaved = (n) => chars.some((c) => c.name === n);
  function switchTo(n) { closeMenus(); useCharacter(chars.find((c) => c.name === n) || { name: n, files: {} }); }
  function newCharacter() {
    let i = 1;
    while (chars.some((c) => c.name.toLowerCase() === `character ${i}`)) i++;
    switchTo(`Character ${i}`);
    node.properties.gx_folded = false; refresh(); fitNode();
    nameIn.focus(); nameIn.select();
  }
  nameIn.addEventListener("keydown", (e) => { if (e.key === "Enter") nameIn.blur(); if (e.key === "Escape") { nameIn.value = curName(); nameIn.blur(); } });
  nameIn.addEventListener("change", async () => {
    const old = curName(), nw = safeName(nameIn.value);
    nameIn.value = old;
    if (!nameIn.value.trim() && !nw) return;
    if (nw === old) return;
    if (chars.some((c) => c.name !== old && c.name.toLowerCase() === nw.toLowerCase())) return note(`"${nw}" already exists: pick it from Characters`);
    if (!isSaved(old)) { useCharacter({ name: nw, files: {} }); return; }
    try { const s = await post("/ghostai/character_rename", { old, new: nw }); await refreshList(); useCharacter(chars.find((c) => c.name === s.name) || s); }
    catch (err) { note(`Rename failed: ${err.message || err}`); }
  });
  function confirmDelete(n) {
    closeMenus();
    const c = chars.find((x) => x.name === n), cnt = Object.keys(c?.files || {}).length;
    mTitle.textContent = `Delete ${n}?`;
    mText.textContent = `${n} and ${cnt === 1 ? "its image" : `its ${cnt} images`} leave your characters (also in the Character Sheet). `
      + "They're moved to output/characters_deleted/ rather than erased, so they can be recovered from there.";
    onGo = async () => {
      try {
        await post("/ghostai/character_delete", { name: n });
        await refreshList();
        if (curName() === n) { if (chars[0]) switchTo(chars[0].name); else newCharacter(); } else refresh();
      } catch (err) { note(`Delete failed: ${err.message || err}`); }
    };
    modal.classList.add("on"); mCancel.focus();
  }
  const closeMenus = () => charMenu.classList.remove("on");
  // the menu closes on a click anywhere outside it (panel, canvas, other nodes) or on Escape
  const armMenu = dismissable(() => charMenu.classList.contains("on"), () => [charMenu, charBtn], closeMenus);
  charBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (charMenu.classList.contains("on")) return closeMenus();
    await refreshList();
    const add = h("div", { class: "it add" }, h("span", { class: "none" }, icon("plus")), h("div", { class: "tx" }, h("span", {}, "New character"), h("small", {}, "upload its angles here")));
    add.addEventListener("click", (ev) => { ev.stopPropagation(); newCharacter(); });
    const rows = chars.map((c) => {
      const del = h("span", { class: "del", title: `Delete ${c.name}` }, icon("trash"));
      del.addEventListener("click", (ev) => { ev.stopPropagation(); confirmDelete(c.name); });
      const n = Object.keys(c.files || {}).filter((k) => LABEL[k]).length;
      const ne = (c.kept || []).filter((k) => EXPR_LABEL[k] && c.files?.[k]).length;
      const el = h("div", { class: `it${c.name === curName() ? " on" : ""}` },
        c.files?.face_front ? h("img", { src: thumbUrl(c.files.face_front, 240, c.updated || ""), alt: "" }) : h("span", { class: "none" }),
        h("div", { class: "tx" }, h("span", {}, c.name), h("small", {}, `${n} of ${ALL.length} angles${ne ? ` · ${ne} expression${ne > 1 ? "s" : ""}` : ""}${c.updated ? ` · ${when(c.updated)}` : ""}`)), del);
      el.addEventListener("click", (ev) => { ev.stopPropagation(); switchTo(c.name); });
      return el;
    });
    charMenu.replaceChildren(h("div", { class: "hd" }, "Characters"), add, h("div", { class: "sep" }),
      ...(rows.length ? rows : [h("div", { class: "empty" }, "No saved characters yet. Make one in the Character Sheet, or add a new one and upload its angles.")]));
    charMenu.classList.add("on");
    armMenu();
  });

  // ---------- uploads
  async function uploadAngle(k, f) {
    if (!f?.type?.startsWith("image/")) return;
    let n = curName();
    if (!n) { newCharacter(); n = curName(); }
    busyTiles.add(k); refresh();
    try {
      let s;
      if (UPLOADS.includes(k)) s = await post("/ghostai/character_front", { name: n, key: k, ref: await upload(f) });
      else {
        await upload(new File([f], `${k}__incoming.png`, { type: f.type }), { type: "output", subfolder: `characters/${safeName(n)}`, overwrite: "true" });
        s = await post("/ghostai/character_slot", { name: n, key: k });
      }
      await refreshList();
      useCharacter(chars.find((c) => c.name === s.name) || s);
    } catch (err) { note(`Upload failed: ${err.message || err}`); }
    busyTiles.delete(k); refresh();
  }
  async function uploadScene(f) {
    if (!f?.type?.startsWith("image/")) return;
    try { setW("scene_image", await upload(f)); refresh(); } catch (err) { note(`Upload failed: ${err.message || err}`); }
  }
  async function uploadRef(i, f) {
    if (!f?.type?.startsWith("image/")) return;
    try {
      const name = await upload(f);
      const r = refsOf();
      while (r.length <= i) r.push({ image: "", tag: "outfit", note: "" });
      r[i] = { note: "", ...(r[i] || {}), tag: "outfit", image: name };
      setRefs(r); refresh();
    } catch (err) { note(`Upload failed: ${err.message || err}`); }
  }

  // ---------- state checks
  const angles = () => charJson().angles || {};
  function missing() {
    if (!angles().face_front) return "Add the character's Face front first (01 Character).";
    if (W("mode").value === "prompt") return (W("prompt").value || "").trim() ? "" : "Write a prompt first.";
    return W("scene_image").value ? "" : "Upload the photo to recreate first.";
  }
  node._gxBusy = (on) => { if (!on && running) { running = false; } refresh(); };
  node._gxContentDone = (info) => {
    running = false;
    if (info?.used) status.dataset.used = `Used ${info.used.map((k) => LABEL[k] || EXPR_LABEL[k] || k).join(" · ")}`;
    refresh();
  };
  // the Gallery compares results with the scene photo
  node._gxEditSource = () => {
    if (W("mode").value !== "recreate" || !W("scene_image").value) return null;
    return parseRef(W("scene_image").value);
  };

  // ---------- draw
  function setImg(el, src) {
    if (el._src === src) return;
    el._src = src;
    if (src) { el.style.display = ""; el.src = src; } else { el.removeAttribute("src"); el.style.display = "none"; }
  }
  function refresh() {
    const n = curName(), a = angles(), v = cur?.updated || "";
    if (document.activeElement !== nameIn) nameIn.value = n;
    path.textContent = noteText || (!n ? "" : isSaved(n) ? `Saved in output/characters/${n}/` : "New · saved once you upload an angle");
    path.classList.toggle("warn", !!noteText);
    const have = ALL.filter((k) => a[k]);
    count.replaceChildren(h("b", {}, String(have.length)), ` of ${ALL.length} angles`);
    for (const [k, t] of Object.entries(tiles)) {
      const src = a[k] ? thumbUrl(parseRef(a[k]), 480, v) : null;
      setImg(t.img, src);
      t.t.className = `tile ${k.startsWith("body") ? "body" : "face"}${src ? " has" : ""}${busyTiles.has(k) ? " busy" : ""}`;
      t.mark.style.display = src ? "" : "none";
      t.ph.replaceChildren(...(src ? [] : [icon("up"), LABEL[k]]));
      t.ovS.textContent = src ? "Click to replace" : "Click to upload";
    }
    for (const [k, t] of Object.entries(exprTiles)) {
      const src = a[k] ? thumbUrl(parseRef(a[k]), 480, v) : null;
      setImg(t.img, src);
      t.t.className = `tile face ex${src ? " has" : ""}${busyTiles.has(k) ? " busy" : ""}`;
      t.ph.style.display = src ? "none" : "";
      t.t.title = `${EXPR_LABEL[k]}: ${src ? "click or drop to replace" : "click or drop a photo of this expression"}`;
    }
    rowCount.expr.textContent = `${Object.keys(EXPR_LABEL).filter((k) => a[k]).length}/${Object.keys(EXPR_LABEL).length}`;
    for (const [kind, ks] of Object.entries(ROWS)) rowCount[kind].textContent = `${ks.filter((k) => a[k]).length}/${ks.length}`;
    const folded = !!node.properties.gx_folded;
    charSec.classList.toggle("shut", folded);
    foldBtn.lastChild.textContent = folded ? "Show" : "Hide";
    strip.replaceChildren(...ALL.map((k) => (a[k] ? h("img", { src: thumbUrl(parseRef(a[k]), 160, v), alt: "", title: LABEL[k] }) : h("i", { title: `${LABEL[k]} missing` }))));

    const mode = W("mode").value || "recreate";
    modeSeg.set(mode);
    recreatePane.classList.toggle("on", mode === "recreate");
    promptPane.classList.toggle("on", mode === "prompt");
    // the reference cards live in whichever pane is showing
    (mode === "prompt" ? refsBox2 : refsBox).append(...refEls.map((r) => r.el));
    (mode === "prompt" ? promptPane : recreatePane).append(frameCol);   // the frame picker sits on the right of either tab
    const ex = exact();
    matchBox.style.display = "none";   // the old Closeness slider (img2img) is not used any more
    if (document.activeElement !== cloRange) { const v = Number(W("closeness")?.value ?? 50); cloRange.value = String(v); showClo(v); }
    frameCol.classList.toggle("withmatch", false);
    aspBox.style.display = "";
    frameLab.textContent = ex && (W("aspect").value || "photo") === "photo" ? "Frame · the photo's own" : "Frame";
    sceneTitle.textContent = "Upload the photo to recreate";
    sceneHint.textContent = "It's studied in extreme detail and rebuilt from scratch with your character: same pose, expression, outfit, place, light and camera. Nothing from the photo is pasted or swapped.";
    sceneBadge.textContent = "Recreate";
    const sv = W("scene_image").value;
    setImg(sceneImg, sv ? viewUrl(parseRef(sv)) : null);
    scene.classList.toggle("has", !!sv);
    scenePh.style.display = sv ? "none" : "";
    sceneX.style.display = sv ? "" : "none";
    const rs = refsOf();
    refEls.forEach((r, i) => {
      const x = rs[i] || { image: "", tag: "outfit", note: "" };
      setImg(r.img, x.image ? viewUrl(parseRef(x.image)) : null);
      r.ph.style.display = x.image ? "none" : "";
      r.x.style.display = x.image ? "" : "none";
      r.el.classList.toggle("empty", !x.image);
      if (document.activeElement !== r.noteIn) r.noteIn.value = x.note || "";
    });
    if (document.activeElement !== notesIn) notesIn.value = W("notes").value || "";
    if (document.activeElement !== promptIn) promptIn.value = W("prompt").value || "";
    const asp = ASPECTS.includes(W("aspect").value) ? W("aspect").value : "photo";
    aspBtns.forEach((b) => {
      b.style.display = b.dataset.a === "photo" && mode === "prompt" ? "none" : "";
      b.classList.toggle("on", b.dataset.a === asp || (mode === "prompt" && asp === "photo" && b.dataset.a === "4:5"));
    });
    layoutFrame();
    gens.set(W("generations").value || 1);
    const g = Number(W("generations").value || 1);
    gensHint.textContent = g === 1 ? "One take" : `${g} different takes · keep the best`;

    const why = missing();
    runBtn.disabled = running;
    runBtn.classList.toggle("busy", running);
    runBtn.lastChild.textContent = running ? "Creating…" : W("generations").value > 1 ? `Create ${W("generations").value} images` : "Create";
    status.textContent = running ? (ex ? "Studying the photo, then building it from scratch"
      : "Rendering") : why || status.dataset.used || "";
    status.classList.toggle("warn", !running && !!why);
  }

  const panelH = () => (node.properties.gx_folded ? H_SHUT : H_OPEN);
  node.addDOMWidget("ghostai_panel", "ghostai_panel", root, { serialize: false, getMinHeight: panelH, getMaxHeight: panelH });
  function fitNode() { requestAnimationFrame(() => node.setSize([Math.max(PANEL_W, node.size[0]), node.computeSize()[1]])); app.graph?.setDirtyCanvas(true, true); }
  node._gxFit = fitNode;
  node._gxRefresh = () => { refreshList().then(adoptFromList); };
  refreshList().then(adoptFromList);
  refresh();
  node.setSize([Math.max(PANEL_W, node.size[0]), node.computeSize()[1]]);
}

app.registerExtension({
  name: "GhostAI.Content",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== "GhostAIContent") return;
    const created = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () { const r = created?.apply(this, arguments); setup(this); return r; };
    const executed = nodeType.prototype.onExecuted;
    nodeType.prototype.onExecuted = function (msg) { const r = executed?.apply(this, arguments); this._gxContentDone?.(msg?.gx_content?.[0]); return r; };
    const configured = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function () {
      const r = configured?.apply(this, arguments);
      setTimeout(() => { this._gxRefresh?.(); this._gxFit?.(); }, 0);
      return r;
    };
  },
});
