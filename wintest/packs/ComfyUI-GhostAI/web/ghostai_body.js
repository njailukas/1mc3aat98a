// GhostAI Body Builder panel (women + men). Two modes:
//   Create: character face + body parts picked on a live, morphing body outline -> full-body studio shot.
//   Edit:   a finished image + a change written in plain words -> the same image, only that change.
// Same Ghost UI design system as the Face Builder; every value lives in the node's hidden widgets.
// Option values must match BODY in ghostai_body.py.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { injectGhostTheme, h, ghostIcon, ghostPanel, sectionHead, segmented, ghostButton, hideWidget, ghostNodeChrome, dismissable, nameFromFile } from "./ghost_ui.js";

const NONE = "none";
const PANEL_W = 1060, PANEL_H = 680;
const ASPECTS = ["9:16", "3:4"];
const GENS = ["1", "2", "3", "4"];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// small line icons (currentColor) for the header switches and the Run button
// nameFromFile (ghost_ui.js): the character's name from a file the suite saved. Must match name_from_file in ghostai_body.py.
const ICONS = {
  woman: '<circle cx="12" cy="9" r="5"/><path d="M12 14v7M9 18h6"/>',
  man: '<circle cx="10" cy="14" r="5"/><path d="M13.6 10.4 20 4M15 4h5v5"/>',
  create: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 16.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  edit: '<path d="M14.5 5.5l4 4L8 20H4v-4z"/><path d="M12.5 7.5l4 4"/>',
  run: '<path d="M8 5.5v13l10-6.5z"/>',
  user: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6"/>',
  take: '<path d="M19 12H5.5"/><path d="M11 6.5L5.5 12l5.5 5.5"/>',
};
const icon = (k) => {
  const el = document.createElement("span");
  el.className = "ico";
  el.innerHTML = `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
  return el;
};

// ---------- body parts per sex (side = which side of the outline the label sits on)
const PARTS = {
  woman: [
    { k: "height", label: "Height", side: "L", opts: ["petite", "average", "tall", "very tall"], cm: { petite: "~155 cm", average: "~168 cm", tall: "~178 cm", "very tall": "~185 cm" } },
    { k: "build", label: "Build", side: "L", opts: ["slim", "athletic", "fit-curvy", "curvy", "full"] },
    { k: "bust", label: "Bust", side: "R", opts: ["small", "medium", "large", "very large"] },
    { k: "waist", label: "Waist", side: "L", opts: ["very small", "small", "natural"] },
    { k: "stomach", label: "Stomach", side: "R", opts: ["toned", "flat", "soft"] },
    { k: "hips", label: "Hips", side: "L", opts: ["narrow", "medium", "wide", "very wide"] },
    { k: "glutes", label: "Glutes", side: "R", opts: ["small", "medium", "round", "large"] },
    { k: "thighs", label: "Thighs", side: "L", opts: ["slim", "toned", "thick", "very thick"] },
  ],
  man: [
    { k: "height", label: "Height", side: "L", opts: ["short", "average", "tall", "very tall"], cm: { short: "~168 cm", average: "~178 cm", tall: "~188 cm", "very tall": "~196 cm" } },
    { k: "shoulders", label: "Shoulders", side: "L", opts: ["narrow", "average", "broad", "very broad"] },
    { k: "build", label: "Build", side: "L", opts: ["slim", "lean", "athletic", "muscular", "heavy"] },
    { k: "chest", label: "Chest", side: "R", opts: ["flat", "defined", "muscular", "very muscular"] },
    { k: "arms", label: "Arms", side: "R", opts: ["slim", "toned", "muscular", "very muscular"] },
    { k: "waist", label: "Waist", side: "L", opts: ["slim", "average", "thick"] },
    { k: "stomach", label: "Stomach", side: "R", opts: ["soft", "flat", "toned", "six-pack"] },
    { k: "thighs", label: "Thighs", side: "L", opts: ["slim", "toned", "muscular", "thick"] },
  ],
};
const OUTFIT = { woman: "a simple matching black cotton bra and briefs", man: "simple black cotton boxer briefs" };

// ---------- parametric figure (figure space: x = offset from centre, y = 16 top of head .. 420 floor; ~8 heads tall)
// Landmarks: chin 64, shoulders ~90, bust ~124, waist ~160, hips ~198, crotch ~214, knees ~304, ankles ~396.
const BASE = {
  woman: { neck: 7.8, sh: 21, shE: 35.5, chest: 29.5, bust: 31.5, ub: 26.5, waist: 23, hh: 30.5, hip: 36.5, tt: 34.5, tm: 28.5, ak: 19.5,
    kn: 17, cf: 19, lc: 13.5, an: 8.2, ft: 12, gap: 2.6, ci: 7.6, arm: 5.2, hx: 16.5, jaw: 0.6, k: 0.99 },
  man: { neck: 10.5, sh: 26, shE: 44, chest: 37.5, bust: 37.5, ub: 33.5, waist: 29.5, hh: 31, hip: 33, tt: 31.5, tm: 28, ak: 20.5,
    kn: 18.5, cf: 21, lc: 15, an: 9.4, ft: 13.5, gap: 3.8, ci: 8.4, arm: 6.6, hx: 17.5, jaw: 0.74, k: 1.0 },
};
const WIDTHS = ["neck", "sh", "shE", "chest", "bust", "ub", "waist", "hh", "hip", "tt", "tm", "ak", "kn", "cf", "lc", "an", "ft", "ci", "arm"];
const mul = (f) => (g) => WIDTHS.forEach((w) => { g[w] *= f; });
const add = (d) => (g) => Object.entries(d).forEach(([w, v]) => { g[w] += v; });
const both = (...fs) => (g) => fs.forEach((f) => f(g));
const MODS = {
  woman: {
    height: { petite: { k: 0.9 }, average: { k: 0.96 }, tall: { k: 1.02 }, "very tall": { k: 1.07 } },
    build: { slim: mul(0.9), athletic: add({ sh: 1, shE: 1.5, waist: -0.5, tt: 1, tm: 1, cf: 0.5, arm: 0.3 }),
      "fit-curvy": add({ bust: 2, waist: -2, hip: 3, hh: 2, tt: 2.5, tm: 2, cf: 0.5 }), curvy: add({ bust: 3, waist: -1, hip: 4, hh: 3, tt: 3, tm: 3 }),
      full: both(mul(1.12), add({ waist: 5, ub: 3, hh: 2 })) },
    bust: { small: add({ bust: -2.5 }), medium: add({}), large: add({ bust: 2.5 }), "very large": add({ bust: 5 }) },
    waist: { "very small": add({ waist: -3.5 }), small: add({ waist: -1.5 }), natural: add({ waist: 1.5 }) },
    stomach: { toned: add({}), flat: add({}), soft: add({ waist: 1 }) },
    hips: { narrow: add({ hip: -4, hh: -2 }), medium: add({}), wide: add({ hip: 4, hh: 2 }), "very wide": add({ hip: 7, hh: 3.5 }) },
    glutes: { small: add({ hip: -1, tt: -1 }), medium: add({}), round: add({ hip: 1.5, tt: 2 }), large: add({ hip: 3, tt: 4 }) },
    thighs: { slim: add({ tt: -3, tm: -3, ak: -1, gap: 1.5 }), toned: add({}), thick: add({ tt: 3, tm: 3.5, ak: 1, gap: -1.8 }), "very thick": add({ tt: 5, tm: 6, ak: 2, gap: -2.4 }) },
  },
  man: {
    height: { short: { k: 0.91 }, average: { k: 0.97 }, tall: { k: 1.03 }, "very tall": { k: 1.08 } },
    build: { slim: mul(0.9), lean: both(mul(0.95), add({ waist: -1 })), athletic: add({ sh: 1.5, shE: 2, chest: 2, waist: -1, arm: 0.5 }),
      muscular: add({ neck: 1.5, sh: 3, shE: 4.5, chest: 4, bust: 3, arm: 1.8, tt: 2, tm: 2, cf: 1 }), heavy: both(mul(1.1), add({ waist: 7, ub: 5, hh: 3, hip: 3 })) },
    shoulders: { narrow: add({ sh: -3, shE: -4 }), average: add({}), broad: add({ sh: 2.5, shE: 4 }), "very broad": add({ sh: 4, shE: 7, chest: 2 }) },
    chest: { flat: add({ bust: -2, chest: -1 }), defined: add({}), muscular: add({ bust: 2, chest: 2 }), "very muscular": add({ bust: 4, chest: 3 }) },
    arms: { slim: add({ arm: -1.6 }), toned: add({ arm: -0.5 }), muscular: add({ arm: 1.2 }), "very muscular": add({ arm: 2.4 }) },
    waist: { slim: add({ waist: -3 }), average: add({}), thick: add({ waist: 4, hh: 1.5 }) },
    stomach: { soft: add({ waist: 2, ub: 1 }), flat: add({}), toned: add({}), "six-pack": add({}) },
    thighs: { slim: add({ tt: -3, tm: -3, ak: -1, gap: 1.5 }), toned: add({}), muscular: add({ tt: 3, tm: 3, ak: 1, cf: 1, gap: -1.2 }), thick: add({ tt: 5, tm: 5, ak: 1.5, gap: -2 }) },
  },
};

function geometry(sex, picks) {
  const g = { ...BASE[sex] };
  const mods = MODS[sex];
  for (const p of PARTS[sex]) {
    const v = picks[p.k], m = v && mods[p.k]?.[v];
    if (!m) continue;
    if (typeof m === "function") m(g); else Object.assign(g, m);
  }
  g.gap = Math.max(0.5, g.gap);
  // keep neighbouring points in a natural relation so any combination of picks flows smoothly
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  g.bustSide = g.chest + Math.max(0, g.bust - g.chest) * 0.45;      // a bigger bust shows mostly in front, not as a side bulge
  g.ub = clamp(g.ub, g.waist + 1.5, g.bustSide - 1);
  g.hh = g.waist + (g.hip - g.waist) * 0.62;                         // waist -> hip is one continuous curve
  g.tt = clamp(g.tt, g.hip - 2.5, g.hip + 1);                         // thighs start where the hips end (no step)
  g.tm = Math.min(g.tm, g.tt - 2);
  g.ak = clamp(g.ak, g.kn + 1.5, g.tm - 4);
  g.cf = Math.max(g.cf, g.kn + 1);
  g.lc = Math.min(g.lc, g.cf - 3);
  return g;
}

// Catmull-Rom -> cubic Bezier through the points (closed or open)
function smooth(pts, closed = false) {
  const n = pts.length, P = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const f = (v) => v.toFixed(1);
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    d += ` C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return closed ? d + " Z" : d;
}
const mirror = (pts) => [...pts, ...pts.slice(1, -1).reverse().map(([x, y]) => [-x, y])];

function buildFigure(sex, picks) {
  const g = geometry(sex, picks);
  const ys = (y) => y; // height scales the whole figure evenly (drawFigure), proportions stay natural
  const S = (pts) => pts.map(([x, y]) => [x, ys(y)]);
  const man = sex === "man";
  // ---- body contour: neck, sloped shoulders, torso, outer leg, foot, inner leg up to the crotch
  const right = [[8, 56], [g.neck, 70], [g.neck + 2, 75], [g.sh, 81], [g.shE - 3, 87], [g.shE, 96], [g.chest, 113], [g.bustSide, 125], [g.ub, 141],
    [g.waist, 160], [g.hh, 181], [g.hip, 199], [g.tt, 217], [g.tm, 250], [g.ak, 287], [g.kn, 304], [g.cf, 329], [g.lc, 362], [g.an, 392],
    [g.an + 1.4, 402], [g.ft, 410], [g.ft + 1, 416.5], [g.ft * 0.55, 420.5], [4, 419.5], [4.4, 411], [5.4, 397], [g.ci, 343], [5.8, 306],
    [6.2, 288], [g.gap, 258], [0, 216]];
  // open stance: legs splay out a little towards the feet
  const stance = (x, y) => (y > 216 ? x + 7 * ((y - 216) / 204) ** 1.1 : x);
  const rightS = right.map(([x, y], i) => [i === right.length - 1 ? 0 : stance(x, y), y]);
  const body = [...rightS, ...rightS.slice(0, -1).reverse().map(([x, y]) => [-x, y])];
  // ---- arms: angled away from the body, palms forward, thumb out (like an anatomy chart)
  const a = g.arm;
  const c0 = [g.shE - 4, 93];
  const c1 = [Math.max(g.shE + 12, g.waist + a + 16), 158];
  const c2 = [Math.max(g.shE + 31, g.hip + a + 22), 210];
  const unit = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy); return [dx / l, dy / l]; };
  const d1 = unit(c0, c1), d2 = unit(c1, c2);
  const nrm = (d) => [d[1], -d[0]]; // points away from the body for the right arm
  const at = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const off = (p, n, w) => [p[0] + n[0] * w, p[1] + n[1] * w];
  const n1 = nrm(d1), n2 = nrm(d2);
  const ww = a * 0.52; // wrist half width
  const local = (u, v) => [c2[0] + d2[0] * u + n2[0] * v, c2[1] + d2[1] * u + n2[1] * v];
  const handPts = [[5, ww + 1.2], [11.5, ww + 5.2], [13.5, ww + 3.6], [11.5, ww + 1.1], [17.5, ww + 0.9], [26.5, ww * 0.62], [28.8, 0.4],
    [27.8, -ww * 0.6], [24.5, -ww - 0.5], [14, -ww - 1.1]].map(([u, v]) => local(u, v));
  const outer = [off(at(c0, c1, 0.08), n1, a * 1.08), off(at(c0, c1, 0.45), n1, a * 0.98), off(c1, n1, a * 0.7), off(at(c1, c2, 0.28), n2, a * 0.86), off(c2, n2, ww)];
  const inner = [off(c2, n2, -ww), off(at(c1, c2, 0.3), n2, -a * 0.78), off(c1, n2, -a * 0.66), off(at(c0, c1, 0.5), n1, -a * 0.9)];
  const armRaw = [...outer, ...handPts, ...inner, [g.chest - 5, 114]];
  const arm = (s) => smooth(S(armRaw).map(([x, y]) => [s * x, y]), true);
  const fingerGaps = [[ww * 0.3, 27.5], [-ww * 0.12, 28.4], [-ww * 0.52, 26.6]].map(([v, u]) => [local(u, v), local(u - 8, v * 0.9)]);
  // ---- head: egg shape, defined jaw + chin, ears
  const hx = g.hx, jw = g.jaw;
  const head = smooth(mirror([[0, 16], [hx * 0.7, 18.5], [hx, 29], [hx * 1.02, 40], [hx * 0.95, 50], [hx * jw * 1.04, 58.5], [hx * 0.36, 64.2], [0, 65.4]]), true);
  const q = (x1, y1, cx, cy, x2, y2) => `M${x1.toFixed(1)} ${ys(y1).toFixed(1)} Q${cx.toFixed(1)} ${ys(cy).toFixed(1)} ${x2.toFixed(1)} ${ys(y2).toFixed(1)}`;
  const seg = (p1, p2, s = 1) => `M${(s * p1[0]).toFixed(1)} ${ys(p1[1]).toFixed(1)} L${(s * p2[0]).toFixed(1)} ${ys(p2[1]).toFixed(1)}`;
  const sides = (f) => [1, -1].map(f).join(" ");
  const bs = g.bust - BASE.woman.bust;
  const lines = {
    ears: sides((s) => `M${(s * hx * 0.99).toFixed(1)} 35 C${(s * (hx + 4.2)).toFixed(1)} 32.5 ${(s * (hx + 4.4)).toFixed(1)} 45 ${(s * hx * 0.95).toFixed(1)} 48.5`),
  };
  const details = {
    neck: sides((s) => q(s * (g.neck - 1.5), 62, s * (g.neck - 2), 72, s * 2.6, 80.5)),
    collar: sides((s) => q(s * 2.6, 81.5, s * 11, 79, s * (g.sh + 4), 85)),
    bust: sides((s) => q(s * 2.5, 129, s * (g.bustSide * 0.5 + bs * 0.25), 137.5 + bs * 0.8, s * (g.bustSide - 2), 118.5 - bs * 0.2)),
    pecs: sides((s) => q(s * 1, 123, s * g.bust * 0.55, 129, s * (g.chest + 0.5), 110)),
    nips: sides((s) => `M${(s * g.bust * 0.56 - 1.1).toFixed(1)} ${ys(118).toFixed(1)} a1.1 1.1 0 1 0 2.2 0 a1.1 1.1 0 1 0 -2.2 0`),
    absLine: q(0, 134, 0, 152, 0, 168),
    absRows: [143, 155].map((y) => q(-6.5, y, 0, y + 2, 6.5, y)).join(" "),
    navel: `M-1 ${ys(171).toFixed(1)} a1 1.6 0 1 0 2 0 a1 1.6 0 1 0 -2 0`,
    soft: q(-10, 168, 0, 182, 10, 168),
    iliac: sides((s) => q(s * (g.hh - 5), 184, s * (g.hh - 9), 202, s * 6, 214)),
    knees: sides((s) => { const o = stance(0, 304); return `${q(s * (g.kn - 5 + o), 295, s * (g.kn - 8.5 + o), 304, s * (g.kn - 5.5 + o), 313)} ${q(s * (g.ak - 2 + o), 287, s * (g.kn - 0.5 + o), 297, s * (g.kn - 3 + o), 306)}`; }),
    toes: sides((s) => [0.8, 0.62, 0.45].map((t) => { const x = stance(g.ft * t + 4 * (1 - t), 420); return seg([x, 420.3], [x, 417.6], s); }).join(" ")),
    fingers: sides((s) => fingerGaps.map(([p1, p2]) => seg(p1, p2, s)).join(" ")),
  };
  const st = picks.stomach;
  const show = {
    neck: true, collar: true, bust: !man, nips: man,
    pecs: man && picks.chest !== "flat" && !(!picks.chest && ["slim", "lean", "heavy"].includes(picks.build)), navel: true, iliac: true, knees: true, toes: true, fingers: true,
    absLine: st === "toned" || st === "six-pack" || (man && ["athletic", "muscular"].includes(picks.build)),
    absRows: st === "six-pack" || (!man && st === "toned") || (man && picks.build === "muscular"),
    soft: st === "soft",
  };
  const bicep = off(at(c0, c1, 0.45), n1, a * 0.98);
  const A = !man
    ? { height: [0, 16], build: [-(g.shE - 1), 98], bust: [g.bustSide - 4, 127], waist: [-g.waist, 160], stomach: [4, 166], hips: [-g.hip, 199], glutes: [g.hip - 0.5, 207], thighs: [-stance(g.tm, 250), 250] }
    : { height: [0, 16], shoulders: [-(g.shE - 1), 95], build: [-(g.ub - 8), 142], chest: [g.bust - 9, 121], arms: bicep, waist: [-g.waist, 160], stomach: [4, 164], thighs: [-stance(g.tm, 250), 250] };
  const anchors = Object.fromEntries(Object.entries(A).map(([k, [x, y]]) => [k, [x, ys(y)]]));
  return { body: smooth(S(body), true), armR: arm(1), armL: arm(-1), head, lines, details, show, anchors, floor: 421, top: 16, k: g.k };
}

// ---------- styles
const CSS = String.raw`
.gxbb .modeseg{width:196px} .gxbb .sexseg{width:184px}
.gxbb .gx-head{gap:12px}
.gxbb .namebox{display:flex; flex-direction:column; align-items:flex-start; gap:5px}
.gxbb .namebox .nlab{padding-left:2px; font:600 9px/1 var(--gx-sans); letter-spacing:.16em; text-transform:uppercase; color:var(--gx-dim)}
.gxbb .namefield{position:relative; display:flex; align-items:center}
.gxbb .namefield .ico{position:absolute; left:11px; width:15px; height:15px; color:var(--gx-ecto); opacity:.85; pointer-events:none}
.gxbb .nameIn{width:230px; height:38px; padding:0 11px 0 34px; border-radius:9px; outline:none; color:var(--gx-ecto); font:600 15px/1 var(--gx-sans); letter-spacing:.01em;
  background:rgba(var(--gx-acc-rgb),.05); border:1px solid var(--gx-line-3); box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.06), 0 0 16px rgba(var(--gx-acc2-rgb),.12); transition:border-color .25s, box-shadow .3s}
.gxbb .nameIn::placeholder{color:var(--gx-dim); font-weight:500}
.gxbb .nameIn:focus{border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxbb .namebox.noname .nameIn{animation:gxbb-namepulse 2.4s ease-in-out infinite}
@keyframes gxbb-namepulse{0%,100%{box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.06), 0 0 10px rgba(var(--gx-acc2-rgb),.08)}50%{box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.22), 0 0 22px rgba(var(--gx-glow-rgb),.35)}}
@media (prefers-reduced-motion: reduce){.gxbb .namebox.noname .nameIn{animation:none}}
.gxbb .fname{font:500 10px/1.3 var(--gx-sans); color:var(--gx-faint); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:200px; align-self:flex-end; padding-bottom:12px}
.gxbb .gx-head .gx-seg button{display:flex; align-items:center; justify-content:center; gap:7px}
.gxbb .ico{display:inline-block; flex:none; width:13px; height:13px; opacity:.7; transition:opacity .25s}
.gxbb .gx-head .gx-seg button.on .ico{opacity:.9}
.gxbb .run{width:100%; height:40px; margin-top:12px; display:flex; align-items:center; justify-content:center; gap:9px; font-size:11px; letter-spacing:.14em;
  color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxbb .run .ico{width:12px; height:12px; opacity:1}
.gxbb .run .ico svg{fill:currentColor}
.gxbb .run:hover{background:var(--gx-hi); color:var(--gx-bg); box-shadow:0 0 14px rgba(var(--gx-acc-rgb),.55), 0 0 34px rgba(var(--gx-acc2-rgb),.22)}
.gxbb .run:disabled{opacity:.45; cursor:default; box-shadow:none}
.gxbb.busy .run .ico{animation:gxbb-blink 1s ease-in-out infinite}
@keyframes gxbb-blink{50%{opacity:.25}}
.gxbb .view{flex:1; display:none; grid-template-columns:214px 1fr 276px; gap:20px; padding:16px 18px 18px; min-height:0}
.gxbb .view.on{display:grid; animation:gxbb-in .35s var(--gx-ease)}
@keyframes gxbb-in{from{opacity:0; transform:translateY(4px)}to{opacity:1; transform:none}}
.gxbb .col{display:flex; flex-direction:column; min-height:0; min-width:0}
.gxbb .col .gap{height:14px; flex:none}
.gxbb .card{position:relative; display:flex; flex-direction:column; gap:8px; padding:8px; border-radius:12px; background:var(--gx-raise); border:1px solid var(--gx-line);
  transition:border-color .35s var(--gx-ease), box-shadow .45s var(--gx-ease)}
.gxbb .card.live{border-color:var(--gx-line-3); box-shadow:0 0 0 1px rgba(var(--gx-acc-rgb),.06), 0 0 22px rgba(var(--gx-acc2-rgb),.10)}
.gxbb .drop{position:relative; width:100%; border-radius:9px; overflow:hidden; cursor:pointer; background:var(--gx-deep);
  border:1px dashed var(--gx-line-2); display:flex; align-items:center; justify-content:center; transition:border-color .3s var(--gx-ease), box-shadow .35s}
.gxbb .drop.face{aspect-ratio:3/4} .gxbb .drop.edit{aspect-ratio:9/16} .gxbb .drop.ref{aspect-ratio:2/1}
.gxbb .drop:hover{border-color:var(--gx-line-3); box-shadow:inset 0 0 30px rgba(var(--gx-acc2-rgb),.06)}
.gxbb .drop.filled{border-style:solid; border-color:var(--gx-line)}
.gxbb .drop.over{border-color:var(--gx-ecto); animation:gxbb-pulse 1.1s ease-in-out infinite}
@keyframes gxbb-pulse{0%,100%{box-shadow:inset 0 0 18px rgba(var(--gx-glow-rgb),.10)}50%{box-shadow:inset 0 0 42px rgba(var(--gx-glow-rgb),.22),0 0 18px rgba(var(--gx-glow-rgb),.25)}}
.gxbb .empty{display:flex; flex-direction:column; align-items:center; gap:6px; pointer-events:none; text-align:center; padding:0 10px}
.gxbb .empty .txt{font:600 10px/1 var(--gx-sans); letter-spacing:.12em; text-transform:uppercase; color:var(--gx-faint)}
.gxbb .empty .sub{font:500 10px/1.35 var(--gx-sans); color:var(--gx-faint); opacity:.85}
.gxbb .drop img{position:absolute; inset:0; width:100%; height:100%; object-fit:cover; object-position:50% 30%; opacity:0; filter:blur(6px); transform:scale(1.04);
  transition:opacity .5s var(--gx-ease), filter .6s var(--gx-ease), transform .6s var(--gx-ease)}
.gxbb .drop.edit img, .gxbb .drop.ref img{object-fit:contain; object-position:50% 50%}
.gxbb .drop img.in{opacity:1; filter:none; transform:none}
.gxbb .tagl{position:absolute; top:7px; left:7px; z-index:2; padding:4px 7px; border-radius:6px; font:600 10px/1 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase;
  background:var(--gx-ecto); color:var(--gx-bg); box-shadow:var(--gx-glow)}
.gxbb .x{position:absolute; top:6px; right:6px; z-index:3; width:22px; height:22px; border-radius:7px; cursor:pointer; border:1px solid var(--gx-line-2);
  background:rgba(var(--gx-bg-rgb),.6); color:var(--gx-text); font:600 12px/1 var(--gx-sans); display:flex; align-items:center; justify-content:center;
  opacity:0; transform:scale(.85); transition:opacity .2s, transform .2s, border-color .2s}
.gxbb .card:hover .x.on{opacity:1; transform:none}
.gxbb .x:hover{border-color:var(--gx-ecto); box-shadow:var(--gx-glow-soft)}
.gxbb .up{width:100%; height:28px; padding:0 8px; font-size:10px; letter-spacing:.08em}
.gxbb .hint{margin-top:8px; font:600 9px/1.4 var(--gx-sans); letter-spacing:.08em; text-transform:uppercase; color:var(--gx-faint)}
.gxbb .outfit{width:100%; height:34px; background:rgba(var(--gx-w-rgb),.02); border:1px solid var(--gx-line); border-radius:9px; color:var(--gx-text);
  font:500 11.5px/1 var(--gx-sans); padding:0 11px; outline:none; transition:border-color .25s, box-shadow .3s}
.gxbb .outfit::placeholder{color:var(--gx-faint)}
.gxbb .outfit:focus{border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gxbb .desc{height:58px; margin-top:10px; flex:none}
/* body stage */
.gxbb .stage{position:relative; flex:1; min-height:0; border-radius:12px; border:1px solid var(--gx-line); overflow:hidden; background-color:rgba(var(--gx-w-rgb),.012);
  background-image:radial-gradient(rgba(var(--gx-acc-rgb),.12) 1px, transparent 1.2px); background-size:14px 14px; background-position:7px 7px}
.gxbb .stage svg{position:absolute; inset:0; width:100%; height:100%; overflow:visible}
/* the figure: a glowing ghost like the Content Generator's. Three layers of the same live shapes: a wide glow, a soft
   core (filled with a light that fades toward the feet) and the thin outline on top. Fill and stroke are inherited
   from each layer's group, so the paths themselves don't set them. */
.gxbb .fig path, .gxbb .glay path{transition:d .65s var(--gx-ease), opacity .4s var(--gx-ease)}
.gxbb .fig{fill:none; stroke-opacity:.8}
.gxbb .glay{stroke:none}
.gxbb .fig .skin{stroke-width:1; stroke-linejoin:round; stroke-linecap:round}
.gxbb .fig .line{fill:none; stroke-width:.8; stroke-linecap:round; opacity:.7}
.gxbb .fig .det{fill:none; stroke-width:.6; stroke-linecap:round; opacity:.35}
.gxbb .fig .det.neck, .gxbb .fig .det.knees, .gxbb .fig .det.fingers, .gxbb .fig .det.toes{opacity:.25}
.gxbb .fig .det.nips, .gxbb .fig .det.navel{stroke-width:.7; opacity:.4}
.gxbb .fig .det.off{opacity:0}
.gxbb .gglow{opacity:.55; animation:gxbb-breathe 5.5s ease-in-out infinite}
.gxbb .gcore{opacity:.6}
.gxbb .rings ellipse{fill:none; stroke:rgba(var(--gx-acc-rgb),.12); stroke-width:.8; stroke-dasharray:2 4; animation:gxbb-ring 40s linear infinite}
.gxbb .rings ellipse:nth-child(2){stroke-dasharray:1 6; animation-duration:60s; animation-direction:reverse}
.gxbb .rings ellipse:nth-child(3){stroke:rgba(var(--gx-acc-rgb),.07); stroke-dasharray:none}
.gxbb .stars circle{fill:var(--gx-ecto); opacity:.3; animation:gxbb-twinkle 4s ease-in-out infinite}
@keyframes gxbb-breathe{0%,100%{opacity:.42}50%{opacity:.7}}
@keyframes gxbb-ring{to{stroke-dashoffset:-120}}
@keyframes gxbb-twinkle{0%,100%{opacity:.12}50%{opacity:.55}}
@media (prefers-reduced-motion: reduce){.gxbb .gglow, .gxbb .rings ellipse, .gxbb .stars circle{animation:none}}
.gxbb .floor{stroke:var(--gx-line-2); stroke-width:1}
.gxbb .ruler{stroke:var(--gx-line-3); stroke-width:1; transition:d .65s var(--gx-ease)}
.gxbb .rtext{font:600 9px/1 var(--gx-sans); letter-spacing:.08em; fill:var(--gx-ecto-2)}
.gxbb .lead{fill:none; stroke:var(--gx-line-2); stroke-width:1; transition:d .65s var(--gx-ease), stroke .25s}
.gxbb .lead.set{stroke:rgba(var(--gx-acc-rgb),.5)}
.gxbb .lead.hot{stroke:var(--gx-ecto)}
.gxbb .dot{fill:var(--gx-bg); stroke:var(--gx-dim); stroke-width:1.2; transition:cx .65s var(--gx-ease), cy .65s var(--gx-ease), r .25s, stroke .25s, fill .25s}
.gxbb .dot.set{fill:var(--gx-ecto); stroke:var(--gx-ecto); filter:drop-shadow(0 0 4px rgba(var(--gx-glow-rgb),.8))}
.gxbb .dot.hot{r:4.5; stroke:var(--gx-ecto)}
.gxbb .plab{position:absolute; width:118px; height:38px; padding:0 11px; border-radius:10px; cursor:pointer; appearance:none; text-align:left;
  display:flex; flex-direction:column; justify-content:center; gap:4px; border:1px solid var(--gx-line); background:rgba(var(--gx-bg-rgb),.82); backdrop-filter:blur(3px);
  transition:top .5s var(--gx-ease), border-color .25s, box-shadow .3s, background .25s}
.gxbb .plab:hover, .gxbb .plab.open{border-color:var(--gx-line-3); box-shadow:var(--gx-glow-soft)}
.gxbb .plab .k{font:600 9px/1 var(--gx-sans); letter-spacing:.13em; text-transform:uppercase; color:var(--gx-dim)}
.gxbb .plab b{font:600 11.5px/1 var(--gx-sans); color:var(--gx-faint); white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.gxbb .plab.set{border-color:var(--gx-line-2); background:rgba(var(--gx-acc-rgb),.05)}
.gxbb .plab.set b{color:var(--gx-ecto); text-shadow:0 0 8px rgba(var(--gx-glow-rgb),.35)}
.gxbb .pop{position:absolute; z-index:5; width:150px; padding:6px; border-radius:11px; border:1px solid var(--gx-line-3); background:rgba(var(--gx-bg-rgb),.96);
  box-shadow:0 10px 30px rgba(0,0,0,.6), var(--gx-glow-soft); display:none; flex-direction:column; gap:2px}
.gxbb .pop.open{display:flex; animation:gx-materialize .28s var(--gx-ease)}
.gxbb .pop .ph{padding:5px 8px 6px; font:600 9px/1 var(--gx-sans); letter-spacing:.13em; text-transform:uppercase; color:var(--gx-faint)}
.gxbb .pop button{appearance:none; border:0; cursor:pointer; height:28px; padding:0 9px; border-radius:7px; text-align:left; display:flex; align-items:center; justify-content:space-between;
  background:transparent; color:var(--gx-text); font:600 11px/1 var(--gx-sans); transition:background .15s, color .15s}
.gxbb .pop button span{font:600 9px/1 var(--gx-sans); letter-spacing:.06em; color:var(--gx-faint)}
.gxbb .pop button:hover{background:rgba(var(--gx-acc-rgb),.07)}
.gxbb .pop button.on{background:var(--gx-ecto); color:var(--gx-bg); box-shadow:var(--gx-glow)}
.gxbb .pop button.on span{color:var(--gx-bg)}
.gxbb .pop button.auto{color:var(--gx-dim)}
.gxbb .pop button.auto.on{color:var(--gx-bg)}
/* edit */
.gxbb .ask{flex:1; min-height:0; font-size:12.5px; line-height:1.55; padding:13px 14px}
.gxbb .opt{font:600 8.5px/1 var(--gx-sans); letter-spacing:.14em; text-transform:uppercase; color:var(--gx-faint); padding:4px 7px; border-radius:6px; border:1px solid var(--gx-line)}
.gxbb .rcard:not(.live){border-style:dashed; background:transparent}
.gxbb .rcard{margin-bottom:14px}
.gxbb .rcard .tagl{display:none}
.gxbb .rcard .link{position:absolute; left:-10px; top:50%; z-index:4; width:30px; height:30px; transform:translate(-50%,-50%); border-radius:50%;
  display:flex; align-items:center; justify-content:center; color:var(--gx-faint); background:var(--gx-bg); border:1px solid var(--gx-line-2); transition:all .3s var(--gx-ease)}
.gxbb .rcard .link .ico{width:15px; height:15px}
.gxbb .rcard .link.on{color:var(--gx-bg); background:var(--gx-ecto); border-color:var(--gx-ecto); box-shadow:var(--gx-glow)}
.gxbb .askhint{margin-top:7px; font:500 11px/1.45 var(--gx-sans); color:var(--gx-faint); min-height:16px}
.gxbb .askhint b{color:var(--gx-dim); font-weight:600}

/* frame + output */
.gxbb .side{display:flex; flex-direction:column; gap:15px; min-height:0}
.gxbb .side .grow{flex:1; display:flex; flex-direction:column; min-height:0}
.gxbb .aspects{display:grid; grid-template-columns:1fr 1fr; gap:7px; margin-bottom:9px}
.gxbb .asp{appearance:none; cursor:pointer; height:50px; border-radius:10px; border:1px solid var(--gx-line); background:var(--gx-raise);
  display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; color:var(--gx-dim); font:600 10px/1 var(--gx-sans); letter-spacing:.06em;
  transition:border-color .25s var(--gx-ease), color .25s var(--gx-ease), box-shadow .35s var(--gx-ease), background .25s, transform .12s}
.gxbb .asp i{display:block; border:1.5px solid currentColor; border-radius:2px}
.gxbb .asp:hover{color:var(--gx-text); border-color:var(--gx-line-2)}
.gxbb .asp:active{transform:scale(.96)}
.gxbb .asp.on{color:var(--gx-ecto); border-color:var(--gx-line-3); background:rgba(var(--gx-acc-rgb),.06); box-shadow:var(--gx-glow-soft)}
.gxbb .preview{position:relative; flex:1; min-height:150px; border-radius:11px; border:1px solid var(--gx-line); overflow:hidden; background-color:rgba(var(--gx-w-rgb),.012);
  background-image:radial-gradient(rgba(var(--gx-acc-rgb),.16) 1px, transparent 1.2px); background-size:12px 12px; background-position:6px 6px}
.gxbb .preview .tag{position:absolute; font:600 9.5px/1 var(--gx-sans); letter-spacing:.1em; color:var(--gx-faint); text-transform:uppercase}
.gxbb .preview .tag.tl{top:9px; left:10px} .gxbb .preview .tag.br{bottom:9px; right:10px; color:var(--gx-ecto-2)}
.gxbb .frame{position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); border:1.5px solid var(--gx-ecto); border-radius:3px;
  background:linear-gradient(180deg,rgba(var(--gx-acc-rgb),.07),rgba(var(--gx-acc-rgb),.02)); box-shadow:var(--gx-glow), inset 0 0 24px rgba(var(--gx-glow-rgb),.08);
  transition:width .55s var(--gx-ease), height .55s var(--gx-ease)}
.gxbb .readout{display:flex; align-items:center; justify-content:space-between; margin-top:10px}
.gxbb .readout b{font:300 22px/1 var(--gx-sans); color:var(--gx-ecto); font-variant-numeric:tabular-nums; text-shadow:0 0 14px rgba(var(--gx-glow-rgb),.3); white-space:nowrap}
.gxbb .readout b em{font-style:normal; color:var(--gx-faint); font-size:15px; margin:0 6px}
.gxbb .readout span{font:600 9px/1 var(--gx-sans); letter-spacing:.1em; color:var(--gx-dim); text-transform:uppercase}
.gxbb .keeps{display:flex; flex-direction:column; gap:7px}
.gxbb .keeps span{display:flex; align-items:center; gap:9px; font:600 9.5px/1 var(--gx-sans); letter-spacing:.1em; text-transform:uppercase; color:var(--gx-dim)}
.gxbb .keeps span::before{content:""; width:5px; height:5px; border-radius:50%; background:var(--gx-ecto); box-shadow:var(--gx-glow)}
`;

function injectCss() {
  injectGhostTheme();
  if (document.getElementById("gxbb-css")) return;
  document.head.appendChild(h("style", { id: "gxbb-css" }, CSS));
}
function canvasSize(aspect, mp) {
  const [a, b] = aspect.split(":").map(Number);
  const area = Number(mp) * 1024 * 1024;
  const hh = Math.round(Math.sqrt(area * b / a) / 32) * 32;
  return [Math.round(hh * a / b / 32) * 32, hh];
}
function viewUrl(name) {
  const i = name.lastIndexOf("/");
  return api.apiURL(`/view?filename=${encodeURIComponent(i >= 0 ? name.slice(i + 1) : name)}&type=input&subfolder=${encodeURIComponent(i >= 0 ? name.slice(0, i) : "")}&rand=${Math.random()}`);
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
const parseJson = (v, fb) => { try { const x = JSON.parse(v); return x ?? fb; } catch { return fb; } };
const SVG = (tag, attrs = {}) => { const el = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
const setD = (el, d) => { el.setAttribute("d", d); el.style.d = `path("${d}")`; };

function setup(node) {
  injectCss();
  ghostNodeChrome(node);
  const W = (n) => node.widgets.find((x) => x.name === n);
  const setW = (n, v) => { const x = W(n); if (x) { x.value = v; x.callback?.(v); } };
  ["mode", "sex", "face_image", "body", "body_text", "edit_image", "changes", "edit_text", "aspect_ratio", "megapixels",
    "pose", "outfit", "extra", "generations", "edit_ref", "name"].forEach((n) => hideWidget(W(n)));
  const sex = () => (W("sex").value === "man" ? "man" : "woman");
  const picks = () => { const p = parseJson(W("body").value || "{}", {}); return p && typeof p === "object" && !Array.isArray(p) ? p : {}; };

  const { root, body } = ghostPanel();
  root.classList.add("gxbb");
  const mode = segmented([{ value: "create", label: [icon("create"), "Create"] }, { value: "edit", label: [icon("edit"), "Edit"] }], W("mode").value, (v) => { setW("mode", v); refresh(); });
  mode.el.classList.add("modeseg");
  const sexSeg = segmented([{ value: "woman", label: [icon("woman"), "Woman"] }, { value: "man", label: [icon("man"), "Man"] }], sex(), (v) => switchSex(v));
  sexSeg.el.classList.add("sexseg");
  const badge = h("span", { class: "gx-badge dim" }, ""); // status text, not shown in the header
  // character name: results are saved as "<name> Body Front.png"; filled in from the face / edit file's name
  const nameIn = h("input", { class: "nameIn", spellcheck: "false", placeholder: "Name your character", title: "Results are saved as “<name> Body Front.png”" });
  const nameBox = h("div", { class: "namebox" }, h("span", { class: "nlab" }, "Character name"), h("div", { class: "namefield" }, icon("user"), nameIn));
  const fname = h("span", { class: "fname" }, "");
  const cleanName = (v) => (v || "").replace(/[\\/:*?"<>|]+/g, "").trim().replace(/\s+/g, " ");
  const showName = () => {
    const n = cleanName(W("name")?.value);
    fname.textContent = n ? `Saved as “${n} Body Front.png”` : "Name it to save as “<name> Body Front.png”";
    nameBox.classList.toggle("noname", !n);
  };
  nameIn.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") nameIn.blur(); });
  nameIn.addEventListener("input", () => { setW("name", nameIn.value); showName(); });
  // a new face (Create) or image to edit brings its character's name along, when its file name has one
  const nameFrom = (file) => { const n = nameFromFile(file); if (n && W("name")) { setW("name", n); if (document.activeElement !== nameIn) nameIn.value = n; showName(); } };
  body.append(h("div", { class: "gx-head" }, ghostIcon(), nameBox, fname, h("span", { class: "gx-spacer" }), sexSeg.el, mode.el, h("span", { class: "gx-badge" }, "MiniMax H3")));

  function switchSex(v) {
    // keep only the picks / changes that exist for the new sex
    const parts = Object.fromEntries(PARTS[v].map((p) => [p.k, p.opts]));
    const kept = Object.fromEntries(Object.entries(picks()).filter(([k, val]) => parts[k]?.includes(val)));
    setW("sex", v); setW("body", JSON.stringify(kept));
    closePop(); refresh();
  }

  // ---------- image cards (face / image to edit)
  function imageCard(key, label, kind, emptySub) {
    const file = h("input", { type: "file", accept: "image/*", style: { display: "none" } });
    const img = h("img", { alt: "" });
    img.addEventListener("load", () => img.classList.add("in"));
    const txt = h("span", { class: "txt" }, "Drop photo");
    const empty = h("div", { class: "empty" }, txt, h("span", { class: "sub" }, emptySub));
    const drop = h("div", { class: `drop ${kind}`, title: "Click or drop an image" }, empty);
    const x = h("button", { type: "button", class: "x", title: "Remove" }, "×");
    const up = ghostButton("Upload", (e) => { e.stopPropagation(); file.click(); }, "up");
    const card = h("div", { class: "card" }, h("span", { class: "tagl" }, label), x, drop, file, up);
    const c = { key, card, drop, img, txt, empty, x, up, shown: null };
    c.set = (name) => {
      const w = W(key);
      if (name !== NONE && w.options?.values && !w.options.values.includes(name)) w.options.values.push(name);
      setW(key, name);
      if (key === "face_image" || key === "edit_image") nameFrom(name);
      refresh();
    };
    const handle = async (f) => {
      if (!f || !f.type.startsWith("image/")) return;
      txt.textContent = "Uploading…";
      try { c.set(await upload(f)); } catch (e) { txt.textContent = String(e.message || e); }
    };
    drop.addEventListener("click", () => file.click());
    file.addEventListener("change", () => { handle(file.files[0]); file.value = ""; });
    drop.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.remove("over"); handle(e.dataTransfer.files[0]); });
    x.addEventListener("click", (e) => { e.stopPropagation(); c.set(NONE); });
    return c;
  }
  function showCard(c) {
    const name = W(c.key).value || NONE, has = name !== NONE;
    if (c.shown !== name) {
      c.img.classList.remove("in"); c.img.remove();
      if (has) { c.img.src = viewUrl(name); c.drop.prepend(c.img); if (c.img.complete && c.img.naturalWidth) requestAnimationFrame(() => c.img.classList.add("in")); }
      c.empty.style.display = has ? "none" : ""; c.txt.textContent = "Drop photo";
      c.drop.classList.toggle("filled", has);
      c.up.textContent = has ? "Replace" : "Upload";
      c.shown = name;
    }
    c.x.classList.toggle("on", has);
    c.card.classList.toggle("live", has);
    return has;
  }

  // ================= CREATE: body stage
  const uid = `gxbb${Math.random().toString(36).slice(2, 9)}`;
  const svg = SVG("svg");
  // light that fades toward the feet (set to the figure's own top..floor in drawFigure, so it follows the height pick)
  svg.innerHTML = `<defs>
    <linearGradient id="${uid}-fill" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="400">
      <stop offset="0" style="stop-color:var(--gx-ecto)"/><stop offset=".45" style="stop-color:var(--gx-ecto); stop-opacity:.9"/>
      <stop offset=".8" style="stop-color:var(--gx-ecto); stop-opacity:.35"/><stop offset="1" style="stop-color:var(--gx-ecto); stop-opacity:.05"/></linearGradient>
    <filter id="${uid}-glow" x="-60%" y="-20%" width="220%" height="140%"><feGaussianBlur stdDeviation="12"/></filter>
    <filter id="${uid}-soft" x="-20%" y="-10%" width="140%" height="120%"><feGaussianBlur stdDeviation="2.8"/></filter>
  </defs>`;
  const rings = SVG("g", { class: "rings" }), stars = SVG("g", { class: "stars" });
  for (let i = 0; i < 3; i++) rings.append(SVG("ellipse"));
  const STAR = Array.from({ length: 24 }, (_, i) => [((i * 137.5) % 360) * Math.PI / 180, 0.55 + ((i * 53) % 100) / 220, 0.5 + (i % 3) * 0.35]);
  for (const [, , r] of STAR) { const c = SVG("circle", { r }); c.style.animationDelay = `${(STAR.length % 7) * 0.6}s`; stars.append(c); }
  [...stars.children].forEach((c, i) => { c.style.animationDelay = `${(i % 7) * 0.6}s`; });
  const floor = SVG("line", { class: "floor" });
  const ruler = SVG("path", { class: "ruler" });
  const rtext = SVG("text", { class: "rtext", "text-anchor": "middle" });
  const fig = SVG("g", { class: "fig", stroke: `url(#${uid}-fill)` });
  const armL = SVG("path", { class: "skin arm" }), armR = SVG("path", { class: "skin arm" });
  const bodyP = SVG("path", { class: "skin" });
  const det = Object.fromEntries(["neck", "collar", "bust", "pecs", "nips", "absLine", "absRows", "navel", "soft", "iliac", "knees", "toes", "fingers"]
    .map((k) => [k, SVG("path", { class: `det ${k}` })]));
  const head = SVG("path", { class: "skin" });
  const ears = SVG("path", { class: "line" });
  fig.append(armL, armR, bodyP, ears, head, ...Object.values(det));
  const leads = SVG("g"), dots = SVG("g");
  // the glow + soft core: their own copies of the body shapes (updated with the outline, so they morph with it)
  const layer = (cls, flt) => {
    const g = SVG("g", { class: `glay ${cls}`, fill: `url(#${uid}-fill)`, filter: `url(#${uid}-${flt})` });
    const parts = { armL: SVG("path"), armR: SVG("path"), body: SVG("path"), head: SVG("path") };
    g.append(...Object.values(parts));
    return { g, parts };
  };
  const glow = layer("gglow", "glow"), core = layer("gcore", "soft");
  svg.append(rings, stars, floor, ruler, rtext, glow.g, core.g, fig, leads, dots);
  const pop = h("div", { class: "pop" });
  const stage = h("div", { class: "stage" }, svg, pop);
  let labels = {}, openKey = null, labelSex = null;

  function buildLabels() {
    for (const l of Object.values(labels)) { l.el.remove(); l.lead.remove(); l.dot.remove(); }
    labels = {};
    for (const p of PARTS[sex()]) {
      const val = h("b", {}, "Auto");
      const el = h("button", { type: "button", class: "plab", title: `Pick ${p.label.toLowerCase()}` }, h("span", { class: "k" }, p.label), val);
      el.addEventListener("click", (e) => { e.stopPropagation(); openKey === p.k ? closePop() : openPop(p); });
      const lead = SVG("path", { class: "lead" }), dot = SVG("circle", { class: "dot", r: "3" });
      const hot = (on) => { lead.classList.toggle("hot", on); dot.classList.toggle("hot", on); };
      el.addEventListener("mouseenter", () => hot(true)); el.addEventListener("mouseleave", () => hot(false));
      stage.append(el); leads.append(lead); dots.append(dot);
      labels[p.k] = { p, el, val, lead, dot };
    }
    labelSex = sex();
  }
  function openPop(p) {
    closePop();
    openKey = p.k;
    const l = labels[p.k]; l.el.classList.add("open");
    const cur = picks()[p.k];
    const choose = (v) => {
      const next = { ...picks() };
      if (v) next[p.k] = v; else delete next[p.k];
      setW("body", JSON.stringify(next)); closePop(); refresh();
    };
    const auto = h("button", { type: "button", class: `auto${cur ? "" : " on"}` }, "Auto", h("span", {}, "not set"));
    auto.addEventListener("click", (e) => { e.stopPropagation(); choose(null); });
    pop.replaceChildren(h("div", { class: "ph" }, p.label), auto, ...p.opts.map((o) => {
      const b = h("button", { type: "button", class: o === cur ? "on" : "" }, cap(o), p.cm ? h("span", {}, p.cm[o]) : null);
      b.addEventListener("click", (e) => { e.stopPropagation(); choose(o); });
      return b;
    }));
    const sw = stage.clientWidth, top = parseFloat(l.el.style.top) || 0;
    pop.style.left = `${p.side === "L" ? 118 + 10 : sw - 118 - 10 - 150}px`;
    pop.classList.add("open");
    armPop();
    pop.style.top = `${Math.max(6, Math.min(top - 4, stage.clientHeight - pop.offsetHeight - 6))}px`;
  }
  function closePop() {
    openKey = null; pop.classList.remove("open");
    Object.values(labels).forEach((l) => l.el.classList.remove("open"));
  }
  // an open picker closes on a click anywhere outside it (panel, canvas, other nodes) or on Escape
  const armPop = dismissable(() => pop.classList.contains("open"), () => [pop, ...Object.values(labels).map((l) => l.el)], () => closePop());

  function drawFigure() {
    const sw = stage.clientWidth || 494, sh = stage.clientHeight || 470;
    svg.setAttribute("viewBox", `0 0 ${sw} ${sh}`);
    if (labelSex !== sex()) buildLabels();
    const pk = picks(), F = buildFigure(sex(), pk);
    const ground = sh - 16, cx = sw / 2;
    const S = ((sh - 34) / (421 * 1.08)) * F.k; // tallest pick fills the stage; shorter picks are evenly smaller
    const ty = ground - F.floor * S;
    const tf = `translate(${cx.toFixed(1)} ${ty.toFixed(1)}) scale(${S.toFixed(4)})`;
    fig.setAttribute("transform", tf);
    for (const L of [glow, core]) {
      L.g.setAttribute("transform", tf);
      setD(L.parts.body, F.body); setD(L.parts.armL, F.armL); setD(L.parts.armR, F.armR); setD(L.parts.head, F.head);
    }
    setD(bodyP, F.body); setD(armR, F.armR); setD(armL, F.armL);
    setD(head, F.head); setD(ears, F.lines.ears);
    const grad = svg.querySelector(`#${uid}-fill`);
    grad.setAttribute("y1", F.top); grad.setAttribute("y2", F.floor);
    for (const [k, el] of Object.entries(det)) { setD(el, F.details[k]); el.classList.toggle("off", !F.show[k]); }
    // rings + stars around the upper body (behind everything)
    const fy = ty + (F.top + (F.floor - F.top) * 0.4) * S, fh = (F.floor - F.top) * S;
    [[0.27, 0.3], [0.34, 0.38], [0.41, 0.46]].forEach(([a, b], i) => {
      const e = rings.children[i];
      e.setAttribute("cx", cx); e.setAttribute("cy", fy.toFixed(1)); e.setAttribute("rx", (fh * a).toFixed(1)); e.setAttribute("ry", (fh * b).toFixed(1));
    });
    STAR.forEach(([ang, rr], i) => {
      const c = stars.children[i];
      c.setAttribute("cx", (cx + Math.cos(ang) * fh * 0.42 * rr).toFixed(1)); c.setAttribute("cy", (fy + Math.sin(ang) * fh * 0.5 * rr).toFixed(1));
    });
    floor.setAttribute("x1", cx - 92); floor.setAttribute("x2", cx + 92); floor.setAttribute("y1", ground); floor.setAttribute("y2", ground);
    const topY = ty + F.top * S, rx = cx - 88 * ((sh - 34) / (421 * 1.08));
    setD(ruler, `M${rx - 5} ${topY.toFixed(1)} L${rx + 5} ${topY.toFixed(1)} M${rx} ${topY.toFixed(1)} L${rx} ${ground} M${rx - 5} ${ground} L${rx + 5} ${ground}`);
    const hp = PARTS[sex()][0], hv = pk.height;
    rtext.textContent = hv ? hp.cm[hv] : "";
    rtext.setAttribute("x", rx); rtext.setAttribute("y", (topY - 8).toFixed(1));
    // labels: stack each side by anchor height
    const pos = (k) => { const [x, y] = F.anchors[k]; return [cx + x * S, ty + y * S]; };
    for (const side of ["L", "R"]) {
      const list = PARTS[sex()].filter((p) => p.side === side).map((p) => ({ p, a: pos(p.k) })).sort((a, b) => a.a[1] - b.a[1]);
      let prev = -Infinity;
      const ys = list.map(({ a }) => { const y = Math.max(a[1] - 19, prev + 46, 8); prev = y; return y; });
      const over = (ys.length ? ys[ys.length - 1] + 38 : 0) - (sh - 8);
      list.forEach(({ p, a }, i) => {
        const y = over > 0 ? ys[i] - over * ((i + 1) / ys.length) : ys[i];
        const l = labels[p.k];
        const x = side === "L" ? 0 : sw - 118;
        l.el.style.left = `${x + (side === "L" ? 10 : -10)}px`; l.el.style.top = `${y.toFixed(1)}px`;
        const ex = side === "L" ? 128 : sw - 128, ey = y + 19;
        const v = pk[p.k];
        setD(l.lead, `M${ex.toFixed(1)} ${ey.toFixed(1)} L${(ex + (side === "L" ? 14 : -14)).toFixed(1)} ${ey.toFixed(1)} L${a[0].toFixed(1)} ${a[1].toFixed(1)}`);
        l.dot.style.cx = `${a[0].toFixed(1)}px`; l.dot.style.cy = `${a[1].toFixed(1)}px`;
        l.val.textContent = v ? cap(v) : "Auto"; // height cm is shown on the ruler
        for (const el of [l.el, l.lead, l.dot]) el.classList.toggle("set", !!v);
      });
    }
  }
  new ResizeObserver(() => drawFigure()).observe(stage);

  const face = imageCard("face_image", "Face", "face", "Your character's headshot");
  const resetBody = ghostButton("Reset", () => { setW("body", "{}"); setW("body_text", ""); closePop(); refresh(); }, "small");
  const desc = h("textarea", { class: "gx-field desc", placeholder: "Anything else about the body, e.g. long legs, broad back, light tan, freckles on the shoulders…" });
  desc.addEventListener("input", () => setW("body_text", desc.value));
  const outfit = h("input", { class: "outfit" });
  outfit.addEventListener("input", () => setW("outfit", outfit.value));
  const notes = h("input", { class: "outfit", placeholder: "e.g. small tattoo on the left ankle" });
  notes.addEventListener("input", () => setW("extra", notes.value));

  const aspBtns = ASPECTS.map((a) => {
    const [x, y] = a.split(":").map(Number), sc = 16 / Math.max(x, y);
    return [a, h("button", { type: "button", class: "asp", onclick: () => { setW("aspect_ratio", a); refresh(); } },
      h("i", { style: { width: `${Math.round(x * sc)}px`, height: `${Math.round(y * sc)}px` } }), a)];
  });
  const frame = h("div", { class: "frame" });
  const ratioTag = h("span", { class: "tag br" }, "9:16");
  const preview = h("div", { class: "preview" }, h("span", { class: "tag tl" }, "Output"), frame, ratioTag);
  const sizeOut = h("b", {}, "—"), mpOut = h("span", {}, "");
  const gensC = segmented(GENS.map((g) => ({ value: g, label: g })), W("generations").value, (v) => { setW("generations", v); refresh(); });
  const gensHintC = h("div", { class: "hint" }, "");
  const runButton = () => {
    const b = h("button", { type: "button", class: "gx-btn run", title: "Run the workflow" }, icon("run"), h("span", {}, "Run"));
    b.addEventListener("click", () => { if (!b.disabled) app.queuePrompt(0, 1); });
    return b;
  };
  const runC = runButton();

  const createView = h("div", { class: "view" },
    h("div", { class: "col" }, sectionHead("01", "Character"), face.card, h("div", { class: "gap" }),
      sectionHead("02", "Outfit"), outfit, h("div", { class: "gap" }), sectionHead("03", "Notes"), notes),
    h("div", { class: "col" }, sectionHead("04", "Body", resetBody), stage, desc),
    h("div", { class: "side" },
      h("div", { class: "grow" }, sectionHead("05", "Frame"), h("div", { class: "aspects" }, aspBtns.map(([, b]) => b)), preview,
        h("div", { class: "readout" }, sizeOut, mpOut)),
      h("div", {}, sectionHead("06", "Generations"), gensC.el, gensHintC, runC)));

  // ================= EDIT: one free-text field
  const edit = imageCard("edit_image", "Edit", "edit", "Or press Edit this on a Gallery take");
  // optional reference photo: what to take (a tattoo, birthmark, outfit, hairstyle ...)
  const ref = imageCard("edit_ref", "Reference", "ref", "A photo of exactly what you want: a tattoo, birthmark, outfit, hairstyle… Only that comes over.");
  ref.card.classList.add("rcard");
  const rLink = h("span", { class: "link", title: "Takes what you name from the reference" }, icon("take"));
  ref.card.prepend(rLink);
  const clearAsk = ghostButton("Clear", () => { setW("edit_text", ""); refresh(); ask.focus(); }, "small");
  const ASK_PLAIN = "Describe what to change, in your own words…\ne.g. make the hips wider · add a small tattoo on her left wrist · change the underwear to white";
  const ASK_REF = "Say what to take from the reference and where it goes…\ne.g. add the tattoo from the reference to her left forearm · dress her in the outfit from the reference";
  const ask = h("textarea", { class: "gx-field ask", placeholder: ASK_PLAIN });
  const askHint = h("div", { class: "askhint" });
  const hasRef = () => (W("edit_ref")?.value || NONE) !== NONE;
  function showAskHint() {
    const said = !!(W("edit_text").value || "").trim();
    askHint.innerHTML = !hasRef() ? ""
      : said ? "Only what you name comes from the reference. <b>The person stays the same.</b>"
      : "Name what to take and where it goes, or leave it empty to add <b>what the reference shows</b> in the matching place.";
  }
  ask.addEventListener("input", () => { setW("edit_text", ask.value); refreshBadge(); showAskHint(); });
  const editSize = h("b", {}, "—"), editMp = h("span", {}, "");
  const gensE = segmented(GENS.map((g) => ({ value: g, label: g })), W("generations").value, (v) => { setW("generations", v); refresh(); });
  const gensHintE = h("div", { class: "hint" }, "");
  const runE = runButton();

  const editView = h("div", { class: "view" },
    h("div", { class: "col" }, sectionHead("01", "Image to edit"), edit.card),
    h("div", { class: "col" }, sectionHead("02", "Reference", h("span", { class: "opt" }, "optional")), ref.card,
      sectionHead("03", "What to change", clearAsk), ask, askHint),
    h("div", { class: "side" },
      h("div", {}, sectionHead("04", "Output"), h("div", { class: "readout", style: { marginTop: "0" } }, editSize, editMp),
        h("div", { class: "hint" }, "Same size as the image you edit")),
      h("div", { class: "grow" }, sectionHead("05", "Kept unless you say so"),
        h("div", { class: "keeps" }, ["Face + identity", "Hair + skin tone", "Pose + framing", "Clothing", "Background + light"].map((t) => h("span", {}, t)))),
      h("div", {}, sectionHead("06", "Generations"), gensE.el, gensHintE, runE)));

  body.append(createView, editView);
  setW("changes", "[]"); // legacy preset field, no longer used
  setW("pose", "front"); // poses come later in their own workflow

  function layoutFrame() {
    const [x, y] = W("aspect_ratio").value.split(":").map(Number);
    const pw = (preview.clientWidth || 250) - 60, ph = (preview.clientHeight || 160) - 40;
    const k = Math.min(pw / x, ph / y);
    frame.style.width = `${Math.round(x * k)}px`; frame.style.height = `${Math.round(y * k)}px`;
  }
  new ResizeObserver(() => layoutFrame()).observe(preview);

  function refreshBadge() {
    const who = cap(sex());
    if (W("mode").value === "edit") {
      const n = (W("edit_text").value || "").trim().length > 0 || hasRef();
      const has = (W("edit_image").value || NONE) !== NONE;
      badge.textContent = !has ? "No image" : n ? `${who} · edit ready` : "Describe the change";
      badge.classList.toggle("dim", !has || !n);
    } else {
      const has = (W("face_image").value || NONE) !== NONE;
      const n = Object.keys(picks()).length;
      badge.textContent = !has ? "No face" : `${who} · ${n ? `${n} ${n === 1 ? "pick" : "picks"}` : "free body"}`;
      badge.classList.toggle("dim", !has);
    }
  }

  function refresh() {
    const m = W("mode").value;
    mode.set(m); sexSeg.set(sex());
    if (document.activeElement !== nameIn) nameIn.value = W("name")?.value || "";
    showName();
    createView.classList.toggle("on", m !== "edit");
    editView.classList.toggle("on", m === "edit");
    showCard(face); showCard(edit);
    const rHas = showCard(ref);
    rLink.classList.toggle("on", rHas && (W("edit_image").value || NONE) !== NONE);
    ask.placeholder = rHas ? ASK_REF : ASK_PLAIN;
    showAskHint();
    // create
    drawFigure();
    if (document.activeElement !== desc) desc.value = W("body_text").value || "";
    outfit.placeholder = OUTFIT[sex()];
    if (document.activeElement !== outfit) outfit.value = W("outfit").value || "";
    if (document.activeElement !== notes) notes.value = W("extra").value || "";
    const ar = W("aspect_ratio").value;
    aspBtns.forEach(([a, b]) => b.classList.toggle("on", a === ar));
    layoutFrame();
    ratioTag.textContent = ar;
    const [cw, chh] = canvasSize(ar, W("megapixels").value);
    sizeOut.innerHTML = `${cw}<em>×</em>${chh}`;
    mpOut.textContent = `${(cw * chh / 1e6).toFixed(1)} MP`;
    // edit
    if (document.activeElement !== ask) ask.value = W("edit_text").value || "";
    const ei = edit.img;
    if ((W("edit_image").value || NONE) !== NONE && ei.naturalWidth) {
      // Keep Detail hands the edit back at the original's resolution
      const ew = ei.naturalWidth, eh = ei.naturalHeight;
      editSize.innerHTML = `${ew}<em>×</em>${eh}`;
      editMp.textContent = `${(ew * eh / 1e6).toFixed(1)} MP`;
    } else { editSize.textContent = "—"; editMp.textContent = ""; }
    // shared
    const g = W("generations").value;
    gensC.set(g); gensE.set(g);
    const gh = g === "1" ? "One render" : `${g} different renders`;
    gensHintC.textContent = gh; gensHintE.textContent = gh;
    refreshBadge();
  }
  edit.img.addEventListener("load", () => refresh());

  // the Gallery's Compare reads the "before" image of an edit from here (null in Create mode)
  node._gxEditSource = () => {
    const name = W("edit_image").value || NONE;
    if (W("mode").value !== "edit" || name === NONE) return null;
    const i = name.lastIndexOf("/");
    return { filename: i >= 0 ? name.slice(i + 1) : name, subfolder: i >= 0 ? name.slice(0, i) : "", type: "input" };
  };

  // the Gallery's "Edit this" lands here
  node._gxAcceptEdit = async (img) => {
    const url = api.apiURL(`/view?filename=${encodeURIComponent(img.filename)}&type=${img.type || "output"}&subfolder=${encodeURIComponent(img.subfolder || "")}`);
    const blob = await (await fetch(url)).blob();
    const name = await upload(new File([blob], `ghostai_edit_${img.filename}`, { type: blob.type || "image/png" }), true);
    edit.shown = null;
    setW("mode", "edit");
    edit.set(name);
  };

  node.addDOMWidget("ghostai_panel", "ghostai_panel", root, { serialize: false, getMinHeight: () => PANEL_H, getMaxHeight: () => PANEL_H });
  // Run: queue the workflow; the Gallery's progress events toggle the busy state on every GhostAI panel
  node._gxBusy = (on) => {
    root.classList.toggle("busy", on);
    for (const b of [runC, runE]) { b.disabled = on; b.lastChild.textContent = on ? "Generating…" : "Run"; }
  };
  node._gxRefresh = refresh;
  refresh();
  node.setSize([Math.max(PANEL_W, node.size[0]), node.computeSize()[1]]);
}

app.registerExtension({
  name: "GhostAI.BodyBuilder",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== "GhostAIBodyBuilder") return;
    const created = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () { const r = created?.apply(this, arguments); setup(this); return r; };
    const configured = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function () {
      const r = configured?.apply(this, arguments);
      setTimeout(() => { this.setSize([Math.max(PANEL_W, this.size[0]), this.computeSize()[1]]); this._gxRefresh?.(); }, 0);
      return r;
    };
  },
});
