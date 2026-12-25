// examples.js — 예제 빌드, 코드 조각, 튜토리얼 단계
export const CODE = {
  blink: `// 13번 핀 LED 깜빡이기
void setup() {
  pinMode(13, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(13, HIGH);
  delay(500);
  digitalWrite(13, LOW);
  delay(500);
}
`,
  emg: `// 근전도(EMG) 비례 제어: 근육이 힘을 쓸수록 모터가 세게 돕는다
const int EMG = A0;   // EMG 센서 ENV
const int IN1 = 5;    // 드라이버 IN1 (굽힘 쪽)
const int IN2 = 6;    // 드라이버 IN2
const int REST = 60;  // 쉴 때 값
const int FULL = 500; // 최대로 볼 값
float env = 0;

void setup() {
  pinMode(IN1, OUTPUT);
  pinMode(IN2, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  int raw = analogRead(EMG);
  env = env * 0.9 + raw * 0.1;            // 저역 통과
  int pwm = map(env, REST, FULL, 0, 255);
  pwm = constrain(pwm, 0, 255);
  analogWrite(IN1, pwm);
  digitalWrite(IN2, LOW);
  Serial.print(raw); Serial.print(","); Serial.println(pwm);
  delay(5);
}
`,
  ems: `// 전기자극 세기를 천천히 올렸다 내린다
const int CTRL = 9;   // 자극기 CTRL (PWM = 세기)

void setup() {
  pinMode(CTRL, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  for (int i = 0; i <= 200; i += 4) {
    analogWrite(CTRL, i);
    Serial.println(i);
    delay(40);
  }
  delay(1500);
  for (int i = 200; i >= 0; i -= 4) {
    analogWrite(CTRL, i);
    delay(20);
  }
  delay(1500);
}
`,
  gait: `// 뒤꿈치 압력으로 보행 단계를 잡아 밀어내기 구간에 발목을 돕는다
const int FSR = A1;
const int IN1 = 5;
const int IN2 = 6;    // 이쪽이 발바닥굽힘(밀어내기)
unsigned long tStrike = 0;
float stride = 1100;  // 한 걸음 주기(ms), 걸으면서 갱신
bool onGround = false;

void setup() {
  pinMode(IN1, OUTPUT);
  pinMode(IN2, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  int f = analogRead(FSR);
  unsigned long now = millis();
  if (!onGround && f > 300) {             // 뒤꿈치 닿음
    onGround = true;
    if (tStrike > 0) stride = 0.8 * stride + 0.2 * (now - tStrike);
    tStrike = now;
  }
  if (onGround && f < 150) onGround = false;
  float phase = (now - tStrike) / stride; // 0..1
  int pwm = 0;
  if (phase > 0.30 && phase < 0.58) pwm = 230;
  digitalWrite(IN1, LOW);
  analogWrite(IN2, pwm);
  Serial.print(f); Serial.print(","); Serial.println(pwm);
  delay(2);
}
`,
  servo: `// 서보로 관절 각도 따라가기
#include <Servo.h>
Servo joint;

void setup() {
  joint.attach(9);
}

void loop() {
  for (int a = 40; a <= 140; a += 2) { joint.write(a); delay(20); }
  for (int a = 140; a >= 40; a -= 2) { joint.write(a); delay(20); }
}
`,
  imu: `// IMU 기울기 읽기
#include <MPU6050.h>
MPU6050 imu;

void setup() {
  Serial.begin(115200);
  if (imu.begin() != 0) Serial.println("IMU 연결 안 됨");
  imu.calcOffsets();
}

void loop() {
  imu.update();
  Serial.print(imu.getAngleX()); Serial.print(",");
  Serial.println(imu.getGyroX());
  delay(10);
}
`,
  dog: `// 뒷발이 땅에 닿아 있는 동안 무릎(슬관절) 폄을 돕는다
const int PAW = A1;
const int IN1 = 5;
const int IN2 = 6;    // 폄 쪽

void setup() {
  pinMode(IN1, OUTPUT);
  pinMode(IN2, OUTPUT);
}

void loop() {
  int f = analogRead(PAW);
  int pwm = f > 250 ? 170 : 0;
  digitalWrite(IN1, LOW);
  analogWrite(IN2, pwm);
  delay(2);
}
`,
  frog: `// 가변저항으로 자극 주파수를 바꾼다: 낮으면 단일 수축, 높으면 강축
const int OUT = 8;
const int KNOB = A0;

void setup() {
  pinMode(OUT, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int hz = map(analogRead(KNOB), 0, 1023, 1, 60);
  digitalWrite(OUT, HIGH);
  delay(2);
  digitalWrite(OUT, LOW);
  delay(1000 / hz - 2);
  Serial.println(hz);
}
`,
  flytrap: `// 3초 기다렸다가 전류를 흘려 포획엽을 닫는다
const int OUT = 7;

void setup() {
  pinMode(OUT, OUTPUT);
  delay(3000);
  digitalWrite(OUT, HIGH);
  delay(4000);
  digitalWrite(OUT, LOW);
}

void loop() {
}
`,
  water: `// 흙이 마르면 펌프를 잠깐 돌린다
const int SOIL = A0;
const int PUMP = 7;   // MOSFET 게이트
const int DRY = 600;  // 이 값보다 크면 건조

void setup() {
  pinMode(PUMP, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int v = analogRead(SOIL);
  Serial.println(v);
  if (v > DRY) {
    digitalWrite(PUMP, HIGH);
    delay(1500);
    digitalWrite(PUMP, LOW);
  }
  delay(500);
}
`,
};
export const SNIPPETS = [['blink', 'LED 깜빡이기'], ['emg', '근전도 비례 제어'], ['gait', '보행 단계 보조'], ['ems', '전기자극 세기'], ['servo', '서보 각도'], ['imu', 'IMU 읽기'], ['water', '자동 급수']];
const W = (list) => list.map(([a, b]) => ({ a, b }));
const POWER = [['BAT1.+', 'MCU1.VIN'], ['BAT1.-', 'MCU1.GND']];
export const EXAMPLES = [
  { id: 'exo_elbow', subject: 'human', label: '근전도 팔꿈치 보조', icon: 'curl', build: { scenario: 'curl', P: { load: 8, tempo: 3 }, code: CODE.emg,
    devices: [{ id: 'BAT1', type: 'battery', mount: 'belt_b', p: { kind: 'lipo', cells: 3, mah: 2200 } }, { id: 'MCU1', type: 'mcu', mount: 'belt_r', p: { usb: 0 } }, { id: 'EMG1', type: 'emg', mount: 'R_biceps', p: { gain: 3 } }, { id: 'DRV1', type: 'driver', mount: 'R_uarm', p: { ilim: 10 } }, { id: 'M1', type: 'motor', mount: 'R_j_elbow', p: { model: 'gm12', ratio: 0, mode: 'rigid' } }],
    wires: W([...POWER, ['BAT1.+', 'DRV1.VM'], ['BAT1.-', 'DRV1.GND'], ['EMG1.+', 'MCU1.5V'], ['EMG1.-', 'MCU1.GND'], ['EMG1.ENV', 'MCU1.A0'], ['MCU1.D5', 'DRV1.IN1'], ['MCU1.D6', 'DRV1.IN2'], ['DRV1.OUT1', 'M1.M+'], ['DRV1.OUT2', 'M1.M-']]) } },
  { id: 'ems_wrist', subject: 'human', label: '전기자극 손목 굽힘', icon: 'bolt', build: { scenario: 'relax', P: { rest: 1 }, code: CODE.ems,
    devices: [{ id: 'BAT1', type: 'battery', mount: 'belt_b', p: { kind: 'lipo', cells: 2, mah: 1500 } }, { id: 'MCU1', type: 'mcu', mount: 'belt_r', p: { usb: 0 } }, { id: 'EMS1', type: 'ems', mount: 'belt_f', p: { imax: 40, pw: 300, freq: 40 } }, { id: 'EL1', type: 'electrode', mount: 'R_fflex', p: { area: 25, dry: 0 } }, { id: 'EL2', type: 'electrode', mount: 'R_wristp', p: { area: 25, dry: 0 } }],
    wires: W([...POWER, ['BAT1.+', 'EMS1.VCC'], ['BAT1.-', 'EMS1.GND'], ['MCU1.D9', 'EMS1.CTRL'], ['EMS1.OUT+', 'EL1.E'], ['EMS1.OUT-', 'EL2.E']]) } },
  { id: 'ankle_walk', subject: 'human', label: '보행 발목 보조', icon: 'walk', build: { scenario: 'walk', P: { speed: 1.25, pack: 0 }, code: CODE.gait,
    devices: [{ id: 'BAT1', type: 'battery', mount: 'belt_b', p: { kind: 'lipo', cells: 6, mah: 2200 } }, { id: 'REG1', type: 'reg', mount: 'belt_b', p: { vout: 9, kind: 'buck', imax: 3 } }, { id: 'MCU1', type: 'mcu', mount: 'belt_r', p: { usb: 0 } }, { id: 'FSR1', type: 'fsr', mount: 'R_heel', p: { force: 0 } }, { id: 'R1', type: 'res', mount: 'bench', p: { ohm: 10000 } },
      { id: 'DRV1', type: 'driver', mount: 'R_shank', p: { ilim: 10 } }, { id: 'M1', type: 'motor', mount: 'R_j_ankle', p: { model: 'gm24', ratio: 0, mode: 'rigid' } }],
    wires: W([['BAT1.+', 'REG1.IN'], ['BAT1.-', 'REG1.GND'], ['REG1.OUT', 'MCU1.VIN'], ['BAT1.-', 'MCU1.GND'], ['BAT1.+', 'DRV1.VM'], ['BAT1.-', 'DRV1.GND'], ['MCU1.5V', 'FSR1.A'], ['FSR1.B', 'MCU1.A1'], ['FSR1.B', 'R1.A'], ['R1.B', 'MCU1.GND'], ['MCU1.D5', 'DRV1.IN1'], ['MCU1.D6', 'DRV1.IN2'], ['DRV1.OUT1', 'M1.M+'], ['DRV1.OUT2', 'M1.M-']]) } },
  { id: 'dog_stifle', subject: 'dog', label: '개 무릎 보조', icon: 'dog', build: { scenario: 'walk', P: { speed: 0.9 }, code: CODE.dog,
    devices: [{ id: 'BAT1', type: 'battery', mount: 'back', p: { kind: 'lipo', cells: 3, mah: 1300 } }, { id: 'MCU1', type: 'mcu', mount: 'croup', p: { usb: 0 } }, { id: 'FSR1', type: 'fsr', mount: 'RH_paw', p: { force: 0 } }, { id: 'R1', type: 'res', mount: 'bench', p: { ohm: 10000 } }, { id: 'DRV1', type: 'driver', mount: 'RH_thigh', p: { ilim: 6 } }, { id: 'M1', type: 'motor', mount: 'Rj_stifle', p: { model: 'gm12', ratio: 0, mode: 'rigid' } }],
    wires: W([...POWER, ['BAT1.+', 'DRV1.VM'], ['BAT1.-', 'DRV1.GND'], ['MCU1.5V', 'FSR1.A'], ['FSR1.B', 'MCU1.A1'], ['FSR1.B', 'R1.A'], ['R1.B', 'MCU1.GND'], ['MCU1.D5', 'DRV1.IN1'], ['MCU1.D6', 'DRV1.IN2'], ['DRV1.OUT1', 'M1.M+'], ['DRV1.OUT2', 'M1.M-']]) } },
  { id: 'frog_twitch', subject: 'frog', label: '신경 자극 수축', icon: 'frog', build: { scenario: 'prep', P: { fix: 0, load: 0 }, code: CODE.frog,
    devices: [{ id: 'MCU1', type: 'mcu', mount: 'bench', p: { usb: 1 } }, { id: 'EL1', type: 'electrode', mount: 'nerve', p: { area: 4, dry: 0 } }, { id: 'EL2', type: 'electrode', mount: 'thigh', p: { area: 4, dry: 0 } }, { id: 'VR1', type: 'pot', mount: 'bench', p: { kohm: 10, pos: 8 } }],
    wires: W([['MCU1.D8', 'EL1.E'], ['MCU1.GND', 'EL2.E'], ['MCU1.5V', 'VR1.A'], ['VR1.W', 'MCU1.A0'], ['VR1.B', 'MCU1.GND']]) } },
  { id: 'flytrap_zap', subject: 'flytrap', label: '전류로 포획엽 닫기', icon: 'flytrap', build: { scenario: 'grow', P: { speed: 1800 }, code: CODE.flytrap,
    devices: [{ id: 'MCU1', type: 'mcu', mount: 'bench', p: { usb: 1 } }, { id: 'EL1', type: 'electrode', mount: 'midrib', p: { area: 4, dry: 0 } }, { id: 'EL2', type: 'electrode', mount: 'lobe', p: { area: 4, dry: 0 } }],
    wires: W([['MCU1.D7', 'EL1.E'], ['MCU1.GND', 'EL2.E']]) } },
  { id: 'tomato_water', subject: 'tomato', label: '자동 급수', icon: 'drop', build: { scenario: 'grow', P: { speed: 600, wind: 0, room: 350 }, code: CODE.water,
    devices: [{ id: 'MCU1', type: 'mcu', mount: 'bench', p: { usb: 1 } }, { id: 'SOIL1', type: 'soil', mount: 'soil', p: {} }, { id: 'PMP1', type: 'pump', mount: 'soil', p: {} }, { id: 'Q1', type: 'nmos', mount: 'bench', p: {} }, { id: 'BAT1', type: 'battery', mount: 'bench', p: { kind: 'aa4', cells: 3, mah: 2200 } }],
    wires: W([['SOIL1.VCC', 'MCU1.5V'], ['SOIL1.GND', 'MCU1.GND'], ['SOIL1.AOUT', 'MCU1.A0'], ['MCU1.D7', 'Q1.G'], ['Q1.S', 'MCU1.GND'], ['BAT1.-', 'MCU1.GND'], ['BAT1.+', 'PMP1.+'], ['PMP1.-', 'Q1.D']]) } },
];

// 튜토리얼: 근전도로 구동하는 팔꿈치 보조 장치. 각 단계는 done(world) 로 완료를 판정하고, auto(world) 로 대신 해 줄 수 있다.
const has = (w, type, mount) => w.build.devices.some((d) => d.type === type && (!mount || d.mount === mount));
const link = (w, pairs) => pairs.every(([a, b]) => w.pinInfo(a) && w.pinInfo(b) && w.connected(a, b));
const ensure = (w, type, mount, p) => { if (!has(w, type)) w.addDevice(type, mount, p); else { const d = w.build.devices.find((x) => x.type === type); if (d.mount !== mount) w.setMount(d.id, mount); } };
const wire = (w, pairs) => { for (const [a, b] of pairs) if (w.pinInfo(a) && w.pinInfo(b) && !w.connected(a, b)) w.addWire(a, b); };
const T_PWR = [['BAT1.+', 'MCU1.VIN'], ['BAT1.-', 'MCU1.GND'], ['BAT1.+', 'DRV1.VM'], ['BAT1.-', 'DRV1.GND']], T_SEN = [['EMG1.+', 'MCU1.5V'], ['EMG1.-', 'MCU1.GND'], ['EMG1.ENV', 'MCU1.A0']], T_ACT = [['MCU1.D5', 'DRV1.IN1'], ['MCU1.D6', 'DRV1.IN2'], ['DRV1.OUT1', 'M1.M+'], ['DRV1.OUT2', 'M1.M-']];
const T_NEED = [{ type: 'battery' }, { type: 'mcu' }, { type: 'emg', mount: 'R_biceps' }, { type: 'driver' }, { type: 'motor', mount: 'R_j_elbow' }];
export const TUTORIAL = {
  id: 'exo_elbow', subject: 'human', label: '팔꿈치 보조 장치 만들기',
  steps: [
    { tab: 'exp', hint: '덤벨 컬 · 8 kg', target: '[data-sc="curl"]', done: (w) => w.active === 'human' && w.subj.scenario.id === 'curl' && w.subj.P.load >= 6, auto: (w) => { w.setActive('human'); w.subj.setScenario('curl', { load: 8, tempo: 3 }); } },
    { tab: 'meas', hint: '보조 없이 기준선 저장', target: '#btn-base', done: (w) => !!(w.base && w.base.valid), auto: (w) => w.saveBaseline(), ready: (w) => !!(w.avg && w.avg.valid) },
    { tab: 'parts', hint: '배터리 · MCU · EMG · 드라이버 · 모터', need: T_NEED, done: (w) => T_NEED.every((n) => has(w, n.type, n.mount)),
      auto: (w) => { ensure(w, 'battery', 'belt_b', { kind: 'lipo', cells: 3, mah: 2200 }); ensure(w, 'mcu', 'belt_r'); ensure(w, 'emg', 'R_biceps'); ensure(w, 'driver', 'R_uarm'); ensure(w, 'motor', 'R_j_elbow'); } },
    { tab: 'wire', hint: '전원선', pins: T_PWR, done: (w) => link(w, T_PWR), auto: (w) => wire(w, T_PWR) },
    { tab: 'wire', hint: '센서선', pins: T_SEN, done: (w) => link(w, T_SEN), auto: (w) => wire(w, T_SEN) },
    { tab: 'wire', hint: '구동선', pins: T_ACT, done: (w) => link(w, T_ACT), auto: (w) => wire(w, T_ACT) },
    { tab: 'code', hint: '코드 업로드', target: '#btn-upload', snippet: 'emg', done: (w) => { const m = w.mcu; return !!(m && m.s.vm && !m.s.err && /analogWrite/.test(m.s.code || '')); }, auto: (w) => w.upload(CODE.emg) },
    { tab: 'meas', hint: '이두근 활성도 비교', target: '#bio-list', look: true, done: (w) => { if (!w.base || !w.avg) return false; const i = w.subj.mus.index.R_BIC, j = w.subj.mus.index.R_BRA; return w.avg.valid && (w.avg.act[i] + w.avg.act[j]) < 0.92 * (w.base.act[i] + w.base.act[j]); }, auto: null },
  ],
};
