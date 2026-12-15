"""GhostAI Realism Upscaler: doubles a finished photo and pushes its realism (skin, eyes, hair, the photo's feel).

Inspired by the user's "2. Image Upscaler" (Krea 2 + Realistic Snapshot LoRA, face / eyes detailers, RealESRGAN x2,
film grain), rebuilt as one node with its own passes:
  1. Overall: RealESRGAN x2 (half and half with a plain resize), then Krea 2 redraws the whole photo tile by tile at
     the new size (hair strands, fabric, skin on the body), only where the photo is in focus (focus_map).
  2. Skin: the face is cut out (enlarged when small) and redrawn on its own for fine, natural skin texture.
  3. Eyes: both eyes are cut out, enlarged and redrawn: iris detail, natural catchlights, single lashes.
  4. Hands (2026-12-14): every hand the pose model finds (wrist, thumb, index and pinky points) is cut out, enlarged
     and redrawn: real skin, knuckles, nails and crisp finger edges. Like every pass it only adds detail: the hand's
     shape and pose stay the photo's.
  5. Photo finish: a fine, even camera grain so the doubled photo doesn't look too clean.
Every pass is "detail only": the large shapes and colours (the face's shape, the eye colour, birthmarks, the light)
always come from the photo itself (low-pass from the photo, high-pass from the redraw), so the character stays who they
are while the texture becomes real. The old GhostAI Upscale (2026-12-05) did the same with a 0.10-0.16 redraw and only
2-3 px of texture: too subtle to be worth it. This one redraws harder, works on the face and eyes at close-up size and
lets mid-sized detail through.
"""

import math
import os
import time

import cv2
import numpy as np
import torch
from PIL import Image

import comfy.model_management
import comfy.utils
import nodes

KREA = {"unet": "Krea2/museByStableYogi_v35Int8Extended.safetensors", "lora": "RealisticSnapshotKrea2V2.safetensors",
        "clip": "qwen3vl_4b_fp8_scaled.safetensors", "vae": "qwen_image_vae.safetensors", "esrgan": "RealESRGAN_x2.pth"}
STEPS = 8
LEVELS = ["off", "subtle", "natural", "strong"]
# per pass and level: (redraw strength = denoise, detail lock = how fine the detail taken from the redraw must be,
# as a share of the pass's own size: smaller keeps more of the photo, larger lets more of the redraw through)
PASSES = {
    "overall": {"subtle": (0.12, 0.0012), "natural": (0.17, 0.0016), "strong": (0.22, 0.0022)},
    "skin":    {"subtle": (0.14, 0.0030), "natural": (0.20, 0.0040), "strong": (0.26, 0.0055)},
    "eyes":    {"subtle": (0.18, 0.0045), "natural": (0.24, 0.0060), "strong": (0.30, 0.0080)},
    "hands":   {"subtle": (0.20, 0.0050), "natural": (0.28, 0.0075), "strong": (0.36, 0.0105)},
}
# focus map: below lo (share of the photo's sharpest edges) the overall pass adds only `floor` of its detail, above hi all
# of it. Out-of-focus pillows got cracked, flaky textures and white drops without it (test E/F, 2026-12-08).
FOCUS = (0.12, 0.40, 0.12)
# The redraw starts from half ESRGAN, half plain resize: pure ESRGAN turns soft areas into flat painted patches whose
# hard edges Krea 2 redraws as flakes and drops (test F, 2026-12-08).
ESRGAN_MIX = 0.5
# 0.010+ laid a noisy veil over the new skin texture (test C, 2026-12-08): a camera grain should only just be there
GRAIN = {"off": 0.0, "subtle": 0.004, "natural": 0.007, "strong": 0.011}
# Calm wording: "pores", "imperfections", "unevenness", "fine lines" made Krea 2 paint dotted pore grids, bumps,
# blistered birthmarks and wrinkles (test A, 2026-12-08); describe a real, young, unretouched photo instead.
PROMPTS = {
    "overall": ("a real, unretouched photo taken with a phone camera, natural true-to-life texture everywhere: natural "
                "matte skin, individual strands of hair, real fabric, natural light"),
    "skin": ("close-up of a young person's face in a real, unretouched photo: natural soft skin with a fine, subtle "
             "skin texture, dry matte skin, eyebrows with individual hairs, no makeup smoothing, no beauty "
             "filter, no airbrushing"),
    "eyes": ("close-up of a young person's eyes in a real photo: clear detailed iris, natural soft catchlights, fine "
             "individual eyelashes, smooth young skin around the eyes, sharp focus"),
    "hands": ("close-up of a young person's hand in a real, unretouched photo: natural hand with five fingers, natural "
              "knuckles and fingernails, real soft skin with a fine natural texture, crisp finger edges, sharp focus"),
}
# MediaPipe face mesh contours
FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176,
             149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
EYE_L = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]
EYE_R = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398]
BROW_L = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46]
BROW_R = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276]
MAX_LONG = 6144
SKIN_MAX = 1100   # the face crop (in the doubled photo) must be at most this big for the skin close-up to run   # the output's long side never goes past this
_CACHE = {}


# ---------- models
def _models():
    if "krea" not in _CACHE:
        unet = nodes.UNETLoader().load_unet(KREA["unet"], "default")[0]
        model = nodes.LoraLoaderModelOnly().load_lora_model_only(unet, KREA["lora"], 1.0)[0]
        clip = nodes.CLIPLoader().load_clip(KREA["clip"], "krea2", "default")[0]
        vae = nodes.VAELoader().load_vae(KREA["vae"])[0]
        conds = {k: nodes.CLIPTextEncode().encode(clip, p)[0] for k, p in PROMPTS.items()}
        _CACHE["krea"] = (model, vae, conds)
    return _CACHE["krea"]


def _esrgan(t):
    if "esrgan" not in _CACHE:
        from comfy_extras.nodes_upscale_model import UpscaleModelLoader
        r = UpscaleModelLoader.execute(KREA["esrgan"]) if hasattr(UpscaleModelLoader, "execute") else UpscaleModelLoader().load_model(KREA["esrgan"])
        _CACHE["esrgan"] = r[0] if isinstance(r, tuple) else r.result[0]
    from comfy_extras.nodes_upscale_model import ImageUpscaleWithModel
    r = ImageUpscaleWithModel.execute(_CACHE["esrgan"], t) if hasattr(ImageUpscaleWithModel, "execute") else ImageUpscaleWithModel().upscale(_CACHE["esrgan"], t)
    return (r[0] if isinstance(r, tuple) else r.result[0]).clamp(0, 1)


def _t(a):   # HxWx3 float32 0..1 -> 1xHxWx3 tensor
    return torch.from_numpy(np.ascontiguousarray(a, np.float32))[None,]


def _a(t):
    return t[0].cpu().numpy().astype(np.float32)


def _redraw(a, key, denoise, seed):
    """Krea 2 + Realistic Snapshot redraws one image (HxW multiples of 16) at the given strength."""
    model, vae, conds = _models()
    comfy.model_management.throw_exception_if_processing_interrupted()
    latent = {"samples": vae.encode(_t(a))}
    s = nodes.common_ksampler(model, seed, STEPS, 1.0, "euler", "simple", conds[key], conds[key], latent,
                              denoise=denoise)[0]
    out = vae.decode(s["samples"])
    if out.ndim == 5:
        out = out[:, 0]
    out = _a(out.clamp(0, 1))
    if out.shape[:2] != a.shape[:2]:
        out = cv2.resize(out, (a.shape[1], a.shape[0]), interpolation=cv2.INTER_LANCZOS4)
    return out


def _blur(a, sigma):
    return cv2.GaussianBlur(a, (0, 0), sigmaX=max(0.3, sigma), sigmaY=max(0.3, sigma))


def detail_only(ref, redrawn, sigma):
    """Shapes and colours (everything coarser than sigma px) from `ref`, the finer detail from `redrawn`."""
    return np.clip(_blur(ref, sigma) + (redrawn - _blur(redrawn, sigma)), 0, 1)


def focus_map(src, size):
    """0..1 per pixel: how sharp (in focus) the photo is there. Blurred backgrounds (bokeh) come out low, so the
    overall pass leaves them soft like a real camera would, instead of painting texture, flakes or drops into them."""
    g = cv2.cvtColor(src, cv2.COLOR_RGB2GRAY)
    k = min(1.0, 1536.0 / max(g.shape))
    if k < 1:
        g = cv2.resize(g, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    gm = np.hypot(cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3), cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3))
    r = max(3, int(0.012 * max(g.shape)))
    gm = _blur(cv2.dilate(gm, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))), r)
    t = (gm / max(1e-4, float(np.percentile(gm, 95))) - FOCUS[0]) / (FOCUS[1] - FOCUS[0])
    t = np.clip(t, 0, 1)
    w = FOCUS[2] + (1 - FOCUS[2]) * t * t * (3 - 2 * t)
    return cv2.resize(w, size, interpolation=cv2.INTER_LINEAR)[..., None]


def _r16(v):
    return max(16, int(round(v / 16.0)) * 16)


def _span(n, tile, overlap):
    """Tile starts and size along one side: about `tile` px, overlapping, size a multiple of 16, covering n."""
    if n <= tile:
        s = n // 16 * 16
        return [0] if s == n else [0, n - s], s
    k = math.ceil((n - overlap) / (tile - overlap))
    size = min(n // 16 * 16, _r16((n + (k - 1) * overlap) / k + 8))
    return [round(i * (n - size) / (k - 1)) for i in range(k)], size


def tiled_redraw(a, key, denoise, seed, tile=1280, overlap=192, pbar=None):
    H, W = a.shape[:2]
    xs, tw = _span(W, tile, overlap)
    ys, th = _span(H, tile, overlap)
    acc = np.zeros_like(a)
    wsum = np.zeros((H, W, 1), np.float32)
    ramp = lambda n: np.clip(np.minimum(np.arange(n) + 1, n - np.arange(n)) / (overlap / 2), 0, 1).astype(np.float32)
    wt = (ramp(th)[:, None] * ramp(tw)[None, :])[..., None] + 1e-4
    i = 0
    for y in ys:
        for x in xs:
            acc[y:y + th, x:x + tw] += _redraw(a[y:y + th, x:x + tw], key, denoise, seed + i) * wt
            wsum[y:y + th, x:x + tw] += wt
            i += 1
            if pbar:
                pbar()
    return acc / np.maximum(wsum, 1e-6)


def _tiles(n, tile=1280, overlap=192):
    return len(_span(n, tile, overlap)[0])


# ---------- faces and eyes
def _faces(rgb):
    try:
        from .ghostai_content import _faces as f
        return f(Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)))
    except Exception as e:
        print(f"[GhostAI] realism: face detection failed ({e})")
        return []


def _landmarks(rgb):
    try:
        from .ghostai_hairlock import landmarks
        return landmarks((np.clip(rgb, 0, 1) * 255).astype(np.uint8))
    except Exception as e:
        print(f"[GhostAI] realism: landmarks failed ({e})")
        return None


def _poly(pts, shape):
    m = np.zeros(shape[:2], np.uint8)
    cv2.fillPoly(m, [np.round(pts).astype(np.int32)], 255)
    return m.astype(np.float32) / 255.0


def _feather(m, px):
    return np.clip(_blur(m, px), 0, 1)


def _crop_box(cx, cy, w, h, W, H):
    """A box of about w x h around (cx, cy), inside the image."""
    w, h = min(w, W), min(h, H)
    x1 = int(round(min(max(cx - w / 2, 0), W - w)))
    y1 = int(round(min(max(cy - h / 2, 0), H - h)))
    return x1, y1, int(round(w)), int(round(h))


def _work_size(w, h, lo, hi):
    """Size the close-up pass works at: the crop's own size, raised to `lo` / capped at `hi` on its long side."""
    k = min(max(lo / max(w, h), 1.0), hi / max(w, h))
    return _r16(w * k), _r16(h * k)


def close_up(img, box, key, denoise, lock, seed, lo, hi):
    """Cuts box out of img, enlarges it, redraws it, and returns it back at the crop's size (detail only)."""
    x, y, w, h = box
    crop = img[y:y + h, x:x + w]
    ww, wh = _work_size(w, h, lo, hi)
    big = cv2.resize(crop, (ww, wh), interpolation=cv2.INTER_LANCZOS4 if ww > w else cv2.INTER_AREA)
    red = detail_only(big, _redraw(big, key, denoise, seed), lock * max(ww, wh))
    return cv2.resize(red, (w, h), interpolation=cv2.INTER_AREA if ww > w else cv2.INTER_LANCZOS4)


def face_passes(img, faces, skin, eyes, seed, info, tick=None):
    """The skin and eye close-ups for the biggest faces (at most 3)."""
    H, W = img.shape[:2]
    out = img.copy()
    for n, (x1, y1, x2, y2) in enumerate(faces[:3]):
        fw, fh = x2 - x1, y2 - y1
        if max(fw, fh) < 0.03 * max(W, H) or fh < 48:
            continue
        cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
        bx = _crop_box(cx, cy, fw * 1.9, fh * 1.9, W, H)
        x, y, w, h = bx
        lm = _landmarks(out[y:y + h, x:x + w])
        rec = {"box": [int(x1), int(y1), int(x2), int(y2)], "landmarks": lm is not None}
        if lm is None:
            info.setdefault("faces", []).append(rec)
            continue
        lm = lm + np.array([x, y], np.float32)
        # never shrink a face to redraw it: a big face redrawn at 1792 px and blown back up turned a birthmark into
        # coral (test B, 2026-12-08)
        # A big face (the usual Content shot) gets the skin pass at its own size, tile by tile; only a small one is
        # enlarged first.
        if skin != "off":
            d, lock = PASSES["skin"][skin]
            if max(w, h) <= SKIN_MAX:
                red = close_up(out, bx, "skin", d, lock, seed + 101 + n, 1280, 1792)
                rec["skin_mode"] = "close-up"
            else:
                crop = out[y:y + h, x:x + w]
                red = detail_only(crop, tiled_redraw(crop, "skin", d, seed + 101 + n), lock * max(w, h) * 0.5)
                rec["skin_mode"] = "native"
            m = np.zeros((H, W), np.float32)
            m[y:y + h, x:x + w] = 1.0
            oval = _poly(lm[FACE_OVAL], (H, W))
            # a little past the face's edge (jawline, hairline), soft
            r = int(max(3, 0.035 * fh))
            oval = cv2.dilate(oval, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1)))
            mm = _feather(oval, 0.03 * fh)[y:y + h, x:x + w][..., None]
            out[y:y + h, x:x + w] = out[y:y + h, x:x + w] * (1 - mm) + red * mm
            rec["skin"] = [d, lock]
            if tick:
                tick()
        if eyes != "off":
            d, lock = PASSES["eyes"][eyes]
            pts = np.concatenate([lm[EYE_L], lm[EYE_R], lm[BROW_L], lm[BROW_R]])
            ex1, ey1 = pts.min(0)
            ex2, ey2 = pts.max(0)
            ew, eh = ex2 - ex1, ey2 - ey1
            ebx = _crop_box((ex1 + ex2) / 2, (ey1 + ey2) / 2 + 0.1 * eh, ew * 1.35, max(eh * 2.0, ew * 0.45), W, H)
            red = close_up(out, ebx, "eyes", d, lock, seed + 201 + n, 1024, 1536)
            x, y, w, h = ebx
            em = np.zeros((H, W), np.float32)
            for idx in (EYE_L, EYE_R):
                p = lm[idx]
                c = p.mean(0)
                # the eye and its lashes: the eye's outline grown more up/down than sideways
                grown = c + (p - c) * np.array([1.25, 2.1], np.float32)
                em = np.maximum(em, _poly(grown, (H, W)))
            em = _feather(em, 0.12 * ew / 2)[y:y + h, x:x + w][..., None]
            out[y:y + h, x:x + w] = out[y:y + h, x:x + w] * (1 - em) + red * em
            rec["eyes"] = [d, lock]
            if tick:
                tick()
        info.setdefault("faces", []).append(rec)
    return out


# ---------- hands
# BlazePose points per hand: wrist, pinky, index, thumb (the left and the right hand)
HAND_POINTS = ((15, 17, 19, 21), (16, 18, 20, 22))
HAND_MIN = 40   # px: a smaller hand (far away) is left as it is


def find_hands(rgb):
    """[(cx, cy, size)] of the hands of up to 3 people, in rgb's pixels (pose landmarks; nothing when unsure)."""
    try:
        from .ghostai_content import _segmenter
        import mediapipe as mp
        det = _segmenter()
        if det is None:
            return []
        img = np.ascontiguousarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8))
        res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=img))
    except Exception as e:
        print(f"[GhostAI] realism: hand finding failed ({e})")
        return []
    H, W = rgb.shape[:2]
    out = []
    for lms in (res.pose_landmarks or []):
        for idx in HAND_POINTS:
            pts = [lms[i] for i in idx]
            if min(getattr(p, "visibility", 1.0) or 0 for p in pts[:3]) < 0.5:
                continue
            xy = np.array([[p.x * W, p.y * H] for p in pts], np.float32)
            wrist, fingers = xy[0], xy[1:].mean(0)
            v = fingers - wrist
            L = float(np.hypot(*v))
            if L < 4:
                continue
            c = wrist + 0.85 * v   # the middle of the hand lies past the knuckle points
            size = max(3.2 * L, float(np.ptp(xy, 0).max()) * 1.6)
            if size < HAND_MIN or not (0 <= c[0] < W and 0 <= c[1] < H):
                continue
            out.append((float(c[0]), float(c[1]), size))
    return out


def hand_passes(img, hands, level, seed, info, tick=None):
    """The hands close-ups: each hand cut out, enlarged, redrawn (detail only) and faded back in with a soft oval."""
    H, W = img.shape[:2]
    out = img.copy()
    d, lock = PASSES["hands"][level]
    for n, (cx, cy, size) in enumerate(hands[:6]):
        bx = _crop_box(cx, cy, size * 1.25, size * 1.25, W, H)
        red = close_up(out, bx, "hands", d, lock, seed + 301 + n, 768, 1280)
        x, y, w, h = bx
        m = np.zeros((h, w), np.float32)
        cv2.ellipse(m, (int(cx - x), int(cy - y)), (int(size * 0.5), int(size * 0.5)), 0, 0, 360, 1.0, -1)
        m = _feather(m, 0.08 * size)[..., None]
        out[y:y + h, x:x + w] = out[y:y + h, x:x + w] * (1 - m) + red * m
        info.setdefault("hands", []).append([int(cx), int(cy), int(size)])
        if tick:
            tick()
    return out


def film_grain(a, amount, seed=0):
    """Fine, even luma grain, a little stronger in the midtones (like a phone sensor), never in pure black/white."""
    if amount <= 0:
        return a
    rng = np.random.default_rng(seed)
    g = rng.normal(0, 1, a.shape[:2]).astype(np.float32)
    g = _blur(g, 0.65)
    g /= g.std() + 1e-6
    y = a.mean(2, keepdims=True)
    w = 0.45 + 0.55 * (4 * y * (1 - y))
    return np.clip(a + g[..., None] * amount * w, 0, 1)


def realism(src, scale=2.0, overall="natural", skin="natural", eyes="natural", grain="subtle", seed=1, pbar=None,
            hands="natural"):
    """src: HxWx3 float32 0..1. Returns (image, info)."""
    H, W = src.shape[:2]
    k = min(scale, MAX_LONG / max(H, W))
    W2, H2 = int(round(W * k)), int(round(H * k))
    info = {"in": [W, H], "out": [W2, H2], "scale": round(k, 3)}
    t0 = time.time()
    # the faithful reference at the new size: every pass keeps its shapes and colours
    ref = cv2.resize(src, (W2, H2), interpolation=cv2.INTER_LANCZOS4 if k > 1 else cv2.INTER_AREA)
    faces = _faces(src)
    faces = [tuple(v * k for v in b) for b in faces]
    hand_list = [(x * k, y * k, sz * k) for x, y, sz in find_hands(src)] if hands != "off" else []
    n_total = 1 + (_tiles(W2) * _tiles(H2) if overall != "off" else 0) + 2 * min(3, len(faces)) + min(6, len(hand_list))
    done = [0]

    def tick():
        done[0] += 1
        if pbar:
            pbar.update_absolute(min(done[0], n_total), n_total)

    if overall != "off":
        up = _a(_esrgan(_t(src)))
        if up.shape[:2] != (H2, W2):
            up = cv2.resize(up, (W2, H2), interpolation=cv2.INTER_AREA if up.shape[1] > W2 else cv2.INTER_LANCZOS4)
        tick()
        up = ESRGAN_MIX * up + (1 - ESRGAN_MIX) * ref
        d, lock = PASSES["overall"][overall]
        red = tiled_redraw(up, "overall", d, seed, pbar=tick)
        fm = focus_map(src, (W2, H2))
        img = ref + fm * (detail_only(ref, red, lock * max(W2, H2)) - ref)
        info["overall"] = [d, lock]
    else:
        img = ref
        tick()
    info["t_overall"] = round(time.time() - t0, 1)
    if faces and (skin != "off" or eyes != "off"):
        img = face_passes(img, faces, skin, eyes, seed, info, tick)
    info["t_faces"] = round(time.time() - t0 - info["t_overall"], 1)
    if hand_list:
        img = hand_passes(img, hand_list, hands, seed, info, tick)
    img = film_grain(img, GRAIN.get(grain, 0.0), seed)
    info["t"] = round(time.time() - t0, 1)
    return img, info


def out_name(ref):
    """'Holly_00012_.png [output]' -> 'Holly_real' (the character's name, or the photo's own name, + _real)."""
    import re
    base = os.path.splitext(os.path.basename(re.sub(r"\s*\[(input|output|temp)\]$", "", ref or "")))[0]
    who = re.match(r"[A-Za-z][A-Za-z0-9\-]{0,39}", base)
    return f"{who.group(0) if who else 'ghostai'}_real"


def _load_ref(name):
    from .ghostai_nodes import _load
    return _a(_load(name))


class GhostAIRealism:
    @classmethod
    def INPUT_TYPES(cls):
        lv = (LEVELS, {"default": "natural"})
        return {"required": {
            "image": ("STRING", {"default": "", "tooltip": "The photo to upscale, e.g. 'Holly_00001_.png [output]'."}),
            "scale": (["2x", "1.5x", "1x"], {"default": "2x", "tooltip": "1x: the same size, detail passes only."}),
            "overall": lv, "skin": lv, "eyes": lv, "hands": lv,
            "grain": (LEVELS, {"default": "subtle"}),
            "take": ("INT", {"default": 1, "min": 0, "max": 2**50, "tooltip": "The panel sets a new one on every Upscale."}),
        }}

    RETURN_TYPES = ("IMAGE", "IMAGE", "STRING")
    RETURN_NAMES = ("image", "before", "name")
    FUNCTION = "run"
    CATEGORY = "GhostAI"
    DESCRIPTION = "Upscales a photo and pushes its realism: skin, eyes, hands, hair and the photo's feel (Krea 2 detail passes)."

    def run(self, image, scale="2x", overall="natural", skin="natural", eyes="natural", hands="natural", grain="subtle", take=1):
        if not (image or "").strip():
            raise ValueError("GhostAI Realism: pick the photo to upscale first.")
        src = _load_ref(image)
        pbar = comfy.utils.ProgressBar(100)
        out, info = realism(src, float(scale.rstrip("x")), overall, skin, eyes, grain, int(take) % 2**31, pbar, hands)
        print(f"[GhostAI] realism {image}: {info}")
        return (_t(out), _t(src), out_name(image))


class GhostAIResult:
    """Saves the upscaled photo (no metadata, named after the character) and shows a before/after slider."""
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "before": ("IMAGE",),
                "after": ("IMAGE",),
                "filename_prefix": ("STRING", {"default": "ghostai_realism"}),
            },
            "optional": {"name": ("STRING", {"forceInput": True})},
            "hidden": {"prompt": "PROMPT", "extra_pnginfo": "EXTRA_PNGINFO"},
        }

    RETURN_TYPES = ()
    FUNCTION = "run"
    OUTPUT_NODE = True
    CATEGORY = "GhostAI"
    DESCRIPTION = "Saves the upscaled image and shows a before/after slider."

    def run(self, before, after, filename_prefix="ghostai_realism", name=None, prompt=None, extra_pnginfo=None):
        if (name or "").strip():
            from .ghostai_gallery import save_clean
            saved = save_clean(after, name.strip())
        else:
            saved = nodes.SaveImage().save_images(after, filename_prefix, prompt, extra_pnginfo)["ui"]["images"]
        prev = nodes.PreviewImage().save_images(before[:1])["ui"]["images"]
        h, w = after.shape[1], after.shape[2]
        bh, bw = before.shape[1], before.shape[2]
        return {"ui": {"gx_after": saved, "gx_before": prev, "gx_size": [f"{w}x{h}", f"{bw}x{bh}"], "images": saved}}


NODE_CLASS_MAPPINGS = {"GhostAIRealism": GhostAIRealism, "GhostAIResult": GhostAIResult}
NODE_DISPLAY_NAME_MAPPINGS = {"GhostAIRealism": "GhostAI Realism Upscaler", "GhostAIResult": "GhostAI Result"}
