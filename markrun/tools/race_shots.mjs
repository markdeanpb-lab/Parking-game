// Photographs a REAL 3D race through the real TV page (server + two bot phones answering calls and roaring).
//   node tools/race_shots.mjs --at=tel0,beat0,40,fin-8,fin+1 [--out=tests/out/rs] [--w=1280 --h=720] [--seed=..]
//   tokN = N-th hijink: telN (warning +1.5 s), beatN (just after its pass); fin = first finish; every=N = one frame every N s
//   bet / faceoff = those screens too; podium / pay / reveal = after the race
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import WebSocket from 'ws';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(import.meta.dirname, '..');
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const OUT = path.resolve(ROOT, arg('out', 'tests/out/rs')); fs.mkdirSync(OUT, { recursive: true });
const W = Number(arg('w', 1280)), H = Number(arg('h', 720)), at = arg('at', 'tel0,beat0,fin-8').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { ...process.env, PORT: '0', MARKRUN_SESSION_DB: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mrs-')), 's.db'), MARKRUN_HOST: '127.0.0.1', MARKRUN_MARKET_MS: '3000' };
const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs', '--fresh'], { cwd: ROOT, env });
let out = ''; srv.stdout.on('data', (d) => { out += d; }); srv.stderr.on('data', (d) => { out += d; });
let port; for (let i = 0; i < 200 && !port; i++) { port = out.match(/MARKRUN_READY port=(\d+)/)?.[1]; await sleep(60); }
const bot = (name, emoji, colour, pickI) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=phone`); const b = { ws, S: null, done: {} };
  const send = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  ws.on('open', () => send({ t: 'hello', role: 'phone' }));
  b.act = () => {
    const S = b.S; if (!S?.me) return;
    if (S.phase === 'LOBBY' && S.players.length > 1 && !S.me.ready) send({ t: 'ready', value: true });
    if (S.phase === 'BETTING' && b.go && !S.me.locked && !b.done.lock) { b.done.lock = 1; const rs = [...S.round.runners].sort((x, y) => x.rank - y.rank); send({ t: 'prank', kind: S.me.prank.hand[pickI].id }); const mu = S.round.matchups?.[0]; send({ t: 'lock', bets: [{ type: 'win', runnerId: rs[pickI + 1].id, stake: 300 }, { type: 'win', runnerId: rs[0].id, stake: 60 }, ...(mu ? [{ type: 'h2h', matchupId: mu.id, pick: pickI ? mu.a : mu.b, stake: 100 }] : [])] }); }
    const o = S.calls?.open; if (o && !b.done[o.id]) { b.done[o.id] = 1; setTimeout(() => send({ t: 'call', id: o.id, answer: pickI ? 'yes' : 'no' }), 500); }
    if (S.roar?.open && !b.iv) b.iv = setInterval(() => send({ t: 'roar', n: pickI ? 3 : 2 }), 250);
  };
  ws.on('message', (d) => {
    const m = JSON.parse(d); if (m.t === 'lobby' && !b.joined) { b.joined = true; send({ t: 'join', name, avatar: { emoji, colour } }); }
    if (m.t !== 'state') return; b.S = m.state || m; b.act();
  });
  return b;
};
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 200)); });
const snap = async (n) => { await page.screenshot({ path: path.join(OUT, `${n}.jpg`), type: 'jpeg', quality: 88, timeout: 120000 }); console.log('shot', n); };
await page.goto(`http://127.0.0.1:${port}/tv?autostart&race=3d&mute&nopremium&speed=1&quality=fixed`);
await page.waitForSelector('.lobby');
const A = bot('Mark', '🦖', '#2f8cff', 0), B = bot('Jo', '🦄', '#ff6fb5', 1);
const phase = async (p, t = 60000) => { const t0 = Date.now(); while (A.S?.phase !== p) { if (Date.now() - t0 > t) throw new Error(`no ${p}, at ${A.S?.phase}`); await sleep(80); } };
try {
  await phase('INTRO'); while (A.S.phase === 'INTRO') { await page.keyboard.press('Space'); await sleep(350); }
  await phase('BETTING'); await page.waitForSelector('.bc'); if (at.includes('bet')) { await sleep(1500); await snap('bet'); }
  A.go = B.go = true; A.act(); B.act();
  if (at.includes('faceoff')) { await page.waitForSelector('.fo-wtag', { timeout: 40000 }); await sleep(3000); await snap('faceoff'); }
  await page.waitForSelector('.faceoff'); while (A.S.phase === 'BETTING') { await page.keyboard.press('Space'); await sleep(400); }
  await phase('RACE'); await page.waitForFunction(() => window.__markrun.raceView?._debug?.sim && window.__markrun.raceView._debug.mode === 'race', null, { timeout: 60000 });
  const info = await page.evaluate(() => { const d = window.__markrun.raceView._debug; return { fin: d.sim.firstFinishB, h: d.hij.list.map((h) => ({ kind: h.kind, who: h.who, lean: h.lean, call: h.call, tel: h.telegraphAtBroadcastS, at: h.atBroadcastS, beat: h.beatBroadcastS, until: h.untilBroadcastS })) }; });
  console.log('fin', info.fin.toFixed(1)); info.h.forEach((h, i) => console.log(i, h.kind, h.lean || '-', JSON.stringify(h.call || null), 'tel', h.tel.toFixed(1), 'beat', h.beat.toFixed(1), 'until', h.until.toFixed(1)));
  let toks = []; for (const t of at) { if (t.startsWith('every=')) for (let x = 2; x < info.fin + 4; x += Number(t.slice(6))) toks.push(String(x)); else toks.push(t); }
  let i = 0;
  for (const t of toks) {
    const m = t.match(/^(tel|beat)(\d+)$/), h = m && info.h[m[2]];
    if (m && !h) continue;
    if (['bet', 'faceoff', 'podium', 'pay', 'reveal'].includes(t)) continue;
    const b = m ? (m[1] === 'tel' ? h.tel + 0.2 : h.beat - 2.6) : t.startsWith('fin') ? info.fin + Number(t.slice(3) || 0) : Number(t);
    await page.evaluate((b) => { const v = window.__markrun.raceView; v.setPaused(false); v.seek(b); }, b);
    await sleep(m ? (m[1] === 'tel' ? 1900 : 700) : 350);
    if (m && m[1] === 'beat') await page.evaluate((x) => window.__markrun.raceView.seek(x), h.beat + 1.4), await sleep(1100);
    await snap(`${String(i++).padStart(2, '0')}-${t}`);
  }
  if (at.some((x) => ['podium', 'pay', 'reveal'].includes(x))) {
    await page.keyboard.press('Space'); await phase('RESULTS'); await sleep(6500); await snap('podium');
    while (A.S.resultsStage < 1) await sleep(100); await sleep(5500); await snap('pay');
    while (A.S.resultsStage < 2) await sleep(100); await sleep(17000); await snap('reveal');
  }
} catch (e) { console.log('FAILED', e.message, out.slice(-500)); await snap('FAIL'); }
await browser.close(); srv.kill('SIGTERM'); A.ws.close(); B.ws.close(); process.exit(0);
