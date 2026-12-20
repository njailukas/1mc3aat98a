"""The server side of the Content Generator gallery's "Earlier" list: listing earlier results, small thumbnails, and
deleting one result or all of them (only files named like the gallery's results, in the output folder itself)."""

import asyncio
import os
import re
import tempfile

from PIL import Image

import folder_paths

# ---- the gallery's "Earlier" list: every result of one prefix in the output folder, newest first
def _character_names():
    """Saved characters' names as the gallery writes them into file names (see ghostai_gallery.character_name)."""
    d = os.path.join(folder_paths.get_output_directory(), "characters")
    try:
        names = [n for n in os.listdir(d) if os.path.isdir(os.path.join(d, n)) and not n.startswith(".")]
    except OSError:
        return []
    out = {re.sub(r"-{2,}", "-", re.sub(r"[^A-Za-z0-9\-]", "-", n.strip())).strip("-")[:40] for n in names}
    return sorted((n for n in out if n), key=len, reverse=True)


def _pattern(prefix):
    if not re.fullmatch(r"[A-Za-z0-9_\-]{3,60}", prefix or ""):
        raise ValueError("bad prefix")
    # "<prefix>_00001_.png", an older "Mia_ghostai_content_00001_.png", and for content the newer
    # "Mia_00001_.png": only names of saved characters, so other workflows' files ("ComfyUI_00001_.png") never show
    alts = [rf"(?:[A-Za-z0-9\-]{{1,40}}_)?{re.escape(prefix)}"]
    if prefix.startswith("ghostai_content"):
        alts += [re.escape(n) for n in _character_names()]
    return re.compile(rf"^(?:{'|'.join(alts)})_(up_)?\d{{5}}_\.png$")


def list_results(prefix, limit=200):
    pat, out = _pattern(prefix), folder_paths.get_output_directory()
    items = []
    for f in os.listdir(out):
        if pat.match(f):
            p = os.path.join(out, f)
            items.append({"filename": f, "subfolder": "", "type": "output", "mtime": os.path.getmtime(p),
                          "upscaled": "_up_" in f})
    items.sort(key=lambda x: x["mtime"], reverse=True)
    return items[:limit]


def delete_result(prefix, filename):
    """Deletes one result the user picked in the gallery (only a file named like this gallery's results, in the output
    folder itself)."""
    if os.path.basename(filename) != filename or not _pattern(prefix).match(filename):
        raise ValueError("not a result of this gallery")
    p = os.path.join(folder_paths.get_output_directory(), filename)
    if not os.path.isfile(p):
        raise ValueError("already gone")
    os.remove(p)
    return {"deleted": filename}


THUMB_TYPES = ("output", "input", "temp")


def thumb_path(filename, w=320, subfolder="", type="output"):
    """A small JPEG of an image for the panels (the gallery grid, the Character Sheet tiles), cached on the machine's
    temp disk. Only files inside ComfyUI's output / input / temp folders; the cache name carries the file's time and size,
    so a replaced image gets a new thumbnail."""
    if type not in THUMB_TYPES or os.path.basename(filename) != filename or not filename.lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
        raise ValueError("bad name")
    base = os.path.abspath(folder_paths.get_directory_by_type(type))
    src = os.path.abspath(os.path.join(base, subfolder or "", filename))
    if os.path.commonpath([base, src]) != base:
        raise ValueError("bad path")
    if not os.path.isfile(src):
        raise FileNotFoundError(filename)
    w = max(64, min(2400, int(w)))
    # on the machine's own temp disk: fast, and kept when ComfyUI restarts (ComfyUI empties its temp folder on start)
    d = os.path.join(tempfile.gettempdir(), "ghostai_thumbs")
    os.makedirs(d, exist_ok=True)
    st = os.stat(src)
    tag = re.sub(r"[^A-Za-z0-9_-]", "_", f"{type}_{subfolder}_{filename.rsplit('.', 1)[0]}")[-120:]
    p = os.path.join(d, f"{tag}_{int(st.st_mtime)}_{st.st_size}_{w}.jpg")
    if not os.path.exists(p):
        im = Image.open(src)
        im.draft("RGB", (w, w * 2))  # JPEG sources decode smaller straight away
        im = im.convert("RGB")
        im.thumbnail((w, w * 2), Image.LANCZOS, reducing_gap=3.0)
        tmp = f"{p}.{os.getpid()}.part"
        im.save(tmp, "JPEG", quality=88)
        os.replace(tmp, p)
    return p


try:
    from aiohttp import web
    from server import PromptServer

    @PromptServer.instance.routes.get("/ghostai_free/results")
    async def _gx_results(request):
        try:
            return web.json_response(list_results(request.query.get("prefix", "")))
        except Exception as e:
            return web.Response(status=400, text=str(e))

    @PromptServer.instance.routes.get("/ghostai_free/thumb")
    async def _gx_thumb(request):
        try:
            q = request.query
            # decoding a big PNG takes a moment: off the event loop, so the server stays responsive
            p = await asyncio.get_running_loop().run_in_executor(
                None, thumb_path, q.get("filename", ""), q.get("w", 320), q.get("subfolder", ""), q.get("type", "output"))
            # i=1: the caller's URL changes whenever the file does, so the browser may keep it for good; otherwise it
            # asks again each time and gets a quick "not modified" while the image is unchanged
            cc = "max-age=31536000, immutable" if q.get("i") == "1" else "no-cache"
            return web.FileResponse(p, headers={"Cache-Control": cc})
        except Exception as e:
            return web.Response(status=404, text=str(e))

    @PromptServer.instance.routes.post("/ghostai_free/results_delete")
    async def _gx_results_delete(request):
        data = await request.json()
        try:
            names = data.get("filenames")
            if isinstance(names, list):   # "Delete all": the files the panel lists, each checked like a single delete
                done, failed = [], []
                for f in names[:2000]:
                    try:
                        delete_result(data.get("prefix", ""), str(f)); done.append(f)
                    except Exception:
                        failed.append(f)
                return web.json_response({"deleted": done, "failed": failed})
            return web.json_response(delete_result(data.get("prefix", ""), data.get("filename", "")))
        except Exception as e:
            return web.Response(status=400, text=str(e))
except Exception as e:  # no server (tests)
    print(f"[GhostAI] results routes not registered: {e}")


NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}
