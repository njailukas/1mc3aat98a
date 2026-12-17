#!/bin/bash
# Ghost AI · H3 Workflows: first-start setup for the RunPod template.
#
# The template runs this before the image's own /start.sh (runpod/comfyui, which starts SSH, JupyterLab, FileBrowser
# and ComfyUI). It:
#   1. sets ComfyUI to the tested version (v0.46.4) and installs the Python packages the node pack needs,
#   2. installs (or updates) the ComfyUI-GhostAI node pack and adds the 5 workflows (Face, Body, Character Sheet,
#      Content Generator = the LoRA dataset builder, Realism Upscaler),
#   3. downloads the models that are missing (about 76 GB, only on the first start),
#   4. hands over to /start.sh, which starts ComfyUI on port 8188.
# Everything lives under /workspace, so a pod stop/start keeps it and later starts take seconds.
# Log: /workspace/ghostai_setup.log
#
# Optional environment variables (set them in the template or when deploying):
#   GHOSTAI_UPDATE=0         don't update the node pack on start (default 1: get the latest fixes)
#   GHOSTAI_SKIP_MODELS=1    don't download models (e.g. you bring your own on a network volume)
#   CIVITAI_TOKEN=<key>      your free Civitai API key (civitai.com/user/account): needed for the Realism Upscaler's two
#                            Civitai models (Krea 2 Muse checkpoint, Realistic Snapshot LoRA). Without it everything else works.

set -uo pipefail

# The template shows CIVITAI_TOKEN with this placeholder so people see where the key goes: that is "no key yet"
[ "${CIVITAI_TOKEN:-}" = "paste-your-civitai-key-here" ] && CIVITAI_TOKEN=""

REPO_URL="${GHOSTAI_REPO:-https://github.com/njailukas/1mc3aat98a.git}"
REPO_BRANCH="${GHOSTAI_BRANCH:-main}"
COMFY_TAG="v0.46.4"
ROOT="/workspace/runpod-slim"
COMFY="$ROOT/ComfyUI"
SRC="$ROOT/ghostai-src"
LOG="/workspace/ghostai_setup.log"

mkdir -p "$ROOT"
exec 3>&1 4>&2                      # the console, for ComfyUI's own output later
exec > >(tee -a "$LOG") 2>&1
echo "=============================================="
echo " Ghost AI · H3 Workflows setup  ($(date -u '+%Y-%m-%d %H:%M UTC'))"
echo "=============================================="

hand_over() {
    echo "[ghostai] starting ComfyUI (the image's /start.sh) ..."
    exec 1>&3 2>&4
    exec /start.sh
}
trap 'echo "[ghostai] setup step failed (see above); starting ComfyUI anyway"; hand_over' ERR

# The venv folder the image's /start.sh uses: the same line, evaluated (COMFYUI_VENV_NAME is set by the image)
VENV_NAME=$(bash -c "$(grep -m1 '^VENV_NAME=' /start.sh); echo \"\$VENV_NAME\"" 2>/dev/null)
VENV_NAME="${VENV_NAME:-${COMFYUI_VENV_NAME:-.venv-cu128}}"
case "$VENV_NAME" in .venv*) ;; *) VENV_NAME=".venv-cu128" ;; esac
VENV="$COMFY/$VENV_NAME"
echo "[ghostai] Python environment: $VENV_NAME"

# ---- 1. ComfyUI v0.46.4 ------------------------------------------------------------------------------------------
if [ ! -d "$COMFY" ]; then
    echo "[ghostai] first start: copying ComfyUI from the image"
    cp -r /opt/comfyui-baked "$COMFY"
fi
if [ "$(cat "$COMFY/.ghostai-comfy-version" 2>/dev/null)" != "$COMFY_TAG" ]; then
    echo "[ghostai] setting ComfyUI to $COMFY_TAG"
    tmp=$(mktemp -d)
    curl -fsSL "https://github.com/comfyanonymous/ComfyUI/archive/refs/tags/${COMFY_TAG}.tar.gz" | tar xz -C "$tmp" --strip-components=1
    # core files only: models, input, output, user, custom nodes and the venv stay as they are
    rsync -a --delete \
        --exclude="/.runpod-bundle-version" --exclude="/.ghostai-comfy-version" --exclude="/.venv*" \
        --exclude="/models" --exclude="/input" --exclude="/output" --exclude="/user" \
        --exclude="/custom_nodes" --exclude="/extra_model_paths.yaml" --exclude="/.git" \
        "$tmp/" "$COMFY/"
    rm -rf "$tmp"
    NEED_PIP=1
fi
if [ ! -d "$VENV" ]; then
    echo "[ghostai] creating the Python environment"
    python3.12 -m venv --system-site-packages "$VENV"
    "$VENV/bin/python" -m ensurepip >/dev/null
    NEED_PIP=1
fi

# ---- 2. Node pack + workflows -----------------------------------------------------------------------------------
if [ ! -d "$SRC/.git" ]; then
    echo "[ghostai] downloading the GhostAI node pack"
    rm -rf "$SRC"
    git clone --depth 1 -b "$REPO_BRANCH" "$REPO_URL" "$SRC"
    NEED_PIP=1
elif [ "${GHOSTAI_UPDATE:-1}" = "1" ]; then
    echo "[ghostai] checking for node pack updates"
    old=$(git -C "$SRC" rev-parse HEAD)
    git -C "$SRC" remote set-url origin "$REPO_URL"
    git -C "$SRC" fetch --depth 1 origin "$REPO_BRANCH" && git -C "$SRC" reset --hard FETCH_HEAD >/dev/null
    [ "$old" != "$(git -C "$SRC" rev-parse HEAD)" ] && { echo "[ghostai] node pack updated"; NEED_PIP=1; }
fi
mkdir -p "$COMFY/custom_nodes/ComfyUI-GhostAI" "$COMFY/user/default/workflows"
rsync -a --delete --exclude="__pycache__" "$SRC/ComfyUI-GhostAI/" "$COMFY/custom_nodes/ComfyUI-GhostAI/"
# a fresh ComfyUI opens its Templates browser over everything: skip that intro (only when there are no settings yet)
[ -f "$COMFY/user/default/comfy.settings.json" ] || echo '{"Comfy.TutorialCompleted": true}' > "$COMFY/user/default/comfy.settings.json"
# Workflows: a copy you edited and saved is never overwritten. A copy that is still exactly what an earlier version of
# this setup installed (or that is missing) gets the new version, so updates reach everyone.
WFDIR="$COMFY/user/default/workflows"
LEGACY='1. Ghost H3 Face Builder.json|0c5fbf04bca7ec1aa96759c8875bd2ba5ff3dc52faea2bae15bf6cc45631ec03
1. Ghost H3 Face Builder.json|76c13f86241469e7a2cdfebc43447a11c926e30e50062a1bbbea40816e66b6f6
2. Ghost H3 Body Builder.json|20b32cd41c3a91cc87b81bc7a5c282afb4eb5227d20eadceaab1c94c1263b56c
2. Ghost H3 Body Builder.json|af75a75b221846a646c5f8a6225118490cb5f89038f4f892c267b94d51a4a42e
3. Ghost H3 Character Sheet.json|4d5f6171f1453dbb9b13cc1817ec5f766ebfe08e755512f03087c8e10f6cf7fc
3. Ghost H3 Character Sheet.json|da0cc93752392190da47f90af2b540926546254e721602126023aaeaf15293e9
3. Ghost H3 Character Sheet.json|fe8f25d22be67bb3eaac28039f2cf5740cf0bc530c5a1603194e9964c56193be
4. Ghost H3 Content Generator.json|68e6fa8aa3b406c604831ce427a1a303b7dcf08592393e4992f5f8735615dbc5
4. Ghost H3 Content Generator.json|974e4e4b2d793111f08e92fb635086c7e8eeb71c160d6341dc81809eae962017
4. Ghost H3 Content Generator.json|9e26ad266c92616556ee4b94ed72d32d8bf6a3107569c32b28c40f97e1a310cb
4. Ghost H3 Content Generator.json|eb8b77dd9f023e49f977f8cd1d6c34d9468cbefdf9fc8de67982aa4f3977a245'
for wf in "$SRC"/workflows/*.json; do
    name=$(basename "$wf"); dst="$WFDIR/$name"
    new=$(sha256sum "$wf" | cut -d' ' -f1)
    if [ ! -f "$dst" ]; then
        cp "$wf" "$dst"
        continue
    fi
    cur=$(sha256sum "$dst" | cut -d' ' -f1)
    [ "$cur" = "$new" ] && continue
    if printf '%s\n' "$LEGACY" | grep -qxF "$name|$cur" || grep -qxF "$cur  $name" "$WFDIR/.ghostai-shipped" 2>/dev/null; then
        cp "$wf" "$dst"
        echo "[ghostai] updated workflow: $name"
    else
        cp "$wf" "$WFDIR/${name%.json} (new version).json"
        echo "[ghostai] kept your edited '$name'; the new version is next to it as '${name%.json} (new version).json'"
    fi
done
( cd "$SRC/workflows" && sha256sum *.json ) > "$WFDIR/.ghostai-shipped"

if [ "${NEED_PIP:-0}" = "1" ] || [ ! -f "$VENV/.ghostai-pip-done" ]; then
    echo "[ghostai] installing Python packages (a few minutes on the first start)"
    # keep the image's PyTorch / CUDA build; everything else follows ComfyUI v0.46.4
    pins=$(mktemp)
    grep -E '^(torch|torchvision|torchaudio|triton|xformers)==' /opt/comfyui-runtime-constraints.txt > "$pins" 2>/dev/null || true
    PIP_CONSTRAINT="$pins" "$VENV/bin/python" -m pip install -q --disable-pip-version-check \
        -r "$COMFY/requirements.txt" -r "$COMFY/custom_nodes/ComfyUI-GhostAI/requirements.txt"
    rm -f "$pins"
    touch "$VENV/.ghostai-pip-done"
fi
echo "$COMFY_TAG" > "$COMFY/.ghostai-comfy-version"

# ---- 3. Models ---------------------------------------------------------------------------------------------------
HF="https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/main"
MODELS=(
    "diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors|$HF/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors"
    "text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors|$HF/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors"
    "text_encoders/qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors|$HF/text_encoders/qwen3.8_27b_minimax_h3_image_pe_w4a8_gptq.safetensors"
    "vae/minimax_h3_image_vae_fp16.safetensors|$HF/vae/minimax_h3_image_vae_fp16.safetensors"
    "ultralytics/bbox/face_yolov8m.pt|https://huggingface.co/Bingsu/adetailer/resolve/main/face_yolov8m.pt"
    "loras/MMH3-RealismSlider-V1.safetensors|https://civitai.com/api/download/models/3421124"
    # Realism Upscaler (Krea 2)
    "text_encoders/qwen3vl_4b_fp8_scaled.safetensors|https://huggingface.co/Comfy-Org/Qwen3-VL/resolve/main/text_encoders/qwen3vl_4b_fp8_scaled.safetensors"
    "vae/qwen_image_vae.safetensors|https://huggingface.co/Comfy-Org/Qwen-Image_ComfyUI/resolve/main/split_files/vae/qwen_image_vae.safetensors"
    "upscale_models/RealESRGAN_x2.pth|https://huggingface.co/fofr/comfyui/resolve/main/upscale_models/RealESRGAN_x2.pth"
)
# These two Civitai files need a (free) Civitai API key: set CIVITAI_TOKEN in the template or when deploying.
CIVITAI_MODELS=(
    "diffusion_models/Krea2/museByStableYogi_v35Int8Extended.safetensors|https://civitai.com/api/download/models/3258954?fileId=3142504"
    "loras/RealisticSnapshotKrea2V2.safetensors|https://civitai.com/api/download/models/3371723?fileId=3260432"
)
if [ -n "${CIVITAI_TOKEN:-}" ]; then
    MODELS+=("${CIVITAI_MODELS[@]}")
fi
fetch() {   # fetch <path under models/> <url>: resumable, the file only appears once it is complete
    local dst="$COMFY/models/$1" url="$2" auth=()
    [ -s "$dst" ] && return 0
    mkdir -p "$(dirname "$dst")"
    # the key goes in a header (never in the URL or the log) and only to Civitai
    case "$url" in https://civitai.com/*) [ -n "${CIVITAI_TOKEN:-}" ] && auth=(-H "Authorization: Bearer $CIVITAI_TOKEN") ;; esac
    for try in 1 2 3 4 5; do
        if curl -fL --retry 5 --retry-delay 5 -C - -s "${auth[@]}" -o "$dst.part" "$url"; then
            mv "$dst.part" "$dst"; echo "[ghostai]   done: $1 ($(du -h "$dst" | cut -f1))"; return 0
        fi
        echo "[ghostai]   retry $try: $1"; sleep 10
    done
    echo "[ghostai]   FAILED: $1 (download it by hand, see the README)"; return 1
}
if [ "${GHOSTAI_SKIP_MODELS:-0}" != "1" ]; then
    missing=0
    for m in "${MODELS[@]}"; do [ -s "$COMFY/models/${m%%|*}" ] || missing=$((missing + 1)); done
    if [ "$missing" -gt 0 ]; then
        echo "[ghostai] downloading $missing model file(s), about 76 GB on the first start (10-25 minutes)"
        free=$(df -BG --output=avail /workspace | tail -n 1 | tr -dc '0-9')
        [ "${free:-0}" -lt 85 ] && echo "[ghostai] WARNING: only ${free} GB free on /workspace; the models need about 76 GB"
        pids=()
        for m in "${MODELS[@]}"; do fetch "${m%%|*}" "${m#*|}" & pids+=($!); done
        for p in "${pids[@]}"; do wait "$p" || true; done
    fi
    echo "[ghostai] models ready"
    if [ -z "${CIVITAI_TOKEN:-}" ]; then
        for m in "${CIVITAI_MODELS[@]}"; do
            [ -s "$COMFY/models/${m%%|*}" ] || { echo "[ghostai] NOTE: the Realism Upscaler needs two Civitai models. Set CIVITAI_TOKEN (your free Civitai API key) in the template and restart the pod, or download them by hand (see the README)."; break; }
        done
    fi
fi

trap - ERR
echo "[ghostai] setup done. ComfyUI opens on port 8188 in a moment; the workflows are under Workflows."
hand_over
