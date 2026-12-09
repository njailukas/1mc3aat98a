## Ghost H3 · Content Generator

Puts your character into new photos, rendered with **MiniMax H3 Image**. It's the last step of the Ghost H3 workflows: Face → Body → Character Sheet → Content.
- **From image** (default): upload any photo and it's **rebuilt from scratch with your character**: same pose, expression, outfit, place, light and camera, but your character's own face, hair and body. Nothing from the photo is pasted or swapped in.
- **From prompt**: describe the photo yourself.

### Quick start
1. **Characters ▾** (top left): pick a character you made in *Ghost H3 Character Sheet*. All its angles and expressions load in.
2. Upload the **photo** you want to recreate.
3. Under the frame, pick how many **Images** (1–4) and press **Create**. The results appear in the **Gallery**.

### Your character
- The **Face front** matters most. The **Body front** and the turned angles help with bodies and turned heads; the **Back of head** with shots from behind.
- No Character Sheet yet (or a fresh install)? Pick **New character** and upload the images you have: click or drop an image on each tile. **Hide** folds the section away once everything is in.
- **Expressions** kept on the Character Sheet (or uploaded here on the Expressions tiles) are used whenever the photo shows that expression (a smile, a laugh, a pout …), so your character makes it with their **own** face: their smile, their teeth, their eyes. A neutral face uses none.

### From image
- **Pose and size come from the photo.** In half- and full-body shots the image model sees the photo with the person turned into a flat grey figure (their outline, slightly rounded off), so your character sits, stands, leans and turns exactly like in the photo, at the same size in the frame, with a natural head size. The figure never shows who the person was: no face, hair, clothes or exact body shape, so your character keeps their own. Close-ups (head and shoulders) use a looser grey shape, which keeps them tight like the photo.
- **Head size is checked** on every take: one that comes out zoomed in, with the head clearly bigger than in the photo, is shrunk back to the photo's head size and H3 paints a little more of the place around it (that take takes about a minute longer).
- A strong sideways head tilt (a head leaning on one side in a selfie) can still come out straighter than in the photo.
- **Notes** for small changes: *smiling with teeth*, *no glasses*, *hair in a high messy bun*. A note wins over the photo, also for the expression: any note about the face replaces the photo's expression, whether it's one of your character's kept expressions (*laughing*, *big smile*, *tongue out*) or something else (*relaxed, natural expression*, *serious, no smile*, *not pouting*).
- **Outfit** (optional): add a photo of an outfit and your character wears it (clothes, shoes, jewellery) instead of the one in the main photo. Add a note to take only part of it (*only the jacket*). The face in the outfit photo is hidden from the image model, so only the clothes come over. Your character keeps their **own body**: the outfit is fitted to them, however slim or curvy the person in the outfit photo is. Also handy when the main photo is small or blurry and a garment comes out wrong.
- **Frame:** *Photo* keeps the photo's own shape. Any other ratio (1:1, 4:5, 9:16, 16:9 …) reframes the shot: the same scene shot wider or taller, with the person the same size and more of the place around them. Nothing is stretched. It's made in two steps (first at the photo's own shape, then the frame is widened), so it takes about twice as long, and the new edges are as sharp as the rest.
- The hairstyle always comes from your character, never from the photo. To change it on purpose, write it in **Notes**.
- **Tattoos** are your character's own: tattoos of the person in the photo (or in an Outfit photo) never come over, and your character's tattoos (face, arms, legs, body: read from the Face front and Body front) stay on, in the same place.

### From prompt
Write what you want and pick the frame. The Outfit photo works here too.

### Results
- Make 2–4 and keep the best: each one is a new take. **Compare** shows a result next to the photo.
- **Remove metadata** (top of the Gallery, on by default): every result is saved as a plain PNG with no metadata: no prompt, no workflow, nothing about how it was made, so it's ready to post. The line under the results says *Saved without metadata*. Switch it off only if you want the settings inside the PNG (drag it into ComfyUI to reload them).
- **Earlier** (under the newest results) lists everything you've made, newest first, 8 to a page (**‹ ›** or the dots). Click a photo to see it big and step through them with **‹ ›**. **Download** saves one; **Delete** (click twice) removes it for good; **Delete all** (click twice, it says how many) clears every earlier result.

### How From image works
1. **Study:** the 27B prompt enhancer describes the photo like a brief for a reshoot: camera and lens, framing, the pose limb by limb, the expression, every piece of clothing, the place, the light and the photo's look. It never describes the person in it.
2. **Rebuild:** H3 renders a brand-new image from that description at about 4 MP, with your character's angles (and the matching expression) as references, plus a **pose guide**: the photo with the person replaced by a grey figure (a looser shape in close-ups), which sets the pose, the size of the person and their head in the frame, and the light. With a frame other than *Photo*, each result is then widened to that frame: H3 paints only the new strips at the edges. Your character's hair and skin marks (birthmarks, tattoos, freckles, and which side they're on) are written out in words too, so they're never dropped or swapped for the photo's. The prompt asks for a candid, unedited phone-photo look: natural colours, matte skin, no beauty filter. The optional **[MMH3] Realism Slider** LoRA takes away the shiny "AI skin".

Good to know: the background details and exact pose are a close re-creation, not a pixel copy. Small or blurry photos can be misread (fix a garment with an Outfit photo). Use only photos you have the rights to.

### Where it's saved
Characters: `ComfyUI/output/characters/<name>/` (shared with the Character Sheet; on RunPod it's kept between sessions only on a network volume, so without one download it before you terminate the pod). Results: `ComfyUI/output/<character>_<number>.png` (e.g. `Mia_00001_.png`, without metadata, see *Remove metadata*); they also show up in ComfyUI's **Assets** panel.

### Theme
The **GhostAI Workflow** card (top left) shows the workflow's name (click to rename) and a **Theme** button: *Ghost*, *Dune*, *Amethyst*, *Ocean* or *Moss*. A theme recolours every panel, node and group, and is saved with the workflow.

### Setup
**On RunPod:** deploy the Ghost AI template from the RunPod link you received. ComfyUI, this node pack, the workflows and every model below are installed for you on the first start. The rest of this section is for installing it yourself.

**ComfyUI v0.46.4** (tested; v0.47.0 breaks the 27B prompt enhancer, so stay on v0.46.4 for now), a **24 GB GPU**, 64 GB+ RAM, and the custom node pack **ComfyUI-GhostAI** (copy it into `ComfyUI/custom_nodes/` and restart ComfyUI). The pack needs a few Python packages (`pip install -r ComfyUI-GhostAI/requirements.txt`: OpenCV, MediaPipe, Ultralytics, scikit-image) and the face detector `face_yolov8m.pt` ([Bingsu/adetailer](https://huggingface.co/Bingsu/adetailer/resolve/main/face_yolov8m.pt)) in `models/ultralytics/bbox/`. For face detection: `ultralytics` (comes with Impact Subpack) and `models/ultralytics/bbox/face_yolov8m.pt`. Optional, for measuring the head angle: `mediapipe`.

| Model · [Comfy-Org/MiniMax-H3-Image](https://huggingface.co/Comfy-Org/MiniMax-H3-Image) | Folder | Size |
|---|---|---|
| [minimax_h3_image_pruned_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors) | `models/diffusion_models` | 21 GB |
| [qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors) | `models/text_encoders` | 15.7 GB |
| [qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors) (prompt enhancer) | `models/text_encoders` | 17.3 GB |
| [minimax_h3_image_vae_fp16.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/vae/minimax_h3_image_vae_fp16.safetensors) | `models/vae` | 1.2 GB |

**Realism (recommended):** [MMH3-RealismSlider-V1.safetensors](https://civitai.com/models/3014078/mmh3-realism-slider) (alcaitiff, Civitai) → `models/loras` (3 MB). Without it From image still works, with slightly glossier skin.


### License
[MiniMax H3 Image Community License](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/LICENSE). Adults only; use only AI-generated characters, and only recreate photos you have the rights to.
