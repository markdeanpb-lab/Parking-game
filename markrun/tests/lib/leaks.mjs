// 2000 generated rounds, split over four files so the runner can check them at the same time (leaks-1 .. leaks-4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { historyDb } from '../../server/db.mjs';
import { createRound, betReactionLines, betRevealOrder } from '../../server/game/round.mjs';
import { checkText, checkRound, leakContext } from '../../server/game/leak.mjs';
import { loadData } from '../../server/game/data.mjs';
import { countWords } from '../../server/game/text.mjs';

const hist = historyDb();
const P2 = [{ id: 'p1', name: 'Alice' }, { id: 'p2', name: 'Bob' }];
const freshSess = () => new DatabaseSync(':memory:');
const N = 500;

export function leakShard(shard) {
  test(`no leaks in ${N} generated rounds, part ${shard} of 4 (clues, names, intros, odds, matchups)`, () => {
    let rounds = 0;
    const problems = [];
    for (let s = (shard - 1) * 63; rounds < N; s++) {
      const sess = freshSess();
      for (let k = 1; k <= 8 && rounds < N; k++, rounds++) {
        const r = createRound({ hist, sess, players: P2, roundNumber: k, settings: { sessionId: `leak${s}`, selectTries: 10, wildcardRate: 0.3, funfairRate: 0.3, alternatives: 2 }, rng: 9000 + s * 10 + k });
        const ctx = { ...leakContext(Object.values(r.hidden.perfs)), raceWords: loadData(hist).raceWords, nicknames: r.public.runners.flatMap((x) => [x.nickname, x.shortName]) };
        if (r.hidden.leaks.length) problems.push(...r.hidden.leaks.map((l) => JSON.stringify(l)));
        problems.push(...checkRound(r, ctx));
        // declutter: every clue is a <= 8-word headline + a <= 10-word kicker, and text = headline + ' ' + kicker
        for (const c of [...r.public.runners.map((x) => x.publicClue), ...Object.values(r.private).flat()]) {
          if (!(c.headline && c.kicker)) problems.push(`missing headline/kicker: ${c.text}`);
          else {
            if (countWords(c.headline) > 8) problems.push(`headline > 8 words: ${c.headline}`);
            if (countWords(c.kicker) > 10) problems.push(`kicker > 10 words: ${c.kicker}`);
            if (c.text !== `${c.headline}${/[.!?:"]$/.test(c.headline) ? '' : '.'} ${c.kicker}`) problems.push(`text mismatch: ${c.text}`);
          }
        }
        // props: the funfair side bet exists only in The Funfair Stakes
        for (const pr of r.public.props || []) {
          if (r.public.theme.key !== 'funfair') problems.push('side bet offered outside The Funfair Stakes');
          if (pr.id !== 'funfair') problems.push(`unknown prop ${pr.id}`);
        }
        if (r.public.matchups.length !== 1) problems.push(`matchups: ${r.public.matchups.length}`);
        // the betting-phase commentary must be clean too
        problems.push(...betReactionLines(r, { p1: [{ type: 'win', runnerId: 'r1', stake: 300 }], p2: [] }, P2).flatMap((l) => checkText(l.text, ctx)));
        problems.push(...betRevealOrder(r, { p1: [{ type: 'win', runnerId: 'r2', stake: 300 }, { type: 'prop', propId: 'funfair', pick: 'yes', stake: 10 }], p2: [{ type: 'h2h', matchupId: 'm1', pick: r.public.matchups[0].a, stake: 20 }] }, { p1: 1000, p2: 1000 }, P2)
          .flatMap((x) => checkText(x.line.text, ctx, { allowFunfair: true })));
        if (problems.length > 5) break;
      }
      if (problems.length > 5) break;
    }
    assert.deepEqual(problems, []);
    assert.equal(rounds, N);
  });
}
