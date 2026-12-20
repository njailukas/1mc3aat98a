// GhostAI Free · Prompt to Image: three nodes instead of one panel (2026-12-12).
//   GhostAI Character (Free): pick a saved character (output/characters) or upload its angles and expressions.
//   GhostAI Frame (Free):     the ratio picker with a live outline of the output and its exact size.
//   GhostAI Prompt to Image (Free): the prompt (Enhance / Undo), an optional outfit photo, Images 1-4 and Create. It takes
//     the other two through links and writes H3's conditioning; the workflow's own nodes (Load LoRA, Seed, Sampler, VAE
//     Decode) render it and the results land in the GhostAI Gallery. Images N = N queued runs, each with a new seed.
// Real values live in hidden widgets: character (Character), aspect (Frame), prompt / references (Prompt); the number of
// images is the Prompt node's property gx_images.
// Written by hand for the free pack (build_free_pack.py copies it); the rendering itself is the full pack's.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { injectGhostTheme, h, ghostIcon, ghostPanel, sectionHead, segmented, hideWidget, ghostNodeChrome, dismissable } from "./ghost_ui.js";

const LABEL = {
  face_front: "Face front", face_3q_left: "Face 3/4 left", face_profile_left: "Profile left", face_3q_right: "Face 3/4 right",
  face_profile_right: "Profile right", body_front: "Body front", body_3q_left: "3/4 left", body_side_left: "Side left",
  body_3q_right: "3/4 right", body_side_right: "Side right", body_back: "Back", head_back: "Back of head",
};
const UPLOADS = ["face_front", "body_front"];
const EXPR_LABEL = { expr_soft_smile: "Soft smile", expr_big_smile: "Big smile", expr_laugh: "Laughing", expr_smirk: "Smirk",
  expr_pout: "Pout", expr_sultry: "Sultry", expr_surprised: "Surprised", expr_tongue: "Tongue out" };
const ROWS = { face: ["face_profile_left", "face_3q_left", "face_front", "face_3q_right", "face_profile_right", "head_back"],
  body: ["body_side_left", "body_3q_left", "body_front", "body_3q_right", "body_side_right", "body_back"] };
const ALL = Object.keys(LABEL);
const OUTFIT_HINT = "Your character wears exactly this outfit (clothes, shoes and jewellery); the person in the photo is never copied.";
const ASPECTS = ["1:1", "4:5", "3:4", "2:3", "9:16", "16:9", "3:2"];
const AREA = 2432 * 3264;   // ~8 MP, the Candid LoRA author's H3 size (3:4 = 2432 x 3264); same rounding as the node
const sizeFor = (w, h) => { const k = Math.sqrt(AREA / (w * h)); return [Math.max(32, Math.round(w * k / 32) * 32), Math.max(32, Math.round(h * k / 32) * 32)]; };

// node sizes (fixed, so nothing is measured while a node resizes)
const CHAR_W = 1180, CHAR_OPEN = 640, CHAR_SHUT = 196;
const FRAME_W = 420, FRAME_H = 620, ASP_H = 78, ASP_ICON = 28, PREVIEW_H = 230;   // FRAME_H: PROMPT_H + the Prompt node's extra input rows (clip, vae, character, frame), so the bottoms line up
const PROMPT_W = 740, PROMPT_H = 560;

const ICONS = {
  people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><path d="M15.5 5.6a3 3 0 0 1 0 5.8M17.5 14.4c1.7.6 2.8 2.2 3 4.6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', chev: '<path d="M6 9l6 6 6-6"/>', check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
  trash: '<path d="M4.5 7h15M10 4h4M6.5 7l1 12.5h9l1-12.5M10 11v5.5M14 11v5.5"/>', up: '<path d="M12 20V9M7 13.5l5-5 5 5M5 4h14"/>',
  play: '<path d="M8 5.5v13l10-6.5z"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  spark: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
  undo: '<path d="M9 7L4.5 11.5 9 16"/><path d="M5 11.5h9.5a5 5 0 0 1 0 10H12"/>',
};
const icon = (k, cls = "ico") => {
  const el = document.createElement("span");
  el.className = cls;
  el.innerHTML = `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
  return el;
};

const CSS = String.raw`
.gxfr .ico{display:inline-block; flex:none; width:13px; height:13px; opacity:.85}
.gxfr .gx-head{gap:14px}
.gxfr .hbtn{display:flex; align-items:center; gap:8px; height:32px}
.gxfr .nameIn{width:240px; height:34px; background:rgba(var(--gx-w-rgb),.02); border:1px solid var(--gx-line); border-radius:9px; color:var(--gx-ecto);
  font:600 14px/1 var(--gx-sans); padding:0 11px; outline:none; transition:border-color .25s, box-shadow .3s}
.gxfr .nameIn:focus{border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gxfr .path{font:500 10px/1.3 var(--gx-sans); color:var(--gx-faint); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:360px}
.gxfr .path.warn{color:#ffb4a8}
.gxfr .main{flex:1; display:flex; flex-direction:column; gap:16px; padding:14px 18px 18px; min-height:0}
.gxfr .wrap{position:relative}
.gxfr .menu{position:absolute; top:calc(100% + 8px); left:0; z-index:12; width:360px; max-height:440px; overflow:auto; padding:6px; border-radius:12px;
  border:1px solid var(--gx-line-3); background:rgba(var(--gx-bg-rgb),.97); box-shadow:0 12px 32px rgba(0,0,0,.6), var(--gx-glow-soft); display:none; flex-direction:column; gap:3px}
.gxfr .menu.on{display:flex; animation:gx-materialize .2s var(--gx-ease)}
.gxfr .menu .hd{padding:6px 8px 4px; font:600 9px/1 var(--gx-sans); letter-spacing:.14em; text-transform:uppercase; color:var(--gx-faint)}
.gxfr .menu .sep{height:1px; margin:4px 6px; background:var(--gx-line)}
.gxfr .menu .it{display:flex; align-items:center; gap:10px; min-height:46px; padding:5px 8px; border-radius:9px; cursor:pointer; color:var(--gx-text); font:600 11.5px/1.2 var(--gx-sans)}
.gxfr .menu .it:hover{background:rgba(var(--gx-acc-rgb),.08)}
.gxfr .menu .it.on{background:rgba(var(--gx-acc-rgb),.13); box-shadow:inset 0 0 0 1px var(--gx-line-3)}
.gxfr .menu .it img, .gxfr .menu .it .none{flex:none; width:36px; height:36px; border-radius:7px; object-fit:cover; object-position:50% 20%; border:1px solid var(--gx-line)}
.gxfr .menu .it .none{display:flex; align-items:center; justify-content:center; border-style:dashed}
.gxfr .menu .it .tx{display:flex; flex-direction:column; gap:4px; min-width:0}
.gxfr .menu .it .tx span{overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.gxfr .menu .it .tx small{font:600 8.5px/1.3 var(--gx-sans); letter-spacing:.08em; text-transform:uppercase; color:var(--gx-faint)}
.gxfr .menu .it.add{color:var(--gx-ecto)} .gxfr .menu .it.add .none{border-style:solid; border-color:var(--gx-line-3)}
.gxfr .menu .it .del{margin-left:auto; flex:none; width:30px; height:30px; border-radius:8px; display:flex; align-items:center; justify-content:center; color:var(--gx-faint); opacity:0}
.gxfr .menu .it:hover .del{opacity:1} .gxfr .menu .it .del:hover{color:#ff7b7b; background:rgba(255,90,90,.12)}
.gxfr .menu .empty{padding:8px 10px 10px; font:500 11px/1.4 var(--gx-sans); color:var(--gx-faint)}
.gxfr .sec{border:1px solid var(--gx-line); border-radius:14px; background:rgba(var(--gx-w-rgb),.012); padding:12px 14px 14px}
.gxfr .sec.grow1{flex:1; min-height:0; display:flex; flex-direction:column}
.gxfr .sechead{display:flex; align-items:center; gap:12px}
.gxfr .sechead .gx-sec{flex:1; margin:0}
.gxfr .count{font:600 10px/1 var(--gx-mono); letter-spacing:.08em; color:var(--gx-dim)}
.gxfr .count b{color:var(--gx-ecto); font-weight:600}
.gxfr .fold{display:flex; align-items:center; gap:6px; height:28px; padding:0 10px}
.gxfr .fold .ico{transition:transform .25s var(--gx-ease)}
.gxfr .sec.shut .fold .ico{transform:rotate(-90deg)}
.gxfr .strip{display:none; gap:6px; align-items:center; margin-top:10px}
.gxfr .sec.shut .strip{display:flex}
.gxfr .strip img{width:34px; height:34px; border-radius:7px; object-fit:cover; object-position:50% 22%; border:1px solid var(--gx-line-2)}
.gxfr .strip i{width:34px; height:34px; border-radius:7px; border:1px dashed var(--gx-line-2)}
.gxfr .graph{display:flex; flex-direction:column; gap:14px; margin-top:12px}
.gxfr .sec.shut .graph, .gxfr .sec.shut .ghint{display:none}
.gxfr .grow .glab{display:flex; align-items:center; gap:10px; margin-bottom:8px; font:600 9px/1 var(--gx-sans); letter-spacing:.28em; text-transform:uppercase; color:var(--gx-dim)}
.gxfr .grow .glab::after{content:""; flex:1; height:1px; background:linear-gradient(90deg, var(--gx-line), transparent)}
.gxfr .grow .glab b{font:600 10px/1 var(--gx-mono, ui-monospace, monospace); letter-spacing:.04em; color:var(--gx-text); opacity:.75}
.gxfr .grow .glab i{font:500 9px/1 var(--gx-sans); letter-spacing:.04em; text-transform:none; font-style:normal; color:var(--gx-faint)}
.gxfr .slots{display:flex; flex-wrap:wrap; gap:12px; justify-content:center}
.gxfr .tile{position:relative; width:96px; border-radius:10px; overflow:hidden; background:var(--gx-deep); border:1px dashed var(--gx-line-2); cursor:pointer;
  transition:border-color .25s, box-shadow .3s, transform .2s var(--gx-ease)}
.gxfr .tile:hover{transform:translateY(-2px); border-color:var(--gx-line-3)}
.gxfr .tile.face{aspect-ratio:1/1} .gxfr .tile.body{aspect-ratio:9/16}
.gxfr .tile.has{border-style:solid; border-color:var(--gx-line-2)}
.gxfr .tile.over{border-color:var(--gx-ecto); box-shadow:inset 0 0 30px rgba(var(--gx-glow-rgb),.2)}
.gxfr .tile img{position:absolute; inset:0; width:100%; height:100%; object-fit:cover; object-position:50% 25%}
.gxfr .tile .ph{position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:7px; padding:0 6px; text-align:center;
  font:600 8.5px/1.35 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase; color:var(--gx-faint)}
.gxfr .tile .ph .ico{width:15px; height:15px; opacity:.6}
.gxfr .tile .mark{position:absolute; left:6px; top:6px; width:18px; height:18px; border-radius:50%; display:flex; align-items:center; justify-content:center;
  background:var(--gx-ecto); color:var(--gx-bg); box-shadow:var(--gx-glow-soft)}
.gxfr .tile .mark .ico{width:10px; height:10px; opacity:1}
.gxfr .tile .ov{position:absolute; inset:0; display:flex; flex-direction:column; justify-content:flex-end; gap:3px; padding:8px;
  background:linear-gradient(180deg, transparent 40%, rgba(var(--gx-bg-rgb),.92)); opacity:0; transition:opacity .2s; pointer-events:none}
.gxfr .tile:hover .ov{opacity:1}
.gxfr .tile .ov b{font:600 10.5px/1.15 var(--gx-sans); color:var(--gx-ecto)}
.gxfr .tile .ov span{font:600 8px/1.3 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase; color:var(--gx-dim)}
.gxfr .tile.ex{width:84px}
.gxfr .tile.ex .cap{position:absolute; left:0; right:0; bottom:0; padding:12px 6px 5px; font:600 9px/1.1 var(--gx-sans); color:var(--gx-ecto); text-align:center;
  background:linear-gradient(transparent, rgba(0,0,0,.7))}
.gxfr .tile.ex:not(.has) .cap{color:var(--gx-faint); background:none}
.gxfr .tile.ex:not(.has) img{display:none}
.gxfr .tile.busy::after{content:""; position:absolute; inset:0; background:linear-gradient(100deg, transparent 30%, rgba(var(--gx-acc-rgb),.18) 50%, transparent 70%);
  background-size:250% 100%; animation:gxfr-sh 1.2s linear infinite}
@keyframes gxfr-sh{from{background-position:120% 0}to{background-position:-120% 0}}
.gxfr .ghint{margin-top:10px; text-align:center; font:500 10.5px/1.4 var(--gx-sans); color:var(--gx-faint)}
.gxfr .lab{font:600 9.5px/1 var(--gx-sans); letter-spacing:.14em; text-transform:uppercase; color:var(--gx-faint)}
.gxfr .lab em{font-style:normal; color:var(--gx-dim); letter-spacing:.04em; text-transform:none; font-weight:500}
.gxfr .lab.gap{margin-top:6px}
.gxfr .xbtn{position:absolute; right:8px; top:8px; z-index:3; width:26px; height:26px; border-radius:7px; display:flex; align-items:center; justify-content:center;
  color:var(--gx-dim); background:rgba(var(--gx-bg-rgb),.8); border:1px solid var(--gx-line-2); cursor:pointer}
.gxfr .xbtn:hover{color:#ff7b7b} .gxfr .xbtn .ico{width:13px; height:13px}
/* prompt */
.gxfr .pbody{flex:1; min-height:0; display:flex; gap:22px; margin-top:16px}
.gxfr .pcol{flex:1; min-width:0; display:flex; flex-direction:column; gap:10px}
.gxfr .ocol{flex:none; width:236px; display:flex; flex-direction:column; gap:10px}
.gxfr .labrow{display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:26px}
.gxfr .labrow .acts{display:flex; align-items:center; gap:6px}
.gxfr .enh{height:26px; padding:0 11px; gap:6px; display:flex; align-items:center; font-size:11px; font-weight:600; white-space:nowrap}
.gxfr .enh.busy{opacity:.75; cursor:progress}
.gxfr .enh .ico{width:12px; height:12px}
.gxfr .undo{height:26px; padding:0 8px; display:none; align-items:center; gap:5px; font-size:10.5px}
.gxfr .undo.on{display:flex}
.gxfr .txt{flex:1; min-height:120px; resize:none; border-radius:11px; border:1px solid var(--gx-line-2); background:rgba(var(--gx-w-rgb),.02); color:var(--gx-text);
  padding:12px 14px; font:500 13px/1.55 var(--gx-sans); outline:none}
.gxfr .txt.enhancing{opacity:.55}
.gxfr .inp{height:30px; border-radius:8px; border:1px solid var(--gx-line); background:rgba(var(--gx-w-rgb),.02); color:var(--gx-text); padding:0 10px;
  font:500 11px/1 var(--gx-sans); outline:none; min-width:0}
.gxfr .inp:focus, .gxfr .txt:focus{border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gxfr .ref{position:relative; flex:1; min-height:0; display:flex; flex-direction:column; border-radius:11px; border:1px solid var(--gx-line); background:rgba(var(--gx-w-rgb),.015); overflow:hidden}
.gxfr .ref .pic{position:relative; flex:1; min-height:0; background:var(--gx-deep); cursor:pointer; border-bottom:1px solid var(--gx-line)}
.gxfr .ref .pic img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain}
.gxfr .ref .pic .ph{position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:7px; font:600 9px/1.35 var(--gx-sans);
  letter-spacing:.1em; text-transform:uppercase; color:var(--gx-faint); text-align:center; padding:0 10px}
.gxfr .ref .pic .ph .ico{width:15px; height:15px}
.gxfr .ref .pic.over{box-shadow:inset 0 0 30px rgba(var(--gx-glow-rgb),.2)}
.gxfr .ref .ctl{flex:none; display:flex; flex-direction:column; gap:7px; padding:10px}
.gxfr .ref.empty .ctl{opacity:.45; pointer-events:none}
.gxfr .ref .hint{font:500 9.5px/1.35 var(--gx-sans); color:var(--gx-faint)}
.gxfr .runrow{flex:none; display:grid; grid-template-columns:236px 1fr; gap:22px; align-items:end; margin-top:16px}
.gxfr .runrow.three{grid-template-columns:176px 250px 1fr; gap:18px}
.gxfr .gcol{display:flex; flex-direction:column; gap:8px}
.gxfr .gens{width:100%} .gxfr .gens button{white-space:nowrap}
.gxfr .gnhint{font:600 9.5px/1.3 var(--gx-sans); letter-spacing:.08em; text-transform:uppercase; color:var(--gx-faint)}
.gxfr .runb{display:flex; align-items:center; justify-content:center; gap:9px; height:46px; width:100%; font-size:11.5px;
  color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxfr .runb:hover{background:var(--gx-hi)} .gxfr .runb .ico{width:14px; height:14px; opacity:1}
.gxfr .runb:disabled{background:transparent; color:var(--gx-dim); border-color:var(--gx-line); box-shadow:none; cursor:default}
.gxfr .runb.busy{position:relative; overflow:hidden}
.gxfr .runb.busy::after{content:""; position:absolute; inset:0; background:linear-gradient(100deg, transparent 30%, rgba(var(--gx-acc-rgb),.25) 50%, transparent 70%);
  background-size:250% 100%; animation:gxfr-sh 1.2s linear infinite}
.gxfr .status{flex:none; min-height:18px; margin-top:10px; font:500 11px/1.4 var(--gx-sans); color:var(--gx-faint); text-align:center}
.gxfr .status.warn{color:#ffb4a8}
/* frame */
.gxfr .fbody{display:flex; flex-direction:column; gap:12px; margin-top:16px}
.gxfr .aspects{display:grid; grid-template-columns:repeat(4,1fr); gap:9px}
.gxfr .asp{appearance:none; cursor:pointer; height:${ASP_H}px; border-radius:12px; border:1px solid var(--gx-line); background:var(--gx-raise);
  display:flex; flex-direction:column; align-items:center; justify-content:center; gap:9px; color:var(--gx-dim); font:600 12.5px/1 var(--gx-sans); letter-spacing:.05em;
  transition:border-color .25s var(--gx-ease), color .25s var(--gx-ease), box-shadow .35s var(--gx-ease), background .25s, transform .12s}
.gxfr .asp i{display:block; border:2px solid currentColor; border-radius:3px; transition:box-shadow .3s}
.gxfr .asp.on i{box-shadow:0 0 8px rgba(var(--gx-glow-rgb),.6)}
.gxfr .asp:hover{color:var(--gx-text); border-color:var(--gx-line-2)}
.gxfr .asp:active{transform:scale(.96)}
.gxfr .asp.on{color:var(--gx-ecto); border-color:var(--gx-line-3); background:rgba(var(--gx-acc-rgb),.06); box-shadow:var(--gx-glow-soft)}
.gxfr .preview{position:relative; flex:none; height:${PREVIEW_H}px; border-radius:12px; border:1px solid var(--gx-line); overflow:hidden; background-color:rgba(var(--gx-w-rgb),.012);
  background-image:radial-gradient(rgba(var(--gx-acc-rgb),.16) 1px, transparent 1.2px); background-size:12px 12px; background-position:6px 6px}
.gxfr .preview .tag{position:absolute; font:600 9px/1 var(--gx-sans); letter-spacing:.1em; color:var(--gx-faint); text-transform:uppercase}
.gxfr .preview .tag.tl{top:9px; left:10px} .gxfr .preview .tag.br{bottom:9px; right:10px; color:var(--gx-ecto-2)}
.gxfr .frame{position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); border:1.5px solid var(--gx-ecto); border-radius:3px;
  background:linear-gradient(180deg,rgba(var(--gx-acc-rgb),.07),rgba(var(--gx-acc-rgb),.02)); box-shadow:var(--gx-glow), inset 0 0 24px rgba(var(--gx-glow-rgb),.08);
  transition:width .55s var(--gx-ease), height .55s var(--gx-ease)}
.gxfr .readout{display:flex; align-items:baseline; justify-content:space-between}
.gxfr .readout b{font:300 22px/1 var(--gx-sans); color:var(--gx-ecto); font-variant-numeric:tabular-nums; text-shadow:0 0 14px rgba(var(--gx-glow-rgb),.3); white-space:nowrap}
.gxfr .readout b em{font-style:normal; color:var(--gx-faint); font-size:13px; margin:0 5px}
.gxfr .readout span{font:600 10px/1 var(--gx-sans); letter-spacing:.1em; color:var(--gx-dim); text-transform:uppercase}
.gxfr .modal{position:absolute; inset:0; z-index:20; display:none; align-items:center; justify-content:center; background:rgba(var(--gx-bg-rgb),.72); backdrop-filter:blur(3px)}
.gxfr .modal.on{display:flex}
.gxfr .modal .box{width:460px; padding:22px; border-radius:14px; border:1px solid var(--gx-line-3); background:var(--gx-panel); box-shadow:0 18px 50px rgba(0,0,0,.6)}
.gxfr .modal .box b{display:block; font:600 16px/1.25 var(--gx-sans); color:var(--gx-ecto)}
.gxfr .modal .box p{margin:10px 0 0; font:500 12px/1.55 var(--gx-sans); color:var(--gx-text)}
.gxfr .modal .row{display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:18px}
.gxfr .modal .row .gx-btn{height:38px}
.gxfr .modal .row .go{color:#fff; background:#d9454a; border-color:#d9454a}
`;

// ---------------------------------------------------------------- shared helpers
const safeName = (n) => (n || "").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, " ").slice(0, 60) || "Character";
const parseRef = (v) => {
  const m = /^(.*?)(?:\s*\[(input|output|temp)\])?$/.exec(v || "");
  const path = m[1], type = m[2] || "input", i = path.lastIndexOf("/");
  return { filename: i >= 0 ? path.slice(i + 1) : path, subfolder: i >= 0 ? path.slice(0, i) : "", type };
};
const viewUrl = (r, v = "") => api.apiURL(`/view?filename=${encodeURIComponent(r.filename)}&type=${r.type || "output"}&subfolder=${encodeURIComponent(r.subfolder || "")}&v=${v}`);
const thumbUrl = (r, w, v = "") => api.apiURL(`/ghostai_free/thumb?filename=${encodeURIComponent(r.filename || "")}&type=${r.type || "output"}&subfolder=${encodeURIComponent(r.subfolder || "")}&w=${w}&v=${v}`);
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
const setImg = (el, src) => {
  if (el._src === src) return;
  el._src = src;
  if (src) { el.style.display = ""; el.src = src; } else { el.removeAttribute("src"); el.style.display = "none"; }
};
// the nodes tell each other when a character or frame changes (the Prompt node's checks and Enhance read them)
const CHANGED = "gxfree:changed";
const changed = () => window.dispatchEvent(new Event(CHANGED));
const linked = (node, name) => { const i = node.inputs?.findIndex((x) => x.name === name) ?? -1; return i >= 0 ? node.getInputNode(i) : null; };
const wval = (n, name) => n?.widgets?.find((x) => x.name === name)?.value;

function base(node, cls) {
  injectGhostTheme();
  if (!document.getElementById("gxfr-css")) document.head.appendChild(h("style", { id: "gxfr-css" }, CSS));
  ghostNodeChrome(node);
  node.properties = node.properties || {};
  const W = (n) => node.widgets.find((x) => x.name === n);
  const setW = (n, v) => { const x = W(n); if (x) { x.value = v; x.callback?.(v); } };
  const { root, body } = ghostPanel();
  root.classList.add("gxfr", cls);
  return { W, setW, root, body };
}
function mount(node, root, width, height) {
  const hf = typeof height === "function" ? height : () => height;
  node.addDOMWidget("ghostai_panel", "ghostai_panel", root, { serialize: false, getMinHeight: hf, getMaxHeight: hf });
  const fit = () => { requestAnimationFrame(() => node.setSize([Math.max(width, node.size[0]), node.computeSize()[1]])); app.graph?.setDirtyCanvas(true, true); };
  node.setSize([Math.max(width, node.size[0]), node.computeSize()[1]]);
  return fit;
}

// ---------------------------------------------------------------- Character
function setupCharacter(node) {
  const { W, setW, root, body } = base(node, "gxchar");
  hideWidget(W("character"));
  let chars = [], cur = null, busyTiles = new Set();
  const charJson = () => { try { return JSON.parse(W("character").value || "{}"); } catch { return {}; } };
  const curName = () => charJson().name || "";
  const angles = () => charJson().angles || {};
  let noteText = "", noteT = null;
  const note = (t) => { noteText = t; clearTimeout(noteT); noteT = setTimeout(() => { noteText = ""; refresh(); }, 5000); refresh(); };

  const charBtn = h("button", { type: "button", class: "gx-btn hbtn", title: "Your saved characters" }, icon("people"), h("span", {}, "Characters"), icon("chev"));
  const charMenu = h("div", { class: "menu" });
  const nameIn = quiet(h("input", { class: "nameIn", spellcheck: "false", placeholder: "Pick or add a character", title: "Character name: type a new one and press Enter to rename" }));
  const path = h("span", { class: "path" }, "");
  body.append(h("div", { class: "gx-head" }, ghostIcon(), h("div", { class: "wrap" }, charBtn, charMenu), nameIn, path));

  const mTitle = h("b", {}, ""), mText = h("p", {}, "");
  const mCancel = h("button", { type: "button", class: "gx-btn" }, "Cancel"), mGo = h("button", { type: "button", class: "gx-btn go" }, "Delete character");
  const modal = h("div", { class: "modal" }, h("div", { class: "box" }, mTitle, mText, h("div", { class: "row" }, mCancel, mGo)));
  let onGo = null;
  const closeModal = () => { modal.classList.remove("on"); onGo = null; };
  mCancel.addEventListener("click", closeModal);
  mGo.addEventListener("click", () => { const fn = onGo; closeModal(); fn?.(); });
  modal.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") closeModal(); });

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
  const ghint = h("div", { class: "ghint" }, "Click or drop an image on any angle. Face front matters most, Body front next; the more angles, the better turned heads and bodies come out.");
  const charSec = h("div", { class: "sec" }, h("div", { class: "sechead" }, sectionHead("01", "Character"), count, foldBtn), strip, graph, ghint);
  foldBtn.addEventListener("click", () => { node.properties.gx_folded = !node.properties.gx_folded; refresh(); fit(); });
  body.append(h("div", { class: "main" }, charSec), modal);

  async function refreshList() { try { chars = await (await api.fetchApi("/ghostai_free/characters", { cache: "no-store" })).json(); } catch { chars = []; } }
  function useCharacter(c) {
    cur = c;
    const a = {};
    for (const [k, f] of Object.entries(c.files || {}))
      if (LABEL[k] || (EXPR_LABEL[k] && (c.kept || []).includes(k))) a[k] = `${f.subfolder}/${f.filename} [output]`;
    setW("character", JSON.stringify({ name: c.name, angles: a }));
    refresh(); changed();
  }
  function adoptFromList() {
    const n = curName(), c = chars.find((x) => x.name === n);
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
    node.properties.gx_folded = false; refresh(); fit();
    nameIn.focus(); nameIn.select();
  }
  nameIn.addEventListener("keydown", (e) => { if (e.key === "Enter") nameIn.blur(); if (e.key === "Escape") { nameIn.value = curName(); nameIn.blur(); } });
  nameIn.addEventListener("change", async () => {
    const old = curName(), nw = safeName(nameIn.value);
    nameIn.value = old;
    if (nw === old) return;
    if (chars.some((c) => c.name !== old && c.name.toLowerCase() === nw.toLowerCase())) return note(`"${nw}" already exists: pick it from Characters`);
    if (!isSaved(old)) { useCharacter({ name: nw, files: {} }); return; }
    try { const s = await post("/ghostai_free/character_rename", { old, new: nw }); await refreshList(); useCharacter(chars.find((c) => c.name === s.name) || s); }
    catch (err) { note(`Rename failed: ${err.message || err}`); }
  });
  function confirmDelete(n) {
    closeMenus();
    const c = chars.find((x) => x.name === n), cnt = Object.keys(c?.files || {}).length;
    mTitle.textContent = `Delete ${n}?`;
    mText.textContent = `${n} and ${cnt === 1 ? "its image" : `its ${cnt} images`} leave your characters. `
      + "They're moved to output/characters_deleted/ rather than erased, so they can be recovered from there.";
    onGo = async () => {
      try {
        await post("/ghostai_free/character_delete", { name: n });
        await refreshList();
        if (curName() === n) { if (chars[0]) switchTo(chars[0].name); else newCharacter(); } else refresh();
      } catch (err) { note(`Delete failed: ${err.message || err}`); }
    };
    modal.classList.add("on"); mCancel.focus();
  }
  const closeMenus = () => charMenu.classList.remove("on");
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
      ...(rows.length ? rows : [h("div", { class: "empty" }, "No characters yet. Add a new one and upload photos of them: Face front matters most, Body front next.")]));
    charMenu.classList.add("on");
    armMenu();
  });
  async function uploadAngle(k, f) {
    if (!f?.type?.startsWith("image/")) return;
    let n = curName();
    if (!n) { newCharacter(); n = curName(); }
    busyTiles.add(k); refresh();
    try {
      let s;
      if (UPLOADS.includes(k)) s = await post("/ghostai_free/character_front", { name: n, key: k, ref: await upload(f) });
      else {
        await upload(new File([f], `${k}__incoming.png`, { type: f.type }), { type: "output", subfolder: `characters/${safeName(n)}`, overwrite: "true" });
        s = await post("/ghostai_free/character_slot", { name: n, key: k });
      }
      await refreshList();
      useCharacter(chars.find((c) => c.name === s.name) || s);
    } catch (err) { note(`Upload failed: ${err.message || err}`); }
    busyTiles.delete(k); refresh();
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
  }
  const fit = mount(node, root, CHAR_W, () => (node.properties.gx_folded ? CHAR_SHUT : CHAR_OPEN));
  node._gxFit = fit;
  node._gxRefresh = () => { refreshList().then(adoptFromList); };
  refreshList().then(adoptFromList);
  refresh();
}

// ---------------------------------------------------------------- Frame
function setupFrame(node) {
  const { W, setW, root, body } = base(node, "gxframe");
  hideWidget(W("aspect"));
  const aspBtns = ASPECTS.map((a) => {
    const [x, y] = a.split(":").map(Number), sc = ASP_ICON / Math.max(x, y);
    const b = h("button", { type: "button", class: "asp", title: a }, h("i", { style: { width: `${Math.round(x * sc)}px`, height: `${Math.round(y * sc)}px` } }), a);
    b.dataset.a = a;
    b.addEventListener("click", () => { setW("aspect", a); refresh(); changed(); });
    return b;
  });
  const frame = h("div", { class: "frame" });
  const ratioTag = h("span", { class: "tag br" }, "");
  const preview = h("div", { class: "preview" }, h("span", { class: "tag tl" }, "Output"), frame, ratioTag);
  const sizeOut = h("b", {}, "—"), mpOut = h("span", {}, "8 MP");
  body.append(h("div", { class: "main" }, h("div", { class: "sec grow1" }, h("div", { class: "sechead" }, sectionHead("02", "Frame")),
    h("div", { class: "fbody" }, h("div", { class: "aspects" }, ...aspBtns), preview, h("div", { class: "readout" }, sizeOut, mpOut)))));
  function refresh() {
    const a = ASPECTS.includes(W("aspect").value) ? W("aspect").value : "4:5";
    aspBtns.forEach((b) => b.classList.toggle("on", b.dataset.a === a));
    const [x, y] = a.split(":").map(Number);
    const pw = FRAME_W - 2 - 64 - 44, ph = PREVIEW_H - 2 - 40;
    const k = Math.min(pw / x, ph / y);
    frame.style.width = `${Math.max(8, Math.round(x * k))}px`; frame.style.height = `${Math.max(8, Math.round(y * k))}px`;
    ratioTag.textContent = a;
    const [w, hh] = sizeFor(x, y);
    sizeOut.replaceChildren(String(w), h("em", {}, "×"), String(hh));
    mpOut.textContent = `${(w * hh / 1e6).toFixed(1)} MP`;
  }
  node._gxFit = mount(node, root, FRAME_W, FRAME_H);
  node._gxRefresh = refresh;
  refresh();
}

// ---------------------------------------------------------------- Prompt (renders)
function setupPrompt(node) {
  const { W, setW, root, body } = base(node, "gxprompt");
  ["prompt_enhancer", "references", "prompt", "generations", "makeup"].forEach((n) => W(n) && hideWidget(W(n)));
  if (W("generations") && !node.properties.gx_images) node.properties.gx_images = Number(W("generations").value) || 1;   // older workflows
  const images = () => Math.min(4, Math.max(1, Number(node.properties.gx_images) || 1));
  let running = false, total = 0, done = 0;
  let noteText = "", noteT = null;
  const note = (t) => { noteText = t; clearTimeout(noteT); noteT = setTimeout(() => { noteText = ""; refresh(); }, 5000); refresh(); };
  // the linked Character and Frame nodes
  const charNode = () => linked(node, "character"), frameNode = () => linked(node, "frame");
  const charJson = () => { try { return JSON.parse(wval(charNode(), "character") || "{}"); } catch { return {}; } };
  const aspect = () => wval(frameNode(), "aspect") || "4:5";
  const outfitRef = () => { try { const r = JSON.parse(W("references").value || "[]"); return (Array.isArray(r) ? r : []).find((x) => x && (x.tag || "outfit") === "outfit") || { image: "", note: "", tag: "outfit" }; } catch { return { image: "", note: "", tag: "outfit" }; } };
  const setOutfit = (o) => setW("references", JSON.stringify(o.image || o.note ? [{ ...o, tag: "outfit" }] : []));

  // prompt + Enhance / Undo
  const promptIn = quiet(h("textarea", { class: "txt", spellcheck: "false",
    placeholder: "Describe the image: where they are, what they wear and do, the light and the kind of photo.\nE.g. sitting at a café table in Paris, holding a coffee, beige trench coat, golden hour, candid phone photo\n\nOr just a short idea: Create enhances it first (or press Enhance to see and edit it)." }));
  promptIn.addEventListener("input", () => { setW("prompt", promptIn.value); if (beforeEnh != null) { beforeEnh = null; undoBtn.classList.remove("on"); } refresh(); });
  promptIn.addEventListener("change", () => setW("prompt", promptIn.value));
  // Enhance: the 27B H3 prompt enhancer expands the short idea into the detailed description H3 likes (Undo puts it back).
  // It runs as its own small job at the front of ComfyUI's queue (GhostAIFreeEnhance), so it never fights a render for VRAM.
  const enhBtn = h("button", { type: "button", class: "gx-btn enh", title: "Rewrite your idea as a detailed prompt for MiniMax H3 (place, pose, clothes, light, camera). Your character's face, hair and body still come from their photos." }, icon("spark"), h("span", {}, "Enhance"));
  const undoBtn = h("button", { type: "button", class: "gx-btn ghost undo", title: "Back to your text before Enhance" }, icon("undo"), h("span", {}, "Undo"));
  const enhLabel = enhBtn.querySelector("span:not(.ico)");
  let enhancing = false, beforeEnh = null;
  async function enhance() {
    if (enhancing) return false;
    const idea = (W("prompt").value || "").trim();
    if (!idea) return note("Write a short idea first, then press Enhance.");
    if (!charJson().angles?.face_front) return note(charNode() ? "Pick a character first (Character node)." : "Connect a GhostAI Character node first.");
    enhancing = true; enhBtn.classList.add("busy"); promptIn.classList.add("enhancing"); promptIn.readOnly = true;
    const t0 = Date.now();
    const tick = setInterval(() => { enhLabel.textContent = `Enhancing ${Math.round((Date.now() - t0) / 1000)}s`; }, 500);
    enhLabel.textContent = "Enhancing";
    try {
      const graph = { gx_enhance: { class_type: "GhostAIFreeEnhance", inputs: {
        prompt_enhancer: W("prompt_enhancer").value, prompt: idea, character: JSON.stringify(charJson()),
        references: W("references").value || "[]", aspect: aspect() } } };
      const r = await api.fetchApi("/prompt", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: graph, client_id: api.clientId, front: true }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.prompt_id) throw new Error(j?.error?.message || j?.error || `HTTP ${r.status}`);
      (window.__gxQuietRuns ||= new Set()).add(j.prompt_id);   // the Galleries don't show "generating" for it
      let text = "";
      for (;;) {
        await new Promise((res) => setTimeout(res, 1000));
        let e;
        try { e = (await (await api.fetchApi(`/history/${j.prompt_id}`, { cache: "no-store" })).json())[j.prompt_id]; } catch { continue; }
        if (!e) continue;
        if (e.status?.status_str === "error") {
          const m = (e.status.messages || []).find((x) => x[0] === "execution_error")?.[1];
          throw new Error((m?.exception_message || "the enhancer failed").replace(/^GhostAI Enhance:\s*/, ""));
        }
        if (e.status?.completed || e.outputs?.gx_enhance) { text = e.outputs?.gx_enhance?.gx_enhanced?.[0] || ""; break; }
      }
      if (!text) throw new Error("no answer");
      if ((W("prompt").value || "").trim() === idea) {   // not edited meanwhile
        beforeEnh = W("prompt").value;
        setW("prompt", text); promptIn.value = text; undoBtn.classList.add("on");
      }
      return true;
    } catch (err) {
      note(`Enhance failed: ${err.message || err}`);
      return false;
    } finally {
      clearInterval(tick); enhancing = false; enhLabel.textContent = "Enhance";
      enhBtn.classList.remove("busy"); promptIn.classList.remove("enhancing"); promptIn.readOnly = false;
    }
  }
  enhBtn.addEventListener("click", enhance);
  undoBtn.addEventListener("click", () => {
    if (beforeEnh == null) return;
    setW("prompt", beforeEnh); promptIn.value = beforeEnh; beforeEnh = null; undoBtn.classList.remove("on"); refresh();
  });

  // the optional outfit photo
  const oImg = h("img", { alt: "", draggable: "false" });
  const oPh = h("div", { class: "ph" }, icon("plus"), "Add an outfit photo");
  const oX = h("span", { class: "xbtn", title: "Remove" }, icon("x"));
  const oPick = filePicker((f) => uploadOutfit(f));
  const oPic = h("div", { class: "pic" }, oImg, oPh, oX, oPick);
  oPic.addEventListener("click", () => oPick.click());
  droppable(oPic, (f) => uploadOutfit(f));
  const oNote = quiet(h("input", { class: "inp", placeholder: "Note (optional), e.g. only the jacket", spellcheck: "false" }));
  oNote.addEventListener("change", () => { setOutfit({ ...outfitRef(), note: oNote.value }); refresh(); });
  oX.addEventListener("click", (e) => { e.stopPropagation(); setOutfit({ ...outfitRef(), image: "" }); refresh(); });
  const outfitCard = h("div", { class: "ref" }, oPic, h("div", { class: "ctl" }, oNote, h("div", { class: "hint" }, OUTFIT_HINT)));
  async function uploadOutfit(f) {
    if (!f?.type?.startsWith("image/")) return;
    try { setOutfit({ note: "", ...outfitRef(), image: await upload(f) }); refresh(); } catch (err) { note(`Upload failed: ${err.message || err}`); }
  }

  // Images 1-4 and Create
  const gens = segmented([1, 2, 3, 4].map((n) => ({ value: n, label: String(n) })), images(), (v) => { node.properties.gx_images = v; refresh(); });
  gens.el.classList.add("gens");
  // Make-up: everyday make-up on the character's face (the look of the LoRA author's gallery), or as in their photos
  const mk = segmented([{ value: "everyday", label: "Everyday" }, { value: "as in the photos", label: "As in photos" }],
    W("makeup")?.value || "everyday", (v) => { setW("makeup", v); refresh(); });
  mk.el.classList.add("gens");
  const mkHint = h("div", { class: "gnhint" }, "");
  mk.el.title = "Everyday: mascara, thin eyeliner, a little blush, glossy lips. As in photos: the face exactly as uploaded (Character Sheet faces are bare).";
  const gensHint = h("div", { class: "gnhint" }, "");
  const runBtn = h("button", { type: "button", class: "gx-btn runb" }, icon("play"), h("span", {}, "Create"));
  const status = h("div", { class: "status" }, "");
  // Images N: N runs in ComfyUI's queue. The Seed node (RandomNoise, "randomize") gets a new seed for each; the
  // conditioning is the same, so ComfyUI keeps it and only samples again.
  // A short idea (not yet enhanced) is enhanced first: H3 and the look LoRA need the full photo description (place,
  // pose, clothes, light); a one-line prompt gives a flat, posed close-up (tested 2026-12-13).
  const SHORT_IDEA = 400;
  runBtn.addEventListener("click", async () => {
    if (running || enhancing) return;
    const why = missing();
    if (why) return note(why);
    if ((W("prompt").value || "").trim().length < SHORT_IDEA) {   // (enhanced text is ~1,000+ characters)
      if (!(await enhance())) return;
    }
    // ComfyUI randomizes a seed only after a run, so the saved seed (1) would make everyone's first image the same:
    // pick a fresh one now for every Seed node set to "randomize"
    for (const n of app.graph._nodes) {
      const ctl = n.widgets?.find((w) => w.name === "control_after_generate"), sw = n.widgets?.find((w) => w.name === "noise_seed");
      if (ctl?.value === "randomize" && sw) sw.value = Math.floor(Math.random() * 2 ** 48);
    }
    running = true; total = images(); done = 0; refresh();
    try { await app.queuePrompt(0, total); } catch (err) { running = false; note(`Could not queue: ${err.message || err}`); }
  });
  const quietRun = (e) => window.__gxQuietRuns?.has(e?.detail?.prompt_id);   // the Enhance button's own small jobs
  const onDone = (e) => { if (!running || quietRun(e)) return; done += 1; if (done >= total) running = false; refresh(); };
  const onStop = (e) => { if (!running || quietRun(e)) return; running = false; refresh(); };
  const onStatus = (e) => { if (running && e?.detail?.exec_info?.queue_remaining === 0) { running = false; refresh(); } };
  api.addEventListener("execution_success", onDone);
  api.addEventListener("execution_error", onStop);
  api.addEventListener("execution_interrupted", onStop);
  api.addEventListener("status", onStatus);

  body.append(h("div", { class: "main" }, h("div", { class: "sec grow1" },
    h("div", { class: "sechead" }, sectionHead("03", "Prompt")),
    h("div", { class: "pbody" },
      h("div", { class: "pcol" }, h("div", { class: "labrow" }, h("div", { class: "lab" }, "Prompt"), h("div", { class: "acts" }, undoBtn, enhBtn)), promptIn),
      h("div", { class: "ocol" }, h("div", { class: "labrow" }, h("div", { class: "lab" }, "Outfit ", h("em", {}, "· optional"))), outfitCard)),
    h("div", { class: W("makeup") ? "runrow three" : "runrow" }, h("div", { class: "gcol" }, h("div", { class: "lab" }, "Images"), gens.el, gensHint),
      W("makeup") ? h("div", { class: "gcol" }, h("div", { class: "lab" }, "Make-up"), mk.el, mkHint) : null, runBtn),
    status)));

  function missing() {
    if (!linked(node, "clip") || !linked(node, "vae")) return "Connect Load CLIP to “clip” and Load VAE to “vae”.";
    if (!charNode()) return "Connect a GhostAI Character node to “character”.";
    if (!charJson().angles?.face_front) return "Add the character's Face front first (Character node).";
    if (!frameNode()) return "Connect a GhostAI Frame node to “frame”.";
    return (W("prompt").value || "").trim() ? "" : "Write a prompt first.";
  }
  node._gxBusy = (on) => { if (!on && running) running = false; refresh(); };
  node._gxContentDone = (info) => {
    if (info?.used) status.dataset.used = `Used ${info.used.map((k) => LABEL[k] || EXPR_LABEL[k] || k).join(" · ")}`;
    refresh();
  };
  function refresh() {
    if (!node.graph) return;
    if (document.activeElement !== promptIn) promptIn.value = W("prompt").value || "";
    const o = outfitRef();
    setImg(oImg, o.image ? viewUrl(parseRef(o.image)) : null);
    oPh.style.display = o.image ? "none" : "";
    oX.style.display = o.image ? "" : "none";
    outfitCard.classList.toggle("empty", !o.image);
    if (document.activeElement !== oNote) oNote.value = o.note || "";
    const g = images();
    gens.set(g);
    if (W("makeup")) { mk.set(W("makeup").value || "everyday"); mkHint.textContent = W("makeup").value === "as in the photos" ? "The face as uploaded" : "Mascara, liner, gloss"; }
    gensHint.textContent = g === 1 ? "One take" : `${g} takes, each with a new seed · keep the best`;
    const why = missing();
    runBtn.disabled = running;
    runBtn.classList.toggle("busy", running);
    runBtn.lastChild.textContent = running ? (total > 1 ? `Creating ${Math.min(done + 1, total)} of ${total}…` : "Creating…") : g > 1 ? `Create ${g} images` : "Create";
    status.textContent = noteText || (running ? "Rendering (progress in the Sampler node below)" : why || status.dataset.used || "");
    status.classList.toggle("warn", !!noteText || (!running && !!why));
  }
  const onChanged = () => refresh();
  window.addEventListener(CHANGED, onChanged);
  const removed = node.onRemoved;
  node.onRemoved = function () {
    window.removeEventListener(CHANGED, onChanged);
    api.removeEventListener("execution_success", onDone); api.removeEventListener("execution_error", onStop);
    api.removeEventListener("execution_interrupted", onStop); api.removeEventListener("status", onStatus);
    return removed?.apply(this, arguments);
  };
  const conn = node.onConnectionsChange;
  node.onConnectionsChange = function () { const r = conn?.apply(this, arguments); setTimeout(refresh, 0); return r; };
  node._gxFit = mount(node, root, PROMPT_W, PROMPT_H);
  node._gxRefresh = refresh;
  refresh();
}

const SETUP = { GhostAIFreeCharacter: setupCharacter, GhostAIFreeFrame: setupFrame, GhostAIFreePrompt: setupPrompt };
app.registerExtension({
  name: "GhostAI.Free.Nodes",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    const setup = SETUP[nodeData.name];
    if (!setup) return;
    const created = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () { const r = created?.apply(this, arguments); setup(this); return r; };
    if (nodeData.name === "GhostAIFreePrompt") {
      const executed = nodeType.prototype.onExecuted;
      nodeType.prototype.onExecuted = function (msg) { const r = executed?.apply(this, arguments); this._gxContentDone?.(msg?.gx_content?.[0]); return r; };
    }
    const configured = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function () {
      const r = configured?.apply(this, arguments);
      setTimeout(() => { this._gxRefresh?.(); this._gxFit?.(); }, 0);
      return r;
    };
  },
});
