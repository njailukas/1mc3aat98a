// GhostAI Content Generator panel: any real photo recreated with your character.
//   01 Character: pick a saved character (same folders as the Character Sheet) or upload its angles one by one into the
//      face / body rows. The section collapses to one line once everything is in.
//   02 Photos: every photo is read in words and a whole new photo of the character is made from it (the Rebuild, which
//      replaced the character swap on 2026-12-14), at the photo's own shape. One photo or a whole batch (2026-12-14):
//      Create puts one job per photo in ComfyUI's queue, each with its own seed. Photos always show as small
//      thumbnails with a ×, one or many. Every take gets a caption for LoRA training (written from the finished
//      image); "New images go straight into the dataset" puts them in output/datasets/<character>/, otherwise the
//      Gallery's "+ Dataset" does (ghostai_dataset.py). Notes and Rounds were removed on 2026-12-14. (Playground and
//      From prompt were removed on 2026-12-14; a workflow saved with them still loads, see OLD_WIDGETS.)
// Real values live in hidden widgets (character, scene_image, notes, generations, dataset); the batch's photos, the
// dataset switch and trigger word are node properties (gx_batch, gx_auto, gx_trigger).
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { onlyPart } from "./ghostai_gallery.js";
import { injectGhostTheme, h, ghostIcon, ghostPanel, sectionHead, segmented, toggle, hideWidget, ghostNodeChrome, dismissable, ghostButton } from "./ghost_ui.js";

const LABEL = {
  face_front: "Face front", face_3q_left: "Face 3/4 left", face_profile_left: "Profile left", face_3q_right: "Face 3/4 right",
  face_profile_right: "Profile right", body_front: "Body front", body_3q_left: "3/4 left", body_side_left: "Side left",
  body_3q_right: "3/4 right", body_side_right: "Side right", body_back: "Back", head_back: "Back of head",
  face_3q_back: "Face 3/4 back left", face_3q_back_right: "Face 3/4 back right",
  body_3q_back: "3/4 back left", body_3q_back_right: "3/4 back right",
};
const UPLOADS = ["face_front", "body_front"];
// the character's kept expressions (Character Sheet, Expressions page): the node shows H3 the one that fits the shot
const EXPR_LABEL = { expr_soft_smile: "Soft smile", expr_big_smile: "Big smile", expr_laugh: "Laughing", expr_smirk: "Smirk",
  expr_pout: "Pout", expr_sultry: "Sultry", expr_surprised: "Surprised", expr_tongue: "Tongue out" };
// the slots: two plain rows, each turning from the left side through the front to the right side and on round the
// back (the 3/4 back views, 2026-12-16)
const ROWS = { face: ["face_profile_left", "face_3q_left", "face_front", "face_3q_right", "face_profile_right", "face_3q_back_right", "head_back", "face_3q_back"],
  body: ["body_side_left", "body_3q_left", "body_front", "body_3q_right", "body_side_right", "body_3q_back_right", "body_back", "body_3q_back"] };
const ALL = Object.keys(LABEL);
const AREA = 4096 * 4096;   // ~16 MP, H3's native size; same rounding as the node
const sizeFor = (w, h) => { const k = Math.sqrt(AREA / (w * h)); return [Math.max(32, Math.round(w * k / 32) * 32), Math.max(32, Math.round(h * k / 32) * 32)]; };
// a result is handed back at the photo's own size, at least ~4 MP (ghostai_content.out_size)
const OUT_MIN_AREA = 2048 * 2048;
const outSize = (pw, ph, w, h, own) => {
  if (own && OUT_MIN_AREA <= pw * ph && pw * ph <= w * h) return [pw, ph];
  const s = Math.min(1, Math.max(Math.sqrt(OUT_MIN_AREA / (w * h)), Math.sqrt((pw * ph) / (w * h))));
  return [Math.max(32, Math.round(w * s)), Math.max(32, Math.round(h * s))];
};
// a workflow saved before 2026-12-14 has the old widget list: its values are put back by name (onConfigure)
const OLD_WIDGETS = ["prompt_enhancer", "character", "mode", "scene_image", "references", "prompt", "notes", "aspect", "generations", "closeness"];
const PANEL_W = 1180;
// the frame picker: fixed sizes, so the outline never depends on how tall the panel is at that moment (it was measured
// while Hide was resizing the panel and spilled out of its box, 2026-12-11)
const FCOL_W = 380, PREVIEW_H = 250;
const H_OPEN = 1688, H_SHUT = 1268;   // 2026-12-14: as tall as the Gallery beside it (the photos box gets the room)   // +140 (2026-12-11): room for the bigger frame picker, nothing squeezed

const ICONS = {
  people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><path d="M15.5 5.6a3 3 0 0 1 0 5.8M17.5 14.4c1.7.6 2.8 2.2 3 4.6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', chev: '<path d="M6 9l6 6 6-6"/>', check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
  trash: '<path d="M4.5 7h15M10 4h4M6.5 7l1 12.5h9l1-12.5M10 11v5.5M14 11v5.5"/>', up: '<path d="M12 20V9M7 13.5l5-5 5 5M5 4h14"/>',
  play: '<path d="M8 5.5v13l10-6.5z"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  photo: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-8 8"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>', dl: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
};
// the trigger word a new dataset starts with (ghostai_dataset.default_trigger): Holly -> H0lly
const defaultTrigger = (name) => {
  const base = (name || "").replace(/[^A-Za-z0-9]/g, "") || "Character", swap = { a: "4", e: "3", i: "1", o: "0" };
  for (let i = 1; i < base.length; i++) if (swap[base[i].toLowerCase()]) return base.slice(0, i) + swap[base[i].toLowerCase()] + base.slice(i + 1);
  return `${base}1`;
};
const cleanTrigger = (t) => (t || "").trim().replace(/[^\w-]/g, "").slice(0, 40);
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
.gxct .path{font:500 10px/1.3 var(--gx-sans); color:var(--gx-faint); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:640px}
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
.gxct .pane{display:none; flex:1; min-height:0; gap:32px; margin-top:22px}
.gxct .pane.on{display:flex}
.gxct .scene{position:relative; flex:1; min-width:0; min-height:300px; border-radius:12px; border:1px dashed var(--gx-line-2); background:var(--gx-deep); overflow:hidden; cursor:pointer;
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
.gxct .inp{height:30px; border-radius:8px; border:1px solid var(--gx-line); background:rgba(var(--gx-w-rgb),.02); color:var(--gx-text); padding:0 10px;
  font:500 11px/1 var(--gx-sans); outline:none; min-width:0}
.gxct .inp:focus{border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gxct .about{display:flex; flex-direction:column; gap:8px; font:400 11.5px/1.55 var(--gx-sans); color:var(--gx-dim)}
.gxct .about b{font:600 13px/1.3 var(--gx-sans); color:var(--gx-text)}
.gxct .fcol{flex:none; width:${FCOL_W}px; display:flex; flex-direction:column; gap:10px; min-height:0}
.gxct .fcol > *{flex-shrink:0}
.gxct .fcol .lab.gap{margin-top:12px}
.gxct .preview{position:relative; flex:none; height:${PREVIEW_H}px; border-radius:12px; border:1px solid var(--gx-line); overflow:hidden; background-color:rgba(var(--gx-w-rgb),.012);
  background-image:radial-gradient(rgba(var(--gx-acc-rgb),.16) 1px, transparent 1.2px); background-size:12px 12px; background-position:6px 6px}
.gxct .preview .tag{position:absolute; font:600 9px/1 var(--gx-sans); letter-spacing:.1em; color:var(--gx-faint); text-transform:uppercase}
.gxct .preview .tag.tl{top:9px; left:10px} .gxct .preview .tag.br{bottom:9px; right:10px; color:var(--gx-ecto-2)}
.gxct .frame{position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); border:1.5px solid var(--gx-ecto); border-radius:3px;
  background:linear-gradient(180deg,rgba(var(--gx-acc-rgb),.07),rgba(var(--gx-acc-rgb),.02)); box-shadow:var(--gx-glow), inset 0 0 24px rgba(var(--gx-glow-rgb),.08);
  transition:width .55s var(--gx-ease), height .55s var(--gx-ease)}
.gxct .readout{display:flex; align-items:baseline; justify-content:space-between}
.gxct .readout b{font:300 22px/1 var(--gx-sans); color:var(--gx-ecto); font-variant-numeric:tabular-nums; text-shadow:0 0 14px rgba(var(--gx-glow-rgb),.3); white-space:nowrap}
.gxct .readout b em{font-style:normal; color:var(--gx-faint); font-size:13px; margin:0 5px}
.gxct .readout span{font:600 10px/1 var(--gx-sans); letter-spacing:.1em; color:var(--gx-dim); text-transform:uppercase}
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
/* the photos (2026-12-16): pages of tiles like the Gallery (3 across, as many rows as fit, ‹ › and dots), every
   photo whole on a dark tile; a tall photo used to spill over the rows below it */
.gxct .scene .bgrid{position:absolute; inset:50px 14px 70px; display:grid; grid-template-columns:repeat(3, minmax(0,1fr));
  grid-template-rows:repeat(var(--rows,3), minmax(0,1fr)); gap:14px 12px}
.gxct .scene .bt{position:relative; min-width:0; min-height:0; border-radius:11px; overflow:hidden; background:var(--gx-bg); border:1px solid var(--gx-line);
  cursor:default; transition:border-color .25s var(--gx-ease), box-shadow .3s var(--gx-ease)}
.gxct .scene .bt:hover{border-color:var(--gx-line-3); box-shadow:0 0 16px rgba(var(--gx-acc2-rgb),.12)}
.gxct .scene .bt img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain; opacity:0; transition:opacity .4s var(--gx-ease)}
.gxct .scene .bt img.in{opacity:1}
.gxct .scene .bt .bx{position:absolute; right:7px; top:7px; z-index:2; width:28px; height:28px; border-radius:8px; display:flex; align-items:center; justify-content:center;
  background:rgba(var(--gx-bg-rgb),.85); color:var(--gx-text); cursor:pointer; opacity:0; transition:opacity .2s}
.gxct .scene .bt:hover .bx{opacity:1} .gxct .scene .bt .bx:hover{color:#ff7b7b} .gxct .scene .bt .bx .ico{width:14px; height:14px}
.gxct .scene .bpager{position:absolute; left:14px; right:14px; bottom:12px; display:flex; align-items:center; justify-content:center; gap:14px; cursor:default}
.gxct .scene .bpager .arr{width:44px; height:34px; padding:0; font:400 22px/1 var(--gx-sans); display:flex; align-items:center; justify-content:center}
.gxct .scene .bpager .arr:not(:disabled):hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxct .scene .bpager .arr:disabled{opacity:.3; cursor:default}
.gxct .scene .bpager .pg{min-width:150px; text-align:center; font:600 10.5px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-dim)}
.gxct .scene .bpager .pg b{color:var(--gx-text); font-weight:600}
.gxct .scene .bpager .dots{display:flex; gap:5px; justify-content:center; margin-top:7px}
.gxct .scene .bpager .dots i{width:5px; height:5px; border-radius:50%; background:var(--gx-line-2); cursor:pointer}
.gxct .scene .bpager .dots i.on{background:var(--gx-ecto); box-shadow:var(--gx-glow-soft)}
.gxct .scene .bt.add .ico{width:22px; height:22px}
.gxct .fcol .ds{margin-bottom:12px}
.gxct .scene .bt.add{display:flex; align-items:center; justify-content:center; border-style:dashed; color:var(--gx-ecto)}
.gxct .ds{display:flex; flex-direction:column; gap:10px; padding:14px; border-radius:11px; border:1px solid var(--gx-line); background:rgba(var(--gx-w-rgb),.015)}
.gxct .ds .dsrow{display:flex; align-items:center; justify-content:space-between; gap:12px}
.gxct .ds .dsrow b{font:600 12.5px/1.3 var(--gx-sans); color:var(--gx-text)}
.gxct .ds .dshint{font:400 10.5px/1.45 var(--gx-sans); color:var(--gx-dim)}
.gxct .ds .trig{display:flex; align-items:center; gap:10px} .gxct .ds .trig .inp{flex:1; height:32px}
.gxct .ds .trig span{font:600 9.5px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-faint); white-space:nowrap}
.gxct .ds.off .trig, .gxct .ds.off .dsfoot{opacity:.4; pointer-events:none}
.gxct .ds .dsfoot{display:flex; align-items:center; justify-content:space-between; gap:10px; font:500 10.5px/1.4 var(--gx-sans); color:var(--gx-dim)}
.gxct .ds .dsfoot .gx-btn{height:30px; display:flex; align-items:center; gap:7px; font-size:10px; white-space:nowrap}
.gxct .runb.stop{background:transparent; color:#ffb4a8; border-color:rgba(255,140,120,.45); box-shadow:none}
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
const filePicker = (cb, multiple = false) => {
  const f = h("input", { type: "file", accept: "image/*", style: { display: "none" } });
  if (multiple) f.multiple = true;
  f.addEventListener("change", () => { if (f.files.length) cb(multiple ? [...f.files] : f.files[0]); f.value = ""; });
  return f;
};
const droppable = (el, cb, multiple = false) => {
  el.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add("over"); });
  el.addEventListener("dragleave", () => el.classList.remove("over"));
  el.addEventListener("drop", (e) => {
    e.preventDefault(); e.stopPropagation(); el.classList.remove("over");
    const fs = [...e.dataTransfer.files];
    if (fs.length) cb(multiple ? fs : fs[0]);
  });
};
const quiet = (el) => { el.addEventListener("keydown", (e) => e.stopPropagation()); return el; };

function setup(node) {
  injectGhostTheme();
  if (!document.getElementById("gxct-css")) document.head.appendChild(h("style", { id: "gxct-css" }, CSS));
  ghostNodeChrome(node);
  const W = (n) => node.widgets.find((x) => x.name === n);
  const setW = (n, v) => { const x = W(n); if (x) { x.value = v; x.callback?.(v); } };
  ["prompt_enhancer", "character", "scene_image", "notes", "generations", "dataset"].forEach((n) => W(n) && hideWidget(W(n)));
  node.properties = node.properties || {};

  let chars = [];
  let cur = null;          // the character shown: {name, files, canonical, updated} from /ghostai/characters
  let busyTiles = new Set();
  let running = false;
  const charJson = () => { try { return JSON.parse(W("character").value || "{}"); } catch { return {}; } };
  const curName = () => charJson().name || "";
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

  // ---------- 02 photos
  // the photo (or the batch of photos) to recreate with the character
  // kept as a JSON string: a list in node.properties came back from a saved workflow as {"0": ..., "1": ...}
  const photos = () => {
    let b = node.properties.gx_batch;
    if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = []; } }
    else if (b && typeof b === "object" && !Array.isArray(b)) b = Object.values(b);
    if (Array.isArray(b) && b.length) return b.filter((x) => typeof x === "string" && x);
    const v = W("scene_image").value;
    return v ? [v] : [];
  };
  const setPhotos = (list) => { node.properties.gx_batch = JSON.stringify(list); setW("scene_image", list[0] || ""); refresh(); };
  const sceneImg = h("img", { alt: "", draggable: "false" });
  sceneImg.addEventListener("load", () => refresh());   // its shape drives the frame readout
  const scenePh = h("div", { class: "ph" }, icon("up"), h("b", {}, "Upload the photos to recreate with your character"),
    h("span", {}, "One photo, or as many as you like (select or drop several at once). One clearly visible person in each. You get a new photo of your character in the same pose, expression, outfit, place and light."));
  const sceneX = h("span", { class: "xbtn", title: "Remove all" }, icon("x"));
  const scenePick = filePicker((fs) => uploadScenes(fs), true);
  const badge = h("span", { class: "badge" }, "Photo");
  const bgrid = h("div", { class: "bgrid" });
  // pages of photos, like the Gallery: ‹ › and a dot per page under the tiles
  let bpage = 0, brows = 3;
  const bprev = ghostButton("‹", (e) => { e.stopPropagation(); showBatchPage(bpage - 1); }, "arr");
  const bnext = ghostButton("›", (e) => { e.stopPropagation(); showBatchPage(bpage + 1); }, "arr");
  bprev.title = "Previous photos"; bnext.title = "More photos";
  const bpg = h("div", { class: "pg" }), bdots = h("div", { class: "dots" });
  const bpager = h("div", { class: "bpager" }, bprev, h("div", {}, bpg, bdots), bnext);
  bpager.addEventListener("click", (e) => e.stopPropagation());
  // sceneImg is not shown (the photos are thumbnails): it only measures the first photo for the frame readout
  const scene = h("div", { class: "scene" }, bgrid, bpager, scenePh, badge, sceneX, scenePick);
  scene.addEventListener("click", () => scenePick.click());
  sceneX.addEventListener("click", (e) => { e.stopPropagation(); setPhotos([]); });
  droppable(scene, (fs) => uploadScenes(fs), true);
  // as many rows of 3 as fit the box with tiles about 4:5 (portrait photos), at least 2
  function fitBatchRows() {
    const w = bgrid.clientWidth, hh = bgrid.clientHeight;
    if (!w || !hh) return false;
    const tile = (w - 2 * 12) / 3 * 1.25;
    const rows = Math.max(2, Math.min(6, Math.round((hh + 14) / (tile + 14))));
    if (rows === brows) return false;
    brows = rows; bgrid.style.setProperty("--rows", rows);
    return true;
  }
  const perBatchPage = () => brows * 3;
  function showBatchPage(p) {
    const list = photos(), items = list.length + 1;   // the + tile is the last item
    const pages = Math.max(1, Math.ceil(items / perBatchPage()));
    bpage = Math.min(pages - 1, Math.max(0, p));
    const start = bpage * perBatchPage(), tiles = [];
    for (let i = start; i < Math.min(items, start + perBatchPage()); i++) {
      if (i === list.length) {
        const add = h("div", { class: "bt add", title: "Add more photos" }, icon("plus"));
        add.style.cursor = "pointer";   // a click falls through to the photo box: the file picker
        tiles.push(add);
        continue;
      }
      const ref = list[i];
      const x = h("span", { class: "bx", title: "Remove this photo" }, icon("x"));
      x.addEventListener("click", (e) => { e.stopPropagation(); setPhotos(photos().filter((_, j) => j !== i)); });
      const im = h("img", { alt: "", draggable: "false", loading: "lazy" });
      im.addEventListener("load", () => im.classList.add("in"));
      im.src = thumbUrl(parseRef(ref), 400);
      const t = h("div", { class: "bt", title: parseRef(ref).filename }, im, x);
      t.addEventListener("click", (e) => e.stopPropagation());
      tiles.push(t);
    }
    bgrid.replaceChildren(...tiles);
    bpager.style.visibility = pages > 1 ? "" : "hidden";
    bprev.disabled = bpage === 0; bnext.disabled = bpage >= pages - 1;
    bpg.innerHTML = `Page <b>${bpage + 1}</b> of <b>${pages}</b>`;
    bdots.replaceChildren(...(pages <= 14 ? Array.from({ length: pages }, (_, i) => {
      const d = h("i", { class: i === bpage ? "on" : "", title: `Page ${i + 1}` });
      d.addEventListener("click", (e) => { e.stopPropagation(); showBatchPage(i); });
      return d;
    }) : []));
  }
  function drawBatch(list, keepPage = false) {
    fitBatchRows();
    showBatchPage(keepPage ? bpage : Math.floor(list.length / perBatchPage()));   // new photos: the page with the + tile
  }
  new ResizeObserver(() => { if (fitBatchRows() && photos().length) showBatchPage(bpage); }).observe(bgrid);
  if (W("notes")?.value) W("notes").value = "";   // notes are gone from the panel: an old workflow's note never applies unseen
  // the right column: the output frame (always the photo's own shape) and its exact size
  const frame = h("div", { class: "frame" });
  const preview = h("div", { class: "preview" }, h("span", { class: "tag tl" }, "Output"), frame, h("span", { class: "tag br" }, "Photo"));
  const sizeOut = h("b", {}, "—"), mpOut = h("span", {}, "16 MP");
  function layoutFrame() {
    const sv = W("scene_image").value, pw = sceneImg.naturalWidth, ph = sceneImg.naturalHeight;
    const [x, y] = sv && pw ? [pw, ph] : [4, 5];
    const bw = FCOL_W - 2 - 44, bh = PREVIEW_H - 2 - 40, k = Math.min(bw / x, bh / y);
    frame.style.width = `${Math.max(8, Math.round(x * k))}px`; frame.style.height = `${Math.max(8, Math.round(y * k))}px`;
    let [w, hh] = sizeFor(x, y);
    if (sv && pw) [w, hh] = outSize(pw, ph, w, hh, true);
    sizeOut.replaceChildren(String(w), h("em", {}, "×"), String(hh));
    mpOut.textContent = `${(w * hh / 1e6).toFixed(1)} MP`;
  }
  // LoRA dataset: every take gets a caption; the switch says whether new takes go straight into the dataset
  // (output/datasets/<character>/) or wait in the Gallery for "+ Dataset"
  let dsInfo = null;   // /ghostai/dataset of the current character: { trigger, kept, ... }
  const autoOn = () => node.properties.gx_auto !== false;
  const dsBox = h("div", { class: "ds" });
  const autoSw = toggle(autoOn(), (v) => { node.properties.gx_auto = v; refresh(); });
  const trigIn = quiet(h("input", { class: "inp", spellcheck: "false", title: "The word your LoRA is trained on: every caption starts with it" }));
  // a typed trigger word belongs to the character it was typed for (gx_trigger_for): switching character goes to that
  // character's own (its dataset's saved one, else the suggestion), never the last one's (2026-12-22)
  trigIn.addEventListener("change", () => {
    node.properties.gx_trigger = cleanTrigger(trigIn.value); node.properties.gx_trigger_for = curName(); refresh();
  });
  const dsCount = h("span", {}, "");
  const dsHint = h("div", { class: "dshint" }, "");
  dsBox.append(
    h("div", { class: "dsrow" }, h("b", {}, "Add new images to the dataset"), autoSw.el),
    h("div", { class: "trig" }, h("span", {}, "Trigger word"), trigIn));
  const typedTrigger = () => {
    const t = cleanTrigger(node.properties.gx_trigger);
    if (!t) return "";
    if (node.properties.gx_trigger_for == null && curName()) node.properties.gx_trigger_for = curName();   // saved before: it was this character's
    return node.properties.gx_trigger_for === curName() ? t : "";
  };
  const trigger = () => typedTrigger() || dsInfo?.trigger || defaultTrigger(curName());
  // what the node gets: captions always, the trigger word, and the switch (the Gallery reads it)
  const dsTag = (batchId = "") => JSON.stringify({ ...(batchId ? { batch: batchId } : {}), captions: true, trigger: trigger(), auto: autoOn() });
  async function loadDataset() {
    const n = curName();
    if (!n) { dsInfo = null; return refresh(); }
    try {
      const r = await api.fetchApi(`/ghostai/dataset?name=${encodeURIComponent(n)}`, { cache: "no-store" });
      const d = r.ok ? await r.json() : null;
      if (n !== curName()) return;   // switched character meanwhile: that one's own load sets it
      dsInfo = d;
    } catch { if (n === curName()) dsInfo = null; }
    refresh();
  }
  const aboutText = h("div", { class: "about" },
    h("b", {}, "A new photo, built from yours."),
    h("span", {}, "Same pose, outfit, place and light. Your character's own face and body. One clearly visible person per photo."));
  const gens = segmented([1, 2, 3, 4].map((n) => ({ value: n, label: String(n) })), W("generations").value || 1,
    (v) => { setW("generations", v); refresh(); });
  const gensHint = h("div", { class: "gnhint" }, "");
  gens.el.classList.add("gens");
  const runBtn = h("button", { type: "button", class: "gx-btn runb" }, icon("play"), h("span", {}, "Create"));
  const status = h("div", { class: "status" }, "");
  runBtn.addEventListener("click", () => (running ? stopBatch() : startBatch()));
  // Images 1-4, Create and the status sit under the frame, like in the other GhostAI workflows
  const frameCol = h("div", { class: "fcol" }, h("div", { class: "lab" }, "Frame · always the photo's own"), preview,
    h("div", { class: "readout" }, sizeOut, mpOut), h("div", { class: "lab gap" }, "Images per photo"), gens.el, gensHint,
    runBtn, status);
  // the photos get the whole left side; the dataset switch sits on top of the right column (2026-12-14)
  frameCol.prepend(h("div", { class: "lab" }, "LoRA dataset"), dsBox);
  const photoPane = h("div", { class: "pane on" }, scene, frameCol);
  const create = h("div", { class: "sec create" }, h("div", { class: "sechead" }, sectionHead("02", "Photos")), photoPane);
  body.append(h("div", { class: "main" }, charSec, create), modal);

  // ---------- characters
  async function refreshList() { try { chars = await (await api.fetchApi("/ghostai/characters", { cache: "no-store" })).json(); } catch { chars = []; } }
  function useCharacter(c) {   // c: an entry of /ghostai/characters (or a new, empty one)
    const switched = c.name !== curName();
    cur = c;
    if (switched) dsInfo = null;   // the last character's dataset (and its trigger word) never carries over
    const angles = {};
    for (const [k, f] of Object.entries(c.files || {}))
      if (LABEL[k] || (EXPR_LABEL[k] && (c.kept || []).includes(k))) angles[k] = `${f.subfolder}/${f.filename} [output]`;
    setW("character", JSON.stringify({ name: c.name, angles }));
    refresh();
    if (switched) loadDataset();
    // the Gallery shows only this character's images
    for (const g of app.graph?._nodes || []) if (g.type === "GhostAIGallery") g._gxRefreshHistory?.();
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
  async function uploadScenes(fs) {
    fs = (Array.isArray(fs) ? fs : [fs]).filter((f) => f?.type?.startsWith("image/"));
    const refs = [];
    for (const [i, f] of fs.entries()) {
      if (fs.length > 1) note(`Uploading ${i + 1} of ${fs.length}…`);
      try { refs.push(await upload(f)); } catch (err) { note(`Upload failed: ${err.message || err}`); }
    }
    if (refs.length) { setPhotos([...photos(), ...refs]); if (fs.length > 1) note(`${refs.length} photos added`); }
  }

  // ---------- the batch: one job per photo in ComfyUI's queue, tagged with a batch id (in the "dataset" input) so the
  // panel can count and stop them, also after a page reload
  let batch = null;    // the batch started here: { id, total, queued, out, workflow, list, tag }
  let inQueue = 0, nowRunning = false;
  const batchOf = (nd) => { try { return JSON.parse(nd?.inputs?.dataset || "{}").batch || ""; } catch { return ""; } };
  async function ourJobs() {   // this node's batch jobs in ComfyUI's queue: [prompt id, running?]
    const q = await (await api.fetchApi("/queue", { cache: "no-store" })).json();
    const out = [];
    for (const [items, run] of [[q.queue_running || [], true], [q.queue_pending || [], false]])
      for (const it of items)
        for (const nd of Object.values(it?.[2] || {}))
          if (nd?.class_type === "GhostAIContent" && batchOf(nd)) { out.push([it[1], run]); break; }
    return out;
  }
  // ComfyUI's own reason ("Required input is missing: model"), not just "Prompt execution failed"
  function queueError(err) {
    const ne = err?.response?.node_errors || err?.node_errors;
    const first = ne && Object.values(ne)[0];
    const e = first?.errors?.[0];
    return e ? `${first.class_type}: ${e.message}${e.details ? ` (${e.details})` : ""}` : err?.message || String(err);
  }
  async function queueAll() {
    const b = batch;
    b.queueing = true;
    // each photo its own seed: the Seed node's value plus a step per photo
    const nz = b.out[b.nid].inputs.noise, seedNode = Array.isArray(nz) ? String(nz[0]) : null;
    // the Seed node's "randomize" only acts on ComfyUI's own Run button: Create picks a new seed itself, unless the
    // Seed node is set to fixed (then the same seeds again, to repeat a batch)
    const sn = seedNode ? app.graph.getNodeById(Number(seedNode)) : null;
    const ctl = sn?.widgets?.find((w) => w.name === "control_after_generate")?.value;
    let base = Number(b.out[seedNode]?.inputs?.noise_seed ?? 0);
    if (ctl !== "fixed") {
      base = Math.floor(Math.random() * 2 ** 40);
      const sw = sn?.widgets?.find((w) => w.name === "noise_seed");
      if (sw) sw.value = base;   // the Seed node shows the seed of the first photo
    }
    try {
      for (const [i, ref] of b.list.entries()) {
        if (b.stopped) return;
        const out = JSON.parse(JSON.stringify(b.out));
        Object.assign(out[b.nid].inputs, { scene_image: ref, dataset: b.tag, notes: "" });
        if (out[seedNode]?.inputs && "noise_seed" in out[seedNode].inputs) out[seedNode].inputs.noise_seed = (base + 104729 * i) % 2 ** 48;
        await api.queuePrompt(0, { output: out, workflow: b.workflow });
        b.queued++;
      }
    } finally { b.queueing = false; }
  }
  async function startBatch() {
    const why = missing();
    if (why) return note(why);
    let p;
    try { p = await app.graphToPrompt(); } catch (err) { return note(`Couldn't start: ${err.message || err}`); }
    const nid = String(node.id);
    if (!p?.output?.[nid]) return note("Couldn't start: this node isn't part of the workflow's run.");
    node.properties.gx_trigger = trigger(); node.properties.gx_trigger_for = curName(); trigIn.value = trigger();
    const id = `b${Date.now().toString(36)}`;
    // only this node and its Gallery (an Upscaler in the same workflow doesn't run with every photo)
    const gals = app.graph._nodes.filter((n) => n.type === "GhostAIGallery").map((n) => n.id);
    batch = { id, nid, list: photos(), queued: 0, out: onlyPart(p.output, [nid, ...gals]), workflow: p.workflow, tag: dsTag(id) };
    running = true; refresh();
    try { await queueAll(); } catch (err) { note(`Couldn't queue: ${queueError(err)}`); }
    watch(1200);
  }
  async function stopBatch() {
    if (batch) batch.stopped = true;
    let jobs = [];
    try { jobs = await ourJobs(); } catch {}
    const ids = jobs.filter(([, run]) => !run).map(([id]) => id);
    if (ids.length) {
      try { await api.fetchApi("/queue", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ delete: ids }) }); }
      catch (err) { return note(`Couldn't stop: ${err.message || err}`); }
    }
    note(`Stopping: ${jobs.some(([, run]) => run) ? "the image being made now finishes, " : ""}${ids.length} taken out of the queue`);
    sync();
  }
  let pollT = null;
  const watch = (ms = 3000) => { clearTimeout(pollT); pollT = setTimeout(() => { if (node.graph) sync(); }, ms); };
  let syncing = false;   // one check at a time: two at once each topped up a round
  async function sync() {
    if (syncing) return watch(800);
    syncing = true;
    try { await syncNow(); } finally { syncing = false; }
  }
  async function syncNow() {
    let jobs;
    try { jobs = await ourJobs(); } catch { return watch(); }
    const before = inQueue;
    inQueue = jobs.length; nowRunning = jobs.some(([, run]) => run);
    if (inQueue < before) loadDataset();
    running = inQueue > 0 || !!batch?.queueing;
    if (!running && batch) { batch = null; loadDataset(); }
    refresh();
    if (running) watch();
  }

  // ---------- state checks
  const angles = () => charJson().angles || {};
  function missing() {
    if (!angles().face_front) return "Add the character's Face front first (01 Character).";
    if (!photos().length) return "Upload the photo to recreate first.";
    if (!trigger()) return "Type a trigger word for the dataset first.";
    return "";
  }
  node._gxBusy = () => sync();
  node._gxContentDone = (info) => {
    if (info?.used) status.dataset.used = `Used ${info.used.map((k) => LABEL[k] || EXPR_LABEL[k] || k).join(" · ")}`;
    sync();
  };
  // the Gallery compares results with the scene photo
  node._gxEditSource = () => {
    if (!W("scene_image").value || photos().length > 1) return null;   // a batch: which photo a result came from isn't known here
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
    // what the Character Sheet keeps (read from the face front + its Always keep notes): kept in every photo here too
    const keeps = [cur?.worn, cur?.notes].filter((x) => x && x.trim()).join("; ");
    path.textContent = noteText || (!n ? "" : isSaved(n) ? `Saved in output/characters/${n}/${keeps ? ` · Always keeps: ${keeps}` : ""}` : "New · saved once you upload an angle");
    path.title = keeps ? `Kept in every photo, from the Character Sheet: ${keeps}` : "";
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

    const list = photos(), sv = list[0] || "";
    setImg(sceneImg, sv ? viewUrl(parseRef(sv)) : null);
    if (list.length) {
      if (bgrid._key !== list.join("|")) {
        const removed = bgrid._key && bgrid._key.split("|").length > list.length;   // a photo taken out: stay on this page
        bgrid._key = list.join("|"); drawBatch(list, removed);
      }
      bgrid.style.display = ""; bpager.style.display = "";
    }
    else { bgrid._key = ""; bgrid.replaceChildren(); bgrid.style.display = "none"; bpager.style.display = "none"; }
    scene.classList.toggle("has", list.length > 0);
    scenePh.style.display = list.length ? "none" : "";
    sceneX.style.display = list.length ? "" : "none";
    badge.textContent = list.length === 1 ? "1 photo" : `${list.length} photos`;
    badge.style.display = list.length ? "" : "none";
    const auto = autoOn();
    autoSw.set(auto);
    if (document.activeElement !== trigIn) trigIn.value = n ? trigger() : "";
    trigIn.placeholder = defaultTrigger(n);
    if (W("dataset") && n) W("dataset").value = dsTag();   // a run from ComfyUI's own Run button gets captions too
    layoutFrame();
    gens.set(W("generations").value || 1);
    const g = Number(W("generations").value || 1);
    gensHint.textContent = g === 1 ? "One take" : `${g} different takes · keep the best`;

    const why = missing(), np = list.length;
    const total = np * g;
    runBtn.disabled = false;
    runBtn.classList.toggle("busy", false);
    runBtn.classList.toggle("stop", running);
    runBtn.firstChild.replaceWith(icon(running ? "stop" : "play"));
    runBtn.lastChild.textContent = running ? "Stop after this image" : total > 1 ? `Create ${total} images` : "Create";
    const left = running ? `${inQueue} photo${inQueue === 1 ? "" : "s"} in the queue` : "";
    status.textContent = noteText || (running ? `${nowRunning ? "Making an image" : "Waiting"} · ${left}` : why || status.dataset.used || "");
    status.classList.toggle("warn", !!noteText || (!running && !!why));
  }

  const panelH = () => (node.properties.gx_folded ? H_SHUT : H_OPEN);
  node.addDOMWidget("ghostai_panel", "ghostai_panel", root, { serialize: false, getMinHeight: panelH, getMaxHeight: panelH });
  function fitNode() { requestAnimationFrame(() => node.setSize([Math.max(PANEL_W, node.size[0]), node.computeSize()[1]])); app.graph?.setDirtyCanvas(true, true); }
  node._gxFit = fitNode;
  node._gxRefresh = () => { refreshList().then(adoptFromList); loadDataset(); };
  refreshList().then(adoptFromList);
  refresh();
  loadDataset();
  sync();   // a batch still in the queue after a page reload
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
    nodeType.prototype.onConfigure = function (info) {
      const r = configured?.apply(this, arguments);
      // a workflow saved with Playground / From prompt (10 values, the 3rd a mode): its values put back by name
      const v = info?.widgets_values;
      if (Array.isArray(v) && v.length >= 9 && ["playground", "recreate", "prompt", "dataset"].includes(v[2]))
        OLD_WIDGETS.forEach((n, i) => { const w = this.widgets?.find((x) => x.name === n); if (w && i < v.length && v[i] !== undefined) w.value = v[i]; });
      const ds = this.widgets?.find((x) => x.name === "dataset");
      if (ds && typeof ds.value === "string" && !ds.value.startsWith("{")) ds.value = "";
      setTimeout(() => { upgradeModels(this); addReader(this); this._gxRefresh?.(); this._gxFit?.(); }, 0);
      return r;
    };
  },
});

// A workflow saved before 2026-12-14 feeds the node from one "H3 models" box (GhostAIH3Models -> "models"); the node now
// takes ComfyUI's own loaders. Such a workflow is rebuilt on load: the loaders are added where the box was (with its
// model names), the realism LoRA and a Seed node too, everything wired up, and the box removed.
function upgradeModels(node) {
  const g = node.graph, LG = window.LiteGraph;
  if (!g || !LG) return;
  const NEED = [["model", "MODEL"], ["clip", "CLIP"], ["vae", "VAE"], ["noise", "NOISE"]];
  const slot = (n) => node.inputs?.findIndex((i) => i.name === n) ?? -1;
  if (NEED.every(([n]) => slot(n) >= 0 && node.inputs[slot(n)].link != null)) return;
  const old = g._nodes.find((n) => n.type === "GhostAIH3Models");
  const ov = (k, d) => old?.widgets?.find((w) => w.name === k)?.value || d;
  const at = old ? [old.pos[0], old.pos[1] - 10] : [node.pos[0] - 612, node.pos[1] + 990];
  const mk = (type, title, vals, dy) => {
    const n = LG.createNode(type);
    n.title = title;
    g.add(n);
    n.pos = [at[0], at[1] + dy];
    n.size = [560, n.size[1]];
    vals.forEach((v, i) => { if (n.widgets?.[i]) n.widgets[i].value = v; });
    return n;
  };
  const unet = mk("UNETLoader", "Load Diffusion Model · MiniMax H3 Image", [ov("diffusion_model", "minimax_h3_image_pruned_int8_convrot.safetensors"), "default"], 0);
  const lora = mk("LoraLoaderModelOnly", "Load LoRA · realism", ["MMH3-RealismSlider-V1.safetensors", 1.2], 112);
  const clip = mk("CLIPLoader", "Load CLIP · H3 text encoder", [ov("text_encoder", "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors"), "minimax", "default"], 224);
  const vae = mk("VAELoader", "Load VAE · H3", [ov("vae", "minimax_h3_image_vae_fp16.safetensors")], 360);
  const seed = mk("RandomNoise", "Seed (each photo gets its own)", [1, "randomize"], 448);
  const oldIn = slot("models");
  if (oldIn >= 0) node.removeInput(oldIn);
  for (const [n, t] of NEED) if (slot(n) < 0) node.addInput(n, t);
  unet.connect(0, lora, 0);
  lora.connect(0, node, slot("model"));
  clip.connect(0, node, slot("clip"));
  vae.connect(0, node, slot("vae"));
  seed.connect(0, node, slot("noise"));
  if (old) g.remove(old);
  g.setDirtyCanvas?.(true, true);
  console.log("[GhostAI] Content Generator: updated to the visible model loaders");
}

// The photo reader (2026-12-22, "can I swap the Qwen 27B or is it hardcoded?"): the model that reads each photo and
// writes the captions is a visible Load CLIP node wired into the node's "reader" input. A workflow saved before that has
// no such node (the model was the hidden prompt_enhancer setting, which still works): it gets the loader once, under the
// other loaders, set to the model it used. Someone who removes it later keeps it removed (gx_reader is saved).
function addReader(node) {
  const g = node.graph, LG = window.LiteGraph;
  if (!g || !LG || node.properties?.gx_reader) return;
  const i = node.inputs?.findIndex((s) => s.name === "reader") ?? -1;
  if (i < 0) return;
  node.properties = node.properties || {};
  node.properties.gx_reader = 1;
  if (node.inputs[i].link != null) return;
  const loaders = g._nodes.filter((n) => ["UNETLoader", "LoraLoaderModelOnly", "CLIPLoader", "VAELoader", "RandomNoise"].includes(n.type));
  const x = loaders.length ? Math.min(...loaders.map((n) => n.pos[0])) : node.pos[0] - 612;
  const y = loaders.length ? Math.max(...loaders.map((n) => n.pos[1] + n.size[1])) + 50 : node.pos[1] + 1500;
  const pe = node.widgets?.find((w) => w.name === "prompt_enhancer")?.value || "qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors";
  const r = LG.createNode("CLIPLoader");
  if (!r) return;
  r.title = "Photo reader · reads the photos, writes the captions";
  g.add(r);
  r.pos = [x, y];
  r.size = [560, r.size[1]];
  [pe, "minimax", "default"].forEach((v, k) => { if (r.widgets?.[k]) r.widgets[k].value = v; });
  r.connect(0, node, i);
  // the boxes (groups) around the loaders grow to take it in
  const bottom = y + r.size[1] + 24;
  for (const gr of g._groups || []) {
    const b = gr._bounding || gr.bounding;
    if (b && x >= b[0] && x < b[0] + b[2] && y - 80 >= b[1] && y - 80 < b[1] + b[3] && b[1] + b[3] < bottom) b[3] = bottom - b[1];
  }
  g.setDirtyCanvas?.(true, true);
  console.log("[GhostAI] Content Generator: added the Photo reader loader");
}

// (2026-12-22) The loaders' other settings (weight dtype, CLIP type, device) used to be hidden on loaders marked gx_tidy;
// every setting now shows, so people can see and change all of it.

