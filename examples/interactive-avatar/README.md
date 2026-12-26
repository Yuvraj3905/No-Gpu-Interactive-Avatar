# Interactive photorealistic avatar (no GPU needed to play)

A GPU is used once, to render the avatar into `public/baked/*.pack` (about 10 MB
per emotion). Playback only draws images on a 2D canvas in main memory: no
WebGL or WebGPU.

The packs are not in git. After a fresh clone, create them first with `pnpm bake`
(see below).

## Run

```bash
pip install edge-tts && python tts-server.py   # voice; sends text to Microsoft's online service
ollama pull llama3.2:1b && ollama serve        # local chat model
pnpm dev                                       # http://localhost:5173
```

## Re-create the avatar (needs a GPU, a few minutes)

`pnpm bake` opens a page that renders every emotion and writes the packs. Head
motion, emotions and mouth shapes are set in `bake/config.js`. The input is
`../splat-demo/avatar.ply`, a trained GaussianAvatars head, and its FLAME shape
from `avatar-animated.lca`. `bake/solve_expressions.py` regenerates
`bake/expressions.json`.

`bake/static_offset.bin` is the person's own per-vertex shape correction. The
converter used it but did not save it, so it was recovered from the splat
positions stored in `avatar.lca`. Without it the ears tear and the hair is
flattened. A new avatar needs its own (`static_offset` in `flame_param.npz`).

Some parts are retouched because the capture lacks them: ear outline
(`rig.js`), eyelids and pupils (`eyes.js`), backdrop fringe (`splat-renderer.js`).

To use a different person, replace those two inputs with their trained avatar.
Training is a separate step: see `docs/photorealistic-avatar-requirements.md`.

## Two avatars

- `http://localhost:5173/` shows Alex, the 3D head described above.
- `http://localhost:5173/?avatar=maya` shows Maya, an AI-generated person who does
  not exist. The page title says so; keep that label if you show Maya to others.

Maya comes from one generated portrait. The scripts are in `bake/maya/`:

1. `face.sh <seed> <out.png>` creates a portrait with Z-Image-Turbo through
   stable-diffusion.cpp. The prompt describes nobody real.
2. `bake_she.py out/<mood>.pack` animates it with LivePortrait: 96 head poses, each
   with mouth shapes and blinks. Moods are listed in `she.py`. Finished poses are
   kept, so it can be stopped and restarted. Set `LP_CODE` to the LivePortrait code.
3. `densify.py <mood>...` adds in-between mouth shapes (16 become 36). No GPU needed.
   The `glance_*` packs, used while thinking, skip this step.

Copy the packs to `public/baked/maya/`. Model files, the portrait and the packs are
not in git. On a 3 GB GTX 1050 a speaking mood takes about 30 minutes.

LivePortrait's code and weights are MIT, but its default InsightFace detector is for
non-commercial use only. These scripts do not use it. Keep it that way, and never use a photo of a
real person without their permission.

## Licence warning

The teeth mesh follows GaussianAvatars code (CC BY-NC-SA 4.0, non-commercial),
and FLAME has its own licence. The sample head is identical to
"subject 306" from the GaussianAvatars repo, published for non-commercial use. Confirm all three before any commercial use.
