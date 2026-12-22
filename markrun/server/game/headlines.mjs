// Declutter layer: every clue = a punchy TRUE `headline` (<= 8 words) + a small `kicker` (<= 10 words, the joke: kickers.mjs).
// Headlines are rebuilt from the facts (never from free text), so they can't drift from the truth.
import { km, words, raceType, isRaceName, isIntervalName, aOrAn, cap } from './text.mjs';

export const wc = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
export const MAX_HEAD = 8, MAX_KICK = 10;
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const sum = (a) => (a || []).reduce((s, x) => s + x, 0);
const daysB = (d) => (d === 1 ? 'the day before' : `${words(d)} days before`);

// cand: the generator candidate (cat, said, ...); f: facts of the run
export function headlineFor(cand, f) {
  const c = cand.cat;
  if (cand.head) return cand.head; // field-relative (decisive) clues build their headline from the field's facts
  if (c === 'week_km') return f.km_7d === 0 ? 'No running at all that week' : `Ran ${km(f.km_7d)} km the week before`;
  if (c === 'week_rel') {
    const r = f.km_7d / f.baseline_weekly_km, pct = Math.round(Math.abs(r - 1) * 100 / 5) * 5;
    if (r >= 1.95) { const x = Math.round(r * 10) / 10; return x === 2 ? 'Ran double his usual week' : x === 3 ? 'Ran triple his usual week' : `Ran ${x} times his usual week`; }
    if (r >= 1.2) return `Ran about ${pct}% more than usual`;
    if (r >= 0.8) return 'A perfectly normal week for him';
    if (r >= 0.35) return `Ran about ${pct}% less than usual`;
    return 'Barely ran compared to his usual week';
  }
  if (c === 'month_km') return `Ran ${km(f.km_28d)} km in four weeks`;
  if (c === 'consistency') {
    const w = f.runs_per_week_4w, n = sum(w), chron = [...w].reverse().join(', ');
    if (n <= 4) return n === 0 ? 'No runs at all in four weeks' : `Only ${words(n)} ${n === 1 ? 'run' : 'runs'} in four weeks`;
    if (w[0] - w[3] >= 2 && w[0] >= w[1]) return `Weekly runs, rising: ${chron}`;
    if (w[3] - w[0] >= 2 && w[0] <= w[1]) return `Weekly runs, dropping: ${chron}`;
    return w.every((x) => x === w[0]) ? `${cap(words(w[0]))} runs a week, every single week` : `${n} runs in the last four weeks`;
  }
  if (c === 'long_run') {
    const L = f.longest_run_14d;
    return L.km >= 9 ? `Long run of ${km(L.km)} km, ${daysB(L.days_before)}` : `Never ran past ${km(L.km)} km all fortnight`;
  }
  if (c === 'hard_session') {
    const H = f.hardest_7d;
    if (H.effort < 110) return 'Took it very easy that week';
    const what = H.sport !== 'Run' ? `${H.sport === 'Ride' ? 'bike' : H.sport === 'WeightTraining' ? 'gym' : H.sport.toLowerCase()} session` : isRaceName(H.name) ? raceType(H.km, H.name) : isIntervalName(H.name) ? 'speed session' : `${km(H.km)} km run`;
    const h = `${H.effort >= 250 ? 'Brutal' : 'Hard'} ${what} ${daysB(H.days_before)}`;
    return wc(h) <= MAX_HEAD ? h : `${H.effort >= 250 ? 'Brutal' : 'Hard'} session ${daysB(H.days_before)}`;
  }
  if (c === 'form') {
    const n = f.recent_finsbury_form?.length || 0;
    if (/best recent form/.test(cand.said)) return 'Best recent Finsbury form in this field';
    if (/worst recent form/.test(cand.said)) return 'Worst recent Finsbury form in this field';
    if (/middling/.test(cand.said)) return 'Mid-table on recent form';
    if (/hot streak/.test(cand.said)) return `Last visit: his quickest of ${words(n)}`;
    if (/slowed down/.test(cand.said)) return `Last visit: his slowest of ${words(n)}`;
    return 'Recent times all over the place';
  }
  if (c === 'rest') {
    const d = f.days_since_last_run, r = f.rest_days_7d;
    if (/hadn't run for/.test(cand.said)) return `Hadn't run for ${d} days`;
    if (/took .* rest days/.test(cand.said)) return `${cap(words(r))} rest days in the week before`;
    if (/only had/.test(cand.said)) return `Only ${words(r)} rest days all week`;
    return `${cap(words(f.runs_7d))} runs in the week before`;
  }
  if (c === 'day_before') {
    const list = f.day_before || [];
    const runs = list.filter((a) => a.sport === 'Run');
    const race = runs.find((a) => isRaceName(a.name));
    const runKm = sum(runs.map((a) => a.km));
    if (race) { const t = raceType(race.km, race.name); return `Raced ${t === 'mile race' ? 'a mile' : aOrAn(t)} the day before`; }
    if (runKm >= 7) return `Ran ${km(runKm)} km the day before`;
    if (runKm > 0) return `Jogged ${km(runKm)} km the day before`;
    const o = list.find((a) => a.sport !== 'Run');
    if (o?.sport === 'Ride') return `Cycled ${km(sum(list.filter((a) => a.sport === 'Ride').map((a) => a.km)))} km the day before`;
    if (o?.sport === 'Swim') return 'Went for a swim the day before';
    if (o?.sport === 'WeightTraining') return 'Lifted weights the day before';
    if (o) return 'Cross-training the day before';
    return 'Did nothing at all the day before';
  }
  if (c === 'warmup') { const w = f.warmup_km?.km ?? 0; return w > 0 ? `Ran ${km(w)} km to warm up` : 'Didn\'t warm up at all'; }
  if (c === 'temp') return `It was ${Math.round(f.weather.temp_c)}°C on the start line`;
  if (c === 'wind') {
    const w = f.weather, g = w.gust_kmh, s = Math.round(w.wind_kmh);
    if ((g != null && g >= 38) || s >= 25) return `Gusts of ${Math.round(g ?? s)} km/h that morning`;
    if (s <= 5) return 'Barely a breath of wind';
    return `A ${s} km/h breeze`;
  }
  if (c === 'damp') {
    const w = f.weather;
    return w.prcp_mm != null && w.prcp_mm >= 0.2 ? `Raining on the start line` : `${Math.round(w.rhum)}% humidity at the start`;
  }
  if (c === 'race_soon') {
    const R = f.race_upcoming, a = aOrAn(raceType(R.km, R.name)), d = R.days_after;
    return d === 1 ? `Racing ${a} the very next day` : d <= 3 ? `Racing ${a} in ${words(d)} days` : `${cap(a)} coming up in ${words(d)} days`;
  }
  if (c === 'race_recent') { const R = f.race_recent; const t = raceType(R.km, R.name); return `${/race$/.test(t) ? 'Ran' : 'Raced'} ${aOrAn(t)} ${daysB(R.days_before)}`; }
  if (c === 'block') {
    const B = f.training_block;
    const t = /marathon/i.test(B.target) && !/half/i.test(B.target) ? 'marathon' : /half/i.test(B.target) ? 'half marathon' : 'big race';
    return `${cap(words(B.weeks_to))} weeks out from ${aOrAn(t)}`;
  }
  if (c === 'cross') {
    const X = Object.entries(f.cross_training_7d || {});
    if (!X.length) return 'No cross-training at all that week';
    const [s, { count, minutes }] = X.find(([k]) => cand.text.toLowerCase().includes({ Ride: 'bike', Swim: 'swam', WeightTraining: 'weights', Yoga: 'yoga', AlpineSki: 'ski', Elliptical: 'cross-trainer', Workout: 'workout' }[k] || '\u0000')) || X[0];
    if (s === 'Ride') return count > 1 ? `${minutes} minutes on the bike that week` : `A ${minutes}-minute bike ride that week`;
    if (s === 'Swim') return `Swam for ${minutes} minutes that week`;
    if (s === 'WeightTraining') return `${minutes} minutes of weights that week`;
    if (s === 'Yoga') return `${minutes} minutes of yoga that week`;
    if (s === 'AlpineSki') return 'Went skiing that week';
    if (s === 'Elliptical') return `${minutes} minutes on a cross-trainer`;
    return `${minutes} minutes of cross-training that week`;
  }
  return cand.text.split(/(?<=[.!?])\s+/)[0];
}

// text for TTS / back-compat: headline + full stop (if it has no closing punctuation) + kicker
export const joinClue = (headline, kicker) => `${headline}${/[.!?:"]$/.test(headline) ? '' : '.'} ${kicker}`;
