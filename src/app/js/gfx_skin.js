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

const NOISE_GLSL = `
float wlHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float wlNoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wlHash(i), wlHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(wlHash(i + vec3(0.0, 1.0, 0.0)), wlHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(wlHash(i + vec3(0.0, 0.0, 1.0)), wlHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(wlHash(i + vec3(0.0, 1.0, 1.0)), wlHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z); }
// 머리선 높이(두 눈 가운데 기준, m): 앞이마 → 관자놀이 → 구레나룻 → 귀 위 → 뒷목
float wlHairLine(float z){
  if (z > 0.004) return mix(0.068, 0.076, clamp((z - 0.004) / 0.04, 0.0, 1.0));
  if (z > -0.021) return mix(0.051, 0.068, (z + 0.021) / 0.025);
  if (z > -0.046) return mix(0.026, 0.051, (z + 0.046) / 0.025);
  if (z > -0.061) return mix(-0.004, 0.026, (z + 0.061) / 0.015);
  if (z > -0.076) return mix(0.013, -0.004, (z + 0.076) / 0.015);
  if (z > -0.101) return 0.013;
  if (z > -0.121) return mix(-0.009, 0.013, (z + 0.121) / 0.02);
  if (z > -0.146) return mix(-0.064, -0.009, (z + 0.146) / 0.025);
  return mix(-0.079, -0.064, clamp((z + 0.186) / 0.04, 0.0, 1.0));
}`;

/**
 * 피부 재질. 정점 속성 mIdx/mW(근육 번호·가중)와 활성도 텍스처로 근육이 일하는 곳을 물들인다.
 * o: { color, rough, cloth:{hip:[x,y,z], dir:[x,y,z], hem, waist}, heat:true, face:{eyeL, eyeR, eyeRad} }
 * face 가 있으면 '사람 피부' 모습(uReal=1)을 쓸 수 있다: 살빛의 얼룩·홍조, 살결, 눈동자, 눈썹, 짧은 머리, 빛이 살 속에서 번지는 느낌.
 */
export function skinMaterial(o = {}) {
  const m = new THREE.MeshPhysicalMaterial({ color: o.color ?? 0xcfcac2, roughness: o.rough ?? 0.52, metalness: 0, sheen: o.sheenK ?? 0.35, sheenRoughness: o.sheenRough ?? 0.55, sheenColor: new THREE.Color(o.sheen ?? 0xfff1e6), clearcoat: o.clearcoat ?? 0, clearcoatRoughness: o.clearcoatRough ?? 0.3 });
  const f = o.face || null;
  const U = (m.userData.u = { uAct: { value: null }, uGlow: { value: 0.55 }, uHeat: { value: 1 }, uClothCol: { value: new THREE.Color(0x14161a) }, uBandCol: { value: new THREE.Color(0x2c3038) }, uAccent: { value: new THREE.Color(0x35c8ff) },
    uHip: { value: new THREE.Vector3(...(o.cloth ? o.cloth.hip : [0, 0, 0])) }, uThigh: { value: new THREE.Vector3(...(o.cloth ? o.cloth.dir : [0, -1, 0])) }, uHem: { value: o.cloth ? o.cloth.hem : 0 }, uWaist: { value: o.cloth ? o.cloth.waist : 0 },
    uReal: { value: 0 }, uSkinA: { value: new THREE.Color(0xcf9f86) }, uSkinB: { value: new THREE.Color(0xbb7f6e) }, uHairCol: { value: new THREE.Color(0x130e0b) }, uLipCol: { value: new THREE.Color(0xb5675f) },
    uEyeL: { value: new THREE.Vector3(...(f ? f.eyeL : [0.03, 0.7, 0.1])) }, uEyeR: { value: new THREE.Vector3(...(f ? f.eyeR : [-0.03, 0.7, 0.1])) }, uKeyDir: { value: new THREE.Vector3(0.4, 0.7, 0.6) }, uKeyCol: { value: new THREE.Color(3, 2.9, 2.7) } });
  const heat = o.heat !== false, cloth = !!o.cloth, real = !!f;
  m.defines = { ...(m.defines || {}) }; if (heat) m.defines.WL_HEAT = ''; if (cloth) m.defines.WL_CLOTH = ''; if (real) m.defines.WL_REAL = '';
  m.customProgramCacheKey = () => 'wlskin' + (heat ? 'h' : '') + (cloth ? 'c' : '') + (real ? 'r' : '');
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
#ifdef WL_HEAT
attribute vec4 mIdx; attribute vec4 mW; uniform sampler2D uAct; varying float vHeat;
#endif
#ifdef WL_REAL
attribute float tint; varying float vEye;
#endif
varying vec3 vBind;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vBind = position;
#ifdef WL_REAL
vEye = tint;
#endif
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
#ifdef WL_REAL
varying float vEye; uniform float uReal; uniform vec3 uSkinA; uniform vec3 uSkinB; uniform vec3 uHairCol; uniform vec3 uLipCol; uniform vec3 uEyeL; uniform vec3 uEyeR; uniform vec3 uKeyDir; uniform vec3 uKeyCol;
${NOISE_GLSL}
#endif
${HEAT_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float wlCloth = 0.0; float wlHeat = 0.0; float wlEye = 0.0; float wlHair = 0.0; float wlLip = 0.0; float wlSkin = 0.0; float wlShine = 0.0;
#ifdef WL_REAL
if (uReal > 0.5) {
  vec3 mid = 0.5 * (uEyeL + uEyeR), h = vBind - mid; float ax = abs(h.x);            // 두 눈 가운데를 원점으로 한 얼굴 좌표(m)
  wlEye = step(0.5, vEye); wlSkin = 1.0 - wlEye;
  // 살빛: 큰 얼룩 + 홍조(볼·코끝·귀) + 손발 끝의 붉은 기
  float blot = wlNoise(vBind * 17.0) * 0.6 + wlNoise(vBind * 61.0) * 0.4;
  float red = 0.55 * exp(-dot(vec3(ax - 0.047, h.y + 0.043, h.z + 0.012), vec3(ax - 0.047, h.y + 0.043, h.z + 0.012)) / 0.0007)
            + 0.5 * exp(-dot(vec3(h.x, h.y + 0.04, h.z - 0.036), vec3(h.x, h.y + 0.04, h.z - 0.036)) / 0.00022)
            + 0.6 * exp(-dot(vec3(ax - 0.084, h.y + 0.02, h.z + 0.11), vec3(ax - 0.084, h.y + 0.02, h.z + 0.11)) / 0.0006);
  vec3 skin = mix(uSkinA, uSkinB, clamp(0.22 + 0.42 * (blot - 0.5) + red, 0.0, 1.0));
  skin *= 0.94 + 0.12 * wlNoise(vBind * 240.0);
  // 입술
  float lx = ax / 0.0255, ly = (h.y + 0.0742) / 0.0112; ly *= 1.0 + 0.9 * lx * lx;
  wlLip = smoothstep(1.06, 0.78, sqrt(lx * lx + ly * ly)) * step(-0.02, h.z);
  skin = mix(skin, uLipCol * (0.9 + 0.2 * wlNoise(vec3(h.x * 700.0, h.y * 160.0, 3.0))), wlLip * 0.82);
  // 눈썹: 눈 위의 얕은 활 모양 띠, 털결 무늬
  float bx = (ax - 0.031) / 0.0245, by = (h.y - (0.0228 + 0.005 * (1.0 - bx * bx) - 0.0045 * max(bx, 0.0))) / 0.0037;
  float brow = smoothstep(1.0, 0.5, sqrt(bx * bx * 0.92 + by * by)) * step(-0.035, h.z);
  brow *= smoothstep(0.25, 0.6, wlNoise(vec3(h.x * 1500.0 + h.y * 900.0, h.y * 380.0, 1.0)) + 0.45 * (1.0 - abs(bx)));
  // 짧게 깎은 머리: 머리선 위쪽, 가장자리는 잔털 무늬로 흐리게
  float edge = h.y - wlHairLine(h.z) + (wlNoise(vBind * 70.0) - 0.5) * 0.007 + (wlNoise(vBind * 900.0) - 0.5) * 0.004;
  wlHair = smoothstep(-0.004, 0.006, edge) * step(-0.2, h.z) * step(ax, 0.11);
  float stub = smoothstep(0.3, 0.6, wlNoise(vBind * 2600.0)) * 0.3 + 0.7;
  skin = mix(skin, uHairCol * (0.6 + 0.8 * wlNoise(vBind * 900.0)), max(wlHair * 0.96 * stub, brow * 0.9));
  wlHair = max(wlHair, brow);
  wlShine = exp(-dot(vec3(h.x, h.y - 0.04, h.z - 0.02), vec3(h.x, h.y - 0.04, h.z - 0.02)) / 0.0016) + exp(-dot(vec3(h.x, h.y + 0.02, h.z - 0.03), vec3(h.x, h.y + 0.02, h.z - 0.03)) / 0.0005);   // 이마·콧등의 번들거림
  // 눈: 흰자, 홍채(갈색, 방사 무늬), 동공, 윗눈꺼풀 그늘
  vec3 ec = vBind.x > 0.0 ? uEyeL : uEyeR, ed = normalize(vBind - ec), gz = normalize(vec3(-sign(vBind.x) * 0.05, -0.03, 1.0));
  float ang = acos(clamp(dot(ed, gz), -1.0, 1.0)), fib = wlNoise(vec3(normalize(ed.xy - gz.xy * 0.2) * 7.0, ang * 22.0));
  vec3 iris = mix(vec3(0.16, 0.085, 0.035), vec3(0.42, 0.25, 0.1), smoothstep(0.18, 0.5, ang) * (0.45 + 0.75 * fib)); iris *= 1.0 - 0.8 * smoothstep(0.42, 0.52, ang);
  vec3 scl = vec3(0.9, 0.885, 0.87) * (1.0 - 0.28 * smoothstep(0.6, 1.2, ang)); scl = mix(scl, vec3(0.72, 0.42, 0.38), 0.16 * smoothstep(0.75, 1.25, ang));
  vec3 ecol = mix(iris, scl, smoothstep(0.5, 0.53, ang)); ecol = mix(vec3(0.006), ecol, smoothstep(0.17, 0.2, ang)); ecol *= 1.0 - 0.5 * smoothstep(0.1, 0.8, ed.y);
  diffuseColor.rgb = mix(skin, ecol, wlEye);
}
#endif
#ifdef WL_CLOTH
{ vec3 bp = vec3(abs(vBind.x), vBind.y, vBind.z); float tl = dot(bp - uHip, uThigh);
  wlCloth = (1.0 - smoothstep(uWaist - 0.0015, uWaist + 0.0015, vBind.y)) * (1.0 - smoothstep(uHem - 0.0015, uHem + 0.0015, tl)) * step(bp.x, 0.3);
  float band = wlCloth * smoothstep(uWaist - 0.034, uWaist - 0.031, vBind.y);
  float line = wlCloth * smoothstep(uWaist - 0.0125, uWaist - 0.0115, vBind.y) * (1.0 - smoothstep(uWaist - 0.0075, uWaist - 0.0065, vBind.y));
  vec3 cc = mix(uClothCol, uBandCol, band); cc = mix(cc, uAccent, line);
  diffuseColor.rgb = mix(diffuseColor.rgb, cc, wlCloth); wlSkin *= 1.0 - wlCloth; }
#endif
#ifdef WL_HEAT
wlHeat = clamp(vHeat, 0.0, 1.0) * uHeat * (1.0 - wlEye);
{ float hm = smoothstep(0.02, 0.32, wlHeat) * mix(0.9, 0.45, wlCloth) * mix(1.0, 0.72, wlSkin); diffuseColor.rgb = mix(diffuseColor.rgb, heatColor(wlHeat), hm); }
#endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.86, wlCloth);
roughnessFactor = mix(roughnessFactor, 0.8, wlHair * (1.0 - wlCloth)); roughnessFactor = mix(roughnessFactor, 0.3, wlLip); roughnessFactor = mix(roughnessFactor, 0.045, wlEye);
roughnessFactor -= 0.14 * clamp(wlShine, 0.0, 1.0) * wlSkin * (1.0 - wlHair);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
#ifdef WL_REAL
if (wlSkin > 0.5) { // 살결: 가까이 갈수록 드러나는 잔주름·모공(화소보다 고운 무늬는 지운다)
  float px = length(fwidth(vBind));
  float hgt = (wlNoise(vBind * 2400.0) - 0.5) * 0.00005 * smoothstep(0.0013, 0.0003, px) + (wlNoise(vBind * 560.0) - 0.5) * 0.00011 * smoothstep(0.005, 0.0012, px);
  hgt += wlHair * (wlNoise(vBind * 4200.0) - 0.5) * 0.00022 * smoothstep(0.0009, 0.0002, px);
  vec3 sx = dFdx(vViewPosition), sy = dFdy(vViewPosition); vec2 dH = vec2(dFdx(hgt), dFdy(hgt));
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
  normal = normalize(abs(det) * normal - sign(det) * (dH.x * r1 + dH.y * r2));
}
#endif`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
#if defined(WL_REAL) && defined(USE_CLEARCOAT)
material.clearcoat = mix(material.clearcoat * (1.0 - wlHair), 1.0, wlEye); material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.03, wlEye);
#endif`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#ifdef WL_REAL
if (wlSkin > 0.5) { // 살 속에서 번지는 빛: 명암 경계가 붉게 물들고, 얇은 곳(귀·손가락)은 역광에 비친다
  float sk = 1.0 - 0.75 * wlHair, ndl = dot(normal, uKeyDir);
  float scat = max(clamp((ndl + 0.5) / 1.5, 0.0, 1.0) - clamp(ndl, 0.0, 1.0), 0.0);
  vec3 vv = normalize(vViewPosition);
  float back = pow(clamp(dot(vv, -uKeyDir), 0.0, 1.0), 2.5) * pow(1.0 - abs(dot(normal, vv)), 1.8);
  reflectedLight.directDiffuse += (material.diffuseColor * vec3(1.0, 0.3, 0.2) * scat * 0.62 + vec3(0.85, 0.16, 0.08) * back * 0.11) * uKeyCol * RECIPROCAL_PI * sk;
}
#endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#ifdef WL_HEAT
totalEmissiveRadiance += heatColor(wlHeat) * wlHeat * wlHeat * uGlow * mix(1.0, 0.35, wlCloth);
#endif`);
  };
  /** 모습 바꾸기: true = 사람 피부, false = 무광 마네킹 */
  m.userData.setReal = (on) => {
    if (!real) return; U.uReal.value = on ? 1 : 0;
    if (on) { m.roughness = 0.5; m.sheen = 0.3; m.sheenRoughness = 0.45; m.sheenColor.set(0xffd9c4); m.clearcoat = 0.16; m.clearcoatRoughness = 0.34; }
    else { m.roughness = o.rough ?? 0.52; m.sheen = o.sheenK ?? 0.35; m.sheenRoughness = o.sheenRough ?? 0.55; m.sheenColor.set(o.sheen ?? 0xfff1e6); m.clearcoat = o.clearcoat ?? 0; m.clearcoatRoughness = o.clearcoatRough ?? 0.3; }
  };
  return m;
}
/** 속이 비쳐 보이는 껍질: 가장자리가 빛나고, 등고선과 훑는 띠가 지나가는 홀로그램 느낌 */
export function ghostMaterial(color = 0x9fc4e8, a0 = 0.03, a1 = 0.42) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0, transparent: true, depthWrite: false, side: THREE.FrontSide, envMapIntensity: 0.4 });
  const U = (m.userData.u = { uTime: { value: 0 } });
  m.customProgramCacheKey = () => 'wlghost2' + a0 + '_' + a1;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWl;').replace('#include <project_vertex>', '#include <project_vertex>\nvWl = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWl; uniform float uTime;').replace('#include <opaque_fragment>', `float fr = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.2);
 float ln = 1.0 - smoothstep(0.0, 1.6, abs(fract(vWl.y * 40.0) - 0.5) / fwidth(vWl.y * 40.0));               // 2.5 cm 간격 등고선
 float sw = fract(vWl.y * 0.42 - uTime * 0.11), band = smoothstep(0.0, 0.02, sw) * smoothstep(0.09, 0.02, sw);  // 아래에서 위로 훑는 띠
 diffuseColor.a = clamp(mix(${a0.toFixed(3)}, ${a1.toFixed(3)}, fr) + ln * 0.1 + band * 0.22, 0.0, 1.0);
 outgoingLight = mix(outgoingLight * 0.8 + vec3(0.02, 0.03, 0.04), vec3(0.5, 0.82, 1.0) * 1.35, clamp(fr * 0.75 + ln * 0.35 + band * 0.7, 0.0, 1.0));
#include <opaque_fragment>`);
  };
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
    if (asset.tint) geo.setAttribute('tint', new THREE.BufferAttribute(asset.tint, 1, true));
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
    this.solid = skinMaterial({ cloth, face: asset.tint && hd.face ? hd.face : null, ...(opt.mat || {}) }); this.solid.userData.u.uAct.value = this.act; this.real = !!(asset.tint && hd.face);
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
  setMode(mode) { // 'solid'(사람 피부) | 'clay'(마네킹) | 'xray' | 'off'
    this.mesh.visible = mode !== 'off'; this.mesh.material = mode === 'xray' ? this.ghost : this.solid; this.mesh.castShadow = mode === 'solid' || mode === 'clay'; this.mesh.renderOrder = mode === 'xray' ? 6 : 0;
    if (this.solid.userData.setReal) this.solid.userData.setReal(mode === 'solid');
  }
  /** 손 쥠 정도(0 편 손 … 1 꽉 쥠)를 목표값으로 부드럽게 옮긴다 */
  setGrip(r, l, dt = 0.016) { if (!this.grip) return; const k = Math.min(1, dt * 9), g = this.grip, inf = this.mesh.morphTargetInfluences; g[0] += (r - g[0]) * k; g[1] += (l - g[1]) * k; inf[0] = g[0]; inf[1] = g[1]; }
  update() {
    const mb = this.subj.mb, R = mb.R, o = mb.o, base = this.base.matrixWorld, T = this._tm;
    for (let i = 0; i < this.bones.length; i++) this.bones[i].matrixWorld.multiplyMatrices(base, this._mat(R, o, i, T)); // 기구가 덧붙인 몸체는 뼈가 아니다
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
