"""GhostAI Dataset: a LoRA training set of one character, made by the Content Generator (2026-12-14).

The panel queues one job per photo (a batch: as many photos as you like, every one recreated with the character) with
the node's "dataset" setting on. The Content node then also writes a caption for every take: the 27B enhancer looks
at the finished image and describes it (caption_image). The Gallery node saves each take into
output/datasets/<character>/ as a plain PNG with its caption .txt of the same name: the trigger word, then the shot,
pose, expression, clothes, place and light (never the face, hair, eyes, skin or body, so the LoRA ties those to the
trigger word). Rejected takes are moved to rejected/ (kept, never deleted) and left out of the export.

  output/datasets/_presets.json           your own presets (the built-in pack is presets/dataset_presets.json)
  output/datasets/<name>/dataset.json     the trigger word and where each take came from
  output/datasets/<name>/<Name>_<preset>_001.png + .txt
  output/datasets/<name>/rejected/        takes you rejected in the review
"""

import json
import os
import re
import tempfile
import time
import uuid
import zipfile

import numpy as np
from PIL import Image

import folder_paths

HERE = os.path.dirname(os.path.abspath(__file__))
BUILTIN = os.path.join(HERE, "presets", "dataset_presets.json")
SHOTS = ("face", "upper body", "full body")
SHOT_LABEL = {"face": "Close-up", "upper body": "Half body", "full body": "Full body"}
# a balanced set for a character LoRA: mostly the face (identity), then half and full body (body shape, proportions)
MIX = {"face": 0.40, "upper body": 0.35, "full body": 0.25}
HEADS = ("front", "three-quarter left", "profile left", "three-quarter right", "profile right", "back",
         "three-quarter back left", "three-quarter back right")
ASPECTS = ("1:1", "4:5", "3:4", "2:3", "9:16", "16:9", "3:2")
SHOT_ASPECT = {"face": "4:5", "upper body": "4:5", "full body": "2:3"}
REJECTED = "rejected"
META = "dataset.json"
USER_PRESETS = "_presets.json"

# the captions of a run, handed from the Content node to the Gallery node of the same run:
# {content node id: {"captions": [one per take], "preset": {...}}}
CAPTIONS = {}


# ---- names and folders
def safe_name(name):
    """The character's folder name (the same rule as the Character Sheet's safe_name)."""
    name = re.sub(r"[^\w\- ]+", "", (name or "").strip()).strip()
    return re.sub(r"\s+", " ", name)[:60] or "Character"


def file_part(name):
    """A name as it goes into a file name: letters, digits and '-' (like the Gallery's results)."""
    return re.sub(r"-{2,}", "-", re.sub(r"[^A-Za-z0-9\-]", "-", (name or "").strip())).strip("-")[:40] or "Character"


def datasets_dir():
    d = os.path.join(folder_paths.get_output_directory(), "datasets")
    os.makedirs(d, exist_ok=True)
    return d


def ds_dir(name, make=True):
    d = os.path.join(datasets_dir(), safe_name(name))
    if make:
        os.makedirs(d, exist_ok=True)
    return d


def _plain_file(filename):
    """Only a bare PNG name from this dataset (no folders, no other files)."""
    if os.path.basename(filename or "") != filename or not re.fullmatch(r"[\w\- .]{1,120}\.png", filename):
        raise ValueError("not a dataset image")
    return filename


def _write_json(path, data):
    tmp = f"{path}.{os.getpid()}.part"
    with open(tmp, "w") as f:
        json.dump(data, f, indent=2)
    os.replace(tmp, path)


def _read_json(path, default):
    try:
        with open(path) as f:
            d = json.load(f)
        return d if isinstance(d, type(default)) else default
    except (OSError, ValueError):
        return default


# ---- the trigger word
def default_trigger(name):
    """The name with its first vowel after the first letter swapped for a digit (Holly -> H0lly, Hailey -> H4iley,
    Becky -> B3cky): a rare token the base model has no meaning for yet, like the user's own LoRAs."""
    base = re.sub(r"[^A-Za-z0-9]", "", name or "") or "Character"
    swap = {"a": "4", "e": "3", "i": "1", "o": "0"}
    for i, ch in enumerate(base):
        if i and ch.lower() in swap:
            return base[:i] + swap[ch.lower()] + base[i + 1:]
    return base + "1"


def clean_trigger(t):
    return re.sub(r"[^\w\-]", "", (t or "").strip())[:40]


def read_meta(name):
    meta = _read_json(os.path.join(ds_dir(name, make=False), META), {})
    meta.setdefault("items", {})
    if not clean_trigger(meta.get("trigger")):
        meta["trigger"] = default_trigger(safe_name(name))
    return meta


def write_meta(name, meta):
    _write_json(os.path.join(ds_dir(name), META), meta)


def _caption_files(name):
    d = ds_dir(name, make=False)
    for folder in (d, os.path.join(d, REJECTED)):
        if os.path.isdir(folder):
            for f in os.listdir(folder):
                if f.endswith(".txt"):
                    yield os.path.join(folder, f)


def set_trigger(name, trigger):
    """A new trigger word: saved, and swapped in for the old one in every caption already written."""
    new = clean_trigger(trigger)
    if not new:
        raise ValueError("the trigger word needs at least one letter or digit")
    meta = read_meta(name)
    old = meta["trigger"]
    if old != new:
        pat = re.compile(rf"(?<![\w-]){re.escape(old)}(?![\w-])")
        for p in _caption_files(name):
            with open(p) as f:
                text = f.read()
            if pat.search(text):
                with open(p, "w") as f:
                    f.write(pat.sub(new, text))
    meta["trigger"] = new
    write_meta(name, meta)
    return list_dataset(name)


# ---- presets
def _check_preset(p, mine):
    if not isinstance(p, dict):
        raise ValueError("bad preset")
    shot = p.get("shot") if p.get("shot") in SHOTS else "upper body"
    out = {
        "id": str(p.get("id") or ""),
        "title": re.sub(r"\s+", " ", str(p.get("title") or "")).strip()[:60] or "My preset",
        "shot": shot,
        "head": p.get("head") if p.get("head") in HEADS else "front",
        "aspect": p.get("aspect") if p.get("aspect") in ASPECTS else SHOT_ASPECT[shot],
        "group": re.sub(r"[^\w\-]", "", str(p.get("group") or ""))[:30],
        "prompt": str(p.get("prompt") or "").strip()[:2000],
        "image": str(p.get("image") or "").strip()[:300],
        "mine": bool(mine),
    }
    if out["image"] and (".." in out["image"] or out["image"].startswith("/")):
        raise ValueError("bad image")
    if not out["prompt"] and not out["image"]:
        raise ValueError("a preset needs a prompt or a photo")
    return out


def builtin_presets():
    d = _read_json(BUILTIN, {})
    return [_check_preset(p, False) for p in d.get("presets", [])]


def user_presets():
    d = _read_json(os.path.join(datasets_dir(), USER_PRESETS), {})
    out = []
    for p in d.get("presets", []):
        try:
            out.append(_check_preset(p, True))
        except ValueError:
            continue
    return out


def list_presets():
    return {"presets": builtin_presets() + user_presets(), "mix": MIX, "shots": SHOT_LABEL}


def save_preset(p):
    """Adds one of your own presets, or changes one (same id). Built-in presets can't be changed."""
    p = _check_preset(p, True)
    builtin = {x["id"] for x in builtin_presets()}
    if not p["id"] or not p["id"].startswith("mine_"):
        p["id"] = f"mine_{uuid.uuid4().hex[:8]}"
    if p["id"] in builtin:
        raise ValueError("built-in presets can't be changed")
    mine = [x for x in user_presets() if x["id"] != p["id"]]
    mine.append(p)
    _write_json(os.path.join(datasets_dir(), USER_PRESETS), {"presets": mine})
    return p


def delete_preset(pid):
    mine = user_presets()
    if not any(x["id"] == pid for x in mine):
        raise ValueError("only your own presets can be deleted")
    _write_json(os.path.join(datasets_dir(), USER_PRESETS), {"presets": [x for x in mine if x["id"] != pid]})
    return {"deleted": pid}


# ---- captions
def _sentence(text, limit=240):
    """The first sentence of a description, at most `limit` characters, without its full stop."""
    t = re.sub(r"\s+", " ", str(text or "")).strip()
    t = re.split(r"(?<=[.;!?])\s", t)[0].rstrip(" .;!?")
    if len(t) > limit:
        t = t[:limit].rsplit(" ", 1)[0].rstrip(",;:")
    return t


FRAMING_WORDS = {"face": "close-up photo", "upper body": "half-body photo", "full body": "full-body photo"}


def caption_from_read(read, framing):
    """A caption from the enhancer's study of a photo (From image presets): the shot, the camera, pose, expression,
    clothes, place and light. The study never describes who the person is."""
    read = read or {}
    parts = [FRAMING_WORDS.get(framing, "photo")]
    for key, lead in (("camera", ""), ("pose", ""), ("expression", ""), ("outfit", "wearing "), ("background", ""),
                      ("lighting", "")):
        s = _sentence(read.get(key), 200)
        if s and s.lower() not in ("nothing", "none"):
            parts.append(lead + s[0].lower() + s[1:])
    return ", ".join(parts)


def caption_from_prompt(prompt):
    t = re.sub(r"\s+", " ", str(prompt or "")).strip().rstrip(".")
    return t[0].lower() + t[1:] if t else "photo"


def caption(trigger, preset, read=None, framing=None):
    desc = caption_from_read(read, framing) if preset.get("image") and read else caption_from_prompt(preset.get("prompt"))
    return f"{clean_trigger(trigger) or 'character'}, {desc}"


# ---- captions written from the finished image (2026-12-14)
# The caption describes what changes from photo to photo (shot, pose, expression, clothes, place, light, camera) and
# never who the person is: the LoRA then learns the face, hair, skin and body as the trigger word itself.
# (2026-12-14: saying it is for a LoRA training set of the person made the 27B answer with nothing on some photos)
CAPTION_TASK = (
    'Write a caption for this photo. Answer with exactly one JSON object: {"caption": "..."}. The caption is one paragraph of plain, factual English, 40 to 90 words, '
    "that starts with the kind of photo and shot (for example: a mirror selfie, a candid phone photo, a close-up, a "
    "half-body shot, a full-body shot, seen from below, from the side, from behind) and then says: the pose and what "
    "the hands do, the facial expression and where the person looks, every piece of clothing, footwear and jewellery "
    "with its colour and material, anything held, the place and the background, the light, and the photo's look "
    "(phone photo, flash, night, grain, depth of field). Call the person only \"the woman\", \"the man\" or \"the "
    "person\". Never describe who they are: no face shape or features, no eye colour, no hair colour, hairstyle or "
    "hair length, no skin tone, no body shape or figure, no birthmarks, tattoos, freckles or moles, no age, no "
    "ethnicity, no attractiveness, and no marks or patches on the skin, even when they look like makeup. No mood words, "
    "no guesses, no \"the image shows\".")
_WHO = re.compile(r"\b(birthmark|port-wine|tattoo\w*|freckle\w*|mole|eye colou?r|(blue|green|brown|hazel|grey|gray) eyes|"
                  r"(blonde?|brunette|black|brown|red|auburn|platinum|dark|light)[- ](haired|hair)|bob haircut|bob cut|"
                  r"(red|pink|purple|dark)(dish)? (patch|mark|stain|blotch)|patch of makeup|graphic makeup|face paint|"
                  r"hairstyle|curvy|busty|athletic build|slender (body|build|figure)|(her|his|their) figure)\b", re.I)


def scrub_caption(text):
    """The caption without any sentence part about who the person is (a safety net for CAPTION_TASK)."""
    t = re.sub(r"\s+", " ", str(text or "")).strip().strip('"')
    t = re.sub(r"^(the image shows|this (photo|image) (shows|is)|this is|in this (photo|image),?)\s+", "", t, flags=re.I)
    out = []
    for sent in re.split(r"(?<=[.!?])\s+", t):
        if not _WHO.search(sent):
            out.append(sent)
            continue
        parts = [x for x in re.split(r"(?<=,)\s+|\s+(?=with\b)", sent) if not _WHO.search(x)]
        kept = " ".join(parts).strip().rstrip(",")
        if parts and len(kept) > 0.4 * len(sent):
            out.append(kept if kept.endswith((".", "!", "?")) else kept + ".")
    return " ".join(out).strip()


def caption_image(pe_clip, image, trigger, read_json, seed=1):
    """The training caption of one finished take (image: 1xHxWx3), written by the 27B enhancer from the image itself
    (the outfit and the place are drawn again, so a caption from the photo's description could be wrong)."""
    import comfy.utils
    from comfy_extras.nodes_textgen import TextGenerateV2
    h, w = image.shape[1], image.shape[2]
    k = min(1.0, (1024 * 1024 / (w * h)) ** 0.5)   # ~1 MP is plenty to see the scene, and much faster
    if k < 1:
        image = comfy.utils.common_upscale(image.movedim(-1, 1), max(32, round(w * k)), max(32, round(h * k)), "area",
                                           "disabled").movedim(1, -1)
    out = TextGenerateV2.execute(
        # no system_prompt: replacing the model's own one made the 27B answer with nothing for most images (tested
        # 2026-12-16: 4 of 4 empty with it, every one written without it); CAPTION_TASK already asks for the JSON
        clip=pe_clip, prompt=CAPTION_TASK, max_length=2048, thinking=False, use_default_template=True,
        images={"image1": image[:1]},
        sampling_mode={"sampling_mode": "on", "temperature": 0.3, "top_k": 20, "top_p": 0.95, "min_p": 0.0,
                       "repetition_penalty": 1.0, "presence_penalty": 0.0, "seed": int(seed) % 2**31})
    raw = out[0] if isinstance(out, (tuple, list)) else getattr(out, "result", [""])[0]
    d = read_json(raw) or {}
    text = scrub_caption(d.get("caption") if isinstance(d, dict) and d.get("caption") else raw)
    if len(text) < 20:
        print(f"[GhostAI] dataset: no usable caption ({len(str(raw or ''))} chars: {str(raw)[:200]!r})")
        return ""
    if len(text) > 1 and not text[1].isupper():   # "A half-body photo" -> "a half-body photo" (never "TV" -> "tV")
        text = text[0].lower() + text[1:]
    return f"{clean_trigger(trigger) or 'character'}, {text}"


def dataset_settings(value, name=""):
    """The Content node's "dataset" setting (set by the panel's Create). Empty (ComfyUI's own Run button, Regenerate,
    an older copy of the workflow): still a caption for every image, kept out of the dataset, the trigger word from
    the character's name, so no image is ever left without one (2026-12-14)."""
    if not (value or "").strip():
        return {"captions": True, "auto": False, "trigger": re.sub(r"[^A-Za-z0-9]", "", name or "") or "character"}
    try:
        d = json.loads(value)
    except ValueError:
        return {}
    return d if isinstance(d, dict) and d.get("captions") else {}


# ---- the Gallery side: is this run a Dataset job, and saving its takes
def dataset_job(prompt, unique_id):
    """(character name, dataset settings, content node id) when the Content node that feeds this gallery runs in mode
    "dataset"; None otherwise."""
    try:
        node = (prompt or {}).get(str(unique_id)) or {}
        src_id = str(node["inputs"]["images"][0])
        src = (prompt or {}).get(src_id) or {}
        if src.get("class_type") != "GhostAIContent":
            return None
        name = str(json.loads(src["inputs"].get("character") or "{}").get("name") or "")
        ds = dataset_settings(src["inputs"].get("dataset"), name)
        if not ds:
            return None
    except Exception:
        return None
    return (name, ds, src_id) if name else None


def _next_index(d, base):
    taken = set()
    for folder in (d, os.path.join(d, REJECTED)):
        if os.path.isdir(folder):
            for f in os.listdir(folder):
                m = re.fullmatch(rf"{re.escape(base)}_(\d{{3,}})\.png", f)
                if m:
                    taken.add(int(m.group(1)))
    return max(taken, default=0) + 1


def save_takes(images, name, ds, caption_text):
    """Saves each take as '<Name>_<preset>_001.png' (no metadata) with its caption in '<same name>.txt'.
    caption_text: one text for every take, or {"captions": [one per take], "preset": {...}} from the Content node."""
    preset = ds.get("preset") or {}
    caps = []
    if isinstance(caption_text, dict):
        preset = caption_text.get("preset") or preset
        caps = list(caption_text.get("captions") or [])
        caption_text = None
    d = ds_dir(name)
    meta = read_meta(name)
    trigger = clean_trigger(ds.get("trigger")) or meta["trigger"]
    if trigger != meta["trigger"]:
        meta["trigger"] = trigger
    text = caption_text or caption(trigger, preset)
    base = f"{file_part(safe_name(name))}_{re.sub(r'[^A-Za-z0-9_-]', '-', preset.get('id') or 'take')[:40]}"
    n = _next_index(d, base)
    sub = os.path.join("datasets", safe_name(name))
    saved = []
    for img in images:
        arr = img.cpu().numpy() if hasattr(img, "cpu") else np.asarray(img)
        pil = Image.fromarray(np.clip(arr * 255.0, 0, 255).astype(np.uint8))
        fn = f"{base}_{n:03}.png"
        pil.save(os.path.join(d, fn), compress_level=4)
        with open(os.path.join(d, fn[:-4] + ".txt"), "w") as f:
            f.write((caps.pop(0) if caps else "") or text)
        meta["items"][fn] = {"preset": preset.get("id", ""), "title": preset.get("title", ""),
                             "shot": preset.get("shot", ""), "photo": bool(preset.get("image")),
                             "made": time.strftime("%Y-%m-%d %H:%M:%S")}
        saved.append({"filename": fn, "subfolder": sub, "type": "output"})
        n += 1
    write_meta(name, meta)
    return saved


# ---- review
def list_dataset(name):
    d = ds_dir(name, make=False)
    meta = read_meta(name)
    items = []
    for folder, rejected in ((d, False), (os.path.join(d, REJECTED), True)):
        if not os.path.isdir(folder):
            continue
        for f in os.listdir(folder):
            if not f.endswith(".png"):
                continue
            p = os.path.join(folder, f)
            cap = ""
            try:
                with open(p[:-4] + ".txt") as fh:
                    cap = fh.read().strip()
            except OSError:
                pass
            info = meta["items"].get(f, {})
            items.append({"filename": f, "type": "output", "rejected": rejected,
                          "subfolder": os.path.join("datasets", safe_name(name), REJECTED if rejected else ""),
                          "caption": cap, "preset": info.get("preset", ""), "title": info.get("title", ""),
                          "shot": info.get("shot", ""), "mtime": os.path.getmtime(p)})
    for it in items:   # no trailing slash for kept takes
        it["subfolder"] = it["subfolder"].rstrip("/\\")
    items.sort(key=lambda x: x["mtime"], reverse=True)
    counts = {s: sum(1 for x in items if not x["rejected"] and x["shot"] == s) for s in SHOTS}
    return {"name": safe_name(name), "trigger": meta["trigger"], "items": items, "counts": counts,
            "kept": sum(1 for x in items if not x["rejected"]), "rejected": sum(1 for x in items if x["rejected"])}


def set_rejected(name, filename, rejected):
    """Moves a take (and its caption) into rejected/ or back. Nothing is deleted."""
    filename = _plain_file(filename)
    d = ds_dir(name, make=False)
    src_dir, dst_dir = (d, os.path.join(d, REJECTED)) if rejected else (os.path.join(d, REJECTED), d)
    src = os.path.join(src_dir, filename)
    if not os.path.isfile(src):
        raise ValueError("no such take")
    os.makedirs(dst_dir, exist_ok=True)
    os.replace(src, os.path.join(dst_dir, filename))
    if os.path.isfile(src[:-4] + ".txt"):
        os.replace(src[:-4] + ".txt", os.path.join(dst_dir, filename[:-4] + ".txt"))
    return list_dataset(name)


def set_caption(name, filename, text):
    filename = _plain_file(filename)
    d = ds_dir(name, make=False)
    for folder in (d, os.path.join(d, REJECTED)):
        if os.path.isfile(os.path.join(folder, filename)):
            with open(os.path.join(folder, filename[:-4] + ".txt"), "w") as f:
                f.write(re.sub(r"\s+", " ", str(text or "")).strip()[:4000])
            return {"filename": filename, "caption": text}
    raise ValueError("no such take")


# ---- the Gallery (2026-12-14): every image of the Content Generator, in the dataset or not, each with its caption.
#      In the dataset = in output/datasets/<character>/ with its .txt. Not in it = a normal result in the output folder,
#      its caption kept aside in output/.ghostai_captions/<file>.json, so "+ Dataset" moves it in straight away.
STASH = ".ghostai_captions"


def _stash(filename):
    d = os.path.join(folder_paths.get_output_directory(), STASH)
    os.makedirs(d, exist_ok=True)
    return os.path.join(d, _plain_file(filename)[:-4] + ".json")


def stash_captions(saved, name, captions):
    """The captions of takes saved as normal results (not into the dataset): kept aside for '+ Dataset'."""
    caps = list((captions or {}).get("captions") or []) if isinstance(captions, dict) else []
    for it, cap in zip(saved, caps):
        if cap and not it.get("subfolder"):
            _write_json(_stash(it["filename"]), {"caption": cap, "name": safe_name(name)})


def _free_name(folder, filename):
    """filename, or 'name 2.png', 'name 3.png' ... when it is taken in folder."""
    stem, n, fn = filename[:-4], 1, filename
    while os.path.exists(os.path.join(folder, fn)):
        n += 1
        fn = f"{stem} {n}.png"
    return fn


def add_to_dataset(filename):
    """A normal result (output folder) into its character's dataset, with the caption written when it was made."""
    filename = _plain_file(filename)
    out = folder_paths.get_output_directory()
    src = os.path.join(out, filename)
    st = _read_json(_stash(filename), {})
    if not os.path.isfile(src):
        raise ValueError("this image is gone")
    if not st.get("caption") or not st.get("name"):
        raise ValueError("this image was made before captions existed, so it can't go in the dataset: make it again")
    name = st["name"]
    d = ds_dir(name)
    fn = _free_name(d, filename)
    os.replace(src, os.path.join(d, fn))
    with open(os.path.join(d, fn[:-4] + ".txt"), "w") as f:
        f.write(st["caption"])
    os.remove(_stash(filename))
    meta = read_meta(name)
    meta["items"][fn] = {"made": time.strftime("%Y-%m-%d %H:%M:%S")}
    write_meta(name, meta)
    return {"filename": fn, "subfolder": os.path.join("datasets", safe_name(name)), "type": "output", "in_dataset": True,
            "dataset": safe_name(name), "caption": st["caption"]}


def remove_from_dataset(name, filename):
    """A dataset image back to the normal results (output folder); its caption is kept aside, nothing is deleted."""
    filename = _plain_file(filename)
    d = ds_dir(name, make=False)
    src = os.path.join(d, filename)
    if not os.path.isfile(src):
        raise ValueError("not in the dataset")
    out = folder_paths.get_output_directory()
    fn = _free_name(out, filename)
    cap = ""
    try:
        with open(src[:-4] + ".txt") as f:
            cap = f.read().strip()
        os.remove(src[:-4] + ".txt")
    except OSError:
        pass
    os.replace(src, os.path.join(out, fn))
    _write_json(_stash(fn), {"caption": cap, "name": safe_name(name)})
    meta = read_meta(name)
    meta["items"].pop(filename, None)
    write_meta(name, meta)
    return {"filename": fn, "subfolder": "", "type": "output", "in_dataset": False, "dataset": safe_name(name), "caption": cap}


def _dataset_folders():
    d = datasets_dir()
    return sorted(n for n in os.listdir(d) if os.path.isdir(os.path.join(d, n)) and not n.startswith("."))


def list_content(limit=2000):
    """Every Content Generator image, newest first: the normal results and every character's dataset."""
    from . import ghostai_results as RS
    items = []
    for it in RS.list_results("ghostai_content", limit=limit):
        st = _read_json(_stash(it["filename"]), {}) if re.fullmatch(r"[\w\- .]{1,120}\.png", it["filename"]) else {}
        items.append(dict(it, in_dataset=False, dataset=st.get("name", ""), caption=st.get("caption", "")))
    # images taken out of a dataset keep their dataset name ("Holly_1bb3334a_001.png"): listed by their kept caption
    seen = {it["filename"] for it in items}
    out = folder_paths.get_output_directory()
    sd = os.path.join(out, STASH)
    for j in (os.listdir(sd) if os.path.isdir(sd) else []):
        f = j[:-5] + ".png"
        p = os.path.join(out, f)
        if j.endswith(".json") and f not in seen and os.path.isfile(p):
            st = _read_json(os.path.join(sd, j), {})
            items.append({"filename": f, "subfolder": "", "type": "output", "mtime": os.path.getmtime(p), "upscaled": False,
                          "in_dataset": False, "dataset": st.get("name", ""), "caption": st.get("caption", "")})
    for name in _dataset_folders():
        d = os.path.join(datasets_dir(), name)
        for f in os.listdir(d):
            if not f.endswith(".png"):
                continue
            p = os.path.join(d, f)
            cap = ""
            try:
                with open(p[:-4] + ".txt") as fh:
                    cap = fh.read().strip()
            except OSError:
                pass
            items.append({"filename": f, "subfolder": os.path.join("datasets", name), "type": "output",
                          "mtime": os.path.getmtime(p), "upscaled": False, "in_dataset": True, "dataset": name, "caption": cap})
    items.sort(key=lambda x: x["mtime"], reverse=True)
    counts = {}
    for it in items:
        if it["in_dataset"]:
            counts[it["dataset"]] = counts.get(it["dataset"], 0) + 1
    triggers = {n: read_meta(n)["trigger"] for n in counts}
    return {"items": items[:limit], "datasets": counts, "triggers": triggers}


def _where(filename, subfolder):
    """(dataset name or None, full path) of a Content image named by the gallery; only those two kinds of place."""
    filename = _plain_file(filename)
    sub = (subfolder or "").replace("\\", "/").strip("/")
    if not sub:
        return None, os.path.join(folder_paths.get_output_directory(), filename)
    m = re.fullmatch(r"datasets/([\w\- ]{1,60})", sub)
    if not m or m.group(1) not in _dataset_folders():
        raise ValueError("not a Content image")
    return m.group(1), os.path.join(datasets_dir(), m.group(1), filename)


TRASH = ".ghostai_trash"


def _to_trash(path):
    """Never deleted for good from the panel: moved to output/.ghostai_trash/<date>/ (empty it by hand)."""
    d = os.path.join(folder_paths.get_output_directory(), TRASH, time.strftime("%Y-%m-%d"))
    os.makedirs(d, exist_ok=True)
    dst = os.path.join(d, os.path.basename(path))
    n = 1
    while os.path.exists(dst):
        n += 1
        stem, ext = os.path.splitext(os.path.basename(path))
        dst = os.path.join(d, f"{stem} {n}{ext}")
    os.replace(path, dst)


def delete_content(files):
    """The images the user deleted in the gallery (each with its caption) go to output/.ghostai_trash/."""
    done, failed = [], []
    for it in (files or [])[:200]:
        try:
            name, p = _where(it.get("filename"), it.get("subfolder"))
            if not os.path.isfile(p):
                raise ValueError("gone")
            if name is None:
                from . import ghostai_results as RS
                if not os.path.isfile(_stash(it["filename"])) and not RS._pattern("ghostai_content").match(it["filename"]):
                    raise ValueError("not a Content image")
                _to_trash(p)
                if os.path.isfile(_stash(it["filename"])):
                    _to_trash(_stash(it["filename"]))
            else:
                _to_trash(p)
                if os.path.isfile(p[:-4] + ".txt"):
                    _to_trash(p[:-4] + ".txt")
                meta = read_meta(name)
                if meta["items"].pop(it["filename"], None) is not None:
                    write_meta(name, meta)
            done.append(it["filename"])
        except Exception:
            failed.append(it.get("filename"))
    return {"deleted": done, "failed": failed}


def caption_content(filename, subfolder, text):
    """Saves an edited caption: the dataset .txt, or the kept-aside caption of a normal result."""
    text = re.sub(r"\s+", " ", str(text or "")).strip()[:4000]
    name, p = _where(filename, subfolder)
    if name is None:
        st = _read_json(_stash(filename), {})
        if not st:
            raise ValueError("this image has no caption")
        st["caption"] = text
        _write_json(_stash(filename), st)
    else:
        if not os.path.isfile(p):
            raise ValueError("this image is gone")
        with open(p[:-4] + ".txt", "w") as f:
            f.write(text)
    return {"filename": filename, "caption": text}


def toggle_content(filename, subfolder, on):
    name, _ = _where(filename, subfolder)
    if on:
        return add_to_dataset(filename) if name is None else {"filename": filename, "in_dataset": True}
    return remove_from_dataset(name, filename) if name is not None else {"filename": filename, "in_dataset": False}


# ---- export: the kept takes + captions, and (optional) the Character Sheet's studio shots with their own captions
BACKDROP = "plain light grey studio backdrop, soft even studio light"
SHEET_CAPTIONS = {
    "face_front": "studio headshot facing the camera, neutral expression",
    "face_3q_left": "studio headshot, the head turned three-quarters to the left, neutral expression",
    "face_3q_right": "studio headshot, the head turned three-quarters to the right, neutral expression",
    "face_profile_left": "studio headshot in profile, facing left, neutral expression",
    "face_profile_right": "studio headshot in profile, facing right, neutral expression",
    "head_back": "studio shot of the back of the head",
    "face_3q_back": "studio shot from behind and to the side, the head turned away toward the left",
    "face_3q_back_right": "studio shot from behind and to the side, the head turned away toward the right",
    "body_front": "full-body studio shot facing the camera, standing straight, arms relaxed, wearing plain black underwear",   # the Body Builder's default outfit
}
EXPR_CAPTIONS = {"expr_soft_smile": "a soft closed-mouth smile", "expr_big_smile": "a big smile showing the teeth",
                 "expr_laugh": "laughing", "expr_smirk": "a one-sided smirk", "expr_pout": "a playful pout",
                 "expr_sultry": "a sultry look", "expr_surprised": "a surprised look", "expr_tongue": "sticking the tongue out"}


def sheet_images(name):
    """[(path, key, caption without the trigger)] of the character's studio shots that suit a training set: the face
    angles, back of head, body front and the kept expressions. Neck-down body angles (no head) are left out."""
    d = os.path.join(folder_paths.get_output_directory(), "characters", safe_name(name))
    if not os.path.isdir(d):
        return []
    meta = _read_json(os.path.join(d, "character.json"), {})
    kept = meta.get("kept")
    # captions written on the Character Sheet (View sheet -> Generate captions, 2026-12-16) replace the stock ones;
    # their trigger word is taken off here (build_zip puts the dataset's own in front)
    sheet_trig = clean_trigger(meta.get("caption_trigger"))

    def own(key):
        try:
            text = open(os.path.join(d, f"{key}.txt"), encoding="utf-8").read().strip()
        except OSError:
            return None
        if sheet_trig and text.lower().startswith(sheet_trig.lower() + ","):
            text = text[len(sheet_trig) + 1:].strip()
        return text or None

    out = []
    for key, text in list(SHEET_CAPTIONS.items()) + [(k, f"studio close-up, {v}") for k, v in EXPR_CAPTIONS.items()]:
        p = os.path.join(d, f"{key}.png")
        if not os.path.isfile(p):
            continue
        if key.startswith("expr_") and isinstance(kept, list) and key not in kept:
            continue
        try:
            with Image.open(p) as im:
                if im.info.get("ghostai_framing") == "neck_down":
                    continue
        except OSError:
            continue
        out.append((p, key, own(key) or f"{text}, {BACKDROP}"))
    return out


def build_zip(name, with_sheet=True):
    """Writes '<Name>_dataset.zip' to the machine's temp disk and returns its path: one folder with every kept take
    and its caption (the layout ai-toolkit, OneTrainer and musubi read; for kohya, rename the folder to
    '<repeats>_<trigger>')."""
    data = list_dataset(name)
    d = ds_dir(name, make=False)
    folder = file_part(safe_name(name))
    out_dir = os.path.join(tempfile.gettempdir(), "ghostai_datasets")
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, f"{folder}_dataset.zip")
    tmp = f"{path}.{os.getpid()}.part"
    n = 0
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_STORED) as z:   # PNGs are compressed already
        for it in data["items"]:
            if it["rejected"]:
                continue
            z.write(os.path.join(d, it["filename"]), f"{folder}/{it['filename']}")
            z.writestr(f"{folder}/{it['filename'][:-4]}.txt", it["caption"] or caption(data["trigger"], {}))
            n += 1
        if with_sheet:
            for p, key, text in sheet_images(name):
                z.write(p, f"{folder}/{folder}_sheet_{key}.png")
                z.writestr(f"{folder}/{folder}_sheet_{key}.txt", f"{data['trigger']}, {text}")
                n += 1
    if not n:
        os.remove(tmp)
        raise ValueError("nothing to export yet: make some takes first")
    os.replace(tmp, path)
    return path


# ---- routes
try:
    import asyncio

    from aiohttp import web
    from server import PromptServer

    R = PromptServer.instance.routes

    def _json_route(fn, *keys):
        async def handler(request):
            try:
                data = await request.json()
                return web.json_response(fn(*(data.get(k) for k in keys)))
            except Exception as e:
                return web.Response(status=400, text=str(e))
        return handler

    @R.get("/ghostai/dataset_presets")
    async def _gx_ds_presets(request):
        return web.json_response(list_presets())

    @R.get("/ghostai/dataset")
    async def _gx_ds_list(request):
        try:
            return web.json_response(list_dataset(request.query.get("name", "")))
        except Exception as e:
            return web.Response(status=400, text=str(e))

    R.post("/ghostai/dataset_preset_save")(_json_route(save_preset, "preset"))
    R.post("/ghostai/dataset_preset_delete")(_json_route(delete_preset, "id"))
    R.post("/ghostai/dataset_trigger")(_json_route(set_trigger, "name", "trigger"))
    R.post("/ghostai/dataset_reject")(_json_route(set_rejected, "name", "filename", "rejected"))
    R.post("/ghostai/dataset_caption")(_json_route(set_caption, "name", "filename", "caption"))

    @R.get("/ghostai/content_images")
    async def _gx_content_images(request):
        try:
            return web.json_response(await asyncio.get_running_loop().run_in_executor(None, list_content))
        except Exception as e:
            return web.Response(status=400, text=str(e))

    R.post("/ghostai/content_dataset")(_json_route(toggle_content, "filename", "subfolder", "in_dataset"))
    R.post("/ghostai/content_caption")(_json_route(caption_content, "filename", "subfolder", "caption"))
    R.post("/ghostai/content_delete")(_json_route(delete_content, "files"))

    @R.get("/ghostai/dataset_zip")
    async def _gx_ds_zip(request):
        q = request.query
        try:
            # zipping a few hundred MB of PNGs takes a moment: off the event loop
            p = await asyncio.get_running_loop().run_in_executor(None, build_zip, q.get("name", ""), q.get("sheet", "1") != "0")
        except Exception as e:
            return web.Response(status=400, text=str(e))
        return web.FileResponse(p, headers={"Content-Disposition": f'attachment; filename="{os.path.basename(p)}"',
                                            "Cache-Control": "no-store"})
except Exception as e:  # no server (tests)
    print(f"[GhostAI] dataset routes not registered: {e}")


NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}
