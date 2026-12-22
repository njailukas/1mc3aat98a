## Ghost H3 · Body Builder

Builds your character's **full body** (women and men) around their face, then lets you **fine-tune it with edits**. Rendered with **MiniMax H3 Image**. It's step 2 of the Ghost H3 workflows: Face → Body → Character Sheet → Content.

### Quick start
1. Pick **Woman** or **Man** in the header.
2. **Character:** drop the headshot from *Ghost H3 Face Builder* (front-facing, clear face). Face, hair, eye colour and skin tone come from it.
3. **Body:** in **Create**, click a label on the body outline and pick a value (or leave it on *Auto*).
4. Press **Run**. The takes appear in the **Gallery** (and in ComfyUI's **Assets** panel): download the one you like.

That image is the **Body front** for *Ghost H3 Character Sheet*.

### Create
- **Name:** comes from the headshot's file name (*Mia Front.png* → *Mia*; the header shows it under *Saved as*), and results are saved as *Mia Body Front.png* (then *Mia Body Front 2.png* …; nothing is overwritten). To change the name, rename the headshot file. A file without a name (*ComfyUI_00001_.png*) saves as *Character Body Front.png*.
- **Body:** click a label on the outline (height, build (slim to plus-size), bust or chest, shoulders, arms, waist, stomach, hips, glutes, thighs) and pick a value; *Auto* leaves it to the model. The outline changes shape to show your choices. Anything else goes in the box below it.
- **Height** turns into proportions (leg length, torso, head size); the cm values are a guide, since a studio shot on its own has nothing to measure against.
- **Outfit** (empty = plain black underwear), **Notes** (tattoos, a tan …), **Frame** (9:16 or 3:4, 8 MP) and **Generations** (1–4 takes).
- The shot is always a relaxed, front-facing studio pose on a plain light-grey wall and floor in soft daylight, like a real, unretouched photo: sharp face, hair and body edges, smooth matte skin.

### Edit
1. In the Gallery, hover a take and press **Edit this** (or switch to **Edit** and upload an image). Edits are saved under the same name.
2. In **What to change**, write it in your own words: *make her hips a little wider*, *give him broader shoulders*, *change the underwear to white*. Say how much: *slightly*, *a light tan*.
3. Optional: drop a **Reference** photo of exactly what you want (a tattoo, an outfit or one piece of clothing, a hairstyle …) and say what to take and where: *add the tattoo from the reference to her right thigh*, *dress her in the jacket from the reference*. Only that comes over; the person stays the same.
4. Press **Run**. Everything you didn't mention (face, hair, pose, clothes, background, light) stays the same.
5. **Keep Detail** (automatic) keeps the untouched parts pixel-exact, so there are no ghosted edges and no texture drift, even after several edits, and the edit comes back at the full size of the original. Colour changes you asked for (a tan) stay. **Compare** in the Gallery shows a before/after slider.

Good to know: the body choices are written as comparisons (*hips wider than her shoulders*), which the model follows best; very extreme bodies still come out a little softened. The body text goes **straight to H3**, without the 27B prompt enhancer (it made bodies generic). The exact prompt is in **Final prompt sent to H3**.

**Models:** the loader nodes sit in the **MODELS** group at the bottom left (model, text encoder, VAE, prompt enhancer). Pick another file in a loader to use a different version of a model.

### Theme
The **GhostAI Workflow** card (top left) shows the workflow's name (click to rename) and a **Theme** button: *Ghost*, *Dune*, *Amethyst*, *Ocean* or *Moss*. A theme recolours every panel, node and group, and is saved with the workflow.

### Setup
**On RunPod:** deploy the Ghost AI template from the RunPod link you received. ComfyUI, this node pack, the workflows and every model below are installed for you on the first start. The rest of this section is for installing it yourself.

**ComfyUI v0.46.4** (tested), a **24 GB GPU**, 64 GB+ RAM, and the custom node pack **ComfyUI-GhostAI** (copy it into `ComfyUI/custom_nodes/` and restart ComfyUI). The pack needs a few Python packages (`pip install -r ComfyUI-GhostAI/requirements.txt`: OpenCV, MediaPipe, Ultralytics, scikit-image) and the face detector `face_yolov8m.pt` ([Bingsu/adetailer](https://huggingface.co/Bingsu/adetailer/resolve/main/face_yolov8m.pt)) in `models/ultralytics/bbox/`.

| Model · [Comfy-Org/MiniMax-H3-Image](https://huggingface.co/Comfy-Org/MiniMax-H3-Image) | Folder | Size |
|---|---|---|
| [minimax_h3_image_pruned_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors) | `models/diffusion_models` | 21 GB |
| [qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors) | `models/text_encoders` | 15.7 GB |
| [minimax_h3_image_vae_fp16.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/vae/minimax_h3_image_vae_fp16.safetensors) | `models/vae` | 1.2 GB |
| [qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors) (only if you switch the enhancer back on) | `models/text_encoders` | 17.3 GB |

### License
[MiniMax H3 Image Community License](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/LICENSE). Adults only; use only AI-generated characters.
