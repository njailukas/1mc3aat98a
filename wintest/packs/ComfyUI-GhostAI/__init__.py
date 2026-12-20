from .ghostai_nodes import NODE_CLASS_MAPPINGS as _builder, NODE_DISPLAY_NAME_MAPPINGS as _builder_names
from .ghostai_gallery import NODE_CLASS_MAPPINGS as _gallery, NODE_DISPLAY_NAME_MAPPINGS as _gallery_names
from .ghostai_body import NODE_CLASS_MAPPINGS as _body, NODE_DISPLAY_NAME_MAPPINGS as _body_names
from .ghostai_workflow import NODE_CLASS_MAPPINGS as _wf, NODE_DISPLAY_NAME_MAPPINGS as _wf_names
from .ghostai_sheet import NODE_CLASS_MAPPINGS as _sheet, NODE_DISPLAY_NAME_MAPPINGS as _sheet_names
from .ghostai_content import NODE_CLASS_MAPPINGS as _content, NODE_DISPLAY_NAME_MAPPINGS as _content_names
from .ghostai_realism import NODE_CLASS_MAPPINGS as _realism, NODE_DISPLAY_NAME_MAPPINGS as _realism_names
from . import ghostai_results  # noqa: F401  (the gallery's Earlier list: routes only)
from . import ghostai_dataset  # noqa: F401  (the Content Generator's Dataset tab: routes only)

NODE_CLASS_MAPPINGS = {**_builder, **_gallery, **_body, **_wf, **_sheet, **_content, **_realism}
NODE_DISPLAY_NAME_MAPPINGS = {**_builder_names, **_gallery_names, **_body_names, **_wf_names, **_sheet_names, **_content_names, **_realism_names}
WEB_DIRECTORY = "./web"
__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
