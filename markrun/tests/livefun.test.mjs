// The live show on top of a race: UH OH calls, the roar, pranks. Real rounds from the real history, no network, no TV.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.MARKRUN_ROUND_SOURCE = 'fixture';
const { Game, newSessionState } = await import('../server/net/game.mjs');
const rounds = await import('../server/net/roundsource.mjs');
const { CALL_PP, ROAR_PP, PRANKS, prankHand, rivalOf, mainPick, dressRunners, planLiveFun } = await import('../server/game/livefun.mjs');
const { createRound } = await import('../server/game/round.mjs');
const { historyDb } = await import('../server/db.mjs');
const { DatabaseSync } = await import('node:sqlite');

async function inRace({ clock, pranks } = {}) {
  const g = new Game({ state: newSessionState(), rounds, timeScale: 1000 });
  if (clock) g.now = () => clock.t;
  const a = await g.join({ name: 'Ann', avatar: { emoji: '🦖', colour: '#2f8cff' } });
  const b = await g.join({ name: 'Bo', avatar: { emoji: '🦄', colour: '#ff6fb5' } });
  await g.start();
  const rid = g.s.round.public.roundId;
  await g.introDone(rid);
  const ids = g.s.round.public.runners.map((r) => r.id);
  await pranks?.(g, a, b, rid);
  await g.lock(a.id, [{ type: 'win', runnerId: ids[0], stake: 100 }]); await g.lock(b.id, [{ type: 'win', runnerId: ids[1], stake: 100 }]);
  await g.revealDone(rid);
  assert.equal(g.s.phase, 'RACE');
  return { g, a, b, rid, ids };
}
const stub = (g, outcome = 'yes') => { g.s.round.racePlan.hijinks = [{ id: 'h1', who: g.s.round.public.runners[0].id, lean: 'lose', kind: 'banana', call: { from: 2, to: outcome === 'yes' ? 3 : 2, outcome } }]; };

test('a call: opens once, pays only the right answer, cannot be answered late, never tells a phone the outcome early', async () => {
  const clock = { t: 1_000_000 };
  const { g, a, b, rid } = await inRace({ clock });
  stub(g);
  await g.callOpen(rid, 'nope', 5000); assert.equal(g.s.calls.open, null, 'unknown hijink');
  await g.callOpen(rid, 'h1', 5000);
  assert.ok(g.s.calls.open);
  assert.ok(!JSON.stringify(g.phoneView(a.id)).includes('"outcome"'), 'the phone does not hold the answer');
  await g.callAnswer(a.id, 'h1', 'no'); await g.callAnswer(a.id, 'h1', 'yes'); // changing your mind is fine
  await g.callAnswer(b.id, 'h1', 'no');
  await g.callResolve(rid, 'h1'); assert.ok(g.s.calls.open, 'the TV cannot settle it before the window has closed');
  clock.t += 6000;
  await g.callAnswer(b.id, 'h1', 'yes'); // too late
  await g.callResolve(rid, 'h1');
  assert.equal(g.s.calls.open, null);
  assert.deepEqual(g.s.calls.log[0].won, { [a.id]: CALL_PP });
  assert.equal(g.s.bonus[a.id].calls ?? g.s.bonus[a.id], CALL_PP); assert.ok(!(g.s.bonus[b.id]?.calls > 0));
  await g.callOpen(rid, 'h1', 5000); assert.equal(g.s.calls.open, null, 'never asked twice');
  g.dispose();
});

test('the roar: fastest thumb wins, superhuman tapping is capped, a tie pays nobody', async () => {
  const clock = { t: 1_000_000 };
  const { g, a, b, rid } = await inRace({ clock });
  await g.roarOpen(rid);
  for (let i = 0; i < 5; i++) { clock.t += 1000; g.roar(a.id, 9); g.roar(b.id, 100000); }
  assert.ok(g.s.roar.taps[b.id] <= 5 * 15 + 6, `capped: ${g.s.roar.taps[b.id]}`);
  await g.roarClose(rid);
  assert.equal(g.s.roar.winnerId, b.id); assert.equal(g.s.roar.pp, ROAR_PP);
  const was = g.s.roar.taps[a.id]; clock.t += 1000; g.roar(a.id, 5); assert.equal(g.s.roar.taps[a.id], was, 'closed means closed');
  await g.roarOpen(rid); assert.equal(g.s.roar.open, false, 'one roar a race');
  g.dispose();
  const t2 = { t: 5_000_000 }, m = await inRace({ clock: t2 });
  await m.g.roarOpen(m.rid); t2.t += 1000; m.g.roar(m.a.id, 8); m.g.roar(m.b.id, 8); await m.g.roarClose(m.rid);
  assert.equal(m.g.s.roar.winnerId, null);
  m.g.dispose();
});

test('extras are banked with the round, itemised, and add up', async () => {
  const clock = { t: 1_000_000 };
  const { g, a, rid } = await inRace({ clock });
  stub(g);
  await g.callOpen(rid, 'h1', 5000); await g.callAnswer(a.id, 'h1', 'yes'); clock.t += 6000; await g.callResolve(rid, 'h1');
  await g.roarOpen(rid); clock.t += 1000; g.roar(a.id, 9); await g.roarClose(rid);
  await g.raceDone(rid);
  while (g.s.phase === 'RESULTS') await g.advance('RESULTS');
  const pay = g.s.results.payouts[a.id];
  assert.equal(pay.extras.reduce((s, x) => s + x.amount, 0), CALL_PP + ROAR_PP);
  const betsNet = pay.bets.reduce((s, x) => s + x.returned - x.stake, 0);
  assert.equal(g.player(a.id).score, betsNet + CALL_PP + ROAR_PP);
  g.dispose();
});

test('pranks: four dealt per player, only those can be played, they land on the rival\'s main pick and stay secret until the bets are in', async () => {
  const { g, a, b, ids } = await inRace({ pranks: async (g, a, b, rid) => {
    const hand = prankHand(rid, a.id); assert.equal(new Set(hand.map((p) => p.id)).size, 4);
    const notMine = PRANKS.find((p) => !hand.some((h) => h.id === p.id));
    await g.setPrank(a.id, notMine.id); assert.equal(g.s.pranks?.[a.id], undefined, 'not in your hand');
    await g.setPrank(a.id, hand[2].id);
    assert.equal(g.phoneView(a.id).me.prank.picked, hand[2].id);
    assert.equal(JSON.stringify(g.phoneView(b.id)).includes(`"picked":"${hand[2].id}"`), false, 'the victim is not told');
  } });
  assert.equal(g.s.costumes[ids[1]][0].by, 'Ann'); assert.equal(g.s.costumes[ids[1]][0].kind, g.s.pranks[a.id]);
  assert.equal(g.s.costumes[ids[0]][0].by, 'Bo', 'no choice: one is dealt');
  assert.equal(mainPick([{ type: 'win', runnerId: 'r1', stake: 50 }, { type: 'win', runnerId: 'r2', stake: 90 }]), 'r2');
  assert.equal(rivalOf([{ id: 'x' }], 'x'), null);
  assert.deepEqual(dressRunners('q', [{ id: 'x', name: 'X' }], { x: [] }), {});
  void b; g.dispose();
});

test('planLiveFun over 40 real rounds: official times untouched, every call has a true answer and room to answer it', async () => {
  const hist = historyDb(), P = [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bo' }];
  let calls = 0, yes = 0;
  for (let s = 1; s <= 40; s++) {
    const r = createRound({ hist, sess: new DatabaseSync(':memory:'), players: P, roundNumber: 1, settings: { sessionId: `lf${s}` }, rng: 9000 + s });
    const before = r.racePlan.runners.map((x) => [x.id, x.officialS, x.progress.join()].join('|')).join('/'), order = r.racePlan.finishOrder.join();
    const ids = r.public.runners.map((x) => x.id);
    const np = planLiveFun(r, { p1: [{ type: 'win', runnerId: ids[s % 5], stake: 100 }], p2: [{ type: 'win', runnerId: ids[(s + 2) % 5], stake: 100 }] }, P, s);
    assert.equal(np.runners.map((x) => [x.id, x.officialS, x.progress.join()].join('|')).join('/'), before, 'hijinks never move a runner');
    assert.equal(np.finishOrder.join(), order);
    for (const h of np.hijinks) {
      if (!h.call) continue;
      calls++; if (h.call.outcome === 'yes') yes++;
      assert.equal(h.call.outcome === 'yes', h.lean === 'lose' ? h.call.to > h.call.from : h.call.to < h.call.from);
      assert.ok(h.beatBroadcastS - h.telegraphAtBroadcastS >= 4, `${h.kind}: only ${h.beatBroadcastS - h.telegraphAtBroadcastS}s to answer`);
    }
  }
  assert.ok(calls / 40 >= 3, `calls per race ${calls / 40}`);
  assert.ok(yes / calls > 0.35 && yes / calls < 0.8, `"yes" share ${yes / calls}: always answering the same must not be a strategy`);
});
