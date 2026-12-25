// 모델링 탭만으로(견본 버튼 없이) 여섯 번째 손가락과 척추 옆 지지대를 처음부터 만들어, 실제로 동작하는지 본다.
//  · 버튼·슬라이더·선택 상자는 화면의 것을 그대로 누르고 움직인다. 몸에서 자리 고르기는 3D 표식을 누른다.
//  · 부품·배선·코드는 예제의 것을 쓰되, 붙이는 자리는 방금 만든 기구(J:L2 등)로 바꾼다.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const p = await ctx.newPage(); const errs = [];
p.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/404/.test(t)) errs.push(t); });
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
await p.goto('http://127.0.0.1:8765/index.html?paused'); await p.waitForFunction(() => window.__wl && window.__wl.ready, null, { timeout: 40000 }); await p.waitForTimeout(500);
let fails = 0, notes = [];
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const R = (n = 0) => p.evaluate((n) => { if (n) __wl.sim(n); __wl.render(); }, n);
// 패널이 미끄러져 올라오는 중(0.3초쯤)에는 단추가 움직인다: 자리가 멈춘 뒤에 누른다
const tapSel = async (sel) => {
  const el = await p.$(sel); if (!el) throw new Error('화면에 없음: ' + sel); await el.scrollIntoViewIfNeeded(); await R();
  let bb = await el.boundingBox(); for (let k = 0; k < 12; k++) { await p.waitForTimeout(70); const b2 = await el.boundingBox(); const still = b2 && bb && Math.abs(b2.y - bb.y) < 0.5 && Math.abs(b2.x - bb.x) < 0.5; bb = b2; if (still) break; }
  await p.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.waitForTimeout(70); await R();
};
const slide = async (id, v) => { await p.evaluate(([id, v]) => { const el = document.getElementById(id); if (!el) throw new Error('슬라이더 없음: ' + id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, [id, v]); };
const pickLabel = async (aria, label) => { await p.selectOption(`select[aria-label="${aria}"]`, { label }); await p.waitForTimeout(60); await R(); };
const mech = () => p.evaluate(() => JSON.parse(JSON.stringify(__wl.world.mech)));
/** 3D 에서 부위 표식을 누른다. 다른 표식에 가려 못 맞히면 false */
const tapSite = async (site, want) => {
  for (let k = 0; k < 8; k++) { await R(); await p.waitForTimeout(60); }
  for (let tries = 0; tries < 3; tries++) {
    const xy = await p.evaluate((site) => { __wl.render(); const g = __wl.gfx, m = g.siteMarks.find((x) => x.userData.site === site && x.visible); if (!m) return null; const v = m.position.clone().project(g.camera), [w, h] = g.size; return [(v.x + 1) / 2 * w, (1 - v.y) / 2 * h, v.z]; }, site);
    if (!xy) return false;
    await p.touchscreen.tap(xy[0], xy[1]); await p.waitForTimeout(90); await R();
    if (await p.evaluate(want)) return true;
    for (let k = 0; k < 6; k++) { await R(); await p.waitForTimeout(60); }
  }
  return false;
};

const ONLY = process.env.PART || '';   // PART=3 처럼 주면 그 부분만 돌린다
if (!ONLY || ONLY.includes('1')) {
// ============================================================ 1) 여섯 번째 손가락
await tapSel('[data-sc="grip"]');
await tapSel('#tab-model');
ok(await p.$('[data-add="link:bar"]') !== null, '모델 탭에 추가 목록이 보인다');
// 받침: 손날에 고정, 막대 26×12×20 mm, 옆으로 눕힘(돌림 −90°)
await tapSel('[data-add="link:bar"]');
ok(await p.evaluate(() => __wl.ui.model.pickFor === 'parent'), '새 링크를 넣으면 곧바로 붙일 자리 고르기로 들어간다');
{
  const hit = await tapSite('R_ulnar', () => __wl.world.mech.links[0].parent === 'body:R_ulnar');
  if (!hit) { notes.push('손날 표식을 3D 에서 못 맞혀 목록으로 골랐다'); await p.evaluate(() => __wl.ui.model.picked('R_ulnar')); await R(); }
  ok((await mech()).links[0].parent === 'body:R_ulnar', '받침을 손날(새끼손가락 쪽)에 붙였다' + (hit ? ' (3D 표식을 눌러서)' : ' (목록으로)'));
}
await slide('p-m-dim0', 26); await slide('p-m-dim1', 12); await slide('p-m-dim2', 20); await slide('p-m-pos2', -2); await slide('p-m-rot1', -90); await R();
// 첫마디: 받침에 경첩, TPU 20×60×12 mm, 0~130°
await tapSel('#btn-madd'); await tapSel('[data-add="hinge"]');
await pickLabel('붙임', '링크 1');
await slide('p-m-dim0', 20); await slide('p-m-dim1', 60); await slide('p-m-dim2', 12); await slide('p-m-hi', 130); await slide('p-m-lo', 0); await pickLabel('재질', 'TPU 유연 출력물');
// 끝마디: 첫마디에 경첩, TPU 22×55×11 mm, 0~100°
await tapSel('#btn-madd'); await tapSel('[data-add="hinge"]');
await pickLabel('붙임', '링크 2');
await slide('p-m-dim0', 22); await slide('p-m-dim1', 55); await slide('p-m-dim2', 11); await slide('p-m-hi', 100); await slide('p-m-lo', 0); await pickLabel('재질', 'TPU 유연 출력물');
// 시험 물체: 공(기본 64 mm · 60 g · 오른손)
await tapSel('#btn-madd'); await tapSel('[data-add="obj:ball"]');
{
  const m = await mech(), L = m.links;
  const near = (a, bb) => a.length === bb.length && a.every((v, i) => Math.abs(v - bb[i]) < 1e-9);
  ok(L.length === 3 && m.objects.length === 1, `링크 3개와 공 1개가 생겼다 (${L.map((l) => l.id + ':' + l.joint).join(' ')})`);
  ok(L[1].parent === 'link:L1' && L[2].parent === 'link:L2' && L[1].joint === 'hinge' && L[2].joint === 'hinge', '마디 둘이 차례로 경첩으로 이어졌다');
  ok(near(L[0].dims, [0.026, 0.012, 0.02]) && near(L[1].dims, [0.02, 0.06, 0.012]) && near(L[2].dims, [0.022, 0.055, 0.011]), '치수가 견본과 같다');
  ok(near(L[0].rot, [0, -90, 0]) && near(L[0].pos, [0, 0, -0.002]) && near(L[1].lim, [0, 130]) && near(L[2].lim, [0, 100]) && L[1].mat === 'tpu' && L[2].mat === 'tpu', '자세·가동 범위·재질이 견본과 같다');
  const st = await p.evaluate(() => { const c = __wl.world.subj.mech; return { mass: c.mass, dof: c.links.filter((l) => l.dof >= 0).length, errs: c.errs }; });
  ok(st.dof === 2 && !st.errs.length, `물리에 자유도 2개로 들어갔다 (뼈대 질량 ${(st.mass * 1000).toFixed(1)} g)`);
}
await p.screenshot({ path: '/tmp/ui_model_finger.png' });
// 맨손(부품 없이): 뒤집으면 떨어뜨린다
{
  await R(20000);
  const o = await p.evaluate(() => { const o = __wl.world.subj.mech.objs[0]; return { drops: o.drops, carried: o.carried }; });
  ok(o.drops >= 1 && o.carried === 0, `장치를 구동하지 않으면 뒤집을 때 공을 떨어뜨린다 (떨어뜨림 ${o.drops}, 버팀 ${o.carried})`);
}
// 예제의 부품·배선·코드를 방금 만든 이음(J:L2, J:L3)에 달아 구동
{
  const res = await p.evaluate(() => {
    const w = __wl.world, ui = __wl.ui, mine = JSON.parse(JSON.stringify(w.mech));
    ui.loadExample('sixth_finger'); // 예제의 부품·배선·코드를 가져온 뒤, 기구만 방금 만든 것으로 바꾼다
    const map = { 'J:f1': 'J:L2', 'J:f2': 'J:L3' };
    const build = JSON.parse(JSON.stringify(w.serialize().subjects.human)); build.mech = mine; for (const d of build.devices) if (map[d.mount]) d.mount = map[d.mount];
    w.loadBuild('human', build); w.setActive('human'); const up = w.mcu && w.mcu.s.vm && !w.mcu.s.err; ui.model.reset(); ui.render();
    __wl.sim(30000);
    const o = w.subj.mech.objs[0], devs = w.build.devices;
    return { up: !!up, carried: o.carried, drops: o.drops, mounts: devs.filter((d) => d.type === 'servo').map((d) => d.mount).join(' '), faults: devs.filter((d) => d.fault).map((d) => d.id + ':' + d.fault).join(' ') };
  });
  ok(res.carried >= 2 && res.drops === 0 && !res.faults, `직접 만든 손가락에 서보를 달아 구동하면 뒤집어도 쥐고 있다 (버팀 ${res.carried}, 떨어뜨림 ${res.drops}, 서보 ${res.mounts}${res.faults ? ', 손상 ' + res.faults : ''})`);
}
await R(); await p.screenshot({ path: '/tmp/ui_model_finger_run.png' });
// 새로 열어도 기구가 남아 있다
{
  await p.evaluate(() => __wl.app.changed()); await p.waitForTimeout(1100); await p.reload(); await p.waitForFunction(() => window.__wl && window.__wl.ready, null, { timeout: 40000 }); await p.waitForTimeout(400);
  const m = await mech(); ok(m.links.length === 3 && m.objects.length === 1, `새로 열어도 만든 기구가 남아 있다 (링크 ${m.links.length}, 물체 ${m.objects.length})`);
}

}
if (!ONLY || ONLY.includes('2')) {
// ============================================================ 2) 척추 옆 지지대
await tapSel('#tab-exp'); await tapSel('[data-sc="walk"]');
await p.evaluate(() => { const el = document.querySelector('input[aria-label="배낭"]'); el.value = 20; el.dispatchEvent(new Event('input', { bubbles: true })); }); await R();
ok(await p.evaluate(() => __wl.world.subj.P.pack === 20), '배낭 슬라이더로 20 kg 을 실었다');
await p.evaluate(() => { const w = __wl.world; w.loadBuild('human', { scenario: 'walk', P: { speed: 1.25, pack: 20 }, devices: [], wires: [], code: '' }, true); w.setActive('human'); }); await R();
// 보행 주기 정수배 평균(계측 탭의 평균과 같은 값)이 찰 때까지 돌린 뒤 읽는다
const cycAvg = () => p.evaluate(() => { const w = __wl.world; for (let k = 0; k < 40 && !(w.avg && w.avg.valid); k++) __wl.sim(1000); return w.avg && w.avg.valid ? w.avg.spine : NaN; });
await R(3000); const spine0 = await cycAvg();
await tapSel('#tab-model');
for (const [side, id] of [['R', 'E1'], ['L', 'E2']]) {
  if (await p.$('#btn-madd') && !(await p.$('[data-add="elem:strut"]'))) await tapSel('#btn-madd');
  await tapSel('[data-add="elem:strut"]');
  for (const [key, site] of [['a', side + '_para_p'], ['b', side + '_para_t']]) {
    await tapSel(`[data-pick="${key}"]`);
    const want = new Function(`const e = __wl.world.mech.elems.find((x) => x.id === '${id}'); return !!e && e['${key}'].ref === 'body:${site}';`);
    const hit = await tapSite(site, want);
    if (!hit) { notes.push(`${site} 표식을 3D 에서 못 맞혀 직접 골랐다`); await p.evaluate((s) => __wl.ui.model.picked(s), site); await R(); }
  }
  await slide('p-m-ap2', 70); await slide('p-m-bp2', 70); await R();
}
{
  const m = await mech(), E = m.elems;
  ok(E.length === 2 && E.every((e) => e.kind === 'strut'), '지지대 요소 2개가 생겼다');
  ok(E[0].a.ref === 'body:R_para_p' && E[0].b.ref === 'body:R_para_t' && E[1].a.ref === 'body:L_para_p' && E[1].b.ref === 'body:L_para_t', '양 끝을 허리 벨트 척추 옆과 등 척추 옆에 걸었다');
  ok(E.every((e) => Math.abs(e.a.pos[2] - 0.07) < 1e-9 && Math.abs(e.b.pos[2] - 0.07) < 1e-9 && e.k === 3000 && e.c === 30), '등에서 70 mm 띄웠고 강성 3000 N/m · 감쇠 30 N·s/m (기본값)');
}
await p.screenshot({ path: '/tmp/ui_model_struts.png' });
{
  const res = await p.evaluate(() => {
    const w = __wl.world, ui = __wl.ui, mine = JSON.parse(JSON.stringify(w.mech));
    ui.loadExample('spine_struts');
    const map = { 'E:stR': 'E:E1', 'E:stL': 'E:E2', 'K:belt': 'belt_b' };
    const build = JSON.parse(JSON.stringify(w.serialize().subjects.human)); build.mech = mine; for (const d of build.devices) if (map[d.mount]) d.mount = map[d.mount];
    w.loadBuild('human', build); w.setActive('human'); ui.model.reset(); ui.render();
    __wl.sim(8000); w.avg = null; for (let k = 0; k < 40 && !(w.avg && w.avg.valid); k++) __wl.sim(1000); // 힘 제어가 자리 잡은 뒤 한 번 더 평균을 낸다
    const c = w.subj.mech, f = c.elems.map((e) => -e.Tavg);
    return { spine: w.avg && w.avg.valid ? w.avg.spine : NaN, f, faults: w.build.devices.filter((d) => d.fault).map((d) => d.id + ':' + d.fault).join(' ') };
  });
  const red = (1 - res.spine / spine0) * 100;
  ok(res.f.every((x) => x > 70 && x < 125) && !res.faults, `직접 만든 지지대가 힘 제어로 각각 ${res.f.map((x) => x.toFixed(0)).join(' / ')} N 을 민다 (목표 98 N)`);
  ok(red > 10, `허리 압박력 ${spine0.toFixed(0)} → ${res.spine.toFixed(0)} N (${red.toFixed(1)} % 감소)`);
}
await R(); await p.screenshot({ path: '/tmp/ui_model_struts_run.png' });
}
if (!ONLY || ONLY.includes('3')) {
// ============================================================ 3) 평지(조립대)에서 다 만든 뒤 몸에 붙이기
await p.evaluate(() => { const w = __wl.world; w.loadBuild('human', { scenario: 'grip', P: { tempo: 9, press: 14, flip: 1 }, devices: [], wires: [], code: '' }, true); w.setActive('human'); __wl.ui.model.reset(); __wl.ui.render(); }); await R();
if (await p.evaluate(() => __wl.ui.tab !== 'model')) await tapSel('#tab-model');   // 이미 모델 탭이면 누르지 않는다(켜진 탭을 다시 누르면 패널이 접힌다)
await p.evaluate(() => { if (__wl.ui.state === 'peek') __wl.ui.setState('half'); }); await p.waitForTimeout(450); await R();
if (process.env.DBG) { await p.evaluate(() => { window.__clicks = []; document.addEventListener('click', (e) => window.__clicks.push(e.target.tagName + ':' + ((e.target.closest('button') || {}).id || (e.target.closest('button') || { dataset: {} }).dataset.k || '?') + '@' + Math.round(e.clientX) + ',' + Math.round(e.clientY)), true); }); const bb = await (await p.$('#seg-space [data-k="ground"]')).boundingBox(); console.log('DBG0', JSON.stringify(bb), JSON.stringify(await p.evaluate(() => ({ state: __wl.ui.state, space: __wl.ui.model.space })))); }
await tapSel('#seg-space [data-k="ground"]');
if (process.env.DBG) console.log('DBG1', JSON.stringify(await p.evaluate(() => window.__clicks)));
if (process.env.DBG) { await p.screenshot({ path: '/tmp/ui_dbg_space.png' }); console.log('DBG2', JSON.stringify(await p.evaluate(() => { const u = __wl.ui; return { kids: [...u.panel.children].map((e) => (e.id || e.className) + ':' + Math.round(e.getBoundingClientRect().top) + '+' + Math.round(e.getBoundingClientRect().height)), panelTop: Math.round(u.panel.getBoundingClientRect().top), inner: [innerWidth, innerHeight] }; }))); }
if (process.env.DBG) console.log('DBG', JSON.stringify(await p.evaluate(() => { const u = __wl.ui, el = document.querySelector('#seg-space [data-k="ground"]'), r = el.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { space: u.model.space, tab: u.tab, state: u.state, r: [r.left, r.top, r.width, r.height].map(Math.round), at: at && at.tagName + '#' + at.id + '.' + at.className, pick: u.model.pickFor, placing: u.placing, tut: !!u.tut, scrollY: u.panel.scrollTop }; })));
ok(await p.evaluate(() => __wl.ui.model.space === 'ground' && __wl.gfx.mech.plateOn && __wl.gfx.mech.plate && __wl.gfx.mech.plate.grp.visible), '평지를 고르면 조립대(눈금판)가 나타난다');
await tapSel('[data-add="link:bar"]');
ok(await p.evaluate(() => { const m = __wl.world.mech, u = __wl.ui.model; return m.links.length === 1 && m.links[0].parent === 'body:ground' && !u.pickFor; }), '평지에서는 새 링크가 자리 고르기 없이 조립대 가운데에 선다');
await slide('p-m-dim0', 26); await slide('p-m-dim1', 12); await slide('p-m-dim2', 20); await slide('p-m-pos2', -2); await slide('p-m-rot1', -90); await R();
await tapSel('#btn-madd'); await tapSel('[data-add="hinge"]');
await slide('p-m-dim0', 20); await slide('p-m-dim1', 60); await slide('p-m-dim2', 12); await slide('p-m-hi', 130); await slide('p-m-lo', 0); await pickLabel('재질', 'TPU 유연 출력물');
await tapSel('#btn-madd'); await tapSel('[data-add="hinge"]');
await slide('p-m-dim0', 22); await slide('p-m-dim1', 55); await slide('p-m-dim2', 11); await slide('p-m-hi', 100); await slide('p-m-lo', 0); await pickLabel('재질', 'TPU 유연 출력물');
await tapSel('#btn-madd'); await tapSel('[data-add="obj:ball"]');
{
  const m = await mech(), L = m.links;
  ok(L.length === 3 && L[0].parent === 'body:ground' && L[1].parent === 'link:L1' && L[2].parent === 'link:L2' && L[1].joint === 'hinge' && L[2].joint === 'hinge' && m.objects[0].at === 'ground', `조립대 위에 받침 → 첫마디 → 끝마디가 차례로 이어지고 공도 조립대에 놓였다 (${L.map((l) => l.parent).join(' ')})`);
  const st = await p.evaluate(() => { __wl.sim(1500); const s = __wl.world.subj, c = s.mech, mb = s.mb; let low = 1e9; for (const l of c.links) if (l.dof >= 0) for (const q of l.cols) { const w = mb.toWorld(l.b, q.p, [0, 0, 0]); low = Math.min(low, w[1] - q.r); } return { low, g: s.gDof >= 0, mc: s.massCarried, ballY: c.objs[0].p[1], drops: c.objs[0].drops }; });
  ok(st.g && st.low > -0.004 && Math.abs(st.mc - 75) < 1e-6 && st.ballY < 0.05 && st.drops === 0, `조립대 위의 기구는 몸에 실리지 않고(몸 질량 ${st.mc.toFixed(2)} kg), 마디가 판 아래로 꺼지지 않는다 (가장 낮은 곳 ${(st.low * 1000).toFixed(1)} mm)`);
}
await R(); await p.screenshot({ path: '/tmp/ui_model_ground.png' });
// 조립대 위에서 구동해 본다: 예제의 부품·배선·코드를 달면 발가락 누름에 따라 굽었다 펴진다
{
  const res = await p.evaluate(() => {
    const w = __wl.world, ui = __wl.ui, mine = JSON.parse(JSON.stringify(w.mech));
    ui.loadExample('sixth_finger');
    const map = { 'J:f1': 'J:L2', 'J:f2': 'J:L3' }, build = JSON.parse(JSON.stringify(w.serialize().subjects.human)); build.mech = mine; for (const d of build.devices) if (map[d.mount]) d.mount = map[d.mount];
    w.loadBuild('human', build); w.setActive('human'); ui.model.reset(); ui.setTab('model'); ui.render();
    let lo = 1e9, hi = -1e9; const dof = () => w.subj.mech.linkById.get('L2').dof;
    for (let k = 0; k < 9000; k++) { w.step(); if (k > 1500) { const q = w.subj.mb.q[dof()] * 180 / Math.PI; lo = Math.min(lo, q); hi = Math.max(hi, q); } }
    return { lo, hi, space: ui.model.space, faults: w.build.devices.filter((d) => d.fault).map((d) => d.id + ':' + d.fault).join(' '), attachBtn: !!document.querySelector('#btn-attach') };
  });
  ok(res.space === 'ground' && res.hi > 80 && res.lo < 15 && !res.faults, `조립대 위에서 서보로 구동된다: 첫마디 ${res.lo.toFixed(0)}~${res.hi.toFixed(0)}° (끝이 판에 닿으면 멈춤)`);
  ok(res.attachBtn, '평지에 세운 것이 있으면 몸에 붙이기 버튼이 나온다');
}
await R(); await p.screenshot({ path: '/tmp/ui_model_ground_run.png' });
// 몸에 붙이기: 버튼을 누르고 3D 에서 손날 표식을 누른다
await tapSel('#btn-attach');
ok(await p.evaluate(() => __wl.ui.model.pickFor === 'attach'), '몸에 붙이기를 누르면 몸의 자리 표식이 나온다');
{
  const hit = await tapSite('R_ulnar', () => __wl.world.mech.links[0].parent === 'body:R_ulnar');
  if (!hit) { notes.push('손날 표식을 3D 에서 못 맞혀 직접 골랐다(붙이기)'); await p.evaluate(() => __wl.ui.model.picked('R_ulnar')); await R(); }
  const m = await mech(), L = m.links, near = (a, bb) => a.length === bb.length && a.every((v, i) => Math.abs(v - bb[i]) < 1e-9);
  ok(L[0].parent === 'body:R_ulnar' && L[1].parent === 'link:L1' && near(L[0].rot, [0, -90, 0]) && near(L[0].pos, [0, 0, -0.002]) && near(L[0].dims, [0.026, 0.012, 0.02]) && near(L[1].lim, [0, 130]) && near(L[2].lim, [0, 100]),
    '평지에서 만든 것이 통째로 손날에 붙었다: 몸에서 바로 만든 것과 정의가 같다' + (hit ? ' (3D 표식을 눌러서)' : ' (목록으로)'));
  ok(await p.evaluate(() => __wl.ui.model.space === 'body' && __wl.world.subj.gDof < 0 && __wl.world.build.devices.filter((d) => d.type === 'servo').every((d) => /^J:L[23]$/.test(d.mount))), '붙인 뒤에도 서보는 같은 이음에 달려 있다');
}
// 공을 오른손으로 옮기고 다시 올려놓은 뒤 쥐고 뒤집기
await tapSel('[data-mi="obj:O1"]'); await tapSel('#seg-oat [data-k="R_palm"]'); await tapSel('#btn-replace');
{
  const res = await p.evaluate(() => { __wl.sim(30000); const o = __wl.world.subj.mech.objs[0]; return { carried: o.carried, drops: o.drops, at: o.src.at }; });
  ok(res.at === 'R_palm' && res.carried >= 2 && res.drops === 0, `평지에서 만들어 붙인 손가락이 공을 쥐고 뒤집는다 (버팀 ${res.carried}, 떨어뜨림 ${res.drops})`);
}
await R(); await p.screenshot({ path: '/tmp/ui_model_attached.png' });
// 다시 평지로 내리기
await tapSel('[data-mi="link:L1"]'); await tapSel('[data-toground="L1"]');
ok(await p.evaluate(() => { const m = __wl.world.mech; return m.links[0].parent === 'body:ground' && m.links[0].home === 'body:R_ulnar' && __wl.ui.model.space === 'ground' && __wl.world.subj.gDof >= 0; }), '뿌리 링크의 평지로 내리기 버튼으로 다시 조립대에 내려온다(붙어 있던 자리를 기억)');
}
for (const n of notes) console.log('NOTE ' + n);
console.log(errs.length ? 'CONSOLE ERRORS:\n' + errs.join('\n') : 'no console errors');
console.log(fails ? `FAILED ${fails}` : 'ALL PASS');
await b.close(); process.exit(fails || errs.length ? 1 : 0);
