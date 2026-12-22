// The joke under every clue headline. Hand-written, dry and concrete; never a question with two silly halves.
// Rules: at most 10 words, true or obviously a joke, says nothing about how the race went, no dates, no names.
// kicksFor(candidate, facts) -> every kicker that fits this fact.
const sum = (a) => (a || []).reduce((s, x) => s + x, 0);

const K = {
  week_km: (f) => {
    const k = f.km_7d;
    if (k === 0) return ['The trainers were exactly where he left them.', 'Not one step. No regrets.', 'His legs thought he\'d retired.', 'He was busy. He wasn\'t.'];
    if (k < 12) return ['Some people do that before breakfast.', 'A trip to Tesco, in instalments.', 'The shoes were still warm from last month.', 'He\'d call that ticking over.'];
    if (k < 35) return ['A sensible week. Suspiciously sensible.', 'Enough to count. Not enough to brag.', 'Nobody writes songs about weeks like that.', 'Perfectly respectable. Next.'];
    if (k < 55) return ['The washing machine has seen things.', 'That is a lot of wet socks.', 'Proper week. He\'ll mention it at dinner.', 'The calves have asked for a meeting.'];
    return ['The postman covers less.', 'He does have other hobbies. Name one.', 'The physio knows his ringtone.', 'Shoes don\'t last long in that house.'];
  },
  week_rel: (f) => {
    const r = f.km_7d / f.baseline_weekly_km;
    if (r >= 1.95) return ['The knees were not consulted.', 'Somebody has signed up for something.', 'That\'s not a plan. That\'s a mood.', 'Nobody was chasing him. We checked.'];
    if (r >= 1.2) return ['Somebody bought new shoes.', 'Getting ideas, this one.', 'He\'s been leaving the house on purpose.'];
    if (r >= 0.8) return ['Beige. Dependable. Beige.', 'Nothing to report. Reported anyway.', 'If a week could be a digestive biscuit.'];
    if (r >= 0.35) return ['He\'ll call it a taper.', 'Something good must have been on telly.', 'The sofa had a strong week.'];
    return ['He called it a taper. It wasn\'t.', 'The trainers reported him missing.', 'He did wave at a runner once.'];
  },
  month_km: (f) => {
    const k = f.km_28d;
    if (k < 25) return ['A month. Read that again.', 'The shoes still look new.', 'There are buses that do that before nine.'];
    if (k < 90) return ['Fine. It\'s fine. It\'s a fine month.', 'Nobody\'s frightened. Nobody\'s laughing.', 'Ticking over, like a parked minicab.'];
    if (k < 160) return ['That\'s past Brighton and into the sea.', 'His socks have their own laundry day.', 'That is real work, that is.'];
    return ['Most people would get the train.', 'Somebody should check on those knees.', 'That\'s not a hobby. That\'s a commute.'];
  },
  consistency: (f) => {
    const w = f.runs_per_week_4w, tot = sum(w);
    if (tot <= 4) return ['He and running were seeing other people.', 'The calendar was mostly white space.', 'More rumour than routine.'];
    if (w[0] - w[3] >= 2 && w[0] >= w[1]) return ['Somebody\'s found a training plan.', 'Going up. He\'ll tell you about it.', 'That is a man building to something.'];
    if (w[3] - w[0] >= 2 && w[0] <= w[1]) return ['The enthusiasm has a slow puncture.', 'Going down. He\'ll say it\'s deliberate.', 'It started so well.'];
    if (tot <= 8) return ['When he fancied it, basically.', 'Roughly as often as the bins go out.', 'A runner, in the loosest sense.'];
    if (Math.max(...w) - Math.min(...w) <= 1) return ['You could set a clock by him.', 'Same again, every week. Lovely.', 'Like a bus timetable. A good one.'];
    return ['There\'s no pattern. We\'ve looked.', 'A plan drawn up by a pigeon.', 'He goes when the mood takes him.'];
  },
  long_run: (f) => {
    const L = f.longest_run_14d;
    if (L.km >= 18) return ['A long time alone with his thoughts.', 'He\'d have needed a sandwich.', 'Most people wouldn\'t drive that for a curry.', 'The bath afterwards had its own bath.'];
    if (L.km >= 9) return ['Long enough for one good podcast.', 'A decent trot. Nobody got a medal.', 'Far enough to regret the route.'];
    return ['Never once got properly lost.', 'He was always home for the kettle.', 'Short and sweet. Mostly short.'];
  },
  hard_session: (f) => {
    const e = f.hardest_7d.effort;
    if (e >= 250) return ['He went downstairs backwards for days.', 'That one left a mark.', 'There were noises. He won\'t discuss it.', 'The sofa took him in afterwards.'];
    if (e >= 110) return ['He earned a second breakfast.', 'Worked hard. Went home. Ached.', 'A proper puff, that.'];
    return ['He could have done it in jeans.', 'Barely enough to fog a window.', 'No shower required.'];
  },
  form: (f, c) => {
    if (/best recent form/.test(c.said)) return ['Quick lately. Annoyingly quick.', 'The one the others keep looking at.', 'On paper it\'s his to lose.'];
    if (/worst recent form/.test(c.said)) return ['Slow lately, and not secretly.', 'The others have all been quicker.', 'If he wins, somebody\'s owed an apology.'];
    if (/middling/.test(c.said)) return ['Not first. Not last. Not helpful.', 'The form guide shrugged.', 'A solid week for sitting on the fence.'];
    if (/hot streak/.test(c.said)) return ['He\'s found something. Hopefully his legs.', 'Going the right way, for once.'];
    if (/slowed down/.test(c.said)) return ['He doesn\'t like talking about it.', 'He\'ll have blamed the wind.'];
    return ['You never know which one turns up.', 'Good days, bad days, no warning.'];
  },
  rest: (f, c) => {
    if (/hadn't run for/.test(c.said)) return ['The legs had gone fully civilian.', 'Fresh. Possibly too fresh.', 'He\'d started taking the lift again.'];
    if (/took .* rest days/.test(c.said)) return ['Feet up. Both of them.', 'That\'s not rest, that\'s a holiday.', 'The sofa has his outline now.'];
    if (/only had/.test(c.said)) return ['He doesn\'t know how to sit down.', 'The sofa barely recognised him.', 'Somebody hide his trainers.'];
    return ['All very grown-up.', 'Textbook. Insufferable, but textbook.', 'That\'s what the magazines tell you to do.'];
  },
  day_before: (f) => {
    const list = f.day_before || [], runs = list.filter((a) => a.sport === 'Run'), k = sum(runs.map((a) => a.km));
    const o = list.find((a) => a.sport !== 'Run');
    if (runs.length && /raced/i.test(f._head || '')) return ['Two races, two days. Nobody stopped him.', 'The safety pins were still warm.', 'He\'d barely got the number off.'];
    if (k >= 7) return ['The day before! Who does that?', 'He couldn\'t wait one more sleep.', 'Then he set an alarm for this.'];
    if (k > 0) return ['Just checking they still worked.', 'A leg-loosener. His words.', 'A little trot round the block.'];
    if (o?.sport === 'Ride') return ['Different sport. Same legs.', 'So the legs had already had a go.', 'There was Lycra. We move on.'];
    if (o?.sport === 'Swim') return ['Turned up smelling faintly of chlorine.', 'Tired arms. Luckily he runs on legs.'];
    if (o?.sport === 'WeightTraining') return ['Something is going to be sore.', 'He\'ll be walking like a cowboy.', 'He took his time on the stairs.'];
    if (o) return ['Nobody asked. He\'ll tell you anyway.', 'It all counts. That\'s what he says.'];
    return ['Did nothing, and did it well.', 'His best session of the week.', 'Feet up. Telly on. Elite stuff.'];
  },
  warmup: (f) => {
    const k = f.warmup_km?.km ?? 0;
    if (k >= 8) return ['That\'s not a warm-up. That\'s a run.', 'He\'d done a morning\'s work by nine.', 'Everyone else was still finding a loo.'];
    if (k > 0) return ['Up and down past people, looking serious.', 'Jogged about looking important.', 'There may have been lunges.'];
    return ['The first kilometre counts as the warm-up.', 'Stone cold, like a Tuesday pasty.', 'Straight in. No messing about.'];
  },
  temp: (f) => (f.weather.temp_c >= 18
    ? ['Lovely for a picnic. He wasn\'t having one.', 'The man is mostly water. For now.', 'Somebody has sun cream in their eyes.']
    : ['Gloves on, shorts anyway. Men.', 'Even the geese had stayed in.', 'The barcode had gone brittle.']),
  wind: () => ['Carrier bags were overtaking people.', 'Several hats have not been seen since.', 'The finish flag was having a breakdown.'],
  damp: () => ['Puddles on the path. Puddles in the shoes.', 'He squelched.', 'The café floor never recovered.'],
  race_soon: (f) => {
    const d = f.race_upcoming.days_after;
    if (d <= 3) return ['So how hard is he really trying?', 'He says he\'s saving himself. Watch him.', 'The sensible thing was to stay in bed.'];
    if (d <= 16) return ['He\'s being very careful on kerbs.', 'Half his head is already there.', 'Don\'t cough near him.'];
    return ['There\'s a spreadsheet. There\'s always a spreadsheet.', 'Plenty of time. He\'s told everyone already.', 'He\'s started reading about porridge.'];
  },
  race_recent: (f) => (f.race_recent.days_before <= 8
    ? ['Still going down stairs sideways.', 'He might still be wearing the medal.', 'The legs haven\'t forgiven him yet.']
    : ['The medal is on show. Casually.', 'He\'s recovered. He still talks about it.', 'Ask him about it. Actually, don\'t.']),
  block: () => ['The plan is on the fridge.', 'The plan says take it easy. Ha.', 'Every meal is now called fuel.'],
  cross: (f, c) => (c.sport === 'AlpineSki' ? ['The knees would like a word.', 'Downhill only. The Hill goes up.'] : ['A man of many tracksuits.', 'It all counts. That\'s what he says.', 'He\'ll do anything except stretch.']),
};

const ANY = ['Make of that what you will.', 'Worth knowing. Probably.', 'We just read out what we\'re given.'];
export function kicksFor(cand, f, head = '') {
  if (cand.kicks) return cand.kicks; // field-relative (decisive) clues bring their own
  try { const l = K[cand.cat]?.({ ...f, _head: head }, cand); if (l?.length) return l; } catch { /* fall through */ }
  return ANY;
}
