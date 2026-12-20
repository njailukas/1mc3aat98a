"""GhostAI Free: loading pictures from the input and output folders."""


import numpy as np
import torch
from PIL import Image, ImageOps

import folder_paths
import node_helpers


def _load(name):
    img = node_helpers.pillow(Image.open, folder_paths.get_annotated_filepath(name))
    img = node_helpers.pillow(ImageOps.exif_transpose, img).convert("RGB")
    return torch.from_numpy(np.array(img).astype(np.float32) / 255.0)[None,]
