import type { FLAMEAssets, FLAMEShape, FLAMEParams } from './types.js'

const NUM_SHAPE = 300
const NUM_EXPR = 100
/** 4 posed joints (neck, jaw, left eye, right eye) x 9 rotation-matrix entries */
const NUM_POSE = 36
const NUM_JOINTS = 5

/** FLAME joint order used by the lbs weight columns and the joints array. */
const NECK = 1
const JAW = 2
const LEFT_EYE = 3
const RIGHT_EYE = 4

/**
 * FLAME forward pass: shape + expression + pose correctives, then linear blend
 * skinning over the joint tree root -> neck -> { jaw, left eye, right eye }.
 */
export class FLAMEModel {
  private assets: FLAMEAssets
  private outputVertices: Float32Array
  private poseFeature = new Float32Array(NUM_POSE)
  private shapedVertices: Float32Array
  private shapedFor: Float32Array | null = null

  constructor(assets: FLAMEAssets) {
    this.assets = assets
    this.outputVertices = new Float32Array(assets.vertexCount * 3)
    this.shapedVertices = new Float32Array(assets.vertexCount * 3)
  }

  deform(shape: FLAMEShape, params: FLAMEParams): Float32Array {
    const { templateVertices, shapeDirs, exprDirs, poseDirs, vertexCount } = this.assets
    const out = this.outputVertices

    // Identity shape is constant per avatar, so only evaluate it once.
    if (this.shapedFor !== shape.params) {
      this.shapedVertices.set(templateVertices)
      this.addBlend(this.shapedVertices, shapeDirs, shape.params, NUM_SHAPE, vertexCount)
      this.shapedFor = shape.params
    }
    out.set(this.shapedVertices)
    this.addBlend(out, exprDirs, params.expression, NUM_EXPR, vertexCount)

    const neck = axisAngleToMatrix(params.neckPose, 0)
    const jaw = axisAngleToMatrix(params.jawPose, 0)
    const leftEye = axisAngleToMatrix(params.eyePose, 0)
    const rightEye = axisAngleToMatrix(params.eyePose, 3)

    // Pose correctives are driven by (R - I) of each posed joint, not axis-angle.
    const locals = [neck, jaw, leftEye, rightEye]
    for (let j = 0; j < 4; j++) {
      for (let k = 0; k < 9; k++) {
        this.poseFeature[j * 9 + k] = locals[j]![k]! - (k % 4 === 0 ? 1 : 0)
      }
    }
    this.addBlend(out, poseDirs, this.poseFeature, NUM_POSE, vertexCount)

    this.applySkinning(out, neck, jaw, leftEye, rightEye)
    return out
  }

  getFaces(): Uint32Array {
    return this.assets.faces
  }

  getFaceCount(): number {
    return this.assets.faceCount
  }

  getVertexCount(): number {
    return this.assets.vertexCount
  }

  /** Dirs layout: index = (v * 3 + c) * numWeights + i */
  private addBlend(
    out: Float32Array,
    dirs: Float32Array,
    weights: Float32Array,
    numWeights: number,
    vertexCount: number,
  ): void {
    const active: number[] = []
    for (let i = 0; i < numWeights; i++) {
      if (Math.abs(weights[i]!) >= 1e-7) active.push(i)
    }
    if (active.length === 0) return
    const n = vertexCount * 3
    for (let k = 0; k < n; k++) {
      const row = k * numWeights
      let sum = 0
      for (let a = 0; a < active.length; a++) {
        const i = active[a]!
        sum += dirs[row + i]! * weights[i]!
      }
      out[k]! += sum
    }
  }

  private applySkinning(
    out: Float32Array,
    neck: Float32Array,
    jaw: Float32Array,
    leftEye: Float32Array,
    rightEye: Float32Array,
  ): void {
    const { lbsWeights, joints, vertexCount } = this.assets
    const neckT = aroundJoint(neck, joints, NECK)
    // Column order matches the lbs weights. The root stays at rest.
    const transforms: Float32Array[] = [
      IDENTITY_3X4,
      neckT,
      compose(neckT, aroundJoint(jaw, joints, JAW)),
      compose(neckT, aroundJoint(leftEye, joints, LEFT_EYE)),
      compose(neckT, aroundJoint(rightEye, joints, RIGHT_EYE)),
    ]

    for (let v = 0; v < vertexCount; v++) {
      const x = out[v * 3]!, y = out[v * 3 + 1]!, z = out[v * 3 + 2]!
      let ox = 0, oy = 0, oz = 0, total = 0
      for (let j = 0; j < NUM_JOINTS; j++) {
        const w = lbsWeights[v * NUM_JOINTS + j]!
        if (w === 0) continue
        const t = transforms[j]!
        ox += w * (t[0]! * x + t[1]! * y + t[2]! * z + t[3]!)
        oy += w * (t[4]! * x + t[5]! * y + t[6]! * z + t[7]!)
        oz += w * (t[8]! * x + t[9]! * y + t[10]! * z + t[11]!)
        total += w
      }
      const rest = 1 - total
      out[v * 3] = ox + rest * x
      out[v * 3 + 1] = oy + rest * y
      out[v * 3 + 2] = oz + rest * z
    }
  }
}

const IDENTITY_3X4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0])

/** 3x4 transform rotating by `r` about the rest position of joint `j`. */
function aroundJoint(r: Float32Array, joints: Float32Array, j: number): Float32Array {
  const p = [joints[j * 3]!, joints[j * 3 + 1]!, joints[j * 3 + 2]!]
  const out = new Float32Array(12)
  for (let i = 0; i < 3; i++) {
    let t = p[i]!
    for (let k = 0; k < 3; k++) {
      out[i * 4 + k] = r[i * 3 + k]!
      t -= r[i * 3 + k]! * p[k]!
    }
    out[i * 4 + 3] = t
  }
  return out
}

function compose(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(12)
  for (let i = 0; i < 3; i++) {
    for (let k = 0; k < 4; k++) {
      let s = k === 3 ? a[i * 4 + 3]! : 0
      for (let m = 0; m < 3; m++) s += a[i * 4 + m]! * b[m * 4 + k]!
      out[i * 4 + k] = s
    }
  }
  return out
}

function axisAngleToMatrix(aa: Float32Array, o: number): Float32Array {
  const angle = Math.hypot(aa[o]!, aa[o + 1]!, aa[o + 2]!)
  if (angle < 1e-8) return new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1])
  const x = aa[o]! / angle, y = aa[o + 1]! / angle, z = aa[o + 2]! / angle
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c
  return new Float32Array([
    t * x * x + c,     t * x * y - s * z, t * x * z + s * y,
    t * x * y + s * z, t * y * y + c,     t * y * z - s * x,
    t * x * z - s * y, t * y * z + s * x, t * z * z + c,
  ])
}
