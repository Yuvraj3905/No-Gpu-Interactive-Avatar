import type { FLAMEAssets } from './types.js'

/**
 * Adds the teeth mesh that GaussianAvatars appends to FLAME (120 vertices, 168
 * faces), so splats trained on those faces can be placed. Geometry follows
 * add_teeth() in ShenhanQian/GaussianAvatars (CC BY-NC-SA 4.0, non-commercial).
 */
const LIP_UPPER = [1713, 1715, 1716, 1735, 1696, 1694, 1657, 3543, 2774, 2811, 2813, 2850, 2833, 2832, 2830]
const LIP_LOWER = [1576, 1577, 1773, 1774, 1795, 1802, 1865, 3503, 2948, 2905, 2898, 2881, 2880, 2713, 2712]
const N = 15

/** [y offset, z offset] in units of the mean lip gap, and the driving joint (1 neck, 2 jaw). */
const GROUPS: [number, number, number][] = [
  [2.1, -1.5, 1],   // 0   upper root
  [-2.1, -1.9, 2],  // 15  lower root
  [0.1, -1.5, 1],   // 30  upper edge
  [-0.1, -1.9, 2],  // 45  lower edge
  [2.1, -2.5, 1],   // 60  upper root, back
  [0.1, -2.5, 1],   // 75  upper edge, back
  [-2.1, -2.9, 2],  // 90  lower root, back
  [-0.1, -2.9, 2],  // 105 lower edge, back
]

/**
 * Two triangles per quad between rows a and b. The training mesh flips the
 * diagonal at the midline, and splat frames depend on exact vertex order.
 */
type Quad = (i: number) => [number, number, number][]

function strip(left: Quad, right: Quad): [number, number, number][] {
  const out: [number, number, number][] = []
  for (let i = 0; i < N - 1; i++) out.push(...(i < 7 ? left(i) : right(i)))
  return out
}

function teethFaces(): [number, number, number][] {
  const upper = [
    ...strip((i) => [[i, i + 31, i + 30], [i, i + 1, i + 31]], (i) => [[i, i + 1, i + 30], [i + 1, i + 31, i + 30]]),
    ...strip((i) => [[60 + i, 75 + i, 76 + i], [60 + i, 76 + i, 61 + i]], (i) => [[60 + i, 75 + i, 61 + i], [61 + i, 75 + i, 76 + i]]),
    ...strip((i) => [[75 + i, 30 + i, 76 + i], [76 + i, 30 + i, 31 + i]], (i) => [[75 + i, 30 + i, 31 + i], [75 + i, 31 + i, 76 + i]]),
  ]
  const lower = [
    ...strip((i) => [[45 + i, 46 + i, 15 + i], [46 + i, 16 + i, 15 + i]], (i) => [[45 + i, 16 + i, 15 + i], [45 + i, 46 + i, 16 + i]]),
    ...strip((i) => [[90 + i, 106 + i, 105 + i], [90 + i, 91 + i, 106 + i]], (i) => [[90 + i, 91 + i, 105 + i], [91 + i, 106 + i, 105 + i]]),
    ...strip((i) => [[105 + i, 106 + i, 45 + i], [106 + i, 46 + i, 45 + i]], (i) => [[105 + i, 46 + i, 45 + i], [105 + i, 106 + i, 46 + i]]),
  ]
  return [...upper, ...lower]
}

export function addTeeth(assets: FLAMEAssets): FLAMEAssets {
  const base = assets.vertexCount
  const count = base + GROUPS.length * N
  const grow = (src: Float32Array, per: number): Float32Array => {
    const out = new Float32Array(count * per)
    out.set(src)
    return out
  }
  const templateVertices = grow(assets.templateVertices, 3)
  const shapeDirs = grow(assets.shapeDirs, 900)
  const lbsWeights = grow(assets.lbsWeights, 5)

  const mid: number[][] = []
  let gap = 0
  let meanY = 0
  for (let i = 0; i < N; i++) {
    const u = LIP_UPPER[i]! * 3, l = LIP_LOWER[i]! * 3
    const t = assets.templateVertices
    gap += Math.hypot(t[u]! - t[l]!, t[u + 1]! - t[l + 1]!, t[u + 2]! - t[l + 2]!) / N
    const m = [0, 1, 2].map((c) => (t[u + c]! + t[l + c]!) / 2)
    meanY += m[1]! / N
    mid.push(m)
  }

  GROUPS.forEach(([dy, dz, joint], g) => {
    for (let i = 0; i < N; i++) {
      const v = base + g * N + i
      templateVertices[v * 3] = mid[i]![0]!
      templateVertices[v * 3 + 1] = meanY + dy * gap
      templateVertices[v * 3 + 2] = mid[i]![2]! + dz * gap
      lbsWeights[v * 5 + joint] = 1
      for (let k = 0; k < 900; k++) {
        shapeDirs[v * 900 + k] =
          (assets.shapeDirs[LIP_UPPER[i]! * 900 + k]! + assets.shapeDirs[LIP_LOWER[i]! * 900 + k]!) / 2
      }
    }
  })

  const extra = teethFaces()
  const faces = new Uint32Array(assets.faces.length + extra.length * 3)
  faces.set(assets.faces)
  extra.flat().forEach((v, i) => { faces[assets.faces.length + i] = v + base })

  return {
    ...assets,
    templateVertices,
    shapeDirs,
    exprDirs: grow(assets.exprDirs, 300),
    poseDirs: grow(assets.poseDirs, 108),
    lbsWeights,
    faces,
    vertexCount: count,
    faceCount: faces.length / 3,
  }
}
