/** Everything that defines the baked avatar. Change here, then re-run the bake. */
export const SIZE = 1024
/** Render at this multiple of SIZE, then scale down for clean edges. */
export const SUPERSAMPLE = 2
/** Fixed studio camera. focal is a fraction of the frame size. */
export const CAMERA = { pos: [0, 0.004, 1.1], focal: 2.95 }

/** Backdrop colours, centre to corner. */
export const BACKDROP = ['#59616b', '#3b424b', '#20242a']

/** Seamless head-motion loop. Every term completes whole cycles, so the last pose meets the first. */
export const POSES = 96
export const POSES_PER_SECOND = 12
export function headPose(i) {
  const a = (i / POSES) * Math.PI * 2
  const pitch = 0.02 * Math.sin(a + 0.6) + 0.014 * Math.sin(2 * a + 2.1) + 0.004 * Math.sin(5 * a)
  const yaw = 0.055 * Math.sin(a) + 0.02 * Math.sin(2 * a + 1.3) + 0.006 * Math.sin(3 * a + 0.4)
  const roll = 0.014 * Math.sin(a + 2.4) + 0.008 * Math.sin(2 * a)
  return [pitch, yaw, roll]
}

/** Mouth grid: rows = lip shape, columns = jaw opening. The last cell is pressed lips (m, b, p). */
export const SHAPES = [{ round: 0.9 }, {}, { wide: 0.75 }]
export const OPEN = [0, 0.25, 0.5, 0.75, 1]
export const JAW_MAX = 0.17
export const BLINKS = [0.2, 0.4, 0.6, 0.8, 1]

/** x mixes solved expressions, lid is the resting eyelid height, gaze is [pitch, yaw] added to eye contact.
 * lips scales the speech lip shapes for emotions that already stretch the mouth. */
export const EMOTIONS = {
  neutral: { x: { smile: 0.18 }, lid: 0.1 },
  happy: { x: { smile: 1.55, browUp: 0.2 }, lid: 0.25, jaw: 0.02, lips: { wide: 0.25 } },
  sad: { x: { frown: 1.35, browSad: 2 }, lid: 0.12, tilt: [0.055, 0, 0.02], lips: { round: 0.7 } },
  surprised: { x: { browUp: 0.95 }, jaw: 0.03 },
  thinking: { x: { browDown: 0.4, press: 0.3 }, lid: 0.12, gaze: [-0.07, 0.1], tilt: [0, 0.03, 0.03] },
  angry: { x: { browDown: 3, press: 0.9, frown: 0.7 }, lid: 0.08, tilt: [0.025, 0, 0], lips: { round: 0.6 } },
}

/** Layer crops, centred on a head-tracked anchor. Written for a 640 px frame and scaled to SIZE. */
const crop = (w, h, dx, dy) => { const k = SIZE / 640 * CAMERA.focal / 3.3, even = (v) => Math.round(v * k / 2) * 2; return { w: even(w), h: even(h), dx: Math.round(dx * k), dy: Math.round(dy * k) } }
/** Tall enough to hold the chin when the jaw is fully open. */
export const MOUTH = crop(256, 240, 0, 38)
export const EYES = crop(232, 72, 0, 0)
/** Head-space points the crops follow. */
export const MOUTH_ANCHOR = [0, -0.045, 0.054]
export const EYES_ANCHOR = [0, 0.023, 0.035]
