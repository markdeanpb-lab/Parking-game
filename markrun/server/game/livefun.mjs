// The live show layered on a real race once the bets are in: hijinks (server/game/hijinks.mjs), the phones' "UH OH!"
// calls about them, and the pranks players play on each other's runners. Nothing here changes a time or a place.
import { planHijinks, applyHijinks, planMicroGags } from './hijinks.mjs';
import { rankAt, broadcastToRace } from './raceplan.mjs';

export const CALL_PP = 25;    // a correct UH OH call (doubled in the final round)
export const ROAR_PP = 50;    // the loudest player down the final straight (doubled in the final round)
export const PRANKS = [
  { id: 'cone', emoji: '🚧', label: 'Traffic cone hat', worn: 'a traffic cone' },
  { id: 'clown', emoji: '🤡', label: 'Clown shoes', worn: 'clown shoes' },
  { id: 'ring', emoji: '🦆', label: 'Rubber ring', worn: 'a rubber ring' },
  { id: 'tutu', emoji: '🩰', label: 'Pink tutu', worn: 'a pink tutu' },
  { id: 'balloons', emoji: '🎈', label: 'Birthday balloons', worn: 'birthday balloons' },
  { id: 'flippers', emoji: '🤿', label: 'Flippers & snorkel', worn: 'flippers and a snorkel' },
  { id: 'chicken', emoji: '🐔', label: 'Rubber chicken hat', worn: 'a rubber chicken' },
  { id: 'wings', emoji: '🧚', label: 'Fairy wings', worn: 'fairy wings' },
];
const PRANK_IDS = new Set(PRANKS.map((p) => p.id));
export const isPrank = (id) => PRANK_IDS.has(id);
const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

// four pranks dealt to a player this round (different players and rounds get different hands)
export function prankHand(roundId, playerId, n = 4) {
  return [...PRANKS].map((p) => ({ p, k: hash(`${roundId}|${playerId}|${p.id}`) })).sort((a, b) => a.k - b.k).slice(0, n).map((x) => x.p);
}
export const rivalOf = (players, pid) => { const i = players.findIndex((p) => p.id === pid); return players.length > 1 && i >= 0 ? players[(i + 1) % players.length] : null; };
// the runner a player cares about most: biggest win bet, else the head-to-head pick
export function mainPick(bets = []) {
  const best = (t) => bets.filter((b) => b.type === t).sort((a, b) => b.stake - a.stake)[0];
  return best('win')?.runnerId || best('h2h')?.pick || null;
}
// { [runnerId]: [{ kind, by, on }] }: every player dresses their rival's main pick (their own choice, else dealt at random)
export function dressRunners(roundId, players, betsByPlayer, chosen = {}) {
  const out = {};
  for (const p of players) {
    const rival = rivalOf(players, p.id);
    const rid = rival && mainPick(betsByPlayer[rival.id]);
    if (!rid) continue;
    const kind = isPrank(chosen[p.id]) ? chosen[p.id] : prankHand(roundId, p.id)[0].id;
    (out[rid] ||= []).push({ kind, by: p.name, on: rival.name });
  }
  return out;
}

export function planLiveFun(round, betsByPlayer, players, seed = 1, { max = 6, maxDurationS = 182, recent = [] } = {}) {
  const plan = round.racePlan;
  if (!plan?.runners?.length) return null;
  const backedBy = {};
  for (const p of players) for (const b of betsByPlayer[p.id] || []) {
    const rid = b.type === 'prop' ? null : b.runnerId || b.pick;
    if (rid && !(backedBy[rid] ||= []).includes(p.name)) backedBy[rid].push(p.name);
  }
  const facts = Object.fromEntries(Object.entries(round.hidden?.perfs || {}).map(([id, x]) => [id, x.facts || {}]));
  const runners = round.public.runners;
  const hijinks = planHijinks({ racePlan: plan, runners, facts, backedBy, rng: seed, max, noneShare: 0.38, recent })
    // a funfair detour has its own show: nothing may land on top of it
    .filter((h) => !plan.runners.some((r) => (r.diversions || []).some((d) => d.runnerId === h.who || r.id === h.who)));
  const np = applyHijinks(plan, hijinks, { maxDurationS, backedIds: Object.keys(backedBy) });
  np.microGags = planMicroGags({ racePlan: np, backedBy, rng: seed });
  // the phones' question for each hijink, with the outcome read off the final clock (never sent to a phone before it happens)
  for (const h of np.hijinks) {
    if (!h.lean) continue;
    const place = (b) => rankAt(np.runners, Math.max(1, broadcastToRace(np.timeMap, b))).indexOf(h.who) + 1;
    const from = place(h.telegraphAtBroadcastS), to = place(h.untilBroadcastS);
    const moved = h.lean === 'lose' ? to > from : to < from;
    if (h.lean === 'lose' ? from === np.runners.length : from === 1) continue; // no way to go: not a question
    if (moved !== !!h.consequence) continue; // a clock-rounding edge: no question rather than a wrong answer
    h.call = { from, to, outcome: moved ? 'yes' : 'no' };
  }
  // a hijink has the floor: ordinary lines that would land on it are dropped, and every runner has ONE name out loud
  const busy = (b) => np.hijinks.some((h) => b > h.telegraphAtBroadcastS - 1.5 && b < h.untilBroadcastS + 3);
  np.commentary = (np.commentary || []).filter((c) => !busy(c.broadcastS) || (c.priority || 2) >= 4 || /start|finish/.test(c.tag || ''));
  for (const c of np.commentary) for (const r of runners) if (r.nickname && r.shortName && r.nickname !== r.shortName) c.text = c.text.split(r.nickname).join(r.shortName);
  round.racePlan = np;
  return np;
}
