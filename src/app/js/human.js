// human.js — 사람 근골격 모델 (36 자유도, 근육 70개) + 실험 시나리오
// 인체 측정: Winter(2009) 분절 길이·질량 비율. 근육 최대 힘/최적 섬유 길이: Holzbaur(2005), Delp(1990) 계열 값을
// 기능 그룹으로 묶어 사용. 모멘트암은 문헌 대표값(관절각 다항식).
import { MskSubject, D2R, clamp, smooth } from './bio.js';
import { SURF, CONTACT, HAND, HAND_CUP } from './human_surf.js';

export const SEG = {
  pelvis: 'root_rz', torso: 'lum_rot', head: 'neck_rot',
  r_humerus: 'r_sh_rot', r_forearm: 'r_prosup', r_hand: 'r_wrist_dev', r_femur: 'r_hip_rot', r_tibia: 'r_knee', r_foot: 'r_ankle',
  l_humerus: 'l_sh_rot', l_forearm: 'l_prosup', l_hand: 'l_wrist_dev', l_femur: 'l_hip_rot', l_tibia: 'l_knee', l_foot: 'l_ankle',
};

// 근육 표: [이름, 표시명, Fmax(N), l0(m), 건순응 κ, 속근비율, 모멘트암[[자유도, c0, c1, c2, 기준각°]], 피로부위]
// 모멘트암 r(q) = c0 + c1 q + c2 q² (m, q rad). 부호는 해당 자유도의 + 방향 토크.
const LIMB_MUS = [
  ['DELT_ANT', '삼각근 전면', 1300, 0.11, 0.7, 0.55, [['sh_flex', 0.035, 0, 0, 40], ['sh_abd', 0.015, 0, 0, 30], ['sh_rot', 0.008, 0, 0, 0]], 'sh'],
  ['DELT_MID', '삼각근 중간', 1300, 0.11, 0.7, 0.55, [['sh_abd', 0.03, 0, 0, 40], ['sh_flex', 0.005, 0, 0, 20]], 'sh'],
  ['DELT_POST', '삼각근 후면', 600, 0.13, 0.7, 0.5, [['sh_flex', -0.03, 0, 0, 20], ['sh_abd', 0.005, 0, 0, 30], ['sh_rot', -0.01, 0, 0, 0]], 'sh'],
  ['PEC_MAJ', '대흉근', 1270, 0.15, 0.7, 0.55, [['sh_flex', 0.025, 0, 0, 30], ['sh_abd', -0.035, 0, 0, 30], ['sh_rot', 0.02, 0, 0, 0]], 'sh'],
  ['LAT', '광배근', 1060, 0.25, 0.7, 0.5, [['sh_flex', -0.045, 0, 0, 40], ['sh_abd', -0.04, 0, 0, 30], ['sh_rot', 0.015, 0, 0, 0]], 'sh'],
  ['SUPRA', '극상근', 487, 0.068, 0.7, 0.45, [['sh_abd', 0.02, 0, 0, 20]], 'sh'],
  ['INFRA', '극하근·소원근', 1560, 0.075, 0.7, 0.45, [['sh_rot', -0.022, 0, 0, 0]], 'sh'],
  ['SUBSCAP', '견갑하근', 1377, 0.087, 0.7, 0.45, [['sh_rot', 0.02, 0, 0, 0]], 'sh'],
  ['BIC', '이두근', 1060, 0.125, 0.7, 0.55, [['elbow', 0.02, 0.035714, -0.012755, 80], ['sh_flex', 0.01, 0, 0, 20], ['prosup', -0.01, 0, 0, 60]], 'el'],
  ['BRA', '상완근', 987, 0.086, 0.7, 0.45, [['elbow', 0.012, 0.01429, -0.0051, 80]], 'el'],
  ['BRD', '상완요골근', 262, 0.17, 0.7, 0.55, [['elbow', 0.02, 0.05, -0.015625, 80]], 'el'],
  ['TRI', '삼두근', 2047, 0.12, 0.7, 0.6, [['elbow', -0.022, 0, 0, 85], ['sh_flex', -0.008, 0, 0, 20]], 'el'],
  ['PRON', '회내근', 650, 0.05, 0.7, 0.5, [['prosup', 0.012, 0, 0, 85], ['elbow', 0.005, 0, 0, 80]], 'hand'],
  ['SUP', '회외근', 476, 0.035, 0.7, 0.5, [['prosup', -0.012, 0, 0, 85]], 'hand'],
  ['FCR', '요측 손목굽힘근', 400, 0.06, 0.7, 0.5, [['wrist_flex', 0.015, 0, 0, 0], ['wrist_dev', 0.01, 0, 0, 0]], 'hand'],
  ['FCU', '척측 손목굽힘근', 400, 0.05, 0.7, 0.5, [['wrist_flex', 0.015, 0, 0, 0], ['wrist_dev', -0.015, 0, 0, 0]], 'hand'],
  ['ECR', '요측 손목폄근', 450, 0.07, 0.7, 0.5, [['wrist_flex', -0.012, 0, 0, 0], ['wrist_dev', 0.015, 0, 0, 0]], 'hand'],
  ['ECU', '척측 손목폄근', 250, 0.06, 0.7, 0.5, [['wrist_flex', -0.008, 0, 0, 0], ['wrist_dev', -0.02, 0, 0, 0]], 'hand'],
  ['GMAX', '대둔근', 1950, 0.145, 0.7, 0.5, [['hip_flex', -0.05, 0, 0, 45], ['hip_rot', -0.02, 0, 0, 0]], 'hip'],
  ['GMED', '중둔근', 2800, 0.068, 0.7, 0.45, [['hip_add', -0.045, 0, 0, 0], ['hip_rot', 0.01, 0, 0, 0]], 'hip'],
  ['ILIOPSOAS', '장요근', 2500, 0.105, 0.7, 0.5, [['hip_flex', 0.04, 0, 0, 10]], 'hip'],
  ['ADD', '내전근', 3000, 0.11, 0.7, 0.5, [['hip_add', 0.045, 0, 0, 0], ['hip_flex', 0.008, 0, 0, 20]], 'hip'],
  ['HIP_ER', '고관절 외회전근', 1200, 0.04, 0.7, 0.5, [['hip_rot', -0.03, 0, 0, 0]], 'hip'],
  ['HIP_IR', '대퇴근막장근', 800, 0.095, 0.7, 0.5, [['hip_rot', 0.03, 0, 0, 0], ['hip_flex', 0.01, 0, 0, 10], ['hip_add', -0.02, 0, 0, 0]], 'hip'],
  ['RF', '대퇴직근', 1169, 0.084, 0.6, 0.6, [['hip_flex', 0.04, 0, 0, 10], ['knee', -0.042, 0, 0, 60]], 'knee'],
  ['VAS', '광근', 4530, 0.09, 0.6, 0.5, [['knee', -0.042, 0, 0, 65]], 'knee'],
  ['HAM', '햄스트링', 2594, 0.1, 0.7, 0.5, [['hip_flex', -0.06, 0, 0, 45], ['knee', 0.035, 0, 0, 30]], 'knee'],
  ['BFSH', '대퇴이두 단두', 804, 0.11, 0.7, 0.5, [['knee', 0.03, 0, 0, 40]], 'knee'],
  ['GAS', '비복근', 1600, 0.055, 0.5, 0.5, [['knee', 0.02, 0, 0, 10], ['ankle', -0.05, 0, 0, 5]], 'ankle'],
  ['SOL', '가자미근', 3000, 0.045, 0.5, 0.2, [['ankle', -0.048, 0, 0, 10]], 'ankle'],
  ['TA', '전경골근', 1200, 0.085, 0.7, 0.3, [['ankle', 0.04, 0, 0, -8]], 'ankle'],
];
const FAT = { sh: [0.0182, 0.00168], el: [0.00912, 0.00094], hand: [0.0098, 0.00064], hip: [0.0097, 0.00091], knee: [0.0149, 0.00149], ankle: [0.00589, 0.00058], trunk: [0.00755, 0.00075] };

// 부위 표(오른쪽 기준, 왼쪽은 x 반전): [id, 표시명, 분절, 위치, 법선, 종류, {근육가중|관절|발바닥}, 전기노드]
const SITES_SIDE = [
  ['biceps', '이두근', 'humerus', [0, -0.19, 0.047], [0, 0, 1], 'muscle', { mus: { BIC: 1, BRA: 0.35 } }, 'uarm'],
  ['triceps', '삼두근', 'humerus', [0, -0.19, -0.047], [0, 0, -1], 'muscle', { mus: { TRI: 1 } }, 'uarm'],
  ['delt_ant', '삼각근 전면', 'humerus', [-0.012, -0.05, 0.05], [0, 0, 1], 'muscle', { mus: { DELT_ANT: 1, DELT_MID: 0.3, PEC_MAJ: 0.15 } }, 'uarm'],
  ['delt_mid', '삼각근 중간', 'humerus', [-0.054, -0.05, 0], [-1, 0, 0], 'muscle', { mus: { DELT_MID: 1, DELT_ANT: 0.25, DELT_POST: 0.25 } }, 'uarm'],
  ['uarm', '위팔 바깥', 'humerus', [-0.048, -0.16, 0], [-1, 0, 0], 'mount', {}, 'uarm'],
  ['fflex', '아래팔 굽힘근', 'forearm', [0, -0.08, 0.04], [0, 0, 1], 'muscle', { mus: { FCR: 0.9, FCU: 0.9, PRON: 0.3 } }, 'farm'],
  ['fext', '아래팔 폄근', 'forearm', [0, -0.08, -0.04], [0, 0, -1], 'muscle', { mus: { ECR: 0.9, ECU: 0.7, BRD: 0.3 } }, 'farm'],
  ['farm', '아래팔 등쪽', 'forearm', [-0.03, -0.17, -0.012], [-0.8, 0, -0.6], 'mount', {}, 'farm'],
  ['wristp', '손목 안쪽(맥박)', 'forearm', [0, -0.235, 0.02], [0, 0, 1], 'pulse', {}, 'farm'],
  ['hand', '손등', 'hand', [0, -0.06, -0.015], [0, 0, -1], 'mount', {}, 'hand'],
  ['finger', '손끝', 'hand', [0, -0.175, 0.01], [0, 0, 1], 'pulse', {}, 'hand'],
  ['palm', '손바닥', 'hand', [0.004, -0.062, 0.02], [0, 0, 1], 'mount', {}, 'hand'],
  ['ulnar', '손날(새끼손가락 쪽)', 'hand', [0.04, -0.074, 0.006], [1, 0, 0], 'mount', {}, 'hand'],
  ['pec', '대흉근', 'torso', [-0.09, 0.3, 0.112], [0, 0, 1], 'muscle', { mus: { PEC_MAJ: 1 }, chest: true }, 'torso'],
  ['lat', '광배근', 'torso', [-0.125, 0.18, -0.09], [-0.4, 0, -0.9], 'muscle', { mus: { LAT: 1 } }, 'torso'],
  ['erector', '척추기립근', 'torso', [-0.04, 0.02, -0.098], [0, 0, -1], 'muscle', { tmus: { ES: 1 } }, 'torso'],
  ['abs', '복직근', 'torso', [-0.04, 0.08, 0.1], [0, 0, 1], 'muscle', { tmus: { RA: 1, OBL: 0.3 } }, 'torso'],
  ['para_t', '등 척추 옆', 'torso', [-0.06, 0.3, -0.11], [0, 0, -1], 'mount', {}, 'torso'],
  ['para_p', '허리 벨트 척추 옆', 'pelvis', [-0.06, 0.1, -0.1], [0, 0, -1], 'mount', {}, 'pelvis'],
  ['glute', '대둔근', 'pelvis', [-0.09, 0.01, -0.105], [0, 0, -1], 'muscle', { mus: { GMAX: 1, GMED: 0.2 } }, 'pelvis'],
  ['quad', '대퇴직근', 'femur', [0, -0.2, 0.086], [0, 0, 1], 'muscle', { mus: { RF: 1, VAS: 0.4 } }, 'thigh'],
  ['vastus', '외측광근', 'femur', [-0.055, -0.27, 0.05], [-0.7, 0, 0.7], 'muscle', { mus: { VAS: 1, RF: 0.2 } }, 'thigh'],
  ['ham', '햄스트링', 'femur', [0, -0.22, -0.08], [0, 0, -1], 'muscle', { mus: { HAM: 1, BFSH: 0.5 } }, 'thigh'],
  ['thigh', '허벅지 바깥', 'femur', [-0.084, -0.2, 0], [-1, 0, 0], 'mount', {}, 'thigh'],
  ['gastroc', '비복근', 'tibia', [0, -0.11, -0.068], [0, 0, -1], 'muscle', { mus: { GAS: 1, SOL: 0.3 } }, 'shank'],
  ['soleus', '가자미근', 'tibia', [-0.03, -0.24, -0.046], [-0.5, 0, -0.85], 'muscle', { mus: { SOL: 1, GAS: 0.2 } }, 'shank'],
  ['tibant', '전경골근', 'tibia', [-0.02, -0.13, 0.05], [-0.3, 0, 0.95], 'muscle', { mus: { TA: 1 } }, 'shank'],
  ['shank', '정강이 앞', 'tibia', [0, -0.28, 0.042], [0, 0, 1], 'mount', {}, 'shank'],
  ['foot', '발등', 'foot', [0, -0.018, 0.08], [0, 1, 0.3], 'mount', {}, 'foot'],
  ['heel', '발바닥 뒤꿈치', 'foot', [0, -0.068, -0.04], [0, -1, 0], 'sole', { sole: 0.08 }, 'foot'],
  ['fore', '발바닥 앞꿈치', 'foot', [0, -0.068, 0.125], [0, -1, 0], 'sole', { sole: 0.72 }, 'foot'],
  ['toe', '발바닥 발가락', 'foot', [0, -0.068, 0.18], [0, -1, 0], 'sole', { sole: 0.95 }, 'foot'],
  // 관절(구동기·각도센서). + 방향 = 굽힘 (발목은 발등굽힘)
  ['j_shoulder', '어깨 관절', 'humerus', [-0.058, 0, 0], [-1, 0, 0], 'joint', { dofs: { sh_flex: 1 } }, 'uarm'],
  ['j_elbow', '팔꿈치 관절', 'forearm', [-0.045, 0, 0], [-1, 0, 0], 'joint', { dofs: { elbow: 1 } }, 'farm'],
  ['j_wrist', '손목 관절', 'hand', [-0.032, 0, 0], [-1, 0, 0], 'joint', { dofs: { wrist_flex: 1 } }, 'hand'],
  ['j_hip', '고관절', 'femur', [-0.095, 0, 0], [-1, 0, 0], 'joint', { dofs: { hip_flex: 1 } }, 'thigh'],
  ['j_knee', '무릎 관절', 'tibia', [-0.06, 0, 0], [-1, 0, 0], 'joint', { dofs: { knee: 1 } }, 'shank'],
  ['j_ankle', '발목 관절', 'foot', [-0.042, 0, 0], [-1, 0, 0], 'joint', { dofs: { ankle: 1 } }, 'foot'],
];
const SITES_MID = [
  ['chest', '가슴 중앙', 'torso', [0, 0.27, 0.122], [0, 0, 1], 'mount', { chest: true }, 'torso'],
  ['back', '등 위쪽', 'torso', [0, 0.3, -0.112], [0, 0, -1], 'mount', {}, 'torso'],
  ['belt_f', '허리 벨트 앞', 'pelvis', [0, 0.11, 0.104], [0, 0, 1], 'mount', {}, 'pelvis'],
  ['belt_b', '허리 벨트 뒤', 'pelvis', [0, 0.11, -0.1], [0, 0, -1], 'mount', {}, 'pelvis'],
  ['belt_r', '허리 벨트 옆', 'pelvis', [-0.162, 0.1, 0], [-1, 0, 0], 'mount', {}, 'pelvis'],
  ['forehead', '이마', 'head', [0, 0.2, 0.105], [0, 0, 1], 'mount', {}, 'head'],
  ['ear', '귓불', 'head', [-0.076, 0.13, 0.01], [-1, 0, 0], 'pulse', {}, 'head'],
  ['j_back', '허리(몸통-허벅지)', 'pelvis', [-0.165, 0.06, -0.02], [-1, 0, 0], 'joint', { raw: { lum_flex: -1, r_hip_flex: -0.5, l_hip_flex: -0.5 } }, 'pelvis'],
];

// 걸음 정상 곡선 (보행 주기 0..1, 각도 °) — Winter 정상 보행 평균 형태
const GAIT = {
  hip: [[0, 30], [0.1, 25], [0.2, 14], [0.3, 3], [0.4, -6], [0.5, -10], [0.6, -3], [0.7, 14], [0.8, 28], [0.87, 32], [0.95, 31]],
  knee: [[0, 5], [0.06, 12], [0.14, 19], [0.25, 12], [0.4, 5], [0.5, 10], [0.6, 36], [0.67, 55], [0.73, 62], [0.8, 52], [0.9, 22], [0.96, 6]],
  ankle: [[0, 0], [0.06, -6], [0.15, 2], [0.3, 7], [0.45, 11], [0.52, 6], [0.58, -8], [0.63, -18], [0.7, -9], [0.8, 0], [0.9, 2]],
};
const GRF_V = [[0, 0], [0.05, 0.55], [0.19, 1.12], [0.48, 0.76], [0.76, 1.1], [0.92, 0.45], [1, 0]];
const GRF_AP = [[0, 0], [0.04, -0.06], [0.1, -0.14], [0.16, -0.15], [0.26, -0.09], [0.4, -0.03], [0.5, 0], [0.65, 0.08], [0.8, 0.2], [0.93, 0.1], [1, 0]];
const COP_Z = [[0, -0.045], [0.06, -0.01], [0.15, 0.03], [0.3, 0.055], [0.5, 0.08], [0.7, 0.125], [0.85, 0.155], [1, 0.185]];

/** 주기 함수의 조화 급수 근사(무한히 매끄러운 미분을 얻기 위함). pts: [[위상, 값]] */
function fourier(pts, K = 6) {
  const N = 128, y = new Float64Array(N), P = pts.length;
  for (let i = 0; i < N; i++) {
    const x = i / N;
    let k = 0; while (k < P - 1 && pts[k + 1][0] <= x) k++;
    const p1 = pts[k], p2 = pts[(k + 1) % P], p0 = pts[(k - 1 + P) % P], p3 = pts[(k + 2) % P];
    const x1 = p1[0], x2 = k + 1 < P ? p2[0] : p2[0] + 1;
    const x0 = k > 0 ? p0[0] : p0[0] - 1, x3 = k + 2 < P ? p3[0] : p3[0] + 1;
    const t = (x - x1) / (x2 - x1), m1 = (p2[1] - p0[1]) / (x2 - x0) * (x2 - x1), m2 = (p3[1] - p1[1]) / (x3 - x1) * (x2 - x1);
    y[i] = (2 * t * t * t - 3 * t * t + 1) * p1[1] + (t * t * t - 2 * t * t + t) * m1 + (-2 * t * t * t + 3 * t * t) * p2[1] + (t * t * t - t * t) * m2;
  }
  const a = new Float64Array(K + 1), b = new Float64Array(K + 1);
  for (let k = 0; k <= K; k++) { let sa = 0, sb = 0; for (let i = 0; i < N; i++) { const th = 2 * Math.PI * k * i / N; sa += y[i] * Math.cos(th); sb += y[i] * Math.sin(th); } a[k] = sa * (k ? 2 : 1) / N; b[k] = sb * 2 / N; }
  // 란초스 시그마 계수로 고조파 울림(가속도 잡음)을 줄인다
  for (let k = 1; k <= K; k++) { const x = Math.PI * k / (K + 1), sg = Math.sin(x) / x; a[k] *= sg; b[k] *= sg; }
  return (ph) => { let s = a[0]; const w = 2 * Math.PI * ph; for (let k = 1; k <= K; k++) s += a[k] * Math.cos(k * w) + b[k] * Math.sin(k * w); return s; };
}
/** 비주기 구간 보간(에르미트) */
export function hermite(pts, x) {
  const P = pts.length; x = clamp(x, pts[0][0], pts[P - 1][0]);
  let k = 0; while (k < P - 2 && pts[k + 1][0] <= x) k++;
  const p1 = pts[k], p2 = pts[k + 1], p0 = pts[Math.max(0, k - 1)], p3 = pts[Math.min(P - 1, k + 2)];
  const h = p2[0] - p1[0], t = (x - p1[0]) / h;
  const m1 = k > 0 ? (p2[1] - p0[1]) / (p2[0] - p0[0]) * h : (p2[1] - p1[1]), m2 = k + 2 < P ? (p3[1] - p1[1]) / (p3[0] - p1[0]) * h : (p2[1] - p1[1]);
  return (2 * t * t * t - 3 * t * t + 1) * p1[1] + (t * t * t - 2 * t * t + t) * m1 + (-2 * t * t * t + 3 * t * t) * p2[1] + (t * t * t - t * t) * m2;
}

export function buildHuman(opt = {}) {
  const H = opt.height ?? 1.75, M = opt.mass ?? 75, s = H / 1.75;
  const L = (v) => v.map((x) => x * s);
  const thigh = 0.4288 * s, shank = 0.4305 * s, hAnk = 0.068 * s, uarm = 0.3255 * s, farm = 0.2555 * s;
  const rod = (m, len, k, r) => [m * (k * len) ** 2, 0.5 * m * r * r, m * (k * len) ** 2];
  const B = [];
  const add = (name, parent, type, axis, offset, mass = 0, com = [0, 0, 0], inertia = [0, 0, 0]) => B.push({ name, parent, type, axis, offset, mass, com, inertia });
  add('root_tx', null, 'P', [1, 0, 0], [0, 0, 0]); add('root_ty', 'root_tx', 'P', [0, 1, 0], [0, 0, 0]); add('root_tz', 'root_ty', 'P', [0, 0, 1], [0, 0, 0]);
  add('root_ry', 'root_tz', 'R', [0, 1, 0], [0, 0, 0]); add('root_rx', 'root_ry', 'R', [1, 0, 0], [0, 0, 0]);
  add('root_rz', 'root_rx', 'R', [0, 0, 1], [0, 0, 0], 0.142 * M, L([0, 0.05, -0.008]), [0.0057 * 0.142 * M * s * s, 0.0094 * 0.142 * M * s * s, 0.0091 * 0.142 * M * s * s]);
  add('lum_flex', 'root_rz', 'R', [1, 0, 0], L([0, 0.105, -0.02])); add('lum_bend', 'lum_flex', 'R', [0, 0, 1], [0, 0, 0]);
  add('lum_rot', 'lum_bend', 'R', [0, 1, 0], [0, 0, 0], 0.355 * M, L([0, 0.21, 0]), [0.0238 * 0.355 * M * s * s, 0.0094 * 0.355 * M * s * s, 0.0272 * 0.355 * M * s * s]);
  add('neck_flex', 'lum_rot', 'R', [1, 0, 0], L([0, 0.464, -0.02])); add('neck_bend', 'neck_flex', 'R', [0, 0, 1], [0, 0, 0]);
  add('neck_rot', 'neck_bend', 'R', [0, 1, 0], [0, 0, 0], 0.081 * M, L([0, 0.13, 0.012]), [0.081 * M * 0.0156 * s * s, 0.081 * M * 0.008 * s * s, 0.081 * M * 0.0156 * s * s]);
  for (const sd of ['r', 'l']) {
    const x = sd === 'r' ? -1 : 1; // 오른쪽은 -X
    add(sd + '_sh_flex', 'lum_rot', 'R', [-1, 0, 0], L([x * 0.184, 0.399, 0])); add(sd + '_sh_abd', sd + '_sh_flex', 'R', [0, 0, x], [0, 0, 0]);
    add(sd + '_sh_rot', sd + '_sh_abd', 'R', [0, -x, 0], [0, 0, 0], 0.028 * M, [0, -0.436 * uarm, 0], rod(0.028 * M, uarm, 0.322, 0.045 * s));
    add(sd + '_elbow', sd + '_sh_rot', 'R', [-1, 0, 0], [0, -uarm, 0]);
    add(sd + '_prosup', sd + '_elbow', 'R', [0, -x, 0], [0, 0, 0], 0.016 * M, [0, -0.43 * farm, 0], rod(0.016 * M, farm, 0.303, 0.035 * s));
    add(sd + '_wrist_flex', sd + '_prosup', 'R', [-1, 0, 0], [0, -farm, 0]);
    add(sd + '_wrist_dev', sd + '_wrist_flex', 'R', [0, 0, x], [0, 0, 0], 0.006 * M, L([0, -0.07, 0]), rod(0.006 * M, 0.189 * s, 0.297, 0.03 * s));
  }
  for (const sd of ['r', 'l']) {
    const x = sd === 'r' ? -1 : 1;
    add(sd + '_hip_flex', 'root_rz', 'R', [-1, 0, 0], L([x * 0.091, 0, 0])); add(sd + '_hip_add', sd + '_hip_flex', 'R', [0, 0, -x], [0, 0, 0]);
    add(sd + '_hip_rot', sd + '_hip_add', 'R', [0, -x, 0], [0, 0, 0], 0.1 * M, [0, -0.433 * thigh, 0], rod(0.1 * M, thigh, 0.323, 0.075 * s));
    add(sd + '_knee', sd + '_hip_rot', 'R', [1, 0, 0], [0, -thigh, 0], 0.0465 * M, [0, -0.433 * shank, 0], rod(0.0465 * M, shank, 0.302, 0.05 * s));
    add(sd + '_ankle', sd + '_knee', 'R', [-1, 0, 0], [0, -shank, 0], 0.0145 * M, L([0, -0.04, 0.06]), [0.0145 * M * 0.0048 * s * s, 0.0145 * M * 0.0048 * s * s, 0.0145 * M * 0.001 * s * s]);
  }
  // 자유도 속성
  const dofs = {
    lum_flex: { lo: -30, hi: 75, k: 20, d: 6, scale: 250 }, lum_bend: { lo: -30, hi: 30, k: 20, d: 6, scale: 150 }, lum_rot: { lo: -40, hi: 40, k: 10, d: 4, scale: 90 },
    neck_flex: { lo: -50, hi: 60 }, neck_bend: { lo: -40, hi: 40 }, neck_rot: { lo: -75, hi: 75 },
  };
  for (const sd of ['r_', 'l_']) Object.assign(dofs, {
    [sd + 'sh_flex']: { lo: -50, hi: 175, k: 1, d: 1.2, scale: 90 }, [sd + 'sh_abd']: { lo: -30, hi: 85, k: 1, d: 1.2, scale: 70 }, [sd + 'sh_rot']: { lo: -60, hi: 90, k: 0.5, d: 0.6, scale: 45 },
    [sd + 'elbow']: { lo: -5, hi: 145, k: 0.3, d: 0.5, scale: 70 }, [sd + 'prosup']: { lo: 0, hi: 175, k: 0.1, d: 0.25, scale: 10 },
    [sd + 'wrist_flex']: { lo: -70, hi: 80, k: 0.2, d: 0.2, scale: 10 }, [sd + 'wrist_dev']: { lo: -30, hi: 20, k: 0.2, d: 0.2, scale: 8 },
    [sd + 'hip_flex']: { lo: -20, hi: 120, k: 2, d: 2.5, scale: 200 }, [sd + 'hip_add']: { lo: -45, hi: 30, k: 3, d: 2.5, scale: 130 }, [sd + 'hip_rot']: { lo: -40, hi: 40, k: 2, d: 1.5, scale: 60 },
    [sd + 'knee']: { lo: -5, hi: 140, k: 1, d: 2, scale: 240 }, [sd + 'ankle']: { lo: -50, hi: 25, k: 2, d: 1, scale: 170 },
  });
  // 근육
  const fs = Math.pow(M / 75, 2 / 3), muscles = [];
  const arm = (a, pre) => a.map((r) => [pre + r[0], r[1] * s, r[2] * s, r[3] * s, r[4]]);
  for (const sd of ['r', 'l']) for (const m of LIMB_MUS) muscles.push({ name: sd.toUpperCase() + '_' + m[0], base: m[0], side: sd, label: (sd === 'r' ? '오른 ' : '왼 ') + m[1], fmax: m[2] * fs, l0: m[3] * s, kappa: m[4], ft: m[5], arms: arm(m[6], sd + '_'), fat: FAT[m[7]] });
  for (const sd of ['r', 'l']) {
    const x = sd === 'r' ? 1 : -1, S = sd.toUpperCase(), nm = sd === 'r' ? '오른 ' : '왼 ';
    muscles.push({ name: S + '_ES', base: 'ES', side: sd, label: nm + '척추기립근', fmax: 2500 * fs, l0: 0.12 * s, kappa: 0.7, ft: 0.4, arms: [['lum_flex', -0.055 * s, 0, 0, 20], ['lum_bend', x * 0.035 * s, 0, 0, 0]], fat: FAT.trunk });
    muscles.push({ name: S + '_RA', base: 'RA', side: sd, label: nm + '복직근', fmax: 800 * fs, l0: 0.3 * s, kappa: 0.7, ft: 0.5, arms: [['lum_flex', 0.08 * s, 0, 0, -10]], fat: FAT.trunk });
    muscles.push({ name: S + '_OBL', base: 'OBL', side: sd, label: nm + '복사근', fmax: 1500 * fs, l0: 0.12 * s, kappa: 0.7, ft: 0.5, arms: [['lum_flex', 0.03 * s, 0, 0, 0], ['lum_bend', x * 0.08 * s, 0, 0, 0], ['lum_rot', x * 0.03 * s, 0, 0, 0]], fat: FAT.trunk });
  }
  // 부위
  const bi = {}; B.forEach((b, i) => (bi[b.name] = i));
  const mi = {}; muscles.forEach((m, i) => (mi[m.name] = i));
  const sites = [];
  const mkSite = (row, sd) => {
    const [id, label, seg, pos, nrm, kind, ex, el] = row;
    const x = sd === 'l' ? -1 : 1, S = sd ? sd.toUpperCase() + '_' : '', pre = sd ? sd + '_' : '';
    const segName = seg === 'torso' || seg === 'pelvis' || seg === 'head' ? SEG[seg] : SEG[(sd || 'r') + '_' + seg];
    const o = { id: (sd ? sd.toUpperCase() + '_' : '') + id, label: (sd === 'r' ? '오른 ' : sd === 'l' ? '왼 ' : '') + label, body: bi[segName], pos: [pos[0] * x * s, pos[1] * s, pos[2] * s], nrm: [nrm[0] * x, nrm[1], nrm[2]], kind, side: sd || '', elec: el === 'torso' || el === 'pelvis' || el === 'head' ? el : pre + el };
    if (ex.mus) o.muscles = Object.entries(ex.mus).map(([k, w]) => ({ i: mi[S + k], w }));
    if (ex.tmus) o.muscles = Object.entries(ex.tmus).map(([k, w]) => ({ i: mi[S + k], w }));
    if (ex.dofs) o.dofs = Object.entries(ex.dofs).map(([k, g]) => ({ i: bi[pre + k], g }));
    if (ex.raw) o.dofs = Object.entries(ex.raw).map(([k, g]) => ({ i: bi[k], g }));
    if (ex.sole !== undefined) o.sole = ex.sole;
    if (ex.chest) o.chest = true;
    sites.push(o);
  };
  for (const sd of ['r', 'l']) for (const r of SITES_SIDE) mkSite(r, sd);
  for (const r of SITES_MID) mkSite(r, '');
  // 부착 부위를 실제 피부 표면(인체 메시)에 맞춘다
  if (!opt.rawSites) for (const o of sites) { const f = SURF[o.id]; if (f) { o.pos = [f[0] * s, f[1] * s, f[2] * s]; o.nrm = [f[3], f[4], f[5]]; } }
  const elec = { nodes: ['torso'], links: [['torso', 'head', 40], ['torso', 'pelvis', 25]] };
  for (const sd of ['r_', 'l_']) elec.links.push(['torso', sd + 'uarm', 60], [sd + 'uarm', sd + 'farm', 110], [sd + 'farm', sd + 'hand', 140], ['pelvis', sd + 'thigh', 50], [sd + 'thigh', sd + 'shank', 90], [sd + 'shank', sd + 'foot', 150]);
  const footDef = (sd) => ({ name: sd, body: bi[sd + '_ankle'], heel: L([0, -0.068, -0.0665]), toe: L([0, -0.068, 0.2]), center: L([0, -0.068, 0.06]) });
  const stand = thigh + shank + hAnk;
  const lean = 2.5 * D2R;
  const basePose = { root_ty: (hAnk + (thigh + shank) * Math.cos(lean)) / D2R, root_tz: (thigh + shank) * Math.sin(lean) / D2R, root_rx: 2.5, r_ankle: 2.5, l_ankle: 2.5, r_sh_flex: -2.5, l_sh_flex: -2.5, r_sh_abd: 3, l_sh_abd: 3, r_elbow: 12, l_elbow: 12, r_prosup: 85, l_prosup: 85 };
  const spec = {
    id: 'human', label: '사람', bodies: B, dofs, muscles, sites, elec, mass: M, basal: 0.9, hrRest: 62,
    feet: [footDef('r'), footDef('l')], root: { rotBody: bi.root_ry }, basePose,
    scenarios: humanScenarios(), geom: { s, H, M, thigh, shank, hAnk, uarm, farm, stand },
  };
  // 넘어짐: 균형을 잃으면 아래 자세들을 차례로 지나 눕고, 다시 일어선다. 각도는 도(°), dt 는 앞 자세에서 걸리는 시간, e 는 전신 근긴장.
  spec.fall = {
    points: CONTACT.map(([b, x, y, z]) => [b, x * s, y * s, z * s]),
    anchors: { toe: ['r_ankle', L([0, -0.068, 0.2])], heel: ['r_ankle', L([0, -0.068, -0.0665])], seat: ['root_rz', L([0, -0.1, -0.09])] },
    fwd: { anchor: 'toe', down: 4, rise: 5, keys: [
      { dt: 0.5, e: 0.22, q: { root_rx: 26, ankle: 16, knee: 28, hip_flex: 30, lum_flex: 8, neck_flex: -12, sh_flex: 50, sh_abd: 12, elbow: 40, wrist_flex: -30 } },
      { dt: 0.27, e: 0.3, q: { root_rx: 60, ankle: 24, knee: 72, hip_flex: 55, lum_flex: 4, neck_flex: -28, sh_flex: 105, sh_abd: 18, elbow: 25, wrist_flex: -55 } },
      { dt: 0.14, e: 0.34, q: { root_rx: 79, ankle: 5, knee: 62, hip_flex: 32, neck_flex: -30, sh_flex: 118, elbow: 55, wrist_flex: -60 } },
      { dt: 0.32, e: 0.1, q: { root_rx: 88, ankle: -40, knee: 10, hip_flex: 3, lum_flex: -3, neck_flex: -20, neck_rot: 55, sh_flex: 150, sh_abd: 30, elbow: 108, wrist_flex: -10 } },
      { dt: 1.2, e: 0.04, q: {} },
      { dt: 0.9, e: 0.3, q: { root_rx: 84, hip_flex: 86, knee: 96, ankle: -28, lum_flex: 0, neck_flex: -22, neck_rot: 0, sh_flex: 88, sh_abd: 8, elbow: 6, wrist_flex: -70 } },
      { dt: 0.8, e: 0.28, q: { root_rx: 46, hip_flex: 118, knee: 136, ankle: 24, sh_flex: 96, elbow: 14, wrist_flex: -55, neck_flex: -15 } },
      { dt: 0.7, e: 0.32, q: { root_rx: 28, hip_flex: 114, knee: 122, ankle: 25, sh_flex: 50, elbow: 30, wrist_flex: 0, neck_flex: -5 } },
      { dt: 1.1, e: 0.2, q: 'base' }] },
    back: { anchor: 'heel', down: 4, rise: 5, keys: [
      { dt: 0.45, e: 0.22, q: { root_rx: -12, ankle: 4, knee: 30, hip_flex: 28, lum_flex: 10, neck_flex: 15, sh_flex: -15, sh_abd: 25, elbow: 35 } },
      { dt: 0.3, e: 0.3, q: { root_rx: -24, ankle: -8, knee: 100, hip_flex: 96, lum_flex: 20, neck_flex: 25, sh_flex: -40, sh_abd: 22, elbow: 30, wrist_flex: -50 } },
      { dt: 0.35, e: 0.14, anchor: 'seat', q: { root_rx: -78, knee: 95, hip_flex: 70, ankle: -10, lum_flex: 8, neck_flex: 30, sh_flex: -20, sh_abd: 50, elbow: 25, wrist_flex: 0 } },
      { dt: 0.5, e: 0.08, anchor: 'seat', q: { root_rx: -88, knee: 95, hip_flex: 45, ankle: -20, lum_flex: 0, neck_flex: 8, sh_flex: 0, sh_abd: 55, elbow: 20 } },
      { dt: 1.1, e: 0.04, anchor: 'seat', q: {} },
      { dt: 0.9, e: 0.3, anchor: 'seat', q: { root_rx: -22, knee: 105, hip_flex: 100, ankle: -12, lum_flex: 25, neck_flex: 20, sh_flex: -30, sh_abd: 18, elbow: 20, wrist_flex: -60 } },
      { dt: 0.8, e: 0.32, anchor: 'heel', q: { root_rx: 30, knee: 128, hip_flex: 118, ankle: 25, lum_flex: 15, neck_flex: -10, sh_flex: 60, sh_abd: 10, elbow: 25, wrist_flex: 0 } },
      { dt: 1.1, e: 0.2, anchor: 'heel', q: 'base' }] },
  };
  // 물체와 닿는 손 표면 점(편 손), 허리 압박력 계산에 쓰는 관절·근육
  spec.ground = { pos: [-0.95, 0, 0.1], half: 0.3 };   // 평지(조립대): 오른쪽 바닥. 작업대(왼쪽)와 트레드밀을 피한 자리
  spec.skinPts = [['r', bi.r_wrist_dev], ['l', bi.l_wrist_dev]].filter(([sd]) => HAND[sd] && HAND[sd].length).map(([sd, body]) => {
    const pts = Float64Array.from(HAND[sd], (v) => v * s), c = [0, 0, 0]; for (let k = 0; k < pts.length; k += 3) { c[0] += pts[k]; c[1] += pts[k + 1]; c[2] += pts[k + 2]; }
    const n = pts.length / 3; c[0] /= n; c[1] /= n; c[2] /= n; let r = 0; for (let k = 0; k < pts.length; k += 3) r = Math.max(r, Math.hypot(pts[k] - c[0], pts[k + 1] - c[1], pts[k + 2] - c[2]));
    return { side: sd, body, pts, c, r, cup: HAND_CUP };
  });
  spec.spine = { joint: bi.lum_flex, body: bi.lum_rot, muscles: ['R_ES', 'L_ES', 'R_RA', 'L_RA', 'R_OBL', 'L_OBL'].map((nm) => mi[nm]) };
  spec.vis = humanVis(s);
  const h = new MskSubject(spec);
  h.mus.fatigueRate = 0; // 기본은 피로 없음(조건 비교를 위해). 실험 탭에서 켤 수 있다.
  return h;
}

// ===================================================================== 시나리오
function humanScenarios() {
  const set = (h, out, name, deg) => { out[h.bi[name]] = deg * D2R; };
  const baseTo = (h, out) => out.set(h.basePose);
  const cyc = (t, T) => 0.5 - 0.5 * Math.cos(2 * Math.PI * t / Math.max(T, 0.2));
  const R_ARM = ['r_sh_flex', 'r_sh_abd', 'r_sh_rot', 'r_elbow', 'r_prosup', 'r_wrist_flex', 'r_wrist_dev'];
  const HANDP = [0, -0.075, 0];
  const dbI = (m) => m * 0.0045; // 덤벨 회전 관성(길이 약 23 cm)
  /** 발을 바닥에 평평히 둔 양발 지지 자세에서 골반 위치/기울기를 다리 각도로부터 구한다 */
  const plant = (h, out, ank, knee, hipPitch) => {
    const g = h.geom, d = ank * D2R, k = knee * D2R, phi = hipPitch * D2R, eta = phi + k - d;
    for (const sd of ['r_', 'l_']) { out[h.bi[sd + 'ankle']] = d; out[h.bi[sd + 'knee']] = k; out[h.bi[sd + 'hip_flex']] = eta; }
    out[h.bi.root_rx] = phi;
    out[h.bi.root_ty] = g.hAnk + g.shank * Math.cos(d) + g.thigh * Math.cos(d - k);
    out[h.bi.root_tz] = g.shank * Math.sin(d) + g.thigh * Math.sin(d - k);
  };
  /** 깊이 u(0..1)에 대해 무게중심이 발 중앙 위에 오도록 골반 기울기 표를 만든다 */
  const balanceTable = (h, poseFn, n = 13) => {
    const sc = h.scratch, tab = [], q = new Float64Array(h.n), com = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      let lo = -25, hi = 85;
      for (let it = 0; it < 22; it++) {
        const mid = 0.5 * (lo + hi);
        q.set(h.basePose); poseFn(h, q, u, mid); sc.q.set(q); sc.fk(); sc.centerOfMass(com, h.gDof);
        if (com[2] > 0.065 * h.geom.s) hi = mid; else lo = mid;
      }
      tab.push([u, 0.5 * (lo + hi)]);
    }
    return tab;
  };
  return [
    {
      id: 'stand', label: '서 있기', icon: 'stand', params: [],
      init(h) { h.grfMode = 'stance'; },
      target(h, t, out) { baseTo(h, out); out[h.bi.lum_flex] += 0.004 * Math.sin(1.6 * t); },
    },
    {
      // 가슴(또는 등)을 일정한 힘으로 미는 외란. 발바닥 압력 중심이 발 밖으로 나가면 넘어졌다가 다시 일어선다.
      id: 'push', label: '밀려 넘어짐', icon: 'push', props: ['pusher'], repeatFall: true,
      params: [{ id: 'force', label: '미는 힘', unit: 'N', min: 20, max: 300, step: 10, def: 110 }, { id: 'front', label: '앞에서 밀기', unit: '', min: 0, max: 1, step: 1, def: 0, toggle: true }],
      init(h) { h.grfMode = 'stance'; this.t0 = h.t + 1.4; this.amt = 0; },
      env(h, t) { const u = ((t - this.t0) % 5 + 5) % 5; return t < this.t0 ? 0 : smooth(u / 0.18) * (1 - smooth((u - 0.75) / 0.2)); },
      point(h) { return [0, 0.34 * h.geom.s, (h.P.front ? 0.105 : -0.11) * h.geom.s]; },
      forces(h, t) { const a = (this.amt = this.env(h, t)); if (a <= 0) return; const p = h.mb.toWorld(h.bi.lum_rot, this.point(h), [0, 0, 0]); h.mb.addForce(h.bi.lum_rot, p[0], p[1], p[2], 0, 0, (h.P.front ? -1 : 1) * h.P.force * a); },
      target(h, t, out) { baseTo(h, out); const a = this.env(h, t) * Math.min(1, h.P.force / 150) * (h.P.front ? -1 : 1); out[h.bi.lum_flex] += 0.004 * Math.sin(1.6 * t) - 0.05 * a; out[h.bi.neck_flex] += 0.08 * a; for (const sd of ['r_', 'l_']) out[h.bi[sd + 'sh_flex']] += 0.12 * a; },
    },
    {
      id: 'curl', cyc: 1, label: '덤벨 컬', icon: 'curl', props: ['dumbbell'],
      params: [{ id: 'load', label: '덤벨', unit: 'kg', min: 0, max: 25, step: 0.5, def: 6 }, { id: 'tempo', label: '1회', unit: 's', min: 1.5, max: 8, step: 0.5, def: 3 }],
      init(h) { h.grfMode = 'stance'; h.free(R_ARM); h.addLoad('r_wrist_dev', h.P.load, HANDP.map((v) => v * h.geom.s), dbI(h.P.load)); },
      target(h, t, out) { baseTo(h, out); set(h, out, 'r_elbow', 15 + 115 * cyc(t, h.P.tempo)); set(h, out, 'r_prosup', 12); set(h, out, 'r_sh_flex', 4); set(h, out, 'r_sh_abd', 8); },
    },
    {
      id: 'hold', label: '팔꿈치 버티기', icon: 'hold', props: ['dumbbell'],
      params: [{ id: 'load', label: '덤벨', unit: 'kg', min: 0, max: 25, step: 0.5, def: 8 }, { id: 'ang', label: '각도', unit: '°', min: 20, max: 130, step: 5, def: 90 }],
      init(h) { h.grfMode = 'stance'; h.free(R_ARM); h.addLoad('r_wrist_dev', h.P.load, HANDP.map((v) => v * h.geom.s), dbI(h.P.load)); },
      target(h, t, out) { baseTo(h, out); set(h, out, 'r_elbow', h.P.ang); set(h, out, 'r_prosup', 12); set(h, out, 'r_sh_flex', 4); set(h, out, 'r_sh_abd', 8); },
    },
    {
      id: 'reach', cyc: 1, label: '앞으로 들기', icon: 'reach', props: ['dumbbell'],
      params: [{ id: 'load', label: '공구', unit: 'kg', min: 0, max: 10, step: 0.5, def: 2 }, { id: 'top', label: '높이', unit: '°', min: 40, max: 150, step: 5, def: 95 }, { id: 'tempo', label: '1회', unit: 's', min: 2, max: 10, step: 0.5, def: 4 }],
      init(h) { h.grfMode = 'stance'; h.free(R_ARM); h.addLoad('r_wrist_dev', h.P.load, HANDP.map((v) => v * h.geom.s), dbI(h.P.load)); },
      target(h, t, out) { baseTo(h, out); set(h, out, 'r_sh_flex', 8 + (h.P.top - 8) * cyc(t, h.P.tempo)); set(h, out, 'r_elbow', 15); set(h, out, 'r_prosup', 85); set(h, out, 'r_sh_abd', 6); },
    },
    {
      id: 'overhead', label: '머리 위 작업', icon: 'overhead', props: ['dumbbell'],
      params: [{ id: 'load', label: '공구', unit: 'kg', min: 0, max: 8, step: 0.5, def: 1.5 }],
      init(h) { h.grfMode = 'stance'; h.free(R_ARM); h.addLoad('r_wrist_dev', h.P.load, HANDP.map((v) => v * h.geom.s), dbI(h.P.load)); },
      target(h, t, out) { baseTo(h, out); set(h, out, 'r_sh_flex', 118 + 4 * Math.sin(1.1 * t)); set(h, out, 'r_elbow', 62 + 8 * Math.sin(2.3 * t)); set(h, out, 'r_prosup', 85); set(h, out, 'r_sh_abd', 8); set(h, out, 'l_sh_flex', 112); set(h, out, 'l_elbow', 70); set(h, out, 'neck_flex', -18); },
    },
    {
      id: 'squat', cyc: 1, label: '스쿼트', icon: 'squat',
      params: [{ id: 'depth', label: '무릎', unit: '°', min: 40, max: 125, step: 5, def: 100 }, { id: 'tempo', label: '1회', unit: 's', min: 2, max: 10, step: 0.5, def: 4 }, { id: 'load', label: '바벨', unit: 'kg', min: 0, max: 100, step: 5, def: 0 }],
      pose(h, q, u, pitch) { const k = h.P.depth * u; plant(h, q, 0.3 * k, k, pitch); for (const sd of ['r_', 'l_']) { q[h.bi[sd + 'sh_flex']] = (15 + 60 * u) * D2R; q[h.bi[sd + 'elbow']] = 20 * D2R; } },
      init(h) { h.grfMode = 'stance'; h.addLoad('lum_rot', h.P.load, [0, 0.42 * h.geom.s, -0.06 * h.geom.s]); h._refreshMass(); this.tab = balanceTable(h, this.pose); },
      target(h, t, out) { baseTo(h, out); const u = cyc(t, h.P.tempo); this.pose(h, out, u, hermite(this.tab, u)); },
    },
    {
      id: 'lift', cyc: 2, label: '상자 들기', icon: 'lift', props: ['box'],
      params: [{ id: 'load', label: '상자', unit: 'kg', min: 0, max: 40, step: 1, def: 12 }, { id: 'tempo', label: '1회', unit: 's', min: 2.5, max: 10, step: 0.5, def: 4 }],
      pose(h, q, u, pitch) {
        const k = 62 * u, lum = 28 * u; plant(h, q, 0.32 * k, k, pitch); q[h.bi.lum_flex] = lum * D2R;
        for (const sd of ['r_', 'l_']) { q[h.bi[sd + 'sh_flex']] = (pitch + lum) * D2R * (0.25 + 0.75 * u) + 0.1 * (1 - u); q[h.bi[sd + 'elbow']] = (12 + 50 * (1 - u) * this.carry) * D2R; q[h.bi[sd + 'prosup']] = 85 * D2R; q[h.bi[sd + 'sh_abd']] = 4 * D2R; }
        q[h.bi.neck_flex] = -0.5 * (pitch + lum) * D2R * u;
      },
      carryAt(h, t) { const T = h.P.tempo, n = Math.floor((t - T / 2) / T), tb = (t - T / 2) - n * T; const on = ((n % 2) + 2) % 2 === 0; const e = smooth(tb / 0.3); return on ? e : 1 - e; },
      init(h) {
        h.grfMode = 'stance'; this.carry = 0; const hp = HANDP.map((v) => v * h.geom.s);
        h.addLoad('r_wrist_dev', 1e-6, hp); h.addLoad('l_wrist_dev', 1e-6, hp);
        h.loads[0].m = h.loads[1].m = h.P.load / 2; h._refreshMass(); this.carry = 1; this.tabL = balanceTable(h, this.pose.bind(this));
        h.loads[0].m = h.loads[1].m = 1e-6; h._refreshMass(); this.carry = 0; this.tab0 = balanceTable(h, this.pose.bind(this));
        this.lastM = -1;
      },
      forces(h, t) { // 상자를 쥐고 놓는 순간 하중을 매끄럽게 바꾼다
        const c = this.carryAt(h, t), m = Math.max(1e-6, c * h.P.load / 2);
        if (Math.abs(m - this.lastM) > 1e-3) { h.loads[0].m = h.loads[1].m = m; this.lastM = m; h._refreshMass(); }
      },
      target(h, t, out) {
        baseTo(h, out); const u = cyc(t, h.P.tempo), c = this.carryAt(h, t); this.carry = c;
        this.pose(h, out, u, hermite(this.tab0, u) * (1 - c) + hermite(this.tabL, u) * c);
      },
    },
    {
      id: 'walk', label: '트레드밀 보행', icon: 'walk', props: ['treadmill'],
      params: [{ id: 'speed', label: '속도', unit: 'm/s', min: 0.6, max: 1.8, step: 0.05, def: 1.25 }, { id: 'pack', label: '배낭', unit: 'kg', min: 0, max: 40, step: 1, def: 0 }],
      init(h) {
        h.grfMode = 'gait'; h.addLoad('lum_rot', h.P.pack, [0, 0.28 * h.geom.s, -0.16 * h.geom.s]);
        if (!this.f) this.f = { hip: fourier(GAIT.hip), knee: fourier(GAIT.knee), ankle: fourier(GAIT.ankle) };
        this.q = new Float64Array(h.n); this.pt = [0, 0, 0];
      },
      period(h) { return 120 / (106 * Math.sqrt(h.P.speed / 1.25)); },
      phase(h, t) { const T = this.period(h); return t / T - Math.floor(t / T); },
      legs(h, out, ph) {
        const amp = Math.pow(h.P.speed / 1.25, 0.35), f = this.f;
        for (const [sd, off, sx] of [['r_', 0, 1], ['l_', 0.5, -1]]) {
          const p = ph + off;
          out[h.bi[sd + 'hip_flex']] = (10 + (f.hip(p) - 10) * amp) * D2R; out[h.bi[sd + 'knee']] = f.knee(p) * (0.7 + 0.3 * amp) * D2R; out[h.bi[sd + 'ankle']] = f.ankle(p) * D2R;
          out[h.bi[sd + 'hip_add']] = 5 * Math.sin(2 * Math.PI * (p - 0.02)) * D2R;
          out[h.bi[sd + 'sh_flex']] = (3 + 18 * amp * Math.sin(2 * Math.PI * (p - 0.25))) * D2R; out[h.bi[sd + 'elbow']] = (22 + 10 * Math.sin(2 * Math.PI * (p - 0.25))) * D2R;
        }
        const w = 2 * Math.PI * ph;
        out[h.bi.root_ry] = 4 * D2R * Math.cos(w); out[h.bi.lum_rot] = -6 * D2R * Math.cos(w);
        out[h.bi.root_rz] = -4 * D2R * Math.sin(w); out[h.bi.lum_bend] = 3.2 * D2R * Math.sin(w);
        out[h.bi.root_rx] = (4 + 1.5 * Math.cos(2 * w)) * D2R; out[h.bi.lum_flex] = -2 * D2R;
        out[h.bi.root_tx] = -0.02 * h.geom.s * Math.sin(w);
      },
      target(h, t, out) {
        baseTo(h, out); const ph = this.phase(h, t); this.legs(h, out, ph);
        // 골반 높이: 두 발의 가장 낮은 점이 지면에 닿도록 (매끄러운 최솟값)
        const sc = h.scratch, q = this.q; q.set(out); q[h.bi.root_ty] = 0; q[h.bi.root_tz] = 0; sc.q.set(q); sc.fk();
        let acc = 0; const beta = 140;
        for (const f of h.spec.feet) for (const pt of [f.heel, f.toe]) { sc.toWorld(f.body, pt, this.pt); acc += Math.exp(-beta * (this.pt[1] + 1)); }
        out[h.bi.root_ty] = -(-Math.log(acc) / beta - 1) + 0.004;
      },
      grf(h, t) {
        const ph = this.phase(h, t), mb = h.mb, BW = (h.massCarried || mb.totalMass()) * mb.g, v = h.P.speed / 1.25, out = [];
        for (const [f, off, sx] of [[h.spec.feet[0], 0, 1], [h.spec.feet[1], 0.5, -1]]) {
          let p = ph + off; p -= Math.floor(p);
          if (p >= 0.62) continue;
          const u = p / 0.62;
          const V0 = hermite(GRF_V, u), dev = V0 - 1;
          // 속도에 따라 두 봉우리는 커지고 중간 골은 깊어진다
          const V = Math.max(0, V0 + (v * v - 1) * (dev > 0 ? 1.5 : 0.8) * dev * smooth((u - 0.08) / 0.1) * smooth((0.95 - u) / 0.1));
          const AP = hermite(GRF_AP, u) * (0.5 + 0.5 * v);
          const c = mb.toWorld(f.body, [0, f.heel[1], hermite(COP_Z, u) * h.geom.s], [0, 0, 0]);
          out.push({ foot: f.name, body: f.body, p: [c[0], Math.min(c[1], 0.01), c[2]], f: [sx * 0.04 * BW * Math.sin(Math.PI * u), V * BW, AP * BW], heel: mb.toWorld(f.body, f.heel, [0, 0, 0]), toe: mb.toWorld(f.body, f.toe, [0, 0, 0]) });
        }
        return out;
      },
    },
    {
      // 손바닥 위의 물체를 쥐고(발가락으로 눌러 여섯 번째 손가락을 오므림) 손을 뒤집었다가 되돌린다. 팔 운동은 정해 두고, 물체·손가락은 힘으로 풀린다.
      id: 'grip', cyc: 1, label: '쥐고 뒤집기', icon: 'grip',
      params: [{ id: 'tempo', label: '1회', unit: 's', min: 7.5, max: 20, step: 0.5, def: 9 }, { id: 'press', label: '발가락 누름', unit: 'N', min: 0, max: 30, step: 1, def: 14 }, { id: 'flip', label: '뒤집기', unit: '', min: 0, max: 1, step: 1, def: 1, toggle: true }],
      init(h) { h.grfMode = 'stance'; },
      // 한 주기(초): 오른발 누름(뿌리 오므림) → 왼발 누름(끝 오므림) → 손 뒤집기 → 버티기 → 되돌리기 → 왼발 뗌 → 오른발 뗌
      tc(h, t) { const T = h.P.tempo; return t - Math.floor(t / T) * T; },
      win(x, on, off, ru, rd) { return smooth((x - on) / ru) * (1 - smooth((x - off) / rd)); },
      turn(h, t) { return h.P.flip ? this.win(this.tc(h, t), 2.7, h.P.tempo - 3.5, 1.1, 1.1) : 0; },
      forces(h, t) { const x = this.tc(h, t), T = h.P.tempo; h.toeF.r = h.P.press * this.win(x, 0.5, T - 1.15, 0.3, 0.25); h.toeF.l = h.P.press * this.win(x, 1.3, T - 2.05, 0.3, 0.25); },
      target(h, t, out) {
        baseTo(h, out); const k = this.turn(h, t);
        // 팔꿈치를 옆구리에 붙이고 아래팔을 앞으로: 어깨를 벌리면 손바닥이 새끼손가락 쪽으로 기울어 물체가 굴러 나간다
        set(h, out, 'r_sh_flex', -2.5); set(h, out, 'r_sh_abd', 1.5); set(h, out, 'r_sh_rot', -6); set(h, out, 'r_elbow', 91); set(h, out, 'r_prosup', 174 * k); set(h, out, 'r_wrist_flex', 6); set(h, out, 'r_wrist_dev', 0);
        set(h, out, 'neck_flex', 22); set(h, out, 'neck_rot', -12);
      },
    },
    {
      id: 'kneeext', cyc: 1, label: '앉아서 무릎 펴기', icon: 'kneeext', props: ['chair'],
      params: [{ id: 'load', label: '발목 추', unit: 'kg', min: 0, max: 15, step: 0.5, def: 3 }, { id: 'tempo', label: '1회', unit: 's', min: 2, max: 10, step: 0.5, def: 4 }, { id: 'vol', label: '힘 주기', unit: '', min: 0, max: 1, step: 1, def: 1, toggle: true }],
      init(h) { h.free(['r_knee', 'r_ankle'], h.P.vol ? 1 : 2); h.addLoad('r_knee', h.P.load, [0, -0.4 * h.geom.s, 0]); },
      target(h, t, out) {
        baseTo(h, out); const g = h.geom;
        out[h.bi.root_ty] = g.hAnk + g.shank + 0.08 * g.s; out[h.bi.root_rx] = -6 * D2R;
        for (const sd of ['r_', 'l_']) { set(h, out, sd + 'hip_flex', 82); set(h, out, sd + 'knee', 88); set(h, out, sd + 'sh_flex', 22); set(h, out, sd + 'elbow', 62); set(h, out, sd + 'prosup', 150); }
        if (h.P.vol) set(h, out, 'r_knee', 88 - 74 * cyc(t, h.P.tempo));
      },
    },
    {
      id: 'relax', label: '팔 힘 빼기', icon: 'relax', params: [{ id: 'rest', label: '팔 받침', unit: '', min: 0, max: 1, step: 1, def: 0, toggle: true }],
      init(h) { h.grfMode = 'stance'; h.free(R_ARM, 2); if (h.P.rest) { h.mode[h.bi.r_sh_flex] = 0; h.mode[h.bi.r_sh_abd] = 0; h.mode[h.bi.r_sh_rot] = 0; h.mode[h.bi.r_elbow] = 0; } },
      target(h, t, out) { baseTo(h, out); if (h.P.rest) { set(h, out, 'r_sh_flex', 35); set(h, out, 'r_elbow', 60); set(h, out, 'r_prosup', 30); } },
    },
    {
      id: 'pose', label: '자세 직접 조절', icon: 'pose', props: ['dumbbell'],
      params: [{ id: 'elbow', label: '팔꿈치', unit: '°', min: 0, max: 140, step: 5, def: 60 }, { id: 'shf', label: '어깨 앞', unit: '°', min: -30, max: 150, step: 5, def: 20 }, { id: 'sha', label: '어깨 옆', unit: '°', min: 0, max: 80, step: 5, def: 10 },
        { id: 'wrist', label: '손목', unit: '°', min: -60, max: 70, step: 5, def: 0 }, { id: 'pro', label: '회내', unit: '°', min: 0, max: 160, step: 5, def: 60 }, { id: 'load', label: '하중', unit: 'kg', min: 0, max: 20, step: 0.5, def: 0 }],
      init(h) { h.grfMode = 'stance'; h.free(R_ARM); h.addLoad('r_wrist_dev', h.P.load, HANDP.map((v) => v * h.geom.s), dbI(h.P.load)); },
      target(h, t, out) { baseTo(h, out); set(h, out, 'r_elbow', h.P.elbow); set(h, out, 'r_sh_flex', h.P.shf); set(h, out, 'r_sh_abd', h.P.sha); set(h, out, 'r_wrist_flex', h.P.wrist); set(h, out, 'r_prosup', h.P.pro); },
    },
  ];
}

// ===================================================================== 시각 자료 (H=1.75 m 기준, 미터)
function humanVis(s) {
  const skin = [
    { seg: 'pelvis', sec: [[-0.105, 0.05, 0.065], [-0.06, 0.115, 0.098], [0, 0.166, 0.108], [0.06, 0.158, 0.103], [0.12, 0.146, 0.098], [0.17, 0.14, 0.095]] },
    { seg: 'torso', sec: [[-0.03, 0.138, 0.094], [0.06, 0.14, 0.098], [0.16, 0.152, 0.108, 0, 0.004], [0.26, 0.168, 0.118, 0, 0.01], [0.34, 0.178, 0.112, 0, 0.006], [0.4, 0.168, 0.1], [0.44, 0.11, 0.08, 0, -0.008], [0.47, 0.06, 0.06, 0, -0.02]] },
    { seg: 'head', sec: [[-0.02, 0.054, 0.057], [0.05, 0.05, 0.055], [0.085, 0.06, 0.074, 0, 0.008], [0.135, 0.074, 0.094, 0, 0.012], [0.19, 0.076, 0.097, 0, 0.01], [0.232, 0.062, 0.08, 0, 0.006], [0.257, 0.03, 0.04]] },
  ];
  const side = [
    { seg: 'humerus', sec: [[0.045, 0.03, 0.032], [0.02, 0.052, 0.054], [-0.03, 0.055, 0.056], [-0.1, 0.05, 0.052], [-0.2, 0.044, 0.047], [-0.29, 0.04, 0.042], [-0.3255, 0.038, 0.04]] },
    { seg: 'forearm', sec: [[0.02, 0.036, 0.038], [0, 0.04, 0.042], [-0.06, 0.044, 0.041], [-0.15, 0.036, 0.032], [-0.23, 0.029, 0.022], [-0.2555, 0.028, 0.02]] },
    { seg: 'hand', sec: [[0.01, 0.026, 0.018], [-0.03, 0.04, 0.016], [-0.09, 0.043, 0.013], [-0.108, 0.038, 0.011]], fingers: true },
    { seg: 'femur', sec: [[0.07, 0.06, 0.075], [0.02, 0.086, 0.094], [-0.08, 0.087, 0.093], [-0.23, 0.072, 0.078], [-0.37, 0.057, 0.061], [-0.4288, 0.054, 0.058]] },
    { seg: 'tibia', sec: [[0.03, 0.05, 0.054], [0, 0.054, 0.058], [-0.05, 0.052, 0.056], [-0.13, 0.055, 0.062, 0, -0.012], [-0.28, 0.042, 0.046, 0, -0.006], [-0.39, 0.033, 0.036], [-0.4305, 0.034, 0.038]] },
    { seg: 'foot', axis: 'z', sec: [[-0.0665, 0.03, 0.03, 0, -0.038], [-0.03, 0.037, 0.037, 0, -0.031], [0.03, 0.043, 0.033, 0, -0.035], [0.1, 0.049, 0.022, 0, -0.046], [0.16, 0.046, 0.015, 0, -0.053], [0.2, 0.03, 0.01, 0, -0.058]] },
  ];
  // 뼈: [분절, 시작, 끝, 반지름, 끝 팽대]
  const bones = [
    ['humerus', [0, 0, 0], [0, -0.3255, 0], 0.012, 0.024], ['forearm', [0.012, 0, 0], [0.014, -0.2555, 0], 0.008, 0.013], ['forearm', [-0.014, -0.01, 0], [-0.012, -0.2555, 0], 0.008, 0.014],
    ['femur', [-0.03, -0.02, 0], [0, -0.4288, 0], 0.015, 0.034], ['tibia', [0.004, 0, 0], [0.004, -0.4305, 0], 0.014, 0.03], ['tibia', [-0.03, -0.03, -0.012], [-0.028, -0.43, -0.012], 0.006, 0.011],
  ];
  // 근육: [근육, 시작(분절, 좌표), 끝(분절, 좌표), 배 반지름, {via, belly:[시작비,끝비], flat}]
  const mus = [
    ['DELT_ANT', ['torso', [-0.14, 0.43, 0.03]], ['humerus', [-0.02, -0.13, 0.012]], 0.027, { belly: [0.05, 0.9] }],
    ['DELT_MID', ['torso', [-0.212, 0.436, 0]], ['humerus', [-0.027, -0.14, 0]], 0.03, { belly: [0.05, 0.9] }],
    ['DELT_POST', ['torso', [-0.165, 0.43, -0.06]], ['humerus', [-0.02, -0.13, -0.012]], 0.024, { belly: [0.05, 0.9] }],
    ['PEC_MAJ', ['torso', [-0.025, 0.3, 0.1]], ['humerus', [-0.006, -0.075, 0.026]], 0.036, { flat: 0.45, belly: [0.02, 0.85] }],
    ['PEC_MAJ', ['torso', [-0.03, 0.36, 0.09]], ['humerus', [-0.006, -0.065, 0.026]], 0.028, { flat: 0.45, belly: [0.02, 0.85] }],
    ['LAT', ['torso', [-0.04, 0.1, -0.092]], ['humerus', [0.012, -0.07, 0.004]], 0.04, { flat: 0.4, belly: [0.02, 0.88] }],
    ['INFRA', ['torso', [-0.07, 0.36, -0.1]], ['humerus', [-0.022, -0.012, -0.02]], 0.026, { flat: 0.45, belly: [0.05, 0.85] }],
    ['BIC', ['humerus', [0.004, -0.03, 0.034]], ['forearm', [-0.005, -0.05, 0.016]], 0.031, { belly: [0.14, 0.8] }],
    ['BRA', ['humerus', [-0.012, -0.19, 0.022]], ['forearm', [0.006, -0.036, 0.014]], 0.021, { belly: [0.05, 0.85] }],
    ['BRD', ['humerus', [-0.028, -0.26, 0.002]], ['forearm', [-0.02, -0.235, 0.008]], 0.016, { belly: [0.05, 0.55] }],
    ['TRI', ['humerus', [0, -0.04, -0.03]], ['forearm', [0, 0.022, -0.022]], 0.034, { belly: [0.08, 0.76] }],
    ['FCR', ['humerus', [0.034, -0.318, 0.004]], ['hand', [-0.014, -0.02, 0.012]], 0.015, { belly: [0.06, 0.55] }],
    ['FCU', ['humerus', [0.036, -0.322, -0.004]], ['hand', [0.016, -0.02, 0.01]], 0.015, { belly: [0.06, 0.55] }],
    ['ECR', ['humerus', [-0.034, -0.3, 0]], ['hand', [-0.016, -0.02, -0.011]], 0.014, { belly: [0.06, 0.52] }],
    ['ECU', ['humerus', [-0.03, -0.318, -0.01]], ['hand', [0.016, -0.02, -0.011]], 0.012, { belly: [0.06, 0.52] }],
    ['PRON', ['humerus', [0.03, -0.312, 0.012]], ['forearm', [-0.014, -0.12, 0.012]], 0.011, { belly: [0.05, 0.9] }],
    ['GMAX', ['pelvis', [-0.055, 0.075, -0.09]], ['femur', [-0.025, -0.11, -0.022]], 0.05, { flat: 0.6, belly: [0.03, 0.9] }],
    ['GMED', ['pelvis', [-0.125, 0.125, -0.02]], ['femur', [-0.05, -0.012, 0]], 0.036, { flat: 0.55, belly: [0.03, 0.9] }],
    ['ILIOPSOAS', ['pelvis', [-0.045, 0.13, 0.005]], ['femur', [0.012, -0.06, 0.004]], 0.024, { belly: [0.05, 0.85] }],
    ['ADD', ['pelvis', [-0.02, -0.048, 0.02]], ['femur', [0.014, -0.26, -0.006]], 0.036, { flat: 0.6, belly: [0.04, 0.9] }],
    ['RF', ['pelvis', [-0.088, 0.06, 0.056]], ['tibia', [0, -0.065, 0.042]], 0.03, { via: ['femur', [0, -0.415, 0.056]], belly: [0.08, 0.78] }],
    ['VAS', ['femur', [-0.04, -0.1, 0.022]], ['tibia', [0, -0.065, 0.042]], 0.038, { via: ['femur', [-0.006, -0.415, 0.056]], belly: [0.04, 0.86] }],
    ['VAS', ['femur', [0.032, -0.16, 0.024]], ['tibia', [0, -0.065, 0.042]], 0.032, { via: ['femur', [0.006, -0.415, 0.056]], belly: [0.04, 0.9] }],
    ['HAM', ['pelvis', [-0.075, -0.06, -0.05]], ['tibia', [0.03, -0.05, -0.022]], 0.033, { belly: [0.06, 0.74] }],
    ['HAM', ['pelvis', [-0.085, -0.058, -0.05]], ['tibia', [-0.036, -0.045, -0.018]], 0.03, { belly: [0.06, 0.72] }],
    ['BFSH', ['femur', [-0.022, -0.22, -0.02]], ['tibia', [-0.037, -0.042, -0.016]], 0.017, { belly: [0.05, 0.85] }],
    ['GAS', ['femur', [0.024, -0.405, -0.03]], ['foot', [0, -0.03, -0.056]], 0.034, { belly: [0.03, 0.46] }],
    ['GAS', ['femur', [-0.026, -0.405, -0.03]], ['foot', [0, -0.03, -0.056]], 0.031, { belly: [0.03, 0.42] }],
    ['SOL', ['tibia', [0, -0.08, -0.032]], ['foot', [0, -0.03, -0.056]], 0.03, { flat: 0.7, belly: [0.03, 0.62] }],
    ['TA', ['tibia', [-0.016, -0.06, 0.032]], ['foot', [0.02, -0.032, 0.06]], 0.02, { belly: [0.03, 0.6] }],
    ['ES', ['pelvis', [-0.035, 0.06, -0.088]], ['torso', [-0.04, 0.33, -0.098]], 0.028, { belly: [0.02, 0.95] }],
    ['RA', ['pelvis', [-0.035, -0.03, 0.086]], ['torso', [-0.04, 0.25, 0.108]], 0.032, { flat: 0.4, belly: [0.02, 0.97] }],
    ['OBL', ['pelvis', [-0.122, 0.1, 0.03]], ['torso', [-0.115, 0.22, 0.072]], 0.04, { flat: 0.4, belly: [0.02, 0.97] }],
  ];
  return { s, skin, side, bones, mus };
}
