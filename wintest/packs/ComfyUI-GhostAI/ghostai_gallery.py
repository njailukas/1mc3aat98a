"""GhostAI Gallery: saves the takes and shows them in the Ghost UI panel (download / regenerate).

Remove metadata (on in the Content Generator): the takes are saved as plain PNGs with no metadata at all: no prompt,
no workflow, nothing that says how they were made, so they are ready to post."""

import json
import os

import numpy as np
from PIL import Image
from PIL.PngImagePlugin import PngInfo

import folder_paths
import nodes

from . import ghostai_dataset as D


class GhostAIGallery:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "images": ("IMAGE",),
                "filename_prefix": ("STRING", {"default": "ghostai_headshot"}),
            },
            "optional": {"file_name": ("STRING", {"forceInput": True, "tooltip": "e.g. 'Anna Front': saved as 'Anna Front.png', 'Anna Front 2.png' ..."}),
                         "remove_metadata": ("BOOLEAN", {"default": False, "tooltip": "Save the takes with no metadata: no "
                                             "prompt, no workflow, nothing about how they were made (ready to post)."})},
            "hidden": {"prompt": "PROMPT", "extra_pnginfo": "EXTRA_PNGINFO", "unique_id": "UNIQUE_ID"},
        }

    RETURN_TYPES = ()
    FUNCTION = "run"
    OUTPUT_NODE = True
    CATEGORY = "GhostAI"
    DESCRIPTION = "Saves every take to the output folder and shows them with download and regenerate buttons."

    def run(self, images, filename_prefix="ghostai_headshot", file_name=None, remove_metadata=None, prompt=None,
            extra_pnginfo=None, unique_id=None):
        if remove_metadata is None:  # not set (API, older workflow): content is always saved clean
            remove_metadata = filename_prefix.startswith("ghostai_content")
        # a Dataset job of the Content Generator: the takes go into output/datasets/<character>/ with their captions,
        # always without metadata (ghostai_dataset.py)
        # every take has a caption (the Content node writes them): "auto" on, the takes go straight into the dataset;
        # off, they are normal results and their captions are kept aside for "+ Dataset" in the panel (2026-12-14)
        job = D.dataset_job(prompt, unique_id) if os.path.basename(filename_prefix).startswith("ghostai_content") else None
        caps = D.CAPTIONS.pop(job[2], None) if job else None
        if job and job[1].get("auto", True):
            name, ds, src = job
            saved = D.save_takes(images, name, ds, caps)
            h, w = images.shape[1], images.shape[2]
            return {"ui": {"gx_images": saved, "gx_size": [f"{w}x{h}"], "gx_clean": [True], "images": saved,
                           "gx_dataset": [D.safe_name(name)]}}
        # Content results are named after the character alone: "Mia_00001_.png" ("just
        # charactername_number", no "ghostai"); without a character they stay "ghostai_content_00001_.png"
        who = character_name(prompt, unique_id) if os.path.basename(filename_prefix).startswith("ghostai_content") else ""
        if who:
            d = os.path.dirname(filename_prefix)
            filename_prefix = os.path.join(d, who) if d else who
        if (file_name or "").strip():
            saved = save_named(images, file_name.strip(), *((None, None) if remove_metadata else (prompt, extra_pnginfo)))
        elif remove_metadata:
            saved = save_clean(images, filename_prefix)
            if job:
                D.stash_captions(saved, job[0], caps)
        else:
            saved = nodes.SaveImage().save_images(images, filename_prefix, prompt, extra_pnginfo)["ui"]["images"]
        h, w = images.shape[1], images.shape[2]
        # gx_images: the GhostAI panel draws its own gallery. "images": the same files, so every take also shows up in
        # ComfyUI's Assets panel (the panel hides ComfyUI's default preview on this node)
        return {"ui": {"gx_images": saved, "gx_size": [f"{w}x{h}"], "gx_clean": [bool(remove_metadata)], "images": saved}}


def character_name(prompt, unique_id):
    """The name of the character picked in the GhostAI Content node that feeds this gallery ("" if none), made safe for
    a file name: letters, digits and '-' only (spaces and the rest become '-')."""
    try:
        node = (prompt or {}).get(str(unique_id)) or {}
        src = (prompt or {}).get(str(node["inputs"]["images"][0])) or {}
        if src.get("class_type") != "GhostAIContent":
            return ""
        name = str(json.loads(src["inputs"].get("character") or "{}").get("name") or "")
    except Exception:
        return ""
    import re
    return re.sub(r"-{2,}", "-", re.sub(r"[^A-Za-z0-9\-]", "-", name.strip())).strip("-")[:40]


def save_clean(images, prefix):
    """Like ComfyUI's Save Image (same '<prefix>_00001_.png' names), but the PNG holds only the pixels."""
    out = folder_paths.get_output_directory()
    full, name, counter, sub, _ = folder_paths.get_save_image_path(prefix, out, images.shape[2], images.shape[1])
    saved = []
    for img in images:
        pil = Image.fromarray(np.clip(img.cpu().numpy() * 255.0, 0, 255).astype(np.uint8))
        fn = f"{name}_{counter:05}_.png"
        pil.save(os.path.join(full, fn), compress_level=4)
        saved.append({"filename": fn, "subfolder": sub, "type": "output"})
        counter += 1
    return saved


def save_named(images, base, prompt=None, extra_pnginfo=None):
    """Readable names in the output folder: '<base>.png', then '<base> 2.png', '<base> 3.png' ... (never overwrites)."""
    from comfy.cli_args import args
    out = folder_paths.get_output_directory()
    saved = []
    for img in images:
        pil = Image.fromarray(np.clip(img.cpu().numpy() * 255.0, 0, 255).astype(np.uint8))
        meta = None
        if not args.disable_metadata:
            meta = PngInfo()
            if prompt is not None:
                meta.add_text("prompt", json.dumps(prompt))
            for k, v in (extra_pnginfo or {}).items():
                meta.add_text(k, json.dumps(v))
        n, fn = 1, f"{base}.png"
        while os.path.exists(os.path.join(out, fn)):
            n += 1
            fn = f"{base} {n}.png"
        pil.save(os.path.join(out, fn), pnginfo=meta, compress_level=4)
        saved.append({"filename": fn, "subfolder": "", "type": "output"})
    return saved


NODE_CLASS_MAPPINGS = {"GhostAIGallery": GhostAIGallery}
NODE_DISPLAY_NAME_MAPPINGS = {"GhostAIGallery": "GhostAI Gallery"}
