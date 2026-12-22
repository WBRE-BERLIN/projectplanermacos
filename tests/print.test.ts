import { describe, expect, it } from 'vitest';
import { getCal } from '../src/core/calendar';
import { day, fmt } from '../src/core/dates';
import { blankTask, newProject } from '../src/core/ops';
import { schedule } from '../src/core/scheduler';
import type { Task } from '../src/core/types';
import { layoutPrint } from '../src/print/layout';
import { defaultSettings } from '../src/print/model';
import { defaultSheet, layoutSheet, sheetRows, standOf, type SheetSettings } from '../src/print/sheet';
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

describe('Planblatt', () => {
  const start = day(2027, 4, 5);
  const base = newProject('Blatt');
  base.start = start;
  base.gewerke = [{ name: 'Rohbau', color: '#b45309' }, { name: 'Elektro', color: '#2563eb' }];
  const tasks: Partial<Task>[] = [
    { name: 'Haus A', level: 1 },
    { name: 'Wände', level: 2, duration: 10, gewerk: 'Rohbau', percent: 100 },
    { name: 'Kabel', level: 2, duration: 5, gewerk: 'Elektro' },
    { name: 'Haus B', level: 1 },
    { name: 'Decke', level: 2, duration: 300, gewerk: 'Rohbau' },
    { name: 'Abnahme', level: 2, duration: 0 },
  ];
  base.tasks = tasks.map((t, i) => ({ ...blankTask(i + 1, 1, start), ...t }));
  base.tasks[2].preds = [{ pred: 2, type: 'FS', lag: 0 }];
  base.tasks[5].preds = [{ pred: 5, type: 'FS', lag: 0 }];
  base.nextId = 7;
  const p = schedule(base);
  const run = (patch: Partial<SheetSettings>) => layoutSheet({ project: p, cal: getCal(p.calendar), sheet: { ...defaultSheet(), ...patch }, measure: (text, pt) => text.length * pt * 0.18, showCritical: false, now: start + 20 });
  const texts = (r: ReturnType<typeof run>) => r.pages.flatMap((pg) => pg.items.flatMap((it) => (it.k === 'text' ? [it.text] : [])));

  it('puts everything on one sheet of the chosen paper', () => {
    const r = run({});
    expect(r.pages.length).toBe(1);
    expect([r.pages[0].w, r.pages[0].h]).toEqual([420, 297]);
    expect(texts(r)).toEqual(expect.arrayContaining(['Haus A', 'Haus B', 'Rohbau', 'Elektro']));
  });
  it('runs on over several pages and adds a page for the legend', () => {
    const many = run({ layout: 'gantt', pages: 'many', size: 'A4' });
    expect(many.pages.length).toBeGreaterThan(1);
    expect(many.pages.every((pg) => pg.w === 297 && pg.h === 210)).toBe(true);
    expect(run({ legend: 'separate' }).pages.length).toBe(2);
  });
  it('filters by trade, section and stand', () => {
    const rows = (f: Partial<SheetSettings['filter']>) => sheetRows(p, { ...defaultSheet(), filter: { gewerke: [], groups: [], stands: [], ...f } }, start + 20).map((r) => r.task.name);
    expect(rows({ gewerke: ['Elektro'] })).toEqual(['Haus A', 'Kabel']);
    expect(rows({ groups: [4] })).toEqual(['Haus B', 'Decke', 'Abnahme']);
    expect(rows({ stands: ['done'] })).toEqual(['Haus A', 'Wände']);
    expect(sheetRows(p, { ...defaultSheet(), levels: 0 }, start).map((r) => r.task.name)).toEqual(['Haus A', 'Haus B']);
    expect(run({ filter: { gewerke: ['gibt es nicht'], groups: [], stands: [] } }).error).toBeTruthy();
  });
  it('lets the page follow the plan in the digital format', () => {
    const r = run({ format: 'digital', layout: 'gantt' });
    expect(r.pages.length).toBe(1);
    expect(r.pages[0].w).toBeGreaterThan(420);
    expect(r.pages[0].h).toBeLessThan(297);
  });
  it('knows the stand of a task', () => {
    const [, a, b, , c] = p.tasks;
    expect([standOf(a, start + 20), standOf(b, start + 15), standOf(b, start + 60), standOf(c, start - 1)]).toEqual(['done', 'running', 'late', 'open']);
  });
});
