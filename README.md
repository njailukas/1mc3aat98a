# Ghost AI · H3 Workflows

Four ComfyUI workflows that take you from nothing to a consistent, original AI character, and then put that character into any photo. Rendered with **MiniMax H3 Image**.

| # | Workflow | What it does |
|---|---|---|
| 1 | **Ghost H3 Face Builder** | Builds an original face as a clean studio headshot from up to 6 reference photos (you pick what each photo gives: face, hairstyle, eye colour …), then lets you edit it in plain words. |
| 2 | **Ghost H3 Body Builder** | Gives the character a full body: pick the body shape on an outline, or describe it. Edits keep everything you didn't mention. |
| 3 | **Ghost H3 Character Sheet** | Turns the face and body into a full reference sheet: profiles, 3/4 views, back of the head, turned body angles and 8 expressions, all consistent. |
| 4 | **Ghost H3 Content Generator** | Puts your character into new photos: upload any photo and it's rebuilt from scratch with your character (same pose, outfit, place and light), or describe the photo yourself. |

Each workflow has a **READ ME** note inside it with a quick start and every option explained.

## Start on RunPod (recommended)

1. Open the **Ghost AI · H3 Workflows** template link and press **Deploy**.
2. Pick a GPU with **24 GB or more** (tested on an RTX PRO 4000 Blackwell; an RTX 4090, L40S or A6000 also works). Keep the template's **100 GB** volume, or attach a network volume of at least 80 GB.
3. **First start: about 10-20 minutes** (it depends on the download speed; about 7 minutes in our test). The pod installs ComfyUI, the GhostAI node pack, the workflows and about 56 GB of models. You can follow it in the pod's **Logs**; it ends with `setup done`. Later starts take a minute.
4. Click **Connect → Port 8188** (ComfyUI). Open the **Workflows** panel on the left and start with **1. Ghost H3 Face Builder**.

Everything (models, characters, results) is saved under `/workspace`, so a pod **Stop** keeps it. **Terminate** deletes the pod's volume, so download what you want to keep first, or use a network volume.

Optional settings (Environment variables when you deploy):
- `GHOSTAI_UPDATE=0`: don't update the node pack on start (by default every start gets the latest fixes).
- `GHOSTAI_SKIP_MODELS=1`: don't download models (if you bring your own on a network volume).

## Install it yourself

- **ComfyUI v0.46.4** (tested; v0.47.0 breaks the 27B prompt enhancer), a **24 GB GPU**, 64 GB+ RAM, about **60 GB** of disk.
- Copy `ComfyUI-GhostAI` into `ComfyUI/custom_nodes/`, run `pip install -r ComfyUI/custom_nodes/ComfyUI-GhostAI/requirements.txt`, restart ComfyUI.
- Load the workflows from `workflows/`.
- Models (`runpod/start.sh` has the same list):

| Model | Folder | Size |
|---|---|---|
| [minimax_h3_image_pruned_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors) | `models/diffusion_models` | 21 GB |
| [qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors) | `models/text_encoders` | 15.7 GB |
| [qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors) (prompt enhancer) | `models/text_encoders` | 17.3 GB |
| [minimax_h3_image_vae_fp16.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/vae/minimax_h3_image_vae_fp16.safetensors) | `models/vae` | 1.2 GB |
| [face_yolov8m.pt](https://huggingface.co/Bingsu/adetailer/resolve/main/face_yolov8m.pt) | `models/ultralytics/bbox` | 52 MB |
| [MMH3-RealismSlider-V1.safetensors](https://civitai.com/models/3014078/mmh3-realism-slider) (recommended, Content Generator) | `models/loras` | 3 MB |

## Licenses

- **MiniMax H3 Image** is under the [MiniMax H3 Image Community License](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/LICENSE). Read it before you use the results commercially: among other things it needs written permission from MiniMax above USD 1M annual revenue or for hosted services, and it limits use in some regions.
- [MMH3 Realism Slider](https://civitai.com/models/3014078/mmh3-realism-slider) by alcaitiff, [face_yolov8m](https://huggingface.co/Bingsu/adetailer) by Bingsu, MediaPipe's face landmarker (Apache 2.0, in `ComfyUI-GhostAI/models/`) and the libglvnd libraries in `ComfyUI-GhostAI/lib/` keep their own licenses.
- Adults only. Use only AI-generated characters, and only recreate photos you have the rights to.

The GhostAI node pack and workflows © Ghost AI. All rights reserved.
