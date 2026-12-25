/**
 * Updates Gaussian positions/scales each frame based on FLAME mesh deformation.
 *
 * Uses the GaussianAvatars transform:
 *   world_pos = face_orien[f] @ local_xyz * face_scale[f] + face_center[f]
 *   world_scale = exp(local_log_scale) * face_scale[f]
 */
export class GaussianUpdater {
  private faces: Uint32Array
  private binding: Uint32Array
  private localXyz: Float32Array
  private localLogScale: Float32Array
  private localRotWxyz: Float32Array
  private gaussianCount: number

  private faceCenter: Float32Array
  private faceOrien: Float32Array   // faceCount * 9 (3x3 matrices row-major)
  private faceScale: Float32Array
  private faceQuat: Float32Array    // faceCount * 4 (WXYZ)
  private faceCount: number

  constructor(
    faces: Uint32Array,
    binding: Uint32Array,
    localXyz: Float32Array,
    localLogScale: Float32Array,
    localRotWxyz: Float32Array,
  ) {
    this.faces = faces
    this.binding = binding
    this.localXyz = localXyz
    this.localLogScale = localLogScale
    this.localRotWxyz = localRotWxyz
    this.gaussianCount = binding.length
    this.faceCount = faces.length / 3

    this.faceCenter = new Float32Array(this.faceCount * 3)
    this.faceOrien = new Float32Array(this.faceCount * 9)
    this.faceScale = new Float32Array(this.faceCount)
    this.faceQuat = new Float32Array(this.faceCount * 4)
  }

  /**
   * Recompute face properties from deformed FLAME vertices.
   */
  updateFaceProperties(vertices: Float32Array): void {
    const faces = this.faces
    for (let f = 0; f < this.faceCount; f++) {
      const i0 = faces[f*3], i1 = faces[f*3+1], i2 = faces[f*3+2]

      const v0x = vertices[i0*3], v0y = vertices[i0*3+1], v0z = vertices[i0*3+2]
      const v1x = vertices[i1*3], v1y = vertices[i1*3+1], v1z = vertices[i1*3+2]
      const v2x = vertices[i2*3], v2y = vertices[i2*3+1], v2z = vertices[i2*3+2]

      this.faceCenter[f*3] = (v0x+v1x+v2x)/3
      this.faceCenter[f*3+1] = (v0y+v1y+v2y)/3
      this.faceCenter[f*3+2] = (v0z+v1z+v2z)/3

      const e0x = v1x-v0x, e0y = v1y-v0y, e0z = v1z-v0z
      const e1x = v2x-v0x, e1y = v2y-v0y, e1z = v2z-v0z

      const e0len = Math.sqrt(e0x*e0x+e0y*e0y+e0z*e0z) || 1e-8
      const a0x = e0x/e0len, a0y = e0y/e0len, a0z = e0z/e0len

      let nx = a0y*e1z-a0z*e1y, ny = a0z*e1x-a0x*e1z, nz = a0x*e1y-a0y*e1x
      const nlen = Math.sqrt(nx*nx+ny*ny+nz*nz) || 1e-8
      const a1x = nx/nlen, a1y = ny/nlen, a1z = nz/nlen

      let bx = a1y*a0z-a1z*a0y, by = a1z*a0x-a1x*a0z, bz = a1x*a0y-a1y*a0x
      const blen = Math.sqrt(bx*bx+by*by+bz*bz) || 1e-8
      const a2x = -bx/blen, a2y = -by/blen, a2z = -bz/blen

      const base = f * 9
      this.faceOrien[base]   = a0x; this.faceOrien[base+1] = a1x; this.faceOrien[base+2] = a2x
      this.faceOrien[base+3] = a0y; this.faceOrien[base+4] = a1y; this.faceOrien[base+5] = a2y
      this.faceOrien[base+6] = a0z; this.faceOrien[base+7] = a1z; this.faceOrien[base+8] = a2z

      writeQuatFromMatrix(this.faceOrien, base, this.faceQuat, f * 4)

      const s0 = e0len
      const s1 = Math.abs(a2x*e1x + a2y*e1y + a2z*e1z)
      this.faceScale[f] = (s0 + s1) / 2
    }
  }

  /**
   * Transform all Gaussians from local to world space.
   */
  transformGaussians(
    outPositions: Float32Array,
    outLogScales: Float32Array,
    outRotations: Float32Array,
  ): void {
    for (let g = 0; g < this.gaussianCount; g++) {
      const f = this.binding[g]
      const ob = f * 9
      const fb = f * 3
      const fs = this.faceScale[f]

      const lx = this.localXyz[g*3], ly = this.localXyz[g*3+1], lz = this.localXyz[g*3+2]

      outPositions[g*3]   = (this.faceOrien[ob]*lx + this.faceOrien[ob+1]*ly + this.faceOrien[ob+2]*lz) * fs + this.faceCenter[fb]
      outPositions[g*3+1] = (this.faceOrien[ob+3]*lx + this.faceOrien[ob+4]*ly + this.faceOrien[ob+5]*lz) * fs + this.faceCenter[fb+1]
      outPositions[g*3+2] = (this.faceOrien[ob+6]*lx + this.faceOrien[ob+7]*ly + this.faceOrien[ob+8]*lz) * fs + this.faceCenter[fb+2]

      const logFs = Math.log(Math.max(fs, 1e-12))
      outLogScales[g*3]   = this.localLogScale[g*3] + logFs
      outLogScales[g*3+1] = this.localLogScale[g*3+1] + logFs
      outLogScales[g*3+2] = this.localLogScale[g*3+2] + logFs

      // world rotation = face orientation * local rotation (both WXYZ)
      const qb = f * 4
      const aw = this.faceQuat[qb]!, ax = this.faceQuat[qb+1]!, ay = this.faceQuat[qb+2]!, az = this.faceQuat[qb+3]!
      const bw = this.localRotWxyz[g*4]!, bx = this.localRotWxyz[g*4+1]!, by = this.localRotWxyz[g*4+2]!, bz = this.localRotWxyz[g*4+3]!
      outRotations[g*4]   = aw*bw - ax*bx - ay*by - az*bz
      outRotations[g*4+1] = aw*bx + ax*bw + ay*bz - az*by
      outRotations[g*4+2] = aw*by - ax*bz + ay*bw + az*bx
      outRotations[g*4+3] = aw*bz + ax*by - ay*bx + az*bw
    }
  }

  /** Per-face frames from the last updateFaceProperties call. */
  getFaceFrames(): { center: Float32Array; quat: Float32Array; scale: Float32Array } {
    return { center: this.faceCenter, quat: this.faceQuat, scale: this.faceScale }
  }

  getGaussianCount(): number { return this.gaussianCount }
}

/** Row-major 3x3 rotation at m[o..o+8] to a WXYZ quaternion at q[p..p+3]. */
function writeQuatFromMatrix(m: Float32Array, o: number, q: Float32Array, p: number): void {
  const m00 = m[o]!, m01 = m[o+1]!, m02 = m[o+2]!
  const m10 = m[o+3]!, m11 = m[o+4]!, m12 = m[o+5]!
  const m20 = m[o+6]!, m21 = m[o+7]!, m22 = m[o+8]!
  const tr = m00 + m11 + m22
  let w: number, x: number, y: number, z: number
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2
    w = s / 4; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(Math.max(1e-12, 1 + m00 - m11 - m22)) * 2
    w = (m21 - m12) / s; x = s / 4; y = (m01 + m10) / s; z = (m02 + m20) / s
  } else if (m11 > m22) {
    const s = Math.sqrt(Math.max(1e-12, 1 + m11 - m00 - m22)) * 2
    w = (m02 - m20) / s; x = (m01 + m10) / s; y = s / 4; z = (m12 + m21) / s
  } else {
    const s = Math.sqrt(Math.max(1e-12, 1 + m22 - m00 - m11)) * 2
    w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = s / 4
  }
  q[p] = w; q[p+1] = x; q[p+2] = y; q[p+3] = z
}
