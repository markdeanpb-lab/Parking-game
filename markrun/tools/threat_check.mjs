// Is the trouble actually in the picture before it happens? Builds the shot list for many real rounds and, for every gag
// whose first shot is a standing "threat" camera, projects the hazard through that camera: it must be in frame for at
// least a second before contact, and nobody may run through the lens.   node tools/threat_check.mjs [--rounds 40]
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createRequire } from 'node:module'; import { execFileSync, execSync } from 'node:child_process';
import { historyDb } from '../server/db.mjs';
import { createRound, gameReady } from '../server/game/round.mjs';
import { applyHijinks, planHijinks } from '../server/game/hijinks.mjs';
const ROOT = path.resolve(import.meta.dirname, '..'), arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
await gameReady?.();
const plans = [];
for (let i = 0; plans.length < arg('rounds', 40) && i < 200; i++) {
  const r = createRound({ hist: historyDb(), sess: new DatabaseSync(':memory:'), players: [{ id: 'p1', name: 'A' }, { id: 'p2', name: 'B' }], roundNumber: 1, settings: { sessionId: `t${i}`, rounds: 6 }, rng: 900 + i });
  if (r.racePlan.runners.some((x) => x.diversions?.length)) continue;
  const ids = r.racePlan.runners.map((x) => x.id), hj = planHijinks({ racePlan: r.racePlan, runners: r.public.runners, facts: {}, backedBy: { [ids[0]]: ['A'], [ids[1]]: ['B'] }, rng: i });
  plans.push(applyHijinks(r.racePlan, hj, { backedIds: ids.slice(0, 2) }));
}
const page = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'threat-')), 'p.html');
execFileSync(process.execPath, [path.join(ROOT, 'tools/build_hijinks_preview.mjs'), '--dev', '--out', page], { stdio: 'ignore' });
const require = createRequire(import.meta.url), { chromium } = (() => { try { return require('playwright'); } catch { return createRequire(`${execSync('npm root -g').toString().trim()}/`)('playwright'); } })();
const br = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--allow-file-access-from-files'] });
const p = await br.newPage({ viewport: { width: 320, height: 180 } });
await p.goto(`file://${page}?shot=1`); await p.waitForFunction(() => window.__ready, null, { timeout: 100000 });
const res = await p.evaluate((plans) => {
  const v = window.view, out = [];
  for (const [n, plan] of plans.entries()) {
    v._debug.seek(-9, 0); v._debug.podiumAt?.(); v.loadPlan(plan, {}); const d = v._debug, { sim, C } = d;
    for (const s of d.shots) if (s.type === 'gagset' && s.q.set > s.q.a) {
      const hit = s.u0 - s.q.a + s.q.set, st = sim.stateAt(hit).byId[s.who], h = C.sample(st.m), hl = (s.q.hl ?? 0.75) * s.side, H = { x: h.x + h.rx * hl, y: st.y + (s.q.lu ?? 0.9) * 0.7, z: h.z + h.rz * hl };
      let vis = 0, near = 99;
      for (let t = s.a; t < Math.min(s.b, hit); t += 0.1) {
        const T = d.director.evaluate(s, t), f = { x: T.look.x - T.pos.x, y: T.look.y - T.pos.y, z: T.look.z - T.pos.z }, L = Math.hypot(f.x, f.y, f.z); f.x /= L; f.y /= L; f.z /= L;
        const rl = Math.hypot(f.x, f.z), r = { x: -f.z / rl, z: f.x / rl };
        const q = { x: H.x - T.pos.x, y: H.y - T.pos.y, z: H.z - T.pos.z }, dz = q.x * f.x + q.y * f.y + q.z * f.z, dx = q.x * r.x + q.z * r.z, dy = Math.sqrt(Math.max(0, q.x ** 2 + q.y ** 2 + q.z ** 2 - dz ** 2 - dx ** 2)), k = Math.tan((T.fov * Math.PI) / 360);
        if (dz > 0.5 && Math.abs(dx) < dz * k * 1.778 && dy < dz * k) vis += 0.1;
        if (!s.q.over) for (const id of sim.order || Object.keys(sim.stateAt(t).byId)) { const o = sim.stateAt(t).byId[id]; near = Math.min(near, Math.hypot(o.x - T.pos.x, o.z - T.pos.z)); }
      }
      out.push({ n, kind: s.reason.split(': ')[1].split(' ')[0], vis: +vis.toFixed(1), near: +near.toFixed(1), over: !!s.q.over });
    }
  }
  return out;
}, plans);
await br.close(); fs.rmSync(path.dirname(page), { recursive: true });
const bad = res.filter((r) => r.vis < 1 || r.near < 1.2);
console.log(`${plans.length} rounds, ${res.length} threat shots: hazard in frame >= 1 s in ${res.filter((r) => r.vis >= 1).length}, over-the-shoulder fallback in ${res.filter((r) => r.over).length}, closest runner to a lens ${Math.min(...res.map((r) => r.near))} m`);
if (bad.length) { console.log('PROBLEMS', bad); process.exit(1); }
