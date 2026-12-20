"""GhostAI Workflow: the workflow's header card (icon, name) and its colour theme.

Purely visual: the panel (web/ghostai_workflow.js) recolours every GhostAI panel, node and boxed group. The node has
no outputs, so it never runs. THEMES must match THEMES in web/ghost_ui.js."""

ICONS = ["ghost", "face", "body", "sparkle", "camera"]
THEMES = ["ghost", "sunburst", "pastel", "ocean", "moss"]


class GhostAIWorkflow:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "name": ("STRING", {"default": "GhostAI Workflow", "multiline": False}),
            "icon": (ICONS, {"default": "ghost"}),
            "theme": (THEMES, {"default": "ghost"}),
        }}

    RETURN_TYPES = ()
    FUNCTION = "noop"
    CATEGORY = "GhostAI"
    DESCRIPTION = "Workflow header: icon, name and colour theme for all GhostAI panels, nodes and groups."

    def noop(self, **kw):
        return ()


NODE_CLASS_MAPPINGS = {"GhostAIFreeWorkflow": GhostAIWorkflow}
NODE_DISPLAY_NAME_MAPPINGS = {"GhostAIFreeWorkflow": "GhostAI Workflow (Free)"}
