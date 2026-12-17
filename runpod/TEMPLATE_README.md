# Ghost AI · H3 Workflows

Five ComfyUI workflows to build an original, consistent AI character, put it into any photo, build a LoRA training dataset and make the results bigger and more real. Rendered with **MiniMax H3 Image** (the upscaler uses Krea 2):

1. **Face Builder**: an original studio headshot from up to 6 reference photos, editable in plain words.
2. **Body Builder**: a full body from a shape picker or your own words.
3. **Character Sheet**: 14 angles (profiles, 3/4 views, the back and 3/4 back views) and 8 expressions, with training captions.
4. **Content Generator**: the LoRA dataset builder. Rebuilds any photo (or a batch) with your character in it, writes a caption for every image and downloads the dataset as a zip.
5. **Realism Upscaler**: makes a finished photo bigger and more real (skin, eyes, hands, hair).

## How to start
1. **Choose how to run it:**
   - **Quick session (no volume):** just deploy. Everything lives on the pod's own disk and is deleted when the pod stops, so download what you want to keep and **Terminate** the pod when you're done. Every session runs the full setup again.
   - **Keep your setup (network volume):** first create one in **Storage → New Network Volume** (120 GB, in a data center that has your GPU), then select it at the top of this page. Models, characters and results stay on the volume: terminate the pod when you're done and deploy a new one on the same volume next time (ready in about a minute).
   - Global volumes don't work with this template.
2. Pick a GPU with **24 GB+ VRAM** (RTX PRO 4000/4500, RTX 4090, A6000, L40S …).
3. **First start takes about 10-25 minutes**: ComfyUI, the GhostAI nodes and ~76 GB of models are installed. Follow it in **Logs**; it ends with `setup done`.
4. **Connect → HTTP 8188** opens ComfyUI. Open **Workflows** (left side) and start with **1. Ghost H3 Face Builder**. Every workflow has a READ ME note inside.

To keep your work without a volume: **Download all** in the Character Sheet saves a character as a zip, and every photo in a gallery has **Download**.

Optional environment variables: `GHOSTAI_UPDATE=0` (don't update the nodes on start), `GHOSTAI_SKIP_MODELS=1` (bring your own models), `CIVITAI_TOKEN` (your free Civitai API key: the Realism Upscaler needs two Civitai models, and Civitai only serves them to a signed-in account; without it workflows 1-4 work as usual).

Licenses: MiniMax H3 Image is under the [MiniMax H3 Image Community License](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/LICENSE). Read it before commercial use. Adults only; AI-generated characters only.
