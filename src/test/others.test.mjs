import { World } from '../app/js/world.js';
import { buildDog, buildFrog } from '../app/js/animals.js';
import { buildFlytrap, buildMimosa, buildTomato } from '../app/js/plants.js';
import { R2D } from '../app/js/bio.js';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
// ---- 개
{ const d = buildDog(), mb = d.mb; console.log('dog dofs', mb.n, 'mass', mb.totalMass().toFixed(1), 'muscles', d.mus.n, 'sites', d.sites.size);
  for (let k = 0; k < 3000; k++) d.step(0.001);
  let Fy = 0, fore = 0; for (const g of d.grf) { Fy += g.f[1]; if (g.foot.endsWith('f')) fore += g.f[1]; }
  ok(Math.abs(Fy - mb.totalMass() * mb.g) < 1, `dog standing GRF ${Fy.toFixed(1)} N; fore share ${(fore / Fy * 100).toFixed(0)} % (typ. ~60 %)`);
  const T = (n) => (d.tauReq[mb.dof(n)]).toFixed(1); console.log('  stand torques: hip', T('rh_hip'), 'stifle', T('rh_stifle'), 'hock', T('rh_hock'), 'shoulder', T('rf_shoulder'), 'elbow', T('rf_elbow'), 'carpus', T('rf_carpus'), 'met', d.metW.toFixed(0), 'W');
  console.log('  act:', d.metrics().filter((m) => m.act > 0.03).map((m) => `${m.name}:${m.act.toFixed(2)}`).join(' '));
  d.setScenario('walk'); let minPaw = 1e9, pk = {}; for (const n of ['rh_hip', 'rh_stifle', 'rh_hock', 'rf_shoulder', 'rf_elbow', 'rf_carpus']) pk[n] = [1e9, -1e9]; let met = 0, c = 0;
  for (let k = 0; k < 2000; k++) d.step(0.001);
  for (let k = 0; k < 4000; k++) { d.step(0.001); for (const n in pk) { const v = d.tauReq[mb.dof(n)] / 25; pk[n] = [Math.min(pk[n][0], v), Math.max(pk[n][1], v)]; } met += d.metW; c++; for (const f of d.spec.feet) minPaw = Math.min(minPaw, mb.toWorld(f.body, f.center, [0, 0, 0])[1]); }
  console.log('  walk torque Nm/kg:', Object.entries(pk).map(([n, v]) => `${n} ${v[0].toFixed(2)}..${v[1].toFixed(2)}`).join('  '));
  console.log(`  walk met ${(met / c).toFixed(0)} W (${(met / c / 25).toFixed(1)} W/kg), min paw height ${minPaw.toFixed(3)}, max act`, d.metrics().sort((a, b) => b.act - a.act).slice(0, 4).map((m) => `${m.name}:${m.act.toFixed(2)}`).join(' '));
  ok(minPaw > -0.02, 'dog paws stay above ground'); }
// ---- 개구리 다리: 아두이노 핀으로 신경 직접 자극
{ const w = new World(); w.addSubject(buildFrog()); const f = w.subj;
  for (let k = 0; k < 1500; k++) w.step(); const rest = f.mb.q[f.bi.ankle] * R2D;
  w.addDevice('mcu', 'bench', { usb: 1 }); w.addDevice('electrode', 'nerve', { area: 4 }); w.addDevice('electrode', 'thigh', { area: 4 });
  w.addWire('MCU1.D8', 'EL1.E'); w.addWire('MCU1.GND', 'EL2.E');
  const r = w.upload(`void setup(){ pinMode(8, OUTPUT); } void loop(){ digitalWrite(8, HIGH); delay(2); digitalWrite(8, LOW); delay(998); }`); if (!r.ok) throw new Error(r.error);
  let amax = 0, kick = -1e9, imax = 0; for (let k = 0; k < 2500; k++) { w.step(); amax = Math.max(amax, f.mus.act[0]); kick = Math.max(kick, f.mb.q[f.bi.ankle] * R2D); const st = f.stimState.get('EL1'); if (st) imax = Math.max(imax, st.iAbs); }
  console.log(`frog: rest ankle ${rest.toFixed(1)}°, twitch peak act ${amax.toFixed(2)}, peak ankle ${kick.toFixed(1)}°, electrode current ${(imax * 1e6).toFixed(0)} µA`);
  ok(amax > 0.15 && kick > rest + 5, 'single 2 ms pulse from an MCU pin makes the frog leg twitch');
  // 강축: 50 Hz
  w.upload(`void setup(){ pinMode(8, OUTPUT); } void loop(){ digitalWrite(8, HIGH); delay(2); digitalWrite(8, LOW); delay(18); }`); let a2 = 0; for (let k = 0; k < 1500; k++) { w.step(); if (k > 1000) a2 = Math.max(a2, f.mus.act[0]); }
  ok(a2 > amax * 1.4, `50 Hz train summates to tetanus: act ${a2.toFixed(2)} vs twitch ${amax.toFixed(2)}`); }
// ---- 파리지옥: 건드리기 2회 / 전기 자극
{ const p = buildFlytrap(); for (let k = 0; k < 500; k++) p.step(0.001); p.doAction('touch'); for (let k = 0; k < 3000; k++) p.step(0.001); const one = p.open; p.doAction('touch'); for (let k = 0; k < 1000; k++) p.step(0.001);
  ok(one > 0.95 && p.open < 0.15, `flytrap: one touch stays open (${one.toFixed(2)}), second within 30 s closes (${p.open.toFixed(2)})`);
  const w = new World(); w.addSubject(buildFlytrap()); w.addDevice('supply', 'bench', { volt: 1.5, ilim: 0.1 }); w.addDevice('electrode', 'midrib', { area: 4 }); w.addDevice('electrode', 'lobe', { area: 4 }); w.addDevice('switch', 'bench');
  w.addWire('PSU1.+', 'SW1.A'); w.addWire('SW1.B', 'EL1.E'); w.addWire('PSU1.-', 'EL2.E'); for (let k = 0; k < 300; k++) w.step(); w.setParam('SW1', 'on', 1); let tClose = -1;
  for (let k = 0; k < 20000 && tClose < 0; k++) { w.step(); if (w.subj.open < 0.5) tClose = k / 1000; }
  console.log(`  1.5 V across midrib–lobe: current ${(w.subj.stimState.get('EL1').iAbs * 1e6).toFixed(2)} µA, closes after ${tClose} s`); ok(tClose > 0, 'flytrap closes by electrical charge injection'); }
// ---- 미모사
{ const p = buildMimosa(); p.doAction('touch'); for (let k = 0; k < 4000; k++) p.step(0.001); const f1 = p.fold; for (let k = 0; k < 30000; k++) p.step(0.001); ok(f1 > 0.9 && p.fold < 0.3, `mimosa folds (${f1.toFixed(2)}) then recovers (${p.fold.toFixed(2)}) with ×60 acceleration`); }
// ---- 토마토: 수분 센서 + 펌프 자동 급수
{ const w = new World(); w.addSubject(buildTomato()); const p = w.subj; p.moist = 0.2;
  w.addDevice('mcu', 'bench', { usb: 1 }); w.addDevice('soil', 'soil'); w.addDevice('pump', 'soil'); w.addDevice('nmos', 'bench'); w.addDevice('battery', 'bench', { kind: 'aa4' });
  for (const [a, b] of [['SOIL1.VCC', 'MCU1.5V'], ['SOIL1.GND', 'MCU1.GND'], ['SOIL1.AOUT', 'MCU1.A0'], ['MCU1.D7', 'Q1.G'], ['Q1.S', 'MCU1.GND'], ['BAT1.-', 'MCU1.GND'], ['BAT1.+', 'PMP1.+'], ['PMP1.-', 'Q1.D']]) w.addWire(a, b);
  const r = w.upload(`const int DRY = 600;\nvoid setup(){ pinMode(7, OUTPUT); Serial.begin(9600); }\nvoid loop(){ int v = analogRead(A0); Serial.println(v); if (v > DRY) { digitalWrite(7, HIGH); delay(1500); digitalWrite(7, LOW); } delay(500); }`); if (!r.ok) throw new Error(r.error);
  const m0 = p.moist; let pumped = 0; for (let k = 0; k < 12000; k++) { w.step(); pumped += w.device('PMP1').s.out * 0.001; }
  console.log(`  tomato: moisture ${m0.toFixed(2)} → ${p.moist.toFixed(2)}, pumped ${pumped.toFixed(0)} mL, A0 last ${w.mcu.s.serial.trim().split('\n').slice(-1)[0]}, pump I ${(w.device('Q1').s.i * 1000).toFixed(0)} mA`);
  ok(p.moist > m0 + 0.03 && pumped > 5, 'soil-moisture feedback waters the plant through a MOSFET-switched pump');
  p.P.wind = 6; let sway = 0; for (let k = 0; k < 4000; k++) { w.step(); sway = Math.max(sway, Math.abs(p.phi)); } console.log(`  wind 6 m/s: stem sway max ${(sway * R2D).toFixed(1)}°`); ok(sway > 0.02, 'wind bends the stem'); }
