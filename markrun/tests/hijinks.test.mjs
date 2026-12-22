// Live hijinks v2 (server/game/hijinks.mjs) and the highlights clock (highlights.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { planHijinks, applyHijinks, trainingFacts, HIJINK_KINDS, RULES } from '../server/game/hijinks.mjs';
import { timeAtDistance, raceToBroadcast, rankAt } from '../server/game/raceplan.mjs';

const fx = JSON.parse(fs.readFileSync(new URL('../data/fixtures/round.json', import.meta.url), 'utf8'));
const plan = fx.racePlan, runners = fx.public.runners;
const ids = plan.runners.map((r) => r.id);
// a made-up training week for the fixture's runners (the fixture has no facts)
const facts = { [ids[0]]: { cross_training_7d: { Ride: { count: 2, minutes: 90 } }, treadmill_7d: 1 }, [ids[1]]: { intervals_7d: 1, cross_training_7d: { Swim: { count: 1, minutes: 30 } } }, [ids[2]]: { race_upcoming: { name: 'x', km: 10, days_after: 1 } } };
const backedBy = { [ids[0]]: ['Mark'], [ids[1]]: ['Jo'] };

const B = (tm, t) => raceToBroadcast(tm, t);

test('the highlights clock: same race, monotone clock, quiet stretches jumped, the finale at its own pace, nothing mutated', () => {
  const before = JSON.stringify(plan);
  const hj = planHijinks({ racePlan: plan, runners, facts, backedBy, rng: 3 });
  const np = applyHijinks(plan, hj, { backedIds: Object.keys(backedBy) });
  assert.equal(JSON.stringify(plan), before, 'input plan untouched');
  assert.deepEqual(np.runners, plan.runners, 'runners (progress, officialS) untouched');
  assert.deepEqual(np.finishOrder, plan.finishOrder);
  const m = np.timeMap.map;
  assert.deepEqual(m[0], [0, 0]);
  for (let i = 1; i < m.length; i++) assert.ok(m[i][0] > m[i - 1][0] && m[i][1] > m[i - 1][1], 'monotone');
  assert.ok(np.timeMap.durationS <= RULES.maxDurationS + 10, `broadcast ${np.timeMap.durationS} s`);
  assert.ok(np.timeMap.cuts.length >= 2, 'quiet stretches are cut');
  const tHalf = Math.min(...plan.runners.map((r) => timeAtDistance(r.progress, 2500)));
  for (const h of hj) assert.ok(h.raceS.telegraph > tHalf + 10 || h.raceS.until < tHalf - 10, `${h.id} is clear of the halfway market`);
  const half = Math.min(...plan.runners.map((r) => timeAtDistance(r.progress, 2500)));
  assert.ok(!np.timeMap.cuts.some((c) => half > c.t0 - 1 && half < c.t1 + 1), 'halfway (the market) is always on air');
  // from 4500 m to the last finisher nothing is cut, and it runs at the plan's original finale pace
  const lead = Math.min(...plan.runners.map((r) => timeAtDistance(r.progress, 4500))), last = Math.max(...plan.runners.map((r) => r.officialS)), win = Math.min(...plan.runners.map((r) => r.officialS));
  for (const c of np.timeMap.cuts) {
    assert.ok(c.t1 > c.t0 && c.t1 <= lead + 2, `cut ${c.t0}-${c.t1} before the finale`);
    assert.ok(B(np.timeMap, c.t1) - B(np.timeMap, c.t0) < 0.2, 'a cut takes no time on air');
    for (const h of hj) assert.ok(c.t1 <= h.raceS.telegraph + 1 || c.t0 >= h.raceS.beat, `no cut through ${h.id}`);
  }
  const gagsLate = hj.some((h) => h.raceS.until > lead);
  if (!gagsLate) assert.ok(Math.abs((B(np.timeMap, win) - B(np.timeMap, lead + 2)) - (B(plan.timeMap, win) - B(plan.timeMap, lead + 2))) < 2, 'finale pace kept');
  assert.ok(B(np.timeMap, last) <= np.timeMap.durationS + 0.2);
  // every event is on the clock in race order, or flagged as off air
  assert.deepEqual(np.events.map((e) => e.type + e.raceS), plan.events.map((e) => e.type + e.raceS));
  for (const e of np.events) if (!e.offAir) assert.ok(Math.abs(e.broadcastS - B(np.timeMap, e.raceS)) < 0.05, `${e.type}@${e.raceS}`);
  for (const e of np.events) if (e.offAir) assert.ok(np.timeMap.cuts.some((c) => e.raceS > c.t0 - 1 && e.raceS < c.t1 + 1), 'off air = inside a cut');
});

test('planHijinks v2: real consequences, real training facts, spaced, the final battle clean', () => {
  const hj = planHijinks({ racePlan: plan, runners, facts, backedBy, rng: 3 });
  assert.deepEqual(hj, planHijinks({ racePlan: plan, runners, facts, backedBy, rng: 3 }), 'deterministic');
  assert.ok(hj.length >= 4 && hj.length <= RULES.max, `got ${hj.length}`);
  assert.equal(new Set(hj.map((h) => h.kind)).size, hj.length, 'one of each kind');
  const tFinal = Math.min(...plan.runners.map((r) => timeAtDistance(r.progress, 4480))); // top of the last Hill
  for (const h of hj) {
    const K = HIJINK_KINDS[h.kind]; assert.ok(K, h.kind);
    assert.ok(h.raceS.telegraph < h.raceS.at && h.raceS.at < h.raceS.beat && h.raceS.beat < h.raceS.until);
    assert.ok(h.warn && h.caption && h.line?.text && h.truth);
    if (K.fact) assert.ok(trainingFacts(facts[h.who])[K.fact], `${h.kind} without his own ${K.fact} fact`);
    if (h.consequence) {
      // the place really changes hands round the beat
      const pre = rankAt(plan.runners, h.raceS.beat - 6), post = rankAt(plan.runners, h.raceS.beat + 20);
      const other = h.consequence.other;
      if (h.consequence.type === 'lose') { assert.ok(pre.indexOf(h.who) < pre.indexOf(other) && post.indexOf(h.who) > post.indexOf(other), `${h.id} lose`); }
      else { assert.ok(pre.indexOf(h.who) > pre.indexOf(other) && post.indexOf(h.who) < post.indexOf(other), `${h.id} gain`); }
      // from the top of the last Hill: only THE moment (the deciding lead change, a backed runner in it)
      if (h.raceS.beat > tFinal) { assert.ok(h.finale && h.kind === 'lasso_reel', 'only the finale gag on the run-in'); assert.ok(backedBy[h.who] || backedBy[other]); assert.equal(post[0], h.who); }
      assert.equal(h.consequence.from, pre.indexOf(h.who) + 1); assert.equal(h.consequence.to, post.indexOf(h.who) + 1);
    }
    if (backedBy[h.who] && h.consequence) assert.ok(h.after?.text.includes(backedBy[h.who][0]), 'a money line for the backer');
    if (h.consequence) assert.ok(h.retort?.text && h.retort.speaker !== h.line.speaker, 'a retort from the other commentator');
  }
  // after easing the clock: telegraph -> gag -> beat -> end, in order, never overlapping, beats at 1x
  const np = applyHijinks(plan, hj);
  const H = np.hijinks;
  for (let i = 0; i < H.length; i++) {
    const h = H[i];
    assert.ok(h.telegraphAtBroadcastS < h.atBroadcastS && h.atBroadcastS < h.beatBroadcastS && h.beatBroadcastS < h.untilBroadcastS);
    if (i) assert.ok(h.telegraphAtBroadcastS >= H[i - 1].untilBroadcastS, 'no overlap');
    const rate = 1 / (raceToBroadcast(np.timeMap, h.raceS.beat + 0.5) - raceToBroadcast(np.timeMap, h.raceS.beat - 0.5));
    assert.ok(rate < 1.05, `${h.id} beat at real time (${rate.toFixed(2)}x)`);
  }
  assert.ok(np.timeMap.durationS <= RULES.maxDurationS + 10, `broadcast ${np.timeMap.durationS} s`);
});

test('trainingFacts reads only the counts / kinds (never names)', () => {
  const t = trainingFacts({ cross_training_7d: { Ride: { count: 3 } }, race_recent: { name: 'Some Half - 1:30', km: 21.1, days_before: 6 }, race_upcoming: { name: 'Big 10k', km: 10, days_after: 1 } });
  assert.ok(t.ride && t.half && t.raceTomorrow && !t.swim);
  assert.ok(!JSON.stringify(t).includes('Some Half') && !JSON.stringify(t).includes('Big 10k'));
});

test('planHijinks: nothing without a plan', () => {
  assert.deepEqual(planHijinks({}), []);
  assert.deepEqual(planHijinks({ racePlan: { runners: [] } }), []);
});

test('gags are spread out: never back to back, nobody picked on more than twice', () => {
  for (let rng = 1; rng <= 40; rng++) {
    const hj = planHijinks({ racePlan: plan, runners, facts, backedBy, rng }).slice().sort((a, b) => a.raceS.telegraph - b.raceS.telegraph);
    const n = {}; for (const h of hj) n[h.who] = (n[h.who] || 0) + 1;
    assert.ok(Math.max(...Object.values(n)) <= 2, `rng ${rng}: one runner gets ${JSON.stringify(n)}`);
    const np = applyHijinks(plan, hj, { backedIds: ids.slice(0, 2) });
    const L = np.hijinks.slice().sort((a, b) => a.telegraphAtBroadcastS - b.telegraphAtBroadcastS);
    for (let i = 1; i < L.length; i++) { const gap = L[i].telegraphAtBroadcastS - L[i - 1].untilBroadcastS; assert.ok(gap >= 6, `rng ${rng}: ${gap.toFixed(1)} s of racing between ${L[i - 1].kind} and ${L[i].kind}`); }
  }
});
