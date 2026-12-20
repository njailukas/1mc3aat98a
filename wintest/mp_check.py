"""Direct MediaPipe check (no ComfyUI): face landmarks and pose masks on the ultralytics sample photos, errors shown."""
import os, sys, traceback
import numpy as np
from PIL import Image
import mediapipe as mp, ultralytics
from mediapipe.tasks.python import BaseOptions, vision
pack = sys.argv[1]
print("python", sys.version.split()[0], "mediapipe", mp.__version__, "numpy", np.__version__)
assets = os.path.join(os.path.dirname(ultralytics.__file__), "assets")
face = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
    base_options=BaseOptions(model_asset_path=os.path.join(pack, "models", "face_landmarker.task")), num_faces=1))
pose = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(
    base_options=BaseOptions(model_asset_path=os.path.join(pack, "models", "pose_landmarker_heavy.task")),
    num_poses=3, output_segmentation_masks=True))
for name in ("zidane.jpg", "bus.jpg"):
    pil = Image.open(os.path.join(assets, name)).convert("RGB")
    for label, im in (("full", pil), ("left half", pil.crop((0, 0, pil.width // 2, pil.height))),
                      ("right half", pil.crop((pil.width // 2, 0, pil.width, pil.height)))):
        arr = np.ascontiguousarray(np.asarray(im))
        try:
            f = face.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=arr))
            p = pose.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=arr))
            print(f"{name:10} {label:10} {im.size}: faces={len(f.face_landmarks)} poses={len(p.pose_landmarks)} masks={len(p.segmentation_masks or [])}")
        except Exception:
            print(f"{name} {label}: ERROR"); traceback.print_exc()
