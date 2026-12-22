"""GhostAI Character Sheet: one character from 11 angles, built step by step.

Front face + front body are your uploads. The other 9 angles render one at a time, in any order the references allow:
the profiles, the 3/4 faces and the back can go first, a body angle needs its face angle. Every rendered angle is
used right away (no Keep step) and can be regenerated at any time. character.json keeps the seeds, the rendered angles
and what each angle was built from: if a reference changes, the angles built from it count as blank again. Saved to ComfyUI/output/characters/<name>/; the Content Generator reads it.
Panel: web/ghostai_sheet.js (SLOTS / REFS / STEPS must match)."""

import hashlib
import io as _io
import json
import math
import os
import random
import shutil
import re
import time
import zipfile

import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFilter, ImageFont

import comfy.model_management
import comfy.utils
import folder_paths
import nodes

from .ghostai_nodes import _load
from .ghostai_results import thumb_path
from .ghostai_hairlock import hair_lock

SEXES = ["woman", "man"]
# neutral wording: the images already show who the person is (no woman/man choice needed)
PERSON = {"n": "person", "p": "their", "s": "the person"}
SAMPLER = dict(steps=6, cfg=1.0, sampler_name="euler", scheduler="simple")  # same as the Face/Body Builder
BODY_AREA = 2048 * 2048  # H3 is tuned for ~4 MP
FACE_SIZE = 2048
# 3/4 face views (two references) broke down at 4 MP on some seeds (grainy skin, blotchy backdrop; 2026-12-02 A/B with
# the same seed: 2 MP clean); they render at ~2 MP and are resized to FACE_SIZE so every face angle has the same size
FACE_SIZE_3Q = 1440

# key, label, kind, upload?  (body order = sheet columns). Every angle looks inward, toward the Back column in the
# middle: the "right" angles (nose toward the right of the frame) sit left of it, the "left" angles right of it, so the
# two profiles look at each other. Keys and the way each angle faces are unchanged.
SLOTS = [
    ("body_front", "Front", "body", True),
    ("body_3q_right", "3/4 right", "body", False),
    ("body_side_right", "Side right", "body", False),
    ("body_3q_back_right", "3/4 back right", "body", False),
    ("body_back", "Back", "body", False),
    ("body_3q_back", "3/4 back left", "body", False),
    ("body_side_left", "Side left", "body", False),
    ("body_3q_left", "3/4 left", "body", False),
    ("face_front", "Face front", "face", True),
    ("face_3q_right", "Face 3/4 right", "face", False),
    ("face_profile_right", "Profile right", "face", False),
    ("face_profile_left", "Profile left", "face", False),
    ("face_3q_left", "Face 3/4 left", "face", False),
    ("head_back", "Back of head", "face", False),
    ("face_3q_back", "Face 3/4 back left", "face", False),
    ("face_3q_back_right", "Face 3/4 back right", "face", False),
]
# Expressions: the most common ones, each built from the face front alone, same framing and light,
# so a character's own smile, laugh or pout stays the same across content and LoRA datasets. (key, label, how it looks)
# Worded as small, natural movements: H3 exaggerates whatever it is told.
EXPRESSIONS = [
    ("expr_soft_smile", "Soft smile", "a soft, gentle smile with the lips CLOSED, no teeth showing at all: only the "
     "corners of the mouth gently raised, the cheeks lifted a little, the eyes calm and friendly with a slight crinkle "
     "at the outer corners"),
    ("expr_big_smile", "Big smile", "a big, genuine open smile showing the upper teeth: the cheeks pushed up, the eyes "
     "narrowed a little with natural crinkles at the outer corners"),
    ("expr_laugh", "Laughing", "laughing naturally: the mouth open wide showing the teeth, the cheeks high, the eyes "
     "squeezed half closed with crinkles at the corners, the head tipped back only very slightly"),
    ("expr_smirk", "Smirk", "a lopsided, one-sided smirk with the lips closed and no teeth: only the corner of the "
     "mouth on the left side of the image is pulled up into a half-smile, the corner on the right side of the image "
     "stays level, so the mouth is clearly uneven; a knowing, playful look, the eyes a little narrowed"),
    ("expr_pout", "Pout", "a playful pout, like blowing a kiss: the lips pushed gently forward and pursed, the cheeks "
     "slightly drawn in, the eyes relaxed"),
    ("expr_sultry", "Sultry", "a sultry, confident look: the lips closed or barely parted and relaxed, the eyelids "
     "slightly lowered, a calm, intense gaze straight into the camera, no smile"),
    ("expr_surprised", "Surprised", "pleasantly surprised: the eyebrows raised, the eyes wide open, the mouth open in a "
     "small round 'oh'"),
    ("expr_tongue", "Tongue out", "a playful, cheeky face: the tip of the tongue sticking out a little between the "
     "teeth, a small smile, the eyes bright and slightly narrowed"),
]
SLOTS += [(k, label, "expr", False) for k, label, _ in EXPRESSIONS]
EXPR_WORDS = {k: words for k, _, words in EXPRESSIONS}
GENERATED = [s[0] for s in SLOTS if not s[3]]
FACE_COLUMN = {"face_front": 0, "face_3q_right": 1, "face_profile_right": 2, "face_3q_back_right": 3, "head_back": 4,
               "face_3q_back": 5, "face_profile_left": 6, "face_3q_left": 7}

# what each angle needs (<Picture 1>, <Picture 2>, ...). No fixed order: the profiles and the back can go first.
# Face angles need only the face; body angles need the face, the full body and (where there is one) their face angle.
# Turned body angles are neck-down by default (2026-12-06, see NECK_DOWN): built from the body front alone. HEAD_REFS
# are the old with-head references, still used for a character whose character.json says "neck_down": false.
HEAD_REFS = {
    "body_3q_left": ["body_front", "face_front", "face_3q_left"],
    "body_side_left": ["body_front", "face_front", "face_profile_left"],
    "body_back": ["body_front", "face_front"],
    "body_side_right": ["body_front", "face_front", "face_profile_right"],
    "body_3q_right": ["body_front", "face_front", "face_3q_right"],
}
REFS = {
    "face_profile_left": ["face_front"],
    "face_profile_right": ["face_front"],
    "face_3q_left": ["face_front"],
    "face_3q_right": ["face_front"],
    # the back of the head is rebuilt from the two profiles (from the fronts alone a character's two pigtails
    # came out as loose hair in 4/4 takes; the side views show how the hair is worn and where it is held)
    "head_back": ["face_front", "face_profile_left", "face_profile_right", "body_front"],
    **{k: ["body_front"] for k in HEAD_REFS},
    **{k: ["face_front"] for k, *_ in EXPRESSIONS},
    # the 3/4 back views (2026-12-16, so a LoRA dataset has every angle), one to each side: turned on from the back
    # toward the left or the right side, so each is built from its back view plus the side view it turns toward (the
    # hair and the outline of the face from <Picture 2>). They need the back first. ("face_3q_back" / "body_3q_back" are
    # the left ones: their keys stay as they were first made.)
    "face_3q_back": ["head_back", "face_profile_left"],
    "body_3q_back": ["body_back", "body_side_left"],
    "face_3q_back_right": ["head_back", "face_profile_right"],
    "body_3q_back_right": ["body_back", "body_side_right"],
}
# What an angle goes blank for when it changes (default: all its references). "The back is separate": regenerating a
# profile or a 3/4 no longer blanks the back of the head (the profiles are only its inspiration), and the 3/4 back
# views go blank only when their back view changes (2026-12-16).
TRACK = {"head_back": ["face_front", "body_front"], "face_3q_back": ["head_back"], "body_3q_back": ["body_back"],
         "face_3q_back_right": ["head_back"], "body_3q_back_right": ["body_back"]}


def tracked(k):
    return TRACK.get(k) or list(set(REFS[k]) | set(HEAD_REFS.get(k, [])))
# The other profile as a helper (the two profiles came out with different noses and chins). Once one
# profile is kept, the other profile also gets <Picture 2>: the kept profile's FRONT EDGE ONLY (forehead, nose, lips,
# chin) as a flat dark silhouette, flipped to face the same way. History: as a photo it leaked a big mark onto the clear
# cheek; as a whole-head silhouette (or cut at the chin, or the whole face back to the ear) it pushed a one-sided braid
# onto the wrong side. The front edge carries no skin, hair or ear, so nothing one-sided can come across. Measured
# 2026-12-03 (Mia braid + New character mark, 3 seeds each): outline gap to the kept profile 1.3-1.8% without -> 0.5-1.1%
# with it, braid and mark right in 6/6. Not tracked for staleness.
OPTIONAL = {"face_profile_left": ["face_profile_right"], "face_profile_right": ["face_profile_left"]}
# every angle's required references come earlier in this list (or are uploads)
STEPS = ["face_profile_left", "face_profile_right", "face_3q_left", "face_3q_right", "head_back", "face_3q_back",
         "face_3q_back_right", "body_back", "body_side_left", "body_3q_left", "body_3q_right", "body_side_right",
         "body_3q_back", "body_3q_back_right"] \
    + [k for k, *_ in EXPRESSIONS]

# angles are described relative to the frame (left/right side), never "her left", so they can't be mirrored
ANGLES = {
    "body_3q_left": "a three-quarter view: {p} whole body turned about 45 degrees so that {s} faces toward the left edge "
                    "of the image, head turned the same way",
    "body_side_left": "a full side profile: {p} whole body turned 90 degrees so that {s} faces the left edge of the "
                      "image, we see exactly one side of {p} body, head and face in profile",
    "body_back": "seen from directly behind: {s} faces away from the camera toward the backdrop, we see {p} back, the "
                 "back of {p} head and hair and the backs of {p} legs; {p} face is not visible",
    "body_side_right": "a full side profile: {p} whole body turned 90 degrees so that {s} faces the right edge of the "
                       "image, we see exactly one side of {p} body, head and face in profile",
    "body_3q_right": "a three-quarter view: {p} whole body turned about 45 degrees so that {s} faces toward the right "
                     "edge of the image, head turned the same way",
    "face_profile_left": "a true 90-degree side profile, like the side view of an ID photo: {p} nose points to the left side "
                         "of the frame and the back of {p} head is toward the right side; only one eye is visible, and the "
                         "forehead, nose, lips and chin form a clean outline against the backdrop",
    "face_profile_right": "a true 90-degree side profile, like the side view of an ID photo: {p} nose points to the right "
                          "side of the frame and the back of {p} head is toward the left side; only one eye is visible, and "
                          "the forehead, nose, lips and chin form a clean outline against the backdrop",
    # 3/4 views: the old "45 degrees ... halfway to the profile" (with the profile as <Picture 2>) came out at ~40-45°
    # measured (nearly a profile) and lost the face (similarity to the front 0.54-0.77); from the face front alone with
    # this wording: ~22-27° measured (MediaPipe; a full profile reads ~60), similarity 0.73-0.80 (2026-12-03, 2 faces x 3)
    "face_3q_left": "a three-quarter view: {p} head turned about 45 degrees so that {p} nose points toward the left side "
                    "of the frame: both eyes visible, the far eye clearly narrower than the near one and partly behind the "
                    "bridge of the nose, only a narrow strip of the far cheek still visible beyond the nose, and the near "
                    "side of the face seen broadly, from the near eye back to the near cheek and jaw; eyes looking the "
                    "same way as the nose",
    "face_3q_right": "a three-quarter view: {p} head turned about 45 degrees so that {p} nose points toward the right side "
                     "of the frame: both eyes visible, the far eye clearly narrower than the near one and partly behind "
                     "the bridge of the nose, only a narrow strip of the far cheek still visible beyond the nose, and the "
                     "near side of the face seen broadly, from the near eye back to the near cheek and jaw; eyes looking "
                     "the same way as the nose",
}

BODY_PROMPT = (
    "Show the person from <Picture 1> again in a new photograph from a different angle. Everything stays exactly as in "
    "<Picture 1>: the same {n} with the same face (<Picture 2> shows the face up close; use it only for the head, face "
    "and hair), the same hairstyle, hair color, eye color and skin tone, the same body shape and proportions, exactly the "
    "same outfit as in <Picture 1> with nothing added, removed or changed, the same footwear or bare feet as in <Picture 1>, the same plain "
    "light-grey backdrop and floor, the same light, colors and photo look as in <Picture 1>, and the same camera height and "
    "distance, so the whole body from the top of the hair to the feet is in frame at the same size. Only the viewing "
    "angle changes: {angle}.{worn}{extra}{sides}{hair} A relaxed, neutral standing pose with the arms hanging naturally. "
    "Photorealistic, the same natural skin texture as in <Picture 1>, sharp focus."
)
SIDES = (" Features that exist on one side only (scars, moles, freckle patches, a different eye colour in one eye, the "
         "hair parting, tattoos) stay on exactly the same side of the face and body as in the front pictures; nothing is "
         "mirrored or copied to the other side.")
# Consistency: a port-wine mark on one half of the face vanished in a profile, and the hair got tucked
# behind the ear. H3's text encoder sees the pictures, so instead of naming each mark we say which half of the front
# picture faces the camera in this view (described by the picture's own left/right halves, never "her left"), and that
# every mark on that half shows. (near half, far half) of the front picture, per angle:
VIEW_SIDE = {
    "face_profile_left": ("right", "left"), "face_3q_left": ("right", "left"),
    "face_profile_right": ("left", "right"), "face_3q_right": ("left", "right"),
    "body_side_left": ("right", "left"), "body_3q_left": ("right", "left"),
    "body_side_right": ("left", "right"), "body_3q_right": ("left", "right"),
}
# v3: naming mark types ("birthmarks, port-wine stains ...") made H3 paint one onto clear skin, so marks are never named.
# Full side views get mirrored references (MIRRORED below) and only a plain "skin as in the reference" sentence.
SKIN_SAME = (" The skin looks exactly as in <Picture 1>, with every detail on it in the same place: nothing is added, "
             "removed or mirrored.")
# The far half (a character's port-wine mark on the turned-away half vanished from the 3/4 left in 4/4 takes,
# though the far eye, temple and a strip of that cheek are in view). "Shows only near the far edge" let H3 leave it off;
# naming what of the far half is still in view (eye, forehead, temple, cheek beside the nose) brought it back in 3/3 with
# the same seeds, the near cheek still clear. Checked: the near-side mark in the other 3/4 and a mark-free face unchanged.
MARKS_3Q = (" Which side shows: in this view the half of the face, head and body that is on the {near} side of <Picture 1> "
            "faces the camera, and the half on the {far} side of <Picture 1> is turned partly away but still partly in "
            "view: the far eye and the skin around it, the far side of the forehead and temple, and the strip of far cheek "
            "beside the nose. The side facing the camera looks exactly like the {near} half of <Picture 1>, with every "
            "detail of its skin in the same place, and clear wherever that half is clear. The part of the {far} half still "
            "in view looks exactly like that part of <Picture 1>: every detail of its skin around the far eye, on the "
            "forehead and on the cheek shows there in the same place, seen at an angle; nothing is mirrored or left out.")
# (naming the ears made H3 draw them, tucked: the hair is described without them. One-sided hairstyles are described
# without naming any style, which H3 would paint: "worn on one side only stays on that side")
HAIR = (" The hair is styled exactly as in the pictures, side for side: the same parting, length, volume and shape. Hair "
        "that hangs at the sides of the face and head hangs exactly as it does there, never tucked back, pushed aside or "
        "restyled, and hair that is worn on one side only stays on that side, also where that is the far side of the "
        "head.")


def sides_for(key):
    """The one-sided-features sentence for an angle: plain "skin as in the reference" for the full side views (their
    references are mirrored), which half of the front picture faces the camera for 3/4 views, generic for the back."""
    if key not in VIEW_SIDE:
        return SIDES
    if "3q" not in key:
        return SKIN_SAME
    near, far = VIEW_SIDE[key]
    return MARKS_3Q.format(near=near, far=far)
BODY_EXTRA = (" <Picture 3> shows exactly how {p} head, face and hair look from this angle: match them, but take the "
              "clothing only from <Picture 1>.")
# Neck-down turned body angles (the turned bodies kept getting the hair wrong; "wouldn't it be easier if
# the body just didn't have the head?"). The turned and back views are framed from just below the chin to the feet and
# are made from the body front alone, cut the same way, so no head, face or hair is drawn at all. The body front keeps
# its head: it is the head-size ruler the Content Generator uses. The default since 2026-12-06 (tested on a man and a
# long-haired test character: hair right in every shot, head size the same or better); a character can opt out with
# "neck_down": false in its character.json.
NECK_DOWN = True
HEADLESS = {"body_3q_left", "body_side_left", "body_back", "body_side_right", "body_3q_right"}
NECK_REFS = {k: ["body_front"] for k in HEADLESS}
NECK_TAG = "ghostai_framing"   # PNG text chunk: "neck_down" (read by the Content Generator)
NECK_ANGLES = {
    "body_3q_left": "a three-quarter view: {p} whole body turned about 45 degrees so that {p} chest, hips and toes point "
                    "toward the left edge of the image",
    "body_side_left": "a full side profile: {p} whole body turned 90 degrees so that {p} chest and toes point to the left "
                      "edge of the image; we see exactly one side of {p} body",
    "body_back": "seen from directly behind: {s} faces away from the camera toward the backdrop, we see {p} back, the "
                 "back of {p} neck and shoulders and the backs of {p} legs",
    "body_side_right": "a full side profile: {p} whole body turned 90 degrees so that {p} chest and toes point to the "
                       "right edge of the image; we see exactly one side of {p} body",
    "body_3q_right": "a three-quarter view: {p} whole body turned about 45 degrees so that {p} chest, hips and toes point "
                     "toward the right edge of the image",
}
NECK_PROMPT = (
    "Show the person from <Picture 1> again in a new photograph from a different angle. <Picture 1> is framed from just "
    "below the chin down to the feet, and the new photo is framed exactly the same way: the top edge of the image cuts "
    "across the neck just below the chin, so the head is above the frame and never shown, and the body from the neck to "
    "the feet fills the frame at the same size as in <Picture 1>. Everything stays exactly as in <Picture 1>: the same "
    "body shape and proportions, the same skin tone, exactly the same outfit with nothing added, removed or changed, the "
    "same footwear or bare feet, the same plain light-grey backdrop and floor, the same light, colors and photo look, "
    "and the same camera height and distance. Only the viewing angle changes: {angle}.{sides}{hair} A relaxed, neutral "
    "standing pose with the arms hanging naturally. Photorealistic, the same natural skin texture as in <Picture 1>, "
    "sharp focus."
)
NECK_SIDES = (" Which side shows: in this view the half of the body on the {near} side of <Picture 1> faces the camera "
              "and the half on the {far} side is turned away. Whatever is on one side of the body only (tattoos, marks, "
              "a strap, a pocket) stays on exactly that side; nothing is mirrored or copied to the other side.")


# the head is cut off, the hair is not ("cut the head off and keep the hair"): long hair that hangs
# below the chin stays in the cut body front and in every neck-down angle
NECK_HAIR = (" Hair that hangs below the chin in <Picture 1> is in the frame here too: exactly as long, as thick and the "
             "same colour, hanging naturally from above the top edge of the frame and seen from this angle (in the back "
             "view it falls down the back). If no hair hangs below the chin in <Picture 1>, none shows here.")


def neck_prompt(key, pr, hair=True, v=None):
    v = v or {}
    sides = NECK_SIDES.format(near=VIEW_SIDE[key][0], far=VIEW_SIDE[key][1]) if key in VIEW_SIDE else SIDES
    return NECK_PROMPT.format(angle=vary(NECK_ANGLES[key].format(**pr), v), sides=v.get("tilt", "") + sides,
                              hair=NECK_HAIR if hair else "", **pr)


# The back of the head, 3:4: with the turned bodies cut below the chin, nothing else shows the hair
# from behind. Framed from the top of the head to where the hair ends, so long hair fits. Made from the face front, the
# two profiles and the body front; the profiles lead ("the back image also taking inspiration from the profiles"):
# from the fronts alone, two pigtails came out as loose hair. The hairstyle is never named here (H3 paints what is named:
# "ponytail" would tie up loose hair); the side views carry it. Sides: a profile facing the left of the frame shows the
# person's left side, which is also on the left of the image from behind (and the same for the right).
# The Content Generator uses it for back shots.
HEAD_BACK = "head_back"
HEAD_BACK_SIZE = (1760, 2368)  # 3:4, ~4 MP
HEAD_BACK_PROMPT = (
    "A photograph of the same {n} as in <Picture 1>, seen from directly behind: the back of {p} head and hair and the "
    "back of {p} neck and shoulders, framed from just above the top of the head down to where the hair ends (at least "
    "to the shoulder blades), so the whole length of the hair is in the frame. The face is not visible at all. "
    "<Picture 2> and <Picture 3> show this exact hairstyle from the two sides: the back view is the same hairstyle "
    "turned around, worn exactly the same way as in those side views and in <Picture 1>. Every part of the hair is in "
    "the same place, at the same height on the head and hangs down just as far as there; the hair on the left of the "
    "image is the side shown in <Picture 2>, the hair on the right of the image is the side shown in <Picture 3>. The "
    "same colour, thickness and texture. <Picture 4> shows how long the hair is against the body. The same clothing, "
    "or lack of clothing, at the shoulders and back as in <Picture 4>, the same skin tone, the same plain light-grey "
    "backdrop, the same light, colours and photo look as in <Picture 1>. Photorealistic, sharp focus on the hair."
)


def head_back_prompt(pr):
    return HEAD_BACK_PROMPT.format(**pr)


# The 3/4 back views (2026-12-16): between the back and the left side, the way a head and body turn on from the back
# toward the side that the left profile shows. The face is turned away: at most the edge of the cheek, the jaw and the
# lashes show. Framed like their back view: the head like the back of the head (3:4, the whole length of the hair), the
# body like the back of the body (neck-down by default).
HEAD_3Q_BACK = {"face_3q_back": "left", "face_3q_back_right": "right"}    # key -> the side of the frame it turns toward
BODY_3Q_BACK = {"body_3q_back": "left", "body_3q_back_right": "right"}
FACE_3Q_BACK_PROMPT = (
    "A photograph of the same {n} as in <Picture 1>, seen from behind and to one side, a three-quarter back view: {p} "
    "head and shoulders are turned {turn} away from the camera, so we see mostly the back of {p} head and hair, and "
    "{p} face is turned away toward the {side} side of the frame: only the edge of the cheek, the line of the jaw and "
    "perhaps the tips of the eyelashes show at the side, the eyes and the face are not visible.{tilt} Framed exactly "
    "like <Picture 1>: from just above the top of the head down to where the hair ends, so the whole length of the "
    "hair is in the frame. <Picture 1> shows this exact hairstyle from directly behind and <Picture 2> shows it from "
    "the side that is now turned partly toward the camera: it is the same hairstyle, worn exactly the same way, every "
    "part of the hair in the same place, at the same height on the head and hanging down just as far; the same colour, "
    "thickness and texture. The same clothing, or lack of clothing, at the shoulders and back as in <Picture 1>, the "
    "same skin tone, the same plain light-grey backdrop, the same light, colours and photo look as in <Picture 1>. "
    "Photorealistic, sharp focus on the hair."
)
BODY_3Q_BACK_PROMPT = (
    "Show the person from <Picture 1> again in a new photograph from a different angle. <Picture 1> shows {p} body from "
    "directly behind and <Picture 2> from the side. Framed exactly like <Picture 1>: the same crop at the top, the body "
    "down to the feet at the same size, the same camera height and distance. The new view is a three-quarter back view, "
    "between those two: {p} whole body turned {turn} away from the camera, so we see mostly {p} back, the backs of {p} "
    "legs and the {side} side of {p} body, with {p} chest, hips and toes pointing away toward the {side} edge of the "
    "image.{tilt} Everything stays exactly as in <Picture 1> and <Picture 2>: the same body shape and proportions, the "
    "same skin tone, exactly the same outfit seen from this angle with nothing added, removed or changed, the same "
    "footwear or bare feet, the same plain light-grey backdrop and floor, the same light, colours and photo look. "
    "Whatever is on one side of the body only (tattoos, marks, a strap, a pocket) stays on exactly that side.{hair} A "
    "relaxed, neutral standing pose with the arms hanging naturally. Photorealistic, the same natural skin texture as in "
    "<Picture 1>, sharp focus."
)
BODY_3Q_BACK_HAIR = (" Hair that hangs below the chin in <Picture 1> is in the frame here too: exactly as long, as thick "
                     "and the same colour, falling down the back. If no hair shows in <Picture 1>, none shows here.")


# Regenerate gave the same picture (2026-12-16: three 3/4 renders of one character with three seeds were nearly identical). H3
# follows its references so closely that the seed barely moves a turned head; the wording does. Every render of a 3/4
# angle (face, body, back) picks its turn, head tilt and gaze from its own seed, so each regenerate is a new take while
# the angle stays a 3/4 view. The same seed always gives the same wording (a version can be rendered again).
TURNS_3Q = ["about 35 degrees", "about 45 degrees", "about 55 degrees"]
TURNS_BACK = ["about 120 degrees", "about 135 degrees", "about 150 degrees"]
TILTS = ["", " The head is held level.", " The chin is raised a little.", " The chin is lowered a little.",
         " The head is tilted slightly toward one shoulder."]
GAZES = ["eyes looking the same way as the nose", "eyes glancing back toward the camera",
         "eyes looking slightly down, past the camera", "eyes looking into the distance, the same way as the nose"]
BODY_TILTS = ["", " The weight rests a little more on one leg.", " The shoulders are relaxed and slightly dropped."]
# tested 2026-12-16: new seeds, new wording and another sampler all still gave nearly the same face 3/4. The render
# size changes the starting noise's layout, which moves the picture far more: each face 3/4 take renders at one of
# these (square, then resized to FACE_SIZE like before)
SIZES_3Q = [1280, 1440, 1600]


def variation(key, seed):
    """{turn, tilt, gaze} for a 3/4 angle, picked from its seed ({} for every other angle)."""
    if "3q" not in key:
        return {}
    rng = random.Random(f"{key}:{seed}")
    body = key.startswith("body")
    back = "3q_back" in key
    v = {"turn": rng.choice(TURNS_BACK if back else TURNS_3Q)}
    v["tilt"] = rng.choice(BODY_TILTS if body else TILTS)
    if not body and not back:
        v["gaze"] = rng.choice(GAZES)
        v["size"] = rng.choice(SIZES_3Q)
    return v


def vary(text, v):
    """An angle's wording with its variation: the turn ("about 45 degrees") and the gaze swapped in (the tilt is a
    sentence of its own, added by the prompt builders)."""
    if not v:
        return text
    text = text.replace("about 45 degrees", v["turn"])
    if v.get("gaze"):
        text = text.replace("eyes looking the same way as the nose", v["gaze"])
    return text


def face_3q_back_prompt(pr, v, side="left"):
    return FACE_3Q_BACK_PROMPT.format(turn=v.get("turn", "about 135 degrees"), tilt=v.get("tilt", ""), side=side, **pr)


def body_3q_back_prompt(pr, v, hair=True, side="left"):
    return BODY_3Q_BACK_PROMPT.format(turn=v.get("turn", "about 135 degrees"), tilt=v.get("tilt", ""), side=side,
                                      hair=BODY_3Q_BACK_HAIR if hair else "", **pr)


def chin_y(pil):
    """y of the chin in a full-body photo (MediaPipe landmark 152 in a crop around the face; the face box's bottom when
    there are no landmarks), or None when no face is found."""
    from .ghostai_content import _faces, _landmarker
    boxes = _faces(pil)
    if not boxes:
        return None
    x1, y1, x2, y2 = boxes[0]
    det = _landmarker()
    if det is not None:
        try:
            import mediapipe as mp
            w, h = x2 - x1, y2 - y1
            cx1, cy1 = int(max(0, x1 - .5 * w)), int(max(0, y1 - .5 * h))
            crop = pil.convert("RGB").crop((cx1, cy1, int(min(pil.width, x2 + .5 * w)), int(min(pil.height, y2 + .5 * h))))
            res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(np.asarray(crop))))
            if res.face_landmarks:
                return cy1 + res.face_landmarks[0][152].y * crop.height, y2 - y1
        except Exception as e:
            print(f"[GhostAI] chin landmarks failed: {e}")
    return y2, y2 - y1


HAIR_BELOW = 0.30   # see hair_below_chin: long hair 0.8+, short hair and bobs up to 0.28 (a bob over a black hood: 0.61)


def hair_below_chin(pil):
    """How much hair hangs below the chin in a full-body front photo (0..1), or None when there is no face. The hair's
    colour is sampled just above the forehead, then two places are measured, each as the share of pixels close to that
    colour and far from both the backdrop and the skin: beside the jaw (outside the face), and the bands beside the neck
    below a chin-length bob and above the chest (so a bra or a neckline doesn't count). Long hair fills both; a bob only
    the jaw, a dark jacket collar only the bands, short hair neither; the smaller share is returned. Measured
    2026-12-06 on 66 GhostAI body fronts: short hair 0.00-0.02, bobs 0.04-0.28, long hair 0.83; one miss: a black bob
    over a black hooded jacket (0.61, the collar looks like hair). character.json "neck_hair": true / false overrides it."""
    from .ghostai_content import _faces
    boxes = _faces(pil)
    c = chin_y(pil)
    if not boxes or c is None:
        return None
    x1, y1, x2, y2 = boxes[0]
    cy, fh = c
    fw = x2 - x1
    a = np.asarray(pil.convert("RGB")).astype(np.float32)
    H, W = a.shape[:2]
    X = lambda v: int(max(0, min(W, v)))
    Y = lambda v: int(max(0, min(H, v)))
    edge = np.concatenate([a[:8].reshape(-1, 3), a[:, :8].reshape(-1, 3), a[:, -8:].reshape(-1, 3)])
    bg = np.median(edge, axis=0)
    mx = (x1 + x2) / 2
    skin = np.median(a[Y(cy - 0.45 * fh):Y(cy - 0.25 * fh), X(mx - 0.15 * fw):X(mx + 0.15 * fw)].reshape(-1, 3), axis=0)
    hair = np.median(a[Y(y1 - 0.08 * fh):Y(y1 + 0.04 * fh), X(mx - 0.2 * fw):X(mx + 0.2 * fw)].reshape(-1, 3), axis=0)
    if np.linalg.norm(hair - bg) < 35 or np.linalg.norm(hair - skin) < 35:
        return 0.0   # bald, or the top of the head can't be told apart from the backdrop / skin

    def share(ya, yb, spans):
        px = np.concatenate([a[Y(ya):Y(yb), X(l):X(r)].reshape(-1, 3) for l, r in spans])
        if not len(px):
            return 0.0
        near = np.linalg.norm(px - hair, axis=1) < 45
        other = (np.linalg.norm(px - bg, axis=1) > 35) & (np.linalg.norm(px - skin, axis=1) > 35)
        return float((near & other).mean())

    jaw = share(cy - 0.35 * fh, cy, [(x1 - 0.35 * fw, x1), (x2, x2 + 0.35 * fw)])
    below = share(cy + 0.3 * fh, cy + 0.6 * fh, [(x1 - 0.6 * fw, x1 + 0.05 * fw), (x2 - 0.05 * fw, x2 + 0.6 * fw)])
    return min(jaw, below)


def neck_down_png(path):
    """True when a saved angle is a neck-down render (tagged with NECK_TAG)."""
    try:
        with Image.open(path) as im:
            return im.info.get(NECK_TAG) == "neck_down"
    except OSError:
        return False


def neck_down(t):
    """The full-body front cut just below the chin (a little of the neck stays, the chin does not)."""
    pil = _to_pil(t)
    c = chin_y(pil)
    if c is None:
        raise ValueError("GhostAI Character Sheet: no face found in the body front, so it can't be cut below the chin.")
    y, face_h = c
    top = int(min(pil.height * 0.4, y + 0.12 * face_h))
    return t[:, top:, :, :]


# What is worn on the face and head (2026-12-22, member feedback: a character's glasses were left out of every angle and
# every expression). The prompts named eye colour, skin, hair and clothing at the shoulders, so H3 kept those, but
# nothing said that what is worn on the face stays, and "no new ... accessories" reads like "no accessories". Glasses
# are not named here: H3 paints what is named, so "glasses" in every prompt would put them on characters who have none.
# The sentence points at <Picture 1> instead and says both ways (kept if there, none added if not). On its own it did
# NOT bring the glasses back (same seeds: profile right and 3/4 left still bare), so the face front is also read in
# words (AUTO_WORN, read_worn); with both, every face angle and expression kept them, and a character without glasses
# got none (2026-12-22 test).
WORN = (" Anything {s} wears on the face or head in <Picture 1> is still worn, exactly as it is there and in the same "
        "place; nothing worn there is taken off, and nothing is added that <Picture 1> does not show.")


FACE_PROMPT = (
    "A close-up portrait photograph of the same {n} as in <Picture 1>: exactly the same face and facial features, the same "
    "eye color, skin tone, hairstyle and hair color, and exactly the same clothing, or lack of clothing, at the shoulders "
    "and neckline as in <Picture 1>: nothing added, removed or changed (no new straps, tops or accessories).{worn} Head and "
    "shoulders framing, the same plain light-grey backdrop, the same light, colors and photo look as in <Picture 1>, "
    "neutral expression. Only the angle changes: {angle}.{extra}{sides}{hair} Photorealistic, the same natural skin "
    "texture as in <Picture 1>, sharp focus on the face, eyes and hair."
)
SHAPE_3Q = (" The face keeps exactly the same shape as in <Picture 1>, only seen from a slight angle: the same width, the "
            "same cheeks, the same jawline and the same chin, the same nose and lips.")
FACE_EXTRA = {
    "face_profile_left": "",
    "face_profile_right": "",
    "face_3q_left": SHAPE_3Q,
    "face_3q_right": SHAPE_3Q,
}


# the other profile's front edge as <Picture 2> (see OPTIONAL). Marks are never named (H3 paints what is named).
SHAPE_FROM_OTHER = (" <Picture 2> is only a flat dark shape of this face in profile, down to the chin, taken from the other "
                    "side and flipped so it faces the same way. Match its outline: the shape of the forehead, nose, lips, "
                    "chin and jaw. Everything else, the skin, the eye, the hair, the colours and the light, comes from "
                    "<Picture 1>.")


EXPR_PROMPT = (
    "The same {n} as in <Picture 1>, photographed again in exactly the same way: the same face and facial features, the "
    "same eye colour, skin tone, hairstyle and hair colour, the same clothing, or lack of clothing, at the shoulders and "
    "neckline, the same head and shoulders framing from the front, the head straight and facing the camera, the same "
    "plain light-grey backdrop, the same light, colours and photo look as in <Picture 1>.{worn}{hold} Only the facial expression "
    "changes: {expr}. It is this person's own natural expression, as in a candid photo, never exaggerated or "
    "theatrical; the face keeps exactly its shape, only the muscles move. The skin looks exactly as in <Picture 1>, with "
    "every detail on it in the same place and moving naturally with the skin: nothing is added, removed or mirrored."
    " No make-up and no retouching: the skin is not smoothed, evened out or covered up, and every area of colour on it "
    "keeps exactly the colour, strength, size and shape it has in <Picture 1>."
    "{hair} Photorealistic, the same natural skin texture as in <Picture 1>, real teeth and a real tongue if they show, "
    "sharp focus on the face, eyes and hair."
)


# No make-up (a character's port-wine mark faded to a blush or vanished in the Sultry expression in 6/7
# takes: "sultry" pulls H3 toward a glam, retouched look). This sentence brought the full mark back in 3/3 with the same
# seeds; rewording "sultry" alone did nothing. Checked: a mark-free face gains nothing, laugh and big smile fine.
# The hairstyle in the expressions (a character's two pigtails came out as loose hair in 3/3 expressions,
# though the face front shows them plainly; with this sentence, same seeds: 3/3 kept). The two profiles as extra
# pictures were tried too: no better for the hair, and the soft smile then opened to show teeth. Not added. Nothing
# about hair hanging down at the sides: with "hanging down just as far on each side" a buzz cut grew a longer cut.
EXPR_HOLD = (" The hairstyle stays exactly as it is in <Picture 1>, unchanged: worn the same way, the same length, every "
             "part of the hair in the same place and at the same height on the head. Only the face moves; the hair does "
             "not change at all.")


def angle_prompt(key, pr, n_refs=None, v=None):
    if key in EXPR_WORDS:
        return EXPR_PROMPT.format(expr=EXPR_WORDS[key], hair=HAIR, hold=EXPR_HOLD, worn=WORN.format(**pr), **pr)
    v = v or {}
    angle = vary(ANGLES[key].format(**pr), v)
    if key.startswith("body"):
        extra = BODY_EXTRA.format(**pr) if len(HEAD_REFS[key]) > 2 else ""
        return BODY_PROMPT.format(angle=angle, extra=v.get("tilt", "") + extra, sides=sides_for(key), hair=HAIR,
                                  worn=WORN.format(**pr), **pr)
    extra = v.get("tilt", "") + FACE_EXTRA[key]
    if key in OPTIONAL and (n_refs or 0) > len(REFS[key]):  # the other profile came along as <Picture 2>
        extra += SHAPE_FROM_OTHER
    return FACE_PROMPT.format(angle=angle, extra=extra, sides=sides_for(key), hair=HAIR, worn=WORN.format(**pr), **pr)


# Character notes (2026-12-21, member feedback: a character's glasses were left out of every angle and expression, and her
# braid took 10 tries in the back views). The user's own words, added to every prompt of that character, and a one-off
# fix for a single render. Never filled in for them: H3 paints what is named, so a sentence about glasses for everyone
# would put glasses on characters who have none. Empty notes leave every prompt exactly as it was.
NOTES = " These details of the {n} stay exactly as they are in the pictures, wherever they are in view: {notes}."
# Neck-down angles show no head. A note about glasses brought glasses (and an eye) back at the top edge of the back and
# side views in 2/2 takes, even with "the frame starts below the chin", so they only get the notes about what can be
# below the chin (a braid, a tattoo): any part of the notes that names something of the head is left out there.
NOTES_NECK = (" These details stay exactly as in the pictures where they are in this frame (the frame still starts just "
              "below the chin): {notes}.")
HEAD_ONLY = re.compile(
    r"\b(glasses|spectacles|specs|eyewear|sunglasses|monocle|earrings?|ears?|nose|nostrils?|septum|eyes?|eyebrows?|brows?|"
    r"lash(es)?|lids?|lips?|mouth|teeth|tooth|braces|tongue|face|facial|cheeks?|chin|jaw|forehead|temples?|beard|"
    r"mustache|moustache|stubble|goatee|sideburns|hat|cap|beanie|headband|hairband|hair ?clips?|bandana|headscarf|hijab|"
    r"turban|makeup|make-up|lipstick|eyeliner|mascara|blush|bangs|fringe|hairline|parting|part|dimples?)\b", re.I)


def neck_notes(notes):
    """The parts of the notes that can show below the chin (split at commas, semicolons, full stops and "and")."""
    parts = [x.strip() for x in re.split(r"[,;.]|\band\b|\bwith\b", notes or "") if x.strip()]
    return ", ".join(x for x in parts if not HEAD_ONLY.search(x))


def _sentence(t):
    t = " ".join(str(t or "").split())[:600].strip()
    return t.rstrip(" .;,") if t else ""


# What is worn on the face, read from the face front (2026-12-22, "whatever is in the face reference gets translated").
# The WORN sentence alone kept the hair better but still lost the glasses in the profiles: H3 keeps what is named, like
# the eye colour. So the 27B prompt enhancer names what this character wears on the face and head, and how the hair is
# tied if it is (a braid, a ponytail ...), once per face front (saved in character.json as "worn"), and those words go
# into every prompt like the Always keep notes: neck-down angles only get the part below the chin (neck_notes).
# Nothing is read for loose hair and a bare face ("none"), so their prompts stay as they were.
AUTO_WORN = True
WORN_READ = ("Look at the person in <Picture 1>, for an image prompt. Return one JSON object with one key, \"worn\": a "
             "short comma-separated list of what the person wears on the face or head, each with its shape and colour "
             "(glasses or sunglasses with the frame shape and colour, earrings, nose, lip or eyebrow piercings, a hat, "
             "cap, headband, hair clips), followed, only if the hair is tied up or braided (a braid, a ponytail, a bun, "
             "pigtails), by how it is tied and how long it hangs, for example \"one long thick braid down to the chest\". "
             "Never mention loose hair, the face, the skin, make-up or clothes, and never name a left or right side. If "
             "nothing is worn on the face or head and the hair is not tied: \"none\".")


def read_worn(face, clip=None):
    """What the character wears on the face and head (and tied hair), in a few words, from the face front ("" if none
    or if the prompt enhancer can't be used). clip: the reader to use (default: the 27B prompt enhancer)."""
    try:
        from comfy_extras.nodes_textgen import TextGenerateV2
        from .ghostai_content import _enhancer, _parse_json
        out = TextGenerateV2.execute(
            clip=clip if clip is not None else _enhancer(PE_MODEL), prompt=WORN_READ, max_length=1024, thinking=False, use_default_template=True,
            system_prompt="Answer with exactly one JSON object and nothing else.", images={"image1": face},
            sampling_mode={"sampling_mode": "on", "temperature": 0.3, "top_k": 20, "top_p": 0.95, "min_p": 0.0,
                           "repetition_penalty": 1.0, "presence_penalty": 0.0, "seed": 1})
        t = _sentence((_parse_json(out[0]) or {}).get("worn"))
    except Exception as e:
        print(f"[GhostAI] Character Sheet: could not read what is worn on the face ({e})")
        return ""
    return "" if t.lower() in ("none", "no", "n/a", "nothing") else t


def add_notes(prompt, notes="", fix="", neck=False):
    """The character's notes and this render's fix, after the prompt."""
    notes, fix = _sentence(notes), _sentence(fix)
    if neck:
        notes = neck_notes(notes)
    if notes:
        prompt += (NOTES_NECK if neck else NOTES).format(notes=notes, **PERSON)
    if fix:
        prompt += " " + fix[0].upper() + fix[1:] + "."
    return prompt


# H3 sometimes turns the head the wrong way (asked for the nose to the left, drew it to the right), which also puts the
# wrong half of the face in view. Side and 3/4 angles are measured after rendering and re-rendered with a new seed.
FACING = {k: (-1 if k.endswith("_left") else 1) for k in VIEW_SIDE}  # -1 = nose toward the left side of the frame
RETRIES = 2


def facing(pil):
    """Which way the nose points in an image: -1 left, 1 right, 0 front or can't tell. MediaPipe's head turn first; for
    full profiles (where face landmarks often fail) the face box against the head's silhouette on the plain backdrop:
    the back of the head and the hair sit on the far side from the nose."""
    try:
        from .ghostai_content import _faces, head_turn
        boxes = _faces(pil)
        if not boxes:
            return 0
        box = boxes[0]
        r = head_turn(pil, box)
        if r is not None and abs(r) >= 0.25:
            return -1 if r < 0 else 1
        a = np.asarray(pil.convert("RGB")).astype(np.float32)
        edge = np.concatenate([a[:8].reshape(-1, 3), a[:, :8].reshape(-1, 3), a[:, -8:].reshape(-1, 3)])
        bg = np.median(edge, axis=0)
        x1, y1, x2, y2 = [int(v) for v in box]
        rows = a[max(0, y1):max(y1 + 1, y2)]
        mask = np.linalg.norm(rows - bg, axis=2) > 40  # head, hair and face against the plain backdrop
        xs = np.nonzero(mask)[1]
        if xs.size < 100:
            return 0
        off = ((x1 + x2) / 2 - xs.mean()) / max(1.0, x2 - x1)
        return 0 if abs(off) < 0.08 else (1 if off > 0 else -1)
    except Exception as e:  # never fail a render over the check
        print(f"[GhostAI] could not measure the head turn: {e}")
        return 0


# Full side views hide the far half of the face completely, yet H3 kept painting a big mark from the far half onto the
# visible side (or forgot a mark that was on it). For these angles the front references are given with the skin of their
# visible half mirrored across the face's centre line: whatever H3 shows of the face is then the right half. Only the
# face is mirrored, never the hair (see mirror_half).
MIRRORED = {"face_profile_left", "face_profile_right", "body_side_left", "body_side_right"}


# MediaPipe's face-oval landmarks, in order around the face (forehead top, down one side, chin, up the other)
FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176,
             149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]


def face_geometry(pil):
    """(x of the face's vertical centre line, face outline polygon) in image pixels, or None. The outline comes from
    MediaPipe's face oval; without landmarks it is an ellipse in the face box."""
    try:
        from .ghostai_content import _faces, _landmarker
        boxes = _faces(pil)
        if not boxes:
            return None
        x1, y1, x2, y2 = boxes[0]
        mid = (x1 + x2) / 2
        cx, cy, rx, ry = mid, (y1 + y2) / 2, (x2 - x1) / 2, (y2 - y1) / 2
        poly = [(cx + rx * math.cos(a), cy + ry * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 48, endpoint=False)]
        det = _landmarker()
        if det is not None:
            import mediapipe as mp
            w, h = x2 - x1, y2 - y1
            cx1, cy1 = int(max(0, x1 - .5 * w)), int(max(0, y1 - .5 * h))
            crop = pil.convert("RGB").crop((cx1, cy1, int(min(pil.width, x2 + .5 * w)), int(min(pil.height, y2 + .5 * h))))
            res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(np.asarray(crop))))
            if res.face_landmarks:
                L = res.face_landmarks[0]
                mid = cx1 + (L[1].x + L[168].x) / 2 * crop.width  # nose tip + between the eyes
                poly = [(cx1 + L[i].x * crop.width, cy1 + L[i].y * crop.height) for i in FACE_OVAL]
        return float(mid), poly
    except Exception as e:
        print(f"[GhostAI] could not find the face's outline: {e}")
        return None


def mirror_half(t, keep):
    """The picture with the skin of its `keep` half ('left' / 'right' of the image) mirrored onto the other half of the
    FACE, split at the face's centre line. Only the face is mirrored (its outline, grown a little to reach the hairline
    and the jaw, with a soft edge); the hair, neck and everything else stay as they are, so a hairstyle that is worn on
    one side (2026-12-02: a single braid came out as two braids when the whole picture was mirrored) stays on its side.
    Unchanged when no face is found."""
    pil = _to_pil(t)
    geo = face_geometry(pil)
    if geo is None:
        return t
    x0, poly = geo
    W, H = pil.size
    xs = np.arange(W)
    src = np.where(xs < x0, 2 * x0 - xs, xs) if keep == "right" else np.where(xs > x0, 2 * x0 - xs, xs)
    src = torch.from_numpy(np.clip(np.round(src), 0, W - 1).astype(np.int64))
    mirrored = t[:, :, src, :]
    # the face outline, grown by ~8% around its centre and ~25% upward (MediaPipe's oval stops short of the hairline,
    # which left the top of a forehead mark unmirrored), mirrored across the centre line too (so both halves of the mask
    # match) and softened at the edge
    pts = np.array(poly, dtype=np.float32)
    c = pts.mean(axis=0)
    pts = c + (pts - c) * 1.08
    up = pts[:, 1] < c[1]
    pts[up, 1] = c[1] + (pts[up, 1] - c[1]) * 1.16
    mask = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(mask)
    d.polygon([tuple(p) for p in pts], fill=255)
    d.polygon([(2 * x0 - x, y) for x, y in pts], fill=255)
    fw = float(pts[:, 0].max() - pts[:, 0].min())
    mask = mask.filter(ImageFilter.GaussianBlur(max(2.0, fw * 0.02)))
    m = torch.from_numpy(np.asarray(mask, dtype=np.float32) / 255.0)[None, :, :, None].to(t.device, t.dtype)
    return t * (1 - m) + mirrored * m


def silhouette(t, nose, ink=(46, 48, 54)):
    """The person as one flat dark shape on the plain backdrop: the outline of the head, face and hair without any skin
    (the other profile as <Picture 2>, see OPTIONAL). `nose`: -1 when the nose points to the left of the image, 1 right. The backdrop is a neutral light grey; skin, lips and marks are
    warmer and hair is darker, so a pixel that is neither, and is connected to the frame's top or sides, is backdrop.
    None when the shape can't be told apart from the backdrop (then the reference is left out)."""
    try:
        from .ghostai_content import _faces
        im = _to_pil(t)
        W, H = im.size
        sw = 512
        sh = max(8, round(H * sw / W))
        a = np.asarray(im.resize((sw, sh), Image.BILINEAR)).astype(np.float32)
        lum = a @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
        warm = a[..., 0] - a[..., 2]
        k = max(4, sw // 25)

        def edge_rows(v):  # the backdrop per row, from the outer columns, smoothed over neighbouring rows
            e, n = np.median(np.concatenate([v[:, :k], v[:, -k:]], axis=1), axis=1), 15
            pad = np.pad(e, n, mode="edge")
            return np.array([np.median(pad[i:i + 2 * n + 1]) for i in range(len(e))])

        bgish = (lum > edge_rows(lum)[:, None] - 24) & (warm < edge_rows(warm)[:, None] + 12)
        m = Image.fromarray((bgish * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3))
        seeds = [(x, 0) for x in range(0, sw, 8)] + [(x, y) for y in range(0, sh, 8) for x in (0, sw - 1)]
        for xy in seeds:
            if m.getpixel(xy) == 255:
                ImageDraw.floodfill(m, xy, 128)
        back = Image.fromarray(((np.asarray(m) == 128) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3))
        person = Image.fromarray(((np.asarray(back) < 128) * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5))
        frac = float((np.asarray(person) > 127).mean())
        if not 0.08 < frac < 0.85:
            print(f"[GhostAI] silhouette not usable ({frac:.0%} of the frame)")
            return None
        # only down to the chin: below it the outline is hair on the shoulders and back, which differs from side to side
        # (2026-12-02: a braid hanging behind the braid side's neck came back as a second braid on the other side)
        boxes = _faces(im)
        if not boxes:
            print("[GhostAI] silhouette left out: no face found to cut it at the chin")
            return None
        # ... and only the FRONT EDGE of the face: from in front of the nose back to about the middle of the cheek. Cut at
        # the chin alone, or back to the ear, the hair gathered behind it still made a second braid on the other side.
        x1, y1, x2, y2 = boxes[0]
        fw = x2 - x1
        chin = int(min(H, y2 + 0.03 * H))
        keep = [x1 - 0.35 * fw, x1 + 0.55 * fw] if nose < 0 else [x2 - 0.55 * fw, x2 + 0.35 * fw]
        cut = Image.new("L", (W, H), 0)
        ImageDraw.Draw(cut).rectangle([int(keep[0]), 0, int(keep[1]), chin], fill=255)
        cut = cut.filter(ImageFilter.GaussianBlur(0.01 * H))
        mask = person.resize((W, H), Image.BILINEAR).filter(ImageFilter.GaussianBlur(1.5))
        mask = Image.fromarray((np.asarray(mask, dtype=np.float32) * np.asarray(cut, dtype=np.float32) / 255.0).astype(np.uint8))
        bgc = tuple(int(v) for v in np.clip(np.median(np.concatenate([a[:, :k], a[:, -k:]], axis=1).reshape(-1, 3), axis=0), 0, 255))
        return _from_pil(Image.composite(Image.new("RGB", (W, H), ink), Image.new("RGB", (W, H), bgc), mask))
    except Exception as e:  # never fail a render over it: the profile renders without the extra reference
        print(f"[GhostAI] could not make the silhouette: {e}")
        return None


def rendered_keys(meta, folder):
    """Every angle that has an image and isn't stale. There is no Keep step ("get rid of keep ...
    people can regenerate anything"): a render is used as soon as it exists."""
    stale = stale_keys(meta, folder)
    return sorted(k for k in GENERATED if k not in stale and os.path.exists(os.path.join(folder, f"{k}.png")))


def stale_keys(meta, folder):
    """Angles whose required references changed since they were rendered: they count as blank (the file stays on disk
    until a new render or upload replaces it). Uploaded angles (built from nothing) are never stale."""
    ids = dict(meta.get("uploads", {}))
    ids.update({k: str(v) for k, v in meta.get("seeds", {}).items()})
    built, stale = meta.get("built_from", {}), set()
    for k in STEPS:
        b = built.get(k)
        if not b or not os.path.exists(os.path.join(folder, f"{k}.png")):
            continue
        # only what it was built from (a neck-down body angle is built from the body front alone)
        known = set(tracked(k))
        if any(r in stale or str(b[r]) != str(ids.get(r, "")) for r in b if r in known):
            stale.add(k)
    return stale



# ---- versions: an angle is never overwritten. Before a new render, upload or restore replaces it, the current image
# moves to <character>/versions/ together with its seed, what it was built from and whether it was kept.
VERSIONS = "versions"


def _version_file(key, vid):
    return f"{key}__{re.sub(r'[^A-Za-z0-9_-]', '-', str(vid))}.png"


def _linked_version(folder, key):
    """The file in versions/ that is the same file (a hard link) as the angle's current image, if there is one."""
    vdir = os.path.join(folder, VERSIONS)
    try:
        cur = os.stat(os.path.join(folder, f"{key}.png"))
        for f in os.listdir(vdir):
            if f.startswith(f"{key}__"):
                s = os.stat(os.path.join(vdir, f))
                if (s.st_ino, s.st_dev) == (cur.st_ino, cur.st_dev):
                    return f
    except OSError:
        pass
    return None


def link_render(folder, key, seed):
    """A second name for a fresh render in versions/ (a hard link: no extra disk space). ComfyUI's Assets list points
    there, so the entry keeps showing this render after the angle is regenerated. Returns its name, or None."""
    vdir = os.path.join(folder, VERSIONS)
    try:
        os.makedirs(vdir, exist_ok=True)
        fn = _version_file(key, str(seed))
        if os.path.exists(os.path.join(vdir, fn)):
            fn = _version_file(key, f"{seed}-{int(time.time() * 1000)}")
        os.link(os.path.join(folder, f"{key}.png"), os.path.join(vdir, fn))
        return fn
    except OSError as e:
        print(f"[GhostAI] {key}: no versions/ link for Assets ({e})")
        return None


def stash_current(meta, folder, key):
    p = os.path.join(folder, f"{key}.png")
    if not os.path.exists(p):
        return None
    seed = meta.get("seeds", {}).get(key, meta.get("uploads", {}).get(key))
    vid = str(seed) if seed is not None else f"old-{int(os.path.getmtime(p))}"
    vdir = os.path.join(folder, VERSIONS)
    os.makedirs(vdir, exist_ok=True)
    made = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(os.path.getmtime(p)))
    fn = _linked_version(folder, key)
    if fn:  # already stored in versions/ (the copy made for Assets when it was rendered): just drop the second name
        os.remove(p)
    else:
        fn = _version_file(key, vid)
        if os.path.exists(os.path.join(vdir, fn)):
            fn = _version_file(key, f"{vid}-{int(time.time() * 1000)}")
        os.replace(p, os.path.join(vdir, fn))  # a move inside the character folder: nothing is lost
    cap = os.path.join(folder, f"{key}.txt")
    if os.path.exists(cap):  # its caption goes with it (the new image gets a new one)
        os.replace(cap, os.path.join(vdir, fn[:-4] + ".txt"))
    entry = {"id": vid, "seed": seed if seed is not None else vid, "file": fn, "made": made,
             "built_from": meta.get("built_from", {}).get(key, {}), "kept": key in meta.get("kept", [])}
    lst = [e for e in meta.setdefault("versions", {}).get(key, []) if e.get("file") != fn]
    meta["versions"][key] = lst + [entry]
    return entry


def _apply_version(meta, folder, key, entry, kept=None):
    """Put a stored version back as the angle's image; the image it replaces becomes a version itself."""
    src = os.path.join(folder, VERSIONS, entry["file"])
    if not os.path.exists(src):
        raise ValueError("that version's file is missing")
    meta["versions"][key] = [e for e in meta["versions"].get(key, []) if e is not entry and e.get("file") != entry["file"]]
    stash_current(meta, folder, key)
    dst = os.path.join(folder, f"{key}.png")
    try:  # a second name: the versions/ file stays, so an Assets entry pointing there keeps working
        os.link(src, dst)
    except OSError:
        os.replace(src, dst)
    meta.setdefault("seeds", {})[key] = entry.get("seed", entry["id"])
    meta.setdefault("built_from", {})[key] = entry.get("built_from", {})
    k = set(meta.get("kept", []))
    (k.add if (entry.get("kept") if kept is None else kept) else k.discard)(key)
    meta["kept"] = sorted(k)


def _fits(meta, folder, key, entry, stale):
    ids = dict(meta.get("uploads", {}))
    ids.update({k: str(v) for k, v in meta.get("seeds", {}).items()})
    b = entry.get("built_from", {}) or {}
    return all(r not in stale and (r not in b or str(b[r]) == str(ids.get(r, ""))) for r in tracked(key))


def heal(meta, folder):
    """After a restore: every angle that is blank (its references changed) gets back the newest stored version that was
    built from exactly the current references, so restoring a profile also brings back the angles made from it."""
    for key in STEPS:
        stale = stale_keys(meta, folder)
        if key not in stale and os.path.exists(os.path.join(folder, f"{key}.png")):
            continue
        fit = [e for e in meta.get("versions", {}).get(key, []) if _fits(meta, folder, key, e, stale)]
        if fit:
            _apply_version(meta, folder, key, fit[-1])


LABELS = {k: label for k, label, *_ in SLOTS}


def _hash(t):
    return hashlib.md5(np.ascontiguousarray((t[0].cpu().numpy() * 255).astype(np.uint8)).tobytes()).hexdigest()[:16]


def safe_name(name):
    name = re.sub(r"[^\w\- ]+", "", (name or "").strip()).strip()
    return re.sub(r"\s+", " ", name)[:60] or "Character"


def characters_dir():
    d = os.path.join(folder_paths.get_output_directory(), "characters")
    os.makedirs(d, exist_ok=True)
    return d


def char_dir(name):
    d = os.path.join(characters_dir(), safe_name(name))
    os.makedirs(d, exist_ok=True)
    return d


def _to_pil(t):
    return Image.fromarray(np.clip(t[0].cpu().numpy() * 255.0, 0, 255).astype(np.uint8))


def _from_pil(im):
    return torch.from_numpy(np.asarray(im.convert("RGB"), dtype=np.float32) / 255.0)[None,]


def _canvas_like(img, area):
    h, w = img.shape[1], img.shape[2]
    k = math.sqrt(area / (w * h))
    return max(32, round(w * k / 32) * 32), max(32, round(h * k / 32) * 32)


def _render(model, clip, vae, refs, prompt, width, height, seed):
    from comfy_extras.nodes_minimax_h3 import MiniMaxH3ImageConditioning
    t0 = time.time()
    out = MiniMaxH3ImageConditioning.execute(clip=clip, prompt=prompt, width=width, height=height, vae=vae,
                                             images={f"image_{i}": r for i, r in enumerate(refs)})
    positive, latent = out[0], out[1]
    negative = nodes.ConditioningZeroOut().zero_out(positive)[0]
    t1 = time.time()
    samples = nodes.common_ksampler(model, seed, SAMPLER["steps"], SAMPLER["cfg"], SAMPLER["sampler_name"],
                                    SAMPLER["scheduler"], positive, negative, latent, denoise=1.0)[0]
    t2 = time.time()
    img = nodes.VAEDecode().decode(vae, samples)[0][:1]
    print(f"[GhostAI] sheet timing: prompt+refs {t1 - t0:.1f} s, sampling {t2 - t1:.1f} s, decode {time.time() - t2:.1f} s")
    return img


def _font(size):
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def assemble_sheet(folder, name, include=None):
    """Grid: the 6 body angles on top, each face angle directly under its matching body angle. Only the uploads and the
    angles in `include` (the kept ones) are shown; everything else stays an empty frame."""
    tile_h = 1100
    tile_w = round(tile_h * 9 / 16)
    gap, pad, lab, head = 24, 48, 54, 70
    body = [s for s in SLOTS if s[2] == "body"]
    W = pad * 2 + len(body) * tile_w + (len(body) - 1) * gap
    expr = [s for s in SLOTS if s[2] == "expr"]
    ew = (W - 2 * pad - (len(expr) - 1) * gap) // max(1, len(expr))
    H = pad + head + tile_h + lab + gap + tile_w + lab + pad + (gap + ew + lab if expr else 0)
    sheet = Image.new("RGB", (W, H), (9, 11, 16))
    d = ImageDraw.Draw(sheet)
    d.text((pad, pad - 6), safe_name(name), fill=(238, 247, 255), font=_font(44))

    def put(key, label, x, y, w, h):
        p = os.path.join(folder, f"{key}.png")
        d.rectangle([x - 1, y - 1, x + w, y + h], outline=(40, 48, 62), width=2)
        if os.path.exists(p) and (include is None or key in include or key in ("face_front", "body_front")):
            try:  # the cached 640 px thumbnail (made once per image) decodes far faster than the full PNG
                sub = os.path.relpath(folder, folder_paths.get_output_directory()).replace(os.sep, "/")
                im = Image.open(thumb_path(f"{key}.png", 640, sub)).convert("RGB")
                if im.width < w or im.height < h * 0.98:
                    raise ValueError("thumbnail too small")
            except Exception:
                im = Image.open(p).convert("RGB")
            k = max(w / im.width, h / im.height)
            im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS, reducing_gap=3.0)
            l = (im.width - w) // 2
            t = (im.height - h) // 2 if key.startswith("body") else int((im.height - h) * 0.3)
            sheet.paste(im.crop((l, t, l + w, t + h)), (x, y))
        d.text((x, y + h + 12), label.upper(), fill=(160, 172, 190), font=_font(26))

    y = pad + head
    for i, (key, label, _, _) in enumerate(body):
        put(key, label, pad + i * (tile_w + gap), y, tile_w, tile_h)
    y += tile_h + lab + gap
    for key, label, kind, _ in SLOTS:
        if kind == "face":
            put(key, label, pad + FACE_COLUMN[key] * (tile_w + gap), y, tile_w, tile_w)
    y += tile_w + lab + gap
    for i, (key, label, _, _) in enumerate(expr):
        put(key, label, pad + i * (ew + gap), y, ew, ew)
    sheet.save(os.path.join(folder, "sheet.png"), compress_level=1)  # light compression: 4x faster, ~10% bigger
    return sheet


# ---- captions for the sheet (2026-12-16): View sheet -> Generate captions writes a LoRA training caption for every
# image of the sheet (the two fronts, every rendered angle and expression) the same way the Content Generator does for
# its dataset images: the 27B enhancer describes the finished image (shot, pose, expression, clothes, place, light) and
# never who the person is, with the trigger word first. Saved as <key>.txt next to each image in the character folder,
# so Download all is a ready training set.
PE_MODEL = "qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors"


# The H3 files the workflow's loaders start on; a sheet node with nothing wired in (API use) loads these itself.
H3_FILES = {"model": "minimax_h3_image_pruned_int8_convrot.safetensors",
            "clip": "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors",
            "vae": "minimax_h3_image_vae_fp16.safetensors"}
_DEFAULTS = {}


def h3_models(models=None, model=None, clip=None, vae=None):
    """MiniMax H3 model, text encoder and VAE: from the workflow's own loaders (wired in), else from the older one-box
    loader (GhostAIH3Models, workflows saved before 2026-12-22), else the default files (loaded once)."""
    got = dict(zip(("model", "clip", "vae"), models or (None, None, None)))
    for k, v in (("model", model), ("clip", clip), ("vae", vae)):
        if v is not None:
            got[k] = v
    for k, v in got.items():
        if v is None:
            if k not in _DEFAULTS:
                f = H3_FILES[k]
                print(f"[GhostAI] Character Sheet: no {k} wired in, loading {f}")
                _DEFAULTS[k] = (nodes.UNETLoader().load_unet(f, "default")[0] if k == "model" else
                                nodes.CLIPLoader().load_clip(f, "minimax", "default")[0] if k == "clip" else
                                nodes.VAELoader().load_vae(f)[0])
            got[k] = _DEFAULTS[k]
    return got["model"], got["clip"], got["vae"]


def caption_keys(meta, folder):
    """The sheet's images in sheet order: the uploads and every angle / expression that is rendered and not stale."""
    done = set(rendered_keys(meta, folder))
    return [k for k, *_ in SLOTS if (k in ("face_front", "body_front") or k in done)
            and os.path.exists(os.path.join(folder, f"{k}.png"))]


def read_captions(folder):
    out = {}
    for k, *_ in SLOTS:
        p = os.path.join(folder, f"{k}.txt")
        if os.path.isfile(p) and os.path.isfile(os.path.join(folder, f"{k}.png")):
            try:
                out[k] = open(p, encoding="utf-8").read().strip()
            except OSError:
                pass
    return out


def caption_trigger(meta, name):
    """The trigger word to suggest: the one last used for this sheet's captions, else the character's LoRA dataset
    trigger (set in the Content Generator), else none: the user picks one before captions can be made."""
    t = (meta.get("caption_trigger") or "").strip()
    if t:
        return t
    try:
        from . import ghostai_dataset as D
        p = os.path.join(D.ds_dir(name, make=False), D.META)
        return D.clean_trigger(D._read_json(p, {}).get("trigger"))
    except Exception:
        return ""


def write_captions(name, folder, meta, trigger, reader=None):
    from . import ghostai_dataset as D
    from .ghostai_content import _enhancer, _parse_json
    trigger = D.clean_trigger(trigger)
    if not trigger:
        raise ValueError("GhostAI Character Sheet: pick a trigger word first.")
    keys = caption_keys(meta, folder)
    if not keys:
        raise ValueError("GhostAI Character Sheet: nothing to caption yet.")
    pe = reader if reader is not None else _enhancer(PE_MODEL)   # the workflow's Photo reader loader, if wired in
    pbar = comfy.utils.ProgressBar(len(keys))
    done = []
    for i, k in enumerate(keys):
        comfy.model_management.throw_exception_if_processing_interrupted()
        img = _from_pil(Image.open(os.path.join(folder, f"{k}.png")))
        cap = ""
        for seed in (i + 1, i + 1001):   # the 27B now and then answers with nothing: once more with another seed
            try:
                cap = D.caption_image(pe, img, trigger, _parse_json, seed=seed)
            except Exception as e:
                print(f"[GhostAI] sheet caption {k}: {e}")
            if cap:
                break
        if not cap:   # never a bare caption
            stock = D.SHEET_CAPTIONS.get(k) or (f"studio close-up, {D.EXPR_CAPTIONS[k]}" if k in D.EXPR_CAPTIONS else
                                                  f"studio photo, {LABELS[k].lower()} view")
            cap = f"{trigger}, {stock}, {D.BACKDROP}"
        with open(os.path.join(folder, f"{k}.txt"), "w", encoding="utf-8") as f:
            f.write(cap)
        done.append(k)
        print(f"[GhostAI] sheet caption {LABELS[k]}: {cap[:120]}")
        pbar.update_absolute(i + 1, len(keys))
    meta["caption_trigger"] = trigger
    json.dump(meta, open(os.path.join(folder, "character.json"), "w"), indent=2)
    return done


def save_caption(name, key, text):
    """A caption edited in the panel."""
    d = char_dir(name)
    if key not in LABELS or not os.path.isfile(os.path.join(d, f"{key}.png")):
        raise ValueError("no such image")
    with open(os.path.join(d, f"{key}.txt"), "w", encoding="utf-8") as f:
        f.write(re.sub(r"\s+", " ", str(text or "")).strip())
    return character_state(name)


class GhostAICharacterSheet:
    @classmethod
    def INPUT_TYPES(cls):
        # The models come from ComfyUI's own loader nodes in the MODELS group (2026-12-22): Load Diffusion Model ->
        # model (a LoRA loader can go in between), Load CLIP -> clip, Load VAE -> vae, and a second Load CLIP -> reader
        # for the captions. "models" is the older one-box loader, kept so workflows saved before that still run.
        return {"required": {
            "name": ("STRING", {"default": "New character"}),
            "sex": (SEXES, {"default": "woman", "tooltip": "Unused (kept so saved workflows stay aligned)."}),
            "face_image": ("STRING", {"default": ""}),
            "body_image": ("STRING", {"default": ""}),
            "plan": ("STRING", {"default": "{}", "tooltip": "Set by the panel: which angles to render, with their seeds."}),
        }, "optional": {
            "model": ("MODEL", {"tooltip": "MiniMax H3 (Load Diffusion Model). A LoRA loader can go in between."}),
            "clip": ("CLIP", {"tooltip": "The MiniMax H3 text encoder (Load CLIP, type minimax)."}),
            "vae": ("VAE", {"tooltip": "The MiniMax H3 VAE (Load VAE)."}),
            "reader": ("CLIP", {"lazy": True, "tooltip": "Photo reader: the 27B H3 prompt enhancer (Load CLIP, type minimax). Reads what the "
                                "character wears on the face from the face front (once) and writes the captions; only "
                                "loaded when one of those is needed."}),
            "models": ("GHOSTAI_H3", {"tooltip": "Older workflows: the one-box H3 models loader."}),
        }}

    RETURN_TYPES = ()
    FUNCTION = "build"
    OUTPUT_NODE = True
    CATEGORY = "GhostAI"
    DESCRIPTION = "Character sheet, step by step: front face + body uploads -> 4 face angles, then 5 body angles (MiniMax H3)."

    def check_lazy_status(self, name="", face_image="", plan="{}", **kw):
        """The Photo reader (a 17 GB model) is only loaded when it is needed: for View sheet > Generate captions, and on
        the first render of a face front, to read what the character wears on the face (saved, so only once)."""
        if not ("reader" in kw and kw["reader"] is None):   # wired in and not loaded yet (unwired: not in kw at all)
            return []
        try:
            p = json.loads(plan or "{}")
        except ValueError:
            p = {}
        if not isinstance(p, dict):
            return []
        if isinstance(p.get("captions"), dict):
            return ["reader"]
        if AUTO_WORN and p.get("render") and (face_image or "").strip():
            try:
                mp = os.path.join(characters_dir(), safe_name(name), "character.json")
                meta = json.load(open(mp)) if os.path.exists(mp) else {}
                if meta.get("worn_for") != _hash(_load(face_image)):
                    return ["reader"]
            except Exception:
                return ["reader"]
        return []

    def build(self, name, sex, face_image, body_image, plan, model=None, clip=None, vae=None, reader=None, models=None):
        if not (face_image or "").strip() or not (body_image or "").strip():
            raise ValueError("GhostAI Character Sheet: add the front face and the front full-body image first.")
        name = safe_name(name)
        folder = char_dir(name)
        pr = PERSON
        try:
            plan = json.loads(plan or "{}")
        except ValueError:
            plan = {}
        meta_p = os.path.join(folder, "character.json")
        meta = json.load(open(meta_p)) if os.path.exists(meta_p) else {}
        if isinstance(plan.get("captions"), dict):   # View sheet -> Generate captions: no render, captions only
            done = write_captions(name, folder, meta, plan["captions"].get("trigger"), reader)
            return {"ui": {"gx_sheet": [dict(character_state(name), rendered=[], captioned=done)]}}
        model, clip, vae = h3_models(models, model, clip, vae)
        seeds = dict(meta.get("seeds", {}))
        built = dict(meta.get("built_from", {}))
        if "notes" in plan:   # the panel sends the notes box with every render
            meta["notes"] = _sentence(plan.get("notes"))
        notes, fix = meta.get("notes", ""), plan.get("fix", "")
        if notes or fix:
            print(f"[GhostAI] notes: {notes or '-'} | fix for this render: {_sentence(fix) or '-'}")

        face, body = _load(face_image), _load(body_image)
        ids = {"face_front": _hash(face), "body_front": _hash(body)}
        for k, t, src in (("face_front", face, face_image), ("body_front", body, body_image)):
            if ids[k] != meta.get("uploads", {}).get(k) or not os.path.exists(os.path.join(folder, f"{k}.png")):
                stash_current(meta, folder, k)
                _to_pil(t).save(os.path.join(folder, f"{k}.png"))
                meta.setdefault("sources", {})[k] = source_name(src)
        ids.update({k: str(v) for k, v in seeds.items()})
        if AUTO_WORN and plan.get("render") and meta.get("worn_for") != ids["face_front"]:
            meta["worn"], meta["worn_for"] = read_worn(face, reader), ids["face_front"]
            print(f"[GhostAI] Character Sheet: worn on the face (from the face front): {meta['worn'] or 'none'}")
        if AUTO_WORN and meta.get("worn"):
            notes = "; ".join(x for x in (meta["worn"], notes) if x)
        # angles whose references changed (with this run's fronts): never used as a helper
        stale_now = stale_keys(dict(meta, uploads={"face_front": ids["face_front"], "body_front": ids["body_front"]}), folder)

        todo = [k for k in STEPS if k in plan.get("render", [])][:1]  # one angle per run, never more
        kept_now = set(rendered_keys(meta, folder))
        loaded = {"face_front": face, "body_front": body}

        def ref(k):  # an upload, or an angle already in the folder
            if k not in loaded:
                p = os.path.join(folder, f"{k}.png")
                if not os.path.exists(p):
                    raise ValueError(f"GhostAI Character Sheet: render '{LABELS[k]}' first.")
                loaded[k] = _from_pil(Image.open(p))
            return loaded[k]

        bw, bh = _canvas_like(body, BODY_AREA)
        neck = bool(meta.get("neck_down", NECK_DOWN))
        hb = False
        if neck and any(k in HEADLESS or k in BODY_3Q_BACK for k in todo):
            loaded["body_neck"] = neck_down(body)
            nw, nh = _canvas_like(loaded["body_neck"], BODY_AREA)
            # the hair sentence only when hair really hangs below the chin: H3 paints hair that is named (with it,
            # a buzz-cut back grew long hair; without it, long hair vanished from the back)
            hb = meta.get("neck_hair")
            if hb is None:
                share = hair_below_chin(_to_pil(body))
                hb = share is not None and share >= HAIR_BELOW
                meta["hair_below_chin"] = None if share is None else round(share, 3)
                print(f"[GhostAI] hair below the chin: {share if share is None else round(share, 3)} -> "
                      f"{'kept in the neck-down angles' if hb else 'none'}")
        pbar = comfy.utils.ProgressBar(max(1, len(todo)))
        ts = None
        assets = []  # this run's renders, for ComfyUI's Assets panel
        for i, key in enumerate(todo):
            comfy.model_management.throw_exception_if_processing_interrupted()
            seed = int(plan.get("seeds", {}).get(key, random.randint(0, 2**50)))
            w, hgt = (bw, bh) if key.startswith("body") else (FACE_SIZE_3Q,) * 2 if "3q" in key else (FACE_SIZE, FACE_SIZE)
            headless = neck and key in HEADLESS
            v = variation(key, seed)
            if v.get("size"):
                w = hgt = v["size"]
            if v:
                print(f"[GhostAI] {LABELS[key]}: {v.get('turn')}{v.get('tilt') or ''} {v.get('gaze') or ''}".rstrip())
            if key in HEAD_3Q_BACK or key in BODY_3Q_BACK:   # from its back view + the side it turns toward
                used = REFS[key]
                refs = [ref(k) for k in used]
                if key in HEAD_3Q_BACK:
                    img = _render(model, clip, vae, refs, add_notes(face_3q_back_prompt(pr, v, HEAD_3Q_BACK[key]), notes, fix),
                                  *HEAD_BACK_SIZE, seed)
                else:
                    img = _render(model, clip, vae, refs,
                                  add_notes(body_3q_back_prompt(pr, v, bool(hb) and neck, BODY_3Q_BACK[key]), notes, fix,
                                            neck_down_png(os.path.join(folder, "body_back.png"))),
                                  *_canvas_like(refs[0], BODY_AREA), seed)
                stash_current(meta, folder, key)
                p_out = os.path.join(folder, f"{key}.png")
                back_png = os.path.join(folder, "body_back.png")
                if key in BODY_3Q_BACK and neck_down_png(back_png):   # framed like its back: tagged the same way
                    from PIL.PngImagePlugin import PngInfo
                    info = PngInfo()
                    info.add_text(NECK_TAG, "neck_down")
                    _to_pil(img).save(p_out, pnginfo=info)
                else:
                    _to_pil(img).save(p_out)
                ts = time.time()
                lf = link_render(folder, key, seed)
                sub = os.path.relpath(folder, folder_paths.get_output_directory()).replace(os.sep, "/")
                for tw in (480, 1400):
                    try:
                        thumb_path(f"{key}.png", tw, sub)
                    except Exception as e:
                        print(f"[GhostAI] thumbnail: {e}")
                assets.append({"filename": lf, "subfolder": f"{sub}/{VERSIONS}", "type": "output"} if lf
                              else {"filename": f"{key}.png", "subfolder": sub, "type": "output"})
                built[key] = {r: ids.get(r, "") for r in used}
                loaded[key] = img
                seeds[key] = seed
                ids[key] = str(seed)
                pbar.update_absolute(i + 1, len(todo))
                continue
            if key == HEAD_BACK:
                used = REFS[HEAD_BACK]   # face front, profile left, profile right, body front (picture order)
                refs = [ref(k) for k in used]
                img = _render(model, clip, vae, refs, add_notes(head_back_prompt(pr), notes, fix), *HEAD_BACK_SIZE, seed)
                stash_current(meta, folder, key)
                _to_pil(img).save(os.path.join(folder, f"{key}.png"))
                built[key] = {r: ids.get(r, "") for r in used}
                loaded[key] = img
                seeds[key] = seed
                ids[key] = str(seed)
                pbar.update_absolute(i + 1, len(todo))
                continue
            used = list(NECK_REFS[key] if headless else HEAD_REFS.get(key, REFS[key]))
            refs = [loaded["body_neck"]] if headless else [ref(k) for k in used]
            if headless:
                w, hgt = nw, nh
            if key in MIRRORED and not headless:  # the visible half of the front pictures, mirrored (see MIRRORED)
                refs = [mirror_half(r, VIEW_SIDE[key][0]) if k in ("face_front", "body_front") else r
                        for k, r in zip(used, refs)]
            for o in OPTIONAL.get(key, []):  # the other profile's front edge, flipped (see OPTIONAL)
                if o not in kept_now or o in todo or o in stale_now or not os.path.exists(os.path.join(folder, f"{o}.png")):
                    continue
                shape = silhouette(ref(o), FACING[o])
                if shape is not None:
                    used.append(o)
                    refs.append(torch.flip(shape, dims=[2]))
                    print(f"[GhostAI] {LABELS[key]}: the outline of {LABELS[o]} added as a silhouette")
            prompt = neck_prompt(key, pr, hb, v) if headless else angle_prompt(key, pr, len(used), v)
            prompt = add_notes(prompt, notes, fix, headless)
            img = _render(model, clip, vae, refs, prompt, w, hgt, seed)
            for _ in range(RETRIES if key in FACING and not headless else 0):  # turned the wrong way: new seed
                got = facing(_to_pil(img))
                if got != -FACING[key]:
                    break
                print(f"[GhostAI] {LABELS[key]}: the head turned the wrong way, rendering again with a new seed")
                comfy.model_management.throw_exception_if_processing_interrupted()
                seed = random.randint(0, 2**50)
                img = _render(model, clip, vae, refs, prompt, w, hgt, seed)
            if not key.startswith("body") and img.shape[2] != FACE_SIZE:  # 3/4 face views: back to the face angles' size
                img = comfy.utils.common_upscale(img.movedim(-1, 1), FACE_SIZE, FACE_SIZE, "lanczos", "disabled").movedim(1, -1)
            if key.startswith("expr_") and plan.get("hair_lock", True):
                # hair lock: only the face comes from the render; hair, ears, neck and backdrop stay the face front's
                try:
                    arr, info = hair_lock(np.asarray(_to_pil(ref("face_front"))), np.asarray(_to_pil(img)))
                    if info.get("locked"):
                        img = _from_pil(Image.fromarray(arr))
                    state = "on, hair from the face front" if info.get("locked") else f"skipped ({info.get('why', '')})"
                    print(f"[GhostAI] {LABELS[key]}: hair lock {state}")
                    meta.setdefault("hair_lock", {})[key] = {"seed": str(seed), "locked": bool(info.get("locked")),
                                                             "why": info.get("why", "")}
                except Exception as e:
                    print(f"[GhostAI] {LABELS[key]}: hair lock failed ({e}); keeping the render as it is")
            ts = time.time()
            stash_current(meta, folder, key)  # the image it replaces stays available as a version
            if headless:  # tagged, so the Content Generator never takes it as the head-size reference
                from PIL.PngImagePlugin import PngInfo
                info = PngInfo()
                info.add_text(NECK_TAG, "neck_down")
                _to_pil(img).save(os.path.join(folder, f"{key}.png"), pnginfo=info)
            else:
                _to_pil(img).save(os.path.join(folder, f"{key}.png"))
            lf = link_render(folder, key, seed)
            sub = os.path.relpath(folder, folder_paths.get_output_directory()).replace(os.sep, "/")
            for tw in (480, 1400):  # the panel's tile and big-view thumbnails, made now so the new angle shows at once
                try:
                    thumb_path(f"{key}.png", tw, sub)
                except Exception as e:
                    print(f"[GhostAI] thumbnail: {e}")
            assets.append({"filename": lf, "subfolder": f"{sub}/{VERSIONS}", "type": "output"} if lf
                          else {"filename": f"{key}.png", "subfolder": sub, "type": "output"})
            built[key] = {r: ids.get(r, "") for r in (NECK_REFS[key] if headless else HEAD_REFS.get(key, REFS[key]))}
            loaded[key] = img
            seeds[key] = seed
            ids[key] = str(seed)
            pbar.update_absolute(i + 1, len(todo))

        meta.update({"name": name, "seeds": seeds, "built_from": built, "skipped": [],
                     "uploads": {"face_front": ids["face_front"], "body_front": ids["body_front"]},
                     "updated": time.strftime("%Y-%m-%d %H:%M:%S"), "slots": [s[0] for s in SLOTS]})
        stale = stale_keys(meta, folder)
        kept = rendered_keys(meta, folder)   # every rendered angle is used (no Keep step)
        meta["kept"] = kept
        json.dump(meta, open(meta_p, "w"), indent=2)
        tsh = time.time()
        assemble_sheet(folder, name, set(kept))
        if ts:
            print(f"[GhostAI] sheet timing: save {tsh - ts:.1f} s, sheet.png {time.time() - tsh:.1f} s")
        # "images": every render also shows up in ComfyUI's Assets panel (the panel itself hides the default preview)
        return {"ui": {"gx_sheet": [dict(character_state(name), rendered=todo)], "images": assets}}

    @classmethod
    def IS_CHANGED(cls, name, face_image, body_image, plan, **kw):
        return json.dumps([name, face_image, body_image, plan, kw.get("sex")])


class GhostAIH3Models:
    """Loads the MiniMax H3 Image model, text encoder and VAE as one bundle (one wire into GhostAI nodes). Replaced by
    ComfyUI's own loaders in the Character Sheet workflow (2026-12-22); kept so older saved workflows still load."""

    @classmethod
    def INPUT_TYPES(cls):
        pick = lambda folder, want: (folder_paths.get_filename_list(folder), {"default": want})
        return {"required": {
            "diffusion_model": pick("diffusion_models", "minimax_h3_image_pruned_int8_convrot.safetensors"),
            "text_encoder": pick("text_encoders", "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors"),
            "vae": pick("vae", "minimax_h3_image_vae_fp16.safetensors"),
        }}

    RETURN_TYPES = ("GHOSTAI_H3",)
    RETURN_NAMES = ("models",)
    FUNCTION = "load"
    CATEGORY = "GhostAI"

    def load(self, diffusion_model, text_encoder, vae):
        model = nodes.UNETLoader().load_unet(diffusion_model, "default")[0]
        clip = nodes.CLIPLoader().load_clip(text_encoder, "minimax", "default")[0]
        v = nodes.VAELoader().load_vae(vae)[0]
        return ((model, clip, v),)


# ---- character state + small HTTP routes for the panel (list, keep, zip)
def _fv(p):
    """A short tag that changes whenever the file does: the panel puts it in the image URL, so the browser can cache
    every image and only fetches one again after it really changed."""
    try:
        st = os.stat(p)
        return f"{st.st_mtime_ns // 1000000:x}{st.st_size:x}"
    except OSError:
        return ""


def character_state(name):
    """Everything the panel needs to show a character: files, seeds, kept angles, what each angle was built from."""
    name = safe_name(name)
    d = os.path.join(characters_dir(), name)
    meta = {}
    try:
        meta = json.load(open(os.path.join(d, "character.json")))
    except Exception:
        pass
    sub = f"characters/{name}"
    stale = stale_keys(meta, d) if os.path.isdir(d) else set()
    files = {k: {"filename": f"{k}.png", "subfolder": sub, "type": "output", "v": _fv(os.path.join(d, f"{k}.png"))}
             for k, *_ in SLOTS if k not in stale and os.path.exists(os.path.join(d, f"{k}.png"))}
    ids = dict(meta.get("uploads", {}))
    ids.update({k: str(v) for k, v in meta.get("seeds", {}).items()})
    return {"name": name, "files": files, "seeds": meta.get("seeds", {}),
            "kept": [k for k in GENERATED if k in files], "built_from": meta.get("built_from", {}), "ids": ids,
            "canonical": {k: f"{sub}/{k}.png [output]" for k in ("face_front", "body_front")},
            "versions": {k: [{"id": e["id"], "made": e.get("made", ""), "kept": bool(e.get("kept")),
                              "built_from": e.get("built_from", {}),
                              "file": {"filename": e["file"], "subfolder": f"{sub}/{VERSIONS}", "type": "output",
                                       "v": _fv(os.path.join(d, VERSIONS, e["file"]))}}
                             for e in reversed(v) if os.path.exists(os.path.join(d, VERSIONS, e["file"]))]
                         for k, v in meta.get("versions", {}).items()},
            "sources": meta.get("sources", {}), "hair_lock": meta.get("hair_lock", {}), "notes": meta.get("notes", ""),
            "worn": meta.get("worn", "") if AUTO_WORN else "",
            "captions": {k: t for k, t in read_captions(d).items() if k in files} if os.path.isdir(d) else {},
            "caption_trigger": caption_trigger(meta, name),
            "sheet": {"filename": "sheet.png", "subfolder": sub, "type": "output", "v": _fv(os.path.join(d, "sheet.png"))}
                     if os.path.exists(os.path.join(d, "sheet.png")) else None,
            "updated": meta.get("updated", "")}


def list_characters():
    root = characters_dir()
    return [character_state(n) for n in sorted(os.listdir(root), key=str.lower)
            if os.path.isdir(os.path.join(root, n)) and not n.startswith(".")]


def save_choices(name, kept, skipped=()):
    """Keep decisions from the panel (no render needed)."""
    d = char_dir(name)
    p = os.path.join(d, "character.json")
    meta = json.load(open(p)) if os.path.exists(p) else {}
    stale = stale_keys(meta, d)
    meta["kept"] = rendered_keys(meta, d)
    meta["skipped"] = []
    json.dump(meta, open(p, "w"), indent=2)
    try:
        assemble_sheet(char_dir(name), safe_name(name), set(meta["kept"]) - stale)
    except Exception as e:  # the sheet is a convenience; never fail a keep over it
        print(f"[GhostAI] sheet not rebuilt: {e}")
    return character_state(name)


def register_slot(name, key):
    """An image the user uploaded straight into an angle slot (already saved as <key>.png in the folder): it counts as
    kept, gets an id from its content (so angles built from it can tell when it changes) and needs no references."""
    if key not in GENERATED:
        raise ValueError(f"unknown slot {key}")
    d = char_dir(name)
    p = os.path.join(d, "character.json")
    meta = json.load(open(p)) if os.path.exists(p) else {}
    incoming = os.path.join(d, f"{key}__incoming.png")
    if os.path.exists(incoming):
        stash_current(meta, d, key)
        os.replace(incoming, os.path.join(d, f"{key}.png"))
    with open(os.path.join(d, f"{key}.png"), "rb") as f:
        uid = "up:" + hashlib.md5(f.read()).hexdigest()[:12]
    meta.setdefault("seeds", {})[key] = uid
    meta.setdefault("built_from", {})[key] = {}
    meta["kept"] = rendered_keys(meta, d)
    meta["skipped"] = []
    meta.setdefault("name", safe_name(name))
    json.dump(meta, open(p, "w"), indent=2)
    try:
        assemble_sheet(d, safe_name(name), set(meta["kept"]) - stale_keys(meta, d))
    except Exception as e:
        print(f"[GhostAI] sheet not rebuilt: {e}")
    return character_state(name)



def save_notes(name, text):
    """The notes box (details every angle keeps). Saved once the character has a folder; before that the panel sends
    them with the first render."""
    d = os.path.join(characters_dir(), safe_name(name))
    p = os.path.join(d, "character.json")
    if os.path.isdir(d):
        meta = json.load(open(p)) if os.path.exists(p) else {}
        meta["notes"] = _sentence(text)
        meta.setdefault("name", safe_name(name))
        json.dump(meta, open(p, "w"), indent=2)
    return character_state(name)


def _write_meta(d, meta, name):
    meta["name"] = safe_name(name)
    meta["updated"] = time.strftime("%Y-%m-%d %H:%M:%S")
    json.dump(meta, open(os.path.join(d, "character.json"), "w"), indent=2)
    try:
        assemble_sheet(d, safe_name(name), set(rendered_keys(meta, d)))
    except Exception as e:
        print(f"[GhostAI] sheet not rebuilt: {e}")


def source_name(ref):
    """'Mia Front.png' from an upload reference like 'Mia Front.png', 'sub/Mia Front.png [input]'."""
    return os.path.basename(re.sub(r"\s*\[(input|output|temp)\]$", "", str(ref or "")).replace("\\", "/"))


def save_front(name, key, ref):
    """A front upload goes straight into the character's folder, so the character is saved from its first upload. The
    front it replaces is stored as a version; the angles built from it go blank (their refs changed)."""
    if key not in ("face_front", "body_front"):
        raise ValueError(f"unknown front {key}")
    d = char_dir(name)
    p = os.path.join(d, "character.json")
    meta = json.load(open(p)) if os.path.exists(p) else {}
    t = _load(ref)
    uid = _hash(t)
    if uid != meta.get("uploads", {}).get(key) or not os.path.exists(os.path.join(d, f"{key}.png")):
        stash_current(meta, d, key)
        _to_pil(t).save(os.path.join(d, f"{key}.png"))
        meta.setdefault("uploads", {})[key] = uid
    # the uploaded file's own name ("Mia Front.png"): the panel names a new character from its two fronts
    meta.setdefault("sources", {})[key] = source_name(ref)
    meta["slots"] = [s[0] for s in SLOTS]
    _write_meta(d, meta, name)
    return character_state(name)


def rename_character(old, new):
    old, new = safe_name(old), safe_name(new)
    root = characters_dir()
    src, dst = os.path.join(root, old), os.path.join(root, new)
    if not os.path.isdir(src):
        raise ValueError(f'nothing is saved as "{old}" yet')
    if old != new:
        if old.lower() != new.lower() and os.path.exists(dst):
            raise ValueError(f'a character called "{new}" already exists')
        tmp = os.path.join(root, f".rename-{int(time.time() * 1000)}")  # two steps: also works for case-only renames
        os.rename(src, tmp)
        os.rename(tmp, dst)
    p = os.path.join(dst, "character.json")
    meta = json.load(open(p)) if os.path.exists(p) else {}
    _write_meta(dst, meta, new)
    return character_state(new)


def deleted_dir():
    d = os.path.join(folder_paths.get_output_directory(), "characters_deleted")
    os.makedirs(d, exist_ok=True)
    return d


def delete_character(name):
    """Takes a character off the list. Its folder moves to output/characters_deleted/ (not erased), so a mistake can
    still be undone by moving it back."""
    name = safe_name(name)
    src = os.path.join(characters_dir(), name)
    if not os.path.isdir(src):
        raise ValueError(f'no character called "{name}"')
    dst = os.path.join(deleted_dir(), f"{name} {time.strftime('%Y-%m-%d %H%M%S')}")
    shutil.move(src, dst)
    return {"deleted": name, "moved_to": f"output/characters_deleted/{os.path.basename(dst)}"}


def delete_version(name, key, vid):
    """Removes an earlier version from the Versions list. The file moves to output/characters_deleted/<name>/versions/
    (not erased). The current image of an angle is never touched here."""
    d = char_dir(name)
    p = os.path.join(d, "character.json")
    meta = json.load(open(p)) if os.path.exists(p) else {}
    lst = meta.get("versions", {}).get(key, [])
    entry = next((e for e in lst if str(e.get("id")) == str(vid)), None)
    if entry is None:
        raise ValueError("no such version")
    src = os.path.join(d, VERSIONS, entry["file"])
    if os.path.exists(src):
        tdir = os.path.join(deleted_dir(), safe_name(name), VERSIONS)
        os.makedirs(tdir, exist_ok=True)
        dst = os.path.join(tdir, entry["file"])
        if os.path.exists(dst):
            dst = os.path.join(tdir, f"{int(time.time() * 1000)}-{entry['file']}")
        shutil.move(src, dst)
    meta["versions"][key] = [e for e in lst if e is not entry]
    json.dump(meta, open(p, "w"), indent=2)
    return character_state(name)


def restore_version(name, key, vid):
    """Use a stored version of an angle again (counts as kept). The image it replaces is stored as a version too, and
    the angles built from the restored image come back with it."""
    if key not in GENERATED:
        raise ValueError(f"unknown slot {key}")
    d = char_dir(name)
    p = os.path.join(d, "character.json")
    meta = json.load(open(p)) if os.path.exists(p) else {}
    entry = next((e for e in reversed(meta.get("versions", {}).get(key, [])) if str(e.get("id")) == str(vid)), None)
    if entry is None:
        raise ValueError("no such version")
    _apply_version(meta, d, key, entry, kept=True)
    heal(meta, d)
    meta["updated"] = time.strftime("%Y-%m-%d %H:%M:%S")
    json.dump(meta, open(p, "w"), indent=2)
    try:
        assemble_sheet(d, safe_name(name), set(rendered_keys(meta, d)))
    except Exception as e:
        print(f"[GhostAI] sheet not rebuilt: {e}")
    return character_state(name)


try:
    from aiohttp import web
    from server import PromptServer

    @PromptServer.instance.routes.post("/ghostai/character_slot")
    async def _gx_character_slot(request):
        data = await request.json()
        try:
            return web.json_response(register_slot(data.get("name", ""), data.get("key", "")))
        except Exception as e:
            return web.Response(status=400, text=str(e))

    @PromptServer.instance.routes.post("/ghostai/character_restore")
    async def _gx_character_restore(request):
        data = await request.json()
        try:
            return web.json_response(restore_version(data.get("name", ""), data.get("key", ""), data.get("id", "")))
        except Exception as e:
            return web.Response(status=400, text=str(e))

    def _route(fn, *fields):
        async def handler(request):
            data = await request.json()
            try:
                return web.json_response(fn(*[data.get(f, "") for f in fields]))
            except Exception as e:
                return web.Response(status=400, text=str(e))
        return handler

    PromptServer.instance.routes.post("/ghostai/character_front")(_route(save_front, "name", "key", "ref"))
    PromptServer.instance.routes.post("/ghostai/character_notes")(_route(save_notes, "name", "text"))
    PromptServer.instance.routes.post("/ghostai/character_caption")(_route(save_caption, "name", "key", "text"))
    PromptServer.instance.routes.post("/ghostai/character_rename")(_route(rename_character, "old", "new"))
    PromptServer.instance.routes.post("/ghostai/character_delete")(_route(delete_character, "name"))
    PromptServer.instance.routes.post("/ghostai/character_version_delete")(_route(delete_version, "name", "key", "id"))

    @PromptServer.instance.routes.get("/ghostai/characters")
    async def _gx_characters(request):
        return web.json_response(list_characters())

    @PromptServer.instance.routes.post("/ghostai/character_keep")
    async def _gx_character_keep(request):
        data = await request.json()
        return web.json_response(save_choices(data.get("name", ""), data.get("kept", []), data.get("skipped", [])))

    @PromptServer.instance.routes.get("/ghostai/character_zip")
    async def _gx_character_zip(request):
        name = safe_name(request.query.get("name", ""))
        d = os.path.join(characters_dir(), name)
        if not os.path.isdir(d):
            return web.Response(status=404, text="no such character")
        buf = _io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for f in sorted(os.listdir(d)):
                if f.endswith((".png", ".json", ".txt")):
                    z.write(os.path.join(d, f), f"{name}/{f}")
        return web.Response(body=buf.getvalue(), content_type="application/zip",
                            headers={"Content-Disposition": f'attachment; filename="{name}.zip"'})
except Exception as e:  # routes are optional (e.g. when imported outside the server)
    print(f"[GhostAI] character routes unavailable: {e}")


NODE_CLASS_MAPPINGS = {"GhostAICharacterSheet": GhostAICharacterSheet, "GhostAIH3Models": GhostAIH3Models}
NODE_DISPLAY_NAME_MAPPINGS = {"GhostAICharacterSheet": "GhostAI Character Sheet", "GhostAIH3Models": "GhostAI H3 Models"}
