// Photographs the standings and finale screens on their own, from a made-up score history (no game played).
//   node tools/screen_shots.mjs [--out=tests/out/ss]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = (process.argv.find((a) => a.startsWith('--out=')) || '--out=tests/out/ss').slice(6), port = 43000 + Math.floor(Math.random() * 900), db = `/tmp/markrun-ss-${port}.db`;
fs.mkdirSync(out, { recursive: true });
const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { env: { ...process.env, PORT: String(port), MARKRUN_SESSION_DB: db }, stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await chromium.launch(), page = await b.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
for (let i = 0; i < 40; i++) { try { await page.goto(`http://127.0.0.1:${port}/tv?autostart&dev&mute&race=2d`); break; } catch { await sleep(150); } }
await sleep(1200);
const A = { id: 'a', name: 'Mark', avatar: { emoji: '🦖', colour: '#2f8cff' }, score: 1240, connected: true, ready: true }, B = { id: 'b', name: 'Megan', avatar: { emoji: '🦄', colour: '#ff6fb5' }, score: 415, connected: true };
const hist = [{ round: 1, nets: { a: -300, b: 410 }, scores: { a: -300, b: 410 } }, { round: 2, nets: { a: 540, b: -245 }, scores: { a: 240, b: 165 } }, { round: 3, nets: { a: 1000, b: 250 }, scores: { a: 1240, b: 415 } }];
const awards = [{ key: 'x', playerId: 'a', title: 'Clairvoyant', text: 'Mark backed Hotfoot at 12/1. Mystic Meg has been notified.' }, { key: 'y', playerId: 'b', title: 'Backed the Donkey', text: 'Megan put money on Tote Bag, who finished last. Hee-haw.' }];
const show = async (name, patch, wait = 3200) => { await page.evaluate((x) => window.__markrun.show(x), patch); await sleep(wait); await page.screenshot({ path: `${out}/${name}.jpg`, quality: 88, type: 'jpeg' }); console.log(name); };
await show('standings', { phase: 'SCOREBOARD', players: [A, B], roundNumber: 3, roundsPerGame: 6, history: hist, results: { awards }, deadline: null });
await show('finale', { phase: 'FINALE', players: [A, B], roundNumber: 6, roundsPerGame: 6, history: hist.map((h) => ({ ...h, awards })), superlatives: [], deadline: null }, 9500);
await b.close(); srv.kill(); for (const x of ['', '-wal', '-shm']) fs.rmSync(db + x, { force: true });
