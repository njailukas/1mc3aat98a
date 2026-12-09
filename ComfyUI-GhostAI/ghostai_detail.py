"""Keep Detail: put an H3 edit back together with the original's detail, without ghosting.

H3 regenerates the whole frame on every edit (texture drifts) and moves things slightly and locally (head, hands,
hips each a bit differently). So instead of blending two misaligned images:
  1. upscale the edit to the original's size (the result keeps the edit's geometry, at full resolution)
  2. correct H3's colour drift using the plain backdrop at the frame edges (intended colour changes, e.g. a tan, stay)
  3. measure how every pixel moved (DIS optical flow, forward-backward checked) and warp the original onto the
     edit's geometry, so both line up everywhere
  4. use the edit only where it is genuinely new (content differs, or no reliable match); everywhere else the
     original's aligned pixels. Because both images line up, the soft transition can't ghost."""

import cv2
import numpy as np

GLOBAL_EDIT = 0.75  # changed-area coverage above this: the whole frame changed (lighting, style) -> use the edit


def _match_to(src, ref, sel):
    """Per-channel gain/offset so src matches ref on the selected pixels."""
    out = src.copy()
    if sel.sum() < 500:
        return out
    for c in range(3):
        a, b = src[..., c][sel], ref[..., c][sel]
        g = float(np.clip(b.std() / max(a.std(), 1e-3), 0.7, 1.4))
        out[..., c] = src[..., c] * g + (b.mean() - g * a.mean())
    return out


def keep_detail(original, edit, instruction="", box=None):
    """original, edit: HxWx3 float32 RGB 0-255 (any sizes). Returns HxWx3 float32 at the original size, in the edit's
    geometry. (instruction/box are accepted for compatibility; the flow alignment needs no special cases.)"""
    O = original
    H, W = O.shape[:2]
    E = cv2.resize(edit, (W, H), interpolation=cv2.INTER_LANCZOS4)

    # 2) colour drift: match on the backdrop strips at the left/right edges (the body is never there)
    edge = np.zeros((H, W), bool)
    k = max(8, int(W * 0.07))
    edge[:, :k] = True
    edge[:, -k:] = True
    E = _match_to(E, O, edge)

    # 3) dense alignment: original -> edit geometry
    sc = 1280.0 / max(W, H)
    grey = lambda im: cv2.cvtColor(cv2.resize(np.clip(im, 0, 255).astype(np.uint8), None, fx=sc, fy=sc,
                                              interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2GRAY)
    es, os_ = grey(E), grey(O)
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    fwd = dis.calc(es, os_, None)  # edit pixel -> where it sits in the original
    bwd = dis.calc(os_, es, None)
    h, w = es.shape
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    bx = cv2.remap(bwd[..., 0], gx + fwd[..., 0], gy + fwd[..., 1], cv2.INTER_LINEAR)
    by = cv2.remap(bwd[..., 1], gx + fwd[..., 0], gy + fwd[..., 1], cv2.INTER_LINEAR)
    unreliable = (np.hypot(fwd[..., 0] + bx, fwd[..., 1] + by) > 1.5).astype(np.float32)
    f = cv2.GaussianBlur(cv2.resize(fwd, (W, H), interpolation=cv2.INTER_LINEAR) / sc, (0, 0), 2)
    GX, GY = np.meshgrid(np.arange(W, dtype=np.float32), np.arange(H, dtype=np.float32))
    Ow = cv2.remap(O, GX + f[..., 0], GY + f[..., 1], cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)

    # 4) where the edit is genuinely new
    s = max(W, H) / 400.0
    lo = lambda im: cv2.GaussianBlur(im, (0, 0), 1.5 * s) / 255.0
    d = np.abs(lo(Ow) - lo(E)).max(axis=2)
    m = np.maximum(np.clip((d - 0.035) / 0.04, 0, 1), cv2.resize(unreliable, (W, H), interpolation=cv2.INTER_LINEAR))
    ell = lambda r: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(r) | 1, int(r) | 1))
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, ell(4 * s))
    m = cv2.dilate(m, ell(2 * s))
    m = cv2.GaussianBlur(m, (0, 0), 1.5 * s)
    if float(m.mean()) > GLOBAL_EDIT:
        return np.clip(E, 0, 255)
    m = m[..., None]
    return np.clip(Ow * (1 - m) + E * m, 0, 255)
