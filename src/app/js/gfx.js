// gfx.js — Three.js 렌더러: 스튜디오 장면, 피험체 리그(한 번에 하나만 보임), 부품·전선·밴드, 화질 단계, 터치 선택
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MskRig, buildPlantRig } from './gfx_rig.js';
import { SkinRig, loadSkinAsset, bandGeometry, skinMaterial, ghostMaterial } from './gfx_skin.js';
import { Pipeline, studioEnv } from './gfx_fx.js';
import { CAT } from './devices.js';
import { MechView } from './gfx_mech.js';
import { groundOf } from './mech.js';
import { Stage } from './gfx_stage.js';

// 자리: 피험체는 모두 무대 가운데에 놓인다. pos = 기준점, dir = 기본 카메라 방향, bench = 몸에 달지 않은 부품을 놓는 곳
export const STATIONS = {
  human: { pos: [0, 0, 0], dist: 4.4, dir: [0.46, 0.13, 0.88], bench: [0.84, 0.874, 0.1] },
  dog: { pos: [0, 0, 0], dist: 2.5, dir: [0.75, 0.22, 0.62], bench: [0.74, 0.524, -0.05] },
  frog: { pos: [0, 0, 0], dist: 0.5, dir: [0.8, 0.22, 0.56], bench: [0.19, 0.905, 0.14] },
  flytrap: { pos: [0, 0.9, 0], dist: 0.72, dir: [0.35, 0.42, 0.84], bench: [0.0, 0.005, 0.24] },
  mimosa: { pos: [0, 0.9, 0], dist: 0.95, dir: [0.35, 0.33, 0.88], bench: [0.0, 0.005, 0.24] },
  tomato: { pos: [0, 0.9, 0], dist: 1.05, dir: [0.3, 0.28, 0.91], bench: [0.0, 0.005, 0.26] },
};
const KIND_COLOR = { muscle: 0xff5a48, joint: 0x4aa8ff, mount: 0x3ddc97, sole: 0xb18cff, pulse: 0xff7ab8, tissue: 0xff5a48, soil: 0xd9a066, light: 0xffc94a, wind: 0x5fd0ff, stem: 0x4aa8ff, link: 0x3ddc97, strut: 0xffb547 };
// 화질 단계: 픽셀 배율 상한, 그림자 해상도, 다중표본, 접촉 음영, 블룸, 바닥 반사
const TIERS = [
  { pr: 1, shadow: 0, msaa: 0, ao: false, bloom: false, refl: false },
  { pr: 1.5, shadow: 2048, msaa: 2, ao: false, bloom: true, refl: false },
  { pr: 2, shadow: 2048, msaa: 4, ao: true, aoSamples: 8, bloom: true, refl: true, reflScale: 0.5, dof: true },
  { pr: 2.5, shadow: 4096, msaa: 4, ao: true, aoSamples: 14, bloom: true, refl: true, reflScale: 0.75, dof: true },
];
const BG = 0x0d0f13;

function canvasTex(w, h, draw, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); } return t;
}

export class Gfx {
  constructor(canvas, world) {
    this.canvas = canvas; this.world = world;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false }));
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.VSMShadowMap; r.shadowMap.autoUpdate = false;
    this.fx = new Pipeline(r);
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(BG); this.scene.fog = new THREE.Fog(BG, 7, 24);
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.02, 80);
    this.controls = new OrbitControls(this.camera, canvas); Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.1, maxPolarAngle: Math.PI * 0.515, minDistance: 0.12, maxDistance: 12, zoomSpeed: 0.9, rotateSpeed: 0.75, panSpeed: 0.8 });
    this.inset = [0, 0, 0]; this.size = [1, 1]; this.fly = null; this.userMoved = false; this.focused = null; this.started = false;
    const cp0 = new THREE.Vector3(), ct0 = new THREE.Vector3();
    this.controls.addEventListener('start', () => { this.fly = null; cp0.copy(this.camera.position); ct0.copy(this.controls.target); });
    this.controls.addEventListener('end', () => { const d = this.camera.position.distanceTo(this.controls.target); if (cp0.distanceTo(this.camera.position) > d * 0.01 || ct0.distanceTo(this.controls.target) > d * 0.01) this.userMoved = true; });
    this.tier = 2; this.auto = true; this.scale = 1; this.ft = 16; this.slowT = 0; this.fastT = 0; this.fps = 60;
    this.tmpV = new THREE.Vector3(); this.tmpN = new THREE.Vector3(); this.tmpQ = new THREE.Quaternion(); this.tmpM = new THREE.Matrix4();
    this._materials(); this._lights(); this._room();
    this.stage = new Stage(this.scene); this.lit = 0;      // lit: 무대 조명이 켜진 정도(처음 들어올 때 0 → 1)
    this.rigs = new Map(); this.stG = new Map(); this.skins = new Map();
    for (const [id, s] of world.subjects) {
      const st = STATIONS[id], g = new THREE.Group(); g.position.set(...st.pos); g.visible = false; this.scene.add(g); this.stG.set(id, g); g.updateMatrixWorld(true);
      const rig = s.kind === 'msk' ? new MskRig(s, id === 'dog' ? { ...this.mats, skin: this.mats.furGhost, skinSolid: this.mats.fur } : id === 'frog' ? { ...this.mats, skin: this.mats.frogGhost, skinSolid: this.mats.frog } : this.mats, { skin: id !== 'human', soft: true }) : buildPlantRig(s);
      g.add(rig.group); this.rigs.set(id, rig);
    }
    this._furniture(); this._props();
    this.devG = new Map(); this.devRoot = new THREE.Group(); this.scene.add(this.devRoot); this.bands = [];
    this.wireMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true), new THREE.MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4 }), 2200);
    this.wireMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.wireMesh.frustumCulled = false; this.wireMesh.castShadow = true; this.scene.add(this.wireMesh);
    this.siteG = new THREE.Group(); this.scene.add(this.siteG); this.siteMarks = []; this.siteFilter = null;
    this.mech = new MechView(this);
    this.ray = new THREE.Raycaster(); this.viewMode = { skin: 'solid', muscles: true, bones: true };
    this.setTier(this._initialTier());
    this._show(world.active); this.setViewMode({}); this.syncBuild(); this.focus(world.active, true);
    world.on((what) => { if (what === 'build' || what === 'subject' || what === 'mech') this.buildDirty = true; if (what === 'subject') { this._show(world.active); this.focus(world.active, true); } });
    // 사람 메시(스키닝)를 받아 붙인다. 실패하면 관 모양 피부로 대신한다. 개·개구리 메시는 처음 고를 때 받는다.
    this.ready = this._loadSkin('human');
    if (world.active !== 'human') this._loadSkin(world.active);
  }
  _loadSkin(id) {
    const OPT = { human: { cloth: true }, dog: { mat: { color: 0xb08a5e, rough: 0.74, sheenK: 1, sheenRough: 0.7, sheen: 0xf3dcc0 }, ghost: [0xe8cfa8, 0.05, 0.5] }, frog: { mat: { color: 0x6d8a4c, rough: 0.3, clearcoat: 0.8, clearcoatRough: 0.25, sheenK: 0.2, sheen: 0xe6ffd0 }, ghost: [0xb9e8b0, 0.06, 0.55] } };
    if (this._skinP && this._skinP[id]) return this._skinP[id];
    if (!OPT[id] || this.skins.has(id)) return Promise.resolve();
    const subj = this.world.subjects.get(id), g = this.stG.get(id);
    return ((this._skinP || (this._skinP = {}))[id] = loadSkinAsset(`assets/${id}.bin?v=${typeof __WL_VER__ === 'string' ? __WL_VER__ : 'dev'}`).then((asset) => {
      g.updateMatrixWorld(true); const sk = new SkinRig(subj, asset, g, OPT[id]); this.skins.set(id, sk); g.add(sk.group); this.assetBytes = (this.assetBytes || 0) + asset.bytes;
      const rig = this.rigs.get(id); if (rig.dropSkin) rig.dropSkin();
      this.setViewMode({}); this.buildDirty = true;
    }).catch((e) => {
      console.warn('skin asset', id, e); if (id !== 'human') return;
      const old = this.rigs.get(id); g.remove(old.group); const rig = new MskRig(subj, { ...this.mats, skin: this.mats.furGhost, skinSolid: this.mats.clay }); g.add(rig.group); this.rigs.set(id, rig); this.setViewMode({});
    }));
  }
  /** 시작 화질: 연결 상태(느림·데이터 절약)와 기기 성능으로 정하고, 이후에는 프레임 시간으로 자동 조절한다 */
  _initialTier() {
    const c = navigator.connection, net = (this.net = { type: '', mbps: 0, save: false });
    if (c) { net.type = c.effectiveType || ''; net.mbps = c.downlink || 0; net.save = !!c.saveData; }
    else { // 연결 정보 API 가 없는 브라우저(iOS Safari 등): 앱 파일을 받은 속도로 어림한다
      try { const r = performance.getEntriesByType('resource').filter((e) => /app\.js|human\.bin/.test(e.name) && e.transferSize > 50000 && e.duration > 1).sort((a, b) => b.transferSize - a.transferSize)[0]; if (r) net.mbps = +(r.transferSize * 8 / r.duration / 1000).toFixed(1); } catch (_) { /* 측정 불가 */ }
    }
    const slow = net.save || /2g|3g/.test(net.type) || (net.mbps > 0 && net.mbps < 1.5);
    const cores = navigator.hardwareConcurrency || 4, mobile = /iPhone|iPad|Android/i.test(navigator.userAgent), mem = navigator.deviceMemory || 4;
    this.netSlow = !!slow;
    const sharp = Math.min(screen.width, screen.height) * (window.devicePixelRatio || 1) >= 1100;   // 고해상도 화면을 단 최근 기기
    return slow ? 1 : (cores >= 6 && mem >= 4) || !mobile || sharp ? 2 : 1;
  }
  _materials() {
    const M = (o) => new THREE.MeshStandardMaterial(o), PH = (o) => new THREE.MeshPhysicalMaterial(o), mats = (this.mats = {});
    mats.clay = PH({ color: 0xcfcac2, roughness: 0.52, sheen: 0.35, sheenRoughness: 0.55, sheenColor: 0xfff1e6 });
    mats.skin = ghostMaterial(0x9fc4e8); mats.skinSolid = mats.clay; this.ghosts = [mats.skin];
    mats.fur = PH({ color: 0xb08a5e, roughness: 0.78, sheen: 1, sheenRoughness: 0.7, sheenColor: 0xf3dcc0 }); mats.furGhost = ghostMaterial(0xe8cfa8, 0.05, 0.5); this.ghosts.push(mats.furGhost);
    mats.frog = PH({ color: 0x6d8a4c, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.25, sheen: 0.2, sheenColor: 0xe6ffd0 }); mats.frogGhost = ghostMaterial(0xb9e8b0, 0.06, 0.55); this.ghosts.push(mats.frogGhost);
    mats.bone = PH({ color: 0xe9e1cf, roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.5 });
    mats.muscle = PH({ color: 0xffffff, roughness: 0.36, clearcoat: 0.5, clearcoatRoughness: 0.35, sheen: 0.4, sheenColor: 0xff9a8a });
    mats.tendon = M({ color: 0xe8e0d0, roughness: 0.4 }); mats.dark = M({ color: 0x14161a, roughness: 0.35 });
    const P = (color, rough = 0.6, metal = 0, extra = {}) => M({ color, roughness: rough, metalness: metal, ...extra });
    const pcb = (color) => PH({ color, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.22 });
    this.pm = { pcbTeal: pcb(0x0d6f78), pcbRed: pcb(0xa32226), pcbBlue: pcb(0x1f4ea8), pcbPurple: pcb(0x5c3796), pcbGreen: pcb(0x1f7a3e), pcbBlack: pcb(0x15171b), chip: P(0x0e1013, 0.28), silver: P(0xd9dde2, 0.18, 1), alu: P(0xb4bbc4, 0.32, 1),
      black: P(0x15171b, 0.45), white: PH({ color: 0xe9eaec, roughness: 0.38, clearcoat: 0.4, clearcoatRoughness: 0.3 }), foam: P(0xefece3, 0.95), blue: P(0x2456c8, 0.4), amber: P(0xd98a1c, 0.45), copper: P(0xc37b3a, 0.28, 1), gray: P(0x7d848c, 0.6), beige: P(0xd6c59a, 0.55), yellow: P(0xe6bd2e, 0.45), steel: P(0x7b838c, 0.3, 1), rubber: P(0x16181c, 0.92),
      band: P(0x1b1e24, 0.88), plinth: P(0x1a1d23, 0.5, 0), frame: P(0x2a2e36, 0.35, 0.9), red: P(0xd8392b, 0.45), wood: P(0xb58a58, 0.7) };
  }
  _lights() {
    this.envTex = studioEnv(this.renderer); this.scene.environment = this.envTex; this.scene.environmentIntensity = 0.62;
    for (const k of ['plinth', 'frame', 'rubber', 'band']) { this.pm[k].envMap = this.envTex; this.pm[k].envMapIntensity = k === 'plinth' ? 0.14 : 0.3; }
    const key = (this.sun = new THREE.SpotLight(0xfff2e2, 3.4, 0, 0.36, 0.9, 0)); key.castShadow = true;
    key.shadow.bias = -0.00012; key.shadow.normalBias = 0.012; key.shadow.radius = 3.5; key.shadow.blurSamples = 10; key.shadow.camera.near = 2; key.shadow.camera.far = 16;
    this.scene.add(key, key.target);
    this.rimA = new THREE.DirectionalLight(0x8fd0ff, 1.7); this.rimB = new THREE.DirectionalLight(0xffc89a, 1.1); this.scene.add(this.rimA, this.rimA.target, this.rimB, this.rimB.target);
    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x14161a, 0.22));
  }
  _room() {
    const sc = this.scene;
    // 바닥: 광택 있는 어두운 바닥 + 격자선(셰이더) + 거울 반사
    const fm = new THREE.MeshStandardMaterial({ color: 0x0f1115, roughness: 0.4, metalness: 0.0, envMap: this.envTex, envMapIntensity: 0.01 });
    const U = (this.floorU = { tRefl: { value: null }, uReflVP: { value: this.fx.reflVP }, uReflK: { value: 0 }, uGridCol: { value: new THREE.Color(0x9fc8ff) }, uGridK: { value: 1 }, uFocus: { value: new THREE.Vector3() }, uRing: { value: 2.05 }, uRingCol: { value: new THREE.Color(0x35c8ff) }, uLit: { value: 0 } });
    fm.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <project_vertex>', '#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWp; uniform sampler2D tRefl; uniform mat4 uReflVP; uniform float uReflK; uniform vec3 uGridCol; uniform float uGridK; uniform vec3 uFocus; uniform float uRing; uniform vec3 uRingCol; uniform float uLit;
float wlLine(vec2 p, float w){ vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p); return 1.0 - min(min(g.x, g.y) / w, 1.0); }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ float dc = length(vWp.xz - uFocus.xz); float fade = exp(-dc * 0.42);
  // 무대 바닥: 동심원(0.5 m)과 방사선(15°), 가까이에서는 10 cm 눈금, 가장자리에 빛나는 고리
  float rr = length(vWp.xz), an = atan(vWp.z, vWp.x) / 0.2617994;
  float circ = 1.0 - min(abs(fract(rr * 2.0 - 0.5) - 0.5) / fwidth(rr * 2.0) / 1.1, 1.0);
  float spoke = (1.0 - min(abs(fract(an - 0.5) - 0.5) / max(fwidth(an), 1e-4) / 1.1, 1.0)) * smoothstep(0.45, 0.9, rr);
  float g = max(circ, spoke) * 0.5 * (1.0 - smoothstep(uRing - 0.02, uRing + 0.02, rr)) + wlLine(vWp.xz * 10.0, 1.0) * 0.13 * smoothstep(3.2, 0.6, length(vViewPosition)) * (1.0 - smoothstep(uRing - 0.3, uRing, rr));
  totalEmissiveRadiance += uGridCol * g * 0.1 * fade * uGridK * uLit;
  float dr = abs(rr - uRing);
  totalEmissiveRadiance += uRingCol * (smoothstep(0.016, 0.009, dr) * 3.4 + exp(-dr * 11.0) * 0.16 + exp(-dr * 2.6) * 0.035 * step(rr, uRing)) * uLit * uLit;
  diffuseColor.rgb *= 0.55 + 0.75 * exp(-dc * 0.35); }`)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 0.12;')
        .replace('#include <opaque_fragment>', `if (uReflK > 0.0) { vec4 rc = uReflVP * vec4(vWp, 1.0); vec2 ruv = rc.xy / rc.w * 0.5 + 0.5;
  float fr = 0.05 + 0.95 * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 4.0);
  vec3 rf = textureLod(tRefl, ruv, 1.6).rgb * 0.6 + textureLod(tRefl, ruv, 3.2).rgb * 0.4;
  outgoingLight += rf * uReflK * mix(0.16, 0.85, fr); }
#include <opaque_fragment>`);
    };
    const floor = (this.floor = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), fm)); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; sc.add(floor);
    // 배경막: 지평선 쪽이 살짝 밝은 어두운 반구
    const domeTex = canvasTex(4, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#050608'); gr.addColorStop(0.42, '#090b0e'); gr.addColorStop(0.5, '#12151b'); gr.addColorStop(1, '#12151b'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(45, 32, 16), new THREE.MeshBasicMaterial({ map: domeTex, side: THREE.BackSide, fog: false, depthWrite: false })); dome.renderOrder = -10; sc.add(dome); this.dome = dome;
  }
  /** 피험체마다 딸린 가구(작업대·받침대·스탠드). 피험체 그룹에 넣어 함께 보이고 숨는다. */
  _furniture() {
    const pm = this.pm;
    const box = (parent, w, h, d, mat, x, y, z, r = 0) => { const m = new THREE.Mesh(r ? new RoundedBoxGeometry(w, h, d, 4, r) : new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
    const cyl = (parent, r, h, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 28), mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
    const table = (parent, x, top, z, w, d) => { box(parent, w, 0.018, d, pm.plinth, x, top - 0.009, z, 0.008); cyl(parent, 0.016, top - 0.03, pm.frame, x, (top - 0.03) / 2 + 0.006, z); cyl(parent, 0.15, 0.012, pm.frame, x, 0.006, z); };
    const H = this.stG.get('human'), D = this.stG.get('dog'), F = this.stG.get('frog');
    table(H, 0.84, 0.872, 0.14, 0.46, 0.4); table(D, 0.74, 0.522, 0.0, 0.42, 0.34);
    // 개구리: 받침대 + 스탠드(막대와 클램프)
    box(F, 0.66, 0.9, 0.56, pm.plinth, 0.08, 0.45, 0.05, 0.012);
    box(F, 0.12, 0.012, 0.1, pm.steel, 0, 0.906, -0.05, 0.003); cyl(F, 0.005, 0.34, pm.silver, 0, 1.07, -0.07); box(F, 0.016, 0.016, 0.075, pm.black, 0, 1.12, -0.035, 0.003);
    for (const id of ['flytrap', 'mimosa', 'tomato']) box(this.stG.get(id), 0.6, 0.9, 0.62, pm.plinth, 0, -0.45, 0.1, 0.012);
    // 힘판(지면 반력계)
    const fpTex = canvasTex(256, 480, (g, w, h) => { g.fillStyle = '#1d2026'; g.fillRect(0, 0, w, h); g.strokeStyle = '#4b6a8a'; g.lineWidth = 5; g.strokeRect(6, 6, w - 12, h - 12); g.strokeStyle = 'rgba(160,200,255,0.25)'; g.lineWidth = 2; g.beginPath(); g.moveTo(w / 2, 26); g.lineTo(w / 2, h - 26); g.moveTo(26, h / 2); g.lineTo(w - 26, h / 2); g.stroke(); });
    // 발이 누르는 곳이 압력 세기에 따라 빛난다(지면 반력의 작용점과 크기)
    this.plateU = { uCop: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uDir: { value: [new THREE.Vector2(0, 1), new THREE.Vector2(0, 1)] } };
    this.plates = [-0.14, 0.14].map((x) => { const mat = new THREE.MeshStandardMaterial({ map: fpTex, roughness: 0.5, metalness: 0.2, envMap: this.envTex, envMapIntensity: 0.06 });
      mat.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, this.plateU);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <project_vertex>', '#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWp; uniform vec4 uCop[2]; uniform vec2 uDir[2];
vec3 wlPress(float h){ return h < 0.5 ? mix(vec3(0.05, 0.35, 1.0), vec3(0.1, 1.0, 0.55), h * 2.0) : mix(vec3(0.1, 1.0, 0.55), vec3(1.0, 0.45, 0.08), h * 2.0 - 1.0); }`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
for (int i = 0; i < 2; i++) { vec2 d = vWp.xz - uCop[i].xy; float al = dot(d, uDir[i]), ac = dot(d, vec2(-uDir[i].y, uDir[i].x));
  float k = uCop[i].z, blob = exp(-(al * al) / 0.0042 - (ac * ac) / 0.0011) + 0.6 * exp(-dot(d, d) / 0.0003);
  totalEmissiveRadiance += wlPress(clamp(k * blob, 0.0, 1.0)) * clamp(k, 0.0, 1.4) * blob * 1.5; }`); };
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.5), mat); p.rotation.x = -Math.PI / 2; p.position.set(x, 0.0015, 0.06); p.receiveShadow = true; H.add(p); return p; });
  }
  _props() {
    const pm = this.pm, H = this.stG.get('human'), D = this.stG.get('dog');
    const add = (parent, m) => { m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
    const P = (this.props = {});
    // 덤벨 (오른손에 붙음)
    const db = new THREE.Group(); add(db, new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.0135, 0.16, 16), pm.silver)).rotation.z = Math.PI / 2;
    P.dbW = [-1, 1].map((x) => { const w = add(db, new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 6), pm.rubber)); w.rotation.z = Math.PI / 2; w.position.x = x * 0.075; return w; }); P.dumbbell = db; H.add(db); db.matrixAutoUpdate = false;
    // 상자
    P.box = add(H, new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.24, 0.28, 3, 0.012), new THREE.MeshStandardMaterial({ color: 0x8f744e, roughness: 0.8 })));
    // 트레드밀(벨트 + 틀 + 손잡이)
    const beltTex = canvasTex(64, 256, (g, w, h) => { g.fillStyle = '#17191d'; g.fillRect(0, 0, w, h); g.fillStyle = '#24272d'; for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 3); }, [1, 4]);
    const mkTm = (wd, len) => { const g = new THREE.Group(); const belt = new THREE.Mesh(new THREE.PlaneGeometry(wd, len), new THREE.MeshStandardMaterial({ map: beltTex.clone(), roughness: 0.85 })); belt.material.map.needsUpdate = true; belt.rotation.x = -Math.PI / 2; belt.position.y = 0.004; belt.receiveShadow = true; g.add(belt);
      for (const x of [-1, 1]) { add(g, new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.02, len + 0.14, 2, 0.006), pm.frame)).position.set(x * (wd / 2 + 0.035), 0.01, 0); }
      g.userData.belt = belt; return g; };
    P.treadmill = mkTm(0.72, 1.9); P.treadmill.position.z = 0.15;
    for (const x of [-1, 1]) { const post = add(P.treadmill, new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.05, 16), pm.alu)); post.position.set(x * 0.43, 0.525, 0.75); const rail = add(P.treadmill, new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.9, 16), pm.alu)); rail.rotation.x = Math.PI / 2; rail.position.set(x * 0.43, 1.05, 0.3); }
    H.add(P.treadmill);
    P.dogTm = mkTm(0.46, 1.5); P.dogTm.position.z = -0.08; D.add(P.dogTm);
    // 배낭(보행 시나리오의 짐): 안의 장치가 보이게 반투명 껍데기 + 어깨끈. 몸통 좌표에 붙는다.
    const pk = new THREE.Group(); pk.matrixAutoUpdate = false;
    const shell = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.44, 0.17, 4, 0.045), new THREE.MeshPhysicalMaterial({ color: 0x2b3440, roughness: 0.55, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide })); shell.renderOrder = 4; shell.castShadow = true; pk.add(shell);
    const lid = add(pk, new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.07, 0.18, 4, 0.03), new THREE.MeshStandardMaterial({ color: 0x1b2028, roughness: 0.7 }))); lid.position.y = 0.2;
    for (const x of [-1, 1]) { const st = add(pk, new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.012, 6, 24, Math.PI * 1.02), pm.band)); st.scale.set(1, 1.25, 1); st.rotation.set(0, Math.PI / 2, 0); st.rotation.order = 'YXZ'; st.rotation.z = -0.2; st.position.set(x * 0.085, 0.085, 0.165); }
    P.pack = pk; P.packShell = shell; H.add(pk);
    // 미는 막대(외란 시험): 받침 + 막대
    const pu = new THREE.Group(); add(pu, new THREE.Mesh(new RoundedBoxGeometry(0.17, 0.12, 0.045, 3, 0.02), pm.rubber)).position.z = -0.0225; const prod = add(pu, new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.75, 16), pm.alu)); prod.rotation.x = Math.PI / 2; prod.position.z = -0.42; P.pusher = pu; H.add(pu);
    // 의자(무릎 펴기 벤치)
    const ch = new THREE.Group(); add(ch, new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.06, 0.46, 3, 0.016), pm.rubber)).position.set(0, 0, -0.2);
    add(ch, new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.6, 0.05, 3, 0.016), pm.rubber)).position.set(0, 0.34, -0.46); for (const [x, z] of [[-0.2, -0.02], [0.2, -0.02], [-0.2, -0.4], [0.2, -0.4]]) { const l = add(ch, new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 12), pm.alu)); l.position.set(x, -0.5, z); l.userData.leg = true; }
    P.chair = ch; H.add(ch);
    // 개 재활 슬링(틀 + 띠)
    const sl = new THREE.Group(); for (const x of [-1, 1]) for (const z of [-0.45, 0.35]) { const post = add(sl, new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.95, 12), pm.alu)); post.position.set(x * 0.2, 0.475, z); }
    for (const x of [-1, 1]) { const bar = add(sl, new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.82, 12), pm.alu)); bar.rotation.x = Math.PI / 2; bar.position.set(x * 0.2, 0.95, -0.05); }
    for (const z of [-0.28, 0.12]) { const strap = add(sl, new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.012, 8, 28, Math.PI), new THREE.MeshStandardMaterial({ color: 0x2456c8, roughness: 0.8 }))); strap.rotation.z = Math.PI; strap.position.set(0, 0.66, z); strap.scale.y = 1.25; }
    P.sling = sl; D.add(sl);
  }
  /** 고른 피험체만 무대에 올린다 */
  _show(id) { for (const [k, g] of this.stG) g.visible = k === id; this.shown = id; if (this.skins) this._loadSkin(id); }
  // ------------------------------------------------------------ 품질
  setTier(t) {
    this.tier = Math.max(0, Math.min(3, t)); const T = TIERS[this.tier];
    this.renderer.shadowMap.enabled = T.shadow > 0; this.sun.castShadow = T.shadow > 0;
    if (T.shadow) { this.sun.shadow.mapSize.set(T.shadow, T.shadow); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    this.fx.set({ msaa: T.msaa, ao: T.ao, aoSamples: T.aoSamples || 8, bloom: T.bloom, refl: T.refl, reflScale: T.reflScale || 0.5, dof: !!T.dof });
    if (this.stage) this.stage.setTier(this.tier);
    this.floorU.uReflK.value = 0;
    this.scale = 1; this._applyPR(); this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  }
  _applyPR() { const pr = Math.min(window.devicePixelRatio || 1, TIERS[this.tier].pr) * this.scale; this.renderer.setPixelRatio(Math.max(0.6, pr)); this.renderer.setSize(this.size[0], this.size[1], false); const b = this.renderer.getDrawingBufferSize(new THREE.Vector2()); this.fx.setSize(b.x, b.y); }
  resize(w, h) { this.size = [w, h]; this.camera.aspect = w / h; this._applyPR(); this._view(); }
  /** 패널이 가리는 영역(px). 가려지지 않은 부분의 가운데에 피험체가 오도록 시야를 옮긴다. */
  setInset(bottom, right, top = 0) {
    const ch = Math.abs(bottom - this.inset[0]) + Math.abs(right - this.inset[1]) + Math.abs(top - (this.inset[2] || 0)) > 2;
    this.inset = [bottom, right, top]; this._view();
    if (ch && !this.userMoved && this.focused) this.focus(this.focused, !this.started);
  }
  _view() { const [w, h] = this.size, [b, rt, tp = 0] = this.inset; if (b || rt || tp) this.camera.setViewOffset(w, h, rt / 2, (b - tp) / 2, w, h); else this.camera.clearViewOffset(); this.camera.updateProjectionMatrix(); }
  /** 자동 화질: 프레임이 밀리면 해상도 → 단계 순으로 내리고, 화면 주사율을 여유 있게 채우면 한 칸씩 올려 본다(올렸다가 밀리면 한동안 다시 시도하지 않는다) */
  _adapt(dtMs) {
    this.ft += (dtMs - this.ft) * 0.08; this.fps = 1000 / this.ft;
    if (!this.auto) return;
    const now = performance.now();
    if (this.ft > 24) { this.slowT += dtMs; this.fastT = 0; } else if (this.ft < 17.8) { this.fastT += dtMs; this.slowT = 0; } else { this.slowT = Math.max(0, this.slowT - dtMs); this.fastT = 0; }
    if (this.slowT > 1500) {
      this.slowT = 0; if (this.upAt && now - this.upAt < 6000) this.noUpUntil = now + 90000;   // 방금 올린 탓이면 천장으로 기억
      if (this.scale > 0.72) { this.scale *= 0.86; this._applyPR(); } else if (this.tier > 0) this.setTier(this.tier - 1);
    }
    if (this.fastT > 3500 && now > (this.noUpUntil || 0)) {
      this.fastT = 0;
      if (this.scale < 0.99) { this.scale = Math.min(1, this.scale / 0.86); this._applyPR(); this.upAt = now; } else if (this.tier < 2) { this.setTier(this.tier + 1); this.upAt = now; }
    }
  }
  // ------------------------------------------------------------ 카메라
  /** 피험체와 부착 부위를 모두 감싸는 상자 (월드 좌표) → {c, h} */
  _bounds(id) {
    const s = this.world.subjects.get(id), sp = STATIONS[id].pos, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], a = [0, 0, 0];
    const add = (x, y, z) => { if (x < lo[0]) lo[0] = x; if (y < lo[1]) lo[1] = y; if (z < lo[2]) lo[2] = z; if (x > hi[0]) hi[0] = x; if (y > hi[1]) hi[1] = y; if (z > hi[2]) hi[2] = z; };
    if (s.mb) { s.mb.fk(); const o = s.mb.o; for (let i = 0, nb = s.n0 || s.mb.n; i < nb; i++) if (s.mb.mass[i] > 0) add(o[3 * i], o[3 * i + 1], o[3 * i + 2]); }
    for (const st of s.sites.values()) if (!st.mech && s.siteWorld(st.id, a)) add(a[0], a[1], a[2]); // 몸의 범위: 만든 기구(평지에 세운 것 포함)는 넣지 않는다
    if (lo[0] > hi[0]) return { c: [sp[0], sp[1] + 0.3, sp[2]], h: [0.3, 0.3, 0.3] };
    const ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), pad = 0.05 * ext + 0.012;
    return { c: [sp[0] + (lo[0] + hi[0]) / 2, sp[1] + (lo[1] + hi[1]) / 2, sp[2] + (lo[2] + hi[2]) / 2], h: [(hi[0] - lo[0]) / 2 + pad, (hi[1] - lo[1]) / 2 + pad, (hi[2] - lo[2]) / 2 + pad] };
  }
  focus(id, instant) {
    const st = STATIONS[id]; if (!st) return;
    this._fit(this._bounds(id), new THREE.Vector3(...st.dir).normalize(), instant, id);
  }
  /** 만든 기구가 화면에 꽉 차게 다가간다. 몸의 바깥쪽에서 기구를 바라보는 방향을 고른다. */
  /** where: 'ground' = 평지(조립대)에 세운 것만, 'body' = 몸에 붙인 것만, 없으면 전부. 평지를 골랐는데 아직 아무것도 없으면 빈 조립대를 본다. */
  focusMech(instant, where) {
    const w = this.world, s = w.subj, c = s.mech; if (!s.mb || (!(c && !c.empty) && where !== 'ground')) return false;
    const sp = STATIONS[w.active].pos, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], a = [0, 0, 0], mb = s.mb; mb.fk();
    const add = (p, r = 0) => { for (let k = 0; k < 3; k++) { if (p[k] - r < lo[k]) lo[k] = p[k] - r; if (p[k] + r > hi[k]) hi[k] = p[k] + r; } };
    const use = (onG) => !where || (where === 'ground') === !!onG;
    if (c) {
      for (const l of c.links) if (use(l.ground)) for (const q of l.cols) add(mb.toWorld(l.b, q.p, a), q.r);
      for (const e of c.elems) if (use(e.ground)) { add(mb.toWorld(e.A.b, e.A.p, a), 0.01); add(mb.toWorld(e.B.b, e.B.p, a), 0.01); }
      for (const o of c.objs) { const og = o.src.at === 'ground'; if (!use(og) || (where === 'body' && o.src.at === 'none')) continue; if (o.live) add(o.p, o.bound); else { const hs = s.sites.get(o.src.at || 'R_palm'); if (hs && hs.body != null) add(mb.toWorld(hs.body, hs.pos, a), o.bound * 2); } }
    }
    if (where === 'ground') { const g = groundOf(s), k = lo[0] > hi[0] ? 0.42 : 0.2; add([g.pos[0], g.pos[1] + g.half * k * 0.5, g.pos[2]], g.half * k); } // 조립대 가운데는 늘 화면에 든다
    if (lo[0] > hi[0]) return false;
    const ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 0.08), pad = 0.55 * ext + 0.03, bb = { c: [sp[0] + (lo[0] + hi[0]) / 2, sp[1] + (lo[1] + hi[1]) / 2, sp[2] + (lo[2] + hi[2]) / 2], h: [(hi[0] - lo[0]) / 2 + pad, (hi[1] - lo[1]) / 2 + pad, (hi[2] - lo[2]) / 2 + pad] };
    const body = this._bounds(w.active), dir = new THREE.Vector3(bb.c[0] - body.c[0], 0, bb.c[2] - body.c[2]);
    if (dir.length() < 0.03) dir.set(...STATIONS[w.active].dir); dir.normalize(); dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.5); dir.y = 0.42; dir.normalize();
    this._fit(bb, dir, instant, w.active); return true;
  }
  /** 부위 표식이 화면의 보이는 영역(패널에 가려지지 않은 곳) 밖이면 보이도록 시점을 옮긴다 */
  reveal(siteId) {
    const w = this.world, s = w.subj, st = s.sites && s.sites.get(siteId); if (!st || this.fly) return false;
    const a = [0, 0, 0]; if (!s.siteWorld(siteId, a)) return false; const sp = STATIONS[w.active].pos, v = this.tmpV.set(sp[0] + a[0], sp[1] + a[1], sp[2] + a[2]).project(this.camera);
    const [W, H] = this.size, [ib, ir, it = 0] = this.inset, x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H, m = 26; // 시야 이동이 투영에 들어 있으므로 화면 좌표 그대로다
    if (v.z < 1 && x > m && x < W - ir - m && y > it + m && y < H - ib - m) return false;
    if (st.mech) { const c = s.mech, lk = st.link || st.jlink, it = c && (lk ? c.linkById.get(lk) : st.elem ? c.elemById.get(st.elem) : null); this.focusMech(false, it && it.ground ? 'ground' : 'body'); } else this.focus(w.active, false);
    return true;
  }
  _fit(bb, dir, instant, id) {
    const tgt = new THREE.Vector3(...bb.c);
    // 보이는 영역(패널에 가려지지 않은 부분)에 상자가 꼭 들어오는 거리
    const [W, H] = this.size, [ib, ir, it = 0] = this.inset, visH = Math.max(140, H - ib - it), visW = Math.max(140, W - ir), tanV = Math.tan(this.camera.fov * Math.PI / 360);
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize(), up = new THREE.Vector3().crossVectors(dir, right);
    const pr = (v) => Math.abs(v.x) * bb.h[0] + Math.abs(v.y) * bb.h[1] + Math.abs(v.z) * bb.h[2];
    const d = (Math.max(pr(up) / (tanV * visH / H), pr(right) / (tanV * (W / H) * visW / W)) + pr(dir)) * 1.03;
    const pos = tgt.clone().addScaledVector(dir, d);
    this.focused = id; this.userMoved = false; this.fitDist = d;
    this.controls.minDistance = Math.min(d * 0.06, 0.12); this.controls.maxDistance = Math.max(6, d * 2.4);
    this._lightAt(tgt, Math.max(bb.h[0], bb.h[1], bb.h[2]));
    if (instant) { this.fly = null; this.controls.target.copy(tgt); this.camera.position.copy(pos); this.controls.update(); if (this.fx) this.fx.focus = d; } // 장면을 바로 바꿀 때는 초점도 바로 맞춘다
    else this.fly = { t: 0, p0: this.camera.position.clone(), t0: this.controls.target.clone(), p1: pos, t1: tgt };
  }
  /** 조명을 대상에 맞춘다(주광 원뿔·그림자 범위, 윤곽광 방향, 바닥 빛웅덩이 중심) */
  _lightAt(tgt, half) {
    const k = this.sun, r = Math.max(0.3, half * 1.25), dist = Math.max(3.2, r / Math.tan(0.3));
    k.target.position.copy(tgt); k.position.copy(tgt).add(this.tmpV.set(0.42, 0.78, 0.46).normalize().multiplyScalar(dist));
    k.angle = Math.min(0.6, Math.atan(r * 1.55 / dist)); k.shadow.camera.near = Math.max(0.2, dist - r * 3); k.shadow.camera.far = dist + r * 4; k.shadow.camera.updateProjectionMatrix();
    this.rimA.target.position.copy(tgt); this.rimA.position.copy(tgt).add(this.tmpV.set(-3.2, 2.4, -4)); this.rimB.target.position.copy(tgt); this.rimB.position.copy(tgt).add(this.tmpV.set(3.6, 1.8, -3.4));
    this.floorU.uFocus.value.set(tgt.x, 0, tgt.z); this.lightHalf = half;
  }
  setViewMode(m) {
    Object.assign(this.viewMode, m); const vm = this.viewMode;
    for (const [id, rig] of this.rigs) { if (!rig.setMode) continue; const sk = this.skins.get(id); rig.setMode(vm); if (sk) sk.setMode(vm.skin); }
  }

  // ------------------------------------------------------------ 부품 3D
  syncBuild() {
    this.buildDirty = false; const w = this.world;
    for (const g of this.devG.values()) this.devRoot.remove(g.group);
    this.devG.clear();
    let bi = 0;
    const per = new Map();
    for (const d of w.build.devices) { const v = this._deviceMesh(d); v.benchIdx = d.mount === 'bench' ? bi++ : -1; this.devRoot.add(v.group); this.devG.set(d.id, v); if (d.mount !== 'bench') { if (!per.has(d.mount)) per.set(d.mount, []); per.get(d.mount).push(v); } }
    // 같은 자리에 여러 개를 달면 겹치지 않게 분절의 길이 방향으로 나란히 놓는다
    for (const list of per.values()) { let tot = 0; for (const v of list) tot += v.h + 0.006; let y = tot / 2; for (const v of list) { v.dy = list.length > 1 ? y - (v.h + 0.006) / 2 : 0; y -= v.h + 0.006; } }
    this._sites(); this._bands();
  }
  _deviceMesh(d) {
    const pm = this.pm, g = new THREE.Group(), onMech = /^[JKE]:/.test(d.mount), S = onMech ? 1 : 1.3, n = CAT[d.type].pins.length;
    const box = (w, h, t, mat, x = 0, y = 0, z = 0, r = 0) => { const m = new THREE.Mesh(r ? new RoundedBoxGeometry(w * S, h * S, t * S, 2, r * S) : new THREE.BoxGeometry(w * S, h * S, t * S), mat); m.position.set(x * S, y * S, (z + t / 2) * S); m.castShadow = true; g.add(m); return m; };
    const cyl = (r, h, mat, x = 0, y = 0, z = 0, axis = 'z') => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r * S, r * S, h * S, 16), mat); if (axis === 'z') { m.rotation.x = Math.PI / 2; m.position.set(x * S, y * S, (z + h / 2) * S); } else if (axis === 'x') { m.rotation.z = Math.PI / 2; m.position.set(x * S, y * S, z * S); } else m.position.set(x * S, y * S, z * S); m.castShadow = true; g.add(m); return m; };
    const glow = (color) => new THREE.MeshStandardMaterial({ color: 0x222222, emissive: color, emissiveIntensity: 0, roughness: 0.4 });
    let w = 0.03, h = 0.03, t = 0.006; const v = { group: g, dyn: null };
    const pcb = (ww, hh, mat) => { w = ww; h = hh; box(ww, hh, 0.0016, mat, 0, 0, 0.003); box(ww * 0.34, hh * 0.3, 0.002, pm.chip, 0, 0, 0.0046); for (let i = 0; i < n; i++) box(0.0022, 0.005, 0.006, pm.black, (i - (n - 1) / 2) * Math.min(0.0045, ww / n), -hh / 2 + 0.004, 0.0046); };
    switch (d.type) {
      case 'battery': { const k = Math.cbrt(Math.max(0.03, CAT.battery.mass(d.p)) / 0.15); w = 0.036 * k; h = 0.075 * k; t = 0.02 * k; box(w, h, t, pm.blue, 0, 0, 0, 0.003); box(w * 1.01, h * 0.25, t * 1.01, pm.yellow, 0, h * 0.18, 0); break; }
      case 'supply': w = 0.2; h = 0.11; t = 0.14; box(w, h, t, pm.white, 0, 0, 0, 0.006); box(0.09, 0.04, 0.002, pm.chip, -0.04, 0.02, t); cyl(0.012, 0.01, pm.black, 0.05, 0.02, t); cyl(0.006, 0.008, P_RED, 0.03, -0.03, t); cyl(0.006, 0.008, pm.black, 0.06, -0.03, t); break;
      case 'mcu': { w = 0.05; h = 0.07; box(w, h, 0.0016, pm.pcbTeal, 0, 0, 0.003); box(0.012, 0.03, 0.003, pm.chip, 0.002, -0.006, 0.0046); box(0.012, 0.014, 0.007, pm.silver, -0.008, 0.03, 0.0046); for (const x of [-1, 1]) box(0.003, 0.058, 0.007, pm.black, x * 0.0215, -0.003, 0.0046);
        const led = cyl(0.0018, 0.002, glow(0xffb000), 0.012, 0.02, 0.0046); v.dyn = () => { const s = d.s; led.material.emissiveIntensity = s.running && s.mode[13] === 1 && (s.pwm[13] >= 0 ? s.pwm[13] : s.lvl[13]) ? 2.5 : 0; }; break; }
      case 'emg': pcb(0.022, 0.052, pm.pcbRed); for (const y of [-0.016, 0.016]) cyl(0.006, 0.003, pm.silver, 0, y, 0); break;
      case 'electrode': { const r = Math.sqrt(d.p.area) / 200 * 1.05; w = h = r * 2; cyl(r, 0.0022, pm.foam); cyl(0.0045, 0.004, pm.silver, 0, 0, 0.0022); break; }
      case 'bioamp': pcb(0.026, 0.032, pm.pcbPurple); break;
      case 'imu': pcb(0.017, 0.021, pm.pcbBlue); break;
      case 'reg': pcb(0.02, 0.03, pm.pcbGreen); box(0.008, 0.008, 0.006, pm.black, 0, 0.006, 0.0046); break;
      case 'driver': pcb(0.03, 0.032, pm.pcbRed); box(0.014, 0.014, 0.011, pm.black, 0, 0.004, 0.0046); break;
      case 'angle': w = h = 0.026; cyl(0.012, 0.013, pm.black); box(0.006, 0.05, 0.003, pm.alu, 0, -0.025, 0.013); break;
      case 'flex': w = 0.01; h = 0.08; box(0.009, 0.078, 0.0012, pm.amber); break;
      case 'fsr': w = h = 0.02; cyl(0.0095, 0.0008, pm.black); cyl(0.007, 0.001, pm.copper); break;
      case 'temp': pcb(0.009, 0.013, pm.pcbBlack); break;
      case 'soil': w = 0.022; h = 0.09; box(0.022, 0.09, 0.0016, pm.pcbBlack, 0, 0.02, 0); break;
      case 'ldr': w = h = 0.012; cyl(0.005, 0.003, pm.amber); break;
      case 'ppg': { w = h = 0.018; cyl(0.0085, 0.002, pm.pcbBlack); const l = cyl(0.002, 0.001, glow(0x33ff66), 0, 0, 0.002); v.dyn = () => { l.material.emissiveIntensity = d.s.on ? 1 + d.s.v : 0; }; break; }
      case 'motor': { w = 0.05; h = 0.1; cyl(0.024, 0.03, pm.steel); cyl(0.013, 0.014, pm.alu, 0, 0, 0.03); const can = cyl(0.017, 0.055, pm.silver, 0, 0.05, 0.016, 'y'); void can;
        box(0.02, 0.15, 0.004, pm.alu, 0, -0.085, 0.002, 0.002); const prox = new THREE.Group(); g.add(prox); const pb = new THREE.Mesh(new RoundedBoxGeometry(0.02 * S, 0.15 * S, 0.004 * S, 2, 0.002 * S), pm.alu); pb.position.set(0, 0.085 * S, 0.004 * S); pb.castShadow = true; prox.add(pb); v.prox = prox; break; }
      case 'servo': if (d.p.model === 'micro') { // 9 g 급: 축이 이음 축과 겹치게 놓는다
          w = 0.014; h = 0.03; box(0.0125, 0.0232, 0.0225, pm.blue, 0, -0.0055, 0.0015, 0.0012); box(0.0125, 0.0325, 0.0024, pm.blue, 0, -0.0055, 0.017, 0.0008); cyl(0.0058, 0.004, pm.blue, 0, 0, -0.0025); cyl(0.0024, 0.0035, pm.white, 0, 0, -0.006); break; }
      // eslint-disable-next-line no-fallthrough
      case 'servo_std': { w = 0.04; h = 0.05; box(0.02, 0.04, 0.036, pm.black, 0, 0.012, 0, 0.002); cyl(0.011, 0.004, pm.white, 0, 0, 0.036); box(0.012, 0.11, 0.003, pm.alu, 0, -0.06, 0.037, 0.002);
        const prox = new THREE.Group(); g.add(prox); const pb = new THREE.Mesh(new RoundedBoxGeometry(0.016 * S, 0.1 * S, 0.003 * S, 2, 0.0014 * S), pm.alu); pb.position.set(0, 0.075 * S, 0.003 * S); prox.add(pb); v.prox = prox; break; }
      case 'linact': { w = 0.03; h = 0.07; box(0.02, 0.062, 0.02, pm.black, 0.019, -0.012, -0.01, 0.003); box(0.04, 0.02, 0.022, pm.alu, 0.009, -0.05, -0.011, 0.003); cyl(0.0025, 0.012, pm.copper, 0.019, 0.024, 0, 'y'); break; }
      case 'loadcell': { w = 0.014; h = 0.03; box(0.014, 0.03, 0.014, pm.alu, 0, -0.085, -0.007, 0.002); box(0.01, 0.014, 0.0016, pm.pcbGreen, 0, -0.085, 0.0072); break; }
      case 'ems': { w = 0.056; h = 0.096; t = 0.018; box(w, h, t, pm.white, 0, 0, 0, 0.005); const scr = box(0.036, 0.03, 0.0012, glow(0x35d0ff), 0, 0.02, t); cyl(0.009, 0.006, pm.gray, 0, -0.022, t); v.dyn = () => { scr.material.emissiveIntensity = d.s.on ? 0.5 + 1.6 * d.s.ctrl : 0; }; break; }
      case 'pam': { w = 0.03; h = 0.24; const k = d.p.dia / 20; const tube = cyl(0.011 * k, 0.2, pm.gray, 0, 0.12, 0.014, 'y'); cyl(0.013 * k, 0.014, pm.alu, 0, 0.225, 0.014, 'y'); cyl(0.013 * k, 0.014, pm.alu, 0, 0.015, 0.014, 'y'); v.dyn = () => { const b = 1 + 0.5 * Math.min(1, d.s.p / 400e3); tube.scale.set(b, 1, b); }; break; }
      case 'sma': { w = 0.01; h = 0.14; const wire = cyl(0.0022, 0.13, glow(0xff5a1a), 0, 0.05, 0.004, 'y'); wire.material.color.set(0xb87333); v.dyn = () => { wire.material.emissiveIntensity = Math.max(0, (d.s.T - 45) / 60); }; break; }
      case 'vibe': w = h = 0.012; cyl(0.005, 0.0027, pm.silver); break;
      case 'buzzer': w = h = 0.014; cyl(0.006, 0.007, pm.black); break;
      case 'res': w = 0.012; h = 0.006; cyl(0.0012, 0.0065, pm.beige, 0, 0, 0.003, 'x'); break;
      case 'cap': w = h = 0.008; cyl(0.0032, 0.008, pm.blue); break;
      case 'diode': w = 0.01; h = 0.005; cyl(0.0012, 0.005, pm.black, 0, 0, 0.003, 'x'); break;
      case 'led': { w = h = 0.008; const col = { red: 0xff2a1a, green: 0x2aff4a, yellow: 0xffd21a, blue: 0x2a6aff, white: 0xffffff }[d.p.color]; const m = glow(col); m.color.set(col).multiplyScalar(0.35); const b = cyl(0.0026, 0.006, m); v.dyn = () => { b.material.emissiveIntensity = d.fault ? 0 : d.s.lum * 3; }; break; }
      case 'pot': w = h = 0.014; box(0.012, 0.012, 0.007, pm.blue); cyl(0.004, 0.008, pm.white, 0, 0, 0.007); break;
      case 'nmos': w = 0.012; h = 0.02; box(0.01, 0.009, 0.0045, pm.black, 0, -0.003, 0); box(0.01, 0.007, 0.0013, pm.silver, 0, 0.005, 0); break;
      case 'switch': { w = 0.014; h = 0.02; box(0.012, 0.018, 0.008, pm.black); const lv = box(0.004, 0.006, 0.008, pm.silver, 0, 0.004, 0.008); v.dyn = () => { lv.position.y = (d.p.on ? 0.004 : -0.004) * S; }; break; }
      case 'pump': w = 0.03; h = 0.045; cyl(0.012, 0.035, pm.black, 0, 0.01, 0.012, 'y'); cyl(0.003, 0.06, pm.white, 0.012, 0.03, 0.012, 'y'); break;
      case 'lamp': { w = 0.12; h = 0.05; const pnl = box(0.12, 0.05, 0.012, glow(0xff9de0), 0, 0, 0, 0.003); pnl.material.color.set(0x444444); v.dyn = () => { pnl.material.emissiveIntensity = Math.min(3, d.s.out / 2000); }; break; }
      case 'fan': { w = h = 0.07; box(0.07, 0.07, 0.022, pm.black, 0, 0, 0, 0.004); const bl = new THREE.Group(); for (let i = 0; i < 5; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.024 * S, 0.009 * S, 0.002 * S), pm.gray); b.position.set(Math.cos(i * 1.257) * 0.016 * S, Math.sin(i * 1.257) * 0.016 * S, 0.024 * S); b.rotation.z = i * 1.257; bl.add(b); } g.add(bl); v.dyn = (dt) => { bl.rotation.z += d.s.out * 9 * dt; }; break; }
      default: pcb(0.02, 0.02, pm.pcbGreen);
    }
    v.w = w * S; v.h = h * S; v.n = n;
    v.alert = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff2a1a })); v.alert.position.set(0, h * S / 2 + 0.014, 0.012); v.alert.visible = false; g.add(v.alert);
    g.userData.dev = d.id; return v;
  }
  /** 부품 핀의 월드 좌표 */
  pinWorld(devId, pinId, out) {
    const v = this.devG.get(devId), d = this.world.device(devId); if (!v || !d) return false;
    const k = CAT[d.type].pins.findIndex((p) => p.id === pinId);
    out.set((k - (v.n - 1) / 2) * Math.min(0.006, v.w / Math.max(v.n, 1)), -v.h / 2 + 0.004, 0.008).applyMatrix4(v.group.matrixWorld); return true;
  }
  _placeDevices(dt) {
    const w = this.world, subj = w.subj, st = STATIONS[w.active], pos = this.tmpV, nrm = this.tmpN, sp = st.pos;
    const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = this.tmpM;
    for (const d of w.build.devices) {
      const v = this.devG.get(d.id); if (!v) continue; const g = v.group, site = d.mount !== 'bench' ? subj.sites.get(d.mount) : null;
      const arr = [0, 0, 0], nr = [0, 0, 1];
      if (site && subj.siteWorld(d.mount, arr, nr)) {
        Z.set(nr[0], nr[1], nr[2]).normalize();
        if (subj.mb && site.body != null) { const R = subj.mb.R, k = 9 * site.body; Y.set(R[k + 1], R[k + 4], R[k + 7]);
          if (site.yax) { const a = site.yax; Y.set(R[k] * a[0] + R[k + 1] * a[1] + R[k + 2] * a[2], R[k + 3] * a[0] + R[k + 4] * a[1] + R[k + 5] * a[2], R[k + 6] * a[0] + R[k + 7] * a[1] + R[k + 8] * a[2]); }
          else if (site.elem && subj.mech) { const e = subj.mech.elemById.get(site.elem); if (e && e.L > 0) Y.set(e.pb[0] - e.pa[0], e.pb[1] - e.pa[1], e.pb[2] - e.pa[2]).normalize(); } // 지지대에 단 부품은 지지대 방향으로
        } else Y.set(0, 1, 0);
        if (Math.abs(Y.dot(Z)) > 0.92) Y.set(0, 0, 1);
        X.crossVectors(Y, Z).normalize(); Y.crossVectors(Z, X).normalize();
        M.makeBasis(X, Y, Z); g.quaternion.setFromRotationMatrix(M); g.position.set(sp[0] + arr[0], sp[1] + arr[1], sp[2] + arr[2]); if (v.dy && !site.mech) g.position.addScaledVector(Y, v.dy);
        if (v.prox && subj.mb && site.dofs) { // 몸쪽 분절에 고정되는 지지대: 관절각만큼 반대로 돌린다
          const pb = subj.mb.parent[site.dofs[0].i], R = subj.mb.R, k = 9 * pb; const py = this.tmpN.set(R[k + 1], R[k + 4], R[k + 7]);
          const ang = Math.atan2(py.dot(X), py.dot(Y)); v.prox.rotation.z = -ang;
        }
      } else {
        const i = v.benchIdx, col = i % 4, row = Math.floor(i / 4);
        g.position.set(sp[0] + st.bench[0] + (col - 1.5) * 0.085, sp[1] + st.bench[1], sp[2] + st.bench[2] + row * 0.1 - 0.05); g.rotation.set(-Math.PI / 2, 0, 0);
      }
      g.updateMatrixWorld(true);
      if (v.dyn) v.dyn(dt);
      v.alert.visible = !!d.fault && Math.floor(performance.now() / 300) % 2 === 0;
    }
  }
  /**
   * 몸에 단 두 부품 사이의 전선이 지나갈 길(월드 좌표 점들)을 만든다: 팔다리의 바깥 옆선을 따라 몸통 쪽으로 가고, 팔과 다리 사이는 등을 타고 내려간다.
   * 사람에게만 쓴다. 길을 만들 수 없으면 null(그러면 늘어진 선으로 그린다).
   */
  _route(subj, sa, sb, A, B, out) {
    if (subj.id !== 'human' || !sa || !sb || sa.body == null || sb.body == null) return null;
    const mb = subj.mb, s = subj.geom.s, bi = subj.bi, R = mb.R, o = mb.o;
    const offBody = (b) => { while (b >= subj.n0) { b = mb.parent[b]; if (b < 0) return true; } return false; };   // 평지(조립대)에 세운 기구에 달린 부품: 몸을 따라가는 길이 없다
    if (offBody(sa.body) || offBody(sb.body)) return null;
    const cls = (b) => { // 몸체 → [부위, 좌우, 단계]. 기구의 링크는 붙어 있는 원래 몸체로 본다
      while (b >= subj.n0) b = mb.parent[b]; const nm = mb.names[b], sd = nm[1] === '_' ? nm[0] : '';
      if (/wrist/.test(nm)) return ['arm', sd, 3]; if (/elbow|prosup/.test(nm)) return ['arm', sd, 2]; if (/_sh_/.test(nm)) return ['arm', sd, 1];
      if (/ankle/.test(nm)) return ['leg', sd, 3]; if (/knee/.test(nm)) return ['leg', sd, 2]; if (/_hip_/.test(nm)) return ['leg', sd, 1];
      return [/lum|neck/.test(nm) ? 'T' : 'P', '', 0];
    };
    const a = cls(sa.body), b = cls(sb.body); if (a[0] === b[0] && a[1] === b[1] && a[2] === b[2]) return null;
    let n = 0; const put = (body, x, y, z) => { const k = 9 * body, j = 3 * body; out[n++].set(o[j] + R[k] * x + R[k + 1] * y + R[k + 2] * z, o[j + 1] + R[k + 3] * x + R[k + 4] * y + R[k + 5] * z, o[j + 2] + R[k + 6] * x + R[k + 7] * y + R[k + 8] * z); };
    // 팔다리 옆선: 분절 좌표에서 바깥쪽(오른쪽은 −x)으로 피부 반지름만큼 나간 점들. [몸체, y, 반지름]
    const LIMB = { arm: [['_sh_rot', 0, 0.054], ['_sh_rot', -0.16, 0.045], ['_elbow', 0.0, 0.041], ['_elbow', -0.11, 0.037], ['_elbow', -0.245, 0.028]], leg: [['_hip_rot', -0.02, 0.086], ['_hip_rot', -0.21, 0.077], ['_knee', 0.0, 0.054], ['_knee', -0.2, 0.049], ['_knee', -0.41, 0.036]] };
    const limb = (kind, sd, level, outward) => { // 단계 level 인 분절에서 몸통까지(outward=false) 또는 그 반대
      const L = LIMB[kind], x = sd === 'r' ? -1 : 1, last = level >= 3 ? 4 : level === 2 ? 3 : 1, idx = []; for (let i = 0; i <= last; i++) idx.push(i); if (!outward) idx.reverse();
      for (const i of idx) put(bi[sd + L[i][0]], x * (L[i][2] + 0.004) * s, L[i][1] * s, kind === 'leg' ? -0.01 * s : -0.004 * s);
    };
    const back = (sd, up) => { const x = sd === 'l' ? 1 : -1, pt = [[bi.lum_rot, 0.165, 0.395, -0.05], [bi.lum_rot, 0.07, 0.3, -0.083], [bi.lum_rot, 0.065, 0.12, -0.08], [bi.root_rz, 0.07, 0.1, -0.063], [bi.root_rz, 0.15, 0.06, -0.04]]; if (up) pt.reverse(); return pt.map((p) => [p[0], x * p[1] * s, p[2] * s, p[3] * s]); };
    const sideOf = (c, st) => c[1] || (st.pos[0] > 0 ? 'l' : 'r');
    if (a[0] === b[0] && a[1] === b[1]) { // 같은 팔(다리) 안: 사이의 관절만 지난다
      const L = LIMB[a[0]], x = a[1] === 'r' ? -1 : 1, lo = Math.min(a[2], b[2]), hi = Math.max(a[2], b[2]), idx = []; for (let i = lo === 1 ? 2 : 4; i <= (hi >= 3 ? 4 : 2); i++) idx.push(i); if (a[2] > b[2]) idx.reverse();
      for (const i of idx) put(bi[a[1] + L[i][0]], x * (L[i][2] + 0.004) * s, L[i][1] * s, -0.004 * s);
      return n;
    }
    const limbA = a[0] === 'arm' || a[0] === 'leg', limbB = b[0] === 'arm' || b[0] === 'leg';
    if (limbA) limb(a[0], a[1], a[2], false);
    // 몸통 구간: 어깨 ↔ 골반 옆은 등을 타고 간다
    const topA = a[0] === 'arm' || a[0] === 'T', topB = b[0] === 'arm' || b[0] === 'T', sdA = sideOf(a, sa), sdB = sideOf(b, sb);
    if (limbA && limbB && a[0] === b[0]) { // 양팔 또는 양다리: 등(허리) 가운데를 건넌다
      const P = back(sdA, false), Q = back(sdB, false); if (a[0] === 'arm') { put(...P[0]); put(...P[1]); put(...Q[1]); put(...Q[0]); } else { put(...P[4]); put(...P[3]); put(...Q[3]); put(...Q[4]); }
    } else if (topA !== topB) { const P = back(limbA ? sdA : limbB ? sdB : sdA, !topA); let i0 = 0, i1 = 4; if (a[0] === 'T') i0 = 1; if (a[0] === 'P') i0 = 1; if (b[0] === 'T' || b[0] === 'P') i1 = 3; for (let i = i0; i <= i1; i++) put(...P[i]); }
    else if (limbA !== limbB) { const P = back(limbA ? sdA : sdB, false), top = limbA ? topA : topB; if (limbA) put(...P[top ? 0 : 4]); else put(...P[top ? 0 : 4]); }
    if (limbB) limb(b[0], b[1], b[2], true);
    return n;
  }
  _wires() {
    const w = this.world, subj = w.subj, sp = STATIONS[w.active].pos, A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), P0 = new THREE.Vector3(), P1 = new THREE.Vector3(), D = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), q = this.tmpQ, M = this.tmpM, S = new THREE.Vector3(), col = new THREE.Color();
    if (!this._wp) { this._wp = []; for (let i = 0; i < 40; i++) this._wp.push(new THREE.Vector3()); }
    const W = this._wp; let n = 0; const SEG = 14, max = this.wireMesh.instanceMatrix.count;
    const seg = (rad) => { D.subVectors(P1, P0); const l = D.length(); if (l > 1e-6 && n < max) { q.setFromUnitVectors(up, D.multiplyScalar(1 / l)); S.set(rad, l * 1.05, rad); C.addVectors(P0, P1).multiplyScalar(0.5); M.compose(C, q, S); this.wireMesh.setMatrixAt(n, M); this.wireMesh.setColorAt(n, col); n++; } P0.copy(P1); };
    for (const wr of w.build.wires) {
      const ia = wr.a.indexOf('.'), ib = wr.b.indexOf('.'), da = w.device(wr.a.slice(0, ia)), db = w.device(wr.b.slice(0, ib));
      if (!da || !db || !this.pinWorld(da.id, wr.a.slice(ia + 1), A) || !this.pinWorld(db.id, wr.b.slice(ib + 1), B)) continue;
      col.set(wr.hot ? '#ff3a1a' : wr.color); const rad = wr.awg === 18 ? 0.0022 : wr.awg === 26 ? 0.0011 : 0.0016;
      const k = da.mount !== 'bench' && db.mount !== 'bench' && subj.mb ? this._route(subj, subj.sites.get(da.mount), subj.sites.get(db.mount), A, B, W) : null;
      if (k) { // 몸을 따라가는 선: 길목 점들을 매끄럽게 잇는다(캐트멀-롬)
        for (let i = k; i > 0; i--) W[i].copy(W[i - 1]).add(C.set(sp[0], sp[1], sp[2])); W[0].copy(A); W[k + 1].copy(B); const N = k + 2;
        P0.copy(A);
        for (let i = 0; i < N - 1; i++) {
          const p0 = W[Math.max(0, i - 1)], p1 = W[i], p2 = W[i + 1], p3 = W[Math.min(N - 1, i + 2)], len = p1.distanceTo(p2), steps = Math.max(1, Math.min(8, Math.round(len / 0.035)));
          for (let j = 1; j <= steps; j++) { const t = j / steps, t2 = t * t, t3 = t2 * t;
            P1.set(0.5 * (2 * p1.x + (p2.x - p0.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (3 * p1.x - p0.x - 3 * p2.x + p3.x) * t3), 0.5 * (2 * p1.y + (p2.y - p0.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (3 * p1.y - p0.y - 3 * p2.y + p3.y) * t3), 0.5 * (2 * p1.z + (p2.z - p0.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (3 * p1.z - p0.z - 3 * p2.z + p3.z) * t3));
            seg(rad); }
        }
        continue;
      }
      const len = A.distanceTo(B), sag = Math.min(0.25, len * 0.22 + 0.01), mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2 - sag, mz = (A.z + B.z) / 2;
      P0.copy(A);
      for (let j = 1; j <= SEG; j++) { const t = j / SEG, u = 1 - t; P1.set(u * u * A.x + 2 * u * t * mx + t * t * B.x, u * u * A.y + 2 * u * t * my + t * t * B.y, u * u * A.z + 2 * u * t * mz + t * t * B.z); seg(rad); }
    }
    this.wireMesh.count = n; this.wireMesh.instanceMatrix.needsUpdate = true; if (this.wireMesh.instanceColor) this.wireMesh.instanceColor.needsUpdate = true;
  }
  // ------------------------------------------------------------ 부착 위치 표시/선택
  _sites() {
    for (const m of this.siteMarks) this.siteG.remove(m); this.siteMarks = [];
    const subj = this.world.subj, st = STATIONS[this.world.active], r = Math.max(0.0035, st.dist * 0.0042);
    const geo = new THREE.SphereGeometry(r, 12, 10);
    for (const s of subj.sites.values()) { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: KIND_COLOR[s.kind] || 0x888888, transparent: true, opacity: 0.9, depthTest: false })); m.renderOrder = 20; m.userData.site = s.id; m.userData.kind = s.kind; m.visible = false; this.siteG.add(m); this.siteMarks.push(m); }
  }
  /** kinds: 보여줄 부위 종류 배열(null 이면 숨김). sel: 강조할 부위 id */
  showSites(kinds, sel) { this.siteFilter = kinds; this.siteSel = sel || null; }
  _placeSites() {
    const subj = this.world.subj, sp = STATIONS[this.world.active].pos, a = [0, 0, 0], f = this.siteFilter, pulse = 1 + 0.25 * Math.sin(performance.now() / 180);
    for (const m of this.siteMarks) { m.visible = !!f && f.includes(m.userData.kind); if (!m.visible) continue; subj.siteWorld(m.userData.site, a); m.position.set(sp[0] + a[0], sp[1] + a[1], sp[2] + a[2]); m.scale.setScalar(m.userData.site === this.siteSel ? 1.9 * pulse : 1); }
  }
  /** 화면 좌표(px) 선택 → {site} | {dev} | null */
  pick(x, y) {
    const rect = this.canvas.getBoundingClientRect(), [w, h] = this.size;
    const nx = ((x - rect.left) / w) * 2 - 1, ny = -(((y - rect.top) / h) * 2 - 1); // 시야 이동(view offset)은 투영 행렬에 이미 들어 있다
    this.ray.setFromCamera({ x: nx, y: ny }, this.camera);
    if (this.siteFilter) { // 손가락 크기를 고려해 가장 가까운 표식을 화면 거리로 고른다
      let best = null, bd = 34; const v = this.tmpV;
      for (const m of this.siteMarks) if (m.visible) { v.copy(m.position).project(this.camera); const px = (v.x - nx) * w / 2, py = (v.y - ny) * h / 2, dd = Math.hypot(px, py); if (dd < bd && v.z < 1) { bd = dd; best = m; } }
      if (best) return { site: best.userData.site };
    }
    const hits = this.ray.intersectObjects(this.devRoot.children, true);
    for (const hit of hits) { let o = hit.object; while (o && !o.userData.dev) o = o.parent; if (o) return { dev: o.userData.dev }; }
    const mp = this.mech.pick(this.ray); if (mp && !this.mech.platePick) return { mech: mp };
    if (this.mech.pickPlate(this.ray)) return { plate: true };       // 평지(조립대)를 눌렀다
    if (mp) return { mech: mp };
    return null;
  }
  // ------------------------------------------------------------ 소품
  _updateProps(dt) {
    const P = this.props, w = this.world, subj = w.subjects.get('human'), act = w.active === 'human', sc = act ? subj.scenario : null, pr = (sc && sc.props) || [];
    const s = subj.geom.s, mb = subj.mb;
    P.dumbbell.visible = act && pr.includes('dumbbell') && subj.P.load > 0;
    if (P.dumbbell.visible) { const hi = subj.bi.r_wrist_dev, R = mb.R, o = mb.o, k = 9 * hi, j = 3 * hi, p = [0, -0.088 * s, 0.03 * s]; const rr = 0.028 + 0.013 * Math.cbrt(subj.P.load), th = 0.018 + 0.006 * Math.cbrt(subj.P.load);
      P.dumbbell.matrix.set(R[k], R[k + 1], R[k + 2], o[j] + R[k] * p[0] + R[k + 1] * p[1] + R[k + 2] * p[2], R[k + 3], R[k + 4], R[k + 5], o[j + 1] + R[k + 3] * p[0] + R[k + 4] * p[1] + R[k + 5] * p[2], R[k + 6], R[k + 7], R[k + 8], o[j + 2] + R[k + 6] * p[0] + R[k + 7] * p[1] + R[k + 8] * p[2], 0, 0, 0, 1); P.dumbbell.matrixWorldNeedsUpdate = true;
      for (const wd of P.dbW) wd.scale.set(rr, th, rr); }
    const hsk = this.skins.get('human'); if (hsk) { const cb = act && pr.includes('box') ? 0.3 * (sc.carry || 0) : 0, objs = (subj.mech && subj.mech.objs) || [], cup = (sd) => (objs.some((o) => (o.src.at || 'R_palm') === sd + '_palm') ? (subj.spec.skinPts[0] ? subj.spec.skinPts[0].cup : 0.35) : 0.28); // 물체를 받치는 손은 접촉 계산에 쓰는 모양만큼 오므린다
      hsk.setGrip(P.dumbbell.visible ? 1 : cup('R') + cb, cup('L') + cb, dt); }
    P.box.visible = act && pr.includes('box');
    if (P.box.visible) { const a = mb.toWorld(subj.bi.r_wrist_dev, [0, -0.09 * s, 0], [0, 0, 0]), b = mb.toWorld(subj.bi.l_wrist_dev, [0, -0.09 * s, 0], [0, 0, 0]); const c = sc.carry || 0; const hx = (a[0] + b[0]) / 2, hy = (a[1] + b[1]) / 2 - 0.02, hz = (a[2] + b[2]) / 2 + 0.06; P.box.position.set(hx * c, 0.12 * (1 - c) + hy * c, 0.42 * (1 - c) + hz * c); }
    P.pack.visible = act && sc.id === 'walk' && subj.P.pack > 0;
    if (P.pack.visible) { const b = subj.bi.lum_rot, R = mb.R, o = mb.o, k = 9 * b, j = 3 * b, g = Math.cbrt(Math.max(4, subj.P.pack) / 20), p = [0, 0.28 * s, -0.176 * s * (0.55 + 0.45 * g)];
      P.pack.matrix.set(R[k] * g, R[k + 1] * g, R[k + 2] * g, o[j] + R[k] * p[0] + R[k + 1] * p[1] + R[k + 2] * p[2], R[k + 3] * g, R[k + 4] * g, R[k + 5] * g, o[j + 1] + R[k + 3] * p[0] + R[k + 4] * p[1] + R[k + 5] * p[2], R[k + 6] * g, R[k + 7] * g, R[k + 8] * g, o[j + 2] + R[k + 6] * p[0] + R[k + 7] * p[1] + R[k + 8] * p[2], 0, 0, 0, 1); P.pack.matrixWorldNeedsUpdate = true;
      const inside = !!(subj.mech && subj.mech.elems.length); P.packShell.material.opacity = inside ? 0.3 : 0.94; P.packShell.material.depthWrite = !inside; P.packShell.material.transparent = inside; }
    P.treadmill.visible = act && pr.includes('treadmill');
    if (P.treadmill.visible) { const T = sc.period(subj); P.treadmill.userData.belt.material.map.offset.y -= subj.P.speed * dt / 1.9 * 4 * (w.running ? w.speed : 0); void T; }
    P.pusher.visible = act && pr.includes('pusher');
    if (P.pusher.visible && !subj.fall && sc.point) { const dir = subj.P.front ? -1 : 1, pt = mb.toWorld(subj.bi.lum_rot, sc.point(subj), [0, 0, 0]), gap = 0.004 + 0.3 * (1 - (sc.amt || 0)); P.pusher.position.set(pt[0], pt[1], pt[2] - dir * gap); P.pusher.rotation.y = dir > 0 ? 0 : Math.PI; }
    P.chair.visible = act && pr.includes('chair');
    if (P.chair.visible) { const y = mb.q[subj.bi.root_ty] - 0.115 * s; P.chair.position.set(0, y, mb.q[subj.bi.root_tz]); P.chair.traverse((o) => { if (o.userData.leg) { o.scale.y = y; o.position.y = -y / 2; } }); }
    const dog = w.subjects.get('dog'); const dsc = w.active === 'dog' ? dog.scenario : null, dp = (dsc && dsc.props) || [];
    P.dogTm.visible = dp.includes('treadmill'); if (P.dogTm.visible) P.dogTm.userData.belt.material.map.offset.y -= dog.P.speed * dt / 1.5 * 4 * (w.running ? w.speed : 0);
    P.sling.visible = dp.includes('sling');
  }
  // ------------------------------------------------------------ 프레임
  /** 몸에 찬 부품을 고정하는 밴드(사람 메시 단면을 따라 만든다) */
  _bands() {
    for (const b of this.bands) { b.parent && b.parent.remove(b); b.geometry.dispose(); } this.bands.length = 0;
    const w = this.world, sk = this.skins.get(w.active), rig = this.rigs.get(w.active), subj = w.subj; if (!sk || !rig || !rig.G || !subj.mb) return;
    const mb = subj.mb, done = new Set(), trunk = [mb.index.root_ry, mb.index.root_rx, mb.index.root_rz, mb.index.lum_flex, mb.index.lum_bend, mb.index.lum_rot];
    const groupOf = (b) => { if (/wrist_dev|ankle/.test(mb.names[b])) return null; if (trunk.includes(b)) return trunk; const g = [b]; let p = mb.parent[b]; while (p >= 0 && mb.mass[p] === 0 && !trunk.includes(p)) { g.push(p); p = mb.parent[p]; } return g; };
    for (const d of w.build.devices) {
      const s = d.mount !== 'bench' ? subj.sites.get(d.mount) : null; if (!s || s.body == null || done.has(s.id)) continue;
      if (!(s.kind === 'mount' || (s.kind === 'pulse' && /wristp/.test(s.id)))) continue;
      const grp = groupOf(s.body); if (!grp) continue;
      const sec = sk.section(s.body, s.pos[1], grp); if (!sec) continue;
      const m = new THREE.Mesh(bandGeometry(sec, s.pos[1], s.kind === 'pulse' ? 0.02 : grp === trunk ? 0.042 : 0.03), this.pm.band); m.castShadow = true; m.receiveShadow = true; rig.G(s.body).add(m); this.bands.push(m); done.add(s.id);
    }
  }
  /** 피험체가 자리를 벗어나면(넘어짐 등) 시선과 조명이 따라간다 */
  _follow(dt) {
    const s = this.world.subj; if (!s.mb) return; const o = s.mb.o, sp = STATIONS[this.world.active].pos; let x = 0, y = 0, z = 0, n = 0, lo = 1e9, hi = -1e9;
    for (let i = 0, nb = s.n0 || s.mb.n; i < nb; i++) if (s.mb.mass[i] > 0) { x += o[3 * i]; y += o[3 * i + 1]; z += o[3 * i + 2]; n++; lo = Math.min(lo, o[3 * i + 1]); hi = Math.max(hi, o[3 * i + 1]); } // 몸의 몸체만(만든 기구·조립대는 빼고)
    if (!n) return; const c = this.tmpV.set(sp[0] + x / n, sp[1] + (lo + hi) / 2, sp[2] + z / n);
    if (!this.track || this.trackId !== this.world.active) { this.track = c.clone(); this.trackId = this.world.active; return; }
    const d = this.tmpN.subVectors(c, this.track); if (d.lengthSq() < 1e-8) return;
    d.multiplyScalar(Math.min(1, dt * 3.5)); this.track.add(d);
    if (!this.fly) { this.controls.target.add(d); this.camera.position.add(d); }
    this.sun.target.position.add(d); this.sun.position.add(d); this.rimA.position.add(d); this.rimA.target.position.add(d); this.rimB.position.add(d); this.rimB.target.position.add(d); this.floorU.uFocus.value.x += d.x; this.floorU.uFocus.value.z += d.z;
  }
  /** 분위기: 무대 조명이 서서히 켜지고, 피부·홀로그램·힘판·심도에 그때그때의 값을 넘긴다 */
  _atmos(dt, sk) {
    const w = this.world, now = performance.now() / 1000;
    this.lit = Math.min(1, this.lit + dt / 1.6); const e = this.lit * this.lit * (3 - 2 * this.lit);
    this.fx.mOut.uniforms.uExposure.value = 0.25 + 0.75 * e; this.floorU.uLit.value = e; this.stage.update(dt, e, this.size[1]);
    // 심도: 초점은 바라보는 중심, 가까이 다가갈수록 배경이 더 흐려진다
    const d = this.camera.position.distanceTo(this.controls.target); this.fx.focus += (d - this.fx.focus) * Math.min(1, dt * 8); this.fx.dofK = this.dofOn === false ? 0 : Math.min(1, 0.62 + 0.5 / Math.max(d, 0.4));
    for (const m of this.ghosts) m.userData.u.uTime.value = now;
    if (sk) { const u = sk.solid.userData.u; if (u && u.uKeyDir) { u.uKeyDir.value.copy(this.sun.position).sub(this.sun.target.position).normalize().transformDirection(this.camera.matrixWorldInverse); u.uKeyCol.value.copy(this.sun.color).multiplyScalar(this.sun.intensity); } if (sk.ghost.userData.u) sk.ghost.userData.u.uTime.value = now; }
    // 힘판: 발마다 압력 중심과 세기(체중 대비)
    const s = w.subj, U = this.plateU; U.uCop.value[0].z = U.uCop.value[1].z = 0;
    if (w.active === 'human' && s.grf && this.plates[0].visible) { const bw = (s.massCarried || s.mb.totalMass()) * 9.81; let i = 0; for (const g of s.grf) { if (i > 1) break; U.uCop.value[i].set(g.p[0], g.p[2], Math.max(0, g.f[1]) / bw * 1.8, 0); const dx = g.toe[0] - g.heel[0], dz = g.toe[2] - g.heel[2], l = Math.hypot(dx, dz) || 1; U.uDir.value[i].set(dx / l, dz / l); i++; } }
  }
  // ------------------------------------------------------------ 프레임
  frame(dtMs) {
    this.started = true; this._adapt(dtMs); const dt = dtMs / 1000, w = this.world;
    if (this.shown !== w.active) this._show(w.active);
    if (this.buildDirty) this.syncBuild();
    if (this.fly) { const f = this.fly; f.t = Math.min(1, f.t + dt / 0.9); const e = f.t * f.t * (3 - 2 * f.t); this.camera.position.lerpVectors(f.p0, f.p1, e); this.controls.target.lerpVectors(f.t0, f.t1, e); if (f.t >= 1) this.fly = null; }
    const rig = this.rigs.get(w.active), sk = this.skins.get(w.active); if (w.subj.mb) w.subj.mb.fk(); rig.update(); if (sk) sk.update();
    this._follow(dt); this.controls.update();
    if (this.mech.sync(w.subj)) this._sites();
    this.mech.update(w.subj, STATIONS[w.active].pos); this.mech.updatePlate(w.subj, STATIONS[w.active].pos);
    this._updateProps(dt); this._placeDevices(dt); this._wires(); this._placeSites();
    this._atmos(dt, sk);
    this.floorU.tRefl.value = this.fx.refl ? this.fx.refl.texture : null; this.floorU.uReflK.value = this.fx.refl ? 0.85 : 0;
    if (!this._hide) this._hide = [this.floor, this.siteG];
    this.fx.render(this.scene, this.camera, dt, this._hide);
  }
}
const P_RED = new THREE.MeshStandardMaterial({ color: 0xd8392b, roughness: 0.5 });
