// mech.js — 사용자가 만드는 기구: 링크(강체)·이음(고정/경첩/미끄럼)·두 점 요소(스프링/케이블/구동 지지대)·시험 물체.
// 기구 정의를 다물체 몸체와 부착 부위로 바꾸고(compile), 매 스텝 요소 힘과 접촉을 계산한다. 몸과 같은 운동방정식 안에서 함께 풀린다.
import { Multibody } from './mb.js';

export const MATS = {
  pla: { label: 'PLA 출력물', rho: 620, color: 0xe6e8eb, rough: 0.55, metal: 0 }, tpu: { label: 'TPU 유연 출력물', rho: 720, color: 0x22262b, rough: 0.8, metal: 0 }, cf: { label: '탄소 튜브', rho: 600, color: 0x14161a, rough: 0.35, metal: 0.2 },
  alu: { label: '알루미늄', rho: 2700, color: 0xb9c0c9, rough: 0.32, metal: 0.95 }, steel: { label: '강철', rho: 7850, color: 0x858d96, rough: 0.3, metal: 1 },
};
export const SHAPES = { bar: '막대·판', rod: '봉·튜브', ball: '공' };
export const JOINTS = { fixed: '고정', hinge: '경첩', slide: '미끄럼' };
export const ELEMS = { spring: '스프링', cable: '케이블', strut: '지지대' };
export const OBJS = { ball: '공', cyl: '원통', box: '상자' };
export const DIRS = { '+y': '이어서', '+z': '바깥', '-z': '안쪽', '+x': '옆 +', '-x': '옆 −', '-y': '반대' };
/** 평지(조립대): 몸 옆 바닥의 고정된 자리. 여기에 붙인 링크는 세상에 고정되어, 몸과 무관하게 만들고 시험할 수 있다. */
export const GROUND = 'body:ground';
/** 피험체 옆 평지의 위치와 크기: { pos:[x,y,z] 바닥 위 한 점(피험체 좌표), half: 조립대 반폭 } */
export const groundOf = (subj) => (subj && subj.spec && subj.spec.ground) || { pos: [-0.95, 0, 0.1], half: 0.3 };
/** 물체가 얹히는 바닥 높이 */
export const floorOf = (subj) => (subj && subj.spec && subj.spec.floorY) || 0;
// 평지 좌표계: Z = 위(조립대의 '바깥'), Y = 앞, X = Y×Z. 몸의 부위 좌표계(Z = 피부 바깥, Y = 분절 축)와 같은 꼴이라, 평지에서 만든 것을 부위에 옮기면 판이 피부에 닿는 모양이 된다.
const GROUND_F = [-1, 0, 0, 0, 0, 1, 0, 1, 0];
const D = Math.PI / 180, G = 9.80665, AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]), nrm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mv = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];
const mm = (A, B) => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[3 * r + c] = A[3 * r] * B[c] + A[3 * r + 1] * B[3 + c] + A[3 * r + 2] * B[6 + c]; return o; };
const RX = (a) => { const c = Math.cos(a * D), s = Math.sin(a * D); return [1, 0, 0, 0, c, -s, 0, s, c]; }, RY = (a) => { const c = Math.cos(a * D), s = Math.sin(a * D); return [c, 0, s, 0, 1, 0, -s, 0, c]; }, RZ = (a) => { const c = Math.cos(a * D), s = Math.sin(a * D); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
/** 방향 프리셋: 링크의 길이 축(+y)을 부모 좌표의 어느 축으로 보낼지 */
const DIRM = { '+y': RX(0), '-y': RX(180), '+z': RX(90), '-z': RX(-90), '+x': RZ(-90), '-x': RZ(90) };
/** 미세 회전(도): X, Y(자기 길이축 둘레), Z 순 */
export const rotXYZ = (r) => mm(mm(RX(r[0] || 0), RY(r[1] || 0)), RZ(r[2] || 0));
/** 링크의 길이·질량·주관성(자기 축, 질량중심 기준)·단면 */
export function shapeProps(L) {
  const rho = (MATS[L.mat] || MATS.pla).rho, d = L.dims || [];
  if (L.shape === 'ball') { const r = (d[0] || 0.02) / 2, m = rho * 4 / 3 * Math.PI * r * r * r, I = 0.4 * m * r * r; return { len: 2 * r, m, I: [I, I, I], r, w: 2 * r, t: 2 * r }; }
  if (L.shape === 'rod') { const r = (d[0] || 0.01) / 2, l = d[1] || 0.1, ri = Math.max(0, r - (d[2] || r)), m = rho * Math.PI * (r * r - ri * ri) * l, It = m * (3 * (r * r + ri * ri) + l * l) / 12; return { len: l, m, I: [It, m * (r * r + ri * ri) / 2, It], r, w: 2 * r, t: 2 * r }; }
  const w = d[0] || 0.016, l = d[1] || 0.06, t = d[2] || 0.012, m = rho * w * l * t;
  return { len: l, m, I: [m * (l * l + t * t) / 12, m * (w * w + t * t) / 12, m * (w * w + l * l) / 12], r: Math.min(w, t) / 2, w, t };
}
const rotI = (F, I) => { // F·diag(I)·Fᵀ → [xx yy zz xy xz yz]
  const o = [0, 0, 0, 0, 0, 0], pr = [[0, 0], [1, 1], [2, 2], [0, 1], [0, 2], [1, 2]];
  pr.forEach(([r, c], k) => { o[k] = F[3 * r] * I[0] * F[3 * c] + F[3 * r + 1] * I[1] * F[3 * c + 1] + F[3 * r + 2] * I[2] * F[3 * c + 2]; }); return o;
};
/** 부위 좌표계: Z = 피부 바깥 방향, Y = 분절의 긴 축, X = Y×Z. */
export function siteFrame(s) {
  if (!s || s.body == null) return null;
  const Z = nrm(s.nrm || [0, 0, 1]); let Y = Math.abs(Z[1]) > 0.92 ? [0, 0, 1] : [0, 1, 0]; const X = nrm(cross(Y, Z)); Y = cross(Z, X);
  return { b: s.body, O: s.pos.slice(), F: [X[0], Y[0], Z[0], X[1], Y[1], Z[1], X[2], Y[2], Z[2]], len: 0 };
}

/** 기구 정의 → { bodies(추가 몸체 정의), links, elems, sites, fixed(부착 질량), errs } */
export function compileMech(subj, mech) {
  const base = subj.spec.bodies, n0 = base.length, sites0 = subj.sites0 || subj.sites;
  const out = { bodies: [], links: [], elems: [], sites: [], fixed: [], errs: [], n0, linkById: new Map(), elemById: new Map(), mass: 0, gDof: -1, gMass: 0 }, frames = new Map(), all = (mech && mech.links) || [];
  let gfr = null;
  const ground = () => { // 평지에 처음 무언가를 붙일 때, 세상에 고정된 질량 없는 몸체 하나를 만든다(자유도는 0 으로 묶어 둔다)
    if (!gfr) { const b = n0 + out.bodies.length; out.bodies.push({ name: 'm:@ground', parent: null, type: 'P', axis: [0, 1, 0], offset: groundOf(subj).pos.slice(), mass: 0, com: [0, 0, 0], inertia: [0, 0, 0], ground: true }); out.gDof = b; gfr = { b, O: [0, 0, 0], F: GROUND_F, len: 0, g: true }; }
    return gfr;
  };
  const resolve = (ref) => (ref === GROUND ? ground() : ref && ref.startsWith('link:') ? frames.get(ref.slice(5)) : siteFrame(sites0.get(String(ref || '').replace(/^body:/, ''))));
  let pending = all.slice(), guard = 0;
  while (pending.length && guard++ < 40) {
    const rest = [];
    for (const L of pending) {
      const P = resolve(L.parent), isL = !!(L.parent && L.parent.startsWith('link:'));
      if (!P) { if (isL && all.some((x) => x.id === L.parent.slice(5)) && guard < 39) rest.push(L); else out.errs.push(L.id); continue; }
      const sp = shapeProps(L), pos = L.pos || (isL ? [0, P.len, 0] : [0, 0, 0]);
      const O = add(P.O, mv(P.F, pos)), F = mm(mm(P.F, DIRM[L.dir || (isL ? '+y' : '+z')] || DIRM['+y']), rotXYZ(L.rot || [0, 0, 0])), comL = [0, sp.len / 2, 0], jt = L.joint || 'fixed', axis = L.axis || 'x';
      let dof = -1, fr;
      if (jt === 'fixed') { fr = { b: P.b, O, F, len: sp.len, g: !!P.g }; out.fixed.push({ body: P.b, m: sp.m, p: add(O, mv(F, comL)), I: (sp.I[0] + sp.I[1] + sp.I[2]) / 3 }); }
      else {
        dof = n0 + out.bodies.length;
        out.bodies.push({ name: 'm:' + L.id, parent: P.b < n0 ? base[P.b].name : out.bodies[P.b - n0].name, type: jt === 'slide' ? 'P' : 'R', axis: mv(F, AX[jt === 'slide' ? 'y' : axis]), offset: O, mass: sp.m, com: mv(F, comL), inertia: rotI(F, sp.I), link: L });
        fr = { b: dof, O: [0, 0, 0], F, len: sp.len, g: !!P.g };
      }
      frames.set(L.id, fr); out.mass += sp.m; if (fr.g) out.gMass += sp.m;
      // 충돌 구: 두께 방향 반지름의 구를 길이·폭 방향으로 깐다
      const cols = [], rc = Math.max(0.0025, Math.min(sp.w, sp.t) / 2);
      if (L.shape === 'ball') cols.push({ p: add(fr.O, mv(F, comL)), r: sp.r });
      else {
        const wide = L.shape === 'bar' && sp.w > sp.t ? 0 : 2, span = Math.max(sp.w, sp.t);
        let nW = L.shape === 'bar' ? Math.max(1, Math.round(span / (2 * rc))) : 1, nL = Math.max(2, Math.ceil(sp.len / (1.5 * rc)) + 1);
        while (nW * nL > 48) { if (nL > 8) nL--; else nW--; }
        for (let a = 0; a < nW; a++) for (let k = 0; k < nL; k++) {
          const u = nW > 1 ? -span / 2 + rc + (span - 2 * rc) * a / (nW - 1) : 0, y = Math.min(sp.len, Math.max(0, rc + (sp.len - 2 * rc) * k / (nL - 1)));
          cols.push({ p: add(fr.O, mv(F, wide === 0 ? [u, y, 0] : [0, y, u])), r: rc });
        }
      }
      const lk = { id: L.id, src: L, b: fr.b, O: fr.O, F, len: sp.len, r: sp.r, w: sp.w, t: sp.t, dof, mass: sp.m, cols, fn: 0, fnAvg: 0, ground: !!fr.g, axis: dof >= 0 ? mv(F, AX[jt === 'slide' ? 'y' : axis]) : null };
      out.links.push(lk); out.linkById.set(L.id, lk);
      const nm = L.name || L.id;
      const yax = mv(F, [0, 1, 0]);
      if (dof >= 0) out.sites.push({ id: 'J:' + L.id, label: nm + ' 이음', body: dof, pos: jt === 'hinge' ? add(fr.O, mul(lk.axis, (axis === 'x' ? sp.w : sp.t) / 2 + 0.003)) : fr.O.slice(), nrm: lk.axis, yax, kind: 'joint', dofs: [{ i: dof, g: 1 }], mech: 1, jlink: L.id, side: '' });
      out.sites.push({ id: 'K:' + L.id, label: nm, body: fr.b, pos: add(fr.O, mv(F, [0, sp.len * (L.shape === 'ball' ? 0.5 : 0.72), sp.t / 2])), nrm: mv(F, [0, 0, 1]), yax, kind: 'link', mech: 1, link: L.id, side: '' });
    }
    pending = rest;
  }
  const anchor = (a) => { if (!a || !a.ref) return null; const fr = resolve(a.ref); if (!fr) return null; const isL = a.ref.startsWith('link:'), off = a.pos || (isL ? [0, fr.len, 0] : [0, 0, 0]); return { b: fr.b, p: add(fr.O, mv(fr.F, off)), g: !!fr.g }; };
  for (const E of (mech && mech.elems) || []) {
    const A = anchor(E.a), B = anchor(E.b), kind = E.kind || 'spring'; if (!A || !B || (A.b === B.b && len(sub(A.p, B.p)) < 1e-6)) { out.errs.push(E.id); continue; }
    const e = { id: E.id, src: E, kind, A, B, ground: A.g && B.g, k: E.k ?? (kind === 'strut' ? 12000 : kind === 'cable' ? 20000 : 300), c: E.c ?? (kind === 'strut' ? 90 : kind === 'cable' ? 40 : 2), L0: E.L0 ?? null, pre: E.pre || 0, ext: 0, T: 0, L: 0, Ld: 0, pa: [0, 0, 0], pb: [0, 0, 0], Tavg: 0 };
    out.elems.push(e); out.elemById.set(E.id, e);
    out.sites.push({ id: 'E:' + E.id, label: (E.name || E.id), body: A.b, pos: A.p, nrm: [0, 0, -1], kind: 'strut', mech: 1, elem: E.id, side: '' });
  }
  return out;
}

// ---------------------------------------------------------------- 시험 물체(자유 강체)
function makeObj(O) {
  const d = O.dims || [], sh = O.shape || 'ball', m = Math.max(0.02, O.mass ?? 0.06); let I, bound, pts = [];
  if (sh === 'ball') { const r = (d[0] || 0.064) / 2; I = [0.4 * m * r * r, 0.4 * m * r * r, 0.4 * m * r * r]; bound = r; pts = [0, 0, 0, r]; }
  else if (sh === 'box') { const a = d[0] || 0.06, b = d[1] || 0.06, c = d[2] || 0.06; I = [m * (b * b + c * c) / 12, m * (a * a + c * c) / 12, m * (a * a + b * b) / 12]; bound = Math.hypot(a, b, c) / 2; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) pts.push(x * a / 2, y * b / 2, z * c / 2, 0); }
  else { const r = (d[0] || 0.05) / 2, h = (d[1] || 0.11) / 2; I = [m * (3 * r * r + 4 * h * h) / 12, m * r * r / 2, m * (3 * r * r + 4 * h * h) / 12]; bound = Math.hypot(r, h); for (const y of [-h, h]) for (let k = 0; k < 12; k++) pts.push(r * Math.cos(k * Math.PI / 6), y, r * Math.sin(k * Math.PI / 6), 0); }
  const hx = sh === 'ball' ? (d[0] || 0.064) / 2 : sh === 'box' ? (d[0] || 0.06) / 2 : (d[0] || 0.05) / 2, hy = sh === 'box' ? (d[1] || 0.06) / 2 : sh === 'cyl' ? (d[1] || 0.11) / 2 : hx, hz = sh === 'box' ? (d[2] || 0.06) / 2 : hx;
  return { id: O.id, src: O, shape: sh, hx, hy, hz, m, I, bound, pts: Float64Array.from(pts), mu: O.mu ?? 0.8, p: [0, 1, 0], R: [1, 0, 0, 0, 1, 0, 0, 0, 1], v: [0, 0, 0], w: [0, 0, 0], held: 0, heldAvg: 0, down: 0, drops: 0, carried: 0, inv: 0, live: false, fn: 0, nc: 0 };
}
/** 물체 표면까지의 부호 거리와 바깥 법선(물체 좌표). 결과는 _sd[0]=거리, _sd[1..3]=법선 */
const _sd = new Float64Array(4);
function sdf(o, x, y, z) {
  if (o.shape === 'ball') { const l = Math.hypot(x, y, z) || 1e-9; _sd[0] = l - o.hx; _sd[1] = x / l; _sd[2] = y / l; _sd[3] = z / l; return; }
  if (o.shape === 'cyl') {
    const rho = Math.hypot(x, z) || 1e-9, dx = rho - o.hx, sy = y < 0 ? -1 : 1, dy = Math.abs(y) - o.hy;
    if (dy <= 0 && (dx > dy || dx > 0)) { _sd[0] = dx; _sd[1] = x / rho; _sd[2] = 0; _sd[3] = z / rho; }
    else if (dx <= 0) { _sd[0] = dy; _sd[1] = 0; _sd[2] = sy; _sd[3] = 0; }
    else { const l = Math.hypot(dx, dy); _sd[0] = l; _sd[1] = dx / l * x / rho; _sd[2] = dy / l * sy; _sd[3] = dx / l * z / rho; }
    return;
  }
  const qx = Math.abs(x) - o.hx, qy = Math.abs(y) - o.hy, qz = Math.abs(z) - o.hz, sx = x < 0 ? -1 : 1, sy = y < 0 ? -1 : 1, sz = z < 0 ? -1 : 1;
  if (qx <= 0 && qy <= 0 && qz <= 0) { _sd[1] = _sd[2] = _sd[3] = 0; if (qx >= qy && qx >= qz) { _sd[0] = qx; _sd[1] = sx; } else if (qy >= qz) { _sd[0] = qy; _sd[2] = sy; } else { _sd[0] = qz; _sd[3] = sz; } return; }
  const ax = Math.max(qx, 0), ay = Math.max(qy, 0), az = Math.max(qz, 0), l = Math.hypot(ax, ay, az); _sd[0] = l; _sd[1] = sx * ax / l; _sd[2] = sy * ay / l; _sd[3] = sz * az / l;
}
const orthoR = (R) => { const x = nrm([R[0], R[3], R[6]]); let y = [R[1], R[4], R[7]]; y = nrm(sub(y, mul(x, dot(x, y)))); const z = cross(x, y); return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]]; };

/** 기구를 피험체에 적용한다: 다물체를 다시 만들고(원래 몸체 + 링크), 상태·부위·배열을 새 크기로 옮긴다 */
export function applyMech(subj, mech) {
  if (!subj.sites0) { subj.sites0 = new Map(subj.sites); subj.n0 = subj.n; }
  if (subj.fall) { subj.fall = null; subj.fallEnd = subj.t; }
  const c = compileMech(subj, mech || {}), n0 = subj.n0, old = subj.mb, defs = subj.spec.bodies.concat(c.bodies);
  const mb = new Multibody(defs), sc = new Multibody(defs), n = mb.n;
  for (let i = 0; i < n; i++) { const j = i < n0 ? i : old.index[mb.names[i]]; if (j !== undefined) { mb.q[i] = old.q[j]; mb.qd[i] = old.qd[j]; } else if (defs[i].ground) mb.q[i] = 0; else { const L = defs[i].link; mb.q[i] = (L.q0 || 0) * (L.joint === 'slide' ? 1 : D); } }
  subj.mb = mb; subj.scratch = sc; subj.n = n; subj.bi = mb.index;
  const grow = (name, fill = 0, T = Float64Array) => { const a = new T(n).fill(fill); a.set(subj[name].subarray(0, n0)); subj[name] = a; };
  for (const nm of ['kPas', 'dBio', 'tScale', 'kLim', 'basePose', 'tauMus', 'tauPas', 'tauDev', 'tauDevLast', 'tauDevEst', 'tauReq', 'tauCmd', 'demand', 'armDev', 'dampDev', 'qTd', 'qTdd', 'qRef', 'startPose', '_res', '_w', 'armX']) grow(nm);
  grow('lo', -1e9); grow('hi', 1e9); grow('romSlack', 0.05); grow('mode', 0, Uint8Array);
  subj.qT = subj.qT.map((a) => { const b = new Float64Array(n); b.set(a.subarray(0, n0)); return b; });
  subj.gDof = c.gDof;
  for (let i = n0; i < n; i++) {
    if (defs[i].ground) { subj.lo[i] = -1e9; subj.hi[i] = 1e9; subj.kLim[i] = 0; subj.kPas[i] = 0; subj.basePose[i] = 0; subj.dBio[i] = 0; subj.armX[i] = 0; mb.q[i] = 0; mb.qd[i] = 0; continue; } // 평지 고정점: 움직이지 않는다
    const L = defs[i].link, sl = L.joint === 'slide', u = sl ? 1 : D, lim = L.lim || (sl ? [0, 0.05] : [-90, 90]);
    subj.lo[i] = lim[0] * u; subj.hi[i] = lim[1] * u; subj.kLim[i] = 0; subj.kPas[i] = L.k || 0; subj.basePose[i] = (L.q0 || 0) * u; subj.dBio[i] = L.d ?? (sl ? 4 : 0.002);
    subj.armX[i] = sl ? 2e-3 : 2e-5;                  // 아주 가벼운 링크의 수치 안정을 위한 최소 관성
    mb.q[i] = Math.min(subj.hi[i], Math.max(subj.lo[i], mb.q[i]));
  }
  subj.sites = new Map(subj.sites0); for (const s of c.sites) subj.sites.set(s.id, s);
  subj._dofLabels = null;
  const prev = subj.mech;
  c.objs = ((mech && mech.objects) || []).map((O) => { const o = makeObj(O), was = prev && prev.objs.find((x) => x.id === O.id && x.live && x.shape === o.shape && (x.src.at || 'R_palm') === (O.at || 'R_palm') && String(x.src.off || '') === String(O.off || '')); /* 놓는 곳을 바꾸면 새로 올려놓는다 */ if (was) { o.p = was.p; o.R = was.R; o.v = was.v; o.w = was.w; o.live = true; o.drops = was.drops; o.carried = was.carried; o.home = was.home; } return o; });
  if (prev) for (const e of c.elems) { const was = prev.elemById.get(e.id); if (was) e.ext = was.ext; }
  c.def = mech || {}; c.empty = !c.links.length && !c.elems.length && !c.objs.length; c.floorY = floorOf(subj); for (const o of c.objs) o.fy = c.floorY;
  subj.mech = c; subj._applyScenario(true);
  return c;
}

// ---------------------------------------------------------------- 매 스텝
const _a = [0, 0, 0];
/** DOF j 를 단위 속도로 움직일 때 몸체 b 의 월드 점 p 가 방향 u 로 움직이는 속도(야코비안 성분). j 가 b 의 조상이 아니면 0 */
function jac(mb, b, j, px, py, pz, ux, uy, uz) {
  let x = b; while (x > j) x = mb.parent[x]; if (x !== j) return 0;
  const j3 = 3 * j, a = mb.a; if (mb.jtype[j] === 1) return a[j3] * ux + a[j3 + 1] * uy + a[j3 + 2] * uz;
  const rx = px - mb.o[j3], ry = py - mb.o[j3 + 1], rz = pz - mb.o[j3 + 2];
  return (a[j3 + 1] * rz - a[j3 + 2] * ry) * ux + (a[j3 + 2] * rx - a[j3] * rz) * uy + (a[j3] * ry - a[j3 + 1] * rx) * uz;
}
let kBud = new Float64Array(64), cBud = new Float64Array(64);
/** 자유도 j 에 강성 k, 감쇠 c 가 더 걸린다고 알린다. 한도를 넘는 몫은 암시적 항(질량행렬 대각)으로 넘긴다. */
function stiff(mb, j, k, c, dt) {
  if (k > kBud[j]) { mb.damping[j] += dt * (k - kBud[j]); kBud[j] = 0; } else kBud[j] -= k;
  if (c > cBud[j]) { mb.armature[j] += dt * (c - cBud[j]); cBud[j] = 0; } else cBud[j] -= c;
}
/** 한 스텝: 이음 스프링·한계, 두 점 요소의 힘, 물체 접촉을 계산해 다물체에 넣는다. fk() 뒤, dynamics() 앞에 부른다. */
export function mechForces(subj, dt) {
  const c = subj.mech; if (!c || c.empty) return; const mb = subj.mb, n0 = c.n0, n = mb.n;
  // 명시적 적분이 안정한 강성·감쇠의 한도(자유도마다). 한도를 넘는 몫만 선형 암시적으로 풀어, 부드러운 스프링에는 수치 감쇠가 끼지 않게 한다.
  if (kBud.length < n) { kBud = new Float64Array(n + 8); cBud = new Float64Array(n + 8); }
  const g0 = c.gDof;
  for (let i = n0; i < n; i++) { if (i === g0) { kBud[i] = cBud[i] = 1e30; continue; } const Ie = mb.H[i * n + i] + mb.armature[i]; kBud[i] = 0.4 * Ie / (dt * dt); cBud[i] = 0.5 * Ie / dt; stiff(mb, i, subj.kPas[i], 0, dt); }
  for (let i = n0; i < n; i++) {
    if (i === g0) continue;
    const q = mb.q[i], sl = mb.jtype[i] === 1, kl = sl ? 6e4 : 40, cl = sl ? 150 : 0.1;
    if (q > subj.hi[i]) { mb.tauApp[i] -= kl * (q - subj.hi[i]); mb.damping[i] += cl; stiff(mb, i, kl, 0, dt); } else if (q < subj.lo[i]) { mb.tauApp[i] += kl * (subj.lo[i] - q); mb.damping[i] += cl; stiff(mb, i, kl, 0, dt); }
  }
  const ea = 1 - Math.exp(-dt / 0.05);
  for (const e of c.elems) {
    mb.toWorld(e.A.b, e.A.p, e.pa); mb.toWorld(e.B.b, e.B.p, e.pb);
    const pa = e.pa, pb = e.pb, dx = pb[0] - pa[0], dy = pb[1] - pa[1], dz = pb[2] - pa[2], L = Math.hypot(dx, dy, dz) || 1e-9, ux = dx / L, uy = dy / L, uz = dz / L;
    mb.pointVel(e.A.b, pa, _a); const vax = _a[0], vay = _a[1], vaz = _a[2]; mb.pointVel(e.B.b, pb, _a);
    const Ld = (_a[0] - vax) * ux + (_a[1] - vay) * uy + (_a[2] - vaz) * uz;
    if (e.L0 == null) e.L0 = L;                         // 자연 길이를 정하지 않았으면 처음 길이
    let T = e.k * (L - e.L0 - e.ext) + e.c * Ld - e.pre; // 당기는 힘이 +, pre 는 미리 준 미는 힘
    if (e.kind === 'cable' && T < 0) T = 0;
    e.T = T; e.L = L; e.Ld = Ld; e.Tavg += ea * (T - e.Tavg);
    if (T !== 0) { mb.addForce(e.A.b, pa[0], pa[1], pa[2], T * ux, T * uy, T * uz); mb.addForce(e.B.b, pb[0], pb[1], pb[2], -T * ux, -T * uy, -T * uz); }
    if (T !== 0 || e.kind !== 'cable') for (let j = n0; j < n; j++) { // 가벼운 링크에 달린 단단한 요소의 안정화(대각 근사)
      const J = jac(mb, e.B.b, j, pb[0], pb[1], pb[2], ux, uy, uz) - jac(mb, e.A.b, j, pa[0], pa[1], pa[2], ux, uy, uz);
      if (J !== 0) stiff(mb, j, e.k * J * J, e.c * J * J, dt);
    }
  }
  for (const l of c.links) l.fn = 0;
  linkFloor(subj, c, dt);
  for (const o of c.objs) stepObj(subj, c, o, dt);
  for (const l of c.links) l.fnAvg += (1 - Math.exp(-dt / 0.03)) * (l.fn - l.fnAvg);
}

/**
 * 이음으로 움직이는 링크와 바닥: 충돌 구가 바닥을 뚫으면 받침힘과 마찰을 준다(평지에 세운 기구가 판 아래로 꺼지지 않는다).
 * 몸이나 평지에 고정된 링크는 스스로 비킬 수 없으므로 다루지 않는다. 가벼운 링크에서도 안정하도록 강성의 넘치는 몫은 암시적으로 푼다.
 */
const _b = [0, 0, 0];
function linkFloor(subj, c, dt) {
  const mb = subj.mb, fy = c.floorY || 0, n0 = c.n0, n = mb.n, KF = 5000, CF = 10, MUF = 0.6, g0 = c.gDof;
  for (const l of c.links) {
    if (l.dof < 0 || mb.o[3 * l.b + 1] - fy > l.len + 0.06) continue;      // 바닥에서 먼 링크는 건너뛴다
    for (const s of l.cols) {
      mb.toWorld(l.b, s.p, _a); const pen = fy + s.r - _a[1]; if (pen <= 0) continue;
      const px = _a[0], py = fy, pz = _a[2]; _a[1] = py; mb.pointVel(l.b, _a, _b);
      const Fn = Math.max(0, KF * Math.min(pen, 0.03) - CF * _b[1]); if (Fn <= 0) continue;
      const vt = Math.hypot(_b[0], _b[2]), kf = MUF * Fn / (vt + 0.02);                // 쿨롱 마찰(느린 속도에서는 점성으로 이어 붙임)
      mb.addForce(l.b, px, py, pz, -kf * _b[0], Fn, -kf * _b[2]); l.fn += Fn;
      for (let j = n0; j < n; j++) { if (j === g0) continue; const J = jac(mb, l.b, j, px, py, pz, 0, 1, 0); if (J !== 0) stiff(mb, j, KF * J * J, CF * J * J, dt); const Jx = jac(mb, l.b, j, px, py, pz, 1, 0, 0), Jz = jac(mb, l.b, j, px, py, pz, 0, 0, 1); if (Jx !== 0 || Jz !== 0) stiff(mb, j, 0, kf * (Jx * Jx + Jz * Jz), dt); }
    }
  }
}

const K_SKIN = 2600, C_SKIN = 7, K_HARD = 7000, C_HARD = 10, K_FLOOR = 9000, C_FLOOR = 14, R_SKIN = 0.004, MU_FLOOR = 0.6, MAXC = 192, MAXA = MAXC + 40;
// 후보 충돌 점(스텝 시작 시점의 위치·속도)과 이번 잘게 나눈 시간의 활성 접촉
const cP = new Float64Array(MAXC * 3), cV = new Float64Array(MAXC * 3), cR = new Float64Array(MAXC), cK = new Float64Array(MAXC), cC = new Float64Array(MAXC), cF = new Float64Array(MAXC * 3), cB = new Int32Array(MAXC), cL = new Array(MAXC);
const cN = new Float64Array(MAXA * 3), cA = new Float64Array(MAXA * 3), cFn = new Float64Array(MAXA), cI = new Int32Array(MAXA), cMu = new Float64Array(MAXA), cRr = new Float64Array(MAXA), W = new Float64Array(9);
let nc = 0, gLim = 0, gx = 0, gy = 0, gz = 0, gO = null;
function take(mb, b, lx, ly, lz, r, k, cd, link) {
  if (nc >= MAXC) return; const i9 = 9 * b, i3 = 3 * b, R = mb.R, ob = mb.o;
  const wx = ob[i3] + R[i9] * lx + R[i9 + 1] * ly + R[i9 + 2] * lz, wy = ob[i3 + 1] + R[i9 + 3] * lx + R[i9 + 4] * ly + R[i9 + 5] * lz, wz = ob[i3 + 2] + R[i9 + 6] * lx + R[i9 + 7] * ly + R[i9 + 8] * lz;
  const ddx = wx - gx, ddy = wy - gy, ddz = wz - gz, rr = gLim + r; if (ddx * ddx + ddy * ddy + ddz * ddz > rr * rr) return;
  const Q = gO.R; sdf(gO, Q[0] * ddx + Q[3] * ddy + Q[6] * ddz, Q[1] * ddx + Q[4] * ddy + Q[7] * ddz, Q[2] * ddx + Q[5] * ddy + Q[8] * ddz);
  if (_sd[0] > r + 0.006) return;                     // 표면에서 6 mm 안쪽에 든 점만 이번 스텝의 후보
  const rx = wx - ob[i3], ry = wy - ob[i3 + 1], rz = wz - ob[i3 + 2], w = mb.w, v = mb.v, k3 = 3 * nc;
  cP[k3] = wx; cP[k3 + 1] = wy; cP[k3 + 2] = wz;
  cV[k3] = v[i3] + w[i3 + 1] * rz - w[i3 + 2] * ry; cV[k3 + 1] = v[i3 + 1] + w[i3 + 2] * rx - w[i3] * rz; cV[k3 + 2] = v[i3 + 2] + w[i3] * ry - w[i3 + 1] * rx;
  cR[nc] = r; cK[nc] = k; cC[nc] = cd; cB[nc] = b; cL[nc] = link; cF[k3] = cF[k3 + 1] = cF[k3 + 2] = 0; nc++;
}
function stepObj(subj, c, o, dt) {
  const mb = subj.mb, hold = subj.sites.get(o.src.at || 'R_palm'), n0 = c.n0, fy = c.floorY || 0, free = !hold || hold.body == null; // free: 손이 아니라 바닥·평지에 놓는 물체
  if (!o.live) { if (!tryPlace(subj, c, o, hold)) { o.held = 0; return; } o.live = true; }   // 손바닥이 위를 보고 자리가 비어 있을 때 올려놓는다
  // 1) 넓은 단계: 물체 가까이에 있는 충돌 점(피부 점, 링크 구)만 고른다
  nc = 0; gLim = o.bound + 0.006; gx = o.p[0]; gy = o.p[1]; gz = o.p[2]; gO = o;
  const skin = subj.spec.skinPts;
  if (skin) for (const S of skin) { // 몸 표면 점(손 등)
    mb.toWorld(S.body, S.c, _a); if (Math.hypot(_a[0] - gx, _a[1] - gy, _a[2] - gz) > S.r + gLim) continue;
    const P = S.pts; for (let k = 0; k < P.length; k += 3) take(mb, S.body, P[k], P[k + 1], P[k + 2], R_SKIN, K_SKIN, C_SKIN, null);
  }
  for (const l of c.links) for (const s of l.cols) take(mb, l.b, s.p[0], s.p[1], s.p[2], s.r, K_HARD, C_HARD, l);
  // 2) 잘게 나눈 시간으로 접촉·마찰을 풀고 물체를 적분한다
  const nsub = o.m < 0.035 ? 8 : 4, h = dt / nsub, im = 1 / o.m, I = o.I, Iavg = (I[0] + I[1] + I[2]) / 3, mu = o.mu, P = o.pts, shareF = o.shape === 'ball' ? 1 : 0.5;
  let v = o.v, w = o.w, p = o.p, R = o.R, fnSum = 0, bodyHit = 0, na = 0, Fx = 0, Fy = 0, Fz = 0, Tx = 0, Ty = 0, Tz = 0;
  const floorPt = (rx, ry, rz) => { // 물체 중심 기준 월드 방향의 점이 바닥(y=0)을 뚫었으면 받침힘
    const y = p[1] + ry - fy; if (y >= 0 || na >= MAXA) return;
    const voy = v[1] + w[2] * rx - w[0] * rz, Fn = Math.max(0, K_FLOOR * -y - C_FLOOR * voy) * shareF; if (Fn <= 0) return;
    Fy += Fn; Tx += -rz * Fn; Tz += rx * Fn;
    const a3 = 3 * na; cN[a3] = 0; cN[a3 + 1] = 1; cN[a3 + 2] = 0; cA[a3] = rx; cA[a3 + 1] = ry; cA[a3 + 2] = rz; cFn[na] = Fn; cI[na] = -1; cMu[na] = MU_FLOOR; cRr[na] = 0.0002; na++;
  };
  for (let s = 0; s < nsub; s++) {
    const tau = s * h; Fx = 0; Fy = -o.m * G; Fz = 0; Tx = 0; Ty = 0; Tz = 0; na = 0;
    for (let k = 0; k < nc; k++) {
      const k3 = 3 * k, wx = cP[k3] + cV[k3] * tau, wy = cP[k3 + 1] + cV[k3 + 1] * tau, wz = cP[k3 + 2] + cV[k3 + 2] * tau, dx = wx - p[0], dy = wy - p[1], dz = wz - p[2];
      sdf(o, R[0] * dx + R[3] * dy + R[6] * dz, R[1] * dx + R[4] * dy + R[7] * dz, R[2] * dx + R[5] * dy + R[8] * dz);
      const d = _sd[0] - cR[k]; if (d >= 0) continue;
      // n: 물체 표면의 바깥 법선(물체 → 충돌 점). 물체는 -n 쪽으로, 충돌 점이 달린 몸체는 +n 쪽으로 밀린다
      const nx = R[0] * _sd[1] + R[1] * _sd[2] + R[2] * _sd[3], ny = R[3] * _sd[1] + R[4] * _sd[2] + R[5] * _sd[3], nz = R[6] * _sd[1] + R[7] * _sd[2] + R[8] * _sd[3];
      const rx = dx - nx * cR[k], ry = dy - ny * cR[k], rz = dz - nz * cR[k];          // 접촉점(물체 중심 기준)
      const vox = v[0] + w[1] * rz - w[2] * ry, voy = v[1] + w[2] * rx - w[0] * rz, voz = v[2] + w[0] * ry - w[1] * rx;
      const vn = (vox - cV[k3]) * nx + (voy - cV[k3 + 1]) * ny + (voz - cV[k3 + 2]) * nz;       // + 면 서로 다가가는 중
      const Fn = Math.max(0, cK[k] * -d + cC[k] * vn); if (Fn <= 0 || na >= MAXA) continue;
      Fx -= Fn * nx; Fy -= Fn * ny; Fz -= Fn * nz; Tx -= Fn * (ry * nz - rz * ny); Ty -= Fn * (rz * nx - rx * nz); Tz -= Fn * (rx * ny - ry * nx);
      cF[k3] += Fn * nx; cF[k3 + 1] += Fn * ny; cF[k3 + 2] += Fn * nz; fnSum += Fn; if (cL[k]) cL[k].fn += Fn / nsub; bodyHit++;
      const a3 = 3 * na; cN[a3] = nx; cN[a3 + 1] = ny; cN[a3 + 2] = nz; cA[a3] = rx; cA[a3 + 1] = ry; cA[a3 + 2] = rz; cFn[na] = Fn; cI[na] = k; cMu[na] = mu; cRr[na] = cL[k] ? 0.0005 : 0.0016; na++;
      if (s === 0 && cB[k] >= n0) for (let j = n0; j <= cB[k]; j++) { const J = jac(mb, cB[k], j, wx, wy, wz, nx, ny, nz); if (J !== 0) stiff(mb, j, cK[k] * J * J, cC[k] * J * J, dt); }
    }
    if (p[1] - fy < o.bound + 0.002) { // 바닥
      for (let k = 0; k < P.length; k += 4) floorPt(R[0] * P[k] + R[1] * P[k + 1] + R[2] * P[k + 2], R[3] * P[k] + R[4] * P[k + 1] + R[5] * P[k + 2] - P[k + 3], R[6] * P[k] + R[7] * P[k + 1] + R[8] * P[k + 2]);
      if (o.shape === 'cyl') { // 눕힌 원통이 매끄럽게 구르도록 양 끝 원의 가장 낮은 점을 따로 구한다
        const ax = R[1], ay = R[4], az = R[7], dl = Math.sqrt(Math.max(0, 1 - ay * ay));
        if (dl > 0.02) for (const sg of [-1, 1]) floorPt(sg * o.hy * ax + o.hx * ay * ax / dl, sg * o.hy * ay + o.hx * (ay * ay - 1) / dl, sg * o.hy * az + o.hx * ay * az / dl);
      }
    }
    // 속도 갱신(법선력·중력)
    v = [v[0] + Fx * im * h, v[1] + Fy * im * h, v[2] + Fz * im * h];
    const wl0 = R[0] * w[0] + R[3] * w[1] + R[6] * w[2], wl1 = R[1] * w[0] + R[4] * w[1] + R[7] * w[2], wl2 = R[2] * w[0] + R[5] * w[1] + R[8] * w[2];
    const tl0 = R[0] * Tx + R[3] * Ty + R[6] * Tz, tl1 = R[1] * Tx + R[4] * Ty + R[7] * Tz, tl2 = R[2] * Tx + R[5] * Ty + R[8] * Tz;
    const a0 = wl0 + (tl0 - (wl1 * I[2] * wl2 - wl2 * I[1] * wl1)) / I[0] * h, a1 = wl1 + (tl1 - (wl2 * I[0] * wl0 - wl0 * I[2] * wl2)) / I[1] * h, a2 = wl2 + (tl2 - (wl0 * I[1] * wl1 - wl1 * I[0] * wl0)) / I[2] * h;
    w = [R[0] * a0 + R[1] * a1 + R[2] * a2, R[3] * a0 + R[4] * a1 + R[5] * a2, R[6] * a0 + R[7] * a1 + R[8] * a2];
    if (na > 0) { // 월드 좌표의 역관성 W = R·diag(1/I)·Rᵀ
      const i0 = 1 / I[0], i1 = 1 / I[1], i2 = 1 / I[2];
      W[0] = R[0] * R[0] * i0 + R[1] * R[1] * i1 + R[2] * R[2] * i2; W[1] = R[0] * R[3] * i0 + R[1] * R[4] * i1 + R[2] * R[5] * i2; W[2] = R[0] * R[6] * i0 + R[1] * R[7] * i1 + R[2] * R[8] * i2;
      W[4] = R[3] * R[3] * i0 + R[4] * R[4] * i1 + R[5] * R[5] * i2; W[5] = R[3] * R[6] * i0 + R[4] * R[7] * i1 + R[5] * R[8] * i2; W[8] = R[6] * R[6] * i0 + R[7] * R[7] * i1 + R[8] * R[8] * i2;
      W[3] = W[1]; W[6] = W[2]; W[7] = W[5];
    }
    // 마찰: 접촉점마다 미끄럼 속도를 없애는 충격량을 주되 μ·Fn·h 를 넘지 못한다(붙음/미끄러짐). 두 번 훑는다.
    for (let it = 0; it < 2; it++) for (let a = 0; a < na; a++) {
      const a3 = 3 * a, nx = cN[a3], ny = cN[a3 + 1], nz = cN[a3 + 2], rx = cA[a3], ry = cA[a3 + 1], rz = cA[a3 + 2], k = cI[a], k3 = 3 * k;
      let ux = v[0] + w[1] * rz - w[2] * ry, uy = v[1] + w[2] * rx - w[0] * rz, uz = v[2] + w[0] * ry - w[1] * rx;
      if (k >= 0) { ux -= cV[k3]; uy -= cV[k3 + 1]; uz -= cV[k3 + 2]; }
      const un = ux * nx + uy * ny + uz * nz; ux -= un * nx; uy -= un * ny; uz -= un * nz;
      const um = Math.hypot(ux, uy, uz);
      if (um > 1e-9) {
        const tx = ux / um, ty = uy / um, tz = uz / um, c0 = ry * tz - rz * ty, c1 = rz * tx - rx * tz, c2 = rx * ty - ry * tx;
        const Kq = im + c0 * (W[0] * c0 + W[1] * c1 + W[2] * c2) + c1 * (W[3] * c0 + W[4] * c1 + W[5] * c2) + c2 * (W[6] * c0 + W[7] * c1 + W[8] * c2);
        const jm = Math.min(um / Kq, cMu[a] * cFn[a] * h / 2), jx = -tx * jm, jy = -ty * jm, jz = -tz * jm;
        v[0] += jx * im; v[1] += jy * im; v[2] += jz * im;
        const qx = ry * jz - rz * jy, qy = rz * jx - rx * jz, qz = rx * jy - ry * jx;
        w[0] += W[0] * qx + W[1] * qy + W[2] * qz; w[1] += W[3] * qx + W[4] * qy + W[5] * qz; w[2] += W[6] * qx + W[7] * qy + W[8] * qz;
        if (k >= 0) { cF[k3] -= jx / h; cF[k3 + 1] -= jy / h; cF[k3 + 2] -= jz / h; }
      }
      if (it === 0) { // 구름·비틀림 저항(피부 1.6 mm, 단단한 부품 0.5 mm, 바닥 0.2 mm): 상대 각속도를 조금 줄인다
        const b3 = k >= 0 ? 3 * cB[k] : -1, wrx = w[0] - (b3 >= 0 ? mb.w[b3] : 0), wry = w[1] - (b3 >= 0 ? mb.w[b3 + 1] : 0), wrz = w[2] - (b3 >= 0 ? mb.w[b3 + 2] : 0), wm = Math.hypot(wrx, wry, wrz);
        if (wm > 1e-9) { const jr = Math.min(Iavg * wm, cFn[a] * h * cRr[a]) / (Iavg * wm); w[0] -= wrx * jr; w[1] -= wry * jr; w[2] -= wrz * jr; }
      }
    }
    p = [p[0] + v[0] * h, p[1] + v[1] * h, p[2] + v[2] * h];
    const wx = w[0] * h, wy = w[1] * h, wz = w[2] * h;
    R = [R[0] + wy * R[6] - wz * R[3], R[1] + wy * R[7] - wz * R[4], R[2] + wy * R[8] - wz * R[5], R[3] + wz * R[0] - wx * R[6], R[4] + wz * R[1] - wx * R[7], R[5] + wz * R[2] - wx * R[8], R[6] + wx * R[3] - wy * R[0], R[7] + wx * R[4] - wy * R[1], R[8] + wx * R[5] - wy * R[2]];
  }
  o.v = v; o.w = w; o.p = p; o.R = (subj.stepCount & 3) === 0 ? orthoR(R) : R; o.fn = fnSum / nsub; o.nc = na;
  // 3) 몸·링크가 받는 반작용(스텝 평균)
  for (let k = 0; k < nc; k++) { const k3 = 3 * k, fx = cF[k3] / nsub, fy = cF[k3 + 1] / nsub, fz = cF[k3 + 2] / nsub; if (fx !== 0 || fy !== 0 || fz !== 0) mb.addForce(cB[k], cP[k3], cP[k3 + 1], cP[k3 + 2], fx, fy, fz); }
  // 4) 쥐고 있는지, 떨어뜨렸는지, 손을 뒤집은 채 버텼는지
  o.held = bodyHit > 0 && p[1] - fy > o.bound + 0.03 ? 1 : 0; o.heldAvg += (1 - Math.exp(-dt / 0.1)) * (o.held - o.heldAvg);
  if (hold && hold.body != null) {
    const up = palmUp(subj, hold);
    if (up < -0.8) { if (o.heldAvg > 0.5) o.inv += dt; else o.inv = -1e9; }       // 뒤집힌 동안 놓치면 이번 회는 무효
    else if (up > 0.8) { if (o.inv > 0.8 && o.heldAvg > 0.5) o.carried++; o.inv = 0; }
  }
  if (free) { // 바닥·평지에 둔 물체: 놓여 있는 것이 정상이다. 멀리 굴러가 버렸을 때만 제자리에 다시 놓는다
    const h0 = o.home || p; if (Math.hypot(p[0] - h0[0], p[2] - h0[2]) > 1.2 || !(p[1] - fy > -0.5 && p[1] < 50)) { o.down += dt; if (o.down > 1.3) { placeObj(subj, o, hold); o.down = 0; } } else o.down = 0;
    o.fell = false; return;
  }
  let far = false; if (hold && hold.body != null) { mb.toWorld(hold.body, hold.pos, _a); far = Math.hypot(_a[0] - p[0], _a[1] - p[1], _a[2] - p[2]) > 0.5; }
  if (p[1] - fy < o.bound + 0.03 || far || !(p[1] > -1 && p[1] < 50)) {
    o.down += dt; if (!o.fell && o.down > 0.25) { o.fell = true; o.drops++; }
    if (o.down > 1.3 && tryPlace(subj, c, o, hold)) { o.down = 0; o.fell = false; }
  } else { o.down = 0; o.fell = false; }
}
const palmUp = (subj, s) => { const R = subj.mb.R, k = 9 * s.body; return R[k + 3] * s.nrm[0] + R[k + 4] * s.nrm[1] + R[k + 5] * s.nrm[2]; };
/** 올려놓을 수 있으면(손바닥이 위를 보고, 그 자리에 링크가 없으면) 올려놓고 true */
function tryPlace(subj, c, o, hold) {
  if (!hold || hold.body == null) { placeObj(subj, o, hold); return true; }
  if (palmUp(subj, hold) < 0.85) return false;
  const keep = [o.p, o.R, o.v, o.w]; placeObj(subj, o, hold);
  const mb = subj.mb, R = o.R, p = o.p;
  for (const l of c.links) for (const s of l.cols) {
    mb.toWorld(l.b, s.p, _a); const dx = _a[0] - p[0], dy = _a[1] - p[1], dz = _a[2] - p[2];
    sdf(o, R[0] * dx + R[3] * dy + R[6] * dz, R[1] * dx + R[4] * dy + R[7] * dz, R[2] * dx + R[5] * dy + R[8] * dz);
    if (_sd[0] < s.r + 0.004) { [o.p, o.R, o.v, o.w] = keep; return false; }
  }
  return true;
}
/** 물체를 손바닥(잡는 부위) 위에 올려놓는다 */
export function placeObj(subj, o, hold) {
  const mb = subj.mb; o.v = [0, 0, 0]; o.w = [0, 0, 0];
  if (!hold || hold.body == null) { // 바닥(몸 앞) 또는 평지(조립대 위, 가운데에서 앞으로 10 cm). off 로 옮길 수 있다
    const fy = floorOf(subj), off = o.src.off || (o.src.at === 'ground' ? [0, 0.1, 0] : [0, 0, 0]);
    if (o.src.at === 'ground') { const g = groundOf(subj).pos, q = mv(GROUND_F, [off[0] || 0, off[1] || 0, 0]); o.p = [g[0] + q[0], g[1] + o.bound + 0.004, g[2] + q[2]]; }
    else { mb.toWorld(0, [0, 0, 0], _a); o.p = [_a[0] + 0.35 + (off[0] || 0), fy + o.bound + 0.004, _a[2] + 0.3 + (off[1] || 0)]; }
    o.R = [1, 0, 0, 0, 1, 0, 0, 0, 1]; o.home = o.p.slice(); return;
  }
  const R = mb.R, k = 9 * hold.body, Rb = [R[k], R[k + 1], R[k + 2], R[k + 3], R[k + 4], R[k + 5], R[k + 6], R[k + 7], R[k + 8]], n = mv(Rb, hold.nrm), off = o.src.off || [0, 0, 0];
  const rr = o.shape === 'cyl' ? o.hx : o.shape === 'ball' ? o.hx : o.hz;
  mb.toWorld(hold.body, hold.pos, _a);
  o.p = add(add([_a[0], _a[1], _a[2]], mul(n, rr + 0.006 + (off[2] || 0))), mv(Rb, [off[0] || 0, off[1] || 0, 0]));
  o.R = Rb.slice();
  const skin = subj.spec.skinPts;
  if (skin) for (let it = 0; it < 4; it++) { // 손가락·엄지와 겹치지 않을 때까지 손바닥 법선 쪽으로 띄운다
    let deep = 0;
    for (const S of skin) { if (S.body !== hold.body) continue; const P = S.pts; for (let q = 0; q < P.length; q += 3) { mb.toWorld(S.body, [P[q], P[q + 1], P[q + 2]], _a); const dx = _a[0] - o.p[0], dy = _a[1] - o.p[1], dz = _a[2] - o.p[2]; if (dx * dx + dy * dy + dz * dz > (o.bound + 0.01) ** 2) continue; sdf(o, Rb[0] * dx + Rb[3] * dy + Rb[6] * dz, Rb[1] * dx + Rb[4] * dy + Rb[7] * dz, Rb[2] * dx + Rb[5] * dy + Rb[8] * dz); deep = Math.max(deep, R_SKIN + 0.001 - _sd[0]); } }
    if (deep <= 0) break; o.p = add(o.p, mul(n, deep + 0.0005));
  }
  mb.pointVel(hold.body, o.p, _a); o.v = [_a[0], _a[1], _a[2]];
}

/** 기구 전체 질량(kg) */
export const mechMass = (c) => (c ? c.mass : 0);
/** 새 이름 만들기 */
export function nextId(mech, prefix) { const used = new Set([...(mech.links || []), ...(mech.elems || []), ...(mech.objects || [])].map((x) => x.id)); for (let i = 1; i < 199; i++) if (!used.has(prefix + i)) return prefix + i; return prefix + Date.now(); }
/** 빈 기구 */
export const emptyMech = () => ({ links: [], elems: [], objects: [] });
