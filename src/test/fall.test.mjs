// 넘어짐 → 일어서기: 밀어서 넘어지고, 바닥을 뚫지 않으며, 제자리로 돌아와 다시 서는지 확인한다
import { buildHuman } from '../app/js/human.js';
let ok = true; const T = (name, cond, info = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (info ? '  ' + info : '')); if (!cond) ok = false; };
const lowest = (h) => { const mb = h.mb; mb.fk(); let lo = 1e9; for (const p of h.spec.fall.points) { const k = 9 * p[0], y = mb.o[3 * p[0] + 1] + mb.R[k + 3] * p[1] + mb.R[k + 4] * p[2] + mb.R[k + 5] * p[3]; if (y < lo) lo = y; } return lo; };
for (const [front, name] of [[0, '뒤에서 밀기(앞으로 넘어짐)'], [1, '앞에서 밀기(뒤로 넘어짐)']]) {
  const h = buildHuman(); h.setScenario('push', { force: 140, front });
  const toe0 = h.mb.toWorld(h.bi.r_ankle, [0, -0.068, 0.2], [0, 0, 0]).slice();
  let toeEnd = null, tFall = -1, tUp = -1, minLo = 1e9, maxPen = 0, minPelvis = 9, maxAcc = 0, phases = new Set();
  for (let i = 0; i < 12000; i++) {
    h.step(0.001); const ph = h.fallPhase; if (ph) phases.add(ph);
    if (h.fall && tFall < 0) tFall = h.t; if (!h.fall && tFall > 0 && tUp < 0) { tUp = h.t; toeEnd = h.mb.toWorld(h.bi.r_ankle, [0, -0.068, 0.2], [0, 0, 0]).slice(); }
    if (h.fall && i % 5 === 0) { const lo = lowest(h); minLo = Math.min(minLo, lo); maxPen = Math.max(maxPen, -lo); minPelvis = Math.min(minPelvis, h.mb.q[h.bi.root_ty]); }
    if (tUp > 0 && h.t > tUp + 1.6) break;
  }
  const toe1 = toeEnd || [9, 9, 9];
  T(name + ': 넘어짐 시작', tFall > 1.4 && tFall < 2.6, 't=' + tFall.toFixed(2));
  T(name + ': 단계 fall→down→rise', phases.has('fall') && phases.has('down') && phases.has('rise'));
  T(name + ': 바닥을 뚫지 않음', maxPen < 0.012, '최대 침투 ' + (maxPen * 1000).toFixed(1) + ' mm');
  T(name + ': 바닥까지 내려감', minPelvis < 0.25, '골반 최저 ' + minPelvis.toFixed(2) + ' m');
  T(name + ': 다시 일어섬', tUp > 0 && Math.abs(h.mb.q[h.bi.root_ty] - 0.927) < 0.02, 't=' + tUp.toFixed(2) + ' 골반 ' + h.mb.q[h.bi.root_ty].toFixed(3));
  T(name + ': 일어선 자리가 처음 자리', Math.hypot(toe1[0] - toe0[0], toe1[2] - toe0[2]) < 0.08, (Math.hypot(toe1[0] - toe0[0], toe1[2] - toe0[2]) * 100).toFixed(1) + ' cm');
}
{ const h = buildHuman(); h.setScenario('push', { force: 50, front: 0 }); for (let i = 0; i < 9000; i++) h.step(0.001); T('약한 힘(50 N)에는 버팀', !h.fall && h.fallEnd < 0); }
{ const h = buildHuman(); h.setScenario('curl', { load: 6, tempo: 3 }); let f = false; for (let i = 0; i < 8000; i++) { h.step(0.001); if (h.fall) f = true; } T('보통 운동(덤벨 컬 6 kg)에서는 넘어지지 않음', !f); }
process.exit(ok ? 0 : 1);
