/** Everything that defines the baked avatar. Change here, then re-run the bake. */
export const SIZE = 640
/** Fixed studio camera. focal is a fraction of the frame size. */
export const CAMERA = { pos: [0, -0.01, 1.1], focal: 3.3 }

/** Seamless head-motion loop. Every term completes whole cycles, so the last pose meets the first. */
export const POSES = 96
export const POSES_PER_SECOND = 12
export function headPose(i) {
  const a = (i / POSES) * Math.PI * 2
  const pitch = 0.016 * Math.sin(a + 0.6) + 0.012 * Math.sin(2 * a + 2.1) + 0.004 * Math.sin(5 * a)
  const yaw = 0.045 * Math.sin(a) + 0.018 * Math.sin(2 * a + 1.3) + 0.006 * Math.sin(3 * a + 0.4)
  const roll = 0.014 * Math.sin(a + 2.4) + 0.008 * Math.sin(2 * a)
  return [pitch, yaw, roll]
}

/** Mouth grid: rows = lip shape, columns = jaw opening. The last cell is pressed lips (m, b, p). */
export const SHAPES = [{ round: 0.9 }, {}, { wide: 0.75 }]
export const OPEN = [0, 0.25, 0.5, 0.75, 1]
export const JAW_MAX = 0.17
export const BLINKS = [0.35, 0.7, 1]

/** gaze is [pitch, yaw] in radians, added to eye contact with the camera. */
export const EMOTIONS = {
  neutral: { x: { smile: 0.1 } },
  happy: { x: { smile: 0.95, blink: 0.14, browUp: 0.15 } },
  sad: { x: { frown: 0.8, browSad: 0.9, blink: 0.12 }, tilt: [0.04, 0, 0] },
  surprised: { x: { browUp: 1.1, blink: -0.12 }, jaw: 0.03 },
  thinking: { x: { browDown: 0.5, press: 0.3, blink: 0.06 }, gaze: [-0.12, 0.16], tilt: [0, 0.03, 0.03] },
  angry: { x: { browDown: 1.2, press: 0.5, frown: 0.25, blink: 0.12 } },
}

/** Layer crops in pixels at SIZE, centred on a head-tracked anchor. */
export const MOUTH = { w: 256, h: 208, dx: 0, dy: 22 }
export const EYES = { w: 232, h: 72, dx: 0, dy: 0 }
