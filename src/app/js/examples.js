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
  finger: `// 여섯 번째 손가락: 엄지발가락을 누르는 만큼 손가락이 오므라든다
#include <Servo.h>
Servo base;
Servo tip;
const int TOE_R = A0;    // 오른발 압력 센서 → 뿌리 이음
const int TOE_L = A1;    // 왼발 압력 센서 → 끝 이음
const float SLEW = 1.2;  // 한 번(10 ms)에 움직이는 최대 각도 → 120 °/s
float a = 5;
float b = 5;

float follow(float now, float goal) {
  if (goal > now + SLEW) return now + SLEW;
  if (goal < now - SLEW) return now - SLEW;
  return goal;
}

void setup() {
  base.attach(9);
  tip.attach(10);
  base.write(5);
  tip.write(5);
  Serial.begin(115200);
}

void loop() {
  int r = analogRead(TOE_R);
  int l = analogRead(TOE_L);
  float ga = constrain(map(r, 200, 780, 5, 124), 5, 124);
  float gb = constrain(map(l, 200, 780, 5, 85), 5, 85);
  a = follow(a, ga);
  b = follow(b, gb);
  base.write(a);
  tip.write(b);
  Serial.print(a); Serial.print(","); Serial.println(b);
  delay(10);
}
`,
  struts: `// 척추 옆 지지대: 로드셀이 재는 힘이 목표에 오도록 액추에이터 길이를 조절한다(힘 제어)
const int LC_R = A0;      // 오른쪽 로드셀
const int LC_L = A1;      // 왼쪽 로드셀
const int R_OUT = 5;      // 오른쪽 드라이버 IN1(늘림)
const int R_IN = 6;       //                IN2(줄임)
const int L_OUT = 9;
const int L_IN = 10;
const float TARGET = 98;   // 지지대 하나가 받칠 힘 [N]
const float KP = 9;         // 오차 1 N 당 PWM
const float DEAD = 12;       // 이 안에서는 멈춤(떨림 방지)

float newton(int pin) {            // 로드셀(±200 N): 가운데 512 = 0 N
  return (analogRead(pin) - 512) * 400.0 / 1023.0;
}

void drive(int pinOut, int pinIn, float err) {
  int pwm = constrain(abs(err) * KP, 0, 255);
  if (abs(err) < DEAD) pwm = 0;
  if (err > 0) { analogWrite(pinOut, pwm); analogWrite(pinIn, 0); }   // 힘이 모자라면 늘린다
  else { analogWrite(pinOut, 0); analogWrite(pinIn, pwm); }
}

void setup() {
  pinMode(R_OUT, OUTPUT); pinMode(R_IN, OUTPUT);
  pinMode(L_OUT, OUTPUT); pinMode(L_IN, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  float fr = newton(LC_R);
  float fl = newton(LC_L);
  drive(R_OUT, R_IN, TARGET - fr);
  drive(L_OUT, L_IN, TARGET - fl);
  Serial.print(fr); Serial.print(","); Serial.println(fl);
  delay(5);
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
export const SNIPPETS = [['blink', 'LED 깜빡이기'], ['emg', '근전도 비례 제어'], ['gait', '보행 단계 보조'], ['ems', '전기자극 세기'], ['servo', '서보 각도'], ['finger', '여섯 번째 손가락'], ['struts', '지지대 힘 제어'], ['imu', 'IMU 읽기'], ['water', '자동 급수']];
const W = (list) => list.map(([a, b]) => ({ a, b }));
// 기구 견본. 좌표는 붙인 자리 기준(옆, 길이 방향, 바깥) [m], 각도는 도
export const MECHS = {
  // 여섯 번째 손가락: 손날에 받침을 붙이고 경첩 두 마디를 잇는다(Third Thumb 방식의 2자유도). 시험 물체는 테니스공 크기.
  finger: { label: '여섯 번째 손가락', icon: 'finger', subject: 'human', flat: true, mech: { // flat: 한 자리에 붙는 기구라 평지(조립대)에 세워 둘 수 있다
    links: [
      { id: 'base', name: '받침', parent: 'body:R_ulnar', joint: 'fixed', dir: '+z', rot: [0, -90, 0], shape: 'bar', dims: [0.026, 0.012, 0.02], mat: 'pla', pos: [0, 0, -0.002] },
      { id: 'f1', name: '첫마디', parent: 'link:base', joint: 'hinge', axis: 'x', dir: '+y', shape: 'bar', dims: [0.02, 0.06, 0.012], mat: 'tpu', lim: [0, 130], q0: 5 },
      { id: 'f2', name: '끝마디', parent: 'link:f1', joint: 'hinge', axis: 'x', dir: '+y', shape: 'bar', dims: [0.022, 0.055, 0.011], mat: 'tpu', lim: [0, 100], q0: 5 }],
    elems: [], objects: [{ id: 'ball', name: '공', shape: 'ball', dims: [0.064], mass: 0.06, at: 'R_palm', mu: 0.8 }] } },
  // 척추 옆 지지대: 골반 벨트와 등판 사이에 스프링이 든 지지대 둘. 짐의 무게를 어깨·척추 대신 골반으로 보낸다.
  struts: { label: '척추 옆 지지대', icon: 'strut', subject: 'human', mech: {
    links: [
      { id: 'belt', name: '골반 받침', parent: 'body:belt_b', joint: 'fixed', dir: '+x', shape: 'bar', dims: [0.03, 0.17, 0.008], mat: 'alu', pos: [-0.085, 0, 0.066] },
      { id: 'yoke', name: '등판', parent: 'body:back', joint: 'fixed', dir: '+x', shape: 'bar', dims: [0.03, 0.17, 0.008], mat: 'alu', pos: [-0.085, 0, 0.066] }],
    elems: [
      { id: 'stR', name: '오른 지지대', kind: 'strut', a: { ref: 'body:R_para_p', pos: [0, 0, 0.07] }, b: { ref: 'body:R_para_t', pos: [0, 0, 0.07] }, k: 3000, c: 30, pre: 0 },
      { id: 'stL', name: '왼 지지대', kind: 'strut', a: { ref: 'body:L_para_p', pos: [0, 0, 0.07] }, b: { ref: 'body:L_para_t', pos: [0, 0, 0.07] }, k: 3000, c: 30, pre: 0 }],
    objects: [] } },
};
const mechOf = (k) => JSON.parse(JSON.stringify(MECHS[k].mech));
const F_DEV = [{ id: 'BAT1', type: 'battery', mount: 'R_uarm', p: { kind: 'lipo', cells: 2, mah: 1000 } }, { id: 'REG1', type: 'reg', mount: 'R_uarm', p: { vout: 6, kind: 'buck', imax: 3 } }, { id: 'MCU1', type: 'mcu', mount: 'R_farm', p: { usb: 0 } },
  { id: 'SV1', type: 'servo', mount: 'J:f1', p: { model: 'micro', center: 90, dir: 0 } }, { id: 'SV2', type: 'servo', mount: 'J:f2', p: { model: 'micro', center: 90, dir: 0 } },
  { id: 'FSR1', type: 'fsr', mount: 'R_toe', p: { force: 0 } }, { id: 'FSR2', type: 'fsr', mount: 'L_toe', p: { force: 0 } }, { id: 'R1', type: 'res', mount: 'R_farm', p: { ohm: 10000 } }, { id: 'R2', type: 'res', mount: 'R_farm', p: { ohm: 10000 } }];
const F_PWR = [['BAT1.+', 'MCU1.VIN'], ['BAT1.-', 'MCU1.GND'], ['BAT1.+', 'REG1.IN'], ['BAT1.-', 'REG1.GND'], ['REG1.OUT', 'SV1.V+'], ['REG1.OUT', 'SV2.V+'], ['BAT1.-', 'SV1.GND'], ['BAT1.-', 'SV2.GND']];
const F_SEN = [['MCU1.5V', 'FSR1.A'], ['FSR1.B', 'MCU1.A0'], ['FSR1.B', 'R1.A'], ['R1.B', 'MCU1.GND'], ['MCU1.5V', 'FSR2.A'], ['FSR2.B', 'MCU1.A1'], ['FSR2.B', 'R2.A'], ['R2.B', 'MCU1.GND']];
const F_ACT = [['MCU1.D9', 'SV1.SIG'], ['MCU1.D10', 'SV2.SIG']];
const S_DEV = [{ id: 'BAT1', type: 'battery', mount: 'belt_b', p: { kind: 'lipo', cells: 3, mah: 2200 } }, { id: 'MCU1', type: 'mcu', mount: 'belt_r', p: { usb: 0 } }, { id: 'DRV1', type: 'driver', mount: 'K:belt', p: { ilim: 5 } }, { id: 'DRV2', type: 'driver', mount: 'K:belt', p: { ilim: 5 } },
  { id: 'LA1', type: 'linact', mount: 'E:stR', p: { model: 'mid', home: 10, load: 0 } }, { id: 'LA2', type: 'linact', mount: 'E:stL', p: { model: 'mid', home: 10, load: 0 } }, { id: 'LC1', type: 'loadcell', mount: 'E:stR', p: { range: 200, force: 0 } }, { id: 'LC2', type: 'loadcell', mount: 'E:stL', p: { range: 200, force: 0 } }];
const S_PWR = [['BAT1.+', 'MCU1.VIN'], ['BAT1.-', 'MCU1.GND'], ['BAT1.+', 'DRV1.VM'], ['BAT1.-', 'DRV1.GND'], ['BAT1.+', 'DRV2.VM'], ['BAT1.-', 'DRV2.GND']];
const S_SEN = [['MCU1.5V', 'LC1.VCC'], ['MCU1.GND', 'LC1.GND'], ['LC1.OUT', 'MCU1.A0'], ['MCU1.5V', 'LC2.VCC'], ['MCU1.GND', 'LC2.GND'], ['LC2.OUT', 'MCU1.A1']];
const S_ACT = [['MCU1.D5', 'DRV1.IN1'], ['MCU1.D6', 'DRV1.IN2'], ['DRV1.OUT1', 'LA1.M+'], ['DRV1.OUT2', 'LA1.M-'], ['MCU1.D9', 'DRV2.IN1'], ['MCU1.D10', 'DRV2.IN2'], ['DRV2.OUT1', 'LA2.M+'], ['DRV2.OUT2', 'LA2.M-']];
const POWER = [['BAT1.+', 'MCU1.VIN'], ['BAT1.-', 'MCU1.GND']];
export const EXAMPLES = [
  { id: 'sixth_finger', subject: 'human', label: '여섯 번째 손가락', icon: 'finger', build: { scenario: 'grip', P: { tempo: 9, press: 14, flip: 1 }, code: CODE.finger, mech: mechOf('finger'), devices: F_DEV, wires: W([...F_PWR, ...F_SEN, ...F_ACT]) } },
  { id: 'spine_struts', subject: 'human', label: '척추 옆 지지대', icon: 'strut', build: { scenario: 'walk', P: { speed: 1.25, pack: 20 }, code: CODE.struts, mech: mechOf('struts'), devices: S_DEV, wires: W([...S_PWR, ...S_SEN, ...S_ACT]) } },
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
// 단계의 spec: 그 단계에서 부품을 고르면 이 설계값(모델·정격)과 자리(전원·보드류)가 그대로 들어간다
const T_DEV = [{ type: 'battery', mount: 'belt_b', p: { kind: 'lipo', cells: 3, mah: 2200 } }, { type: 'mcu', mount: 'belt_r' }, { type: 'emg', mount: 'R_biceps' }, { type: 'driver', mount: 'R_uarm' }, { type: 'motor', mount: 'R_j_elbow' }];
/** 여러 개가 필요한 부품까지 맞춰 놓는다. list: [{id, type, mount, p}] */
const ensureAll = (w, list) => { for (const n of list) { const d = w.build.devices.find((x) => x.id === n.id) || w.addDevice(n.type, n.mount, n.p, n.id); if (d.mount !== n.mount) w.setMount(d.id, n.mount); for (const k in n.p || {}) if (d.p[k] !== n.p[k]) w.setParam(d.id, k, n.p[k]); } };
/** 튜토리얼에서 자리를 묻지 않고 설계대로 바로 다는 부품(전원·보드류). 센서·구동기는 달 자리를 직접 누르게 한다. */
export const autoMount = (type) => /^(battery|mcu|reg|driver|res)$/.test(type);
const needOf = (list) => list.map((n) => (n.mount === 'bench' || autoMount(n.type) ? { type: n.type } : { type: n.type, mount: n.mount }));
const hasAll = (w, need) => { const pool = w.build.devices.slice(); for (const n of need) { const i = pool.findIndex((d) => d.type === n.type && (!n.mount || d.mount === n.mount)); if (i < 0) return false; pool.splice(i, 1); } return true; };
const ms = (w) => w.subj.mech, obj0 = (w) => (ms(w) && ms(w).objs[0]) || null, act2 = (a, w, nm) => a[w.subj.mus.index['R_' + nm]] + a[w.subj.mus.index['L_' + nm]];
const F_NEED = needOf(F_DEV), S_NEED = needOf(S_DEV);
export const TUTORIALS = [
  { id: 'exo_elbow', subject: 'human', label: '팔꿈치 보조 장치', icon: 'curl',
    steps: [
      { tab: 'exp', hint: '덤벨 컬 · 8 kg', target: '[data-sc="curl"]', sc: ['curl', { load: 8, tempo: 3 }], done: (w) => w.active === 'human' && w.subj.scenario.id === 'curl' && w.subj.P.load >= 6, auto: (w) => { w.setActive('human'); w.subj.setScenario('curl', { load: 8, tempo: 3 }); } },
      { tab: 'meas', hint: '보조 없이 기준선 저장', target: '#btn-base', done: (w) => !!(w.base && w.base.valid), auto: (w) => w.saveBaseline(), ready: (w) => !!(w.avg && w.avg.valid) },
      { tab: 'parts', hint: '배터리 · MCU · EMG · 드라이버 · 모터', need: T_NEED, spec: T_DEV, done: (w) => T_NEED.every((n) => has(w, n.type, n.mount)),
        auto: (w) => { ensure(w, 'battery', 'belt_b', { kind: 'lipo', cells: 3, mah: 2200 }); ensure(w, 'mcu', 'belt_r'); ensure(w, 'emg', 'R_biceps'); ensure(w, 'driver', 'R_uarm'); ensure(w, 'motor', 'R_j_elbow'); } },
      { tab: 'wire', hint: '전원선', pins: T_PWR, done: (w) => link(w, T_PWR), auto: (w) => wire(w, T_PWR) },
      { tab: 'wire', hint: '센서선', pins: T_SEN, done: (w) => link(w, T_SEN), auto: (w) => wire(w, T_SEN) },
      { tab: 'wire', hint: '구동선', pins: T_ACT, done: (w) => link(w, T_ACT), auto: (w) => wire(w, T_ACT) },
      { tab: 'code', hint: '코드 업로드', target: '#btn-upload', snippet: 'emg', mark: /analogWrite/, done: (w) => { const m = w.mcu; return !!(m && m.s.vm && !m.s.err && /analogWrite/.test(m.s.code || '')); }, auto: (w) => w.upload(CODE.emg) },
      { tab: 'meas', hint: '이두근 활성도 비교', target: '#bio-list', look: true, done: (w) => { if (!w.base || !w.avg) return false; const i = w.subj.mus.index.R_BIC, j = w.subj.mus.index.R_BRA; return w.avg.valid && (w.avg.act[i] + w.avg.act[j]) < 0.92 * (w.base.act[i] + w.base.act[j]); }, auto: null },
    ] },
  { id: 'sixth_finger', subject: 'human', label: '여섯 번째 손가락', icon: 'finger',
    steps: [
      { tab: 'exp', hint: '쥐고 뒤집기', target: '[data-sc="grip"]', sc: ['grip', { tempo: 9, press: 14, flip: 1 }], done: (w) => w.active === 'human' && w.subj.scenario.id === 'grip', auto: (w) => { w.setActive('human'); w.subj.setScenario('grip', { tempo: 9, press: 14, flip: 1 }); } },
      { tab: 'model', hint: '손가락 뼈대와 공 넣기', target: '[data-preset="finger"]', done: (w) => { const c = ms(w); return !!c && c.links.filter((l) => l.dof >= 0).length >= 2 && c.objs.length >= 1; }, auto: (w) => w.setMech(mechOf('finger')) },
      { tab: 'meas', hint: '맨손으로는 떨어뜨린다', target: '#tiles', look: true, done: (w) => { const o = obj0(w); return !!o && o.drops >= 1; }, auto: null },
      { tab: 'parts', hint: '배터리 · 레귤레이터 · MCU · 서보 2 · 압력 센서 2 · 저항 2', need: F_NEED, spec: F_DEV, done: (w) => hasAll(w, F_NEED), auto: (w) => ensureAll(w, F_DEV) },
      { tab: 'wire', hint: '전원선', pins: F_PWR, done: (w) => link(w, F_PWR), auto: (w) => wire(w, F_PWR) },
      { tab: 'wire', hint: '발가락 센서선', pins: F_SEN, done: (w) => link(w, F_SEN), auto: (w) => wire(w, F_SEN) },
      { tab: 'wire', hint: '서보 신호선', pins: F_ACT, done: (w) => link(w, F_ACT), auto: (w) => wire(w, F_ACT) },
      { tab: 'code', hint: '코드 업로드', target: '#btn-upload', snippet: 'finger', mark: /Servo/, done: (w) => { const m = w.mcu; return !!(m && m.s.vm && !m.s.err && /Servo/.test(m.s.code || '')); }, auto: (w) => { const o = obj0(w); if (o) { o.drops = 0; o.carried = 0; } return w.upload(CODE.finger); } },
      { tab: 'meas', hint: '뒤집어도 쥐고 있다', target: '#tiles', look: true, done: (w) => { const o = obj0(w), m = w.mcu; return !!o && !!m && !!m.s.vm && o.carried >= 1; }, auto: null },
    ] },
  { id: 'spine_struts', subject: 'human', label: '척추 옆 지지대', icon: 'strut',
    steps: [
      { tab: 'exp', hint: '트레드밀 보행 · 배낭 20 kg', target: '[data-sc="walk"]', sc: ['walk', { speed: 1.25, pack: 20 }], done: (w) => w.active === 'human' && w.subj.scenario.id === 'walk' && w.subj.P.pack >= 15, auto: (w) => { w.setActive('human'); w.subj.setScenario('walk', { speed: 1.25, pack: 20 }); } },
      { tab: 'meas', hint: '보조 없이 기준선 저장', target: '#btn-base', done: (w) => !!(w.base && w.base.valid), auto: (w) => w.saveBaseline(), ready: (w) => !!(w.avg && w.avg.valid) },
      { tab: 'model', hint: '지지대 뼈대 넣기', target: '[data-preset="struts"]', done: (w) => { const c = ms(w); return !!c && c.elems.filter((e) => e.kind === 'strut').length >= 2; }, auto: (w) => { const b = w.base; w.setMech(mechOf('struts')); w.base = b; } },
      { tab: 'parts', hint: '배터리 · MCU · 드라이버 2 · 액추에이터 2 · 로드셀 2', need: S_NEED, spec: S_DEV, done: (w) => hasAll(w, S_NEED), auto: (w) => ensureAll(w, S_DEV) },
      { tab: 'wire', hint: '전원선', pins: S_PWR, done: (w) => link(w, S_PWR), auto: (w) => wire(w, S_PWR) },
      { tab: 'wire', hint: '로드셀 신호선', pins: S_SEN, done: (w) => link(w, S_SEN), auto: (w) => wire(w, S_SEN) },
      { tab: 'wire', hint: '구동선', pins: S_ACT, done: (w) => link(w, S_ACT), auto: (w) => wire(w, S_ACT) },
      { tab: 'code', hint: '코드 업로드', target: '#btn-upload', snippet: 'struts', mark: /TARGET/, done: (w) => { const m = w.mcu; return !!(m && m.s.vm && !m.s.err && /TARGET/.test(m.s.code || '')); }, auto: (w) => w.upload(CODE.struts) },
      { tab: 'meas', hint: '허리 압박력 · 복근 비교', target: '#tiles', look: true, done: (w) => { const a = w.avg, b = w.base; if (!a || !b || !a.valid || !b.spine) return false; return a.spine < 0.9 * b.spine && act2(a.act, w, 'RA') < 0.8 * act2(b.act, w, 'RA'); }, auto: null },
    ] },
];
export const TUTORIAL = TUTORIALS[0];
