// 넘어짐 동작을 시간별로 찍어 한 장으로 붙인다: node test/fall.mjs <dir:1|-1> <out.png> t1 t2 ...
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import { execFileSync } from 'node:child_process';
const [, , dir = '1', out = '/tmp/fall.png', ...ts] = process.argv;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 520, height: 400 }, deviceScaleFactor: 1 });
const p = await ctx.newPage(); p.on('console', (m) => { const t = m.text(); if (!/GPU stall|GL Driver|404/.test(t)) console.log('console:', t); }); p.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
await p.goto('http://127.0.0.1:8765/index.html?paused'); await p.waitForFunction(() => window.__wl && window.__wl.ready, null, { timeout: 30000 });
await p.evaluate((d) => { const { world, gfx } = __wl; document.querySelectorAll('#sheet,#tabs,#top,#pills').forEach((e) => e.style.display = 'none'); gfx.auto = false; gfx.setTier(1); gfx.setInset(0, 0, 0); world.subj.setScenario('stand'); __wl.sim(300); world.subj.startFall(+d); gfx.userMoved = true; }, dir);
const files = []; let t = 0;
for (const s of ts) {
  const n = Math.round((+s - t) * 1000); t = +s;
  const info = await p.evaluate((n) => { const { world, gfx } = __wl; __wl.sim(n); const s = world.subj; gfx.track = null; gfx.controls.target.set(0, 0.55, 0.45 * (s.fall ? s.fall.dir : 1)); gfx.camera.position.set(4.2, 1.0, 0.45 * (s.fall ? s.fall.dir : 1)); gfx._lightAt(gfx.controls.target.clone(), 1.2); for (let i = 0; i < 2; i++) gfx.frame(16); return s.fallPhase + ' ty=' + s.mb.q[s.bi.root_ty].toFixed(2); }, n);
  const f = `/tmp/fall_${files.length}.png`; await p.screenshot({ path: f }); files.push(f); console.log(s, info);
}
await b.close();
execFileSync('python3', ['-c', `
from PIL import Image, ImageDraw
import sys
fs=sys.argv[2:]; ims=[Image.open(f) for f in fs]; w,h=ims[0].size; cols=4; rows=(len(ims)+cols-1)//cols
sheet=Image.new('RGB',(cols*w//2,rows*h//2))
for i,im in enumerate(ims): sheet.paste(im.resize((w//2,h//2)),((i%cols)*w//2,(i//cols)*h//2))
sheet.save(sys.argv[1])`, out, ...files]);
