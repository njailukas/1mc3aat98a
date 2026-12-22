## Ghost H3 · Character Sheet

Turns one character into a **reference sheet**: 14 angles (face and body from every side, a 3/4 back view to each side included) and 8 expressions, all made from your two front photos. Render them one by one or press **Generate all**; regenerate any you don't like. Rendered with **MiniMax H3 Image**.

### Quick start
1. **Characters ▾** (top left) → **New character**, and type a name next to it (or let it name itself, see below).
2. Click the two tiles at the top: upload the **Face front** (a front headshot, e.g. from *Ghost H3 Face Builder*) and the **Body front** (a front full-body shot, e.g. from *Ghost H3 Body Builder*).
3. Glasses, a braid or piercings in the face front are kept in every angle on their own (see *Always keep*). Anything else (a tattoo, a detail it keeps dropping)? Write it in **Always keep** (next to the page tabs), e.g. *small tattoo on the left wrist*.
4. Press **Generate all**: every angle renders one after another, or click any **glowing tile** to render just that one.
5. Open an angle to check it: don't like it? **Regenerate** it until you do. Every render is used as soon as it's done, there's nothing to confirm.
6. Switch to the **Expressions** page and do the same for the expressions.

The sheet is saved as soon as you upload the first front. *Ghost H3 Content Generator* then uses the angles and expressions to keep your character the same in every photo.

### The Angles page
The angles grow down from your two uploads like roots. A glowing tile is ready to render; a faded tile with a lock still needs something first (hover it to see what).
- **Profiles** and **Face 3/4s** need only the face front.
- **Back of head** needs both profiles rendered: it rebuilds the hairstyle from the two side views. After that it's separate: regenerating a profile or a 3/4 doesn't blank it.
- **Face 3/4 back left / right** and **3/4 back left / right** (either side of the backs) turn on from the back toward each side, so the sheet (and a LoRA) has every angle. Each needs its back first (Back of head / Back) and the side it turns toward (the profile or side view on that side); only a new back blanks them.
- **Body angles** (3/4, side, back) need only the body front. They're cut just below the chin: no head is drawn, so the hair can't come out wrong there. Hair that hangs below the chin (over the shoulders, down the back) stays in the picture.

Every angle faces inward: the *right* angles sit on the left of the tree and the *left* angles on the right, so the two profiles look at each other.

### The Expressions page
8 common expressions: *Soft smile, Big smile, Laughing, Smirk, Pout, Sultry, Surprised, Tongue out*. Each one needs only the face front, so they can be rendered any time. Same framing, light and hairstyle as the face front (tied-up hair stays tied up); only the face moves, kept natural, with every mark on the skin in its place. Regenerate any that don't really look like your character: the Content Generator uses them whenever a photo (or a note) calls for that expression, and they're the expression part of a LoRA dataset.

**Hair lock** (on by default, the switch under the face front): H3 redraws the whole picture for an expression and now and then restyles the hair on the way. With the hair lock, only the **face** (from just above the eyebrows down to the chin) is taken from the render and put onto the face front's own hair, hairline, ears, neck and backdrop, so the hairstyle can't change. If the head in a render is held too differently from the face front (a laugh with the head thrown back), the lock steps aside for that one and the render is kept as it is; the expression's big view says so. Switch it off to get the whole render.

### Always keep
H3 sometimes leaves out things that make your character who they are: glasses vanish in a profile, a braid comes out as loose hair from behind.
- **On its own:** with the first render, the face front is read once (by the 27B prompt enhancer, about a minute and a half) for what's worn on the face and head (glasses, earrings, piercings, a hat, hair clips) and how the hair is tied if it is (a braid, a ponytail, a bun). That shows next to **Always keep** as *kept from the face front: …* and goes into every angle and expression. Loose hair and a bare face give nothing, and nothing is added. A new face front is read again.
- **Your own details:** write anything else in **Always keep** (next to the page tabs), the way you'd say them: *round black glasses, one long thick braid, small silver nose ring*. They go into every angle and expression of this character, from the next render on, and are saved with the character.
- Only write what the character really has: H3 draws whatever is named.
- The body angles are cut below the chin, so glasses or earrings in the notes don't bring a head back there; a braid or a tattoo shows where it is in frame.
- Already rendered angles don't change: regenerate the ones that are missing a detail.

### Generate all
- **Angles page:** **Generate all faces** renders the blank face angles (profiles, 3/4s, back of head); **Generate all** renders every blank angle, faces first, then bodies. Each one is used as soon as it's done, so the next one can be built from it. Regenerate any you don't like afterwards.
- **Expressions page:** **Generate all** renders every blank expression. Regenerate any you don't like.
- Angles you've already rendered are left as they are. Before it starts, a window lists what will be rendered.
- While it runs, the header shows how far it is (*3 of 14*), the next angles say *In the queue*, and **Stop after this one** lets the current angle finish and cancels the rest. You can switch tabs, workflows or even reload the page: the renders sit in ComfyUI's queue and carry on.

### Working with one angle
Click an angle to open it big:
- **Render / Regenerate**, **Upload image** (use your own image for this angle), **Download**.
- **Fix for this render** (above the buttons): something still off? Say what to fix, e.g. *she wears her glasses* or *the braid hangs down the middle of the back*, and press Regenerate (or Enter). It's added to the next render of this angle only, on top of **Always keep**.
- **Compare**: pick any other image or an earlier version of this angle, then drag the slider.
- **Versions ▾**: nothing is ever overwritten. Every earlier image of the angle is listed there; click one to use it again, or the bin icon (click twice) to delete it.

While an angle renders, light flows down the lines into it from the images it's built from, and the tile shows how far it is. One render runs at a time. Regenerating an angle or replacing an upload asks first, because the angles built from it go blank again (ready to re-render); going back to an earlier version brings them back.

### How it stays consistent
- **One side stays one side.** Each profile is built from its own half of the face front, mirrored, so a birthmark, scar, mole or parting stays on its side. Only the face is mirrored, never the hair, so a braid or hair worn over one shoulder stays where it is.
- **Both profiles get the same nose and chin.** Once one profile is rendered, the other one also gets its outline (only the front edge of the face, as a flat shape), so the nose, lips and chin match.
- **Direction check.** If a profile or 3/4 comes out facing the wrong way, it's rendered again with a new seed (up to 2 times).
- **Every regenerate is a new take.** H3 follows the references so closely that a new seed alone barely changes a turned head, so each render of a 3/4 angle also gets its own turn (35–55°), head tilt and gaze.
- **Hair and clothes stay put.** The hair is styled exactly as in the face front, side for side. Face angles keep the clothing (or none) of the face front, body angles the outfit of the body front.

### Characters
- **Characters ▾** lists your saved characters: click one to load it, or the bin icon to delete one (it asks first). The name field next to it renames the character (type, then Enter).
- **Auto-name:** when both front files carry the same name (*Mia Front.png* and *Mia Body Front.png*), a new sheet names itself *Mia*. A name you typed is never changed.
- **View sheet** shows the assembled sheet (uploads, rendered angles and expressions); **Download all** saves every image of the character as a zip (with its captions).

### Captions for a LoRA
In **View sheet**, type your **Trigger word** (e.g. *M1ra*; it's filled in from the character's LoRA dataset when there is one) and press **Generate captions**: the 27B enhancer writes a training caption for every image of the sheet, the same way the Content Generator does for its dataset (the trigger word first, then the shot, pose, expression, clothes, place and light, never who the person is). About 10–20 seconds per image. **Captions** shows them next to each image; click one to edit it. They're saved as `<angle>.txt` next to the images, go into **Download all**, and the Content Generator's **Download dataset** uses them for the sheet's images.

### Where it's saved
`ComfyUI/output/characters/<name>/`: one PNG per angle (`face_profile_left.png`, `body_back.png` …, expressions as `expr_soft_smile.png` …) with its caption (`.txt`) once captions are made, `sheet.png`, `versions/` (every earlier image) and `character.json` (seeds, rendered angles, what each angle was built from). Every render also shows up in ComfyUI's **Assets** panel, and stays there after you regenerate the angle (it points at the copy in `versions/`). On RunPod it's kept for your next session only if you use a network volume; without one, use **Download all** before you terminate the pod. A deleted character is moved to `output/characters_deleted/`, so it can still be recovered.

### Theme
The **GhostAI Workflow** card (top left) shows the workflow's name (click to rename) and a **Theme** button: *Ghost*, *Dune*, *Amethyst*, *Ocean* or *Moss*. A theme recolours every panel, node and group, and is saved with the workflow.

### Setup
**The models (MODELS, left, under the read-me)** are ComfyUI's own loader nodes, so you can see and change them: **H3 model** (Load Diffusion Model; a LoRA loader can go between it and the sheet), **Text encoder** (Load CLIP, type *minimax*), **VAE** (Load VAE), and the **Photo reader** (Load CLIP, the 27B prompt enhancer): it reads what the character wears on the face and how the hair is tied from the face front, once per character, and writes the captions. It is only loaded when one of those is needed. Workflows saved with the older one-box *H3 models* loader get these four loaders on load, set to the same files.

**On RunPod:** deploy the Ghost AI template from the RunPod link you received. ComfyUI, this node pack, the workflows and every model below are installed for you on the first start. The rest of this section is for installing it yourself.

**ComfyUI v0.46.4** (tested; v0.49.0 works too for the 27B prompt enhancer the other workflows use; skip v0.47.0, it breaks that enhancer), a **24 GB GPU**, 64 GB+ RAM, and the custom node pack **ComfyUI-GhostAI** (copy it into `ComfyUI/custom_nodes/` and restart ComfyUI). The pack needs a few Python packages (`pip install -r ComfyUI-GhostAI/requirements.txt`: OpenCV, MediaPipe, Ultralytics, scikit-image) and the face detector `face_yolov8m.pt` ([Bingsu/adetailer](https://huggingface.co/Bingsu/adetailer/resolve/main/face_yolov8m.pt)) in `models/ultralytics/bbox/`.

| Model · [Comfy-Org/MiniMax-H3-Image](https://huggingface.co/Comfy-Org/MiniMax-H3-Image) | Folder | Size |
|---|---|---|
| [minimax_h3_image_pruned_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors) | `models/diffusion_models` | 21 GB |
| [qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors) | `models/text_encoders` | 15.7 GB |
| [minimax_h3_image_vae_fp16.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/vae/minimax_h3_image_vae_fp16.safetensors) | `models/vae` | 1.2 GB |
| [qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main/text_encoders/qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors) (Photo reader: what is worn on the face, and captions) | `models/text_encoders` | 17.3 GB |

### License
[MiniMax H3 Image Community License](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/LICENSE). Adults only; use only AI-generated characters.
