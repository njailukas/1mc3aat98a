"""GhostAI Content Generator: puts a saved character (from the Character Sheet) into new images with MiniMax H3.

Two modes:
  recreate ("From image") - a photo is rebuilt from scratch with the character: studied in detail by the 27B
             enhancer, then H3 renders a new ~4 MP image from that description with the character's angles
             (ghostai_recreate.py). Nothing is swapped or reused. Tagged reference photos can replace one part.
  prompt   - your own prompt, no photo.
"""
import ctypes
import json
import os
import random
import re

import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFilter

import comfy.model_management
import comfy.utils
import folder_paths
import nodes

from .ghostai_nodes import _load
from .ghostai_sheet import EXPRESSIONS, LABELS, SAMPLER, _canvas_like, _from_pil, _to_pil

HERE = os.path.dirname(os.path.abspath(__file__))
AREA = 2048 * 2048          # ~4 MP, what H3 is tuned for
MAX_REFS = 1
ACTIVE_TAGS = ("outfit",)  # only the Outfit reference is offered (pose/hair/... leaked the reference person; tested 2026-12-04)
TAGS = {  # tag -> (what the enhancer describes, does H3 see the photo, how much of the person in it is hidden)
    "outfit": ("every piece of clothing, footwear and jewellery the main person wears: garment types, colours, "
               "materials, patterns, fit, length and small details", True, "head"),
    "background": ("the place: setting, objects, furniture, colours, depth, time of day (ignore any person)", True, "head"),
    "pose": ("the exact body pose: how the head, torso, arms, hands, legs and feet are placed, weight, body angle to "
             "the camera", True, "head"),
    "expression": ("the facial expression only: mouth, lips, teeth, eyes, eyebrows, gaze direction, head tilt, mood",
                   False, None),
    "hair": ("the hairstyle and hair colour: cut, length, parting, texture, how it is worn, colour", True, "face"),
    "accessories": ("accessories only: jewellery, glasses, hats, bags, phone, nails, other items worn or held", True, "face"),
    "lighting": ("the lighting only: light sources, direction, hardness, colour temperature, shadows, mood", True, "head"),
    "custom": ("what the user asks for in their note", True, "head"),
}
TAG_LABEL = {"outfit": "outfit", "background": "background", "pose": "pose", "expression": "facial expression",
             "hair": "hairstyle and hair colour", "accessories": "accessories", "lighting": "lighting", "custom": "custom"}
DIRS = ["front", "three-quarter left", "profile left", "three-quarter right", "profile right", "back"]
FACE_FOR = {"front": ["face_front"], "three-quarter left": ["face_3q_left", "face_profile_left"],
            "profile left": ["face_profile_left", "face_3q_left"], "three-quarter right": ["face_3q_right", "face_profile_right"],
            "profile right": ["face_profile_right", "face_3q_right"],
            "back": ["head_back", "face_profile_left", "face_profile_right"]}  # head_back: the hair from behind
BODY_FOR = {"front": ["body_front"], "three-quarter left": ["body_3q_left", "body_side_left", "body_front"],
            "profile left": ["body_side_left", "body_3q_left", "body_front"],
            "three-quarter right": ["body_3q_right", "body_side_right", "body_front"],
            "profile right": ["body_side_right", "body_3q_right", "body_front"], "back": ["body_back", "body_front"]}
ASPECTS = {"photo": None, "1:1": (1, 1), "4:5": (4, 5), "3:4": (3, 4), "2:3": (2, 3), "9:16": (9, 16), "16:9": (16, 9), "3:2": (3, 2)}

READ_SYSTEM = ("Reason in the thinking section first. The visible final content must be exactly one JSON object with the "
               "keys asked for. Escape double quotes inside strings. Do not output text outside that object.")
READ_TASK = """You study a photo so that a NEW, original photo can be made from your words alone, inspired by it, with a DIFFERENT person in it. The image model will never see this photo: everything it should take from it must be in your description.

<Picture 1> is the inspiration photo.{ref_intro}

Describe <Picture 1> concretely and completely. Never describe who the main person is: no face shape, facial features, eye colour, skin tone, hair colour, hair length, hairstyle, age, ethnicity or body size, because a different person will be in the new photo. Describe their clothes, pose and expression, which carry over.

Directions are always meant as seen in the image (the viewer's left and right):
- "front": the face points at the camera.
- "three-quarter left": the nose points toward the left side of the image, both eyes visible.
- "profile left": the nose points to the left edge of the image, only one eye visible.
- "three-quarter right" / "profile right": the same toward the right side of the image.
- "back": the back of the head (or of the body) faces the camera.

Return one JSON object with these keys (all strings):
"framing": "face" (head and shoulders only), "upper body" (head to about the waist or hips) or "full body" (down to the knees or further),
"head": one of the six directions for the main person's head,
"body": one of the six directions for the main person's torso,
"expression": the facial expression in detail: mouth, lips, teeth, eyes, eyebrows, where they look, head tilt, mood ("" if the face is not visible),
"pose": the exact pose: head, torso, arms, hands, legs, what they hold or lean on, sitting/standing/lying, in a few sentences,
"outfit": every visible piece of clothing, footwear and jewellery with colours, materials, fit, length and details ("nothing" if none),
"background": the setting in detail: the kind of place, every notable object and piece of furniture and where it is, surfaces and materials, colours, what is in focus or blurred, how far the background is,
"lighting": every light source, its direction, hardness, colour temperature, the shadows and highlights, the overall mood and colour grade,
"composition": how the shot is framed: where the person sits in the frame, what the crop cuts off, how much space is around them, the camera distance, height and angle (eye level, from above, from below), lens look (wide phone lens, portrait lens) and depth of field,
"camera": the kind of photo (phone selfie, mirror selfie, candid snapshot, posed photo, professional shoot ...), image quality, sharpness, grain, flash, filters,
"others": other people in the image and what they do ("" if none){ref_keys}.
"""


def _parse_json(text):
    m = re.search(r"\{.*\}", text or "", re.S)
    if not m:
        return {}
    raw = m.group(0)
    for attempt in (raw, re.sub(r",\s*}", "}", raw)):
        try:
            d = json.loads(attempt)
            return d if isinstance(d, dict) else {}
        except ValueError:
            continue
    return {}


# ---- the character's kept expressions (Character Sheet, "Expressions" page): the one that matches the shot is shown to
#      H3 next to the angles, so the character smiles, laughs or pouts with their OWN face instead of a generic one.
EXPR_LABEL = {k: label for k, label, _ in EXPRESSIONS}
EXPR_WORDS = {k: words for k, _, words in EXPRESSIONS}
_NO_TEETH = re.compile(r"\b(no|without|not showing( any)?|hiding( the)?) teeth\b|teeth (are )?(hidden|not (visible|showing))|"
                       r"lips? (are |stay |kept )?(closed|together|sealed)|closed[- ]mouth(ed)?|mouth (is )?closed", re.I)


def match_expression(text):
    """The expression key (expr_*) that fits a description of a face, or None for a neutral / unusual one."""
    t = " " + re.sub(r"\s+", " ", str(text or "").lower()) + " "
    if not t.strip():
        return None
    if "tongue" in t and not re.search(r"\bno tongue|tongue (is )?(not|hidden)", t):
        return "expr_tongue"
    if re.search(r"\blaugh", t):
        return "expr_laugh"
    if re.search(r"surpris|astonish|shocked|amazed|\bgasp|mouth (open )?in (a |an )?(small |round )*.?o\b", t):
        return "expr_surprised"
    if re.search(r"\bpout|kiss|pursed|puckered", t):
        return "expr_pout"
    if re.search(r"smirk|lopsided|one[- ]sided|half[- ]smile|crooked smile|asymmetric", t):
        return "expr_smirk"
    if re.search(r"sultry|seductive|sensual|smoulder|smolder|bedroom eyes|flirt", t):
        return "expr_sultry"
    if re.search(r"smil|grin|beam", t):
        teeth = re.search(r"teeth|grin|open[- ]mouth(ed)? smile|wide smile|big smile|broad smile|beaming", t)
        return "expr_big_smile" if teeth and not _NO_TEETH.search(t) else "expr_soft_smile"
    return None


# A note about the face wins over the photo (the note "relaxed, natural expression" on a pouting photo
# changed nothing). Only notes that name a kept expression (smiling, laughing, pout ...) used to count; any other
# expression note was appended at the very end, while the photo's description ("lips pushed forward into a duck face")
# and the character's pout picture still said pout. Now any note about the face replaces the photo's expression, and a
# neutral one ("relaxed", "serious", "no smile", "not pouting") uses none of the kept expressions.
_FACE_NOTE = re.compile(r"\b(expression|face|facial|smil\w*|laugh\w*|grin\w*|pout\w*|smirk\w*|sultry|seductive|flirt\w*|"
                        r"tongue|surpris\w*|shock\w*|frown\w*|serious|neutral|relaxed|calm|natural look|mouth|lips?|teeth|"
                        r"wink\w*|eyes? (closed|shut)|duck ?face|kiss\w*|happy|sad|angry|moody|playful|cheeky|confident)\b", re.I)
_NEGATED = re.compile(r"\b(no|not|without|don'?t|never|stop)\s+(\w+\s+)?(smil|laugh|grin|pout|smirk|kiss|duck|pursed|tongue|"
                      r"teeth|surpris)", re.I)


def note_expression(notes, read_expression=""):
    """(is there an expression note, the kept expression it asks for or None, the expression words for the prompt).
    The parts of the note about the face are used (a short word just before one counts too: "relaxed, natural
    expression"); the photo's gaze is kept."""
    parts = [x.strip() for x in re.split(r"[,.;]|\band\b", notes or "") if x.strip()]
    keep = []
    for i, x in enumerate(parts):
        if _FACE_NOTE.search(x) or _NEGATED.search(x):
            if i and len(parts[i - 1].split()) <= 2 and parts[i - 1] not in keep and not re.search(
                    r"hair|bun|glasses|hat|outfit|dress|top|shirt|jacket|nails|light", parts[i - 1], re.I):
                keep.append(parts[i - 1])
            keep.append(x)
    if not keep:
        return False, None, ""
    text = ", ".join(keep)
    asked = match_expression(" ".join(x for x in keep if not _NEGATED.search(x)))   # "no pout, soft smile": soft smile
    gaze = [x.strip() for x in re.split(r"(?<=[.;])\s+|,\s+", read_expression or "")
            if re.search(r"\b(look\w*|gaz\w*|camera)\b", x, re.I) and not re.search(
                r"mouth|lip|smil|pout|teeth|tongue|brow|mood|expression", x, re.I)]
    words = EXPR_WORDS[asked] if asked else (
        f"{text}; only this expression, whatever the face in the original photo does: the lips and mouth exactly as this "
        "describes and otherwise relaxed and resting naturally, never pushed forward, pursed or pouting, and no smile "
        "unless it says so")
    eyes = gaze[0].rstrip(".") if gaze else "the eyes looking into the camera"
    return True, asked, f"{words}, {eyes[0].lower() + eyes[1:]}"


def expr_line(num, key):
    return (f"<Picture {num}> is a close-up of this same person making this expression ({EXPR_LABEL[key].lower()}): "
            "when their face shows it here, it looks exactly like that, with their own mouth, teeth, cheeks and eyes. "
            "Take only the expression from it, not its framing, light or backdrop.")


def _norm_dir(v):
    v = str(v or "").lower().replace("3/4", "three-quarter").replace("three quarter", "three-quarter")
    for d in sorted(DIRS, key=len, reverse=True):
        if d in v:
            return d
    if "profile" in v or "side" in v:
        return "profile left" if "left" in v else "profile right" if "right" in v else "front"
    return "back" if "back" in v else "front"


# ---- models kept between runs (ComfyUI moves their weights in and out of VRAM itself)
_CACHE = {}


def _enhancer(name):
    key = ("pe", name)
    if key not in _CACHE:
        _CACHE[key] = nodes.CLIPLoader().load_clip(name, "minimax", "default")[0]
    return _CACHE[key]


def _face_model():
    if "yolo" not in _CACHE:
        from ultralytics import YOLO
        _CACHE["yolo"] = YOLO(os.path.join(folder_paths.models_dir, "ultralytics", "bbox", "face_yolov8m.pt"))
    return _CACHE["yolo"]


def _faces(pil):
    """Face boxes (x1, y1, x2, y2), biggest first."""
    try:
        r = _face_model().predict(pil, conf=0.3, verbose=False)[0]
        boxes = [tuple(float(v) for v in b) for b in r.boxes.xyxy.cpu().numpy()]
    except Exception as e:  # never fail a render over the mask
        print(f"[GhostAI] face detection failed: {e}")
        return []
    return sorted(boxes, key=lambda b: (b[2] - b[0]) * (b[3] - b[1]), reverse=True)


def _landmarker():
    """MediaPipe face landmarks (optional: without it the enhancer's reading of the head is used)."""
    if "mp" not in _CACHE:
        _CACHE["mp"] = None
        try:
            for name in ("libGLdispatch.so.0", "libEGL.so.1", "libGLESv2.so.2"):  # bundled for pods without them
                path = os.path.join(HERE, "lib", name)
                if os.path.exists(path):
                    try:
                        ctypes.CDLL(path, mode=ctypes.RTLD_GLOBAL)
                    except OSError:
                        pass
            from mediapipe.tasks.python import BaseOptions, vision
            opts = vision.FaceLandmarkerOptions(base_options=BaseOptions(
                model_asset_path=os.path.join(HERE, "models", "face_landmarker.task")), num_faces=1)
            _CACHE["mp"] = vision.FaceLandmarker.create_from_options(opts)
        except Exception as e:
            print(f"[GhostAI] face landmarks unavailable ({e}); using the enhancer's head reading")
    return _CACHE["mp"]


def head_turn(pil, box):
    """How far the head is turned, measured: the nose's offset from the middle of the cheeks (-1..1, negative = the
    nose points toward the left side of the image). None when it can't be measured."""
    det = _landmarker()
    if det is None or box is None:
        return None
    import mediapipe as mp
    x1, y1, x2, y2 = box
    w, h = x2 - x1, y2 - y1
    crop = pil.convert("RGB").crop((int(max(0, x1 - .5 * w)), int(max(0, y1 - .5 * h)),
                                    int(min(pil.width, x2 + .5 * w)), int(min(pil.height, y2 + .5 * h))))
    try:
        res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(np.asarray(crop))))
    except Exception:
        return None
    if not res.face_landmarks:
        return None
    L = res.face_landmarks[0]
    half = (L[454].x - L[234].x) / 2
    return None if abs(half) < 1e-4 else float((L[1].x - (L[234].x + L[454].x) / 2) / half)


def turn_to_dir(r):
    side = "left" if r < 0 else "right"
    return "front" if abs(r) < 0.3 else f"three-quarter {side}" if abs(r) < 0.95 else f"profile {side}"


def turn_words(r):
    side = "left" if r < 0 else "right"
    a = abs(r)
    if a < 0.12:
        return "facing straight at the camera"
    if a < 0.3:
        return f"turned very slightly, the nose pointing a little toward the {side} side of the frame"
    if a < 0.95:
        return f"turned three-quarters, the nose pointing toward the {side} side of the frame"
    return f"in profile, the nose pointing to the {side} edge of the frame"


def hide_person(pil, how="head"):
    """Greys out the biggest person's head ("head": face + hair) or just their face ("face"), so H3 can take the pose,
    outfit and background from the photo but never that person's identity. Returns (image, was a face found)."""
    if how is None:
        return pil, False, None
    boxes = _faces(pil)
    if not boxes:
        return pil, False, None
    x1, y1, x2, y2 = boxes[0]
    w, h = x2 - x1, y2 - y1
    cx = (x1 + x2) / 2
    if how == "face":
        box = (cx - 0.58 * w, y1 - 0.05 * h, cx + 0.58 * w, y2 + 0.08 * h)
    else:
        box = (cx - 1.0 * w, y1 - 0.85 * h, cx + 1.0 * w, y2 + 0.3 * h)
    mask = Image.new("L", pil.size, 0)
    ImageDraw.Draw(mask).ellipse(box, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(max(2, w * 0.03)))
    grey = Image.new("RGB", pil.size, (128, 128, 128))
    return Image.composite(grey, pil.convert("RGB"), mask), True, boxes[0]


def _segmenter():
    """MediaPipe pose landmarker with a person mask (optional)."""
    if "seg" not in _CACHE:
        _CACHE["seg"] = None
        try:
            _landmarker()  # loads the bundled GL libs
            from mediapipe.tasks.python import BaseOptions, vision
            opts = vision.PoseLandmarkerOptions(base_options=BaseOptions(
                model_asset_path=os.path.join(HERE, "models", "pose_landmarker_heavy.task")),
                num_poses=3, output_segmentation_masks=True)
            _CACHE["seg"] = vision.PoseLandmarker.create_from_options(opts)
        except Exception as e:
            print(f"[GhostAI] person mask unavailable ({e}); hiding the head only")
    return _CACHE["seg"]


def hide_body(pil):
    """Greys out every person as a loose, padded blob (convex hull, dilated), so H3 sees the scene's light, colours
    and shadows but not the body shape. Falls back to hiding the head."""
    import cv2
    det = _segmenter()
    rgb = np.ascontiguousarray(np.asarray(pil.convert("RGB")))
    H, W = rgb.shape[:2]
    m = None
    if det is not None:
        try:
            import mediapipe as mp
            res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
            for sm in (res.segmentation_masks or []):
                a = (np.asarray(sm.numpy_view()).squeeze() > 0.3).astype(np.uint8)
                m = a if m is None else np.maximum(m, a)
        except Exception as e:
            print(f"[GhostAI] person mask failed: {e}")
    if m is None or m.sum() < 0.01 * W * H:
        return hide_person(pil, "head")[0]
    # add the head ellipse too (hair is often missed by the mask)
    _, found, box = hide_person(pil, "head")
    if found:
        x1, y1, x2, y2 = box
        w, h = x2 - x1, y2 - y1
        cv2.ellipse(m, (int((x1 + x2) / 2), int((y1 + y2) / 2 - 0.25 * h)), (int(1.0 * w), int(1.15 * h)), 0, 0, 360, 1, -1)
    hull = np.zeros_like(m)
    n, lab = cv2.connectedComponents(m)
    for i in range(1, n):
        pts = cv2.findNonZero((lab == i).astype(np.uint8))
        if pts is not None and len(pts) > 0.002 * W * H:
            cv2.fillConvexPoly(hull, cv2.convexHull(pts), 1)
    k = max(3, int(0.05 * max(W, H)))
    hull = cv2.dilate(hull, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    mask = Image.fromarray(hull * 255).filter(ImageFilter.GaussianBlur(max(2, k * 0.3)))
    grey = Image.new("RGB", pil.size, (128, 128, 128))
    return Image.composite(grey, pil.convert("RGB"), mask)


FIGURE_GROW = 0.012   # the grey figure is grown by this share of the long side: hides the exact body curves, keeps limbs


def pose_guide(pil):
    """The photo with the main person replaced by a flat grey figure of their own outline (grown a little, soft edge):
    H3 sees exactly where the person is, their pose and how big their head and body are in the frame, but not who
    they are, their clothes or their exact body shape. Other people become loose grey blobs. Returns (image, True),
    or (hide_body(pil), False) when no person is found."""
    import cv2
    det = _segmenter()
    rgb = np.ascontiguousarray(np.asarray(pil.convert("RGB")))
    H, W = rgb.shape[:2]
    masks = []
    if det is not None:
        try:
            import mediapipe as mp
            res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
            masks = [(np.asarray(sm.numpy_view()).squeeze() > 0.35).astype(np.uint8) for sm in (res.segmentation_masks or [])]
        except Exception as e:
            print(f"[GhostAI] person mask failed: {e}")
    masks = sorted((m for m in masks if m.sum() > 0.01 * W * H), key=lambda m: m.sum(), reverse=True)
    if not masks:
        return hide_body(pil), False
    k = max(3, int(FIGURE_GROW * max(W, H)))
    disk = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))
    main = masks[0].copy()
    boxes = _faces(pil)
    if boxes:  # hair is often missed by the mask: add a head-sized ellipse around the face when it is this person's
        x1, y1, x2, y2 = boxes[0]
        w, h = x2 - x1, y2 - y1
        cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
        if cv2.dilate(main, disk(4 * k))[int(min(H - 1, max(0, cy))), int(min(W - 1, max(0, cx)))]:
            cv2.ellipse(main, (int(cx), int(cy - 0.12 * h)), (int(0.62 * w), int(0.75 * h)), 0, 0, 360, 1, -1)
    main = cv2.morphologyEx(main, cv2.MORPH_CLOSE, disk(2 * k + 1))
    main = cv2.dilate(main, disk(k))
    full = main
    for m in masks[1:]:  # anyone else: a loose blob, as before
        pts = cv2.findNonZero(m)
        if pts is not None:
            blob = np.zeros_like(m)
            cv2.fillConvexPoly(blob, cv2.convexHull(pts), 1)
            full = np.maximum(full, cv2.dilate(blob, disk(4 * k)))
    mask = Image.fromarray(full * 255).filter(ImageFilter.GaussianBlur(max(1.5, k * 0.35)))
    grey = Image.new("RGB", pil.size, (128, 128, 128))
    return Image.composite(grey, pil.convert("RGB"), mask), True


def fit_frame(pil, w, h):
    """Pads the pose guide to the new frame's shape (w x h) with a soft, blurred continuation of its own edges, so the
    grey figure sits exactly where it goes in the new frame. Returns (image, "top and bottom" / "left and right" / "")."""
    import cv2
    W, H = pil.size
    t = w / h
    if abs(t - W / H) <= 0.04:
        return pil, ""
    a = np.asarray(pil.convert("RGB"))
    if t < W / H:  # a taller frame: more above and below
        p = round(W / t) - H
        top, bot, left, right, where = p // 2, p - p // 2, 0, 0, "top and bottom"
    else:          # a wider frame: more to the left and right
        p = round(H * t) - W
        top, bot, left, right, where = 0, 0, p // 2, p - p // 2, "left and right"
    big = cv2.copyMakeBorder(a, top, bot, left, right, cv2.BORDER_REFLECT_101).astype(np.float32)
    n = max(big.shape[:2])
    soft = cv2.GaussianBlur(big, (0, 0), 0.035 * n)
    m = np.zeros(big.shape[:2], np.float32)
    m[top:top + H, left:left + W] = 1
    m = cv2.GaussianBlur(m, (0, 0), 0.008 * n)[..., None]
    out = np.clip(big * m + soft * (1 - m), 0, 255).astype(np.uint8)
    return Image.fromarray(out), where


def neck_down(name):
    """True for a Character Sheet body angle framed from below the chin (no head: never the head-size reference)."""
    try:
        with Image.open(folder_paths.get_annotated_filepath(name)) as im:
            return im.info.get("ghostai_framing") == "neck_down"
    except Exception:
        return False


def pick_angles(have, framing, head, body, headless=()):
    """2-3 character angles that match the shot: face front (identity), the face angle of the head direction, and the
    body angle of the body direction when the body is in the picture. A neck-down body angle (`headless`) brings the
    body front along as the head-size reference (up to 4 then)."""
    out = []

    def ruler(lst):
        if framing != "face" and any(k in headless for k in lst) and "body_front" in have and "body_front" not in lst:
            return lst + ["body_front"]
        return lst

    def first(keys):
        for k in keys:
            if k in have and k not in out:
                return k
        return None

    if head == "back":
        out += [k for k in (first(BODY_FOR["back"]) if framing != "face" else None, "face_front",
                            first(FACE_FOR["back"])) if k and k in have and k not in out]
        return ruler(out[:3])
    if "face_front" in have:
        out.append("face_front")
    f = first(FACE_FOR.get(head, [])) if head != "front" else None
    if f:
        out.append(f)
    if framing != "face":
        b = first(BODY_FOR.get(body, ["body_front"]))
        if b:
            out.append(b)
    if len(out) < 2:  # e.g. only a few angles uploaded
        out += [k for k in ("face_front", "body_front", "face_3q_left", "face_3q_right") if k in have and k not in out]
    return ruler(out[:3])


# Head size (measured on the user's renders: up to +49% head-to-torso against the source photo, +23-34% head-to-height
# against the character's own full-body shot, worst in sitting and full-body shots): the face close-ups set the size.
BODY_FIRST = True    # wider shots: the full-body reference goes first, so it leads the proportions
GUIDE = "figure"     # the photo H3 sees: "figure" = person as a grey figure of their outline (pose + size), "blob" = loose blob


def body_first(used, headless=()):
    """Body pictures first, the one that shows the head (the size reference) before any neck-down one."""
    rank = lambda k: 0 if k.startswith("body_") and k not in headless else 1 if k.startswith("body_") else 2
    return sorted(used, key=rank)


def scale_line(pics, framing, headless=()):
    """pics: [(picture number, angle key)]. Names the full-body shot as the size reference and the face close-ups as
    zoomed in, for every shot wider than a face. Neck-down body angles are named as the body only."""
    if framing == "face":
        return ""
    cut = [n for n, k in pics if k in headless]
    body = [n for n, k in pics if k.startswith("body_") and k not in headless]
    close = [n for n, k in pics if not k.startswith("body_")]
    neck = (f" {_labels(cut)} {'shows' if len(cut) == 1 else 'show'} only the body from below the chin, to show how the "
            "body and the outfit look from this angle: the head is simply outside that frame, and nothing in it sets the "
            "size or position of the head.") if cut else ""
    if not body or not close:
        return neck.strip()
    one = len(close) == 1
    return (f"Head size: {_labels(body)} {'shows' if len(body) == 1 else 'show'} this person's whole body, and their head is "
            "exactly that size in relation to their shoulders, torso, arms and legs. "
            f"{_labels(close)} {'is a zoomed-in close-up' if one else 'are zoomed-in close-ups'} of the face, far bigger than "
            f"the face appears in this photo: take only the facial features from {'it' if one else 'them'}, never the size of "
            "the head. The head is never enlarged; it keeps natural adult proportions to the body." + neck)


def _labels(ns):
    tags = [f"<Picture {n}>" for n in ns]
    return tags[0] if len(tags) == 1 else ", ".join(tags[:-1]) + " and " + tags[-1]


class GhostAIContent:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "models": ("GHOSTAI_H3",),
            "prompt_enhancer": (folder_paths.get_filename_list("text_encoders"),
                                {"default": "qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors"}),
            "character": ("STRING", {"default": "{}", "tooltip": "Set by the panel: the character's name and its angles."}),
            "mode": (["recreate", "prompt"], {"default": "recreate"}),
            "scene_image": ("STRING", {"default": ""}),
            "references": ("STRING", {"default": "[]", "tooltip": "Set by the panel: up to 3 [{image, tag, note}]."}),
            "prompt": ("STRING", {"default": "", "multiline": True}),
            "notes": ("STRING", {"default": ""}),
            "aspect": (list(ASPECTS), {"default": "photo", "tooltip": "photo = the inspiration photo's shape (4:5 in prompt mode)"}),
            "generations": ("INT", {"default": 1, "min": 1, "max": 4}),
        }, "optional": {
            "closeness": ("INT", {"default": 50, "min": 0, "max": 100, "step": 5, "tooltip": "Unused (kept so saved "
                          "workflows stay aligned)."}),
        }}

    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("images", "prompt")
    FUNCTION = "run"
    CATEGORY = "GhostAI"
    DESCRIPTION = "Your character in a recreated photo or from your own prompt (MiniMax H3)."

    def run(self, models, prompt_enhancer, character, mode, scene_image, references, prompt, notes, aspect, generations,
            closeness=50, **_):
        model, clip, vae = models
        try:
            char = json.loads(character or "{}")
        except ValueError:
            char = {}
        angles = {k: v for k, v in (char.get("angles") or {}).items() if k in LABELS and v}
        headless = {k for k, v in angles.items() if k.startswith("body_") and k != "body_front" and neck_down(v)}
        if "face_front" not in angles:
            raise ValueError("GhostAI Content: pick a character (or upload its Face front) first.")
        try:
            refs = [r for r in json.loads(references or "[]") if r.get("image") and r.get("tag") in ACTIVE_TAGS][:MAX_REFS]
        except ValueError:
            refs = []
        notes = (notes or "").strip()
        if mode == "recreate" and not (scene_image or "").strip():
            raise ValueError("GhostAI Content: upload the photo to recreate first.")
        if mode == "prompt" and not (prompt or "").strip():
            raise ValueError("GhostAI Content: write a prompt first.")

        scene = _load(scene_image) if mode == "recreate" else None
        ref_imgs = [_load(r["image"]) for r in refs]
        if mode == "recreate":
            return self.run_recreate(model, clip, vae, prompt_enhancer, angles, scene, refs, ref_imgs, notes, generations,
                                     closeness, aspect)
        pbar = comfy.utils.ProgressBar(2 + generations)

        # 1. read the scene and the tagged references
        read = {}
        if mode == "recreate" or refs:
            read = self.read(prompt_enhancer, scene, refs, ref_imgs)
        pbar.update(1)
        comfy.model_management.throw_exception_if_processing_interrupted()

        # 2. the character angles for this shot (the head turn is measured when possible, the enhancer only guesses)
        turn = None
        if scene is not None:
            scene_pil = _to_pil(scene)
            boxes = _faces(scene_pil)
            turn = head_turn(scene_pil, boxes[0] if boxes else None)
        framing = read.get("framing", "upper body")
        framing = framing if framing in ("face", "upper body", "full body") else "upper body"
        head, body = _norm_dir(read.get("head")), _norm_dir(read.get("body"))
        if turn is not None:
            head = turn_to_dir(turn)
        if mode == "prompt":
            framing, head, body = self.guess_from_prompt(prompt)
        used = pick_angles(set(angles), framing, head, body, headless)
        if BODY_FIRST and framing != "face":
            used = body_first(used, headless)
        noted, asked, words = note_expression(notes, read.get("expression", ""))
        if noted and mode != "prompt":
            read = dict(read, expression=words)
        expr = asked if noted else match_expression(prompt if mode == "prompt" else read.get("expression"))
        if expr and expr in angles:
            used.append(expr)
        else:
            expr = None

        # 3. pictures for H3: the character angles and the tagged references. The inspiration photo itself is NOT given to
        #    H3 (it would copy it / swap the person into it); it only reaches H3 as the description from step 1.
        pics, n = [], 0
        for k in used:
            pics.append(_load(angles[k]))
        char_nums = list(range(n + 1, n + len(used) + 1))
        n += len(used)
        ref_nums = []
        for r, t in zip(refs, ref_imgs):
            show, how = TAGS[r["tag"]][1], TAGS[r["tag"]][2]
            if not show:
                ref_nums.append(None)
                continue
            pil, _, _ = hide_person(_to_pil(t), how)
            pics.append(_from_pil(pil))
            n += 1
            ref_nums.append(n)

        text = self.write_prompt(mode, prompt, notes, read, refs, used, char_nums, ref_nums, turn)
        if expr:
            text += " " + expr_line(char_nums[used.index(expr)], expr)
        sl = scale_line(list(zip(char_nums, used)), framing, headless)
        if sl:
            text += " " + sl
        if scene is not None and (aspect == "photo" or aspect not in ASPECTS):
            w, h = _canvas_like(scene, AREA)
        else:
            aw, ah = ASPECTS.get(aspect) or (4, 5)
            k = (AREA / (aw * ah)) ** 0.5
            w, h = max(32, round(aw * k / 32) * 32), max(32, round(ah * k / 32) * 32)

        from comfy_extras.nodes_minimax_h3 import MiniMaxH3ImageConditioning
        out = MiniMaxH3ImageConditioning.execute(clip=clip, prompt=text, width=w, height=h, vae=vae,
                                                 images={f"image_{i}": p for i, p in enumerate(pics)})
        positive, latent = out[0], out[1]
        negative = nodes.ConditioningZeroOut().zero_out(positive)[0]
        pbar.update(1)
        imgs = []
        for i in range(generations):
            comfy.model_management.throw_exception_if_processing_interrupted()
            seed = random.randint(0, 2**50)
            samples = nodes.common_ksampler(model, seed, SAMPLER["steps"], SAMPLER["cfg"], SAMPLER["sampler_name"],
                                            SAMPLER["scheduler"], positive, negative, latent, denoise=1.0)[0]
            imgs.append(nodes.VAEDecode().decode(vae, samples)[0][:1])
            pbar.update(1)
        info = {"used": used, "expression": expr, "framing": framing, "head": head, "turn": turn, "body": body, "size": [w, h],
                "read": read, "prompt": text}
        print(f"[GhostAI] content: {json.dumps({k: v for k, v in info.items() if k not in ('read', 'prompt')})}")
        return {"ui": {"gx_content": [info]}, "result": (torch.cat(imgs, 0), text)}

    # ---- From image: the photo is recreated (img2img) with the character, never swapped (ghostai_recreate.py)
    def run_recreate(self, model, clip, vae, pe_name, angles, scene, refs, ref_imgs, notes, generations, closeness,
                     aspect="photo"):
        from . import ghostai_recreate as R
        pbar = comfy.utils.ProgressBar(1 + 2 * generations if aspect not in (None, "photo") else 1 + generations)
        headless = {k for k, v in angles.items() if k.startswith("body_") and k != "body_front" and neck_down(v)}
        intro, keys = [], []
        for i, r in enumerate(refs):
            num = i + 2
            what = R.TAGS[r["tag"]][0] if r["tag"] != "custom" else f'what the user asks for: "{r.get("note", "")}"'
            intro.append(f"<Picture {num}> is a reference for its {R.TAG_LABEL[r['tag']].lower()}.")
            keys.append(f'"ref{i + 1}": from <Picture {num}> describe only {what}'
                        + (f' (user note: "{r["note"]}")' if r.get("note") and r["tag"] != "custom" else ""))
        read = R.read_photo(_enhancer(pe_name), [scene] + ref_imgs, _parse_json, " ".join(intro),
                            "".join(f",\n{k}" for k in keys))
        pbar.update(1)
        comfy.model_management.throw_exception_if_processing_interrupted()
        # the character angles that match the shot (head turn measured when possible)
        scene_pil = _to_pil(scene)
        boxes = _faces(scene_pil)
        turn = head_turn(scene_pil, boxes[0] if boxes else None)
        framing = read.get("framing", "upper body")
        framing = framing if framing in ("face", "upper body", "full body") else "upper body"
        head, body = _norm_dir(read.get("head")), _norm_dir(read.get("body"))
        if turn is not None:
            head = turn_to_dir(turn)
        used = pick_angles(set(angles), framing, head, body, headless)
        used = ["face_front"] + [k for k in used if k != "face_front"]
        if BODY_FIRST and framing != "face":
            used = body_first(used, headless)
        # the character's own version of the photo's expression (a note like "laughing" wins over the photo: its
        # description then replaces the photo's, or the photo's closed smile would win over the note)
        noted, asked, words = note_expression(notes, read.get("expression"))
        if noted:
            read = dict(read, expression=words)
            expr = asked
        else:
            expr = match_expression(read.get("expression"))
        if expr and expr in angles:
            used.append(expr)
        else:
            expr = None
        char_pics = [_load(angles[k]) for k in used]
        extra, nums = [], []
        for r, t in zip(refs, ref_imgs):
            _, show, how, _ = R.TAGS[r["tag"]]
            if not show:
                nums.append(None)
                continue
            pil, _, _ = hide_person(_to_pil(t), how)
            extra.append(_from_pil(pil))
            nums.append(len(used) + len(extra))
        # the new frame: a frame of another shape is made in two steps (the corner blur, 2026-12-07): the shot is first
        # rendered at the photo's own shape, as with *Photo*, then widened to the new frame (R.extend paints only the
        # strips it adds). The pose guide is never padded any more.
        w, h = _canvas_like(scene, AREA)   # the photo's shape at ~4 MP, H3's native size
        wide = None
        if aspect in ASPECTS and aspect != "photo":
            aw, ah = ASPECTS[aspect]
            k = (AREA / (aw * ah)) ** 0.5
            W2, H2 = max(32, round(aw * k / 32) * 32), max(32, round(ah * k / 32) * 32)
            sw, sh = scene.shape[2], scene.shape[1]
            if abs((W2 / H2) - (sw / sh)) > 0.04:
                if W2 / H2 > sw / sh:   # wider: same height, more to the left and right
                    w, h = min(W2, max(32, round(H2 * sw / sh / 32) * 32)), H2
                    where = "wider, showing more of the place to the left and right"
                else:                   # taller: same width, more above and below
                    w, h = W2, min(H2, max(32, round(W2 * sh / sw / 32) * 32))
                    where = "taller, showing more of the place above and below"
                wide = (W2, H2, where)
            else:
                w, h = W2, H2
        light_num, figure, pad = None, False, ""
        if R.LIGHT_REF and not any(r["tag"] == "lighting" for r in refs):
            # the photo itself with the person turned into a grey figure: H3 sees the real light and place, and the
            # pose and size of the person (a loose blob let H3 straighten the pose and enlarge the head). Close-ups keep
            # the loose blob: there the figure fills the frame and H3 zoomed out (tested 2026-12-07)
            if GUIDE == "figure" and framing != "face":
                guide_pil, figure = pose_guide(scene_pil)
            else:
                guide_pil = hide_body(scene_pil)
            extra.append(_from_pil(guide_pil))
            light_num = len(used) + len(extra)
        ref_text = [(read.get(f"ref{i + 1}") or "").strip().rstrip(".") for i in range(len(refs))]
        import hashlib
        face_ref = char_pics[used.index("face_front")] if "face_front" in used else char_pics[0]
        key = hashlib.sha1(np.ascontiguousarray((face_ref[0, ::8, ::8].numpy() * 255).astype(np.uint8)).tobytes()).hexdigest()
        body_ref = None
        if angles.get("body_front"):   # tattoos and marks below the neck (see R.BODY_MARKS); the cache key covers both
            body_ref = char_pics[used.index("body_front")] if "body_front" in used else _load(angles["body_front"])
            key = "body:" + key + ":" + hashlib.sha1(np.ascontiguousarray(
                (body_ref[0, ::8, ::8].numpy() * 255).astype(np.uint8)).tobytes()).hexdigest()
        words = R.character_words(_enhancer(pe_name), face_ref, key, _parse_json, body_ref)
        text = R.recreate_prompt(read, list(range(1, len(used) + 1)), [LABELS[k].lower() for k in used], refs, nums,
                                 ref_text, (notes or "").strip(), words.get("hair", ""), words.get("marks", ""),
                                 light_num, figure=figure, pad=pad)
        if expr:
            text += " " + expr_line(used.index(expr) + 1, expr)
        sl = scale_line([(i + 1, k) for i, k in enumerate(used)], framing, headless)
        if sl:
            text += " " + sl
        imgs = R.build(model, clip, vae, char_pics, w, h, extra, text, generations, pbar)
        head_fit = []
        if boxes:   # a take with a head clearly bigger than the photo's is shrunk to it (R.fit_head)
            x1, y1, x2, y2 = boxes[0]
            pw, ph = scene_pil.size
            imgs, head_fit = R.fit_head(model, clip, vae, imgs, ((y2 - y1) / ph, (x1 + x2) / 2 / pw, (y1 + y2) / 2 / ph),
                                        lambda p: (_faces(p) or [None])[0],
                                        R.extend_line("a little wider, showing a little more of the place all around",
                                                      read.get("background", ""), read.get("lighting", "")))
        if wide:
            imgs = R.extend(model, clip, vae, imgs, wide[0], wide[1],
                            R.extend_line(wide[2], read.get("background", ""), read.get("lighting", "")), pbar=pbar)
            w, h = wide[0], wide[1]
        imgs = R.tone_match(imgs, scene)
        info = {"size": [w, h]}
        info.update({"used": used, "expression": expr, "aspect": aspect, "mode": "recreate", "framing": framing, "head": head, "turn": turn,
                     "figure": figure, "head_fit": head_fit, "read": read,
                     "prompt": text})
        print(f"[GhostAI] content: {json.dumps({k: v for k, v in info.items() if k not in ('read', 'prompt')})}")
        return {"ui": {"gx_content": [info]}, "result": (imgs, text)}

    # ---- step 1: the enhancer reads the photos
    def read(self, pe_name, scene, refs, ref_imgs):
        from comfy_extras.nodes_textgen import TextGenerateV2
        images, intro, keys = {}, [], []
        if scene is not None:
            images["image1"] = scene
        base = 1 if scene is not None else 0
        for i, (r, t) in enumerate(zip(refs, ref_imgs)):
            num = base + i + 1
            images[f"image{num}"] = t
            what = TAGS[r["tag"]][0] if r["tag"] != "custom" else f'what the user asks for: "{r.get("note", "")}"'
            intro.append(f"<Picture {num}> is a reference for its {TAG_LABEL[r['tag']]}.")
            keys.append(f'"ref{i + 1}": from <Picture {num}> describe only {what}'
                        + (f' (user note: "{r["note"]}")' if r.get("note") and r["tag"] != "custom" else ""))
        if scene is not None:
            task = READ_TASK.format(ref_intro=(" " + " ".join(intro)) if intro else "",
                                    ref_keys="".join(f",\n{k}" for k in keys))
        else:
            task = ("Describe parts of photos for an image prompt. " + " ".join(intro).replace("<Picture", "<Picture") +
                    "\nNever describe who a person is (face, eye colour, skin tone, body size). Return one JSON object "
                    "with these keys (strings):\n" + ",\n".join(keys))
        out = TextGenerateV2.execute(
            clip=_enhancer(pe_name), prompt=task, max_length=16384, thinking=True, use_default_template=True,
            system_prompt=READ_SYSTEM, images=images,
            sampling_mode={"sampling_mode": "on", "temperature": 0.6, "top_k": 20, "top_p": 0.95, "min_p": 0.0,
                           "repetition_penalty": 1.0, "presence_penalty": 0.0, "seed": random.randint(0, 2**31)})
        d = _parse_json(out[0])
        if not d:
            print(f"[GhostAI] content: could not read the enhancer's answer: {str(out[0])[:400]}")
        return {k: (v if isinstance(v, str) else json.dumps(v)) for k, v in d.items()}

    @staticmethod
    def guess_from_prompt(p):
        p = (p or "").lower()
        framing = ("face" if re.search(r"\b(close[- ]?up|headshot|portrait of (her|his|the) face|face only)\b", p)
                   else "full body" if re.search(r"\b(full[- ]?body|head to toe|standing|walking|whole body|outfit)\b", p)
                   else "upper body")
        head = ("back" if re.search(r"\b(from behind|back view|from the back)\b", p)
                else "profile left" if re.search(r"\b(profile|side view)\b", p) else "front")
        return framing, head, head

    # ---- step 3: the H3 prompt
    def write_prompt(self, mode, user_prompt, notes, read, refs, used, char_nums, ref_nums, turn):
        P = _labels(char_nums)
        views = ", ".join(LABELS[k].lower() for k in used)
        s = [f"{P} show the same person in plain studio reference shots ({views}). Use them only for who this person is: "
             f"their face and facial features, eye colour, skin tone and skin texture, their hairstyle, hair length and "
             f"hair colour, and their body shape and proportions. Ignore the studio backdrop, the studio lighting and "
             f"the clothes in {P}."]
        over = {r["tag"]: (r, num) for r, num in zip(refs, ref_nums)}
        ref_text = {r["tag"]: read.get(f"ref{i + 1}", "") for i, r in enumerate(refs)}
        clean = lambda t: (t or "").strip().rstrip(".")

        def from_ref(tag, what):  # "<what> exactly as in <Picture N>: <description>" for a tagged reference
            r, num = over[tag]
            desc = clean(ref_text.get(tag, ""))
            src = f" exactly as {'the person ' if tag == 'pose' else ''}in <Picture {num}>" if num else ""
            return f"{what}{src}{': ' + desc if desc else ''}."

        if mode == "recreate":
            kind = clean(read.get("camera")) or "a real photo"
            s.append(f"A new, real photograph of this person. The kind of photo: {kind}.")
            if read.get("composition"):
                s.append(f"Composition: {clean(read['composition'])}.")
            if "pose" in over:
                s.append(from_ref("pose", "Pose"))
            elif read.get("pose"):
                s.append(f"Pose: {clean(read['pose'])}.")
            if turn is not None:
                s.append(f"Their head is {turn_words(turn)}.")
            if "outfit" in over:
                s.append(from_ref("outfit", "Outfit") + " Nothing added, removed or changed.")
            elif read.get("outfit"):
                s.append(f"Outfit: {clean(read['outfit'])}.")
            for tag, what in (("background", "Setting"), ("lighting", "Lighting")):
                if tag in over:
                    s.append(from_ref(tag, what))
                elif read.get(tag):
                    s.append(f"{what}: {clean(read[tag])}.")
            if read.get("others"):
                s.append(f"Other people: {clean(read['others'])}.")
        else:
            up = user_prompt.strip()
            s.append(f"A new, real photograph of this person: {up}{'' if up.endswith(('.', '!', '?')) else '.'}")
            for tag, what in (("pose", "Pose"), ("outfit", "Outfit"), ("background", "Background"), ("lighting", "Lighting")):
                if tag in over:
                    s.append(from_ref(tag, what))
        expr = ref_text.get("expression") if "expression" in over else read.get("expression", "")
        if expr:
            s.append(f"Facial expression and head tilt: {expr.rstrip('.')}.")
        for tag in ("hair", "accessories"):
            if tag in over:
                r, num = over[tag]
                s.append(f"Their {TAG_LABEL[tag]}: as in <Picture {num}>{': ' + ref_text[tag] if ref_text.get(tag) else ''}."
                         + (" Keep this person's own face." if tag == "hair" else ""))
        if "custom" in over:
            r, num = over["custom"]
            s.append(f"From <Picture {num}> take {r.get('note') or 'what it shows'}"
                     f"{': ' + ref_text['custom'] if ref_text.get('custom') else ''}. Never take the face of anyone in it.")
        for tag, (r, num) in over.items():
            if r.get("note") and tag != "custom":
                s.append(f"About the {TAG_LABEL[tag]}: {r['note']}.")
        s.append(f"Their body shape and proportions come from {P}"
                 + (", with the clothes fitted naturally to that body." if mode == "recreate" or "outfit" in over else ".")
                 + " Not a studio shot unless the description says so.")
        if notes:
            s.append(notes if notes.endswith(".") else notes + ".")
        s.append("Natural, realistic skin texture.")
        return " ".join(x.strip() for x in s if x and x.strip())

    @classmethod
    def IS_CHANGED(cls, **kw):
        return float("nan")  # always a new render (new seeds)


NODE_CLASS_MAPPINGS = {"GhostAIContent": GhostAIContent}
NODE_DISPLAY_NAME_MAPPINGS = {"GhostAIContent": "GhostAI Content Generator"}
