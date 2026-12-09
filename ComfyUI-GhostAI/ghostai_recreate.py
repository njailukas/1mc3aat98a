"""GhostAI Content Generator, From image: the photo is rebuilt FROM SCRATCH with your character, never swapped.

  1. Read     the 27B prompt enhancer studies the photo in extreme detail (camera, composition, pose limb by limb,
              expression and how much of it, every piece of clothing, the place in layers, the light, the image look),
              never the person.
  2. Build    MiniMax H3 renders a brand-new image at its native ~4 MP from that description, with 2-3 of the
              character's angles as references and the character's hair in words, plus a pose guide: the photo with
              the person replaced by a flat grey figure of their outline (pose, size in the frame, head size, light).
              Nothing of the person's pixels is used.

Tested and dropped (2026-12-03): img2img from the photo + face pass + SeedVR2 upscale. The face pass pasted a
studio-lit face and SeedVR2 over-sharpened, which made results look AI; the plain 4 MP H3 render looks like a real
phone photo. The helpers stay below for reference.
"""
import math
import os
import random
import re

import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFilter

import comfy.model_management
import comfy.utils
import folder_paths
import nodes

RENDER_AREA = 1448 * 1448    # ~2 MP: the img2img render
FACE_AREA = 1024 * 1024
FINAL_AREA = 2048 * 2048     # ~4 MP after the upscale
FACE_SPAN = 3.0              # head crop = this many face sizes (hair, hands near the face, neck)
H3 = {"steps": 6, "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple"}


def denoise_for(closeness):
    """Closeness 0..100 -> img2img denoise 0.85..0.55 (100 = closest to the photo)."""
    return round(0.85 - 0.30 * max(0, min(100, closeness)) / 100, 3)


FACE_PROMPT = ("Replace the person in <Picture 1> with the person from <Picture 2>: their face, facial features, eyes "
               "and skin. Keep the head angle, head tilt, facial expression and gaze, the hands, the hair, the clothes, "
               "the light and the background exactly as in <Picture 1>.")
LOOK = ("It looks like a real, candid, unedited phone photo, exactly like the original: natural, true-to-life colours "
        "and white balance, gentle contrast, real ambient light. The skin is smooth, matte and natural at a normal "
        "viewing distance, pores barely visible, no shine or sheen; the eyes are natural, not glowing, not extra bright "
        "or saturated; natural lashes; ordinary phone-camera image quality with soft, natural detail and a little "
        "softness toward the edges. No HDR, no over-sharpening or halos, no glow, no airbrushing, no beauty filter, no "
        "cinematic colour grade, no studio, CGI or stock-photo look. Phone-camera depth of field: the background stays "
        "mostly in focus, no creamy portrait-lens blur unless described. In sunlight the face is lit like the rest of "
        "the scene, never brighter, never washed out.")
SECTIONS = (("camera", "Camera"), ("composition", "Composition"), ("pose", "Pose"), ("expression", "Facial expression"),
            ("outfit", "Outfit"), ("background", "Setting"), ("lighting", "Lighting"), ("look", "Image look"),
            ("others", "Other people"))
DEEP_TASK = """<Picture 1> is a real photo. A new photo will be made that recreates it as exactly as possible, but with a DIFFERENT person in it. The image model will never see <Picture 1>: everything it should reproduce must be in your words. Study it in extreme detail, like a photographer, stylist and set designer briefing a reshoot.

Never describe who the main person is: no face shape, facial features, eye colour, skin tone, freckles, marks, tattoos, hair colour, hairstyle, hair length, age, ethnicity or body size. Tattoos belong to that person, not to the photo: never mention them anywhere, not even as part of the outfit or the pose. Everything else carries over and must be described precisely: the pose, the expression, the clothes, the place, the light and the camera.

Sides: always say both the person's own side and where it is in the image, e.g. "her right hand (on the left of the image)". Describe only what you can actually see; read text or logos only when clearly legible, otherwise just say there is a logo. Use concrete positions (top third, centre, lower left corner, at chin height) and rough angles and distances.

Return one JSON object with these keys (all strings, each as long as it needs to be):
"framing": "face" (head and shoulders), "upper body" (to the waist or hips) or "full body" (to the knees or further),
"head": the head direction, one of: front, three-quarter left, profile left, three-quarter right, profile right, back (left/right = where the nose points in the image),
"body": the torso direction, same words,
"camera": the kind of photo (phone selfie with the front camera, mirror selfie, rear phone camera held by someone else, tripod, professional camera ...), the camera height and angle (eye level, from slightly below, from above, how much), the distance, the lens look (wide phone lens with slight distortion at the edges, normal, telephoto compression), the orientation and aspect, the depth of field and what is sharp or soft (a phone photo keeps most of the background in focus; mention background blur only when it is clearly visible, and say how strong),
"composition": exactly where the person sits in the frame (left/right/centre, how much of the height they fill), where the top of the head and the frame edges are, what the crop cuts off at each edge, the empty space around them, the horizon line and other strong lines,
"pose": the full body pose limb by limb: head tilt and turn, neck, shoulders (level or raised, which one forward), torso lean and twist, each upper arm, elbow bend, forearm and wrist, each hand (where exactly it is, what it touches or holds, fingers spread, curled or straight), hips (tilt, which one higher), each leg (bent or straight, where the knee points), the feet (planted, on tiptoe, crossed, turned in or out) and where the weight rests; sitting/standing/lying and on what,
"expression": start with the expression's everyday name when it has one (winking, sticking the tongue out, pouting, duck face, smirking, laughing, soft smile, neutral, sultry ...), then exactly how much of each feature shows and moves (for example only the tip of the tongue touching the upper lip, a slight closed-mouth smile, lips gently pushed forward; never exaggerate), each eye (open, half-closed, closed: which one by its side), the gaze (an eye looking at the lens is "looking into the camera", even from a low or high angle; else where it looks), eyebrows, mouth, lips, teeth, tongue, and the mood,
"outfit": every piece of clothing, footwear and jewellery from head to toe: the garment type, exact colour, material and its texture (matte nylon, ribbed knit, glossy leather, sheer mesh ...), fit, length, cut, closures, logos and text, seams, and how the fabric folds, stretches or creases in this pose ("nothing" if none); bare skin and tattoos are not part of the outfit: leave them out,
"background": the place in layers: what is directly behind the person, the middle ground and the far background, every notable object, plant, building, piece of furniture or landscape feature with its position in the frame, its colour, material and condition, the sky and weather, the floor or ground surface, and what is in focus or blurred,
"lighting": plain physical facts like a gaffer's notes, no adjectives of mood or beauty: each light source and the time of day; for the sun, how high it is and where it is (in front of the person, behind them, to their left or right, using both their side and the image side); hard (crisp shadows) or soft (overcast, shade, window); the colour temperature in plain words (neutral daylight, slightly warm, cool shade); how the FACE is lit (fully lit, half in shadow, in shade while the background is sunny, squinting into the sun) and where the shadows fall on the face, body, clothes and ground; how bright the face is compared with the background; never use words like vibrant, glowing, golden, cinematic, dramatic, radiant, luminous or magical unless they are literally true,
"look": the image quality and colour exactly as captured: white balance, saturation, contrast, exposure, highlight and shadow detail, sharpness, noise, compression, filters or editing, and whether it looks like an unedited phone photo; a real photo never looks HDR, glossy, over-sharpened or airbrushed unless <Picture 1> does,
"others": other people in the image, where they are and what they do ("" if none)."""

def snap(w, h, area, mult=32):
    k = math.sqrt(area / (w * h))
    return max(mult, round(w * k / mult) * mult), max(mult, round(h * k / mult) * mult)


def to_pil(t):
    return Image.fromarray(np.clip(t[0].cpu().numpy() * 255.0, 0, 255).astype(np.uint8))


def from_pil(im):
    return torch.from_numpy(np.asarray(im.convert("RGB"), dtype=np.float32) / 255.0)[None,]


def resize(t, w, h):
    return comfy.utils.common_upscale(t.movedim(-1, 1), w, h, "lanczos", "disabled").movedim(1, -1).clamp(0, 1)


def have(folder, name):
    return name in folder_paths.get_filename_list(folder)


# ---- the H3 passes
def h3_cond(clip, vae, prompt, w, h, pics):
    from comfy_extras.nodes_minimax_h3 import MiniMaxH3ImageConditioning
    out = MiniMaxH3ImageConditioning.execute(clip=clip, prompt=prompt, width=w, height=h, vae=vae,
                                             images={f"image_{i}": p for i, p in enumerate(pics)})
    positive, latent = out[0], out[1]
    return positive, nodes.ConditioningZeroOut().zero_out(positive)[0], latent


def h3_sample(model, vae, cond, seed):
    positive, negative, latent = cond
    s = nodes.common_ksampler(model, seed, H3["steps"], H3["cfg"], H3["sampler_name"], H3["scheduler"],
                              positive, negative, latent, denoise=1.0)[0]
    return nodes.VAEDecode().decode(vae, s)[0][:1]


# ---- face pass helpers
def head_crop(pil, box):
    """Square crop around the head (x1, y1, x2, y2): FACE_SPAN face sizes, at most the frame's short side."""
    W, H = pil.size
    x1, y1, x2, y2 = box
    fw, fh = x2 - x1, y2 - y1
    side = min(FACE_SPAN * max(fw, fh), min(W, H))
    cx, cy = (x1 + x2) / 2, y1 + 0.45 * fh
    a, b = int(max(0, min(W - side, cx - side / 2))), int(max(0, min(H - side, cy - side / 2)))
    return a, b, int(min(W, a + side)), int(min(H, b + side))


def face_mask(size):
    """Feathered ellipse filling the head crop. It must reach well past the jaw: where the face meets hands or a collar
    the swap often draws a thin dark contour, and a small face-only mask lets it show through its soft edge."""
    cw, ch = size
    m = Image.new("L", (cw, ch), 0)
    ix, iy = 0.05 * cw, 0.05 * ch
    ImageDraw.Draw(m).ellipse((ix, iy, cw - ix, ch - iy), fill=255)
    return np.asarray(m.filter(ImageFilter.GaussianBlur(max(2, 0.07 * min(cw, ch))))).astype(np.float32) / 255


def lab_match(src, ref, m, k=0.5):
    """Move src's LAB mean/std half way to ref's inside the mask (the new face may differ on purpose, e.g. a mark)."""
    import cv2
    s = cv2.cvtColor(src, cv2.COLOR_RGB2LAB).astype(np.float32)
    r = cv2.cvtColor(ref, cv2.COLOR_RGB2LAB).astype(np.float32)
    sel = m > 0.5
    if sel.sum() < 50:
        return src
    for c in range(3):
        sm, ss = s[..., c][sel].mean(), s[..., c][sel].std() + 1e-6
        rm, rs = r[..., c][sel].mean(), r[..., c][sel].std() + 1e-6
        s[..., c] = (s[..., c] - sm) * (1 + k * (rs / ss - 1)) + sm + k * (rm - sm)
    return cv2.cvtColor(np.clip(s, 0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB)


# ---- tagged "swap parts" photos: (what the enhancer describes, does H3 see it, what of its person is hidden, section)
TAGS = {
    "outfit": ("every piece of clothing, footwear and jewellery the main person wears: garment types, colours, materials, "
               "patterns, cut, length and small details; only the clothes, never the body wearing them: no body shape, "
               "size, build, curves, bust, waist, hips, legs or how slim or full the person is", True, "head", "outfit"),
    "background": ("the place: setting, objects, furniture, colours, depth, time of day (ignore any person)", True, "head", "background"),
    "pose": ("the exact body pose: head, torso, arms, hands, legs and feet, weight, body angle to the camera", True, "head", "pose"),
    "expression": ("the facial expression only: eyes, gaze, eyebrows, mouth, lips, teeth, tongue, head tilt, mood", False, None, "expression"),
    "hair": ("the hairstyle and hair colour: cut, length, parting, texture, how it is worn, colour", True, "face", None),
    "accessories": ("accessories only: jewellery, glasses, hats, bags, phone, nails, other items worn or held", True, "face", None),
    "lighting": ("the lighting only: light sources, direction, hardness, colour temperature, shadows, mood", True, "head", "lighting"),
    "custom": ("what the user asks for in their note", True, "head", None),
}
TAG_LABEL = {"outfit": "Outfit", "background": "Setting", "pose": "Pose", "expression": "Facial expression",
             "hair": "Hairstyle and hair colour", "accessories": "Accessories", "lighting": "Lighting", "custom": "Custom"}


LIGHT_REF = True     # also show H3 the photo itself (person's head hidden) so it sees the real light
TONE_MATCH = 0.4     # after rendering, move the result's overall colour/contrast this far toward the photo (0 = off)
SOFTEN = re.compile(r"\b(vibrant|vivid|glowing|glow|golden|cinematic|dramatic|radiant|luminous|magical|stunning|"
                    r"shimmering|dazzling|lush|rich)\s*", re.I)


def plain(text):
    """Strip mood words from the lighting/look reads: H3 takes them literally and overdoes the light."""
    return re.sub(r"\s{2,}", " ", SOFTEN.sub("", text or "")).strip()


def light_ref_line(n):
    return (f"<Picture {n}> is the original photo with the person covered by a grey blot. Take from it ONLY the "
            "light, the colour and the place: where the sun or light comes from, how hard it is, the shadows on the "
            "ground and around, the white balance and the exposure, and match them exactly. The person is drawn from "
            f"the description and the reference shots; never copy the grey blot or its shape from <Picture {n}>.")


def figure_line(n, pad=""):
    band = (f" The soft, blurred band at the {pad} of <Picture {n}> is only more of the same place, guessed: continue the "
            "setting there naturally, as sharp and detailed as the rest.") if pad else ""
    return (f"<Picture {n}> is the original photo with the person replaced by a flat grey figure. Recreate <Picture {n}> "
            "with this person: keep the place, the camera position and the light exactly as they are, and put the person "
            "where the grey figure is, in exactly its pose: the same position and size in the frame, the same head "
            "position, head tilt and head turn, the same shoulder line, the same arms, hands, legs and feet, the body "
            "leaning and twisting the same way. Their head is the size of the grey figure's head, never bigger. The grey "
            "figure only marks the pose and the size: their body shape comes from the reference shots (it may be slimmer "
            "or curvier than the figure), their hair is their own, and nothing grey is left in the new photo. Match the "
            f"light of <Picture {n}> exactly: where it comes from, how hard it is, the shadows, the white balance and the "
            "exposure." + band)


# Tattoos ("if my character doesn't have a tattoo but the reference image does, it must not end up on
# my character"). The 27B read put the photo person's tattoos into the outfit ("the skin is heavily tattooed ...", "black
# line tattoo on the right forearm") and H3 drew them on the character, 4/4. DEEP_TASK now leaves them out, and as a
# safety net every list item or sentence that mentions one is dropped here. The character's own tattoos still come from
# their reference shots and the "marks" words.
_TAT = re.compile(r"tatt?oo|\binked\b|\bsleeve tattoo", re.I)


def no_tattoos(text):
    """The text without any sentence part that mentions a tattoo (list items first, else the whole sentence)."""
    if not text or not _TAT.search(text):
        return text
    out = []
    for sent in re.split(r"(?<=[.!?])\s+", text.strip()):
        if not _TAT.search(sent):
            out.append(sent)
            continue
        end = sent[-1] if sent[-1] in ".!?" else "."
        parts = [x for x in re.split(r"[,;]\s+", sent.rstrip(".!?")) if not _TAT.search(x)]
        kept = ", ".join(parts).strip()
        if parts and len(kept) > 0.4 * len(sent):
            out.append(kept + end)
    return " ".join(out)


def recreate_prompt(d, char_nums, labels, refs, ref_nums, ref_text, notes, hair="", marks="", light_num=None,
                    figure=False, pad=""):
    """The H3 prompt: who (reference shots), then the photo section by section; tagged photos replace their section."""
    d = {k: no_tattoos(v) for k, v in dict(d).items()}
    ref_text = [no_tattoos(t) for t in ref_text]
    for k in ("lighting", "look"):
        d[k] = plain(d.get(k))
    P = " and ".join(f"<Picture {n}>" for n in char_nums)
    s = [f"{P} {'are reference shots' if len(char_nums) > 1 else 'is a reference shot'} of one person ({', '.join(labels)}). "
         "Use them only for who this person is: their face and facial features, eyes, skin and every mark on it, their "
         "hair (style, length, colour), and their body shape and proportions. Ignore the plain backdrop, the studio light, "
         f"the exposure and the clothes in {P}: the person is lit ONLY by the light of the new scene, and their face "
         "gets exactly the same light as their body and the place around them (same direction, same shadows, same "
         "brightness, same colour), never the even, bright, front-facing light of the reference shots.",
         "A real photograph of this person that recreates the following photo exactly:"]
    over = {}
    for r, n, t in zip(refs, ref_nums, ref_text):
        sec = TAGS[r["tag"]][3]
        src = f" exactly as in <Picture {n}>" if n else ""
        line = f"{TAG_LABEL[r['tag']]}{src}" + (f": {t}" if t else "") + (f" ({r['note']})" if r.get("note") and r["tag"] != "custom" else "")
        if r["tag"] == "custom":
            line = f"From <Picture {n}> take {r.get('note') or 'what it shows'}" + (f": {t}" if t else "") + ". Never take the face of anyone in it"
        if r["tag"] == "hair":
            line += ". This replaces the hair of the reference shots; keep their own face"
        if r["tag"] == "outfit" and n:   # the outfit photo's body leaked into the character
            line = (line.rstrip(".") + f". Only the clothes come from <Picture {n}>: the person wearing them there is "
                    "someone else with a different body. This person's body (height, build, weight, shoulders, bust, waist, "
                    "hips, thighs, legs and arms) comes only from the reference shots, never from "
                    f"<Picture {n}>; the clothes are fitted to this person's own body, so they may sit tighter or looser "
                    f"than in <Picture {n}>")
        over.setdefault(sec, []).append(line.rstrip(".") + ".")
    for key, lab in SECTIONS:
        if key in over:
            s += over.pop(key)
            continue
        v = (d.get(key) or "").strip()
        if not any(r["tag"] == "hair" for r in refs):
            v = no_hair(v)
        v = v.rstrip(".")
        if v:
            s.append(f"{lab}: {v}.")
    for lines in over.values():
        s += lines
    if notes:
        notes = notes[0].upper() + notes[1:]
        s.append(notes if notes.endswith((".", "!", "?")) else notes + ".")
    hair = re.sub(r"^(the|this)?\s*(woman|man|person|girl|guy)\s+(has|wears|is wearing)\s+", "", hair or "", flags=re.I)
    if hair and not any(r["tag"] == "hair" for r in refs):
        s.append(f"Their hair is their own, as in the reference shots: {hair.rstrip('.')}; not the hair of the person in "
                 "the original photo, whatever the pose does with it.")
    if marks:
        s.append(f"Their skin is exactly as in the reference shots, with every mark in the same place: {marks.rstrip('.')}. "
                 "These marks are part of who they are and stay clearly visible in any light; they are not makeup.")
    if light_num and not any(r["tag"] == "lighting" for r in refs):
        s.append(figure_line(light_num, pad) if figure else light_ref_line(light_num))
    s.append("Keep the place, the landscape, the clothes and the light as ordinary and true to the description as they "
             "are: never more dramatic, more scenic, more stylish or more polished than described.")
    s.append("Their face, hair and body are exactly those of the person in the reference shots. " + LOOK)
    return " ".join(x for x in s if x)


HAIR_WORDS = re.compile(r"\b(hair|hairs|haired|braid|braids|braided|plait|plaits|ponytail|pigtails?|bangs|"
                        r"curls?|tresses|updo|blonde?|brunette|redhead)\b", re.I)


def no_hair(text):
    """Drop every sentence about hair: the character's own hair is written out separately, and any hair the photo's
    description mentions (e.g. "a thick braid hangs over the shoulder") would be drawn on top of it."""
    parts = re.split(r"(?<=[.;!?])\s+", text or "")
    return " ".join(p for p in parts if not HAIR_WORDS.search(p)).strip()


def face_words(d):
    t = []
    if d.get("expression"):
        t.append(f"The facial expression is exactly the one in <Picture 1>: {d['expression'].rstrip('.')}.")
    return " ".join(t)


# realism LoRAs for H3 (public, Civitai), applied when the file is in models/loras: (file, strength, trigger)
REALISM_LORAS = [("MMH3-RealismSlider-V1.safetensors", 1.2, "")]


def realism(model, prompt):
    """Patch the model with the realism LoRAs that are installed; prepend their trigger words."""
    for name, strength, trigger in REALISM_LORAS:
        if have("loras", name):
            model = nodes.LoraLoaderModelOnly().load_lora_model_only(model, name, strength)[0]
            if trigger:
                prompt = f"{trigger}, {prompt}"
        else:
            print(f"[GhostAI] content: realism LoRA {name} not found in models/loras (optional), rendering without it")
    return model, prompt


def build(model, clip, vae, char_pics, w, h, extra_pics, prompt, generations, pbar=None, seeds=None):
    """From scratch: H3 text-to-image at w x h with the character angles (+ tagged photos) as references."""
    model, prompt = realism(model, prompt)
    positive, negative, latent = h3_cond(clip, vae, prompt, w, h, list(char_pics) + list(extra_pics))
    out = []
    for _ in range(generations):
        comfy.model_management.throw_exception_if_processing_interrupted()
        sd = seeds[_] if seeds else random.randint(0, 2**50)
        s = nodes.common_ksampler(model, sd, H3["steps"], H3["cfg"], H3["sampler_name"], H3["scheduler"],
                                  positive, negative, latent, denoise=1.0)[0]
        out.append(nodes.VAEDecode().decode(vae, s)[0][:1])
        if pbar:
            pbar.update(1)
    return torch.cat(out, 0)


# A frame of another shape ("a weird corner blur" when the frame differs from the photo). The pose
# guide used to be padded to the new shape with a blurred copy of its own edges, and H3 copied that blur into the
# corners. Now the shot is rendered at the photo's own shape first, then widened: the render sits in the middle of the
# new frame and H3 paints only the new strips (masked sampling, a soft overlap into the render so there is no seam).
EXTEND_FEATHER = 96   # px of the first render that are repainted along each new edge, fading in


def extend_line(where, background="", lighting=""):
    s = [f"<Picture 1> is a real photo. Make the same photo with the camera framed {where}: everything in <Picture 1> "
         "stays exactly as it is, the same person, pose, clothes, place, light and camera, and the frame shows more of "
         "the place around it, continuing every wall, floor, piece of furniture, object, body part and shadow naturally "
         "out to the edges. The new parts are as sharp, detailed and grainy as the rest, with the same light and colour: "
         "no blur, no vignette, no dark or faded corners, no border and no frame."]
    if background:
        s.append(f"The place: {background.rstrip('.')}.")
    if lighting:
        s.append(f"The light: {plain(lighting).rstrip('.')}.")
    s.append(LOOK)
    return " ".join(s)


def _paint_around(model, clip, vae, im, w, h, top, left, prompt, seed, ref=None):
    """im placed at (left, top) on a w x h frame; H3 paints everything around it (masked sampling, fading
    EXTEND_FEATHER px into im along every edge that gets new space). The patched model and prompt are passed in."""
    import cv2
    ih, iw = im.shape[1], im.shape[2]
    pads = (top, h - ih - top, left, w - iw - left)
    a = (im[0].cpu().numpy().clip(0, 1) * 255).astype(np.uint8)
    big = cv2.copyMakeBorder(a, *pads, cv2.BORDER_REFLECT_101)
    canvas = torch.from_numpy(big.astype(np.float32) / 255)[None]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.full((h, w), 1e9, np.float32)
    for pad, dist in zip(pads, (yy - top, top + ih - 1 - yy, xx - left, left + iw - 1 - xx)):
        if pad:
            d = np.minimum(d, dist)
    # outside the placed render d < 0 on at least one side
    outside = (yy < top) | (yy >= top + ih) | (xx < left) | (xx >= left + iw)
    m = np.clip(1 - d / EXTEND_FEATHER, 0, 1)
    m[outside] = 1
    positive, negative, _ = h3_cond(clip, vae, prompt, w, h, [ref if ref is not None else im])
    latent = {"samples": vae.encode(canvas[:, :, :, :3]), "noise_mask": torch.from_numpy(m)[None, None]}
    smp = nodes.common_ksampler(model, seed, H3["steps"], H3["cfg"], H3["sampler_name"], H3["scheduler"],
                                positive, negative, latent, denoise=1.0)[0]
    o = nodes.VAEDecode().decode(vae, smp)[0][:1]
    mm = torch.from_numpy(m)[None, :, :, None].to(o.device)
    return o * mm + canvas.to(o.device) * (1 - mm)   # the render's own pixels where nothing was repainted


def extend(model, clip, vae, imgs, w, h, prompt, seeds=None, pbar=None):
    """Each render (the photo's shape) widened to w x h: H3 paints only the strips the new frame adds."""
    model, prompt = realism(model, prompt)
    out = []
    for i in range(imgs.shape[0]):
        comfy.model_management.throw_exception_if_processing_interrupted()
        im = imgs[i:i + 1]
        sd = seeds[i] + 7 if seeds else random.randint(0, 2**50)
        out.append(_paint_around(model, clip, vae, im, w, h, (h - im.shape[1]) // 2, (w - im.shape[2]) // 2, prompt, sd))
        if pbar:
            pbar.update(1)
    return torch.cat(out, 0)


# Head size ("makes the head way too big"). Most takes match the photo's head size, but some come
# out zoomed in: on one selfie the face was 24.8% of the photo's height and 3 of 4 takes were 28-30%. Each take is
# measured; one whose face is more than HEAD_TOLERANCE bigger than the photo's is shrunk to the photo's size (at most to
# HEAD_MIN_SCALE), placed so the face sits where it does in the photo, and H3 paints the new space around it.
HEAD_TOLERANCE = 1.08
HEAD_MIN_SCALE = 0.78


def fit_head(model, clip, vae, imgs, photo_face, find_face, prompt, seeds=None):
    """photo_face: (face height / image height, face centre x / width, face centre y / height) in the photo.
    find_face(pil) -> (x1, y1, x2, y2) or None. Returns (images, [scale used per take])."""
    import torch.nn.functional as F
    patched, prompt = realism(model, prompt)
    out, used = [], []
    fr, fx, fy = photo_face
    for i in range(imgs.shape[0]):
        im = imgs[i:i + 1]
        h, w = im.shape[1], im.shape[2]
        box = find_face(to_pil(im))
        r = (box[3] - box[1]) / h if box else 0
        if not box or r <= fr * HEAD_TOLERANCE:
            out.append(im); used.append(1.0)
            continue
        comfy.model_management.throw_exception_if_processing_interrupted()
        k = max(HEAD_MIN_SCALE, fr / r)
        sw, sh = max(64, round(w * k)), max(64, round(h * k))
        small = F.interpolate(im.movedim(-1, 1), size=(sh, sw), mode="bicubic", antialias=True).movedim(1, -1).clamp(0, 1)
        cx, cy = (box[0] + box[2]) / 2 * k, (box[1] + box[3]) / 2 * k   # face centre in the small take
        left = int(min(max(round(fx * w - cx), 0), w - sw))
        top = int(min(max(round(fy * h - cy), 0), h - sh))
        sd = seeds[i] + 13 if seeds else random.randint(0, 2**50)
        out.append(_paint_around(patched, clip, vae, small, w, h, top, left, prompt, sd, ref=im))
        used.append(round(k, 3))
    return torch.cat(out, 0), used


def tone_match(imgs, scene, k=TONE_MATCH):
    """Move each result's overall LAB mean/contrast part of the way toward the photo's (global, gentle): pulls back
    over-saturated, over-contrasty or wrongly warm renders without touching the layout."""
    if not k:
        return imgs
    import cv2
    ref = np.asarray(to_pil(scene).convert("RGB").resize((256, 256)))
    r = cv2.cvtColor(ref, cv2.COLOR_RGB2LAB).astype(np.float32).reshape(-1, 3)
    rm, rs = r.mean(0), r.std(0) + 1e-6
    out = []
    for i in range(imgs.shape[0]):
        a = (imgs[i].cpu().numpy().clip(0, 1) * 255).astype(np.uint8)
        s = cv2.cvtColor(a, cv2.COLOR_RGB2LAB).astype(np.float32)
        small = cv2.resize(s, (256, 256)).reshape(-1, 3)
        sm, ss = small.mean(0), small.std(0) + 1e-6
        # contrast factor clamped, so a dark or busy photo can't flatten or blow up the render
        f = np.clip(1 + k * (rs / ss - 1), 0.8, 1.2)
        s = (s - sm) * f + sm + k * (rm - sm)
        b = cv2.cvtColor(np.clip(s, 0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB)
        out.append(torch.from_numpy(b.astype(np.float32) / 255))
    return torch.stack(out, 0)


def read_photo(pe_clip, scene, read_json, ref_intro="", ref_keys=""):
    """The deep description of the photo (+ ref1.. keys for tagged photos) as a dict of strings."""
    from comfy_extras.nodes_textgen import TextGenerateV2
    task = DEEP_TASK
    if ref_intro:
        task = task.replace("<Picture 1> is a real photo.", "<Picture 1> is a real photo. " + ref_intro, 1)
    if ref_keys:
        task = task.rstrip().rstrip(".") + ref_keys + "."
    out = TextGenerateV2.execute(
        clip=pe_clip, prompt=task, max_length=16384, thinking=True, use_default_template=True,
        system_prompt=("Reason in the thinking section first. The visible final content must be exactly one JSON object "
                       "with the keys asked for. Escape double quotes inside strings. Do not output text outside that object."),
        images={f"image{i + 1}": im for i, im in enumerate(scene)},
        sampling_mode={"sampling_mode": "on", "temperature": 0.6, "top_k": 20, "top_p": 0.95, "min_p": 0.0,
                       "repetition_penalty": 1.0, "presence_penalty": 0.0, "seed": random.randint(0, 2**31)})
    d = read_json(out[0])
    if not d:
        print(f"[GhostAI] content: could not read the enhancer's answer: {str(out[0])[:400]}")
    return {k: (v if isinstance(v, str) else str(v)) for k, v in d.items()}


PRONOUN = {"woman": "her", "man": "his"}


# ---- the character's hair in words (the photo's hair wins unless the character's hair is described), cached per face image
HAIR_TASK = ("Look at the person in <Picture 1>, for an image prompt. Return one JSON object with three keys: "
             "\"person\": \"woman\" or \"man\"; \"hair\": one sentence describing only their hair: the colour, the "
             "texture (straight, wavy, curly), the cut and the length named by where the ends fall (for example at the "
             "chin, at the shoulders, at the middle of the back), the parting and fringe, and how it is worn; \"marks\": "
             "every distinctive mark on the skin that is part of who they are (birthmarks, port-wine stains, vitiligo, "
             "scars, tattoos, prominent moles, freckles), each with its colour, size and exact place, naming the side as "
             "the PERSON'S OWN left or right (their right is on the left of the image when they face the camera), or "
             "\"none\". Never mention makeup.")

# The character's own tattoos ("make sure it works the other way around as well"). Read from the face
# shot alone, "marks" only had what shows on the face and neck: a test character's forearm and thigh tattoos were dropped
# in 4/4 renders while her collarbone script stayed. The body front now comes along as <Picture 2>.
BODY_MARKS = (" <Picture 2> is the same person's whole body: take the \"marks\" from both pictures, including every tattoo "
              "and mark on the arms, hands, legs, torso and back, each with its exact place and side.")


def character_words(pe_clip, face_ref, key, read_json, body_ref=None):
    """{"person": woman|man, "hair": one sentence} for the character, from the 27B enhancer, cached in
    user/ghostai_hair_cache.json by key (the face image's hash)."""
    import json
    path = os.path.join(folder_paths.get_user_directory(), "ghostai_hair_cache.json")
    try:
        cache = json.load(open(path))
    except (OSError, ValueError):
        cache = {}
    if isinstance(cache.get(key), dict) and cache[key].get("hair") and "marks" in cache[key]:
        return cache[key]
    from comfy_extras.nodes_textgen import TextGenerateV2
    task, images = HAIR_TASK, {"image1": face_ref}
    if body_ref is not None:   # tattoos and marks below the neck (see BODY_MARKS)
        task, images = HAIR_TASK + BODY_MARKS, {"image1": face_ref, "image2": body_ref}
    out = TextGenerateV2.execute(
        clip=pe_clip, prompt=task, max_length=4096, thinking=False, use_default_template=True,
        system_prompt="Answer with exactly one JSON object and nothing else.", images=images,
        sampling_mode={"sampling_mode": "on", "temperature": 0.3, "top_k": 20, "top_p": 0.95, "min_p": 0.0,
                       "repetition_penalty": 1.0, "presence_penalty": 0.0, "seed": 1})
    d = read_json(out[0])
    text = str(d.get("hair") or "").strip().rstrip(".")
    who = str(d.get("person") or "").strip().lower()
    if len(text) < 12:
        print(f"[GhostAI] content: could not describe the hair: {str(out[0])[:300]}")
        return {"person": "person", "hair": ""}
    marks = str(d.get("marks") or "").strip().rstrip(".")
    text = {"person": who if who in PRONOUN else "person", "hair": text,
            "marks": "" if marks.lower() in ("none", "no", "n/a", "") else marks}
    cache[key] = text
    try:
        json.dump(cache, open(path, "w"), indent=1)
    except OSError:
        pass
    return text


