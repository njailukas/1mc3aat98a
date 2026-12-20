"""GhostAI Free · Prompt to Image: your character (from photos you upload) in a new photo from your own prompt, for
MiniMax H3 at ~8 MP. The 27B prompt enhancer reads the optional outfit photo; the character's angles are picked for the
shot (face, upper body, full body; head direction) and go to H3 as references. The node outputs H3's conditioning and the
empty latent; the workflow's own nodes (Load LoRA, Seed, Sampler, VAE Decode) render it."""
import ctypes
import sys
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

from .ghostai_free_io import _load
from .ghostai_free_characters import EXPRESSIONS, LABELS, _canvas_like, _from_pil, _to_pil

HERE = os.path.dirname(os.path.abspath(__file__))
# The free pack renders at ~8 MP (2026-12-13): the Candid LoRA author's H3 size. On the same seed 16 MP gave
# the same look (same face, light and sharpness) in twice the time.
AREA = 2432 * 3264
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


# From prompt and Dataset takes: the From prompt render had no realism LoRA and no look line, so it came out glossier
# than From image. The "camera roll" line (2026-12-10) beat the older plain "real, unedited photograph" line at 16 MP on
# the same seed: a closer, arm's-length selfie framing and real skin (fine texture, freckles, a little redness, a faint
# sheen) instead of smooth, even skin.
PHOTO_LOOK = 'Deep phone-camera focus, natural skin texture with pores, slight noise in the shadows.'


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


class GhostAIFreePrompt:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "clip": ("CLIP", {"tooltip": "The MiniMax H3 text encoder (Load CLIP, type minimax)."}),
            "vae": ("VAE", {"tooltip": "The MiniMax H3 VAE: the character's photos go to H3 as reference latents too."}),
            "character": ("GHOSTAI_CHARACTER", {"tooltip": "From the GhostAI Character node."}),
            "frame": ("GHOSTAI_FRAME", {"tooltip": "From the GhostAI Frame node."}),
            "prompt_enhancer": (folder_paths.get_filename_list("text_encoders"),
                                {"default": "qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors"}),
            "references": ("STRING", {"default": "[]", "tooltip": "Set by the panel: the optional outfit photo."}),
            "prompt": ("STRING", {"default": "", "multiline": True}),
            "makeup": (list(MAKEUP), {"default": "everyday", "tooltip": "Everyday make-up on your character's face, or "
                                      "exactly as in their photos (Character Sheet faces are bare)."}),
        }, "hidden": {"unique_id": "UNIQUE_ID"}}

    RETURN_TYPES = ("CONDITIONING", "LATENT", "STRING")
    RETURN_NAMES = ("positive", "latent", "prompt")
    OUTPUT_TOOLTIPS = ("H3's conditioning: the photo description and your character's angles as references (into Basic Guider).",
                       "The empty picture at the Frame's size (into the sampler's latent_image).",
                       "The full photo description H3 gets.")
    FUNCTION = "run"
    CATEGORY = "GhostAI"
    DESCRIPTION = "Your character from your own prompt: the photo description and MiniMax H3's conditioning (free version)."

    def run(self, clip, vae, character, frame, prompt_enhancer, references, prompt, makeup="everyday", unique_id=None, **_):
        self.makeup = makeup
        return self._run((None, clip, vae), prompt_enhancer, character, references, prompt, "", frame, 0)

    def _run(self, models, prompt_enhancer, character, references, prompt, notes, aspect, generations):
        mode, ds = "prompt", None
        model, clip, vae = models
        try:
            char = json.loads(character or "{}")
        except ValueError:
            char = {}
        angles = {k: v for k, v in (char.get("angles") or {}).items() if k in LABELS and v}
        headless = {k for k, v in angles.items() if k.startswith("body_") and k != "body_front" and neck_down(v)}
        if "face_front" not in angles:
            raise ValueError("GhostAI: pick a character (or upload its Face front) first.")
        try:
            all_refs = [r for r in json.loads(references or "[]") if isinstance(r, dict) and r.get("image")]
        except ValueError:
            all_refs = []
        notes = (notes or "").strip()
        # From prompt: the optional outfit photo; a Character swap uses none (the photo's own outfit is kept)
        refs = [r for r in all_refs if r.get("tag") in ACTIVE_TAGS][:MAX_REFS]
        if mode == "prompt" and not (prompt or "").strip():
            raise ValueError("GhostAI: write a prompt first.")

        scene = None
        ref_imgs = [_load(r["image"]) for r in refs]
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
            if ds is not None:   # a preset says its shot and head direction itself
                preset = ds["preset"]
                framing = preset.get("shot") if preset.get("shot") in ("face", "upper body", "full body") else framing
                head = body = _norm_dir(preset.get("head") or head)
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

        # the photo description for H3; the look LoRA and the sampling are the workflow's own nodes (Load LoRA, Sampler)
        from . import ghostai_free_render as R
        # the character's skin marks (birthmarks, tattoos, freckles) and own hair in words, as the other modes do (Character
        # swap too): without them From prompt dropped a big birthmark in every take (2026-12-11). The hair line is left out
        # when the prompt asks for a hairstyle itself.
        words = self.char_words(prompt_enhancer, angles, used, pics[:len(used)])
        if not re.search(r"\b(hair|hairstyle|bun|ponytail|braids?|pigtails|bangs|fringe|updo|curls|bob|buzz ?cut)\b", prompt or "", re.I):
            text += " " + R.hair_line(words.get("hair", ""))
        elif words.get("hair"):   # only the colour and texture words ("Light blonde, straight hair"), never the style
            m = re.match(r"^(?:(?:the|this)\s+)?(?:(?:woman|man|person|girl|guy)\s+(?:has|wears|is wearing)\s+)?(.{3,80}?\bhair)\b",
                         words["hair"].strip(), re.I)
            if m:
                text += (f" Their hair colour and texture are their own, as in the reference shots: {m.group(1)}; the hairstyle"
                         " is the one in this description, not the one in the reference shots.")
        text += " " + R.marks_line(words.get("marks", ""))
        text += " " + makeup_line(getattr(self, "makeup", ""), words.get("person"))
        text = re.sub(r"\s{2,}", " ", text)
        text = f"{text.strip()} {PHOTO_LOOK}"
        pbar.update(1)
        positive, _, latent = R.h3_cond(clip, vae, text, w, h, pics)
        pbar.update(1)
        info = {"used": used, "expression": expr, "framing": framing, "head": head, "turn": turn, "body": body, "size": [w, h],
                "read": read, "prompt": text}
        print(f"[GhostAI] content: {json.dumps({k: v for k, v in info.items() if k not in ('read', 'prompt')})}")
        return {"ui": {"gx_content": [info]}, "result": (positive, latent, text)}

    def char_words(self, pe_name, angles, used, char_pics):
        """The character's hair and skin marks in words (R.character_words, cached by the face/body images)."""
        from . import ghostai_free_render as R
        import hashlib
        h8 = lambda t: hashlib.sha1(np.ascontiguousarray((t[0, ::8, ::8].numpy() * 255).astype(np.uint8)).tobytes()).hexdigest()
        face_ref = char_pics[used.index("face_front")] if "face_front" in used else char_pics[0]
        key, body_ref = h8(face_ref), None
        if angles.get("body_front"):   # tattoos and marks below the neck (see R.BODY_MARKS); the cache key covers both
            body_ref = char_pics[used.index("body_front")] if "body_front" in used else _load(angles["body_front"])
            key = "body:" + key + ":" + h8(body_ref)
        return R.character_words(_enhancer(pe_name), face_ref, key, _parse_json, body_ref)


    # ---- step 1: the enhancer reads the photos
    def read(self, pe_name, scene, refs, ref_imgs):  # scene: always None here
        from comfy_extras.nodes_textgen import TextGenerateV2
        images, intro, keys = {}, [], []
        base = 0
        for i, (r, t) in enumerate(zip(refs, ref_imgs)):
            num = base + i + 1
            images[f"image{num}"] = t
            what = TAGS[r["tag"]][0] if r["tag"] != "custom" else f'what the user asks for: "{r.get("note", "")}"'
            intro.append(f"<Picture {num}> is a reference for its {TAG_LABEL[r['tag']]}.")
            keys.append(f'"ref{i + 1}": from <Picture {num}> describe only {what}'
                        + (f' (user note: "{r["note"]}")' if r.get("note") and r["tag"] != "custom" else ""))
        if True:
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

        if True:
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
                 + (", with the clothes fitted naturally to that body." if "outfit" in over else ".")
                 + " Not a studio shot unless the description says so.")
        if notes:
            s.append(notes if notes.endswith(".") else notes + ".")
        s.append("Natural, realistic skin texture.")
        return " ".join(x.strip() for x in s if x and x.strip())

    @classmethod
    def IS_CHANGED(cls, references="[]", prompt="", **kw):
        """The same prompt and outfit photo (the same file): ComfyUI keeps the conditioning."""
        return f"{prompt}|{references}|{kw.get('makeup')}|{_files_tag(_ref_images(references))}"


# ---- the Enhance button (From prompt): the 27B H3 prompt enhancer expands the user's short idea into the rich, one-paragraph
#      description H3 was trained on. MiniMax's own enhancer instruction (in the Face Builder) is made for edits and
#      re-describes the person; here the person is left to the character's photos (and the hair and marks lines), so this
#      writes only the photo around them. Runs as its own small queued job, so it never competes with a render for the GPU.
ENHANCE_SYSTEM = ('Answer with exactly one JSON object and nothing else: {"expanded_caption": "..."}. Escape double quotes '
                  'inside the string.')
# Enhance for the Candid iPhone look (2026-12-13): the first wording ("rich, vivid", light "colour and softness, shadows
# and reflections", "the depth") wrote golden glows, mist and dusk drama that fought the look LoRA and the camera-roll
# line, and a selfie "holding a smartphone" put the phone in the photo. Same seeds, Candid 0.7: this wording gave plain
# phone snapshots (named everyday light, sharp backgrounds, the gaze on what they do, no stray phone).
# the free pack's wording (build_free_pack.py, FREE_ENHANCE_TASK)
ENHANCE_TASK = """You turn a short idea into the description of one finished photo, for the MiniMax H3 image model. The photo looks like a real post from someone's phone: a candid smartphone photo or a front-camera selfie, an everyday moment that still looks good, never a studio shoot.

<Picture 1> is only a blank grey placeholder: ignore it completely and do not describe it.

The photo shows one specific real person, {who}. Their face, hair, skin, marks and body come from separate reference photos, so NEVER describe the person's face, facial features, eye colour, skin, makeup, hair colour or hairstyle, age, ethnicity or body shape, and never give them a name. Call them "{ref}" ({pron}).

The idea: "{idea}"
The frame: {frame}.{outfit}

Write expanded_caption as one paragraph of plain, concrete sentences, about 150 to 220 words, no headings, lists or line breaks, in this order:
1. Start with "The image is a candid" and the kind of phone photo, then where it is taken, the time of day, and the camera's height and distance: for example "The image is a candid vertical front-camera selfie taken at arm's length from the driver's seat of a parked car in the late afternoon." or "The image is a candid vertical smartphone photograph taken from about two meters away at chest height in a small apartment kitchen on a weekday morning." Use "vertical" for a tall frame, "horizontal" for a wide one and "square" for a square one.
2. Where the person is in the frame and how they face the camera: "In the center of the frame sits {ref}, front three-quarter to the camera," (or stands / walks / leans; front-facing, front three-quarter or in profile), and how much of them is in the photo (from the waist up, from head to knees, head to toe).
3. {clothes}
4. The arms and hands, each one placed and doing something concrete (holding a named object, resting on a named thing, in a pocket). In a selfie the phone is the camera: one arm is stretched toward the camera holding the phone just outside the frame, so the phone is never in the photo. In a mirror selfie the phone is in the hand, in front of the chest.
5. The face: a simple visible expression and where they look. When the idea sets no mood, give a relaxed, warm closed-mouth smile; otherwise what fits (laughing with the eyes half closed, a sleepy half smile, a calm look). They look into the camera (in a mirror selfie: at the phone screen) unless the idea says otherwise or they are clearly busy with something.
6. The place, with positions: what is behind them, on the left and on the right, with concrete objects, materials and colours and the everyday things that are really there (cups, bags, cables, plates, signs, parked cars, other people further away).
7. The light: the real source and its direction (window daylight from the left, low sun through the side window, a ceiling lamp, street lamps and shop signs, an overcast sky, a direct phone flash), and what it lights on the person, for example "warm sun comes through the window from the right, lighting half of her face while the other side is in soft shade."

Keep every element of the idea with its exact words for names, colours, places and brands; any text that should appear in the photo goes in single quotes. Fill what the idea leaves open with ordinary, believable details that fit it. Describe only what can be seen, never thoughts, feelings or the mood. Never mention reference photos, and never write "generate", "image of", "prompt", "photorealistic", "8k", "masterpiece", "cinematic", "professional", "editorial", "dramatic", "moody" or "bokeh". Never describe a blurred or out-of-focus background or a shallow depth of field: everything stays sharp, as on a phone. Do not describe the image quality, sharpness, skin texture or the camera's processing: that is added separately."""
ENHANCE_CLOTHES = "every piece of clothing by name, top and bottom, then shoes and accessories, with colour, material and fit (keep what the idea names, otherwise choose what fits the scene);"
ENHANCE_NO_CLOTHES = ("nothing about the clothes: they come from a separate outfit photo (only a piece the idea itself names "
                      "may be mentioned), and never say any part of the body is bare;")
ENHANCE_PEOPLE = {"woman": ("a woman", "the woman", "she, her"), "man": ("a man", "the man", "he, his")}


def _frame_words(aspect):
    wh = ASPECTS.get(aspect) or (4, 5)
    kind = "a square frame" if wh[0] == wh[1] else "a tall portrait frame" if wh[0] < wh[1] else "a wide landscape frame"
    return f"{kind} ({wh[0]}:{wh[1]})"


class GhostAIEnhancePrompt:
    """The panel's Enhance button: the user's short From prompt idea, expanded by the 27B for H3. Queued by the panel itself
    (not part of the workflow); the answer goes back to the panel as gx_enhanced."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "prompt_enhancer": (folder_paths.get_filename_list("text_encoders"),
                                {"default": "qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors"}),
            "prompt": ("STRING", {"default": "", "multiline": True}),
            "character": ("STRING", {"default": "{}"}),
            "references": ("STRING", {"default": "[]"}),
            "aspect": (list(ASPECTS), {"default": "4:5"}),
        }}

    RETURN_TYPES = ()
    FUNCTION = "enhance"
    OUTPUT_NODE = True
    CATEGORY = "GhostAI"
    DESCRIPTION = "Expands a short prompt into a detailed one for MiniMax H3 (used by the panel's Enhance button)."

    def enhance(self, prompt_enhancer, prompt, character, references, aspect):
        from comfy_extras.nodes_textgen import TextGenerateV2
        idea = (prompt or "").strip()
        if not idea:
            raise ValueError("GhostAI Enhance: write a short idea first.")
        try:
            angles = {k: v for k, v in (json.loads(character or "{}").get("angles") or {}).items() if k in LABELS and v}
        except (ValueError, AttributeError):
            angles = {}
        try:
            outfit = any(isinstance(r, dict) and r.get("image") and r.get("tag") == "outfit" for r in json.loads(references or "[]"))
        except ValueError:
            outfit = False
        if "face_front" not in angles:
            raise ValueError("GhostAI Enhance: pick a character first.")
        # she / he from the cached read the render uses too. The 27B answers a text-only request with nothing (ComfyUI
        # v0.46.4, 2026-12-11), so a blank grey placeholder goes along as <Picture 1>; the character's own face made it
        # describe that studio shot (hair, marks, bare shoulders, grey backdrop, always a frontal close-up).
        used = ["face_front"] + (["body_front"] if angles.get("body_front") else [])
        pics = [_load(angles[k]) for k in used]
        person = "person"
        try:
            person = GhostAIFreePrompt().char_words(prompt_enhancer, angles, used, pics).get("person", "person")
        except Exception as e:
            print(f"[GhostAI] enhance: could not read the character: {e}")
        who, ref, pron = ENHANCE_PEOPLE.get(person, ("a person", "the person", "they, their"))
        task = ENHANCE_TASK.format(who=who, ref=ref, pron=pron, idea=idea.replace('"', "'"), frame=_frame_words(aspect),
                                   outfit=" The person wears the outfit from a separate outfit photo." if outfit else "",
                                   clothes=ENHANCE_NO_CLOTHES if outfit else ENHANCE_CLOTHES)
        text = ""
        # fast first (no reasoning, ~10 s). Without reasoning the 27B sometimes ends before its first word for a given
        # wording ("picnic in a park, summer" every time, "a picnic in a park in summer" never; 2026-12-11), so an empty
        # answer is asked again with reasoning on, the way the pack's photo reads always run.
        for thinking, max_len, temp in ((False, 2048, 0.7), (True, 8192, 0.6)):
            out = TextGenerateV2.execute(
                clip=_enhancer(prompt_enhancer), prompt=task, max_length=max_len, thinking=thinking, use_default_template=True,
                system_prompt=ENHANCE_SYSTEM if not thinking else "Reason in the thinking section first. " + ENHANCE_SYSTEM,
                images={"image1": torch.full((1, 64, 64, 3), 0.5)},
                sampling_mode={"sampling_mode": "on", "temperature": temp, "top_k": 20, "top_p": 0.95, "min_p": 0.0,
                               "repetition_penalty": 1.0, "presence_penalty": 0.0, "seed": random.randint(0, 2**31)})
            raw = str(out[0] or "")
            d = _parse_json(raw)
            text = str(d.get("expanded_caption") or "").strip() if isinstance(d, dict) else ""
            if not text and raw.strip() and "{" not in raw:
                text = raw.strip()
            text = " ".join(text.split())
            if len(text) > 40:
                break
            print(f"[GhostAI] enhance: empty answer ({raw[:300]!r}){'' if thinking else ', asking again with reasoning on'}")
        if len(text) <= 40:
            raise ValueError("GhostAI Enhance: the prompt enhancer gave no answer. Press Enhance again.")
        print(f"[GhostAI] enhance: {len(idea)} -> {len(text)} characters")
        return {"ui": {"gx_enhanced": [text]}}


NODE_CLASS_MAPPINGS = {"GhostAIFreePrompt": GhostAIFreePrompt}
NODE_DISPLAY_NAME_MAPPINGS = {"GhostAIFreePrompt": "GhostAI Prompt to Image (Free)"}
NODE_CLASS_MAPPINGS["GhostAIFreeEnhance"] = GhostAIEnhancePrompt
NODE_DISPLAY_NAME_MAPPINGS["GhostAIFreeEnhance"] = "GhostAI Enhance Prompt (H3)"


# Make-up (2026-12-13): the Candid LoRA author's gallery faces wear everyday make-up (their reference faces do); Character
# Sheet faces are bare, and H3 copies the face as it is. On the same seed this line gave the author's look (eyeliner,
# groomed brows, a little bronzer, glossy lips) and kept the face and its marks.
MAKEUP = {
    "everyday": ("{they} wears everyday make-up as in {their} own selfies: mascara and thin eyeliner, groomed brows, a little "
                 "blush, and glossy nude-pink lips."),
    "as in the photos": "",
}


def makeup_line(choice, person):
    line = MAKEUP.get(choice, "")
    if not line or person == "man":   # (for a man only when the prompt asks for it)
        return ""
    return line.format(they="She" if person == "woman" else "They", their="her" if person == "woman" else "their")

def _ref_images(references):
    try:
        return [r.get("image") for r in json.loads(references or "[]") if isinstance(r, dict)]
    except (ValueError, AttributeError):
        return []


def _files_tag(names):
    """Changes whenever one of these input/output pictures does (a re-upload under the same name too)."""
    out = []
    for n in names:
        try:
            st = os.stat(folder_paths.get_annotated_filepath(str(n)))
            out.append(f"{st.st_mtime_ns:x}{st.st_size:x}")
        except Exception:
            out.append("-")
    return ",".join(out)


class GhostAIFreeCharacter:
    """Your character: picked from output/characters or uploaded angle by angle in the node's panel."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"character": ("STRING", {"default": "{}", "tooltip": "Set by the panel: the character's name and its angles."})}}

    RETURN_TYPES = ("GHOSTAI_CHARACTER",)
    RETURN_NAMES = ("character",)
    FUNCTION = "pick"
    CATEGORY = "GhostAI"
    DESCRIPTION = "Pick a saved character or upload its angles (Face front matters most)."

    @classmethod
    def IS_CHANGED(cls, character="{}"):
        try:
            angles = json.loads(character or "{}").get("angles") or {}
        except (ValueError, AttributeError):
            angles = {}
        return f"{character}|{_files_tag(angles[k] for k in sorted(angles) if angles[k])}"

    def pick(self, character):
        try:
            angles = (json.loads(character or "{}").get("angles") or {})
        except (ValueError, AttributeError):
            angles = {}
        if not angles.get("face_front"):
            raise ValueError("GhostAI Character: pick a character (or upload its Face front) first.")
        return (character,)


class GhostAIFreeFrame:
    """The shape of the photo (rendered at about 8 MP)."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"aspect": ([a for a in ASPECTS if a != "photo"], {"default": "4:5"})}}

    RETURN_TYPES = ("GHOSTAI_FRAME",)
    RETURN_NAMES = ("frame",)
    FUNCTION = "pick"
    CATEGORY = "GhostAI"
    DESCRIPTION = "The frame of the photo: 1:1, 4:5, 3:4, 2:3, 9:16, 16:9 or 3:2."

    def pick(self, aspect):
        return (aspect,)


NODE_CLASS_MAPPINGS["GhostAIFreeCharacter"] = GhostAIFreeCharacter
NODE_CLASS_MAPPINGS["GhostAIFreeFrame"] = GhostAIFreeFrame
NODE_DISPLAY_NAME_MAPPINGS["GhostAIFreeCharacter"] = "GhostAI Character (Free)"
NODE_DISPLAY_NAME_MAPPINGS["GhostAIFreeFrame"] = "GhostAI Frame (Free)"
