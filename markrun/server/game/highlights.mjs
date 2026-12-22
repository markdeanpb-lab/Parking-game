// The highlights edit. A 5k takes twenty-odd minutes and the show has about three, so something has to give. Winding the
// clock to 30x between the good bits made everyone cross the park at motorway speed; television doesn't do that, it CUTS.
//
//   highlightClock(plan, { gags, backedIds, maxDurationS }) -> a NEW plan whose timeMap plays chosen stretches of the
//   race at a believable running speed (LIVE race-seconds per broadcast second), real time (1x) round every gag, the
//   original finale clock for the run-in, and jumps the quiet stretches between them in CUT_B of a second (the TV hides
//   each jump under a camera cut). timeMap.cuts = [{ b, t0, t1 }].
// Every runner shares the one clock, so positions, order, gaps and finishing times are exactly the race's own.
import { timeAtDistance, raceToBroadcast, broadcastToRace, HILL_M, LAP_M } from './raceplan.mjs';

export const LIVE = 3.2;   // race seconds per broadcast second while we're watching: about 12 m/s, a proper sprint
export const CUT_B = 0.08; // broadcast seconds a skipped stretch takes
// a gag's fixed timing (broadcast seconds round the beat, the moment the pass really happens) and its real-time window
export const GAG_B = { tel: 7.6, at: 5.0, until: 3.4, slow0: 3.6, slow1: 2.6, ramp: 4 };
export const FINALE_B = { tel: 9.4, at: 6.8, until: 4.2, slow0: 5.4, slow1: 3.4, ramp: 4 };
export const gagTiming = (h) => (h.finale ? FINALE_B : GAG_B);
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const r2 = (x) => Math.round(x * 100) / 100, r5 = (x) => Math.round(x * 1e5) / 1e5;
// race seconds covered by `b` broadcast seconds counted outwards from the beat, through the 1x window, the ramp, then LIVE
function reach(b, slow, ramp) {
  if (b <= slow) return b;
  let t = slow, left = b - slow;
  while (left > 0) { const rate = 1 + (LIVE - 1) * sstep(0, ramp, t - slow); const d = Math.min(0.05, left); t += d * rate; left -= d; }
  return t;
}
// the race-time extent of a gag (telegraph start .. end), on the highlights clock
export function gagExtent(beat, finale = false) {
  const G = finale ? FINALE_B : GAG_B;
  return { tel: beat - reach(G.tel, G.slow0, G.ramp), at: beat - reach(G.at, G.slow0, G.ramp), until: beat + reach(G.until, G.slow1, G.ramp), slow0: beat - G.slow0, slow1: beat + G.slow1 };
}

export function highlightClock(plan, { gags = plan.hijinks || [], backedIds = [], maxDurationS = 180 } = {}) {
  const old = plan.timeMap, N = old.map.length - 1, PR = plan.runners;
  const lead = (m) => Math.min(...PR.map((r) => timeAtDistance(r.progress, m)));
  const tFin = lead(4500), inv0 = (i) => old.map[i + 1][1] - old.map[i][1];
  const W = gags.filter((h) => h.raceS?.beat != null).map((h) => ({ ...gagExtent(h.raceS.beat, h.finale), ramp: gagTiming(h).ramp }));
  const inv = (i) => { // broadcast seconds this race second takes, when we're watching it
    const t = i + 0.5;
    const live = 1 / LIVE, fin = Math.max(live, inv0(i)), k = sstep(tFin - 6, tFin + 6, t);
    const base = live + (fin - live) * k;
    let w = 0; for (const x of W) { const y = t < x.slow0 ? 1 - Math.min(1, (x.slow0 - t) / x.ramp) : t > x.slow1 ? 1 - Math.min(1, (t - x.slow1) / x.ramp) : 1; if (y > 0) w = Math.max(w, sstep(0, 1, y)); }
    return Math.max(base, 1 / (1 + (1 / base - 1) * (1 - w)));
  };
  const cost = (a, b) => { let c = 0; for (let i = Math.max(0, a); i < Math.min(N, b); i++) c += inv(i); return c; };
  // ---- what we must show ----
  // (halfway is always on air: the halfway market opens there and its prices must match what's on screen)
  const keep = [[0, 40], [lead(LAP_M) - 5, lead(LAP_M) + 4], [lead(HILL_M[1] - 15), N], ...W.map((x) => [x.tel - 8, x.until + 11.5])];
  const norm = (K) => { const o = []; for (const [a, b] of K.map(([a, b]) => [Math.max(0, Math.floor(a)), Math.min(N, Math.ceil(b))]).sort((x, y) => x[0] - y[0])) { if (o.length && a - o.at(-1)[1] < 14) o.at(-1)[1] = Math.max(o.at(-1)[1], b); else o.push([a, b]); } return o; };
  const total = (K) => norm(K).reduce((s, [a, b]) => s + cost(a, b), 0);
  // ---- what we'd like to show, best first, while there's time ----
  const E = plan.events || [], cand = [];
  const hero = (m) => { const t = PR.filter((r) => backedIds.includes(r.id)).map((r) => timeAtDistance(r.progress, m)); return t.length && Math.min(...t) - lead(m) < 25 ? Math.min(...t) : lead(m); };
  const h1 = hero(HILL_M[0]); cand.push({ s: 6, a: h1 - 5, b: h1 + 21 });                       // the Hill, first time up
  cand.push({ s: 3.4, a: lead(1000) - 9, b: lead(1000) + 9 }, { s: 3.0, a: lead(3150) - 9, b: lead(3150) + 9 }); // where is everyone?
  for (const e of E) {
    const by = e.type === 'lead_change' ? e.to : e.by, on = e.type === 'lead_change' ? e.from : e.on;
    if (e.type === 'lead_change') cand.push({ s: 4.6 + (backedIds.includes(by) || backedIds.includes(on) ? 0.8 : 0), a: e.raceS - 9, b: e.raceS + 9 });
    else if (e.type === 'overtake' && (backedIds.includes(by) || backedIds.includes(on))) cand.push({ s: 3.6, a: e.raceS - 9, b: e.raceS + 8 });
    else if (e.type === 'breakaway') cand.push({ s: 3.2, a: e.raceS - 2, b: e.raceS + 15 });
    else if (e.type === 'diversion') cand.push({ s: 9, a: e.raceS - 5, b: Math.min(e.raceS + 42, (e.endRaceS ?? e.raceS + 60) + 6) });
  }
  while (cand.length) {
    // a stretch nobody has seen for a while is worth more
    const K = norm(keep); const seen = (c) => K.some(([a, b]) => c.a < b && c.b > a);
    const far = (c) => Math.min(...K.map(([a, b]) => (c.a > b ? c.a - b : a > c.b ? a - c.b : 0)));
    cand.forEach((c) => { c.v = c.s + Math.min(1.5, far(c) / 90) - (seen(c) ? 1.2 : 0); });
    cand.sort((x, y) => y.v - x.v); const c = cand.shift();
    if (total([...keep, [c.a, c.b]]) <= maxDurationS) keep.push([c.a, c.b]);
  }
  const K = norm(keep);
  // ---- the clock ----
  const map = [[0, 0]], cuts = []; let b = 0, k = 0;
  for (let i = 0; i < N; i++) {
    while (k < K.length - 1 && i >= K[k][1]) k++;
    const on = i >= K[k][0] && i < K[k][1];
    if (!on) { const t0 = k ? K[k - 1][1] : 0, n = K[k][0] - t0; if (i === t0) cuts.push({ b: r5(b), t0, t1: K[k][0] }); b += CUT_B / n; } else b += inv(i);
    map.push([old.map[i + 1][0], r5(b)]);
  }
  const timeMap = { ...old, map, durationS: Math.round(b * 10) / 10, cuts, live: LIVE };
  const B = (t) => r2(raceToBroadcast(timeMap, t)), off = (t) => cuts.some((c) => t > c.t0 - 0.01 && t < c.t1 + 0.01);
  const events = E.map((e) => ({ ...e, broadcastS: B(e.raceS), ...(off(e.raceS) ? { offAir: true } : {}), ...(e.endRaceS != null ? { endBroadcastS: B(e.endRaceS) } : {}) }));
  // commentary: a line about something we never saw is no use, except who leads now; nobody talks over anybody
  const took = (c) => 0.7 + String(c.text || '').length / 15;
  const said = []; let free = -1;
  for (const c of [...(plan.commentary || [])].sort((x, y) => x.broadcastS - y.broadcastS)) {
    const t = c.eventRef?.raceS ?? broadcastToRace(old, c.broadcastS);
    if (off(t) && c.eventRef?.type !== 'lead_change') continue;
    let at = off(t) ? cuts.find((x) => t < x.t1 + 0.01).b + 1.2 : B(t);
    if (at < free) { if (free - at > 3 && !/finish/.test(c.eventRef?.type || '')) continue; at = c.eventRef?.type === 'finish' ? at : free; }
    said.push({ ...c, broadcastS: r2(at) }); free = at + took(c);
  }
  return { ...plan, timeMap, events, ...(plan.commentary ? { commentary: said } : {}) };
}
