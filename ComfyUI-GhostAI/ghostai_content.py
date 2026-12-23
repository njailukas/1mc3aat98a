"""GhostAI Content Generator: your saved character (from the Character Sheet) in any real photo, with MiniMax H3.

The 27B enhancer reads the photo in words (camera, framing, pose, expression, outfit, place, light) and H3 makes a whole
new photo of the character from that description, with the character's angles as references and the photo as a pose
and light guide (ghostai_recreate.py). The character's face, hair, marks and body come from their references, the
rest from the photo. This Rebuild replaced the character swap on 2026-12-14 (a swap kept the photo person's build);
Playground and From prompt were removed the same day."""
import ctypes
import sys
import json
import math
import os
import re

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

import comfy.model_management
import comfy.utils
import folder_paths
import nodes

from .ghostai_nodes import _load
from .ghostai_sheet import EXPRESSIONS, LABELS, _canvas_like, _from_pil, _to_pil

HERE = os.path.dirname(os.path.abspath(__file__))
# H3 Image is native at about 16 MP (ComfyUI's own H3 template). At 4 MP (2048 x 2048, used until 2026-12-10) skin
# came out waxy with a smeared, crackled texture and hair had a crunchy, frizzy edge; at 16 MP the same seed gives real
# pores, single hairs and lashes and a plain phone-photo look. It costs about 3x the time per take (~110 s vs ~37 s
# on a 24 GB card).
AREA = 4096 * 4096
DIRS = ["front", "three-quarter left", "profile left", "three-quarter right", "profile right", "back",
        "three-quarter back left", "three-quarter back right"]
FACE_FOR = {"front": ["face_front"], "three-quarter left": ["face_3q_left", "face_profile_left"],
            "profile left": ["face_profile_left", "face_3q_left"], "three-quarter right": ["face_3q_right", "face_profile_right"],
            "profile right": ["face_profile_right", "face_3q_right"],
            "back": ["head_back", "face_profile_left", "face_profile_right"],  # head_back: the hair from behind
            # seen from behind with the face turned away (2026-12-16): the Character Sheet's 3/4 back views, else the
            # back of the head and the profile on that side
            "three-quarter back left": ["face_3q_back", "head_back", "face_profile_left"],
            "three-quarter back right": ["face_3q_back_right", "head_back", "face_profile_right"]}
BODY_FOR = {"front": ["body_front"], "three-quarter left": ["body_3q_left", "body_side_left", "body_front"],
            "profile left": ["body_side_left", "body_3q_left", "body_front"],
            "three-quarter right": ["body_3q_right", "body_side_right", "body_front"],
            "profile right": ["body_side_right", "body_3q_right", "body_front"], "back": ["body_back", "body_front"],
            "three-quarter back left": ["body_3q_back", "body_back", "body_side_left", "body_front"],
            "three-quarter back right": ["body_3q_back_right", "body_back", "body_side_right", "body_front"]}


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
    if re.search(r"tongue (is |clearly |slightly |just )?(stick|poking|out\b)|(stick|poking)\w* (the |her |his |their )?"
                 r"(tip of the )?tongue|tongue[- ]out", t) and not re.search(r"\bno (\w+ (or|and) )?tongue|tongue (is )?(not|hidden)", t):
        return "expr_tongue"
    if re.search(r"\blaugh", t):
        return "expr_laugh"
    if re.search(r"surpris|astonish|shocked|amazed|\bgasp|mouth (open )?in (a |an )?(small |round )*.?o\b", t):
        return "expr_surprised"
    if re.search(r"sulk|sad\b|frown|scrunch|squint|grimac|disgust|lower lip (is )?(pushed|jutt|stick)|corners? (of the mouth )?"
                 r"(turned |pulled )?down|\bwink", t):   # a face the kept pictures don't have: its words only
        return None
    if re.match(r"\s*(the expression is |a |an |it is )?(neutral|relaxed|calm|serious|blank|resting)\b", t):
        return None
    if re.search(r"\bpout|kiss|pursed|puckered", t) and not re.search(r"slight(ly)? (pout|purs)|gently pursed", t):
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


# The 27B names the expression's type itself (DEEP_TASK "expression_type", 2026-12-16): a keyword search of its words
# turned a sulky lower-lip pout and a squint against the sun into the kiss pout, and a shocked open mouth with the
# tongue visible inside into tongue out. "other" (anything not exactly one of the kept faces) shows no kept picture:
# the face is then made from the words alone.
TYPE_KEY = {"soft smile": "expr_soft_smile", "big smile": "expr_big_smile", "laughing": "expr_laugh", "smirk": "expr_smirk",
            "kiss pout": "expr_pout", "sultry": "expr_sultry", "surprised": "expr_surprised", "tongue out": "expr_tongue",
            "neutral": None, "other": None}


def read_expression(read):
    """(kept expression key or None, the type the 27B named or "") for a photo read."""
    typ = re.sub(r"[^a-z ]", "", str((read or {}).get("expression_type") or "").lower()).strip()
    if typ in TYPE_KEY:
        return TYPE_KEY[typ], typ
    return match_expression((read or {}).get("expression")), ""


# Said when no kept picture fits (or the face is more than a kept picture shows): the reference shots are calm faces,
# and H3 drifted back to them or to a stock smile.
EXPR_OWN = ("Their face makes exactly the facial expression described above, feature by feature and just as strong: the "
            "same eyebrows, eyes, nose, cheeks, mouth corners, lips, teeth and tongue; never softened into a calm or "
            "neutral face, never turned into a smile or a kiss pout unless described as one. The reference shots show "
            "only who they are, not this expression.")


# A sulky pout (lower lip pushed out, corners down) came out as a kiss: "pout" pulls H3 to puckered lips. Said when
# the read describes one.
_SULKY = re.compile(r"sulk|sad|unimpress|corners? of the mouth (are )?(turned |pulled )?(slightly )?down|lower lip (is )?pushed (out|up)", re.I)
SULKY_LINE = ("It is a sulky pout, not a kiss: the lower lip pushed out and up against the upper lip, the lips flattened and "
              "pressed together, the corners of the mouth pulled DOWN, the chin pushed up a little; the lips are not "
              "puckered, rounded or pushed forward into a ring, and there is no kissing shape at all.")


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
PE_DEFAULT = "qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors"   # the photo reader the workflow is tuned for


def _enhancer(name):
    key = ("pe", name)
    if key not in _CACHE:
        _CACHE[key] = nodes.CLIPLoader().load_clip(name, "minimax", "default")[0]
    return _CACHE[key]


_READS = {}


def _read_photo_cached(pe, pe_key, scene):
    """The photo reader's reading of the photo, kept per reader and photo (the same photo again reads instantly)."""
    from . import ghostai_recreate as R
    import hashlib
    key = pe_key + ":" + hashlib.sha1(np.ascontiguousarray((scene[0, ::4, ::4, :3].cpu().numpy() * 255).astype(np.uint8)).tobytes()).hexdigest()
    if key not in _READS:
        read = R.read_photo(pe, [scene], _parse_json)
        if not read:
            return read
        if len(_READS) > 32:
            _READS.clear()
        _READS[key] = read
    return _READS[key]


def _face_model():
    if "yolo" not in _CACHE:
        from ultralytics import YOLO
        _CACHE["yolo"] = YOLO(os.path.join(folder_paths.models_dir, "ultralytics", "bbox", "face_yolov8m.pt"))
    return _CACHE["yolo"]


def _faces(pil, conf=0.3):
    """Face boxes (x1, y1, x2, y2), biggest first."""
    try:
        r = _face_model().predict(pil, conf=conf, verbose=False)[0]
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
            for name in (("libGLdispatch.so.0", "libEGL.so.1", "libGLESv2.so.2") if sys.platform.startswith("linux") else ()):  # bundled for Linux pods without them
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


POSE_URL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task"
POSE_SHA256 = "64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b"


def _pose_model():
    """MediaPipe's pose model (30 MB, finds the person's outline for the pose guide). Used from the pack's models/ folder
    when it's there; otherwise downloaded once from Google, checked against its checksum, and kept in ComfyUI's models/
    folder (which a RunPod volume keeps between sessions)."""
    path = os.path.join(HERE, "models", "pose_landmarker_heavy.task")
    if os.path.isfile(path):
        return path
    path = os.path.join(folder_paths.models_dir, "ghostai", "pose_landmarker_heavy.task")
    if os.path.isfile(path):
        return path
    import hashlib
    import urllib.request
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".part"
    print("[GhostAI] downloading the pose model (30 MB, once)...")
    h = hashlib.sha256()
    with urllib.request.urlopen(POSE_URL, timeout=60) as r, open(tmp, "wb") as f:
        while True:
            b = r.read(1 << 20)
            if not b:
                break
            h.update(b)
            f.write(b)
    if h.hexdigest() != POSE_SHA256:
        os.remove(tmp)
        raise RuntimeError("the downloaded pose model did not match its checksum")
    os.replace(tmp, path)
    return path


def _segmenter():
    """MediaPipe pose landmarker with a person mask (optional)."""
    if "seg" not in _CACHE:
        _CACHE["seg"] = None
        try:
            _landmarker()  # loads the bundled GL libs
            from mediapipe.tasks.python import BaseOptions, vision
            opts = vision.PoseLandmarkerOptions(base_options=BaseOptions(
                model_asset_path=_pose_model()),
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


def person_masks(pil):
    """(main, others): 0/1 uint8 masks of the photo's people at its own size (the main person with a head-sized ellipse
    around their face, as hair is often missed), or (None, []) when the pose model finds no one."""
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
        return None, []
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
    return main, masks[1:]


# The take check: a face must be found (at this confidence) within FACE_NEAR face sizes of the photo's face, and its head
# no more than R.HEAD_TOLERANCE bigger than the photo's; otherwise the take is rendered again once (R.head_judge).
FACE_CONF = 0.5
FACE_NEAR = 1.5
# Sampler (2026-12-14): euler_ancestral, like the Onyx H3 text-to-image workflow; same speed as euler.
SAMPLER = "euler_ancestral"


# Headwear (2026-12-14): a headscarf in the photo was drawn half around the character's own bob. The read names
# headwear only in its own key and the prompt gets one line about it: by default it is taken off (the character's own
# hair shows, as in the references); a note that names it keeps it, a note that says "no ..." drops it.
_HEAD_ITEMS = (r"hat|cap|beanie|hood|scarf|headscarf|head ?scarf|head ?wrap|wrap|turban|bandana|headband|hair ?clips?|"
               r"durag|hijab|headwear|head covering")
_HEAD_NO = re.compile(r"(no|without|remove|take off|off|lose|drop)[^.,;]{0,25}(" + _HEAD_ITEMS + r")", re.I)
_HEAD_ANY = re.compile(r"(" + _HEAD_ITEMS + r")", re.I)


def headwear_line(headwear, notes):
    """The prompt line about what is worn on the head ("" when nothing is)."""
    hw = (headwear or "").strip().rstrip(".")
    if not hw or hw.lower() in ("none", "nothing", "no"):
        return ""
    if notes and _HEAD_ANY.search(notes) and not _HEAD_NO.search(notes):
        return f"On their head: {hw}. It is worn exactly as described, over their own hair."
    return ("Nothing is worn on the head: no hat, cap, scarf, wrap, hood or band of any kind, and nothing of one hangs "
            "beside the head or over the shoulders; their own hair is fully visible.")


def _dbg_reset():
    """Development only: empties output/ghostai_debug/ at the start of a run (when that folder exists)."""
    d = os.path.join(folder_paths.get_output_directory(), "ghostai_debug")
    if os.path.isdir(d):
        for f in os.listdir(d):
            try:
                os.remove(os.path.join(d, f))
            except OSError:
                pass


def _dbg(name, obj):
    """Development only: the photo read and the prompt are written to output/ghostai_debug/ when that folder exists;
    otherwise nothing happens."""
    d = os.path.join(folder_paths.get_output_directory(), "ghostai_debug")
    if not os.path.isdir(d):
        return
    try:
        p = os.path.join(d, name)
        if isinstance(obj, str):
            open(p, "w").write(obj)
        else:
            json.dump(obj, open(p, "w"), indent=1)
    except Exception as e:
        print(f"[GhostAI] debug dump {name} failed: {e}")


OUT_MIN_AREA = 2048 * 2048   # ~4 MP: most saved photos are ~0.7 MP (736 px wide), too small to post


def out_size(pw, ph, w, h):
    """The size a result is handed back at: the photo's own size (it is a recreation of that photo), but at least
    ~4 MP and at most the render (w x h)."""
    s = min(1.0, max(math.sqrt(OUT_MIN_AREA / (w * h)), math.sqrt(pw * ph / (w * h))))
    return max(32, round(w * s)), max(32, round(h * s))


def pose_guide(pil):
    """The photo with the main person replaced by a flat grey figure of their own outline (grown a little, soft edge):
    H3 sees exactly where the person is, their pose and how big their head and body are in the frame, but not who
    they are, their clothes or their exact body shape. Other people become loose grey blobs. Returns (image, True),
    or (hide_body(pil), False) when no person is found."""
    import cv2
    main, others = person_masks(pil)
    if main is None:
        return hide_body(pil), False
    H, W = main.shape
    k = max(3, int(FIGURE_GROW * max(W, H)))
    disk = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))
    main = cv2.morphologyEx(main, cv2.MORPH_CLOSE, disk(2 * k + 1))
    main = cv2.dilate(main, disk(k))
    full = main
    for m in others:  # anyone else: a loose blob, as before
        pts = cv2.findNonZero(m)
        if pts is not None:
            blob = np.zeros_like(m)
            cv2.fillConvexPoly(blob, cv2.convexHull(pts), 1)
            full = np.maximum(full, cv2.dilate(blob, disk(4 * k)))
    mask = Image.fromarray(full * 255).filter(ImageFilter.GaussianBlur(max(1.5, k * 0.35)))
    grey = Image.new("RGB", pil.size, (128, 128, 128))
    return Image.composite(grey, pil.convert("RGB"), mask), True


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

    if "back" in head:   # from behind, straight or turned away: the body's own back view when it is one too
        bdir = body if "back" in body else head
        out += [k for k in (first(BODY_FOR[bdir]) if framing != "face" else None, "face_front",
                            first(FACE_FOR[head])) if k and k in have and k not in out]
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


# What the Character Sheet keeps (2026-12-22, "whatever is in the character sheet I want in the content generator"):
# the details read from the face front (glasses, piercings, tied hair: ghostai_sheet.read_worn) and the sheet's Always
# keep notes. Before, a character's glasses were left out of every dataset image. They come from the character's
# character.json; a character made here without the sheet gets the face front read once the same way (saved there too,
# so the sheet then uses the same words).

def sheet_details(name, face, reader):
    """(read from the face front, Always keep notes) of the character, from output/characters/<name>/character.json."""
    from . import ghostai_sheet as SH
    d = os.path.join(SH.characters_dir(), SH.safe_name(name)) if name else ""
    p = os.path.join(d, "character.json") if d else ""
    try:
        meta = json.load(open(p)) if p and os.path.exists(p) else {}
    except (OSError, ValueError):
        meta = {}
    worn = ""
    if SH.AUTO_WORN:
        fid = SH._hash(face)
        if meta.get("worn_for") == fid:
            worn = meta.get("worn", "")
        else:
            worn = SH.read_worn(face, reader)
            print(f"[GhostAI] content: worn on the face (from the face front): {worn or 'none'}")
            if d and os.path.isdir(d):
                meta.update(worn=worn, worn_for=fid)
                try:
                    json.dump(meta, open(p, "w"), indent=2)
                except OSError:
                    pass
    return worn, SH._sentence(meta.get("notes", ""))


class GhostAIContent:
    @classmethod
    def INPUT_TYPES(cls):
        # the models are ComfyUI's own visible loader nodes (2026-12-14, like the free pack): Load Diffusion Model ->
        # Load LoRA · realism -> model, Load CLIP, Load VAE, and the Seed node
        return {"required": {
            "model": ("MODEL", {"tooltip": "MiniMax H3 (through Load LoRA · realism): makes the new photo of your character."}),
            "clip": ("CLIP", {"tooltip": "The MiniMax H3 text encoder (Load CLIP, type minimax)."}),
            "vae": ("VAE", {"tooltip": "The MiniMax H3 VAE."}),
            "noise": ("NOISE", {"tooltip": "The Seed node: a new seed for every image (the panel gives each photo of a batch its own)."}),
            "prompt_enhancer": (folder_paths.get_filename_list("text_encoders"),
                                {"default": PE_DEFAULT,
                                 "tooltip": "Used only when no Photo reader loader is wired into 'reader' (workflows saved "
                                            "before 2026-12-22)."}),
            "character": ("STRING", {"default": "{}", "tooltip": "Set by the panel: the character's name and its angles."}),
            "scene_image": ("STRING", {"default": "", "tooltip": "Set by the panel: the photo to recreate with your character."}),
            # (the panel no longer offers notes since 2026-12-14: kept so saved workflows keep their widget order)
            "notes": ("STRING", {"default": "", "tooltip": "Not used by the panel any more."}),
            "generations": ("INT", {"default": 1, "min": 1, "max": 4}),
        }, "optional": {
            "dataset": ("STRING", {"default": "", "tooltip": "Set by the panel: captions on, the trigger word, and whether "
                        "new images go straight into the LoRA dataset. Empty: no captions."}),
            "reader": ("CLIP", {"tooltip": "The photo reader (Load CLIP · Photo reader): reads each photo (pose, outfit, "
                       "place, light), the character's hair and marks, and writes the dataset captions. Default: the 27B "
                       "MiniMax H3 prompt enhancer. It has to understand images."}),
        }, "hidden": {"unique_id": "UNIQUE_ID"}}

    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("images", "prompt")
    FUNCTION = "run"
    CATEGORY = "GhostAI"
    DESCRIPTION = "Any real photo recreated with your character: same pose, outfit, place and light, your character's own face and body (MiniMax H3)."

    def run(self, model, clip, vae, noise, prompt_enhancer, character, scene_image, notes, generations, dataset="",
            reader=None, unique_id=None, **_):
        try:
            char = json.loads(character or "{}")
        except ValueError:
            char = {}
        angles = {k: v for k, v in (char.get("angles") or {}).items() if k in LABELS and v}
        if "face_front" not in angles:
            raise ValueError("GhostAI Content: pick a character (or upload its Face front) first.")
        if not (scene_image or "").strip():
            raise ValueError("GhostAI Content: upload the photo to recreate with your character first.")
        seed = getattr(noise, "seed", None)
        if seed is None:
            import random
            seed = random.randint(0, 2**48)
        # the photo reader: the workflow's own loader when wired in (2026-12-22, "can I swap the Qwen 27B or is it
        # hardcoded?"), else the hidden prompt_enhancer setting of workflows saved before that
        if reader is not None:
            pe, pe_key = reader, f"reader{id(reader)}"
        else:
            pe, pe_key = _enhancer(prompt_enhancer), prompt_enhancer
        out = self.run_recreate(model, clip, vae, pe, pe_key, angles, _load(scene_image), (notes or "").strip(),
                                generations, seed=int(seed), name=str(char.get("name") or ""))
        from . import ghostai_dataset as D
        ds = D.dataset_settings(dataset, str(char.get("name") or ""))
        if ds and unique_id is not None:
            self.write_captions(out, pe, ds, scene_image, str(unique_id))
        return out

    def write_captions(self, out, pe, ds, scene_image, uid):
        """LoRA dataset batch: a caption for every take, from the finished image; the Gallery node of the same run saves
        them next to the takes in output/datasets/<character>/ (ghostai_dataset.py)."""
        from . import ghostai_dataset as D
        imgs, info = out["result"][0], out["ui"]["gx_content"][0]
        caps = []
        for i in range(imgs.shape[0]):
            comfy.model_management.throw_exception_if_processing_interrupted()
            cap = ""
            for seed in (i + 1, i + 1001):   # the 27B now and then answers with nothing: once more with another seed
                try:
                    cap = D.caption_image(pe, imgs[i:i + 1], ds.get("trigger"), _parse_json, seed=seed)
                except Exception as e:
                    print(f"[GhostAI] dataset: caption failed ({e})")
                if cap:
                    break
            if not cap:   # never a bare caption: the photo's own description (shot, pose, clothes, place, light)
                cap = D.caption(ds.get("trigger"), {"image": scene_image}, read=info.get("read"), framing=info.get("framing"))
            caps.append(cap)
        stem = re.sub(r"\s*\[(input|output|temp)\]$", "", os.path.basename(scene_image or ""))
        stem = re.sub(r"[^A-Za-z0-9]", "", os.path.splitext(stem)[0])[:8] or "photo"
        D.CAPTIONS[uid] = {"captions": caps, "preset": {"id": stem, "title": os.path.basename(scene_image or ""),
                                                        "shot": info.get("framing", ""), "image": scene_image}}
        info["captions"] = caps
        _dbg("captions.json", caps)


    def char_words(self, pe, angles, used, char_pics):
        """The character's hair and skin marks in words (R.character_words, cached by the face/body images)."""
        from . import ghostai_recreate as R
        import hashlib
        h8 = lambda t: hashlib.sha1(np.ascontiguousarray((t[0, ::8, ::8].numpy() * 255).astype(np.uint8)).tobytes()).hexdigest()
        face_ref = char_pics[used.index("face_front")] if "face_front" in used else char_pics[0]
        key, body_ref = h8(face_ref), None
        if angles.get("body_front"):   # tattoos and marks below the neck (see R.BODY_MARKS); the cache key covers both
            body_ref = char_pics[used.index("body_front")] if "body_front" in used else _load(angles["body_front"])
            key = "body:" + key + ":" + h8(body_ref)
        return R.character_words(pe, face_ref, key, _parse_json, body_ref)

    def char_build(self, pe, angles, used, char_pics, person):
        """The character's body in words (R.character_build, cached by the body front image); "" without a body front."""
        from . import ghostai_recreate as R
        import hashlib
        if not angles.get("body_front"):
            return ""
        body_ref = char_pics[used.index("body_front")] if "body_front" in used else _load(angles["body_front"])
        key = "build3:" + hashlib.sha1(np.ascontiguousarray((body_ref[0, ::8, ::8].numpy() * 255).astype(np.uint8)).tobytes()).hexdigest()
        try:
            return R.character_build(pe, body_ref, key, _parse_json, person)
        except Exception as e:  # a photo is never lost over this: without it the body comes from the pictures alone
            print(f"[GhostAI] content: body shape not read ({type(e).__name__}: {e})")
            return ""

    def pick_for(self, angles, framing, head, body, notes, expression, face_first=False):
        """The character angles for the shot and the expression shot that fits it: (used, expr)."""
        headless = {k for k, v in angles.items() if k.startswith("body_") and k != "body_front" and neck_down(v)}
        used = pick_angles(set(angles), framing, head, body, headless)
        if face_first:
            used = ["face_front"] + [k for k in used if k != "face_front"]
        if BODY_FIRST and framing != "face":
            used = body_first(used, headless)
        noted, asked, words = note_expression(notes, (expression or {}).get("expression") or "")
        expr = asked if noted else read_expression(expression)[0]
        if expr and expr in angles:
            used.append(expr)
        else:
            expr = None
        return used, expr, (words if noted else None), headless

    # ---- Rebuild (2026-12-14). The photo is read in words (pose, expression, outfit, place, light, camera) and a whole
    #      new photo is made of the character from that description, with the photo as a pose and light guide (its
    #      person as a flat grey figure). Nothing of the photo is pasted back: the character's body comes from their own
    #      references. A character swap (the photo kept, only its person painted again) kept the photo person's build,
    #      as the photo's clothes and pose are drawn around it; a reshape step could not fix that reliably.
    def run_recreate(self, model, clip, vae, pe, pe_key, angles, scene, notes, generations, seed=0, name=""):
        from . import ghostai_recreate as R
        _dbg_reset()
        scene_pil = _to_pil(scene)
        w, h = _canvas_like(scene, AREA)   # the photo's shape at H3's native size
        boxes = _faces(scene_pil)
        if not boxes and person_masks(scene_pil)[0] is None:   # checked first: no person, no 27B read wasted
            raise ValueError("GhostAI Content: no person found in the photo. Use a photo with one clearly visible person.")
        pbar = comfy.utils.ProgressBar(1 + generations)
        read = _read_photo_cached(pe, pe_key, scene)
        pbar.update(1)
        comfy.model_management.throw_exception_if_processing_interrupted()
        turn = head_turn(scene_pil, boxes[0] if boxes else None)   # measured when possible, the enhancer only guesses
        framing = read.get("framing", "upper body")
        framing = framing if framing in ("face", "upper body", "full body") else "upper body"
        head, body = _norm_dir(read.get("head")), _norm_dir(read.get("body"))
        if turn is not None and "back" not in head:   # a face found in a back view is only its edge: the read wins
            head = turn_to_dir(turn)
        # the character's own version of the photo's expression (a note like "laughing" wins over the photo: its
        # description then replaces the photo's, or the photo's closed smile would win over the note)
        used, expr, noted, headless = self.pick_for(angles, framing, head, body, notes, read, face_first=True)
        if noted:
            read = dict(read, expression=noted)
        char_pics = [_load(angles[k]) for k in used]
        # the photo with the person as a grey figure: H3 sees the real place and light, and the pose and size of the
        # person. Close-ups get the loose blob: there the figure fills the frame (tested 2026-12-07)
        if GUIDE == "figure" and framing != "face":
            guide_pil, figure = pose_guide(scene_pil)
        else:
            guide_pil, figure = hide_body(scene_pil), False
        extra, light_num = [_from_pil(guide_pil)], len(used) + 1
        words = self.char_words(pe, angles, used, char_pics)
        worn, kept = sheet_details(name, _load(angles["face_front"]), pe)
        keep = "; ".join(x for x in (worn, kept) if x)
        text = R.recreate_prompt(read, list(range(1, len(used) + 1)), [LABELS[k].lower() for k in used], notes,
                                 words.get("hair", ""), words.get("marks", ""), light_num, figure=figure,
                                 head=headwear_line(read.get("headwear"), notes), keep=keep,
                                 build="" if framing == "face" else self.char_build(pe, angles, used, char_pics,
                                                                                    words.get("person")))
        if expr:
            text += " " + expr_line(used.index(expr) + 1, expr)
        elif (read.get("expression") or "").strip():
            text += " " + EXPR_OWN
            ex = read.get("expression") or ""
            if _SULKY.search(ex) and re.search(r"pout|lower lip", ex, re.I):
                text += " " + SULKY_LINE
        sl = scale_line([(i + 1, k) for i, k in enumerate(used)], framing, headless)
        if sl:
            text += " " + sl
        text += " " + R.POSE_KEEP
        _dbg("read.json", read)
        _dbg("prompt.txt", text)
        head_fit, judge = [], None
        if boxes:   # a take with no face where the photo's face is, or a head clearly bigger than the photo's, is
            # rendered again (R.head_judge)
            PW, PH = scene_pil.size
            x1, y1, x2, y2 = boxes[0]
            judge = R.head_judge((y2 - y1) / PH, lambda p: _faces(p, conf=FACE_CONF), need_face=True,
                                 near=((x1 + x2) / 2 / PW, (y1 + y2) / 2 / PH, FACE_NEAR * max((x2 - x1) / PW, (y2 - y1) / PH)))
        imgs = R.build(model, clip, vae, char_pics, w, h, extra, text, generations, pbar,
                       seeds=[seed + 7919 * g for g in range(generations)], judge=judge,
                       retries=R.HEAD_RETRIES, tries=head_fit, sampler=SAMPLER)
        # handed back at the photo's own size (at least ~4 MP)
        fw, fh = out_size(scene.shape[2], scene.shape[1], w, h)
        if (fw, fh) != (w, h):
            imgs = comfy.utils.common_upscale(imgs.movedim(-1, 1), fw, fh, "lanczos", "disabled").movedim(1, -1).clamp(0, 1)
        info = {"keep": keep, "size": [fw, fh], "used": used, "expression": expr, "expression_type": read.get("expression_type", ""), "mode": "rebuild", "framing": framing, "head": head,
                "turn": turn, "figure": figure, "head_fit": head_fit, "read": read, "prompt": text}
        print(f"[GhostAI] content: {json.dumps({k: v for k, v in info.items() if k not in ('read', 'prompt')})}")
        return {"ui": {"gx_content": [info]}, "result": (imgs, text)}

    @classmethod
    def IS_CHANGED(cls, **kw):
        return float("nan")  # always a new render (new seeds)


NODE_CLASS_MAPPINGS = {"GhostAIContent": GhostAIContent}
NODE_DISPLAY_NAME_MAPPINGS = {"GhostAIContent": "GhostAI Content Generator"}
