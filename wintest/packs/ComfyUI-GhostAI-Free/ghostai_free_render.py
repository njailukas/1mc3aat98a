"""GhostAI Free: H3's conditioning (the character's angles as references) and the character's hair and marks in words."""
import os
import re


import folder_paths
import nodes


# ---- the H3 passes
def h3_cond(clip, vae, prompt, w, h, pics):
    from comfy_extras.nodes_minimax_h3 import MiniMaxH3ImageConditioning
    out = MiniMaxH3ImageConditioning.execute(clip=clip, prompt=prompt, width=w, height=h, vae=vae,
                                             images={f"image_{i}": p for i, p in enumerate(pics)})
    positive, latent = out[0], out[1]
    return positive, nodes.ConditioningZeroOut().zero_out(positive)[0], latent


def hair_line(hair):
    hair = re.sub(r"^(the|this)?\s*(woman|man|person|girl|guy)\s+(has|wears|is wearing)\s+", "", hair or "", flags=re.I)
    return (f"Their hair is their own, as in the reference shots: {hair.rstrip('.')}; not the hair of anyone in the other "
            "pictures, whatever the pose does with it.") if hair else ""


def marks_line(marks):
    return (f"Their skin is exactly as in the reference shots, with every mark in the same place: {marks.rstrip('.')}. "
            "These marks are part of who they are and stay clearly visible in any light; they are not makeup.") if marks else ""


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
