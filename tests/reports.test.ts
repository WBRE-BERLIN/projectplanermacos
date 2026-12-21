import { describe, expect, it } from 'vitest';
import { day } from '../src/core/dates';
import { blankTask, newProject } from '../src/core/ops';
import { schedule } from '../src/core/scheduler';
import type { Project, Task } from '../src/core/types';
import { layoutNetwork } from '../src/ui/views/networkLayout';
import { criticalTasks, kpis, lateTasks, milestoneRows, missedDeadlines, percentDone, phases, planCurve, upcomingTasks } from '../src/ui/views/reportData';

const START = day(2027, 6, 7); // a Monday, no holidays in the weeks after
function proj(tasks: Partial<Task>[]): Project {
  const p = newProject('Test');
  p.start = START;
  p.tasks = tasks.map((t, i) => ({ ...blankTask(i + 1, 1, START), ...t }));
  p.nextId = tasks.length + 1;
  return schedule(p);
}
const fs = (pred: number) => [{ pred, type: 'FS' as const, lag: 0 }];

describe('report data', () => {
  const p = proj([
    { name: 'A', duration: 5, percent: 100 },
    { name: 'B', duration: 5, percent: 40, preds: fs(1) },
    { name: 'C', duration: 10, preds: fs(2) },
    { name: 'Fertig', duration: 0, preds: fs(3) },
    { name: 'Nebenbei', duration: 2 },
    { name: 'Aus', duration: 50, inactive: true },
  ]);
  const now = day(2027, 6, 21); // B ended on Fri 18 June

  it('counts and weights', () => {
    const k = kpis(p, now);
    expect(k.total).toBe(5);
    expect([k.done, k.running, k.open]).toEqual([1, 1, 3]);
    expect(k.milestones).toBe(1);
    // (5*1 + 5*0.4) of 5+5+10+1+2
    expect(k.percent).toBe(Math.round((7 / 23) * 100));
    expect(k.start).toBe(START);
    expect(k.finish).toBe(p.tasks[3].finish);
    expect(k.daysLeft).toBe(k.finish - now);
    expect(k.delta).toBeUndefined();
    expect(percentDone([])).toBe(0);
  });

  it('finds late tasks in working days', () => {
    const late = lateTasks(p, now);
    expect(late.map((r) => r.task.name)).toEqual(['Nebenbei', 'B']);
    expect(late.find((r) => r.task.name === 'B')!.days).toBe(1);
    expect(kpis(p, now).late).toBe(2);
  });

  it('finds what is coming up', () => {
    expect(upcomingTasks(p, 7, now).map((t) => t.name)).toEqual(['C']);
    expect(upcomingTasks(p, 30, now).map((t) => t.name)).toEqual(['C', 'Fertig']);
  });

  it('lists critical tasks and milestones', () => {
    expect(criticalTasks(p).map((t) => t.name)).toEqual(['B', 'C', 'Fertig']);
    const ms = milestoneRows(p, now);
    expect(ms).toHaveLength(1);
    expect(ms[0].status).toBe('open');
    expect(milestoneRows(p, p.tasks[3].finish + 5)[0].status).toBe('late');
  });

  it('compares with the last Terminstand', () => {
    const base = p.tasks.map((t) => ({ ...t, finish: t.finish - 3 }));
    const q = { ...p, terminstaende: [{ id: 1, name: 'Stand 1', created: '', tasks: base, start: p.start }] };
    expect(kpis(q, now).delta).toBe(3);
    expect(milestoneRows(q, now)[0].delta).toBe(3);
  });

  it('missed deadlines, phases and the plan curve', () => {
    const q = proj([
      { name: 'Phase', duration: 0 },
      { name: 'x', level: 2, duration: 5, percent: 100 },
      { name: 'y', level: 2, duration: 5, preds: fs(2), deadline: START + 3 },
      { name: 'Allein', duration: 3, percent: 50 },
    ]);
    expect(missedDeadlines(q).map((t) => t.name)).toEqual(['y']);
    const ph = phases(q, START);
    expect(ph.map((r) => [r.task.name, r.percent, r.count])).toEqual([['Phase', 50, 2], ['Allein', 50, 1]]);
    const c = planCurve(q, 10);
    expect(c[0].value).toBe(0);
    expect(Math.round(c[c.length - 1].value)).toBe(100);
    for (let i = 1; i < c.length; i++) expect(c[i].value).toBeGreaterThanOrEqual(c[i - 1].value);
  });
});

describe('network layout', () => {
  it('puts tasks into the column of their longest chain', () => {
    const p = proj([
      { name: 'A', duration: 1 },
      { name: 'B', duration: 1, preds: fs(1) },
      { name: 'C', duration: 1, preds: [...fs(1), ...fs(2)] },
      { name: 'D', duration: 1 },
      { name: 'Aus', duration: 1, inactive: true },
    ]);
    const l = layoutNetwork(p.tasks);
    expect(l.nodes.map((n) => [n.task.name, n.col, n.row])).toEqual([['A', 0, 0], ['B', 1, 0], ['C', 2, 0], ['D', 0, 1]]);
    expect(l.nodes[3].no).toBe(4);
    expect(l.edges).toHaveLength(3);
    expect(l.width).toBeGreaterThan(0);
  });

  it('leaves summaries out unless asked', () => {
    const p = proj([{ name: 'S', duration: 0 }, { name: 'a', level: 2, duration: 2 }, { name: 'b', level: 2, duration: 2, preds: fs(2) }]);
    expect(layoutNetwork(p.tasks).nodes.map((n) => n.task.name)).toEqual(['a', 'b']);
    expect(layoutNetwork(p.tasks, { summaries: true }).nodes).toHaveLength(3);
  });

  it('survives circles and long chains', () => {
    const t = (id: number, preds: number[]): Task => ({ ...blankTask(id, 1, START), duration: 1, preds: preds.map((pred) => ({ pred, type: 'FS' as const, lag: 0 })) });
    const l = layoutNetwork([t(1, [3]), t(2, [1]), t(3, [2])]);
    expect(l.nodes).toHaveLength(3);
    expect(l.edges).toHaveLength(3);
    expect(Math.max(...l.nodes.map((n) => n.col))).toBe(2);
    const chain = Array.from({ length: 20000 }, (_, i) => t(i + 1, i ? [i] : []));
    expect(layoutNetwork(chain.reverse()).nodes[0].col).toBe(19999);
  });
});
