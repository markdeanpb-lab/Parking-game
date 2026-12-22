// Clue generation. Every clue states a TRUE value taken from the `facts` table, framed mischievously.
// Clues never mention dates, months, years, official times, this run's result, PB status, event numbers or
// Strava titles/descriptions (race names are reduced to "a half marathon" etc.). Funfair diversions are never hinted.
// Each clue declares which odds-model features it reveals (`features`), so the house can only price what players see.
import { km, words, raceType, isRaceName, aOrAn } from './text.mjs';
import { contribution, superlative, supKey } from './model.mjs';
import { headlineFor, wc, MAX_KICK, joinClue } from './headlines.mjs';
import { kicksFor } from './kickers.mjs';

const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const sum = (a) => (a || []).reduce((s, x) => s + x, 0);

// ---------- generators: (ctx) -> [candidate] ----------
// Each decides whether a fact is worth a clue, how interesting it is and what it says about the runner. The words come
// from headlines.mjs (the true fact) and kickers.mjs (the joke).
// candidate: { cat, family, features, said, interest, factKeys, hint?, group?, on? (days before: which outing it is about) }

const G = {};
const daysBefore = (d) => (d === 1 ? 'the day before' : `${words(d)} days before`);

G.week_km = ({ f }) => {
  const k = f.km_7d; if (k == null) return [];
  const said = k === 0 ? 'hadn\'t run a step all week' : k < 12 ? `only ran ${km(k)} kilometres all week` : `ran ${km(k)} kilometres the week before`;
  const interest = k === 0 ? 0.9 : k < 12 ? 0.65 : k < 35 ? 0.35 : k < 55 ? 0.6 : 0.85;
  return [{ cat: 'week_km', family: 'fitness', features: ['vol7'], said, interest, group: k === 0 ? 'idle' : undefined, factKeys: ['km_7d'] }];
};

G.week_rel = ({ f }) => {
  const k = f.km_7d, b = f.baseline_weekly_km; if (!k || !b) return [];
  const r = k / b, pct = Math.round(Math.abs(r - 1) * 100 / 5) * 5;
  const [said, interest] = r >= 1.95 ? [`ran ${`${Math.round(r * 10) / 10}`.replace(/\.0$/, '')} times his usual mileage that week`, 0.9]
    : r >= 1.2 ? [`ran about ${pct} percent more than usual that week`, 0.55]
      : r >= 0.8 ? ['had a perfectly normal training week', 0.25]
        : r >= 0.35 ? [`ran about ${pct} percent less than usual that week`, 0.55]
          : ['barely ran at all compared with his usual week', 0.8];
  return [{ cat: 'week_rel', family: 'fitness', features: ['rel'], said, interest, hint: r >= 1.95 || r < 0.35 ? 3 : 0, group: r < 0.35 ? 'idle' : undefined, factKeys: ['km_7d', 'baseline_weekly_km', 'rel_week'] }];
};

G.month_km = ({ f }) => {
  const k = f.km_28d; if (k == null) return [];
  return [{ cat: 'month_km', family: 'fitness', features: ['vol28'], said: `ran ${km(k)} kilometres in the previous month`, interest: k < 25 ? 0.7 : k < 90 ? 0.4 : k < 160 ? 0.55 : 0.85, factKeys: ['km_28d'] }];
};

G.consistency = ({ f }) => {
  const w = f.runs_per_week_4w; if (!Array.isArray(w) || w.length < 4) return [];
  const tot = sum(w);
  return [{ cat: 'consistency', family: 'fitness', features: ['rpw'], said: `had ${tot} runs in the previous month`, interest: tot <= 4 ? 0.7 : 0.45, group: w[0] === 0 ? 'idle' : undefined, factKeys: ['runs_per_week_4w'] }];
};

G.long_run = ({ f }) => {
  const L = f.longest_run_14d; if (!L || !L.km) return [];
  return [{ cat: 'long_run', family: 'fitness', features: ['long14'], on: L.days_before, said: `did a ${km(L.km)} kilometre long run ${daysBefore(L.days_before)}`,
    interest: L.km >= 18 ? (L.days_before <= 3 ? 0.85 : 0.6) : L.km >= 9 ? 0.35 : 0.65, factKeys: ['longest_run_14d'] }];
};

G.hard_session = ({ f }) => {
  const H = f.hardest_7d; if (!H || H.effort == null) return [];
  const d = daysBefore(H.days_before);
  const [said, interest] = H.effort >= 250 ? [`put in a monster session ${d}`, 0.8] : H.effort >= 110 ? [`put in a solid session ${d}`, H.days_before <= 2 ? 0.6 : 0.4] : ['had a very easy week', 0.55];
  return [{ cat: 'hard_session', family: 'fitness', features: ['hard'], on: H.days_before, said, interest, factKeys: ['hardest_7d'] }];
};

G.form = ({ f, field, p }) => {
  const out = [], form = f.recent_finsbury_form;
  if (!form?.length) return out;
  const add = (said, interest) => out.push({ cat: 'form', family: 'fitness', features: ['form'], said, interest, factKeys: ['recent_finsbury_form'] });
  const others = field.filter((q) => q !== p && q.facts.recent_finsbury_form?.length).map((q) => med(q.facts.recent_finsbury_form));
  if (others.length >= 3) {
    const rank = 1 + others.filter((o) => o < med(form)).length;
    if (rank === 1) add('came in with the best recent form', 0.6);
    else if (rank === others.length + 1) add('came in with the worst recent form', 0.6);
    else add('came in with middling form', 0.3);
  }
  if (form.length >= 4) {
    const last = form[form.length - 1], prev = form.slice(0, -1);
    const spread = Math.max(...form) - Math.min(...form);
    if (last < Math.min(...prev)) add('was on a hot streak at Finsbury', 0.7);
    else if (last > Math.max(...prev)) add('had slowed down last time out at Finsbury', 0.7);
    else if (spread >= 60) add('had been all over the place lately', 0.5);
  }
  return out;
};

G.rest = ({ f }) => {
  const r = f.rest_days_7d, d = f.days_since_last_run, n = f.runs_7d;
  const C = (said, interest, factKeys, more = {}) => [{ cat: 'rest', family: 'day', features: ['rest'], said, interest, factKeys, ...more }];
  if (d != null && d >= 9) return C(`hadn't run for ${d} days`, 0.85, ['days_since_last_run'], { hint: 8, group: 'idle' });
  if (r != null && r >= 6) return C(`took ${r} rest days that week`, 0.6, ['rest_days_7d'], { hint: 3 });
  if (r != null && r <= 2) return C(`only had ${r} rest days that week`, 0.6, ['rest_days_7d'], { hint: -2 });
  return n != null ? C(`ran ${n} times that week`, 0.25, ['runs_7d', 'rest_days_7d']) : [];
};

G.day_before = ({ f }) => {
  const list = f.day_before; if (!Array.isArray(list)) return [];
  const runs = list.filter((a) => a.sport === 'Run'), race = runs.find((a) => isRaceName(a.name)), runKm = sum(runs.map((a) => a.km));
  const other = list.find((a) => a.sport !== 'Run')?.sport;
  const C = (said, interest, hint = 0) => [{ cat: 'day_before', family: 'day', features: ['daybefore'], on: list.length ? 1 : null, said, interest, hint, factKeys: ['day_before'], group: 'daybefore' }];
  if (race) { const t = raceType(race.km, race.name); return C(`raced ${t === 'mile race' ? 'a mile' : aOrAn(t)} the day before`, 0.95, 15); }
  if (runKm >= 7) return C(`ran ${km(runKm)} kilometres the day before`, 0.8, 5);
  if (runKm > 0) return C('did a little shake-out run the day before', 0.5);
  if (other === 'Ride') return C('was on the bike the day before', 0.55);
  if (other === 'Swim') return C('went swimming the day before', 0.5);
  if (other === 'WeightTraining') return C('lifted weights the day before', 0.55);
  if (other) return C('did some cross-training the day before', 0.4);
  return C('rested completely the day before', 0.3);
};

G.warmup = ({ f }) => {
  const w = f.warmup_km?.km; if (w == null) return [];
  const C = (said, interest, hint) => [{ cat: 'warmup', family: 'day', features: ['warmup'], said, interest, hint, factKeys: ['warmup_km'] }];
  if (w >= 8) return C(`ran ${km(w)} kilometres before the start`, 0.95, w >= 12 ? 25 : 6);
  return w > 0 ? C('did a proper warm-up', 0.45) : C('didn\'t warm up at all', 0.3);
};

// weather is only worth a clue when it is extreme: a mild, breezy, damp morning is trivia
G.temp = ({ f }) => {
  const t = f.weather?.temp_c; if (t == null || (t < 20 && t > 2)) return [];
  return [{ cat: 'temp', family: 'fluff', features: ['temp'], said: `ran in ${Math.round(t)} degrees`, hint: t >= 20 ? 6 : 3, interest: 0.75, factKeys: ['weather'] }];
};

G.wind = ({ f }) => {
  const w = f.weather; if (!w || w.wind_kmh == null) return [];
  if (!((w.gust_kmh != null && w.gust_kmh >= 45) || Math.round(w.wind_kmh) >= 28)) return [];
  return [{ cat: 'wind', family: 'day', features: ['wind'], said: 'battled a proper gale', hint: 7, interest: 0.75, factKeys: ['weather'] }];
};

G.damp = ({ f }) => (f.weather?.prcp_mm >= 1 ? [{ cat: 'damp', family: 'fluff', features: [], said: 'got rained on', hint: 3, interest: 0.55, factKeys: ['weather'] }] : []);

G.race_soon = ({ f }) => {
  const R = f.race_upcoming; if (!R) return [];
  const d = R.days_after;
  return [{ cat: 'race_soon', family: 'day', features: ['raceNear'], said: `had ${aOrAn(raceType(R.km, R.name))} coming up`, hint: d <= 3 ? 4 : 0, interest: d <= 3 ? 0.9 : d <= 16 ? 0.6 : 0.4, factKeys: ['race_upcoming'] }];
};

G.race_recent = ({ f }) => {
  const R = f.race_recent; if (!R) return [];
  const d = R.days_before;
  return [{ cat: 'race_recent', family: 'day', features: ['raceNear'], on: d, said: `had raced ${aOrAn(raceType(R.km, R.name))} recently`, hint: d <= 8 ? 5 : 0, interest: d <= 8 ? 0.75 : 0.4, factKeys: ['race_recent'] }];
};

G.block = ({ f }) => {
  const B = f.training_block; if (!B?.weeks_to) return [];
  const t = /marathon/i.test(B.target) && !/half/i.test(B.target) ? 'marathon' : /half/i.test(B.target) ? 'half marathon' : 'big race';
  return [{ cat: 'block', family: 'fluff', features: [], said: `was in the middle of training for ${aOrAn(t)}`, interest: 0.6, factKeys: ['training_block'] }];
};

G.cross = ({ f, rng }) => {
  const X = f.cross_training_7d || {}, entries = Object.entries(X);
  const totMin = entries.reduce((a, [, v]) => a + v.minutes, 0);
  if (!entries.length || (totMin < 90 && !X.AlpineSki)) return []; // a bit of cross-training is trivia
  return [{ cat: 'cross', family: 'fluff', features: [], sport: rng.pick(entries)[0], said: 'had been cross-training', interest: 0.45, factKeys: ['cross_training_7d'] }];
};

// ---------- DECISIVE clues: true field-relative superlatives about THIS field (one or two per round) ----------
// Training volume, run frequency and recent form are the strongest pre-race signals in the archive, so saying "most of
// anyone here" out loud is a genuinely strong, true steer. Issued only with a clear margin over the next runner
// (model.mjs SUPERLATIVES), and priced by the house at its measured, out-of-fold average effect (features: sup:*).
const DECISIVE = {
  field_km: {
    head: { top: (f) => `Busiest month in this field: ${km(f.km_28d)} km`, bottom: (f) => `Quietest month in this field: ${km(f.km_28d)} km` },
    kick: { top: ['Nobody here has done more homework.', 'The engine room of this lot.', 'More miles than anyone else here.', 'The legs have been to work.'],
      bottom: ['Every rival has done more.', 'Lightest training of the five.', 'The trainers have been resting.', 'Fresh legs. Very fresh. Suspiciously fresh.'] },
    said: { top: 'had done the most training here', bottom: 'had done the least training here' }, keys: ['km_28d'] },
  field_runs: {
    head: { top: (f) => `Most runs here: ${sum(f.runs_per_week_4w)} in four weeks`, bottom: (f) => `Fewest runs here: ${sum(f.runs_per_week_4w)} in four weeks` },
    kick: { top: ['Out the door more than anyone.', 'His front door never got a rest.', 'Nobody here has turned up more.'],
      bottom: ['Everyone else got out more.', 'The hallway trainers gathered dust.', 'A part-timer among keen beans.'] },
    said: { top: 'had run the most often here', bottom: 'had run the least often here' }, keys: ['runs_per_week_4w'] },
  field_form: {
    head: { top: () => 'Clearly the best recent form here', bottom: () => 'Clearly the worst recent form here' },
    kick: { top: ['The one they all have to catch.', 'The rest have some catching up to do.', 'Everyone else has been slower lately.'],
      bottom: ['Everyone else has been quicker lately.', 'The form book is not his friend.', 'Lately he has been the slowcoach.'] },
    said: { top: 'came in with the best form here', bottom: 'came in with the worst form here' }, keys: ['recent_finsbury_form'] },
  field_long: {
    head: { bottom: (f) => (f.longest_run_14d?.km ? `Shortest long run here: ${km(f.longest_run_14d.km)} km` : 'Not one run in the last fortnight') },
    kick: { bottom: ['Every rival has gone further lately.', 'No endurance in the bank, then.', 'The others have all gone long.'] },
    said: { bottom: 'had the shortest long run here' }, keys: ['longest_run_14d'] },
};
for (const [kind, D] of Object.entries(DECISIVE)) {
  G[kind] = ({ p, field, rng }) => {
    const side = superlative(kind, p.facts, field.map((q) => q.facts));
    if (!side || !D.head[side]) return [];
    const head = D.head[side](p.facts);
    return [{ cat: kind, family: 'fitness', features: [supKey(kind, side)], head, decisive: true, side, text: `${head}. ${D.kick[side][0]}`, kicks: D.kick[side],
      said: D.said[side], interest: 1, factKeys: D.keys }];
  };
}

export const CATEGORIES = Object.keys(G);
export const CATEGORY_LABEL = {
  week_km: 'Training', week_rel: 'Training', month_km: 'Training', consistency: 'Habits', long_run: 'Long run', hard_session: 'Hard yards',
  form: 'Form', rest: 'Rest', day_before: 'Day before', warmup: 'Warm-up', temp: 'Weather', wind: 'Weather', damp: 'Weather',
  race_soon: 'Race diary', race_recent: 'Race diary', block: 'Race diary', cross: 'Cross-training',
  field_km: 'Key clue', field_runs: 'Key clue', field_form: 'Key clue', field_long: 'Key clue',
};

export const skeleton = (t) => t.replace(/-?\d+(\.\d+)?/g, '#').replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b/gi, '#');

// One candidate per category: a true headline built from the facts, plus every hand-written joke that fits it.
export function candidatesFor(p, field, rng, mem) {
  const ctx = { p, f: p.facts, field, rng };
  const byCat = {};
  for (const [cat, gen] of Object.entries(G)) {
    let primary = null, head = null;
    try { const list = gen(ctx) || []; if (list.length) { primary = rng.pick(list); head = headlineFor(primary, p.facts); } } catch { primary = null; }
    if (!primary || !head) continue;
    const vs = rng.shuffle(kicksFor(primary, p.facts, head)).map((kicker) => { const text = joinClue(head, kicker); return { text, kicker, skel: skeleton(text), style: 'fact' }; });
    Object.assign(primary, { headline: head, kicker: vs[0].kicker, text: vs[0].text, skel: vs[0].skel, variants: vs });
    byCat[cat] = primary;
  }
  return byCat;
}
// ---------- clue styles: a plain fact with a dry aside, or a confident tipster opinion from Jeff or Pam ----------
const GROUP = { week_km: 'training', week_rel: 'training', month_km: 'training', consistency: 'training', long_run: 'training', hard_session: 'training',
  form: 'form', warmup: 'prep', day_before: 'prep', rest: 'prep', temp: 'weather', wind: 'weather', damp: 'weather',
  race_soon: 'soon', race_recent: 'recent', block: 'soon', cross: 'cross', field_km: 'training', field_runs: 'training', field_form: 'form', field_long: 'training' };
// Every quote has to make sense under ANY fact of its group (the lean is Jeff's or Pam's opinion, not a fact).
const OPINIONS = {
  training: {
    pos: ['He\'ll fly round. Back him.', 'Engine like a diesel lorry.', 'I\'d bet the flask on him.', 'That\'ll do nicely. He\'s the one.', 'Fit as a flea. Get on.', 'I\'ve seen that look before. Winner.'],
    neg: ['He\'ll be walking the Hill.', 'Legs like wet cardboard.', 'I wouldn\'t back him to the café.', 'Not with my money.', 'He\'ll be blowing by the lake.', 'Lovely lad. No chance.'] },
  form: {
    pos: ['Never write him off. Back him.', 'He\'s got one in him today.', 'Something\'s brewing. I can smell it.', 'I like him. Don\'t ask why.'],
    neg: ['I\'m not falling for it.', 'It\'s a trap. Walk away.', 'He\'ll let you down. Gently.', 'Not today. Call it a hunch.'] },
  prep: {
    pos: ['Man knows what he\'s doing.', 'That\'s how my uncle did it.', 'It\'s unorthodox. I love it.', 'He\'s up to something. Back him.'],
    neg: ['That\'s not how you do it.', 'The Hill will find him out.', 'I\'ve seen better prepared picnics.', 'Amateur hour. No thanks.'] },
  weather: {
    pos: ['His sort of weather, that.', 'He was built for this.', 'Everyone else will moan. He won\'t.'],
    neg: ['He\'ll hate every second.', 'He\'ll be thinking about the café.', 'Not his weather. Not his day.'] },
  soon: {
    pos: ['Big race coming? He\'ll be sharp.', 'He\'s peaking. Get on.', 'He\'ll want a confidence boost.'],
    neg: ['He\'s saving himself. Look elsewhere.', 'His mind\'s on the big one.', 'He\'ll be tiptoeing round.'] },
  recent: {
    pos: ['Race sharp. Dangerous.', 'He\'s still buzzing. Back him.', 'Raced lately, still hungry.'],
    neg: ['Legs still in the last race.', 'He left it all out there.', 'He needs a sit-down, not a run.'] },
  cross: {
    pos: ['Strong as an ox, that one.', 'Fitness is fitness. Back him.', 'All-rounder. Dangerous.'],
    neg: ['Should\'ve been running, shouldn\'t he?', 'Wrong sport, mate.', 'Jack of all trades, that one.'] },
};
const VOICE = { // openers are short so opener + quote fits the 10-word kicker
  jeff: { pos: ['Jeff fancies him:', 'Jeff\'s big tip:', 'Jeff loves him:', 'Jeff swears by him:'], neg: ['Jeff\'s not having it:', 'Jeff says swerve:', 'Jeff\'s gone off him:', 'Jeff waves him away:'] },
  pam: { pos: ['Pam\'s quiet tip:', 'Pam, unusually, is keen:', 'Pam\'s sneaky fancy:', 'Pam, reluctantly:'], neg: ['Pam won\'t touch him:', 'Pam\'s verdict:', 'Pam is unconvinced:', 'Pam, with a sigh:'] },
};

// Give every assigned clue a style. About two in three are a plain fact with a dry aside; the rest are Jeff or Pam having an
// opinion (which may be wrong). Decisive clues are always plain facts. Never repeats a wording in the round; session cooldown.
export const STYLE_SHARE = { fact: 0.66, tipster: 0.34 };
export function styleClues(assigned, rng, mem, roundNumber, pickOpinion, share = STYLE_SHARE) {
  const counts = { fact: 0, tipster: 0 };
  const slotCounts = {};
  const usedIntros = new Set(); // tipster openers never repeat within a round (so never twice on one runner)
  const tipVoices = {}; // runnerId -> voices already used on that runner
  const usedRound = new Set();
  const last = mem?.clueSkelRound || {};
  const cooling = (sk) => last[sk] != null && roundNumber - last[sk] <= 3;
  const all = rng.shuffle(Object.entries(assigned).flatMap(([rid, list]) => list.map((x) => Object.assign(x, { runnerId: rid }))));
  for (const x of all) {
    const c = x.clue;
    const opts = [];
    for (const v of c.variants) if (!usedRound.has(v.skel) && !usedRound.has(`k:${v.kicker}`)) opts.push({ ...v, cool: cooling(v.skel) });
    const tipSkel = `${skeleton(c.headline)}|tip`;
    if (GROUP[c.cat] && !c.decisive && !usedRound.has(tipSkel)) opts.push({ style: 'tipster', skel: tipSkel, cool: false });
    if (!opts.length) { usedRound.add(c.skel); continue; }
    const sc = (slotCounts[x.slot] ||= { fact: 0, tipster: 0 });
    // deficit scheduling: the style furthest below its target share goes next (plus a little noise and variety)
    const done = counts.fact + counts.tipster + 1;
    const score = (o) => 3 * (counts[o.style] + 0.5) / done / share[o.style] + 0.35 * sc[o.style] + (o.cool ? 0.8 : 0) + rng.next() * 0.5;
    const o = opts.reduce((a, b) => (score(b) < score(a) ? b : a));
    counts[o.style]++; sc[o.style]++;
    usedRound.add(o.skel);
    if (o.kicker) usedRound.add(`k:${o.kicker}`);
    if (mem) { mem.clueSkelRound ||= {}; mem.clueSkelRound[o.skel] = roundNumber; }
    let text = o.text;
    if (o.style === 'tipster') {
      const natural = c.signal < -1.5 ? 'pos' : c.signal > 1.5 ? 'neg' : rng.chance(0.5) ? 'pos' : 'neg';
      const lean = rng.chance(0.68) ? natural : natural === 'pos' ? 'neg' : 'pos';
      const rv = (tipVoices[x.runnerId] ||= new Set());
      let voice = rng.chance(0.55) ? 'jeff' : 'pam';
      if (rv.has(voice) && !rv.has(voice === 'jeff' ? 'pam' : 'jeff')) voice = voice === 'jeff' ? 'pam' : 'jeff';
      let op = pickOpinion(`op_${GROUP[c.cat]}_${lean}`, OPINIONS[GROUP[c.cat]][lean]);
      const fitsI = (v, q) => VOICE[v][lean].filter((t) => !usedIntros.has(t) && wc(t) + wc(q) <= MAX_KICK);
      let pool = fitsI(voice, op);
      if (!pool.length) { const other = voice === 'jeff' ? 'pam' : 'jeff'; if (fitsI(other, op).length) { voice = other; pool = fitsI(voice, op); } }
      if (!pool.length) { // fall back to the shortest quote that still gets an unused opener
        const shortest = [...OPINIONS[GROUP[c.cat]][lean]].sort((q1, q2) => wc(q1) - wc(q2));
        for (const q of shortest) for (const v of [voice, voice === 'jeff' ? 'pam' : 'jeff']) if (!pool.length && fitsI(v, q).length) { op = q; voice = v; pool = fitsI(v, q); }
      }
      if (!pool.length) pool = [[...VOICE[voice][lean]].sort((p1, p2) => wc(p1) - wc(p2))[0]];
      const intro = rng.pick(pool);
      usedIntros.add(intro); rv.add(voice);
      const kicker = `${intro} "${op}"`;
      const headline = c.headline;
      text = joinClue(headline, kicker);
      x.clue = { ...c, text, headline, kicker, style: 'tipster', voice, lean: lean === 'pos' ? 1 : -1 };
    } else {
      x.clue = { ...c, text, headline: c.headline, kicker: o.kicker ?? c.kicker, style: o.style };
    }
  }
  return counts;
}

// Assign clues to slots: slots[0] = 'public', then one per player. Returns { [runnerId]: [{slot, clue}] }.
export const DIR_MIN = 1.5;
const PRICED = (model, c) => c.family === 'fitness' && c.features.some((k) => model.features.includes(k));
const REDUNDANT = [['week_km', 'week_rel', 'month_km', 'field_km'], ['consistency', 'field_runs'], ['form', 'field_form'], ['long_run', 'field_long']];
const redundant = (a, b) => (a.on != null && a.on === b.on) || REDUNDANT.some((g) => g.includes(a.cat) && g.includes(b.cat)); // (`on`: both about the same outing)
export function assignClues(entries, slots, rng, model, { boost, publicPricedBonus, privateDecisiveSlot = null, privateStrength = 0.6, publicStrength = 0.35 } = {}) {
  // entries: [{ runnerId, perf, cands: {cat: clue} }]
  // 1. every candidate's lean in seconds (negative = sounds quicker), RELATIVE TO THIS FIELD: model contribution + hint,
  //    minus the field average for the same category. |dir| >= DIR_MIN counts as a directional clue.
  //    Decisive (field-relative) clues exist for one runner only, so they are measured against the field's average
  //    contribution of the same features instead.
  const raw = new Map();
  for (const e of entries) for (const c of Object.values(e.cands)) raw.set(c, contribution(model, e.perf.date, c.features) + (c.hint || 0));
  const byCat = {};
  for (const [c, v] of raw) if (!c.decisive) (byCat[c.cat] ||= []).push(v);
  for (const [c, v] of raw) {
    const base = c.decisive ? 0 : byCat[c.cat].reduce((a, b) => a + b, 0) / byCat[c.cat].length; // superlative effects are already field-relative
    c.dir = Math.round((v - base) * 10) / 10; c.rawSignal = v;
  }
  const isDir = (c) => Math.abs(c.dir ?? 0) >= DIR_MIN;
  // 2. DECISIVE plan: exactly one field superlative goes public (the market prices it, so the favourite means something);
  //    optionally a second goes to one player's private slot (an edge the bookie only half-hears). Any other superlatives
  //    are withheld so a round never drowns in "most of anyone here".
  const dec = entries.flatMap((e) => Object.values(e.cands).filter((c) => c.decisive && Math.abs(c.dir) >= DIR_MIN).map((c) => ({ e, c })));
  const fixed = new Map(); // `${runnerId}|${slot}` -> clue
  if (dec.length) {
    // prefer a "top" superlative in public (a real favourite), sometimes the "bottom" one (a real outsider)
    const pub = rng.weighted(dec, ({ c }) => (c.dir < 0 ? 6 : 1) * (0.5 + Math.min(24, Math.abs(c.dir)) / 12));
    fixed.set(`${pub.e.runnerId}|0`, pub.c);
    if (privateDecisiveSlot != null && slots.length > 1) {
      const rest = dec.filter((x) => x.e !== pub.e);
      if (rest.length) { const pv = rng.weighted(rest, ({ c }) => (c.dir < 0 ? 2 : 1) * (0.5 + Math.min(24, Math.abs(c.dir)) / 12)); fixed.set(`${pv.e.runnerId}|${privateDecisiveSlot}`, pv.c); }
    }
  }
  const fixedSet = new Set(fixed.values());
  let best = null;
  for (let attempt = 0; attempt < 80; attempt++) {
    const usedSlotCat = slots.map(() => new Map());
    const catCount = new Map();
    const famSlot = slots.map(() => ({ fitness: 0, day: 0, fluff: 0 }));
    const res = {};
    let score = 0, ok = true;
    for (const e of rng.shuffle(entries)) {
      const chosen = [];
      const fixedHere = slots.map((_, i) => i).filter((i) => fixed.has(`${e.runnerId}|${i}`));
      const slotOrder = [...fixedHere, ...rng.shuffle(slots.map((_, i) => i).filter((i) => !fixedHere.includes(i)))];
      for (let si = 0; si < slotOrder.length; si++) {
        const s = slotOrder[si];
        const remaining = slotOrder.length - si;
        const fx = fixed.get(`${e.runnerId}|${s}`);
        if (fx) { chosen.push({ slot: s, clue: fx }); usedSlotCat[s].set(fx.cat, 1); catCount.set(fx.cat, (catCount.get(fx.cat) || 0) + 1); famSlot[s][fx.family]++; score += 1; continue; }
        const hasFitness = chosen.some((c) => c.clue.family === 'fitness');
        const hasDir = chosen.some((c) => isDir(c.clue));
        let opts = Object.values(e.cands).filter((c) => (!c.decisive || fixedSet.has(c)) && !fixedSet.has(c) && !chosen.some((x) => x.clue.cat === c.cat || redundant(x.clue, c) || (c.group && x.clue.group === c.group) || (c.cat === 'rest' && x.clue.cat === 'day_before') || (c.cat === 'day_before' && x.clue.cat === 'rest')));
        // every runner gets a directional clue, and it goes in the PUBLIC slot (never replaced by a hot tip, seen by all)
        if (s === 0) { const d = opts.filter(isDir); if (d.length) opts = d; }
        else if (!hasDir && remaining === 1) { const d = opts.filter(isDir); if (d.length) opts = d; }
        else if (!hasFitness && remaining === 1) { const fo = opts.filter((c) => c.family === 'fitness'); if (fo.length) opts = fo; }
        if (!opts.length) { ok = false; break; }
        // private clues are the stronger ones: private slots prefer big field-relative signals, the public slot modest ones
        const strength = (c) => Math.min(15, Math.abs(c.dir ?? 0)) / 10;
        const sc = (c) => c.interest + rng.next() * 0.7 + (boost?.(e, c) ?? 0) + (s === 0 && PRICED(model, c) ? (publicPricedBonus ?? 0.45) : 0)
          + (s === 0 ? -publicStrength * strength(c) : privateStrength * strength(c))
          - 1.3 * (usedSlotCat[s].get(c.cat) || 0)
          - 0.45 * (catCount.get(c.cat) || 0)
          - (famSlot[s][c.family] >= 3 ? 0.8 : 0)
          + (c.family === 'fitness' && !hasFitness ? 0.25 : 0)
          + (isDir(c) ? 0.35 : -0.2);
        const c = opts.reduce((a, b) => (sc(b) > sc(a) ? b : a));
        score += c.interest - 1.3 * (usedSlotCat[s].get(c.cat) || 0) - 0.45 * (catCount.get(c.cat) || 0);
        usedSlotCat[s].set(c.cat, (usedSlotCat[s].get(c.cat) || 0) + 1);
        catCount.set(c.cat, (catCount.get(c.cat) || 0) + 1);
        famSlot[s][c.family]++;
        chosen.push({ slot: s, clue: c });
      }
      if (!ok) break;
      res[e.runnerId] = chosen.sort((a, b) => a.slot - b.slot);
    }
    if (!ok) continue;
    // variety bonus: each slot should mix families (some red herrings by nature)
    for (const fs of famSlot) score += (fs.fitness > 0 ? 0.5 : 0) + ((fs.day + fs.fluff) > 0 ? 0.5 : 0);
    // something to argue about: at least one runner whose public clue and a private clue point opposite ways
    const argue = Object.values(res).some((list) => { const pub = list.find((x) => x.slot === 0)?.clue; return pub && Math.abs(pub.dir) >= DIR_MIN && list.some((x) => x.slot > 0 && Math.abs(x.clue.dir) >= DIR_MIN && Math.sign(x.clue.dir) !== Math.sign(pub.dir)); });
    const allDir = Object.values(res).every((list) => list.some((x) => isDir(x.clue)));
    score += (argue ? 4 : 0) + (allDir ? 3 : 0);
    if (!best || score > best.score) best = { score, res };
  }
  if (!best) throw new Error('clue assignment failed');
  // attach the signal (seconds, field-relative; negative = suggests faster)
  for (const e of entries) for (const x of best.res[e.runnerId]) {
    x.clue = { ...x.clue };
    x.clue.priced = Math.round(contribution(model, e.perf.date, x.clue.features) * 10) / 10;
    x.clue.signal = x.clue.dir;
  }
  return best.res;
}
