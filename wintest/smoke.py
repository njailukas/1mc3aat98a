"""Windows smoke test for the GhostAI node packs: runs the parts of the packs that touch the OS (bundled libs, MediaPipe,
YOLO, OpenCV, file links/renames) on the ComfyUI Windows portable Python, CPU only, one step per process so a native
crash names the step that caused it.

usage: python smoke.py <ComfyUI dir> <custom_nodes pack folder> <step>
"""
import importlib
import os
import shutil
import sys
import tempfile
import time
import traceback
import types

COMFY, PACK, STEP = sys.argv[1], sys.argv[2], sys.argv[3]
sys.path.insert(0, COMFY)
os.chdir(COMFY)
sys.argv = [sys.argv[0], "--cpu"]  # ComfyUI parses its own args on import

import folder_paths  # noqa: E402

OUT = tempfile.mkdtemp(prefix="gx_out_")
folder_paths.set_output_directory(OUT)


def pkg(folder):
    """Imports the pack as a package without running its __init__ (no server needed)."""
    name = "gx_" + os.path.basename(folder).replace("-", "_")
    m = types.ModuleType(name)
    m.__path__ = [folder]
    sys.modules[name] = m
    return lambda sub: importlib.import_module(f"{name}.{sub}")


mod = pkg(PACK)


def image():
    from PIL import Image
    import ultralytics
    p = os.path.join(os.path.dirname(ultralytics.__file__), "assets", "zidane.jpg")
    return Image.open(p).convert("RGB")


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
    pil = image()
    seg = m._segmenter()
    check(seg is not None, "MediaPipe pose segmenter loads")
    main, others = m.person_masks(pil)
    check(main is not None, f"person masks found ({1 + len(others)} people)")
    g, ok = m.pose_guide(pil)
    check(ok and g.size == pil.size, "pose guide built")
    hb = m.hide_body(pil)
    check(hb.size == pil.size, "hide_body ran")


def step_import_all():
    names = [f[:-3] for f in os.listdir(PACK) if f.endswith(".py") and f != "__init__.py"]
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
    rgb = np.asarray(image())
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


def step_free_prompt_faces():
    face_steps(mod("ghostai_free_prompt"))


if __name__ == "__main__":
    t = time.time()
    try:
        globals()["step_" + STEP]()
    except SystemExit:
        raise
    except BaseException:
        traceback.print_exc()
        raise SystemExit(2)
    finally:
        shutil.rmtree(OUT, ignore_errors=True)
    print(f"  done in {time.time() - t:.1f}s", flush=True)
