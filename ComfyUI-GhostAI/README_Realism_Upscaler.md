## Ghost · Realism Upscaler

Makes a finished photo bigger (2× or 1.5×, or keeps its size at 1×) and **more real**: real skin texture, sharp eyes with real irises and lashes, real hands with knuckles and nails, single hair strands, real fabric, and a natural camera feel. Made for your *Ghost H3 Content Generator* results, but any photo works. Rendered with **Krea 2** and the **Realistic Snapshot** LoRA.

### Quick start
1. **Photo** (left): drop a photo in, click **Upload**, or pick one from **Your results** (your Content Generator results, newest first).
2. **Realism**: every pass is on *Natural* to start with. **Size**: *2×*, *1.5×*, or *1× · detail* to keep the size and only run the detail passes (eyes, hands, skin). Turn a pass up, down or off.
3. Press **Upscale**. The **Result** on the right shows before and after.

### The passes
- **Overall**: the whole photo is doubled, then Krea 2 redraws it tile by tile at the new size: hair strands, fabric and the skin on the body get real detail. Only what's **in focus** gets new detail: a blurred background stays soft, like it would in a real photo.
- **Skin**: the face gets its own pass for fine, natural skin texture, real brows and a natural glow, with no airbrushing. A small face (a full-body or wide shot) is enlarged first, so it gets as much detail as a close-up.
- **Eyes**: both eyes are cut out, enlarged and redrawn for iris detail, single lashes and natural catchlights. The eye colour stays.
- **Hands**: every hand is found (wrist, thumb and fingers), enlarged and redrawn for real skin, knuckles, nails and crisp finger edges. The hand's shape and pose stay as they are: it adds detail, it doesn't repose fingers.
- **Camera grain**: a very fine sensor grain, so the bigger photo doesn't look too clean. *Subtle* is enough. More starts to cover the new skin texture.

*Subtle / Natural / Strong* set how much each pass redraws. *Strong* adds the most detail but can start to add things that weren't there (tiny bumps, a rougher birthmark). *Off* skips the pass.

**Your character stays your character.** Every pass only adds detail: the shapes and colours (the face, the eye colour, birthmarks, tattoos, the light) always come from the photo itself.

### Result
- **Drag** across the picture to compare before and after. **Double-click** to zoom in 3× where you click (double-click again to zoom out). **Full size ↗** opens the whole image.
- Saved to `ComfyUI/output/<name>_real_00001_.png` (e.g. `Holly_real_00001_.png`, named after the photo's character), as a plain PNG with no metadata, ready to post.
- A 2× upscale of a 4 MP Content photo (to about 3500 × 4700) takes about 4–5 minutes on a 24 GB GPU. The first run takes a little longer while the models load. The long side never goes past 6144 px.
- Every press of **Upscale** is a new take, with slightly different fine detail. Keep the one you like best.

### Setup
**ComfyUI v0.46.4**, a **24 GB GPU**, 64 GB+ RAM, and the custom node pack **ComfyUI-GhostAI**. For finding the face and the eyes: `ultralytics` (comes with Impact Subpack) with `models/ultralytics/bbox/face_yolov8m.pt`, and `mediapipe` (the face landmarks come with ComfyUI-GhostAI).

| Model | Folder | Size |
|---|---|---|
| `Krea2/museByStableYogi_v35Int8Extended.safetensors` (Krea 2 · Muse by StableYogi, int8) | `models/diffusion_models/Krea2` | 13.5 GB |
| `RealisticSnapshotKrea2V2.safetensors` (Realistic Snapshot LoRA) | `models/loras` | 1.6 GB |
| `qwen3vl_4b_fp8_scaled.safetensors` (Krea 2 text encoder) | `models/text_encoders` | 5.2 GB |
| `qwen_image_vae.safetensors` | `models/vae` | 0.3 GB |
| `RealESRGAN_x2.pth` | `models/upscale_models` | 0.1 GB |

### License
Follow the licenses of Krea 2, the Muse checkpoint and the Realistic Snapshot LoRA. Adults only; use only AI-generated characters and photos you have the rights to.
