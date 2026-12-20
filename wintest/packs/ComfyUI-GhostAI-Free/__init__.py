"""GhostAI Free: Prompt to Image with your own character, rendered with MiniMax H3."""
from .ghostai_free_prompt import NODE_CLASS_MAPPINGS as _p, NODE_DISPLAY_NAME_MAPPINGS as _pn
from .ghostai_free_characters import NODE_CLASS_MAPPINGS as _c, NODE_DISPLAY_NAME_MAPPINGS as _cn
from .ghostai_free_gallery import NODE_CLASS_MAPPINGS as _g, NODE_DISPLAY_NAME_MAPPINGS as _gn
from .ghostai_free_workflow import NODE_CLASS_MAPPINGS as _w, NODE_DISPLAY_NAME_MAPPINGS as _wn
from . import ghostai_free_results  # noqa: F401  (the gallery's Earlier list: routes only)

NODE_CLASS_MAPPINGS = {**_p, **_c, **_g, **_w}
NODE_DISPLAY_NAME_MAPPINGS = {**_pn, **_cn, **_gn, **_wn}
WEB_DIRECTORY = "./web"
__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
