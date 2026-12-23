"""GhostAI Content Generator: the photo reading and the H3 render it uses (the Rebuild, 2026-12-14).

  1. Read     the 27B prompt enhancer studies the photo (camera, framing, pose, expression, clothes, place, light),
              never the person (read_photo).
  2. Build    MiniMax H3 makes a whole new photo of the character from that description: the character's angles as
              references, their hair and marks in words, the photo as a pose and light guide with its person as a flat
              grey figure (build, with a re-render when the head comes out wrong: head_judge).

The character swap (the photo kept as the canvas, only its person painted again) was replaced by this Rebuild on
2026-12-14: a swap kept the photo person's build.
"""
import os
import random
import re

import numpy as np
import torch
from PIL import Image

import comfy.model_management
import comfy.utils
import folder_paths
import nodes

H3 = {"steps": 6, "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple"}
LOOK = ("It looks like a real, candid, unedited phone photo, exactly like the original: natural, true-to-life colours "
        "and white balance, gentle contrast, real ambient light. Real skin as the camera sees it at this distance: "
        "natural texture and fine pores, slightly uneven tone with a little natural redness, fine peach fuzz where the "
        "light grazes it, matte with a faint natural sheen on the nose and forehead; the eyes are natural, not glowing, "
        "not extra bright or saturated; natural lashes and brows, loose flyaway hairs; ordinary phone-camera image "
        "quality with a little fine sensor noise in the darker areas. No HDR, no over-sharpening or halos, no glow, no airbrushing, no beauty filter, no "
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
"head": the head direction, one of: front, three-quarter left, profile left, three-quarter right, profile right, three-quarter back left, three-quarter back right, back (left/right = where the nose points in the image; "three-quarter back" = seen from behind and to one side, the face turned away so only the edge of the cheek or jaw shows; "back" = straight from behind, no face at all),
"body": the torso direction, same words,
"camera": the kind of photo (phone selfie with the front camera, mirror selfie, rear phone camera held by someone else, tripod, professional camera ...), the camera height and angle (eye level, from slightly below, from above, how much), the distance, the lens look (wide phone lens with slight distortion at the edges, normal, telephoto compression), the orientation and aspect, the depth of field and what is sharp or soft (a phone photo keeps most of the background in focus; mention background blur only when it is clearly visible, and say how strong),
"composition": exactly where the person sits in the frame (left/right/centre, how much of the height they fill), where the top of the head and the frame edges are, what the crop cuts off at each edge, the empty space around them, the horizon line and other strong lines,
"pose": the full body pose limb by limb: head tilt and turn, neck, shoulders (level or raised, which one forward), torso lean and twist, each upper arm, elbow bend, forearm and wrist, each hand (where exactly it is, what it touches or holds, fingers spread, curled or straight), hips (tilt, which one higher), each leg (bent or straight, where the knee points), the feet (planted, on tiptoe, crossed, turned in or out) and where the weight rests; sitting/standing/lying and on what,
"expression": the face feature by feature, exactly as strong as it is (not weaker, not stronger), as if the reader must copy it muscle by muscle: the eyebrows (raised, level, inner ends lifted for a sad or pleading look, drawn together, furrowed, one higher: which), each eye (wide open, open, squinting, narrowed, half-closed, closed, winking: which one by its side), the gaze (an eye looking at the lens is "looking into the camera", even from a low or high angle; else where it looks), the nose (relaxed, or scrunched with wrinkles across the bridge), the cheeks (raised, puffed, sucked in), the corners of the mouth (turned up, level, turned DOWN, one side only: which), the lips (relaxed, pressed together, the lower lip pushed out and up against the upper lip while the corners pull down as in a sulky pout, both lips rounded and puckered forward like a kiss, parted, how full: a sulky pout and a kiss are opposites, the kiss puckers both lips into a ring, the sulky pout flattens them and pulls the corners down), how far the mouth is open and its shape (closed, slightly parted, small round "o", wide open, stretched), the teeth (none, upper only, both rows), the tongue (not visible, visible inside the mouth, sticking out past the lips: how far), the chin (relaxed, or pushed up and dimpled under a pushed-out lower lip), the jaw (relaxed, dropped), then the mood in a few words (sulky, unimpressed, playful, shocked, squinting into the sun, disgusted, cheeky ...). Look at each feature on its own before writing it, never guess it from the mood: write a feature as moved only when you can clearly see it move (a shocked face usually has RAISED brows and a smooth nose; say furrowed or scrunched only when the brows are clearly pulled down or the nose clearly wrinkled), and say "relaxed" for a feature that is not doing anything. Never call a face by a name it does not fully have: a sulky or sad pout (lower lip pushed out, corners down) is not a kiss or duck face; a tongue seen inside an open mouth is not sticking out; a squint against the sun is not a smile,
"expression_type": exactly one of: "soft smile" (closed-lip smile, corners up), "big smile" (smile showing teeth, not laughing), "laughing", "smirk" (one-sided closed smile), "kiss pout" (both lips rounded and pushed forward together like blowing a kiss or a duck face, nothing else unusual in the face), "sultry" (lowered lids, intense gaze, no smile), "surprised" (raised brows, wide eyes, mouth open in an "o" or wider: surprised or shocked), "tongue out" (the tongue clearly sticks out past the lips), "neutral" (relaxed face, no clear expression), or "other" (anything else, or any of these mixed with something more: sulky or sad pout, frown, scrunched nose, squinting, grimace, wink, disgust, crying, yelling, a kiss pout while squinting ...). When in doubt between a named type and "other", answer "other",
"outfit": every piece of clothing, footwear and jewellery from the neck down (anything on the head goes in "headwear"): the garment type, exact colour, material and its texture (matte nylon, ribbed knit, glossy leather, sheer mesh ...), whether it is opaque or see-through, fit, length (where exactly it ends), cut; for every top and dress exactly what holds it up and covers the shoulders and arms (thin spaghetti straps, wide straps, halter, strapless, off-the-shoulder, cap sleeves, short sleeves, long sleeves: look closely, a thin strap is not a sleeve) and the exact neckline; closures; any print, logo or text with its exact words (when legible), lettering style, colour, size and place on the garment; seams, and how the fabric folds, stretches or creases in this pose ("nothing" if none); bare skin and tattoos are not part of the outfit: leave them out,
"background": the place in layers: what is directly behind the person, the middle ground and the far background, every notable object, plant, building, piece of furniture or landscape feature with its position in the frame, its colour, material and condition, the sky and weather, the floor or ground surface, and what is in focus or blurred,
"lighting": plain physical facts like a gaffer's notes, no adjectives of mood or beauty: each light source and the time of day; for the sun, how high it is and where it is (in front of the person, behind them, to their left or right, using both their side and the image side); hard (crisp shadows) or soft (overcast, shade, window); the colour temperature in plain words (neutral daylight, slightly warm, cool shade); how the FACE is lit (fully lit, half in shadow, in shade while the background is sunny, squinting into the sun) and where the shadows fall on the face, body, clothes and ground; how bright the face is compared with the background; never use words like vibrant, glowing, golden, cinematic, dramatic, radiant, luminous or magical unless they are literally true,
"look": the image quality and colour exactly as captured: white balance, saturation, contrast, exposure, highlight and shadow detail, sharpness, noise, compression, filters or editing, and whether it looks like an unedited phone photo; a real photo never looks HDR, glossy, over-sharpened or airbrushed unless <Picture 1> does,
"headwear": anything worn on the head or over the hair (hat, cap, beanie, hood worn up, headscarf, head wrap, turban, bandana, headband, hair clips, sunglasses pushed up): what it is, its colour and pattern, how it is worn, any loose ends or tails and where they hang, and how much of the hair it covers ("" if none). Name it ONLY here: in every other key write "the head" or "the hair" instead of naming it,
"others": other people in the image, where they are and what they do ("" if none)."""


def to_pil(t):
    return Image.fromarray(np.clip(t[0].cpu().numpy() * 255.0, 0, 255).astype(np.uint8))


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


LIGHT_REF = True     # also show H3 the photo itself (person's head hidden) so it sees the real light
SOFTEN = re.compile(r"\b(vibrant|vivid|glowing|glow|golden|cinematic|dramatic|radiant|luminous|magical|stunning|"
                    r"shimmering|dazzling|lush|rich)\s*", re.I)


def plain(text):
    """Strip mood words from the lighting/look reads: H3 takes them literally and overdoes the light."""
    t = SOFTEN.sub("", text or "")
    t = re.sub(r"(,\s*(and\s+)?|\b(and|but)\s+)?[^.,;]*\b(is|are|looks|seems|appears)\s+(?=[,.;])", "", t)
    t = re.sub(r"^\s*[,;]\s*|(?<=[.;])\s*[,;]\s*", " ", t)
    t = re.sub(r"\s+([,.;])", r"\1", t)
    t = re.sub(r"(^|[.;]\s*)\.", r"\1", t)
    return re.sub(r"\s{2,}", " ", t).strip()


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


def who_line(char_nums, labels):
    """Who the person is: the character's reference shots (identity only, never their backdrop, light or clothes)."""
    P = " and ".join(f"<Picture {n}>" for n in char_nums)
    return (f"{P} {'are reference shots' if len(char_nums) > 1 else 'is a reference shot'} of one person ({', '.join(labels)}). "
            "Use them only for who this person is: their face and facial features, eyes, skin and every mark on it, their "
            "hair (style, length, colour), and their body shape and proportions. Ignore the plain backdrop, the studio light, "
            f"the exposure and the clothes in {P}: the person is lit ONLY by the light of the new scene, and their face "
            "gets exactly the same light as their body and the place around them (same direction, same shadows, same "
            "brightness, same colour), never the even, bright, front-facing light of the reference shots.")


def recreate_prompt(d, char_nums, labels, notes, hair="", marks="", light_num=None, figure=False, head="", keep="",
                    build=""):
    """The H3 prompt: who (reference shots), then the photo read section by section, the note, the character's own hair
    and marks, and the photo as a light / pose guide (<Picture light_num>)."""
    d = {k: no_tattoos(v) for k, v in dict(d).items()}
    for k in ("lighting", "look"):
        d[k] = plain(d.get(k))
    s = [who_line(char_nums, labels), "A real photograph of this person that recreates the following photo exactly:"]
    if build:  # said twice: here, before the photo's description pulls the body toward the person in the photo, and below
        s.insert(1, f"This person's body, as the reference shots show it: {build.rstrip('.')}.")
    for key, lab in SECTIONS:
        v = no_hair((d.get(key) or "").strip()).rstrip(".")
        if v:
            s.append(f"{lab}: {v}.")
    if head:
        s.append(head)
    if notes:
        notes = notes[0].upper() + notes[1:]
        s.append(notes if notes.endswith((".", "!", "?")) else notes + ".")
    hair = re.sub(r"^(the|this)?\s*(woman|man|person|girl|guy)\s+(has|wears|is wearing)\s+", "", hair or "", flags=re.I)
    if hair:
        s.append(f"Their hair is their own, as in the reference shots: {hair.rstrip('.')}; not the hair of the person in "
                 "the original photo, whatever the pose does with it.")
    if keep:  # what the Character Sheet keeps (glasses, piercings, tied hair, Always keep notes): part of who they are
        s.append(f"They always have, exactly as in the reference shots and in the same place: {keep.rstrip('.')}. This is "
                 "part of who they are, not part of the clothes, and it stays on in this photo too.")
    if build:  # the body in words (see character_build): from pictures alone H3 drifts to an average body
        s.append(f"Their body is their own, exactly as in the reference shots: {build.rstrip('.')}. It is never slimmer, "
                 "smaller or more average than in the reference shots, and it is not the body of the person in the "
                 "original photo. It has this size and shape inside the clothes described: the clothes stay exactly as "
                 "described and cover what they cover in the photo, and nothing is removed, opened, shortened or made "
                 "tighter to show the body.")
    if marks:
        s.append(f"Their skin is exactly as in the reference shots, with every mark in the same place: {marks.rstrip('.')}. "
                 "These marks are part of who they are and stay clearly visible in any light; they are not makeup.")
    if light_num:
        s.append(figure_line(light_num) if figure else light_ref_line(light_num))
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


# Said to H3 last: the pose and expression are the photo's, as described and as the grey figure shows.
POSE_KEEP = ("Their pose and facial expression are exactly as described, nothing changed and nothing exaggerated: the "
             "same head tilt and turn, the same gaze, the same mouth and eyes, the same position of the arms, hands, legs "
             "and feet, the same body angle, the same things held or touched. They wear exactly the clothes described, "
             "fitted to their own body.")


def build(model, clip, vae, char_pics, w, h, extra_pics, prompt, generations, pbar=None, seeds=None, judge=None,
          retries=0, tries=None, sampler=None):
    """From scratch: H3 text-to-image at w x h with the character angles (+ tagged photos) as references.
    judge(take) -> how far off a take is (0 = fine): an off take is rendered again with a new seed, at most `retries`
    times, and the closest take is kept. `tries` gets [renders made, how far off the kept take is] per take."""
    model, prompt = realism(model, prompt)
    positive, negative, latent = h3_cond(clip, vae, prompt, w, h, list(char_pics) + list(extra_pics))
    out = []
    for g in range(generations):
        best, n = None, 0
        for t in range(1 + (retries if judge else 0)):
            comfy.model_management.throw_exception_if_processing_interrupted()
            sd = seeds[g] + 101 * t if seeds else random.randint(0, 2**50)
            s = nodes.common_ksampler(model, sd, H3["steps"], H3["cfg"], sampler or H3["sampler_name"], H3["scheduler"],
                                      positive, negative, latent, denoise=1.0)[0]
            img = nodes.VAEDecode().decode(vae, s)[0][:1]
            off, n = (judge(img) if judge else 0.0), n + 1
            if best is None or off < best[0]:
                best = (off, img)
            if off <= 0:
                break
        out.append(best[1])
        if tries is not None:
            tries.append([n, round(best[0], 3)])
        if pbar:
            pbar.update(1)
    return torch.cat(out, 0)


# Head size. Most takes match the photo's head size, but some come out zoomed in (on one selfie the face was 24.8% of
# the photo's height and 3 of 4 takes were 28-30%). Shrinking such a take and letting H3 paint the new space around it
# (2026-12-07) sometimes painted a second head into the new strip above the real one, with a hard edge under it
# (2026-12-10). A take whose face is more than HEAD_TOLERANCE bigger than the photo's is now rendered again with a new
# seed (at most HEAD_RETRIES times) and the take with the closest head size is kept: always one clean, whole render.
# A re-render costs a whole take (~2 min at 16 MP), so only a clearly zoomed-in head (20%+ bigger than in the photo)
# is rendered again, once. With 8% and two retries (2026-12-10 test, no pose figure) every take was rendered 3 times.
HEAD_TOLERANCE = 1.2
HEAD_RETRIES = 1


def head_judge(photo_ratio, find_faces, need_face=False, near=None):
    """judge(take) for build(): how much bigger the take's face is than the photo's, past the tolerance (0 = fine).
    find_faces(pil) -> face boxes, biggest first. need_face (a character swap): a take with no face is off too (a swap
    sometimes painted the head as the wall behind it, 2026-12-10). near = (cx, cy, r) as shares of the width/height:
    only a face whose centre is within r of the photo's face counts (a mirror selfie's head merged into the door and a
    faint face found elsewhere let it pass, 2026-12-11)."""
    def judge(img):
        H, W = img.shape[1], img.shape[2]
        boxes = list(find_faces(to_pil(img)) or [])
        if near:
            cx, cy, r = near
            boxes = [b for b in boxes if (((b[0] + b[2]) / 2 / W - cx) ** 2 + ((b[1] + b[3]) / 2 / H - cy) ** 2) ** 0.5 <= r]
        if not boxes:
            return 1.0 if need_face else 0.0
        box = boxes[0]
        return max(0.0, (box[3] - box[1]) / H / photo_ratio - HEAD_TOLERANCE)
    return judge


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



# The character's body in words (2026-12-22). The body used to reach H3 only as reference pictures ("their body shape
# comes from the reference shots"), and a body that only comes from pictures drifts to an average one: the same
# character on the same photos kept a very large bust in one run and lost it in the next. Said in words (the Body
# Builder's own, which compare each part to the others) it held. Read once from the body front, cached like the hair.
BUILD_TASK = ("<Picture 1> is a full-body studio photo of one {n} in underwear. Describe ONLY the shape of the body. For each "
              "part below, pick the ONE option whose description fits what you see best, and answer with the option's name. "
              "Parts and options (each list goes from the smallest to the largest):\n{parts}\nLook at the real size of each "
              "part compared with the rest of the body: do not flatter and do not default to the middle option. Return one "
              "JSON object with exactly these keys: {keys}.")
# height: a studio shot has nothing to measure it against. stomach, glutes: the reader got them wrong (visible abs on a
# soft stomach), and words about them changed the clothes (first test: trousers left off, a dress opened)
BUILD_SKIP = ("height", "stomach", "glutes")


def character_build(pe_clip, body_ref, key, read_json, person="woman"):
    """The character's body as one line of words (the Body Builder's wording), from the 27B reader, cached in
    user/ghostai_hair_cache.json under key. "" when it cannot be read."""
    import json
    from .ghostai_body import BODY, describe_body
    sex = "man" if person == "man" else "woman"
    path = os.path.join(folder_paths.get_user_directory(), "ghostai_hair_cache.json")
    try:
        cache = json.load(open(path))
    except (OSError, ValueError):
        cache = {}
    if isinstance(cache.get(key), dict) and isinstance(cache[key].get("picks"), dict):
        return describe_body(cache[key]["picks"], "", sex) if cache[key]["picks"] else ""
    from comfy_extras.nodes_textgen import TextGenerateV2
    parts = {k: list(v) for k, v in BODY[sex].items() if k not in BUILD_SKIP}
    # the options with their descriptions: from the names alone the reader called a small bust "medium" (2026-12-22)
    task = BUILD_TASK.format(n=sex, keys=", ".join(f'"{k}"' for k in parts), parts="\n".join(
        f'"{k}":\n' + "\n".join(f'  - "{o}": {d}' for o, d in BODY[sex][k].items()) for k in parts))
    out = TextGenerateV2.execute(
        clip=pe_clip, prompt=task, max_length=4096, thinking=False, use_default_template=True,
        system_prompt="Answer with exactly one JSON object and nothing else.", images={"image1": body_ref},
        sampling_mode={"sampling_mode": "on", "temperature": 0.3, "top_k": 20, "top_p": 0.95, "min_p": 0.0,
                       "repetition_penalty": 1.0, "presence_penalty": 0.0, "seed": 1})
    d = read_json(out[0])
    picks = {k: str(d.get(k)).strip().lower() for k in parts if str(d.get(k)).strip().lower() in parts[k]} if isinstance(d, dict) else {}
    if len(picks) < 3:
        print(f"[GhostAI] content: could not read the body shape: {str(out[0])[:300]}")
        return ""
    text = describe_body(picks, "", sex)
    print(f"[GhostAI] content: body (from the body front): {picks}")
    cache[key] = {"picks": picks}
    try:
        json.dump(cache, open(path, "w"), indent=1)
    except OSError:
        pass
    return text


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
