# Photorealistic Avatar: Requirements and Hardware Notes

> **Status: Draft.** Figures marked *(from guide)* come from
> [`guide-creating-gaussian-splat-avatars.md`](./guide-creating-gaussian-splat-avatars.md)
> and have not been re-verified. Items marked *(unverified)* are estimates and
> must be tested before relying on them.

This document lists what is needed to produce and run a photorealistic
(Gaussian splat, FLAME-rigged) avatar with the SDK's `renderer: 'splat'` mode,
what already exists in this repo, and whether a low-end local GPU
(GTX 1050 class) can be used for training.

---

## 1. Summary

| Stage | Needs a GPU? | Where it runs |
|---|---|---|
| Record selfie video | No | Phone or webcam |
| Train the splat avatar | **Yes — NVIDIA CUDA, large VRAM** | Rented cloud GPU (recommended) |
| Convert output to `.lca` | No | Any machine with Python |
| Play back the avatar | Consumer GPU via browser (WebGPU/WebGL) | End-user browser |

"No GPU" in this project's name applies to **runtime** (no server-side
rendering). Creating a new avatar still requires one GPU training run per
person.

---

## 2. Required assets

Three asset sets are needed. Items 1 and 2 are created once and shared by all
avatars. Item 3 is created per person.

### 2.1 FLAME head model (one-time, ~25 MB)

- Source: `flame2023.pkl` from https://flame.is.tue.mpg.de/ (registration required).
- Convert to flat `.bin` files:

  ```bash
  pip install numpy scipy
  python scripts/extract_flame_bins.py flame2023.pkl examples/splat-demo/flame/
  ```

- Security: the converter uses `pickle`. Only load the `.pkl` downloaded
  directly from the official FLAME site.

Output files: `flame_template.bin`, `flame_shapedirs.bin`, `flame_exprdirs.bin`,
`flame_posedirs.bin`, `flame_lbs_weights.bin`, `flame_joints.bin`,
`flame_joint_parents.bin`, `flame_faces.bin`.

### 2.2 ARKit → FLAME mapping (one-time, ~28 KB)

```bash
git clone https://github.com/PeizhiYan/mediapipe-blendshapes-to-flame.git
python scripts/create_arkit_flame_mapping.py \
  mediapipe-blendshapes-to-flame/mediapipe_to_flame \
  examples/splat-demo/flame/
```

Output files: `arkit_to_flame_expr.bin`, `viseme_to_jaw.bin`,
`eye_to_flame_pose.bin`.

### 2.3 Trained Gaussian splat avatar (per person, `.lca`, ~3–9 MB)

Produced by training (Section 3) and converting (Section 4).

### 2.4 Current state in this repo

| Asset | Present | Location |
|---|---|---|
| FLAME `.bin` files | Yes | `examples/splat-demo/flame/` |
| Mapping `.bin` files | Yes | `examples/splat-demo/flame/` |
| Test avatars | Yes | `examples/splat-demo/avatar.lca`, `avatar-animated.lca` |

The splat demo has everything it needs to run:

```bash
pnpm build
cd examples/splat-demo && pnpm dev   # http://localhost:5173
```

---

## 3. Creating a new person's avatar

### 3.1 Record input video

- 1–2 minutes, 1080p minimum, landscape, phone at arm's length.
- Even, diffuse lighting; plain background (white or green).
- Slow head turns: left/right ~45°, up/down ~30°.
- Hold each expression 2–3 s: neutral, smile, frown, surprise, angry, pucker.
- Speak naturally for ~30 s to capture mouth shapes.
- Tie back loose hair (hair is the hardest region for splatting).

### 3.2 Train

| Method | GPU | Time | Approx. cost | Quality |
|---|---|---|---|---|
| FlashAvatar | RTX 3090 (24 GB) | ~15 min *(from guide)* | ~$0.10 *(from guide)* | Good |
| GaussianAvatars | A100 (40 GB) | ~12–24 h *(from guide)* | ~$10–14 *(from guide)* | Best |

Rental prices are from the original guide and may have changed. Check
Vast.ai / RunPod before budgeting.

Full commands for both methods are in
[`guide-creating-gaussian-splat-avatars.md`](./guide-creating-gaussian-splat-avatars.md#step-3-train-a-gaussian-splat-avatar).

Software pin used by both: `torch==2.0.1`, `torchvision==0.15.2`, CUDA 11.8
wheels (`cu118`), Python 3.10.

---

## 4. Convert to `.lca`

```bash
pip install plyfile
# Generic trained output:
python scripts/convert_to_lca.py \
  output/SUBJECT/point_cloud.ply \
  output/SUBJECT/flame_shape.npy \
  output/SUBJECT/binding.npz \
  examples/splat-demo/avatar.lca
# GaussianAvatars output:
python scripts/convert_ga_to_lca.py <data_dir> <flame.pkl> <output.lca>
```

---

## 5. Can a GTX 1050 be used for training?

**Short answer: not recommended. Use it for recording, conversion and
playback testing; rent a GPU for training.**

### 5.1 Constraints

| Factor | GTX 1050 / 1050 Ti | Impact |
|---|---|---|
| VRAM | 2 GB (some 3 GB) / 4 GB (Ti) | Main blocker |
| Architecture | Pascal, compute capability 6.1 | Supported by the pinned `torch 2.0.1+cu118` |
| Throughput | Far below RTX 3090 | Training time multiplies *(unverified factor)* |

- **GaussianAvatars:** will not fit. The guide lists A100 only.
- **FlashAvatar on 2–3 GB:** very likely to fail with out-of-memory *(unverified)*.
- **FlashAvatar on 4 GB (Ti):** may work at reduced resolution
  (`--resolution 256`, per the guide's troubleshooting), with lower output
  quality *(unverified)*. No published minimum VRAM was found.
- **PyTorch versions:** keep the `cu118` pin. Newer PyTorch builds targeting
  CUDA 12.8+ are reported to drop Pascal support *(unverified)*. Do not
  upgrade torch on this machine.

### 5.2 Check the card

Run on the target machine:

```bash
nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv
```

### 5.3 Decision

| `memory.total` | Recommendation |
|---|---|
| < 4 GB | Do not train locally. Rent an RTX 3090. |
| 4 GB | Optional experiment: FlashAvatar at `--resolution 256`. Fall back to rental on OOM. |

Given a rental cost of roughly $0.10 per FlashAvatar run *(from guide)*,
renting is usually cheaper than the time spent working around VRAM limits.

### 5.4 Good uses for the GTX 1050 machine

- Recording and trimming input video.
- Running conversion scripts (`convert_to_lca.py`, FLAME extraction).
- Testing browser playback on low-end hardware, which is the target
  runtime for this SDK.

---

## 6. Open issues and risks

1. **Neck pose disabled.** The head does not rotate during speech. Tracked
   at `packages/core/src/LowCostAvatar.ts:379` (camera-follows-head TODO).
2. **Lip-sync quality.** MFCC-based viseme extraction is a v0.2 TODO in
   `packages/core/src/audio/viseme-worklet.ts`.
3. **Large binaries in git.** ~194 MB of `.bin`, `.ply`, `.lca` and `.glb`
   files are tracked. Consider Git LFS or moving assets to a CDN/release.
4. **Licensing — repo is public.** FLAME-derived `.bin` files and test
   avatars are committed. Before further distribution or commercial use,
   confirm:
   - FLAME 2023 license terms allow redistribution of derived data
     (the guide states CC-BY-4.0; not re-verified).
   - License of any pretrained checkpoint or dataset subject used to
     produce `avatar.lca` / `avatar-animated.lca` (GaussianAvatars models
     and their training data may be research-only; not verified).

---

## 7. References

- FLAME: https://flame.is.tue.mpg.de/
- FlashAvatar: https://github.com/USTC3DV/FlashAvatar-code
- GaussianAvatars: https://github.com/ShenhanQian/GaussianAvatars
- MediaPipe → FLAME mapping: https://github.com/PeizhiYan/mediapipe-blendshapes-to-flame
- Full creation guide: [`guide-creating-gaussian-splat-avatars.md`](./guide-creating-gaussian-splat-avatars.md)
