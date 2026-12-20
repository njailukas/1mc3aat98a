"""Hair lock for the Character Sheet's expressions: the hairstyle can't change, because it never comes from the render.

H3 redraws the whole picture for an expression, and now and then it restyles the hair on the way (a buzz cut grows,
pigtails come loose). So after the render, only the FACE is taken from it and put into the face front:
  1. find the face (MediaPipe landmarks) in the face front and in the expression
  2. line the face front up with the expression's head position (a rigid move from points an expression doesn't move:
     eye corners, nose bridge, forehead, temples), so a small turn or tilt of the head is followed
  3. the expression's face (both face outlines together, from just above the eyebrows down past the chin) comes from
     the render; the hair, hairline, ears, neck, clothes and backdrop come from the face front
  4. the render's skin colour is matched to the face front around the seam, and the seam is softened

Standalone test: python ghostai_hairlock.py <face_front> <expression> <out.png> [debug.jpg]
"""
import ctypes
import os
import sys

import cv2
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
_CACHE = {}

FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176,
             149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
BROWS = [70, 63, 105, 66, 107, 46, 53, 52, 65, 55, 336, 296, 334, 293, 300, 285, 295, 282, 283, 276]
# points an expression hardly moves: eye corners, nose bridge, upper forehead, temples
STABLE = [33, 133, 362, 263, 168, 6, 197, 195, 5, 4, 9, 8, 151, 10, 127, 356, 162, 389]
RIGID = [168, 6, 197, 195, 5, 4, 9, 8, 151, 10, 127, 356, 162, 389]  # the same without the eye corners (eyes squint)
CHIN = 152

MAX_TURN_DEG = 20      # head turned/tilted more than this between the two pictures: don't paste, keep the render
SCALE_RANGE = (0.7, 1.45)  # how much the render's face may be zoomed in or out against the face front
MAX_RESID = float(os.environ.get("GX_HAIRLOCK_MISFIT", 0.06))          # stable points further off than this (share of the face width) after the move: head held differently


def _landmarker():
    if "face" not in _CACHE:
        _CACHE["face"] = None
        try:
            for name in (("libGLdispatch.so.0", "libEGL.so.1", "libGLESv2.so.2") if sys.platform.startswith("linux") else ()):  # bundled for Linux pods without them
                p = os.path.join(HERE, "lib", name)
                if os.path.exists(p):
                    try:
                        ctypes.CDLL(p, mode=ctypes.RTLD_GLOBAL)
                    except OSError:
                        pass
            from mediapipe.tasks.python import BaseOptions, vision
            opts = vision.FaceLandmarkerOptions(base_options=BaseOptions(
                model_asset_path=os.path.join(HERE, "models", "face_landmarker.task")), num_faces=1)
            _CACHE["face"] = vision.FaceLandmarker.create_from_options(opts)
        except Exception as e:
            print(f"[GhostAI] hair lock: face landmarks unavailable ({e})")
    return _CACHE["face"]


def landmarks(rgb):
    """478 face points in pixels (N x 2 float32), or None."""
    det = _landmarker()
    if det is None:
        return None
    import mediapipe as mp
    H, W = rgb.shape[:2]
    k = min(1.0, 1024 / max(H, W))  # the model works at a small size anyway; this keeps it quick
    small = cv2.resize(rgb, (round(W * k), round(H * k)), interpolation=cv2.INTER_AREA) if k < 1 else rgb
    res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(small)))
    if not res.face_landmarks:
        return None
    return np.array([(p.x * W, p.y * H) for p in res.face_landmarks[0]], np.float32)


def _poly_mask(pts, shape):
    m = np.zeros(shape, np.uint8)
    cv2.fillPoly(m, [np.round(pts).astype(np.int32)], 255)
    return m


def _ell(r):
    r = max(1, int(r))
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def _fit(img, long_side):
    H, W = img.shape[:2]
    k = long_side / max(H, W)
    if abs(k - 1) < 1e-3:
        return img
    return cv2.resize(img, (round(W * k), round(H * k)), interpolation=cv2.INTER_LANCZOS4 if k > 1 else cv2.INTER_AREA)


def _smooth_fill(values, weight, sigma):
    """Spread values known where weight > 0 smoothly over the whole picture (normalised blur)."""
    num = cv2.GaussianBlur(values * weight[..., None], (0, 0), sigma)
    den = cv2.GaussianBlur(weight, (0, 0), sigma)[..., None]
    return num / np.maximum(den, 1e-4)


def _covered_rect(M, src_hw, dst_hw):
    """The largest centred-ish axis-aligned rectangle of the destination that the warped source fully covers."""
    h, w = src_hw
    H, W = dst_hw
    c = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float32) @ M[:, :2].T + M[:, 2]
    x0, x1 = max(0.0, c[0, 0], c[3, 0]), min(float(W), c[1, 0], c[2, 0])
    y0, y1 = max(0.0, c[0, 1], c[1, 1]), min(float(H), c[2, 1], c[3, 1])
    return x0, y0, x1, y1


def hair_lock(original, expression):
    """original (the face front), expression: HxWx3 uint8 RGB, any sizes. Returns (HxWx3 uint8 at the expression's
    size, info dict). The render keeps its own head position; the face front's hair, ears, neck and backdrop are moved
    onto it. When that can't be done safely the expression comes back unchanged (info["locked"] False)."""
    E = expression
    H, W = E.shape[:2]
    pe, po = landmarks(E), landmarks(original)
    if pe is None or po is None:
        return E, {"locked": False, "why": "no face found"}

    # 2) rigid alignment of the face front onto the render
    M, inl = cv2.estimateAffinePartial2D(po[STABLE], pe[STABLE], method=cv2.RANSAC, ransacReprojThreshold=W * 0.006)
    if M is None or inl is None or int(inl.sum()) < 8:
        return E, {"locked": False, "why": "faces don't line up"}
    scale = float(np.hypot(M[0, 0], M[1, 0]))
    turn = float(np.degrees(np.arctan2(M[1, 0], M[0, 0])))
    po = (po @ M[:, :2].T) + M[:, 2]
    face_w = float(np.linalg.norm(pe[234] - pe[454]))
    # how well a rigid move explains the head: a head thrown back or turned can't be matched this way
    resid = float(np.sqrt(((po[RIGID] - pe[RIGID]) ** 2).sum(1).mean()) / face_w)
    if not (SCALE_RANGE[0] < scale < SCALE_RANGE[1]) or abs(turn) > MAX_TURN_DEG or resid > MAX_RESID:
        return E, {"locked": False, "why": f"head held too differently (scale {scale:.2f}, tilt {turn:.0f} deg, "
                                          f"misfit {resid:.3f})"}
    O = cv2.warpAffine(original, M, (W, H), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)

    # 3) the face area, measured along the eye line and down the face
    oval_o, oval_e = _poly_mask(po[FACE_OVAL], (H, W)), _poly_mask(pe[FACE_OVAL], (H, W))
    eyes = (pe[33] + pe[133] + pe[362] + pe[263]) / 4
    u = (pe[263] + pe[362]) / 2 - (pe[33] + pe[133]) / 2
    u /= max(np.linalg.norm(u), 1e-6)
    n = np.array([-u[1], u[0]], np.float32)  # "down the face", across the eye line
    if np.dot(pe[CHIN] - eyes, n) < 0:
        n = -n
    gx, gy = np.meshgrid(np.arange(W, dtype=np.float32), np.arange(H, dtype=np.float32))
    depth = (gx - eyes[0]) * n[0] + (gy - eyes[1]) * n[1]
    dep = lambda p: (np.atleast_2d(p) - eyes) @ n
    # the render's face outline, followed smoothly: a little inside it at the temples (the hair beside them stays the
    # face front's), widening to a little outside it at the chin (onto the neck, so a laughing jaw is whole)
    inside = cv2.distanceTransform(oval_e, cv2.DIST_L2, 5)
    outside = cv2.distanceTransform(255 - oval_e, cv2.DIST_L2, 5)
    sd = inside - outside
    nose, chin = float(dep(pe[1])[0]), float(dep(pe[CHIN])[0])
    k = np.clip((depth - nose) / max(chin - nose, 1.0), 0, 1)
    t = face_w * (0.03 - 0.06 * k)
    mask = np.where(sd > t, 255, 0).astype(np.uint8)
    # the face front's own chin, if it reaches lower than the render's: covered too (no second chin under the new one)
    low = cv2.bitwise_and(oval_o, np.where(depth > chin - face_w * 0.05, 255, 0).astype(np.uint8))
    mask = cv2.bitwise_or(mask, cv2.dilate(low, _ell(face_w * 0.03)))
    # cut just above the eyebrows: the forehead above and the hairline stay the face front's
    brow_up = -float(min(dep(pe[BROWS]).min(), dep(po[BROWS]).min()))
    mask[depth < -(brow_up * 1.5)] = 0

    # 4) shading: along the seam the render is brought to the face front's colour and light (low frequencies only),
    # measured only where both pictures show skin; the correction fades smoothly into the face
    Of, Ef = O.astype(np.float32), E.astype(np.float32)
    skin = cv2.erode(cv2.bitwise_and(oval_o, oval_e), _ell(face_w * 0.015))
    band = cv2.subtract(mask, cv2.erode(mask, _ell(face_w * 0.06)))
    band = cv2.bitwise_and(band, skin).astype(np.float32) / 255.0
    s_lo = max(2.0, face_w * 0.025)
    diff = cv2.GaussianBlur(Of, (0, 0), s_lo) - cv2.GaussianBlur(Ef, (0, 0), s_lo)
    corr = _smooth_fill(diff, band, face_w * 0.12) if band.sum() > 200 else np.zeros_like(Ef)
    Ef = Ef + np.clip(corr, -35, 35)
    a = cv2.GaussianBlur(mask.astype(np.float32) / 255.0, (0, 0), max(1.0, face_w * 0.012))[..., None]
    out = np.clip(Of * (1 - a) + Ef * a, 0, 255).astype(np.uint8)

    # 5) where the face front doesn't reach the frame's edge (the render was zoomed in less), crop to the part it
    # covers, at the face front's shape, and bring it back to full size: no strip of the render's own hair or clothes
    x0, y0, x1, y1 = _covered_rect(M, original.shape[:2], (H, W))
    if x0 > 1 or y0 > 1 or x1 < W - 1 or y1 < H - 1:
        ar = W / H
        cw, ch = x1 - x0, y1 - y0
        if cw / ch > ar:
            cw = ch * ar
        else:
            ch = cw / ar
        cx = min(max((x0 + x1) / 2, x0 + cw / 2), x1 - cw / 2)
        cy = min(max((y0 + y1) / 2, y0 + ch / 2), y1 - ch / 2)
        box = (int(round(cx - cw / 2)), int(round(cy - ch / 2)), int(round(cx + cw / 2)), int(round(cy + ch / 2)))
        out = np.asarray(Image.fromarray(out).crop(box).resize((W, H), Image.LANCZOS))
        mask = np.asarray(Image.fromarray(mask).crop(box).resize((W, H), Image.NEAREST))
    return out, {"locked": True, "scale": round(scale, 3), "tilt": round(turn, 1), "misfit": round(resid, 4),
                 "mask": mask}


if __name__ == "__main__":
    o = np.asarray(Image.open(sys.argv[1]).convert("RGB"))
    e = np.asarray(Image.open(sys.argv[2]).convert("RGB"))
    out, info = hair_lock(o, e)
    Image.fromarray(out).save(sys.argv[3])
    print({k: v for k, v in info.items() if k != "mask"})
    if len(sys.argv) > 4:  # face front | render | locked | the area taken from the render
        H, W = out.shape[:2]
        tiles = [cv2.resize(o, (W, H)), cv2.resize(e, (W, H)), out]
        if "mask" in info:
            m = info["mask"][..., None].astype(np.float32) / 255
            tiles.append((out * (1 - .45 * m) + np.array([255, 60, 60]) * .45 * m).astype(np.uint8))
        strip = np.hstack([cv2.resize(t, (512, round(512 * H / W))) for t in tiles])
        Image.fromarray(strip).save(sys.argv[4], quality=88)
