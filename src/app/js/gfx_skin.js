// gfx_skin.js — 스키닝된 인체 메시(물리 몸체 변환으로 직접 구동), 근활성 열지도 재질, 착용 밴드 단면
import * as THREE from 'three';

/** human.bin 읽기 → { head, pos, si, sw, mi, mw, idx, grip… } */
export async function loadSkinAsset(url) {
  const res = await fetch(url); if (!res.ok) throw new Error('asset ' + res.status);
  const buf = await res.arrayBuffer(), dv = new DataView(buf);
  if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'WLH2') throw new Error('asset format');
  const jl = dv.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, jl)).trim()), base = 8 + jl;
  const T = { Float32: Float32Array, Uint8: Uint8Array, Uint16: Uint16Array, Uint32: Uint32Array }, out = { head, bytes: buf.byteLength };
  for (const [name, [type, off, n]] of Object.entries(head.chunks)) out[name] = new T[type](buf, base + off, n);
  return out;
}

const HEAT_GLSL = `
vec3 heatColor(float h){ return h < 0.5 ? mix(vec3(1.0, 0.74, 0.22), vec3(1.0, 0.33, 0.08), h * 2.0) : mix(vec3(1.0, 0.33, 0.08), vec3(0.93, 0.05, 0.09), h * 2.0 - 2.0 * 0.5); }`;

/**
 * 피부 재질. 정점 속성 mIdx/mW(근육 번호·가중)와 활성도 텍스처로 근육이 일하는 곳을 물들인다.
 * o: { color, rough, cloth:{hip:[x,y,z], dir:[x,y,z], hem, waist}, heat:true }
 */
export function skinMaterial(o = {}) {
  const m = new THREE.MeshPhysicalMaterial({ color: o.color ?? 0xcfcac2, roughness: o.rough ?? 0.52, metalness: 0, sheen: o.sheenK ?? 0.35, sheenRoughness: o.sheenRough ?? 0.55, sheenColor: new THREE.Color(o.sheen ?? 0xfff1e6), clearcoat: o.clearcoat ?? 0, clearcoatRoughness: o.clearcoatRough ?? 0.3 });
  const U = (m.userData.u = { uAct: { value: null }, uGlow: { value: 0.55 }, uHeat: { value: 1 }, uClothCol: { value: new THREE.Color(0x14161a) }, uBandCol: { value: new THREE.Color(0x2c3038) }, uAccent: { value: new THREE.Color(0x35c8ff) },
    uHip: { value: new THREE.Vector3(...(o.cloth ? o.cloth.hip : [0, 0, 0])) }, uThigh: { value: new THREE.Vector3(...(o.cloth ? o.cloth.dir : [0, -1, 0])) }, uHem: { value: o.cloth ? o.cloth.hem : 0 }, uWaist: { value: o.cloth ? o.cloth.waist : 0 } });
  const heat = o.heat !== false, cloth = !!o.cloth;
  m.defines = { ...(m.defines || {}) }; if (heat) m.defines.WL_HEAT = ''; if (cloth) m.defines.WL_CLOTH = '';
  m.customProgramCacheKey = () => 'wlskin' + (heat ? 'h' : '') + (cloth ? 'c' : '');
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
#ifdef WL_HEAT
attribute vec4 mIdx; attribute vec4 mW; uniform sampler2D uAct; varying float vHeat;
#endif
varying vec3 vBind;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vBind = position;
#ifdef WL_HEAT
vHeat = dot(mW, vec4(texelFetch(uAct, ivec2(int(mIdx.x + 0.5), 0), 0).r, texelFetch(uAct, ivec2(int(mIdx.y + 0.5), 0), 0).r, texelFetch(uAct, ivec2(int(mIdx.z + 0.5), 0), 0).r, texelFetch(uAct, ivec2(int(mIdx.w + 0.5), 0), 0).r));
transformed += normal * vHeat * 0.0035;
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vBind; uniform float uGlow; uniform float uHeat; uniform vec3 uClothCol; uniform vec3 uBandCol; uniform vec3 uAccent; uniform vec3 uHip; uniform vec3 uThigh; uniform float uHem; uniform float uWaist;
#ifdef WL_HEAT
varying float vHeat;
#endif
${HEAT_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float wlCloth = 0.0; float wlHeat = 0.0;
#ifdef WL_CLOTH
{ vec3 bp = vec3(abs(vBind.x), vBind.y, vBind.z); float tl = dot(bp - uHip, uThigh);
  wlCloth = (1.0 - smoothstep(uWaist - 0.0015, uWaist + 0.0015, vBind.y)) * (1.0 - smoothstep(uHem - 0.0015, uHem + 0.0015, tl)) * step(bp.x, 0.3);
  float band = wlCloth * smoothstep(uWaist - 0.034, uWaist - 0.031, vBind.y);
  float line = wlCloth * smoothstep(uWaist - 0.0125, uWaist - 0.0115, vBind.y) * (1.0 - smoothstep(uWaist - 0.0075, uWaist - 0.0065, vBind.y));
  vec3 cc = mix(uClothCol, uBandCol, band); cc = mix(cc, uAccent, line);
  diffuseColor.rgb = mix(diffuseColor.rgb, cc, wlCloth); }
#endif
#ifdef WL_HEAT
wlHeat = clamp(vHeat, 0.0, 1.0) * uHeat;
{ float hm = smoothstep(0.02, 0.32, wlHeat) * mix(0.9, 0.45, wlCloth); diffuseColor.rgb = mix(diffuseColor.rgb, heatColor(wlHeat), hm); }
#endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.86, wlCloth);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#ifdef WL_HEAT
totalEmissiveRadiance += heatColor(wlHeat) * wlHeat * wlHeat * uGlow * mix(1.0, 0.35, wlCloth);
#endif`);
  };
  return m;
}
/** 속이 비쳐 보이는 껍질(가장자리만 밝게) */
export function ghostMaterial(color = 0x9fc4e8, a0 = 0.03, a1 = 0.42) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0, transparent: true, depthWrite: false, side: THREE.FrontSide, envMapIntensity: 0.4 });
  m.customProgramCacheKey = () => 'wlghost' + a0 + '_' + a1;
  m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `float fr = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.2);\n diffuseColor.a = mix(${a0.toFixed(3)}, ${a1.toFixed(3)}, fr);\n outgoingLight = mix(outgoingLight * 0.8 + vec3(0.02, 0.03, 0.04), vec3(0.55, 0.8, 1.0) * 1.3, fr * 0.75);\n#include <opaque_fragment>`); };
  return m;
}
/** 근활성도 텍스처(근육 수 × 1, 8비트) */
export function actTexture(n) { const t = new THREE.DataTexture(new Uint8Array(Math.max(1, n)), Math.max(1, n), 1, THREE.RedFormat, THREE.UnsignedByteType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; }

export class SkinRig {
  /** subj: MskSubject, asset: loadSkinAsset 결과, base: 피험체 그룹(자리 변환), opt: { cloth, mat:{색·재질}, ghost:[색, a0, a1] } */
  constructor(subj, asset, base, opt = {}) {
    this.subj = subj; this.asset = asset; this.base = base; const mb = subj.mb, n = mb.n, hd = asset.head;
    const geo = (this.geo = new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(asset.pos, 3));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(asset.si, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(asset.sw, 4, true));
    geo.setAttribute('mIdx', new THREE.BufferAttribute(asset.mi, 4));
    geo.setAttribute('mW', new THREE.BufferAttribute(asset.mw, 4, true));
    geo.setIndex(new THREE.BufferAttribute(asset.idx, 1)); geo.computeVertexNormals();
    // 쥔 손 모양: 위치 차이는 자료에서, 법선 차이는 여기서 계산한다
    const mp = [], mn = [], n0 = geo.attributes.normal.array;
    for (const key of asset.gripRi ? ['gripR', 'gripL'] : []) {
      const ids = asset[key + 'i'], dl = asset[key + 'd'], dp = new Float32Array(hd.nv * 3), tmp = new THREE.BufferGeometry(), p2 = Float32Array.from(asset.pos);
      for (let c = 0; c < ids.length; c++) { const v = ids[c] * 3; dp[v] = dl[3 * c]; dp[v + 1] = dl[3 * c + 1]; dp[v + 2] = dl[3 * c + 2]; p2[v] += dp[v]; p2[v + 1] += dp[v + 1]; p2[v + 2] += dp[v + 2]; }
      tmp.setAttribute('position', new THREE.BufferAttribute(p2, 3)); tmp.setIndex(geo.index); tmp.computeVertexNormals();
      const n1 = tmp.attributes.normal.array, dn = new Float32Array(hd.nv * 3); for (let c = 0; c < ids.length; c++) { const v = ids[c] * 3; dn[v] = n1[v] - n0[v]; dn[v + 1] = n1[v + 1] - n0[v + 1]; dn[v + 2] = n1[v + 2] - n0[v + 2]; }
      mp.push(new THREE.BufferAttribute(dp, 3)); mn.push(new THREE.BufferAttribute(dn, 3));
    }
    if (mp.length) { geo.morphAttributes.position = mp; geo.morphAttributes.normal = mn; geo.morphTargetsRelative = true; }
    // 묶음 자세의 몸체 변환
    const sc = subj.scratch; sc.q.set(hd.qBind); sc.fk();
    this.Rb = Float64Array.from(sc.R); this.ob = Float64Array.from(sc.o);
    const bones = [], inv = [];
    for (let i = 0; i < n; i++) { const b = new THREE.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; bones.push(b); inv.push(this._mat(sc.R, sc.o, i, new THREE.Matrix4()).invert()); }
    this.bones = bones; this.skeleton = new THREE.Skeleton(bones, inv);
    this.act = actTexture(subj.mus.n);
    let cloth = null;
    if (opt.cloth) { // 반바지 경계: 묶음 자세의 엉덩관절에서 넙다리 방향으로 잰 길이
      const hipB = subj.bi.l_hip_flex, kneeB = subj.bi.l_knee, hip = [sc.o[3 * hipB], sc.o[3 * hipB + 1], sc.o[3 * hipB + 2]], kn = [sc.o[3 * kneeB], sc.o[3 * kneeB + 1], sc.o[3 * kneeB + 2]];
      const dl = Math.hypot(kn[0] - hip[0], kn[1] - hip[1], kn[2] - hip[2]); cloth = { hip, dir: [(kn[0] - hip[0]) / dl, (kn[1] - hip[1]) / dl, (kn[2] - hip[2]) / dl], hem: 0.2 * subj.geom.s, waist: 0.118 * subj.geom.s };
    }
    this.solid = skinMaterial({ cloth, ...(opt.mat || {}) }); this.solid.userData.u.uAct.value = this.act;
    this.ghost = ghostMaterial(...(opt.ghost || []));
    const mesh = (this.mesh = new THREE.SkinnedMesh(geo, this.solid)); mesh.bind(this.skeleton, new THREE.Matrix4()); mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
    this.grip = null; if (mp.length) { mesh.updateMorphTargets(); mesh.morphTargetInfluences[0] = 0.28; mesh.morphTargetInfluences[1] = 0.28; this.grip = [0.28, 0.28]; }
    this.group = new THREE.Group(); this.group.add(mesh);
    this._tm = new THREE.Matrix4(); this._sec = new Map();
    // 정점의 주 몸체(밴드 단면 계산용)
    this.dom = new Uint8Array(hd.nv); for (let j = 0; j < hd.nv; j++) this.dom[j] = asset.si[4 * j];
    this.update();
  }
  _mat(R, o, i, out) { const k = 9 * i, j = 3 * i; return out.set(R[k], R[k + 1], R[k + 2], o[j], R[k + 3], R[k + 4], R[k + 5], o[j + 1], R[k + 6], R[k + 7], R[k + 8], o[j + 2], 0, 0, 0, 1); }
  setMode(mode) { // 'solid' | 'xray' | 'off'
    this.mesh.visible = mode !== 'off'; this.mesh.material = mode === 'xray' ? this.ghost : this.solid; this.mesh.castShadow = mode === 'solid'; this.mesh.renderOrder = mode === 'xray' ? 6 : 0;
  }
  /** 손 쥠 정도(0 편 손 … 1 꽉 쥠)를 목표값으로 부드럽게 옮긴다 */
  setGrip(r, l, dt = 0.016) { if (!this.grip) return; const k = Math.min(1, dt * 9), g = this.grip, inf = this.mesh.morphTargetInfluences; g[0] += (r - g[0]) * k; g[1] += (l - g[1]) * k; inf[0] = g[0]; inf[1] = g[1]; }
  update() {
    const mb = this.subj.mb, R = mb.R, o = mb.o, base = this.base.matrixWorld, T = this._tm;
    for (let i = 0; i < mb.n; i++) this.bones[i].matrixWorld.multiplyMatrices(base, this._mat(R, o, i, T));
    const a = this.subj.mus.act, d = this.act.image.data; let ch = false;
    for (let i = 0; i < d.length; i++) { const v = Math.min(255, Math.max(0, Math.round(a[i] * 255))); if (v !== d[i]) { d[i] = v; ch = true; } }
    if (ch) this.act.needsUpdate = true;
  }
  /**
   * 몸체 좌표계에서 y=yLoc 평면으로 자른 바깥 둘레 → 반지름 배열(각도는 x→z 방향), 중심 [cx, cz].
   * group: 같은 분절로 볼 몸체 번호들
   */
  section(body, yLoc, group, n = 40, half = 0.014) {
    const key = body + ':' + yLoc.toFixed(3); if (this._sec.has(key)) return this._sec.get(key);
    const P = this.asset.pos, R = this.Rb, ob = this.ob, k = 9 * body, j3 = 3 * body, pts = [];
    for (let v = 0; v < this.dom.length; v++) {
      if (!group.includes(this.dom[v])) continue;
      const dx = P[3 * v] - ob[j3], dy = P[3 * v + 1] - ob[j3 + 1], dz = P[3 * v + 2] - ob[j3 + 2];
      const ly = R[k + 1] * dx + R[k + 4] * dy + R[k + 7] * dz; if (Math.abs(ly - yLoc) > half) continue;
      pts.push([R[k] * dx + R[k + 3] * dy + R[k + 6] * dz, R[k + 2] * dx + R[k + 5] * dy + R[k + 8] * dz]);
    }
    if (pts.length < 8) { this._sec.set(key, null); return null; }
    let cx = 0, cz = 0; for (const p of pts) { cx += p[0]; cz += p[1]; } cx /= pts.length; cz /= pts.length;
    const r = new Float32Array(n).fill(0);
    for (const p of pts) { const a = Math.atan2(p[1] - cz, p[0] - cx), rr = Math.hypot(p[0] - cx, p[1] - cz), f = ((a / (2 * Math.PI)) % 1 + 1) % 1 * n, i0 = Math.floor(f) % n, i1 = (i0 + 1) % n; if (rr > r[i0]) r[i0] = rr; if (rr > r[i1]) r[i1] = rr; }
    for (let it = 0; it < 2; it++) for (let i = 0; i < n; i++) if (r[i] === 0) r[i] = Math.max(r[(i + n - 1) % n], r[(i + 1) % n]);
    const s = Float32Array.from(r); for (let i = 0; i < n; i++) s[i] = Math.max(r[i], 0.25 * r[(i + n - 1) % n] + 0.5 * r[i] + 0.25 * r[(i + 1) % n]);
    const out = { r: s, c: [cx, cz], n }; this._sec.set(key, out); return out;
  }
}

/** 단면을 따라 두르는 띠(밴드) 형상. 몸체 좌표계 기준, y 중심 yLoc */
export function bandGeometry(sec, yLoc, width, lift = 0.0025, thick = 0.0022) {
  const n = sec.n, pos = [], idx = [], rows = [[-width / 2, lift], [-width / 2 + 0.002, lift + thick], [width / 2 - 0.002, lift + thick], [width / 2, lift]];
  for (let i = 0; i <= n; i++) { const a = (i % n) / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), r = sec.r[i % n]; for (const [dy, dr] of rows) pos.push(sec.c[0] + (r + dr) * c, yLoc + dy, sec.c[1] + (r + dr) * s); }
  const R = rows.length; for (let i = 0; i < n; i++) for (let k = 0; k < R - 1; k++) { const a = i * R + k, b = a + R; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
