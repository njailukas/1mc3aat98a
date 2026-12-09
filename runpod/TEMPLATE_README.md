# Ghost AI · H3 Workflows

Four ComfyUI workflows to build an original, consistent AI character and put it into any photo, rendered with **MiniMax H3 Image**:

1. **Face Builder**: an original studio headshot from up to 6 reference photos, editable in plain words.
2. **Body Builder**: a full body from a shape picker or your own words.
3. **Character Sheet**: profiles, 3/4 views, back of the head, turned body angles and 8 expressions.
4. **Content Generator**: rebuilds any photo with your character in it (same pose, outfit, place and light).

## How to start
1. **Choose how to run it:**
   - **Quick session (no volume):** just deploy. Everything lives on the pod's own disk and is deleted when the pod stops, so download what you want to keep and **Terminate** the pod when you're done. Every session runs the full setup again.
   - **Keep your setup (network volume):** first create one in **Storage → New Network Volume** (100 GB, in a data center that has your GPU), then select it at the top of this page. Models, characters and results stay on the volume: terminate the pod when you're done and deploy a new one on the same volume next time (ready in about a minute).
   - Global volumes don't work with this template.
2. Pick a GPU with **24 GB+ VRAM** (RTX PRO 4000/4500, RTX 4090, A6000, L40S …).
3. **First start takes about 10-20 minutes**: ComfyUI, the GhostAI nodes and ~56 GB of models are installed. Follow it in **Logs**; it ends with `setup done`.
4. **Connect → HTTP 8188** opens ComfyUI. Open **Workflows** (left side) and start with **1. Ghost H3 Face Builder**. Every workflow has a READ ME note inside.

To keep your work without a volume: **Download all** in the Character Sheet saves a character as a zip, and every photo in a gallery has **Download**.

Optional environment variables: `GHOSTAI_UPDATE=0` (don't update the nodes on start), `GHOSTAI_SKIP_MODELS=1` (bring your own models).

Licenses: MiniMax H3 Image is under the [MiniMax H3 Image Community License](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/LICENSE). Read it before commercial use. Adults only; AI-generated characters only.
