// build_soft.mjs — 관(로프트) 모양 분절들을 하나의 매끄러운 피부 메시로 합친다(음함수 합집합 → 표면망 → 스키닝·근육 지도).
// 사용: node tools/build_soft.mjs <dog|frog> <출력 폴더>
import fs from 'node:fs';
import { buildDog, buildFrog } from '../app/js/animals.js';

const which = process.argv[2], OUT = process.argv[3];
const subj = which === 'dog' ? buildDog() : buildFrog(), mb = subj.mb, vis = subj.vis, sc = vis.s || 1;
const CFG = which === 'dog' ? { h: 0.0085, k: 0.018, kap: 0.011 } : { h: 0.0011, k: 0.0022, kap: 0.0018 };
mb.fk();
const R0 = Float64Array.from(mb.R), o0 = Float64Array.from(mb.o), qBind = Array.from(mb.q).map((v) => +v.toFixed(6));
const single = !!vis.frog;
const resolve = (seg, sd) => mb.index[seg in mb.index ? seg : sd + seg];
const cr = (p0, p1, p2, p3, t) => 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
const toLocal = (b, p) => { const d = [p[0] - o0[3 * b], p[1] - o0[3 * b + 1], p[2] - o0[3 * b + 2]], i = 9 * b; return [R0[i] * d[0] + R0[i + 3] * d[1] + R0[i + 6] * d[2], R0[i + 1] * d[0] + R0[i + 4] * d[1] + R0[i + 7] * d[2], R0[i + 2] * d[0] + R0[i + 5] * d[1] + R0[i + 8] * d[2]]; };
const toWorld = (b, l) => { const i = 9 * b; return [o0[3 * b] + R0[i] * l[0] + R0[i + 1] * l[1] + R0[i + 2] * l[2], o0[3 * b + 1] + R0[i + 3] * l[0] + R0[i + 4] * l[1] + R0[i + 5] * l[2], o0[3 * b + 2] + R0[i + 6] * l[0] + R0[i + 7] * l[1] + R0[i + 8] * l[2]]; };

// ---------------------------------------------------------------- 음함수 조각들: {body, f(local) → 표면까지의 대략적 거리[m], c(중심), rad(경계 반지름)}
const prims = [];
function loft(spec, body, mirror) {
  const S = spec.sec.map((s) => [s[0] * (spec.to ? 1 : sc), s[1] * sc, s[2] * sc, (s[3] || 0) * sc, (s[4] || 0) * sc]);
  let ex, ey, ez, L = 1;
  if (spec.to) { const d = spec.to.map((v) => v * sc); if (mirror) d[0] = -d[0]; L = Math.hypot(...d); ey = d.map((v) => v / L); const dx = ey[0]; ex = [1 - dx * ey[0], -dx * ey[1], -dx * ey[2]]; const n = Math.hypot(...ex); ex = ex.map((v) => v / n); ez = [ex[1] * ey[2] - ex[2] * ey[1], ex[2] * ey[0] - ex[0] * ey[2], ex[0] * ey[1] - ex[1] * ey[0]]; for (const s of S) s[0] *= L; }
  const m = mirror && !spec.to ? -1 : 1, inc = S[S.length - 1][0] >= S[0][0] ? 1 : -1;
  const at = (a) => { // 축 좌표 a 에서의 단면 [r1, r2, o1, o2]
    let i = 0; while (i < S.length - 2 && (a - S[i + 1][0]) * inc > 0) i++;
    const A = S[Math.max(0, i - 1)], B = S[i], C = S[i + 1], Dd = S[Math.min(S.length - 1, i + 2)], t = Math.max(0, Math.min(1, (a - B[0]) / ((C[0] - B[0]) || 1e-9)));
    return [Math.max(1e-4, cr(A[1], B[1], C[1], Dd[1], t)), Math.max(1e-4, cr(A[2], B[2], C[2], Dd[2], t)), cr(A[3], B[3], C[3], Dd[3], t), cr(A[4], B[4], C[4], Dd[4], t)];
  };
  const a0 = Math.min(S[0][0], S[S.length - 1][0]), a1 = Math.max(S[0][0], S[S.length - 1][0]);
  const f = (p) => {
    let a, u, w;
    if (spec.to) { a = p[0] * ey[0] + p[1] * ey[1] + p[2] * ey[2]; u = p[0] * ex[0] + p[1] * ex[1] + p[2] * ex[2]; w = p[0] * ez[0] + p[1] * ez[1] + p[2] * ez[2]; }
    else if (spec.axis === 'z') { a = p[2]; u = m * p[0]; w = p[1]; } else { a = p[1]; u = m * p[0]; w = p[2]; }
    const ac = Math.max(a0, Math.min(a1, a)), [r1, r2, o1, o2] = at(ac), rm = Math.min(r1, r2);
    const lat = Math.hypot((u - o1) / r1, (w - o2) / r2), ax = (a - ac) / (0.7 * rm);
    return (Math.hypot(lat, ax) - 1) * rm;
  };
  // 경계 구
  const mid = (a0 + a1) / 2; let rad = 0; for (const s of S) rad = Math.max(rad, Math.abs(s[0] - mid) + Math.max(s[1], s[2]) + Math.hypot(s[3], s[4]));
  const cl = spec.to ? ey.map((v) => v * mid) : spec.axis === 'z' ? [0, 0, mid] : [0, mid, 0];
  prims.push({ body, f, c: toWorld(body, cl), rad });
}
function ellipsoid(body, c, r, rot) { // 몸체 좌표의 타원체. rot: [rx, ry, rz] (오일러 XYZ, 선택)
  const cs = rot ? rot.map(Math.cos) : null, sn = rot ? rot.map(Math.sin) : null;
  const inv = (v) => { if (!rot) return v; let [x, y, z] = v; let t = x * cs[2] + y * sn[2]; y = -x * sn[2] + y * cs[2]; x = t; t = x * cs[1] - z * sn[1]; z = x * sn[1] + z * cs[1]; x = t; t = y * cs[0] + z * sn[0]; z = -y * sn[0] + z * cs[0]; y = t; return [x, y, z]; };
  const rm = Math.min(...r);
  prims.push({ body, f: (p) => { const d = inv([p[0] - c[0], p[1] - c[1], p[2] - c[2]]); return (Math.hypot(d[0] / r[0], d[1] / r[1], d[2] / r[2]) - 1) * rm; }, c: toWorld(body, c), rad: Math.max(...r) });
}
for (const e of vis.skin) loft(e, resolve(e.seg, ''), false);
for (const sd of single ? [''] : ['r', 'l']) for (const e of vis.side || []) loft(e, resolve(e.seg, sd), sd === 'l');
if (vis.quadruped) { // 살집과 발·귀
  const head = mb.index.neck_flex, S = sc;
  for (const x of [-1, 1]) ellipsoid(head, [x * 0.047 * S, 0.19 * S, 0.21 * S], [0.011 * S, 0.04 * S, 0.026 * S], [-0.45, 0, x * -0.5]);
  for (const b of subj.spec.feet) ellipsoid(b.body, [b.center[0], b.center[1] + 0.013 * S, b.center[2] + 0.012 * S], [0.026 * S, 0.016 * S, 0.034 * S]);
  for (const sd of ['r', 'l']) { const x = sd === 'l' ? 1 : -1;
    ellipsoid(mb.index[sd + 'h_hip'], [x * 0.012 * S, -0.075 * S, 0.012 * S], [0.036 * S, 0.1 * S, 0.062 * S], [-0.4, 0, 0]);     // 넓적다리 근육
    ellipsoid(mb.index[sd + 'h_stifle'], [0, -0.05 * S, -0.04 * S], [0.02 * S, 0.06 * S, 0.028 * S], [0.5, 0, 0]);                 // 장딴지
    ellipsoid(mb.index[sd + 'f_shoulder'], [x * 0.01 * S, -0.06 * S, -0.03 * S], [0.032 * S, 0.085 * S, 0.05 * S], [0.55, 0, 0]);  // 어깨·위팔
    ellipsoid(mb.index[sd + 'f_elbow'], [0, -0.05 * S, -0.012 * S], [0.019 * S, 0.06 * S, 0.024 * S]);                            // 앞팔
  }
}
const smin = (a, b, k) => { const hh = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - hh * hh * k * 0.25; };
const field = (p, each) => { let v = 1e9; for (const s of prims) { const dc = Math.hypot(p[0] - s.c[0], p[1] - s.c[1], p[2] - s.c[2]) - s.rad; if (dc > CFG.k * 2 && dc > v) continue; const d = s.f(toLocal(s.body, p)); if (each) each(s, d); v = smin(v, d, CFG.k); } return v; };

// ---------------------------------------------------------------- 격자 표본 → 표면망(surface nets)
const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
for (const s of prims) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], s.c[a] - s.rad - 0.01); hi[a] = Math.max(hi[a], s.c[a] + s.rad + 0.01); }
const h = CFG.h, N = [0, 1, 2].map((a) => Math.ceil((hi[a] - lo[a]) / h) + 1), [nx, ny, nz] = N;
console.log(which, 'prims', prims.length, 'grid', N.join('x'));
const G = new Float32Array(nx * ny * nz), gi = (x, y, z) => x + nx * (y + ny * z);
for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) G[gi(x, y, z)] = field([lo[0] + x * h, lo[1] + y * h, lo[2] + z * h]);
const cellV = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1), ci = (x, y, z) => x + (nx - 1) * (y + (ny - 1) * z), pos = [];
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
  const v = []; let mask = 0; for (let c = 0; c < 8; c++) { const d = G[gi(x + (c & 1), y + ((c >> 1) & 1), z + (c >> 2))]; v.push(d); if (d < 0) mask |= 1 << c; }
  if (mask === 0 || mask === 255) continue;
  let sx = 0, sy = 0, sz = 0, n = 0;
  for (const [a, b] of EDGES) { if ((v[a] < 0) === (v[b] < 0)) continue; const t = v[a] / (v[a] - v[b]); sx += (a & 1) + t * ((b & 1) - (a & 1)); sy += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1)); sz += (a >> 2) + t * ((b >> 2) - (a >> 2)); n++; }
  cellV[ci(x, y, z)] = pos.length / 3; pos.push(lo[0] + (x + sx / n) * h, lo[1] + (y + sy / n) * h, lo[2] + (z + sz / n) * h);
}
const tris = [];
const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) tris.push(a, c, b, a, d, c); else tris.push(a, b, c, a, c, d); };
for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
  const d0 = G[gi(x, y, z)];
  if (x < nx - 1 && (d0 < 0) !== (G[gi(x + 1, y, z)] < 0)) quad(cellV[ci(x, y - 1, z - 1)], cellV[ci(x, y, z - 1)], cellV[ci(x, y, z)], cellV[ci(x, y - 1, z)], d0 >= 0);
  if (y < ny - 1 && (d0 < 0) !== (G[gi(x, y + 1, z)] < 0)) quad(cellV[ci(x - 1, y, z - 1)], cellV[ci(x, y, z - 1)], cellV[ci(x, y, z)], cellV[ci(x - 1, y, z)], d0 < 0);
  if (z < nz - 1 && (d0 < 0) !== (G[gi(x, y, z + 1)] < 0)) quad(cellV[ci(x - 1, y - 1, z)], cellV[ci(x, y - 1, z)], cellV[ci(x, y, z)], cellV[ci(x - 1, y, z)], d0 >= 0);
}
const nv = pos.length / 3, nt = tris.length / 3; const P = Float32Array.from(pos);
// 표면 다듬기(라플라스 2회) 후 음함수 표면으로 되돌려 붙인다
const nb = Array.from({ length: nv }, () => new Set()); for (let t = 0; t < nt; t++) { const [a, b, c] = [tris[3 * t], tris[3 * t + 1], tris[3 * t + 2]]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
for (let it = 0; it < 3; it++) {
  const Q = Float32Array.from(P);
  for (let v = 0; v < nv; v++) { if (!nb[v].size) continue; let x = 0, y = 0, z = 0; for (const u of nb[v]) { x += P[3 * u]; y += P[3 * u + 1]; z += P[3 * u + 2]; } const k = 0.55 / nb[v].size; Q[3 * v] += (x - nb[v].size * P[3 * v]) * k; Q[3 * v + 1] += (y - nb[v].size * P[3 * v + 1]) * k; Q[3 * v + 2] += (z - nb[v].size * P[3 * v + 2]) * k; }
  for (let v = 0; v < nv; v++) { const p = [Q[3 * v], Q[3 * v + 1], Q[3 * v + 2]], e = h * 0.25, d = field(p), g = [field([p[0] + e, p[1], p[2]]) - d, field([p[0], p[1] + e, p[2]]) - d, field([p[0], p[1], p[2] + e]) - d], gl = Math.hypot(...g) || 1; const st = -d * e / gl; P[3 * v] = p[0] + g[0] / gl * st; P[3 * v + 1] = p[1] + g[1] / gl * st; P[3 * v + 2] = p[2] + g[2] / gl * st; }
}
// 법선이 바깥을 보는지 확인(안쪽이면 면을 뒤집는다)
{ let s = 0; for (let t = 0; t < Math.min(nt, 4000); t++) { const a = tris[3 * t], b = tris[3 * t + 1], c = tris[3 * t + 2], A = [P[3 * a], P[3 * a + 1], P[3 * a + 2]], e1 = [P[3 * b] - A[0], P[3 * b + 1] - A[1], P[3 * b + 2] - A[2]], e2 = [P[3 * c] - A[0], P[3 * c + 1] - A[1], P[3 * c + 2] - A[2]], n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], nl = Math.hypot(...n) || 1, q = [A[0] + n[0] / nl * h, A[1] + n[1] / nl * h, A[2] + n[2] / nl * h]; s += field(q) > field(A) ? 1 : -1; }
  if (s < 0) for (let t = 0; t < nt; t++) { const x = tris[3 * t + 1]; tris[3 * t + 1] = tris[3 * t + 2]; tris[3 * t + 2] = x; } console.log('verts', nv, 'tris', nt, 'flipped', s < 0); }

// ---------------------------------------------------------------- 스키닝 가중: 가까운 분절일수록 크게
const SI = new Uint8Array(nv * 4), SW = new Uint8Array(nv * 4), dom = new Int16Array(nv);
for (let v = 0; v < nv; v++) {
  const acc = new Map(); field([P[3 * v], P[3 * v + 1], P[3 * v + 2]], (s, d) => { const w = Math.exp(-Math.max(0, d) / CFG.kap); if (w > 1e-3) acc.set(s.body, Math.max(acc.get(s.body) || 0, w)); });
  const top = [...acc].map(([b, w]) => [b, w * w]).sort((a, b) => b[1] - a[1]).slice(0, 4), ts = top.reduce((s, e) => s + e[1], 0);
  const qv = top.map(([, w]) => Math.round(w / ts * 255)); qv[0] += 255 - qv.reduce((s, x) => s + x, 0);
  top.forEach(([b], c) => { SI[4 * v + c] = b; SW[4 * v + c] = qv[c]; }); dom[v] = top[0][0];
}
// ---------------------------------------------------------------- 근육 지도
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(a[0], a[1], a[2]), lerp = (a, b, t) => add(a, mul(sub(b, a), t));
const items = [];
for (const sd of single ? [''] : ['r', 'l']) for (const m of vis.mus) {
  const mir = sd === 'l' ? -1 : 1, name = single ? m[0] : sd.toUpperCase() + '_' + m[0], mi = subj.mus.index[name]; if (mi === undefined) continue;
  const W = (e) => toWorld(resolve(e[0], sd), [e[1][0] * mir * sc, e[1][1] * sc, e[1][2] * sc]);
  const o = m[4] || {}, pts = o.via ? [W(m[1]), W(o.via), W(m[2])] : [W(m[1]), W(m[2])], total = pts.slice(1).reduce((s, p, i) => s + len(sub(p, pts[i])), 0), [t0, t1] = o.belly || [0.12, 0.85];
  const at = (u) => { let d = u * total; for (let i = 1; i < pts.length; i++) { const L = len(sub(pts[i], pts[i - 1])); if (d <= L || i === pts.length - 1) return lerp(pts[i - 1], pts[i], Math.min(1, d / L)); d -= L; } return pts[pts.length - 1]; };
  const poly = []; for (let c = 0; c <= 6; c++) poly.push(at(t0 + (t1 - t0) * c / 6));
  items.push({ mi, r: m[3] * sc, poly });
}
const distPoly = (p, poly) => { let best = 1e9; for (let i = 1; i < poly.length; i++) { const a = poly[i - 1], ab = sub(poly[i], a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1e-12))), d = len(sub(p, add(a, mul(ab, t)))); if (d < best) best = d; } return best; };
const MI = new Uint8Array(nv * 4), MW = new Uint8Array(nv * 4); let covered = 0; const unit = which === 'dog' ? 1 : 0.14;
for (let v = 0; v < nv; v++) {
  const p = [P[3 * v], P[3 * v + 1], P[3 * v + 2]], cand = new Map();
  for (const it of items) { const d = distPoly(p, it.poly), cut = it.r + 0.03 * unit; if (d > cut) continue; const sg = 1.25 * it.r + 0.01 * unit, w = Math.exp(-(d / sg) * (d / sg)) * Math.min(1, (cut - d) / (0.01 * unit)); if (w > (cand.get(it.mi) || 0)) cand.set(it.mi, w); }
  const top = [...cand].sort((a, b) => b[1] - a[1]).slice(0, 4); if (!top.length) continue;
  const sum = top.reduce((s, e) => s + e[1], 0), cov = Math.min(1, top[0][1] * 1.25); top.forEach(([mi, w], c) => { MI[4 * v + c] = mi; MW[4 * v + c] = Math.round(255 * cov * w / sum); }); covered++;
}
// ---------------------------------------------------------------- 접지점
const dirs = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) if (a || b || c) { const l = Math.hypot(a, b, c); dirs.push([a / l, b / l, c / l]); }
const contact = [], by = new Map(); for (let v = 0; v < nv; v++) { if (SW[4 * v] < 140) continue; if (!by.has(dom[v])) by.set(dom[v], []); by.get(dom[v]).push(v); }
for (const [b, list] of by) { const seen = new Set(); for (const d of dirs) { let best = -1, bv = -1e9; for (const v of list) { const l = toLocal(b, [P[3 * v], P[3 * v + 1], P[3 * v + 2]]), q = dot(l, d); if (q > bv) { bv = q; best = v; } } if (!seen.has(best)) { seen.add(best); const l = toLocal(b, [P[3 * best], P[3 * best + 1], P[3 * best + 2]]); contact.push([b, +l[0].toFixed(4), +l[1].toFixed(4), +l[2].toFixed(4)]); } } }
console.log('muscle-mapped', covered, 'contact', contact.length);
// ---------------------------------------------------------------- 저장
fs.mkdirSync(OUT, { recursive: true });
const idxArr = nv < 65536 ? Uint16Array.from(tris) : Uint32Array.from(tris), chunks = { pos: P, si: SI, sw: SW, mi: MI, mw: MW, idx: idxArr };
const table = {}, bufs = []; let off = 0;
for (const [name, a] of Object.entries(chunks)) { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), padN = (4 - (b.length % 4)) % 4; table[name] = [a.constructor.name.replace('Array', ''), off, a.length]; bufs.push(b, Buffer.alloc(padN)); off += b.length + padN; }
const head = { v: 2, nv, nt, qBind, contact, chunks: table, source: 'procedural' }, hj = Buffer.from(JSON.stringify(head)), pad = (4 - (hj.length % 4)) % 4;
const outBuf = Buffer.concat([Buffer.from('WLH2'), Buffer.from(Uint32Array.of(hj.length + pad).buffer), hj, Buffer.alloc(pad, 32), ...bufs]);
fs.writeFileSync(`${OUT}/${which}.bin`, outBuf); console.log(`${which}.bin`, (outBuf.length / 1024).toFixed(0), 'KB');
