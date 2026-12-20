// GhostAI Content Generator · Dataset tab: a LoRA training set of the character, made in batches.
//   Presets: a gallery of scenes, in pages (built in, plus your own: written, or a photo to recreate). Click a picture
//            to see it big (every take of that preset), click the card to select it. Select some, or let
//            "Pick for me" choose a balanced set (close-ups / half body / full body), set the takes per preset and
//            press Generate: every preset is its own job in ComfyUI's queue (like the Character Sheet's Generate all),
//            so it carries on through a reload, and "Stop after this one" takes the rest out of the queue.
//   Review:  every take with its caption: reject the ones that don't look like the character, fix a caption, then
//            Export dataset (a zip of the kept takes + captions, optionally with the Character Sheet's studio shots).
// The takes are saved by the Gallery node into output/datasets/<character>/ (ghostai_dataset.py).
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { h, segmented, toggle, ghostButton } from "./ghost_ui.js";

const SHOTS = [["face", "Close-up"], ["upper body", "Half body"], ["full body", "Full body"]];
const SHOT_LABEL = Object.fromEntries(SHOTS);
const ASPECTS = ["4:5", "1:1", "3:4", "2:3", "9:16", "16:9", "3:2"];
const SHOT_ASPECT = { face: "4:5", "upper body": "4:5", "full body": "2:3" };
const PICK_SIZES = [20, 30, 40, 60];
const FILTERS = [["all", "All"], ["face", "Close-up"], ["upper body", "Half body"], ["full body", "Full body"], ["mine", "Mine"]];
const TIMING_KEY = "ghostai.dataset.secsPerImage";
// pages instead of scrolling: fixed columns, as many rows as fit the panel
const P_COLS = 4, P_ROWS = 2;                    // presets: 2 rows of 4, the pictures fill the height
const R_COLS = 6, R_GAP = 8;                     // review: 4:5 tiles
const PAGER_H = 62;
// batches started from a panel, per character: survive the panel being rebuilt (tab / workflow switch); after a page
// reload the count is picked up from ComfyUI's queue
const BATCH = new Map();   // name -> { total, done, takes, lastAt }

const ICONS = {
  check: '<path d="M5 12.5l4.2 4.2L19 7"/>', plus: '<path d="M12 5v14M5 12h14"/>', trash: '<path d="M4.5 7h15M10 4h4M6.5 7l1 12.5h9l1-12.5"/>',
  play: '<path d="M8 5.5v13l10-6.5z"/>', stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>', undo: '<path d="M9 7L4.5 11.5 9 16M5 11.5h9.5a5 5 0 0 1 0 10H11"/>',
  dl: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>', wand: '<path d="M5 19L15.5 8.5M14 5.5l1-2 1 2 2 1-2 1-1 2-1-2-2-1zM18.5 12l.6-1.2.6 1.2 1.3.6-1.3.6-.6 1.2-.6-1.2-1.2-.6z"/>',
  photo: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-8 8"/>',
  l: '<path d="M14.5 6l-6 6 6 6"/>', r: '<path d="M9.5 6l6 6-6 6"/>', up: '<path d="M12 20V9M7 13.5l5-5 5 5M5 4h14"/>',
};
const icon = (k, cls = "ico") => {
  const el = document.createElement("span");
  el.className = cls;
  el.innerHTML = `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
  return el;
};
// a small picture of the shot: how much of a person is in the frame
function shotGlyph(shot) {
  const fig = shot === "face"
    ? '<circle cx="24" cy="27" r="11"/><path d="M6 64c2-14 9-20 18-20s16 6 18 20"/>'
    : shot === "upper body"
      ? '<circle cx="24" cy="17" r="6.5"/><path d="M9 64c0-22 6-37 15-37s15 15 15 37"/>'
      : '<circle cx="24" cy="12" r="4"/><path d="M17 33c0-9 3-15 7-15s7 6 7 15l-2 1v28h-3l-1-18h-2l-1 18h-3V34z"/>';
  const el = document.createElement("span");
  el.className = "glyph";
  el.innerHTML = `<svg viewBox="0 0 48 64" width="100%" height="100%" fill="currentColor" stroke="none">${fig}</svg>`;
  return el;
}

const CSS = String.raw`
.gxds{flex:1; min-height:0; display:flex; gap:24px; margin-top:18px}
.gxds .left{position:relative; flex:1; min-width:0; display:flex; flex-direction:column; gap:12px; min-height:0}
.gxds .bar{display:flex; align-items:center; gap:10px; flex-wrap:wrap}
.gxds .views{width:250px}
.gxds .chips{display:flex; gap:6px; flex-wrap:wrap}
.gxds .fchip{appearance:none; cursor:pointer; height:28px; padding:0 11px; border-radius:14px; border:1px solid var(--gx-line); background:transparent;
  color:var(--gx-dim); font:600 9.5px/1 var(--gx-sans); letter-spacing:.09em; text-transform:uppercase}
.gxds .fchip:hover{color:var(--gx-text); border-color:var(--gx-line-2)}
.gxds .fchip.on{color:var(--gx-ecto); border-color:var(--gx-line-3); background:rgba(var(--gx-acc-rgb),.07)}
.gxds .fchip i{font-style:normal; opacity:.6; margin-left:5px}
.gxds .grow{flex:1}
.gxds .pick{display:flex; align-items:center; gap:6px}
.gxds .pick .gx-btn{display:flex; align-items:center; gap:7px; height:30px}
.gxds .pick select{height:30px; border-radius:8px; border:1px solid var(--gx-line-2); background:var(--gx-deep); color:var(--gx-ecto); padding:0 8px; font:600 11px/1 var(--gx-sans); outline:none; cursor:pointer}
.gxds .pick select option{background:#0b0d12; color:#e8eef7}
.gxds .pages{flex:1; min-height:0; overflow:hidden; display:flex; flex-direction:column; padding:2px 2px 0}
.gxds .pgrid{flex:1; min-height:0; display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); grid-template-rows:repeat(2, minmax(0, 1fr)); gap:12px}
.gxds .pager{display:flex; align-items:center; justify-content:center; gap:14px; margin-top:auto; padding-top:12px}
.gxds .pager .arr{width:44px; height:34px; padding:0; font:400 22px/1 var(--gx-sans); display:flex; align-items:center; justify-content:center}
.gxds .pager .arr:not(:disabled):hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxds .pager .arr:disabled{opacity:.3; cursor:default}
.gxds .pager .pg{min-width:150px; text-align:center; font:600 10.5px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-dim)}
.gxds .pager .pg b{color:var(--gx-text); font-weight:600}
.gxds .pager .dots{display:flex; gap:5px; justify-content:center; margin-top:7px}
.gxds .pager .dots i{width:5px; height:5px; border-radius:50%; background:var(--gx-line-2); cursor:pointer}
.gxds .pager .dots i.on{background:var(--gx-ecto); box-shadow:var(--gx-glow-soft)}
.gxds .dcard{position:relative; min-height:0; display:flex; flex-direction:column; border-radius:11px; border:1px solid var(--gx-line); background:rgba(var(--gx-w-rgb),.015);
  overflow:hidden; cursor:pointer; transition:border-color .2s, box-shadow .3s, transform .15s var(--gx-ease)}
.gxds .dcard:hover{border-color:var(--gx-line-3); transform:translateY(-1px)}
.gxds .dcard.on{border-color:var(--gx-ecto); box-shadow:0 0 0 1px var(--gx-ecto), var(--gx-glow-soft)}
.gxds .dvis{position:relative; flex:1; min-height:0; background:var(--gx-deep); border-bottom:1px solid var(--gx-line); display:flex; align-items:flex-end; justify-content:center; overflow:hidden}
.gxds .dvis img{position:absolute; inset:0; width:100%; height:100%; object-fit:cover; object-position:50% 25%; transition:transform .3s var(--gx-ease)}
.gxds .dvis.view{cursor:zoom-in} .gxds .dvis.view:hover img{transform:scale(1.04)}
.gxds .dvis .glyph{width:66px; height:88px; color:rgba(var(--gx-acc-rgb),.22); margin-bottom:-2px}
.gxds .dcard.on .dvis .glyph{color:rgba(var(--gx-acc-rgb),.45)}
.gxds .dsel{position:absolute; top:7px; right:7px; z-index:2; width:20px; height:20px; border-radius:50%; display:flex; align-items:center; justify-content:center;
  border:1px solid var(--gx-line-3); background:rgba(var(--gx-bg-rgb),.7); color:transparent}
.gxds .dsel .ico{width:11px; height:11px; opacity:1}
.gxds .dcard.on .dsel{background:var(--gx-ecto); border-color:var(--gx-ecto); color:var(--gx-bg); box-shadow:var(--gx-glow-soft)}
.gxds .dtag{position:absolute; left:7px; top:7px; z-index:2; padding:4px 6px; border-radius:5px; font:600 8px/1 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase;
  color:var(--gx-ecto-2); background:rgba(var(--gx-bg-rgb),.78); border:1px solid var(--gx-line)}
.gxds .dmade{position:absolute; left:7px; bottom:7px; z-index:2; padding:3px 6px; border-radius:5px; font:600 8.5px/1 var(--gx-sans); color:var(--gx-bg); background:rgba(var(--gx-acc-rgb),.8)}
.gxds .dtx{display:flex; flex-direction:column; gap:4px; padding:8px 9px 9px; min-height:58px}
.gxds .dtx b{font:600 11.5px/1.2 var(--gx-sans); color:var(--gx-text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.gxds .dtx span{font:400 9.5px/1.35 var(--gx-sans); color:var(--gx-faint); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden}
.gxds .ddel{position:absolute; right:7px; bottom:62px; z-index:3; width:24px; height:24px; border-radius:7px; display:none; align-items:center; justify-content:center;
  color:var(--gx-dim); background:rgba(var(--gx-bg-rgb),.85); border:1px solid var(--gx-line-2)}
.gxds .dcard:hover .ddel{display:flex} .gxds .ddel:hover, .gxds .ddel.arm{color:#ff7b7b; border-color:#ff7b7b}
.gxds .ddel .ico{width:12px; height:12px}
.gxds .empty{grid-column:1/-1; padding:40px 20px; text-align:center; font:500 12px/1.6 var(--gx-sans); color:var(--gx-faint)}
/* review */
.gxds .rgrid{display:grid; grid-template-columns:repeat(6, 1fr); gap:8px; align-content:start}
.gxds .take{position:relative; aspect-ratio:4/5; border-radius:9px; overflow:hidden; background:var(--gx-deep); border:1px solid var(--gx-line); cursor:zoom-in}
.gxds .take img{position:absolute; inset:0; width:100%; height:100%; object-fit:cover; object-position:50% 25%}
.gxds .take.rej img{opacity:.22; filter:grayscale(1)}
.gxds .take .rl{position:absolute; inset:auto 0 0 0; padding:22px 7px 6px; font:600 8.5px/1.25 var(--gx-sans); letter-spacing:.08em; text-transform:uppercase; color:#eef1f6;
  text-shadow:0 1px 2px rgba(0,0,0,.9); background:linear-gradient(transparent, rgba(0,0,0,.55) 35%, rgba(0,0,0,.9))}
.gxds .take.rej .rl{color:#ffb4a8}
.gxds .take .tb{position:absolute; top:6px; right:6px; z-index:2; width:26px; height:26px; border-radius:7px; display:flex; align-items:center; justify-content:center;
  color:var(--gx-text); background:rgba(var(--gx-bg-rgb),.8); border:1px solid var(--gx-line-2); opacity:0; transition:opacity .15s}
.gxds .take:hover .tb{opacity:1} .gxds .take .tb:hover{color:#ff7b7b; border-color:#ff7b7b}
.gxds .take.rej .tb{opacity:1} .gxds .take.rej .tb:hover{color:var(--gx-ecto); border-color:var(--gx-ecto)}
.gxds .take .tb .ico{width:13px; height:13px}
.gxds .big{position:absolute; inset:0; z-index:8; display:none; gap:14px; padding:12px; border-radius:12px; border:1px solid var(--gx-line-3); background:var(--gx-panel)}
.gxds .big.on{display:flex} .gxds .big:focus{outline:none}
.gxds .big .bimg{position:relative; flex:1; min-width:0; border-radius:9px; background:var(--gx-deep); overflow:hidden}
.gxds .big .nav{position:absolute; top:50%; z-index:2; transform:translateY(-50%); width:40px; height:40px; padding:0; border-radius:50%;
  font:400 22px/1 var(--gx-sans); display:flex; align-items:center; justify-content:center; background:rgba(var(--gx-bg-rgb),.72)}
.gxds .big .nav.l{left:10px} .gxds .big .nav.r{right:10px}
.gxds .big .nav:not(:disabled):hover{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxds .big .nav:disabled{opacity:.25; cursor:default}
.gxds .big .bpos{font:600 10px/1 var(--gx-sans); color:var(--gx-dim); letter-spacing:.08em}
.gxds .big .bimg img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain}
.gxds .big .bside{flex:none; width:260px; display:flex; flex-direction:column; gap:10px}
.gxds .big .bside b{font:600 13px/1.3 var(--gx-sans); color:var(--gx-ecto)}
.gxds .big .bside small{font:500 10px/1.4 var(--gx-sans); color:var(--gx-faint)}
.gxds .big textarea{flex:1; min-height:120px; resize:none; border-radius:9px; border:1px solid var(--gx-line-2); background:rgba(var(--gx-w-rgb),.02); color:var(--gx-text);
  padding:10px 11px; font:500 11.5px/1.5 var(--gx-sans); outline:none}
.gxds .big textarea:focus{border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gxds .big .brow{display:grid; grid-template-columns:1fr 1fr; gap:8px}
.gxds .big .brow .gx-btn{display:flex; align-items:center; justify-content:center; gap:7px}
.gxds .big .bnote{font:500 11.5px/1.5 var(--gx-sans); color:var(--gx-dim)}
/* right column */
.gxds .rcol{flex:none; width:300px; display:flex; flex-direction:column; gap:10px; min-height:0}
.gxds .lab{font:600 9.5px/1 var(--gx-sans); letter-spacing:.14em; text-transform:uppercase; color:var(--gx-faint)}
.gxds .lab.gap{margin-top:8px}
.gxds .hint{font:400 10px/1.45 var(--gx-sans); color:var(--gx-dim)}
.gxds .trig{height:36px; border-radius:9px; border:1px solid var(--gx-line-2); background:rgba(var(--gx-w-rgb),.02); color:var(--gx-ecto); padding:0 12px;
  font:600 14px/1 var(--gx-sans); letter-spacing:.03em; outline:none}
.gxds .trig:focus{border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gxds .go{margin-top:8px; display:flex; align-items:center; justify-content:center; gap:9px; height:46px; width:100%; font-size:11.5px;
  color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxds .go:hover{background:var(--gx-hi)} .gxds .go .ico{width:14px; height:14px; opacity:1}
.gxds .go:disabled{background:transparent; color:var(--gx-dim); border-color:var(--gx-line); box-shadow:none; cursor:default}
.gxds .run{display:none; flex-direction:column; gap:8px; border:1px solid var(--gx-line-3); border-radius:11px; padding:12px; box-shadow:var(--gx-glow-soft)}
.gxds .run.on{display:flex}
.gxds .run b{font:600 12px/1.3 var(--gx-sans); color:var(--gx-ecto)}
.gxds .run .pbar{height:5px; border-radius:3px; background:rgba(var(--gx-w-rgb),.06); overflow:hidden}
.gxds .run .pbar i{display:block; height:100%; background:var(--gx-ecto); box-shadow:var(--gx-glow); transition:width .6s var(--gx-ease)}
.gxds .run .gx-btn{display:flex; align-items:center; justify-content:center; gap:7px}
.gxds .sep{height:1px; background:var(--gx-line); margin:6px 0 2px}
.gxds .exrow{display:flex; align-items:center; gap:10px; font:500 10.5px/1.35 var(--gx-sans); color:var(--gx-text)}
.gxds .export{display:flex; align-items:center; justify-content:center; gap:8px; height:38px; width:100%}
.gxds .msg{min-height:16px; font:500 10.5px/1.4 var(--gx-sans); color:var(--gx-faint); text-align:center}
.gxds .msg.warn{color:#ffb4a8}
/* modal */
.gxds-modal{position:absolute; inset:0; z-index:30; display:none; align-items:center; justify-content:center; background:rgba(var(--gx-bg-rgb),.72); backdrop-filter:blur(3px)}
.gxds-modal.on{display:flex}
.gxds-modal .box{width:520px; max-height:88%; overflow:auto; padding:22px; border-radius:14px; border:1px solid var(--gx-line-3); background:var(--gx-panel); box-shadow:0 18px 50px rgba(0,0,0,.6);
  display:flex; flex-direction:column; gap:12px}
.gxds-modal .box > b{font:600 16px/1.25 var(--gx-sans); color:var(--gx-ecto)}
.gxds-modal .box p{margin:0; font:500 12px/1.55 var(--gx-sans); color:var(--gx-text)}
.gxds-modal .lab{font:600 9.5px/1 var(--gx-sans); letter-spacing:.14em; text-transform:uppercase; color:var(--gx-faint); margin-top:4px}
.gxds-modal input, .gxds-modal textarea, .gxds-modal select{border-radius:9px; border:1px solid var(--gx-line-2); background:rgba(var(--gx-w-rgb),.02); color:var(--gx-text);
  padding:9px 11px; font:500 12px/1.45 var(--gx-sans); outline:none}
.gxds-modal select{background:var(--gx-deep); color:var(--gx-ecto)} .gxds-modal select option{background:#0b0d12; color:#e8eef7}
.gxds-modal textarea{min-height:96px; resize:vertical}
.gxds-modal .two{display:grid; grid-template-columns:1fr 1fr; gap:10px}
.gxds-modal .two > div{display:flex; flex-direction:column; gap:6px}
.gxds-modal .or{display:flex; align-items:center; gap:10px; font:600 9px/1 var(--gx-sans); letter-spacing:.14em; text-transform:uppercase; color:var(--gx-faint)}
.gxds-modal .or::before, .gxds-modal .or::after{content:""; flex:1; height:1px; background:var(--gx-line)}
.gxds-modal .drop{position:relative; height:120px; border-radius:10px; border:1px dashed var(--gx-line-2); background:var(--gx-deep); cursor:pointer; display:flex; align-items:center;
  justify-content:center; gap:8px; flex-direction:column; font:600 10px/1.4 var(--gx-sans); letter-spacing:.06em; color:var(--gx-dim); text-align:center; padding:0 20px; overflow:hidden}
.gxds-modal .drop .ico{width:18px; height:18px; color:var(--gx-ecto)}
.gxds-modal .drop img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain}
.gxds-modal .drop.over{border-color:var(--gx-ecto)}
.gxds-modal .list{margin:0; padding:0 0 0 18px; font:500 11.5px/1.6 var(--gx-sans); color:var(--gx-dim); max-height:150px; overflow:auto}
.gxds-modal .row{display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:6px}
.gxds-modal .row .gx-btn{height:38px}
.gxds-modal .row .pri{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto)}
.gxds-modal .err{font:500 11px/1.4 var(--gx-sans); color:#ffb4a8; min-height:14px}
`;

const quiet = (el) => { for (const ev of ["keydown", "keyup", "keypress"]) el.addEventListener(ev, (e) => e.stopPropagation()); return el; };
const fmtTime = (s) => { s = Math.max(0, Math.round(s)); const hh = Math.floor(s / 3600), mm = Math.round((s % 3600) / 60); return hh ? `${hh} h ${String(mm).padStart(2, "0")} min` : `${Math.max(1, mm)} min`; };
// Seconds per image, the median of the last runs. The first preset of a batch often includes loading the models
// (minutes): it's kept (as a negative number) only while there's no other timing, and the next one replaces it.
function secsPerImage() {
  try {
    const a = JSON.parse(localStorage.getItem(TIMING_KEY) || "[]").map(Math.abs).sort((x, y) => x - y);
    return a.length ? a[Math.floor(a.length / 2)] : null;
  } catch { return null; }
}
function addTiming(s, cold = false) {
  if (!(s > 5 && s < 3600)) return;
  try {
    let a = JSON.parse(localStorage.getItem(TIMING_KEY) || "[]");
    if (cold) { if (a.length) return; a = [-s]; } else { a = a.filter((x) => x > 0); a.push(s); }
    localStorage.setItem(TIMING_KEY, JSON.stringify(a.slice(-12)));
  } catch {}
}

/** Picks presets for about `size` images at `takes` per preset, split by MIX, spread over places (groups) and
 *  preferring presets this character has fewest takes of. Exported for the tests. */
export function pickBalanced(presets, mix, size, takes, made = {}) {
  const jobs = Math.max(1, Math.ceil(size / Math.max(1, takes)));
  const want = {}; let left = jobs;
  SHOTS.forEach(([s], i) => { want[s] = i === SHOTS.length - 1 ? left : Math.round(jobs * (mix[s] || 0)); left -= want[s]; });
  const out = [];
  for (const [s] of SHOTS) {
    const pool = presets.filter((p) => p.shot === s).sort((a, b) => (made[a.id] || 0) - (made[b.id] || 0));
    const used = new Map();   // group -> times used
    const pickFrom = [...pool];
    while (out.filter((id) => pool.some((p) => p.id === id)).length < want[s] && pickFrom.length) {
      // the least used group first, then the preset with the fewest takes so far
      pickFrom.sort((a, b) => (used.get(a.group) || 0) - (used.get(b.group) || 0) || (made[a.id] || 0) - (made[b.id] || 0));
      const p = pickFrom.shift();
      used.set(p.group, (used.get(p.group) || 0) + 1);
      out.push(p.id);
    }
  }
  return out;
}

export function buildDatasetTab(ctx) {
  // ctx: { node, W, setW, root (the panel body, for the modal), curName(), angles(), upload(file), post(route, data),
  //        thumbUrl(ref, w, v), viewUrl(ref), parseRef(v), filePicker(cb), droppable(el, cb), onChange() }
  const { node, W, setW, post } = ctx;
  if (!document.getElementById("gxds-css")) document.head.appendChild(h("style", { id: "gxds-css" }, CSS));
  node.properties = node.properties || {};
  const P = node.properties;
  P.gx_ds_sel = Array.isArray(P.gx_ds_sel) ? P.gx_ds_sel : [];
  P.gx_ds_filter = P.gx_ds_filter || "all";
  P.gx_ds_view = P.gx_ds_view || "presets";
  P.gx_ds_pick = P.gx_ds_pick || 30;
  P.gx_ds_sheet = P.gx_ds_sheet !== false;

  let presets = [], mix = { face: 0.4, "upper body": 0.35, "full body": 0.25 };
  let data = { name: "", trigger: "", items: [], counts: {}, kept: 0, rejected: 0 };
  let loadedFor = null, running = null, msgT = null;
  const sel = () => new Set(P.gx_ds_sel.filter((id) => presets.some((p) => p.id === id)));
  const name = () => ctx.curName();
  const takes = () => Number(W("generations").value || 1);

  // ---------- left: presets / review
  const msg = h("div", { class: "msg" }, "");
  const say = (t, warn = false) => { msg.textContent = t; msg.classList.toggle("warn", warn); clearTimeout(msgT); msgT = setTimeout(() => { msg.textContent = ""; }, 6000); };
  let pageP = 0, pageR = 0;   // the page shown in Presets and in Review
  const views = segmented([{ value: "presets", label: "Presets" }, { value: "review", label: "Review" }], P.gx_ds_view, (v) => { P.gx_ds_view = v; draw(); });
  views.el.classList.add("views");
  const reviewBtn = views.el.querySelectorAll("button")[1];
  const chipEls = FILTERS.map(([v, label]) => {
    const c = h("button", { type: "button", class: "fchip" }, label, h("i", {}, ""));
    c.addEventListener("click", () => { P.gx_ds_filter = v; pageP = 0; draw(); });
    c.dataset.v = v;
    return c;
  });
  const chips = h("div", { class: "chips" }, ...chipEls);
  const sizeSel = h("select", { title: "About how many images" }, ...PICK_SIZES.map((n) => h("option", { value: String(n) }, `${n} images`)));
  sizeSel.value = String(P.gx_ds_pick);
  sizeSel.addEventListener("change", () => { P.gx_ds_pick = Number(sizeSel.value); });
  for (const ev of ["pointerdown", "mousedown"]) sizeSel.addEventListener(ev, (e) => e.stopPropagation());
  const pickBtn = h("button", { type: "button", class: "gx-btn", title: "Select a balanced set: about 40% close-ups, 35% half body, 25% full body, spread over different places" }, icon("wand"), h("span", {}, "Pick for me"));
  const clearBtn = h("button", { type: "button", class: "gx-btn ghost" }, "Clear");
  const newBtn = h("button", { type: "button", class: "gx-btn", title: "Your own scene: write it, or use a photo" }, icon("plus"), h("span", {}, "New preset"));
  newBtn.addEventListener("click", () => newPreset());
  pickBtn.addEventListener("click", () => {
    const made = {};
    data.items.forEach((x) => { if (!x.rejected) made[x.preset] = (made[x.preset] || 0) + 1; });
    P.gx_ds_sel = pickBalanced(presets, mix, P.gx_ds_pick, takes(), made);
    P.gx_ds_filter = "all"; P.gx_ds_view = "presets"; pageP = 0;
    draw();
  });
  clearBtn.addEventListener("click", () => { P.gx_ds_sel = []; draw(); });
  const pickBox = h("div", { class: "pick" }, sizeSel, pickBtn, clearBtn, newBtn);
  const bar = h("div", { class: "bar" }, views.el, chips, h("span", { class: "grow" }), pickBox);
  const pgrid = h("div", { class: "pgrid" });
  const rgrid = h("div", { class: "rgrid" });
  const prevBtn = ghostButton("‹", () => turn(-1), "arr"), nextBtn = ghostButton("›", () => turn(1), "arr");
  prevBtn.title = "Previous page"; nextBtn.title = "Next page";
  const pgTxt = h("div", { class: "pg" }), dots = h("div", { class: "dots" });
  const pager = h("div", { class: "pager" }, prevBtn, h("div", {}, pgTxt, dots), nextBtn);
  const pagesEl = h("div", { class: "pages" }, pgrid, rgrid, pager);
  // how many cards fit without scrolling: fixed columns, the rows that fit the height
  function perPage(view) {
    const H = pagesEl.clientHeight - PAGER_H, Wd = pagesEl.clientWidth - 4;
    if (view === "review") {
      const tileH = ((Wd - (R_COLS - 1) * R_GAP) / R_COLS) * 1.25;
      return R_COLS * (H > 0 && Wd > 0 ? Math.max(1, Math.floor((H + R_GAP) / (tileH + R_GAP))) : 3);
    }
    return P_COLS * P_ROWS;
  }
  function turn(d) { if (P.gx_ds_view === "review") pageR += d; else pageP += d; draw(); }
  let fitN = 0;
  new ResizeObserver(() => { const n = perPage(P.gx_ds_view); if (n !== fitN) { fitN = n; draw(); } }).observe(pagesEl);
  function drawPager(page, count, per, go) {
    const pages = Math.max(1, Math.ceil(count / per));
    page = Math.min(pages - 1, Math.max(0, page));
    pager.style.visibility = count > per ? "" : "hidden";
    prevBtn.disabled = page === 0; nextBtn.disabled = page >= pages - 1;
    pgTxt.innerHTML = `Page <b>${page + 1}</b> of <b>${pages}</b>`;
    dots.replaceChildren(...(pages <= 14 ? Array.from({ length: pages }, (_, i) => {
      const d = h("i", { class: i === page ? "on" : "", title: `Page ${i + 1}` });
      d.addEventListener("click", () => go(i));
      return d;
    }) : []));
    return page;
  }

  // the big view of one take: caption, reject / keep, previous / next
  const bImg = h("img", { alt: "" });
  const bTitle = h("b", {}, ""), bInfo = h("small", {}, "");
  const bCap = quiet(h("textarea", { spellcheck: "false", title: "The caption saved next to this image" }));
  const bRej = h("button", { type: "button", class: "gx-btn" }, icon("x"), h("span", {}, "Reject"));
  const bClose = h("button", { type: "button", class: "gx-btn" }, "Close");
  const navL = ghostButton("‹", (e) => { e.stopPropagation(); step(-1); }, "nav l"), navR = ghostButton("›", (e) => { e.stopPropagation(); step(1); }, "nav r");
  const bPos = h("span", { class: "bpos" }, "");
  const bNote = h("div", { class: "bnote" }, "");
  const capLab = h("div", { class: "lab" }, "Caption");
  const capHint = h("small", {}, "Starts with the trigger word, then the scene. Never the face or hair: the LoRA learns those from the images.");
  const big = h("div", { class: "big" }, h("div", { class: "bimg" }, bImg, navL, navR),
    h("div", { class: "bside" }, bTitle, bInfo, bPos, capLab, bCap, capHint, bNote, h("div", { class: "brow" }, bRej, bClose)));
  // what the big view steps through: every take (Review), or the takes of one preset (its picture), or a photo preset's photo
  let bigAt = -1, bigSrc = null;
  function bigList() {
    if (!bigSrc) return [];
    if (bigSrc.preset) {
      const takes = data.items.filter((x) => x.preset === bigSrc.preset);
      if (takes.length) return takes;
      const p = presets.find((x) => x.id === bigSrc.preset);
      return p?.image ? [{ photo: true, ref: ctx.parseRef(p.image), title: p.title, shot: p.shot }] : [];
    }
    return data.items;
  }
  function openBig(src, i = 0) { bigSrc = src; bigAt = i; big.classList.add("on"); drawBig(); big.focus({ preventScroll: true }); }
  function closeBig() { saveCaption(); bigAt = -1; bigSrc = null; big.classList.remove("on"); }
  async function step(d) { await saveCaption(); const n = bigList().length; if (bigAt + d >= 0 && bigAt + d < n) { bigAt += d; drawBig(); } }
  function drawBig() {
    const list = bigList(), it = list[Math.min(bigAt, list.length - 1)];
    if (!it) return closeBig();
    bigAt = list.indexOf(it);
    const photo = !!it.photo;
    // a 2400 px JPEG, not the take itself (~20 MB as a 16 MP PNG)
    bImg.src = photo ? ctx.thumbUrl(it.ref, 2400) : ctx.thumbUrl({ filename: it.filename, subfolder: it.subfolder, type: "output" }, 2400, String(it.mtime || ""));
    bTitle.textContent = it.title || it.preset || it.filename;
    bInfo.textContent = photo ? `${SHOT_LABEL[it.shot] || ""} · your photo` : `${SHOT_LABEL[it.shot] || ""}${it.shot ? " · " : ""}${it.filename}${it.rejected ? " · rejected" : ""}`;
    bPos.textContent = list.length > 1 ? `${bigAt + 1} / ${list.length}` : "";
    for (const e of [capLab, bCap, capHint, bRej]) e.style.display = photo ? "none" : "";
    bNote.textContent = photo ? "No takes of this preset yet: this is the photo it recreates with your character." : "";
    bCap.dataset.file = photo ? "" : it.filename;
    if (!photo && document.activeElement !== bCap) bCap.value = it.caption || "";
    if (!photo) bRej.replaceChildren(icon(it.rejected ? "undo" : "x"), h("span", {}, it.rejected ? "Keep" : "Reject"));
    navL.disabled = bigAt <= 0; navR.disabled = bigAt >= list.length - 1;
    navL.style.display = navR.style.display = list.length > 1 ? "" : "none";
  }
  async function saveCaption() {
    const f = bCap.dataset.file, it = data.items.find((x) => x.filename === f);
    if (!f || !it || bCap.value.trim() === (it.caption || "").trim()) return;
    try { await post("/ghostai/dataset_caption", { name: name(), filename: f, caption: bCap.value }); it.caption = bCap.value.trim(); }
    catch (err) { say(`Caption not saved: ${err.message || err}`, true); }
  }
  bCap.addEventListener("blur", saveCaption);
  bClose.addEventListener("click", closeBig);
  bRej.addEventListener("click", async () => { const it = bigList()[bigAt]; if (it && !it.photo) { await saveCaption(); await reject(it); drawBig(); } });
  big.tabIndex = -1;
  big.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") closeBig();
    else if (e.target !== bCap && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); step(e.key === "ArrowLeft" ? -1 : 1); }
  });

  const left = h("div", { class: "left" }, bar, pagesEl, big);

  // ---------- right: trigger, takes, summary, generate, export
  const trig = quiet(h("input", { class: "trig", spellcheck: "false", title: "The LoRA's trigger word: every caption starts with it" }));
  trig.addEventListener("keydown", (e) => { if (e.key === "Enter") trig.blur(); });
  trig.addEventListener("change", async () => {
    const t = trig.value.trim();
    if (!t || t === data.trigger || !name()) { trig.value = data.trigger; return; }
    try { setData(await post("/ghostai/dataset_trigger", { name: name(), trigger: t })); say(`Trigger word is now ${data.trigger}: captions updated`); }
    catch (err) { trig.value = data.trigger; say(String(err.message || err), true); }
  });
  const takesSeg = segmented([1, 2, 3, 4].map((n) => ({ value: n, label: String(n) })), takes(), (v) => { setW("generations", v); draw(); });
  const goBtn = h("button", { type: "button", class: "gx-btn go" }, icon("play"), h("span", {}, "Generate"));
  const runTitle = h("b", {}, ""), runTx = h("div", { class: "hint" }, ""), runBar = h("i", { style: { width: "0%" } });
  const stopBtn = h("button", { type: "button", class: "gx-btn" }, icon("stop"), h("span", {}, "Stop after this one"));
  stopBtn.title = "The preset being rendered now finishes; the rest are taken out of ComfyUI's queue";
  const runBox = h("div", { class: "run" }, runTitle, h("div", { class: "pbar" }, runBar), runTx, stopBtn);
  const sheetSw = toggle(P.gx_ds_sheet, (v) => { P.gx_ds_sheet = v; draw(); });
  const sheetTx = h("span", {}, "");
  const exportBtn = h("button", { type: "button", class: "gx-btn export" }, icon("dl"), h("span", {}, "Export dataset"));
  const keptTx = h("div", { class: "hint" }, "");
  const rcol = h("div", { class: "rcol" },
    h("div", { class: "lab" }, "Trigger word"), trig,
    h("div", { class: "hint" }, "Every caption starts with it. Use the same word in your prompts once the LoRA is trained."),
    h("div", { class: "lab gap" }, "Takes per preset"), takesSeg.el,
    goBtn, runBox, msg,
    h("div", { class: "sep" }),
    h("div", { class: "lab" }, "Your dataset"), keptTx,
    h("div", { class: "exrow", title: "Adds the face angles, back of head, body front and kept expressions from the Character Sheet, with studio captions" }, sheetSw.el, sheetTx),
    exportBtn);
  const el = h("div", { class: "gxds" }, left, rcol);

  // ---------- modal (confirm a batch / add a preset)
  const modal = h("div", { class: "gxds-modal" });
  const box = h("div", { class: "box" });
  modal.append(box);
  ctx.root.append(modal);
  modal.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") closeModal(); });
  const closeModal = () => modal.classList.remove("on");
  const openModal = (...kids) => { box.replaceChildren(...kids); modal.classList.add("on"); };
  const btnRow = (cancel, goLabel, fn) => {
    const c = h("button", { type: "button", class: "gx-btn" }, cancel), g = h("button", { type: "button", class: "gx-btn pri" }, goLabel);
    c.addEventListener("click", closeModal); g.addEventListener("click", fn);
    return h("div", { class: "row" }, c, g);
  };

  function newPreset() {
    const title = quiet(h("input", { placeholder: "e.g. Rooftop bar at night", maxlength: "60", spellcheck: "false" }));
    const shotSel = h("select", {}, ...SHOTS.map(([v, l]) => h("option", { value: v }, l)));
    const aspSel = h("select", {}, ...ASPECTS.map((a) => h("option", { value: a }, a)));
    shotSel.value = "upper body"; aspSel.value = SHOT_ASPECT["upper body"];
    shotSel.addEventListener("change", () => { aspSel.value = SHOT_ASPECT[shotSel.value]; });
    [shotSel, aspSel].forEach((s) => ["pointerdown", "mousedown"].forEach((ev) => s.addEventListener(ev, (e) => e.stopPropagation())));
    const text = quiet(h("textarea", { spellcheck: "false", placeholder: "The scene, not the person: where they are, what they wear (every layer that shows) and do, the expression, the light and the kind of photo.\nE.g. a half-body shot at a rooftop bar at night, holding a cocktail, laughing, a black blazer over a white top, warm string lights, candid phone photo" }));
    let image = "";
    const dImg = h("img", { alt: "", style: { display: "none" } });
    const dTx = h("span", {}, "Or drop a photo: it's recreated with your character (same pose, outfit, place and light), like From image");
    const pick = ctx.filePicker((f) => setPhoto(f));
    const drop = h("div", { class: "drop" }, icon("up"), dTx, dImg, pick);
    drop.addEventListener("click", () => pick.click());
    ctx.droppable(drop, (f) => setPhoto(f));
    async function setPhoto(f) {
      if (!f?.type?.startsWith("image/")) return;
      try { image = await ctx.upload(f); dImg.src = ctx.viewUrl(ctx.parseRef(image)); dImg.style.display = ""; err.textContent = ""; }
      catch (e) { err.textContent = `Upload failed: ${e.message || e}`; }
    }
    const err = h("div", { class: "err" }, "");
    openModal(h("b", {}, "New preset"),
      h("div", { class: "lab" }, "Title"), title,
      h("div", { class: "two" }, h("div", {}, h("div", { class: "lab" }, "Shot"), shotSel), h("div", {}, h("div", { class: "lab" }, "Frame"), aspSel)),
      h("div", { class: "lab" }, "Scene"), text, h("div", { class: "or" }, "or"), drop, err,
      btnRow("Cancel", "Save preset", async () => {
        if (!text.value.trim() && !image) { err.textContent = "Write the scene or add a photo."; return; }
        try {
          const p = await post("/ghostai/dataset_preset_save", { preset: { title: title.value || (image ? "My photo" : "My preset"), shot: shotSel.value,
            aspect: aspSel.value, prompt: image ? "" : text.value, image, group: image ? "photo" : "mine" } });
          await loadPresets();
          P.gx_ds_sel = [...sel(), p.id]; P.gx_ds_filter = "mine";
          closeModal(); draw();
        } catch (e) { err.textContent = String(e.message || e); }
      }));
    title.focus();
  }

  // ---------- data
  async function loadPresets() {
    try { const d = await (await api.fetchApi("/ghostai/dataset_presets", { cache: "no-store" })).json(); presets = d.presets || []; mix = d.mix || mix; }
    catch { presets = []; }
  }
  function setData(d) { data = d || data; if (document.activeElement !== trig) trig.value = data.trigger || ""; draw(); }
  async function loadData(force = false) {
    const n = name();
    if (!n) { data = { name: "", trigger: "", items: [], counts: {}, kept: 0, rejected: 0 }; loadedFor = null; return draw(); }
    if (!force && loadedFor === n) return;
    loadedFor = n;
    try { setData(await (await api.fetchApi(`/ghostai/dataset?name=${encodeURIComponent(n)}`, { cache: "no-store" })).json()); }
    catch { draw(); }
  }
  async function reject(it) {
    try { setData(await post("/ghostai/dataset_reject", { name: name(), filename: it.filename, rejected: !it.rejected })); }
    catch (err) { say(`Couldn't change it: ${err.message || err}`, true); }
  }
  async function deletePreset(p, btn) {
    if (!btn.classList.contains("arm")) { btn.classList.add("arm"); btn.title = "Click again to delete"; setTimeout(() => btn.classList.remove("arm"), 2500); return; }
    try { await post("/ghostai/dataset_preset_delete", { id: p.id }); P.gx_ds_sel = P.gx_ds_sel.filter((x) => x !== p.id); await loadPresets(); draw(); }
    catch (err) { say(`Couldn't delete: ${err.message || err}`, true); }
  }

  // ---------- generate: one job per preset in ComfyUI's queue
  function askGenerate() {
    const ids = [...sel()];
    if (!ctx.angles().face_front) return say("Add the character's Face front first (01 Character).", true);
    if (!ids.length) return say("Select presets first, or press Pick for me.", true);
    if (running) return say("A batch is running: wait for it or stop it first.", true);
    const list = presets.filter((p) => ids.includes(p.id));
    const n = list.length * takes(), sp = secsPerImage();
    openModal(h("b", {}, `Generate ${n} image${n > 1 ? "s" : ""} of ${name()}?`),
      h("p", {}, `${list.length} preset${list.length > 1 ? "s" : ""}, ${takes()} take${takes() > 1 ? "s" : ""} each, one after another in ComfyUI's queue. `
        + `They're saved to output/datasets/${name()}/ with their captions (trigger word ${data.trigger || trig.value}). You can stop after any one, and it carries on if you reload the page.`
        + (sp ? ` About ${fmtTime(sp * n)}.` : "")),
      h("ol", { class: "list" }, ...list.map((p) => h("li", {}, `${p.title} · ${SHOT_LABEL[p.shot]}${p.image ? " · photo" : ""}`))),
      btnRow("Cancel", `Generate ${n}`, () => { closeModal(); startBatch(list); }));
  }
  async function startBatch(list) {
    let p;
    try { p = await app.graphToPrompt(); } catch (err) { return say(`Couldn't start: ${err.message || err}`, true); }
    const id = String(node.id);
    if (!p?.output?.[id]) return say("Couldn't start: the Content Generator node isn't in the workflow's run.", true);
    const n = name(), t = takes(), trigger = data.trigger || trig.value || n;
    BATCH.set(n, { total: list.length, takes: t, lastAt: Date.now(), left: list.length });
    P.gx_ds_batch = { name: n, total: list.length, takes: t };   // saved with the workflow: the count survives a reload
    running = { left: list.length, title: list[0].title };
    draw();
    let queued = 0;
    try {
      for (const preset of list) {
        const out = JSON.parse(JSON.stringify(p.output));
        Object.assign(out[id].inputs, { mode: "dataset", generations: t, dataset: JSON.stringify({ preset, trigger }) });
        await api.queuePrompt(0, { output: out, workflow: p.workflow });
        queued++;
      }
    } catch (err) {
      say(`Only ${queued} of ${list.length} could be queued: ${err.message || err}`, true);
      const b = BATCH.get(n); if (b) b.total = queued;
      if (!queued) { BATCH.delete(n); running = null; draw(); return; }
    }
    watch(1500);
  }
  async function queued(n) {   // this character's dataset jobs in ComfyUI's queue: the running one and the waiting ones
    const q = await (await api.fetchApi("/queue", { cache: "no-store" })).json();
    let now = null; const pending = [], titles = [];
    const items = [...(q.queue_running || []).map((i) => [i, true]), ...[...(q.queue_pending || [])].sort((a, b) => a[0] - b[0]).map((i) => [i, false])];
    for (const [item, isRun] of items) {
      for (const nd of Object.values(item?.[2] || {})) {
        if (nd?.class_type !== "GhostAIContent" || nd.inputs?.mode !== "dataset") continue;
        let who = "", preset = {};
        try { who = JSON.parse(nd.inputs.character || "{}").name || ""; preset = JSON.parse(nd.inputs.dataset || "{}").preset || {}; } catch {}
        if (who !== n) continue;
        if (isRun) now = preset.title || "a preset"; else { pending.push(item[1]); titles.push(preset.title); }
      }
    }
    return { now, pending, titles };
  }
  let pollT = null;
  const watch = (ms = 3000) => { clearTimeout(pollT); pollT = setTimeout(() => { if (node.graph) sync(); }, ms); };
  async function sync() {
    const n = name();
    let q;
    try { q = await queued(n); } catch { return watch(); }
    const left = q.pending.length + (q.now ? 1 : 0);
    if (left) {
      let b = BATCH.get(n);
      if (!b) {   // picked up after a reload: the total from the workflow when it's this batch, else what's left
        const saved = P.gx_ds_batch?.name === n && P.gx_ds_batch.total >= left ? P.gx_ds_batch : null;
        b = { total: saved ? saved.total : left, takes: saved ? saved.takes : takes(), lastAt: Date.now(), left };
        BATCH.set(n, b);
      }
      b.total = Math.max(b.total, left);
      if (b.left != null && left < b.left) {   // a preset finished: its takes are in, time it per image
        addTiming((Date.now() - b.lastAt) / 1000 / (b.left - left) / Math.max(1, b.takes), !b.timed);
        b.timed = true;
        b.lastAt = Date.now();
        loadData(true);
      }
      b.left = left;
      running = { left, title: q.now || q.titles[0] || "", pending: q.pending };
      draw();
      return watch();
    }
    if (running || BATCH.has(n)) {
      const b = BATCH.get(n);
      BATCH.delete(n); running = null;
      if (P.gx_ds_batch?.name === n) delete P.gx_ds_batch;
      await loadData(true);
      say(b?.stopped ? "Stopped." : `Done: ${b ? b.total * b.takes : ""} new takes. Check them in Review.`);
    }
    draw();
  }
  stopBtn.addEventListener("click", async () => {
    const n = name(), b = BATCH.get(n);
    let q = null;
    try { q = await queued(n); } catch {}
    const ids = q?.pending || [];
    if (ids.length) {
      try { await api.fetchApi("/queue", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ delete: ids }) }); }
      catch (err) { return say(`Couldn't stop: ${err.message || err}`, true); }
    }
    if (b) { b.stopped = true; b.total -= ids.length; }
    say(`Stopping: ${q?.now ? `${q.now} finishes, ` : ""}${ids.length} taken out of the queue`);
    sync();
  });
  goBtn.addEventListener("click", askGenerate);
  exportBtn.addEventListener("click", async () => {
    if (!data.kept && !P.gx_ds_sheet) return say("Nothing to export yet.", true);
    const url = api.apiURL(`/ghostai/dataset_zip?name=${encodeURIComponent(name())}&sheet=${P.gx_ds_sheet ? 1 : 0}`);
    say("Packing the zip… the download starts when it's ready");
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error(await r.text());
      const blob = await r.blob(), a = h("a", { href: URL.createObjectURL(blob), download: `${name().replace(/[^\w-]+/g, "-")}_dataset.zip` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      say("Exported.");
    } catch (err) { say(`Export failed: ${err.message || err}`, true); }
  });

  // a job of this character finished (the Content node's onExecuted): show its takes straight away
  function onTake() { loadData(true); watch(800); }

  // ---------- draw
  function draw() {
    const s = sel(), filt = P.gx_ds_filter, view = P.gx_ds_view;
    views.set(view);
    reviewBtn.textContent = data.items.length ? `Review · ${data.kept}` : "Review";
    pgrid.style.display = view === "presets" ? "" : "none";
    rgrid.style.display = view === "review" ? "" : "none";
    const per = fitN = perPage(view);
    chips.style.display = pickBox.style.display = view === "presets" ? "" : "none";
    const latest = {};   // the newest kept take of each preset: its card shows it
    for (const it of data.items) if (!it.rejected && !latest[it.preset]) latest[it.preset] = it;
    const madeN = {};
    for (const it of data.items) if (!it.rejected) madeN[it.preset] = (madeN[it.preset] || 0) + 1;
    chipEls.forEach((c) => {
      const v = c.dataset.v;
      const n = presets.filter((p) => v === "all" || (v === "mine" ? p.mine : p.shot === v)).length;
      c.classList.toggle("on", v === filt);
      c.lastChild.textContent = String(n);
      c.style.display = v === "mine" && !n ? "none" : "";
    });
    if (view === "presets") {
      const shown = presets.filter((p) => filt === "all" || (filt === "mine" ? p.mine : p.shot === filt));
      pageP = drawPager(pageP, shown.length, per, (i) => { pageP = i; draw(); });
      const cards = shown.slice(pageP * per, (pageP + 1) * per).map((p) => {
        const take = latest[p.id];
        const vis = h("div", { class: `dvis${take || p.image ? " view" : ""}`, title: take ? "See the takes big" : p.image ? "See the photo big" : "" });
        if (take || p.image) vis.addEventListener("click", (e) => { e.stopPropagation(); openBig({ preset: p.id }, 0); });
        if (take) vis.append(h("img", { alt: "", loading: "lazy", src: ctx.thumbUrl({ filename: take.filename, subfolder: take.subfolder, type: "output" }, 320, String(take.mtime)) }));
        else if (p.image) vis.append(h("img", { alt: "", loading: "lazy", src: ctx.thumbUrl(ctx.parseRef(p.image), 320) }));
        else vis.append(shotGlyph(p.shot));
        vis.append(h("span", { class: "dtag" }, `${SHOT_LABEL[p.shot]} · ${p.aspect}${p.image ? " · photo" : ""}`));
        if (madeN[p.id]) vis.append(h("span", { class: "dmade", title: "Takes of this preset in your dataset" }, `${madeN[p.id]} made`));
        const card = h("div", { class: `dcard${s.has(p.id) ? " on" : ""}`, title: `Click to select. ${p.image ? "Recreates the photo with your character" : p.prompt}` },
          vis, h("span", { class: "dsel" }, icon("check")), h("div", { class: "dtx" }, h("b", {}, p.title), h("span", {}, p.image ? "Your photo, recreated with the character" : p.prompt)));
        if (p.mine) {
          const del = h("span", { class: "ddel", title: "Delete this preset" }, icon("trash"));
          del.addEventListener("click", (e) => { e.stopPropagation(); deletePreset(p, del); });
          card.append(del);
        }
        card.addEventListener("click", () => {
          const cur = sel();
          if (cur.has(p.id)) cur.delete(p.id); else cur.add(p.id);
          P.gx_ds_sel = [...cur]; draw();
        });
        return card;
      });
      pgrid.replaceChildren(...(cards.length ? cards : [h("div", { class: "empty" }, "No presets here yet. Press New preset to add your own.")]));
    } else {
      pageR = drawPager(pageR, data.items.length, per, (i) => { pageR = i; draw(); });
      const from = pageR * per;
      rgrid.replaceChildren(...(data.items.length ? data.items.slice(from, from + per).map((it, j) => {
        const i = from + j;
        const tb = h("span", { class: "tb", title: it.rejected ? "Keep it after all" : "Reject: leave it out of the export" }, icon(it.rejected ? "undo" : "x"));
        tb.addEventListener("click", (e) => { e.stopPropagation(); reject(it); });
        const t = h("div", { class: `take${it.rejected ? " rej" : ""}`, title: it.caption },
          h("img", { alt: "", loading: "lazy", src: ctx.thumbUrl({ filename: it.filename, subfolder: it.subfolder, type: "output" }, 280, String(it.mtime)) }),
          tb, h("span", { class: "rl" }, it.rejected ? "Rejected" : `${SHOT_LABEL[it.shot] || ""}${it.title ? ` · ${it.title}` : ""}`));
        t.addEventListener("click", () => openBig({ review: true }, i));
        return t;
      }) : [h("div", { class: "empty" }, name() ? `No takes of ${name()} yet. Pick presets and press Generate: every take shows up here with its caption.` : "Pick a character first (01 Character).")]));
    }
    if (bigAt >= 0) drawBig();

    const t = takes(), chosen = presets.filter((p) => s.has(p.id)), n = chosen.length * t;
    takesSeg.set(t);
    const sp = secsPerImage();
    goBtn.disabled = !!running || !n;
    goBtn.lastChild.textContent = n ? `Generate ${n} image${n > 1 ? "s" : ""}` : "Generate";
    goBtn.style.display = running ? "none" : "";
    runBox.classList.toggle("on", !!running);
    if (running) {
      const b = BATCH.get(name()) || { total: running.left, takes: t };
      const done = Math.max(0, b.total - running.left);
      runTitle.textContent = `Preset ${Math.min(b.total, done + 1)} of ${b.total}${running.title ? `: ${running.title}` : ""}`;
      runBar.style.width = `${(done / Math.max(1, b.total)) * 100}%`;
      runTx.textContent = sp ? `About ${fmtTime(sp * running.left * b.takes)} left` : "Rendering… the time left shows after the first preset";
    }
    keptTx.textContent = data.items.length ? `${data.kept} kept${data.rejected ? ` · ${data.rejected} rejected` : ""} · output/datasets/${data.name || name()}/` : "Nothing yet.";
    sheetTx.textContent = "Add the Character Sheet's studio shots";
    sheetSw.set(P.gx_ds_sheet);
    exportBtn.disabled = !data.kept && !P.gx_ds_sheet;
    exportBtn.lastChild.textContent = data.kept ? `Export dataset · ${data.kept}${P.gx_ds_sheet ? " + sheet" : ""}` : "Export dataset";
  }

  loadPresets().then(() => { loadData(true); sync(); });
  return {
    el,
    refresh() { if (name() !== loadedFor) loadData(); else draw(); },
    onTake,
    onShow() { loadPresets().then(() => loadData(true)); sync(); },
  };
}
