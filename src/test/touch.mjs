// 실제 터치 입력으로 UI 흐름을 검증한다 (일시정지 모드에서 수동 스텝)
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const p = await ctx.newPage(); const errs = [];
p.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/404/.test(t)) errs.push(t); });
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
await p.goto('http://127.0.0.1:8765/index.html?paused'); await p.waitForFunction(() => window.__wl); await p.waitForTimeout(700);
const ok = (name, cond, extra = '') => console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
const R = () => p.evaluate(() => { __wl.render(); });
const tapSel = async (sel) => { const el = await p.$(sel); if (!el) { console.log('  (없음) ' + sel); return false; } await el.scrollIntoViewIfNeeded(); const bb = await el.boundingBox(); await p.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.waitForTimeout(60); await R(); return true; };
const pinXY = (ref) => p.evaluate((ref) => { const b = __wl.ui.board, q = b.refPos(ref), r = b.cv.getBoundingClientRect(); return [r.left + q[0] * b.z + b.ox, r.top + q[1] * b.z + b.oy]; }, ref);

// 1) 탭 전환
await tapSel('#tab-parts'); ok('부품 탭으로 전환', await p.evaluate(() => __wl.ui.tab === 'parts'));
// 2) 부품 추가: 전원 → 배터리, 제어 → MCU, 기본 → LED, 저항
const addPart = async (cat, type) => { await p.evaluate(() => { __wl.ui.endPlacing(true); }); if (await p.evaluate(() => !!__wl.ui.partSel)) await tapSel('#btn-add'); const btns = await p.$$('.seg button'); for (const bt of btns) if ((await bt.textContent()) === cat) { const bb = await bt.boundingBox(); await p.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2); break; } await p.waitForTimeout(50); await tapSel(`.cat[data-type="${type}"]`); };
await addPart('전원', 'battery'); await addPart('제어', 'mcu'); await addPart('기본', 'led'); await addPart('기본', 'res');
ok('부품 4개 추가', await p.evaluate(() => __wl.world.build.devices.length === 4), await p.evaluate(() => __wl.world.build.devices.map((d) => d.id + '@' + d.mount).join(' ')));
// 3) 배선: 캔버스의 핀을 직접 눌러 잇기
await p.evaluate(() => { __wl.ui.endPlacing(); }); await tapSel('#tab-wire'); await p.waitForTimeout(350); await R(); await R();
const wireTap = async (a, bRef) => { const A = await pinXY(a); await p.touchscreen.tap(A[0], A[1]); await p.waitForTimeout(40); const B = await pinXY(bRef); await p.touchscreen.tap(B[0], B[1]); await p.waitForTimeout(40); await R(); };
await wireTap('BAT1.+', 'MCU1.VIN'); await wireTap('BAT1.-', 'MCU1.GND');
ok('핀 두 번 눌러 전선 2개 연결', await p.evaluate(() => __wl.world.build.wires.length === 2 && __wl.world.connected('BAT1.+', 'MCU1.VIN') && __wl.world.connected('BAT1.-', 'MCU1.GND')), await p.evaluate(() => JSON.stringify(__wl.world.build.wires.map((w) => w.a + '>' + w.b))));
// 4) 배선: 버튼(칩)만으로 잇기 — 블록 → 핀 칩 → 부품 칩 → 핀 칩
const blockXY = (id) => p.evaluate((id) => { const b = __wl.ui.board, d = __wl.world.device(id), r = b.cv.getBoundingClientRect(); return [r.left + (d.bx + 64) * b.z + b.ox, r.top + (d.by + 12) * b.z + b.oy]; }, id);
const chip = async (text) => { const els = await p.$$('#wbar .chip'); for (const e of els) if ((await e.textContent()).trim() === text) { await e.scrollIntoViewIfNeeded(); const bb = await e.boundingBox(); await p.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.waitForTimeout(50); await R(); return true; } console.log('  (칩 없음) ' + text); return false; };
await p.touchscreen.tap(20, 600); // 빈 곳 → 선택 해제
let xy = await blockXY('LED1'); await p.touchscreen.tap(xy[0], xy[1]); await p.waitForTimeout(60); await R();
ok('블록을 누르면 부품 선택', await p.evaluate(() => __wl.ui.board.sel && __wl.ui.board.sel.dev === 'LED1'));
await chip('A(+)'); await chip('R1'); await chip('B');
await p.evaluate(() => { __wl.ui.board.sel = { dev: 'R1' }; __wl.ui.board._float(); }); await R();
await chip('A'); await chip('MCU1'); await chip('D13');
await p.evaluate(() => { __wl.ui.board.sel = { dev: 'LED1' }; __wl.ui.board._float(); }); await R();
await chip('K(−)'); await chip('MCU1'); await chip('GND');
ok('칩 버튼으로 LED 회로 연결', await p.evaluate(() => __wl.world.connected('LED1.A', 'R1.B') && __wl.world.connected('R1.A', 'MCU1.D13') && __wl.world.connected('LED1.K', 'MCU1.GND')), await p.evaluate(() => __wl.world.build.wires.length + ' wires'));
// 5) 코드 업로드(기본 깜빡이) → LED 전류가 켜졌다 꺼졌다
await tapSel('#tab-code'); await tapSel('#btn-upload');
const led = await p.evaluate(() => { const w = __wl.world, d = w.device('LED1'); w.setParam('R1', 'ohm', 220); let on = 0, off = 0; for (let i = 0; i < 2400; i++) { w.step(); if (d.s.i > 0.004) on++; else off++; } return { on, off, msg: document.querySelector('.msg').textContent, fault: d.fault }; });
ok('업로드 후 LED 가 깜빡임', led.on > 600 && led.off > 600 && !led.fault, JSON.stringify(led));
// 6) 저항을 없애고 직접 연결하면 LED 가 탄다 (R1 값을 1 Ω 으로)
const burn = await p.evaluate(() => { const w = __wl.world; w.setParam('R1', 'ohm', 1); for (let i = 0; i < 3000; i++) w.step(); return { led: w.device('LED1').fault, mcu: [...w.device('MCU1').s.dead].some(Boolean) }; });
ok('저항이 너무 작으면 LED/핀 손상', !!burn.led || burn.mcu, JSON.stringify(burn));
// 7) 계측 탭: 파형 채널 자동 추가
await tapSel('#tab-meas'); await tapSel('#meas-scope');
ok('파형 화면', await p.evaluate(() => __wl.ui.measure.mode === 'scope' && __wl.ui.measure.chans.length >= 1), await p.evaluate(() => __wl.ui.measure.chans.map((c) => c.label).join(', ')));
// 8) 3D 화면에서 부위 선택으로 부착 위치 바꾸기
await tapSel('#tab-parts'); await addPart('센서', 'emg');
const placing = await p.evaluate(() => __wl.ui.placing);
const mark = await p.evaluate(() => { __wl.render(); const g = __wl.gfx, m = g.siteMarks.find((x) => x.userData.site === 'L_biceps'); const v = m.position.clone().project(g.camera); const [w, h] = g.size; return [(v.x + 1) / 2 * w, (1 - v.y) / 2 * h, m.visible]; });
await p.touchscreen.tap(mark[0], mark[1]); await p.waitForTimeout(80); await R();
ok('3D 표식을 눌러 부착 위치 지정', await p.evaluate((id) => __wl.world.device(id).mount === 'L_biceps', placing), `placing=${placing} xy=${mark.map((v) => (typeof v === 'number' ? v.toFixed(0) : v))} → ` + await p.evaluate((id) => __wl.world.device(id).mount, placing));
await p.screenshot({ path: '/tmp/ui_touch_place.png' });
// 8b) 3D 에서 부품을 눌러 선택
await p.evaluate(() => { __wl.ui.endPlacing(); __wl.ui.partSel = null; __wl.ui.render(); });
const dv = await p.evaluate((id) => { __wl.render(); const g = __wl.gfx, o = g.devG.get(id).group, v = new (o.position.constructor)(); o.getWorldPosition(v); v.project(g.camera); const [w, h] = g.size; return [(v.x + 1) / 2 * w, (1 - v.y) / 2 * h]; }, placing);
await p.touchscreen.tap(dv[0], dv[1]); await p.waitForTimeout(80); await R();
ok('3D 에서 부품을 눌러 선택', await p.evaluate((id) => __wl.ui.partSel === id, placing), `xy=${dv.map((v) => v.toFixed(0))} sel=` + await p.evaluate(() => __wl.ui.partSel));
// 9) 피험체 전환
await tapSel('#subj'); const items = await p.$$('#subj-pop button'); const bb = await items[1].boundingBox(); await p.touchscreen.tap(bb.x + 40, bb.y + 15); await p.waitForTimeout(80); await R();
ok('피험체를 개로 전환', await p.evaluate(() => __wl.world.active === 'dog'));
// 10) 저장/복원
const rt = await p.evaluate(() => { __wl.world.setActive('human'); const s = JSON.stringify(__wl.world.serialize()); const n = __wl.world.build.devices.length; __wl.world.load(JSON.parse(s)); return [n, __wl.world.build.devices.length, __wl.world.build.wires.length]; });
ok('직렬화 왕복', rt[0] === rt[1], rt.join('/'));
await p.screenshot({ path: '/tmp/ui_touch.png' });
console.log(errs.length ? 'CONSOLE ERRORS:\n' + errs.join('\n') : 'no console errors');
await b.close();
