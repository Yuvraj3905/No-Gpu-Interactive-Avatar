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

## Licence warning

The teeth mesh follows GaussianAvatars code (CC BY-NC-SA 4.0, non-commercial),
and FLAME has its own licence. The sample head is identical to
"subject 306" from the GaussianAvatars repo, published for non-commercial use. Confirm all three before any commercial use.
