import { compile, VM, CompileError } from '../app/js/vm.js';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
function runSketch(src, ms = 200, hostExtra = {}) {
  let out = ''; const pins = {}; const log = [];
  const host = { pinMode() {}, digitalWrite(p, v) { pins[p] = v; log.push([p, v]); }, digitalRead: (p) => pins[p] || 0, analogRead: (p) => 512, analogWrite(p, v) { pins[p] = v; }, tone() {}, serialOut(s) { out += s; }, serialAvailable: () => 0, serialRead: () => -1, serialParse: () => 0,
    newObject(cls) { const o = { cls, v: 0, call(m, a) { if (m === 'attach') return 0; if (m === 'write') { o.v = a[0]; return 0; } if (m === 'read') return o.v; return undefined; } }; return o; }, ...hostExtra };
  const vm = new VM(compile(src), host);
  for (let t = 1; t <= ms; t++) vm.run(t * 1000);
  return { out, pins, vm, log };
}
// 1) 기본 산술·형·제어 흐름
let r = runSketch(`
#define N 5
const int LED = 13;
int fib(int n) { if (n < 2) return n; return fib(n - 1) + fib(n - 2); }
float avg(int a[], int n) { long s = 0; for (int i = 0; i < n; i++) s += a[i]; return (float)s / n; }
int data[N] = {3, 1, 4, 1, 5};
byte b = 250;
void setup() {
  Serial.begin(115200);
  Serial.println(7 / 2);          // 3
  Serial.println(7 / 2.0);        // 3.50
  Serial.println(fib(10));        // 55
  Serial.println(avg(data, N));   // 2.80
  b += 10; Serial.println(b);     // 4
  int x = 0; for (int i = 0; i < 10; i++) { if (i == 3) continue; if (i == 7) break; x += i; } Serial.println(x); // 0+1+2+4+5+6 = 18
  int k = 2; switch (k) { case 1: Serial.println("one"); break; case 2: Serial.println("two"); case 3: Serial.println("three"); break; default: Serial.println("def"); }
  switch (9) { case 1: Serial.println("x"); break; default: Serial.println("dflt"); }
  Serial.println(map(512, 0, 1023, 0, 255));  // 127
  Serial.println(constrain(300, 0, 255));
  Serial.println((int)3.99);
  Serial.println(sizeof(data) / sizeof(data[0]));
  int w = 0; while (w < 3) w++; do { w += 10; } while (w < 30); Serial.println(w); // 33
  bool f = (3 > 2) && !(1 == 2) || 0; Serial.println(f);
  Serial.println(1 << 4 | 3);     // 19
  Serial.println(5 % 3);
  float m[2][2] = {{1, 2}, {3, 4}}; m[1][0] += 0.5; Serial.println(m[1][0]); // 3.50
  String s = "v="; s += 12; Serial.println(s + "!");
  unsigned long t0 = millis(); delay(20); Serial.println(millis() - t0); // 20
  int q = 5; q++; ++q; q--; Serial.println(q); Serial.println(q++ + 1); Serial.println(q); // 6, 7, 7
  Serial.println(q > 3 ? 100 : 200);
  data[2]++; data[0] += data[4]; Serial.println(data[0] + data[2]); // 8 + 5 = 13
  Serial.print("hex "); Serial.println(255, HEX);
  Serial.println(sqrt(16.0));
}
void loop() { static int c = 0; c++; digitalWrite(LED, c % 2); delay(10); }
`, 300);
const exp = ['3', '3.50', '55', '2.80', '4', '18', 'two', 'three', 'dflt', '127', '255', '3', '5', '33', '1', '19', '2', '3.50', 'v=12!', '20', '6', '7', '7', '100', '13', 'hex FF', '4.00'];
const got = r.out.trim().split('\n');
ok(JSON.stringify(got) === JSON.stringify(exp), 'language semantics' + (JSON.stringify(got) === JSON.stringify(exp) ? '' : '\n  got ' + JSON.stringify(got) + '\n  exp ' + JSON.stringify(exp)));
ok(r.log.length >= 20 && r.log.length <= 30, `loop with delay(10) toggles ~ every 10ms: ${r.log.length} toggles in ~270ms`);
// 2) 실행 시간 회계: analogRead 112µs → 루프 주기
r = runSketch(`int v; void setup(){} void loop(){ v = analogRead(A0); analogWrite(5, v / 4); }`, 100);
console.log('  loops/100ms =', r.vm.loops, '(≈', (100000 / r.vm.loops).toFixed(0), 'µs/loop), pwm =', r.pins[5]);
ok(r.vm.loops > 600 && r.vm.loops < 900 && r.pins[5] === 128, 'timing model & integer division');
// 3) 무한 루프도 멈추지 않는다
r = runSketch(`void setup(){ while(1){} } void loop(){}`, 50); ok(!r.vm.error, 'infinite loop is preempted');
// 4) 오류 보고
for (const [src, pat] of [[`void setup(){ int x = ; } void loop(){}`, /식이 필요/], [`void setup(){ y = 3; } void loop(){}`, /선언되지/], [`void loop(){}`, /setup/], [`int *p; void setup(){} void loop(){}`, /포인터/], [`void setup(){ foo(); } void loop(){}`, /찾을 수 없/]]) {
  let e = null; try { compile(src); } catch (x) { e = x; }
  ok(e instanceof CompileError && pat.test(e.message), `compile error: ${e && e.message} (line ${e && e.line})`);
}
r = runSketch(`int a[3]; void setup(){ a[5] = 1; } void loop(){}`, 10); ok(r.vm.error && /범위/.test(r.vm.error.message), 'runtime bounds error: ' + (r.vm.error && r.vm.error.message + ' @' + r.vm.error.line));
// 5) Servo 객체
r = runSketch(`#include <Servo.h>\nServo s; int pos = 0;\nvoid setup(){ s.attach(9); }\nvoid loop(){ for (pos = 0; pos <= 180; pos += 30) { s.write(pos); delay(5); } Serial.println(s.read()); delay(1000); }`, 100);
ok(r.out.trim() === '180', 'Servo object: ' + r.out.trim());
// 성능
const src = `float x = 0; void setup(){} void loop(){ for (int i = 0; i < 50; i++) { x = x * 0.99 + sin(i * 0.1) * 0.01; } }`;
const vm = new VM(compile(src), { pinMode() {}, digitalWrite() {}, serialOut() {} });
const t0 = performance.now(); for (let t = 1; t <= 20000; t++) vm.run(t * 1000); const el = performance.now() - t0;
console.log(`perf: ${(vm.ops / el / 1000).toFixed(1)} M ops/s host; ${(el / 20000 * 1000).toFixed(1)} µs per 1ms sim step`);
