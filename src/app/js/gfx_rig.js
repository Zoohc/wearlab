// gfx_rig.js — 절차적 3D 모델: 로프트(단면 보간) 형상, 근골격 리그(피부·뼈·근육), 식물 리그
import * as THREE from 'three';
import { SEG } from './human.js';

const cr = (p0, p1, p2, p3, t) => 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);

/** 단면 목록을 매끄럽게 이어 붙인 관 형상. spec: {axis:'y'|'z', to?, sec:[[위치, r1, r2, o1, o2]]} */
export function loftGeometry(spec, segs = 18, sub = 4, mirror = false) {
  const S = spec.sec.map((s) => [s[0], s[1], s[2], s[3] || 0, s[4] || 0]);
  const rings = [];
  for (let i = 0; i < S.length - 1; i++) {
    const a = S[Math.max(0, i - 1)], b = S[i], c = S[i + 1], d = S[Math.min(S.length - 1, i + 2)];
    for (let k = 0; k < sub; k++) { const t = k / sub; rings.push([b[0] + (c[0] - b[0]) * t, Math.max(1e-4, cr(a[1], b[1], c[1], d[1], t)), Math.max(1e-4, cr(a[2], b[2], c[2], d[2], t)), cr(a[3], b[3], c[3], d[3], t), cr(a[4], b[4], c[4], d[4], t)]); }
  }
  rings.push(S[S.length - 1].slice());
  // 둥근 끝막음
  const cap = (r, dir) => { const out = []; const span = Math.min(r[1], r[2]) * 0.7 * Math.sign(dir) * (spec.to ? 1 / Math.hypot(...spec.to) : 1); for (const a of [0.5, 0.85, 0.99]) out.push([r[0] + span * Math.sin(a * Math.PI / 2) * (S[0][0] < S[S.length - 1][0] ? 1 : -1), r[1] * Math.cos(a * Math.PI / 2), r[2] * Math.cos(a * Math.PI / 2), r[3], r[4]]); return out; };
  const all = [...cap(rings[0], -1).reverse(), ...rings, ...cap(rings[rings.length - 1], 1)];
  let ex, ey, ez; // 축 기저
  if (spec.to) { const d = new THREE.Vector3(...spec.to); if (mirror) d.x = -d.x; ey = d.clone(); const dn = d.clone().normalize(); ex = new THREE.Vector3(1, 0, 0).addScaledVector(dn, -dn.x).normalize(); ez = new THREE.Vector3().crossVectors(ex, dn).normalize(); }
  const pos = new Float32Array(all.length * (segs + 1) * 3), idx = [];
  const m = mirror ? -1 : 1;
  all.forEach((r, i) => {
    for (let j = 0; j <= segs; j++) {
      const th = j / segs * Math.PI * 2, c = Math.cos(th), s = Math.sin(th), o = (i * (segs + 1) + j) * 3;
      if (spec.to) { const u = r[3] + r[1] * c, w = r[4] + r[2] * s; pos[o] = ey.x * r[0] + ex.x * u + ez.x * w; pos[o + 1] = ey.y * r[0] + ex.y * u + ez.y * w; pos[o + 2] = ey.z * r[0] + ex.z * u + ez.z * w; }
      else if (spec.axis === 'z') { pos[o] = m * (r[3] + r[1] * c); pos[o + 1] = r[4] + r[2] * s; pos[o + 2] = r[0]; }
      else { pos[o] = m * (r[3] + r[1] * c); pos[o + 1] = r[0]; pos[o + 2] = r[4] + r[2] * s; }
    }
  });
  for (let i = 0; i < all.length - 1; i++) for (let j = 0; j < segs; j++) { const a = i * (segs + 1) + j, b = a + segs + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  // 면 방향이 안쪽이면 뒤집는다
  g.computeBoundingSphere(); const c0 = g.boundingSphere.center, n = g.attributes.normal, k = Math.floor(all.length / 2) * (segs + 1);
  const outward = (pos[k * 3] - c0.x) * n.getX(k) + (pos[k * 3 + 1] - c0.y) * n.getY(k) + (pos[k * 3 + 2] - c0.z) * n.getZ(k);
  if (outward < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = t; } g.setIndex(idx); g.computeVertexNormals(); }
  return g;
}
export function boneGeometry(a, b, r, flare) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], sec = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10, rr = r + (flare - r) * (Math.exp(-t / 0.09) + Math.exp(-(1 - t) / 0.09)); sec.push([t, rr, rr]); }
  const g = loftGeometry({ to: d, sec }, 8, 1); g.translate(a[0], a[1], a[2]); return g;
}
const setM = (grp, R, o, i) => { const k = 9 * i, j = 3 * i; grp.matrix.set(R[k], R[k + 1], R[k + 2], o[j], R[k + 3], R[k + 4], R[k + 5], o[j + 1], R[k + 6], R[k + 7], R[k + 8], o[j + 2], 0, 0, 0, 1); grp.matrixWorldNeedsUpdate = true; };

// ===================================================================== 근골격 리그
export class MskRig {
  /** opts.skin=false 이면 겉피부를 만들지 않는다(스키닝 메시가 대신한다) */
  constructor(subj, mats, opts = {}) {
    this.subj = subj; this.mats = mats; const mb = subj.mb, vis = subj.vis, s = vis.s, withSkin = opts.skin !== false;
    this.group = new THREE.Group(); this.bodyG = new Array(mb.n).fill(null);
    this.skin = []; this.bones = []; this.mode = { skin: 'xray', muscles: true, bones: true };
    const G = (i) => { if (!this.bodyG[i]) { const g = new THREE.Group(); g.matrixAutoUpdate = false; this.bodyG[i] = g; this.group.add(g); } return this.bodyG[i]; };
    const human = subj.id === 'human', single = !!vis.frog;
    const resolve = (seg, sd) => { const nm = human ? (SEG[seg] || SEG[sd + '_' + seg]) : (seg in mb.index ? seg : sd + seg); return mb.index[nm]; };
    const scale = (g) => { if (s !== 1) g.scale(s, s, s); return g; };
    const skinMesh = (geo, bi) => { const m = new THREE.Mesh(scale(geo), mats.skin); m.castShadow = true; m.renderOrder = 5; G(bi).add(m); this.skin.push(m); return m; };
    if (withSkin) for (const e of vis.skin) skinMesh(loftGeometry(e, 22, 5), resolve(e.seg, ''));
    if (withSkin) for (const sd of single ? [''] : ['r', 'l']) for (const e of vis.side) {
      const bi = resolve(e.seg, sd); skinMesh(loftGeometry(e, 16, 4, sd === 'l'), bi);
      if (e.fingers) { // 손가락(단순 캡슐)
        const mir = sd === 'l' ? -1 : 1;
        for (let f = 0; f < 4; f++) { const c = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085 * s, 0.062 * s, 3, 8), mats.skin); c.position.set(mir * (-0.03 + f * 0.02) * s, -0.145 * s, 0.004 * s); c.rotation.x = 0.15; c.castShadow = true; c.renderOrder = 5; G(bi).add(c); this.skin.push(c); }
        const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095 * s, 0.045 * s, 3, 8), mats.skin); th.position.set(mir * -0.052 * s, -0.075 * s, 0.014 * s); th.rotation.z = mir * -0.6; th.renderOrder = 5; G(bi).add(th); this.skin.push(th);
      }
    }
    const boneMesh = (geo, bi) => { const m = new THREE.Mesh(scale(geo), mats.bone); m.castShadow = false; G(bi).add(m); this.bones.push(m); };
    for (const sd of single ? [''] : ['r', 'l']) for (const b of vis.bones) { const mir = sd === 'l' ? -1 : 1; boneMesh(boneGeometry([b[1][0] * mir, b[1][1], b[1][2]], [b[2][0] * mir, b[2][1], b[2][2]], b[3], b[4]), resolve(b[0], sd)); }
    this.G = G;
    if (human) this._humanExtras(G, resolve, s, skinMesh, boneMesh, withSkin);
    if (vis.quadruped) this._dogExtras(G, mb, s);
    // 근육: 힘살(방추형)과 건(가는 원기둥)을 인스턴스로
    const items = [];
    for (const sd of single ? [''] : ['r', 'l']) for (const m of vis.mus) {
      const mir = sd === 'l' ? -1 : 1, name = single ? m[0] : sd.toUpperCase() + '_' + m[0], mi = subj.mus.index[name]; if (mi === undefined) continue;
      const P = (e) => ({ b: resolve(e[0], sd), p: [e[1][0] * mir * s, e[1][1] * s, e[1][2] * s] });
      const o = m[4] || {};
      items.push({ mi, A: P(m[1]), B: P(m[2]), V: o.via ? P(o.via) : null, r: m[3] * s, flat: o.flat || 1, t0: (o.belly || [0.12, 0.85])[0], t1: (o.belly || [0.12, 0.85])[1], rest: 0 });
    }
    this.items = items;
    const prof = []; for (let i = 0; i <= 14; i++) { const u = i / 14; prof.push(new THREE.Vector2(Math.pow(Math.sin(Math.PI * u), 0.7) * 1 + 0.03, u - 0.5)); }
    this.belly = new THREE.InstancedMesh(new THREE.LatheGeometry(prof, 12), mats.muscle, items.length);
    this.tendon = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), mats.tendon, items.length * 3);
    this.belly.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.tendon.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.belly.frustumCulled = false; this.tendon.frustumCulled = false; this.belly.castShadow = true;
    this.group.add(this.belly, this.tendon);
    this._v = []; for (let i = 0; i < 10; i++) this._v.push(new THREE.Vector3());
    this._q = new THREE.Quaternion(); this._m = new THREE.Matrix4(); this._c = new THREE.Color(); this._s = new THREE.Vector3(); this._up = new THREE.Vector3(0, 1, 0); this._b = new THREE.Matrix4();
    subj.mb.fk(); this.update(true);
  }
  _humanExtras(G, resolve, s, skinMesh, boneMesh, withSkin) {
    const head = resolve('head', ''), torso = resolve('torso', ''), pelvis = resolve('pelvis', '');
    if (withSkin) {
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.013 * s, 0.03 * s, 8), this.mats.skin); nose.position.set(0, 0.145 * s, 0.108 * s); nose.rotation.x = 1.35; nose.renderOrder = 5; G(head).add(nose); this.skin.push(nose);
    for (const x of [-1, 1]) { const ear = new THREE.Mesh(new THREE.SphereGeometry(0.02 * s, 10, 8), this.mats.skin); ear.scale.set(0.35, 1, 0.7); ear.position.set(x * 0.077 * s, 0.15 * s, 0.005 * s); ear.renderOrder = 5; G(head).add(ear); this.skin.push(ear); }
    }
    // 머리뼈·척추·갈비·골반 (투시 보기용)
    const sk = new THREE.Mesh(new THREE.SphereGeometry(0.078 * s, 16, 12), this.mats.bone); sk.scale.set(0.86, 1, 1.08); sk.position.set(0, 0.17 * s, 0.01 * s); G(head).add(sk); this.bones.push(sk);
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.05 * s, 12, 8), this.mats.bone); jaw.scale.set(0.95, 0.55, 0.9); jaw.position.set(0, 0.1 * s, 0.04 * s); G(head).add(jaw); this.bones.push(jaw);
    const vert = new THREE.CylinderGeometry(0.019 * s, 0.019 * s, 0.02 * s, 10);
    for (let i = 0; i < 17; i++) { const y = -0.01 + i * 0.027, v = new THREE.Mesh(vert, this.mats.bone); v.position.set(0, y * s, (-0.062 - 0.025 * Math.sin((i / 16) * Math.PI) + (i > 12 ? (i - 12) * 0.008 : 0)) * s); G(torso).add(v); this.bones.push(v); }
    for (let i = 0; i < 4; i++) { const v = new THREE.Mesh(vert, this.mats.bone); v.position.set(0, (0.02 + i * 0.027) * s, -0.065 * s); G(pelvis).add(v); this.bones.push(v); }
    for (let i = 0; i < 6; i++) { const v = new THREE.Mesh(vert, this.mats.bone); v.scale.setScalar(0.75); v.position.set(0, (-0.01 + i * 0.016) * s, -0.012 * s); G(head).add(v); this.bones.push(v); }
    for (let i = 0; i < 9; i++) { const y = 0.185 + i * 0.026, w = 0.118 + 0.03 * Math.sin((i / 8) * Math.PI) - (i > 6 ? (i - 6) * 0.018 : 0); const rib = new THREE.Mesh(new THREE.TorusGeometry(w * s, 0.0055 * s, 6, 28), this.mats.bone); rib.rotation.x = Math.PI / 2 + 0.22; rib.scale.set(1.22, 0.78, 1); rib.position.set(0, y * s, 0.012 * s); G(torso).add(rib); this.bones.push(rib); }
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.035 * s, 0.16 * s, 0.01 * s), this.mats.bone); st.position.set(0, 0.31 * s, 0.105 * s); st.rotation.x = -0.12; G(torso).add(st); this.bones.push(st);
    for (const x of [-1, 1]) {
      const cl = new THREE.Mesh(boneGeometry([x * 0.015, 0.405, 0.085], [x * 0.17, 0.425, 0.02], 0.006, 0.009), this.mats.bone); cl.geometry.scale(s, s, s); G(torso).add(cl); this.bones.push(cl);
      const sc = new THREE.Mesh(new THREE.SphereGeometry(0.06 * s, 10, 8), this.mats.bone); sc.scale.set(0.8, 1, 0.12); sc.position.set(x * 0.1 * s, 0.35 * s, -0.095 * s); sc.rotation.y = x * 0.35; G(torso).add(sc); this.bones.push(sc);
      const il = new THREE.Mesh(new THREE.SphereGeometry(0.082 * s, 12, 10), this.mats.bone); il.scale.set(0.9, 0.95, 0.28); il.position.set(x * 0.088 * s, 0.075 * s, -0.012 * s); il.rotation.set(0.25, x * -0.75, x * 0.2); G(pelvis).add(il); this.bones.push(il);
      const isc = new THREE.Mesh(new THREE.TorusGeometry(0.028 * s, 0.008 * s, 6, 14), this.mats.bone); isc.position.set(x * 0.05 * s, -0.04 * s, 0.0); isc.rotation.y = x * 0.5; G(pelvis).add(isc); this.bones.push(isc);
      for (const side of ['r', 'l']) if ((side === 'r') === (x < 0)) {
        const foot = resolve('foot', side), hand = resolve('hand', side);
        const fb = new THREE.Mesh(boneGeometry([0, -0.02, -0.05], [0, -0.05, 0.17], 0.012, 0.016), this.mats.bone); fb.geometry.scale(s, s, s); G(foot).add(fb); this.bones.push(fb);
        const hb = new THREE.Mesh(new THREE.BoxGeometry(0.06 * s, 0.085 * s, 0.012 * s), this.mats.bone); hb.position.set(0, -0.055 * s, 0); G(hand).add(hb); this.bones.push(hb);
      }
    }
    const sac = new THREE.Mesh(new THREE.ConeGeometry(0.045 * s, 0.1 * s, 6), this.mats.bone); sac.rotation.x = Math.PI; sac.scale.z = 0.5; sac.position.set(0, 0.04 * s, -0.075 * s); G(pelvis).add(sac); this.bones.push(sac);
  }
  _dogExtras(G, mb, s) {
    const head = mb.index.neck_flex, dark = this.mats.dark;
    for (const x of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.03 * s, 0.07 * s, 8), this.mats.skin); ear.scale.z = 0.35; ear.position.set(x * 0.045 * s, 0.185 * s, 0.215 * s); ear.rotation.set(-0.5, 0, x * 2.6); ear.renderOrder = 5; G(head).add(ear); this.skin.push(ear);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.008 * s, 8, 6), dark); eye.position.set(x * 0.032 * s, 0.168 * s, 0.288 * s); G(head).add(eye);
    }
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.014 * s, 10, 8), dark); nose.position.set(0, 0.126 * s, 0.43 * s); G(head).add(nose);
    for (const b of this.subj.spec.feet) { const paw = new THREE.Mesh(new THREE.SphereGeometry(0.026 * s, 10, 8), this.mats.skin); paw.scale.set(1, 0.55, 1.25); paw.position.set(b.center[0], b.center[1] + 0.012 * s, b.center[2] + 0.01 * s); paw.castShadow = true; paw.renderOrder = 5; G(b.body).add(paw); this.skin.push(paw); }
  }
  /** 관 모양 겉피부를 치운다(매끄러운 스키닝 메시가 준비되었을 때) */
  dropSkin() { for (const k of this.skin) { if (k.parent) k.parent.remove(k); k.geometry.dispose(); } this.skin.length = 0; }
  setMode(m) {
    Object.assign(this.mode, m);
    for (const k of this.skin) { k.visible = this.mode.skin !== 'off'; k.material = this.mode.skin === 'solid' ? this.mats.skinSolid : this.mats.skin; k.castShadow = this.mode.skin === 'solid'; }
    for (const b of this.bones) b.visible = this.mode.bones && this.mode.skin !== 'solid';
    const mv = this.mode.muscles && this.mode.skin !== 'solid'; this.belly.visible = mv; this.tendon.visible = mv;
  }
  update(init = false) {
    const mb = this.subj.mb, R = mb.R, o = mb.o, mus = this.subj.mus;
    for (let i = 0; i < mb.n; i++) if (this.bodyG[i]) setM(this.bodyG[i], R, o, i);
    if (!this.belly.visible && !init) return;
    const [A, B, V, P0, P1, D, T0, X, Z, MID] = this._v, q = this._q, M = this._m, S = this._s, col = this._c, up = this._up, Bm = this._b;
    let ti = 0;
    const W = (e, out) => { const k = 9 * e.b, j = 3 * e.b, p = e.p; out.set(o[j] + R[k] * p[0] + R[k + 1] * p[1] + R[k + 2] * p[2], o[j + 1] + R[k + 3] * p[0] + R[k + 4] * p[1] + R[k + 5] * p[2], o[j + 2] + R[k + 6] * p[0] + R[k + 7] * p[1] + R[k + 8] * p[2]); };
    const cyl = (a, b, r) => { T0.subVectors(b, a); const len = T0.length(); if (len < 1e-6) M.makeScale(0, 0, 0); else { q.setFromUnitVectors(up, T0.multiplyScalar(1 / len)); S.set(r, len, r); T0.addVectors(a, b).multiplyScalar(0.5); M.compose(T0, q, S); } this.tendon.setMatrixAt(ti++, M); };
    const sc = this.subj.vis.s;
    this.items.forEach((it, i) => {
      W(it.A, A); W(it.B, B); const end = it.V ? (W(it.V, V), V) : B;
      const len = A.distanceTo(end); if (init) it.rest = len;
      const a = mus.act[it.mi], fes = mus.uFes[it.mi], fat = mus.mf[it.mi];
      P0.lerpVectors(A, end, it.t0); P1.lerpVectors(A, end, it.t1);
      const bl = P0.distanceTo(P1), rr = it.r * 0.9 * Math.sqrt(it.rest / Math.max(len, 1e-6)) * (1 + 0.2 * a);
      D.subVectors(P1, P0).normalize(); MID.addVectors(P0, P1).multiplyScalar(0.5);
      // 납작한 근육은 몸 바깥을 향하는 방향으로 얇게: Z = 뼈 축에서 근육 쪽으로 향하는 방향
      const j = 3 * it.A.b; Z.set(MID.x - o[j], MID.y - o[j + 1], MID.z - o[j + 2]); Z.addScaledVector(D, -Z.dot(D)); if (Z.lengthSq() < 1e-10) Z.set(0, 0, 1); Z.normalize(); X.crossVectors(D, Z).normalize();
      Bm.makeBasis(X, D, Z); q.setFromRotationMatrix(Bm); S.set(rr / Math.sqrt(it.flat), bl, rr * it.flat); M.compose(MID, q, S);
      this.belly.setMatrixAt(i, M);
      const h = Math.min(1, a * 1.3); col.setRGB(0.36 + 0.62 * h - 0.2 * fat, 0.075 + 0.1 * h * h + 0.2 * fes * a, 0.07 + 0.02 * h + 0.75 * fes * Math.min(1, a * 1.5)); this.belly.setColorAt(i, col);
      const tr = Math.max(it.r * 0.12, 0.0011 * sc);
      cyl(A, P0, tr); cyl(P1, end, tr); if (it.V) cyl(V, B, tr); else { M.makeScale(0, 0, 0); this.tendon.setMatrixAt(ti++, M); }
    });
    this.belly.instanceMatrix.needsUpdate = true; this.tendon.instanceMatrix.needsUpdate = true; if (this.belly.instanceColor) this.belly.instanceColor.needsUpdate = true;
  }
}

// ===================================================================== 식물 리그
const std = (color, rough = 0.8, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });
function pot(g, r = 0.07, h = 0.09) {
  const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.72, h, 24), std(0xb5613c, 0.85)); p.position.y = h / 2; p.castShadow = true; p.receiveShadow = true; g.add(p);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.006, 8, 28), p.material); rim.rotation.x = Math.PI / 2; rim.position.y = h; g.add(rim);
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.94, r * 0.94, 0.006, 24), std(0x3a2a1e, 1)); soil.position.y = h - 0.008; g.add(soil); return soil;
}
export function buildPlantRig(subj) {
  const g = new THREE.Group(), id = subj.id; let update = () => {};
  const soil = pot(g), dry = new THREE.Color(0x6b5038), wet = new THREE.Color(0x2c1f16);
  const leafMat = std(0x4f9a3d, 0.6, { side: THREE.DoubleSide }), stemMat = std(0x5d8f3a, 0.7);
  if (id === 'flytrap') {
    const lobeGeo = new THREE.SphereGeometry(1, 18, 10, 0, Math.PI); lobeGeo.scale(0.03, 0.022, 0.009);
    const inner = std(0xb8443a, 0.55, { side: THREE.DoubleSide }), ciliaGeo = new THREE.ConeGeometry(0.0012, 0.012, 4);
    const traps = [];
    const mk = (ang, len, tilt, size, live) => {
      const root = new THREE.Group(); root.rotation.y = ang; root.position.y = 0.085; g.add(root);
      const pet = new THREE.Mesh(new THREE.BoxGeometry(0.012 * size, 0.003, len), leafMat); pet.position.set(0, Math.sin(tilt) * len / 2, Math.cos(tilt) * len / 2); pet.rotation.x = -tilt; pet.castShadow = true; root.add(pet);
      const head = new THREE.Group(); head.position.set(0, Math.sin(tilt) * len, Math.cos(tilt) * len); head.rotation.x = -tilt - 0.5; head.scale.setScalar(size); root.add(head);
      const lobes = [-1, 1].map((sgn) => { const piv = new THREE.Group(); const m = new THREE.Mesh(lobeGeo, live ? inner : leafMat); m.rotation.set(Math.PI / 2, 0, sgn > 0 ? 0 : Math.PI); m.position.set(0, 0, 0.03); m.castShadow = true; piv.add(m);
        for (let i = 0; i < 9; i++) { const c = new THREE.Mesh(ciliaGeo, leafMat); const a = (i + 0.5) / 9 * Math.PI; c.position.set(sgn * 0.0005, Math.sin(a) * 0.024, 0.03 - Math.cos(a) * 0.03); c.rotation.z = -sgn * 1.3; piv.add(c); }
        head.add(piv); return piv; });
      traps.push({ lobes, live });
    };
    mk(0.5, 0.075, 0.75, 1.25, true); mk(1.9, 0.06, 0.5, 0.9, false); mk(3.2, 0.065, 0.62, 1.0, false); mk(4.4, 0.055, 0.42, 0.85, false); mk(5.5, 0.06, 0.58, 0.95, false);
    subj.sitePos = (s) => (s.kind === 'tissue' && s.id !== 'petiole' ? [0.046 + (s.id === 'lobe' ? 0.012 : 0), 0.148, 0.084] : s.pos);
    update = () => { for (const t of traps) { const a = (t.live ? subj.open : 1) * 0.62 + 0.04; t.lobes[0].rotation.z = a; t.lobes[1].rotation.z = -a; } soil.material.color.lerpColors(dry, wet, subj.moist); };
  } else if (id === 'mimosa') {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.26, 8), stemMat); stem.position.y = 0.21; stem.castShadow = true; g.add(stem);
    const leafGeo = new THREE.SphereGeometry(1, 8, 6); leafGeo.scale(0.004, 0.0012, 0.011); leafGeo.translate(0, 0, 0.011);
    const N = 3 * 2 * 12 * 2, inst = new THREE.InstancedMesh(leafGeo, leafMat, N); inst.castShadow = true; inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage); inst.frustumCulled = false; g.add(inst);
    const pets = []; const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (let k = 0; k < 3; k++) { const piv = new THREE.Group(); piv.position.set(0, 0.2 + k * 0.055, 0); piv.rotation.y = k * 2.2 + 0.3; g.add(piv); const arm = new THREE.Group(); piv.add(arm);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.002, 0.08, 6), stemMat); rod.rotation.z = -Math.PI / 2; rod.position.x = 0.04; arm.add(rod);
      const rach = [-1, 1].map((sgn) => { const r = new THREE.Group(); r.position.x = 0.08; r.rotation.y = sgn * 0.45; const rr = new THREE.Mesh(new THREE.CylinderGeometry(0.001, 0.0014, 0.075, 5), stemMat); rr.rotation.z = -Math.PI / 2; rr.position.x = 0.0375; r.add(rr); arm.add(r); return r; });
      pets.push({ arm, rach, base: 0.5 - k * 0.12 }); }
    update = () => {
      let i = 0; const f = subj.fold;
      for (const p of pets) { p.arm.rotation.z = p.base - subj.droop * 1.1; p.arm.updateMatrixWorld(true); g.updateMatrixWorld(); const inv = M2.copy(g.matrixWorld).invert();
        for (const r of p.rach) { r.updateMatrixWorld(true); for (let n = 0; n < 12; n++) for (const sgn of [-1, 1]) { e.set(-f * 1.05, sgn > 0 ? f * 0.95 : Math.PI - f * 0.95, 0, 'YXZ'); q.setFromEuler(e); v.set(0.008 + n * 0.0058, 0, 0); M.compose(v, q, one); M.premultiply(r.matrixWorld).premultiply(inv); inst.setMatrixAt(i++, M); } } }
      inst.instanceMatrix.needsUpdate = true; soil.material.color.lerpColors(dry, wet, subj.moist);
    };
    subj.sitePos = (s) => s.pos;
  } else {
    const segs = [], n = 7; let parent = g; const base = new THREE.Group(); base.position.y = 0.085; g.add(base); parent = base;
    const leaflet = new THREE.SphereGeometry(1, 10, 6); leaflet.scale(0.014, 0.002, 0.026); leaflet.translate(0, 0, 0.026);
    const leaves = [];
    for (let i = 0; i < n; i++) {
      const sg = new THREE.Group(); parent.add(sg); const c = new THREE.Mesh(new THREE.CylinderGeometry(0.0042 - i * 0.0003, 0.0046 - i * 0.0003, 1, 8), stemMat); c.castShadow = true; sg.add(c); segs.push({ sg, c }); parent = sg;
      if (i >= 2) { const lf = new THREE.Group(); lf.rotation.y = i * 2.4; sg.add(lf); const arm = new THREE.Group(); lf.add(arm);
        const pt = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0016, 0.07, 5), stemMat); pt.rotation.x = Math.PI / 2; pt.position.z = 0.035; arm.add(pt);
        for (const [px, pz, ry, sc] of [[0, 0.07, 0, 1.1], [-0.004, 0.05, -0.9, 0.85], [0.004, 0.05, 0.9, 0.85], [-0.004, 0.028, -1.0, 0.7], [0.004, 0.028, 1.0, 0.7]]) { const l = new THREE.Mesh(leaflet, leafMat); l.position.set(px, 0, pz); l.rotation.y = ry; l.scale.setScalar(sc * (0.75 + 0.06 * i)); l.castShadow = true; arm.add(l); }
        leaves.push({ arm, lf, i }); }
    }
    subj.sitePos = (s) => { const a = subj.phi + subj.lean, h = subj.h; if (s.id === 'leaf') return [Math.sin(a) * h * 0.75 + 0.06, 0.085 + Math.cos(a) * h * 0.75, 0.02]; if (s.id === 'stem' || s.id === 'stem_e') { const k = s.id === 'stem' ? 0.5 : 0.3; return [Math.sin(a * k) * h * k + (s.id === 'stem' ? 0.01 : 0.006), 0.085 + h * k, 0]; } return s.pos; };
    update = () => {
      const L = subj.h / n, a = (subj.phi + subj.lean) / n;
      segs.forEach((s, i) => { s.sg.position.y = i ? L : 0; s.sg.rotation.z = -a; s.c.scale.y = L; s.c.position.y = L / 2; });
      for (const l of leaves) { l.lf.position.y = L * 0.6; l.arm.rotation.x = -0.35 + (1 - subj.turgor) * 1.15; }
      soil.material.color.lerpColors(dry, wet, subj.moist);
    };
  }
  update();
  return { group: g, update };
}
