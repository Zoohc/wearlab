// 사용자 기구의 물리 검증: 해석해가 있는 경우(진자·스프링-질량)와 힘의 평형, 이음 한계, 물체 접촉
import { buildHuman } from '../app/js/human.js';
import { World } from '../app/js/world.js';
import { EXAMPLES } from '../app/js/examples.js';
import { GROUND, groundOf } from '../app/js/mech.js';
import { Model } from '../app/js/ui_model.js';
import { buildFrog } from '../app/js/animals.js';
let ok = true; const T = (name, cond, info = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (info ? '  ' + info : '')); if (!cond) ok = false; };
const D = Math.PI / 180, G = 9.80665;
const period = (h, i, steps, dt = 0.001) => { // 관절 i 의 진동 주기(영점을 위로 지나는 간격의 평균)
  let prev = null, last = -1, sum = 0, cnt = 0, lo = 1e9, hi = -1e9; const mid = { v: 0, n: 0 };
  const qs = []; for (let k = 0; k < steps; k++) { h.step(dt); qs.push(h.mb.q[i]); }
  const mean = qs.reduce((a, b) => a + b, 0) / qs.length;
  for (let k = 0; k < qs.length; k++) { const x = qs[k] - mean; if (prev !== null && prev < 0 && x >= 0) { const t = (k - x / (x - prev)) * dt; if (last >= 0) { sum += t - last; cnt++; } last = t; } prev = x; lo = Math.min(lo, x); hi = Math.max(hi, x); }
  let aEnd = 0; for (let k = qs.length - Math.round(1 / dt); k < qs.length; k++) aEnd = Math.max(aEnd, Math.abs(qs[k] - mean));
  let aStart = 0; for (let k = 0; k < Math.round(1 / dt); k++) aStart = Math.max(aStart, Math.abs(qs[k] - mean));
  return { T: sum / Math.max(1, cnt), cnt, aStart, aEnd };
};

{ // 1) 진자: 끝에서 매단 균일 봉. T = 2π√(2L/3g) (최소 관성 2e-5 kg·m² 보정 포함)
  const h = buildHuman(); h.setScenario('hold', { load: 0, ang: 60 });
  const L = 0.2, r = 0.005, m = 7850 * Math.PI * r * r * L, I = m * L * L / 3 + 2e-5;
  h.setMech({ links: [{ id: 'p', parent: 'body:back', joint: 'hinge', axis: 'x', dir: '-y', pos: [0, 0, 0.06], shape: 'rod', dims: [2 * r, L], mat: 'steel', lim: [-170, 170], q0: 8, d: 0 }], elems: [], objects: [] });
  for (let k = 0; k < 1500; k++) h.step(0.001); // 자세가 자리 잡을 때까지
  const i = h.bi['m:p']; h.mb.q[i] = 8 * D; h.mb.qd[i] = 0;
  const res = period(h, i, 8000), Tth = 2 * Math.PI * Math.sqrt(I / (m * G * L / 2));
  T('진자 주기가 이론값과 일치', Math.abs(res.T / Tth - 1) < 0.015, `시뮬 ${res.T.toFixed(4)} s · 이론 ${Tth.toFixed(4)} s (${((res.T / Tth - 1) * 100).toFixed(2)} %)`);
  T('감쇠 없는 진자의 진폭 유지', res.aEnd / res.aStart > 0.97 && res.aEnd / res.aStart < 1.02, `8초 뒤 ${(res.aEnd / res.aStart * 100).toFixed(1)} %`);
  T('기구를 달아도 몸의 자유도는 그대로', h.n === h.n0 + 1 && h.bi.r_elbow !== undefined);
}
{ // 2) 스프링-질량: 미끄럼 이음 + 이음 스프링. f = (1/2π)√(k/m)
  const h = buildHuman(); h.setScenario('stand');
  const d = 0.03, m = 7850 * 4 / 3 * Math.PI * (d / 2) ** 3 + 2e-3, k = 200;
  h.setMech({ links: [{ id: 's', parent: 'body:back', joint: 'slide', dir: '+x', pos: [0, 0, 0.08], shape: 'ball', dims: [d], mat: 'steel', lim: [-0.06, 0.06], q0: 0.012, k, d: 0 }], elems: [], objects: [] });
  const i = h.bi['m:s']; for (let q = 0; q < 300; q++) h.step(0.001); h.mb.q[i] = 0.012 + 0.01; h.mb.qd[i] = 0;                      // 스프링의 중립은 처음 위치(q0)
  const res = period(h, i, 4000), Tth = 2 * Math.PI * Math.sqrt(m / k);
  T('스프링-질량 주기가 이론값과 일치', Math.abs(res.T / Tth - 1) < 0.015, `시뮬 ${res.T.toFixed(4)} s · 이론 ${Tth.toFixed(4)} s`);
  T('강성을 암시적으로 풀어도 에너지가 새지 않음', res.aEnd / res.aStart > 0.9 && res.aEnd / res.aStart < 1.02, `4초 뒤 진폭 ${(res.aEnd / res.aStart * 100).toFixed(1)} %`);
}
{ // 3) 이음 한계: 중력에 눌려도 한계각 근처에서 멈춘다
  const h = buildHuman(); h.setScenario('stand');
  h.setMech({ links: [{ id: 'a', parent: 'body:back', joint: 'hinge', axis: 'x', dir: '+z', pos: [0, 0, 0.02], shape: 'bar', dims: [0.02, 0.15, 0.01], mat: 'alu', lim: [-20, 20], q0: 0 }], elems: [], objects: [] });
  for (let k = 0; k < 3000; k++) h.step(0.001);
  const q = h.mb.q[h.bi['m:a']] / D; T('이음 한계에서 멈춤', Math.abs(Math.abs(q) - 20) < 1.5 && Math.abs(h.mb.qd[h.bi['m:a']]) < 0.05, `각도 ${q.toFixed(2)}° (한계 ±20°)`);
}
{ // 4) 두 점 요소: 미는 힘 100 N 을 준 지지대 두 개 → 허리 압박력이 그만큼 줄고, 몸통 근육이 낼 굽힘 토크가 지렛대만큼 바뀐다
  const run = (pre) => { const h = buildHuman(); h.setScenario('stand'); if (pre !== null) h.setMech({ links: [], objects: [], elems: ['R', 'L'].map((s) => ({ id: 'st' + s, kind: 'spring', a: { ref: `body:${s}_para_p`, pos: [0, 0, 0.03] }, b: { ref: `body:${s}_para_t`, pos: [0, 0, 0.03] }, k: 3000, c: 30, pre })) }); for (let k = 0; k < 4000; k++) h.step(0.001); return h; };
  const h0 = run(null), h1 = run(100), e = h1.mech.elems[0];
  const up = Math.abs((e.pb[1] - e.pa[1]) / e.L);
  T('지지대가 미는 힘', Math.abs(e.T + 100) < 2, `T = ${e.T.toFixed(1)} N (당김 +)`);
  const dJ = h0.spineJ - h1.spineJ;
  T('허리 관절이 받치는 힘이 지지대가 든 만큼 줄어듦', h0.spineJ > 250 && Math.abs(dJ - 200 * up) < 6, `${h0.spineJ.toFixed(0)} → ${h1.spineJ.toFixed(0)} N (지지대 수직 성분 ${(200 * up).toFixed(0)} N)`);
  T('짐 없이 등 뒤에서만 밀면 기립근이 더 일해 압박력은 줄지 않음(실제와 같은 한계)', h1.spineAvg > h0.spineAvg - 20, `근육 포함 ${h0.spineAvg.toFixed(0)} → ${h1.spineAvg.toFixed(0)} N`);
  const i = h0.bi.lum_flex, dT = h1.tauReq[i] - h0.tauReq[i];
  const lev = [0, 1].reduce((s, k) => { const el = h1.mech.elems[k], j3 = 3 * h1.bi.lum_flex; const ux = (el.pb[0] - el.pa[0]) / el.L, uy = (el.pb[1] - el.pa[1]) / el.L, uz = (el.pb[2] - el.pa[2]) / el.L, ry = el.pb[1] - h1.mb.o[j3 + 1], rz = el.pb[2] - h1.mb.o[j3 + 2]; return s + (ry * (100 * uz) - rz * (100 * uy)); }, 0);
  T('허리 굽힘 토크 요구가 지렛대×힘 만큼 변함', Math.abs(Math.abs(dT) - Math.abs(lev)) < 0.12 * Math.abs(lev) + 0.3, `Δτ = ${dT.toFixed(2)} N·m · 지렛대 계산 ${lev.toFixed(2)} N·m`);
  T('기구를 없애면 원래 크기로', (() => { h1.setMech({ links: [], elems: [], objects: [] }); for (let k = 0; k < 200; k++) h1.step(0.001); return h1.n === h1.n0 && h1.mech.empty; })());
}
{ // 5) 물체: 바닥에 떨어뜨리면 반발 뒤 멈추고, 공 반지름 높이에 얹힌다
  const h = buildHuman(); h.setScenario('stand');
  h.setMech({ links: [], elems: [], objects: [{ id: 'o', shape: 'ball', dims: [0.064], mass: 0.06, at: 'none' }] });
  const o = h.mech.objs[0]; h.step(0.001); o.p = [0.4, 0.5, 0.3]; o.v = [0, 0, 0];
  let maxPen = 0; for (let k = 0; k < 4000; k++) { h.step(0.001); o.down = 0; maxPen = Math.max(maxPen, 0.032 - o.p[1]); }
  T('공이 바닥에 얹혀 멈춤', Math.abs(o.p[1] - 0.032) < 0.001 && Math.hypot(...o.v) < 0.02, `높이 ${(o.p[1] * 1000).toFixed(2)} mm · 속도 ${(Math.hypot(...o.v) * 1000).toFixed(1)} mm/s · 최대 침투 ${(maxPen * 1000).toFixed(1)} mm`);
  // 원통을 눕혀 굴리면 미끄러지지 않고 구른다: v ≈ ω r
  h.setMech({ links: [], elems: [], objects: [{ id: 'c', shape: 'cyl', dims: [0.05, 0.11], mass: 0.12, at: 'none' }] });
  const c = h.mech.objs[0]; h.step(0.001); c.p = [0.4, 0.0252, 0.3]; c.R = [1, 0, 0, 0, 0, -1, 0, 1, 0]; c.v = [0.25, 0, 0]; c.w = [0, 0, 0];
  for (let k = 0; k < 600; k++) { h.step(0.001); c.down = 0; }
  const wAx = c.w[0] * c.R[1] + c.w[1] * c.R[4] + c.w[2] * c.R[7], vr = Math.abs(wAx) * 0.025, vx = Math.hypot(c.v[0], c.v[2]);
  T('눕힌 원통이 미끄러지지 않고 구름(v = ωr, 처음 속도의 2/3 근처)', vx > 0.11 && vx < 0.175 && Math.abs(vr / vx - 1) < 0.06, `v = ${(vx * 100).toFixed(1)} cm/s · ωr = ${(vr * 100).toFixed(1)} cm/s`);
}
// ---------------------------------------------------------------- 6) 여섯 번째 손가락: 회로·펌웨어까지 함께 돌려, 손을 뒤집어도 물체가 잡혀 있는지
const ex = (id) => JSON.parse(JSON.stringify(EXAMPLES.find((e) => e.id === id).build));
const gripRun = (edit, secs = 27.5) => {
  const w = new World(); w.addSubject(buildHuman()); const b = ex('sixth_finger'); if (edit) edit(b); w.loadBuild('human', b); const h = w.subj; let inv = 0, held = 0, iMax = 0, fMax = 0, vMin = 9;
  for (let i = 0; i < secs * 1000; i++) { w.step(); const o = h.mech.objs[0]; if (h.mb.q[h.bi.r_prosup] > 150 * D) { inv++; held += o.held; } const bt = w.device('BAT1'); if (bt && i > 500) { iMax = Math.max(iMax, Math.abs(bt.s.i)); vMin = Math.min(vMin, w.mcu.s.v5); } const l = h.mech.linkById.get('f2'); if (l) fMax = Math.max(fMax, l.fnAvg); }
  const o = h.mech.objs[0]; return { w, h, o, held: held / Math.max(1, inv), iMax, fMax, vMin, faults: w.build.devices.filter((d) => d.fault).length };
};
{
  const r = gripRun();
  T('여섯 번째 손가락: 공(60 g)을 쥐고 세 번 뒤집어도 떨어뜨리지 않음', r.o.drops === 0 && r.o.carried === 3 && r.held > 0.99, `떨어뜨림 ${r.o.drops} · 버틴 횟수 ${r.o.carried} · 뒤집힌 동안 쥠 ${(r.held * 100).toFixed(0)} % · 끝마디 힘 최대 ${r.fMax.toFixed(1)} N`);
  T('여섯 번째 손가락: 전원이 버팀(리셋·손상 없음)', r.faults === 0 && r.w.mcu.s.resets === 0 && r.vMin > 4.8, `배터리 최대 ${r.iMax.toFixed(2)} A · 5 V 레일 최저 ${r.vMin.toFixed(2)} V`);
  const massOnHand = r.h.mech.mass + r.w.build.devices.filter((d) => /^J:|^K:/.test(d.mount)).reduce((s, d) => s + 0.0134, 0);
  T('여섯 번째 손가락: 손에 얹히는 무게가 수십 그램', massOnHand > 0.02 && massOnHand < 0.09, `${(massOnHand * 1000).toFixed(0)} g (뼈대 ${(r.h.mech.mass * 1000).toFixed(0)} g + 서보 2개)`);
  const n = gripRun((b) => { b.devices = []; b.wires = []; });
  T('장치 없이는 뒤집을 때마다 떨어뜨림', n.o.drops === 3 && n.o.carried === 0, `떨어뜨림 ${n.o.drops}`);
  const hv = gripRun((b) => { b.mech.objects[0].mass = 0.35; });
  T('무거운 물체(350 g)는 마이크로 서보로 못 버팀', hv.o.carried === 0 && hv.o.drops >= 3, `떨어뜨림 ${hv.o.drops}`);
  const wk = gripRun((b) => { b.P.press = 1; });
  T('발가락을 약하게(1 N) 누르면 덜 오므려 놓침', wk.o.carried === 0, `떨어뜨림 ${wk.o.drops}`);
  const cy = gripRun((b) => { Object.assign(b.mech.objects[0], { shape: 'cyl', dims: [0.05, 0.11], mass: 0.12 }); });
  T('원통(Ø50×110 mm, 120 g)도 쥠', cy.o.carried >= 2 && cy.held > 0.95, `버틴 횟수 ${cy.o.carried} · 떨어뜨림 ${cy.o.drops}`);
}
// ---------------------------------------------------------------- 7) 척추 옆 지지대: 배낭 20 kg 보행
const walkRun = (edit, settle = 4, cyc = 4) => {
  const w = new World(); w.addSubject(buildHuman()); const b = ex('spine_struts'); if (edit) edit(b); w.loadBuild('human', b); const h = w.subj, mus = h.mus, Tg = h.cycleTime();
  for (let i = 0; i < settle * 1000; i++) w.step();
  const N = Math.round(cyc * Tg * 1000); let met = 0, sp = 0, ra = 0, ob = 0, es = 0, f = 0, fmin = 1e9, fmax = -1e9, pw = 0, moved = 0, x0 = w.device('LA1') ? w.device('LA1').s.x : 0;
  for (let i = 0; i < N; i++) { w.step(); met += h.metW; sp += h.spineN; ra += mus.act[mus.index.R_RA] + mus.act[mus.index.L_RA]; ob += mus.act[mus.index.R_OBL] + mus.act[mus.index.L_OBL]; es += mus.act[mus.index.R_ES] + mus.act[mus.index.L_ES];
    if (h.mech && h.mech.elems.length) { const a = -h.mech.elems[0].T; f += a; fmin = Math.min(fmin, a); fmax = Math.max(fmax, a); } const bt = w.device('BAT1'); if (bt) pw += Math.abs(bt.s.i * bt.s.v); const la = w.device('LA1'); if (la) { moved += Math.abs(la.s.x - x0); x0 = la.s.x; } }
  return { w, h, met: met / N, sp: sp / N, ra: ra / N / 2, ob: ob / N / 2, es: es / N / 2, f: f / N, fmin, fmax, pw: pw / N, moved, faults: w.build.devices.filter((d) => d.fault).map((d) => d.id + ' ' + d.fault).join('; ') };
};
{
  const b0 = walkRun((b) => { b.devices = []; b.wires = []; b.mech = { links: [], elems: [], objects: [] }; }), a = walkRun();
  const pc = (x, y) => ((y / x - 1) * 100).toFixed(1) + ' %';
  T('지지대: 로드셀 되먹임으로 목표 힘(98 N) 근처를 유지', Math.abs(a.f - 98) < 12 && a.fmin > 60 && a.fmax < 135, `평균 ${a.f.toFixed(0)} N (${a.fmin.toFixed(0)}~${a.fmax.toFixed(0)}) · 손상 ${a.faults || '없음'}`);
  T('지지대: 허리 압박력 감소', a.sp < 0.88 * b0.sp, `${b0.sp.toFixed(0)} → ${a.sp.toFixed(0)} N (${pc(b0.sp, a.sp)})`);
  T('지지대: 복직근·복사근 활성도 감소', a.ra < 0.75 * b0.ra && a.ob < 0.9 * b0.ob, `복직근 ${(b0.ra * 100).toFixed(1)} → ${(a.ra * 100).toFixed(1)} % · 복사근 ${(b0.ob * 100).toFixed(1)} → ${(a.ob * 100).toFixed(1)} % · 기립근 ${(b0.es * 100).toFixed(1)} → ${(a.es * 100).toFixed(1)} %`);
  T('지지대: 대사율은 조금만 줄어듦(다리가 여전히 짐을 든다)', a.met < b0.met && a.met > 0.93 * b0.met, `${b0.met.toFixed(0)} → ${a.met.toFixed(0)} W (${pc(b0.met, a.met)})`);
  T('지지대: 걷는 동안 액추에이터는 거의 쉬고(스스로 잠김) 전력도 작음', a.pw < 6 && a.moved < 0.02, `평균 ${a.pw.toFixed(1)} W · 4걸음주기 동안 움직인 거리 ${(a.moved * 1000).toFixed(1)} mm`);
  const mis = walkRun((b) => { b.P.pack = 0; });
  T('짐 없이 같은 힘으로 밀면 이득이 없음(기립근이 더 일함)', mis.sp > 0.97 * walkRun((b) => { b.P.pack = 0; b.devices = []; b.wires = []; b.mech = { links: [], elems: [], objects: [] }; }).sp, `허리 압박력 ${mis.sp.toFixed(0)} N · 기립근 ${(mis.es * 100).toFixed(1)} %`);
  const stiff = walkRun((b) => { for (const e of b.mech.elems) { e.k = 40000; e.c = 200; } });
  T('스프링이 너무 단단하면 걸을 때마다 힘이 크게 출렁임', stiff.fmax - stiff.fmin > 1.6 * (a.fmax - a.fmin), `힘 변동 폭 ${(a.fmax - a.fmin).toFixed(0)} → ${(stiff.fmax - stiff.fmin).toFixed(0)} N`);
}
// ---------------------------------------------------------------- 직접 만든 이음·요소에 다른 부품 달기
{ // 경첩에 기어 모터와 각도 센서
  const w = new World(); w.addSubject(buildHuman()); w.setActive('human');
  const mech = { links: [{ id: 'b', name: 'b', parent: 'body:R_farm', joint: 'fixed', shape: 'bar', dims: [0.03, 0.04, 0.01], mat: 'alu' }, { id: 'a', name: 'a', parent: 'link:b', joint: 'hinge', axis: 'x', shape: 'bar', dims: [0.02, 0.12, 0.008], mat: 'alu', lim: [-90, 90], q0: 0 }], elems: [], objects: [] };
  w.loadBuild('human', { scenario: 'stand', P: {}, mech, code: '', devices: [{ id: 'PSU1', type: 'supply', mount: 'bench', p: { volt: 6, ilim: 3 } }, { id: 'M1', type: 'motor', mount: 'J:a', p: {} }, { id: 'ANG1', type: 'angle', mount: 'J:a', p: {} }, { id: 'PSU2', type: 'supply', mount: 'bench', p: { volt: 5, ilim: 1 } }],
    wires: [{ a: 'PSU2.+', b: 'ANG1.VCC' }, { a: 'PSU2.-', b: 'ANG1.GND' }] }, false);
  for (let i = 0; i < 600; i++) w.step();
  const s = w.subj, dof = s.mech.linkById.get('a').dof, q0 = s.mb.q[dof] / D, an = w.device('ANG1');
  w.addWire('PSU1.+', 'M1.M+'); w.addWire('PSU1.-', 'M1.M-');
  for (let i = 0; i < 1500; i++) w.step();
  const q1 = s.mb.q[dof] / D, v1 = w.ck.vd(an.n.OUT, an.n.GND);
  T('직접 만든 경첩에 단 기어 모터가 링크를 돌리고 각도 센서가 그 각도를 읽음', Math.abs(q0) < 3 && q1 > 80 && Math.abs(v1 - 5 * (q1 + 30) / 180) < 0.02 && !w.build.devices.some((d) => d.fault), `각도 ${q0.toFixed(1)} → ${q1.toFixed(1)}°, 센서 ${v1.toFixed(3)} V (식 ${(5 * (q1 + 30) / 180).toFixed(3)} V)`);
}
{ // 케이블에 리니어 액추에이터: 줄이면 힘줄처럼 당겨 경첩이 굽는다
  const w = new World(); w.addSubject(buildHuman()); w.setActive('human');
  const mech = { links: [{ id: 'b', name: 'b', parent: 'body:R_farm', joint: 'fixed', shape: 'bar', dims: [0.03, 0.04, 0.01], mat: 'alu' }, { id: 'a', name: 'a', parent: 'link:b', joint: 'hinge', axis: 'x', shape: 'bar', dims: [0.02, 0.12, 0.008], mat: 'alu', lim: [-10, 120], q0: 0, k: 0.3 }],
    elems: [{ id: 'c', name: 'c', kind: 'cable', a: { ref: 'link:b', pos: [0, 0, 0.03] }, b: { ref: 'link:a', pos: [0, 0.08, 0.02] }, k: 20000, c: 40 }], objects: [] };
  w.loadBuild('human', { scenario: 'stand', P: {}, mech, code: '', devices: [{ id: 'PSU1', type: 'supply', mount: 'bench', p: { volt: 12, ilim: 3 } }, { id: 'LA1', type: 'linact', mount: 'E:c', p: { model: 'mid', home: 50 } }], wires: [] }, false);
  for (let i = 0; i < 800; i++) w.step();
  const s = w.subj, dof = s.mech.linkById.get('a').dof, e = s.mech.elemById.get('c'), q0 = s.mb.q[dof] / D, L0 = e.L;
  w.addWire('PSU1.+', 'LA1.M-'); w.addWire('PSU1.-', 'LA1.M+'); // 줄이는 방향
  for (let i = 0; i < 1500; i++) w.step();
  const q1 = s.mb.q[dof] / D;
  T('케이블에 단 리니어 액추에이터가 줄을 당겨 경첩을 굽힘(힘줄 구동)', q1 > q0 + 20 && e.L < L0 - 0.015 && e.Tavg > 1, `각도 ${q0.toFixed(1)} → ${q1.toFixed(1)}°, 케이블 ${(L0 * 1000).toFixed(1)} → ${(e.L * 1000).toFixed(1)} mm, 장력 ${e.Tavg.toFixed(1)} N`);
}
// ---------------------------------------------------------------- 평지(조립대)에서 만들어 몸에 붙이기
{ // 평지에 세운 기둥 끝의 진자: 몸과 무관하게 세상에 고정되어 있다
  const h = buildHuman(); h.setScenario('walk', { speed: 1.25, pack: 0 });
  const L = 0.2, r = 0.005, m = 7850 * Math.PI * r * r * L, I = m * L * L / 3 + 2e-5;
  h.setMech({ links: [{ id: 'post', parent: GROUND, joint: 'fixed', shape: 'rod', dims: [0.02, 0.4], mat: 'alu' }, { id: 'p', parent: 'link:post', joint: 'hinge', axis: 'x', dir: '-y', shape: 'rod', dims: [2 * r, L], mat: 'steel', lim: [-170, 170], q0: 8, d: 0 }], elems: [], objects: [] });
  for (let k = 0; k < 600; k++) h.step(0.001);
  const i = h.bi['m:p'], g = h.gDof; h.mb.q[i] = 8 * D; h.mb.qd[i] = 0;
  const res = period(h, i, 8000), Tth = 2 * Math.PI * Math.sqrt(I / (m * G * L / 2)), tip = h.mb.toWorld(h.mech.linkById.get('post').b, [0, 0, 0], [0, 0, 0]), gp = groundOf(h).pos;
  T('평지에 세운 진자의 주기가 이론값과 일치(사람이 옆에서 걷는 동안)', Math.abs(res.T / Tth - 1) < 0.015 && res.aEnd / res.aStart > 0.97, `시뮬 ${res.T.toFixed(4)} s · 이론 ${Tth.toFixed(4)} s · 진폭 유지 ${(res.aEnd / res.aStart * 100).toFixed(1)} %`);
  T('평지의 고정점은 움직이지 않음', g >= h.n0 && h.mb.q[g] === 0 && h.mb.qd[g] === 0 && Math.hypot(tip[0] - gp[0], tip[1] - gp[1], tip[2] - gp[2]) < 1e-9, `자리 (${tip.map((v) => v.toFixed(2)).join(', ')})`);
}
{ // 평지에 무거운 것을 세워도 몸에는 실리지 않는다
  const run = (mech) => { const h = buildHuman(); h.setScenario('stand'); if (mech) h.setMech(mech); for (let k = 0; k < 2500; k++) h.step(0.001); let f = 0; for (const g of h.grf) f += g.f[1]; return { f, mc: h.massCarried, n0: h.n0, n: h.n, sp: h.spineAvg }; };
  const a = run(null), b = run({ links: [{ id: 'blk', parent: GROUND, joint: 'fixed', shape: 'bar', dims: [0.2, 0.2, 0.06], mat: 'steel' }, { id: 'arm', parent: 'link:blk', joint: 'hinge', axis: 'x', shape: 'bar', dims: [0.03, 0.2, 0.01], mat: 'steel', lim: [-60, 60], q0: 20 }], elems: [], objects: [] });
  T('평지에 세운 기구(19 kg)는 몸의 지면반력·허리 압박력·질량에 더해지지 않음', Math.abs(b.f - a.f) < 0.5 && Math.abs(b.mc - a.mc) < 1e-9 && Math.abs(b.sp - a.sp) < 0.5 && b.n0 === a.n0, `지면반력 ${a.f.toFixed(1)} → ${b.f.toFixed(1)} N · 몸이 진 질량 ${b.mc.toFixed(2)} kg · 자유도 ${a.n} → ${b.n}(몸 ${b.n0})`);
}
{ // 평지에 놓은 물체: 제자리에 가만히 있고(떨어뜨림으로 세지 않음), 평지에 세운 링크가 내려와 닿는다
  const ball = { id: 'o', shape: 'ball', dims: [0.064], mass: 0.06, at: 'ground', mu: 0.8 };
  const h = buildHuman(); h.setScenario('stand'); h.setMech({ links: [], elems: [], objects: [ball] });
  for (let k = 0; k < 5000; k++) h.step(0.001);
  const o = h.mech.objs[0], gp = groundOf(h).pos;
  T('평지의 공은 조립대 위에 가만히 놓여 있음(5초)', o.live && o.drops === 0 && Math.abs(o.p[1] - 0.032) < 0.004 && Math.hypot(o.p[0] - gp[0], o.p[2] - gp[2] - 0.1) < 0.005 && Math.hypot(...o.v) < 0.005, `높이 ${(o.p[1] * 1000).toFixed(1)} mm · 조립대 가운데에서 앞으로 ${((o.p[2] - gp[2]) * 1000).toFixed(0)} mm · 떨어뜨림 ${o.drops}`);
  const h2 = buildHuman(); h2.setScenario('stand');
  h2.setMech({ links: [{ id: 'post', parent: GROUND, joint: 'fixed', shape: 'bar', dims: [0.03, 0.09, 0.03], mat: 'alu' }, { id: 'arm', parent: 'link:post', joint: 'hinge', axis: 'x', shape: 'bar', dims: [0.03, 0.14, 0.01], mat: 'alu', lim: [-150, 0], q0: -40, d: 0.004 }], elems: [], objects: [ball] });
  let fmax = 0, moved = 0; const arm = h2.mech.linkById.get('arm'), o2 = h2.mech.objs[0];
  for (let k = 0; k < 3000; k++) { h2.step(0.001); fmax = Math.max(fmax, arm.fnAvg); moved = Math.max(moved, Math.hypot(o2.p[0] - gp[0], o2.p[2] - gp[2] - 0.1)); }
  T('평지에 세운 링크가 중력으로 내려와 공에 얹힘', h2.mb.q[arm.dof] / D < -60 && h2.mb.q[arm.dof] / D > -148 && arm.fnAvg > 0.05 && moved < 0.03 && o2.p[1] > 0.028, `팔 각도 ${(h2.mb.q[arm.dof] / D).toFixed(1)}° · 공을 누르는 힘 ${arm.fnAvg.toFixed(2)} N(최대 ${fmax.toFixed(2)} N) · 공이 밀린 거리 ${(moved * 1000).toFixed(0)} mm · 공 높이 ${(o2.p[1] * 1000).toFixed(1)} mm`);
}
{ // 개구리 다리: 평지와 물체 바닥은 받침대 윗면(0.9 m)
  const f = buildFrog(); f.setMech({ links: [{ id: 'a', parent: GROUND, joint: 'fixed', shape: 'bar', dims: [0.01, 0.03, 0.01], mat: 'pla' }], elems: [], objects: [{ id: 'o', shape: 'ball', dims: [0.02], mass: 0.02, at: 'ground', off: [0, 0.03, 0] }] });
  for (let k = 0; k < 1500; k++) f.step(0.001);
  const o = f.mech.objs[0], top = f.mb.toWorld(f.mech.linkById.get('a').b, [0, 0, 0], [0, 0, 0]);
  T('개구리 다리의 평지는 받침대 위', Math.abs(top[1] - 0.9) < 1e-9 && Math.abs(o.p[1] - 0.91) < 0.003, `조립대 높이 ${top[1].toFixed(3)} m · 공 중심 ${o.p[1].toFixed(4)} m`);
}
{ // 모델 탭의 논리: 견본을 평지에 세웠다가 몸에 붙이면 몸에서 바로 만든 것과 똑같다 / 몸에 붙인 것을 평지로 내려 시험하고 다시 붙인다
  const stub = (w) => ({ w, tab: 'model', state: 'half', g: { mech: { setSel() {}, sync() {}, plateOn: false, platePick: false }, focusMech() { return true; }, focus() {}, reveal() {} }, app: { changed() {} }, render() {}, _sites() {}, setState() {} });
  const ex = EXAMPLES.find((e) => e.id === 'sixth_finger'), want = JSON.stringify(ex.build.mech.links);
  const w = new World(); w.addSubject(buildHuman()); w.setActive('human'); w.subj.setScenario('grip', { tempo: 9, press: 14, flip: 1 });
  const M = new Model(stub(w)); M.setSpace('ground'); M.addPreset('finger');
  const onG = w.mech.links[0].parent === GROUND && w.mech.objects[0].at === 'ground' && w.subj.mech.links.every((l) => l.ground) && w.subj.gDof >= 0;
  for (let k = 0; k < 1500; k++) w.step();
  const base = w.subj.mech.linkById.get('base'), bp = w.subj.mb.toWorld(base.b, base.O, [0, 0, 0]), gp = groundOf(w.subj).pos;
  T('견본을 평지에 세움(받침이 조립대 가운데, 공도 조립대 위)', onG && Math.hypot(bp[0] - gp[0], bp[2] - gp[2]) < 1e-6 && Math.abs(bp[1] + 0.002) < 1e-6 && w.subj.mech.objs[0].p[1] < 0.05, `받침 (${bp.map((v) => v.toFixed(3)).join(', ')})`);
  { const c = w.subj.mech, mb = w.subj.mb; let low = 1e9; for (const l of c.links) if (l.dof >= 0) for (const q of l.cols) { const p = mb.toWorld(l.b, q.p, [0, 0, 0]); low = Math.min(low, p[1] - q.r); }
    const f1 = mb.q[c.linkById.get('f1').dof] / D, f2 = mb.q[c.linkById.get('f2').dof] / D, vmax = Math.max(...c.links.filter((l) => l.dof >= 0).map((l) => Math.abs(mb.qd[l.dof])));
    T('구동기 없는 마디는 쓰러져 조립대 위에 눕고 판 아래로 꺼지지 않음', low > -0.004 && vmax < 0.5 && f1 > 60, `가장 낮은 곳 ${(low * 1000).toFixed(1)} mm · 첫마디 ${f1.toFixed(0)}° 끝마디 ${f2.toFixed(0)}° · 각속도 ${vmax.toFixed(2)} rad/s`); }
  M.startAttach(); const hint = M.pickSel(); M.picked('R_ulnar');
  T('몸에 붙이면 몸에서 바로 만든 견본과 정의가 같음(먼저 권하는 자리 = 원래 자리)', hint === 'R_ulnar' && JSON.stringify(w.mech.links) === want && M.space === 'body' && w.subj.gDof < 0, `권한 자리 ${hint}`);
  // 예제(부품·배선·코드까지 완성)를 통째로 평지로 내려 구동해 본다: 발가락을 누르면 조립대 위의 손가락이 굽는다
  w.loadBuild('human', JSON.parse(JSON.stringify(ex.build))); const M2 = new Model(stub(w)); M2.reset();
  M2.toGround(w.mech.links.find((l) => l.id === 'f2'));
  const devOk = w.build.devices.filter((d) => d.type === 'servo').every((d) => /^J:f[12]$/.test(d.mount));
  let qmax = 0, qmin = 1e9; const f1 = () => w.subj.mb.q[w.subj.mech.linkById.get('f1').dof] / D;
  for (let k = 0; k < 9000; k++) { w.step(); const q = f1(); if (k > 1500) { qmax = Math.max(qmax, q); qmin = Math.min(qmin, q); } }
  T('평지로 내려도 부품은 그대로 달려 있고, 발가락 누름에 따라 조립대 위에서 굽었다 펴짐(끝이 판에 닿으면 멈춤)', M2.space === 'ground' && devOk && w.mech.links[0].parent === GROUND && w.mech.links[0].home === 'body:R_ulnar' && qmax > 80 && qmin < 15 && !w.build.devices.some((d) => d.fault), `첫마디 각도 ${qmin.toFixed(0)}~${qmax.toFixed(0)}° · 서보 ${w.build.devices.filter((d) => d.type === 'servo').map((d) => d.mount).join(' ')}`);
  M2.startAttach(); M2.picked('R_ulnar'); const o = w.subj.mech.objs[0]; o.live = false; o.drops = 0; o.carried = 0;
  for (let k = 0; k < 30000; k++) w.step();
  T('다시 손날에 붙이면 원래대로 공을 쥐고 뒤집음', JSON.stringify(w.mech.links) === want && o.carried >= 2 && o.drops === 0, `버팀 ${o.carried} · 떨어뜨림 ${o.drops}`);
}
process.exit(ok ? 0 : 1);
