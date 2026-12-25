// 튜토리얼을 "강조된 곳만 누르는" 사용자로 끝까지 따라가 본다 (자동 버튼은 쓰지 않음)
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const p = await ctx.newPage(); const errs = [];
p.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/404/.test(t)) errs.push(t); });
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
await p.goto('http://127.0.0.1:8765/index.html?paused'); await p.waitForFunction(() => window.__wl); await p.waitForTimeout(700);
const R = (n = 0) => p.evaluate((n) => { if (n) __wl.sim(n); __wl.render(); }, n);
const step = () => p.evaluate(() => (__wl.ui.tut ? __wl.ui.tut.step : -1));
const tap = async (x, y) => { await p.touchscreen.tap(x, y); await p.waitForTimeout(70); await R(); };
const ring = () => p.evaluate(() => { const r = document.getElementById('ring'); if (r.style.display === 'none') return null; const q = r.getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height / 2, Math.round(q.width), Math.round(q.height)]; });
const log = { push: (x) => console.log(x), join: () => '' }, TID = process.argv[2] || 'exo_elbow', SEL = `[data-tut="${TID}"]`;
await p.evaluate((sel) => document.querySelector(sel).scrollIntoView({ inline: 'center' }), SEL); await R();
{ const bb = await (await p.$(SEL)).boundingBox(); await tap(bb.x + 20, bb.y + 20); }
const NST = await p.evaluate(() => __wl.ui.tut.def.steps.length);
console.log('튜토리얼 시작, 단계', await step());
let guard = 0, shots = 0;
while ((await step()) >= 0 && (await step()) < NST && guard++ < 160) {
  const st = await step(), info = await p.evaluate(() => { const u = __wl.ui, t = u.tut, s = u.constructor && null; return { tab: u.tab, placing: u.placing, siteSel: __wl.gfx.siteSel, coach: u.board.coachPins, partSel: u.partSel, hint: document.getElementById('coach-hint').textContent }; });
  const rg = await ring();
  const look = await p.evaluate(() => document.getElementById('ring').classList.contains('look'));
  if (rg && look) { log.push(`s${st} 지켜봄 (${info.tab}) ${info.hint}`); await R(2500); }
  else if (rg) { log.push(`s${st} ring ${rg.map((v) => Math.round(v))} (${info.tab})`); await tap(rg[0], rg[1]); }
  else if (info.placing && info.siteSel) { // 3D 에서 강조된 표식
    const xy = await p.evaluate((site) => { __wl.render(); const g = __wl.gfx, m = g.siteMarks.find((x) => x.userData.site === site), v = m.position.clone().project(g.camera), [w, h] = g.size; return [(v.x + 1) / 2 * w, (1 - v.y) / 2 * h]; }, info.siteSel);
    log.push(`s${st} 3D marker ${info.siteSel} @${xy.map((v) => Math.round(v))}`); if (shots++ < 1 || /^[JE]:/.test(info.siteSel)) await p.screenshot({ path: `/tmp/ui_tut_place_${TID}.png` }); await tap(xy[0], xy[1]);
  } else if (info.tab === 'wire' && info.coach) { // 보드에 강조된 핀 쌍 가운데 아직 안 이어진 첫 쌍
    const pair = await p.evaluate(() => { const u = __wl.ui, w = __wl.world; for (const [a, b] of u.board.coachPins) if (!w.connected(a, b)) return [a, b]; return null; });
    if (pair) { if (shots++ < 2) await p.screenshot({ path: `/tmp/ui_tut_wire_${TID}.png` }); for (const ref of pair) { const xy = await p.evaluate((ref) => { const bd = __wl.ui.board, q = bd.refPos(ref), r = bd.cv.getBoundingClientRect(); return [r.left + q[0] * bd.z + bd.ox, r.top + q[1] * bd.z + bd.oy]; }, ref); await tap(xy[0], xy[1]); } log.push(`s${st} wire ${pair.join(' ↔ ')}`); }
  } else { log.push(`s${st} 기다림 (${info.tab}) ${info.hint}`); await R(1500); await p.evaluate(() => __wl.ui.tick()); }
  await R(350); await p.evaluate(() => __wl.ui.tick()); await R();
}
console.log(log.join('\n'));
const fin = await p.evaluate(() => { const w = __wl.world, c = w.subj.mech, o = c && c.objs[0]; return { step: __wl.ui.tut ? __wl.ui.tut.step : 'closed', devices: w.build.devices.map((d) => d.id + '@' + d.mount).join(' '), wires: w.build.wires.length, mech: c ? `${c.links.length} links ${c.elems.length} elems ${c.objs.length} objs` : '-', obj: o ? `carried ${o.carried} drops ${o.drops}` : '-', spine: w.base && w.avg ? `${(w.base.spine || 0).toFixed(0)} → ${w.avg.spine.toFixed(0)} N` : '-', t: w.t.toFixed(1) }; });
console.log(JSON.stringify(fin));
console.log((fin.step === NST || fin.step === 'closed') ? `PASS ${TID}: 강조된 곳만 눌러 튜토리얼 ${NST}단계 완주` : `FAIL ${TID}: 튜토리얼이 단계 ${fin.step + 1} 에서 멈춤`);
await p.screenshot({ path: `/tmp/ui_tut_end_${TID}.png` });
console.log(errs.length ? 'CONSOLE ERRORS:\n' + errs.join('\n') : 'no console errors');
await b.close();
