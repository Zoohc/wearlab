// gfx_fx.js — 렌더 파이프라인: HDR 장면 → 바닥 반사 · 접촉 음영(AO) · 블룸 → 톤매핑/비네트/필름 그레인
import * as THREE from 'three';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const mk = (fs, uniforms, defines) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, defines: defines || {}, depthTest: false, depthWrite: false, toneMapped: false });

const AO_FS = `
uniform sampler2D tDepth; uniform mat4 uProj; uniform mat4 uProjInv; uniform vec2 uTexel; uniform float uRadius; uniform float uIntensity;
varying vec2 vUv;
vec3 vpos(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main(){
  float d0 = texture2D(tDepth, vUv).x;
  if (d0 >= 0.99999) { gl_FragColor = vec4(1.0); return; }
  vec3 p = vpos(vUv);
  vec3 px1 = vpos(vUv + vec2(uTexel.x, 0.0)), px0 = vpos(vUv - vec2(uTexel.x, 0.0));
  vec3 py1 = vpos(vUv + vec2(0.0, uTexel.y)), py0 = vpos(vUv - vec2(0.0, uTexel.y));
  vec3 dx = abs(px1.z - p.z) < abs(p.z - px0.z) ? px1 - p : p - px0;
  vec3 dy = abs(py1.z - p.z) < abs(p.z - py0.z) ? py1 - p : p - py0;
  vec3 n = normalize(cross(dx, dy));
  float rad = uRadius * clamp(-p.z * 0.35, 0.25, 4.0);           // 멀수록 넓게(화면에서 일정한 느낌)
  float rUv = rad * uProj[1][1] * 0.5 / max(0.02, -p.z);
  float asp = uProj[0][0] / uProj[1][1];
  float a0 = ign(gl_FragCoord.xy) * 6.2831853, occ = 0.0, r2 = rad * rad;
  for (int i = 0; i < SAMPLES; i++) {
    float t = (float(i) + 0.5) / float(SAMPLES), ang = a0 + t * 6.2831853 * 3.2;
    vec2 off = vec2(cos(ang) * asp, sin(ang)) * rUv * (0.15 + 0.85 * t);
    vec3 v = vpos(vUv + off) - p; float d2 = dot(v, v), d = sqrt(d2) + 1e-5;
    float c = max(dot(v, n) / d - 0.12, 0.0), fall = max(1.0 - d2 / r2, 0.0);   // 지평선 위로 올라온 각도 × 거리 감쇠
    occ += c * fall * fall;
  }
  float ao = clamp(1.0 - uIntensity * 2.4 * occ / float(SAMPLES), 0.0, 1.0);
  gl_FragColor = vec4(ao, ao, ao, 1.0);
}`;
const BLUR_FS = `
uniform sampler2D tAO; uniform sampler2D tDepth; uniform vec2 uDir; uniform vec2 uZ;
varying vec2 vUv;
float lz(vec2 uv){ return uZ.y / (texture2D(tDepth, uv).x * 2.0 - 1.0 + uZ.x); }
void main(){
  float z0 = lz(vUv), sum = texture2D(tAO, vUv).r * 0.25, w = 0.25;
  for (int i = 1; i <= 3; i++) {
    float k = (i == 1) ? 0.2 : (i == 2 ? 0.12 : 0.055);
    for (int s = -1; s <= 1; s += 2) {
      vec2 uv = vUv + uDir * float(i * s);
      float wz = k * max(0.0, 1.0 - abs(lz(uv) - z0) / (0.03 * abs(z0) + 0.01));
      sum += texture2D(tAO, uv).r * wz; w += wz;
    }
  }
  gl_FragColor = vec4(vec3(sum / w), 1.0);
}`;
const PRE_FS = `
uniform sampler2D tMap; uniform vec2 uTexel; uniform float uThr;
varying vec2 vUv;
void main(){
  vec3 c = vec3(0.0);
  c += texture2D(tMap, vUv + uTexel * vec2(-1.0, -1.0)).rgb; c += texture2D(tMap, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tMap, vUv + uTexel * vec2(-1.0, 1.0)).rgb; c += texture2D(tMap, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c = min(c * 0.25, vec3(24.0)); if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(uThr, uThr * 1.8 + 0.2, l), 1.0);
}`;
const DOWN_FS = `
uniform sampler2D tMap; uniform vec2 uTexel; varying vec2 vUv;
void main(){
  vec4 c = texture2D(tMap, vUv) * 4.0;
  c += texture2D(tMap, vUv + uTexel * vec2(-1.0, -1.0)); c += texture2D(tMap, vUv + uTexel * vec2(1.0, -1.0));
  c += texture2D(tMap, vUv + uTexel * vec2(-1.0, 1.0)); c += texture2D(tMap, vUv + uTexel * vec2(1.0, 1.0));
  gl_FragColor = c / 8.0;
}`;
// 심도 흐림의 첫 단계: 색에 '흐림 정도'를 곱해 담는다. 초점이 맞은 화소는 흐린 사본에 거의 섞이지 않아 선명한 물체 둘레에 빛 번짐이 생기지 않는다.
const DOFPRE_FS = `
uniform sampler2D tMap; uniform sampler2D tDepth; uniform vec2 uTexel; uniform vec2 uZ; uniform float uFocus; varying vec2 vUv;
float coc(vec2 uv){ float dz = abs(uZ.y / (texture2D(tDepth, uv).x * 2.0 - 1.0 + uZ.x)); return smoothstep(0.22, 1.3, abs(dz - uFocus) / max(uFocus, 0.05)); }
void main(){
  vec4 s = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 uv = vUv + vec2(i == 0 || i == 2 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0) * uTexel;
    vec3 c = texture2D(tMap, uv).rgb; if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0); c = min(c, vec3(32.0));
    float w = max(coc(uv), 0.003); s += vec4(c * w, w);
  }
  gl_FragColor = s * 0.25;
}`;
const UP_FS = `
uniform sampler2D tMap; uniform sampler2D tAdd; uniform vec2 uTexel; uniform float uAddK; varying vec2 vUv;
void main(){
  vec4 c = vec4(0.0);
  c += texture2D(tMap, vUv + uTexel * vec2(-2.0, 0.0)); c += texture2D(tMap, vUv + uTexel * vec2(2.0, 0.0));
  c += texture2D(tMap, vUv + uTexel * vec2(0.0, -2.0)); c += texture2D(tMap, vUv + uTexel * vec2(0.0, 2.0));
  c += 2.0 * texture2D(tMap, vUv + uTexel * vec2(-1.0, -1.0)); c += 2.0 * texture2D(tMap, vUv + uTexel * vec2(1.0, -1.0));
  c += 2.0 * texture2D(tMap, vUv + uTexel * vec2(-1.0, 1.0)); c += 2.0 * texture2D(tMap, vUv + uTexel * vec2(1.0, 1.0));
  gl_FragColor = c / 12.0 + texture2D(tAdd, vUv) * uAddK;
}`;
const OUT_FS = `
uniform sampler2D tScene; uniform sampler2D tAO; uniform sampler2D tBloom;
uniform float uExposure; uniform float uBloom; uniform float uAO; uniform float uVig; uniform float uGrain; uniform float uTime; uniform float uAspect;
#ifdef USE_DOF
uniform sampler2D tDepth; uniform sampler2D tDof1; uniform sampler2D tDof2; uniform vec2 uZ; uniform float uFocus; uniform float uDof;
#endif
varying vec2 vUv;
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
vec3 fit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 c){
  const mat3 I = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 O = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  return clamp(O * fit(I * (c / 0.6)), 0.0, 1.0);
}
void main(){
  vec3 c = texture2D(tScene, vUv).rgb; if (any(isnan(c))) c = vec3(0.0); c = clamp(c, 0.0, 64.0);
#ifdef USE_AO
  c *= mix(1.0, texture2D(tAO, vUv).r, uAO);
#endif
#ifdef USE_DOF
  { // 심도: 초점 거리에서 멀어질수록 흐린 사본을 섞는다(초점 앞뒤 22 % 안은 선명)
    float dz = abs(uZ.y / (texture2D(tDepth, vUv).x * 2.0 - 1.0 + uZ.x));
    float coc = smoothstep(0.22, 1.3, abs(dz - uFocus) / max(uFocus, 0.05)) * uDof;
    vec4 q1 = texture2D(tDof1, vUv), q2 = texture2D(tDof2, vUv); vec3 b1 = q1.rgb / max(q1.a, 1e-4), b2 = q2.rgb / max(q2.a, 1e-4);
    c = mix(c, mix(b1, b2, smoothstep(0.45, 1.0, coc)), smoothstep(0.0, 0.45, coc)); }
#endif
#ifdef USE_BLOOM
  c += texture2D(tBloom, vUv).rgb * uBloom;
#endif
  c *= vec3(1.0, 0.985, 0.97) + vec3(-0.012, 0.004, 0.03) * smoothstep(0.25, 0.0, max(c.r, max(c.g, c.b)));   // 어두운 곳은 살짝 푸르게(색 분리)
  vec2 q = (vUv - 0.5) * vec2(min(1.0, uAspect), min(1.0, 1.0 / uAspect));
  c *= mix(1.0 - uVig, 1.0, smoothstep(0.78, 0.18, length(q)));
  c = aces(c * uExposure);
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  c += (ign(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * uGrain;
  gl_FragColor = vec4(c, 1.0);
}`;

export class Pipeline {
  constructor(renderer) {
    this.r = renderer;
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(tri, null); this.quad.frustumCulled = false; this.cam = new THREE.Camera();
    this.hdr = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
    this.type = this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.o = { msaa: 4, ao: true, aoSamples: 10, bloom: true, refl: true, reflScale: 0.5, dof: false };
    this.focus = 4; this.dofK = 1;
    this.w = 0; this.h = 0; this.t = 0;
    const U = (v) => ({ value: v });
    this.mAO = mk(AO_FS, { tDepth: U(null), uProj: U(new THREE.Matrix4()), uProjInv: U(new THREE.Matrix4()), uTexel: U(new THREE.Vector2()), uRadius: U(0.3), uIntensity: U(1.0) }, { SAMPLES: 10 });
    this.mBlur = mk(BLUR_FS, { tAO: U(null), tDepth: U(null), uDir: U(new THREE.Vector2()), uZ: U(new THREE.Vector2()) });
    this.mPre = mk(PRE_FS, { tMap: U(null), uTexel: U(new THREE.Vector2()), uThr: U(1.0) });
    this.mDown = mk(DOWN_FS, { tMap: U(null), uTexel: U(new THREE.Vector2()) });
    this.mUp = mk(UP_FS, { tMap: U(null), tAdd: U(null), uTexel: U(new THREE.Vector2()), uAddK: U(1) });
    this.mDofPre = mk(DOFPRE_FS, { tMap: U(null), tDepth: U(null), uTexel: U(new THREE.Vector2()), uZ: U(new THREE.Vector2()), uFocus: U(4) });
    this.mOut = mk(OUT_FS, { tScene: U(null), tAO: U(null), tBloom: U(null), uExposure: U(1.0), uBloom: U(0.09), uAO: U(0.9), uVig: U(0.42), uGrain: U(0.012), uTime: U(0), uAspect: U(1), tDepth: U(null), tDof1: U(null), tDof2: U(null), uZ: U(new THREE.Vector2()), uFocus: U(4), uDof: U(1) });
    this.vcam = new THREE.PerspectiveCamera(); this.reflVP = new THREE.Matrix4(); this.reflOn = false;
    this._m = new THREE.Matrix4(); this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._c = new THREE.Vector3();
    this.rts = [];
  }
  /** 옵션을 바꾼다(다음 setSize 에서 버퍼를 다시 만든다) */
  set(o) { Object.assign(this.o, o); this.dirty = true; }
  _rt(w, h, o = {}) { const t = new THREE.WebGLRenderTarget(Math.max(2, w | 0), Math.max(2, h | 0), { type: this.type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false, ...o }); this.rts.push(t); return t; }
  setSize(w, h) {
    if (w === this.w && h === this.h && !this.dirty) return;
    this.w = w; this.h = h; this.dirty = false; const o = this.o;
    for (const t of this.rts) { if (t.depthTexture) t.depthTexture.dispose(); t.dispose(); } this.rts.length = 0;
    const depth = new THREE.DepthTexture(w, h); depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.scene = this._rt(w, h, { depthBuffer: true, depthTexture: depth, samples: o.msaa });
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    if (o.ao) { this.ao1 = this._rt(hw, hh, { type: THREE.UnsignedByteType }); this.ao2 = this._rt(hw, hh, { type: THREE.UnsignedByteType }); }
    this.down = []; this.up = [];
    if (o.bloom) { let bw = hw, bh = hh; for (let i = 0; i < 5 && Math.min(bw, bh) > 8; i++) { this.down.push(this._rt(bw, bh)); if (i < 4) this.up.push(this._rt(bw, bh)); bw = Math.ceil(bw / 2); bh = Math.ceil(bh / 2); } }
    if (o.dof) { const qw = Math.ceil(hw / 2), qh = Math.ceil(hh / 2); this.dofA = this._rt(hw, hh); this.dofB = this._rt(qw, qh); this.dofC = this._rt(hw, hh); this.dofD = this._rt(Math.ceil(qw / 2), Math.ceil(qh / 2)); this.dofE = this._rt(qw, qh); }
    if (o.refl) this.refl = this._rt(Math.ceil(w * o.reflScale), Math.ceil(h * o.reflScale), { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); else this.refl = null;
    if (this.mAO.defines.SAMPLES !== o.aoSamples) { this.mAO.defines.SAMPLES = o.aoSamples; this.mAO.needsUpdate = true; }
    const d = {}; if (o.ao) d.USE_AO = ''; if (o.bloom && this.down.length) d.USE_BLOOM = ''; if (o.dof) d.USE_DOF = ''; this.mOut.defines = d; this.mOut.needsUpdate = true;
  }
  _pass(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.quad, this.cam); }
  /** 바닥(y=0) 거울상을 그린다. hide: 반사에 넣지 않을 물체들 */
  _reflect(scene, camera, hide) {
    const cp = this._a.setFromMatrixPosition(camera.matrixWorld); if (cp.y < 0.02) return false;
    const rot = this._m.extractRotation(camera.matrixWorld), look = this._b.set(0, 0, -1).applyMatrix4(rot).add(cp), vc = this.vcam;
    vc.position.set(cp.x, -cp.y, cp.z); vc.up.set(0, 1, 0).applyMatrix4(rot); vc.up.y *= -1;
    vc.lookAt(this._c.set(look.x, -look.y, look.z)); vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix); vc.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    for (const m of hide) m.userData._v = m.visible, m.visible = false;
    this.r.setRenderTarget(this.refl); this.r.render(scene, vc);
    for (const m of hide) m.visible = m.userData._v;
    this.reflVP.multiplyMatrices(vc.projectionMatrix, vc.matrixWorldInverse);
    return true;
  }
  render(scene, camera, dt, hide) {
    const r = this.r, o = this.o; this.t += dt;
    r.shadowMap.needsUpdate = true;
    this.reflOn = !!this.refl && this._reflect(scene, camera, hide || []);
    r.setRenderTarget(this.scene); r.render(scene, camera);
    const P = camera.projectionMatrix;
    if (o.ao) {
      const u = this.mAO.uniforms; u.tDepth.value = this.scene.depthTexture; u.uProj.value.copy(P); u.uProjInv.value.copy(camera.projectionMatrixInverse); u.uTexel.value.set(1 / this.ao1.width, 1 / this.ao1.height);
      this._pass(this.mAO, this.ao1);
      const b = this.mBlur.uniforms; b.tDepth.value = this.scene.depthTexture; b.uZ.value.set(P.elements[10], -P.elements[14]);
      b.tAO.value = this.ao1.texture; b.uDir.value.set(1 / this.ao1.width, 0); this._pass(this.mBlur, this.ao2);
      b.tAO.value = this.ao2.texture; b.uDir.value.set(0, 1 / this.ao1.height); this._pass(this.mBlur, this.ao1);
    }
    let bloom = null;
    if (o.bloom && this.down.length) {
      const D = this.down, Up = this.up;
      this.mPre.uniforms.tMap.value = this.scene.texture; this.mPre.uniforms.uTexel.value.set(0.5 / this.w, 0.5 / this.h); this._pass(this.mPre, D[0]);
      for (let i = 1; i < D.length; i++) { this.mDown.uniforms.tMap.value = D[i - 1].texture; this.mDown.uniforms.uTexel.value.set(0.5 / D[i - 1].width, 0.5 / D[i - 1].height); this._pass(this.mDown, D[i]); }
      let src = D[D.length - 1];
      for (let i = D.length - 2; i >= 0; i--) { const u = this.mUp.uniforms; u.tMap.value = src.texture; u.tAdd.value = D[i].texture; u.uAddK.value = 1; u.uTexel.value.set(0.5 / src.width, 0.5 / src.height); this._pass(this.mUp, Up[i]); src = Up[i]; }
      bloom = src;
    }
    if (o.dof) { // 흐린 사본 두 벌(약한 것, 센 것): 줄였다가 키우는 이중 필터
      const dn = (src, dst) => { this.mDown.uniforms.tMap.value = src.texture; this.mDown.uniforms.uTexel.value.set(0.5 / src.width, 0.5 / src.height); this._pass(this.mDown, dst); };
      const up = (src, dst) => { const v = this.mUp.uniforms; v.tMap.value = src.texture; v.tAdd.value = null; v.uAddK.value = 0; v.uTexel.value.set(0.5 / src.width, 0.5 / src.height); this._pass(this.mUp, dst); };
      { const v = this.mDofPre.uniforms; v.tMap.value = this.scene.texture; v.tDepth.value = this.scene.depthTexture; v.uTexel.value.set(0.5 / this.w, 0.5 / this.h); v.uZ.value.set(P.elements[10], -P.elements[14]); v.uFocus.value = this.focus; this._pass(this.mDofPre, this.dofA); }
      dn(this.dofA, this.dofB); up(this.dofB, this.dofC); dn(this.dofB, this.dofD); up(this.dofD, this.dofE);
      const v = this.mOut.uniforms; v.tDepth.value = this.scene.depthTexture; v.tDof1.value = this.dofC.texture; v.tDof2.value = this.dofE.texture; v.uZ.value.set(P.elements[10], -P.elements[14]); v.uFocus.value = this.focus; v.uDof.value = this.dofK;
    }
    const u = this.mOut.uniforms; u.tScene.value = this.scene.texture; u.tAO.value = o.ao ? this.ao1.texture : null; u.tBloom.value = bloom ? bloom.texture : null; u.uTime.value = this.t; u.uAspect.value = this.w / this.h;
    this._pass(this.mOut, null);
  }
}

/** 조명 상자(라이트폼)로 만든 스튜디오 환경광 */
export function studioEnv(renderer) {
  const s = new THREE.Scene();
  const shell = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.012, 0.014, 0.018), side: THREE.BackSide })); shell.scale.set(30, 16, 30); shell.position.y = 7; s.add(shell);
  const panel = (hex, k, w, h, pos, look = [0, 1, 0]) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(...pos); m.lookAt(...look); s.add(m); };
  panel(0xffffff, 7.5, 7, 7, [0, 10, 1.5], [0, 0, 0]);            // 천장 소프트박스
  panel(0xfff0dc, 13, 3.2, 5.5, [6.5, 4.2, 6], [0, 1.2, 0]);      // 주광(앞 오른쪽)
  panel(0xd5e6ff, 5.5, 3, 6, [-8, 3.6, 3]);                       // 보조광(왼쪽)
  panel(0x8fd0ff, 20, 1.1, 8, [-5.5, 4, -8]);                     // 윤곽광(뒤 왼쪽, 차가운 색)
  panel(0xffd2a6, 14, 1.1, 8, [6, 4, -8]);                        // 윤곽광(뒤 오른쪽, 따뜻한 색)
  panel(0x30343c, 1.0, 40, 40, [0, -0.02, 0], [0, 10, 0]);        // 바닥 반사광
  const pm = new THREE.PMREMGenerator(renderer), tex = pm.fromScene(s, 0.03).texture; pm.dispose();
  s.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  return tex;
}
