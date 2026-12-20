## Ghost H3 · Character Swap (free)

Puts **your character** into **any real photo**: you get a new photo of your character in the photo's pose, expression, outfit, place and light, rendered with **MiniMax H3 Image**. Find a photo you like, drop it in, get it back with your character in it, with **their own face and body**.

### How to use
The **Create** box has two GhostAI nodes; the **Result** is on the right.
1. **Your character** (top): click or drop a photo on each angle. **Face front** matters most (a clear, front-on photo of the face); **Body front** gives the body its shape; every other angle you add (3/4, profiles, back) helps when the person in the photo turns their head or body. Add expressions too (smile, laugh, pout ...): when the photo person makes that face, your character makes it with their own face. The photos stay until you replace them; **Start over** takes them all out for a new character. **Hide** folds the angles away.
2. **Recreate a photo** (under it): drop the **photo** in. It needs one clearly visible person.
   - **Note** (optional): something to change, e.g. *laughing*, *hair in a ponytail*, *no glasses*, *wearing the hat* (anything worn on the head is left off unless a note names it).
3. Pick 1–4 **Images** and press **Create**. Each image is its own run with a new seed: keep the best one.
4. The images show in **Result** on the right: **Download** each one (or **Download all**). That's it.

### What the other nodes do
Everything that isn't your character or your photo is a normal ComfyUI node, so you can see it and change it:
- **H3 model**, **Text encoder** and **VAE**: MiniMax H3 Image and its text encoder and VAE.
- **Realism LoRA · strength**: real skin instead of glossy AI skin (change its **strength**, or pick another LoRA).
- **Seed · new for every image**: set it to *fixed* to repeat a result.

### How it works
The 27B prompt enhancer reads the photo in detail, like a brief for a reshoot: the camera, the framing, the pose limb by limb, the expression, every piece of clothing, the place and the light. H3 then makes a **whole new photo** from that description, with the angles of your character that fit the shot (close-up, upper body, full body; which way the head turns) as references, and the photo itself with its person as a flat grey figure as a guide for the place, the light, the pose and the size. Nothing of the photo person is kept, so a curvier, slimmer or taller character keeps their own figure. A take where the head comes out wrong is rendered again once. The result comes back at the photo's own shape (at least 4 MP).

The outfit and the place are drawn again from the description, so small details (a print on a shirt, a strap) can differ a little from the photo: make 2–4 takes and keep the best.

It renders at about 16 MP (H3's native size), like the full pack. Time: a few minutes per image (about 10 on an L4, less on a 4090-class card); the first one also loads the models and reads the photo.

### Want more?
The full **Ghost H3** pack adds the **Character Sheet** (a whole character, 20 angles and expressions, from one face and body), saved characters to pick from, a gallery that builds a **LoRA dataset** with captions, and the **Upscaler**.

### Setup
**ComfyUI v0.46.4** or newer, a **24 GB GPU** and **64 GB+ RAM**. Copy the folder **ComfyUI-GhostAI-Free-Swap** into `ComfyUI/custom_nodes/`, run `pip install -r ComfyUI-GhostAI-Free-Swap/requirements.txt`, put the face detector `face_yolov8m.pt` ([Bingsu/adetailer](https://huggingface.co/Bingsu/adetailer/resolve/main/face_yolov8m.pt)) in `models/ultralytics/bbox/`, and restart ComfyUI.

| Model | Folder | Size |
|---|---|---|
| [minimax_h3_image_pruned_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors) | `models/diffusion_models` | 21 GB |
| [qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors) | `models/text_encoders` | 15.7 GB |
| [qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors) (prompt enhancer) | `models/text_encoders` | 17.3 GB |
| [minimax_h3_image_vae_fp16.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/vae/minimax_h3_image_vae_fp16.safetensors) | `models/vae` | 1.2 GB |
| [MMH3-RealismSlider-V1.safetensors](https://civitai.com/models/3014078/mmh3-realism-slider) (alcaitiff, Civitai) | `models/loras` | 3 MB |

The first image also downloads one small helper model (MediaPipe's pose model, 30 MB, from Google) and keeps it, so the first run needs internet.

No realism LoRA? Bypass **Realism LoRA · strength** (select it, Ctrl+B): slightly glossier skin.

### Where it's saved
Your character's photos: `ComfyUI/output/characters/Character/`. Results: `ComfyUI/output/Character_<number>.png`, saved without metadata.

### License
[MiniMax H3 Image Community License](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/LICENSE). Adults only. Only upload photos of people who agreed to it, or of AI-generated characters, and only use photos you may use.
