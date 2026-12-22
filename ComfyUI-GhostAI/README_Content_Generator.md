## Ghost H3 · Content Generator

Builds a **LoRA dataset** of **your character** (and works as a normal image workflow too): it recreates any real photo with your character, rendered with **MiniMax H3 Image**, and writes a training caption for every image. It's the last step of the Ghost H3 workflows: Face → Body → Character Sheet → Content. Upload any photo: you get a new photo of your character in the same pose, expression, outfit, place and light, with your character's **own face and body**.

### Quick start
1. **Characters ▾** (top left): pick a character you made in *Ghost H3 Character Sheet*. All its angles and expressions load in.
2. Upload the photos to recreate (one clearly visible person in each) on the big **Photos** box: one, or a whole batch at once. Each shows as a thumbnail with a **×** to take it out; the **+** tile adds more.
3. On the right: **LoRA dataset** (on top) sets whether new images go into the dataset and the trigger word. Under the frame, pick how many **Images per photo** (1–4) and press **Create**. Each image appears in the **Gallery** the moment it's made, with its caption, and a round **✓** when it's in the LoRA dataset.

### Your character
- The **Face front** matters most. The **Body front** and the turned angles help with bodies and turned heads; the **Back of head** and the **3/4 back** views with shots from behind (straight from behind, or turned away to one side).
- No Character Sheet yet (or a fresh install)? Pick **New character** and upload the images you have: click or drop an image on each tile. **Hide** folds the section away once everything is in.
- **Expressions** kept on the Character Sheet (or uploaded here on the Expressions tiles) are used whenever the shot calls for that expression (a smile, a laugh, a pout …), so your character makes it with their **own** face: their smile, their teeth, their eyes. A neutral face uses none.
- **What the Character Sheet keeps** comes along: glasses, piercings or a braid read from the Face front, and the sheet's **Always keep** notes, are kept in every photo (shown next to the character's name as *Always keeps: …*). A character made here without the sheet gets its Face front read the same way on its first photo (about a minute and a half, once).

### Recreate a photo
- Upload a photo with **one clearly visible person**. It is read in detail and H3 makes a **whole new photo** of your character from it: the same pose, expression, outfit, place, light and camera, with your character's face, hair, skin, marks and tattoos, and their **own body shape**, from their references. Nothing of the photo person is kept, so a curvier, slimmer or taller character keeps their own figure in every photo.
- **Always the photo's own shape.** The result is the photo's own size, but at least about 4 MP (most saved photos are much smaller).
- **Pose and place come from the photo:** the 27B prompt enhancer describes the pose limb by limb, the expression, every piece of clothing, the place and the light, and H3 also sees the photo itself with its person as a flat grey figure, so the place, the light, the framing and the pose match. Your character's matching kept expression is used when there is one.
- **Every take is checked:** one with no face, or with the head clearly bigger than in the photo, is rendered once more with a new seed (the better one is kept).
- Anything worn on the head (a hat, a cap, a scarf) is left off so your character's own hair shows.
- **Good to know:** the outfit and the place are drawn again from the description, so small details (a print on a shirt, a strap) can come out a little different from the photo; make 2–4 takes and keep the best. No person found in the photo: it says so and stops (nothing is rendered).
- **Tattoos** are your character's own: tattoos of the person in the photo never come over, and your character's tattoos (read from the Face front and Body front) stay on, in the same place.

### Batches
- Select or drop as many photos as you like on the photo box. **Create** puts one job per photo in ComfyUI's queue, each with its own seed, and carries on if you close the panel or reload the page. **Stop after this image** (the same button while a batch runs) takes the waiting photos out of the queue; the image being made finishes.
- Want more of the same photos? Set **Images per photo** to 2–4, or press **Create** again: every run is a new seed.

### The LoRA dataset
- **Every image gets a caption**, even one made with ComfyUI's own **Run** button (that one stays out of the dataset until you add it). It's written by the 27B enhancer from the finished image: the **trigger word** first (e.g. *H0lly*, set it in the **LoRA dataset** box), then the shot, the pose, the expression, the clothes, the place, the light and the photo's look. Who your character is (face, hair, eyes, skin, marks, body) is never in it, so the LoRA learns that as the trigger word. A caption takes about 10–20 seconds per image.
- **Add new images to the dataset** (the switch in the LoRA dataset box, on by default): every new image goes straight into the dataset. Switch it off to pick them yourself in the Gallery.
- **The Gallery**, under the newest result: the images of the **character picked above** only (pick another character and the Gallery switches to theirs), newest first, 6 to a page (**‹ ›** or the dots). The tabs on top: **All** and **Dataset** (only the images in it), each with its count.
  - A round **✓** in the corner = the image is in the dataset.
  - Point at an image for its buttons: **+ Add to dataset** (or **✓ In dataset**: click it to take the image out, it stays in the gallery with its caption so you can put it back), **download**, and **delete** (click twice).
  - Click an image to see it big, and step through with **‹ ›**. Its **caption** is beside it: click to edit it (saved when you click away). The pill at the top puts the image in the dataset or takes it out.
- **Delete** never erases anything for good: the image and its caption go to `ComfyUI/output/.ghostai_trash/<date>/`. Empty that folder yourself when you're sure.
- **↓ Download dataset** (right of the tabs) packs the dataset into one zip: every image with its caption `.txt` of the same name (the layout ai-toolkit, OneTrainer and musubi read; for kohya, rename the folder to `<repeats>_<trigger>`). On disk it's `ComfyUI/output/datasets/<character>/`.
- Make the set varied: different places, outfits, light, close-ups, half and full body. Take out any image that doesn't look like your character before training.

### Results
- Make 2–4 and keep the best: each one is a new take.
- **Remove metadata** (top of the Gallery, on by default): every result is saved as a plain PNG with no metadata: no prompt, no workflow, nothing about how it was made, so it's ready to post. Switch it off only if you want the settings inside the PNG (drag it into ComfyUI to reload them).
- The big view on top shows the newest image: **Regenerate** makes it again with a new seed, **Download all** saves the newest batch.

### How it works
1. **Study:** the photo reader (the 27B prompt enhancer, see *Models*) describes the photo like a brief for a reshoot: camera and lens, framing, the pose limb by limb, the expression, every piece of clothing, the place, the light and the photo's look. It never describes the person in it.
2. **Rebuild:** H3 makes a new photo at about 16 MP, its native size, from that description, with your character's angles that fit the shot (close-up, upper body, full body; which way the head turns) and the matching expression as references, and the photo with its person as a grey figure as a guide for the place, the light, the pose and the size. Your character's hair and skin marks (birthmarks, tattoos, freckles, and which side they're on) are written out in words too. The **[MMH3] Realism Slider** LoRA (strength 1.2, in *Realism LoRA · strength*) takes away the shiny "AI skin".
3. **Fit:** the result is scaled to the photo's own size (at least about 4 MP).

Good to know: use only photos you have the rights to.

### Where it's saved
Characters: `ComfyUI/output/characters/<name>/` (shared with the Character Sheet; on RunPod it's kept between sessions only on a network volume, so without one download it before you terminate the pod). Images in the dataset: `ComfyUI/output/datasets/<character>/` with their captions. The others: `ComfyUI/output/<character>_<number>.png` (e.g. `Mia_00001_.png`, without metadata, see *Remove metadata*); they also show up in ComfyUI's **Assets** panel.

### Models (left, under the read-me)
The models are ComfyUI's own loader nodes, with every setting showing, so you can see and change them.
- **H3 model**: MiniMax H3 Image.
- **Realism LoRA · strength**: the Realism Slider at 1.2. Lower it for a little more polish, raise it for rawer skin.
- **Text encoder** and **VAE**: the H3 text encoder and VAE.
- **Seed · each photo gets its own**: every photo of a batch gets its own seed from it. Set it to *fixed* to repeat one.
- **Photo reader**: the model that reads each photo (pose, outfit, place, light) and your character's hair and marks, and writes the dataset captions. The default is the **27B MiniMax H3 prompt enhancer** (`qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq`), the one this workflow is tuned for. To try another, put it in `models/text_encoders` and pick it here; it has to understand images (the lighter `qwen3.5_9b_w4a8_gptq`, 7.3 GB, loads with type *minimax* and is faster, but reads less reliably). Workflows saved before this loader existed get it added on load, set to the model they used.

### Theme
The **GhostAI Workflow** card (top left) shows the workflow's name (click to rename) and a **Theme** button: *Ghost*, *Dune*, *Amethyst*, *Ocean* or *Moss*. A theme recolours every panel, node and group, and is saved with the workflow.

### Setup
**On RunPod:** deploy the Ghost AI template from the RunPod link you received. ComfyUI, this node pack, the workflows and every model below are installed for you on the first start. The rest of this section is for installing it yourself.

**ComfyUI v0.46.4 or v0.49.0** (both tested with this workflow; skip v0.47.0, it breaks the 27B prompt enhancer), a **24 GB GPU** (a take takes about 2 minutes there at 16 MP), 64 GB+ RAM, and the custom node pack **ComfyUI-GhostAI** (copy it into `ComfyUI/custom_nodes/` and restart ComfyUI). The pack needs a few Python packages (`pip install -r ComfyUI-GhostAI/requirements.txt`: OpenCV, MediaPipe, Ultralytics, scikit-image) and the face detector `face_yolov8m.pt` ([Bingsu/adetailer](https://huggingface.co/Bingsu/adetailer/resolve/main/face_yolov8m.pt)) in `models/ultralytics/bbox/`. For face detection: `ultralytics` (comes with Impact Subpack) and `models/ultralytics/bbox/face_yolov8m.pt`. Optional, for measuring the head angle: `mediapipe`.

| Model · [Comfy-Org/MiniMax-H3-Image](https://huggingface.co/Comfy-Org/MiniMax-H3-Image) | Folder | Size |
|---|---|---|
| [minimax_h3_image_pruned_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors) | `models/diffusion_models` | 21 GB |
| [qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors) | `models/text_encoders` | 15.7 GB |
| [qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors) (prompt enhancer) | `models/text_encoders` | 17.3 GB |
| [minimax_h3_image_vae_fp16.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/vae/minimax_h3_image_vae_fp16.safetensors) | `models/vae` | 1.2 GB |

**Realism (recommended):** [MMH3-RealismSlider-V1.safetensors](https://civitai.com/models/3014078/mmh3-realism-slider) (alcaitiff, Civitai) → `models/loras` (3 MB). Without it everything still works, with slightly glossier skin.

### License
[MiniMax H3 Image Community License](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/LICENSE). Adults only; use only AI-generated characters, and only use photos and reference pictures you have the rights to.
