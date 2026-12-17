import { describe, expect, it } from 'vitest';
import { getCal } from '../src/core/calendar';
import { day, fmt } from '../src/core/dates';
import { blankTask, newProject } from '../src/core/ops';
import { schedule } from '../src/core/scheduler';
import type { Task } from '../src/core/types';
import { layoutPrint } from '../src/print/layout';
import { defaultSettings } from '../src/print/model';
import { buildRows } from '../src/ui/rows';

describe('printing progress and contract dates', () => {
  const start = day(2027, 4, 5);
  const base = newProject('Test');
  base.start = start;
  const tasks: Partial<Task>[] = [
    { name: 'A', duration: 10, percent: 20, vertrag: 'termin' },
    { name: 'B', duration: 10, percent: 100 },
    { name: 'Übergabe', duration: 0, vertrag: 'strafe', constraint: 'SNET', constraintDate: day(2027, 5, 31) },
  ];
  base.tasks = tasks.map((t, i) => ({ ...blankTask(i + 1, 1, start), ...t }));
  base.nextId = 4;
  const make = (statusDate: number | undefined, progressLine: boolean) => {
    const p = schedule({ ...base, statusDate });
    const rows = buildRows(p, { filter: 'all', group: 'none', sort: null, projectSummary: false });
    return layoutPrint({
      project: p, cal: getCal(p.calendar), settings: defaultSettings(p, 'gantt', ['name']), measure: (text, pt) => text.length * pt * 0.18,
      fileName: 'Test', color: () => '#4f7fd9', showCritical: false, rows, columns: [{ key: 'name', title: 'Vorgangsname', width: 200 }],
      cellText: (t, key) => (key === 'name' ? t.name : fmt(t.start)), groups: [], legend: [], progressLine,
    }).pages[0].items;
  };
  const red = '#d64545';
  const texts = (items: ReturnType<typeof make>) => items.flatMap((it) => (it.k === 'text' ? [it.text] : []));
  const lines = (items: ReturnType<typeof make>) => items.flatMap((it) => (it.k === 'line' && it.stroke === red ? [it] : []));

  it('marks contract dates and explains them in the legend', () => {
    const items = make(undefined, false);
    expect(texts(items).filter((t) => t === '§').length).toBe(4); // two in the chart, two in the legend
    expect(texts(items)).toContain('Vertragstermin');
    expect(texts(items)).toContain('Vertragstermin mit Vertragsstrafe');
    expect(lines(items)).toEqual([]);
    expect(texts(items)).not.toContain('Fortschrittslinie');
  });
  it('draws the status date and the progress line', () => {
    const status = make(day(2027, 4, 12), false);
    expect(lines(status).filter((l) => l.dash).length).toBe(2); // chart and legend
    expect(texts(status)).toContain('Statusdatum');
    const both = make(day(2027, 4, 12), true);
    const slanted = lines(both).filter((l) => Math.abs(l.x1 - l.x2) > 0.01 && Math.abs(l.y1 - l.y2) > 0.01);
    // only A is behind: the line bends to it and back; B is done
    expect(slanted.length).toBe(2);
    expect(Math.min(...slanted.flatMap((l) => [l.x1, l.x2]))).toBeLessThan(Math.max(...slanted.flatMap((l) => [l.x1, l.x2])));
    expect(texts(both)).toContain('Fortschrittslinie');
  });
});
