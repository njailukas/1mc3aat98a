"""GhostAI Face Builder: up to 6 reference photos, pick which traits to take from each, and get a short editing
instruction for the MiniMax H3 Image prompt enhancer plus the matching studio-headshot canvas size."""

import hashlib
import json
import math
import os
import re

import numpy as np
import torch
from PIL import Image, ImageOps

import folder_paths
import node_helpers

SLOTS = 6
NONE = "none"

# widget key -> (checkbox label, wording used in the instruction)
TRAITS = [
    ("face", "face", "overall facial structure and facial features"),
    ("hairstyle", "hairstyle", "hairstyle (cut, length and styling)"),
    ("hair_color", "hair color", "hair color"),
    ("eye_color", "eye color", "exact iris color and tone (match the visible color, do not darken or generalize it)"),
    ("skin_tone", "skin tone", "skin tone"),
]
WORDS = {k: w for k, _, w in TRAITS}
PART_ORDER = ("face", "eye_color", "skin_tone", "hairstyle", "hair_color")

ASPECTS = ["1:1", "4:5", "3:4", "2:3"]
MEGAPIXELS = ["4", "8", "12", "16"]
SUBJECT = "person"  # the face photos decide who it is
FIXED_MP = 4        # 2048x2048 area (H3's tuned size): identity fully readable, details get upscaled later

HEADSHOT_FRAMING = (
    "The target image is a front-facing studio head-and-shoulders headshot photograph with some space above the head, "
    "framed from above the top of the hair down to just below the collarbones, so the complete hairstyle, its full "
    "volume and length are visible. Bare shoulders; no clothing, straps, jewelry, accessories or text are visible. "
    "A strictly straight-on, frontal, passport-style pose: face and shoulders square to the camera, head not tilted or "
    "turned, chin level, a completely neutral expression with the mouth closed and relaxed (no smile, no pout, no "
    "raised brows, no squint), both eyes open and looking straight into the lens. A plain light-grey "
    "backdrop (a plain wall that fills the whole background, nothing else in it: no window, no room, no objects) and "
    "simple, natural, soft daylight: not a studio lighting setup, no softbox look, no rim or hair light, no glamour or "
    "beauty lighting, no bright hotspots or dramatic shaping."
)
# The look (real, unretouched texture like a normal camera photo, not a glossy beauty shot). Naming
# pores or marks makes H3 draw more of them, so the wording describes the camera rendering instead.
# (2026-12-02: "soft, slightly diffused, low micro-contrast, no crisp micro-detail" also blurred the eyes, lashes and
# hair, so focus is now asked for there by name while the skin keeps its smooth, matte wording.)
# (2026-12-06: "crisp, clearly defined eyes" gave glassy macro-shot irises with vivid two-tone rings; the eyes are now
# asked for as ordinary eyes in a normal portrait.)
LOOK = (
    "It looks like a real, candid, unretouched photo taken with a good ordinary camera, not a professional beauty "
    "shot. The face is in sharp, natural focus: clearly defined eyes that look like ordinary human eyes in a normal portrait photo seen from a normal distance, with soft, slightly muted, natural iris color, a small natural catchlight and natural off-white eye whites (both eyes the same color), natural bare eyelashes in focus "
    "(no mascara, no eyeliner, no lash extensions), well-defined natural brows, and fine, individual hair strands with "
    "clean edges. Only the skin is gentle: smooth, matte, "
    "natural-looking skin as it appears at a normal viewing distance, with pores and fine skin detail barely visible; "
    "no shine, sheen or oily highlights on the forehead, nose or cheeks; a natural, true-to-life skin tone and colors, "
    "gentle contrast; no HDR, no over-sharpened halos, no retouching or airbrushing; minimal or no makeup."
)
HEADSHOT = HEADSHOT_FRAMING + " " + LOOK


# Edit: the user writes the change in their own words; everything they don't mention is kept (like the Body Builder)
FACE_EDIT_KEEP = (
    "Apart from that, keep everything exactly as it is in <Picture 1> unless the change above asks otherwise: the same "
    "person with the same face, identity, expression, hairstyle, hair color, eye color and skin tone, the same head angle "
    "and framing, the same background and lighting, and the same photorealistic skin texture. The result looks natural, "
    "believable and photorealistic."
)
# Edit with a reference photo: <Picture 2> shows the feature to take (a birthmark, scar, nose,
# hairstyle ...); only that feature moves over, the person stays the one in <Picture 1>.
FACE_EDIT_REF = (
    "<Picture 2> is only a reference for this change: take from <Picture 2> just what the change names, with its "
    "exact shape, size, color, texture and details, and put it naturally on the person in <Picture 1>, matched to "
    "that person's skin tone, lighting, head angle and photo quality. Take nothing else from <Picture 2>: not that "
    "person's face or identity, skin tone, expression, makeup, clothing, background or light, and not their hair "
    "unless the change asks for it. The person stays exactly the person in <Picture 1>."
)
FACE_EDIT_REF_DEFAULT = "give the person in <Picture 1> the feature shown in <Picture 2>, in the matching place"
# Eye colour: "make his eyes green" came out as flat neon-green discs, like coloured contact lenses.
# H3 takes a bare colour word at full saturation, so an eye-colour request is spelled out as a real iris: each colour
# as it really looks in a photo, plus the iris structure that makes eyes read as real.
EYE_ASK = re.compile(r"\b(eyes?|iris(es)?|irises)\b", re.I)
EYE_COLORS = [   # (words, how that colour really looks)
    (r"emerald|green", "a natural green as real green eyes look in a photo: a soft, slightly muted olive or moss green, "
                       "with a warm golden-hazel ring around the pupil"),
    (r"turquoise|aqua|teal", "a natural blue-green as real eyes look in a photo: a soft grey-teal, with a faint warm "
                             "ring around the pupil"),
    (r"blue", "a natural blue as real blue eyes look in a photo: a muted grey-blue or steel blue, deeper blue toward "
              "the darker outer ring, with lighter grey streaks (never light cyan, icy or bright sky blue)"),
    (r"gr[ae]y|silver", "a natural cool grey with faint blue flecks"),
    (r"hazel", "a natural hazel: green-brown with golden flecks, darker green towards the edge"),
    (r"amber|honey|gold", "a natural amber or light honey brown, warm and slightly translucent"),
    (r"dark brown|black", "a natural very dark brown, nearly black in shadow, with warm brown visible in the light"),
    (r"brown", "a natural warm brown with lighter amber flecks near the pupil"),
    (r"violet|purple", "a natural deep blue-grey with a faint violet cast, as rare real violet-looking eyes appear"),
]
EYE_REAL = (
    "The irises look like real human eyes photographed with a camera, not painted: a natural, believable color with "
    "moderate saturation, a little subdued as real iris color is in daylight (never neon, glowing, vivid, bright or "
    "like colored contact lenses), fine radial fibers and subtle "
    "variation in tone, a slightly darker ring at the outer edge of the iris, the same pupil size, eye whites and "
    "catchlights as before, lit by the same light, and both eyes exactly the same color."
)


def eye_line(text):
    """The sentence added when an edit or note asks for an eye colour (empty when it doesn't)."""
    if not text or not EYE_ASK.search(text):
        return ""
    # the colour named next to "eyes" ("black hair, blue eyes" -> blue): the nearest colour word wins
    best = None
    for m in EYE_ASK.finditer(text):
        for words, real in EYE_COLORS:
            for c in re.finditer(rf"\b({words})", text, re.I):
                d = m.start() - c.end() if c.end() <= m.start() else c.start() - m.end()
                if d <= 40 and (best is None or d < best[0]):
                    best = (d, real)
    return f"The new eye color is {best[1]}. {EYE_REAL}" if best else EYE_REAL

# Eye colour kept ("the eyes ... need to be the same if not stated otherwise; now they drift and
# look unreal"). The 27B enhancer guessed the reference eyes in words and got them wrong (grey/blue references became
# "deep brown", "warm hazel", "blue-green to warm hazel"), and H3 paints the words. So the iris colour is measured in
# the reference photos (MediaPipe iris landmarks, white-balanced on the eye whites), written into the instruction,
# and any other eye colour the enhancer writes is replaced with it in the caption.
_EYE_OUTLINES = ([33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
                 [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466])
EYE_FIXED = "The eye color stays exactly as in the reference:"   # the caption step finds the measured line by this


def eye_reading(t):
    """Measured iris colour of the biggest face: (L, a, b, L_relative_to_eye_whites), or None when the eyes are too
    small, too dark or not found (then nothing is added and the references alone decide)."""
    try:
        import mediapipe as mp
        from PIL import ImageDraw
        from skimage import color as skc
        from .ghostai_content import _faces, _landmarker, _to_pil
        pil = _to_pil(t).convert("RGB") if not isinstance(t, Image.Image) else t.convert("RGB")
        boxes, det = _faces(pil), _landmarker()
        if not boxes or det is None:
            return None
        x1, y1, x2, y2 = boxes[0]
        w, h = x2 - x1, y2 - y1
        cx1, cy1 = int(max(0, x1 - .5 * w)), int(max(0, y1 - .5 * h))
        crop = pil.crop((cx1, cy1, int(min(pil.width, x2 + .5 * w)), int(min(pil.height, y2 + .5 * h))))
        res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(np.asarray(crop))))
        if not res.face_landmarks or len(res.face_landmarks[0]) < 478:
            return None
        lm, a = res.face_landmarks[0], np.asarray(crop).astype(np.float32)
        W, H = crop.size
        yy, xx = np.mgrid[0:H, 0:W]
        irs, whites, radii = [], [], []
        for c in (468, 473):
            px, py = lm[c].x * W, lm[c].y * H
            r = float(np.mean([math.hypot(lm[k].x * W - px, lm[k].y * H - py) for k in range(c + 1, c + 5)]))
            outline = min(_EYE_OUTLINES, key=lambda o: math.hypot(np.mean([lm[k].x * W for k in o]) - px,
                                                                  np.mean([lm[k].y * H for k in o]) - py))
            m = Image.new("L", crop.size, 0)
            ImageDraw.Draw(m).polygon([(lm[k].x * W, lm[k].y * H) for k in outline], fill=255)
            inside = np.asarray(m) > 0
            d = np.hypot(xx - px, yy - py) / max(r, 1.0)
            pix = a[inside & (d > .4) & (d < .92)]          # the iris ring: no pupil, no lids
            if len(pix) < 20:
                continue
            lum = pix.mean(1)
            irs.append(pix[(lum > np.percentile(lum, 15)) & (lum < np.percentile(lum, 85))])  # no catchlight / lashes
            wh = a[inside & (d > 1.15)]
            if len(wh) > 10:
                wl = wh.mean(1)
                whites.append(wh[wl >= np.percentile(wl, 60)])
            radii.append(r)
        if not irs or not whites or np.mean(radii) < 7:
            return None
        iris, white = np.median(np.concatenate(irs), 0), np.median(np.concatenate(whites), 0)
        gain = np.clip(white.mean() / np.maximum(white, 1), .9, 1.1)   # only a mild colour-cast correction
        L, A, B = skc.rgb2lab((np.clip(iris * gain, 0, 255) / 255)[None, None])[0, 0]
        Lw = skc.rgb2lab((white / 255)[None, None])[0, 0][0]
        if Lw < 25:
            return None
        return float(L), float(A), float(B), float(L / max(Lw, 1))
    except Exception as e:  # never fail a render over this
        print(f"[GhostAI] could not measure the eye color: {e}")
        return None


def eye_words(reading):
    """A measured iris colour in plain, muted words (how such eyes look in an ordinary photo)."""
    L, A, B, rel = reading
    c, hue = math.hypot(A, B), math.degrees(math.atan2(B, A)) % 360
    tone = "light " if rel > .62 else "dark " if rel < .32 else ""
    if c < 3.5:   # a named tint ("faint green tint") came out clearly green: near-neutral eyes are just grey
        return f"{tone}grey" if tone != "dark " else "dark grey-brown"
    if hue >= 300 or hue < 80:
        return "very dark brown" if rel < .25 else "dark brown" if tone == "dark " else (
            "light amber-brown" if tone == "light " else "warm medium brown")
    if tone == "dark " and hue < 130:
        return "dark brown"
    if hue < 95:
        return f"{tone}hazel-brown"
    if hue < 130:
        return f"{tone}grey-green with a hint of hazel" if c < 7 else f"{tone}hazel"
    if hue < 165:
        return f"{tone}{'grey-green' if c < 7 else 'green'}"
    if hue < 192:
        return f"{tone}grey-blue with a hint of green"
    return f"{tone}{'grey-blue' if c < 12 else 'blue'}"


def eye_sentence(readings, pics):
    """The fixed eye line for the instruction (empty when nothing could be measured)."""
    got = [r for r in readings if r]
    if not got:
        return ""
    words = eye_words(tuple(float(np.mean([r[i] for r in got])) for i in range(4)))
    refs = _join([f"<Picture {p}>" for p in pics])
    return (f"{EYE_FIXED} both eyes have {words} irises, the natural eye color of {refs}, with the same "
            f"pattern and depth of color as in {'that photo' if len(pics) == 1 else 'those photos'}: one calm, muted, "
            "even iris color, the way ordinary eyes look in a normal portrait photo.")


_EYE_WORD = r"(?:eyes?|iris(?:es)?)"
_COLOR = (r"(?:blue|green|hazel|brown|amber|gr[ae]y|honey|golden|gold|olive|teal|turquoise|aqua|violet|purple|"
          r"chestnut|chocolate|caramel|copper|steel|slate|icy|ice|emerald|jade|moss|cognac|whiskey|black)")
_TONE = (r"(?:warm|cool|deep|dark|light|pale|soft|muted|rich|bright|vivid|natural|striking|clear|medium|intense|"
         r"piercing|sparkling|luminous|greyish|grayish|greenish|bluish|brownish|golden)")
_COLOR_PHRASE = re.compile(rf"\b(?:{_TONE}[\s-]+)*{_COLOR}(?:(?:[\s-]+|\s*(?:to|and|or|with)\s+)(?:{_TONE}[\s-]+)*"
                           rf"{_COLOR})*(?:[\s-]+(?:ring|flecks?|tones?|hues?|centers?|centre))?\b", re.I)


def keep_eye_color(cap, fallback):
    """Puts the measured eye colour into the enhancer's caption: colour words written next to 'eyes'/'iris' become
    the measured colour, and the fixed eye line closes the description."""
    m = re.search(re.escape(EYE_FIXED) + r"[^.]*\.", fallback or "")
    if not m:
        return cap
    line = m.group(0)
    words = re.search(r"have (.+?) irises", line).group(1)
    out = []
    for sent in re.split(r"(?<=[.!?])\s+", cap):
        if re.search(rf"\b{_EYE_WORD}\b", sent, re.I):
            eyes = [e.span() for e in re.finditer(rf"\b{_EYE_WORD}\b", sent, re.I)]

            def swap(c):
                after = sent[c.end():c.end() + 12].lower()
                if re.match(r"[\s-]*(hair|skin|brow|lash|lid|pupil|eyeliner|mascara|shadow|circle|backdrop|background|wall|light)", after):
                    return c.group(0)
                near = min(min(abs(c.start() - e1), abs(e0 - c.end())) for e0, e1 in eyes)
                return words if near <= 60 else c.group(0)
            sent = _COLOR_PHRASE.sub(swap, sent)
        out.append(sent)
    return " ".join(out).strip() + " " + line


# Edits render at ~2 MP: at 4 MP some seed/image pairs fell apart (stair-step blocks on the wall, crunchy skin;
# 2026-12-02 A/B with the same seed: 2 MP clean). Keep Detail returns the edit at the original's full resolution.
EDIT_AREA = 1440 * 1440


def safe_file_name(name):
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "", (name or "")).strip()
    return re.sub(r"\s+", " ", name)[:80]


def _input_files():
    d = folder_paths.get_input_directory()
    files = [f for f in os.listdir(d) if os.path.isfile(os.path.join(d, f))]
    return sorted(folder_paths.filter_files_content_types(files, ["image"]))


def _load(name):
    img = node_helpers.pillow(Image.open, folder_paths.get_annotated_filepath(name))
    img = node_helpers.pillow(ImageOps.exif_transpose, img).convert("RGB")
    return torch.from_numpy(np.array(img).astype(np.float32) / 255.0)[None,]


def _canvas(aspect, megapixels):
    a, b = (int(x) for x in aspect.split(":"))
    area = float(megapixels) * 1024 * 1024
    h = round(math.sqrt(area * b / a) / 32) * 32
    w = round(h * a / b / 32) * 32
    return w, h


def _join(items):
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


FACE_SOFTEN = 0.018  # blur radius as a share of the face width (SFace-tuned: .055 too new, .032 still too far; 0 = copies)


def similarity_blur(similarity):
    """The panel's Similarity (0-100 %) -> how much the reference faces are softened for H3. 70 % (default) = 0.018,
    100 % = no softening (near twin), 0 % = 0.06 (only a family resemblance)."""
    s = max(0.0, min(100.0, float(similarity)))
    return 0.06 * (1.0 - s / 100.0)


def soften_faces(t, strength=FACE_SOFTEN):
    """A copy of the photo with the biggest face softly blurred: H3 still gets head shape, coloring, skin and hair,
    but not the exact features it would copy."""
    try:
        from PIL import ImageDraw, ImageFilter
        from .ghostai_content import _faces, _from_pil, _to_pil
        pil = _to_pil(t)
        boxes = _faces(pil)
        if not boxes:
            return t
        x1, y1, x2, y2 = boxes[0]
        w, h = x2 - x1, y2 - y1
        blurred = pil.filter(ImageFilter.GaussianBlur(max(2, w * strength)))
        mask = Image.new("L", pil.size, 0)
        cx = (x1 + x2) / 2
        ImageDraw.Draw(mask).ellipse((cx - .52 * w, y1 - .02 * h, cx + .52 * w, y2 + .06 * h), fill=255)
        mask = mask.filter(ImageFilter.GaussianBlur(max(2, w * .06)))
        return _from_pil(Image.composite(blurred, pil, mask))
    except Exception as e:  # never fail a render over this
        print(f"[GhostAI] could not soften the reference face: {e}")
        return t


# H3 makes women look older than the references (worse with softened faces): keep their apparent age (never write <18)
AGE = ("The new person has the same apparent age as the people in the face photos and never looks older: when they are "
       "young adults, so is the new person, with a youthful, fresh face, full soft cheeks, smooth young skin and no "
       "lines or signs of aging.")


def originality(face_pics, similarity=70):
    """How close the face is to the face photos, from the panel's Similarity slider. Never a pixel copy: even at 100 %
    H3 builds a new face. Low = a new person with a family resemblance, mid = like a sister, high = a near twin."""
    refs = [f"<Picture {p}>" for p in face_pics]
    if not refs:
        return AGE
    s = max(0, min(100, int(similarity)))
    one = len(refs) == 1
    who = f"the person in {refs[0]}" if one else f"the people in {_join(refs)}"
    blend = "" if one else "a blend that keeps "
    keep = ("the same face type and the same striking features and attractiveness (eye shape and color, lips, nose "
            "type, cheekbones, brows, facial harmony)")
    if s >= 85:
        line = (f"This is a new person who looks almost exactly like {who}, a near twin: {blend}{keep}"
                f"{'' if one else ' of their faces'}, the same proportions, with only tiny differences.")
    elif s >= 40:
        line = (f"This is a new person who closely resembles {who}{', like a sister' if one else ''}: {blend}{keep}"
                f"{'' if one else ' of their faces and their overall beauty'}, with only small differences in the exact "
                f"proportions so that {'the two are' if one else 'she is'} not identical{'' if one else ' to any one of them'}.")
    else:
        line = (f"This is an original, new person with only a family resemblance to {who} (a similar face type, "
                f"coloring and overall impression and the same level of attractiveness), with clearly their own eye "
                f"shape, nose, lips, jawline and brows, so that nobody would mistake them for "
                f"{'that person' if one else 'any one of them'}.")
    return f"{line} {AGE}"


def build_instruction(slots, subject, extra, similarity=70, eyes=""):
    """slots: list of dicts {picture, traits: [keys], text} for the used pictures, numbered from 1.
    A photo with no tags (no traits, no text) is a general reference: its whole look is blended in."""
    by_trait = {}
    for s in slots:
        for t in s["traits"]:
            by_trait.setdefault(t, []).append(s["picture"])
    general = [s["picture"] for s in slots if not s["traits"] and not s["text"]]
    g_refs = [f"<Picture {p}>" for p in general]
    copy_nothing = ("Copy nothing else from the pictures: not their clothing, jewelry, makeup, background, lighting, "
                    "pose, head angle or camera framing.")

    if len(general) == len(slots):  # nothing tagged: blend everyone
        if len(g_refs) == 1:
            first = (f"Create a studio headshot of one single, new {subject} based on the person in {g_refs[0]}: "
                     "the same facial features, hair and coloring.")
        else:
            first = (f"Create a studio headshot of one single, new {subject} who is an even, natural blend of the "
                     f"people in {_join(g_refs)}: mix their face shape, facial features, hair and coloring into one "
                     "coherent new person.")
        lines = [first, copy_nothing, originality(general, similarity), HEADSHOT]
        if eyes and not eye_line(extra):
            lines.append(eyes)
        if extra.strip():
            lines.append(extra.strip())
            if eye_line(extra):
                lines.append(eye_line(extra))
        return " ".join(lines)

    parts = []
    for key in PART_ORDER:
        pics = by_trait.get(key)
        if not pics:
            continue
        refs = [f"<Picture {p}>" for p in pics]
        part = (f"the {WORDS[key]} from {refs[0]}" if len(refs) == 1
                else f"an even, natural blend of the {WORDS[key]} from {_join(refs)}")
        if key == "hairstyle":
            part += (", worn exactly the same way as there (same length, texture, parting, volume and the way it "
                     "falls; not tied back, slicked back or restyled)")
            color_pics = by_trait.get("hair_color", [])
            if color_pics and set(color_pics) != set(pics):
                part += ", but not its color"
        parts.append(part)
    for s in slots:
        if s["text"]:
            parts.append(f"from <Picture {s['picture']}>: {s['text']}")

    if general:  # some photos tagged, some not: tags win, untagged photos fill in the rest
        lines = [
            f"Create a studio headshot of one single, new {subject}. Take these attributes from the reference "
            f"pictures and combine them on this one person: {'; '.join(parts)}. For everything not listed, blend the "
            f"overall look (facial features, hair and coloring) of the {'person' if len(g_refs) == 1 else 'people'} "
            f"in {_join(g_refs)}.",
            copy_nothing,
        ]
    else:  # every photo tagged: exactly the wording that produced ghostai_headshot_00008
        lines = [
            f"Create a studio headshot of one single, new {subject}. Take only these attributes from the reference "
            f"pictures and combine them on this one person: {'; '.join(parts)}.",
            copy_nothing + " Any facial feature not listed above is new and should look natural and "
            "coherent with the listed ones.",
        ]
    lines.append(originality(sorted(set(by_trait.get("face", []) or general)), similarity))
    # photos that only give hair / eye color / skin tone must not lend their face
    identity = by_trait.get("face", []) or general
    if identity:
        others = [f"<Picture {s['picture']}>" for s in slots
                  if s["picture"] not in identity and s["picture"] not in general]
        if others:
            one = len(others) == 1
            lines.append(f"The facial identity comes only from {_join([f'<Picture {p}>' for p in identity])}; "
                         f"the face must not resemble the person in {_join(others)}, which only "
                         f"{'supplies' if one else 'supply'} the attributes listed for {'it' if one else 'them'}.")
    masked = [f"<Picture {s['picture']}>" for s in slots if s.get("masked")]
    if masked:
        lines.append(f"In {_join(masked)} the face is hidden by a grey oval on purpose: "
                     f"{'it supplies' if len(masked) == 1 else 'they supply'} only the hair. Never draw a grey shape.")
    lines.append(HEADSHOT)
    if eyes and not eye_line(extra):
        lines.append(eyes)
    if extra.strip():
        lines.append(extra.strip())
        if eye_line(extra):
            lines.append(eye_line(extra))
    return " ".join(x for x in lines if x)


class GhostAIFaceBuilder:
    @classmethod
    def INPUT_TYPES(cls):
        files = [NONE] + _input_files()
        req = {}

        def slot(i):
            req[f"image_{i}"] = (files, {"default": NONE})  # upload + preview handled by web/ghostai_face_builder.js
            for key, label, _ in TRAITS:
                req[f"{i}_{key}"] = ("BOOLEAN", {"default": False, "label_on": label, "label_off": label})
            req[f"{i}_other"] = ("STRING", {"default": "", "multiline": False,
                                            "placeholder": f"other things to take from image {i} (optional)"})

        for i in range(1, 5):
            slot(i)
        # subject / megapixels are kept only so saved widget positions never shift; the node uses SUBJECT / FIXED_MP
        req["subject"] = (["person", "woman", "man"], {"default": "person"})
        req["aspect_ratio"] = (ASPECTS, {"default": "1:1"})
        req["megapixels"] = (MEGAPIXELS, {"default": "4"})
        req["extra"] = ("STRING", {"default": "", "multiline": True,
                                   "placeholder": "optional extra wording added to the instruction (e.g. matte skin, no shine)"})
        # slots 5-6 come after the settings so workflows saved with 4 slots keep their widget positions
        for i in range(5, SLOTS + 1):
            slot(i)
        req["generations"] = (["1", "2", "3", "4"], {"default": "1", "tooltip": "How many different takes H3 renders from the same prompt."})
        # added later, at the end so saved workflows keep their widget positions
        req["name"] = ("STRING", {"default": "", "tooltip": "Character name: results are saved as '<name> Front.png'."})
        req["mode"] = (["create", "edit"], {"default": "create"})
        req["edit_image"] = (files, {"default": NONE})
        req["edit_text"] = ("STRING", {"default": "", "multiline": True})
        req["similarity"] = ("INT", {"default": 70, "min": 0, "max": 100, "step": 5,
                                     "tooltip": "How close the face is to the reference faces: 0 = new person, 100 = near twin."})
        # optional, so prompts saved before it existed still validate
        opt = {"edit_ref": (files, {"default": NONE, "tooltip": "Edit only: an optional photo of the feature to take "
                                                                "(a birthmark, scar, nose, hairstyle ...)."})}
        return {"required": req, "optional": opt}

    # later outputs are appended at the end so links in older saved workflows stay valid
    # one compact "job" output; the GhostAI Job node unpacks it (picture_1-6, pe_input, instruction, width, height, takes)
    RETURN_TYPES = ("GHOSTAI_JOB",)
    RETURN_NAMES = ("job",)
    FUNCTION = "build"
    CATEGORY = "GhostAI"
    DESCRIPTION = ("Up to 6 reference photos. Untagged photos are blended in as a whole; tags take only those traits. "
                   "Outputs the used photos in order (face photos first), the prompt-enhancer input and the canvas size.")

    def build(self, subject, aspect_ratio, megapixels, extra, generations="1", name="", mode="create", edit_image=NONE,
              edit_text="", similarity=70, edit_ref=NONE, **kw):
        n = int(generations)
        file_name = f"{safe_file_name(name)} Front" if safe_file_name(name) else ""
        if mode == "edit":  # the image + the change in plain words, straight to H3 (no enhancer rewrite)
            if not edit_image or edit_image == NONE:
                raise ValueError("GhostAI Face Builder: add the image to edit (or press Edit this on a Gallery take).")
            text = (edit_text or "").strip().rstrip(".")
            ref = _load(edit_ref) if edit_ref and edit_ref != NONE else None  # "" (older saved workflows) = none
            if not text and ref is None:
                raise ValueError("GhostAI Face Builder: describe what to change in the edit field (or add a reference photo).")
            img = _load(edit_image)
            keep_eyes = ""
            if not EYE_ASK.search(text):
                r = eye_reading(img)
                if r:
                    keep_eyes = (f"The eyes keep exactly their {eye_words(r)} iris color from <Picture 1>, the same "
                                 "calm, natural look as there.")
            if ref is not None:  # <Picture 2> = the reference: only the named feature comes over
                instruction = f"Edit <Picture 1>: {text or FACE_EDIT_REF_DEFAULT}. {FACE_EDIT_REF} {eye_line(text)} {keep_eyes} {FACE_EDIT_KEEP}"
            else:
                instruction = f"Edit <Picture 1>: {text}. {eye_line(text)} {keep_eyes} {FACE_EDIT_KEEP}"
            instruction = re.sub(r"  +", " ", instruction)
            ih, iw = img.shape[1], img.shape[2]
            k = math.sqrt(EDIT_AREA / (iw * ih))
            w, h = max(32, round(iw * k / 32) * 32), max(32, round(ih * k / 32) * 32)
            pe_input = f"User Editing Instruction: {json.dumps(instruction, ensure_ascii=False)}\nUser Aspect Ratio Selection: adaptive"
            return ((img, ref, None, None, pe_input, instruction, w, h, None, None, n >= 2, n >= 3, n >= 4,
                     img, False, file_name, img, ref, None, None, None, None),)
        subject, megapixels = SUBJECT, FIXED_MP
        found = []
        for i in range(1, SLOTS + 1):
            name = kw.get(f"image_{i}", NONE)
            traits = [key for key, _, _ in TRAITS if kw.get(f"{i}_{key}")]
            text = (kw.get(f"{i}_other") or "").strip()
            if name == NONE:
                continue
            found.append((name, traits, text))
        if not found:
            raise ValueError("GhostAI Face Builder: add at least one reference photo.")

        # An untagged photo counts as tagged with every trait no tagged photo claims, so it goes through the same
        # explicit "take X from picture N, copy nothing else" wording that gives clean studio shots (a loose
        # "blend these people" sentence made MiniMax recreate the first photo instead). Tags always win.
        claimed = {t for _, traits, text in found if traits or text for t in traits}
        rest = [key for key, _, _ in TRAITS if key not in claimed]
        found = [(n, traits if (traits or text) else list(rest), text) for n, traits, text in found]
        found = [f for f in found if f[1] or f[2]]  # an untagged photo with nothing left to fill adds nothing
        if not found:
            raise ValueError("GhostAI Face Builder: add at least one reference photo.")

        found.sort(key=lambda f: "face" not in f[1])  # face photos first
        images = [_load(f[0]) for f in found]
        masked = []
        for i, f in enumerate(found):
            if f[1] and set(f[1]) <= {"hairstyle", "hair_color"} and not f[2]:
                try:
                    from .ghostai_content import hide_person, _from_pil, _to_pil
                    pil, hid, _ = hide_person(_to_pil(images[i]), "face")
                    if hid:
                        images[i] = _from_pil(pil)
                        masked.append(i)
                except Exception as e:  # never fail a render over the mask
                    print(f"[GhostAI] could not hide the face in a hair-only photo: {e}")
        slots = [{"picture": i + 1, "traits": f[1], "text": f[2], "masked": i in masked} for i, f in enumerate(found)]
        # H3 sees the faces softened (the enhancer still reads them sharp and describes them in words): a sharp face
        # in H3's references gets copied (SFace 0.5-0.6 = same person), a softened one only guides the general look.
        blur = similarity_blur(similarity)
        h3_images = [soften_faces(t, blur) if t is not None and i not in masked and blur > 0 else t
                     for i, t in enumerate(images)]

        # the eye colour comes from the photos tagged "eye color" (an untagged photo carries it too), read sharp
        eye_pics = [sl["picture"] for sl in slots if "eye_color" in sl["traits"] and not sl["masked"]]
        eyes = eye_sentence([eye_reading(images[p - 1]) for p in eye_pics], eye_pics) if eye_pics else ""
        if eyes:
            print(f"[GhostAI] eye color kept from the references: {eyes.split(' irises')[0].split('have ')[-1]}")
        instruction = build_instruction(slots, subject, extra, similarity, eyes)
        pe_input = f"User Editing Instruction: {json.dumps(instruction, ensure_ascii=False)}\nUser Aspect Ratio Selection: {aspect_ratio}"
        w, h = _canvas(aspect_ratio, megapixels)
        images += [None] * (SLOTS - len(images))
        h3_images += [None] * (SLOTS - len(h3_images))
        # ..., edit_source (none when creating), use_enhancer (the 27B enhancer writes the prompt), file_name, h3_picture_1-6
        return ((*images[:4], pe_input, instruction, w, h, *images[4:], n >= 2, n >= 3, n >= 4, None, True, file_name,
                 *h3_images),)

    @classmethod
    def IS_CHANGED(cls, **kw):
        m = hashlib.sha256()
        for key in [f"image_{i}" for i in range(1, SLOTS + 1)] + ["edit_image", "edit_ref"]:
            name = kw.get(key, NONE)
            if name and name != NONE and folder_paths.exists_annotated_filepath(name):
                with open(folder_paths.get_annotated_filepath(name), "rb") as f:
                    m.update(f.read())
        m.update(json.dumps({k: v for k, v in kw.items()}, sort_keys=True, default=str).encode())
        return m.hexdigest()

    @classmethod
    def VALIDATE_INPUTS(cls, **kw):
        for key in [f"image_{i}" for i in range(1, SLOTS + 1)] + ["edit_image", "edit_ref"]:
            name = kw.get(key, NONE)
            if name and name != NONE and not folder_paths.exists_annotated_filepath(name):
                return f"Invalid image file: {name}"
        return True


def _usable(text):
    """A real caption: long enough and in readable text (a failed enhancer run produces nothing or token soup)."""
    t = (text or "").strip()
    if len(t) < 80:
        return False
    odd = sum(1 for ch in t if ord(ch) > 0x2E7F or ch == "\ufffd")  # CJK / replacement chars in an English caption
    return odd / len(t) < 0.02


# the 27B enhancer paraphrases the look into "fine pores", "sharp focus", "high-end" ...: H3 then draws crunchy pores
_GLOSSY = [
    (r"\b(?:with|showing|and|including)?\s*(?:clearly\s+)?(?:visible|fine|subtle|tiny|natural|realistic)?\s*(?:skin\s+)?pores?\b(?:\s+and\s+fine\s+texture)?", ""),
    (r"\b(?:high[- ]end|crisp|hyper[- ]?detailed|ultra[- ]?detailed|highly detailed)\s*", ""),
    (r"\bpouty\b", "full"),
    (r"\b(?:a\s+)?(?:slight\s+|subtle\s+|soft\s+|playful\s+|gentle\s+)?(?:smil(?:e|es|ing)|smirk(?:s|ing)?|grin(?:s|ning)?|pout(?:s|ing)?)\b", "a neutral, closed mouth"),
    (r"\b(?:her|his|their|the)\s+head\s+(?:is\s+)?(?:slightly\s+)?(?:tilted|tilting|cocked|turned)(?:\s+(?:to|toward)\s+(?:the\s+)?(?:one\s+)?(?:side|left|right))?", "the head level and straight"),
    (r"\b(?:slightly\s+)?(?:tilted|cocked|turned)\s+head\b|\bhead\s+tilt(?:ed)?\b", "level, straight head"),
    (r"\b(?:playful|flirty|flirtatious|sultry|seductive)\b", "calm"),
    (r"\bfemale\s+model\b", "woman"),
    (r"\bmale\s+model\b", "man"),
    (r"\b(?:a\s+)?(?:large\s+)?softbox(?:\s+key)?(?:\s+light(?:ing)?)?(?:\s+(?:and|with)\s+(?:a\s+)?gentle\s+fill(?:\s+light)?)?", "soft natural daylight"),
    (r"\b(?:professional\s+)?studio\s+lighting\b", "soft natural light"),
    (r"\b(?:glamou?r|beauty)\s+lighting\b|\bbeauty\s+dish\b", "soft natural light"),
    (r"\b(?:rim|hair|kicker)\s+light(?:ing)?\b", "soft light"),
]


def soften_caption(cap):
    """Takes the glossy-beauty words out of the enhancer's caption and ends it with our exact look sentence."""
    for pat, rep_ in _GLOSSY:
        cap = re.sub(pat, rep_, cap, flags=re.I)
    cap = re.sub(r"\s+,", ",", re.sub(r",\s*,", ",", re.sub(r"[ \t]{2,}", " ", cap)))
    cap = re.sub(r",\s*\.", ".", cap).strip()
    return f"{cap} {LOOK}"


def enhancer_caption(answer):
    """The expanded_caption from the 27B enhancer's JSON answer, read leniently (code fences, stray text, bad escapes)."""
    t = (answer or "").strip()
    m = re.search(r"\{.*\}", t, re.S)
    if m:
        try:
            d = json.loads(m.group(0))
            if isinstance(d, dict) and isinstance(d.get("expanded_caption"), str):
                return d["expanded_caption"].strip()
        except ValueError:
            pass
    m = re.search(r'"expanded_caption"\s*:\s*"(.*?)"\s*(?:,\s*"[a-z_]+"\s*:|\}\s*$)', t, re.S)
    return m.group(1).replace('\\"', '"').strip() if m else ""


class GhostAICaption:
    """Takes the prompt the 27B enhancer wrote. If the enhancer failed (no answer, broken JSON or garbled text), the
    builder's own instruction goes to H3 instead, so H3 never renders from an empty or garbled prompt."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"json_string": ("STRING", {"forceInput": True}), "fallback": ("STRING", {"forceInput": True})}}

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("prompt",)
    FUNCTION = "pick"
    CATEGORY = "GhostAI"

    def pick(self, json_string, fallback):
        cap = enhancer_caption(json_string)
        if _usable(cap):
            return (soften_caption(keep_eye_color(cap, fallback)),)
        print(f"[GhostAI] the prompt enhancer gave no usable prompt ({len(json_string or '')} chars); using the "
              f"builder's instruction instead")
        return (fallback,)


NODE_CLASS_MAPPINGS = {"GhostAIFaceBuilder": GhostAIFaceBuilder, "GhostAICaption": GhostAICaption}
NODE_DISPLAY_NAME_MAPPINGS = {"GhostAIFaceBuilder": "GhostAI Face Builder", "GhostAICaption": "GhostAI Enhancer Caption"}
