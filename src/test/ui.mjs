// 사용: node test/ui.mjs <w> <h> name1 "js1" name2 "js2" ...   → /tmp/ui_<name>.png
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const [, , wq = '430', hq = '932', ...rest] = process.argv;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: +wq, height: +hq }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const p = await ctx.newPage();
p.on('console', (m) => { const t = m.text(); if (!/GPU stall|GL Driver|404/.test(t)) console.log('console:', t); });
p.on('pageerror', (e) => console.log('PAGEERROR:', e.message, e.stack && e.stack.split('\n').slice(0, 5).join(' | ')));
await p.goto('http://127.0.0.1:8765/index.html?paused');
await p.waitForFunction(() => window.__wl && window.__wl.ready, null, { timeout: 30000 }).catch((e) => console.log('no __wl', e.message));
for (let i = 0; i < rest.length; i += 2) {
  const name = rest[i], script = rest[i + 1];
  try { const r = await p.evaluate(script); if (r !== undefined) console.log(name, '→', JSON.stringify(r)); } catch (e) { console.log(name, 'EVAL ERROR', e.message.split('\n')[0]); }
  await p.evaluate(() => window.__wl && window.__wl.render()); await p.waitForTimeout(350); await p.evaluate(() => window.__wl && window.__wl.render());
  await p.screenshot({ path: `/tmp/ui_${name}.png` });
}
await b.close();
