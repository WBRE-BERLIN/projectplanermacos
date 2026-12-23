import { projectFinish, schedule } from './scheduler';
import type { Project, Task } from './types';

export interface RiskOptions {
  /** Number of runs asked for; fewer are made when the time budget runs out. */
  runs?: number;
  seed?: number;
  /** For tasks without an estimate of their own: shares of the duration, e.g. 0.1 and 0.25. */
  spread?: { minus: number; plus: number };
  /** 'pert' weighs the likely value more than the plain triangle does. */
  dist?: 'triangle' | 'pert';
  /** Milliseconds after which no further run starts; 0 = no limit. */
  budgetMs?: number;
}

export interface RiskResult {
  /** Runs actually made. */
  runs: number;
  asked: number;
  /** Project end of every run, ascending (day numbers). */
  ends: number[];
  /** End of the plan as it stands. */
  planEnd: number;
  p10: number;
  p50: number;
  p80: number;
  p90: number;
  /** Share of the runs that end on the plan end or earlier, 0..1. */
  onTime: number;
  bins: { from: number; to: number; count: number }[];
  /** Per task id: share of the runs in which it was critical, 0..1. */
  criticality: Map<number, number>;
  /** Tasks whose duration varied. */
  varied: number;
}

/** Small seeded generator (mulberry32): the same seed gives the same runs. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function triangle(u: number, a: number, m: number, b: number): number {
  if (b <= a) return m;
  const f = (m - a) / (b - a);
  return u < f ? a + Math.sqrt(u * (b - a) * (m - a)) : b - Math.sqrt((1 - u) * (b - a) * (b - m));
}

/** Beta-PERT, drawn as the mean of a few triangles would be too crude: uses two gamma draws. */
function pert(rand: () => number, a: number, m: number, b: number): number {
  if (b <= a) return m;
  const alpha = 1 + (4 * (m - a)) / (b - a);
  const beta = 1 + (4 * (b - m)) / (b - a);
  const x = gamma(rand, alpha);
  const y = gamma(rand, beta);
  return a + (x / (x + y)) * (b - a);
}

/** Marsaglia–Tsang; shape >= 1 here. */
function gamma(rand: () => number, k: number): number {
  const d = k - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      // Box–Muller
      x = Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = 1 - rand();
    if (Math.log(u) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
  }
}

/** The three values a task is drawn from, or undefined when its duration stays as it is. */
export function estimate(t: Task, spread?: { minus: number; plus: number }): { a: number; m: number; b: number } | undefined {
  if (t.summary || t.inactive || t.percent >= 100 || !(t.duration > 0)) return undefined;
  const m = t.duration;
  let a = t.optimistic;
  let b = t.pessimistic;
  if (a === undefined && b === undefined) {
    if (!spread) return undefined;
    a = m * (1 - Math.max(0, Math.min(1, spread.minus)));
    b = m * (1 + Math.max(0, spread.plus));
  }
  a = Math.min(m, Math.max(0, a ?? m));
  b = Math.max(m, b ?? m);
  return b - a < 1e-9 ? undefined : { a, m, b };
}

const pick = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];

/**
 * Monte Carlo over the durations: every run draws each open task between its optimistic and
 * pessimistic value and calculates the plan. Tasks vary independently of each other; links,
 * calendars, interruptions and delays stay as they are. Work already done is not drawn again.
 */
export function simulate(p: Project, o: RiskOptions = {}): RiskResult {
  const asked = Math.max(1, Math.round(o.runs ?? 500));
  const rand = rng(o.seed ?? 1);
  const budget = o.budgetMs ?? 1500;
  let base = schedule({ ...p, calcOff: false });
  if (base.fromFinish) {
    // scheduled backwards the end never moves; from the start it does, and that is the question
    const start = base.tasks.reduce((m, t) => (t.inactive ? m : Math.min(m, t.start)), Infinity);
    base = schedule({ ...base, fromFinish: false, start: Number.isFinite(start) ? start : base.start, startTime: undefined });
  }
  const planEnd = projectFinish(base);
  const est = base.tasks.map((t) => estimate(t, o.spread));
  const varied = est.filter(Boolean).length;
  const whole = base.tasks.map((t) => Number.isInteger(t.duration));
  const crit = new Map<number, number>();
  const ends: number[] = [];
  const t0 = Date.now();
  for (let run = 0; run < asked; run++) {
    if (budget && run >= 20 && Date.now() - t0 > budget) break;
    const tasks = base.tasks.map((t, i) => {
      const e = est[i];
      if (!e) return t;
      const drawn = o.dist === 'triangle' ? triangle(rand(), e.a, e.m, e.b) : pert(rand, e.a, e.m, e.b);
      // the share already done keeps its length
      const done = t.duration * Math.min(1, Math.max(0, t.percent / 100));
      const rest = t.duration - done;
      let d = done + (rest * drawn) / t.duration;
      d = whole[i] ? Math.max(1, Math.round(d)) : Math.max(0.01, Math.round(d * 100) / 100);
      if (d === t.duration) return t;
      if (t.segments?.length) {
        const f = d / t.duration;
        return { ...t, duration: d, segments: t.segments.map((s) => ({ ...s, duration: s.duration * f })) };
      }
      return { ...t, duration: d };
    });
    const done = schedule({ ...base, tasks });
    ends.push(projectFinish(done));
    for (const t of done.tasks) if (t.critical && !t.summary) crit.set(t.id, (crit.get(t.id) ?? 0) + 1);
    if (!varied) break; // nothing varies: one run tells it all
  }
  ends.sort((a, b) => a - b);
  const n = ends.length;
  const criticality = new Map<number, number>();
  for (const t of base.tasks) if (!t.summary) criticality.set(t.id, (crit.get(t.id) ?? 0) / n);
  // classes of whole days, at most 40 of them
  const lo = ends[0];
  const hi = ends[n - 1];
  const width = Math.max(1, Math.ceil((hi - lo + 1) / 40));
  const bins: RiskResult['bins'] = [];
  for (let from = lo; from <= hi; from += width) bins.push({ from, to: from + width - 1, count: 0 });
  for (const e of ends) bins[Math.floor((e - lo) / width)].count++;
  return {
    runs: n,
    asked,
    ends,
    planEnd,
    p10: pick(ends, 0.1),
    p50: pick(ends, 0.5),
    p80: pick(ends, 0.8),
    p90: pick(ends, 0.9),
    onTime: ends.filter((e) => e <= planEnd).length / n,
    bins,
    criticality,
    varied,
  };
}
