// animals.js — 개(네발 근골격 모델)와 개구리 다리 신경-근 표본
import { MskSubject, D2R, clamp, smooth } from './bio.js';
import { hermite } from './human.js';

const cyc = (t, T) => 0.5 - 0.5 * Math.cos(2 * Math.PI * t / Math.max(T, 0.2));
function fourierPts(pts, K = 5) {
  const N = 96, y = new Float64Array(N), P = pts.length;
  for (let i = 0; i < N; i++) {
    const x = i / N; let k = 0; while (k < P - 1 && pts[k + 1][0] <= x) k++;
    const a = pts[k], b = pts[(k + 1) % P], xb = k + 1 < P ? b[0] : b[0] + 1, t = (x - a[0]) / (xb - a[0]), sm = t * t * (3 - 2 * t);
    y[i] = a[1] + (b[1] - a[1]) * sm;
  }
  const A = new Float64Array(K + 1), B = new Float64Array(K + 1);
  for (let k = 0; k <= K; k++) { let sa = 0, sb = 0; for (let i = 0; i < N; i++) { const th = 2 * Math.PI * k * i / N; sa += y[i] * Math.cos(th); sb += y[i] * Math.sin(th); } const sg = k ? Math.sin(Math.PI * k / (K + 1)) / (Math.PI * k / (K + 1)) : 1; A[k] = sa * (k ? 2 : 1) / N * sg; B[k] = sb * 2 / N * sg; }
  return (ph) => { let s = A[0]; const w = 2 * Math.PI * ph; for (let k = 1; k <= K; k++) s += A[k] * Math.cos(k * w) + B[k] * Math.sin(k * w); return s; };
}

// ===================================================================== 개
const DOG_GAIT = {
  hip: [[0, 18], [0.15, 10], [0.3, 0], [0.45, -9], [0.6, -16], [0.7, -8], [0.82, 10], [0.92, 19]],
  stifle: [[0, 0], [0.1, 6], [0.25, 4], [0.45, 2], [0.6, 10], [0.72, 36], [0.8, 40], [0.9, 18], [0.97, 2]],
  hock: [[0, 2], [0.1, 8], [0.3, 4], [0.5, -4], [0.6, -10], [0.7, 18], [0.8, 30], [0.9, 12], [0.97, 3]],
  shoulder: [[0, 16], [0.3, 0], [0.6, -15], [0.75, 0], [0.9, 16]],
  elbow: [[0, 0], [0.1, 6], [0.3, 2], [0.55, 4], [0.65, 25], [0.78, 45], [0.9, 15], [0.97, 2]],
  carpus: [[0, 0], [0.1, -8], [0.3, -10], [0.55, -6], [0.65, 40], [0.78, 70], [0.9, 20], [0.97, 2]],
};
const DOG_V = [[0, 0], [0.15, 0.75], [0.3, 1], [0.5, 0.92], [0.7, 1], [0.88, 0.6], [1, 0]];
const DOG_AP = { f: [[0, 0], [0.25, -0.09], [0.55, 0], [0.8, 0.05], [1, 0]], h: [[0, 0], [0.2, -0.04], [0.45, 0], [0.75, 0.07], [1, 0]] };

export function buildDog(opt = {}) {
  const M = opt.mass ?? 25, s = Math.cbrt(M / 25), L = (v) => v.map((x) => x * s), ms = M / 25;
  const B = [];
  const add = (name, parent, type, axis, offset, mass = 0, com = [0, 0, 0], I = [0, 0, 0]) => B.push({ name, parent, type, axis, offset, mass: mass * ms, com: L(com), inertia: I.map((v) => v * ms * s * s) });
  add('root_tx', null, 'P', [1, 0, 0], [0, 0, 0]); add('root_ty', 'root_tx', 'P', [0, 1, 0], [0, 0, 0]); add('root_tz', 'root_ty', 'P', [0, 0, 1], [0, 0, 0]);
  add('root_ry', 'root_tz', 'R', [0, 1, 0], [0, 0, 0]); add('root_rx', 'root_ry', 'R', [1, 0, 0], [0, 0, 0]);
  add('root_rz', 'root_rx', 'R', [0, 0, 1], [0, 0, 0], 3.2, [0, 0.02, -0.02], [0.012, 0.014, 0.01]);
  add('lum_flex', 'root_rz', 'R', [1, 0, 0], L([0, 0.03, 0.1]), 11.5, [0, -0.02, 0.165], [0.2, 0.19, 0.06]);
  add('neck_flex', 'lum_flex', 'R', [1, 0, 0], L([0, 0.06, 0.42]), 3.0, [0, 0.1, 0.15], [0.03, 0.02, 0.03]);
  const rod = (m, v, r) => { const len = Math.hypot(...v); return [m * len * len / 12, 0.5 * m * r * r, m * len * len / 12]; };
  const seg = (name, parent, axis, at, to, m, r) => add(name, parent, 'R', axis, L(at), m, to.map((x) => x * 0.45), rod(m, to, r));
  const HL = { thigh: [0, -0.18, 0.086], crus: [0, -0.183, -0.105], pes: [0, -0.162, 0.028] }, FL = { brach: [0, -0.14, -0.097], ante: [0, -0.21, 0], manus: [0, -0.115, 0.02] };
  for (const sd of ['r', 'l']) {
    const x = sd === 'r' ? -1 : 1;
    seg(sd + 'h_hip', 'root_rz', [-1, 0, 0], [x * 0.06, 0, 0], HL.thigh, 1.3, 0.045);
    seg(sd + 'h_stifle', sd + 'h_hip', [1, 0, 0], HL.thigh, HL.crus, 0.45, 0.025);
    seg(sd + 'h_hock', sd + 'h_stifle', [-1, 0, 0], HL.crus, HL.pes, 0.2, 0.015);
    seg(sd + 'f_shoulder', 'lum_flex', [-1, 0, 0], [x * 0.075, -0.09, 0.36], FL.brach, 0.9, 0.035);
    seg(sd + 'f_elbow', sd + 'f_shoulder', [-1, 0, 0], FL.brach, FL.ante, 0.45, 0.022);
    seg(sd + 'f_carpus', sd + 'f_elbow', [1, 0, 0], FL.ante, FL.manus, 0.15, 0.015);
  }
  const dofs = { lum_flex: { lo: -25, hi: 25, k: 8, d: 2, scale: 60 }, neck_flex: { lo: -60, hi: 60 } };
  for (const sd of ['r', 'l']) Object.assign(dofs, {
    [sd + 'h_hip']: { lo: -45, hi: 60, k: 0.6, d: 0.5, scale: 65 }, [sd + 'h_stifle']: { lo: -15, hi: 100, k: 0.4, d: 0.3, scale: 45 }, [sd + 'h_hock']: { lo: -25, hi: 110, k: 0.3, d: 0.15, scale: 33 },
    [sd + 'f_shoulder']: { lo: -45, hi: 50, k: 0.6, d: 0.5, scale: 37 }, [sd + 'f_elbow']: { lo: -15, hi: 110, k: 0.4, d: 0.3, scale: 48 }, [sd + 'f_carpus']: { lo: -6, hi: 150, k: 0.2, d: 0.08, scale: 7, klim: 5, slack: 16 },
  });
  // 근육: [이름, 표시명, Fmax, l0, 모멘트암[[자유도 접미, r, 기준각]]]
  const HM = [['GLUT', '둔근', 900, 0.07, [['h_hip', -0.035, 20]]], ['HAMS', '햄스트링', 900, 0.11, [['h_hip', -0.04, 20], ['h_stifle', 0.02, 20]]], ['ILIO', '장요근', 800, 0.06, [['h_hip', 0.03, 0]]],
    ['QUAD', '대퇴사두근', 1800, 0.05, [['h_stifle', -0.025, 30], ['h_hip', 0.008, 0]]], ['GAS', '비복근', 1100, 0.03, [['h_hock', -0.03, 10], ['h_stifle', 0.012, 10]]], ['TIBCR', '앞정강근', 300, 0.05, [['h_hock', 0.025, 0]]]];
  const FM = [['SUPRA', '극상근', 1500, 0.06, [['f_shoulder', 0.025, 0]]], ['LATD', '광배근', 800, 0.12, [['f_shoulder', -0.025, 0]]], ['TRI', '삼두근', 1600, 0.06, [['f_elbow', -0.03, 20]]], ['BIC', '이두근', 500, 0.08, [['f_elbow', 0.025, 30], ['f_shoulder', 0.008, 0]]],
    ['CARPF', '앞발목 굽힘근', 600, 0.04, [['f_carpus', 0.012, 20]]], ['CARPE', '앞발목 폄근', 300, 0.05, [['f_carpus', -0.012, 0]]]];
  const fs = Math.pow(ms, 2 / 3), muscles = [];
  for (const sd of ['r', 'l']) for (const m of [...HM, ...FM]) muscles.push({ name: sd.toUpperCase() + '_' + m[0], base: m[0], side: sd, label: (sd === 'r' ? '오른 ' : '왼 ') + m[1], fmax: m[2] * fs, l0: m[3] * s, kappa: 0.65, ft: 0.55, arms: m[4].map((a) => [sd + a[0], a[1] * s, 0, 0, a[2]]), fat: [0.012, 0.0012] });
  muscles.push({ name: 'EPAX', base: 'EPAX', side: '', label: '등 폄근', fmax: 1500 * fs, l0: 0.1 * s, arms: [['lum_flex', -0.04 * s, 0, 0, 0]], fat: [0.0075, 0.00075] });
  muscles.push({ name: 'ABDO', base: 'ABDO', side: '', label: '복근', fmax: 900 * fs, l0: 0.2 * s, arms: [['lum_flex', 0.06 * s, 0, 0, 0]], fat: [0.0075, 0.00075] });
  const bi = {}; B.forEach((b, i) => (bi[b.name] = i)); const mi = {}; muscles.forEach((m, i) => (mi[m.name] = i));
  const sites = [];
  const S = (id, label, body, pos, nrm, kind, ex = {}, elec = 'torso') => { const o = { id, label, body: bi[body], pos: L(pos), nrm, kind, side: ex.side || '', elec }; Object.assign(o, ex); sites.push(o); };
  for (const sd of ['r', 'l']) {
    const x = sd === 'r' ? -1 : 1, U = sd.toUpperCase(), nm = sd === 'r' ? '오른 ' : '왼 ', e = (k) => sd + k;
    const mus = (o) => Object.entries(o).map(([k, w]) => ({ i: mi[U + '_' + k], w }));
    S(U + 'H_quad', nm + '뒷다리 대퇴사두근', sd + 'h_hip', [x * 0.02, -0.09, 0.085], [0, 0, 1], 'muscle', { muscles: mus({ QUAD: 1 }), side: sd, rheo: 0.006 }, e('h_thigh'));
    S(U + 'H_ham', nm + '뒷다리 햄스트링', sd + 'h_hip', [x * 0.02, -0.09, -0.03], [0, 0, -1], 'muscle', { muscles: mus({ HAMS: 1, GLUT: 0.2 }), side: sd, rheo: 0.006 }, e('h_thigh'));
    S(U + 'H_gas', nm + '뒷다리 비복근', sd + 'h_stifle', [0, -0.06, -0.06], [0, 0, -1], 'muscle', { muscles: mus({ GAS: 1 }), side: sd, rheo: 0.005 }, e('h_crus'));
    S(U + 'H_tib', nm + '뒷다리 앞정강근', sd + 'h_stifle', [x * 0.012, -0.08, -0.02], [0.3 * x, 0, 1], 'muscle', { muscles: mus({ TIBCR: 1 }), side: sd, rheo: 0.004 }, e('h_crus'));
    S(U + 'H_thigh', nm + '허벅지 바깥', sd + 'h_hip', [x * 0.045, -0.09, 0.04], [x, 0, 0], 'mount', { side: sd }, e('h_thigh'));
    S(U + 'H_crus', nm + '정강이 바깥', sd + 'h_stifle', [x * 0.026, -0.1, -0.055], [x, 0, 0], 'mount', { side: sd }, e('h_crus'));
    S(U + 'H_paw', nm + '뒷발바닥', sd + 'h_hock', [0, -0.176, 0.03], [0, -1, 0], 'sole', { sole: 0.5, side: sd }, e('h_pes'));
    S(U + 'j_hip', nm + '엉덩관절', sd + 'h_hip', [x * 0.05, 0, 0], [x, 0, 0], 'joint', { dofs: [{ i: bi[sd + 'h_hip'], g: 1 }], side: sd }, e('h_thigh'));
    S(U + 'j_stifle', nm + '무릎(슬)관절', sd + 'h_stifle', [x * 0.035, 0, 0], [x, 0, 0], 'joint', { dofs: [{ i: bi[sd + 'h_stifle'], g: 1 }], side: sd }, e('h_crus'));
    S(U + 'j_hock', nm + '발목(비절)', sd + 'h_hock', [x * 0.022, 0, 0], [x, 0, 0], 'joint', { dofs: [{ i: bi[sd + 'h_hock'], g: 1 }], side: sd }, e('h_pes'));
    S(U + 'F_tri', nm + '앞다리 삼두근', sd + 'f_shoulder', [x * 0.02, -0.06, -0.075], [0, 0, -1], 'muscle', { muscles: mus({ TRI: 1 }), side: sd, rheo: 0.006 }, e('f_arm'));
    S(U + 'F_arm', nm + '앞다리 위팔 바깥', sd + 'f_shoulder', [x * 0.04, -0.07, -0.045], [x, 0, 0], 'mount', { side: sd }, e('f_arm'));
    S(U + 'F_paw', nm + '앞발바닥', sd + 'f_carpus', [0, -0.129, 0.022], [0, -1, 0], 'sole', { sole: 0.5, side: sd }, e('f_fore'));
    S(U + 'j_shoulder', nm + '어깨관절', sd + 'f_shoulder', [x * 0.04, 0, 0], [x, 0, 0], 'joint', { dofs: [{ i: bi[sd + 'f_shoulder'], g: 1 }], side: sd }, e('f_arm'));
    S(U + 'j_elbow', nm + '앞다리 팔꿈치', sd + 'f_elbow', [x * 0.03, 0, 0], [x, 0, 0], 'joint', { dofs: [{ i: bi[sd + 'f_elbow'], g: 1 }], side: sd }, e('f_fore'));
    S(U + 'j_carpus', nm + '앞발목', sd + 'f_carpus', [x * 0.02, 0, 0], [x, 0, 0], 'joint', { dofs: [{ i: bi[sd + 'f_carpus'], g: 1 }], side: sd }, e('f_fore'));
  }
  S('back', '등', 'lum_flex', [0, 0.1, 0.2], [0, 1, 0], 'mount'); S('chest', '가슴 하네스', 'lum_flex', [0, -0.16, 0.32], [0, -1, 0], 'mount', { chest: true });
  S('croup', '엉덩이 위', 'root_rz', [0, 0.1, -0.02], [0, 1, 0], 'mount'); S('collar', '목줄', 'neck_flex', [0, 0.02, 0.06], [0, -1, 0.3], 'mount'); S('ear', '귀', 'neck_flex', [-0.05, 0.22, 0.21], [-1, 0.3, 0], 'pulse');
  const elec = { nodes: ['torso'], links: [] };
  for (const sd of ['r', 'l']) elec.links.push(['torso', sd + 'h_thigh', 60], [sd + 'h_thigh', sd + 'h_crus', 120], [sd + 'h_crus', sd + 'h_pes', 200], ['torso', sd + 'f_arm', 70], [sd + 'f_arm', sd + 'f_fore', 180]);
  const foot = (name, body, tip) => ({ name, body: bi[body], heel: L([tip[0], tip[1] - 0.015, tip[2] - 0.03]), toe: L([tip[0], tip[1] - 0.015, tip[2] + 0.04]), center: L([tip[0], tip[1] - 0.015, tip[2]]) });
  const feet = [foot('rh', 'rh_hock', HL.pes), foot('lh', 'lh_hock', HL.pes), foot('rf', 'rf_carpus', FL.manus), foot('lf', 'lf_carpus', FL.manus)];
  const spec = { id: 'dog', label: '개', bodies: B, dofs, muscles, sites, elec, mass: M, basal: 1.6, hrRest: 85, feet, root: { rotBody: bi.root_ry }, basePose: { root_ty: 0.54 * s / D2R, root_tz: -0.3 * s / D2R, neck_flex: -12, rf_carpus: -10, lf_carpus: -10 }, geom: { s, M }, scenarios: dogScenarios(), vis: dogVis(s) };
  spec.ground = { pos: [-0.8, 0, 0], half: 0.26 };       // 평지(조립대): 개의 오른쪽 바닥
  const d = new MskSubject(spec);
  d.mus.fatigueRate = 0;
  return d;
}
function dogScenarios() {
  const LEGS = [['rh', 0, 'h'], ['rf', 0.25, 'f'], ['lh', 0.5, 'h'], ['lf', 0.75, 'f']];
  return [
    { id: 'stand', label: '서 있기', icon: 'stand', params: [], init(h) { h.grfMode = 'stance'; }, target(h, t, out) { out.set(h.basePose); out[h.bi.neck_flex] += 0.05 * Math.sin(0.9 * t); } },
    {
      id: 'walk', label: '걷기', icon: 'walk', props: ['treadmill'], params: [{ id: 'speed', label: '속도', unit: 'm/s', min: 0.5, max: 1.5, step: 0.05, def: 0.9 }],
      init(h) { h.grfMode = 'gait'; if (!this.f) { this.f = {}; for (const k in DOG_GAIT) this.f[k] = fourierPts(DOG_GAIT[k]); } this.q = new Float64Array(h.n); this.pt = [0, 0, 0]; },
      period(h) { return 0.78 / Math.sqrt(h.P.speed / 0.9); }, phase(h, t) { const T = this.period(h); return t / T - Math.floor(t / T); },
      target(h, t, out) {
        out.set(h.basePose); const ph = this.phase(h, t), f = this.f, a = Math.pow(h.P.speed / 0.9, 0.4);
        for (const [sd, off, k] of LEGS) {
          const p = ph + off;
          if (k === 'h') { out[h.bi[sd.slice(0, 1) + 'h_hip']] = f.hip(p) * a * D2R; out[h.bi[sd.slice(0, 1) + 'h_stifle']] = f.stifle(p) * D2R; out[h.bi[sd.slice(0, 1) + 'h_hock']] = f.hock(p) * D2R; }
          else { out[h.bi[sd.slice(0, 1) + 'f_shoulder']] = f.shoulder(p) * a * D2R; out[h.bi[sd.slice(0, 1) + 'f_elbow']] = f.elbow(p) * D2R; out[h.bi[sd.slice(0, 1) + 'f_carpus']] = f.carpus(p) * D2R; }
        }
        out[h.bi.neck_flex] += 0.04 * Math.sin(4 * Math.PI * ph); out[h.bi.lum_flex] = 0.03 * Math.sin(4 * Math.PI * ph);
        // 골반·가슴 높이: 뒷발/앞발의 가장 낮은 점이 지면에 닿도록 (매끄러운 최솟값)
        const sc = h.scratch, q = this.q, beta = 160; q.set(out); q[h.bi.root_ty] = 0; q[h.bi.root_rx] = 0; sc.q.set(q); sc.fk();
        const low = (i0) => { let acc = 0; for (let i = i0; i < i0 + 2; i++) for (const pt of [h.spec.feet[i].heel, h.spec.feet[i].toe]) { sc.toWorld(h.spec.feet[i].body, pt, this.pt); acc += Math.exp(-beta * (this.pt[1] + 1)); } return -Math.log(acc) / beta - 1; };
        const yh = -low(0), yf = -low(2), span = 0.46 * h.geom.s; // 뒷다리/앞다리 지지 높이 차 → 몸통 기울기
        out[h.bi.root_ty] = yh + 0.003; out[h.bi.root_rx] = Math.atan2(yh - yf, span) * 0.9;
      },
      grf(h, t) {
        const ph = this.phase(h, t), mb = h.mb, BW = (h.massCarried || mb.totalMass()) * mb.g, out = [];
        LEGS.forEach(([sd, off, k], i) => {
          let p = ph + off; p -= Math.floor(p); if (p >= 0.62) return; const u = p / 0.62, f = h.spec.feet[[0, 2, 1, 3][i]];
          const c = mb.toWorld(f.body, f.center, [0, 0, 0]);
          out.push({ foot: f.name, body: f.body, p: [c[0], Math.min(c[1], 0.01), c[2]], f: [0, hermite(DOG_V, u) * (k === 'f' ? 0.65 : 0.47) * BW, hermite(DOG_AP[k], u) * BW], heel: mb.toWorld(f.body, f.heel, [0, 0, 0]), toe: mb.toWorld(f.body, f.toe, [0, 0, 0]) });
        });
        return out;
      },
    },
    {
      id: 'sling', cyc: 1, label: '재활 슬링', icon: 'relax', props: ['sling'], params: [{ id: 'vol', label: '스스로 움직임', toggle: true, min: 0, max: 1, step: 1, def: 0 }, { id: 'tempo', label: '1회', unit: 's', min: 1, max: 6, step: 0.5, def: 2 }],
      init(h) { h.free(['rh_hip', 'rh_stifle', 'rh_hock'], h.P.vol ? 1 : 2); },
      target(h, t, out) { out.set(h.basePose); out[h.bi.root_ty] += 0.06 * h.geom.s; if (h.P.vol) { const u = cyc(t, h.P.tempo); out[h.bi.rh_stifle] = 45 * u * D2R; out[h.bi.rh_hip] = 20 * u * D2R; out[h.bi.rh_hock] = 30 * u * D2R; } },
    },
  ];
}
function dogVis(s) {
  const limb = (seg, to, r0, r1, r2) => ({ seg, to, sec: [[-0.06, r0 * 0.6, r0 * 0.6], [0.02, r0, r0 * 1.15], [0.5, r1, r1 * 1.1], [0.95, r2, r2], [1.03, r2 * 0.9, r2 * 0.9]] });
  const skin = [
    { seg: 'root_rz', axis: 'z', sec: [[-0.15, 0.025, 0.03, 0, 0.03], [-0.09, 0.07, 0.075, 0, 0.012], [0, 0.085, 0.09, 0, 0], [0.11, 0.086, 0.086, 0, 0.012]] },
    { seg: 'lum_flex', axis: 'z', sec: [[-0.02, 0.084, 0.085, 0, -0.018], [0.12, 0.09, 0.1, 0, -0.03], [0.26, 0.095, 0.125, 0, -0.05], [0.38, 0.086, 0.12, 0, -0.04], [0.46, 0.06, 0.08, 0, 0.0], [0.5, 0.03, 0.04, 0, 0.03]] },
    { seg: 'neck_flex', axis: 'z', sec: [[-0.04, 0.055, 0.07, 0, -0.01], [0.06, 0.052, 0.062, 0, 0.05], [0.14, 0.05, 0.055, 0, 0.115], [0.2, 0.056, 0.056, 0, 0.15], [0.26, 0.052, 0.05, 0, 0.156], [0.3, 0.036, 0.036, 0, 0.14], [0.38, 0.028, 0.027, 0, 0.126], [0.425, 0.018, 0.018, 0, 0.122]] },
    { seg: 'root_rz', axis: 'z', tail: true, sec: [[-0.14, 0.02, 0.02, 0, 0.05], [-0.22, 0.016, 0.016, 0, 0.03], [-0.32, 0.012, 0.012, 0, -0.03], [-0.4, 0.006, 0.006, 0, -0.1]] },
  ];
  const side = [limb('h_hip', [0, -0.18, 0.086], 0.055, 0.045, 0.03), limb('h_stifle', [0, -0.183, -0.105], 0.03, 0.024, 0.016), limb('h_hock', [0, -0.162, 0.028], 0.016, 0.014, 0.022),
    limb('f_shoulder', [0, -0.14, -0.097], 0.045, 0.038, 0.027), limb('f_elbow', [0, -0.21, 0], 0.027, 0.02, 0.016), limb('f_carpus', [0, -0.115, 0.02], 0.016, 0.014, 0.022)];
  const bones = [['h_hip', [0, 0, 0], [0, -0.18, 0.086], 0.009, 0.018], ['h_stifle', [0, 0, 0], [0, -0.183, -0.105], 0.007, 0.014], ['h_hock', [0, 0.03, -0.035], [0, -0.162, 0.028], 0.006, 0.01],
    ['f_shoulder', [0, 0, 0], [0, -0.14, -0.097], 0.009, 0.017], ['f_elbow', [0, 0.03, -0.03], [0, -0.21, 0], 0.007, 0.012], ['f_carpus', [0, 0, 0], [0, -0.115, 0.02], 0.006, 0.01]];
  const mus = [
    ['GLUT', ['root_rz', [-0.05, 0.06, -0.05]], ['h_hip', [-0.012, -0.03, -0.012]], 0.03, { flat: 0.6, belly: [0.05, 0.9] }],
    ['HAMS', ['root_rz', [-0.045, -0.02, -0.11]], ['h_stifle', [0, -0.045, -0.03]], 0.03, { belly: [0.05, 0.8] }],
    ['ILIO', ['root_rz', [-0.04, 0.03, 0.07]], ['h_hip', [0.01, -0.035, 0.018]], 0.016, { belly: [0.05, 0.85] }],
    ['QUAD', ['h_hip', [0, -0.015, 0.03]], ['h_stifle', [0, -0.03, 0.012]], 0.032, { via: ['h_hip', [0, -0.175, 0.105]], belly: [0.05, 0.85] }],
    ['GAS', ['h_hip', [0, -0.165, 0.06]], ['h_hock', [0, 0.03, -0.035]], 0.022, { belly: [0.03, 0.55] }],
    ['TIBCR', ['h_stifle', [0, -0.03, 0.0]], ['h_hock', [0, -0.04, 0.016]], 0.011, { belly: [0.03, 0.6] }],
    ['SUPRA', ['lum_flex', [-0.07, 0.04, 0.33]], ['f_shoulder', [0, 0.012, 0.02]], 0.026, { flat: 0.5, belly: [0.05, 0.9] }],
    ['LATD', ['lum_flex', [-0.06, 0.05, 0.14]], ['f_shoulder', [0.008, -0.04, -0.01]], 0.03, { flat: 0.4, belly: [0.02, 0.9] }],
    ['TRI', ['f_shoulder', [0, -0.01, -0.035]], ['f_elbow', [0, 0.03, -0.03]], 0.032, { belly: [0.05, 0.85] }],
    ['BIC', ['f_shoulder', [0, 0.005, 0.028]], ['f_elbow', [0, -0.03, 0.012]], 0.014, { belly: [0.08, 0.8] }],
    ['CARPF', ['f_elbow', [0, -0.01, -0.018]], ['f_carpus', [0, -0.02, -0.012]], 0.011, { belly: [0.05, 0.55] }],
    ['CARPE', ['f_elbow', [0, -0.01, 0.016]], ['f_carpus', [0, -0.02, 0.012]], 0.009, { belly: [0.05, 0.55] }],
  ];
  return { s, skin, side, bones, mus, quadruped: true };
}

// ===================================================================== 개구리 다리 표본
// 넙다리를 클램프에 물리고 종아리·발이 아래로 늘어진 신경-근 표본. 비복근이 수축하면 발이 뒤로 찬다.
export function buildFrog() {
  const B = [];
  const add = (name, parent, type, axis, offset, mass = 0, com = [0, 0, 0], I = [0, 0, 0]) => B.push({ name, parent, type, axis, offset, mass, com, inertia: I });
  add('root_tx', null, 'P', [1, 0, 0], [0, 0, 0]); add('root_ty', 'root_tx', 'P', [0, 1, 0], [0, 0, 0]); add('root_tz', 'root_ty', 'P', [0, 0, 1], [0, 0, 0]);
  add('thigh', 'root_tz', 'R', [1, 0, 0], [0, 0, 0], 0.012, [0, 0, 0.02], [2e-6, 2e-6, 1e-6]);            // 수평, 고정
  add('knee', 'thigh', 'R', [1, 0, 0], [0, 0, 0.045], 0.006, [0, -0.025, 0], [1.5e-6, 2e-7, 1.5e-6]);   // 종아리(아래로)
  add('ankle', 'knee', 'R', [1, 0, 0], [0, -0.052, 0], 0.004, [0, -0.01, 0.02], [1e-6, 8e-7, 3e-7]);     // 발
  const dofs = { knee: { lo: -100, hi: 60, k: 0.0006, d: 0.00012, scale: 0.004 }, ankle: { lo: -60, hi: 80, k: 0.0005, d: 0.00008, scale: 0.007 } };
  // 비복근: 발목 발바닥굽힘(+ 방향으로 정의) + 무릎 굽힘. 개구리 비복근 등척성 최대 장력 ≈ 2 N
  const muscles = [{ name: 'GAS', base: 'GAS', side: '', label: '비복근', fmax: 2.0, l0: 0.028, kappa: 0.8, ft: 0.8, arms: [['ankle', 0.0035, 0, 0, 10], ['knee', 0.0012, 0, 0, 0]], fat: [0.08, 0.004] },
    { name: 'TA', base: 'TA', side: '', label: '앞정강근', fmax: 0.5, l0: 0.03, kappa: 0.8, ft: 0.8, arms: [['ankle', -0.003, 0, 0, 0]], fat: [0.08, 0.004] }];
  const bi = {}; B.forEach((b, i) => (bi[b.name] = i));
  const sites = [
    { id: 'nerve', label: '좌골신경', body: bi.thigh, pos: [0, 0.006, 0.02], nrm: [0, 1, 0], kind: 'tissue', elec: 'nerve', muscles: [{ i: 0, w: 1 }], rheo: 3e-5, chron: 3e-4, zk: 0.03, emgMax: 4e-3 },
    { id: 'gastroc', label: '비복근 힘살', body: bi.knee, pos: [0, -0.02, -0.008], nrm: [0, 0, -1], kind: 'tissue', elec: 'muscle', muscles: [{ i: 0, w: 1 }], rheo: 8e-4, chron: 1e-3, zk: 0.03, emgMax: 4e-3 },
    { id: 'thigh', label: '넙다리(기준)', body: bi.thigh, pos: [0, 0.008, 0.005], nrm: [0, 1, 0], kind: 'tissue', elec: 'nerve', zk: 0.03 },
    { id: 'j_ankle', label: '발목', body: bi.ankle, pos: [0.006, 0, 0], nrm: [1, 0, 0], kind: 'joint', dofs: [{ i: bi.ankle, g: 1 }], elec: 'muscle' },
    { id: 'foot', label: '발등', body: bi.ankle, pos: [0, -0.004, 0.02], nrm: [0, 1, 0], kind: 'mount', elec: 'muscle' },
  ];
  const spec = {
    id: 'frog', label: '개구리 다리', bodies: B, dofs, muscles, sites, mass: 0.022, basal: 0.3, hrRest: 0, elec: { nodes: ['nerve'], links: [['nerve', 'muscle', 2500]] },
    basePose: { root_ty: 1.12 / D2R, ankle: 30 }, geom: { s: 1 }, isPrep: true, armature: 2e-8,
    scenarios: [{
      id: 'prep', label: '신경-근 표본', icon: 'relax', params: [{ id: 'fix', label: '발 고정(등척성)', toggle: true, min: 0, max: 1, step: 1, def: 0 }, { id: 'load', label: '추', unit: 'g', min: 0, max: 50, step: 1, def: 0 }],
      init(h) { h.voluntary = false; if (!h.P.fix) h.free(['knee', 'ankle'], 2); h.addLoad('ankle', h.P.load / 1000, [0, -0.01, 0.04]); },
      target(h, t, out) { out.set(h.basePose); },
    }],
    vis: {
      s: 1, frog: true, skin: [{ seg: 'thigh', axis: 'z', sec: [[-0.004, 0.006, 0.006], [0.01, 0.009, 0.009], [0.03, 0.008, 0.008], [0.047, 0.006, 0.006]] },
        { seg: 'knee', sec: [[0.004, 0.005, 0.005], [-0.012, 0.007, 0.009, 0, -0.003], [-0.03, 0.005, 0.006, 0, -0.001], [-0.054, 0.0035, 0.0035]] },
        { seg: 'ankle', to: [0, -0.012, 0.045], sec: [[-0.05, 0.003, 0.003], [0.3, 0.005, 0.003], [0.8, 0.009, 0.002], [1.0, 0.011, 0.0015]] }],
      side: [], bones: [['knee', [0, 0, 0], [0, -0.052, 0], 0.0016, 0.003]],
      mus: [['GAS', ['thigh', [0, -0.003, 0.043]], ['ankle', [0, 0.004, -0.006]], 0.0075, { belly: [0.04, 0.68] }], ['TA', ['knee', [0, -0.004, 0.004]], ['ankle', [0, -0.005, 0.01]], 0.0035, { belly: [0.05, 0.6] }]],
    },
  };
  spec.ground = { pos: [-0.15, 0.9, 0.16], half: 0.08 }; spec.floorY = 0.9; // 평지(조립대): 받침대 위 빈 자리. 물체가 얹히는 바닥도 받침대 윗면
  const f = new MskSubject(spec);
  f.mus.tAct = 0.02; f.mus.tDeact = 0.07; f.grfMode = 'none';
  return f;
}
