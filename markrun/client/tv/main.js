// MARKRUN TV shell: lobby, intros, betting, reveal, race broadcast, results, scoreboard, finale.
// Query params (testing): ?speed=8 (speed up TV-side timers + race), ?race=2d (force 2D race), ?autostart (skip the
// "press any key" overlay), ?mute.
import { connect } from '../shared/net.js';
import { createAudio } from '../shared/sfx.js';
import { $, $$, esc, el, money, moneySay, signedMoney, ordinalHtml, avatarHtml, countUp, runnerById, runnerShort, betLabel, betRunnerId, oddsText, betOutcome, clueParts, betWin, confetti, fmtTime, rankHtml, winsHtml, EXAMPLE_STAKE, themeIcon } from '../shared/ui.js';
import { runnerPortrait } from '../shared/portrait.js';
import { createVoice } from './voice.js';
import { createFallbackRaceView } from './fallback-race.js';
import { Race3D, introPlan } from './race-bridge.js';
import { provisionalNet } from '../../server/game/provisional.mjs';
import * as Moments from '../../server/game/moments.mjs';
import { PRANKS } from '../../server/game/livefun.mjs';
import { broadcastToRace, raceToBroadcast, distanceAt } from '../../server/game/raceplan.mjs';
const moment = (name, ...a) => { try { return typeof Moments[name] === 'function' ? Moments[name](...a) : null; } catch { return null; } };

const params = new URLSearchParams(location.search);
const SPEED = Math.max(0.25, Number(params.get('speed')) || 1);
const FORCE_2D = params.get('race') === '2d';
const T = (ms) => Math.round(ms / SPEED);
window.__markrun = { events: [], speed: SPEED };
const log = (e) => { window.__markrun.events.push({ at: Date.now(), ...e }); if (window.__markrun.events.length > 500) window.__markrun.events.shift(); };

const stage = $('#stage');
const screenEl = $('#screen');
const hudBottom = $('#hud-bottom');
const subsEl = $('#subs');
const reactEl = $('#reactions');
const nextHint = $('#next-hint');
const raceLayer = $('#race-layer');

let S = null;
let screen = null; // { key, update?, destroy? }
let gestureDone = params.has('autostart');
let localMute = params.has('mute');
const audio = createAudio();
// Premium (Kokoro) voices: the Node edition serves them from the host (npm run voices:download); the web edition
// sets MARKRUN_VOICE_SOURCE = 'remote' and loads them from the Hugging Face CDN once (browser cache).
const VOICE_SOURCE = globalThis.MARKRUN_VOICE_SOURCE || 'local';
const voice = createVoice({
  onLine: showSub, onIdle: () => { audio.duck(false); }, audio,
  premium: { source: VOICE_SOURCE, localBase: '/voices/', threads: Number(params.get('ttsThreads')) || undefined, onStatus: onVoiceStatus },
});
window.__markrun.voice = voice;

// ---------- stage scaling ----------
function fit() {
  const s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
  stage.style.transform = `translate(-50%, -50%) scale(${s})`;
  stage.style.transformOrigin = 'center center';
  stage.style.left = '50%'; stage.style.top = '50%';
}
window.addEventListener('resize', fit);
fit();

// ---------- data the race view needs (local files only) ----------
let worldData = null;
const worldPromise = Promise.all([
  fetch('/data/course.json').then((r) => r.json()),
  fetch('/data/park.json').then((r) => r.json()).catch(() => null),
]).then(([course, park]) => { worldData = { course, park }; return worldData; });

// ---------- networking ----------
// TV key (only needed when the TV page is not on the host computer itself)
const urlKey = params.get('key');
try { if (urlKey) localStorage.setItem('markrun.tvkey', urlKey); } catch { /* */ }
const tvKey = () => { try { return urlKey || localStorage.getItem('markrun.tvkey'); } catch { return urlKey; } };
const net = connect({
  role: 'tv',
  getKey: tvKey,
  onWelcome: (m) => { if (m.key) { try { localStorage.setItem('markrun.tvkey', m.key); } catch { /* */ } } $('#tvauth')?.remove(); },
  onStatus: (st) => { $('#conn').classList.toggle('hidden', st === 'open' || st === 'connecting'); },
  onState: (st) => onState(st),
  onMessage: (m) => {
    if (m.t === 'roar') roarHandler?.(m.taps);
    else if (m.t === 'react') spawnReaction(m.playerId, m.emoji);
    else if (m.t === 'refresh') refreshLog(m.step, m.msg);
    else if (m.t === 'refreshDone') refreshFinished(m.ok, m.msg);
    else if (m.t === 'claimRequest') claimRequest(m);
    else if (m.t === 'claimClosed') { if ($('#tvmodal')?.dataset.req === m.reqId) closeModal(); }
    else if (m.t === 'error' && m.code === 'tv_auth') showAuthError(m.msg);
    else if (m.t === 'error') toast(m.msg, 'red');
  },
});
const send = (m) => net.send(m);

// ---------- gesture / audio unlock ----------
function unlockAll() {
  if (gestureDone && audio.ready()) return;
  gestureDone = true;
  audio.unlock();
  $('#gesture').classList.add('gone');
  try { window.speechSynthesis?.getVoices(); } catch { /* */ }
  audio.preload();
  applyAudioSettings();
  if (S) phaseMusic(S, true);
}
if (gestureDone) $('#gesture').classList.add('gone');
$('#gesture').addEventListener('click', unlockAll);
window.addEventListener('pointerdown', () => { if (!audio.ready()) unlockAll(); });

function applyAudioSettings() {
  const st = S?.settings || {};
  audio.setVolume(st.volume ?? 0.8);
  audio.setMuted(localMute);
  audio.setMusicEnabled(st.music !== false);
  voice.setEnabled(!localMute && st.voice !== false && SPEED <= 1.5);
  voice.setVolume(Math.min(1, (st.volume ?? 0.8) + 0.1));
  if (S) voice.setPremium(st.premiumVoices !== false && st.voice !== false && SPEED <= 1.5 && !params.has('nopremium'));
  $('#btn-mute').textContent = localMute ? '🔇' : '🔊';
}
$('#btn-mute').addEventListener('click', (e) => { e.stopPropagation(); localMute = !localMute; applyAudioSettings(); });
$('#btn-fs').addEventListener('click', (e) => { e.stopPropagation(); toggleFs(); });
function toggleFs() { if (document.fullscreenElement) document.exitFullscreen?.(); else document.documentElement.requestFullscreen?.().catch(() => {}); }

let cursorTimer;
window.addEventListener('mousemove', () => { document.body.classList.remove('hide-cursor'); clearTimeout(cursorTimer); cursorTimer = setTimeout(() => document.body.classList.add('hide-cursor'), 3000); });

// ---------- keyboard ----------
window.addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea')) return;
  if (!gestureDone) { unlockAll(); return; }
  if (modalOpen()) { if (e.key === 'Escape') { const c = $('#tvmodal [data-cancel]:not([disabled])'); if (c) c.click(); else closeModal(); } else if (e.key === 'Enter') $('#tvmodal [data-ok]')?.click(); return; }
  if (!audio.ready()) audio.unlock();
  const k = e.key;
  if (k === 'm' || k === 'M') { localMute = !localMute; applyAudioSettings(); toast(localMute ? 'Muted' : 'Sound on'); return; }
  if (k === 'f' || k === 'F') { toggleFs(); return; }
  if (k === 'l' || k === 'L') { if (S?.phase === 'BETTING' && !S.revealed) { send({ t: 'forceLock' }); toast('Locking everyone in!'); } return; }
  if (k === ' ' || k === 'Enter' || k === 'ArrowRight' || k === 'n' || k === 'N') { e.preventDefault(); advance(); }
});
// A locally skippable segment (news desk, theme card): SPACE / the Skip button ends just that segment.
let skipSeg = null;
function setSkip(fn) { skipSeg = fn; if (S) renderNextHint(S); }
function advance() {
  if (!S) return;
  if (skipSeg && S.phase === 'INTRO') { const f = skipSeg; setSkip(null); f(); return; }
  if (S.phase === 'LOBBY' && !S.players.length) { toast('Scan the QR code to join first!', 'red'); return; }
  if (S.phase === 'BETTING' && !S.revealed) { toast('Waiting for everyone to lock in (press L to force it)'); return; }
  send({ t: 'advance', from: S.phase, stage: S.phase === 'RESULTS' ? S.resultsStage : undefined });
}

// ---------- state handling ----------
let prevPlayers = new Map();
if (params.has('dev')) window.__markrun.show = (patch) => onState({ ...S, ...patch }); // (screenshots of a screen on its own)
function onState(st) {
  const prev = S;
  S = st;
  applyAudioSettings();
  // presence / joins / locks: little moments
  const now = new Map(st.players.map((p) => [p.id, p]));
  if (prev) {
    for (const p of st.players) {
      const old = prevPlayers.get(p.id);
      if (!old) { audio.play('join'); if (st.phase === 'LOBBY') voice.say(`${p.name} has entered the paddock!`, 'pam', { priority: 1 }); }
      else if (!old.locked && p.locked && st.phase === 'BETTING') { audio.play('thunk'); audio.play('lock'); const l = moment('lockLine', { name: p.name }) || { text: lockLine(p.name), speaker: 'jeff' }; voice.say(l.text, l.speaker, { priority: 2 }); }
      else if (old.connected && !p.connected) setTimeout(() => { const q = S?.players.find((x) => x.id === p.id); if (q && !q.connected) toast(`${p.name}'s phone dropped out — it'll reconnect`, 'red'); }, 5000);
    }
  }
  prevPlayers = now;
  const key = screenKey(st);
  if (!screen || screen.key !== key) {
    if (!screen) switchScreen(key, st, prev);
    else { // wipe across, swap under it (no hard DOM swaps)
      const old = screen;
      screen = { key, pending: true, destroy: () => old.destroy?.() };
      playWipe();
      setTimeout(() => { if (screen.key === key && screen.pending) { screen = old; switchScreen(key, S, prev); } }, WIPE_MID);
    }
  }
  else if (!screen.pending) screen.update?.(st, prev);
  renderHud(st);
  renderNextHint(st);
  phaseMusic(st);
  syncVoicePrefetch(st);
}

// Premium voices: the race commentary arrives (TV only) while bets are placed. Register it for rendering, timed on an
// estimate of when the race will start; the race screen fixes the clock when the broadcast really starts.
let vpKey = '';
function syncVoicePrefetch(st) {
  const vp = st.voicePrefetch;
  if (!vp?.lines?.length || !voice.premiumOn) return;
  const group = `race:${vp.roundId}`;
  const nBets = Object.values(st.bets || {}).reduce((a, b) => a + (b?.length || 0), 0);
  const startAt = st.revealed ? Date.now() + 4000 + nBets * 1100 + 6000
    : st.deadline ? Date.now() + Math.max(0, st.deadline - net.serverNow()) + 15000 : Date.now() + 75000;
  const key = `${vp.roundId}|${vp.personalised}|${vp.lines.length}`;
  if (key !== vpKey) {
    vpKey = key;
    voice.prefetch(group, vp.lines.map((l) => ({ text: l.text, speaker: l.speaker, atMs: Math.max(0, l.b) * 1000, priority: l.priority || 2 })), { startAt });
  } else voice.groupStarts(group, startAt);
}
// Intro: the news desk (round 1), the theme card and the runner introductions, in the order they're spoken.
function prefetchIntro(st, withCold) {
  if (!voice.premiumOn) return;
  const round = st.round;
  const lines = [];
  let at = 1500;
  const push = (text, speaker, priority = 3, min = 2600) => { if (!text) return; lines.push({ text, speaker: speaker === 'pam' ? 'pam' : 'jeff', atMs: at, priority }); at += Math.max(min, String(text).split(/\s+/).length * 330 + 900); };
  if (withCold) for (const l of newsDeskScript(st).lines.slice(0, 10)) push(l.text, l.speaker);
  if (round.theme?.label) for (const l of themeLinesFor(st, round.theme).slice(0, 3)) push(l.text, l.speaker);
  const runners = [...round.runners].sort((a, b) => a.lane - b.lane);
  if (round.number >= 2) { const l = (round.introLines || []).find((x) => x.text) || { speaker: 'jeff', text: `Round ${round.number}: ${round.title}! Five Marks, one winner.` }; push(l.text, l.speaker || 'jeff', 3, 5500); }
  else {
    const l0 = (round.introLines || []).find((x) => x.text);
    if (l0) push(l0.text, l0.speaker || 'jeff', 3, 7000);
    runners.forEach((r, i) => push(r.intro || `${r.nickname}. ${r.tagline || ''}`, i % 2 ? 'pam' : 'jeff', 2, 5700));
  }
  push('The book is open! Check your phones for your secret clues.', 'pam', 2);
  voice.prefetch(`intro:${round.roundId}`, lines, { startAt: Date.now() });
}

function screenKey(st) {
  const rid = st.round?.roundId || '';
  if (st.phase === 'BETTING') return `BETTING|${rid}|${st.revealed ? 'reveal' : 'bet'}`;
  if (['INTRO', 'RACE', 'RESULTS', 'SCOREBOARD'].includes(st.phase)) return `${st.phase}|${rid}`;
  return `${st.phase}|${st.gameNumber}`;
}

// One broadcast wipe between every phase / results stage: it COVERS the whole screen at its midpoint (WIPE_MID),
// the content is swapped underneath, then it clears. New content never animates under a half-drawn wipe.
const WIPE_MS = 760, WIPE_MID = 330;
const wipeEl = el('<div id="wipe"><i></i><b></b></div>');
document.body.appendChild(wipeEl);
wipeEl.addEventListener('animationend', (e) => { if (e.target.tagName === 'I') wipeEl.classList.remove('go'); });
let wipeTimer = null;
function playWipe() {
  wipeEl.classList.remove('go'); void wipeEl.offsetWidth; wipeEl.classList.add('go');
  clearTimeout(wipeTimer); wipeTimer = setTimeout(() => wipeEl.classList.remove('go'), WIPE_MS + 120); // belt and braces: never stuck on screen
  window.__markrun.wipeUntil = Date.now() + WIPE_MS;
  audio.play('wipe');
}
function switchScreen(key, st, prev) {
  try { screen?.destroy?.(); } catch (e) { console.warn(e); }
  screenEl.innerHTML = '';
  voice.clear();
  subsEl.innerHTML = '';
  const phase = st.phase;
  document.body.className = document.body.className.replace(/\bphase-\w+/g, '').trim() + ` phase-${phase}`;
  document.body.classList.remove('newsdesk-on');
  setSkip(null);
  document.body.classList.toggle('revealed', !!st.revealed);
  document.body.classList.toggle('racing', phase === 'RACE' || (phase === 'INTRO' && !!raceView));
  log({ type: 'screen', key });
  const make = {
    LOBBY: lobbyScreen, INTRO: introScreen, BETTING: st.revealed ? revealScreen : bettingScreen,
    RACE: raceScreen, RESULTS: resultsScreen, SCOREBOARD: scoreScreen, FINALE: finaleScreen,
  }[phase];
  screen = make ? make(st, prev) : { };
  screen.key = key;
  const keepForRace = phase === 'BETTING' && raceView && raceViewRound === st.round?.roundId && canReuseView(raceView);
  if (keepForRace) { try { raceView.setPaused(true); } catch { /* */ } document.body.classList.remove('racing'); }
  else if (phase !== 'RACE' && phase !== 'RESULTS' && phase !== 'INTRO') disposeRaceView();
}

let lastMusic = null;
function phaseMusic(st, force = false) {
  if (!gestureDone) return;
  const want = { LOBBY: 'lobby', BETTING: st.revealed ? null : 'betting', SCOREBOARD: 'lobby', RESULTS: null, INTRO: null, RACE: null, FINALE: null }[st.phase];
  if (want === lastMusic && !force) return;
  lastMusic = want;
  if (want) audio.startMusic(want); else audio.stopMusic(1.2);
}

// ---------- shared HUD bits ----------
const scoreOf = (p) => p?.score || 0;
const byScore = (players) => [...players].sort((a, b) => scoreOf(b) - scoreOf(a));
function rankOf(players) {
  const sorted = byScore(players);
  const rank = new Map();
  sorted.forEach((p, i) => rank.set(p.id, i > 0 && scoreOf(p) === scoreOf(sorted[i - 1]) ? rank.get(sorted[i - 1].id) : i + 1));
  return rank;
}
const budgetOf = (st) => st?.round?.rules?.budget ?? st?.budget ?? st?.settings?.roundBudget ?? 500;
function renderHud(st) {
  const show = false; // (every screen draws its own players)
  hudBottom.classList.toggle('hidden', !show);
  document.body.classList.toggle('no-hud', !show);
  if (!show) { hudBottom.innerHTML = ''; return; }
  const rank = rankOf(st.players);
  const backs = st.phase === 'RACE' ? (st.bets || {}) : {};
  hudBottom.innerHTML = st.players.map((p) => `<span class="pill ${!p.connected ? 'off' : p.locked ? 'locked' : ''}" data-pid="${p.id}">${avatarHtml(p.avatar, 40)}<b>${esc(p.name)}</b><i>${!p.connected ? '📵' : p.locked ? '🔒 locked' : '🤔'}</i></span>`).join('');
}

let idleT = null;
const wakeHint = () => { document.body.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.add('idle'), 2500); };
window.addEventListener('mousemove', wakeHint); wakeHint();
function renderNextHint(st) {
  const label = {
    INTRO: skipSeg ? 'Skip ⏭' : 'Skip intros ⏭', RACE: 'Skip race ⏭', RESULTS: 'Next ▶', SCOREBOARD: st.roundNumber >= st.roundsPerGame ? 'Final results ▶' : 'Next round ▶',
    FINALE: (() => { const lo = byScore(st.players).at(-1); return st.players.length > 1 && lo ? `${lo.name} demands a REMATCH ↻` : 'Play again ↻'; })(), BETTING: st.revealed ? 'Start race ▶' : null,
  }[st.phase];
  if (!label) { nextHint.innerHTML = ''; return; }
  if (nextHint.dataset.label === label) return;
  nextHint.dataset.label = label;
  nextHint.innerHTML = `<button class="btn ${st.phase === 'RACE' || st.phase === 'INTRO' ? 'ghost small' : st.phase === 'FINALE' ? 'red big rematch' : 'white'}">${label} <span style="opacity:.6;font-size:.7em">SPACE</span></button>`;
  nextHint.firstElementChild.addEventListener('click', (e) => { e.stopPropagation(); unlockAll(); advance(); });
}

function toast(msg, kind = '') {
  const t = el(`<div class="t panel ${kind === 'red' ? 'red' : 'yellow'} anim-pop">${esc(msg)}</div>`);
  const host = $('#toast');
  host.innerHTML = '';
  host.appendChild(t);
  setTimeout(() => { if (t.parentNode) t.remove(); }, 3200);
}

// premium voices: a one-line status for ⚙ Options
function voiceStatusText(set = S?.settings || {}) {
  const v = voice.premium?.status;
  if (set.voice === false) return '';
  if (set.premiumVoices === false || !v) return 'Commentators use this computer\'s built-in voices.';
  const pct = Math.round((v.progress || 0) * 100);
  switch (v.status) {
    case 'ready': return `✨ Premium voices ready${v.threads > 1 ? ` (${v.threads} threads)` : ''}. Lines not ready in time use the built-in voices.`;
    case 'loading': return v.cached || VOICE_SOURCE === 'local' ? `✨ Loading premium voices… ${pct}%` : `✨ Downloading premium voices… ${v.loadedMB || 0} of ~${v.totalMB || 90} MB (once)`;
    case 'checking': return '✨ Checking premium voices…';
    case 'unavailable': return v.reason === 'not-downloaded' ? '💡 Premium voices aren\'t downloaded: run <code>npm run voices:download</code> on the host computer. Built-in voices for now.'
      : v.reason === 'offline' ? 'Premium voices need the internet the first time. Built-in voices for now.' : `Premium voices unavailable here (${esc(v.reason)}). Built-in voices for now.`;
    case 'error': return `Premium voices failed to start (${esc(String(v.lastError).slice(0, 80))}). Built-in voices for now.`;
    default: return '';
  }
}
let lastVoiceStatus = '';
function onVoiceStatus(v) {
  const key = `${v.status}|${Math.round((v.progress || 0) * 20)}|${v.reason}`;
  if (key === lastVoiceStatus) return;
  lastVoiceStatus = key;
  log({ type: 'premium-voice', status: v.status, reason: v.reason, progress: v.progress });
  const el2 = $('#tvmodal .vstat');
  if (el2) el2.innerHTML = voiceStatusText();
  if (v.status === 'ready') prefetchStatic();
}
// lines that can be said any time (rendered first, while the lobby is up)
function prefetchStatic() {
  voice.prefetch('static', [
    ['jeff', 'Halfway! The market is open. One bet each — quick!'], ['pam', 'Market closed! Back to the action!'],
    ['pam', "It's a photo finish! Hold your breath!"], ['jeff', "And they're off!"], ['jeff', 'Right then. The bets, smallest first!'],
    ['pam', 'The book is open! Check your phones for your secret clues.'], ['jeff', 'Welcome back to MARKRUN!'],
    ['jeff', 'Nobody has bet a penny. Cowards, the lot of them.'], ['pam', 'Nobody won, nobody lost. The bookie is furious.'],
  ].map(([speaker, text], i) => ({ speaker, text, atMs: i, priority: 1 })));
}

// subtitles (always on), max 2 visible
function showSub(item) {
  audio.duck(true);
  const s = el(`<div class="sub"><span class="who ${item.speaker === 'pam' ? 'pam' : 'jeff'}">${item.speaker === 'pam' ? 'PAM' : 'JEFF'}</span><span>${esc(item.text)}</span></div>`);
  subsEl.appendChild(s);
  const maxSubs = 1; // one commentator line at a time, everywhere
  while (subsEl.children.length > maxSubs) subsEl.firstElementChild.remove();
  const ttl = item.durMs ? Math.max(1800, item.durMs + 700) : Math.max(3000, item.text.split(/\s+/).length * 420 + 1500);
  setTimeout(() => { s.classList.add('out'); setTimeout(() => s.remove(), 450); }, ttl);
  log({ type: 'line', text: item.text, speaker: item.speaker });
}
const say = (text, speaker = 'jeff', priority = 2) => voice.say(text, speaker, { priority });

function lockLine(name) {
  const lines = [`${name} has locked in. No take-backs!`, `And ${name}'s money is down!`, `${name} has committed. Bold. Possibly foolish.`, `Bets are in from ${name}!`];
  return lines[Math.floor(Math.random() * lines.length)];
}

function spawnReaction(pid, emoji) {
  const p = S?.players.find((x) => x.id === pid);
  const panel = hudBottom.querySelector(`[data-pid="${pid}"]`);
  let x;
  if (panel && !hudBottom.classList.contains('hidden')) {
    const r = panel.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    const sc = sr.width / 1920;
    x = (r.left + r.width / 2 - sr.left) / sc + (Math.random() - 0.5) * 160;
  } else {
    const idx = S?.players.findIndex((x2) => x2.id === pid) ?? 0;
    x = (S?.phase === 'RACE' ? 1790 - idx * 90 : idx % 2 === 0 ? 70 : 1790) + (Math.random() - 0.5) * 60; // corners only (race: bottom-right; the money pills live bottom-left)
  }
  const n = el(`<div class="react" style="left:${Math.round(x - 60)}px;--rot:${Math.round((Math.random() - 0.5) * 40)}deg"><span class="e">${esc(emoji)}</span>${p ? avatarHtml(p.avatar, 46) : ''}</div>`);
  reactEl.appendChild(n);
  audio.play('pop');
  setTimeout(() => n.remove(), 3300);
}

function sleepT(ms, token) { return new Promise((res) => { const id = setTimeout(res, T(ms)); token?.timers.push(id); }); }
function makeToken() { return { cancelled: false, timers: [] }; }
function cancelToken(tok) { tok.cancelled = true; tok.timers.forEach((id) => { clearTimeout(id); clearInterval(id); }); }
async function waitVoice(tok, minMs, maxMs = 12000) {
  const t0 = Date.now();
  await sleepT(minMs, tok);
  if (SPEED > 1.5) return;
  while (!tok.cancelled && voice.busy && Date.now() - t0 < maxMs) await new Promise((r) => setTimeout(r, 150));
}
const portrait = (r, size = 120) => runnerPortrait(r, { size, idSuffix: Math.random().toString(36).slice(2, 6) });

function decoWorld() {
  return `<div class="clouds">${[0, 1, 2, 3, 4].map((i) => `<div class="cloud" style="top:${40 + i * 70}px;width:${180 + (i % 3) * 70}px;height:${50 + (i % 2) * 18}px;animation-duration:${70 + i * 17}s;animation-delay:-${i * 19}s"></div>`).join('')}</div>
  <svg class="hills" viewBox="0 0 1920 260" preserveAspectRatio="none"><path d="M0 150 Q 240 40 520 120 T 1040 110 T 1500 90 T 1920 130 V260 H0Z" fill="#2ec27e" stroke="#14183c" stroke-width="6"/><path d="M0 200 Q 300 140 640 190 T 1280 180 T 1920 190 V260 H0Z" fill="#169c5b" stroke="#14183c" stroke-width="6"/></svg>`;
}

// =====================================================================================================
// LOBBY
// =====================================================================================================
const TIMERS = [0, 60, 90, 120, 180];
const BUDGETS = [250, 500, 1000];
const NIGHTS = [['quick', 4, 'Quick night'], ['full', 6, 'Full night']];
const nightHtml = (set, cls = '') => `<div class="night ${cls}">${NIGHTS.map(([k, n, lbl]) => `<button class="nbtn ${set.roundsPerGame === n ? 'on' : ''}" data-night="${n}"><b>${lbl}</b><small>${n} rounds</small></button>`).join('')}${NIGHTS.some(([, n]) => n === set.roundsPerGame) ? '' : `<span class="nbtn custom on"><b>Custom</b><small>${set.roundsPerGame} rounds</small></span>`}</div>`;
function lobbyScreen(st) {
  const root = el(`<div class="lobby">
    ${decoWorld()}
    <div class="logo"><div class="word outlined">MARK<span class="r">RUN</span></div><br><div class="ribbon"><span>THE FINSBURY PARK FORM GUIDE</span></div></div>
    <div class="tagline">Real parkruns. Real Mark. Fake money. 🍷</div>
    <div class="qr-card panel white"><div class="qr"></div><div class="scan">📱 SCAN TO JOIN</div><div class="url"></div></div>
    <div class="slots"></div>
    <div class="start-wrap"></div>
  </div>`);
  screenEl.appendChild(root);
  $('.qr', root).innerHTML = st.qrSvg || '';
  $('.url', root).textContent = (st.joinUrl || '').replace(/^https?:\/\//, '');
  say(st.players.length ? `Welcome back to MARKRUN!` : `Welcome to MARKRUN! Grab your phones and scan the code.`, 'jeff', 1);

  function render(s) {
    const slots = [];
    const n = Math.max(2, s.players.length);
    for (let i = 0; i < n; i++) {
      const p = s.players[i];
      if (p) {
        const badge = !p.connected ? '<span class="tag" style="background:var(--tomato);color:#fff">📵 offline</span>'
          : p.ready ? '<span class="tag" style="background:var(--grass);color:#fff">✓ READY</span>' : '<span class="tag">joined</span>';
        slots.push(`<div class="slot panel slant ${prevLobby.has(p.id) ? '' : 'joined'}" style="background:${esc(p.avatar.colour)}"><div class="unslant" style="display:flex;align-items:center;gap:24px;width:100%">${avatarHtml(p.avatar, 92)}<div><div class="sname">${esc(p.name)}${s.settings.runnerPlayerId === p.id ? ' <span class="tag markt">🏃 THE REAL MARK</span>' : ''}</div><div class="ssub">${s.settings.runnerPlayerId && s.settings.runnerPlayerId !== p.id ? 'gets an extra 🔥 hot tip every round' : 'on the sofa'}</div></div><span class="slot-badge">${badge}</span><button class="btn small white kick" data-kick="${p.id}" title="Remove player">✕</button></div></div>`);
      } else {
        slots.push(`<div class="slot panel slant empty"><div class="unslant" style="display:flex;align-items:center;gap:24px"><div class="ghost-av">?</div><div><div class="sname">Player ${i + 1}</div><div class="ssub">Scan the code to take this seat</div></div></div></div>`);
      }
    }
    prevLobby = new Set(s.players.map((p) => p.id));
    $('.slots', root).innerHTML = slots.join('');
    $('.slots', root).classList.toggle('many', n > 2);
    const allReady = s.players.length && s.players.every((p) => p.ready);
    $('.start-wrap', root).innerHTML = `${nightHtml(s.settings)}<button class="btn green ${s.players.length ? 'pulse' : ''}" data-start ${s.players.length ? '' : 'disabled'}>${s.players.length ? (s.players.length === 1 ? 'START SOLO ▶' : "LET'S RACE ▶") : 'Waiting for players…'}</button>
      <div class="hint">${s.refreshing ? '⏳ Refreshing historical data…' : s.players.length ? (allReady ? 'Everyone is ready!' : 'Press SPACE — or everyone taps READY on their phone') : 'Up to 4 players · best with 2'}</div>
      <button class="btn small white refresh-btn" data-options>⚙ Options</button>`;
    if (optsOpen) renderOptions(s);
  }
  let prevLobby = new Set(st.players.map((p) => p.id));
  let optsOpen = false;
  let advanced = false;
  const setRow = (label, key, valHtml, controls) => `<div class="set" data-k="${key}"><div class="lbl">${label}</div><div class="ctl-row">${controls.replace('{val}', `<span class="val">${valHtml}</span>`)}</div></div>`;
  const stepper = '<button class="btn small white" data-d="-1">−</button>{val}<button class="btn small white" data-d="1">+</button>';
  const toggle = (on, txt) => `<button class="btn small toggle ${on ? 'on' : 'off'}" data-toggle>${on ? txt : 'OFF'}</button>`;
  function optionsHtml(set) {
    const vol = Math.round((set.volume ?? 0.8) * 10);
    return `<div class="opt-night"><div class="lbl">How long tonight?</div>${nightHtml(set, 'in-modal')}</div>
      <div class="optgrid">${[
        setRow('Bet timer', 'betTimer', set.betTimer ? `${set.betTimer}s` : 'Off', stepper),
        setRow('Drinking', 'drinkingMode', '', toggle(set.drinkingMode, '🍺 ON')),
        setRow('Voice', 'voice', '', toggle(set.voice, '🎙️ ON')),
        setRow('Premium voices<small>downloads ~90 MB once</small>', 'premiumVoices', '', toggle(set.premiumVoices !== false, '✨ ON')),
        setRow('Music', 'music', '', toggle(set.music, '🎵 ON')),
        setRow('Volume', 'volume', `${vol * 10}%`, stepper),
      ].join('')}</div>
      <div class="vstat">${voiceStatusText(set)}</div>
      <button class="adv-link" data-advanced>${advanced ? '▾ Advanced' : '▸ Advanced options'}</button>
      ${advanced ? `<div class="optgrid adv">${[
        setRow('Rounds', 'roundsPerGame', set.roundsPerGame, stepper),
        setRow('Budget per round', 'roundBudget', money(set.roundBudget ?? 500), stepper),
      ].join('')}</div>` : ''}`;
  }
  function renderOptions(s) {
    let m = $('#tvmodal.opts');
    if (!m) {
      m = openModal('<h2 class="outlined white thin">⚙ Options</h2><div class="optbody"></div><div class="row"><button class="btn small white" data-refresh>⟳ Refresh Historical Data…</button><span style="flex:1"></span><button class="btn green" data-ok>Done <small>ENTER</small></button></div>');
      m.classList.add('opts');
      m.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.ok !== undefined) { optsOpen = false; closeModal(); return; } handleSetting(b); });
    }
    $('.optbody', m).innerHTML = optionsHtml(s.settings);
  }
  function handleSetting(b) {
    audio.play('tick');
    if (b.dataset.refresh !== undefined) { optsOpen = false; return confirmRefresh(); }
    if (b.dataset.advanced !== undefined) { advanced = !advanced; return renderOptions(S); }
    if (b.dataset.night) return send({ t: 'settings', settings: { roundsPerGame: Number(b.dataset.night) } });
    const k = b.closest('[data-k]')?.dataset.k;
    if (!k) return undefined;
    const st2 = S.settings;
    if (b.dataset.toggle !== undefined) return send({ t: 'settings', settings: { [k]: k === 'premiumVoices' ? st2[k] === false : !st2[k] } });
    const d = Number(b.dataset.d);
    let v;
    if (k === 'betTimer') { const i = TIMERS.indexOf(st2[k]); v = TIMERS[Math.max(0, Math.min(TIMERS.length - 1, (i < 0 ? 2 : i) + d))]; }
    else if (k === 'roundBudget') { const i = BUDGETS.indexOf(st2[k]); v = BUDGETS[Math.max(0, Math.min(BUDGETS.length - 1, (i < 0 ? 1 : i) + d))]; }
    else if (k === 'volume') v = Math.round(Math.max(0, Math.min(1, (st2.volume ?? 0.8) + d * 0.1)) * 10) / 10;
    else v = st2[k] + d;
    return send({ t: 'settings', settings: { [k]: v } });
  }
  render(st);
  root.addEventListener('click', (e) => {
    unlockAll();
    const b = e.target.closest('button');
    if (!b) return;
    audio.play('tick');
    if (b.dataset.start !== undefined) return advance();
    if (b.dataset.refresh !== undefined) return confirmRefresh();
    if (b.dataset.options !== undefined) { optsOpen = true; return renderOptions(S); }
    if (b.dataset.kick) return send({ t: 'kick', playerId: b.dataset.kick });
    if (b.dataset.night) return send({ t: 'settings', settings: { roundsPerGame: Number(b.dataset.night) } });
    return undefined;
  });
  return { update: (s) => render(s) };
}

// ---------- "Refresh Historical Data" (lobby only; the only feature that touches the internet) ----------
const modalOpen = () => !!$('#tvmodal');
function closeModal() { $('#tvmodal')?.remove(); }
function openModal(html) {
  closeModal();
  const m = el(`<div id="tvmodal"><div class="tvm panel white anim-pop">${html}</div></div>`);
  stage.appendChild(m);
  m.addEventListener('click', (e) => { if (e.target === m) closeModal(); });
  return m;
}
function showAuthError(msg) {
  if ($('#tvauth')) return;
  document.body.appendChild(el(`<div id="tvauth"><div class="panel white" style="padding:30px 40px;max-width:900px;font-size:26px"><h2 style="font-family:var(--font-display);font-weight:400;margin:0 0 10px">📺 Not the TV</h2><p>${esc(msg)}</p></div></div>`));
}
function claimRequest(m) {
  unlockAll();
  audio.play('bell');
  const md = openModal(`<h2 class="outlined white thin">📱 New phone for ${esc(m.name || 'a player')}?</h2>
    <p>Someone on a <b>new phone</b> wants to take over <b>${esc(m.name || '')}</b>'s seat (and see their secret clues).</p>
    <p>Only allow it if ${esc(m.name || 'they')} really did switch phones. Auto-denied in 30 seconds.</p>
    <div class="row"><button class="btn white" data-cancel>Deny <small>ESC</small></button><button class="btn green" data-ok>Allow <small>ENTER</small></button></div>`);
  md.dataset.req = m.reqId;
  $('[data-cancel]', md).onclick = () => { send({ t: 'claimAnswer', reqId: m.reqId, allow: false }); closeModal(); };
  $('[data-ok]', md).onclick = () => { send({ t: 'claimAnswer', reqId: m.reqId, allow: true }); closeModal(); };
}
function confirmRefresh() {
  if (S?.phase !== 'LOBBY') return;
  const m = openModal(`<h2 class="outlined white thin">⟳ Refresh Historical Data</h2>
    <p><b>This uses the internet.</b> It contacts parkrun, Strava (if set up) and the weather archive to fetch any new runs since the last refresh, then rebuilds the local database.</p>
    <p>It can take a few minutes. The game itself never goes online — this is the only button that does.</p>
    <div class="row"><button class="btn white" data-cancel>Cancel <small>ESC</small></button><button class="btn green" data-ok>Refresh now <small>ENTER</small></button></div>`);
  $('[data-cancel]', m).onclick = closeModal;
  $('[data-ok]', m).onclick = () => {
    send({ t: 'refresh' });
    openModal(`<h2 class="outlined white thin">⟳ Refreshing…</h2><div class="rlog"></div><div class="row"><button class="btn white" data-cancel disabled>Working…</button></div>`);
  };
}
function refreshLog(step, msg) {
  let m = $('#tvmodal .rlog');
  if (!m) { openModal(`<h2 class="outlined white thin">⟳ Refreshing…</h2><div class="rlog"></div><div class="row"><button class="btn white" data-cancel disabled>Working…</button></div>`); m = $('#tvmodal .rlog'); }
  m.appendChild(el(`<div class="rl"><b>${esc(step)}</b> ${esc(msg)}</div>`));
  while (m.children.length > 9) m.firstElementChild.remove();
}
function refreshFinished(ok, msg) {
  if (msg) refreshLog('error', msg);
  const b = $('#tvmodal [data-cancel]');
  if (b) { b.disabled = false; b.textContent = ok ? 'Done ✓' : 'Close'; b.onclick = closeModal; }
  toast(ok ? 'Historical data refreshed!' : 'Refresh had problems — existing data kept', ok ? '' : 'red');
}

// =====================================================================================================
// INTRO
// =====================================================================================================
let coldOpenDone = null;
let raceView = null;
let raceViewKind = null;
let raceViewRound = null;
// The intro's 3D world can be re-used for the race (built once per round) if the view can take the plan AND the
// players' picks after creation; otherwise a fresh view is made at RACE so the HUD can tag who backed whom.
const canReuseView = (v) => raceViewKind === '3d' && typeof v?.loadPlan === 'function' && (typeof v?.setBackedBy === 'function' || v?.loadPlan.length >= 2);
function disposeRaceView() {
  if (!raceView) return;
  try { raceView.dispose(); } catch (e) { console.warn(e); }
  raceView = null; raceViewKind = null; raceViewRound = null;
  raceLayer.innerHTML = '';
  document.body.classList.remove('racing');
}
// The finish stamp hook is read from the view's creation opts when it fires, so every view (including an intro view
// reused for the race) routes it through this shell-level handler, which the race screen sets.
let winnerStampHandler = null;
let roarHandler = null; // live taps from the phones on the final straight
const playersForView = (list) => (list || []).map((p) => ({ id: p.id, name: p.name, avatar: p.avatar }));
async function makeRaceView(opts, { allow2d = true } = {}) {
  disposeRaceView();
  const w = worldData || await worldPromise;
  const full = { course: w.course, park: w.park, speed: SPEED, adaptive: params.get('quality') !== 'fixed', players: playersForView(S?.players), onWinnerStamp: (e) => winnerStampHandler?.(e), ...opts };
  if (Race3D?.createRaceView && !FORCE_2D) {
    try {
      try { raceView = await Race3D.createRaceView(raceLayer, full); } catch (e) {
        if (full.plan || !full.round) throw e; // older views needed a plan even for the intro
        raceLayer.innerHTML = '';
        raceView = await Race3D.createRaceView(raceLayer, { ...full, plan: introPlan(full.round) });
      }
      raceViewRound = full.round?.roundId || null;
      raceViewKind = '3d';
      window.__markrun.raceView = raceView;
      log({ type: 'raceview', kind: '3d' });
      return raceView;
    } catch (e) {
      console.error('3D race view failed, using 2D fallback', e);
      log({ type: 'raceview-error', msg: String(e?.message || e) });
      raceLayer.innerHTML = '';
    }
  }
  if (!allow2d || !opts.plan) return null;
  raceView = createFallbackRaceView(raceLayer, full);
  raceViewKind = '2d';
  window.__markrun.raceView = raceView;
  log({ type: 'raceview', kind: '2d' });
  return raceView;
}

// ---------- presenters (Jeff + Pam): original toon busts from the shared portrait, dressed for the studio ----------
const PRESENTERS = {
  jeff: { id: 'jeff', nickname: 'Jeff', role: 'Chief Correspondent', colour: { primary: '#1d3b8f', secondary: '#ff4d5a' }, suit: '#22305e', tie: '#ff4d5a',
    look: { build: 'stocky', hat: null, hair: 'quiff', hairColour: '#8d939c', accessory: 'moustache', skin: '#f1c6a5', face: 'grin' } },
  pam: { id: 'pam', nickname: 'Pam', role: 'Racing Analyst', colour: { primary: '#c2185b', secondary: '#ffd23f' }, suit: '#b0174f', tie: null,
    look: { build: 'tall', hat: null, hair: 'long', hairColour: '#3a2214', accessory: null, skin: '#c68642', face: 'cheeky' } },
};
function presenterSvg(who, size = 360) {
  const P = PRESENTERS[who] || PRESENTERS.jeff;
  // the runner portrait without its colour disc, with a suit jacket drawn over the running vest
  const svg = runnerPortrait({ ...P, lane: '' }, { size, idSuffix: `${who}${Math.random().toString(36).slice(2, 5)}` })
    .replace(/<circle cx="60" cy="60" r="56" fill="[^"]+"\/>/, '')
    .replace(/<path d="M0 92 L120 70 L120 120 L0 120Z"[^>]*\/>/, '')
    .replace(/<circle cx="60" cy="60" r="56" fill="none" stroke="[^"]+" stroke-width="[^"]+"\/>/, ''); // no medallion ring on the desk
  const w = P.look.build === 'stocky' ? 50 : 40;
  const sy = P.look.build === 'stocky' ? 77 : 79;
  const ink = '#14183c';
  const tie = P.tie ? `<path d="M57 ${sy + 3} L63 ${sy + 3} L65.5 ${sy + 30} L60 ${sy + 38} L54.5 ${sy + 30}Z" fill="${P.tie}" stroke="${ink}" stroke-width="3" stroke-linejoin="round"/>`
    : `<circle cx="60" cy="${sy + 16}" r="4.5" fill="#ffd23f" stroke="${ink}" stroke-width="2.5"/><circle cx="52" cy="${sy + 11}" r="3.5" fill="#fff" stroke="${ink}" stroke-width="2"/><circle cx="68" cy="${sy + 11}" r="3.5" fill="#fff" stroke="${ink}" stroke-width="2"/>`;
  const suit = `<svg class="suit" viewBox="0 0 120 120" width="${size}" height="${size}"><path d="M${60 - w} 126 Q${60 - w} ${sy + 6} 46 ${sy} L74 ${sy} Q${60 + w} ${sy + 6} ${60 + w} 126Z" fill="${P.suit}" stroke="${ink}" stroke-width="5" stroke-linejoin="round"/>
    <path d="M46 ${sy} L60 ${sy + 30} L74 ${sy}Z" fill="#fff" stroke="${ink}" stroke-width="4" stroke-linejoin="round"/>${tie}
    <path d="M46 ${sy} L40 ${sy + 16} L52 ${sy + 18} L60 ${sy + 34} M74 ${sy} L80 ${sy + 16} L68 ${sy + 18} L60 ${sy + 34}" fill="none" stroke="${ink}" stroke-width="3.5" stroke-linejoin="round"/>
    <rect x="${60 + w - 26}" y="${sy + 22}" width="9" height="5" rx="2" fill="#ffd23f" stroke="${ink}" stroke-width="2"/></svg>`;
  return `<div class="bust">${svg}${suit}</div>`;
}

// ---------- news-desk cold open (replaces the old rule slides) ----------
// Lines come from the game module's newsDeskScript(players, settings) via the server (introExtras.newsDesk), or the
// browser-safe moments module, or this fallback. Lower-thirds carry a headline strap + the caption of the line.
function newsDeskFallback(st) {
  const ns = st.players.map((p) => p.name);
  const both = ns.length >= 2 ? `${ns.slice(0, -1).join(', ')} and ${ns.at(-1)}` : ns[0] || 'our player';
  const n = st.roundsPerGame, b = budgetOf(st);
  return {
    lines: [
      { speaker: 'jeff', strap: 'GOOD EVENING FROM THE SOFA', text: `Good evening, and welcome to MARKRUN News. I'm Jeff.` },
      { speaker: 'pam', strap: `TONIGHT: ${ns.join(' v ').toUpperCase() || 'THE BIG NIGHT'}`, text: `And I'm Pam. Tonight, ${both} put their money where their mouths are.` },
      { speaker: 'jeff', strap: 'FIVE RUNNERS. ALL OF THEM MARK.', text: 'Every race: five real Saturday mornings at Finsbury parkrun. Every runner is Mark. Only one of them is quick.' },
      { speaker: 'pam', strap: `${money(b)} TO BET, EVERY ROUND`, text: `You each get ${b} Parkpounds to bet every round. Winnings go on your score. Losses come off it.` },
      { speaker: 'jeff', strap: '🔥 HOT TIP = THE BOOKIE DOESN\'T KNOW', text: "Your phones have secret clues. A hot tip is something the bookie hasn't priced in. Use it." },
      { speaker: 'pam', strap: `${n} RACES · THE LAST ONE PAYS DOUBLE`, text: `${n} races tonight, and the last one pays double. Back to the park!` },
    ],
    ticker: [`${ns.join(' AND ').toUpperCase() || 'PLAYERS'} ARRIVE ON SOFA, LOOKING CONFIDENT`, 'LOCAL MAN RUNS SAME 5K NINETY-EIGHT TIMES', "BOOKIE 'TERRIFIED' OF HOT TIPS", "PARKRUN VOLUNTEERS 'UNBELIEVABLY NICE' — OFFICIAL",
      'WEATHER: GRASS WET, AGAIN', 'THE HILL: STILL THERE', `${n} RACES TONIGHT · FINAL ROUND PAYS DOUBLE`],
  };
}
const scriptMemo = new Map(); // the same (possibly random) script for the pre-render and the show
function newsDeskScript(st) {
  const k = `nd|${st.sessionId}|${st.gameNumber}|${st.round?.roundId}`;
  if (!scriptMemo.has(k)) scriptMemo.set(k, newsDeskScriptRaw(st));
  return scriptMemo.get(k);
}
function newsDeskScriptRaw(st) {
  const fromServer = st.introExtras?.newsDesk;
  if (fromServer?.lines?.length) return fromServer;
  const m = moment('newsDeskScript', st.players.map((p) => ({ id: p.id, name: p.name })), { ...st.settings, rounds: st.roundsPerGame, budget: budgetOf(st) });
  const lines = Array.isArray(m) ? m : m?.lines;
  if (Array.isArray(lines) && lines.some((l) => l?.text)) return { lines: lines.filter((l) => l?.text), ticker: m?.ticker };
  return newsDeskFallback(st);
}
const strapOf = (l) => l.strap || l.headline || l.lowerThird || l.caption || l.title || '';
async function playNewsDesk(root, st, tok) {
  const script = newsDeskScript(st);
  const fb = newsDeskFallback(st);
  const lines = script.lines.slice(0, 10);
  const ticker = (script.ticker?.length ? script.ticker : fb.ticker).map((t) => esc(String(t).toUpperCase()));
  const tick = ticker.join('<i>◆</i>');
  const now = new Date();
  const desk = el(`<div class="newsdesk">
    <div class="nd-bg"><div class="nd-beam b1"></div><div class="nd-beam b2"></div></div>
    <div class="nd-wall"><div class="nd-sky"></div>${decoWorld()}<div class="nd-live-tag">📍 LIVE FROM FINSBURY PARK</div></div>
    <div class="nd-bug"><span class="nb1">MARKRUN</span><span class="nb2">NEWS</span><span class="nb3"><i></i>LIVE</span><span class="nb4">${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}</span></div>
    <div class="pres jeff">${presenterSvg('jeff', 380)}</div>
    <div class="pres pam">${presenterSvg('pam', 380)}</div>
    <div class="nd-desk"><svg viewBox="0 0 1400 250" preserveAspectRatio="none"><defs><linearGradient id="ndg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a62e0"/><stop offset="1" stop-color="#173c9c"/></linearGradient></defs>
      <polygon points="70,40 1330,40 1392,246 8,246" fill="url(#ndg)" stroke="#14183c" stroke-width="10" stroke-linejoin="round"/><polygon points="40,6 1360,6 1330,44 70,44" fill="#e9f1ff" stroke="#14183c" stroke-width="10" stroke-linejoin="round"/></svg>
      <div class="nd-desklogo outlined">MARK<span>RUN</span> <em>NEWS</em></div>
      <div class="nd-plate jeff">JEFF</div><div class="nd-plate pam">PAM</div></div>
    <div class="nd-l3"><div class="nd-top"><span class="nd-tag">BREAKING</span><span class="nd-strap"><span></span></span></div><div class="nd-cap"><span class="who"></span><span class="txt"></span></div></div>
    <div class="nd-ticker"><span class="nd-tk">MARKRUN NEWS</span><div class="nd-scroll"><div class="nd-run">${tick}<i>◆</i>${tick}<i>◆</i></div></div></div>
  </div>`);
  root.appendChild(desk);
  document.body.classList.add('newsdesk-on');
  audio.play('theme');
  let skipped = false;
  setSkip(() => { skipped = true; voice.clear(); });
  const strapEl = $('.nd-strap > span', desk), capWho = $('.nd-cap .who', desk), capTxt = $('.nd-cap .txt', desk), l3 = $('.nd-l3', desk);
  await sleepT(900, tok);
  // hold the opening beat (under the sting) until the first line is rendered with the premium voice, if it's coming
  await voice.whenRendered(lines.slice(0, 1).map((l) => ({ text: l.text, speaker: l.speaker === 'pam' ? 'pam' : 'jeff' })), SPEED > 1.5 ? 0 : 3000);
  const t0 = Date.now();
  for (let i = 0; i < lines.length && !tok.cancelled && !skipped; i++) {
    const l = lines[i];
    const who = l.speaker === 'pam' ? 'pam' : 'jeff';
    desk.querySelectorAll('.pres, .nd-plate').forEach((x) => x.classList.toggle('talk', x.classList.contains(who)));
    const strap = strapOf(l) || strapOf(fb.lines[i] || {}) || 'MARKRUN NEWS';
    if (strapEl.textContent !== strap) { strapEl.textContent = strap; l3.classList.remove('in'); void l3.offsetWidth; l3.classList.add('in'); audio.play('whoosh'); }
    capWho.textContent = who.toUpperCase(); capWho.className = `who ${who}`;
    capTxt.textContent = l.text;
    say(l.text, who, 3);
    const words = String(l.text).split(/\s+/).length;
    const min = Math.min(6500, Math.max(2600, words * 330 + 900));
    const end = Date.now() + T(min);
    while (!tok.cancelled && !skipped && (Date.now() < end || (SPEED <= 1.5 && voice.busy && Date.now() < end + 3000))) await new Promise((r) => setTimeout(r, 100));
    if (Date.now() - t0 > T(40000)) break; // the cold open never outstays its welcome
  }
  setSkip(null);
  voice.clear();
  if (tok.cancelled) return;
  desk.classList.add('out');
  playWipe();
  await sleepT(WIPE_MID, tok);
  desk.remove();
  document.body.classList.remove('newsdesk-on');
}

// ---------- theme card: big label, blurb, up to 3 explainer lines, an icon; the presenters read it out ----------
function themeLinesFor(st, theme) {
  const k = `th|${st.round?.roundId}|${theme?.key}`;
  if (!scriptMemo.has(k)) scriptMemo.set(k, themeLinesForRaw(st, theme));
  return scriptMemo.get(k);
}
function themeLinesForRaw(st, theme) {
  const fromServer = st.introExtras?.themeLines;
  if (Array.isArray(fromServer) && fromServer.length) return fromServer;
  const m = moment('themeAnnouncement', theme);
  const arr = Array.isArray(m) ? m : m?.lines || (m?.text ? [m] : null);
  if (Array.isArray(arr) && arr.some((l) => l?.text)) return arr.filter((l) => l?.text);
  const ex = (theme.explainer || []).filter(Boolean);
  return [{ speaker: 'pam', text: `This round: ${theme.label}! ${theme.blurb || ''}`.trim() }, ...(ex[0] ? [{ speaker: 'jeff', text: ex[0] }] : [])];
}
async function playThemeCard(root, st, tok) {
  const round = st.round;
  const t = round.theme;
  const ex = (Array.isArray(t.explainer) ? t.explainer : []).filter(Boolean).slice(0, 3);
  const dbl = Number(round.payoutMultiplier) >= 2;
  const card = el(`<div class="theme-show th-${esc(t.key || 'x')} wx-${esc(t.visual?.weather || 'clear')}">
    <div class="ts-rays"></div>
    <div class="ts-icon anim-pop"><span>${themeIcon(t)}</span></div>
    <div class="ts-body">
      <div class="ts-kick">ROUND ${round.number} OF ${st.roundsPerGame} · THIS ROUND'S THEME</div>
      <div class="ts-label outlined" style="font-size:${t.label.length > 24 ? 92 : t.label.length > 18 ? 108 : 124}px">${esc(t.label)}</div>
      ${t.blurb ? `<div class="ts-blurb">${esc(t.blurb)}</div>` : ''}
      ${ex.length ? `<ul class="ts-ex">${ex.map((x, i) => `<li style="animation-delay:${0.5 + i * 0.35}s">${esc(x)}</li>`).join('')}</ul>` : ''}
      ${dbl ? '<div class="ts-x2 outlined">FINAL ROUND · EVERY WIN PAYS DOUBLE</div>' : ''}
    </div>
    <div class="ts-pres"><div class="mini jeff">${presenterSvg('jeff', 130)}</div><div class="mini pam">${presenterSvg('pam', 130)}</div></div>
  </div>`);
  root.appendChild(card);
  audio.play('theme');
  let skipped = false;
  setSkip(() => { skipped = true; voice.clear(); });
  const lines = themeLinesFor(st, t).slice(0, 3);
  const t0 = Date.now();
  (async () => {
    for (const l of lines) {
      if (tok.cancelled || skipped) return;
      const who = l.speaker === 'pam' ? 'pam' : 'jeff';
      card.querySelectorAll('.mini').forEach((x) => x.classList.toggle('talk', x.classList.contains(who)));
      say(l.text, who, 3);
      await waitVoice(tok, Math.min(5000, String(l.text).split(/\s+/).length * 330 + 700), 6500);
    }
  })();
  // ~8-10 s: long enough to read, never longer than the lines need
  while (!tok.cancelled && !skipped) {
    const el2 = Date.now() - t0;
    if (el2 > T(10500)) break;
    if (el2 > T(8000) && (SPEED > 1.5 || !voice.busy)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  setSkip(null);
  if (tok.cancelled) return;
  voice.clear();
  playWipe();
  await sleepT(WIPE_MID, tok);
  card.remove();
}

function introScreen(st) {
  const tok = makeToken();
  const round = st.round;
  const runners = [...round.runners].sort((a, b) => a.lane - b.lane);
  const root = el(`<div class="intro">${decoWorld()}<div class="tint"></div><div class="stagebox"></div><div class="intro-dots">${runners.map(() => '<i></i>').join('')}</div></div>`);
  screenEl.appendChild(root);
  const box = $('.stagebox', root);
  const dbl = Number(round.payoutMultiplier) >= 2;
  const titleHtml = `<div class="title-card"><div class="anim-pop"><div class="rn outlined white">ROUND ${round.number} <span style="opacity:.8">of ${st.roundsPerGame}</span></div><div class="rt outlined" style="font-size:${round.title.length > 22 ? 104 : 150}px">${esc(round.title)}</div>${dbl ? '<div class="double-badge outlined">DOUBLE PAYOUT FINALE ×2</div>' : ''}${round.notice ? `<div class="bail panel grape" style="color:#fff">🃏 ${esc(round.notice)}</div>` : ''}</div></div>`;
  const moneyOf = (r) => winsHtml(round, { type: 'win', runnerId: r.id, stake: EXAMPLE_STAKE });
  // lower-third: name, rank and plain money. The spoken intro line is the caption (subtitle), so it isn't repeated here.
  const cardHtml = (r) => `<div class="l3 anim-left" style="--c1:${esc(r.colour.primary)}"><div class="l3p">${portrait(r, 150)}</div><div class="l3t">${rankHtml(round, r)}<b>${esc(tvName(r))}</b></div><div class="l3o">${moneyOf(r)}</div></div>`;
  async function showRunner(i) {
    const r = runners[i];
    $$('.intro-dots i', root).forEach((d, j) => d.classList.toggle('on', j === i));
    box.innerHTML = cardHtml(r);
    audio.play('whoosh');
    say(r.intro || `${r.nickname}. ${r.tagline || ''}`, i % 2 ? 'pam' : 'jeff', 3);
    await waitVoice(tok, 5200, 6500); // ~6 s per runner
  }
  async function finish() {
    if (tok.cancelled) return;
    $$('.intro-dots i', root).forEach((d) => d.classList.remove('on'));
    box.innerHTML = `<div class="bets-open"><div class="anim-pop"><div class="big outlined">BETS ARE OPEN!</div><div class="sub2 outlined white thin">📱 Grab your phones — your secret clues are waiting 🤫</div></div></div>`;
    audio.play('kaching');
    say('The book is open! Check your phones for your secret clues.', 'pam', 3);
    await waitVoice(tok, 2500, 4000);
    if (!tok.cancelled) send({ t: 'introDone', roundId: round.roundId });
  }

  const t0 = Date.now();
  const hb = setInterval(() => send({ t: 'progress', phase: 'INTRO', roundId: round.roundId, value: Date.now() - t0 }), 2000);
  tok.timers.push(hb);
  const coldKey = `markrun.coldopen.${st.sessionId}.${st.gameNumber}`;
  const seenCold = () => { if (coldOpenDone === `${st.sessionId}.${st.gameNumber}`) return true; try { return sessionStorage.getItem(coldKey) === '1'; } catch { return false; } };
  prefetchIntro(st, round.number === 1 && !seenCold());
  async function coldOpen() {
    if (round.number !== 1 || seenCold()) return;
    coldOpenDone = `${st.sessionId}.${st.gameNumber}`;
    try { sessionStorage.setItem(coldKey, '1'); } catch { /* */ }
    root.classList.add('segment-on');
    await playNewsDesk(root, st, tok);
    root.classList.remove('segment-on');
  }
  async function themeCard() {
    if (!round.theme?.label || tok.cancelled) return;
    root.classList.add('segment-on');
    await playThemeCard(root, st, tok);
    root.classList.remove('segment-on');
  }
  async function groupIntro(v) { // from round 2: one group frame and one joke line instead of five intros
    box.innerHTML = `${titleHtml}<div class="lineup">${runners.map((r) => `<div class="lu"><div class="rp">${portrait(r, 120)}</div><b>${esc(runnerShort(r))}</b>${rankHtml(round, r)}<span class="lm">${moneyOf(r)}</span></div>`).join('')}</div>`;
    audio.play('fanfare');
    const line = (round.introLines || []).find((l) => l.text) || { speaker: 'jeff', text: `Round ${round.number}: ${round.title}! Five Marks, one winner.` };
    say(line.text, line.speaker || 'jeff', 3);
    if (v) { try { const info = v.playIntro(() => {}); const n = runners.length; v.seek?.((info?.flyoverS ?? 7) + n * (info?.perRunnerS ?? 4.2) + 0.5); } catch (e) { console.warn(e); } }
    await waitVoice(tok, 5500, 9000);
  }
  (async () => {
    await coldOpen();
    if (tok.cancelled) return;
    await themeCard();
    if (tok.cancelled) return;
    if (round.number >= 2) {
      let v = null;
      if (!FORCE_2D && Race3D?.createRaceView) {
        v = await makeRaceView({ round, backedBy: {}, introCards: false }, { allow2d: false }).catch(() => null);
        if (v && !tok.cancelled) { document.body.classList.add('racing'); root.classList.add('over3d'); root.querySelector('.clouds')?.remove(); root.querySelector('.hills')?.remove(); }
      }
      if (tok.cancelled) return;
      await groupIntro(v);
      await finish();
      return;
    }
    // 3D: helicopter fly-over (the 3D view shows its own title card) + a close-up per runner; our lower-third and
    // voice line hold each shot (onIntroRunner)
    if (!FORCE_2D && Race3D?.createRaceView) {
      const byId = new Map(runners.map((r, i) => [r.id, i]));
      const v = await makeRaceView({
        round, backedBy: {}, introCards: false,
        onIntroRunner: (id) => (tok.cancelled ? undefined : showRunner(byId.get(id) ?? 0)),
      }, { allow2d: false }).catch(() => null);
      if (v && !tok.cancelled) {
        document.body.classList.add('racing');
        root.classList.add('over3d');
        root.querySelector('.clouds')?.remove(); root.querySelector('.hills')?.remove();
        box.innerHTML = '';
        audio.play('fanfare');
        const l0 = (round.introLines || []).find((l) => l.text);
        if (l0) say(l0.text, l0.speaker || 'jeff', 3);
        let done = false;
        const guard = setTimeout(() => { if (!done) { done = true; finish(); } }, T(150000));
        tok.timers.push(guard);
        try { v.playIntro(() => { if (!done) { done = true; clearTimeout(guard); finish(); } }); } catch (e) { console.error(e); done = true; finish(); }
        return;
      }
    }
    if (tok.cancelled) return;
    box.innerHTML = titleHtml;
    audio.play('fanfare');
    const l0 = (round.introLines || []).find((l) => l.text);
    if (l0) say(l0.text, l0.speaker || 'jeff', 3);
    await waitVoice(tok, 3500, 5500);
    for (let i = 0; i < runners.length && !tok.cancelled; i++) { await showRunner(i); if (!tok.cancelled) await sleepT(500, tok); }
    await finish();
  })();
  return { destroy: () => { cancelToken(tok); setSkip(null); document.body.classList.remove('newsdesk-on'); } };
}

// =====================================================================================================
// BETTING
// =====================================================================================================
const tvName = (r) => (r.nickname.length <= 18 ? r.nickname : runnerShort(r));
// One card per runner: face, RANK (favourite..outsider), name, plain money ("50pp wins 200pp", fraction small), clue.
function runnerCardHtml(round, r) {
  const { headline, kicker } = clueParts(r.publicClue, 8);
  const bet = { type: 'win', runnerId: r.id, stake: EXAMPLE_STAKE };
  return `<div class="bc" data-rid="${r.id}" style="--c1:${esc(r.colour.primary)};--c2:${esc(shadeHex(r.colour.primary))}">
    <div class="bc-top"><div class="rp">${portrait(r, 250)}</div>${rankHtml(round, r)}</div>
    <div class="bc-nick">${esc(tvName(r))}</div>
    <div class="bc-money"><small>${money(EXAMPLE_STAKE)} wins</small><b class="num">${money(betWin(round, bet))}</b><i>${esc(oddsText(round, bet))}</i></div>
    <div class="bc-clue"><b>${esc(headline)}</b>${kicker ? `<small>${esc(kicker)}</small>` : ''}</div>
  </div>`;
}
function shadeHex(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  const f = (c) => Math.round(c + (255 - c) * 0.25);
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, '0')).join('')}`;
}
function themeBadge(round) {
  const t = round?.theme;
  const dbl = Number(round?.payoutMultiplier) >= 2;
  return `${t?.label ? `<div class="theme-badge panel slant grape"><div class="unslant"><span class="tk">THEME</span>${esc(t.label)}</div></div>` : ''}${dbl ? '<div class="double-badge outlined">ALL WINS ×2</div>' : ''}`;
}
function stripHtml(round) {
  const m = (round.matchups || [])[0], a = m && runnerById(round, m.a), b = m && runnerById(round, m.b);
  const mu = a && b ? `<div class="bs-h2h"><small>⚔️ HEAD-TO-HEAD</small><span><span class="rp">${portrait(a, 74)}</span>${esc(runnerShort(a))}<em>v</em>${esc(runnerShort(b))}<span class="rp">${portrait(b, 74)}</span></span></div>` : '';
  const props = (round.props || []).slice(0, 1).map((p) => `<div class="bs-prop"><small>🎡 FUNFAIR SIDE BET</small><span>${esc(p.text)}</span></div>`).join('');
  return mu + props;
}
const seatHtml = (p) => `<div class="seat ${!p.connected ? 'off' : p.locked ? 'locked' : ''}" style="--pc:${esc(p.avatar.colour)}">${avatarHtml(p.avatar, 78)}<div><b>${esc(p.name)}</b><small>${!p.connected ? 'phone lost' : p.locked ? 'LOCKED IN 🔒' : 'thinking…'}</small></div></div>`;
function bettingScreen(st) {
  const round = st.round;
  const runners = [...round.runners].sort((a, b) => a.lane - b.lane);
  const root = el(`<div class="betting">
    <div class="bh"><div class="h outlined">PLACE YOUR BETS!</div><span class="bh-r"><small>ROUND ${round.number} OF ${st.roundsPerGame}</small>${themeBadge(round)}</span><div class="timer num hidden"></div></div>
    <div class="bc-grid" style="--n:${runners.length}">${runners.map((r) => runnerCardHtml(round, r)).join('')}</div>
    <div class="bs"><div class="seats l"></div><div class="bs-mid">${stripHtml(round)}</div><div class="seats r"></div></div>
    ${round.notice ? `<div class="notice panel grape">🃏 ${esc(round.notice)}</div>` : ''}
  </div>`);
  screenEl.appendChild(root);
  $$('.bc', root).forEach((c, i) => { c.style.animation = `slide-up .5s ${i * 0.08}s cubic-bezier(.2,1.3,.4,1) both`; });
  let seatKey = '';
  const seats = (s) => {
    const k = s.players.map((p) => `${p.id}${p.locked}${p.connected}`).join();
    if (k === seatKey) return;
    seatKey = k;
    $('.seats.l', root).innerHTML = s.players.filter((_, i) => i % 2 === 0).map(seatHtml).join('');
    $('.seats.r', root).innerHTML = s.players.filter((_, i) => i % 2 === 1).map(seatHtml).join('');
  };
  seats(st);
  const timerEl = $('.timer', root);
  let lastSec = null;
  let hurried = false;
  function tick() { // soft bet timer: a hurry-up nudge, then the server locks each slip as it stands
    if (!S?.deadline || S.phase !== 'BETTING' || S.revealed) { timerEl.classList.add('hidden'); return; }
    const left = Math.max(0, Math.ceil((S.deadline - net.serverNow()) / 1000));
    timerEl.classList.remove('hidden');
    timerEl.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    timerEl.classList.toggle('hurry', left <= 20);
    if (left <= 10 && left !== lastSec) audio.play('tick');
    if (left <= 20 && left > 0) audio.setMusicLayer('bet_b', true); // the timer bed tightens for the last 20 s
    if (left <= 20 && left > 0 && !hurried && S.players.some((p) => !p.locked)) {
      hurried = true;
      const slow = S.players.filter((p) => !p.locked).map((p) => p.name);
      root.appendChild(el(`<div class="hurry-up"><div class="anim-pop outlined">HURRY UP!</div><small>${esc(slow.join(' & '))} — ${left} seconds, then your slip locks as it is</small></div>`));
      audio.play('bell');
      say(`${slow.join(' and ')}, twenty seconds! Get those bets locked in!`, 'jeff', 3);
      setTimeout(() => root.querySelector('.hurry-up')?.classList.add('out'), T(4200));
    }
    lastSec = left;
  }
  const iv = setInterval(tick, 250); tick();
  const tips = [
    ['jeff', 'Each of you has one red-hot insider tip on your phone. Find it. Use it.'],
    ['pam', 'Every one of these runners is Mark. The question is: which Mark turned up?'],
    ['jeff', 'Head-to-heads are a lovely way to lose money slowly.'],
  ];
  if (Number(round.payoutMultiplier) >= 2) say('Final round, and every payout is doubled! Fortunes will be made. Mostly lost.', 'jeff', 3);
  const quips = runners.map((r) => ({ r, k: clueParts(r.publicClue, 8).kicker })).filter((x) => x.k && !/^…/.test(x.k));
  const pick = quips[Math.floor(Math.random() * quips.length)];
  const tipTimer = setTimeout(() => { if (pick) say(`${runnerShort(pick.r)}: ${pick.k}`, 'pam', 1); else { const t = tips[Math.floor(Math.random() * tips.length)]; say(t[1], t[0], 1); } }, T(12000));
  return { update: seats, destroy: () => { clearInterval(iv); clearTimeout(tipTimer); } };
}

// =====================================================================================================
// REVEAL (all locked): one bet at a time, smallest to largest (betRevealOrder), each with its line
// =====================================================================================================
function prankLine(x, seed) {
  return pickBy([
    `${x.by} has a gift for ${x.on}'s runner. It's ${x.def.worn}. It is not optional.`,
    `And ${x.on}'s runner will be wearing ${x.def.worn} today. Thank ${x.by} for that.`,
    `Kit check. ${x.on}'s runner appears to be in ${x.def.worn}. ${x.by} looks very pleased.`,
    `${x.by} has been in ${x.on}'s kit bag. Out go the trainers, in come ${x.def.worn}.`,
  ].slice(0, /s$/.test(x.def.worn) ? 4 : 3), `${seed}|${x.by}`);
}
function revealScreen(st) {
  const tok = makeToken();
  const round = st.round;
  const runners = [...round.runners].sort((a, b) => a.lane - b.lane);
  let seq = (st.revealSeq || []).filter((x) => x && x.bet);
  if (!seq.length) {
    const lines = (st.betLines || []).slice();
    seq = st.players.flatMap((p) => (st.bets?.[p.id] || []).map((bet) => ({ playerId: p.id, bet }))).sort((a, b) => a.bet.stake - b.bet.stake)
      .map((x) => ({ ...x, line: lines.shift() || null }));
  }
  const pcol = (pid) => st.players.find((p) => p.id === pid)?.avatar?.colour || '#fff';
  voice.prefetch(`reveal:${round.roundId}`, seq.filter((x) => x.line?.text).map((x, i) => ({ text: x.line.text, speaker: x.line.speaker || 'jeff', atMs: 1300 + i * 950, priority: i === seq.length - 1 ? 3 : 1 })), { startAt: Date.now() });
  const root = el(`<div class="faceoff">
    <div class="rh outlined">THE BETS ARE IN!</div>
    <div class="fo-grid">${runners.map((r) => `<div class="fo-card" data-rid="${r.id}"><div class="fo-top" style="background:${esc(r.colour.primary)}"><div class="rp">${portrait(r, 150)}</div></div><b>${esc(tvName(r))}</b>${rankHtml(round, r, 'fo-rank')}<div class="fo-chips"></div></div>`).join('')}</div>
    <div class="fo-side"></div>
    <div class="fo-legend">${st.players.map((p) => `<span class="lg">${avatarHtml(p.avatar, 40)}<b>${esc(p.name)}</b><i data-tot="${p.id}">0pp</i></span>`).join('')}</div>
  </div>`);
  screenEl.appendChild(root);
  const tot = {};
  (async () => {
    audio.play('drumroll', { dur: 1.2 / SPEED + 0.2 });
    say(seq.length ? 'Right then. The bets, smallest first!' : 'Nobody has bet a penny. Cowards, the lot of them.', 'jeff', 3);
    await sleepT(1300, tok);
    const maxStake = Math.max(1, ...seq.map((x) => x.bet.stake));
    for (let i = 0; i < seq.length && !tok.cancelled; i++) {
      const { playerId, bet, line } = seq[i];
      const p = st.players.find((x) => x.id === playerId);
      const rid = betRunnerId(bet);
      const big = i === seq.length - 1 && seq.length > 1;
      const chip = el(`<div class="fchip ${big ? 'big' : ''} anim-pop" style="--pc:${esc(pcol(playerId))}">${avatarHtml(p?.avatar, 34)}<b>${money(bet.stake)}</b><small>wins ${money(betWin(round, bet))}</small>${bet.type === 'h2h' ? '<i>⚔️</i>' : bet.type === 'special' || bet.boost ? '<i>🚀</i>' : ''}</div>`);
      const card = rid ? root.querySelector(`.fo-card[data-rid="${rid}"] .fo-chips`) : null;
      if (card) card.appendChild(chip);
      else $('.fo-side', root).appendChild(el(`<div class="fside anim-pop" style="--pc:${esc(pcol(playerId))}">${avatarHtml(p?.avatar, 34)}<span>🎡 ${esc(betLabel(round, bet))}</span><b>${money(bet.stake)}</b><small>wins ${money(betWin(round, bet))}</small></div>`));
      if (rid) root.querySelector(`.fo-card[data-rid="${rid}"]`)?.classList.add('backed');
      audio.play(big ? 'kaching' : 'chip', { p: bet.stake / maxStake });
      tot[playerId] = (tot[playerId] || 0) + bet.stake;
      const tEl = root.querySelector(`[data-tot="${playerId}"]`); if (tEl) tEl.textContent = money(tot[playerId]);
      if (line?.text) say(line.text, line.speaker || 'jeff', big ? 3 : 1);
      await sleepT(big ? 1600 : 900, tok);
    }
    if (tok.cancelled) return;
    // CLASH: opposite sides of a head-to-head, or big win money on different runners
    const clashes = [];
    if (st.players.length >= 2) {
      const [pa, pb] = st.players;
      const ba = st.bets?.[pa.id] || [], bb = st.bets?.[pb.id] || [];
      for (const x of ba.filter((q) => q.type === 'h2h')) { const y = bb.find((q) => q.type === 'h2h' && q.matchupId === x.matchupId && q.pick !== x.pick); if (y) clashes.push([x.pick, y.pick]); }
      const top = (bs, p) => bs.filter((q) => q.type === 'win' || q.type === 'special').sort((u, v) => v.stake - u.stake)[0];
      const wa = top(ba), wb = top(bb);
      const budget = budgetOf(st);
      if (!clashes.length && wa && wb && wa.runnerId !== wb.runnerId && wa.stake >= 0.2 * budget && wb.stake >= 0.2 * budget) clashes.push([wa.runnerId, wb.runnerId]);
      if (clashes.length) {
        for (const rid of clashes[0]) root.querySelector(`.fo-card[data-rid="${rid}"]`)?.classList.add('clash');
        root.appendChild(el('<div class="clash-stamp"><div class="anim-pop outlined">CLASH!</div></div>'));
        audio.play('sting'); audio.play('stamp');
        const ln = seq.map((x) => x.line?.text).find((t) => /both|against|clash|opposite|other side/i.test(t || ''));
        say(ln || `${pa.name} and ${pb.name} are on opposite sides. Somebody's sleeping on the sofa tonight.`, 'pam', 3);
        await sleepT(2200, tok);
      }
    }
    // the pranks: what each player made the other one's runner wear
    const worn = Object.entries(st.costumes || {}).flatMap(([rid, list]) => list.map((x) => ({ rid, ...x, def: PRANKS.find((q) => q.id === x.kind) }))).filter((x) => x.def);
    if (worn.length) { await waitVoice(tok, 700, 3500); root.querySelector('.clash-stamp')?.remove(); }
    for (const x of worn) {
      if (tok.cancelled) return;
      const card = root.querySelector(`.fo-card[data-rid="${x.rid}"]`);
      card?.appendChild(el(`<div class="fo-worn"><span>${x.def.emoji}</span></div>`));
      card?.appendChild(el(`<div class="fo-wtag">${esc(x.def.label)}<small>love from ${esc(x.by)}</small></div>`));
      audio.play('sting_comedy', { gain: 0.6 });
      say(prankLine(x, round.roundId), x === worn[0] ? 'jeff' : 'pam', 2);
      await waitVoice(tok, 1700, 4500);
    }
    await waitVoice(tok, 1200, 4000);
    if (tok.cancelled) return;
    for (const n of (Race3D?.createRaceView && !FORCE_2D ? [] : ['3', '2', '1'])) {
      if (tok.cancelled) return;
      const c = el(`<div class="countdown outlined anim-pop">${n}</div>`);
      root.appendChild(c); audio.play('beep');
      await sleepT(700, tok); c.remove();
    }
    if (!tok.cancelled) send({ t: 'revealDone', roundId: round.roundId });
  })();
  return { destroy: () => cancelToken(tok) };
}

// =====================================================================================================
// RACE (+ HALFWAY MARKET)
// =====================================================================================================
const marketSecs = (m) => Math.max(0, Math.ceil(((m?.closesAt ?? 0) - net.serverNow()) / 1000)); // same clock as the phones
function marketHtml(s) {
  const m = s.market;
  const round = s.round;
  if (!m) return '<div class="mk-wait outlined white thin">Opening the market…</div>';
  const inBets = new Set(s.players.filter((p) => (s.bets?.[p.id] || []).some((b) => b.type === 'inplay')).map((p) => p.id));
  const rows = (m.standings || []).map((x) => {
    const r = runnerById(round, x.runnerId);
    const o = m.odds?.[x.runnerId];
    const hyp = { type: 'inplay', runnerId: x.runnerId, stake: EXAMPLE_STAKE, odds: o?.win, display: o?.display };
    return `<div class="mkrow">${ordinalHtml(x.place)}<span class="rp">${r ? portrait(r, 64) : ''}</span><span class="nm">${esc(r?.nickname || x.runnerId)}</span><span class="gp">${x.place === 1 ? 'LEADS' : `+${Number(x.gapS).toFixed(1)}s`}</span><span class="od">${o?.win ? winsHtml(round, hyp) : ''}</span></div>`;
  }).join('');
  return `<div class="mk panel white"><div class="mkh"><span class="outlined">HALFWAY MARKET</span><span class="mkt num" data-mkt>${marketSecs(m)}s</span></div>
    <div class="mks">One bet each, on your phone. Prices from the standings right now.</div>
    <div class="mkrows">${rows}</div>
    <div class="mkp">${s.players.map((p) => `<span class="mkpl ${inBets.has(p.id) ? 'in' : ''}">${avatarHtml(p.avatar, 44)}${esc(p.name)} ${inBets.has(p.id) ? '✓ IN' : '…'}</span>`).join('')}</div></div>`;
}

function raceScreen(st) {
  const tok = makeToken();
  const round = st.round;
  const root = el(`<div class="race-ov"><div class="live panel slant red"><div class="unslant" style="display:flex;gap:14px;align-items:center"><span class="dot"></span>LIVE · ${esc(round.title)}</div></div><div class="market-layer"></div><div class="purses"></div><div class="callp"></div><div class="roars"></div><div class="stamps"></div></div>`);
  screenEl.appendChild(root);
  document.body.classList.add('racing');
  const mkLayer = $('.market-layer', root);
  let lastWhoosh = 0, lastSwell = 0;
  let finished = 0;
  const startRaceBed = () => { if (S?.settings?.music !== false && !tok.cancelled && !finished) audio.startMusic('race'); };
  let marketState = 'idle'; // idle | due | waiting | done
  // one live number per player, at the two ends of the running order: "if it ended now" (bets by the game's own
  // provisionalNet on the live order, plus the round's call / roar bonuses)
  const pursesEl = $('.purses', root);
  const lastNet = {};
  let ifIv = null;
  function liveOrder(b) {
    const plan = st.racePlan;
    const raceS = broadcastToRace(plan.timeMap, Math.max(0, b));
    return plan.runners.map((r) => ({ id: r.id, d: distanceAt(r.progress, raceS), f: r.officialS, done: raceS >= r.officialS }))
      .sort((x, y) => (x.done && y.done ? x.f - y.f : (y.d - x.d) || (x.f - y.f))).map((x) => x.id);
  }
  function updateIfNow(v) {
    const b = v?.broadcastTime;
    if (!Number.isFinite(b) || b < 3 || !S?.bets) return;
    let nets;
    try { nets = provisionalNet(S.round, S.bets, liveOrder(b)); } catch { return; }
    if (!pursesEl.children.length) {
      const side = [[], []]; S.players.forEach((p, i) => side[i % 2].push(p));
      pursesEl.innerHTML = side.map((list, i) => `<div class="purse-col ${i ? 'r' : 'l'}">${list.map((p) => `<div class="purse" data-pid="${p.id}" style="--pc:${esc(p.avatar.colour)}">${avatarHtml(p.avatar, 58)}<div><small>IF IT ENDED NOW</small><b class="num">±0</b></div></div>`).join('')}</div>`).join('');
    }
    for (const p of S.players) {
      const n = Math.round((nets?.[p.id] ?? 0) + (S.bonus?.[p.id] || 0));
      if (lastNet[p.id] === n) continue;
      const row = pursesEl.querySelector(`.purse[data-pid="${p.id}"]`);
      if (!row) continue;
      const bEl = row.querySelector('b');
      const prevN = lastNet[p.id];
      lastNet[p.id] = n;
      row.classList.toggle('neg', n < 0);
      bEl.style.fontSize = `${Math.min(37, Math.floor(37 * 7 / signedMoney(n).length))}px`; // (a five-figure long shot still fits beside the avatar)
      if (prevN == null) { bEl.textContent = signedMoney(n); continue; }
      countUp(bEl, prevN, n, 600, (x) => signedMoney(x));
      row.classList.remove('up', 'down'); void row.offsetWidth; row.classList.add(n > prevN ? 'up' : 'down');
    }
  }

  // ---- the live show on the broadcast clock: the phones' UH OH calls, then the final-straight roar ----
  const callEl = $('.callp', root), roarEl = $('.roars', root);
  const hjs = (st.racePlan.hijinks || []).map((h) => ({ h, tel: h.telegraphAtBroadcastS ?? h.atBroadcastS - 1.5, beat: h.beatBroadcastS ?? h.atBroadcastS + 2 }));
  const firstFinB = raceToBroadcast(st.racePlan.timeMap, Math.min(...st.racePlan.runners.map((r) => r.officialS)));
  const ROAR_LEAD_S = 15; // the last stretch only: thumbs have limits
  const callState = { cur: null, shownKey: '', until: 0 };
  let roarState = 'idle', roarTaps = {}, roarPrev = 0, cheer = 0;
  const callQ = (o) => (o.lean === 'lose' ? { q: 'WILL HE LOSE A PLACE?', yes: 'LOSES IT', no: 'HANGS ON' } : { q: 'WILL HE GAIN A PLACE?', yes: 'GAINS ONE', no: 'STAYS PUT' });
  function drawCall() {
    const c = S?.calls;
    const o = c?.open, done = callState.cur && c?.log?.find((x) => x.id === callState.cur);
    const x = o || (done && Date.now() < callState.until ? done : null);
    document.body.classList.toggle('callui', !!x);
    if (!x) { if (callState.shownKey) { callState.shownKey = ''; callEl.classList.add('out'); setTimeout(() => { if (!callState.shownKey) callEl.innerHTML = ''; }, 350); } return; }
    const key = `${x.id}|${JSON.stringify(x.answers)}|${done && !o ? 'done' : ''}`;
    if (key === callState.shownKey) return;
    const fresh = !callState.shownKey.startsWith(`${x.id}|`);
    if (!fresh && Object.keys(x.answers).length) audio.play('pop');
    callState.shownKey = key;
    const r = runnerById(round, x.runnerId), L = callQ(x), isDone = !o;
    const side = (a) => S.players.filter((p) => x.answers[p.id] === a).map((p) => `<span class="cp ${isDone ? (a === x.outcome ? 'won' : 'lost') : ''}">${avatarHtml(p.avatar, 62)}${isDone && a === x.outcome ? `<b>+${x.won?.[p.id] || c.pp}</b>` : ''}</span>`).join('');
    const left = o ? Math.max(0, o.closesAt - net.serverNow()) : 0, all = o ? Math.max(1, o.closesAt - o.at) : 1;
    callEl.classList.remove('out');
    callEl.innerHTML = `<div class="cq ${fresh ? 'fresh' : ''} ${isDone ? 'done' : ''} ${x.lean}" style="--c1:${esc(r?.colour?.primary || '#2a62e0')}">
      <div class="cside yes ${isDone ? (x.outcome === 'yes' ? 'right' : 'wrong') : ''}"><span class="lab">${L.yes}</span><span class="chips">${side('yes')}</span></div>
      <div class="cmid"><span class="rp">${r ? portrait(r, 120) : ''}</span><div class="tx"><div class="uh">${isDone ? esc(r?.shortName || r?.nickname || '') : 'UH OH!'}</div><div class="cqq">${isDone ? (x.outcome === 'yes' ? L.yes : L.no) : L.q}</div></div>${o ? `<i class="bar" style="animation-duration:${all}ms;animation-delay:-${all - left}ms"></i>` : ''}</div>
      <div class="cside no ${isDone ? (x.outcome === 'no' ? 'right' : 'wrong') : ''}"><span class="lab">${L.no}</span><span class="chips">${side('no')}</span></div></div>`;
  }
  function drawRoar() {
    if (roarState === 'idle') return;
    const total = Object.values(roarTaps).reduce((a, x) => a + x, 0), top = Math.max(40, ...Object.values(roarTaps));
    cheer = Math.max(cheer * 0.9, Math.min(1, (total - roarPrev) / 3)); roarPrev = total;
    raceView?.setCheer?.(roarState === 'open' ? 0.3 + 0.7 * cheer : 1);
    for (const p of S.players) {
      const m = roarEl.querySelector(`[data-pid="${p.id}"]`); if (!m) continue;
      const n = roarTaps[p.id] || 0;
      if (Number(m.dataset.n) !== n) { m.dataset.n = n; m.querySelector('i').style.height = `${Math.round(8 + 92 * n / top)}%`; m.classList.remove('hit'); void m.offsetWidth; m.classList.add('hit'); }
    }
    const w = S.roar && !S.roar.open ? S.roar.winnerId : null;
    if (roarState === 'open' && S.roar && !S.roar.open) {
      roarState = 'closed';
      roarEl.classList.add('closed');
      if (w) { const m = roarEl.querySelector(`[data-pid="${w}"]`); m?.classList.add('won'); m?.appendChild(el(`<b class="pp">LOUDEST! +${S.roar.pp}</b>`)); }
      tok.timers.push(setTimeout(() => { roarEl.innerHTML = ''; raceView?.setCheer?.(0); }, T(4200)));
    }
  }
  function openRoar() {
    roarState = 'open'; roarTaps = Object.fromEntries(S.players.map((p) => [p.id, 0])); roarPrev = 0;
    send({ t: 'roarOpen', roundId: round.roundId });
    roarEl.classList.remove('closed');
    roarEl.innerHTML = S.players.map((p, i) => `<div class="roar ${i % 2 ? 'r' : 'l'}" style="--pc:${esc(p.avatar.colour)};--k:${Math.floor(i / 2)}" data-pid="${p.id}"><div class="tube"><i></i></div><span class="av">${avatarHtml(p.avatar, 78)}</span></div>`).join('') + '<div class="roar-h outlined">MASH YOUR PHONES!</div>';
    audio.play('crowd', { dur: 8, peak: 0.4 });
    tok.timers.push(setTimeout(() => roarEl.querySelector('.roar-h')?.remove(), T(2600))); // then the runners have the screen to themselves
  }
  roarHandler = (taps) => { roarTaps = { ...taps }; if (roarState === 'open' && Math.random() < 0.25) audio.play('tick'); };
  // the halfway market opens on the very moment the leader reaches halfway (the planner keeps gags clear of it); only a
  // call still on the screen can hold it back
  function tryMarket(v, b = v.broadcastTime ?? NaN) {
    if (marketState !== 'due' || S?.calls?.open || callState.shownKey || hjs.some((x) => b >= x.tel - 1 && b < x.beat + 1.5)) return false;
    log({ type: 'market' }); runMarket(v); return true;
  }
  function liveShow(v) {
    const b = v?.broadcastTime;
    if (!Number.isFinite(b) || !S || marketState === 'waiting') return;
    for (const x of hjs) {
      if (!x.h.call) continue;
      if (!x.opened && b >= x.tel + 0.1 && b < x.beat - 2.2) {
        x.opened = true; callState.cur = x.h.id; callState.until = 0;
        send({ t: 'callOpen', roundId: round.roundId, id: x.h.id, ms: Math.round((x.beat - 0.9 - b) * 1000 / SPEED) });
        audio.play('sting_in', { gain: 0.5 });
      }
      if (x.resolved && S.calls?.open?.id === x.h.id && Date.now() - x.sentAt > 400) { x.sentAt = Date.now(); callState.until = Date.now() + 4000; send({ t: 'callResolve', roundId: round.roundId, id: x.h.id }); } // (refused while the window was still open)
      if (x.opened && !x.resolved && b >= x.beat + 0.7) {
        x.resolved = true; x.sentAt = Date.now();
        send({ t: 'callResolve', roundId: round.roundId, id: x.h.id });
        callState.until = Date.now() + 4000;
        if (x.h.consequence?.type === 'lose') audio.play('sadtrombone', { gain: 0.5 }); else audio.play(x.h.consequence ? 'fanfare' : 'pop', { gain: 0.5 });
        tok.timers.push(setTimeout(() => { if (Object.keys(S?.calls?.log?.find((q) => q.id === x.h.id)?.won || {}).length) audio.play('kaching'); }, 350));
      }
    }
    if (tryMarket(v, b)) return;
    if (roarState === 'idle' && b >= firstFinB - ROAR_LEAD_S && b < firstFinB - 1) openRoar();
    if (roarState === 'open' && b >= firstFinB && !roarEl.dataset.sent) { roarEl.dataset.sent = '1'; send({ t: 'roarClose', roundId: round.roundId }); }
    drawCall(); drawRoar();
  }
  // P8: per-player stamps after the finish replay
  let stamped = false;
  winnerStampHandler = () => showStamps();
  function showStamps() {
    if (stamped || tok.cancelled) return;
    stamped = true;
    let nets = {};
    try { nets = provisionalNet(S.round, S.bets || {}, st.racePlan.finishOrder); } catch { /* */ }
    const box = $('.stamps', root);
    S.players.forEach((p, i) => {
      const n = Math.round((nets[p.id] ?? 0) + (S.bonus?.[p.id] || 0));
      setTimeout(() => {
        if (tok.cancelled) return;
        box.appendChild(el(`<div class="stamp ${n > 0 ? 'win' : n < 0 ? 'lose' : ''}" style="--c:${esc(p.avatar.colour)}">${avatarHtml(p.avatar, 70)}<span>${esc(p.name.toUpperCase())} ${n > 0 ? `WINS ${money(n)}` : n < 0 ? signedMoney(n) : 'BREAKS EVEN'}</span></div>`));
        audio.play(n > 0 ? 'kaching' : n < 0 ? 'boo' : 'stamp');
        const l = moment('stampLine', { name: p.name, net: n });
        if (l) say(l.text, l.speaker, 3);
      }, T(350 + i * 1100));
    });
  }
  let priceSaid = false;
  let marketResolve = null;
  let clockIv = null, mkIv = null, showIv = null;
  async function runMarket(v) {
    marketState = 'waiting';
    try { v.setPaused(true, { market: true, marketText: 'Bet on your phones — one bet each!' }); } catch { /* */ }
    audio.play('bell'); audio.play('crowd', { dur: 2, peak: 0.2 });
    voice.clear(); subsEl.innerHTML = '';
    say('Halfway! The market is open. One bet each — quick!', 'jeff', 3);
    send({ t: 'marketOpen', roundId: round.roundId });
    mkLayer.innerHTML = marketHtml(S);
    mkIv = setInterval(() => {
      const t = mkLayer.querySelector('[data-mkt]');
      if (t && S?.market?.closesAt) { const left = marketSecs(S.market); if (left <= 5 && left !== t.dataset.last * 1) { t.dataset.last = left; audio.play('tick'); } t.textContent = `${left}s`; }
    }, 200);
    // the server owns the market clock (closesAt): resume when it says closed (safety: closesAt + 3 s, or no market)
    await new Promise((res) => {
      marketResolve = res;
      tok.timers.push(setTimeout(() => { if (!S?.market) res(); }, 3500));
      const guard = setInterval(() => { if (S?.market && net.serverNow() > S.market.closesAt + 3000) res(); }, 500);
      tok.timers.push(guard);
      tok.timers.push(setTimeout(res, 60000));
    });
    clearInterval(mkIv);
    marketState = 'done';
    mkLayer.innerHTML = '';
    if (tok.cancelled) return;
    say('Market closed! Back to the action!', 'pam', 2);
    try { v.setPaused(false); } catch { /* */ }
  }
  const loadT0 = Date.now();
  const loadHb = setInterval(() => send({ t: 'raceTime', roundId: round.roundId, b: -100000 + (Date.now() - loadT0) / 1000 }), 2000);
  tok.timers.push(loadHb);
  (async () => {
    let v = null;
    if (raceView && raceViewRound === round.roundId && canReuseView(raceView)) {
      try {
        raceView.setPlayers?.(playersForView(st.players));
        if (typeof raceView.setBackedBy === 'function') { raceView.setBackedBy(st.backedBy || {}); raceView.loadPlan(st.racePlan); }
        else raceView.loadPlan(st.racePlan, { backedBy: st.backedBy || {} });
        raceView.setPaused(false);
        v = raceView;
        log({ type: 'raceview', kind: '3d', reused: true });
      } catch (e) { console.warn('could not re-use the intro view', e); }
    }
    if (!v) v = await makeRaceView({ round, plan: st.racePlan, backedBy: st.backedBy || {} });
    clearInterval(loadHb);
    if (tok.cancelled) return;
    if (!v) { root.appendChild(el('<div class="race-err panel red">Race view failed to load</div>')); return; }
    document.body.classList.add('racing');
    if (raceViewKind === '3d') root.querySelector('.live')?.remove(); // the 3D HUD has its own lap/distance chips
    if (raceViewKind !== '3d') {
      audio.play('horn'); startRaceBed();
      setTimeout(() => audio.play('crowd', { dur: 3, peak: 0.25 }), 300);
      say("And they're off!", 'jeff', 3);
    } else audio.play('crowd', { dur: 4, peak: 0.2 });
    log({ type: 'race-start', kind: raceViewKind });
    voice.groupStarts(`race:${round.roundId}`); // the pre-rendered commentary is now on the broadcast clock
    voice.forget(`intro:${round.roundId}`); voice.forget(`reveal:${round.roundId}`);
    // report the broadcast clock so phones can show their runners live (they never get the plan)
    clockIv = setInterval(() => { const b = v.broadcastTime; if (Number.isFinite(b)) send({ t: 'raceTime', roundId: round.roundId, b }); }, 1000);
    v.setCostumes?.(st.costumes || S?.costumes || {});
    ifIv = setInterval(() => updateIfNow(v), 500);
    showIv = setInterval(() => liveShow(v), 100);
    v.playRace((e) => {
      if (tok.cancelled || !e) return;
      log({ type: 'race-event', e: e.type || 'line', text: e.text });
      if (e.kind === 'countdown') { audio.play(e.n === 0 ? 'go' : 'beep'); if (e.n === 0) { audio.play('horn'); audio.play('crowd', { dur: 3, peak: 0.28 }); startRaceBed(); } return; }
      if (e.kind === 'sfx') { audio.play(e.name, { gain: e.gain }); if (e.name === 'gasp') setTimeout(() => audio.play('crowd', { dur: 2.6, peak: 0.24 }), 450); return; }
      if (e.kind === 'photo_finish') { audio.play('stamp'); audio.play('heartbeat', { beats: 5 }); say("It's a photo finish! Hold your breath!", 'pam', 3); return; }
      if (e.kind === 'winner_replay_done') { showStamps(); return; }
      if (e.text && (e.kind === 'commentary' || !e.type)) {
        if (marketState === 'waiting') return;
        voice.say(e.text, e.speaker || 'jeff', { priority: e.priority || 2 });
        return;
      }
      switch (e.type) {
        case 'overtake': if (Date.now() - lastWhoosh > 1500) { lastWhoosh = Date.now(); audio.play('whoosh'); } if (Date.now() - lastSwell > 7000) { lastSwell = Date.now(); audio.play('crowd', { dur: 3, peak: 0.16 }); } break;
        case 'lead_change': audio.play('whoosh'); audio.play('crowd', { dur: 2, peak: 0.18 }); break;
        case 'breakaway': audio.play('crowd', { dur: 2.5, peak: 0.2 }); break;
        case 'lap':
          if (marketState === 'idle' && S?.marketAvailable) { marketState = 'due'; tryMarket(v); } else audio.play('bell'); // (liveShow opens the market once no call is on screen)
          break;
        case 'final_stretch': audio.play('crowd', { dur: 6, peak: 0.4 }); if (S?.settings?.music !== false) audio.startMusic('final'); break;
        case 'finish': finished++; if (finished === 1) { audio.stopMusic(0.6); audio.play('fanfare'); audio.play('crowd', { dur: 6, peak: 0.45 }); } break;
        default: break;
      }
    }, async () => {
      if (tok.cancelled) return;
      log({ type: 'race-done' });
      if (!stamped) { showStamps(); await sleepT(400 + S.players.length * 1100, tok); }
      await sleepT(2500, tok);
      if (!tok.cancelled) send({ t: 'raceDone', roundId: round.roundId });
    });
    // TV reloaded mid-race: jump back to where the broadcast was
    const resumeB = Number(st.resumeB) || 0;
    if (resumeB > 2) {
      try {
        if (typeof v.seek === 'function') v.seek(resumeB);
        else if (v._debug?.seek) { v._debug.seek(resumeB); v.setPaused(false); }
        log({ type: 'race-resume', b: resumeB });
        toast('Back on air! Resuming the race…');
      } catch (e) { console.warn('resume failed', e); }
    }
  })();
  return {
    update(s) {
      if (marketState !== 'waiting') return;
      if (s.market && !s.market.open) { marketResolve?.(); return; }
      if (s.market && !priceSaid) {
        priceSaid = true;
        const lead = s.market.standings?.find((x) => x.place === 1) || s.market.standings?.[0];
        const sec = s.market.standings?.find((x) => x.place === 2);
        const lr = runnerById(s.round, lead?.runnerId), sr = runnerById(s.round, sec?.runnerId);
        if (lr) say(`${lr.nickname} leads at halfway and is now ${s.market.odds?.[lead.runnerId]?.display || 'odds-on'}.${sr ? ` ${sr.nickname}, ${Number(sec.gapS).toFixed(1)} seconds back, is ${s.market.odds?.[sec.runnerId]?.display || ''}.` : ''}`, 'jeff', 3);
      }
      const again = !!mkLayer.querySelector('.mk');
      mkLayer.innerHTML = marketHtml(s);
      if (again) mkLayer.querySelector('.mk')?.classList.add('again'); // no re-pop on every state push
    },
    destroy: () => { cancelToken(tok); clearInterval(clockIv); clearInterval(mkIv); clearInterval(ifIv); clearInterval(showIv); roarHandler = null; document.body.classList.remove('callui'); marketResolve?.(); audio.stopMusic(0.8); winnerStampHandler = null; },
  };
}

// =====================================================================================================
// RESULTS (stages driven by the server; TV animates each stage, then reports stageDone)
// =====================================================================================================
function resultsScreen(st) {
  let tok = null;
  let shownStage = -1;
  const root = el('<div class="results"></div>');
  screenEl.appendChild(root);
  const round = st.round;
  const res = st.results;

  function backersFor(rid, s) {
    return s.players.filter((p) => (s.bets?.[p.id] || []).some((b) => (betRunnerId(b)) === rid)).map((p) => avatarHtml(p.avatar, 50));
  }
  const head = (h, sh = '') => `<div class="res-head"><div class="h outlined">${h}</div>${sh ? `<div class="sh">${sh}</div>` : ''}</div>`;
  const done = (stage) => { if (!tok.cancelled) send({ t: 'stageDone', stage }); };

  async function stageOrder(s) {
    const t = tok;
    const rows = res.finishOrder.map((f) => {
      const r = runnerById(round, f.runnerId);
      return `<div class="orow panel slant ${f.place === 1 ? 'first' : ''}" style="${f.place === 1 ? '' : `background:${esc(r?.colour?.primary || '#2a62e0')}`}"><div class="unslant" style="display:flex;align-items:center;gap:26px;width:100%">
        ${ordinalHtml(f.place)}<div class="rp">${r ? portrait(r, 100) : ''}</div>
        <div class="nm ${f.place === 1 ? '' : 'outlined white thin'}"${(r?.nickname || '').length > (res.favouriteId === f.runnerId ? 11 : 14) ? ` style="font-size:${r.nickname.length > 17 ? 31 : 36}px"` : ''}>${esc(r?.nickname || f.runnerId)}${res.favouriteId === f.runnerId ? ' <span class="fav">FAV</span>' : ''}</div>
        <div class="bk">${backersFor(f.runnerId, s).join('')}</div>
        <div class="tm"><span class="num">${esc(f.timeText || fmtTime(f.officialS))}</span>${f.place > 1 && f.gapS != null ? `<span class="gap">+${Math.round(f.gapS)}s</span>` : ''}</div></div></div>`;
    });
    root.innerHTML = `<div class="ordside">${head('THE RESULT')}</div><div class="order">${rows.join('')}</div>`;
    const els = $$('.orow', root);
    for (let i = els.length - 1; i >= 0; i--) {
      if (t.cancelled) return;
      els[i].classList.add('show');
      if (i === 0) { audio.play('fanfare'); confetti(document.body, { count: 90 }); } else audio.play('pop');
      await sleepT(i === 1 ? 1600 : 800, t);
    }
    const lines = res.commentary || [];
    lines.slice(0, 2).forEach((l) => say(l.text, l.speaker, 3));
    await waitVoice(t, 4000, 7000);
    done(s.resultsStage);
  }

  // The reveal, last thing in the round: all five cards are on the table. The losers flip along the bottom one after
  // another (and stay readable), then the winner flips big. One dramatised gag gets its "what really happened".
  async function stageReveal(s1) {
    const t = tok;
    const s0 = S || s1;
    const order = res.finishOrder.map((f) => f.runnerId);
    const n = order.length;
    const win = revealModel(s0, order[0]);
    root.innerHTML = head('WHO WERE THEY REALLY?')
      + `<div class="rvx-spot">${revealCardHtml(win)}</div><div class="rvs-row" style="--n:${Math.max(1, n - 1)}">${order.slice(1).map((rid) => miniCardHtml(revealModel(s0, rid))).join('')}</div>`;
    const minis = $$('.rvs', root), card = $('.rvc', root);
    // long Strava titles: shrink the headline until the whole card fits
    const body = $('.rvc-body', card), big = $('.big', body);
    const used = () => [...body.children].reduce((h, c) => h + c.offsetHeight + 10, 24);
    for (let px = parseFloat(big.style.fontSize); px > 34 && used() > body.clientHeight; px -= 3) big.style.fontSize = `${px - 3}px`;
    card.classList.add('winner');
    await sleepT(900, t);
    for (let i = n - 1; i >= 1; i--) {
      if (t.cancelled) return;
      const c = minis[i - 1];
      voice.groupStarts(`res:reveal${i}:${round.roundId}`);
      c.classList.add('flip'); audio.play('cardflip');
      const line = revealLine(revealModel(s0, order[i]), i, n);
      if (line) say(line.text, line.speaker, 2);
      await sleepT(i === n - 1 ? 3000 : 2300, t);
    }
    if (t.cancelled) return;
    audio.play('drumroll', { dur: 1 });
    card.closest('.rvc-wrap').classList.add('wobble');
    await sleepT(1000, t);
    if (t.cancelled) return;
    voice.groupStarts(`res:reveal0:${round.roundId}`);
    card.classList.add('flip'); audio.play('fanfare'); audio.play('crowd', { dur: 5, peak: 0.3 }); confetti(document.body, { count: 110 });
    const wl = revealLine(win, 0, n);
    if (wl) say(wl.text, wl.speaker, 3);
    await waitVoice(t, 3800, 8000);
    if (t.cancelled) return;
    if (!win.generic && win.reveal.punchline) { say(win.reveal.punchline, 'pam', 3); await waitVoice(t, 2200, 6000); }
    const tr = truthFor(s0);
    if (tr && !t.cancelled) {
      const h = $('.res-head', root); // the title has done its job: its space goes to the truth behind one of the gags
      if (h) h.innerHTML = `<div class="truth panel yellow"><b>WHAT REALLY HAPPENED</b><span>${esc(tr)}</span></div>`;
      audio.play('sting_comedy', { gain: 0.6 });
      say(tr, 'jeff', 3);
      await waitVoice(t, 3500, 8000);
    }
    done(s1.resultsStage);
  }

  async function stagePayouts(s) {
    const t = tok;
    const res = s.results || st.results; // fresh
    const drinking = s.settings.drinkingMode;
    root.innerHTML = head('PAY DAY', 'The bookie settles up 💰') + `<div class="payouts">${s.players.map((p) => {
      const pay = res.payouts?.[p.id] || { bets: [], net: 0, score: scoreOf(p) };
      const lines = ((pay.bets || []).map((b) => { const o = betOutcome(b); return `<div class="pl ${o.kind === 'won' ? 'won' : o.kind === 'push' ? 'push' : 'lost'}"><span class="mark">${o.kind === 'won' ? '✅' : o.kind === 'push' ? '↩️' : '❌'}</span><div class="lb">${esc(betLabel(round, b))}<small>${money(b.stake)} at ${esc(oddsText(round, b))}</small></div><div class="r">${o.text}</div></div>`; }).join('') || '<div class="pl show"><div class="lb">No bets placed. Sensible. Boring.</div></div>')
        + (pay.extras || []).map((x) => `<div class="pl won bonus"><span class="mark">${x.kind === 'roar' ? '📣' : '😱'}</span><div class="lb">${esc(x.label)}<small>${esc(x.detail || '')}</small></div><div class="r">${signedMoney(x.amount)}</div></div>`).join('');
      return `<div class="pay panel slant" data-pid="${p.id}" style="background:${esc(p.avatar.colour)}"><div class="unslant" style="display:flex;flex-direction:column;height:100%">
        <div class="who">${avatarHtml(p.avatar, 90)}${esc(p.name)}</div>
        <div class="lines">${lines}</div>
        <div class="net num outlined ${pay.net > 0 ? 'green' : pay.net < 0 ? 'red' : 'white'}" data-net="${pay.net}" style="visibility:hidden">${signedMoney(pay.net)}</div>
        ${drinking ? drinkHtml(pay.net, p.id) : ''}
      </div></div>`;
    }).join('')}</div>${scoreBarHtml(s)}`;
    await sleepT(600, t);
    for (const l of $$('.pl', root)) { if (t.cancelled) return; l.classList.add('show'); audio.play(l.classList.contains('won') ? 'kaching' : 'pop'); await sleepT(700, t); }
    await sleepT(400, t);
    let best = null, worst = null;
    for (const p of s.players) {
      const pay = res.payouts?.[p.id]; if (!pay) continue;
      const panel = root.querySelector(`.pay[data-pid="${p.id}"]`);
      const netEl = panel.querySelector('.net');
      netEl.style.visibility = 'visible'; netEl.classList.add('anim-pop');
      if (!best || pay.net > best.net) best = { ...pay, p, panel };
      if (!worst || pay.net < worst.net) worst = { ...pay, p, panel };
    }
    scoreBarAnimate(root);
    if (best && best.net > 0) audio.play('coins', { n: Math.min(30, 8 + Math.round(best.net / 40)) });
    await sleepT(1900, t);
    if (t.cancelled) return;
    const everyone = s.settings.drinkingMode ? (res.drinks || []).filter((d) => !d.playerId) : [];
    if (everyone.length) root.appendChild(el(`<div class="drink-all panel yellow anim-pop">🍻 ${everyone.map((d) => esc(d.text)).join(' · ')}</div>`));
    if (best && best.net > 0) {
      audio.play('kaching'); confetti(document.body, { count: 140 });
      best.panel.classList.add('big-win');
      best.panel.appendChild(el('<div class="mood">🤑</div>'));
      audio.play('fanfare');
      say(winLine(best.p.name, best.net, round.roundId), 'jeff', 3);
    }
    if (worst && worst.net < 0) {
      setTimeout(() => audio.play('sadtrombone'), T(900));
      worst.panel.classList.add('big-loss');
      worst.panel.appendChild(el('<div class="raincloud">🌧️</div>'));
      say(loseLine(worst.p.name, worst.net, round.roundId), 'pam', 3);
    }
    if (!best?.net && !worst?.net) say('Nobody won, nobody lost. The bookie is furious.', 'pam', 2);
    await waitVoice(t, 4000, 8000);
    done(s.resultsStage);
  }
  function drinkHtml(net, pid) {
    if (Array.isArray(res.drinks)) {
      const mine = res.drinks.filter((d) => d.playerId === pid);
      return mine.map((d) => `<div class="drink panel yellow">🍺 ${esc(d.text)}</div>`).join('');
    }
    if (net < 0) { const n = Math.min(5, Math.max(1, Math.ceil(-net / 100))); return `<div class="drink panel yellow">🍺 Take ${n} sip${n > 1 ? 's' : ''}!</div>`; }
    if (net > 0) { const n = Math.min(5, Math.max(1, Math.ceil(net / 150))); return `<div class="drink panel yellow">👉 Hand out ${n} sip${n > 1 ? 's' : ''}</div>`; }
    return '<div class="drink panel yellow">🥤 Water break</div>';
  }

  async function runStage(s) {
    if (s.resultsStage === shownStage) return;
    if (tok) cancelToken(tok);
    tok = makeToken();
    const my = tok;
    const first = shownStage === -1;
    shownStage = s.resultsStage;
    voice.clear();
    subsEl.innerHTML = '';
    if (!first) { // swap the stage only once the wipe fully covers the screen, then let it clear before animating
      playWipe();
      await new Promise((r) => setTimeout(r, WIPE_MID));
      if (my.cancelled) return;
      root.textContent = '';
      await new Promise((r) => setTimeout(r, WIPE_MS - WIPE_MID - 120));
      if (my.cancelled) return;
    }
    const name = s.resultStages[s.resultsStage];
    if (first) prefetchResults(s);
    voice.groupStarts(`res:${name}:${round.roundId}`);
    log({ type: 'results-stage', stage: name });
    if (name !== 'order' && raceView) disposeRaceView();
    if (name === 'order' && raceView && raceViewKind === '3d') {
      try { raceView.showPodium?.(res, { card: false }); } catch (e) { console.warn(e); }
    } else if (raceView && name === 'order') disposeRaceView();
    document.body.classList.toggle('racing', !!raceView);
    ({ order: stageOrder, payouts: stagePayouts, reveal: stageReveal }[name] || (async () => done(s.resultsStage)))(s).catch((e) => console.error(e));
  }
  if (res) runStage(st);
  return { update: (s) => { if (s.results) runStage(s); }, destroy: () => { if (tok) cancelToken(tok); disposeRaceView(); } };
}
// ---------- reveal cards ----------
const GENERIC_TITLE_RE = /^(morning|lunch|afternoon|evening|night)\s+(run|jog)$|^(run|parkrun)$|^finsbury( parkrun)?$/i;
const ORD_WORDS = ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth'];
// Meteostat condition code (or the season word of the context line) -> icon + label
function weatherBadge(x) {
  const w = x.weather || {};
  const c = Number(w.coco);
  let icon = null;
  if (c) icon = c <= 1 ? '☀️' : c === 2 ? '🌤️' : c === 3 ? '⛅' : c === 4 ? '☁️' : c <= 6 ? '🌫️' : c === 7 || c === 17 ? '🌦️' : c <= 9 || c === 18 ? '🌧️' : c <= 13 || c === 19 || c === 20 ? '🌨️' : c <= 16 || c === 21 || c === 22 ? '❄️' : '⛈️';
  const ctx = String((Array.isArray(x.context) ? x.context[0] : '') || x.contextLine || '');
  if (!icon) icon = /frosty/i.test(ctx) ? '❄️' : /cold/i.test(ctx) ? '🥶' : /chilly/i.test(ctx) ? '🌥️' : /mild/i.test(ctx) ? '⛅' : /warm|hot/i.test(ctx) ? '☀️' : null;
  if (Number(w.prcpMm) >= 0.5 && !/🌧️|🌨️|⛈️|❄️/u.test(icon || '')) icon = '🌦️';
  if (!icon && w.tempC == null) return null;
  const windy = Number(w.windKmh) >= 30;
  return { icon: icon || '🌡️', text: `${w.tempC != null ? `${w.tempC}°C` : ''}${windy ? `${w.tempC != null ? ' · ' : ''}💨 ${w.windKmh} km/h` : ''}` };
}
// the clue that mattered for this runner, tied back to what really happened
function clueTie(s, rid) {
  const all = s.results?.clueReview || [];
  const mine = all.filter((c) => c.runnerId === rid);
  const c = mine.find((x) => x.highlight) || mine.find((x) => x.verdict === 'useful') || mine.find((x) => x.verdict === 'red_herring');
  if (!c) return null;
  const ct = (s.clues || []).find((x) => x.id === c.clueId) || null;
  const raw = c.text || ct?.text;
  if (!raw) return null;
  const hl = clueParts(ct || { text: raw }, 7).headline.replace(/[.!?…]+$/, '');
  const p = s.players.find((x) => x.id === c.owner);
  const who = c.owner === 'public' ? '📺 The TV clue' : `${ct?.tier === 'hot' ? '🔥' : '🤫'} ${p ? `${p.name}'s ${ct?.tier === 'hot' ? 'hot tip' : 'secret clue'}` : 'A secret clue'}`;
  const tail = c.verdict === 'useful' ? 'True, and it told you everything.' : c.verdict === 'red_herring' ? 'True… and a total red herring.' : 'True. It changed nothing.';
  return { who, hl, tail, verdict: c.verdict };
}
function revealModel(s, rid) {
  const res = s.results;
  const x = (res.reveal || []).find((v) => v.runnerId === rid) || {};
  const f = res.finishOrder.find((v) => v.runnerId === rid) || {};
  const r = runnerById(s.round, rid);
  const title = String(x.stravaTitle || '').trim();
  const generic = x.genericTitle ?? (!title || GENERIC_TITLE_RE.test(title));
  const punch = x.punchline || (x.funFacts || [])[0] || '';
  const big = generic ? punch : `“${title}”`;
  const ctx = x.contextLine || (Array.isArray(x.context) ? x.context.join(', ') : x.context) || '';
  const badge = x.pbKind === 'parkrun' ? { cls: 'pb', text: '🏅 PARKRUN PB' } : x.pbKind === 'finsbury' || x.wasPB ? { cls: 'pb', text: '🏅 COURSE PB' }
    : x.rank === 1 ? { cls: 'pb', text: '⚡ HIS FASTEST EVER HERE' } : x.rank && x.of ? { cls: x.rank <= 10 ? 'top' : x.rank > x.of - 10 ? 'low' : '', text: `#${x.rank} OF ${x.of}` } : null;
  return {
    rid, r, reveal: x, place: f.place || 0, time: f.timeText || fmtTime(f.officialS), date: x.dateText || x.date || '',
    generic, big, bigLen: big.length, sub: generic ? '' : punch, // a generic Strava title ("Morning Run") isn't worth a line
    shortBig: generic ? (title || punch) : title, ctx, badge, wx: weatherBadge(x), tie: clueTie(s, rid),
  };
}
function revealCardHtml(m) {
  const r = m.r;
  const size = m.bigLen > 70 ? 42 : m.bigLen > 44 ? 52 : m.bigLen > 26 ? 64 : 84;
  return `<div class="rvc-wrap"><div class="rvc" style="--c1:${esc(r?.colour?.primary || '#2a62e0')}">
    <div class="rvc-front"><div class="rp">${r ? portrait(r, 300) : ''}</div><div class="nm outlined white">${esc(r?.nickname || '')}</div><div class="pl">${ordinalHtml(m.place)}</div><div class="q outlined">?</div></div>
    <div class="rvc-back">
      <div class="rvc-top"><span class="rp">${r ? portrait(r, 84) : ''}</span><span class="nm">${esc(r?.nickname || '')}</span><span class="pl">${ordinalHtml(m.place)}</span></div>
      <div class="rvc-body">
        <div class="kick">${m.generic ? 'THAT MORNING' : 'HE CALLED IT ON STRAVA'}</div>
        <div class="big ${m.generic ? 'punchy' : 'strava'}" style="font-size:${size}px">${esc(m.big)}</div>
        ${m.sub ? `<div class="sub2">${esc(m.sub)}</div>` : ''}
        ${m.ctx ? `<div class="ctx">${esc(m.ctx)}</div>` : ''}
        <div class="badges"><span class="bd date">📅 ${esc(m.date)}</span><span class="bd time num">⏱ ${esc(m.time)}</span>${m.badge ? `<span class="bd rank ${m.badge.cls}">${esc(m.badge.text)}</span>` : ''}${m.wx ? `<span class="bd wx"><i>${m.wx.icon}</i>${esc(m.wx.text)}</span>` : ''}</div>
        ${m.tie ? `<div class="tie ${esc(m.tie.verdict)}"><span class="who">${esc(m.tie.who)}</span> said <b>“${esc(m.tie.hl)}”</b>. ${esc(m.tie.tail)}</div>` : ''}
      </div>
    </div>
  </div></div>`;
}
// the losers' cards along the bottom: small, but everything on them reads from the sofa
function miniCardHtml(m) {
  const r = m.r, size = m.bigLen > 60 ? 25 : m.bigLen > 34 ? 29 : 36;
  const tie = m.tie && m.tie.verdict !== 'neutral' ? `<div class="mt ${esc(m.tie.verdict)}">${m.tie.verdict === 'useful' ? '✓ The clue was right' : '🐟 The clue fooled everyone'}</div>` : '';
  return `<div class="rvs" style="--c1:${esc(r?.colour?.primary || '#2a62e0')}"><div class="rvs-in"><div class="rvs-f"><span class="rp">${r ? portrait(r, 200) : ''}</span>${ordinalHtml(m.place)}<span class="q outlined">?</span></div>
    <div class="rvs-b"><div class="tp"><span class="rp">${r ? portrait(r, 60) : ''}</span><span class="nm">${esc(r?.shortName || r?.nickname || '')}</span>${ordinalHtml(m.place)}</div>
      <div class="t" style="font-size:${size}px">${esc(m.big)}</div><div class="dt">${esc(m.date.replace(/^\w+day /, ''))} <b class="num">${esc(m.time)}</b></div>${m.badge ? `<div class="bg ${m.badge.cls}">${esc(m.badge.text)}</div>` : tie}</div></div></div>`;
}
// one gag's "what really happened" (the ones with a real training fact behind them first)
function truthFor(s) {
  const list = (s.racePlan?.hijinks || []).filter((h) => h.truth);
  const h = list.find((x) => /His week: /.test(x.truth)) || list.find((x) => x.consequence) || list[0];
  return h ? h.truth : '';
}
// what the commentators say as each card flips (deterministic, so it can be rendered ahead of time)
function revealLine(m, i, n) {
  const nick = m.r?.nickname || 'this one';
  if (i === n - 1 && n > 1) return { speaker: 'pam', text: `In last place, ${nick}: ${m.date}. ${m.generic ? '' : `${m.big.replace(/[“”]/g, '')}.`}`.trim() };
  if (i === 0) return { speaker: 'jeff', text: `And the winner, ${nick}: ${m.date}, in ${m.time}.` };
  return { speaker: i % 2 ? 'pam' : 'jeff', text: `${ORD_WORDS[m.place] || `Number ${m.place}`}: ${m.date}.` };
}
// Results: everything the commentators will say, registered for pre-rendering as soon as the results exist.
// Each stage is its own group, re-timed when the stage really starts.
function prefetchResults(s) {
  const res = s.results;
  if (!res?.finishOrder?.length || !voice.premiumOn) return;
  const rid = s.round.roundId;
  const lines = (arr, gap = 2500) => arr.filter((l) => l?.text).map((l, i) => ({ text: l.text, speaker: l.speaker || 'jeff', atMs: i * gap, priority: l.priority || 2 }));
  const now = Date.now();
  voice.prefetch(`res:order:${rid}`, lines((res.commentary || []).slice(0, 2).map((l) => ({ ...l, priority: 3 })), 2500).map((l) => ({ ...l, atMs: l.atMs + 4800 })), { startAt: now });
  const order = res.finishOrder.map((f) => f.runnerId);
  const n = order.length;
  const revealStart = now + 24000, per = 2500; // after the podium and pay day
  order.forEach((r, i) => {
    const m = revealModel(s, r);
    const k = n - 1 - i;
    voice.prefetch(`res:reveal${i}:${rid}`, lines([{ ...revealLine(m, i, n), priority: 3 }]).map((l) => ({ ...l, atMs: 300 })), { startAt: revealStart + k * per });
  });
  const tail = [];
  const w0 = revealModel(s, order[0]);
  if (!w0.generic && w0.reveal.punchline) tail.push({ speaker: 'pam', text: w0.reveal.punchline, priority: 3 });
  const tr = truthFor(s);
  if (tr) tail.push({ speaker: 'jeff', text: tr, priority: 3 });
  voice.prefetch(`res:reveal-end:${rid}`, lines(tail, 4000), { startAt: revealStart + n * per });
  const pays = s.players.map((p) => ({ p, net: res.payouts?.[p.id]?.net ?? 0 }));
  const best = pays.reduce((a, b) => (!a || b.net > a.net ? b : a), null), worst = pays.reduce((a, b) => (!a || b.net < a.net ? b : a), null);
  const payLines = [];
  if (best && best.net > 0) payLines.push({ speaker: 'jeff', text: winLine(best.p.name, best.net, rid), priority: 3 });
  if (worst && worst.net < 0) payLines.push({ speaker: 'pam', text: loseLine(worst.p.name, worst.net, rid), priority: 3 });
  voice.prefetch(`res:payouts:${rid}`, lines(payLines, 1500).map((l) => ({ ...l, atMs: l.atMs + 5000 })), { startAt: now + 10000 });
}

// payouts: each player's SCORE before -> after this round (scores can be negative, so a counter, not a share bar)
function scoreBarHtml(s) {
  const res = s.results;
  return `<div class="scorebar">${s.players.map((p) => {
    const pay = res?.payouts?.[p.id];
    const after = Number.isFinite(pay?.score) ? pay.score : scoreOf(p);
    const before = after - (pay?.net || 0);
    return `<div class="sbp" style="--pc:${esc(p.avatar.colour)}">${avatarHtml(p.avatar, 56)}<span class="sbl">SCORE</span><b class="num" data-from="${before}" data-to="${after}">${signedMoney(before)}</b></div>`;
  }).join('')}</div>`;
}
function scoreBarAnimate(root) {
  for (const b of $$('.scorebar b', root)) {
    const from = Number(b.dataset.from), to = Number(b.dataset.to);
    if (from === to) continue;
    countUp(b, from, to, T(1600), (v) => signedMoney(v));
    b.closest('.sbp')?.classList.add(to > from ? 'up' : 'down');
  }
}
const pickBy = (list, seed) => { let h = 7; for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return list[h % list.length]; };
function winLine(name, net, seed = Math.random()) {
  const l = [`${name} cleans up! Up ${moneySay(net)}. Insufferable for the rest of the evening.`, `Kerching! ${name} is ${moneySay(net)} richer and won't let anyone forget it.`, `${name} read that race like a book.`];
  return pickBy(l, `${seed}|${name}|w`);
}
function loseLine(name, net, seed = Math.random()) {
  const l = [`Oh dear. ${name} is down ${moneySay(-net)}. The bank of Mark is not sympathetic.`, `${name} backed the wrong Mark. It happens to the best of us. Mostly to ${name}.`, `That's ${moneySay(-net)} gone, ${name}. Thoughts and prayers.`];
  return pickBy(l, `${seed}|${name}|l`);
}

// =====================================================================================================
// SCOREBOARD
// =====================================================================================================
function standingsHtml(s, { compact = false } = {}) {
  const rank = rankOf(s.players);
  const last = s.history.at(-1);
  return byScore(s.players).map((p) => {
    const r = rank.get(p.id);
    const d = last?.nets?.[p.id] ?? 0;
    return `<div class="srow panel slant ${r === 1 && !compact ? 'lead' : ''}" style="${r === 1 && !compact ? '' : `background:${esc(p.avatar.colour)}`}"><div class="unslant" style="display:flex;align-items:center;gap:26px;width:100%">
      ${ordinalHtml(r)}${avatarHtml(p.avatar, compact ? 70 : 96)}<div class="nm">${esc(p.name)}</div>
      ${compact || (s.history?.length || 0) < 2 ? '' : `<span class="dl ${d > 0 ? 'up' : d < 0 ? 'down' : 'flat'}"><small>this round</small> ${signedMoney(d)}</span>`}
      <div class="bk num">${signedMoney(scoreOf(p))}</div>
      ${!compact && p.ready ? '<span class="tag" style="background:var(--grass);color:#fff">✓ READY</span>' : ''}
    </div></div>`;
  }).join('');
}
function chartSvg(s) { // cumulative score per round, from 0
  const hist = s.history;
  const series = s.players.map((p) => ({ p, pts: [0, ...hist.map((h) => h.scores?.[p.id] ?? 0)] }));
  const n = Math.max(2, (hist.length || 0) + 1);
  const all = series.flatMap((x) => x.pts);
  const maxV = Math.max(100, ...all) * 1.1, minV = Math.min(-100, ...all) * 1.1;
  const W = 540, H = 420, pad = 36;
  const xs = (i) => pad + (i * (W - pad * 2)) / (n - 1);
  const ys = (v) => H - pad - ((v - minV) / (maxV - minV)) * (H - pad * 2);
  const grid = [minV, maxV].map((v) => `<line x1="${pad}" x2="${W - pad}" y1="${ys(v)}" y2="${ys(v)}" stroke="#14183c22" stroke-width="2"/>`).join('');
  const base = `<line x1="${pad}" x2="${W - pad}" y1="${ys(0)}" y2="${ys(0)}" stroke="#14183c66" stroke-width="3" stroke-dasharray="8 8"/><text x="${W - pad}" y="${ys(0) - 8}" text-anchor="end" font-family="Lilita One" font-size="18" fill="#14183c99">0</text>`;
  const lines = series.map(({ p, pts }) => `<polyline fill="none" stroke="#14183c" stroke-width="12" stroke-linejoin="round" stroke-linecap="round" points="${pts.map((v, i) => `${xs(i)},${ys(v)}`).join(' ')}"/><polyline fill="none" stroke="${esc(p.avatar.colour)}" stroke-width="6" stroke-linejoin="round" stroke-linecap="round" points="${pts.map((v, i) => `${xs(i)},${ys(v)}`).join(' ')}"/>${pts.map((v, i) => `<circle cx="${xs(i)}" cy="${ys(v)}" r="8" fill="${esc(p.avatar.colour)}" stroke="#14183c" stroke-width="4"/>`).join('')}`).join('');
  const labels = Array.from({ length: n }, (_, i) => `<text x="${xs(i)}" y="${H - 6}" text-anchor="middle" font-family="Lilita One" font-size="20" fill="#14183c">${i === 0 ? 'Start' : `R${i}`}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="440">${grid}${base}${lines}${labels}</svg>`;
}
function recapHtml(s, narrow) {
  const res = s.results;
  if (!res?.finishOrder?.length) return '';
  const w = runnerById(s.round, res.finishOrder[0].runnerId);
  const rows = s.players.map((p) => {
    const pay = res.payouts?.[p.id];
    const best = (pay?.bets || []).filter((b) => b.won).sort((a, b) => b.returned - a.returned)[0];
    return `<div class="rcp">${avatarHtml(p.avatar, 54)}<span class="rn">${esc(p.name)}</span><span class="rx">${best ? `✅ ${esc(betLabel(s.round, best))} <b class="bw">${signedMoney(betOutcome(best).net)}</b>` : (pay?.bets || []).length ? '❌ nothing came in' : '🙈 no bets'}</span><span class="rnet ${pay?.net > 0 ? 'up' : pay?.net < 0 ? 'down' : ''}"><small>net</small> ${signedMoney(pay?.net || 0)}</span></div>`;
  }).join('');
  const aw = (res.awards || []).slice(0, 2).map((a) => { const p = s.players.find((x) => x.id === a.playerId); return `<span class="raw">🏆 ${esc(a.title)}${p ? ` · ${esc(p.name)}` : ''}</span>`; }).join('');
  return `<div class="recap panel white ${narrow ? 'narrow' : ''}"><div class="rch"><span class="rp">${w ? portrait(w, 64) : ''}</span><span>Last race: <b>${esc(w?.nickname || '')}</b> won${res.archetype?.label ? ` · ${esc(res.archetype.label)}` : ''}</span>${aw}</div>${rows}</div>`;
}
// Two players: the standings are a tug-of-war. The knot starts where last round left it, then gets hauled.
const tugX = (d) => 50 - Math.max(-1, Math.min(1, d / 1500)) * 24; // % of the rope; d = left player's lead
function duelScreen(st) {
  const [a, b] = st.players;
  const last = st.history.at(-1), prev = st.history.at(-2);
  const now = [scoreOf(a), scoreOf(b)], was = [a, b].map((p) => prev?.scores?.[p.id] ?? 0), d = now[0] - now[1];
  const lead = d > 0 ? a : d < 0 ? b : null;
  const isLast = st.roundNumber >= st.roundsPerGame;
  const flipped = last && prev && Math.sign(was[0] - was[1]) * Math.sign(d) < 0;
  const side = (p, i) => `<div class="tg-p ${i ? 'r' : 'l'} ${lead === p ? 'lead' : ''}" data-pid="${esc(p.id)}" style="--c:${esc(p.avatar.colour)}">
    <div class="tg-av">${lead === p ? '<span class="tg-cr">👑</span>' : ''}${avatarHtml(p.avatar, 210)}</div><div class="nm outlined white">${esc(p.name)}</div>
    <div class="sc num outlined" data-to="${now[i]}">${signedMoney(was[i])}</div><div class="dl ${(last?.nets?.[p.id] ?? 0) >= 0 ? 'up' : 'down'}">${signedMoney(last?.nets?.[p.id] ?? 0)} this round</div><div class="rdy">✓ READY</div></div>`;
  const pips = Array.from({ length: st.roundsPerGame }, (_, i) => {
    const h = st.history[i], fin = i === st.roundsPerGame - 1;
    if (!h) return `<div class="pip todo ${i === st.history.length ? 'next' : ''}"><i>${fin ? '×2' : i + 1}</i></div>`;
    const na = h.nets?.[a.id] ?? 0, nb = h.nets?.[b.id] ?? 0, w = na === nb ? null : na > nb ? a : b;
    return `<div class="pip" style="${w ? `--c:${esc(w.avatar.colour)}` : ''}"><i>${w ? esc(w.avatar.emoji) : '='}</i></div>`;
  }).join('');
  const aw = (st.results?.awards || []).filter((x) => x.text).slice(0, 2).map((x) => { const p = st.players.find((q) => q.id === x.playerId); return `<div class="tg-aw panel white" style="--c:${esc(p?.avatar.colour || '#ffd23f')}"><b>🏆 ${esc(x.title)}</b><span>${esc(x.text)}</span></div>`; }).join('');
  const root = el(`<div class="score duel"><div class="res-head"><div class="h outlined">${flipped ? 'ALL CHANGE!' : 'STANDINGS'}</div></div>
    <div class="tug">${side(a, 0)}<div class="rope" style="--x:${tugX(was[0] - was[1])}%"><div class="mid"></div><div class="rp"></div><div class="kn"></div></div>${side(b, 1)}
      <div class="tg-gap">${lead ? `<small>${esc(lead.name)} leads by</small>${money(Math.abs(d))}` : '<small>it is</small>DEAD LEVEL'}</div></div>
    <div class="pips">${pips}</div><div class="tg-aws">${aw}</div>
    <div class="upnext panel yellow"><span class="un"></span><span class="cd"></span></div></div>`);
  screenEl.appendChild(root);
  $('.un', root).textContent = isLast ? '🏁 That was the final round! Champion next…' : st.roundNumber === st.roundsPerGame - 1 ? 'Next: THE FINAL ROUND. Everything pays double.' : `Next: round ${st.roundNumber + 1} of ${st.roundsPerGame}.`;
  let raf = 0;
  const go = setTimeout(() => {
    $('.rope', root).style.setProperty('--x', `${tugX(d)}%`); root.classList.add('pulled');
    audio.play('stamp'); if (flipped) audio.play('fanfare', { gain: 0.6 });
    const t0 = performance.now(), D = T(1100), els = $$('.sc', root);
    const step = (t) => { const k = Math.min(1, (t - t0) / D), e = 1 - (1 - k) ** 3; els.forEach((x, i) => { x.textContent = signedMoney(Math.round(was[i] + (now[i] - was[i]) * e)); }); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
  }, T(900));
  const update = (s) => { for (const p of s.players) root.querySelector(`.tg-p[data-pid="${p.id}"]`)?.classList.toggle('ready', !!p.ready); };
  update(st);
  return { root, update, destroy: () => { clearTimeout(go); cancelAnimationFrame(raf); } };
}
function countdown(root) {
  const cd = root.querySelector('.cd');
  if (!cd || !S) return;
  if (S.deadline && S.phase === 'SCOREBOARD') cd.textContent = ` Starting in ${Math.max(0, Math.ceil((S.deadline - net.serverNow()) / 1000))}…`;
  else cd.textContent = S.players.length ? ' Tap READY on your phones' : '';
}
function scoreScreen(st) {
  const duel = st.players.length === 2 ? duelScreen(st) : null;
  if (duel) {
    const [x, y] = byScore(st.players), gap = scoreOf(x) - scoreOf(y);
    say(gap === 0 ? 'It\'s dead level. Nobody touch anything.' : `${x.name} leads by ${moneySay(gap)}.`, 'jeff', 2);
    const iv2 = setInterval(() => countdown(duel.root), 300);
    return { update: duel.update, destroy: () => { clearInterval(iv2); duel.destroy(); } };
  }
  const root = el('<div class="score"></div>');
  screenEl.appendChild(root);
  let iv = null;
  function render(s) {
    const last = s.roundNumber >= s.roundsPerGame;
    const upnext = last ? '🏁 That was the final round! Champion next…' : s.roundNumber === s.roundsPerGame - 1 ? `Up next: THE FINAL ROUND 😬` : `Up next: Round ${s.roundNumber + 1} of ${s.roundsPerGame}`;
    const showChart = s.history.length >= 2;
    root.innerHTML = `<div class="res-head"><div class="h outlined">STANDINGS</div><div class="sh">After round ${s.roundNumber} of ${s.roundsPerGame}</div></div>
      <div class="standings ${showChart ? '' : 'solo'}">${standingsHtml(s)}</div>
      ${showChart ? `<div class="chart panel white"><div class="ct">Score, round by round</div>${chartSvg(s)}</div>` : ''}
      ${recapHtml(s, showChart)}
      <div class="upnext panel yellow">${upnext}<span class="cd"></span></div>`;
  }
  render(st);
  const s0 = byScore(st.players);
  if (s0.length >= 2) {
    const gap = scoreOf(s0[0]) - scoreOf(s0[1]);
    say(gap === 0 ? "It's dead level at the top!" : `${s0[0].name} leads by ${moneySay(gap)}.`, 'jeff', 2);
  } else if (s0[0]) say(`${s0[0].name} is on ${scoreOf(s0[0]) < 0 ? 'minus ' : ''}${moneySay(scoreOf(s0[0]))}.`, 'jeff', 2);
  iv = setInterval(() => countdown(root), 300);
  return { update: render, destroy: () => clearInterval(iv) };
}

// =====================================================================================================
// FINALE
// =====================================================================================================
function finaleScreen(st) {
  const sorted = byScore(st.players);
  const champ = sorted[0];
  const tie = sorted.length > 1 && scoreOf(sorted[1]) === scoreOf(champ);
  const awards = (st.history || []).flatMap((h) => (h.awards || []).filter((a) => a.text).map((a) => ({ title: a.title, text: a.text, round: h.round, playerId: a.playerId }))).slice(0, 3);
  const reel = [...(st.superlatives || []), ...awards].filter((x) => x && String(x.title || '').trim() && String(x.text || '').trim()).slice(0, 6);
  const root = el(`<div class="finale"><div class="rays"></div><div class="fconf"></div>
    <div class="champ">${champ ? `<div class="h outlined">${tie ? "IT'S A DRAW!" : 'CHAMPION!'}</div>
      <div class="who"><div class="crown">👑</div>${avatarHtml(champ.avatar, 200)}<div class="nm outlined white">${esc(tie ? sorted.filter((p) => scoreOf(p) === scoreOf(champ)).map((p) => p.name).join(' & ') : champ.name)}</div><div class="bk num">${signedMoney(scoreOf(champ))}</div></div>` : '<div class="h outlined">GAME OVER</div>'}
      <div class="others">${sorted.slice(1).map((p, i) => `<div class="srow panel slant" style="background:${esc(p.avatar.colour)}"><div class="unslant" style="display:flex;align-items:center;gap:20px">${ordinalHtml(i + 2)}${avatarHtml(p.avatar, 64)}<div class="nm">${esc(p.name)}</div><div class="bk num">${signedMoney(scoreOf(p))}</div></div></div>`).join('')}</div>
    </div>
    <div class="reel">${reel.length ? '<div class="reel-h outlined white thin">THE NIGHT IN AWARDS</div><div class="reel-card"></div><div class="reel-dots"></div>' : ''}</div>
  </div>`);
  screenEl.appendChild(root);
  const conf = $('.fconf', root);
  audio.play('drumroll', { dur: 1.6 });
  setTimeout(() => { audio.play('fanfare'); audio.play('crowd', { dur: 5, peak: 0.45 }); confetti(conf, { count: 200, duration: 4500, contained: true, zIndex: 0 }); }, T(1700));
  const again = setInterval(() => confetti(conf, { count: 50, duration: 3500, contained: true, zIndex: 0 }), T(7000));
  if (champ) say(tie ? 'We have a dead heat! Nobody wins, which is very British.' : `Ladies and gentlemen, your MARKRUN champion: ${champ.name}, finishing on ${scoreOf(champ) < 0 ? 'minus ' : ''}${moneySay(scoreOf(champ))}!`, 'jeff', 3);
  // one award at a time; after the last one the reel ENDS on a closing card (it never cycles onto an empty card)
  let k = 0, reelIv = null;
  const card = $('.reel-card', root);
  const loser = sorted.length > 1 ? sorted.at(-1) : null;
  function showReel() {
    if (!card) return;
    if (k >= reel.length) {
      clearInterval(reelIv); reelIv = null;
      card.innerHTML = `<div class="rc2 panel yellow end anim-pop"><div class="tro">🏁</div><div class="t outlined white thin">THAT'S THE NIGHT!</div><div class="x">${loser ? `${esc(loser.name)}, are you going to take that lying down?` : 'Same again?'}</div><div class="x small">Press SPACE, or tap READY on your phones, for a rematch.</div></div>`;
      $$('.reel-dots i', root).forEach((d) => d.classList.add('on'));
      const l = moment('rematchLine', st.players.map((p) => ({ name: p.name, bankroll: scoreOf(p), score: scoreOf(p) })));
      say(l?.text || 'Press space, or tap ready on your phones, to go again.', l?.speaker || 'pam', 2);
      return;
    }
    const x = reel[k];
    const p = st.players.find((q) => q.id === x.playerId);
    card.innerHTML = `<div class="rc2 panel ${p ? '' : 'yellow'} anim-pop" style="${p ? `background:${esc(p.avatar.colour)}` : ''}"><div class="tro">🏆</div>${p ? avatarHtml(p.avatar, 84) : ''}<div class="t outlined ${p ? 'white' : ''} thin">${esc(x.title)}</div>${p ? `<div class="who2">${esc(p.name)}</div>` : ''}<div class="x">${esc(x.text)}</div></div>`;
    $('.reel-dots', root).innerHTML = reel.map((_, i) => `<i class="${i === k ? 'on' : ''}"></i>`).join('');
    audio.play('reveal');
    say(`${x.title}! ${x.text}`, k % 2 ? 'pam' : 'jeff', 2);
    k++;
  }
  const startReel = setTimeout(() => { showReel(); reelIv = setInterval(showReel, T(6500)); }, T(6500));
  if (!reel.length) setTimeout(() => { const l = moment('rematchLine', st.players.map((p) => ({ name: p.name, bankroll: scoreOf(p), score: scoreOf(p) }))); say(l?.text || 'Press space, or tap ready on your phones, to go again.', l?.speaker || 'pam', 2); }, T(6500));
  return { destroy: () => { clearInterval(again); clearInterval(reelIv); clearTimeout(startReel); } };
}
