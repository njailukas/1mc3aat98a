# Ghost AI · H3 Workflows

Four ComfyUI workflows to build an original, consistent AI character and put it into any photo, rendered with **MiniMax H3 Image**:

1. **Face Builder**: an original studio headshot from up to 6 reference photos, editable in plain words.
2. **Body Builder**: a full body from a shape picker or your own words.
3. **Character Sheet**: profiles, 3/4 views, back of the head, turned body angles and 8 expressions.
4. **Content Generator**: rebuilds any photo with your character in it (same pose, outfit, place and light).

## How to start
1. Pick a GPU with **24 GB+ VRAM** (RTX PRO 4000/4500, RTX 4090, A6000, L40S …). Keep the 100 GB volume.
2. **First start takes about 10-20 minutes**: ComfyUI, the GhostAI nodes and ~56 GB of models are installed. Follow it in **Logs**; it ends with `setup done`. Later starts take about a minute.
3. **Connect → HTTP 8188** opens ComfyUI. Open **Workflows** (left side) and start with **1. Ghost H3 Face Builder**. Every workflow has a READ ME note inside.

Your characters and results are saved under `/workspace`: **Stop** keeps them, **Terminate** deletes them.

Optional environment variables: `GHOSTAI_UPDATE=0` (don't update the nodes on start), `GHOSTAI_SKIP_MODELS=1` (bring your own models).

Licenses: MiniMax H3 Image is under the [MiniMax H3 Image Community License](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/LICENSE). Read it before commercial use. Adults only; AI-generated characters only.
