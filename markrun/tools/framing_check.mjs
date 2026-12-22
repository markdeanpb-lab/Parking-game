// Is his face in the picture? Plays every hijink and, in each single-runner carried shot, projects the runner's head as it
// is really drawn: it must sit inside the middle of the frame, clear of the top edge.   node tools/framing_check.mjs [--from 0 --to 18]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createRequire } from 'node:module'; import { execFileSync, execSync } from 'node:child_process';
const ROOT = path.resolve(import.meta.dirname, '..'), arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
const KINDS = 'goose_chase banana raincloud rocket_shoes wasps ice_cream leapfrog cartwheel hill_rope pedal_legs front_crawl lap_counter flex_hill incline_button foil_cape marathon_legs bubble_wrap lasso_reel'.split(' ').slice(arg('from', 0), arg('to', 18));
const require = createRequire(import.meta.url), { chromium } = (() => { try { return require('playwright'); } catch { return createRequire(`${execSync('npm root -g').toString().trim()}/`)('playwright'); } })();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'framing-')), br = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--allow-file-access-from-files'] });
const out = [];
for (let i = 0; i < KINDS.length; i += 3) {
  const file = path.join(dir, `${i}.html`); execFileSync(process.execPath, [path.join(ROOT, 'tools/build_hijinks_preview.mjs'), '--dev', '--out', file, '--force', KINDS.slice(i, i + 3).join(',')], { stdio: 'ignore' });
  const p = await br.newPage({ viewport: { width: 320, height: 180 } }); await p.goto(`file://${file}?shot=1`); await p.waitForFunction(() => window.__ready, null, { timeout: 100000 });
  out.push(...await p.evaluate((kinds) => {
    const d = window.view._debug, res = [];
    for (const s of d.shots) {
      const kind = s.reason?.split(': ')[1]?.split(' ')[0]; if (s.type !== 'gagrig' || s.ids.length !== 1 || Math.abs(s.q.from.la || 0) > 3 || !kinds.includes(kind)) continue;
      for (const f of [0.3, 0.75]) {
        const t = s.a + (s.b - s.a) * f; d.seek(t - 0.1, 0.3); d.unpause(); for (let k = 0; k < 6; k++) d.step(1 / 60, false);
        const v = d.runners[s.ids[0]].root.position.clone(); d.scene.updateMatrixWorld(); d.camera.updateMatrixWorld(); d.headOf(s.ids[0]).getWorldPosition(v); v.y += 0.25; v.project(d.camera);
        res.push({ kind, u: +(t - s.h.atBroadcastS).toFixed(1), on: s.q.on, lu: s.q.from.lu, x: +v.x.toFixed(2), y: +v.y.toFixed(2) });
      }
    }
    return res;
  }, KINDS.slice(i, i + 3))); await p.close();
}
await br.close(); fs.rmSync(dir, { recursive: true });
const bad = out.filter((o) => (o.lu ?? 1.15) >= 1.1 && (Math.abs(o.x) > 0.6 || o.y > 0.85 || o.y < -0.6));
console.log(`${KINDS.length} gags, ${out.length} close-up samples, ${bad.length} badly framed`); if (bad.length) { console.table(bad); process.exit(1); }
