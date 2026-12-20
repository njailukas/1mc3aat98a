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
        if src.get("class_type") != "GhostAIFreePrompt":   # through the sampler and VAE Decode: the Prompt node
            src = next((n for n in (prompt or {}).values() if n.get("class_type") == "GhostAIFreePrompt"), {})
        if src.get("class_type") != "GhostAIFreePrompt":
            return ""
        ch = src["inputs"].get("character")
        if isinstance(ch, list):   # linked: the value of the GhostAI Character node
            ch = ((prompt or {}).get(str(ch[0])) or {}).get("inputs", {}).get("character")
        name = str(json.loads(ch or "{}").get("name") or "")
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


NODE_CLASS_MAPPINGS = {"GhostAIFreeGallery": GhostAIGallery}
NODE_DISPLAY_NAME_MAPPINGS = {"GhostAIFreeGallery": "GhostAI Gallery (Free)"}
