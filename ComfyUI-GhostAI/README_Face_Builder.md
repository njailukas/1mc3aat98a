## Ghost H3 · Face Builder

Builds an **original character** as a clean, front-facing **studio headshot** from up to 6 reference photos. You choose what each photo gives (the face, the hairstyle, the eye colour …); a 27B prompt enhancer studies the photos and writes the prompt, and **MiniMax H3 Image** renders the headshot. It's step 1 of the Ghost H3 workflows: Face → Body → Character Sheet → Content.

### Quick start
1. Type your character's **name** in the header. Results are saved as *&lt;name&gt; Front.png* (then *&lt;name&gt; Front 2.png* …; nothing is overwritten).
2. Drop **2–3 face photos** into the reference cards (click, drag & drop, or *Upload image*).
3. Press **Run**. The takes appear in the **Gallery** (and in ComfyUI's **Assets** panel): download the one you like.

That headshot is the **Face front** for *Ghost H3 Body Builder* and *Ghost H3 Character Sheet*.

### Create (the default)
- **References:** up to 6 photos. Without a tag, a photo's whole look is blended in. **+ Add tag** takes just one thing from a photo: *Face, Hairstyle, Hair colour, Eye colour, Skin tone*, or your own words (*Custom*). Tags always win over untagged photos. A photo tagged only *Hairstyle* or *Hair colour* has its face hidden, so only the hair comes over.
- **Similarity** (default 70 %): how close the new face is to the reference faces. *0–39 %* a new person with a family resemblance, *40–84 %* a close resemblance, like a sister, *85–100 %* a near twin. It's always a newly drawn face, never a copy of a photo.
- **Eye colour** is measured from the references and kept exactly, in the same calm, natural look as a normal portrait photo. To change it, say so in **Notes** (*green eyes*).
- **Notes** add your own words to the prompt, e.g. *matte skin, soft freckles*.
- **Frame** (square 2048 × 2048 by default) and **Generations** (1–4 different takes from the same prompt). *Regenerate* in the Gallery makes new takes from the same prompt.
- The result is always a straight-on, passport-style headshot with a neutral expression, whatever the reference photos look like. The exact prompt is shown in **Final prompt**.

### Edit (change one thing on a face you like)
1. Press **Edit this** on a Gallery take (or switch to **Edit** and upload any headshot).
2. Write the change in your own words: *make the eyes hazel*, *add a thin scar through the left eyebrow*, *change the hair to a short wavy bob*.
3. Optional: drop a **Reference** photo of exactly the feature you want (a birthmark, freckles, a nose, a hairstyle …) and say where it goes: *add the birthmark from the reference to her right cheek*. Only that feature comes over; the person stays the same. A close, sharp photo of just the feature works best.
4. Press **Run**. Everything you didn't mention stays the same. **Keep Detail** keeps the untouched parts pixel-close, so you can chain several edits without the skin drifting, and **Compare** in the Gallery shows before and after. Edits skip the enhancer: your words go straight to H3.

### The look
A front-facing headshot on a plain light-grey backdrop in soft daylight that looks like a real, unretouched camera photo: sharp eyes, lashes and hair, smooth matte skin (no shine, no makeup look). This look is added after the enhancer's prompt, so it always holds. For something softer or warmer, write it in **Notes**.

### Tips
- 2–3 face photos give the most interesting new face. With only one, the result looks like a relative of that person.
- Front-facing, evenly lit photos work best.
- Use only photos you have the rights and consent for. One real person's face on its own gives a close likeness of that person.

**Models:** the loader nodes sit in the **MODELS** group at the bottom left (model, text encoder, VAE, prompt enhancer). Pick another file in a loader to use a different version of a model.

### Theme
The **GhostAI Workflow** card (top left) shows the workflow's name (click to rename) and a **Theme** button: *Ghost*, *Dune*, *Amethyst*, *Ocean* or *Moss*. A theme recolours every panel, node and group, and is saved with the workflow.

### Setup
**On RunPod:** deploy the Ghost AI template from the RunPod link you received. ComfyUI, this node pack, the workflows and every model below are installed for you on the first start. The rest of this section is for installing it yourself.

- **ComfyUI v0.46.4** (tested). v0.49.0 works too (the 27B prompt enhancer tested on it). Skip v0.47.0: its GPU-kernel package made the 27B prompt enhancer write garbage. To go back to v0.46.4: `git checkout v0.46.4` and `pip install comfy-kitchen==0.2.41 comfyui-frontend-package==1.59.6`.
- A **24 GB GPU** (tested on an RTX PRO 4000 Blackwell), 64 GB+ RAM, about **55 GB** of disk for the models.
- The custom node pack **ComfyUI-GhostAI**: copy the `ComfyUI-GhostAI` folder into `ComfyUI/custom_nodes/` and restart ComfyUI. No other custom nodes are needed. The pack needs a few Python packages (`pip install -r ComfyUI-GhostAI/requirements.txt`: OpenCV, MediaPipe, Ultralytics, scikit-image) and the face detector `face_yolov8m.pt` ([Bingsu/adetailer](https://huggingface.co/Bingsu/adetailer/resolve/main/face_yolov8m.pt)) in `models/ultralytics/bbox/`.

| Model · [Comfy-Org/MiniMax-H3-Image](https://huggingface.co/Comfy-Org/MiniMax-H3-Image) | Folder | Size |
|---|---|---|
| [minimax_h3_image_pruned_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors) | `models/diffusion_models` | 21 GB |
| [qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors) | `models/text_encoders` | 15.7 GB |
| [qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors) (prompt enhancer) | `models/text_encoders` | 17.3 GB |
| [minimax_h3_image_vae_fp16.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/vae/minimax_h3_image_vae_fp16.safetensors) | `models/vae` | 1.2 GB |

Older GPU and the text encoder won't load? Use [qwen3vl_32b_minimax_h3_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors) (27 GB) instead and pick it in **Models**.

### License
MiniMax H3 Image is under the [MiniMax H3 Image Community License](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/LICENSE): written permission from MiniMax is needed above USD 1M annual revenue or for hosted services. Adults only; use only AI-generated characters or photos you have the rights and consent for.
