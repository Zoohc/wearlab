// build_human.mjs — MakeHuman(CC0) 기본 메시를 물리 골격(human.js)에 맞춰 변형하고 스키닝 자료를 굽는다.
// 사용: node tools/build_human.mjs <원본 폴더> <출력 폴더>
import fs from 'node:fs';
import { loadObj, applyTarget, loadSkel, jointPos } from './mh.mjs';
import { buildHuman, SEG } from '../app/js/human.js';

const SRC = process.argv[2], OUT = process.argv[3];
const T = SRC + '/mh/makehuman/data/targets/macrodetails/';
const { V, groups } = loadObj(SRC + '/base.obj');
applyTarget(V, T + 'universal-male-young-averagemuscle-averageweight.target', 0.55);
applyTarget(V, T + 'universal-male-young-maxmuscle-averageweight.target', 0.45);
for (const r of ['caucasian', 'asian', 'african']) applyTarget(V, T + r + '-male-young.target', 1 / 3);
const sk = loadSkel(SRC);
const J = (name, end = 'head') => jointPos(V, sk.joints[sk.bones[name][end]]);

// ---------------------------------------------------------------- 벡터 도우미
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]), nrm = (a) => mul(a, 1 / (len(a) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ---------------------------------------------------------------- 사용할 면·정점
const faces = [...groups.get('body'), ...groups.get('helper-l-eye'), ...groups.get('helper-r-eye')];
const remap = new Map(); const orig = [];
for (const f of faces) for (const i of f) if (!remap.has(i)) { remap.set(i, orig.length); orig.push(i); }
const nv = orig.length;
const P0 = (i) => [V[3 * i], V[3 * i + 1], V[3 * i + 2]];

// ---------------------------------------------------------------- 물리 모형
const h = buildHuman({ rawSites: true }), mb = h.mb, bi = h.bi, g = h.geom;   // 부위는 표의 원래 좌표에서 다시 투영한다
const fkAt = (q) => { mb.q.set(q); mb.fk(); };
const bodyO = (i) => [mb.o[3 * i], mb.o[3 * i + 1], mb.o[3 * i + 2]];
const toW = (i, l) => { const o = [0, 0, 0]; mb.toWorld(i, l, o); return o; };
const q0 = new Float64Array(mb.n); fkAt(q0);

// ---------------------------------------------------------------- 표지점 (MakeHuman 좌표, dm)
let ymin = 1e9, ymax = -1e9; for (const f of groups.get('body')) for (const i of f) { ymin = Math.min(ymin, V[3 * i + 1]); ymax = Math.max(ymax, V[3 * i + 1]); }
const k = g.H / (ymax - ymin);                                   // dm → m
const hipRigL = J('upperleg01.L'), hipRigR = J('upperleg01.R'), hipC = lerp(hipRigL, hipRigR, 0.5);
const lumbar = J('spine04'), neckRig = J('neck01'), neckA = [0, neckRig[1], neckRig[2] - 0.3];
const LM = {};
for (const [sd, S, sg] of [['l', 'L', 1], ['r', 'R', -1]]) {
  const hipRig = J(`upperleg01.${S}`), hipA = [hipRig[0] * 0.9, hipRig[1], hipRig[2]];
  const shRig = J(`upperarm01.${S}`), clav = J(`shoulder01.${S}`), gh = lerp(shRig, clav, 0.25);
  const wrist = J(`wrist.${S}`), mid = J(`finger3-1.${S}`), idx = J(`finger2-1.${S}`), pky = J(`finger5-1.${S}`);
  // 발: 발목 아래 정점들의 앞뒤 끝
  const ankle = J(`foot.${S}`); let zmin = 1e9, zmax = -1e9;
  for (const nm of Object.keys(sk.weights)) if (/^(foot|toe)/.test(nm) && nm.endsWith('.' + S)) for (const [vi, w] of sk.weights[nm]) if (w > 0.5 && vi < 13380) { zmin = Math.min(zmin, V[3 * vi + 2]); zmax = Math.max(zmax, V[3 * vi + 2]); }
  LM[sd] = { sg, hipA, knee: J(`lowerleg01.${S}`), ankle, heel: [ankle[0], ymin, zmin], toe: [ankle[0] + sg * 0.12, ymin, zmax], gh, elbow: J(`lowerarm01.${S}`), wrist, mid, idx, pky };
}

// ---------------------------------------------------------------- 묶음 자세 맞춤 (표지점 최소제곱)
function fit(dofNames, markers, init) {
  const ids = dofNames.map((n) => bi[n]), q = Float64Array.from(qBind);
  ids.forEach((id, j) => { q[id] = init[j] || 0; });
  const res = (qq) => { fkAt(qq); const r = []; for (const m of markers) { const p = toW(m.body, m.local); for (let a = 0; a < 3; a++) r.push((p[a] - m.target[a]) * (m.w || 1)); } return r; };
  let r = res(q), e = dot2(r), lam = 1e-3;
  for (let it = 0; it < 200; it++) {
    const n = ids.length, Jm = [];
    for (let j = 0; j < n; j++) { const s = q[ids[j]]; q[ids[j]] = s + 1e-5; const r1 = res(q); q[ids[j]] = s; Jm.push(r1.map((v, a) => (v - r[a]) / 1e-5)); }
    const A = Array.from({ length: n }, () => new Float64Array(n)), b = new Float64Array(n);
    for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) { let s = 0; for (let a = 0; a < r.length; a++) s += Jm[i][a] * Jm[j][a]; A[i][j] = s; } let s = 0; for (let a = 0; a < r.length; a++) s += Jm[i][a] * r[a]; b[i] = -s; }
    let improved = false;
    for (let tries = 0; tries < 12; tries++) {
      const M = A.map((row, i) => { const c = Float64Array.from(row); c[i] += lam * (1 + row[i]); return c; });
      const dx = solve(M, Float64Array.from(b)); const qn = Float64Array.from(q);
      ids.forEach((id, j) => { qn[id] = Math.min(h.hi[id], Math.max(h.lo[id], q[id] + dx[j])); });
      const rn = res(qn), en = dot2(rn);
      if (en < e) { q.set(qn); r = rn; e = en; lam = Math.max(1e-9, lam * 0.3); improved = true; break; }
      lam *= 4;
    }
    if (!improved || e < 1e-14) break;
  }
  ids.forEach((id) => { qBind[id] = q[id]; });
  return Math.sqrt(e / markers.length);
}
const dot2 = (r) => r.reduce((s, v) => s + v * v, 0);
function solve(A, b) { const n = b.length; for (let i = 0; i < n; i++) { let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j; [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]]; const d = A[i][i] || 1e-12; for (let j = i + 1; j < n; j++) { const f = A[j][i] / d; for (let c = i; c < n; c++) A[j][c] -= f * A[i][c]; b[j] -= f * b[i]; } } const x = new Float64Array(n); for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / (A[i][i] || 1e-12); } return x; }

const qBind = new Float64Array(mb.n), D = Math.PI / 180, TG = {};
const lumP = bodyO(bi.lum_flex), neckP = bodyO(bi.neck_flex);
for (const sd of ['l', 'r']) {
  const L = LM[sd], sg = L.sg, t = (TG[sd] = {});
  t.hip = bodyO(bi[sd + '_hip_flex']); t.sh = bodyO(bi[sd + '_sh_flex']);
  t.dT = nrm(sub(L.knee, L.hipA)); t.dS = nrm(sub(L.ankle, L.knee)); t.dU = nrm(sub(L.elbow, L.gh)); t.dF = nrm(sub(L.wrist, L.elbow));
  t.knee = add(t.hip, mul(t.dT, g.thigh)); t.ankle = add(t.knee, mul(t.dS, g.shank));
  t.elbow = add(t.sh, mul(t.dU, g.uarm)); t.wrist = add(t.elbow, mul(t.dF, g.farm));
  t.footSy = g.hAnk / (k * (L.ankle[1] - ymin));
  const footMap = (p) => { const d = sub(p, L.ankle); return add(t.ankle, [k * d[0], k * d[1] * t.footSy, k * d[2]]); };
  // 손 좌표계(손가락 방향 -y, 엄지 쪽 = 바깥쪽)에서 본 손허리 관절 표지
  const ef = nrm(sub(L.mid, L.wrist)); let ex = sub(L.idx, L.pky); ex = nrm(sub(ex, mul(ef, dot(ex, ef)))); ex = mul(ex, sg); const ez = cross(ex, mul(ef, -1));
  const loc = (p) => { const d = sub(p, L.wrist); return [k * dot(d, ex), -k * dot(d, ef), k * dot(d, ez)]; };
  const e1 = fit([sd + '_hip_flex', sd + '_hip_add', sd + '_hip_rot', sd + '_knee', sd + '_ankle'], [
    { body: bi[sd + '_knee'], local: [0, 0, 0], target: t.knee, w: 3 }, { body: bi[sd + '_ankle'], local: [0, 0, 0], target: t.ankle, w: 3 },
    { body: bi[sd + '_ankle'], local: [0, -g.hAnk, -0.0665 * g.s], target: footMap(L.heel) }, { body: bi[sd + '_ankle'], local: [0, -g.hAnk, 0.2 * g.s], target: footMap(L.toe) }], [0, 0, 0, 2 * D, 0]);
  let best = null;
  for (const init of [[0, 40 * D, 0, 50 * D, 85 * D, 0, 0], [10 * D, 40 * D, 30 * D, 50 * D, 60 * D, 0, 0], [0, 40 * D, -30 * D, 50 * D, 120 * D, 0, 0], [20 * D, 30 * D, 0, 60 * D, 20 * D, 0, 0]]) {
    const save = Float64Array.from(qBind);
    const e = fit([sd + '_sh_flex', sd + '_sh_abd', sd + '_sh_rot', sd + '_elbow', sd + '_prosup', sd + '_wrist_flex', sd + '_wrist_dev'], [
      { body: bi[sd + '_elbow'], local: [0, 0, 0], target: t.elbow, w: 3 }, { body: bi[sd + '_wrist_flex'], local: [0, 0, 0], target: t.wrist, w: 3 },
      { body: bi[sd + '_wrist_dev'], local: loc(L.idx), target: add(t.wrist, mul(sub(L.idx, L.wrist), k)) }, { body: bi[sd + '_wrist_dev'], local: loc(L.pky), target: add(t.wrist, mul(sub(L.pky, L.wrist), k)) }], init);
    if (!best || e < best.e) best = { e, q: Float64Array.from(qBind) };
    qBind.set(save);
  }
  qBind.set(best.q);
  console.log(sd, 'fit rms leg', (e1 * 1000).toFixed(2), 'mm  arm', (best.e * 1000).toFixed(2), 'mm');
}
console.log('qBind(deg):', Object.entries(bi).filter(([, i]) => Math.abs(qBind[i]) > 1e-6).map(([n, i]) => n + '=' + (qBind[i] / D).toFixed(1)).join(' '));
fkAt(qBind);
const Rb = Float64Array.from(mb.R), ob = Float64Array.from(mb.o);
const toLocal = (b, p) => { const d = [p[0] - ob[3 * b], p[1] - ob[3 * b + 1], p[2] - ob[3 * b + 2]], R = Rb, i = 9 * b; return [R[i] * d[0] + R[i + 3] * d[1] + R[i + 6] * d[2], R[i + 1] * d[0] + R[i + 4] * d[1] + R[i + 7] * d[2], R[i + 2] * d[0] + R[i + 5] * d[1] + R[i + 8] * d[2]]; };
const rotLocal = (b, v) => { const R = Rb, i = 9 * b; return [R[i] * v[0] + R[i + 3] * v[1] + R[i + 6] * v[2], R[i + 1] * v[0] + R[i + 4] * v[1] + R[i + 7] * v[2], R[i + 2] * v[0] + R[i + 5] * v[1] + R[i + 8] * v[2]]; };

// ---------------------------------------------------------------- 분절별 변환 (dm → m, 묶음 자세)
const sax = (d, s, v) => add(v, mul(d, (s - 1) * dot(v, d)));  // 축 방향만 늘이기
const trunkSy = (neckP[1] - lumP[1]) / (k * (neckA[1] - lumbar[1])), trunkSh = ((neckP[2] - lumP[2]) - k * (neckA[2] - lumbar[2])) / (k * (neckA[1] - lumbar[1]));
const XF = {
  pelvis: (p) => mul(sub(p, hipC), k),
  trunk: (p) => [k * p[0], lumP[1] + trunkSy * k * (p[1] - lumbar[1]), lumP[2] + k * (p[2] - lumbar[2]) + trunkSh * k * (p[1] - lumbar[1])],
  head: (p) => add(neckP, mul(sub(p, neckA), k)),
};
for (const sd of ['l', 'r']) {
  const L = LM[sd], t = TG[sd];
  XF[sd + 'uarm'] = (p) => add(t.sh, mul(sax(t.dU, g.uarm / (k * len(sub(L.elbow, L.gh))), sub(p, L.gh)), k));
  XF[sd + 'farm'] = (p) => add(t.elbow, mul(sax(t.dF, g.farm / (k * len(sub(L.wrist, L.elbow))), sub(p, L.elbow)), k));
  XF[sd + 'hand'] = (p) => add(t.wrist, mul(sub(p, L.wrist), k));
  XF[sd + 'thigh'] = (p) => add(t.hip, mul(sax(t.dT, g.thigh / (k * len(sub(L.knee, L.hipA))), sub(p, L.hipA)), k));
  XF[sd + 'shank'] = (p) => add(t.knee, mul(sax(t.dS, g.shank / (k * len(sub(L.ankle, L.knee))), sub(p, L.knee)), k));
  XF[sd + 'foot'] = (p) => { const d = sub(p, L.ankle); return add(t.ankle, [k * d[0], k * d[1] * t.footSy, k * d[2]]); };
}
// 뼈 이름 → 변형 분절 / 물리 몸체
function boneMap(name) {
  const m = /\.([LR])$/.exec(name), sd = m ? m[1].toLowerCase() : '', b = name.replace(/\.[LR]$/, '');
  const B = (n) => bi[sd + '_' + n];
  if (/^(root|pelvis|spine05)$/.test(b)) return { seg: [['pelvis', 1]], body: [[bi.root_rz, 1]] };
  if (b === 'spine04') return { seg: [['trunk', 1]], body: [[bi.root_rz, 0.3], [bi.lum_rot, 0.7]] };
  if (/^(spine0[123]|clavicle|breast)$/.test(b)) return { seg: [['trunk', 1]], body: [[bi.lum_rot, 1]] };
  if (b === 'shoulder01') return { seg: [['trunk', 0.5], [sd + 'uarm', 0.5]], body: [[bi.lum_rot, 0.55], [B('sh_abd'), 0.45]] };
  if (b === 'upperarm01') return { seg: [[sd + 'uarm', 1]], body: [[B('sh_abd'), 0.7], [B('sh_rot'), 0.3]] };
  if (b === 'upperarm02') return { seg: [[sd + 'uarm', 1]], body: [[B('sh_rot'), 1]] };
  if (b === 'lowerarm01') return { seg: [[sd + 'farm', 1]], body: [[B('elbow'), 1]] };
  if (b === 'lowerarm02') return { seg: [[sd + 'farm', 1]], body: [[B('prosup'), 1]] };
  if (/^(wrist|metacarpal|finger)/.test(b)) return { seg: [[sd + 'hand', 1]], body: [[B('wrist_dev'), 1]] };
  if (b === 'upperleg01') return { seg: [[sd + 'thigh', 1]], body: [[B('hip_add'), 0.6], [B('hip_rot'), 0.4]] };
  if (b === 'upperleg02') return { seg: [[sd + 'thigh', 1]], body: [[B('hip_rot'), 1]] };
  if (/^lowerleg/.test(b)) return { seg: [[sd + 'shank', 1]], body: [[B('knee'), 1]] };
  if (/^(foot|toe)/.test(b)) return { seg: [[sd + 'foot', 1]], body: [[B('ankle'), 1]] };
  if (b === 'neck01') return { seg: [['trunk', 0.5], ['head', 0.5]], body: [[bi.lum_rot, 0.7], [bi.neck_rot, 0.3]] };
  if (b === 'neck02') return { seg: [['head', 1]], body: [[bi.lum_rot, 0.4], [bi.neck_rot, 0.6]] };
  if (b === 'neck03') return { seg: [['head', 1]], body: [[bi.lum_rot, 0.12], [bi.neck_rot, 0.88]] };
  return { seg: [['head', 1]], body: [[bi.neck_rot, 1]] };
}
const segW = Array.from({ length: nv }, () => new Map()), bodW = Array.from({ length: nv }, () => new Map());
const other = new Set();
for (const [bone, list] of Object.entries(sk.weights)) {
  const m = boneMap(bone); if (m.seg[0][0] === 'head' && !/^(neck|head)/.test(bone)) other.add(bone.replace(/\.[LR]$/, ''));
  for (const [vi, w] of list) { const j = remap.get(vi); if (j === undefined) continue; for (const [s, f] of m.seg) segW[j].set(s, (segW[j].get(s) || 0) + w * f); for (const [b, f] of m.body) bodW[j].set(b, (bodW[j].get(b) || 0) + w * f); }
}
console.log('head-group bones:', [...other].join(' ').slice(0, 300));
const pos = new Float32Array(nv * 3), SI = new Uint8Array(nv * 4), SW = new Uint8Array(nv * 4), dom = new Int16Array(nv);
let noW = 0;
for (let j = 0; j < nv; j++) {
  const p = P0(orig[j]); let tot = 0; const out = [0, 0, 0];
  if (!segW[j].size) { segW[j].set('head', 1); bodW[j].set(bi.neck_rot, 1); noW++; }
  for (const [s, w] of segW[j]) { const q = XF[s](p); out[0] += w * q[0]; out[1] += w * q[1]; out[2] += w * q[2]; tot += w; }
  pos[3 * j] = out[0] / tot; pos[3 * j + 1] = out[1] / tot; pos[3 * j + 2] = out[2] / tot;
  const top = [...bodW[j]].sort((a, b) => b[1] - a[1]).slice(0, 4), ts = top.reduce((s, e) => s + e[1], 0);
  const qv = top.map(([, w]) => Math.round(w / ts * 255)); qv[0] += 255 - qv.reduce((s, v) => s + v, 0);
  top.forEach(([b], c) => { SI[4 * j + c] = b; SW[4 * j + c] = qv[c]; });
  dom[j] = top[0][0];
}
console.log('verts', nv, 'unweighted', noW, 'k', k.toFixed(5));

// ---------------------------------------------------------------- 삼각형·법선
const tris = [];
for (const f of faces) {
  const a = f.map((i) => remap.get(i)); if (a.length === 3) { tris.push(a[0], a[1], a[2]); continue; }
  const P = (c) => [pos[3 * a[c]], pos[3 * a[c] + 1], pos[3 * a[c] + 2]];
  if (len(sub(P(0), P(2))) <= len(sub(P(1), P(3)))) tris.push(a[0], a[1], a[2], a[0], a[2], a[3]); else tris.push(a[0], a[1], a[3], a[1], a[2], a[3]);
}
const nt = tris.length / 3, N = new Float32Array(nv * 3);
const VP = (j) => [pos[3 * j], pos[3 * j + 1], pos[3 * j + 2]];
for (let t = 0; t < nt; t++) { const a = tris[3 * t], b = tris[3 * t + 1], c = tris[3 * t + 2], n = cross(sub(VP(b), VP(a)), sub(VP(c), VP(a))); for (const v of [a, b, c]) { N[3 * v] += n[0]; N[3 * v + 1] += n[1]; N[3 * v + 2] += n[2]; } }
for (let j = 0; j < nv; j++) { const n = nrm([N[3 * j], N[3 * j + 1], N[3 * j + 2]]); N[3 * j] = n[0]; N[3 * j + 1] = n[1]; N[3 * j + 2] = n[2]; }
{ let s = 0; for (let j = 0; j < nv; j++) s += N[3 * j] * (pos[3 * j]) + N[3 * j + 2] * pos[3 * j + 2]; console.log('normals outward:', s > 0); }

// ---------------------------------------------------------------- 근육 지도 (정점마다 가까운 근육 4개)
const chain = (a, b) => { const up = (x) => { const s = []; while (x >= 0) { s.push(x); x = mb.parent[x]; } return s; }; const A = up(a), B = up(b), set = new Set(); for (const x of A) { set.add(x); if (B.includes(x)) break; } for (const x of B) { set.add(x); if (A.includes(x)) break; } return set; };
const segGroup = new Int16Array(mb.n); // 질량 없는 중간 몸체는 뒤따르는 분절 몸체로 묶는다
for (let i = 0; i < mb.n; i++) { let x = i; while (mb.mass[x] === 0) { const c = mb.parent.indexOf(x); if (c < 0) break; x = c; } segGroup[i] = x; }
const musItems = [];
for (const sd of ['r', 'l']) for (const m of h.vis.mus) {
  const mir = sd === 'l' ? -1 : 1, name = sd.toUpperCase() + '_' + m[0], mi = h.mus.index[name]; if (mi === undefined) continue;
  const res = (seg) => bi[SEG[seg] || SEG[sd + '_' + seg]];
  const W = (e) => { const b = res(e[0]); return { b, p: [ob[3 * b] + Rb[9 * b] * e[1][0] * mir + Rb[9 * b + 1] * e[1][1] + Rb[9 * b + 2] * e[1][2], ob[3 * b + 1] + Rb[9 * b + 3] * e[1][0] * mir + Rb[9 * b + 4] * e[1][1] + Rb[9 * b + 5] * e[1][2], ob[3 * b + 2] + Rb[9 * b + 6] * e[1][0] * mir + Rb[9 * b + 7] * e[1][1] + Rb[9 * b + 8] * e[1][2]] }; };
  const o = m[4] || {}, A = W(m[1]), B = W(m[2]), Vv = o.via ? W(o.via) : null, pts = Vv ? [A.p, Vv.p, B.p] : [A.p, B.p];
  const total = pts.slice(1).reduce((s, p, i) => s + len(sub(p, pts[i])), 0), [t0, t1] = o.belly || [0.12, 0.85];
  const at = (u) => { let d = u * total; for (let i = 1; i < pts.length; i++) { const L = len(sub(pts[i], pts[i - 1])); if (d <= L || i === pts.length - 1) return lerp(pts[i - 1], pts[i], Math.min(1, d / L)); d -= L; } return pts[pts.length - 1]; };
  const poly = []; for (let c = 0; c <= 6; c++) poly.push(at(t0 + (t1 - t0) * c / 6));
  const bodies = new Set([...chain(A.b, B.b)].map((x) => segGroup[x]));
  musItems.push({ mi, r: m[3], poly, bodies });
}
const distPoly = (p, poly) => { let best = 1e9; for (let i = 1; i < poly.length; i++) { const a = poly[i - 1], ab = sub(poly[i], a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1e-9))), d = len(sub(p, add(a, mul(ab, t)))); if (d < best) best = d; } return best; };
const MI = new Uint8Array(nv * 4), MW = new Uint8Array(nv * 4); let covered = 0;
for (let j = 0; j < nv; j++) {
  const p = VP(j), cand = new Map(), gj = segGroup[dom[j]];
  for (const it of musItems) {
    if (!it.bodies.has(gj)) continue;
    const d = distPoly(p, it.poly), cut = it.r + 0.04; if (d > cut) continue;
    const sg = 1.25 * it.r + 0.014, w = Math.exp(-(d / sg) * (d / sg)) * Math.min(1, (cut - d) / 0.012);
    if (w > (cand.get(it.mi) || 0)) cand.set(it.mi, w);
  }
  const top = [...cand].sort((a, b) => b[1] - a[1]).slice(0, 4); if (!top.length) continue;
  const sum = top.reduce((s, e) => s + e[1], 0), cov = Math.min(1, top[0][1] * 1.25);
  top.forEach(([mi, w], c) => { MI[4 * j + c] = mi; MW[4 * j + c] = Math.round(255 * cov * w / sum); });
  covered++;
}
console.log('muscle-mapped verts', covered, 'of', nv, 'muscles', h.mus.names.length);

// ---------------------------------------------------------------- 접지점 (분절마다 바깥쪽 끝 정점)
const dirs = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) if (a || b || c) dirs.push(nrm([a, b, c]));
const contact = [], byGroup = new Map();
for (let j = 0; j < nv; j++) { if (SW[4 * j] < 150) continue; const gI = segGroup[dom[j]]; if (!byGroup.has(gI)) byGroup.set(gI, []); byGroup.get(gI).push(j); }
for (const [gI, list] of byGroup) {
  const seen = new Set();
  for (const d of dirs) { let best = -1, bv = -1e9; for (const j of list) { const l = toLocal(gI, VP(j)), v = dot(l, d); if (v > bv) { bv = v; best = j; } } if (!seen.has(best)) { seen.add(best); const l = toLocal(gI, VP(best)); contact.push([gI, +l[0].toFixed(4), +l[1].toFixed(4), +l[2].toFixed(4)]); } }
}
console.log('contact points', contact.length);

// ---------------------------------------------------------------- 부착 부위를 피부 표면으로 투영
const surf = {}; let miss = 0;
const rayTri = (o, d, a, b, c) => { const e1 = sub(b, a), e2 = sub(c, a), pv = cross(d, e2), det = dot(e1, pv); if (Math.abs(det) < 1e-12) return null; const inv = 1 / det, tv = sub(o, a), u = dot(tv, pv) * inv; if (u < 0 || u > 1) return null; const qv = cross(tv, e1), v = dot(d, qv) * inv; if (v < 0 || u + v > 1) return null; const t = dot(e2, qv) * inv; return t > 0 ? { t, u, v } : null; };
const family = (b) => { const s = new Set([segGroup[b]]); const p = mb.parent[b]; return s; };
for (const s of h.sites.values()) {
  if (s.body == null) continue;
  const wp = toW(s.body, s.pos), R = Rb, i9 = 9 * s.body, wn = nrm([R[i9] * s.nrm[0] + R[i9 + 1] * s.nrm[1] + R[i9 + 2] * s.nrm[2], R[i9 + 3] * s.nrm[0] + R[i9 + 4] * s.nrm[1] + R[i9 + 5] * s.nrm[2], R[i9 + 6] * s.nrm[0] + R[i9 + 7] * s.nrm[1] + R[i9 + 8] * s.nrm[2]]);
  const fam = family(s.body), o = add(wp, mul(wn, 0.1)), d = mul(wn, -1); let best = null;
  for (let t = 0; t < nt; t++) {
    const a = tris[3 * t], b = tris[3 * t + 1], c = tris[3 * t + 2]; if (!fam.has(segGroup[dom[a]]) && !fam.has(segGroup[dom[b]]) && !fam.has(segGroup[dom[c]])) continue;
    const hit = rayTri(o, d, VP(a), VP(b), VP(c)); if (hit && (!best || hit.t < best.t)) best = { ...hit, a, b, c };
  }
  if (!best || best.t > 0.22) { miss++; console.log('  miss', s.id); continue; }
  const hp = add(o, mul(d, best.t)), w0 = 1 - best.u - best.v, nn = nrm([0, 1, 2].map((x) => w0 * N[3 * best.a + x] + best.u * N[3 * best.b + x] + best.v * N[3 * best.c + x]));
  const useN = s.kind === 'sole' ? wn : nrm(add(mul(nn, 0.7), mul(wn, 0.3)));
  surf[s.id] = [...toLocal(s.body, hp), ...rotLocal(s.body, useN)].map((v) => +v.toFixed(4));
}
console.log('sites projected', Object.keys(surf).length, 'missed', miss);

// ---------------------------------------------------------------- 쥔 손 모양(모프 타깃): 손가락뼈를 돌려 만든다
const rotP = (p, c, ax, ang) => { const v = sub(p, c), cs = Math.cos(ang), sn = Math.sin(ang), d = dot(ax, v), cr = cross(ax, v); return add(c, [v[0] * cs + cr[0] * sn + ax[0] * d * (1 - cs), v[1] * cs + cr[1] * sn + ax[1] * d * (1 - cs), v[2] * cs + cr[2] * sn + ax[2] * d * (1 - cs)]); };
function gripXf(S) {
  const Jh = (n) => J(`${n}.${S}`), Jt = (n) => J(`${n}.${S}`, 'tail');
  const wrist = Jh('wrist'), ef = nrm(sub(Jh('finger3-1'), wrist));
  let nP = nrm(cross(sub(Jh('finger2-1'), wrist), sub(Jh('finger5-1'), wrist))), curl = [0, 0, 0];
  for (const f of [2, 3, 4, 5]) { const v = sub(Jt(`finger${f}-3`), Jh(`finger${f}-1`)); curl = add(curl, sub(v, mul(ef, dot(v, ef)))); }
  if (dot(nP, curl) < 0) nP = mul(nP, -1);
  const xf = {};
  const chain = (names, steps) => { let prev = (p) => p; names.forEach((nm, c) => { const o = Jh(nm), [ax, ang] = steps[c], par = prev, f = (p) => par(rotP(p, o, ax, ang)); xf[`${nm}.${S}`] = f; prev = f; }); };
  for (const f of [2, 3, 4, 5]) { const ax = nrm(cross(nrm(sub(Jh(`finger${f}-2`), Jh(`finger${f}-1`))), nP)); chain([`finger${f}-1`, `finger${f}-2`, `finger${f}-3`], [[ax, (66 + 3 * f) * D], [ax, 86 * D], [ax, 48 * D]]); }
  const t1 = Jh('finger1-1'), t2 = Jh('finger1-2'), t3 = Jh('finger1-3'), G = add(add(Jh('finger3-1'), mul(nP, 0.36)), mul(ef, 0.1));
  const sgn = dot(cross(ef, sub(t2, t1)), nP) > 0 ? 1 : -1, axf = nrm(cross(nrm(sub(t3, t2)), nrm(sub(G, t2))));
  chain(['finger1-1', 'finger1-2', 'finger1-3'], [[ef, sgn * 30 * D], [axf, 30 * D], [axf, 40 * D]]);
  return xf;
}
const morphs = {};
for (const [S, key] of [['R', 'gripR'], ['L', 'gripL']]) {
  const xf = gripXf(S), acc = new Map();
  for (const [bone, list] of Object.entries(sk.weights)) { if (!bone.endsWith('.' + S)) continue; const f = xf[bone]; if (!f) continue; for (const [vi, w] of list) { const jv = remap.get(vi); if (jv === undefined) continue; const p = P0(vi), q = f(p); const a = acc.get(jv) || [0, 0, 0]; a[0] += w * (q[0] - p[0]); a[1] += w * (q[1] - p[1]); a[2] += w * (q[2] - p[2]); acc.set(jv, a); } }
  const ids = [], dl = [];
  for (const [jv, a] of acc) { const d = mul(a, k); if (len(d) < 2e-4) continue; ids.push(jv); dl.push(d[0], d[1], d[2]); }
  morphs[key] = { idx: Uint32Array.from(ids), d: Float32Array.from(dl) };
  console.log(key, ids.length, 'verts');
}

// ---------------------------------------------------------------- 손 표면 점(물체와의 접촉용): 물체를 받치려고 조금 오므린 손(쥔 모양의 35%)의 정점을 10.5 mm 격자로 솎는다
const CUP = +(process.env.WL_CUP || 0.35), HAND = {};   // 화면에서도 물체를 든 손은 이만큼 오므린다
for (const [sd, hb, key] of [['r', bi.r_wrist_dev, 'gripR'], ['l', bi.l_wrist_dev, 'gripL']]) {
  const cell = 0.0105, best = new Map(), dl = new Map(); morphs[key].idx.forEach((jv, c) => dl.set(jv, [morphs[key].d[3 * c], morphs[key].d[3 * c + 1], morphs[key].d[3 * c + 2]]));
  for (let j = 0; j < nv; j++) {
    if (segGroup[dom[j]] !== hb || SW[4 * j] < 128) continue;
    const d0 = dl.get(j), pw = d0 ? add(VP(j), mul(d0, CUP)) : VP(j);
    const l = toLocal(hb, pw), ck = l.map((v) => Math.floor(v / cell)).join(','), cx = l.map((v) => (Math.floor(v / cell) + 0.5) * cell), d = len(sub(l, cx));
    const was = best.get(ck); if (!was || d < was.d) best.set(ck, { d, l });
  }
  HAND[sd] = [...best.values()].flatMap((e) => e.l.map((v) => +v.toFixed(4)));
  console.log('hand points', sd, HAND[sd].length / 3);
}

// ---------------------------------------------------------------- 얼굴 표시: 눈알 정점(나머지 얼굴 무늬는 셰이더가 눈 위치를 기준으로 계산한다)
const TINT = new Uint8Array(nv);
const cen = (grp) => { const ids = new Set(); for (const f of groups.get(grp)) for (const i of f) ids.add(i); const c = [0, 0, 0]; for (const i of ids) { const p = VP(remap.get(i)); c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; } return c.map((v) => v / ids.size); };
const eyeC = { l: cen('helper-l-eye'), r: cen('helper-r-eye') };
let eyeR = 0; for (const g of ['helper-l-eye', 'helper-r-eye']) for (const f of groups.get(g)) for (const i of f) { const j = remap.get(i); TINT[j] = 255; eyeR = Math.max(eyeR, len(sub(VP(j), g.includes('-l-') ? eyeC.l : eyeC.r))); }
console.log('eyes', eyeC.l.map((v) => v.toFixed(4)), 'r', eyeR.toFixed(4));

// ---------------------------------------------------------------- 저장 (머리말 JSON + 4바이트 정렬 조각들)
fs.mkdirSync(OUT, { recursive: true });
const idxArr = nv < 65536 ? Uint16Array.from(tris) : Uint32Array.from(tris);
const chunks = { pos, si: SI, sw: SW, mi: MI, mw: MW, tint: TINT, idx: idxArr, gripRi: morphs.gripR.idx, gripRd: morphs.gripR.d, gripLi: morphs.gripL.idx, gripLd: morphs.gripL.d };
const TYPE = (a) => a.constructor.name.replace('Array', '');
const table = {}, bufs = []; let off = 0;
for (const [name, a] of Object.entries(chunks)) { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), padN = (4 - (b.length % 4)) % 4; table[name] = [TYPE(a), off, a.length]; bufs.push(b, Buffer.alloc(padN)); off += b.length + padN; }
const head = { v: 2, nv, nt, qBind: Array.from(qBind).map((v) => +v.toFixed(6)), contact, face: { eyeL: eyeC.l.map((v) => +v.toFixed(5)), eyeR: eyeC.r.map((v) => +v.toFixed(5)), eyeRad: +eyeR.toFixed(5) }, chunks: table, source: 'MakeHuman base mesh (CC0)' };
const hj = Buffer.from(JSON.stringify(head)); const pad = (4 - (hj.length % 4)) % 4;
const parts = [Buffer.from('WLH2'), Buffer.from(Uint32Array.of(hj.length + pad).buffer), hj, Buffer.alloc(pad, 32), ...bufs];
fs.writeFileSync(OUT + '/human.bin', Buffer.concat(parts));
fs.writeFileSync(new URL('../app/js/human_surf.js', import.meta.url), '// 자동 생성(tools/build_human.mjs): 부착 부위의 피부 표면 위치·법선, 바닥에 닿을 수 있는 몸 표면 점 (몸체 좌표, 키 1.75 m 기준)\nexport const SURF = ' + JSON.stringify(surf) + ';\nexport const CONTACT = ' + JSON.stringify(contact) + ';\nexport const HAND = ' + JSON.stringify(HAND) + ';\nexport const HAND_CUP = ' + CUP + ';\n');
console.log('human.bin', (Buffer.concat(parts).length / 1024).toFixed(0), 'KB');
if (process.argv[4]) { // 확인용 그림 자료
  const jw = {}; for (const [n, i] of Object.entries(bi)) jw[n] = bodyO(i);
  fs.writeFileSync(process.argv[4], JSON.stringify({ V: Array.from(pos).map((v) => +v.toFixed(4)), jw, par: Array.from(mb.parent), names: mb.names, sites: Object.fromEntries(Object.entries(surf).map(([id, f]) => [id, toW(h.sites.get(id).body, f.slice(0, 3))])), heat: Array.from(MW).filter((_, i) => i % 4 === 0) }));
}
