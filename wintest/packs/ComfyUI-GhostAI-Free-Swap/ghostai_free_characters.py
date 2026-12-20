"""GhostAI Free: your characters (output/characters/<name>/: the photos you upload for each angle)."""

import hashlib
import json
import math
import os
import shutil
import re
import time

import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFont

import folder_paths

from .ghostai_free_io import _load
from .ghostai_free_results import thumb_path

# key, label, kind, upload?  (body order = sheet columns). Every angle looks inward, toward the Back column in the
# middle: the "right" angles (nose toward the right of the frame) sit left of it, the "left" angles right of it, so the
# two profiles look at each other. Keys and the way each angle faces are unchanged.
SLOTS = [
    ("body_front", "Front", "body", True),
    ("body_3q_right", "3/4 right", "body", False),
    ("body_side_right", "Side right", "body", False),
    ("body_back", "Back", "body", False),
    ("body_side_left", "Side left", "body", False),
    ("body_3q_left", "3/4 left", "body", False),
    ("face_front", "Face front", "face", True),
    ("face_3q_right", "Face 3/4 right", "face", False),
    ("face_profile_right", "Profile right", "face", False),
    ("face_profile_left", "Profile left", "face", False),
    ("face_3q_left", "Face 3/4 left", "face", False),
    ("head_back", "Back of head", "face", False),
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
GENERATED = [s[0] for s in SLOTS if not s[3]]
FACE_COLUMN = {"face_front": 0, "face_3q_right": 1, "face_profile_right": 2, "head_back": 3, "face_profile_left": 4,
               "face_3q_left": 5}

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
}
# every angle's required references come earlier in this list (or are uploads)
STEPS = ["face_profile_left", "face_profile_right", "face_3q_left", "face_3q_right", "head_back",
         "body_back", "body_side_left", "body_3q_left", "body_3q_right", "body_side_right"] + [k for k, *_ in EXPRESSIONS]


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
        known = set(REFS[k]) | set(HEAD_REFS.get(k, []))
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
    entry = {"id": vid, "seed": seed if seed is not None else vid, "file": fn, "made": made,
             "built_from": meta.get("built_from", {}).get(key, {}), "kept": key in meta.get("kept", [])}
    lst = [e for e in meta.setdefault("versions", {}).get(key, []) if e.get("file") != fn]
    meta["versions"][key] = lst + [entry]
    return entry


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
            "sources": meta.get("sources", {}), "hair_lock": meta.get("hair_lock", {}),
            "sheet": {"filename": "sheet.png", "subfolder": sub, "type": "output", "v": _fv(os.path.join(d, "sheet.png"))}
                     if os.path.exists(os.path.join(d, "sheet.png")) else None,
            "updated": meta.get("updated", "")}


def list_characters():
    root = characters_dir()
    return [character_state(n) for n in sorted(os.listdir(root), key=str.lower)
            if os.path.isdir(os.path.join(root, n)) and not n.startswith(".")]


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


try:
    from aiohttp import web
    from server import PromptServer

    @PromptServer.instance.routes.post("/ghostai_free/character_slot")
    async def _gx_character_slot(request):
        data = await request.json()
        try:
            return web.json_response(register_slot(data.get("name", ""), data.get("key", "")))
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

    PromptServer.instance.routes.post("/ghostai_free/character_front")(_route(save_front, "name", "key", "ref"))
    PromptServer.instance.routes.post("/ghostai_free/character_rename")(_route(rename_character, "old", "new"))
    PromptServer.instance.routes.post("/ghostai_free/character_delete")(_route(delete_character, "name"))

    @PromptServer.instance.routes.get("/ghostai_free/characters")
    async def _gx_characters(request):
        return web.json_response(list_characters())


except Exception as e:  # routes are optional (e.g. when imported outside the server)
    print(f"[GhostAI] character routes unavailable: {e}")


NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}
