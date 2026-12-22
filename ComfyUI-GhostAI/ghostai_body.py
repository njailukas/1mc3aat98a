"""GhostAI Body Builder: two modes on one node (MiniMax H3 Image), for women and men.

Create: the character's face + body parts picked on the panel's body outline (+ free text) -> full-body studio shot.
Edit:   a finished image + a change written in plain words -> the same image with only that change.
The file name ('<name> Body Front.png') always comes from the face file the Face Builder saved ('Mia Front.png').

The instruction goes straight to H3 (the workflow's prompt enhancer is off: its rewrite made bodies generic).
Outputs one compact "job"; GhostAI Job unpacks it into the engine inputs (same layout as the Face Builder).
Panel: web/ghostai_body.js (option lists there must match BODY here)."""

import hashlib
import json
import math
import os
import re

import numpy as np

import folder_paths

from .ghostai_nodes import NONE, _canvas, _input_files, _join, _load, safe_file_name

MODES = ["create", "edit"]
SEXES = ["woman", "man"]
ASPECTS = ["9:16", "3:4"]
MEGAPIXELS = ["4", "8", "12"]
POSES = ["front", "3/4"]

PRONOUNS = {
    "woman": {"n": "woman", "s": "she", "S": "She", "p": "her", "P": "Her", "bust": "bust"},
    "man": {"n": "man", "s": "he", "S": "He", "p": "his", "P": "His", "bust": "chest"},
}
OUTFIT = {"woman": "a simple matching black cotton bra and briefs", "man": "simple black cotton boxer briefs"}

# Create: body parts per sex, in description order. value -> words for the prompt. The sizes are written as comparisons
# to other body parts (2026-12-22, measured): H3 follows "hips wider than her shoulders" far better than "very wide hips".
BODY = {
    "woman": {
        "height": {
            "petite": "a petite, short frame (about 155 cm) with shorter legs and a small build",
            "average": "average height (about 168 cm) with balanced proportions",
            "tall": "a tall frame (about 178 cm) with long legs",
            "very tall": "a very tall frame (about 185 cm) with very long legs and a long torso",
        },
        "build": {
            "slim": "a slim, slender body with a petite frame and low body fat",
            "athletic": "a lean, athletic, toned body with visible muscle definition and low body fat",
            "fit-curvy": "a fit, toned hourglass body: gym-trained, firm and defined, with pronounced curves",
            "curvy": "a curvy hourglass body with soft, full feminine curves",
            "full": "a full-figured, soft, voluptuous body",
            "plus-size": "a plus-size, heavy, very full-figured body with a lot of soft body fat all over: big arms, a big soft belly and big legs",
        },
        "bust": {"small": "a small bust with little volume", "medium": "a medium bust", "large": "a large, full bust, clearly standing out from her chest", "very large": "a very large, heavy, full bust, standing out far from her chest and as wide as her ribcage"},
        "waist": {"very small": "a very small, tightly cinched waist, far narrower than her hips and her bust", "small": "a small waist, clearly narrower than her hips", "natural": "a natural waist, only slightly narrower than her hips"},
        "stomach": {"toned": "a flat, toned stomach with visible abs", "flat": "a flat stomach", "soft": "a soft stomach"},
        "hips": {"narrow": "narrow hips, clearly narrower than her shoulders, in an almost straight line from waist to thigh", "medium": "medium hips with a gentle curve out from the waist", "wide": "wide hips, as wide as her shoulders, curving clearly out from the waist", "very wide": "very wide hips, wider than her shoulders and the widest part of her body, flaring out strongly from the waist"},
        "glutes": {"small": "small, firm glutes", "medium": "medium glutes", "round": "round, lifted glutes",
                   "large": "large, round, projecting glutes"},
        "thighs": {"slim": "slim thighs with a clear gap between them", "toned": "toned, athletic thighs", "thick": "thick, full thighs that touch each other", "very thick": "very thick, heavy thighs pressed together, much wider than her calves"},
    },
    "man": {
        "height": {
            "short": "a short frame (about 168 cm) with shorter legs",
            "average": "average height (about 178 cm) with balanced proportions",
            "tall": "a tall frame (about 188 cm) with long legs",
            "very tall": "a very tall frame (about 196 cm) with very long legs and a long torso",
        },
        "build": {
            "slim": "a slim, slender build with low muscle mass",
            "lean": "a lean, wiry build with low body fat",
            "athletic": "an athletic, fit build with visible muscle definition",
            "muscular": "a muscular, gym-trained build with well-developed muscles",
            "heavy": "a heavy, solid, thick-set build",
        },
        "shoulders": {"narrow": "narrow shoulders, barely wider than his hips", "average": "average shoulders", "broad": "broad shoulders, clearly wider than his hips", "very broad": "very broad, wide shoulders, far wider than his waist and hips, and a strongly V-shaped torso"},
        "chest": {"flat": "a flat chest", "defined": "a defined chest", "muscular": "a muscular chest with developed pecs",
                  "very muscular": "a very muscular, large chest with big pecs"},
        "arms": {"slim": "slim arms", "toned": "toned arms", "muscular": "muscular arms",
                 "very muscular": "very muscular, big arms"},
        "stomach": {"soft": "a soft stomach", "flat": "a flat stomach", "toned": "a toned stomach with light ab definition",
                    "six-pack": "a lean stomach with a clearly visible six-pack"},
        "waist": {"slim": "a slim, narrow waist, clearly narrower than his chest", "average": "an average waist", "thick": "a thick waist, as wide as his chest"},
        "thighs": {"slim": "slim thighs", "toned": "toned thighs", "muscular": "muscular, strong thighs", "thick": "thick, heavy thighs that touch each other"},
    },
}

# Glasses belong to the face (2026-12-22: a character with glasses came out without them, since the shot asks for "no
# accessories"; a line in Notes brought them back). Said as a condition, so a face without glasses stays without.
GLASSES = ("If the {n} wears glasses in <Picture 1>, {s} wears exactly the same glasses here, the same frame shape, color "
           "and size; if {s} wears none in <Picture 1>, {s} wears none here.")

POSE_TEXT = {
    "front": ("{S} stands in a natural, relaxed front-facing studio pose: feet about hip-width apart, weight even, arms "
              "relaxed at the sides, shoulders level, head straight, neutral expression, looking into the camera."),
    "3/4": ("{S} stands in a relaxed three-quarter studio pose: {p} body turned about 35 degrees away from the camera, "
            "weight on the back leg, arms relaxed, face turned to look into the camera with a neutral expression, so the "
            "shape of {p} shoulders, waist, hips and legs is clearly visible."),
}

# The look (2026-12-02, same lessons as the Face Builder): naming pores made H3 draw crunchy pores, "softbox" and
# "high-end studio" gave the glossy studio look, so the wording describes the camera rendering and plain daylight, with
# sharp focus asked for where it matters (face, eyes, hair, body edges) and only the skin kept smooth and matte.
FULL_BODY = (
    "The target image is a full-length, head-to-toe photograph: the entire body from the top of the hair down to the "
    "bare feet is visible, with a little space above the head and below the feet, the camera at chest height with no "
    "wide-angle distortion. Barefoot; no jewelry, accessories, props or text (glasses only as said above). A plain light-grey wall and floor fill the "
    "whole background, nothing else in it (no window, no room, no objects), with simple, natural, soft daylight from "
    "the front and a little to one side that gently models the body, so its natural shape, curves and muscle tone stay "
    "clearly visible: not a studio lighting setup, no softbox look, no rim light, no glamour or beauty lighting, no "
    "bright hotspots. It looks like a real, candid, unretouched photo taken with a good ordinary camera, not a professional "
    "beauty shot. The whole figure is in sharp, natural focus: a crisp, clearly defined face, eyes and irises, natural "
    "bare eyelashes (no mascara, no eyeliner), well-defined natural brows, fine individual hair strands, and clean, "
    "defined edges of the body, hands, feet and fabric, with the body's muscle tone, curves and shape as clearly defined "
    "as described. The skin is smooth, matte and natural-looking, as it appears at a normal viewing distance, with fine "
    "skin detail barely visible; no oil, shine, sheen or highlights on "
    "the face or body; the same natural, true-to-life skin tone on the face and the body, natural contrast; no HDR, no "
    "over-sharpened halos, no retouching or airbrushing{makeup}."
)

# Edit: the user writes the change in their own words; everything they don't mention is kept.
EDIT_KEEP = (
    "Apart from that, keep everything exactly as it is in <Picture 1> unless the change above asks otherwise: the same "
    "{n} with the same face, identity, expression, hairstyle, hair color, eye color and skin tone, the same pose, camera "
    "angle and framing, the same clothing, the same background and lighting, and the same photorealistic skin texture. "
    "The result looks natural, believable and photorealistic."
)
# Edit with a reference photo: <Picture 2> shows what to take (a tattoo, birthmark, outfit,
# hairstyle ...); only that comes over, the person stays the one in <Picture 1>.
EDIT_REF = (
    "<Picture 2> is only a reference for this change: take from <Picture 2> just what the change names, with its exact "
    "shape, size, color, texture and details, and put it naturally on the {n} in <Picture 1>, matched to {p} body, "
    "skin tone, pose, lighting and photo quality. Take nothing from <Picture 2> that the change does not ask for: not "
    "that person's face or identity, and not their body shape, skin tone, pose, hair, clothing, background or light "
    "unless the change names it. The {n} stays exactly the {n} in <Picture 1>."
)
EDIT_REF_DEFAULT = "give the {n} in <Picture 1> what <Picture 2> shows, in the matching place"
EDIT_AREA = 2048 * 2048  # H3 edits are tuned for ~4 MP; larger edit canvases come out cooked and glitchy
RATIOS = ["9:16", "2:3", "3:4", "4:5", "1:1", "5:4", "4:3", "3:2", "16:9"]


DEFAULT_NAME = "Character"  # no name in the face file's name: saved as 'Character Body Front.png' (then '... 2.png')
# file names that are not a character's name (camera, ComfyUI and generic names). Must match GENERIC in web/ghost_ui.js.
GENERIC = {"comfyui", "img", "image", "photo", "picture", "pic", "screenshot", "untitled", "download", "dsc", "dscn",
           "pxl", "mvimg", "gopr", "face", "body", "front", "headshot", "portrait", "selfie", "character",
           "new character", "ghostai"}


def name_from_file(fn):
    """The character's name from the face file's name, or '' when it has none. The Face Builder saves '<name> Front.png'
    ('Mia Front 2.png' ...), the Body Builder '<name> Body Front.png'; Gallery's Edit this adds 'ghostai_edit_', an upload
    or download of a file that already exists adds ' (1)'. Numbered saves ('Mia_00001_.png': Content results, Save
    Image) and Realism Upscaler results ('Mia_real_00001_.png') count too, and so does a plain name ('Leo.png').
    Camera / generated names (IMG_2041, ComfyUI_00001_, ghostai_headshot_00001_, hashes) give ''.
    Must match nameFromFile in web/ghost_ui.js."""
    if not fn or fn == NONE:
        return ""
    base = os.path.splitext(os.path.basename(str(fn).replace("\\", "/")))[0].strip()
    while base.lower().startswith("ghostai_edit_"):
        base = base[len("ghostai_edit_"):]
    base = re.sub(r"\s*\(\d+\)$", "", base).strip()              # 'Mia Front (1)'
    counted = re.search(r"_\d{5}_?$", base) is not None
    base = re.sub(r"_\d{5}_?$", "", base)                          # 'Mia_00001_'
    base = re.sub(r"_real$", "", base, flags=re.I)                 # 'Mia_real_00001_'
    base = re.sub(r"\s+\d+$", "", base).strip()                    # 'Mia Front 5'
    m = re.match(r"^(.*?)\s+(?:body\s+)?front$", base, flags=re.I)
    if m:  # a file the suite saved: any name the Face Builder's name field allowed (digits too, e.g. 'Mia2')
        base = m.group(1).strip()
        ok = re.search(r"[^\W\d_]", base) is not None
    elif counted:  # '<name>_00001_': letters, digits, spaces and hyphens, no underscores (ghostai_headshot_00001_)
        ok = re.fullmatch(r"[^\W_]+(?:[ \-][^\W_]+)*", base) is not None and re.search(r"[^\W\d_]", base) is not None
    else:  # any other file: a plain name only (letters, spaces, hyphens, apostrophes, dots)
        ok = re.fullmatch(r"[^\W\d_]+(?:[ .'\-][^\W\d_]+)*", base) is not None
    if not ok or base.lower() in GENERIC:
        return ""
    return safe_file_name(base)


def character_name(mode, face_image, edit_image):
    """Create: the face file's name. Edit: the edited image's name, then the face file's. Else DEFAULT_NAME."""
    who = name_from_file(edit_image) if mode == "edit" else ""
    return who or name_from_file(face_image) or DEFAULT_NAME


def _sex(sex):
    return sex if sex in BODY else "woman"


def parse_body(body, sex):
    try:
        picks = json.loads(body or "{}")
    except (ValueError, TypeError):
        return {}
    parts = BODY[_sex(sex)]
    return {k: v for k, v in picks.items() if k in parts and v in parts[k]} if isinstance(picks, dict) else {}


def describe_body(picks, text, sex):
    parts = BODY[_sex(sex)]
    words = [parts[k][picks[k]] for k in parts if k in picks]  # fixed part order
    text = (text or "").strip()
    if not words and not text:
        return f"a natural, healthy, fit body in proportion to {PRONOUNS[_sex(sex)]['p']} face"
    desc = "; ".join(words)
    if text:
        desc = f"{desc}. {text}" if desc else text
    return desc


def create_instruction(sex, picks, body_text, pose, outfit, extra):
    sex = _sex(sex)
    pr = PRONOUNS[sex]
    outfit = (outfit or "").strip() or OUTFIT[sex]
    lines = [
        f"Create a full-body studio photograph of one single adult {pr['n']}: the {pr['n']} from <Picture 1>, with "
        "exactly the same face, facial features, hairstyle, hair color, eye color and skin tone as in <Picture 1>. "
        + GLASSES.format(**pr),
        f"<Picture 1> only shows {pr['p']} head. Build {pr['p']} whole body from this description and follow it exactly "
        f"and literally, without toning it down or averaging it into a generic body: {describe_body(picks, body_text, sex)}. "
        f"The body fits {pr['p']} face and age naturally.",
        POSE_TEXT.get(pose, POSE_TEXT["front"]).format(**pr),
        f"{pr['S']} wears only {outfit}.",
        FULL_BODY.format(makeup="; minimal or no makeup" if sex == "woman" else ""),
    ]
    if (extra or "").strip():
        lines.append(extra.strip())
    return " ".join(lines)


def edit_instruction(sex, edit_text, has_ref=False):
    pr = PRONOUNS[_sex(sex)]
    text = (edit_text or "").strip().rstrip(".")
    if not text and not has_ref:
        raise ValueError("GhostAI Body Builder: describe what to change in the edit field (or add a reference photo).")
    if has_ref:
        return f"Edit <Picture 1>: {text or EDIT_REF_DEFAULT.format(**pr)}. {EDIT_REF.format(**pr)} {EDIT_KEEP.format(**pr)}"
    return f"Edit <Picture 1>: {text}. {EDIT_KEEP.format(**pr)}"


def _edit_canvas(img):
    """The edited image's aspect at ~4 MP (rounded to 32 px)."""
    h, w = img.shape[1], img.shape[2]
    k = math.sqrt(EDIT_AREA / (w * h))
    return max(32, round(w * k / 32) * 32), max(32, round(h * k / 32) * 32)


def _nearest_ratio(w, h):
    r = w / h
    return min(RATIOS, key=lambda s: abs(math.log(r / (int(s.split(":")[0]) / int(s.split(":")[1])))))


class GhostAIBodyBuilder:
    @classmethod
    def INPUT_TYPES(cls):
        files = [NONE] + _input_files()
        return {"required": {
            "mode": (MODES, {"default": "create"}),
            "sex": (SEXES, {"default": "woman"}),
            "face_image": (files, {"default": NONE}),
            "body": ("STRING", {"default": "{}", "tooltip": "Body picks as JSON, set on the panel's body outline."}),
            "body_text": ("STRING", {"default": "", "multiline": True}),
            "edit_image": (files, {"default": NONE}),
            "changes": ("STRING", {"default": "[]", "tooltip": "Unused (kept so saved workflows stay aligned)."}),
            "edit_text": ("STRING", {"default": "", "multiline": True}),
            "aspect_ratio": (ASPECTS, {"default": "9:16"}),
            "megapixels": (MEGAPIXELS, {"default": "8", "tooltip": "8 MP keeps enough pixels on the face in a full-body shot."}),
            "pose": (POSES, {"default": "front"}),
            "outfit": ("STRING", {"default": "", "multiline": False, "tooltip": "Empty = plain black underwear."}),
            "extra": ("STRING", {"default": "", "multiline": True}),
            "generations": (["1", "2", "3", "4"], {"default": "1"}),
        }, "optional": {  # optional, so workflows and prompts saved before it existed still validate
            "edit_ref": (files, {"default": NONE, "tooltip": "Edit only: an optional photo of what to take "
                                                            "(a tattoo, birthmark, outfit, hairstyle ...)."}),
            # unused since 2026-12-21 (kept so saved workflows stay aligned): the name comes from the face file
            "name": ("STRING", {"default": "", "tooltip": "Unused: results are named after the face file "
                                                          "('Mia Front.png' -> 'Mia Body Front.png')."}),
        }}

    RETURN_TYPES = ("GHOSTAI_JOB",)
    RETURN_NAMES = ("job",)
    FUNCTION = "build"
    CATEGORY = "GhostAI"
    DESCRIPTION = ("Create: face + body picked on an outline -> full-body studio shot. "
                   "Edit: change the body of a finished image.")

    def build(self, mode, sex, face_image, body, body_text, edit_image, changes, edit_text, aspect_ratio, megapixels,
              pose, outfit, extra, generations="1", edit_ref=NONE, name="", **_old):
        # **_old: inputs of test builds that saved workflows may still send (body_ref, model, clip, vae, similarity)
        ref = None
        if mode == "edit":
            if not edit_image or edit_image == NONE:
                raise ValueError("GhostAI Body Builder: add the image to edit (or press Edit this on a Gallery take).")
            img = _load(edit_image)
            ref = _load(edit_ref) if edit_ref and edit_ref != NONE else None  # <Picture 2>: what to take ("" = none)
            instruction = edit_instruction(sex, edit_text, ref is not None)
            w, h = _edit_canvas(img)
            ratio = _nearest_ratio(w, h)
        else:
            if not face_image or face_image == NONE:
                raise ValueError("GhostAI Body Builder: add your character's face (headshot).")
            face = _load(face_image)
            w, h = _canvas(aspect_ratio, megapixels)
            ratio = aspect_ratio
            img = face
            instruction = create_instruction(sex, parse_body(body, sex), body_text, pose, outfit, extra)
        pe_input = f"User Editing Instruction: {json.dumps(instruction, ensure_ascii=False)}\nUser Aspect Ratio Selection: {ratio}"
        n = int(generations)
        edit_source = img if mode == "edit" else None  # GhostAI Keep Detail blends the edit back onto this
        # '<name> Body Front.png' (the Gallery numbers repeats: '... 2.png'), the name always from the face (or edited)
        # file; the old `name` widget is ignored
        file_name = f"{character_name(mode, face_image, edit_image)} Body Front"
        # ..., edit_source, use_enhancer (the body workflow keeps the enhancer off), file_name
        return ((img, ref, None, None, pe_input, instruction, w, h, None, None, n >= 2, n >= 3, n >= 4, edit_source,
                 False, file_name),)

    @classmethod
    def IS_CHANGED(cls, **kw):
        m = hashlib.sha256()
        for k in ("face_image", "edit_image", "edit_ref"):
            name = kw.get(k, NONE)
            if name and name != NONE and folder_paths.exists_annotated_filepath(name):
                with open(folder_paths.get_annotated_filepath(name), "rb") as f:
                    m.update(f.read())
        m.update(json.dumps(kw, sort_keys=True, default=str).encode())
        return m.hexdigest()

    @classmethod
    def VALIDATE_INPUTS(cls, **kw):
        for k in ("face_image", "edit_image", "edit_ref"):
            name = kw.get(k, NONE)
            if name and name != NONE and not folder_paths.exists_annotated_filepath(name):
                return f"Invalid image file: {name}"
        return True


JOB_TYPES = ("IMAGE", "IMAGE", "IMAGE", "IMAGE", "STRING", "STRING", "INT", "INT", "IMAGE", "IMAGE",
             "BOOLEAN", "BOOLEAN", "BOOLEAN", "IMAGE", "BOOLEAN", "STRING", "IMAGE", "IMAGE", "IMAGE", "IMAGE", "IMAGE", "IMAGE")
JOB_NAMES = ("picture_1", "picture_2", "picture_3", "picture_4", "pe_input", "instruction", "width", "height",
             "picture_5", "picture_6", "take_2", "take_3", "take_4", "edit_source", "use_enhancer", "file_name",
             "h3_picture_1", "h3_picture_2", "h3_picture_3", "h3_picture_4", "h3_picture_5", "h3_picture_6")
JOB_DEFAULTS = {13: None, 14: True, 15: ""}  # for jobs from builders that don't set these


class GhostAIJob:
    """Unpacks a GhostAI builder job into the engine's inputs (references, prompt, canvas size, takes)."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"job": ("GHOSTAI_JOB",)}}

    RETURN_TYPES = JOB_TYPES
    RETURN_NAMES = JOB_NAMES
    FUNCTION = "unpack"
    CATEGORY = "GhostAI"

    def unpack(self, job):
        job = tuple(job)
        job = job + tuple(JOB_DEFAULTS.get(i) for i in range(len(job), len(JOB_TYPES)))
        if len(job) == len(JOB_TYPES) and all(x is None for x in job[16:22]):  # builders without separate H3 pictures
            job = job[:16] + (job[0], job[1], job[2], job[3], job[8], job[9])
        return job


class GhostAIKeepDetail:
    """After an edit: warp the original onto the edit's geometry (dense optical flow) and take the edit only where it is
    genuinely new. Keeps the original's detail, stops texture drift on chained edits, returns edits at the original
    resolution, and can't ghost (both images line up everywhere). Create mode (no original): takes pass through."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"images": ("IMAGE",)},
                "optional": {"original": ("IMAGE",), "instruction": ("STRING", {"forceInput": True})}}

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("images",)
    FUNCTION = "keep"
    CATEGORY = "GhostAI"

    def keep(self, images, original=None, instruction=""):
        if original is None:
            return (images,)
        import numpy as np
        import torch
        from .ghostai_detail import keep_detail
        o = original[0].cpu().numpy().astype(np.float32) * 255.0
        outs = [keep_detail(o, im.cpu().numpy().astype(np.float32) * 255.0) for im in images]
        return (torch.from_numpy(np.stack(outs).astype(np.float32) / 255.0),)


NODE_CLASS_MAPPINGS = {"GhostAIBodyBuilder": GhostAIBodyBuilder, "GhostAIJob": GhostAIJob, "GhostAIKeepDetail": GhostAIKeepDetail}
NODE_DISPLAY_NAME_MAPPINGS = {"GhostAIBodyBuilder": "GhostAI Body Builder", "GhostAIJob": "GhostAI Job",
                              "GhostAIKeepDetail": "GhostAI Keep Detail"}
