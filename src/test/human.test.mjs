import { buildHuman } from '../app/js/human.js';
import { D2R, R2D, fl, fv } from '../app/js/bio.js';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const h = buildHuman();
const mb = h.mb, mus = h.mus;
console.log('dofs', mb.n, 'muscles', mus.n, 'sites', h.sites.size, 'mass', mb.totalMass().toFixed(2));
// (a) 최대 등척성 토크: 각 자유도에서 모든 근육 a=1 일 때 +/- 방향 합
function maxTorque(dofName, angDeg, others = {}) {
  const q = Float64Array.from(h.basePose), qd = new Float64Array(mb.n);
  q[mb.dof(dofName)] = angDeg * D2R; for (const [k, v] of Object.entries(others)) q[mb.dof(k)] = v * D2R;
  let pos = 0, neg = 0; const d = mb.dof(dofName);
  for (let i = 0; i < mus.n; i++) {
    let dl = 0, r = 0;
    for (let k = mus.armStart[i]; k < mus.armStart[i + 1]; k++) {
      const x = q[mus.armDof[k]], xr = mus.armQr[k];
      const rr = mus.armC0[k] + mus.armC1[k] * x + mus.armC2[k] * x * x;
      dl -= mus.armC0[k] * (x - xr) + mus.armC1[k] * (x * x - xr * xr) / 2 + mus.armC2[k] * (x ** 3 - xr ** 3) / 3;
      if (mus.armDof[k] === d) r = rr;
    }
    const ln = 1 + mus.kappa[i] * dl / mus.l0[i];
    const t = r * mus.fmax[i] * fl(ln);
    if (t > 0) pos += t; else neg += t;
  }
  return [pos, neg];
}
const rows = [['r_elbow', [20, 60, 90, 130]], ['r_sh_flex', [0, 45, 90]], ['r_sh_abd', [10, 45, 80]], ['r_knee', [10, 40, 65, 100]], ['r_hip_flex', [0, 45, 90]], ['r_ankle', [-20, 0, 15]], ['lum_flex', [0, 30]], ['r_wrist_flex', [0]], ['r_hip_add', [0]]];
for (const [d, angs] of rows) console.log(d.padEnd(12), angs.map((a) => { const [p, n] = maxTorque(d, a); return `${a}°: +${p.toFixed(0)}/${n.toFixed(0)}`; }).join('   '));
// (b) 정적 기립
function run(sec, cb) { const N = Math.round(sec * 1000); for (let k = 0; k < N; k++) { h.step(0.001); if (cb) cb(k); } }
h.setScenario('stand'); run(3);
let Fy = 0; for (const g of h.grf) Fy += g.f[1];
ok(Math.abs(Fy - mb.totalMass() * mb.g) < 2, `standing GRF ${Fy.toFixed(1)} N vs weight ${(mb.totalMass() * mb.g).toFixed(1)}`);
console.log(' COP z', h.grf.map((g) => g.p[2].toFixed(3)).join(','), 'balanceLost', h.balanceLost);
const T = (n) => h.tauReq[mb.dof(n)].toFixed(1);
console.log(' stand torques: ankle', T('r_ankle'), 'knee', T('r_knee'), 'hip', T('r_hip_flex'), 'lumbar', T('lum_flex'));
const top = (n = 6) => h.metrics().sort((a, b) => b.act - a.act).slice(0, n).map((m) => `${m.name}:${m.act.toFixed(2)}`).join(' ');
console.log(' top act:', top(), ' met', h.metW.toFixed(0), 'W');
// (c) 덤벨 컬 6kg
h.setScenario('curl'); let err = 0, bicMax = 0, bicSum = 0, n = 0, tauMax = 0;
run(2); run(6, () => { const e = Math.abs(h.qT[1][mb.dof('r_elbow')] - mb.q[mb.dof('r_elbow')]); err = Math.max(err, e); const a = mus.act[mus.index.R_BIC]; bicMax = Math.max(bicMax, a); bicSum += a; n++; tauMax = Math.max(tauMax, Math.abs(h.tauMus[mb.dof('r_elbow')])); });
ok(err * R2D < 8, `curl tracking max err ${(err * R2D).toFixed(2)}°`);
console.log(` biceps act max ${bicMax.toFixed(2)} mean ${(bicSum / n).toFixed(3)}  elbow muscle torque max ${tauMax.toFixed(1)} Nm  met ${h.metAvg.toFixed(0)} W`);
console.log(' top act:', top());
// 과부하: 25kg → 못 든다(포화)
h.setParam('load', 25); run(5); console.log(' 25kg: biceps act', mus.act[mus.index.R_BIC].toFixed(2), 'elbow', (mb.q[mb.dof('r_elbow')] * R2D).toFixed(0), 'target', (h.qT[1][mb.dof('r_elbow')] * R2D).toFixed(0));
// (d) 스쿼트
h.setScenario('squat'); let kneeMax = 0, hipMax = 0, ankMax = 0, vasMax = 0, lost = 0, footDrift = 0;
run(2); run(8, () => { kneeMax = Math.max(kneeMax, Math.abs(h.tauReq[mb.dof('r_knee')])); hipMax = Math.max(hipMax, Math.abs(h.tauReq[mb.dof('r_hip_flex')])); ankMax = Math.max(ankMax, Math.abs(h.tauReq[mb.dof('r_ankle')])); vasMax = Math.max(vasMax, mus.act[mus.index.R_VAS]); if (h.balanceLost) lost++; const p = mb.toWorld(mb.dof('r_ankle'), [0, -0.068, 0], [0, 0, 0]); footDrift = Math.max(footDrift, Math.abs(p[1]) + Math.abs(p[2])); });
console.log(` squat: knee ${kneeMax.toFixed(0)} Nm (${(kneeMax / 75).toFixed(2)} Nm/kg) hip ${hipMax.toFixed(0)} ankle ${ankMax.toFixed(0)}  VAS act max ${vasMax.toFixed(2)} balanceLost steps ${lost} footDrift ${footDrift.toExponential(1)} met ${h.metAvg.toFixed(0)} W`);
ok(footDrift < 2e-3, 'squat feet stay planted'); ok(lost === 0, 'squat balanced');
// (e) 보행
h.setScenario('walk'); run(3);
const pk = { ank: [1e9, -1e9], knee: [1e9, -1e9], hip: [1e9, -1e9] }; let met = 0, cnt = 0, minFoot = 1e9, solMax = 0, taMax = 0, vMax = 0, gmaxMax = 0;
run(6, () => { const a = h.tauReq[mb.dof('r_ankle')] / 75, k = h.tauReq[mb.dof('r_knee')] / 75, hp = h.tauReq[mb.dof('r_hip_flex')] / 75; pk.ank = [Math.min(pk.ank[0], a), Math.max(pk.ank[1], a)]; pk.knee = [Math.min(pk.knee[0], k), Math.max(pk.knee[1], k)]; pk.hip = [Math.min(pk.hip[0], hp), Math.max(pk.hip[1], hp)]; met += h.metW; cnt++;
  solMax = Math.max(solMax, mus.act[mus.index.R_SOL]); taMax = Math.max(taMax, mus.act[mus.index.R_TA]); vMax = Math.max(vMax, mus.act[mus.index.R_VAS]); gmaxMax = Math.max(gmaxMax, mus.act[mus.index.R_GMAX]);
  for (const f of h.spec.feet) for (const pt of [f.heel, f.toe]) minFoot = Math.min(minFoot, mb.toWorld(f.body, pt, [0, 0, 0])[1]); });
console.log(` walk torque range Nm/kg: ankle(+DF) ${pk.ank.map((x) => x.toFixed(2))}  knee(+flex) ${pk.knee.map((x) => x.toFixed(2))}  hip(+flex) ${pk.hip.map((x) => x.toFixed(2))}`);
console.log(` walk met ${(met / cnt).toFixed(0)} W (${(met / cnt / 75).toFixed(2)} W/kg), HR ${h.hr.toFixed(0)}, min foot height ${minFoot.toFixed(4)}, act max SOL ${solMax.toFixed(2)} TA ${taMax.toFixed(2)} VAS ${vMax.toFixed(2)} GMAX ${gmaxMax.toFixed(2)}`);
// 성능
const t0 = performance.now(); run(5); console.log(`perf walk: ${((performance.now() - t0) / 5000 * 1000).toFixed(1)} µs/step`);
h.setScenario('curl'); const t1 = performance.now(); run(5); console.log(`perf curl: ${((performance.now() - t1) / 5000 * 1000).toFixed(1)} µs/step`);
