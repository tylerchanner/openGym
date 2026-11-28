/* Nutrition over time, next to body weight and training. Pure: the client hands in the days it
 * fetched and what it knows from openGym itself (weigh-ins, which days had a workout).
 *
 * Insights describe what happened together and never claim one caused the other: "protein
 * was higher in weeks your top sets went up" is a pattern in your log, not a finding. */
import { num, round } from './nutrients.js';

/** The targets for a day: the training-day set on a training day when targets are split. */
export function targetsFor(settings, dayType) {
  const t = settings || {};
  const base = t.mode === 'split' && dayType === 'training' ? t.training : t.rest;
  return base || {};
}

const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Least-squares slope of y over x, per unit of x. */
function slope(points) {
  if (points.length < 2) return null;
  const mx = mean(points.map(p => p.x)), my = mean(points.map(p => p.y));
  let n = 0, d = 0;
  for (const p of points) { n += (p.x - mx) * (p.y - my); d += (p.x - mx) ** 2; }
  return d ? n / d : null;
}
const dayNo = iso => Math.round(Date.parse(iso + 'T12:00:00Z') / 86400000);

/**
 * days: [{ date, totals, count }]  (diary.range; days with count 0 are unlogged, not zero-calorie)
 * opts: { targets (settings.targets), dayType: date -> 'training'|'rest', weights: [{ date, kg }] }
 */
export function summarize(days, { targets = {}, dayType = () => 'rest', weights = [] } = {}) {
  const logged = days.filter(d => d.count > 0 && d.totals?.kcal != null);
  const avg = k => round(mean(logged.map(d => d.totals[k]).filter(v => v != null)), 0);
  const split = type => {
    const ds = logged.filter(d => dayType(d.date) === type);
    return { days: ds.length, kcal: round(mean(ds.map(d => d.totals.kcal)), 0), protein: round(mean(ds.map(d => d.totals.protein).filter(v => v != null)), 0) };
  };
  // Protein consistency: logged days within 10 % of (or over) that day's protein target.
  const withTarget = logged.filter(d => num(targetsFor(targets, dayType(d.date)).protein) && d.totals.protein != null);
  const hits = withTarget.filter(d => d.totals.protein >= 0.9 * targetsFor(targets, dayType(d.date)).protein).length;
  const kcalOk = logged.filter(d => {
    const t = num(targetsFor(targets, dayType(d.date)).kcal);
    return t && Math.abs(d.totals.kcal - t) <= 0.1 * t;
  }).length;

  const w = (weights || []).filter(x => num(x.kg) && /^\d{4}-\d{2}-\d{2}$/.test(x.date || '')).sort((a, b) => a.date.localeCompare(b.date));
  const perDay = slope(w.map(x => ({ x: dayNo(x.date), y: x.kg })));

  // Weekly averages, Monday-started weeks, logged days only.
  const weeks = new Map();
  for (const d of logged) {
    const n = dayNo(d.date), monday = n - ((n + 3) % 7);  // day 0 (1970-01-01) was a Thursday
    const key = new Date(monday * 86400000).toISOString().slice(0, 10);
    if (!weeks.has(key)) weeks.set(key, []);
    weeks.get(key).push(d);
  }
  const weekly = [...weeks].sort(([a], [b]) => a.localeCompare(b)).map(([week, ds]) => ({
    week, days: ds.length, kcal: round(mean(ds.map(d => d.totals.kcal)), 0),
    protein: round(mean(ds.map(d => d.totals.protein).filter(v => v != null)), 0)
  }));

  return {
    loggedDays: logged.length, totalDays: days.length,
    average: { kcal: avg('kcal'), protein: avg('protein'), carbs: avg('carbs'), fat: avg('fat'), fibre: avg('fibre') },
    training: split('training'), rest: split('rest'),
    protein: { daysWithTarget: withTarget.length, hit: hits, rate: withTarget.length ? round(hits / withTarget.length, 2) : null },
    kcalOnTarget: logged.length ? round(kcalOk / logged.length, 2) : null,
    weight: w.length ? { first: w[0], last: w[w.length - 1], perWeek: perDay == null ? null : round(perDay * 7, 2), points: w.length } : null,
    weekly
  };
}

/** Plain sentences about the summary. Correlation words only, and only with enough data. */
export function insights(s) {
  const out = [];
  if (s.loggedDays < 5) return [`Log a few more days to see patterns (${s.loggedDays} so far).`];
  if (s.protein.rate != null) out.push(`You reached your protein target on ${s.protein.hit} of ${s.protein.daysWithTarget} logged days.`);
  if (s.training.days >= 3 && s.rest.days >= 3 && s.training.kcal != null && s.rest.kcal != null) {
    const d = s.training.kcal - s.rest.kcal;
    out.push(Math.abs(d) < 50 ? 'You ate about the same on training and rest days.'
      : `You ate about ${Math.abs(d)} kcal ${d > 0 ? 'more' : 'less'} on training days than on rest days.`);
  }
  if (s.weight?.perWeek != null && s.weight.points >= 4) {
    const r = s.weight.perWeek;
    out.push(Math.abs(r) < 0.1 ? 'Your weight has been roughly stable over this period.'
      : `Your weight trend is ${r > 0 ? 'up' : 'down'} about ${Math.abs(r)} kg a week over this period.`);
    if (s.average.kcal != null && s.loggedDays >= 14) out.push(`At an average of ${s.average.kcal} kcal on logged days. Days you did not log are not counted, so the average can read low.`);
  }
  return out;
}

/** Days a workout was logged, from openGym's own S.workouts (each carries its ISO day as `d`). */
export const workoutDates = workouts => new Set((workouts || []).map(w => (typeof w?.d === 'string' ? w.d.slice(0, 10) : null)).filter(Boolean));
