## Ghost H3 · Prompt to Image (free)

Puts **your character** into any photo you describe, rendered with **MiniMax H3 Image** at about 8 MP: a real-looking phone photo, not an AI render.

### How to use
The **Create** box has three GhostAI nodes wired into each other; the **Gallery** is on the right.
1. **Character** (top): **Characters ▾** → **New character**, give it a name, then click or drop a photo on each angle. **Face front** is the one that matters most (a clear, front-on photo of the face); **Body front** helps the body come out right; every other angle you add (3/4, profiles, back) makes turned heads and bodies better. Or pick a character you've made before. **Hide** folds the angles away once they're in.
2. **Frame**: pick the shape of the photo (1:1, 4:5, 3:4, 2:3, 9:16, 16:9, 3:2). It shows the exact output size.
3. **Prompt**: write who is where, doing what, wearing what, the light. *Sitting at a café table in Paris, morning light, white linen shirt, laughing.* Or just write a short idea (*picnic in a park, summer*): **Create** first runs the 27B prompt enhancer, which turns it into the detailed photo description H3 and the look LoRA need (about 20 seconds, a minute or two the first time). Press **Enhance** to do that step yourself and read or edit the text first. It never describes your character. **Undo** brings your idea back.
   **Outfit** (optional): add a photo of an outfit and your character wears it (clothes, shoes and jewellery). Add a note to take only part of it (*only the jacket*).
4. Pick 1–4 **Images** and the **Make-up**: *Everyday* (mascara, thin eyeliner, a little blush, glossy lips: the look of real selfies) or *As in photos* (the face exactly as uploaded; Character Sheet faces are bare). Then press **Create** (in the Prompt node). Each image is its own run with a new seed.
5. Results land in the **Gallery** on the right: download them, or look back through **Earlier** results.

Write an expression into your prompt (*smiling*, *laughing*, *pouting*) and, if you've uploaded that expression on the Expressions row, your character makes it with their own face.

### What the other nodes do
Everything that isn't your character or your prompt is a normal ComfyUI node, so you can see it and change it:
- **Models** (left): **Load Diffusion Model** (H3 Image), **Load LoRA** (the look, see below; change its **strength** or pick another LoRA), **Load CLIP** (H3's text encoder, type *minimax*) and **Load VAE**.
- **Render** (under the Create box): **Seed** (a new one for every image; set it to *fixed* to repeat a result), **Sampler** (*euler*), **Steps** (H3's own 6-step grid), **Basic Guider** (H3 runs without CFG), the **Sampler** node itself (its progress bar shows the render) and **VAE Decode**.
- The **Prompt** node's outputs: *positive* (H3's conditioning: your prompt and your character's angles as references), *latent* (the empty picture at the Frame's size) and *prompt* (the full text H3 gets).

Time on a 24 GB GPU: about 1–2 minutes per image; the first one also loads the models (a few minutes more).

### How it works
Your prompt is turned into a full photo description; the angles of your character that fit the shot (close-up, upper body, full body; which way the head turns) are shown to H3 as references, and the photo is rendered at about 8 MP with the **Candid Amateur iPhone** look LoRA: sharp phone backgrounds, everyday light, real skin.

### Want more?
The full **Ghost H3** pack adds the **Character Sheet** (a whole character from one face and body, 20 angles and expressions), **Character swap** (your character into any real photo, same pose and outfit), the **Playground** (build a photo from up to 4 reference pictures) and the **Upscaler**.

### Setup
**ComfyUI v0.46.4** or newer, a **24 GB GPU** and **64 GB+ RAM** (with less, H3 has to be read from disk again at every step and a render takes many times longer). Copy the folder **ComfyUI-GhostAI-Free** into `ComfyUI/custom_nodes/`, run `pip install -r ComfyUI-GhostAI-Free/requirements.txt`, put the face detector `face_yolov8m.pt` ([Bingsu/adetailer](https://huggingface.co/Bingsu/adetailer/resolve/main/face_yolov8m.pt)) in `models/ultralytics/bbox/`, and restart ComfyUI.

| Model · [Comfy-Org/MiniMax-H3-Image](https://huggingface.co/Comfy-Org/MiniMax-H3-Image) | Folder | Size |
|---|---|---|
| [minimax_h3_image_pruned_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors) | `models/diffusion_models` | 21 GB |
| [qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors) | `models/text_encoders` | 15.7 GB |
| [qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors) (prompt enhancer) | `models/text_encoders` | 17.3 GB |
| [minimax_h3_image_vae_fp16.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/vae/minimax_h3_image_vae_fp16.safetensors) | `models/vae` | 1.2 GB |
| [Candid_Amateur_iPhone_H3_Image_v1.safetensors](https://civitai.com/models/3012015/candid-amateur-iphone-moss-image-or-qwen-21-or-h3-image?modelVersionId=3492213) (the look; Artfat, Civitai: pick the **H3 Image v1.0** version) | `models/loras` | 148 MB |

No LoRA? Bypass the **Load LoRA** node (select it, Ctrl+B): everything still works, with a glossier, more staged look.

### Where it's saved
Characters: `ComfyUI/output/characters/<name>/`. Results: `ComfyUI/output/<character>_<number>.png`, saved without metadata.

### License
[MiniMax H3 Image Community License](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/LICENSE). Adults only. Only upload photos of people who agreed to it, or of AI-generated characters.
