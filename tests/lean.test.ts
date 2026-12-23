import { describe, expect, it } from 'vitest';
import { getCal } from '../src/core/calendar';
import { day } from '../src/core/dates';
import { BAUSTEINE, insertBaustein } from '../src/core/bau';
import { addZusagen, decisions, inWeek, ppc, ppcTrend, proposals, reasons, removeZusage, updateZusage, weekOf } from '../src/core/lean';
import { appendTask, newProject, setPercent } from '../src/core/ops';
import type { Project, Zusage } from '../src/core/types';

function plan(): Project {
  let p: Project = { ...newProject('Test'), tasks: [], start: day(2027, 3, 1) };
  p = appendTask(p, { name: 'A', duration: 5 }).project;
  p = appendTask(p, { name: 'B', duration: 10 }).project;
  return p;
}

describe('weekly plan', () => {
  it('finds the Monday of a week', () => {
    expect(weekOf(day(2027, 3, 1))).toBe(day(2027, 3, 1)); // a Monday
    expect(weekOf(day(2027, 3, 7))).toBe(day(2027, 3, 1)); // Sunday
    expect(weekOf(day(2027, 3, 8))).toBe(day(2027, 3, 8));
  });

  it('proposes the running tasks once', () => {
    let p = plan();
    const w1 = day(2027, 3, 1);
    expect(proposals(p, w1).map((z) => z.text)).toEqual(['A', 'B']);
    expect(proposals(p, w1 + 7).map((z) => z.text)).toEqual(['B']);
    p = addZusagen(p, proposals(p, w1));
    expect(proposals(p, w1)).toEqual([]);
    expect(inWeek(p, w1).map((z) => z.id)).toEqual([1, 2]);
    // finished tasks are not promised again
    expect(proposals(setPercent(plan(), [plan().tasks[0].id], 100), w1).map((z) => z.text)).toEqual(['B']);
  });

  it('does not judge a week that still runs', () => {
    const w = day(2027, 3, 1);
    let p = addZusagen(plan(), [{ week: w, text: 'a', wer: '' }, { week: w, text: 'b', wer: '' }]);
    p = updateZusage(p, 1, { done: true });
    expect(ppc(inWeek(p, w), w + 6)).toBeUndefined();
    expect(reasons(inWeek(p, w), w + 6)).toEqual([]);
    expect(ppc(inWeek(p, w), w + 7)).toBe(0.5);
    expect(reasons(inWeek(p, w), w + 7)).toEqual([{ grund: 'ohne Angabe', count: 1 }]);
  });

  it('counts kept promises and reasons', () => {
    const w = day(2027, 3, 1);
    let p = addZusagen(plan(), [
      { week: w, text: 'a', wer: '' },
      { week: w, text: 'b', wer: '' },
      { week: w, text: 'c', wer: '' },
      { week: w, text: 'd', wer: '' },
    ]);
    p = updateZusage(p, 1, { done: true });
    p = updateZusage(p, 2, { grund: 'Material fehlt' });
    p = updateZusage(p, 3, { grund: 'Material fehlt' });
    const list = inWeek(p, w);
    expect(ppc(list)).toBe(0.25);
    expect(ppc([] as Zusage[])).toBeUndefined();
    expect(reasons(list)).toEqual([{ grund: 'Material fehlt', count: 2 }, { grund: 'ohne Angabe', count: 1 }]);
    const trend = ppcTrend(p, w + 7, 3);
    expect(trend.map((x) => x.week)).toEqual([w - 7, w, w + 7]);
    expect(trend.map((x) => x.ppc)).toEqual([undefined, 0.25, undefined]);
    expect(removeZusage(removeZusage(removeZusage(removeZusage(p, 1), 2), 3), 4).zusagen).toBeUndefined();
  });
});

describe('decisions of the client', () => {
  it('lists the decision of the building block with its latest day', () => {
    const p0 = plan();
    const { project: p, ids } = insertBaustein(p0, p0.tasks.length, 'bemusterung');
    expect(BAUSTEINE.some((b) => b.id === 'bemusterung')).toBe(true);
    const cal = getCal(p.calendar);
    const list = decisions(p, cal, p.start);
    expect(list.length).toBe(1);
    const d = list[0];
    expect(ids).toContain(d.task.id);
    expect(d.task.rolle).toBe('Bauherr');
    expect(d.waiting.map((t) => t.name)).toEqual(['Bestellung']);
    expect(d.latest).toBeGreaterThanOrEqual(d.planned);
    expect(d.state).toBe('due');
    expect(decisions(p, cal, d.planned + 1)[0].state).toBe('overdue');
    expect(decisions(p, cal, p.start, 1)[0].state).toBe('later');
    expect(decisions(setPercent(p, [d.task.id], 100), cal, d.planned + 1)[0].state).toBe('done');
  });
});
