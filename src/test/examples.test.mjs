import { World } from '../app/js/world.js';
import { buildHuman } from '../app/js/human.js';
import { buildDog, buildFrog } from '../app/js/animals.js';
import { buildFlytrap, buildMimosa, buildTomato } from '../app/js/plants.js';
import { EXAMPLES, TUTORIALS, CODE } from '../app/js/examples.js';
import { compile } from '../app/js/vm.js';
import { R2D } from '../app/js/bio.js';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
for (const [k, src] of Object.entries(CODE)) { try { compile(src); } catch (e) { ok(false, `compile ${k}: ${e.message} @${e.line}`); } }
const mk = () => { const w = new World(); for (const b of [buildHuman, buildDog, buildFrog, buildFlytrap, buildMimosa, buildTomato]) w.addSubject(b()); return w; };
const load = (w, id) => { const e = EXAMPLES.find((x) => x.id === id); w.setActive(e.subject); w.loadBuild(e.subject, JSON.parse(JSON.stringify(e.build))); w.setActive(e.subject); return e; };
const faults = (w) => w.build.devices.filter((d) => d.fault).map((d) => d.id + ':' + d.fault).join('; ') || 'none';
// EMS 손목
{ const w = mk(); load(w, 'ems_wrist'); const h = w.subj; let wmax = -1e9, imax = 0, amax = 0; for (let k = 0; k < 9000; k++) { w.step(); if (k > 500) { wmax = Math.max(wmax, h.mb.q[h.bi.r_wrist_flex] * R2D); imax = Math.max(imax, w.device('EMS1').s.i); amax = Math.max(amax, h.mus.act[h.mus.index.R_FCR]); } }
  console.log(`ems_wrist: wrist flex max ${wmax.toFixed(0)}°, pulse current max ${(imax * 1000).toFixed(1)} mA, FCR act max ${amax.toFixed(2)}, load ${(w.device('EMS1').s.rl).toFixed(0)} Ω, faults ${faults(w)}, warn: ${[...h.warn.values()].map((x) => x.msg).join(' | ')}`);
  ok(wmax > 15 && amax > 0.05, 'EMS on forearm flexors flexes the relaxed wrist'); }
// 발목 보행 보조
{ const w = mk(); w.setActive('human'); w.subj.setScenario('walk'); const h = w.subj, si = h.mus.index.R_SOL, gi = h.mus.index.R_GAS; const run = (n) => { let a = 0, met = 0; for (let k = 0; k < n; k++) { w.step(); a += h.mus.act[si] + h.mus.act[gi]; met += h.metW; } return [a / n, met / n]; };
  run(3000); const [a0, m0] = run(6000);
  load(w, 'ankle_walk'); run(4000); const t0 = performance.now(); const [a1, m1] = run(6000); const us = (performance.now() - t0) / 6;
  const mt = w.device('M1'); console.log(`ankle_walk: plantarflexor act ${a0.toFixed(3)} → ${a1.toFixed(3)}, met ${m0.toFixed(0)} → ${m1.toFixed(0)} W; motor τ ${mt.s.tau.toFixed(1)} i ${mt.s.i.toFixed(1)} T ${mt.s.temp.toFixed(0)}°C; mcu loop ${w.mcu.s.hz.toFixed(0)} Hz; bat ${w.device('BAT1').s.v.toFixed(1)} V; faults ${faults(w)}; perf ${us.toFixed(0)} µs/step`);
  ok(a1 < a0 * 0.95, `ankle assist lowers calf activation by ${((1 - a1 / a0) * 100).toFixed(0)} %`); }
// 개
{ const w = mk(); w.setActive('dog'); w.subj.setScenario('walk'); const h = w.subj, qi = h.mus.index.R_QUAD; const run = (n) => { let a = 0; for (let k = 0; k < n; k++) { w.step(); a += h.mus.act[qi]; } return a / n; };
  run(2000); const a0 = run(4000); load(w, 'dog_stifle'); run(2000); const a1 = run(4000);
  console.log(`dog_stifle: quad act ${a0.toFixed(3)} → ${a1.toFixed(3)}; motor i ${w.device('M1').s.i.toFixed(2)}; faults ${faults(w)}`); ok(a1 < a0 * 0.97, 'stance-phase stifle assist lowers quadriceps activation in the dog'); }
for (const id of ['frog_twitch', 'flytrap_zap', 'tomato_water']) { const w = mk(); load(w, id); for (let k = 0; k < 9000; k++) w.step(); const s = w.subj;
  console.log(`${id}: faults ${faults(w)}; mcu ${w.mcu.s.running ? 'run' : 'off'} err ${w.mcu.s.err && w.mcu.s.err.message}; state ${JSON.stringify(s.metrics ? (s.kind === 'plant' ? s.metrics().slice(0, 3) : s.mus.act[0].toFixed(2)) : '')}`);
  ok(w.mcu.s.running && !w.mcu.s.err && faults(w) === 'none', id + ' runs'); }
// 튜토리얼: 자동 단계를 차례로 실행 → 모든 단계가 완료 판정을 받는다(자동이 없는 관찰 단계는 시간이 지나 스스로 완료되어야 한다)
for (const tut of TUTORIALS) { const w = mk(); let fail = null; const t0 = Date.now();
  w.loadBuild(tut.subject, { scenario: 'stand', devices: [], wires: [] }, false);
  tut.steps.forEach((st, i) => { if (fail !== null) return; for (let k = 0; k < 9000 && !(st.ready && st.ready(w)); k++) w.step(); if (st.ready) for (let k = 0; k < 20000 && !st.ready(w); k++) w.step(); if (st.auto) st.auto(w); let k = 0; for (; k < 30000 && !st.done(w); k++) w.step(); if (!st.done(w)) fail = i; });
  ok(fail === null, `tutorial ${tut.id}: ${tut.steps.length} steps complete` + (fail !== null ? ' — failed at step ' + (fail + 1) + ' (' + tut.steps[fail].hint + ')' : '') + `  [${((Date.now() - t0) / 1000).toFixed(0)} s]`); }
