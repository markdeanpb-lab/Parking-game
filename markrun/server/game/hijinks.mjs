// MARKRUN live hijinks planner v2 (docs/HIJINKS_V2.md): Wacky Races in the race shot itself.
//
//   planHijinks({ racePlan, runners?, facts?, backedBy?, rng?, max? }) -> hijinks[]
//   hijinkWindows(hijinks) -> slow windows (race seconds) for retimeForWindows
//   applyHijinks(racePlan, hijinks, { maxDurationS }) -> NEW plan: clock eased to 1x round each beat, every broadcastS recomputed
//
// Every hijink is the visible CAUSE of something that really happens at that moment, and most of them have a real
// CONSEQUENCE: a place lost or gained on screen.
//   - a real pass where the passed runner had really slowed (>= 4% off his own pace): a "lose" gag on him
//   - a real pass where the passer had really surged (>= 4% quicker than his own pace): a "gain" gag on him
//   - any other real pass: leapfrog / cartwheel (gain for the passer)
//   - flavour (no place changes hands): the Hill rope on a slow lap-1 climb, raincloud / wasps on a real slow / fast 200 m
// Training-life gags use the runner's own facts for that morning (the 7 days before): rides, swims, weights, treadmill,
// intervals, a half last week, a marathon block, a race tomorrow. Names from activity titles are never used.
// Nothing here moves a runner or changes a time: the TV places runners from the plan and only animates on top.
// Pure: no DOM, no randomness beyond `rng`.
import { timeAtDistance, raceToBroadcast, distanceAt, rankAt, retimeForWindows } from './raceplan.mjs';

const HILLS = [[1720, 1960], [4220, 4460]];
const onHill = (m) => HILLS.some(([a, b]) => m >= a - 20 && m <= b + 20);
export const RULES = { slow: 1.04, surge: 0.96, gapB: 2, max: 10, beatBefore: 2.2, beatAfter: 1.8, ramp: 3.5, maxDurationS: 178 };

// kind: { cause: 'slow'|'surge'|'pass'|'hill'|'flavourSlow'|'flavourSurge', fact?, caption, warn (threat, shown in the uh-oh chip), angles, line }
export const HIJINK_KINDS = {
  // lose a place: he really slowed and someone really went past
  goose_chase: { cause: 'slow', caption: 'GOOSE!', warn: 'GOOSE AHEAD', angles: ['gag3q', 'gagside'], line: [{ speaker: 'jeff', text: 'The GOOSE has spotted him!' }, { speaker: 'pam', text: 'That goose has a grievance.' }] },
  banana: { cause: 'slow', caption: 'BANANA!', warn: 'BANANA SKIN', angles: ['gagside', 'gag3q'], line: [{ speaker: 'jeff', text: 'BANANA SKIN! He\'s all over the place!' }, { speaker: 'pam', text: 'Classic. Absolutely classic.' }] },
  raincloud: { cause: 'slow', caption: 'SOAKED!', warn: 'RAINCLOUD', angles: ['gag3q', 'gagside'], line: [{ speaker: 'pam', text: 'His own personal raincloud. Lovely.' }, { speaker: 'jeff', text: 'He\'s SOAKED!' }] },
  // gain a place: he really surged and really went past someone
  rocket_shoes: { cause: 'surge', caption: 'WHOOSH!', warn: 'SHOES FIZZING', angles: ['gagside', 'gagrear'], line: [{ speaker: 'jeff', text: 'ROCKET SHOES! He\'s found another gear!' }, { speaker: 'pam', text: 'Are those legal?' }] },
  wasps: { cause: 'surge', caption: 'WASPS!', warn: 'WASPS', angles: ['gag3q', 'gagside'], line: [{ speaker: 'jeff', text: 'WASPS! Run, run, RUN!' }, { speaker: 'pam', text: 'Motivation comes in many forms.' }] },
  ice_cream: { cause: 'surge', caption: 'ICE CREAM!', warn: 'ICE-CREAM VAN', angles: ['gagside', 'gag3q'], lookAhead: 2.5, line: [{ speaker: 'pam', text: 'He\'s heard the ice-cream van.' }, { speaker: 'jeff', text: 'Chase that van, son!' }] },
  // a pass with no pace story: show-off passes
  leapfrog: { cause: 'pass', caption: 'LEAPFROG!', warn: 'COMING THROUGH', angles: ['gagside', 'gag3q'], line: [{ speaker: 'jeff', text: 'He\'s gone straight OVER the top of him!' }, { speaker: 'pam', text: 'Cheeky.' }] },
  cartwheel: { cause: 'pass', caption: 'SHOW-OFF!', warn: 'SHOW-OFF ALERT', angles: ['gagside', 'gag3q'], line: [{ speaker: 'pam', text: 'Oh, he is NOT cartwheeling past him.' }, { speaker: 'jeff', text: 'A CARTWHEEL! At this stage!' }] },
  // THE moment: the deciding lead change between backed runners in the final km
  lasso_reel: { cause: 'finale', caption: 'YEE-HAW!', warn: 'LASSO OUT', angles: ['gagside', 'gag3q'], lookAhead: 1.5, line: [{ speaker: 'jeff', text: 'He\'s LASSOED him! He\'s reeling himself in!' }, { speaker: 'jeff', text: 'A LASSO! He is reeling in the leader!' }] },
  // the Hill
  hill_rope: { cause: 'hill', caption: 'TOW!', warn: 'THE HILL', angles: ['gagrear', 'gagside'], lookAhead: 3, line: [{ speaker: 'pam', text: 'Maureen\'s giving him a hand.' }, { speaker: 'jeff', text: 'HEAVE! HEAVE!' }] },
  // training life (his own week before this run)
  pedal_legs: { cause: 'surge', fact: 'ride', caption: 'PEDAL POWER!', warn: 'BIKE LEGS', angles: ['gagside', 'gag3q'], line: [{ speaker: 'jeff', text: 'He\'s been on the BIKE all week! Look at those legs go!' }, { speaker: 'pam', text: 'Somebody check his shoes for pedals.' }] },
  front_crawl: { cause: 'surge', fact: 'swim', caption: 'SPLASH!', warn: 'PUDDLE AHEAD', angles: ['gagside', 'gag3q'], line: [{ speaker: 'pam', text: 'He\'s been swimming this week. It shows.' }, { speaker: 'jeff', text: 'FRONT CRAWL! Straight through the puddle!' }] },
  lap_counter: { cause: 'surge', fact: 'intervals', caption: 'REP!', warn: 'STOPWATCH', angles: ['gag3q', 'gagside'], line: [{ speaker: 'jeff', text: 'Interval week! The stopwatch says GO!' }, { speaker: 'pam', text: 'He hears a beep, he runs. Like a dog with a whistle.' }] },
  flex_hill: { cause: 'surge', fact: 'weights', hillOnly: true, caption: 'FLEX!', warn: 'GUN SHOW', angles: ['gag3q', 'gagside'], line: [{ speaker: 'pam', text: 'All those gym sessions. Up the Hill like it\'s nothing.' }, { speaker: 'jeff', text: 'LOOK at the guns on him!' }] },
  incline_button: { cause: 'slow', fact: 'treadmill', caption: 'INCLINE?!', warn: 'NO INCLINE BUTTON', angles: ['gag3q', 'gagside'], line: [{ speaker: 'jeff', text: 'He\'s looking for the incline button!' }, { speaker: 'pam', text: 'Treadmill week. Real hills don\'t have a button, love.' }] },
  foil_cape: { cause: 'slow', fact: 'half', caption: 'DRAG!', warn: 'HEADWIND', angles: ['gagside', 'gagrear'], line: [{ speaker: 'pam', text: 'Still wearing his foil blanket from the half marathon.' }, { speaker: 'jeff', text: 'It\'s acting like a PARACHUTE!' }] },
  marathon_legs: { cause: 'slow', fact: 'marathon', caption: 'JELLY LEGS!', warn: 'MARATHON LEGS', angles: ['gagside', 'gag3q'], line: [{ speaker: 'jeff', text: 'Marathon legs! They\'ve gone to jelly!' }, { speaker: 'pam', text: 'Twenty-six miles of training in those knees.' }] },
  bubble_wrap: { cause: 'slow', fact: 'raceTomorrow', caption: 'CAREFUL!', warn: 'BIG RACE TOMORROW', angles: ['gagside', 'gag3q'], line: [{ speaker: 'pam', text: 'He\'s racing again tomorrow. Wrapped himself up.' }, { speaker: 'jeff', text: 'Bubble wrap! He\'s tiptoeing!' }] },
};
const GAIN_POOL = ['rocket_shoes', 'wasps', 'ice_cream'], LOSE_POOL = ['goose_chase', 'banana', 'raincloud'];
// the other commentator's retort, after the gag (one per kind)
const RETORT = { goose_chase: 'Never make eye contact with a goose.', banana: 'Who eats a banana on a parkrun?', raincloud: 'Only over him. Typical.', rocket_shoes: 'I want a pair.',
  wasps: 'Not the time to wave your arms about.', ice_cream: 'Ninety-nine reasons to run.', leapfrog: 'Bit rude, that.', cartwheel: 'Ten for presentation.', hill_rope: 'That is NOT in the marshal handbook.',
  pedal_legs: 'Wrong sport. Right result.', front_crawl: 'Lovely technique, wrong venue.', lap_counter: 'Beep. And he\'s off.', flex_hill: 'Never skips arm day.', incline_button: 'Press harder, love.',
  foil_cape: 'He should have handed that back.', marathon_legs: 'Bless those knees.', bubble_wrap: 'Saving himself for Sunday.', lasso_reel: 'Is that allowed?! Is that ALLOWED?!' };
// what the commentators say when the threat comes into view ({N} = the runner). Training-life lines are only used when it's true.
const WARN_LINE = { goose_chase: 'There is a goose on the path, and it has seen {N}.', banana: 'Someone has dropped a banana skin. {N} has not noticed.', raincloud: 'One small black cloud. It seems to be following {N}.',
  rocket_shoes: '{N}\'s shoes are smoking. That can\'t be in the manual.', wasps: '{N} has just run past the bins. The bins had wasps.', ice_cream: 'Is that the ice-cream van? {N} has definitely heard it.',
  leapfrog: '{N} is lining something up here.', cartwheel: '{N} has a look in his eye. A cartwheel sort of look.', lasso_reel: '{N} has a lasso. Where was he keeping that?', hill_rope: 'Maureen is at the top of the Hill, and she has brought a rope.',
  pedal_legs: '{N} was out on the bike this week, and the legs remember.', front_crawl: 'Big puddle ahead, and {N} went swimming this week.', lap_counter: 'Somebody has started a stopwatch. {N} knows that sound.',
  flex_hill: '{N} has been lifting weights. Here comes the Hill.', incline_button: '{N} was on the treadmill this week. He is looking for the buttons.', foil_cape: '{N} is still wearing the foil blanket from his half marathon.',
  marathon_legs: '{N} is deep in marathon training, and the knees have just noticed.', bubble_wrap: '{N} has another race tomorrow. He has brought bubble wrap.' };
const HELD = { lose: ['He has kept his place! I have no idea how.', 'Wobbled, panicked, carried on. No place lost.', 'Nobody got past. They were laughing too hard.', 'Dignity gone, position intact.', 'Still there! Like a stain.'],
  gain: ['All that, and he hasn\'t passed a soul.', 'Much quicker. Exactly the same position.', 'Lovely burst. Nobody there to overtake.', 'A lot of effort to stay precisely where he was.'] };
const FLAVOUR = { goose_chase: 1.0, banana: 0.8, raincloud: 0.4, rocket_shoes: 0.6, wasps: 0.5, ice_cream: 0.9, leapfrog: 0.7, cartwheel: 0.3, hill_rope: 0.2 };

// training facts for one runner's morning: { ride, swim, weights, treadmill, intervals, half, marathon, raceTomorrow }
export function trainingFacts(f = {}) {
  const xt = f.cross_training_7d || {}, yd = (f.day_before || []).map((x) => x.sport), rr = f.race_recent, ru = f.race_upcoming;
  const n = (s) => (xt[s]?.count || 0) + (yd.includes(s) ? 1 : 0);
  return {
    ride: n('Ride') + n('EBikeRide') > 0 ? { count: n('Ride') + n('EBikeRide'), text: `${n('Ride') + n('EBikeRide')} bike ride${n('Ride') + n('EBikeRide') > 1 ? 's' : ''} in the week before` } : null,
    swim: n('Swim') > 0 ? { count: n('Swim'), text: `${n('Swim')} swim${n('Swim') > 1 ? 's' : ''} in the week before` } : null,
    weights: n('WeightTraining') > 0 ? { count: n('WeightTraining'), text: `${n('WeightTraining')} weights session${n('WeightTraining') > 1 ? 's' : ''} in the week before` } : null,
    treadmill: (f.treadmill_7d || 0) > 0 ? { count: f.treadmill_7d, text: `${f.treadmill_7d} treadmill run${f.treadmill_7d > 1 ? 's' : ''} in the week before` } : null,
    intervals: (f.intervals_7d || 0) > 0 ? { count: f.intervals_7d, text: `${f.intervals_7d} interval session${f.intervals_7d > 1 ? 's' : ''} in the week before` } : null,
    half: rr && rr.km > 20 && rr.km < 30 && rr.days_before <= 7 ? { text: 'a half marathon earlier that week' } : null,
    marathon: (rr && rr.km > 40 && rr.days_before <= 14) || /marathon/i.test(f.training_block?.target || '') ? { text: rr && rr.km > 40 ? 'a marathon a fortnight before' : 'in the middle of a marathon block' } : null,
    raceTomorrow: ru && ru.days_after <= 1 ? { text: 'another race the very next day' } : null,
  };
}

function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pct = (r) => Math.round(Math.abs(r - 1) * 100);
const km = (m) => `${(m / 1000).toFixed(1)} km`;
const UP = (s) => String(s).toUpperCase();

export function planHijinks({ racePlan, runners = [], facts = {}, backedBy = {}, backedIds = null, rng = 1, max = RULES.max, noneShare = 0, recent = [] } = {}) {
  if (!racePlan?.runners?.length || !racePlan.timeMap?.map) return [];
  const R = typeof rng === 'function' ? rng : mulberry(typeof rng === 'number' ? rng : 1);
  const tm = racePlan.timeMap, PR = racePlan.runners;
  const byId = Object.fromEntries(PR.map((r) => [r.id, r]));
  const name = (id) => { const x = runners.find((q) => q.id === id); return x?.shortName || x?.nickname || id; };
  const backers = (id) => backedBy[id] || (backedIds?.includes(id) ? ['Backed'] : []);
  const isB = (id) => backers(id).length > 0;
  const pace = (r, m0, m1) => (timeAtDistance(r.progress, Math.min(5000, m1)) - timeAtDistance(r.progress, Math.max(0, m0))) / (Math.min(5000, m1) - Math.max(0, m0)) / (r.officialS / 5000);
  const B = (t) => raceToBroadcast(tm, t);
  const rate = (t) => 1 / Math.max(1e-3, B(t + 0.5) - B(t - 0.5)); // race s per broadcast s here
  const leaderT = (m) => Math.min(...PR.map((r) => timeAtDistance(r.progress, m)));
  const tFinalKm = leaderT(4000), tLast300 = leaderT(4700), tRoar = leaderT(4480); // from the top of the last Hill the finish has the floor
  const top2 = (t) => rankAt(PR, t).slice(0, 2);
  const TF = Object.fromEntries(PR.map((r) => [r.id, trainingFacts(facts[r.id] || {})]));
  const C = [];
  // ---- real passes, with or without a pace story ----
  const seen = [];
  for (const e of racePlan.events || []) {
    if (e.type !== 'overtake' || e.atM < 350) continue;
    const tp = e.raceS;
    if (tp >= tLast300) continue;
    // the final km belongs to the lead battle: only a lead change there, and it gets THE gag if a backed runner is in it
    const lastLC = (racePlan.events || []).filter((x) => x.type === 'lead_change').at(-1);
    const finale = tp >= tFinalKm && lastLC && Math.abs(lastLC.raceS - tp) < 3 && lastLC.to === e.by; // the lead change that decided it
    if (tp >= tFinalKm && !(finale && (isB(e.by) || isB(e.on))) && tp > tRoar) continue;
    if (seen.some((s) => Math.abs(s.t - tp) < 8 && s.ids.includes(e.by) && s.ids.includes(e.on))) continue; // back-and-forth counts once
    seen.push({ t: tp, ids: [e.by, e.on] });
    { const hold = rankAt(PR, tp + 20); if (hold.indexOf(e.by) > hold.indexOf(e.on)) continue; } // a place given straight back isn't a consequence
    const A = byId[e.by], Bq = byId[e.on];
    const mA = distanceAt(A.progress, tp), mB = distanceAt(Bq.progress, tp);
    const pa = pace(A, mA - 150, mA + 50), pb = pace(Bq, mB - 150, mB + 50);
    const lead = (racePlan.events || []).some((x) => x.type === 'lead_change' && Math.abs(x.raceS - tp) < 3 && x.to === e.by);
    const base = { t: tp, atM: Math.round(mA), lead, early: mA < 700 };
    if (finale && (isB(e.by) || isB(e.on))) {
      C.push({ ...base, kind: 'lasso_reel', who: A.id, other: Bq.id, type: 'gain', finale: true, ratio: pa, strength: 20,
        truth: `${name(A.id)} really did take the lead from ${name(Bq.id)} at ${km(mA)} in the last kilometre. No rope was involved.` });
      continue;
    }
    if (pb >= RULES.slow) {
      // he slowed and was passed: a "lose" gag on him
      const tf = TF[Bq.id];
      const kinds = [...LOSE_POOL, ...(onHill(mB) ? ['hill_rope'] : []), ...['incline_button', 'foil_cape', 'marathon_legs', 'bubble_wrap'].filter((k) => tf[HIJINK_KINDS[k].fact])];
      for (const kind of kinds) C.push({ ...base, kind, who: Bq.id, other: A.id, type: 'lose', ratio: pb, strength: (pb - 1) * 30,
        fact: HIJINK_KINDS[kind].fact ? tf[HIJINK_KINDS[kind].fact].text : null,
        truth: `${name(Bq.id)} really did slow down here (${pct(pb)}% off his own pace around ${km(mB)}) and ${name(A.id)} really did go past.` });
    }
    if (pa <= RULES.surge) {
      const tf = TF[A.id];
      const kinds = [...GAIN_POOL, ...['pedal_legs', 'front_crawl', 'lap_counter', 'flex_hill'].filter((k) => tf[HIJINK_KINDS[k].fact] && (!HIJINK_KINDS[k].hillOnly || onHill(mA)))];
      for (const kind of kinds) C.push({ ...base, kind, who: A.id, other: Bq.id, type: 'gain', ratio: pa, strength: (1 - pa) * 30,
        fact: HIJINK_KINDS[kind].fact ? tf[HIJINK_KINDS[kind].fact].text : null,
        truth: `${name(A.id)} really did surge here (${pct(pa)}% quicker than his own pace around ${km(mA)}) and really did pass ${name(Bq.id)}.` });
    }
    for (const kind of ['leapfrog', 'cartwheel']) C.push({ ...base, kind, who: A.id, other: Bq.id, type: 'gain', strength: 0.6,
      truth: `${name(A.id)} really did overtake ${name(Bq.id)} at ${km(mA)}. Without leaving the ground.` });
  }
  // ---- flavour: the Hill on lap 1 (no place has to change) ----
  for (const r of PR) {
    const h = pace(r, 1720, 1960);
    if (h >= 1.12) { const t = timeAtDistance(r.progress, 1880); C.push({ kind: 'hill_rope', who: r.id, type: 'none', t, atM: 1880, strength: (h - 1) * 12, ratio: h, truth: `${name(r.id)} climbed the Hill ${pct(h)}% slower than his average pace. Maureen did not actually tow him.` }); }
  }
  // ---- flavour fillers: a real slow / fast 200 m with no place changing hands ----
  for (const r of PR) {
    let bestS = null, bestF = null;
    for (let m0 = 400; m0 + 200 <= 4600; m0 += 25) {
      if (HILLS.some(([a, b]) => m0 < b && m0 + 200 > a)) continue;
      const p = pace(r, m0, m0 + 200);
      if (p >= 1.08 && (!bestS || p > bestS.p)) bestS = { m0, p };
      if (p <= 0.92 && (!bestF || p < bestF.p)) bestF = { m0, p };
    }
    const own = (keys) => keys.filter((k) => TF[r.id][HIJINK_KINDS[k].fact] && !HIJINK_KINDS[k].hillOnly);
    const factOf = (k) => (HIJINK_KINDS[k].fact ? { fact: TF[r.id][HIJINK_KINDS[k].fact].text } : {});
    if (bestS) for (const kind of [...LOSE_POOL, ...own(['incline_button', 'foil_cape', 'marathon_legs', 'bubble_wrap'])]) C.push({ ...factOf(kind), kind, who: r.id, type: 'none', t: timeAtDistance(r.progress, bestS.m0 + 100), atM: bestS.m0 + 100, ratio: bestS.p, strength: (bestS.p - 1) * 10 - 1.5,
      truth: `${name(r.id)} really did slow down here: 200 m from ${km(bestS.m0)} at ${pct(bestS.p)}% below his own average pace.` });
    if (bestF) for (const kind of [...GAIN_POOL, ...own(['pedal_legs', 'front_crawl', 'lap_counter'])]) C.push({ ...factOf(kind), kind, who: r.id, type: 'none', t: timeAtDistance(r.progress, bestF.m0 + 100), atM: bestF.m0 + 100, ratio: bestF.p, strength: (1 - bestF.p) * 10 - 1.5,
      truth: `${name(r.id)} really did surge here: 200 m from ${km(bestF.m0)} at ${pct(bestF.p)}% quicker than his own average pace.` });
  }
  // ---- score ----
  for (const c of C) {
    const K = HIJINK_KINDS[c.kind];
    c.score = (recent.includes(c.kind) ? -3 : 0) + c.strength + R() * 0.8 + (FLAVOUR[c.kind] || 0)
      + (K.fact ? 3 : 0) // his own week: the best kind of gag
      + (isB(c.who) ? 4 : 0) + (c.other && isB(c.other) ? 2.5 : 0) // the money is watching
      + (c.type !== 'none' ? 2 : 0) + (c.lead ? 1.5 : 0) - (c.early ? 1.5 : 0);
    // race-second timeline: telegraph -> gag -> beat (1x) -> consequence
    const r = rate(c.t);
    c.beat = c.t + 0.5;
    c.b0 = c.finale ? 4.5 : RULES.beatBefore; c.b1 = c.finale ? 3.5 : RULES.beatAfter;
    c.at = c.beat - c.b0 - RULES.ramp - Math.min(20, 1.6 * r);
    c.tel = c.at - Math.min(26, 2.2 * r);
    c.until = c.beat + c.b1 + RULES.ramp * 0.6;
  }
  // ---- choose: best first, spread out, one of each kind, nothing overlapping (telegraph to until), >= gapB apart ----
  const out = [];
  // what the viewer will actually see between the warning and the end: a place change must be real, and a "nothing
  // happened" must be real too (that is what makes the phones' UH OH question a proper question)
  const seenChange = (c) => rankAt(PR, c.until).indexOf(c.who) - rankAt(PR, Math.max(1, c.tel)).indexOf(c.who);
  const honest = (c) => { const d = seenChange(c); return c.type === 'none' ? d === 0 : c.type === 'lose' ? d > 0 : d < 0; };
  // "does the last man lose a place?" is not a question
  const trivial = (c) => { const pl = rankAt(PR, Math.max(1, c.tel)).indexOf(c.who) + 1, k = HIJINK_KINDS[c.kind].cause; return k === 'surge' ? pl === 1 : pl === PR.length; };
  const pool = C.filter((c) => c.tel > 50 && c.at > 0 && (c.until < tRoar || c.finale) && (c.finale || (honest(c) && !(c.type === 'none' && c.kind !== 'hill_rope' && trivial(c)))));
  { const f = pool.filter((c) => c.finale).at(-1); if (f) out.push(f); } // THE moment goes in first
  while (out.length < max) {
    let best = null, bestS = -1e9;
    for (const c of pool) {
      if (out.some((o) => o.kind === c.kind)) continue;
      if (out.some((o) => B(c.tel) < B(o.until) + RULES.gapB && B(c.until) > B(o.tel) - RULES.gapB)) continue;
      if (out.filter((o) => o.who === c.who).length >= 3) continue;
      const near = out.length ? Math.min(...out.map((o) => Math.abs(B(c.beat) - B(o.beat)))) : 20;
      const nones = out.filter((o) => o.type === 'none').length;
      const want = out.length >= 1 && nones < (out.length + 1) * noneShare; // keep some "he got away with it"
      const sc = c.score + 2 * Math.min(1, near / 18) + (want ? (c.type === 'none' ? 8 : 0) : (c.type === 'none' && nones >= (out.length + 1) * noneShare ? -5 : 0));
      if (sc > bestS) { bestS = sc; best = c; }
    }
    if (!best) break;
    out.push(best);
  }
  out.sort((a, b) => a.t - b.t);
  const usedMoney = new Set();
  return out.map((c, i) => {
    const K = HIJINK_KINDS[c.kind];
    const subj = UP(name(c.who)), money = backers(c.who), moneyO = c.other ? backers(c.other) : [];
    const ord = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th'}`;
    let consequence = null;
    if (c.type !== 'none') {
      const pre = rankAt(PR, c.beat - 6).indexOf(c.who) + 1, post = rankAt(PR, c.beat + 20).indexOf(c.who) + 1;
      // seconds he lost / gained over the 200 m round the beat against his own average pace
      const r = byId[c.who], m = distanceAt(r.progress, c.beat);
      const dS = r2((timeAtDistance(r.progress, Math.min(5000, m + 50)) - timeAtDistance(r.progress, Math.max(0, m - 150))) - 200 * r.officialS / 5000);
      consequence = { type: c.type, places: Math.max(1, Math.abs(post - pre)), other: c.other, from: pre, to: post, fromText: ord(pre), toText: ord(post), deltaS: dS };
    }
    const warn = `${subj}${money.length ? ` (${money.join(' & ')}'s pick)` : ''}: ${K.warn}`;
    // the money line: who won and who lost the place, and who backed them (no line repeats within a race)
    let after = null;
    if (consequence) {
      const [winR, loseR] = c.type === 'gain' ? [c.who, c.other] : [c.other, c.who];
      const W = backers(winR)[0], Lp = backers(loseR)[0];
      const pool = c.finale ? (W && Lp ? MONEY.finaleBoth : W ? MONEY.finaleWin : Lp ? MONEY.finaleLose : null) : W && Lp ? MONEY.both : W ? MONEY.win : Lp ? MONEY.lose : null;
      if (pool) after = moneyLine(R, pool, usedMoney, { W, L: Lp, WR: name(winR), LR: name(loseR), G: GAG_NOUN[c.kind] || 'that' });
    }
    const lean = K.cause === 'slow' || K.cause === 'hill' ? 'lose' : K.cause === 'surge' ? 'gain' : null; // the phones' question (null: a certain pass, no question)
    if (c.type === 'none' && lean) { const f = HELD[lean].filter((t) => !usedMoney.has(t)); const t = f[Math.floor(R() * f.length)]; if (t) { usedMoney.add(t); after = t; } }
    return {
      id: `hj${i + 1}`, ...(lean ? { lean } : {}), warnLine: { speaker: i % 2 ? 'pam' : 'jeff', text: (WARN_LINE[c.kind] || 'Uh oh, {N}.').replace('{N}', name(c.who)) }, kind: c.kind, who: c.who, ...(c.other ? { other: c.other } : {}),
      raceS: { telegraph: r2(c.tel), at: r2(c.at), beat: r2(c.beat), until: r2(c.until), slow0: r2(c.beat - c.b0), slow1: r2(c.beat + c.b1) },
      telegraphAtBroadcastS: r2(B(c.tel)), atBroadcastS: r2(B(c.at)), beatBroadcastS: r2(B(c.beat)), untilBroadcastS: r2(B(c.until)),
      params: { atM: c.atM, ...(c.ratio ? { ratio: r2(c.ratio) } : {}), passB: r2(B(c.beat)) },
      consequence, warn, caption: K.caption, name: name(c.who), backers: money, ...(c.finale ? { finale: true } : {}),
      line: K.line.find((l) => l.speaker === 'jeff') || K.line[0],
      ...(RETORT[c.kind] ? { retort: { speaker: 'pam', text: RETORT[c.kind] } } : {}),
      ...(after ? { after: { speaker: 'jeff', text: after } } : {}),
      ...(c.fact ? { fact: c.fact } : {}),
      angles: K.angles, ...(K.lookAhead ? { lookAhead: K.lookAhead } : {}), prio: 2.8,
      truth: c.fact ? `${c.truth} His week: ${c.fact}.` : c.truth,
    };
  });
}
const r2 = (x) => Math.round(x * 100) / 100;
// Jeff's money lines. {W} / {L}: the players whose runner won / lost the place; {WR} / {LR}: those runners; {G}: the gag.
const GAG_NOUN = { goose_chase: 'the goose', banana: 'the banana skin', raincloud: 'the raincloud', rocket_shoes: 'the rocket shoes', wasps: 'the wasps', ice_cream: 'the ice-cream van',
  leapfrog: 'the leapfrog', cartwheel: 'the cartwheel', hill_rope: 'the rope', pedal_legs: 'the bike legs', front_crawl: 'the front crawl', lap_counter: 'the stopwatch', flex_hill: 'the gun show',
  incline_button: 'the incline button', foil_cape: 'the foil cape', marathon_legs: 'the jelly legs', bubble_wrap: 'the bubble wrap', lasso_reel: 'the lasso' };
const MONEY = {
  win: [ // only the place-winner is backed
    '{W} will like THAT!', 'Kerching! {WR} is up a place and {W} is up off the sofa.', '{W}\'s pick is on the move. {W} is on the move too, round the living room.',
    'Up a place for {WR}! {W}, you may celebrate. Quietly.', 'A favour from {G} for {W} there!', 'That\'s {W}\'s money working. Look at {WR} go!',
    '{W} backed {WR} for exactly this.', 'Somebody tell {W}: {WR} is climbing!', '{WR} goes past and {W} goes "YES!"', 'Lovely stuff for {W}. Thank {G}!',
    '{W} is doing sums already. {WR} is up a place.', 'A place for {WR}, a grin for {W}.'],
  lose: [ // only the place-loser is backed
    'There goes {L}\'s place!', '{L}\'s pick is going backwards. {L} is going pale.', 'Uh oh, {L}. {WR} is through.', '{L}\'s money is wobbling!',
    '{G}! Of all things! Sorry, {L}.', '{LR} drops a place. {L} drops the remote.', '{L} has gone very quiet.', 'That\'s cost {L}. {LR} is down a place.',
    '{L} would like a word with {G}.', 'Not what {L} paid for. {LR} slips back.', 'Hide behind a cushion, {L}. {LR} has lost a place.', '{LR} goes backwards and {L} goes "NO!"'],
  both: [ // both runners in the pass are backed
    '{W} is off the sofa! {L} can\'t look!', '{WR} goes past {LR}! That\'s one up for {W} and one down for {L}.', '{W} versus {L}, and {W} draws first blood.',
    '{G}! {L} is furious, {W} is delighted.', 'The sofa is divided! {W} cheers, {L} groans.', '{W}\'s pick passes {L}\'s pick. Friendships are being tested.',
    '{L} will want a word about {G}. {W} won\'t care.', 'Swing to {W}! {LR} is behind {WR} now.', '{W} up, {L} down. That\'s the sofa standings.',
    'Oh, {L} won\'t forgive {G} for that. {W} will frame it.', '{WR} past {LR}. {W} is smug. {L} is not.'],
  finaleBoth: ['{WR} has LASSOED the lead off {LR}! {W}, please sit down. {L}, breathe.', '{W}\'s runner just got lassoed into the lead. {W}, please sit down. {L}, look away now.',
    'THE MOMENT! {WR} reels in {LR}! {W} is screaming, {L} is speechless!'],
  finaleWin: ['{WR} has lassoed the lead! {W}, please sit down!', 'Lassoed into the lead! {W} is on the coffee table!'],
  finaleLose: ['{LR} has been reeled in at the death! {L}, I\'m so sorry.', 'Lassoed! {L} can\'t believe it. {LR} has lost the lead!'],
};
function moneyLine(R, pool, used, v) {
  const free = pool.map((t, i) => i).filter((i) => !used.has(pool[i]));
  const i = (free.length ? free : pool.map((t, j) => j))[Math.floor(R() * (free.length || pool.length))];
  used.add(pool[i]);
  const t = pool[i].replace(/\{(W|L|WR|LR|G)\}/g, (m, k) => v[k] ?? '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// slow windows (race seconds) for retimeForWindows: real time round each beat
export function hijinkWindows(hijinks = []) {
  return hijinks.filter((h) => h.raceS?.slow0 != null).map((h) => ({ t0: h.raceS.slow0, t1: h.raceS.slow1, rate: 1, ramp: RULES.ramp }));
}
export function applyHijinks(racePlan, hijinks, { maxDurationS = RULES.maxDurationS, telegraphB = 2.6, leadInB = 1.2 } = {}) {
  const np = retimeForWindows({ ...racePlan, hijinks }, hijinkWindows(hijinks), { maxDurationS });
  // on the new clock: the gag starts leadInB before the clock starts to ease, the telegraph telegraphB before that
  const B = (t) => r2(raceToBroadcast(np.timeMap, t));
  let prevEnd = -1e9;
  np.hijinks = np.hijinks.map((h) => {
    if (!h.raceS?.slow0) return h;
    const easeIn = B(h.raceS.slow0 - RULES.ramp), beat = B(h.raceS.beat);
    const at = Math.max(prevEnd + 1.6, easeIn - leadInB);
    let tel = Math.max(prevEnd + 0.6, at - telegraphB);
    if (tel - prevEnd < 4.5) tel = Math.max(prevEnd + 0.1, at - 6); // no stub shot between two hijinks: the next threat appears straight away
    const until = Math.max(beat + 2.2, B(h.raceS.slow1 + RULES.ramp * 0.6));
    prevEnd = until;
    return { ...h, telegraphAtBroadcastS: r2(tel), atBroadcastS: r2(Math.min(at, beat - 1.5)), beatBroadcastS: beat, untilBroadcastS: r2(until), params: { ...h.params, passB: beat } };
  });
  return np;
}

// ---- micro-gags: 1.5 s, no camera cut (the TV plays one only if its runner is already in the shot) ----
// stitch / shoelace on a real 100 m dip (>= 4.5% slower), a yapping dog / a hat blowing off on a real 100 m kick (>= 4.5% quicker).
export const MICRO_KINDS = { stitch: 'slow', shoelace: 'slow', dog_yap: 'fast', hat_off: 'fast' };
export function planMicroGags({ racePlan, hijinks = racePlan?.hijinks || [], backedBy = {}, rng = 7, max = 8, gapB = 6 } = {}) {
  if (!racePlan?.runners?.length) return [];
  const R = typeof rng === 'function' ? rng : mulberry(typeof rng === 'number' ? rng : 7);
  const tm = racePlan.timeMap, PR = racePlan.runners;
  const B = (t) => raceToBroadcast(tm, t);
  const pace = (r, m0, m1) => (timeAtDistance(r.progress, m1) - timeAtDistance(r.progress, m0)) / (m1 - m0) / (r.officialS / 5000);
  const tFinal = Math.min(...PR.map((r) => timeAtDistance(r.progress, 4000)));
  const C = [];
  for (const r of PR) for (let m0 = 450; m0 + 100 <= 4700; m0 += 50) {
    if (HILLS.some(([a, b]) => m0 < b && m0 + 100 > a)) continue;
    const p = pace(r, m0, m0 + 100), t = timeAtDistance(r.progress, m0 + 50);
    if (t >= tFinal && !rankAt(PR, t).slice(0, 2).includes(r.id)) continue; // the final km: lead battle only
    if (p >= 1.045) C.push({ who: r.id, t, kinds: ['stitch', 'shoelace'], s: (p - 1) * 20 });
    if (p <= 0.955) C.push({ who: r.id, t, kinds: ['dog_yap', 'hat_off'], s: (1 - p) * 20 });
  }
  for (const c of C) c.s += R() + (backedBy[c.who]?.length ? 1.5 : 0);
  C.sort((a, b) => b.s - a.s);
  const busy = hijinks.map((h) => [(h.telegraphAtBroadcastS ?? h.atBroadcastS) - 2, h.untilBroadcastS + 2]);
  const out = [], used = {};
  for (const c of C) {
    if (out.length >= max) break;
    const b = B(c.t);
    if (b < 14 || busy.some(([a, z]) => b > a - 1.6 && b < z)) continue;
    if (out.some((o) => Math.abs(o.atBroadcastS - b) < gapB)) continue;
    const kind = c.kinds.find((k) => !used[k]) || c.kinds[Math.floor(R() * 2)];
    used[kind] = (used[kind] || 0) + 1;
    out.push({ id: '', kind, who: c.who, atBroadcastS: r2(b), untilBroadcastS: r2(b + 1.8), raceS: { at: r2(c.t) } });
  }
  out.sort((a, b) => a.atBroadcastS - b.atBroadcastS);
  out.forEach((m, i) => { m.id = `mg${i + 1}`; });
  return out;
}
