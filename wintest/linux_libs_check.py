"""Linux check of the pack's own MediaPipe loader (ghostai_hairlock.landmarks): on a machine without libEGL the bundled
lib/*.so files must still be loaded, or MediaPipe fails (OSError: libEGL.so.1)."""
import importlib, os, sys, types
import numpy as np
from PIL import Image
import ultralytics
pack = os.path.abspath(sys.argv[1])
m = types.ModuleType("gxpack"); m.__path__ = [pack]; sys.modules["gxpack"] = m
H = importlib.import_module("gxpack.ghostai_hairlock")
im = Image.open(os.path.join(os.path.dirname(ultralytics.__file__), "assets", "zidane.jpg")).convert("RGB")
im = im.crop((im.width // 2, 0, im.width, im.height))
pts = H.landmarks(np.asarray(im))
print("platform", sys.platform, "| landmarks:", None if pts is None else len(pts))
sys.exit(0 if pts is not None and len(pts) > 400 else 1)
