"""GhostAI Windows test node: GET /gxtest/run?pack=<custom_nodes folder>&step=<name> runs one smoke step inside the
running ComfyUI (the real environment) and returns its output. A native crash takes ComfyUI down, which the runner sees."""
import contextlib
import importlib
import io
import os
import shutil
import sys
import tempfile
import time
import traceback

import folder_paths

PACK = None


def mod(sub):
    """The submodule of the pack ComfyUI already loaded (found by folder, whatever name ComfyUI gave the package)."""
    folder = os.path.normcase(os.path.join(folder_paths.base_path, "custom_nodes", PACK))
    for name, m in list(sys.modules.items()):
        if os.path.normcase(os.path.dirname(getattr(m, "__file__", "") or "")) == folder and name.count(".") == 0:
            return importlib.import_module(f"{name}.{sub}")
    raise RuntimeError(f"ComfyUI did not load {PACK}")


def check(cond, what):
    print(("  ok   " if cond else "  FAIL ") + what, flush=True)
    if not cond:
        raise AssertionError(what)


def image(name="face"):
    """face: the right half of zidane.jpg (a close face); body: bus.jpg (a full person). From the ultralytics package."""
    from PIL import Image
    import ultralytics
    a = os.path.join(os.path.dirname(ultralytics.__file__), "assets")
    if name == "body":
        return Image.open(os.path.join(a, "bus.jpg")).convert("RGB")
    im = Image.open(os.path.join(a, "zidane.jpg")).convert("RGB")
    return im.crop((im.width // 2, 0, im.width, im.height))


def check(cond, what):
    print(("  ok   " if cond else "  FAIL ") + what, flush=True)
    if not cond:
        raise SystemExit(3)


def face_steps(m):
    """The face/pose helpers shared by the content, free prompt and free swap modules."""
    pil = image()
    det = m._landmarker()
    check(det is not None, "MediaPipe face landmarker loads")
    boxes = m._faces(pil)
    check(len(boxes) > 0, f"YOLO finds faces ({len(boxes)})")
    r = m.head_turn(pil, boxes[0])
    check(r is not None, f"head turn measured ({r})")
    img, found, _ = m.hide_person(pil, "head")
    check(found and img.size == pil.size, "hide_person greys the head")


def pose_steps(m):
    pil = image("body")
    seg = m._segmenter()
    check(seg is not None, "MediaPipe pose segmenter loads")
    main, others = m.person_masks(pil)
    check(main is not None, f"person masks found ({1 + len(others)} people)")
    g, ok = m.pose_guide(pil)
    check(ok and g.size == pil.size, "pose guide built")
    hb = m.hide_body(pil)
    check(hb.size == pil.size, "hide_body ran")


def step_import_all():
    folder = os.path.join(folder_paths.base_path, "custom_nodes", PACK)
    names = [f[:-3] for f in os.listdir(folder) if f.endswith(".py") and f != "__init__.py"]
    for n in sorted(names):
        mod(n)
        print("  ok   import", n, flush=True)


def step_content_faces():
    face_steps(mod("ghostai_content"))


def step_content_pose():
    pose_steps(mod("ghostai_content"))


def step_face_builder_eyes():
    """The Face Builder's eye colour reading (MediaPipe + skimage) via ghostai_nodes."""
    m = mod("ghostai_nodes")
    t = mod("ghostai_content")._from_pil(image())
    r = m.eye_reading(t)
    print(f"  ok   eye colour ran ({r})", flush=True)


def step_hairlock():
    import numpy as np
    m = mod("ghostai_hairlock")
    pil = image()
    x1, y1, x2, y2 = mod("ghostai_content")._faces(pil)[0]
    w, h = x2 - x1, y2 - y1
    rgb = np.asarray(pil.crop((int(max(0, x1 - w)), int(max(0, y1 - h)), int(min(pil.width, x2 + w)), int(min(pil.height, y2 + h)))))
    pts = m.landmarks(rgb)
    check(pts is not None and len(pts) > 400, "hair lock landmarks")
    out, info = m.hair_lock(rgb, rgb)
    check(out.shape == rgb.shape, f"hair_lock ran (locked={info.get('locked')})")


def step_sheet_files():
    """Character folder, versions/ hard link, case-only rename, delete: the Windows-sensitive file operations."""
    S = mod("ghostai_sheet")
    root = S.characters_dir()
    d = os.path.join(root, "Testghost")
    os.makedirs(d, exist_ok=True)
    image().save(os.path.join(d, "face_front.png"))
    fn = S.link_render(d, "face_front", 123)
    check(fn is not None, f"versions/ link made ({fn})")
    S.rename_character("Testghost", "TESTGHOST")
    check(os.path.isdir(os.path.join(root, "TESTGHOST")), "case-only rename")
    S.rename_character("TESTGHOST", "Testghost Two")
    check(os.path.isdir(os.path.join(root, "Testghost Two")), "rename")
    S.delete_character("Testghost Two")
    check(not os.path.isdir(os.path.join(root, "Testghost Two")), "delete moves it away")


def step_free_swap_faces():
    face_steps(mod("ghostai_free_swap"))


def step_free_swap_pose():
    pose_steps(mod("ghostai_free_swap"))


def step_free_swap_files():
    C = mod("ghostai_free_characters")
    root = C.characters_dir()
    d = os.path.join(root, "Testghost")
    os.makedirs(d, exist_ok=True)
    image().save(os.path.join(d, "face_front.png"))
    C.rename_character("Testghost", "TESTGHOST")
    check(os.path.isdir(os.path.join(root, "TESTGHOST")), "case-only rename")
    C.delete_character("TESTGHOST")
    check(not os.path.isdir(os.path.join(root, "TESTGHOST")), "delete moves it away")


def step_pe_read():
    """The 27B prompt enhancer reading a photo, exactly as the Content Generator does (needs a GPU and the model)."""
    import torch
    C = mod("ghostai_content")
    pe = os.environ.get("GX_PE", "qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors")
    scene = C._from_pil(image("body"))
    t = time.time()
    clip = C._enhancer(pe)
    print(f"  ok   enhancer loaded in {time.time() - t:.0f}s", flush=True)
    t = time.time()
    read = C._read_photo_cached(pe, scene)
    print(f"  read in {time.time() - t:.0f}s, VRAM peak {torch.cuda.max_memory_allocated() / 2**30:.1f} GB", flush=True)
    check(bool(read), "the enhancer returned a reading")
    print("  keys:", sorted(read)[:30], flush=True)
    print("  expression_type:", read.get("expression_type"), "| framing:", read.get("framing"), flush=True)


def step_pe_read_full():
    """pe_read plus the whole reading, to judge whether the text is sensible (not garbage)."""
    import json
    step_pe_read()
    C = mod("ghostai_content")
    pe = os.environ.get("GX_PE", "qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors")
    print(json.dumps(C._read_photo_cached(pe, C._from_pil(image("body"))), indent=1)[:6000], flush=True)


def step_free_prompt_faces():
    face_steps(mod("ghostai_free_prompt"))



def run(pack, step):
    global PACK
    PACK = pack
    out = tempfile.mkdtemp(prefix="gx_out_")
    old = folder_paths.get_output_directory()
    folder_paths.set_output_directory(out)
    buf = io.StringIO()
    ok = True
    t = time.time()
    with contextlib.redirect_stdout(buf):
        try:
            globals()["step_" + step]()
        except BaseException:
            ok = False
            traceback.print_exc(file=buf)
    folder_paths.set_output_directory(old)
    shutil.rmtree(out, ignore_errors=True)
    return ok, buf.getvalue() + f"  ({time.time() - t:.1f}s)"


try:
    from aiohttp import web
    from server import PromptServer

    @PromptServer.instance.routes.get("/gxtest/run")
    async def _run(req):
        ok, text = run(req.query["pack"], req.query["step"])
        return web.json_response({"ok": ok, "out": text})
except Exception as e:
    print("[gx_wintest] routes not registered:", e)

NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}
