import { Multibody } from '../app/js/mb.js';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
// 1) 단진자(균일 막대) 주기
{
  const L = 1, m = 2, I = m * L * L / 12;
  const mb = new Multibody([{ name: 'p', parent: null, type: 'R', axis: [1, 0, 0], offset: [0, 0, 0], mass: m, com: [0, -L / 2, 0], inertia: [I, 0.001, I] }]);
  mb.setFree(0, true); mb.q[0] = 0.05;
  const dt = 1e-4; let t = 0, prev = mb.q[0], cross = [];
  for (let k = 0; k < 60000; k++) { mb.fk(); mb.dynamics(dt); t += dt; if (prev > 0 && mb.q[0] <= 0) cross.push(t); prev = mb.q[0]; }
  const T = cross[2] - cross[1], Tth = 2 * Math.PI * Math.sqrt((I + m * L * L / 4) / (m * 9.80665 * L / 2));
  ok(Math.abs(T - Tth) / Tth < 2e-3, `pendulum period ${T.toFixed(4)} vs ${Tth.toFixed(4)}`);
}
// 2) 3링크 3D 체인 에너지 보존 + ID/FD 일관성
{
  const mk = (name, parent, axis) => ({ name, parent, type: 'R', axis, offset: parent ? [0.02, -0.4, 0.03] : [0, 2, 0], mass: 1.5, com: [0.01, -0.2, 0.02], inertia: [0.02, 0.004, 0.025] });
  const mb = new Multibody([mk('a', null, [1, 0, 0]), mk('b', 'a', [0, 0, 1]), mk('c', 'b', [0.3, 1, 0.2]), mk('d', 'c', [1, 0.2, 0])]);
  for (let i = 0; i < 4; i++) { mb.setFree(i, true); mb.q[i] = 0.4 + 0.3 * i; mb.qd[i] = 0.5 - 0.4 * i; }
  mb.fk(); const E0 = mb.energy();
  const dt = 2e-5;
  for (let k = 0; k < 100000; k++) { mb.fk(); mb.dynamics(dt); }
  mb.fk(); const E1 = mb.energy();
  ok(Math.abs(E1 - E0) / Math.abs(E0) < 2e-3, `energy drift ${(E1 - E0).toExponential(2)} of ${E0.toFixed(3)}`);
  // ID(FD) 일관성: 임의 tauApp → qdd → rnea(qdd) == tauApp
  for (let i = 0; i < 4; i++) mb.tauApp[i] = [3, -2, 1, 0.5][i];
  mb.fk(); const q = Float64Array.from(mb.q), qd = Float64Array.from(mb.qd);
  mb.dynamics(1e-9);
  let err = 0; for (let i = 0; i < 4; i++) err = Math.max(err, Math.abs(mb.tau[i] - mb.tauApp[i]));
  ok(err < 1e-9, `ID(FD) consistency err ${err.toExponential(2)}`);
}
// 3) 자유낙하(직선 관절) + 혼합 지정
{
  const mb = new Multibody([
    { name: 'y', parent: null, type: 'P', axis: [0, 1, 0], mass: 0 },
    { name: 'r', parent: 'y', type: 'R', axis: [1, 0, 0], mass: 3, com: [0, -0.3, 0], inertia: [0.1, 0.01, 0.1] },
    { name: 'e', parent: 'r', type: 'R', axis: [1, 0, 0], offset: [0, -0.6, 0], mass: 1, com: [0, -0.2, 0], inertia: [0.02, 0.002, 0.02] }]);
  mb.setFree(0, true); mb.setFree(1, true); mb.setFree(2, true); mb.q[1] = 0.3;
  mb.fk(); mb.dynamics(1e-6);
  ok(Math.abs(mb.qdd[0] + 9.80665) < 0.5, `free-fall-ish base acc ${mb.qdd[0].toFixed(3)}`);
  // 지정: 기저 고정, 팔꿈치 등속 → 어깨 필요 토크가 정역학과 일치하는지
  const mb2 = new Multibody([
    { name: 's', parent: null, type: 'R', axis: [1, 0, 0], mass: 2, com: [0, -0.15, 0], inertia: [0.02, 0.002, 0.02] },
    { name: 'e', parent: 's', type: 'R', axis: [1, 0, 0], offset: [0, -0.3, 0], mass: 1, com: [0, -0.12, 0], inertia: [0.01, 0.001, 0.01] }]);
  mb2.q[0] = Math.PI / 2; mb2.q[1] = 0; // 팔을 수평(뒤쪽)으로
  mb2.fk(); mb2.dynamics(1e-3);
  const expect = 9.80665 * (2 * 0.15 + 1 * 0.42);
  ok(Math.abs(Math.abs(mb2.tau[0]) - expect) < 1e-6, `static shoulder torque ${mb2.tau[0].toFixed(4)} vs ±${expect.toFixed(4)}`);
  // 외력 J^T 검증: 끝점에 위로 힘을 주면 필요 토크가 그만큼 줄어야 한다
  mb2.fk(); const tip = mb2.toWorld(1, [0, -0.24, 0], [0, 0, 0]);
  mb2.addForce(1, tip[0], tip[1], tip[2], 0, 5, 0);
  const before = mb2.tau[0]; mb2.dynamics(1e-3);
  const jt = new Float64Array(2); mb2.fk(); mb2.addJtF(1, tip[0], tip[1], tip[2], 0, 5, 0, jt);
  ok(Math.abs((before - mb2.tau[0]) - jt[0]) < 1e-9, `external force / J^T agreement ${(before - mb2.tau[0]).toFixed(4)} vs ${jt[0].toFixed(4)}`);
}
// 성능
{
  const defs = []; for (let i = 0; i < 36; i++) defs.push({ name: 'b' + i, parent: i ? 'b' + (i % 7 === 0 ? i - 7 : i - 1) : null, type: 'R', axis: [i % 3 === 0, i % 3 === 1, i % 3 === 2], offset: [0, -0.2, 0], mass: i % 3 === 2 ? 2 : 0, com: [0, -0.1, 0], inertia: [0.01, 0.002, 0.01] });
  const mb = new Multibody(defs); for (let i = 20; i < 34; i++) mb.setFree(i, true);
  const t0 = performance.now(); for (let k = 0; k < 20000; k++) { mb.fk(); mb.dynamics(1e-3); } const us = (performance.now() - t0) / 20000 * 1000;
  console.log(`perf: ${us.toFixed(1)} µs/step (36 dof, 14 free)`);
}
