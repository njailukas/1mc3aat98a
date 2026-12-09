# Ghost AI · H3 Workflows

Four ComfyUI workflows that take you from nothing to a consistent, original AI character, and then put that character into any photo. Rendered with **MiniMax H3 Image**.

| # | Workflow | What it does |
|---|---|---|
| 1 | **Ghost H3 Face Builder** | Builds an original face as a clean studio headshot from up to 6 reference photos (you pick what each photo gives: face, hairstyle, eye colour …), then lets you edit it in plain words. |
| 2 | **Ghost H3 Body Builder** | Gives the character a full body: pick the body shape on an outline, or describe it. Edits keep everything you didn't mention. |
| 3 | **Ghost H3 Character Sheet** | Turns the face and body into a full reference sheet: profiles, 3/4 views, back of the head, turned body angles and 8 expressions, all consistent. |
| 4 | **Ghost H3 Content Generator** | Puts your character into new photos: upload any photo and it's rebuilt from scratch with your character (same pose, outfit, place and light), or describe the photo yourself. |

Each workflow has a **READ ME** note inside it with a quick start and every option explained.

## Start on RunPod

There are two ways to run it. Pick the one that fits how often you'll use it.

### Option 1: Quick session (no volume)

For trying it out, or if you only use it now and then. You only pay for the GPU while the pod exists.

1. Open the RunPod template link you received.
2. Pick a GPU with **24 GB or more** (tested on an RTX PRO 4000 Blackwell; an RTX 4090, L40S or A6000 also works) and press **Deploy**. You can ignore the "Add volume" note.
3. Wait for the setup (see [First start](#first-start) below), make your characters and photos.
4. **Download what you want to keep**: **Download all** in the Character Sheet saves a whole character as a zip, and every photo in a gallery has **Download**.
5. **Terminate** the pod when you're done.

Without a volume everything (setup, models, characters, results) lives on the pod's own disk and is **deleted when the pod stops**, so **Stop** is no use here: terminate instead. Every new session runs the full setup again.

### Option 2: Keep your setup (network volume)

For regular use. Your models, characters and results stay on a RunPod network volume between sessions, and later sessions are ready in about a minute.

1. In RunPod, open **Storage → New Network Volume**. Pick a data center that has the GPU you want, set the size to **100 GB** (80 GB at least) and create it.
2. Open the RunPod template link you received. At the top of the deploy page, select your **network volume**, then pick a GPU with **24 GB or more** and press **Deploy**.
3. The first start installs everything onto the volume (see [First start](#first-start)).
4. When you're done, **Terminate** the pod. The volume keeps everything. Next time, open the template link again, select the same volume and deploy: it starts in about a minute with all your characters.

RunPod bills the network volume every month, whether a pod is running or not (you see the price when you create it). Delete the volume in **Storage** when you no longer need it. A network volume lives in one data center, so you can only use the GPUs that data center has free.

Other storage: **Add volume** on the deploy page (a pod volume of 100 GB) also works: **Stop** keeps everything, **Terminate** deletes it. But a stopped pod stays on one machine and may have no free GPU when you want to start it again, so a network volume is usually the better choice. **Global volumes don't work** with this template.

### First start

**About 10-20 minutes** (it depends on the download speed; about 6-7 minutes in our tests). The pod installs ComfyUI, the GhostAI node pack, the workflows and about 56 GB of models. You can follow it in the pod's **Logs**; it ends with `setup done`.

Then click **Connect → Port 8188** (ComfyUI). Open the **Workflows** panel on the left and start with **1. Ghost H3 Face Builder**.

Optional settings (Environment variables when you deploy):
- `GHOSTAI_UPDATE=0`: don't update the node pack on start (by default every start gets the latest fixes).
- `GHOSTAI_SKIP_MODELS=1`: don't download models (if you bring your own on a network volume).

## Licenses

- **MiniMax H3 Image** is under the [MiniMax H3 Image Community License](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/LICENSE). Read it before you use the results commercially: among other things it needs written permission from MiniMax above USD 1M annual revenue or for hosted services, and it limits use in some regions.
- [MMH3 Realism Slider](https://civitai.com/models/3014078/mmh3-realism-slider) by alcaitiff, [face_yolov8m](https://huggingface.co/Bingsu/adetailer) by Bingsu, MediaPipe's face landmarker (Apache 2.0, in `ComfyUI-GhostAI/models/`) and the libglvnd libraries in `ComfyUI-GhostAI/lib/` keep their own licenses.
- Adults only. Use only AI-generated characters, and only recreate photos you have the rights to.

The GhostAI node pack and workflows © Ghost AI. All rights reserved.
