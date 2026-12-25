// 게시된 사이트를 실제로 열어 시작·오류·오프라인 보관(서비스 워커)을 확인한다: node test/livecheck.mjs <url>
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const url = process.argv[2];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, ignoreHTTPSErrors: false });
const p = await ctx.newPage(); const errs = [];
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); }); p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
const failed = []; p.on('requestfailed', (r) => failed.push(r.url().slice(0, 120) + ' ' + (r.failure() || {}).errorText));
await p.goto(url, { timeout: 60000 });
await p.waitForFunction(() => window.__wl && window.__wl.ready, null, { timeout: 60000 }).catch((e) => errs.push('no ready: ' + e.message.split('\n')[0]));
await p.waitForTimeout(4000);
const info = await p.evaluate(async () => { const w = window.__wl; const reg = navigator.serviceWorker ? await navigator.serviceWorker.getRegistration() : null; const keys = window.caches ? await caches.keys() : []; let cached = []; for (const k of keys) cached = cached.concat((await (await caches.open(k)).keys()).map((r) => r.url.split('/').slice(-1)[0])); return { ready: !!(w && w.ready), tier: w && w.gfx.tier, skins: w && [...w.gfx.skins.keys()], sw: reg ? (reg.active ? 'active' : reg.installing ? 'installing' : 'waiting') : 'none', caches: keys, cached, res: performance.getEntriesByType('resource').map((e) => e.name.split('/').slice(-1)[0].split('?')[0] + ':' + Math.round(e.transferSize / 1024) + 'k') }; });
console.log(JSON.stringify(info)); console.log('errors:', JSON.stringify(errs)); console.log('failed:', JSON.stringify(failed));
// 오프라인으로 다시 열기
await ctx.setOffline(true); const p2 = await ctx.newPage(); let off = 'fail';
try { await p2.goto(url, { timeout: 30000 }); await p2.waitForFunction(() => window.__wl && window.__wl.ready, null, { timeout: 30000 }); off = 'ok'; } catch (e) { off = 'fail: ' + e.message.split('\n')[0]; }
console.log('offline reopen:', off);
await b.close();
