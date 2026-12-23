import { describe, expect, it } from 'vitest';
import { projectFinish, schedule } from '../src/core/scheduler';
import { estimate, rng, simulate } from '../src/core/risk';
import { hoaiTemplate } from '../src/core/templates';

describe('schedule risk', () => {
  const p = hoaiTemplate();

  it('repeats itself with the same seed', () => {
    const a = simulate(p, { runs: 40, seed: 7, spread: { minus: 0.1, plus: 0.3 }, budgetMs: 0 });
    const b = simulate(p, { runs: 40, seed: 7, spread: { minus: 0.1, plus: 0.3 }, budgetMs: 0 });
    expect(a.ends).toEqual(b.ends);
    expect(a.runs).toBe(40);
    expect(rng(3)()).toBe(rng(3)());
  });

  it('ends on the plan end when nothing varies', () => {
    const r = simulate(p, { runs: 30, budgetMs: 0 });
    expect(r.varied).toBe(0);
    expect(new Set(r.ends)).toEqual(new Set([projectFinish(p)]));
    expect(r.onTime).toBe(1);
    expect(r.planEnd).toBe(projectFinish(p));
  });

  it('orders the percentiles and moves the end out when tasks can only get longer', () => {
    for (const dist of ['pert', 'triangle'] as const) {
      const r = simulate(p, { runs: 80, seed: 2, spread: { minus: 0, plus: 0.5 }, dist, budgetMs: 0 });
      expect(r.p10).toBeLessThanOrEqual(r.p50);
      expect(r.p50).toBeLessThanOrEqual(r.p80);
      expect(r.p80).toBeLessThanOrEqual(r.p90);
      expect(r.ends[0]).toBeGreaterThanOrEqual(r.planEnd);
      expect(r.p80).toBeGreaterThan(r.planEnd);
      expect(r.bins.reduce((s, b) => s + b.count, 0)).toBe(r.runs);
    }
  });

  it('keeps the criticality between 0 and 1', () => {
    const r = simulate(p, { runs: 40, seed: 5, spread: { minus: 0.2, plus: 0.4 }, budgetMs: 0 });
    const values = [...r.criticality.values()];
    expect(values.length).toBeGreaterThan(0);
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(Math.max(...values)).toBeGreaterThan(0);
  });

  it('takes an own estimate before the general spread and leaves finished tasks alone', () => {
    const t = p.tasks.find((x) => !x.summary && x.duration >= 10)!;
    expect(estimate({ ...t, optimistic: t.duration - 2, pessimistic: t.duration + 8 }, { minus: 0.5, plus: 0.5 })).toEqual({ a: t.duration - 2, m: t.duration, b: t.duration + 8 });
    expect(estimate({ ...t, percent: 100 }, { minus: 0.1, plus: 0.1 })).toBeUndefined();
    expect(estimate(t)).toBeUndefined();
  });

  it('also varies the end of a plan that is scheduled from its finish', () => {
    const back = schedule({ ...p, fromFinish: true, finish: projectFinish(p) });
    const r = simulate(back, { runs: 40, seed: 2, spread: { minus: 0, plus: 0.5 }, budgetMs: 0 });
    expect(r.p80).toBeGreaterThan(r.planEnd);
  });
});
