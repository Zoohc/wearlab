// 일시정지 없이 실제 루프로 돌려 본다: 오류, 실시간 비율, 스텝 비용
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const [, , wq = '430', hq = '932'] = process.argv;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: +wq, height: +hq }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const p = await ctx.newPage(); const errs = [];
p.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/404/.test(t)) errs.push(t); });
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 3).join(' | ')));
await p.goto('http://127.0.0.1:8765/index.html'); await p.waitForFunction(() => window.__wl && window.__wl.ready, null, { timeout: 30000 });
await p.waitForTimeout(2500);
const out = [];
for (const ex of ['exo_elbow', 'ankle_walk', 'ems_wrist', 'dog_stifle', 'frog_twitch', 'flytrap_zap', 'tomato_water']) {
  await p.evaluate((ex) => { __wl.ui.loadExample(ex); __wl.ui.setTab('meas'); __wl.ui.measure.mode = 'scope'; __wl.ui.render(); }, ex);
  await p.waitForTimeout(3500);
  const r = await p.evaluate(() => { const w = __wl.world, t0 = performance.now(); for (let i = 0; i < 400; i++) w.step(); const us = (performance.now() - t0) / 400 * 1000; return { us: +us.toFixed(1), fps: +__wl.gfx.fps.toFixed(1), tier: __wl.gfx.tier, scale: +__wl.gfx.scale.toFixed(2), rtf: +__wl.app.rtf.toFixed(2), t: +w.t.toFixed(1), faults: w.build.devices.filter((d) => d.fault).map((d) => d.id + ':' + d.fault), warn: [...w.subj.warn.values()].filter((x) => x.level > 1).map((x) => x.msg), nodes: w.ck.n, fact: w.ck.factorizations }; });
  out.push([ex, r]); console.log(ex, JSON.stringify(r));
  await p.screenshot({ path: `/tmp/live_${ex}.png` });
}
console.log(errs.length ? 'CONSOLE ERRORS:\n' + errs.join('\n') : 'no console errors');
await b.close();
