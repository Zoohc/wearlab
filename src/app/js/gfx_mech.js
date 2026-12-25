// gfx_mech.js — 사용자가 만든 기구(링크·이음·스프링·케이블·지지대·시험 물체)의 3D 표시와 선택
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MATS, groundOf } from './mech.js';

const UP = new THREE.Vector3(0, 1, 0), ACC = 0x35c8ff;
const setBody = (M, R, o, i, sp) => { const k = 9 * i, j = 3 * i; M.set(R[k], R[k + 1], R[k + 2], o[j] + sp[0], R[k + 3], R[k + 4], R[k + 5], o[j + 1] + sp[1], R[k + 6], R[k + 7], R[k + 8], o[j + 2] + sp[2], 0, 0, 0, 1); return M; };
const setLocal = (M, F, O) => M.set(F[0], F[1], F[2], O[0], F[3], F[4], F[5], O[1], F[6], F[7], F[8], O[2], 0, 0, 0, 1);

export class MechView {
  constructor(gfx) {
    this.g = gfx; this.group = new THREE.Group(); gfx.scene.add(this.group);
    this.c = null; this.links = []; this.elems = []; this.objs = []; this.sel = null; this.mats = new Map();
    this._b = new THREE.Matrix4(); this._l = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._a = new THREE.Vector3(); this._p = new THREE.Vector3(); this._d = new THREE.Vector3(); this._m = new THREE.Matrix4();
    this.pin = new THREE.MeshPhysicalMaterial({ color: 0xc9ced6, roughness: 0.25, metalness: 1 });
    this.dark = new THREE.MeshPhysicalMaterial({ color: 0x1b1e24, roughness: 0.35, metalness: 0.85, clearcoat: 0.4, clearcoatRoughness: 0.3 });
    this.cable = new THREE.MeshStandardMaterial({ color: 0x0f1114, roughness: 0.6, metalness: 0.2 });
    this.spring = new THREE.MeshPhysicalMaterial({ color: 0xe8ecf1, roughness: 0.22, metalness: 1 });
    this.hot = new THREE.MeshStandardMaterial({ color: 0x0c2a36, emissive: ACC, emissiveIntensity: 1.6, roughness: 0.4 });
    this.objMat = { ball: new THREE.MeshPhysicalMaterial({ color: 0xcfe03a, roughness: 0.92, sheen: 1, sheenRoughness: 0.5, sheenColor: 0xf4ffb0 }), cyl: new THREE.MeshPhysicalMaterial({ color: 0xd04a2f, roughness: 0.3, metalness: 0.75, clearcoat: 0.6, clearcoatRoughness: 0.2 }), box: new THREE.MeshPhysicalMaterial({ color: 0xc19a62, roughness: 0.78 }) };
    this.giz = new THREE.Group(); this.giz.matrixAutoUpdate = false; this.giz.visible = false; this.group.add(this.giz);
    this.gizMat = new THREE.MeshBasicMaterial({ color: ACC, transparent: true, opacity: 0.85, depthTest: false });
    this.plate = null; this.plateOn = false; this.platePick = false; // 평지(조립대): 보일지, 눌러 고를 수 있는지
  }
  /** 평지(조립대): 몸 옆 바닥의 눈금판(가는 줄 1 cm, 굵은 줄 5 cm). 여기에 세운 기구는 몸과 따로 논다. */
  _mkPlate() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 500; const g = cv.getContext('2d');   // 한 장 = 10 cm
    g.fillStyle = '#2b3542'; g.fillRect(0, 0, 500, 500);
    for (let i = 0; i <= 10; i++) { const major = i % 5 === 0, x = i * 50; g.fillStyle = major ? 'rgba(120,215,255,0.8)' : 'rgba(170,205,235,0.26)'; const t = major ? 3 : 1.5; g.fillRect(x - t / 2, 0, t, 500); g.fillRect(0, x - t / 2, 500, t); }
    const tex = new THREE.CanvasTexture(cv); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const grp = new THREE.Group(); grp.visible = false;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map: tex, color: 0xa9bfd9, roughness: 0.78, metalness: 0.0, envMapIntensity: 0.05, emissive: 0x16384a, emissiveIntensity: 0.35, emissiveMap: tex })); top.rotation.x = -Math.PI / 2; top.receiveShadow = true; grp.add(top);
    const rim = new THREE.Mesh(new THREE.RingGeometry(0.701, 0.714, 4, 1), new THREE.MeshBasicMaterial({ color: ACC, transparent: true, opacity: 0.95 })); rim.rotation.x = -Math.PI / 2; rim.rotation.z = Math.PI / 4; rim.position.y = 0.0006; grp.add(rim); // 네모 테두리(빛 번짐을 받는다)
    const dot = new THREE.Mesh(new THREE.RingGeometry(0.012, 0.018, 24), new THREE.MeshBasicMaterial({ color: ACC, transparent: true, opacity: 0.9 })); dot.rotation.x = -Math.PI / 2; dot.position.y = 0.0008; grp.add(dot);           // 가운데 = 붙일 자리의 원점
    const fwd = new THREE.Mesh(new THREE.PlaneGeometry(0.006, 0.07), new THREE.MeshBasicMaterial({ color: ACC, transparent: true, opacity: 0.8 })); fwd.rotation.x = -Math.PI / 2; fwd.position.set(0, 0.0008, 0.06); grp.add(fwd);  // 길이 방향(+)
    this.g.scene.add(grp); this.plate = { grp, top, rim, dot, fwd, tex, half: 0 };
    return this.plate;
  }
  /** 매 프레임: 조립대를 자리에 놓고, 보일지와 강조를 정한다 */
  updatePlate(subj, sp) {
    const c = subj.mech, want = !!subj.mb && !!subj.setMech && (this.plateOn || this.platePick || !!(c && (c.gDof >= 0 || c.objs.some((o) => o.src.at === 'ground'))));
    if (!want) { if (this.plate) this.plate.grp.visible = false; return; }
    const P = this.plate || this._mkPlate(), g = groundOf(subj);
    if (P.half !== g.half) { P.half = g.half; const sz = 2 * g.half; P.top.scale.set(sz, sz, 1); P.tex.repeat.set(sz / 0.1, sz / 0.1); P.rim.scale.setScalar(sz); P.dot.scale.setScalar(Math.min(1, g.half / 0.3) * 1.0); P.fwd.scale.setScalar(Math.min(1, g.half / 0.3)); P.fwd.position.z = 0.06 * Math.min(1, g.half / 0.3); }
    P.grp.position.set(sp[0] + g.pos[0], sp[1] + g.pos[1] + 0.0014, sp[2] + g.pos[2]); P.grp.visible = true;
    const pulse = this.platePick ? 0.6 + 0.4 * Math.sin(performance.now() / 170) : 0;
    P.top.material.emissiveIntensity = 0.35 + 1.4 * pulse; P.rim.material.opacity = this.platePick ? 0.6 + 0.4 * pulse : this.plateOn ? 0.95 : 0.45;
  }
  /** 광선이 조립대에 맞았는가(고르는 중일 때만) */
  pickPlate(ray) { return !!(this.platePick && this.plate && this.plate.grp.visible && ray.intersectObject(this.plate.top, false).length); }
  mat(key) {
    if (!this.mats.has(key)) { const m = MATS[key] || MATS.pla; this.mats.set(key, new THREE.MeshPhysicalMaterial({ color: m.color, roughness: m.rough, metalness: m.metal, clearcoat: key === 'pla' || key === 'cf' ? 0.35 : 0, clearcoatRoughness: 0.35, emissive: 0x000000 })); }
    return this.mats.get(key);
  }
  _clear() {
    const drop = (o) => { o.traverse((x) => { if (x.geometry) x.geometry.dispose(); }); this.group.remove(o); };
    for (const l of this.links) drop(l.grp); for (const e of this.elems) drop(e.grp); for (const o of this.objs) drop(o.mesh);
    this.links = []; this.elems = []; this.objs = [];
  }
  /** 컴파일된 기구가 바뀌었으면 메시를 다시 만든다 */
  sync(subj) {
    const c = subj.mech && !subj.mech.empty ? subj.mech : null; if (c === this.c) return false; this.c = c; this._clear(); this.giz.visible = false; this._gizKey = null;
    if (!c) return true;
    const mesh = (geo, mat, grp, kind, id) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; m.userData.pick = { kind, id }; grp.add(m); return m; };
    for (const l of c.links) {
      const L = l.src, grp = new THREE.Group(); grp.matrixAutoUpdate = false; let geo;
      if (L.shape === 'ball') { geo = new THREE.SphereGeometry(l.r, 28, 20); geo.translate(0, l.r, 0); }
      else if (L.shape === 'rod') { geo = new THREE.CylinderGeometry(l.r, l.r, l.len, 24); geo.translate(0, l.len / 2, 0); }
      else { geo = new RoundedBoxGeometry(l.w, l.len, l.t, 3, Math.min(l.w, l.t, l.len) * 0.28); geo.translate(0, l.len / 2, 0); }
      const body = mesh(geo, this.mat(L.mat || 'pla').clone(), grp, 'link', l.id);
      if (l.dof >= 0 && L.joint === 'hinge') { // 경첩 핀과 너클
        const ax = L.axis || 'x', span = (ax === 'x' ? l.w : l.t) + 0.005, pr = Math.max(0.0022, Math.min(l.w, l.t) * 0.3);
        const p = mesh(new THREE.CylinderGeometry(pr, pr, span, 16), this.pin, grp, 'link', l.id); if (ax === 'x') p.rotation.z = Math.PI / 2; else p.rotation.x = Math.PI / 2;
        const k = mesh(new THREE.CylinderGeometry(pr * 1.9, pr * 1.9, span * 0.78, 20), this.dark, grp, 'link', l.id); if (ax === 'x') k.rotation.z = Math.PI / 2; else k.rotation.x = Math.PI / 2;
      } else if (l.dof >= 0) { const rail = mesh(new THREE.CylinderGeometry(Math.min(l.w, l.t) * 0.22, Math.min(l.w, l.t) * 0.22, 0.12, 12), this.pin, grp, 'link', l.id); rail.position.y = -0.03; }
      this.group.add(grp); this.links.push({ l, grp, body, local: setLocal(new THREE.Matrix4(), l.F, l.O) });
    }
    for (const e of c.elems) {
      const grp = new THREE.Group(), cyl = (r, mat, seg = 16) => mesh(new THREE.CylinderGeometry(r, r, 1, seg), mat, grp, 'elem', e.id), parts = { grp, e };
      const ball = (r, mat) => mesh(new THREE.SphereGeometry(r, 16, 12), mat, grp, 'elem', e.id);
      if (e.kind === 'cable') { parts.line = cyl(0.0012, this.cable, 8); parts.ea = ball(0.003, this.pin); parts.eb = ball(0.003, this.pin); }
      else {
        parts.ea = ball(0.0075, this.pin); parts.eb = ball(0.0075, this.pin);
        if (e.kind === 'strut') { parts.tube = cyl(0.0085, this.dark, 20); parts.rod = cyl(0.0048, this.pin); parts.collar = cyl(0.0105, this.pin, 20); }
        // 코일: 길이 1 의 나선을 만들어 두고 길이 방향으로만 늘인다
        const pts = [], N = 9, rr = e.kind === 'strut' ? 0.0125 : 0.008; for (let i = 0; i <= N * 14; i++) { const a = i / 14 * Math.PI * 2; pts.push(new THREE.Vector3(rr * Math.cos(a), i / (N * 14) - 0.5, rr * Math.sin(a))); }
        parts.coil = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), N * 14, e.kind === 'strut' ? 0.0016 : 0.0011, 6, false), this.spring, grp, 'elem', e.id);
      }
      this.group.add(grp); this.elems.push(parts);
    }
    for (const o of c.objs) {
      let geo; if (o.shape === 'ball') geo = new THREE.SphereGeometry(o.hx, 36, 24); else if (o.shape === 'cyl') geo = new THREE.CylinderGeometry(o.hx, o.hx, 2 * o.hy, 36); else geo = new RoundedBoxGeometry(2 * o.hx, 2 * o.hy, 2 * o.hz, 3, Math.min(o.hx, o.hy, o.hz) * 0.14);
      const m = new THREE.Mesh(geo, this.objMat[o.shape] || this.objMat.ball); m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; m.userData.pick = { kind: 'obj', id: o.id };
      if (o.shape === 'ball') { const seam = new THREE.Mesh(new THREE.TorusGeometry(o.hx * 1.002, o.hx * 0.022, 6, 48), new THREE.MeshStandardMaterial({ color: 0xf4f6ee, roughness: 0.8 })); seam.rotation.x = 0.9; m.add(seam); }
      this.group.add(m); this.objs.push({ o, mesh: m });
    }
    this._applySel(); return true;
  }
  /** 고른 항목을 밝게: sel = {kind:'link'|'elem'|'obj', id} | null */
  setSel(sel) { this.sel = sel; this._applySel(); }
  _applySel() {
    const s = this.sel;
    for (const k of this.links) { const on = s && s.kind === 'link' && s.id === k.l.id; k.body.material.emissive.setHex(on ? ACC : 0); k.body.material.emissiveIntensity = on ? 0.35 : 0; }
    for (const k of this.elems) { const on = s && s.kind === 'elem' && s.id === k.e.id; if (k.coil) k.coil.material = on ? this.hot : this.spring; if (k.line) k.line.material = on ? this.hot : this.cable; }
    this._gizKey = null;
  }
  /** 매 프레임: 몸체 변환을 따라 놓는다. sp = 자리 기준점 */
  update(subj, sp) {
    const c = this.c; if (!c) return; const mb = subj.mb, R = mb.R, o = mb.o, B = this._b, A = this._a, P = this._p, D = this._d, q = this._q, S = this._s, M = this._m;
    for (const k of this.links) { k.grp.matrix.multiplyMatrices(setBody(B, R, o, k.l.b, sp), k.local); k.grp.matrixWorldNeedsUpdate = true; }
    for (const k of this.elems) {
      const e = k.e, a = mb.toWorld(e.A.b, e.A.p, [0, 0, 0]), b = mb.toWorld(e.B.b, e.B.p, [0, 0, 0]);
      A.set(a[0] + sp[0], a[1] + sp[1], a[2] + sp[2]); P.set(b[0] + sp[0], b[1] + sp[1], b[2] + sp[2]); D.subVectors(P, A); const L = D.length() || 1e-6; D.multiplyScalar(1 / L); q.setFromUnitVectors(UP, D);
      const put = (m, t0, t1) => { m.quaternion.copy(q); m.position.copy(A).addScaledVector(D, L * (t0 + t1) / 2); m.scale.set(1, Math.max(1e-4, L * (t1 - t0)), 1); };
      k.ea.position.copy(A); k.eb.position.copy(P);
      if (k.line) put(k.line, 0, 1);
      if (k.tube) { const tl = Math.min(0.62, Math.max(0.3, 0.19 / L)); put(k.tube, 0.02, tl); put(k.rod, tl - 0.12, 0.985); put(k.collar, tl - 0.02, tl + 0.012); put(k.coil, tl + 0.02, 0.96); }
      else if (k.coil) put(k.coil, 0.04, 0.96);
    }
    for (const k of this.objs) { const ob = k.o, Q = ob.R, p = ob.p; k.mesh.visible = ob.live; k.mesh.matrix.set(Q[0], Q[1], Q[2], p[0] + sp[0], Q[3], Q[4], Q[5], p[1] + sp[1], Q[6], Q[7], Q[8], p[2] + sp[2], 0, 0, 0, 1); k.mesh.matrixWorldNeedsUpdate = true; }
    this._gizmo(subj, sp);
  }
  /** 고른 경첩의 움직임 범위를 호로 보여 준다 */
  _gizmo(subj, sp) {
    const s = this.sel, k = s && s.kind === 'link' ? this.links.find((x) => x.l.id === s.id) : null, g = this.giz;
    if (!k || k.l.dof < 0 || k.l.src.joint !== 'hinge') { g.visible = false; return; }
    const l = k.l, L = l.src, mb = subj.mb, lo = subj.lo[l.dof], hi = subj.hi[l.dof], key = l.id + ':' + lo.toFixed(3) + ':' + hi.toFixed(3) + ':' + (L.axis || 'x') + ':' + l.len.toFixed(4);
    if (key !== this._gizKey) {
      this._gizKey = key; for (const ch of [...g.children]) { ch.geometry.dispose(); g.remove(ch); }
      const rad = Math.max(0.02, l.len * 0.8), arc = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.0011, 6, 64, Math.max(0.02, hi - lo)), this.gizMat); arc.rotation.z = lo; arc.renderOrder = 30; g.add(arc);
      for (const a of [lo, hi]) { const t = new THREE.Mesh(new THREE.SphereGeometry(0.0028, 10, 8), this.gizMat); t.position.set(rad * Math.cos(a), rad * Math.sin(a), 0); t.renderOrder = 30; g.add(t); }
      // 호의 좌표(X→Y 로 도는 평면)를 링크 좌표로: 축이 x 이면 X→길이축 y, Y→z / 축이 z 이면 X→y, Y→−x
      this._gizBasis = (L.axis || 'x') === 'x' ? new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1) : new THREE.Matrix4().set(0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
    }
    const par = mb.parent[l.dof], off = [mb.offset[3 * l.dof], mb.offset[3 * l.dof + 1], mb.offset[3 * l.dof + 2]];
    g.matrix.multiplyMatrices(setBody(this._b, mb.R, mb.o, par, sp), setLocal(this._l, l.F, off)).multiply(this._gizBasis); g.matrixWorldNeedsUpdate = true; g.visible = true;
  }
  /** 광선에 맞은 기구 항목 → {kind, id} | null */
  pick(ray) { const hits = ray.intersectObjects(this.group.children, true); for (const h of hits) { let o = h.object; while (o && !o.userData.pick) o = o.parent; if (o && o.visible) return o.userData.pick; } return null; }
}
