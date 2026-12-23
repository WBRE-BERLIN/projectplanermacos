import { describe, expect, it } from 'vitest';
import { checkPlan } from '../src/core/check';
import { stoerungsReport } from '../src/core/compare';
import { appendTask, newProject, updateTask } from '../src/core/ops';
import { schedule } from '../src/core/scheduler';
import { hoaiTemplate } from '../src/core/templates';
import type { Project } from '../src/core/types';

function chain(): Project {
  let p = { ...newProject('Test'), tasks: [] } as Project;
  const a = appendTask(p, { name: 'A', duration: 5 });
  const b = appendTask(a.project, { name: 'B', duration: 5, preds: [{ pred: a.id, type: 'FS', lag: 0 }] });
  const c = appendTask(b.project, { name: 'C', duration: 5, preds: [{ pred: b.id, type: 'FS', lag: 0 }] });
  return schedule(c.project);
}

describe('plan check', () => {
  it('finds nothing wrong in a clean chain', () => {
    const p = chain();
    const r = checkPlan(p, p.start - 1);
    expect(r.findings.filter((f) => f.severity !== 'info')).toEqual([]);
    expect(r.score).toBe(100);
  });

  it('names open ends, hard dates and late tasks', () => {
    let p = chain();
    const [a, b, c] = p.tasks;
    p = schedule(updateTask(p, b.id, { preds: [], constraint: 'MSO', constraintDate: b.start }));
    const r = checkPlan(p, c.finish + 10);
    const keys = r.findings.map((f) => f.key);
    expect(keys).toContain('noSucc');
    expect(keys).toContain('hard');
    expect(keys).toContain('notStarted');
    expect(r.findings.find((f) => f.key === 'noSucc')!.tasks.map((t) => t.id)).toEqual([a.id]);
    expect(r.score).toBeLessThan(100);
  });

  it('accepts links that sit on the summary', () => {
    let p = chain();
    const [a, b, c] = p.tasks;
    const s = appendTask(p, { name: 'S', duration: 1 });
    const sum = s.project.tasks.find((t) => t.id === s.id)!;
    // S holds B; A leads into S, S into C
    p = schedule({
      ...s.project,
      tasks: [a, { ...sum, preds: [{ pred: a.id, type: 'FS', lag: 0 }] }, { ...b, level: 2, preds: [] }, { ...c, preds: [{ pred: s.id, type: 'FS', lag: 0 }] }],
    });
    const keys = checkPlan(p, p.start - 1).findings.map((f) => f.key);
    expect(keys).toContain('summaryLink');
    expect(keys).not.toContain('noSucc');
    expect(keys).not.toContain('noPred');
  });

  it('runs on the template', () => {
    const p = hoaiTemplate();
    const r = checkPlan(p, p.start);
    expect(r.checked).toBeGreaterThan(20);
  });
});

describe('disturbances per cause', () => {
  it('sums days and the effect on the end per cause', () => {
    let p = chain();
    const [a, b] = p.tasks;
    p = updateTask(p, a.id, { stoerungen: [{ id: 1, date: a.start, text: 'x', days: 3, cause: 'Bauherr' }] });
    p = schedule(updateTask(p, b.id, { stoerungen: [{ id: 1, date: b.start, text: 'y', days: 2, cause: 'Witterung' }] }));
    const r = stoerungsReport(p);
    expect(r.totalDelta).toBe(5);
    expect(r.byCause).toEqual([
      { cause: 'Bauherr', count: 1, days: 3, endDelta: 3 },
      { cause: 'Witterung', count: 1, days: 2, endDelta: 2 },
    ]);
  });
});
