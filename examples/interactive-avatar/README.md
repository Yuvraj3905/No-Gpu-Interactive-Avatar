# Interactive photorealistic avatar (no GPU needed to play)

A GPU is used once, to render the avatar into `public/baked/*.pack` (about 10 MB
per emotion). Playback only draws images on a 2D canvas in main memory: no
WebGL or WebGPU.

Maya's packs are in git (169 MB at full size, plus 32 MB and 22 MB for the two small sizes), so Maya runs right after a clone. Alex's packs are
not: create them first with `pnpm bake` (see below).

## Set up on a new computer

No GPU needed. Install [Node.js 20+](https://nodejs.org), [Python 3](https://python.org),
[Ollama](https://ollama.com) and [Git](https://git-scm.com), then:

```bash
git clone --branch feature/photoreal-cpu-avatar --single-branch https://github.com/Yuvraj3905/No-Gpu-Interactive-Avatar
cd No-Gpu-Interactive-Avatar
npx pnpm@9.15.4 install
pip install edge-tts
ollama pull llama3.2:1b
```

Start it with two terminals, both in `examples/interactive-avatar`. Ollama usually
starts by itself; if chat fails, run `ollama serve` in a third.

```bash
python tts-server.py            # terminal 1: voice
npx pnpm@9.15.4 dev             # terminal 2: app
```

Open http://localhost:5173/ in Edge or Chrome and allow the microphone.
An internet connection is needed for the voice.

## Things to try

- **A lighter chat model.** On a computer without a GPU the chat model takes the same processor that draws
  the face, so a large one makes her stutter. `ollama pull qwen2.5:0.5b` (400 MB) answers in a second or
  two and is used when installed. `?model=<name>` in the address picks any installed model.
- **Another voice.** `?voice=en-US-EmmaMultilingualNeural` picks any edge-tts voice (`edge-tts --list-voices`).
- **On a phone.** `npx pnpm@9.15.4 dev --host`, then open `http://<this computer's address>:5173/` on the
  same Wi-Fi. Typing works; the microphone needs HTTPS on anything but localhost.
- **Mixed moods.** In the browser console: `avatarController.setEmotion({ happy: 0.5 })` is a mild smile,
  `avatarController.setEmotion({ happy: 0.5, surprised: 0.5 })` is both at once. A phrase with words of two
  moods gets a mix by itself. Two packs at most, and Maya only: it needs the flow files. A mix that is held
  costs a morph on every frame; one mood at full strength costs nothing once it has arrived.
- **A nod.** `avatarController.playGesture('nod')`. She also nods when a reply opens by agreeing ("Yes", "Sure").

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

- `http://localhost:5173/` shows Maya, an AI-generated person who does not exist. The page title says so; keep that label if you show Maya to others.
- `http://localhost:5173/?avatar=alex` shows Alex, the 3D head described above. Needs
  Alex's packs from `pnpm bake`.

Maya comes from one generated portrait. The scripts are in `bake/maya/`:

1. `face.sh <seed> <out.png>` creates a portrait with Z-Image-Turbo through
   stable-diffusion.cpp. The prompt describes nobody real.
2. `bake_she.py out/<mood>.pack` animates it with LivePortrait: 96 head poses, each
   with mouth shapes and blinks. Moods are listed in `she.py`. Finished poses are
   kept, so it can be stopped and restarted. Set `LP_CODE` to the LivePortrait code.
3. `densify.py <mood>...` adds in-between mouth shapes (16 become 36). No GPU needed.
   The `glance_*` packs, used while thinking, skip this step. Run `slim.py out/glance_*.pack` on
   them instead: they never speak, and it drops their unused mouth shapes (18 MB becomes 9 MB each).
4. `flows.py <folder with the packs>` writes a `.flow` file beside every pack but neutral (2 MB in
   all, about 90 seconds, no GPU). It records how far each part of the face moves between neutral and
   that mood. The player uses it to slide brows and lips into place when the mood changes, instead of
   cutting behind a blink. Run it again whenever a pack changes. Without the files, set `morph: false`
   in `src/avatars.js`.

5. `resize.py <folder with the packs> <new folder> <size> --mouth-every 3` writes smaller copies for phones
   and slow computers, with their flow files (about a minute per size, no GPU). The 512 and 384 px sets
   in `public/baked/maya/512/` and `384/` were made this way. `--mouth-every 3` keeps mouth shapes for
   every third pose and the player borrows the nearest: they are 70% of a pack, and a neighbour's look
   the same. Add a new size to `sizes` in `src/avatars.js`.

The page does not download all of this. It reads a pack's list of poses, then fetches each pose's
images with an HTTP range request as the head gets near it, and it opens a mood only the first time
that mood is shown. A still picture shows after about 0.05 MB and she moves after about 0.15 MB.
When images are slow to arrive she turns back through the poses that have, instead of freezing.
The server must support range requests (Vite and CDNs do); one that does not still works, but sends
whole packs.

Everyone gets the 512 px packs: a quarter of the drawing work and a fifth of the download of 1024.
A device that reports little memory, few cores, a slow connection or data saving gets 384.
`?size=1024` asks for the originals. A device that takes long over a frame is given every second one.

Copy the packs to `public/baked/maya/`. The portrait used is `bake/maya/portrait.png`;
the scripts expect it at `faces/11.png`. Model files are not in git. On a 3 GB GTX 1050 a speaking mood takes about 30 minutes.

LivePortrait's code and weights are MIT, but its default InsightFace detector is for
non-commercial use only. These scripts do not use it. Keep it that way, and never use a photo of a
real person without their permission.

## Licence warning

The teeth mesh follows GaussianAvatars code (CC BY-NC-SA 4.0, non-commercial),
and FLAME has its own licence. The sample head is identical to
"subject 306" from the GaussianAvatars repo, published for non-commercial use. Confirm all three before any commercial use.
