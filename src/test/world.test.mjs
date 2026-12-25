import { World } from '../app/js/world.js';
import { buildHuman } from '../app/js/human.js';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const CODE = `
const int EMG = A0; const int IN1 = 5; const int IN2 = 6;
float env = 0;
void setup() { pinMode(IN1, OUTPUT); pinMode(IN2, OUTPUT); Serial.begin(115200); }
void loop() {
  int raw = analogRead(EMG);
  env = env * 0.9 + raw * 0.1;
  int pwm = constrain(map(env, 60, 500, 0, 255), 0, 255);
  analogWrite(IN1, pwm); digitalWrite(IN2, LOW);
  Serial.println(pwm);
  delay(5);
}`;
function mk() { const w = new World(); w.addSubject(buildHuman()); w.subj.setScenario('curl', { load: 8, tempo: 3 }); return w; }
function exo(w, flip = false) {
  w.addDevice('battery', 'belt_b'); w.addDevice('mcu', 'belt_r'); w.addDevice('emg', 'R_biceps'); w.addDevice('driver', 'R_uarm'); w.addDevice('motor', 'R_j_elbow');
  for (const [a, b] of [['BAT1.+', 'MCU1.VIN'], ['BAT1.-', 'MCU1.GND'], ['BAT1.+', 'DRV1.VM'], ['BAT1.-', 'DRV1.GND'], ['EMG1.+', 'MCU1.5V'], ['EMG1.-', 'MCU1.GND'], ['EMG1.ENV', 'MCU1.A0'], ['MCU1.D5', 'DRV1.IN1'], ['MCU1.D6', 'DRV1.IN2'],
    ['DRV1.OUT1', flip ? 'M1.M-' : 'M1.M+'], ['DRV1.OUT2', flip ? 'M1.M+' : 'M1.M-']]) w.addWire(a, b);
  const r = w.upload(CODE); if (!r.ok) throw new Error(r.error + ' @' + r.line);
}
function measure(w, sec = 9, warm = 3) {
  const m = w.subj.mus, bi = m.index.R_BIC, br = m.index.R_BRA; let a = 0, met = 0, n = 0, imax = 0, tmax = 0;
  for (let k = 0; k < warm * 1000; k++) w.step();
  for (let k = 0; k < sec * 1000; k++) { w.step(); a += 0.5 * (m.act[bi] + m.act[br]); met += w.subj.metW; n++; const mt = w.device('M1'); if (mt) { imax = Math.max(imax, Math.abs(mt.s.i)); tmax = Math.max(tmax, Math.abs(mt.s.tau)); } }
  return { act: a / n, met: met / n, imax, tmax };
}
// 기준선
let w = mk(); const base = measure(w);
console.log(`baseline: elbow flexor act ${base.act.toFixed(3)}, met ${base.met.toFixed(0)} W`);
// 보조 장치
w = mk(); exo(w); const t0 = performance.now(); const as = measure(w); const el = performance.now() - t0;
const mcu = w.device('MCU1'), bat = w.device('BAT1'), emg = w.device('EMG1'), drv = w.device('DRV1');
console.log(`assist : elbow flexor act ${as.act.toFixed(3)}, met ${as.met.toFixed(0)} W, motor Imax ${as.imax.toFixed(2)} A, τmax ${as.tmax.toFixed(1)} N·m`);
console.log(`  mcu v5 ${mcu.s.v5.toFixed(2)} loop ${mcu.s.hz.toFixed(0)} Hz err ${mcu.s.err}; bat ${bat.s.v.toFixed(2)} V soc ${(bat.s.soc * 100).toFixed(2)}%; emg env ${emg.s.env.toFixed(2)} V; serial tail "${mcu.s.serial.trim().split('\n').slice(-3).join(',')}"; circuit n=${w.ck.n} factorizations=${w.ck.factorizations}`);
console.log(`  perf: ${(el / 12000 * 1000).toFixed(1)} µs/step`);
ok(as.act < base.act * 0.88, `EMG-driven elbow assist lowers flexor activation by ${((1 - as.act / base.act) * 100).toFixed(0)} %`);
ok(!mcu.s.err && mcu.s.running && mcu.s.hz > 100, 'firmware runs on the virtual MCU');
// 극성 반대 → 방해
w = mk(); exo(w, true); const rv = measure(w);
console.log(`reversed motor: act ${rv.act.toFixed(3)}, met ${rv.met.toFixed(0)} W`);
ok(rv.act > base.act * 1.05, 'reversed motor wiring makes the muscle work harder');
// 접지 누락 → 센서 신호가 안 들어옴
w = mk(); exo(w); w.removeWire(w.build.wires.find((x) => x.a === 'EMG1.-')); for (let k = 0; k < 2000; k++) w.step();
console.log('  EMG ground removed: emg.vs', w.device('EMG1').s.vs.toFixed(2), 'A0 V', w.pinVolt('MCU1.A0').toFixed(2));
ok(w.device('EMG1').s.vs < 1, 'sensor without ground return is unpowered');
// 단락 → 보호회로 차단
w = mk(); w.addDevice('battery', 'bench'); w.addWire('BAT1.+', 'BAT1.-'); for (let k = 0; k < 200; k++) w.step();
ok(w.device('BAT1').s.trip === 1, 'dead short trips battery protection: ' + w.device('BAT1').note);
// 11.1 V 를 5V 핀에 → MCU 손상
w = mk(); w.addDevice('battery', 'bench'); w.addDevice('mcu', 'bench'); w.addWire('BAT1.+', 'MCU1.5V'); w.addWire('BAT1.-', 'MCU1.GND'); for (let k = 0; k < 50; k++) w.step();
ok(!!w.device('MCU1').fault, 'overvoltage on 5V pin kills the MCU: ' + w.device('MCU1').fault);
// LED: 저항 없이 → 소손 / 저항 220Ω → 정상 전류
w = mk(); w.addDevice('supply', 'bench', { volt: 5, ilim: 2 }); w.addDevice('led', 'bench'); w.addWire('PSU1.+', 'LED1.A'); w.addWire('PSU1.-', 'LED1.K'); for (let k = 0; k < 300; k++) w.step();
ok(!!w.device('LED1').fault, 'LED without series resistor burns: ' + w.device('LED1').fault);
w = mk(); w.addDevice('supply', 'bench', { volt: 5, ilim: 2 }); w.addDevice('led', 'bench'); w.addDevice('res', 'bench', { ohm: 220 }); w.addWire('PSU1.+', 'R1.A'); w.addWire('R1.B', 'LED1.A'); w.addWire('PSU1.-', 'LED1.K'); for (let k = 0; k < 300; k++) w.step();
const iled = w.device('LED1').s.i; ok(Math.abs(iled - (5 - 1.9) / 228) < 0.0015 && !w.device('LED1').fault, `LED with 220 Ω: ${(iled * 1000).toFixed(2)} mA (expected ${((5 - 1.9) / 228 * 1000).toFixed(2)})`);
// RC 충전 시정수
w = mk(); w.addDevice('supply', 'bench', { volt: 5, ilim: 2 }); w.addDevice('res', 'bench', { ohm: 1000 }); w.addDevice('cap', 'bench', { uf: 100 }); w.addWire('PSU1.+', 'R1.A'); w.addWire('R1.B', 'C1.A'); w.addWire('C1.B', 'PSU1.-');
for (let k = 0; k < 100; k++) w.step(); const vc = w.device('C1').s.v; ok(Math.abs(vc - 5 * (1 - Math.exp(-1))) < 0.08, `RC charge after 1τ: ${vc.toFixed(3)} V (ideal ${(5 * (1 - Math.exp(-1))).toFixed(3)})`);
// 저장/불러오기 왕복
w = mk(); exo(w); const js = JSON.parse(JSON.stringify(w.serialize())); const w2 = mk(); w2.load(js); for (let k = 0; k < 1500; k++) w2.step();
ok(w2.build.devices.length === 5 && w2.build.wires.length === 11 && w2.mcu.s.running, 'save/load round trip');
