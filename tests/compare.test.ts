import { describe, expect, it } from 'vitest';
import { getCal } from '../src/core/calendar';
import { cashflow, diffTasks, rescheduleRemaining, stoerungsReport, summarize, trendData, updateProgress, wegZeit } from '../src/core/compare';
import { day, fmt } from '../src/core/dates';
import { addTerminstand, blankTask, newProject, updateTask } from '../src/core/ops';
import { schedule, workParts } from '../src/core/scheduler';
import type { Project, Task } from '../src/core/types';

// Monday 5 April 2027; no holidays in Berlin until 1 May
function proj(tasks: Partial<Task>[], start = day(2027, 4, 5)): Project {
  const p = newProject('Test');
  p.start = start;
  p.tasks = tasks.map((t, i) => ({ ...blankTask(i + 1, 1, start), ...t }));
  p.nextId = tasks.length + 1;
  return schedule(p);
}
const fs = (pred: number) => [{ pred, type: 'FS' as const, lag: 0 }];

describe('comparing states', () => {
  it('lists new, dropped, moved and renamed tasks', () => {
    const a = proj([{ name: 'A', duration: 5 }, { name: 'B', duration: 3, preds: fs(1) }, { name: 'C', duration: 1 }]);
    let b = updateTask(a, 1, { duration: 7 });
    b = updateTask(b, 3, { name: 'C neu' });
    b = schedule({ ...b, tasks: [...b.tasks.filter((t) => t.id !== 3), b.tasks[2], { ...blankTask(9, 1, b.start), name: 'D' }] });
    const cal = getCal(a.calendar);
    const ch = diffTasks(a.tasks, b.tasks, cal);
    const of = (id: number) => ch.find((c) => c.id === id)!;
    expect(of(1).kinds).toEqual(['verschoben', 'dauer']);
    expect(of(1).durationDelta).toBe(2);
    expect(of(2).kinds).toEqual(['verschoben']);
    expect(of(2).startDelta).toBe(2);
    expect(of(2).finishDelta).toBe(2);
    expect(of(3).kinds).toEqual(['umbenannt']);
    expect(of(9).kinds).toEqual(['neu']);
    const gone = diffTasks(a.tasks, b.tasks.filter((t) => t.id !== 2), cal);
    expect(gone[gone.length - 1].kinds).toEqual(['entfallen']);
    const s = summarize(ch, a.tasks, b.tasks, cal);
    expect(s.counts.verschoben).toBe(2);
    expect(s.counts.neu).toBe(1);
    expect(s.endDelta).toBe(2);
    expect(s.largest?.finishDelta).toBe(2);
    // two files: ids differ, names match
    const other = b.tasks.map((t) => ({ ...t, id: t.id + 100 }));
    const byName = diffTasks(a.tasks, other, cal, true);
    expect(byName.find((c) => c.name === 'B')?.kinds).toEqual(['verschoben']);
    expect(byName.filter((c) => c.kinds[0] === 'neu').map((c) => c.name).sort()).toEqual(['C neu', 'D']);
  });
  it('collects milestone dates over the saved states', () => {
    let p = proj([{ name: 'A', duration: 5 }, { name: 'Fertig', duration: 0, preds: fs(1) }]);
    p = addTerminstand(p, 'Stand 1');
    p.terminstaende[0].created = '2027-04-01T08:00:00.000Z';
    const first = p.tasks[1].finish;
    p = { ...updateTask(p, 1, { duration: 8 }), statusDate: day(2027, 4, 20) };
    const t = trendData(p);
    expect(t.reports.map((r) => r.label)).toEqual(['Stand 1', 'Aktuell']);
    expect(t.reports[0].day).toBe(day(2027, 4, 1));
    expect(t.reports[1].day).toBe(day(2027, 4, 20));
    expect(t.series).toHaveLength(1);
    expect(t.series[0].points).toEqual([first, p.tasks[1].finish]);
  });
});

describe('cash flow and way-time', () => {
  it('spreads amounts over working days and months', () => {
    // 26 April to 7 May 2027: 5 working days in April, 5 in May (1 May is a Saturday)
    const p = proj([
      { name: 'A', duration: 10, cost: 10000, gewerk: 'Rohbau' },
      { name: 'Zahlung', duration: 0, cost: 2500, constraint: 'SNET', constraintDate: day(2027, 7, 1) },
    ], day(2027, 4, 26));
    const c = cashflow(p);
    expect(c.total).toBe(12500);
    expect(c.months.map((m) => `${m.m}/${m.y}`)).toEqual(['4/2027', '5/2027', '6/2027', '7/2027']);
    expect(c.months.map((m) => Math.round(m.amount))).toEqual([5000, 5000, 0, 2500]);
    expect(c.months[3].cumulative).toBeCloseTo(12500);
    expect(c.byGewerk[0]).toEqual({ gewerk: 'Rohbau', amount: 10000 });
  });
  it('orders trades through the areas', () => {
    const p = { ...proj([
      { name: 'Rohbau OG', duration: 5, gewerk: 'Rohbau', bereich: 'OG', preds: fs(2) },
      { name: 'Rohbau EG', duration: 5, gewerk: 'Rohbau', bereich: 'EG' },
      { name: 'ohne', duration: 1 },
    ]), bereiche: ['EG', 'OG', 'DG'] };
    const w = wegZeit(p);
    expect(w.bereiche).toEqual(['EG', 'OG']);
    expect(w.lines).toHaveLength(1);
    expect(w.lines[0].segments.map((s) => s.bereich)).toEqual([0, 1]);
  });
});

describe('disturbances and progress', () => {
  it('measures what a disturbance costs at the end', () => {
    const p = proj([
      { name: 'A', duration: 5, stoerungen: [{ id: 1, date: day(2027, 4, 6), text: 'Baugrund', days: 3 }] },
      { name: 'B', duration: 2, preds: fs(1) },
      { name: 'C', duration: 3, stoerungen: [{ id: 1, date: day(2027, 4, 5), text: 'Regen', days: 1 }] },
    ]);
    const r = stoerungsReport(p);
    expect(r.rows.map((x) => [x.taskName, x.endDelta])).toEqual([['C', 0], ['A', 3]]);
    expect(r.totalDelta).toBe(3);
  });
  it('reports work as done up to the status date', () => {
    const p = proj([{ name: 'A', duration: 3 }, { name: 'B', duration: 10, preds: fs(1) }, { name: 'C', duration: 2, preds: fs(2) }]);
    // A: Mon–Wed, B: Thu 8 April – Wed 21 April; status Wed 14 April = 5 of 10 days
    const q = updateProgress(p, day(2027, 4, 14));
    expect(q.tasks.map((t) => t.percent)).toEqual([100, 50, 0]);
    expect(q.tasks[0].actualFinish).toBe(p.tasks[0].finish);
    expect(q.tasks[1].actualStart).toBe(p.tasks[1].start);
    expect(q.tasks[2].actualStart).toBeUndefined();
    expect(q.tasks.map((t) => t.finish)).toEqual(p.tasks.map((t) => t.finish));
    expect(updateProgress(p, day(2027, 4, 14), [3])).toBe(p);
  });
  it('moves work that is not done behind the status date', () => {
    let p = proj([{ name: 'A', duration: 10, percent: 30, actualStart: day(2027, 4, 5) }, { name: 'B', duration: 4 }, { name: 'C', duration: 2, manual: true }]);
    const status = day(2027, 4, 16); // Friday of the second week
    p = rescheduleRemaining(p, status);
    const [a, b, c] = p.tasks;
    // three days done, the other seven from Monday 19 April
    expect(a.duration).toBe(10);
    expect(a.splits).toEqual([{ after: 3, days: 7 }]);
    const parts = workParts(a, getCal(p.calendar));
    expect(parts.map((x) => [fmt(x.start), fmt(x.finish)])).toEqual([['Mo 05.04.27', 'Mi 07.04.27'], ['Mo 19.04.27', 'Di 27.04.27']]);
    expect(fmt(b.start)).toBe('Mo 19.04.27');
    expect(b.constraint).toBe('SNET');
    expect(b.duration).toBe(4);
    expect(fmt(c.start)).toBe('Mo 19.04.27');
    // nothing left to move
    expect(rescheduleRemaining(p, status)).toBe(p);
  });
});
