// GhostAI Character Sheet panel: the sheet grows down like roots from the two uploads.
//   Tree: image-only tiles (hover for details). Front face / front body tiles: click = upload. Any other angle: click
//   to open it big, compare it with any image you have, and render / regenerate / upload it.
//   No fixed order: anything whose references are rendered can be rendered (glowing tiles). No Keep step (2026-12-08):
//   a render is used as soon as it exists; regenerate anything you don't like. An angle is either blank or a
//   finished render: if something it was built from changes, it goes blank again.
// LABEL / REFS / STEPS must match ghostai_sheet.py. Per-character state lives in output/characters/<name>/character.json.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { injectGhostTheme, h, ghostIcon, ghostPanel, sectionHead, hideWidget, ghostNodeChrome, noDefaultPreview, dismissable, nameFromFile, toggle } from "./ghost_ui.js";

const LABEL = {
  face_front: "Face front", body_front: "Body front",
  face_profile_left: "Profile left", face_3q_left: "Face 3/4 left", face_profile_right: "Profile right", face_3q_right: "Face 3/4 right",
  body_side_left: "Side left", body_3q_left: "3/4 left", body_3q_right: "3/4 right", body_side_right: "Side right", body_back: "Back",
  head_back: "Back of head", face_3q_back: "Face 3/4 back left", body_3q_back: "3/4 back left",
  face_3q_back_right: "Face 3/4 back right", body_3q_back_right: "3/4 back right",
};
// expressions (built from the face front alone; must match EXPRESSIONS in ghostai_sheet.py)
const EXPRS = [["expr_soft_smile", "Soft smile"], ["expr_big_smile", "Big smile"], ["expr_laugh", "Laughing"], ["expr_smirk", "Smirk"],
  ["expr_pout", "Pout"], ["expr_sultry", "Sultry"], ["expr_surprised", "Surprised"], ["expr_tongue", "Tongue out"]];
for (const [k, l] of EXPRS) LABEL[k] = l;
const EXPR_KEYS = EXPRS.map(([k]) => k);
const UPLOADS = ["face_front", "body_front"];
const STEPS = ["face_profile_left", "face_profile_right", "face_3q_left", "face_3q_right", "head_back", "face_3q_back",
  "face_3q_back_right", "body_back", "body_side_left", "body_3q_left", "body_3q_right", "body_side_right", "body_3q_back",
  "body_3q_back_right", ...EXPR_KEYS];
const REFS = {
  face_profile_left: ["face_front"], face_profile_right: ["face_front"],
  face_3q_left: ["face_front"], face_3q_right: ["face_front"],   // 3/4 faces: from the face front alone (2026-12-03)
  // the back of the head (3:4): the hair from behind, rebuilt from the two profiles (+ the face front and the body front)
  head_back: ["face_front", "face_profile_left", "face_profile_right", "body_front"],
  // turned bodies are cut just below the chin (no head, the hair below the chin stays): from the body front alone (2026-12-06)
  body_back: ["body_front"], body_side_left: ["body_front"], body_3q_left: ["body_front"],
  body_3q_right: ["body_front"], body_side_right: ["body_front"],
  // the 3/4 back views (2026-12-16), one to each side: from their back view + the side they turn toward; they need
  // the back first ("face_3q_back" / "body_3q_back" are the left ones)
  face_3q_back: ["head_back", "face_profile_left"], body_3q_back: ["body_back", "body_side_left"],
  face_3q_back_right: ["head_back", "face_profile_right"], body_3q_back_right: ["body_back", "body_side_right"],
  ...Object.fromEntries(EXPR_KEYS.map((k) => [k, ["face_front"]])),
};
// what an angle goes blank for when it changes (default: all its references). "The back is separate": regenerating a
// profile no longer blanks the back of the head, and the 3/4 back views only follow their back (TRACK in ghostai_sheet.py)
const TRACK = { head_back: ["face_front", "body_front"], face_3q_back: ["head_back"], body_3q_back: ["body_back"],
  face_3q_back_right: ["head_back"], body_3q_back_right: ["body_back"] };
const tracked = (k) => TRACK[k] || REFS[k];
// the kept opposite profile also goes to a profile: its front edge only, as a silhouette (see OPTIONAL in ghostai_sheet.py)
const OPTIONAL = { face_profile_left: ["face_profile_right"], face_profile_right: ["face_profile_left"] };
// the root tree (grid row / column): uploads on top, profiles outside, 3/4s inside, bodies under their face angle.
// Every angle looks inward: the "right" angles (nose toward the right of the frame) sit on the left, the "left" angles
// on the right, so the two profiles look at each other across the tree.
// The backs sit in the middle column with a 3/4 back view on each side, joined to them sideways (2026-12-16).
const TREE = {
  face_profile_right: [2, 1], face_profile_left: [2, 7],
  face_3q_right: [3, 2], face_3q_back_right: [3, 3], head_back: [3, 4], face_3q_back: [3, 5], face_3q_left: [3, 6],
  body_side_right: [4, 1], body_3q_right: [4, 2], body_3q_back_right: [4, 3], body_back: [4, 4], body_3q_back: [4, 5],
  body_3q_left: [4, 6], body_side_left: [4, 7],
};
const COLS = 7;
const EDGES = [["ROOT", "face_profile_left"], ["ROOT", "face_profile_right"], ["face_profile_left", "head_back"], ["face_profile_right", "head_back"], ["head_back", "body_back"],
  ["ROOT", "face_3q_left"], ["ROOT", "face_3q_right"], ["face_profile_left", "body_side_left"],
  ["face_3q_left", "body_3q_left"], ["face_3q_right", "body_3q_right"], ["face_profile_right", "body_side_right"],
  ["head_back", "face_3q_back"], ["body_back", "body_3q_back"], ["head_back", "face_3q_back_right"], ["body_back", "body_3q_back_right"]];
const SIDEWAYS = (a, b) => TREE[a] && TREE[b] && TREE[a][0] === TREE[b][0];   // same row: joined side to side
const WIDGET = { face_front: "face_image", body_front: "body_image" };
// the profiles' link: the kept profile feeds the other one's outline (drawn only while it can, or does)
const LINK = ["face_profile_right", "face_profile_left"];
const ROW_GAP = 54;                       // room for the root lines to bend
const PANEL_W = 1300, PANEL_H = 1062;

const ICONS = {
  back: '<path d="M19 12H6M11 6l-6 6 6 6"/>',
  redo: '<path d="M19 12a7 7 0 1 1-2.05-4.95"/><path d="M19.5 4.5V9H15"/>',
  play: '<path d="M8 5.5v13l10-6.5z"/>',
  check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
  up: '<path d="M12 20V9M7 13.5l5-5 5 5M5 4h14"/>',
  down: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  lock: '<rect x="5.5" y="11" width="13" height="9" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
  sheet: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 12h17M9.5 4.5v15M14.5 4.5v15"/>',
  dot: '<circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none"/>',
  compare: '<rect x="3.5" y="5" width="7.5" height="14" rx="1.5"/><rect x="13" y="5" width="7.5" height="14" rx="1.5"/>',
  chev: '<path d="M6 9l6 6 6-6"/>',
  undo: '<path d="M9 14l-5-5 5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><path d="M15.5 5.6a3 3 0 0 1 0 5.8M17.5 14.4c1.7.6 2.8 2.2 3 4.6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4.5 7h15M10 4h4M6.5 7l1 12.5h9l1-12.5M10 11v5.5M14 11v5.5"/>',
  all: '<path d="M4.5 6.5v11l7-5.5z"/><path d="M12.5 6.5v11l7-5.5z"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2.2"/>',
  hist: '<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6"/><path d="M3.5 4.5V9H8"/><path d="M12 8v4.5l3 2"/>',
  cap: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M7 10h10M7 14h6"/>',
  // page tabs: a figure with an orbit (angles all around), a smiling face (expressions)
  angles: '<circle cx="12" cy="5.2" r="2.1"/><path d="M12 7.6v6.2M9 10.2h6M12 13.8l-2.2 4.6M12 13.8l2.2 4.6"/><path d="M4.2 13.4c-1.3.8-1.9 1.6-1.9 2.4 0 2.4 4.3 4.2 9.7 4.2s9.7-1.8 9.7-4.2c0-.8-.7-1.7-2-2.4"/><path d="M18.6 11.8l1.4 1.6-1.9.9"/>',
  smile: '<circle cx="12" cy="12" r="8.6"/><path d="M8.3 14.2c1 1.5 2.3 2.2 3.7 2.2s2.7-.7 3.7-2.2"/><path d="M9.2 9.6v.6M14.8 9.6v.6" stroke-width="2.4"/>',
};
const icon = (k, cls = "ico") => {
  const el = document.createElement("span");
  el.className = cls;
  el.innerHTML = `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
  return el;
};

const CSS = String.raw`
.gxcs .ico{display:inline-block; flex:none; width:13px; height:13px; opacity:.85}
.gxcs .gx-head{gap:14px}
.gxcs .nameIn{width:260px; height:34px; background:rgba(var(--gx-w-rgb),.02); border:1px solid var(--gx-line); border-radius:9px; color:var(--gx-ecto);
  font:600 14px/1 var(--gx-sans); padding:0 11px; outline:none; transition:border-color .25s, box-shadow .3s}
.gxcs .nameIn:focus{border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gxcs .path{font:500 10px/1.3 var(--gx-sans); color:var(--gx-faint); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:380px}
.gxcs .hbtn{display:flex; align-items:center; gap:8px; height:32px}
.gxcs .hbtn:disabled{opacity:.35; cursor:default; box-shadow:none}
.gxcs .main{flex:1; display:flex; flex-direction:column; padding:14px 18px 18px; min-height:0}
.gxcs .view{flex:1; min-height:0; display:none; flex-direction:column}
.gxcs .view.on{display:flex; animation:gx-materialize .25s var(--gx-ease)}
.gxcs .legend{display:flex; gap:16px; margin-left:12px; flex:none; font:600 9px/1 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase; color:var(--gx-faint)}
.gxcs .legend span{display:flex; align-items:center; gap:6px}
.gxcs .legend i{width:9px; height:9px; border-radius:50%; display:inline-block; border:1px solid var(--gx-line-3)}
.gxcs .legend i.k{background:var(--gx-ecto); border-color:var(--gx-ecto)} .gxcs .legend i.r{box-shadow:0 0 6px rgba(var(--gx-glow-rgb),.8); border-color:var(--gx-ecto)}
.gxcs .tophead{display:flex; align-items:center; gap:14px; margin-bottom:6px}
.gxcs .tophead .gx-sec{flex:1; margin:0}
/* page tabs */
.gxcs .ptabs{display:flex; gap:10px; padding:12px 18px 0}
/* notes: details every angle keeps (glasses, a braid ...), next to the page tabs */
.gxcs .notesbox{flex:1; min-width:0; display:flex; flex-direction:column; justify-content:center; gap:6px; height:52px; padding:0 14px;
  border:1px solid var(--gx-line); border-radius:12px; background:rgba(var(--gx-w-rgb),.02); transition:border-color .25s, box-shadow .3s}
.gxcs .notesbox:focus-within{border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gxcs .notesbox span{font:600 9.5px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-faint)}
.gxcs .notesbox > span{white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.gxcs .notesbox span em{font-style:normal; letter-spacing:.02em; text-transform:none; color:var(--gx-faint); opacity:.8}
.gxcs .notesbox input, .gxcs .fixbox input{width:100%; min-width:0; border:none; outline:none; background:transparent; color:var(--gx-text); font:500 12.5px/1.2 var(--gx-sans); padding:0}
.gxcs .notesbox input::placeholder, .gxcs .fixbox input::placeholder{color:var(--gx-faint); opacity:.75}
.gxcs .notesbox.has span{color:var(--gx-ecto)}
/* a fix for the next render of this angle only (big view) */
.gxcs .fixbox{display:flex; align-items:center; gap:12px; height:40px; margin-top:12px; padding:0 14px; border:1px solid var(--gx-line); border-radius:9px;
  background:rgba(var(--gx-w-rgb),.02); transition:border-color .25s, box-shadow .3s}
.gxcs .fixbox:focus-within{border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gxcs .fixbox span{flex:none; font:600 9.5px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-faint); white-space:nowrap}
.gxcs .fixbox.has span{color:var(--gx-ecto)}
.gxcs .ptab{appearance:none; cursor:pointer; display:flex; align-items:center; gap:11px; min-width:230px; height:52px; padding:0 18px 0 8px;
  border-radius:12px; border:1px solid var(--gx-line); background:rgba(var(--gx-w-rgb),.02); color:var(--gx-dim); text-align:left;
  transition:border-color .25s, background .25s, box-shadow .3s, color .25s}
.gxcs .ptab:hover{border-color:var(--gx-line-3); color:var(--gx-text); background:rgba(var(--gx-w-rgb),.04)}
.gxcs .ptab .pico{width:36px; height:36px; border-radius:9px; display:grid; place-items:center; border:1px solid var(--gx-line-2);
  background:rgba(var(--gx-w-rgb),.03); transition:background .25s, color .25s, box-shadow .3s, border-color .25s}
.gxcs .ico.big{width:22px; height:22px; opacity:1}
.gxcs .ptab .ptx{display:flex; flex-direction:column; gap:4px}
.gxcs .ptab b{font:700 12px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase}
.gxcs .ptab small{font:500 10.5px/1 var(--gx-sans); color:var(--gx-faint)}
.gxcs .ptab.on{color:var(--gx-ecto); border-color:var(--gx-line-3); background:rgba(var(--gx-acc2-rgb),.08); box-shadow:var(--gx-glow-soft)}
.gxcs .ptab.on .pico{background:var(--gx-ecto); color:var(--gx-bg); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxcs .ptab.on small{color:var(--gx-dim)}
.gxcs .ptab.busy .pico{animation:gx-breathe 1.6s ease-in-out infinite}
/* the expressions page */
.gxcs .ebox{flex:1; min-height:0; display:flex; gap:28px; align-items:flex-start; padding-top:10px; --ew:200px}
.gxcs .esrc{flex:none; width:calc(var(--ew) * .8); display:flex; flex-direction:column; gap:6px; padding-top:calc(var(--ew) * .6)}
.gxcs .esrc .tile{width:100%; cursor:default}
.gxcs .esrc b{font:700 10px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-text); margin-top:4px}
.gxcs .esrc span{font:500 10px/1.3 var(--gx-sans); color:var(--gx-faint)}
.gxcs .esrc .hlock{display:flex; flex-direction:column; gap:7px; margin-top:16px; padding-top:14px; border-top:1px solid var(--gx-line)}
.gxcs .esrc .hrow{display:flex; align-items:center; gap:9px}
.gxcs .esrc .hrow b{margin:0}
.gxcs .egrid{flex:1; min-width:0; display:grid; grid-template-columns:repeat(4, var(--ew)); gap:18px; justify-content:center; align-content:start}
.gxcs .egrid .tile{width:var(--ew)}
/* the tree */
.gxcs .tree{position:relative; flex:1; min-height:0; display:grid; grid-template-columns:repeat(${COLS},1fr); grid-template-rows:auto auto auto auto;
  row-gap:${ROW_GAP}px; align-content:start; align-items:start; justify-items:center; padding-top:6px; --tw:120px}
.gxcs .roots{position:absolute; inset:0; width:100%; height:100%; pointer-events:none; overflow:visible; z-index:0}
.gxcs .roots path{fill:none; stroke:rgba(var(--gx-acc-rgb),.16); stroke-width:1.4; stroke-linecap:round; stroke-dasharray:4 5; transition:stroke .3s, opacity .3s}
.gxcs .roots path.live{stroke:rgba(var(--gx-acc-rgb),.55); stroke-dasharray:none; filter:drop-shadow(0 0 3px rgba(var(--gx-glow-rgb),.45))}
.gxcs .roots path.link{stroke-width:1.1; stroke-dasharray:2 6; opacity:0}
.gxcs .roots path.link.live{stroke:rgba(var(--gx-acc-rgb),.34); stroke-dasharray:2 6; filter:none; opacity:1}
/* a render ("the wave looks a bit cheap"): soft orbs of light flow along each line from the image(s) it
   is built from into the tile being made, three at a time, over a slow stream of fine sparks; the line breathes. The
   tile being made gets a light that runs around its border, a slow glow developing inside, and a real progress bar
   (the sampler's steps) with the time so far. */
.gxcs .roots path.stream{fill:none; stroke:rgba(var(--gx-acc-rgb),.75); stroke-width:1.6; stroke-linecap:round; stroke-dasharray:0 9;
  opacity:0; transition:opacity .4s}
.gxcs .roots path.stream.on{opacity:.8; animation:gxcs-stream .55s linear infinite}
@keyframes gxcs-stream{to{stroke-dashoffset:-9}}
.gxcs .roots .orbs{display:none} .gxcs .roots .orbs.on{display:inline}
.gxcs .roots .orb .halo{fill:rgba(var(--gx-glow-rgb),.55); filter:blur(4px)}
.gxcs .roots .orb .mid{fill:var(--gx-ecto); filter:blur(1px)}
.gxcs .roots .orb .core{fill:#fff}
.gxcs .roots path.feeding{stroke:rgba(var(--gx-acc-rgb),.5); stroke-dasharray:none;
  filter:drop-shadow(0 0 3px rgba(var(--gx-glow-rgb),.5)); animation:gxcs-breathe 2.8s ease-in-out infinite}
@keyframes gxcs-breathe{0%,100%{stroke:rgba(var(--gx-acc-rgb),.35)}50%{stroke:rgba(var(--gx-acc-rgb),.7)}}
.gxcs .tile.source{border-color:var(--gx-line-3); box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.3), 0 0 18px rgba(var(--gx-glow-rgb),.22);
  animation:gxcs-source 2.8s ease-in-out infinite}
@keyframes gxcs-source{0%,100%{box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.22), 0 0 12px rgba(var(--gx-glow-rgb),.14)}
  50%{box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.45), 0 0 26px rgba(var(--gx-glow-rgb),.32)}}
@property --gxcs-a{syntax:'<angle>'; initial-value:0deg; inherits:false}
.gxcs .tile.rendering{border-color:rgba(var(--gx-acc-rgb),.18); box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.12), 0 0 30px rgba(var(--gx-glow-rgb),.2);
  animation:gxcs-make 2.8s ease-in-out infinite}
@keyframes gxcs-make{0%,100%{box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.12), 0 0 22px rgba(var(--gx-glow-rgb),.16)}
  50%{box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.3), 0 0 40px rgba(var(--gx-glow-rgb),.3)}}
.gxcs .tile.rendering img.in{filter:saturate(.5) brightness(.55) blur(1px)}
.gxcs .tile.rendering::before, .gxcs .stage.rendering::before{content:""; position:absolute; inset:0; z-index:4; border-radius:inherit; padding:1.6px;
  pointer-events:none; background:conic-gradient(from var(--gxcs-a), transparent 0deg 200deg, rgba(var(--gx-acc-rgb),.35) 280deg,
  var(--gx-ecto) 336deg, #fff 356deg, transparent 360deg);
  -webkit-mask:linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite:xor; mask-composite:exclude;
  animation:gxcs-spin 2.6s linear infinite}
@keyframes gxcs-spin{to{--gxcs-a:360deg}}
.gxcs .tile.rendering::after, .gxcs .stage.rendering::after{content:""; position:absolute; inset:-35%; z-index:1; pointer-events:none;
  background:radial-gradient(32% 30% at 34% 38%, rgba(var(--gx-glow-rgb),.26), transparent 70%),
    radial-gradient(30% 34% at 68% 64%, rgba(var(--gx-acc2-rgb),.22), transparent 70%),
    radial-gradient(22% 22% at 60% 30%, rgba(var(--gx-acc-rgb),.14), transparent 70%);
  filter:blur(10px); animation:gxcs-develop 9s ease-in-out infinite alternate}
@keyframes gxcs-develop{0%{transform:rotate(0deg) scale(1)}50%{transform:rotate(120deg) scale(1.12)}100%{transform:rotate(240deg) scale(.96)}}
.gxcs .prog{position:absolute; left:0; right:0; bottom:0; z-index:5; padding:0 10px 9px; display:flex; flex-direction:column; gap:6px; pointer-events:none}
.gxcs .prog .row{display:flex; justify-content:space-between; align-items:baseline; gap:6px}
.gxcs .prog .row .t{color:var(--gx-dim); font-variant-numeric:tabular-nums}
.gxcs .prog span{white-space:nowrap; font:600 8.5px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-ecto);
  text-shadow:0 0 8px rgba(var(--gx-glow-rgb),.8)}
.gxcs .prog .bar{position:relative; height:2px; border-radius:2px; background:rgba(var(--gx-acc-rgb),.14); overflow:hidden}
.gxcs .prog .bar i{position:absolute; left:0; top:0; bottom:0; width:0; border-radius:2px; transition:width 1s linear;
  background:linear-gradient(90deg, rgba(var(--gx-acc-rgb),.4), var(--gx-ecto)); box-shadow:0 0 8px rgba(var(--gx-glow-rgb),.9)}
.gxcs .prog.wait .bar i{width:28% !important; animation:gxcs-wait 1.8s ease-in-out infinite}
@keyframes gxcs-wait{0%{left:-28%}100%{left:100%}}
.gxcs .stage .prog{padding:0 18px 16px} .gxcs .stage .prog span{font-size:10px}
.gxcs .tile.queued{border-style:dashed; border-color:var(--gx-line-3)}
.gxcs .tile.queued .ph{color:var(--gx-dim)}
.gxcs .batch{display:flex; align-items:center; gap:8px; flex:none}
.gxcs .batch .gx-btn span, .gxcs .legend span{white-space:nowrap}
.gxcs .batch .gx-btn{display:flex; align-items:center; gap:7px; height:30px; font-size:9.5px}
.gxcs .batch .gx-btn .ico{width:12px; height:12px; opacity:1}
.gxcs .batch .gx-btn:disabled{opacity:.35; cursor:default; box-shadow:none}
.gxcs .batch .bstat{font:600 9.5px/1 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase; color:var(--gx-ecto); white-space:nowrap}
@media (prefers-reduced-motion: reduce){
  .gxcs .roots .orbs.on{display:none} .gxcs .roots path.stream.on{animation:none; opacity:.5}
  .gxcs .roots path.feeding, .gxcs .tile.source, .gxcs .tile.rendering{animation:none}
  .gxcs .tile.rendering::before, .gxcs .stage.rendering::before{animation:none; --gxcs-a:200deg}
  .gxcs .tile.rendering::after, .gxcs .stage.rendering::after{animation:none}
  .gxcs .prog.wait .bar i{animation:none; left:0}
}

.gxcs .rootrow{grid-row:1; grid-column:1 / -1; display:flex; align-items:flex-end; gap:14px; z-index:1}
.gxcs .tile{position:relative; z-index:1; width:var(--tw); border-radius:10px; overflow:hidden; background:var(--gx-deep); border:1px solid var(--gx-line);
  cursor:pointer; transition:border-color .3s var(--gx-ease), box-shadow .35s var(--gx-ease), opacity .3s, transform .2s var(--gx-ease)}
.gxcs .tile:hover{transform:translateY(-2px); border-color:var(--gx-line-3)}
.gxcs .tile.face{aspect-ratio:1/1} .gxcs .tile.body{aspect-ratio:9/16}
.gxcs .tile img{position:absolute; inset:0; width:100%; height:100%; object-fit:cover; object-position:50% 25%; opacity:0; filter:blur(6px);
  transition:opacity .45s var(--gx-ease), filter .55s var(--gx-ease)}
.gxcs .tile img.in{opacity:1; filter:none}
.gxcs .tile .ph{position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; padding:0 6px; text-align:center;
  font:600 8.5px/1.35 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase; color:var(--gx-faint); pointer-events:none}
.gxcs .tile .ph .ico{width:15px; height:15px; opacity:.55}
.gxcs .tile .mark{position:absolute; left:6px; top:6px; z-index:3; width:18px; height:18px; border-radius:50%; display:flex; align-items:center; justify-content:center;
  background:rgba(var(--gx-bg-rgb),.75); color:var(--gx-dim); pointer-events:none}
.gxcs .tile .mark .ico{width:10px; height:10px; opacity:1}
.gxcs .tile.kept .mark{background:var(--gx-ecto); color:var(--gx-bg); box-shadow:var(--gx-glow-soft)}
.gxcs .tile .ov{position:absolute; inset:0; z-index:2; display:flex; flex-direction:column; justify-content:flex-end; gap:4px; padding:9px;
  background:linear-gradient(180deg, transparent 35%, rgba(var(--gx-bg-rgb),.92)); opacity:0; transition:opacity .2s; pointer-events:none}
.gxcs .tile:hover .ov{opacity:1}
.gxcs .tile .ov b{font:600 11px/1.15 var(--gx-sans); color:var(--gx-ecto)}
.gxcs .tile .ov span{font:600 8.5px/1.3 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase; color:var(--gx-dim)}
.gxcs .tile.can{border-color:var(--gx-ecto); box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.25), 0 0 24px rgba(var(--gx-acc2-rgb),.24)}
.gxcs .tile.can .ph{color:var(--gx-ecto)}
.gxcs .tile.up{border-style:dashed; border-color:var(--gx-line-2)} .gxcs .tile.up.filled{border-style:solid}
.gxcs .tile.up:not(.filled){border-color:var(--gx-ecto); box-shadow:0 0 22px rgba(var(--gx-acc2-rgb),.2)}
.gxcs .tile.up:not(.filled) .ph{color:var(--gx-ecto)}
.gxcs .tile.over{border-color:var(--gx-ecto); box-shadow:inset 0 0 30px rgba(var(--gx-glow-rgb),.2)}
.gxcs .tile.locked{opacity:.38}
/* big view */
.gxcs .bigtop{display:flex; align-items:center; gap:14px; flex-wrap:wrap; margin-bottom:10px}
.gxcs .bigtop .tt{display:flex; flex-direction:column; gap:5px; min-width:180px}
.gxcs .bigtop .tt b{font:600 19px/1 var(--gx-sans); color:var(--gx-ecto)}
.gxcs .bigtop .tt span{font:500 10.5px/1.3 var(--gx-sans); color:var(--gx-faint)}
.gxcs .bigtop .spacer{flex:1}
.gxcs .stage{position:relative; flex:1; min-height:0; border-radius:12px; border:1px solid var(--gx-line); background:var(--gx-deep); overflow:hidden; touch-action:none}
.gxcs .stage img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain; user-select:none; -webkit-user-drag:none; pointer-events:none}
.gxcs .stage .after{clip-path:inset(0 0 0 var(--x,50%))}
.gxcs .stage .handle{position:absolute; top:0; bottom:0; left:var(--x,50%); width:0; border-left:1.5px solid var(--gx-ecto); filter:drop-shadow(0 0 6px rgba(var(--gx-glow-rgb),.7)); pointer-events:none; display:none}
.gxcs .stage .knob{position:absolute; top:50%; left:0; transform:translate(-50%,-50%); width:30px; height:30px; border-radius:50%; background:rgba(var(--gx-bg-rgb),.8);
  border:1.5px solid var(--gx-ecto); box-shadow:var(--gx-glow); display:flex; align-items:center; justify-content:center; color:var(--gx-ecto); font:600 12px/1 var(--gx-sans)}
.gxcs .stage.comparing{cursor:ew-resize} .gxcs .stage.comparing .handle{display:block}
.gxcs .stage .tag{position:absolute; bottom:10px; z-index:3; padding:5px 8px; border-radius:6px; font:600 9px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase;
  color:var(--gx-ecto); background:rgba(var(--gx-bg-rgb),.75); border:1px solid var(--gx-line-2); display:none}
.gxcs .stage.comparing .tag{display:block} .gxcs .stage .tag.l{left:10px} .gxcs .stage .tag.r{right:10px}
.gxcs .stage .empty{position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; text-align:center; padding:0 40px}
/* captions (View sheet -> Generate captions, 2026-12-16) */
.gxcs .trigbox{display:flex; align-items:center; gap:10px; height:100%; padding:0 12px; border:1px solid var(--gx-line); border-radius:9px; background:rgba(var(--gx-w-rgb),.02)}
.gxcs .trigbox span{font:600 9.5px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-faint); white-space:nowrap}
.gxcs .trigbox input{flex:1; min-width:0; height:30px; border:none; outline:none; background:transparent; color:var(--gx-ecto); font:600 13px/1 var(--gx-sans)}
.gxcs .trigbox.need{border-color:var(--gx-ecto); box-shadow:0 0 14px rgba(var(--gx-acc2-rgb),.18)}
.gxcs .caplist{position:absolute; inset:0; z-index:4; display:none; overflow-y:auto; padding:14px; background:var(--gx-deep);
  grid-template-columns:repeat(auto-fill, minmax(330px, 1fr)); gap:12px; align-content:start}
.gxcs .stage.caps .caplist{display:grid}
.gxcs .capcard{display:flex; gap:12px; padding:10px; border:1px solid var(--gx-line); border-radius:10px; background:rgba(var(--gx-w-rgb),.015)}
.gxcs .capcard .ci{position:relative; flex:none; width:96px; height:128px; border-radius:8px; overflow:hidden; background:var(--gx-bg)}
.gxcs .capcard .ci img{position:absolute; inset:0; width:100%; height:100%; object-fit:cover; pointer-events:none}
.gxcs .capcard .ct{flex:1; min-width:0; display:flex; flex-direction:column; gap:6px}
.gxcs .capcard .ct b{font:600 9.5px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-dim)}
.gxcs .capcard textarea{flex:1; min-height:96px; resize:none; border:1px solid transparent; border-radius:7px; outline:none; padding:6px 7px;
  background:transparent; color:var(--gx-text); font:400 11px/1.45 var(--gx-sans)}
.gxcs .capcard textarea:focus{border-color:var(--gx-line-2); background:rgba(var(--gx-w-rgb),.02)}
.gxcs .capcard.none textarea{color:var(--gx-faint); font-style:italic}
.gxcs .caplist .capempty{grid-column:1/-1; padding:60px 20px; text-align:center; font:500 12px/1.6 var(--gx-sans); color:var(--gx-dim)}
.gxcs .stage .empty b{font:300 24px/1.2 var(--gx-sans); color:var(--gx-ecto)}
.gxcs .stage .empty span{font:500 12px/1.5 var(--gx-sans); color:var(--gx-dim); max-width:480px}
.gxcs .stage.over{border-color:var(--gx-ecto); box-shadow:inset 0 0 40px rgba(var(--gx-glow-rgb),.18)}
.gxcs .bigbar{position:relative; display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin-top:12px}
.gxcs .acts{position:relative; margin-left:auto; display:grid; grid-template-columns:repeat(3, 190px); gap:8px}
.gxcs .acts .gx-btn{display:flex; align-items:center; justify-content:center; gap:8px; height:40px; font-size:10px}
.gxcs .acts .gx-btn .ico{width:14px; height:14px; opacity:1}
.gxcs .acts .gx-btn:disabled{opacity:.3; cursor:default; box-shadow:none}
.gxcs .acts .cmpb .lbl{overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.gxcs .acts .cmpb.on{color:var(--gx-ecto); border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gxcs .cmpmenu{position:absolute; top:calc(100% + 8px); right:0; z-index:12; width:300px; max-height:420px; overflow:auto; padding:6px; border-radius:12px;
  border:1px solid var(--gx-line-3); background:rgba(var(--gx-bg-rgb),.97); box-shadow:0 12px 32px rgba(0,0,0,.6), var(--gx-glow-soft); display:none; flex-direction:column; gap:3px}
.gxcs .cmpmenu.on{display:flex; animation:gx-materialize .2s var(--gx-ease)}
.gxcs .cmpmenu .hd{padding:6px 8px 4px; font:600 9px/1 var(--gx-sans); letter-spacing:.14em; text-transform:uppercase; color:var(--gx-faint)}
.gxcs .cmpmenu .it{display:flex; align-items:center; gap:10px; min-height:46px; padding:5px 8px; border-radius:9px; cursor:pointer; color:var(--gx-text);
  font:600 11.5px/1.2 var(--gx-sans); transition:background .15s}
.gxcs .cmpmenu .it:hover{background:rgba(var(--gx-acc-rgb),.08)}
.gxcs .cmpmenu .it.on{background:rgba(var(--gx-acc-rgb),.13); box-shadow:inset 0 0 0 1px var(--gx-line-3)}
.gxcs .cmpmenu .it img{width:36px; height:36px; border-radius:7px; object-fit:cover; object-position:50% 20%; border:1px solid var(--gx-line); background:var(--gx-deep)}
.gxcs .cmpmenu .it .none{width:36px; height:36px; border-radius:7px; border:1px dashed var(--gx-line-2)}
.gxcs .cmpmenu .it .tx{display:flex; flex-direction:column; gap:4px; min-width:0}
.gxcs .cmpmenu .it .tx small{font:600 8.5px/1.3 var(--gx-sans); letter-spacing:.08em; text-transform:uppercase; color:var(--gx-faint)}
.gxcs .cmpmenu .it.cur{cursor:default; background:rgba(var(--gx-acc-rgb),.06)}
.gxcs .cmpmenu .it.off{cursor:default; opacity:.45} .gxcs .cmpmenu .it.off:hover{background:none}
.gxcs .cmpmenu .sep{height:1px; margin:4px 6px; background:var(--gx-line)}
.gxcs .bigbar .gx-btn{display:flex; align-items:center; justify-content:center; gap:8px; height:40px; font-size:10px}
.gxcs .bigbar .gx-btn .ico{width:14px; height:14px; opacity:1}
.gxcs .bigbar .gx-btn:disabled{opacity:.3; cursor:default; box-shadow:none}
.gxcs .bigbar .gx-btn.pri{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxcs .bigbar .gx-btn.pri:hover{background:var(--gx-hi)}
.gxcs .bigbar .gx-btn.pri:disabled{background:transparent; color:var(--gx-dim); border-color:var(--gx-line)}
.gxcs .modal{position:absolute; inset:0; z-index:20; display:none; align-items:center; justify-content:center; background:rgba(var(--gx-bg-rgb),.72); backdrop-filter:blur(3px)}
.gxcs .modal.on{display:flex; animation:gx-materialize .2s var(--gx-ease)}
.gxcs .modal .box{width:460px; padding:22px; border-radius:14px; border:1px solid var(--gx-line-3); background:var(--gx-panel); box-shadow:0 18px 50px rgba(0,0,0,.6), var(--gx-glow-soft)}
.gxcs .modal .box b{display:block; font:600 16px/1.25 var(--gx-sans); color:var(--gx-ecto)}
.gxcs .modal .box p{margin:10px 0 0; font:500 12px/1.55 var(--gx-sans); color:var(--gx-text)}
.gxcs .modal .box .list{margin-top:10px; display:flex; flex-wrap:wrap; gap:6px}
.gxcs .modal .box .list span{padding:4px 8px; border-radius:999px; border:1px solid var(--gx-line-2); font:600 9.5px/1 var(--gx-sans); letter-spacing:.06em; color:var(--gx-dim)}
.gxcs .modal .box .row{display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:18px}
.gxcs .modal .box .row .gx-btn{height:38px}
.gxcs .modal .box .row .go{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxcs .modal .box .row .go:hover{background:var(--gx-hi)}
.gxcs .vermenu{width:440px; max-height:600px}
.gxcs .vermenu .it{gap:14px; padding:7px 8px}
.gxcs .vermenu .it img, .gxcs .vermenu .it .none{flex:none; width:84px; height:84px; border-radius:9px}
.gxcs .vermenu.body .it img, .gxcs .vermenu.body .it .none{width:60px; height:106px; object-position:50% 30%}
.gxcs .vermenu .it .tx span{font-size:12.5px}
.gxcs .vermenu .it.off{opacity:1; cursor:default} .gxcs .vermenu .it.off img, .gxcs .vermenu .it.off .tx{opacity:.45}
.gxcs .vermenu .it .del{margin-left:auto; flex:none; height:32px; min-width:32px; padding:0 8px; border-radius:8px; display:flex; align-items:center; justify-content:center; gap:6px;
  color:var(--gx-faint); font:600 9.5px/1 var(--gx-sans); letter-spacing:.08em; text-transform:uppercase; cursor:pointer; transition:color .15s, background .15s}
.gxcs .vermenu .it .del:hover{color:#ff7b7b; background:rgba(255,90,90,.12)}
.gxcs .vermenu .it .del.arm{color:#fff; background:#d9454a}
.gxcs .vermenu .it .del .ico{width:16px; height:16px}
.gxcs .charwrap{position:relative}
.gxcs .charb .lbl{max-width:190px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.gxcs .charb.on{color:var(--gx-ecto); border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gxcs .charmenu{left:0; right:auto; width:360px}
.gxcs .charmenu .it .tx span{overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.gxcs .charmenu .it .del{margin-left:auto; flex:none; width:30px; height:30px; border-radius:8px; display:flex; align-items:center; justify-content:center;
  color:var(--gx-faint); opacity:0; transition:opacity .15s, color .15s, background .15s}
.gxcs .charmenu .it:hover .del{opacity:1}
.gxcs .charmenu .it .del:hover{color:#ff7b7b; background:rgba(255,90,90,.12)}
.gxcs .charmenu .it .del .ico{width:15px; height:15px}
.gxcs .charmenu .it.add{color:var(--gx-ecto)}
.gxcs .charmenu .it.add .none{display:flex; align-items:center; justify-content:center; border-style:solid; border-color:var(--gx-line-3)}
.gxcs .charmenu .empty{padding:8px 10px 10px; font:500 11px/1.4 var(--gx-sans); color:var(--gx-faint)}
.gxcs .nameIn:disabled{opacity:.5}
.gxcs .path.warn{color:#ffb4a8}
.gxcs .modal .box .row .go.danger{color:#fff; background:#d9454a; border-color:#d9454a; box-shadow:none}
.gxcs .modal .box .row .go.danger:hover{background:#ef5358}
.gxcs .bighint{margin-top:9px; min-height:15px; text-align:center; font:500 11px/1.4 var(--gx-sans); color:var(--gx-faint)}
`;

const safeName = (n) => (n || "").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, " ").slice(0, 60) || "Character";
const parseRef = (v) => {
  const m = /^(.*?)(?:\s*\[(input|output|temp)\])?$/.exec(v || "");
  const path = m[1], type = m[2] || "input", i = path.lastIndexOf("/");
  return { filename: i >= 0 ? path.slice(i + 1) : path, subfolder: i >= 0 ? path.slice(0, i) : "", type };
};
// every file carries a tag ("v") that changes only when the file does, so the browser keeps each image and fetches it
// again only after it really changed. The panel shows small cached JPEGs (/ghostai/thumb); Download gets the full PNG.
const fileTag = (r, v) => (r && r.v) || v || "";
const viewUrl = (r, v = "") => api.apiURL(`/view?filename=${encodeURIComponent(r.filename)}&type=${r.type || "output"}&subfolder=${encodeURIComponent(r.subfolder || "")}&v=${fileTag(r, v)}`);
const thumbUrl = (r, w, v = "") => api.apiURL(`/ghostai/thumb?filename=${encodeURIComponent(r.filename || "")}&type=${r.type || "output"}&subfolder=${encodeURIComponent(r.subfolder || "")}&w=${w}&v=${fileTag(r, v)}&i=1`);
const TILE_W = 480, BIG_W = 1400, MENU_W = 240, SHEET_W = 2400;
async function upload(file, extra = {}) {
  const body = new FormData();
  body.append("image", file);
  for (const [k, v] of Object.entries(extra)) body.append(k, v);
  const r = await api.fetchApi("/upload/image", { method: "POST", body });
  if (r.status !== 200) throw new Error(`upload failed (${r.status})`);
  const d = await r.json();
  return d.subfolder ? `${d.subfolder}/${d.name}` : d.name;
}
const emptyState = () => ({ files: {}, seeds: {}, kept: [], built_from: {}, ids: {}, canonical: {}, sheet: null, versions: {}, notes: "" });
// renders started from a panel, per character. Switching tabs or workflows rebuilds the node (and its panel); this map
// and ComfyUI's queue don't change, so a rebuilt panel picks the render back up.
const ACTIVE = new Map();   // character name -> { key, seed, since }
// Generate all (2026-12-06): every angle of a batch is its own job in ComfyUI's queue, in order, so the batch goes on when
// the panel is rebuilt or the page is reloaded; this map only adds the "3 of 10" count and the finished note.
const BATCH = new Map();    // character name -> { total, keep, what, stopped }
// this character's renders in ComfyUI's queue, the running one first: { key, seed, left, keys, pending (prompt ids) }
async function queuedRender(name) {
  const q = await (await api.fetchApi("/queue", { cache: "no-store" })).json();
  const items = [...(q.queue_running || []).map((i) => [i, true]),
    ...[...(q.queue_pending || [])].sort((x, y) => x[0] - y[0]).map((i) => [i, false])];
  let first = null;
  const keys = [], pending = [];
  for (const [item, running] of items) {
    for (const n of Object.values(item?.[2] || {})) {
      if (n?.class_type !== "GhostAICharacterSheet" || typeof n.inputs?.name !== "string" || safeName(n.inputs.name) !== name) continue;
      let plan = {};
      try { plan = JSON.parse(n.inputs.plan || "{}"); } catch {}
      const key = STEPS.find((k) => (plan.render || []).includes(k));
      if (!key) continue;
      keys.push(key);
      if (!running) pending.push(item[1]);
      if (!first) first = { key, seed: plan.seeds?.[key] };
    }
  }
  return first && { ...first, left: keys.length, keys, pending };
}
const when = (m) => {
  if (!m) return "earlier";
  const today = new Date().toISOString().slice(0, 10);
  return m.slice(0, 10) === today ? m.slice(11, 16) : `${m.slice(5, 10).replace("-", "/")} ${m.slice(11, 16)}`;
};

function setup(node) {
  injectGhostTheme();
  if (!document.getElementById("gxcs-css")) document.head.appendChild(h("style", { id: "gxcs-css" }, CSS));
  ghostNodeChrome(node);
  const W = (n) => node.widgets.find((x) => x.name === n);
  const setW = (n, v) => { const x = W(n); if (x) { x.value = v; x.callback?.(v); } };
  ["name", "sex", "face_image", "body_image", "plan"].forEach((n) => hideWidget(W(n)));

  let chars = [];
  let st = emptyState();
  let kept = new Set();
  let open = null;        // the angle shown big (null = tree)
  let compare = null;     // the image it is compared with
  let rendering = null;   // the angle being rendered right now
  let renderSince = 0, stepFrac = 0, tickT = null;
  const progBox = () => {
    const what = h("span", {}, ""), time = h("span", { class: "t" }, ""), bar = h("i");
    const el = h("div", { class: "prog wait" }, h("div", { class: "row" }, what, time), h("div", { class: "bar" }, bar));
    el._what = what; el._time = time; el._bar = bar;
    return el;
  };
  const progEl = progBox(), stageProg = progBox();
  const mmss = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
  // about the first 45 s go to reading the references and the prompt, then H3 takes 6 quick steps: the bar fills to
  // about half while it gets ready (easing out, it never stops), the steps fill the rest
  function tick() {
    const t = (Date.now() - renderSince) / 1000;
    const frac = stepFrac ? 0.55 + 0.45 * stepFrac : 0.52 * (1 - Math.exp(-t / 28));
    for (const el of [progEl, stageProg]) {
      el.classList.remove("wait");
      el._what.textContent = `${Math.round(frac * 100)}%`;
      el._time.textContent = mmss(t * 1000);
      el._bar.style.width = `${(frac * 100).toFixed(1)}%`;
    }
  }
  function setRendering(k) {
    if (k !== rendering) { renderSince = Date.now(); stepFrac = 0; }
    rendering = k;
    clearInterval(tickT);
    if (k) { tick(); tickT = setInterval(() => { if (!node.graph) return clearInterval(tickT); tick(); }, 1000); }
  }
  const onProgress = (e) => {
    const d = e.detail || {};
    if (!node.graph) return api.removeEventListener("progress", onProgress);
    if (captioning && String(d.node) === String(node.id)) { captioning.done = d.value; captioning.total = d.max; return refresh(); }
    if (!rendering || String(d.node) !== String(node.id) || !(d.max > 1)) return;
    stepFrac = Math.min(1, d.value / d.max);
    tick();
  };
  api.addEventListener("progress", onProgress);
  let version = Date.now();

  // ---------- state: an angle is blank or rendered ("kept": every render is used, there is no Keep step)
  const uploadId = (k) => {
    const v = W(WIDGET[k]).value;
    if (!v) return null;
    return st.canonical?.[k] && v === st.canonical[k] ? st.ids[k] : `new:${v}`;
  };
  const curId = (k) => (UPLOADS.includes(k) ? uploadId(k) : st.seeds[k] != null ? String(st.seeds[k]) : null);
  // a render whose references changed since (e.g. a new front image) counts as blank
  const stale = (k) => {
    const b = st.built_from?.[k];
    return !!(b && tracked(k).some((r) => (r in b && String(b[r]) !== String(curId(r) ?? "")) || (!UPLOADS.includes(r) && stale(r))));
  };
  const has = (k) => (UPLOADS.includes(k) ? !!W(WIDGET[k]).value : !!st.files[k] && !stale(k));
  const status = (k) => (UPLOADS.includes(k) ? (has(k) ? "upload" : "missing") : !has(k) ? "empty" : "kept");   // rendered = done
  const ready = (k) => REFS[k].every((r) => (UPLOADS.includes(r) ? has(r) : status(r) === "kept"));
  const canRender = (k) => !UPLOADS.includes(k) && status(k) === "empty" && ready(k);
  // every angle built (directly or further down) from k
  const dependents = (k) => {
    const out = new Set(), walk = (x) => STEPS.forEach((d) => { if (tracked(d).includes(x) && !out.has(d)) { out.add(d); walk(d); } });
    walk(k);
    return STEPS.filter((d) => out.has(d));
  };
  // the file behind a slot: an upload is the file its widget names (tagged like the character's copy when it is that file)
  const refOf = (k) => {
    if (!UPLOADS.includes(k)) return st.files[k];
    const r = parseRef(W(WIDGET[k]).value), f = st.files[k];
    return f && f.filename === r.filename && f.subfolder === r.subfolder ? f : r;
  };
  const imageOf = (k, w = TILE_W) => (has(k) ? thumbUrl(refOf(k), w, st.updated || version) : null);
  const fullOf = (k) => (has(k) ? viewUrl(refOf(k), st.updated || version) : null);
  // stored versions of an angle (newest first); one "fits" when it was built from exactly the current references
  const versionsOf = (k) => st.versions?.[k] || [];
  const fits = (k, v) => tracked(k).every((r) => {
    const b = v.built_from || {};
    return (UPLOADS.includes(r) ? has(r) : !stale(r)) && (!(r in b) || String(b[r]) === String(curId(r) ?? ""));
  });
  const prevOf = (k) => versionsOf(k).find((v) => fits(k, v)) || null;
  const verById = (k, id) => versionsOf(k).find((v) => String(v.id) === String(id));
  const verName = (v) => `${String(v.id).startsWith("up:") ? "Uploaded" : "Rendered"} ${when(v.made)}`;
  // what the big view can be compared with: any other image, or an earlier version of this angle ("v:<id>")
  const cmpOptions = (k) => [...[...UPLOADS, ...STEPS].filter((o) => o !== k && has(o)), ...versionsOf(k).map((v) => `v:${v.id}`)];
  const cmpSrc = (c, w = BIG_W) => (c?.startsWith("v:") ? thumbUrl(verById(open, c.slice(2))?.file || {}, w, version) : imageOf(c, w));
  const cmpLabel = (c) => (c?.startsWith("v:") ? `Earlier · ${when(verById(open, c.slice(2))?.made)}` : LABEL[c]);
  const missing = (k) => REFS[k].filter((r) => (UPLOADS.includes(r) ? !has(r) : status(r) !== "kept")).map((r) => LABEL[r]);
  // waiting in a Generate all queue (not the one rendering now)
  const inQueue = (k) => k !== rendering && !!BATCH.get(safeName(W("name").value))?.queue?.includes(k);
  const stateText = (k) => {
    if (UPLOADS.includes(k)) return has(k) ? "Your upload · click to replace" : "Click to upload";
    if (k === rendering) return "Rendering…";
    if (inQueue(k) && !has(k)) return "In the queue";
    const s = status(k);
    if (s === "kept") return rendering ? "Rendered · wait for the current render to finish" : "Rendered · regenerate any time";
    if (!ready(k)) return `Needs ${missing(k).join(" + ")}`;
    return rendering ? "Wait for the current render to finish" : "Ready to render";
  };

  // ---------- frame + header
  const { root, body } = ghostPanel();
  root.classList.add("gxcs");
  // the panel never scrolls (overflow hidden), but focusing a field or button used to scroll it anyway and shift
  // everything up and left: keep it at the top-left
  root.addEventListener("scroll", () => { if (root.scrollTop || root.scrollLeft) { root.scrollTop = 0; root.scrollLeft = 0; } });
  const nameIn = h("input", { class: "nameIn", spellcheck: "false", placeholder: "Character name", title: "Character name: type a new one and press Enter to rename" });
  nameIn.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") nameIn.blur();
    if (e.key === "Escape") { nameIn.value = W("name").value || ""; nameIn.blur(); }
  });
  nameIn.addEventListener("change", () => renameTo(nameIn.value));
  const path = h("span", { class: "path" }, "");
  let noteText = "", noteT = null;
  let noteWarn = true;
  const note = (t, warn = true) => { noteText = t; noteWarn = warn; clearTimeout(noteT); noteT = setTimeout(() => { noteText = ""; refresh(); }, warn ? 5000 : 6000); refresh(); };
  const charBtn = h("button", { type: "button", class: "gx-btn hbtn charb", title: "Your saved characters" }, icon("people"), h("span", { class: "lbl" }, "Characters"), icon("chev"));
  const charMenu = h("div", { class: "cmpmenu charmenu" });
  const charWrap = h("div", { class: "charwrap" }, charBtn, charMenu);
  const sheetBtn = h("button", { type: "button", class: "gx-btn hbtn", title: "View the full sheet" }, icon("sheet"), "View sheet");
  const dlBtn = h("button", { type: "button", class: "gx-btn hbtn", title: "Download every image of this character (zip)" }, icon("down"), "Download all");
  body.append(h("div", { class: "gx-head" }, ghostIcon(), charWrap, nameIn, path, h("span", { class: "gx-spacer" }), sheetBtn, dlBtn));

  // ---------- confirm dialog (replacing something other renders are built from)
  const mTitle = h("b", {}, ""), mText = h("p", {}, ""), mList = h("div", { class: "list" });
  const mCancel = h("button", { type: "button", class: "gx-btn" }, "Cancel"), mGo = h("button", { type: "button", class: "gx-btn go" }, "Continue");
  const modal = h("div", { class: "modal" }, h("div", { class: "box" }, mTitle, mText, mList, h("div", { class: "row" }, mCancel, mGo)));
  let onGo = null;
  const closeModal = () => { modal.classList.remove("on"); onGo = null; };
  mCancel.addEventListener("click", closeModal);
  mGo.addEventListener("click", () => { const fn = onGo; closeModal(); fn?.(); });
  modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
  modal.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") closeModal(); });
  function ask({ title, text, list = [], go, danger = false, fn }) {
    mTitle.textContent = title; mText.textContent = text;
    mList.replaceChildren(...list.map((d) => h("span", {}, d)));
    mGo.textContent = go; mGo.classList.toggle("danger", danger);
    onGo = fn;
    modal.classList.add("on");
    mCancel.focus({ preventScroll: true });   // Enter / a stray click lands on Cancel, never on the action
  }
  // run `fn` right away, or first warn that the renders built from `k` will be cleared
  function confirmClear(k, verb, goLabel, fn) {
    const lost = dependents(k).filter(has);
    if (!lost.length) return fn();
    ask({ title: verb === "Use" ? `Use the earlier ${LABEL[k]}?` : `${verb} ${LABEL[k]}?`, list: lost.map((d) => LABEL[d]), go: goLabel, fn,
      text: verb === "Use"
      ? `Using an earlier ${LABEL[k]} changes the renders built from it: each comes back as the version made from that earlier one, or goes blank. Nothing is lost, every replaced image stays under Versions:`
      : verb === "Regenerate" ? `Regenerating ${LABEL[k]} clears the renders that are built from it. They go blank and can be rendered again, or come back if you return to this ${LABEL[k]} under Versions:`
      : `Uploading a new ${LABEL[k]} clears the renders that are built from it. They go blank and can be rendered again:` });
  }

  // ---------- the tree
  const tiles = {};
  const pickers = {};
  const filePicker = (cb) => {
    const f = h("input", { type: "file", accept: "image/*", style: { display: "none" } });
    f.addEventListener("change", () => { if (f.files[0]) cb(f.files[0]); f.value = ""; });
    return f;
  };
  function makeTile(k) {
    const isUp = UPLOADS.includes(k), kind = k.startsWith("body") ? "body" : "face";
    const img = h("img", { alt: "", draggable: "false" }); img.addEventListener("load", () => img.classList.add("in"));
    const ph = h("div", { class: "ph" }), mark = h("span", { class: "mark" });
    const ovS = h("span", {}, "");
    const t = h("div", { class: `tile ${kind}${isUp ? " up" : ""}` }, img, ph, mark, h("div", { class: "ov" }, h("b", {}, LABEL[k]), ovS));
    if (isUp) {
      // the two fronts: click straight to the file picker
      pickers[k] = filePicker((f) => uploadInto(k, f));
      t.append(pickers[k]);
      t.addEventListener("click", () => { if (!rendering) confirmClear(k, "Replace", "Upload anyway", () => pickers[k].click()); });
    } else t.addEventListener("click", () => openBig(k));
    t.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); t.classList.add("over"); });
    t.addEventListener("dragleave", () => t.classList.remove("over"));
    t.addEventListener("drop", (e) => {
      e.preventDefault(); e.stopPropagation(); t.classList.remove("over");
      const f = e.dataTransfer.files[0];
      if (f && !rendering) confirmClear(k, "Replace", "Upload anyway", () => uploadInto(k, f));
    });
    tiles[k] = { k, t, img, ph, mark, ovS };
    return t;
  }
  const roots = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  roots.setAttribute("class", "roots");
  const SVG = "http://www.w3.org/2000/svg";
  const svgPath = (attrs = {}) => {
    const p = document.createElementNS(SVG, "path");
    for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, v);
    return p;
  };
  // three orbs of light that glide along a line (one every 0.9 s), fading in as they leave and out as they arrive
  const ORB_T = 2.7;
  const orbs = (id) => {
    const g = document.createElementNS(SVG, "g");
    g.setAttribute("class", "orbs");
    for (let i = 0; i < 3; i++) {
      const o = document.createElementNS(SVG, "g");
      o.setAttribute("class", "orb");
      o.innerHTML = `<circle class="halo" r="6.5"/><circle class="mid" r="3"/><circle class="core" r="1.4"/>`
        + `<animateMotion dur="${ORB_T}s" begin="${(-i * ORB_T / 3).toFixed(2)}s" repeatCount="indefinite" calcMode="spline" keyPoints="0;1" keyTimes="0;1" keySplines=".45 0 .55 1"><mpath href="#${id}"/></animateMotion>`
        + `<animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.14;.8;1" dur="${ORB_T}s" begin="${(-i * ORB_T / 3).toFixed(2)}s" repeatCount="indefinite"/>`;
      g.append(o);
    }
    return g;
  };
  // each line: the dashed/live line itself, plus the render flow (a stream of fine sparks and three orbs)
  const lines = [...EDGES, LINK].map(([a, b], i) => {
    const id = `gxcs${node.id}-${i}-${Math.random().toString(36).slice(2, 7)}`;
    const base = svgPath({ id }), stream = svgPath({ class: "stream" });
    return { a, b, base, stream, orbs: orbs(id), link: a === LINK[0] && b === LINK[1] };
  });
  lines.forEach((l) => roots.append(l.base));
  lines.forEach((l) => roots.append(l.stream, l.orbs));
  const rootRow = h("div", { class: "rootrow" }, makeTile("face_front"), makeTile("body_front"));
  const tree = h("div", { class: "tree" }, roots, rootRow, ...Object.keys(TREE).map((k) => {
    const t = makeTile(k); t.style.gridRow = TREE[k][0]; t.style.gridColumn = TREE[k][1]; return t;
  }));
  const legend = () => h("div", { class: "legend" }, h("span", {}, h("i", { class: "r" }), "Ready to render"), h("span", {}, h("i", { class: "k" }), "Rendered"));
  // the two pages of the sheet: the angle tree and the expressions, switched with a button in each page's header
  let page = "tree";
  // page tabs under the header: big buttons with an icon, the page name and how far it is (kept / total)
  const tab = (ico, title, hint) => {
    const sub = h("small", {}, "");
    const b = h("button", { type: "button", class: "ptab", title: hint }, h("span", { class: "pico" }, icon(ico, "ico big")), h("span", { class: "ptx" }, h("b", {}, title), sub));
    b._sub = sub; return b;
  };
  const tabTree = tab("angles", "Angles", "The 360° sheet: face and body from every side");
  const tabExpr = tab("smile", "Expressions", "Smile, laugh, pout ...: the character's most common expressions");
  // notes: the character's own details every angle and expression keeps (H3 sometimes leaves out glasses, a braid ...).
  // Saved with the character; sent with every render.
  const notesIn = h("input", { spellcheck: "false", maxlength: "600", placeholder: "e.g. round black glasses, long braid down the back, tattoo on the left forearm" });
  const notesHint = h("em", {}, "· details every angle must show");
  const notesBox = h("label", { class: "notesbox", title: "Details of this character that every angle and expression must keep. Write them the way you'd say them: glasses, a braid, a tattoo, a piercing ... Only add what the character really has: whatever you write here gets drawn." },
    h("span", {}, "Always keep ", notesHint), notesIn);
  const tabs = h("div", { class: "ptabs" }, tabTree, tabExpr, notesBox);
  const notesText = () => notesIn.value.replace(/\s+/g, " ").trim();
  for (const ev of ["keydown", "keyup", "keypress"]) notesIn.addEventListener(ev, (e) => { e.stopPropagation(); if (ev === "keydown" && e.key === "Enter") notesIn.blur(); });
  notesIn.addEventListener("input", () => notesBox.classList.toggle("has", !!notesText()));
  notesIn.addEventListener("change", async () => {
    const n = safeName(W("name").value), t = notesText();
    st.notes = t; savePlan(); notesBox.classList.toggle("has", !!t);
    if (!isSaved(n)) return;   // a new character: the notes go along with its first render
    try { const s = await post("/ghostai/character_notes", { name: n, text: t }); st.notes = s.notes; const c = chars.find((x) => x.name === n); if (c) c.notes = s.notes; }
    catch (err) { note(`Notes not saved: ${err.message || err}`); }
  });
  const btn = (ico, label, cls = "") => h("button", { type: "button", class: `gx-btn ${cls}`.trim() }, icon(ico), h("span", {}, label));
  // Generate all: one button group per page; while a batch runs it turns into the count and "Stop after this one"
  const batchBox = (buttons) => {
    const stat = h("span", { class: "bstat" }, ""), stop = btn("stop", "Stop after this one");
    stop.title = "The angle being rendered now finishes; the rest are taken out of the queue";
    stop.addEventListener("click", stopBatch);
    const box = h("div", { class: "batch" }, ...buttons, stat, stop);
    box._buttons = buttons; box._stat = stat; box._stop = stop;
    return box;
  };
  const FACE_KEYS = STEPS.filter((k) => k.startsWith("face_") || k === "head_back");
  const ANGLE_KEYS = STEPS.filter((k) => !EXPR_KEYS.includes(k));
  const gFaces = btn("play", "Generate all faces"), gAll = btn("all", "Generate all", "pri"), gExpr = btn("all", "Generate all", "pri");
  gFaces._pool = FACE_KEYS; gAll._pool = ANGLE_KEYS; gExpr._pool = EXPR_KEYS;
  gFaces.title = "Render every blank face angle, one after another: profiles, 3/4s, back of head";
  gAll.title = "Render every blank angle, one after another: the faces first, then the bodies";
  gExpr.title = "Render every blank expression, one after another";
  gFaces.addEventListener("click", () => askBatch(FACE_KEYS, "face angles", true));
  gAll.addEventListener("click", () => askBatch(ANGLE_KEYS, "angles", true));
  gExpr.addEventListener("click", () => askBatch(EXPR_KEYS, "expressions", false));
  const treeBatch = batchBox([gFaces, gAll]), exprBatch = batchBox([gExpr]);
  const treeView = h("div", { class: "view on" },
    h("div", { class: "tophead" }, sectionHead("01", "Angles · glowing tiles are ready to render"), treeBatch, legend()), tree);
  // expressions: the face front on the left as the source, the expressions in a 4 x 2 grid. Each one needs only the
  // face front, so any of them can be rendered at any time.
  const srcImg = h("img", { alt: "", draggable: "false" }); srcImg.addEventListener("load", () => srcImg.classList.add("in"));
  // hair lock (on by default): only the face comes from the render, the hair stays exactly the face front's
  const lockOn = () => node.properties?.gx_hair_lock !== false;
  const lockSw = toggle(lockOn(), (v) => { node.properties = node.properties || {}; node.properties.gx_hair_lock = v; lockTx.textContent = lockHint(); });
  const lockHint = () => (lockOn() ? "Only the face changes: the hair is always the face front's" : "Off: the whole picture comes from the render");
  const lockTx = h("span", {}, lockHint());
  const exprSrc = h("div", { class: "esrc" }, h("div", { class: "tile face up filled" }, srcImg), h("b", {}, "Face front"), h("span", {}, "Every expression is built from it"),
    h("div", { class: "hlock", title: "Hair lock: after each expression renders, only its face is kept and put onto the face front's hair, ears and backdrop, so the hairstyle can't change" },
      h("div", { class: "hrow" }, lockSw.el, h("b", {}, "Hair lock")), lockTx));
  const exprGrid = h("div", { class: "egrid" }, ...EXPR_KEYS.map(makeTile));
  const exprBox = h("div", { class: "ebox" }, exprSrc, exprGrid);
  const exprView = h("div", { class: "view" },
    h("div", { class: "tophead" }, sectionHead("02", "Expressions · built from the face front"), exprBatch, legend()), exprBox);
  const showPage = (p) => {
    if (open) closeBig();
    page = p; treeView.classList.toggle("on", p === "tree"); exprView.classList.toggle("on", p === "expr");
    refresh(); requestAnimationFrame(() => { fitTiles(); drawRoots(); fitExpr(); });
  };
  tabTree.addEventListener("click", () => showPage("tree"));
  tabExpr.addEventListener("click", () => showPage("expr"));
  function fitExpr() {
    const byW = (exprGrid.clientWidth - 3 * 18) / 4, byH = (exprBox.clientHeight - 18 - 2 * 8) / 2;
    exprBox.style.setProperty("--ew", `${Math.max(90, Math.floor(Math.min(byW, byH, 300)))}px`);
  }
  new ResizeObserver(() => fitExpr()).observe(exprBox);
  function fitTiles() {
    const avail = tree.clientHeight - 3 * ROW_GAP - 14;
    const byH = avail / (16 / 9 * 2 + 2), byW = tree.clientWidth / COLS - 18;
    tree.style.setProperty("--tw", `${Math.max(70, Math.floor(Math.min(byH, byW, 190)))}px`);
  }
  const offs = (el) => { let x = 0, y = 0; for (let e = el; e && e !== tree; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; } return { x, y, w: el.offsetWidth, h: el.offsetHeight }; };
  // the optional profile that goes into k's render right now (kept, the other side), or null
  const optionalFor = (k) => (OPTIONAL[k] || []).find((o) => status(o) === "kept") || null;
  // smooth root lines: they leave a tile going down (or sideways, from the uploads to the far profiles) and arrive at
  // the top of the tile below, with long, soft bends
  function curve(A, B, side) {
    const x2 = B.x + B.w / 2, y2 = B.y;
    if (side) {   // out of the side of the uploads, one wide bend down into the profile
      const x1 = side < 0 ? A.x : A.x + A.w, y1 = A.y + A.h - Math.min(A.h * 0.28, 46);
      return `M${x1} ${y1} C${x1 + (x2 - x1) * 0.62} ${y1} ${x2} ${y1 + (y2 - y1) * 0.25} ${x2} ${y2}`;
    }
    const x1 = A.x + A.w / 2, y1 = A.y + A.h, dy = y2 - y1;
    if (Math.abs(x2 - x1) < 2) return `M${x1} ${y1} L${x2} ${y2}`;
    const k = Math.max(dy * 0.62, Math.min(Math.abs(x2 - x1) * 0.3, 70));
    return `M${x1} ${y1} C${x1} ${y1 + k} ${x2} ${y2 - k} ${x2} ${y2}`;
  }
  function linkCurve(A, B) {   // profile to profile, from the side each one looks out of, sagging softly between them
    const [L, R] = A.x < B.x ? [A, B] : [B, A];
    const x1 = L.x + L.w, x2 = R.x, y = L.y + L.h * 0.62, sag = Math.min(34, (x2 - x1) * 0.06);
    const p = `M${x1} ${y} C${x1 + (x2 - x1) * 0.33} ${y + sag} ${x2 - (x2 - x1) * 0.33} ${y + sag} ${x2} ${y}`;
    return A.x < B.x ? p : `M${x2} ${y} C${x2 - (x2 - x1) * 0.33} ${y + sag} ${x1 + (x2 - x1) * 0.33} ${y + sag} ${x1} ${y}`;
  }
  function drawRoots() {
    if (!tree.offsetWidth) return;
    roots.setAttribute("viewBox", `0 0 ${tree.offsetWidth} ${tree.offsetHeight}`);
    const R = offs(rootRow), mid = R.x + R.w / 2;
    for (const l of lines) {
      let d, live, flowing;
      if (l.link) {   // runs from the kept profile into the other one
        const from = status(l.a) === "kept" && !has(l.b) || rendering === l.b && optionalFor(l.b) === l.a ? l.a
          : status(l.b) === "kept" && !has(l.a) || rendering === l.a && optionalFor(l.a) === l.b ? l.b : null;
        const to = from === l.a ? l.b : l.a;
        d = linkCurve(offs(tiles[from || l.a].t), offs(tiles[to].t));
        live = !!from;
        flowing = !!from && rendering === to;
      } else if (SIDEWAYS(l.a, l.b)) {   // back -> 3/4 back: side to side, like the profiles' link
        d = linkCurve(offs(tiles[l.a].t), offs(tiles[l.b].t));
        live = status(l.a) === "kept";
        flowing = rendering === l.b;
      } else {
        const B = offs(tiles[l.b].t), bx = B.x + B.w / 2, dir = Math.sign(bx - mid);
        const side = l.a === "ROOT" && l.b.includes("profile") ? dir : 0;
        // the 3/4 faces leave the uploads from a bottom corner, the back from the middle
        const A = l.a !== "ROOT" ? offs(tiles[l.a].t) : l.b.includes("3q") ? { x: R.x + (dir < 0 ? 0.08 : 0.72) * R.w, y: R.y, w: 0.2 * R.w, h: R.h } : R;
        d = curve(A, B, side);
        // the body angles hang under the faces in the tree but are built from the body front alone
        live = l.a === "ROOT" || l.b.startsWith("body") ? UPLOADS.every(has) : status(l.a) === "kept";
        flowing = rendering === l.b;
      }
      for (const el of [l.base, l.stream]) el.setAttribute("d", d);
      l.base.setAttribute("class", `${l.link ? "link" : ""}${live ? " live" : ""}${flowing ? " feeding" : ""}`.trim());
      l.stream.setAttribute("class", `stream${flowing ? " on" : ""}`);
      l.orbs.setAttribute("class", `orbs${flowing ? " on" : ""}`);
    }
  }
  new ResizeObserver(() => { fitTiles(); requestAnimationFrame(drawRoots); }).observe(tree);

  // ---------- the big view
  const bTitle = h("b", {}, ""), bSub = h("span", {}, "");
  const sBefore = h("img", { alt: "" }), sAfter = h("img", { alt: "", class: "after" });
  const handle = h("div", { class: "handle" }, h("div", { class: "knob" }, "‹›"));
  const tagL = h("span", { class: "tag l" }, ""), tagR = h("span", { class: "tag r" }, "");
  const emptyB = h("b", {}, ""), emptyS = h("span", {}, "");
  const emptyBox = h("div", { class: "empty" }, emptyB, emptyS);
  const capList = h("div", { class: "caplist" });
  capList.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
  const stage = h("div", { class: "stage" }, sBefore, sAfter, handle, tagL, tagR, emptyBox, capList);
  const bigPicker = filePicker((f) => open && uploadInto(open, f));
  const bBack = btn("back", "Back to tree"), bRender = btn("redo", "Regenerate"), bUp = btn("up", "Upload image");
  const bCmp = h("button", { type: "button", class: "gx-btn cmpb" }, icon("compare"), h("span", { class: "lbl" }, "Compare"), icon("chev"));
  const cmpMenu = h("div", { class: "cmpmenu" });
  const bDl = h("button", { type: "button", class: "gx-btn", title: "Download this image" }, icon("down"), h("span", {}, "Download"));
  const bVer = h("button", { type: "button", class: "gx-btn cmpb" }, icon("hist"), h("span", { class: "lbl" }, "Versions"), icon("chev"));
  // captions (View sheet): pick the trigger word, then Generate captions writes one for every image of the sheet
  const trigIn = h("input", { spellcheck: "false", placeholder: "pick one, e.g. M1ra", title: "The word your LoRA is trained on: every caption starts with it" });
  const trigBox = h("label", { class: "trigbox", title: "The word your LoRA is trained on: every caption starts with it" }, h("span", {}, "Trigger word"), trigIn);
  const bCap = btn("cap", "Generate captions", "pri");
  const bCaps = h("button", { type: "button", class: "gx-btn" }, icon("cap"), h("span", { class: "lbl" }, "Captions"));
  let showCaps = false, captioning = null;   // captioning: { since, done, total } while the caption job runs
  const verMenu = h("div", { class: "cmpmenu vermenu" });
  const acts = h("div", { class: "acts" }, bCmp, bVer, bCaps, bDl, cmpMenu, verMenu);
  const bar = h("div", { class: "bigbar" }, bBack, bRender, bUp, trigBox, bCap);
  // a fix for this angle's next render only, e.g. "she keeps her glasses on" (kept per angle until the panel reloads)
  const FIX = new Map();   // "<character>|<angle>" -> text
  const fixKey = () => `${safeName(W("name").value)}|${open}`;
  const fixIn = h("input", { spellcheck: "false", maxlength: "600", placeholder: "Something off? Say what to fix in the next render, e.g. she wears her glasses / the braid hangs down the middle of the back" });
  const fixBox = h("label", { class: "fixbox", title: "Added to the next render of this angle only, on top of the Always keep notes" }, h("span", {}, "Fix for this render"), fixIn);
  for (const ev of ["keydown", "keyup", "keypress"]) fixIn.addEventListener(ev, (e) => { e.stopPropagation(); if (ev === "keydown" && e.key === "Enter") bRender.click(); });
  fixIn.addEventListener("input", () => { const t = fixIn.value.trim(); if (t) FIX.set(fixKey(), fixIn.value); else FIX.delete(fixKey()); fixBox.classList.toggle("has", !!t); });
  bDl.addEventListener("click", () => {
    const src = open === "SHEET" ? (st.sheet ? viewUrl(st.sheet, version) : null) : open && fullOf(open);
    if (!src) return;
    const n = safeName(W("name").value);
    const a = h("a", { href: src, download: `${n} - ${open === "SHEET" ? "sheet" : LABEL[open]}.png`, style: { display: "none" } });
    document.body.append(a); a.click(); a.remove();
  });
  // compare: pick any other image you have from a menu above the button
  const closeCmp = () => { cmpMenu.classList.remove("on"); verMenu.classList.remove("on"); charMenu.classList.remove("on"); charBtn.classList.remove("on"); };
  // open menus close on a click anywhere outside them (panel, canvas, other nodes) or on Escape
  const armMenus = dismissable(() => [cmpMenu, verMenu, charMenu].some((m) => m.classList.contains("on")),
    () => [cmpMenu, bCmp, verMenu, bVer, charMenu, charBtn], closeCmp);
  bCmp.addEventListener("click", (e) => {
    e.stopPropagation();
    if (cmpMenu.classList.contains("on")) return closeCmp();
    closeCmp();
    const k = open, opts = cmpOptions(k);
    const item = (o) => {
      const el = h("div", { class: `it${o === compare ? " on" : ""}` }, o ? h("img", { src: cmpSrc(o, MENU_W), alt: "" }) : h("span", { class: "none" }), o ? cmpLabel(o) : "No comparison");
      el.addEventListener("click", (ev) => { ev.stopPropagation(); compare = o; stage.style.setProperty("--x", "50%"); closeCmp(); refresh(); });
      return el;
    };
    const imgs = opts.filter((o) => !o.startsWith("v:")), vers = opts.filter((o) => o.startsWith("v:"));
    cmpMenu.replaceChildren(h("div", { class: "hd" }, `Compare ${LABEL[k]} with`), item(null), ...imgs.map(item),
      ...(vers.length ? [h("div", { class: "sep" }), h("div", { class: "hd" }, `Earlier versions of ${LABEL[k]}`), ...vers.map(item)] : []));
    cmpMenu.classList.add("on");
    armMenus();
  });
  // versions: every image this angle had before; click one that fits to use it again
  // versions: every image this angle had. Click one that fits to use it again; the bin deletes it (click twice).
  function buildVerMenu() {
    const k = open, cur = imageOf(k, MENU_W);
    const tx = (a, b) => h("div", { class: "tx" }, h("span", {}, a), b ? h("small", {}, b) : "");
    const rows = versionsOf(k).map((v) => {
      const ok = fits(k, v);
      const del = h("span", { class: "del", title: "Delete this version" }, icon("trash"));
      let armT = null;
      del.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        if (!del.classList.contains("arm")) {   // first click arms it, the second one deletes
          del.classList.add("arm"); del.replaceChildren(icon("trash"), h("span", {}, "Delete?"));
          armT = setTimeout(() => { del.classList.remove("arm"); del.replaceChildren(icon("trash")); }, 3000);
          return;
        }
        clearTimeout(armT);
        if (rendering) return note("Wait for the current render to finish");
        try {
          if (compare === `v:${v.id}`) compare = null;
          adopt(await post("/ghostai/character_version_delete", { name: safeName(W("name").value), key: k, id: v.id }));
          if (versionsOf(k).length) buildVerMenu(); else closeCmp();
        } catch (err) { note(`Delete failed: ${err.message || err}`); }
      });
      const el = h("div", { class: `it${ok ? "" : " off"}`, title: ok ? "Use this version again" : "" },
        h("img", { src: thumbUrl(v.file, MENU_W, version), alt: "" }),
        tx(verName(v), ok ? "click to use it again"
          : `made from an earlier ${REFS[k].filter((r) => !UPLOADS.includes(r)).map((r) => LABEL[r]).join(" / ") || "upload"}`), del);
      if (ok) el.addEventListener("click", (ev) => { ev.stopPropagation(); closeCmp(); if (!rendering) confirmClear(k, "Use", "Use it", () => restore(k, v)); });
      return el;
    });
    verMenu.classList.toggle("body", k.startsWith("body"));
    verMenu.replaceChildren(h("div", { class: "hd" }, `Versions of ${LABEL[k]}`),
      ...(cur ? [h("div", { class: "it cur" }, h("img", { src: cur, alt: "" }), tx("Current", "in use"))] : []),
      ...(rows.length ? [h("div", { class: "sep" }), h("div", { class: "hd" }, "Earlier"), ...rows] : []));
  }
  bVer.addEventListener("click", (e) => {
    e.stopPropagation();
    if (verMenu.classList.contains("on")) return closeCmp();
    closeCmp();
    buildVerMenu();
    verMenu.classList.add("on");
    armMenus();
  });
  const bigHint = h("div", { class: "bighint" }, "");
  const bigView = h("div", { class: "view" },
    h("div", { class: "bigtop" }, h("div", { class: "tt" }, bTitle, bSub), acts),
    stage, fixBox, bar, bigHint, bigPicker);
  bBack.addEventListener("click", () => closeBig());
  bRender.addEventListener("click", () => {
    if (!open || !STEPS.includes(open) || !ready(open) || rendering) return;
    const k = open;
    if (has(k)) confirmClear(k, "Regenerate", "Regenerate anyway", () => generate(k)); else generate(k);
  });
  bUp.addEventListener("click", () => { if (open && !rendering) confirmClear(open, "Replace", "Upload anyway", () => bigPicker.click()); });
  // ---------- captions (View sheet)
  const cleanTrig = (t) => String(t || "").trim().replace(/[^\w-]/g, "").slice(0, 40);
  const CAP_ORDER = ["body_front", ...STEPS.filter((k) => k.startsWith("body")), "face_front", ...STEPS.filter((k) => !k.startsWith("body"))];
  const capKeys = () => CAP_ORDER.filter(has);
  for (const ev of ["keydown", "keyup", "keypress"]) trigIn.addEventListener(ev, (e) => { e.stopPropagation(); if (ev === "keydown" && e.key === "Enter") trigIn.blur(); });
  trigIn.addEventListener("input", () => { trigBox.classList.remove("need"); refresh(); });
  bCaps.addEventListener("click", () => { showCaps = !showCaps; refresh(); });
  bCap.addEventListener("click", generateCaptions);
  async function generateCaptions() {
    const t = cleanTrig(trigIn.value);
    if (!t) { trigBox.classList.add("need"); trigIn.focus({ preventScroll: true }); return note("Pick your trigger word first"); }
    if (rendering || captioning) return;
    trigIn.value = t;
    let p;
    try { p = await app.graphToPrompt(); } catch (err) { return note(`Couldn't start: ${err.message || err}`); }
    const id = String(node.id);
    if (!p?.output?.[id]) return note("Couldn't start: the Character Sheet node isn't in the workflow's run");
    const out = JSON.parse(JSON.stringify(p.output));
    out[id].inputs.plan = JSON.stringify({ render: [], seeds: {}, kept: [...kept], hair_lock: lockOn(), notes: notesText(), captions: { trigger: t } });
    captioning = { since: Date.now(), done: 0, total: capKeys().length };
    showCaps = true;
    refresh();
    try { await api.queuePrompt(0, { output: out, workflow: p.workflow }); }
    catch (err) { captioning = null; note(`Couldn't start: ${err.message || err}`); refresh(); }
  }
  const capFail = () => { if (!node.graph) return; if (captioning) { captioning = null; note("Captions stopped: see ComfyUI's console"); refresh(); } };
  api.addEventListener("execution_error", capFail);
  api.addEventListener("execution_interrupted", capFail);
  // a caption job is queued straight to the server (like Generate all), so the node's onExecuted isn't called for
  // it: catch its result here, and never leave the button busy once the queue is empty
  const capDone = (e) => {
    if (!node.graph) return api.removeEventListener("executed", capDone);
    const res = e.detail?.output?.gx_sheet?.[0];
    if (String(e.detail?.node) === String(node.id) && res?.captioned && captioning) node._gxSheetDone(res);
  };
  api.addEventListener("executed", capDone);
  const capIdle = (e) => {
    if (!node.graph) return api.removeEventListener("status", capIdle);
    if (captioning && e.detail?.exec_info?.queue_remaining === 0 && Date.now() - captioning.since > 5000) {
      captioning = null; refreshList().then(refresh);
    }
  };
  api.addEventListener("status", capIdle);
  function drawCaptions() {
    const keys = capKeys(), caps = st.captions || {}, n = safeName(W("name").value);
    const sig = `${n}|${keys.join(",")}|${keys.map((k) => caps[k] || "").join("\u0001")}|${st.updated || ""}`;
    if (capList._sig === sig) return;
    capList._sig = sig;
    if (!keys.length) return capList.replaceChildren(h("div", { class: "capempty" }, "Upload the fronts and render some angles first."));
    capList.replaceChildren(...keys.map((k) => {
      const ta = h("textarea", { spellcheck: "false", placeholder: "No caption yet: pick the trigger word and press Generate captions" });
      ta.value = caps[k] || "";
      for (const ev of ["keydown", "keyup", "keypress"]) ta.addEventListener(ev, (e) => e.stopPropagation());
      ta.addEventListener("change", async () => {
        try { adopt(await post("/ghostai/character_caption", { name: n, key: k, text: ta.value })); }
        catch (err) { note(`Caption not saved: ${err.message || err}`); }
      });
      const im = h("img", { src: imageOf(k, 240), alt: "" });
      return h("div", { class: `capcard${caps[k] ? "" : " none"}` }, h("div", { class: "ci" }, im), h("div", { class: "ct" }, h("b", {}, LABEL[k]), ta));
    }));
  }
  let dragging = false;
  const slide = (e) => { const r = stage.getBoundingClientRect(); stage.style.setProperty("--x", `${Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)).toFixed(2)}%`); };
  stage.addEventListener("pointerdown", (e) => { if (!compare) return; e.stopPropagation(); dragging = true; stage.setPointerCapture(e.pointerId); slide(e); });
  stage.addEventListener("pointermove", (e) => { if (dragging) { e.stopPropagation(); slide(e); } });
  for (const ev of ["pointerup", "pointercancel"]) stage.addEventListener(ev, (e) => { dragging = false; try { stage.releasePointerCapture(e.pointerId); } catch {} });
  stage.addEventListener("dragover", (e) => { if (!open || open === "SHEET") return; e.preventDefault(); e.stopPropagation(); stage.classList.add("over"); });
  stage.addEventListener("dragleave", () => stage.classList.remove("over"));
  stage.addEventListener("drop", (e) => {
    e.preventDefault(); e.stopPropagation(); stage.classList.remove("over");
    const f = e.dataTransfer.files[0], k = open;
    if (f && k && k !== "SHEET" && !rendering) confirmClear(k, "Replace", "Upload anyway", () => uploadInto(k, f));
  });

  body.append(tabs, h("div", { class: "main" }, treeView, exprView, bigView), modal);
  function openBig(k) { closeCmp(); open = k; compare = null; stage.style.setProperty("--x", "50%"); bigHint.textContent = ""; treeView.classList.remove("on"); exprView.classList.remove("on"); bBack.lastChild.textContent = page === "expr" ? "Back to expressions" : "Back to tree"; bigView.classList.add("on"); refresh(); }
  function closeBig() { closeCmp(); open = null; compare = null; bigView.classList.remove("on"); (page === "expr" ? exprView : treeView).classList.add("on"); refresh(); requestAnimationFrame(() => { fitTiles(); drawRoots(); fitExpr(); }); }

  // ---------- actions
  function savePlan(render = [], seeds = {}, fix = "") { setW("plan", JSON.stringify({ render, seeds, kept: [...kept], hair_lock: lockOn(), notes: notesText(), ...(fix ? { fix } : {}) })); }
  async function post(route, data) {
    const r = await api.fetchApi(route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  }
  function generate(k) {
    if (rendering || root.classList.contains("busy") || !ready(k)) return;   // strictly one render at a time
    kept.delete(k);
    const seed = Math.floor(Math.random() * 2 ** 50);
    savePlan([k], { [k]: seed }, (FIX.get(`${safeName(W("name").value)}|${k}`) || "").trim());
    setRendering(k);
    if (open) closeBig(); else refresh();   // back to the tree: the wave runs into the tile being rendered
    ACTIVE.set(safeName(W("name").value), { key: k, seed, since: Date.now() });
    app.queuePrompt(0, 1);
    watch();
  }
  // the blank angles of `pool` that a batch can build, in order: each one's references are uploaded, rendered or
  // earlier in the batch. Angles that are rendered already stay as they are.
  function batchPlan(pool) {
    const keys = [], skipped = [], keepAlso = new Set();
    for (const k of pool) {
      if (status(k) !== "empty") continue;
      const ok = REFS[k].every((r) => (UPLOADS.includes(r) ? has(r) : ["kept", "review"].includes(status(r)) || keys.includes(r)));
      if (!ok) { skipped.push(k); continue; }
      keys.push(k);
      REFS[k].forEach((r) => { if (!UPLOADS.includes(r) && status(r) === "review") keepAlso.add(r); });
    }
    return { keys, skipped, keepAlso: [...keepAlso] };
  }
  function askBatch(pool, what, keep) {
    if (rendering) return note("Wait for the current render to finish");
    const { keys, skipped, keepAlso } = batchPlan(pool);
    if (!keys.length) return note(skipped.length ? `Nothing to generate yet: upload the ${missing(skipped[0]).join(" and ")} first` : `All ${what} are rendered already`);
    const skip = skipped.length ? ` Skipped: ${skipped.map((k) => LABEL[k]).join(", ")} (needs the ${[...new Set(skipped.flatMap(missing))].join(" and ")}).` : "";
    ask({ title: `Generate ${keys.length} ${what}?`, list: keys.map((k) => LABEL[k]), go: `Generate ${keys.length}`, fn: () => startBatch(keys, keep, keepAlso, what),
      text: `These render one after another, in this order, each one built from the ones before it. Regenerate any you don't like afterwards.${skip}` });
  }
  async function startBatch(keys, keep, keepAlso, what) {
    if (rendering || root.classList.contains("busy")) return note("Wait for the current render to finish");
    const n = safeName(W("name").value);
    keepAlso.forEach((k) => kept.add(k));
    keys.forEach((k) => kept.delete(k));
    savePlan();
    let p;
    try { p = await app.graphToPrompt(); } catch (err) { return note(`Couldn't start: ${err.message || err}`); }
    const id = String(node.id), base = [...kept];
    if (!p?.output?.[id]) return note("Couldn't start: the Character Sheet node isn't in the workflow's run");
    BATCH.set(n, { total: keys.length, keep, what, stopped: false, queue: keys });
    setRendering(keys[0]);
    ACTIVE.set(n, { key: keys[0], since: Date.now() });
    if (open) closeBig(); else refresh();
    let queued = 0;
    try {
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i], out = JSON.parse(JSON.stringify(p.output));
        out[id].inputs.plan = JSON.stringify({ render: [k], seeds: { [k]: Math.floor(Math.random() * 2 ** 50) },
          kept: keep ? [...base, ...keys.slice(0, i + 1)] : base, keep, hair_lock: lockOn(), notes: notesText() });
        await api.queuePrompt(0, { output: out, workflow: p.workflow });
        queued++;
      }
    } catch (err) {
      note(`Only ${queued} of ${keys.length} could be queued: ${err.message || err}`);
      const b = BATCH.get(n); if (b) b.total = queued;
      if (!queued) { BATCH.delete(n); ACTIVE.delete(n); setRendering(null); refresh(); return; }
    }
    watch(1500);
  }
  async function stopBatch() {
    const n = safeName(W("name").value), b = BATCH.get(n);
    let q = null;
    try { q = await queuedRender(n); } catch {}
    if (b) b.stopped = true;
    const ids = q?.pending || [];
    if (ids.length) {
      try { await api.fetchApi("/queue", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ delete: ids }) }); }
      catch (err) { return note(`Couldn't stop: ${err.message || err}`); }
    }
    if (b) { b.total -= ids.length; b.queue = q?.keys?.slice(0, 1) || []; }
    note(`Stopping: ${rendering ? `${LABEL[rendering]} finishes, ` : ""}${ids.length} taken out of the queue`, false);
    refresh();
  }
  async function restore(k, v) {
    if (rendering || !v) return;
    try {
      compare = null; bigHint.textContent = "";
      adopt(await post("/ghostai/character_restore", { name: safeName(W("name").value), key: k, id: v.id }));
      refreshList();
    } catch (err) { bigHint.textContent = `Restore failed: ${err.message || err}`; refresh(); }
  }
  // is a render of this character running or waiting in ComfyUI's queue? Brings the "rendering" state back after a
  // tab / workflow switch, and loads the result if it finished while this panel wasn't there.
  let pollT = null, syncing = false;
  const watch = (ms = 3000) => { clearTimeout(pollT); pollT = setTimeout(() => { if (node.graph) syncRender(); }, ms); };
  async function syncRender() {
    if (syncing) return watch();
    syncing = true;
    try {
      const n = safeName(W("name").value), mine = ACTIVE.get(n);
      let q;
      try { q = await queuedRender(n); } catch { return watch(); }
      if (q) {
        ACTIVE.set(n, { key: q.key, seed: q.seed ?? mine?.seed, since: mine?.since ?? Date.now() });
        let b = BATCH.get(n);
        if (!b && q.left > 1) { b = { total: q.left, keep: null, stopped: false }; BATCH.set(n, b); }   // picked up after a reload
        if (b) b.queue = q.keys;
        if (rendering !== q.key) {
          const moved = !!rendering;
          setRendering(q.key);
          if (moved) { await refreshList(); adoptFromList(); }   // the angle before it is done: show it
        }
        refresh();
        return watch();
      }
      if (mine && Date.now() - mine.since < 8000) return watch(1500);   // just queued, not listed yet
      if (!mine && !rendering) return;
      ACTIVE.delete(n);   // finished (or failed) since we last looked
      const key = mine?.key || rendering, b = BATCH.get(n);
      BATCH.delete(n);
      setRendering(null);
      await refreshList();
      adoptFromList();
      if (b) {
        return note(b.stopped ? "Stopped · the rest of the batch was taken out of the queue"
          : `Done · ${b.total} ${b.what || "renders"} rendered: regenerate any you don't like`, false);
      }
      if (key && mine?.seed != null && String(st.seeds?.[key]) === String(mine.seed) && has(key) && open !== key) openBig(key);
    } finally { syncing = false; }
  }
  async function uploadInto(k, f) {
    if (!f || !f.type.startsWith("image/") || rendering) return;
    try {
      const n = safeName(W("name").value);
      if (UPLOADS.includes(k)) {   // saved into the character's folder right away: the character exists from its first upload
        const s = await post("/ghostai/character_front", { name: n, key: k, ref: await upload(f) });
        useCharacter(s);
        await refreshList();
        await autoName(s);
        refresh();
        return;
      }
      // into the character folder next to this angle; registering it moves the current image to Versions
      await upload(new File([f], `${k}__incoming.png`, { type: f.type }), { type: "output", subfolder: `characters/${n}`, overwrite: "true" });
      adopt(await post("/ghostai/character_slot", { name: n, key: k }));
      refreshList();
    } catch (err) { bigHint.textContent = `Upload failed: ${err.message || err}`; note(`Upload failed: ${err.message || err}`); }
  }
  // ---------- characters: each one is its own folder; pick, add, rename, delete
  const isSaved = (n) => chars.some((c) => c.name === n);
  // a new sheet names itself from its two fronts: "Mia Front.png" + "Mia Body Front 2.png" -> Mia (nameFromFile is
  // the Body Builder's parser). Only a sheet that still has a default name and nothing but its fronts is renamed, never
  // into a character that already exists, and a name the user typed is never changed.
  const DEFAULT_NAME = /^(new character|character(?: \d+)?)$/i;
  async function autoName(s) {
    const a = nameFromFile(s.sources?.face_front), b = nameFromFile(s.sources?.body_front);
    if (!a || !b || safeName(a).toLowerCase() !== safeName(b).toLowerCase() || !s.files?.face_front || !s.files?.body_front) return;
    const old = s.name, nw = safeName(a);
    if (nw === old || !DEFAULT_NAME.test(old) || Object.keys(s.seeds || {}).length || rendering) return;
    if (chars.some((c) => c.name !== old && c.name.toLowerCase() === nw.toLowerCase()))
      return note(`Both fronts are ${nw}'s, but "${nw}" already exists: pick it from Characters, or type a new name`);
    try {
      const res = await post("/ghostai/character_rename", { old, new: nw });
      await refreshList();   // first, so the header never shows the new name as unsaved
      useCharacter(res);
      note(`Named ${nw} from the two file names · saved to output/characters/${nw}/`, false);
    } catch (err) { note(`Rename failed: ${err.message || err}`); }
  }
  function useCharacter(c) {   // show a character: its name, its two fronts and every angle from its folder
    setW("name", c.name);
    for (const u of UPLOADS) setW(WIDGET[u], c.files?.[u] && c.canonical?.[u] ? c.canonical[u] : "");
    adopt(c);
  }
  function switchTo(n) {
    if (rendering) return note("Wait for the current render to finish");
    closeCmp();
    if (open) closeBig();
    useCharacter(chars.find((c) => c.name === n) || { ...emptyState(), name: n });
    syncRender();
  }
  function newCharacter() {
    if (rendering) return note("Wait for the current render to finish");
    let i = 1;
    while (chars.some((c) => c.name.toLowerCase() === `character ${i}`)) i++;
    switchTo(`Character ${i}`);
    nameIn.focus(); nameIn.select();
  }
  async function renameTo(v) {
    const old = safeName(W("name").value), nw = safeName(v);
    nameIn.value = W("name").value || "";
    if (!v.trim() || nw === old) return;
    if (rendering) return note("Wait for the current render to finish before renaming");
    if (chars.some((c) => c.name !== old && c.name.toLowerCase() === nw.toLowerCase())) return note(`"${nw}" already exists: pick it from Characters`);
    if (!isSaved(old)) { setW("name", nw); refresh(); return; }   // nothing saved yet: just a new name
    try {
      useCharacter(await post("/ghostai/character_rename", { old, new: nw }));
      await refreshList(); refresh();
    } catch (err) { note(`Rename failed: ${err.message || err}`); }
  }
  function confirmDelete(n) {
    if (rendering) return note("Wait for the current render to finish");
    closeCmp();
    const c = chars.find((x) => x.name === n), count = Object.keys(c?.files || {}).length;
    ask({ title: `Delete ${n}?`, go: "Delete character", danger: true,
      text: `${n} and ${count === 1 ? "its image" : `its ${count} images`} (with every earlier version) leave your characters. `
        + "They're moved to output/characters_deleted/ rather than erased, so they can be recovered from there.",
      fn: async () => {
        try {
          await post("/ghostai/character_delete", { name: n });
          await refreshList();
          if (safeName(W("name").value) === n) { if (chars[0]) switchTo(chars[0].name); else newCharacter(); }
          else refresh();
        } catch (err) { note(`Delete failed: ${err.message || err}`); }
      } });
  }
  charBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (charMenu.classList.contains("on")) return closeCmp();
    closeCmp();
    if (rendering) return note("Wait for the current render to finish");
    await refreshList();
    const cur = safeName(W("name").value);
    const add = h("div", { class: "it add" }, h("span", { class: "none" }, icon("plus")), h("div", { class: "tx" }, h("span", {}, "New character"), h("small", {}, "start an empty sheet")));
    add.addEventListener("click", (ev) => { ev.stopPropagation(); newCharacter(); });
    const rows = chars.map((c) => {
      const del = h("span", { class: "del", title: `Delete ${c.name}` }, icon("trash"));
      del.addEventListener("click", (ev) => { ev.stopPropagation(); confirmDelete(c.name); });
      const angles = Object.keys(c.files || {}).filter((k) => !UPLOADS.includes(k) && !EXPR_KEYS.includes(k)).length;
      const el = h("div", { class: `it${c.name === cur ? " on" : ""}` },
        c.files?.face_front ? h("img", { src: thumbUrl(c.files.face_front, MENU_W, c.updated || ""), alt: "" }) : h("span", { class: "none" }),
        h("div", { class: "tx" }, h("span", {}, c.name), h("small", {}, `${angles} of ${STEPS.length - EXPR_KEYS.length} angles${c.updated ? ` · ${when(c.updated)}` : ""}`)), del);
      el.addEventListener("click", (ev) => { ev.stopPropagation(); if (c.name !== cur) switchTo(c.name); else closeCmp(); });
      return el;
    });
    charMenu.replaceChildren(h("div", { class: "hd" }, "Characters"), add, h("div", { class: "sep" }),
      ...(rows.length ? rows : [h("div", { class: "empty" }, "No saved characters yet. Upload the two fronts and the character is saved.")]));
    charMenu.classList.add("on"); charBtn.classList.add("on");
    armMenus();
  });
  function adopt(s) {
    st = { ...emptyState(), ...s };
    // the notes box shows the character's saved notes (a new, unsaved character keeps what was typed for it)
    const nm = safeName(W("name").value);
    if (document.activeElement !== notesIn && (notesIn._for !== nm || isSaved(nm))) notesIn.value = s.notes || "";
    notesIn._for = nm;
    notesBox.classList.toggle("has", !!notesText());
    // what the face front shows on the face and head (glasses, piercings, a braid ...): read once, kept in every angle
    notesHint.textContent = s.worn ? `· kept from the face front: ${s.worn}` : "· details every angle must show";
    notesHint.title = s.worn ? "Read from the face front and kept in every angle and expression on its own. Add anything else below." : "";
    kept = new Set(s.kept || []);
    version = Date.now();
    savePlan();
    refresh();
  }
  function adoptFromList() {
    const c = chars.find((x) => x.name === safeName(W("name").value));
    if (c) useCharacter(c); else adopt(emptyState());
  }
  async function refreshList() { try { chars = await (await api.fetchApi("/ghostai/characters")).json(); } catch { chars = []; } }
  node._gxBusy = (on) => {
    root.classList.toggle("busy", on);
    if (!on && rendering) syncRender();   // a run ended: ours (with or without a result) or another one before it
  };
  node._gxSheetDone = (res) => {
    if (!res) return;
    if (res.captioned) {   // the caption job finished: show the captions
      captioning = null; showCaps = true;
      adopt(res);
      note(`${res.captioned.length} captions written · saved next to the images (Download all includes them)`, false);
      refreshList().then(refresh);
      return;
    }
    if (BATCH.has(safeName(res.name))) {   // a batch goes on: show the finished angle, follow the queue to the next one
      adopt(res);
      refreshList().then(refresh);
      watch(400);
      return;
    }
    ACTIVE.delete(safeName(res.name));
    setRendering(null);
    setW("name", res.name);
    for (const k of UPLOADS) if (res.canonical?.[k] && res.files?.[k]) setW(WIDGET[k], res.canonical[k]);
    adopt(res);
    if (res.rendered?.[0]) openBig(res.rendered[0]);   // the new angle opens big: regenerate it if you don't like it
    refreshList().then(refresh);
  };
  // the sheet button turns into "Go back" while the sheet is open
  sheetBtn.addEventListener("click", () => { if (open === "SHEET") closeBig(); else if (st.sheet) openBig("SHEET"); });
  dlBtn.addEventListener("click", () => {
    const n = safeName(W("name").value);
    if (!chars.some((c) => c.name === n)) return;
    const a = h("a", { href: api.apiURL(`/ghostai/character_zip?name=${encodeURIComponent(n)}`), download: `${n}.zip`, style: { display: "none" } });
    document.body.append(a); a.click(); a.remove();
  });

  // ---------- draw
  function setImg(el, src) {
    if (el._src === src) return;
    el._src = src; el.classList.remove("in");
    if (src) { el.style.display = ""; el.src = src; } else { el.removeAttribute("src"); el.style.display = "none"; }
  }
  function refresh() {
    if (document.activeElement !== nameIn) nameIn.value = W("name").value || "";
    const n = safeName(W("name").value);
    path.textContent = noteText || (isSaved(n) ? `Saved to output/characters/${n}/` : "New · saved once you upload a front");
    path.classList.toggle("warn", !!noteText && noteWarn);
    nameIn.disabled = !!rendering;
    charBtn.disabled = !!rendering;
    charBtn.title = rendering ? "Wait for the current render to finish" : "Your saved characters";
    const onSheet = open === "SHEET";
    if (sheetBtn._on !== onSheet) {
      sheetBtn._on = onSheet;
      sheetBtn.replaceChildren(icon(onSheet ? "back" : "sheet"), onSheet ? "Go back" : "View sheet");
      sheetBtn.title = onSheet ? "Back to the tree" : "View the full sheet";
    }
    sheetBtn.disabled = !onSheet && !st.sheet;
    dlBtn.disabled = !chars.some((c) => c.name === n);

    setImg(srcImg, imageOf("face_front"));
    const angleKeys = STEPS.filter((k) => !EXPR_KEYS.includes(k));
    const keptOf = (ks) => ks.filter((k) => status(k) === "kept").length;
    tabTree.classList.toggle("on", page === "tree"); tabExpr.classList.toggle("on", page === "expr");
    tabTree._sub.textContent = `${keptOf(angleKeys)} of ${angleKeys.length} angles rendered`;
    tabExpr._sub.textContent = `${keptOf(EXPR_KEYS)} of ${EXPR_KEYS.length} rendered`;
    const busyIn = rendering && (EXPR_KEYS.includes(rendering) ? tabExpr : tabTree);
    tabTree.classList.toggle("busy", busyIn === tabTree); tabExpr.classList.toggle("busy", busyIn === tabExpr);
    const bt = BATCH.get(n), queued = new Set((bt?.queue || []).filter((k) => k !== rendering));
    for (const box of [treeBatch, exprBatch]) {
      box._buttons.forEach((b) => { b.style.display = bt ? "none" : ""; b.disabled = !!rendering || !batchPlan(b._pool).keys.length; });
      box._stat.style.display = box._stop.style.display = bt ? "" : "none";
      if (bt) {
        const left = bt.queue?.length || 1;
        box._stat.textContent = bt.stopped ? "Stopping after this one" : `${Math.max(1, bt.total - left + 1)} of ${bt.total}`;
        box._stop.disabled = bt.stopped || left < 2;
      }
    }
    if (rendering && tiles[rendering] && progEl.parentNode !== tiles[rendering].t) tiles[rendering].t.append(progEl);
    if (!rendering) progEl.remove();
    if (open && open === rendering) { if (stageProg.parentNode !== stage) stage.append(stageProg); } else stageProg.remove();
    for (const [k, rec] of Object.entries(tiles)) {
      const s = status(k), isUp = UPLOADS.includes(k), src = imageOf(k);
      const lk = !isUp && s === "empty" && !ready(k);
      setImg(rec.img, src);
      rec.t.className = `tile ${k.startsWith("body") ? "body" : "face"}${isUp ? " up" : ` ${s}`}${isUp && src ? " filled" : ""}`
        + `${canRender(k) && k !== rendering && !queued.has(k) ? " can" : ""}${lk && !queued.has(k) ? " locked" : ""}${k === rendering ? " rendering" : ""}`
        + `${rendering && (REFS[rendering].includes(k) || optionalFor(rendering) === k) ? " source" : ""}${queued.has(k) && s === "empty" ? " queued" : ""}`;
      rec.mark.style.display = isUp || s === "empty" ? "none" : "";
      rec.mark.replaceChildren(icon(s === "kept" ? "check" : "dot"));
      rec.ph.replaceChildren(...(src ? [] : isUp ? [icon("up"), k === "face_front" ? "Upload the front headshot" : "Upload the front body"]
        : k === rendering ? [] : queued.has(k) ? [`In the queue · ${[...queued].indexOf(k) + 1}`] : lk ? [icon("lock"), LABEL[k]] : rendering ? ["Wait for the current render"] : [icon("play"), LABEL[k]]));
      rec.ovS.textContent = isUp ? stateText(k) : `${stateText(k)} · click to open`;
    }

    const canFix = !!open && STEPS.includes(open);
    fixBox.style.display = canFix ? "" : "none";
    if (canFix && fixIn._for !== fixKey()) { fixIn._for = fixKey(); fixIn.value = FIX.get(fixKey()) || ""; fixBox.classList.toggle("has", !!fixIn.value.trim()); }
    fixIn.disabled = !!rendering;
    if (open === "SHEET") {
      bTitle.textContent = "Character sheet"; bSub.textContent = "Your uploads and the rendered angles";
      emptyBox.style.display = st.sheet ? "none" : "";
      stage.className = "stage";
      setImg(sBefore, null); setImg(sAfter, st.sheet ? thumbUrl(st.sheet, SHEET_W, version) : null); sAfter.style.clipPath = "none";
      [bRender, bUp, bCmp, bVer].forEach((b) => { b.style.display = "none"; }); closeCmp();
      [trigBox, bCap, bCaps].forEach((b) => { b.style.display = ""; });
      bar.style.gridTemplateColumns = "1fr 1.4fr 1fr";
      acts.style.gridTemplateColumns = "repeat(2, 190px)"; bDl.disabled = !st.sheet;
      const tn = st.name || "";
      if (trigIn._for !== tn && document.activeElement !== trigIn) { trigIn.value = st.caption_trigger || ""; trigIn._for = tn; }
      const nCaps = Object.keys(st.captions || {}).length, trig = cleanTrig(trigIn.value);
      bCaps.querySelector(".lbl").textContent = showCaps ? "Show sheet" : nCaps ? `Captions · ${nCaps}` : "Captions";
      bCaps.classList.toggle("on", showCaps);
      bCap.disabled = !!captioning || !!rendering || !capKeys().length || !trig;
      bCap.title = !trig ? "Pick your trigger word first" : rendering ? "Wait for the current render to finish" : "Write a training caption for every image of the sheet (about 10-20 s each)";
      bCap.lastChild.textContent = captioning ? `Writing captions · ${captioning.done} of ${captioning.total || "…"}` : nCaps ? "Generate captions again" : "Generate captions";
      bCap.classList.toggle("busy", !!captioning);
      stage.classList.toggle("caps", showCaps);
      if (showCaps) drawCaptions();
    } else if (open) {
      const k = open, s = status(k), src = imageOf(k, BIG_W), busy = !!rendering;
      bTitle.textContent = LABEL[k];
      const opt = optionalFor(k);
      const hl = st.hair_lock?.[k], hlNow = hl && String(hl.seed) === String(st.seeds?.[k]) && has(k);
      bSub.textContent = `Built from ${REFS[k].map((r) => LABEL[r]).join(" + ")}${opt ? ` (+ ${LABEL[opt]}'s outline)` : ""} · ${stateText(k)}`
        + (hlNow ? (hl.locked ? " · hair locked to the face front" : " · hair lock skipped: the head is held too differently") : "");
      const opts = cmpOptions(k), vers = versionsOf(k), prev = prevOf(k);
      if (compare && !opts.includes(compare)) compare = null;
      bCmp.style.display = ""; bVer.style.display = "";
      bCmp.disabled = !src || !opts.length;
      bCmp.classList.toggle("on", !!compare);
      bCmp.querySelector(".lbl").textContent = compare ? `vs ${cmpLabel(compare)}` : "Compare";
      bVer.disabled = !vers.length;
      bVer.querySelector(".lbl").textContent = vers.length ? `Versions · ${vers.length + (src ? 1 : 0)}` : "Versions";
      stage.className = `stage${compare && src ? " comparing" : ""}${k === rendering ? " rendering" : ""}`;
      if (compare && src) { setImg(sBefore, cmpSrc(compare)); setImg(sAfter, src); sAfter.style.clipPath = ""; tagL.textContent = cmpLabel(compare); tagR.textContent = compare.startsWith("v:") ? "Current" : LABEL[k]; }
      else { setImg(sBefore, null); setImg(sAfter, src); sAfter.style.clipPath = "none"; }
      emptyBox.style.display = src ? "none" : "";
      emptyB.textContent = k === rendering ? "Rendering…" : !ready(k) ? "Not ready yet" : busy ? "Wait for the current render to finish" : "Ready to render";
      emptyS.textContent = k === rendering ? "It opens here when it's done."
        : ready(k) && busy ? `${LABEL[rendering]} is rendering right now. One render at a time: this one can start when it's done.`
        : ready(k) ? "Render it, or upload an image of your own for this angle."
        : `Render ${missing(k).join(" and ")} first, or upload an image of your own for this angle.`;
      [bRender, bUp].forEach((b) => { b.style.display = ""; });
      [trigBox, bCap, bCaps].forEach((b) => { b.style.display = "none"; });
      stage.classList.remove("caps");
      bar.style.gridTemplateColumns = "repeat(3,1fr)";
      acts.style.gridTemplateColumns = "repeat(3, 190px)"; bDl.disabled = !src;
      bRender.disabled = busy || !ready(k);
      bRender.replaceChildren(icon(has(k) ? "redo" : "play"), h("span", {}, has(k) ? "Regenerate" : "Render"));
      bRender.classList.toggle("pri", !has(k));
      bUp.disabled = busy; bUp.lastChild.textContent = has(k) ? "Replace image" : "Upload image";
      if (!/ failed:/.test(bigHint.textContent)) bigHint.textContent = busy && k !== rendering ? `Wait for ${LABEL[rendering]} to finish rendering.`
        : has(k) && prev ? "Don't like it? Regenerate, or go back to an earlier one under Versions ▾." : "";
    }
    if (!open) requestAnimationFrame(drawRoots);
  }

  node.addDOMWidget("ghostai_panel", "ghostai_panel", root, { serialize: false, getMinHeight: () => PANEL_H, getMaxHeight: () => PANEL_H });
  node._gxRefresh = () => { refreshList().then(adoptFromList).then(syncRender); };
  refreshList().then(adoptFromList).then(syncRender);
  refresh();
  node.setSize([Math.max(PANEL_W, node.size[0]), node.computeSize()[1]]);
}

// The models come from ComfyUI's own loader nodes in the MODELS group (2026-12-22, "all the models visible so people
// can change them"): Load Diffusion Model -> model, Load CLIP -> clip, Load VAE -> vae, and a second Load CLIP (the 27B
// Photo reader) -> reader. The old one-box loader input ("models") is only shown while something is wired into it.
const SHEET_PE = "qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors";
function dropLegacySlot(node) {
  const i = node.inputs?.findIndex((s) => s.name === "models") ?? -1;
  if (i >= 0 && node.inputs[i].link == null) node.removeInput(i);
}
// A workflow saved before that (one-box "H3 models" loader) gets the four loaders instead, once, with the same files.
function upgradeLoaders(node) {
  const g = node.graph, LG = window.LiteGraph;
  const slot = (n) => node.inputs?.findIndex((s) => s.name === n) ?? -1;
  if (!g || !LG || node.properties?.gx_loaders || slot("model") < 0) return;
  node.properties = node.properties || {};
  node.properties.gx_loaders = 1;
  const mi = slot("models");
  const old = mi >= 0 && node.inputs[mi].link != null ? node.getInputNode(mi) : null;
  if (!old || old.type !== "GhostAIH3Models" || node.inputs[slot("model")].link != null) return dropLegacySlot(node);
  const v = (k, d) => old.widgets?.[k]?.value || d;
  const spec = [
    ["UNETLoader", "H3 model", [v(0, "minimax_h3_image_pruned_int8_convrot.safetensors"), "default"], "model"],
    ["CLIPLoader", "Text encoder", [v(1, "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors"), "minimax", "default"], "clip"],
    ["VAELoader", "VAE", [v(2, "minimax_h3_image_vae_fp16.safetensors")], "vae"],
    ["CLIPLoader", "Photo reader · reads what is worn on the face, writes the captions", [SHEET_PE, "minimax", "default"], "reader"],
  ];
  const [x, y0] = old.pos, w = Math.max(old.size[0], 560);
  let y = y0;
  g.remove(old);
  for (const [type, title, vals, input] of spec) {
    const n = LG.createNode(type);
    if (!n) continue;
    n.title = title;
    g.add(n);
    n.pos = [x, y];
    vals.forEach((val, k) => { if (n.widgets?.[k]) n.widgets[k].value = val; });
    n.size = [w, n.computeSize()[1]];
    n.connect(0, node, slot(input));
    y += n.size[1] + 40;
  }
  dropLegacySlot(node);
  // the boxes (groups) around the loaders grow to take them in
  for (const gr of g._groups || []) {
    const b = gr._bounding || gr.bounding;
    if (b && x >= b[0] && x < b[0] + b[2] && y0 - 40 >= b[1] && y0 - 40 < b[1] + b[3] && b[1] + b[3] < y) b[3] = y - b[1];
  }
  g.setDirtyCanvas?.(true, true);
  console.log("[GhostAI] Character Sheet: the H3 models loader is now ComfyUI's own loaders (Load Diffusion Model, Load CLIP, Load VAE)");
}

app.registerExtension({
  name: "GhostAI.CharacterSheet",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== "GhostAICharacterSheet") return;
    const created = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () { const r = created?.apply(this, arguments); dropLegacySlot(this); setup(this); noDefaultPreview(this); return r; };
    const executed = nodeType.prototype.onExecuted;
    nodeType.prototype.onExecuted = function (msg) {
      const r = executed?.apply(this, arguments);
      this._gxSheetDone?.(msg?.gx_sheet?.[0]);
      return r;
    };
    const configured = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function () {
      const r = configured?.apply(this, arguments);
      setTimeout(() => { upgradeLoaders(this); this.setSize([Math.max(PANEL_W, this.size[0]), this.computeSize()[1]]); this._gxRefresh?.(); }, 0);
      return r;
    };
  },
});
