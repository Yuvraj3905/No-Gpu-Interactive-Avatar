/**
 * Offline Gaussian splat rasteriser (WebGL2). Exact back-to-front sorting per
 * frame and a 16-bit float target: slower than a realtime viewer, better pixels.
 */
const VS = `#version 300 es
precision highp float; precision highp int;
layout(location=0) in vec2 corner;
layout(location=1) in uint splat;
uniform highp sampler2D uSplat, uFace;
uniform vec3 uCam; uniform float uFocal; uniform vec2 uSize;
out vec2 vP; out vec4 vColor;
vec4 S(int k){ int i=int(splat)*4+k; return texelFetch(uSplat, ivec2(i%2048, i/2048), 0); }
vec4 F(int f,int k){ int i=f*2+k; return texelFetch(uFace, ivec2(i%2048, i/2048), 0); }
vec3 rot(vec4 q, vec3 v){ return v + 2.0*cross(q.yzw, cross(q.yzw, v) + q.x*v); }
void main(){
  vec4 a=S(0), lq=S(1), sc=S(2), col=S(3);
  int f=int(a.w+0.5); vec4 fc=F(f,0), fq=F(f,1);
  vec3 p = rot(fq, a.xyz)*fc.w + fc.xyz - uCam;
  float d=-p.z;
  if(d<0.05){ gl_Position=vec4(2.0); return; }
  float k=uFocal/d;
  mat3 M=mat3(rot(fq,rot(lq,vec3(sc.x,0,0))), rot(fq,rot(lq,vec3(0,sc.y,0))), rot(fq,rot(lq,vec3(0,0,sc.z))))*fc.w;
  vec3 u=k*(vec3(M[0].x,M[1].x,M[2].x)+p.x/d*vec3(M[0].z,M[1].z,M[2].z));
  vec3 v=k*(vec3(M[0].y,M[1].y,M[2].y)+p.y/d*vec3(M[0].z,M[1].z,M[2].z));
  float A=dot(u,u)+0.08, B=dot(u,v), C=dot(v,v)+0.08;
  float m=0.5*(A+C), r=sqrt(max(0.25*(A-C)*(A-C)+B*B,1e-9));
  float l1=m+r, l2=max(m-r,0.02);
  vec2 e=abs(B)>1e-6?normalize(vec2(B,l1-A)):(A>=C?vec2(1,0):vec2(0,1));
  vec2 off=corner.x*3.0*sqrt(l1)*e + corner.y*3.0*sqrt(l2)*vec2(-e.y,e.x);
  vP=corner*3.0; vColor=vec4(col.rgb,sc.w);
  gl_Position=vec4((p.xy*k+off)*2.0/uSize,0,1);
}`
const FS = `#version 300 es
precision highp float; in vec2 vP; in vec4 vColor; out vec4 o;
void main(){ float r=dot(vP,vP); if(r>9.0) discard; float a=vColor.a*exp(-0.5*r); o=vec4(vColor.rgb*a,a); }`
const VS2 = `#version 300 es
layout(location=0) in vec2 corner; out vec2 uv; void main(){ uv=corner*0.5+0.5; gl_Position=vec4(corner,0,1);}`
/**
 * Final pass, written with a transparent background. The capture had a white
 * backdrop, which leaves a pale fringe on the outline. Near the outline, any
 * colour brighter than the solid surface just inside it is pulled back to it.
 */
const FS2 = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D t; uniform float uFringe; out vec4 o;
const vec3 L=vec3(0.2126,0.7152,0.0722);
void main(){
  vec4 c=texture(t,uv); float a=c.a; if(a<0.004){ o=vec4(0); return; }
  vec3 f=c.rgb/a; vec2 px=1.0/vec2(textureSize(t,0)); float open=1.0, soft=a/13.0; vec4 s=vec4(0);
  for(int r=1;r<=4;r++) for(int k=0;k<12;k++){
    float g=float(k)*0.5236+float(r)*0.3; vec4 n=texture(t,uv+px*uFringe*float(r)*0.25*vec2(cos(g),sin(g)));
    open=min(open,n.a);
    if(r==1) soft+=n.a/13.0;
    if(n.a>0.97){ vec3 q=n.rgb/n.a; float w=exp(-7.0*dot(q,L)); s+=vec4(q*w,w); }
  }
  float edge=1.0-smoothstep(0.25,0.9,open);
  float white=smoothstep(0.45,0.8,min(f.r,min(f.g,f.b)));
  if(s.w>0.0){ vec3 q=s.rgb/s.w; f=mix(f,q,edge*max(smoothstep(0.02,0.14,dot(f-q,L)),1.0-smoothstep(0.5,0.95,a))); }
  else a*=1.0-white*edge;
  a=smoothstep(0.05,0.97,mix(a,min(a,soft+0.04),edge));
  float lf=dot(f,L); f=mix(f,vec3(lf*1.12,lf,lf*0.86),(1.0-smoothstep(0.12,0.3,lf))*smoothstep(-0.02,0.03,f.b-f.r));
  // Light grade: the capture is flat, so add exposure, contrast and a little colour.
  vec3 v=clamp(f*1.12,0.0,1.0); v=mix(v,v*v*(3.0-2.0*v),0.35); v=mix(vec3(dot(v,L)),v,1.06);
  o=vec4(clamp(v,0.0,1.0)*a,a);
}`

export class SplatRenderer {
  constructor(size) {
    this.size = size
    this.canvas = new OffscreenCanvas(size, size)
    const gl = this.gl = this.canvas.getContext('webgl2', { powerPreference: 'high-performance', preserveDrawingBuffer: true, antialias: false })
    gl.getExtension('EXT_color_buffer_float')
    const dbg = gl.getExtension('WEBGL_debug_renderer_info')
    this.gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown'
    const prog = (v, f) => {
      const p = gl.createProgram()
      for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
        const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh)
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh))
        gl.attachShader(p, sh)
      }
      gl.linkProgram(p); return p
    }
    this.prog = prog(VS, FS); this.post = prog(VS2, FS2)
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.orderBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.orderBuf)
    gl.enableVertexAttribArray(1); gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, 0, 0); gl.vertexAttribDivisor(1, 1)
    const tex = (w, h, i, f, t) => {
      const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x)
      gl.texImage2D(gl.TEXTURE_2D, 0, i, w, h, 0, f, t, null)
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST)
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)
      return x
    }
    this.target = tex(size, size, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT)
    this.fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.target, 0)
    this.tex = tex
  }

  /** splats: { n, xyz, face, quat(wxyz), scale, alpha, rgb } in face-local space */
  setSplats(s, faceCount) {
    const gl = this.gl
    this.s = s; this.order = new Uint32Array(s.n); this.key = new Uint16Array(s.n); this.depth = new Float32Array(s.n)
    const rows = Math.ceil(s.n * 4 / 2048), d = new Float32Array(rows * 2048 * 4)
    for (let i = 0; i < s.n; i++) {
      const o = i * 16
      d.set([s.xyz[i * 3], s.xyz[i * 3 + 1], s.xyz[i * 3 + 2], s.face[i]], o)
      d.set(s.quat.subarray(i * 4, i * 4 + 4), o + 4)
      d.set([s.scale[i * 3], s.scale[i * 3 + 1], s.scale[i * 3 + 2], s.alpha[i]], o + 8)
      d.set([s.rgb[i * 3], s.rgb[i * 3 + 1], s.rgb[i * 3 + 2], s.eye[i]], o + 12)
    }
    this.splatTex = this.tex(2048, rows, gl.RGBA32F, gl.RGBA, gl.FLOAT)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 2048, rows, gl.RGBA, gl.FLOAT, d)
    this.faceRows = Math.ceil(faceCount * 2 / 2048)
    this.faceData = new Float32Array(this.faceRows * 2048 * 4)
    this.faceTex = this.tex(2048, this.faceRows, gl.RGBA32F, gl.RGBA, gl.FLOAT)
  }

  /** rect limits drawing to [x, y, w, h] in render pixels */
  render(frames, cam, rect = null) {
    const { gl, s, faceData: fd, depth, key, order } = this
    const { center, quat, scale } = frames
    for (let f = 0; f < scale.length; f++) {
      const o = f * 8
      fd[o] = center[f * 3]; fd[o + 1] = center[f * 3 + 1]; fd[o + 2] = center[f * 3 + 2]; fd[o + 3] = scale[f]
      fd[o + 4] = quat[f * 4]; fd[o + 5] = quat[f * 4 + 1]; fd[o + 6] = quat[f * 4 + 2]; fd[o + 7] = quat[f * 4 + 3]
    }
    let lo = Infinity, hi = -Infinity
    for (let i = 0; i < s.n; i++) {
      const f = s.face[i], w = quat[f * 4], x = quat[f * 4 + 1], y = quat[f * 4 + 2], z = quat[f * 4 + 3]
      const v = (2 * (x * z - w * y) * s.xyz[i * 3] + 2 * (y * z + w * x) * s.xyz[i * 3 + 1] + (1 - 2 * (x * x + y * y)) * s.xyz[i * 3 + 2]) * scale[f] + center[f * 3 + 2]
      depth[i] = v; if (v < lo) lo = v; if (v > hi) hi = v
    }
    const count = new Uint32Array(65537), m = 65535 / (hi - lo || 1)
    for (let i = 0; i < s.n; i++) { key[i] = (depth[i] - lo) * m; count[key[i] + 1]++ }
    for (let i = 0; i < 65536; i++) count[i + 1] += count[i]
    for (let i = 0; i < s.n; i++) order[count[key[i]]++] = i

    gl.bindVertexArray(this.vao); gl.viewport(0, 0, this.size, this.size)
    // Only draw the part that will be used, plus a margin for the fringe filter.
    if (rect) { gl.enable(gl.SCISSOR_TEST); gl.scissor(rect[0] - 32, this.size - rect[1] - rect[3] - 32, rect[2] + 64, rect[3] + 64) } else gl.disable(gl.SCISSOR_TEST)
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.faceTex)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 2048, this.faceRows, gl.RGBA, gl.FLOAT, fd)
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.splatTex)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.orderBuf); gl.bufferData(gl.ARRAY_BUFFER, order, gl.STREAM_DRAW)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    const p = this.prog, u = (n) => gl.getUniformLocation(p, n); gl.useProgram(p)
    gl.uniform1i(u('uSplat'), 0); gl.uniform1i(u('uFace'), 1); gl.uniform3fv(u('uCam'), cam.pos)
    gl.uniform1f(u('uFocal'), cam.focal * this.size); gl.uniform2f(u('uSize'), this.size, this.size)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, s.n)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.BLEND); gl.useProgram(this.post)
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.uniform1f(gl.getUniformLocation(this.post, 'uFringe'), this.size / 146)
    gl.bindTexture(gl.TEXTURE_2D, this.target); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    return this.canvas
  }
}
