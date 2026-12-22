import { describe, expect, it } from 'vitest';
import { getCal } from '../src/core/calendar';
import { day } from '../src/core/dates';
import { blankTask, newProject } from '../src/core/ops';
import { schedule } from '../src/core/scheduler';
import type { Project, Task } from '../src/core/types';
import { NEUTRAL } from '../src/print/brand';
import { ampel, defaultReport, layoutReport, readReport, reportData, slip } from '../src/print/report';

const start = day(2027, 4, 5); // a Monday
const measure = (text: string, pt: number) => text.length * pt * 0.18;

function plan(tasks: Partial<Task>[], statusDate = start): Project {
  const p = newProject('Neubau Test');
  p.start = start;
  p.statusDate = statusDate;
  p.tasks = tasks.map((t, i) => ({ ...blankTask(i + 1, 1, start), ...t }));
  p.nextId = tasks.length + 1;
  return schedule(p);
}

const texts = (r: ReturnType<typeof layoutReport>) => r.pages.flatMap((pg) => pg.items.flatMap((it) => (it.k === 'text' ? [it.text] : [])));

describe('Bauherrenbericht', () => {
  it('sets the traffic light by the rule', () => {
    expect(ampel({ done: true, overdue: false, delay: 40 }, 5)).toBe('green');
    expect(ampel({ done: false, overdue: true, delay: 0 }, 5)).toBe('red');
    expect(ampel({ done: false, overdue: false, delay: 6 }, 5)).toBe('red');
    expect(ampel({ done: false, overdue: false, delay: 5 }, 5)).toBe('yellow');
    expect(ampel({ done: false, overdue: false, delay: 1 }, 5)).toBe('yellow');
    expect(ampel({ done: false, overdue: false, delay: 0 }, 5)).toBe('green');
    expect(ampel({ done: false, overdue: false, delay: -3 }, 5)).toBe('green');
    expect(ampel({ done: false, overdue: false }, 5)).toBe('green');
  });

  it('counts the slip in working days', () => {
    const cal = getCal(newProject('x').calendar);
    expect(slip(cal, start + 7, start)).toBe(5); // Monday to the next Monday
    expect(slip(cal, start, start + 7)).toBe(-5);
    expect(slip(cal, start, start)).toBe(0);
  });

  it('reads stored settings safely', () => {
    expect(readReport(undefined)).toEqual(defaultReport());
    expect(readReport({ yellowDays: -4, maxVariance: 1000, bauherr: 'Muster GmbH' })).toMatchObject({ yellowDays: 0, maxVariance: 100, bauherr: 'Muster GmbH' });
  });

  const tasks: Partial<Task>[] = [
    { name: 'Rohbau', duration: 20 },
    { name: 'Rohbau fertig', duration: 0, constraint: 'SNET', constraintDate: start + 28 },
    { name: 'Übergabe an den Nutzer', duration: 0, constraint: 'SNET', constraintDate: start + 60 },
  ];

  it('makes a page with the milestones, without a Terminstand', () => {
    const p = plan(tasks);
    const r = layoutReport({ project: p, cal: getCal(p.calendar), report: defaultReport(), measure, brand: NEUTRAL });
    expect(r.error).toBeUndefined();
    expect(r.pages.length).toBe(1);
    expect(r.pages[0].w).toBe(210);
    expect(r.pages[0].h).toBe(297);
    const t = texts(r);
    expect(t).toContain('Rohbau fertig');
    expect(t).toContain('Übergabe an den Nutzer');
    expect(t).toContain('Seite 1 von 1');
    expect(t.some((x) => x.startsWith('Kein Terminstand gespeichert'))).toBe(true);
    expect(t).toContain('Im Plan');
  });

  it('shows variances against the Terminstand and turns red', () => {
    const base = plan(tasks);
    const later = plan(tasks.map((t, i) => (i === 2 ? { ...t, constraintDate: start + 81 } : t)));
    const input = { project: later, cal: getCal(later.calendar), report: defaultReport(), measure, brand: NEUTRAL, baseline: { name: 'Stand 1', tasks: base.tasks } };
    const d = reportData(input);
    expect(d.finishDelay).toBe(15);
    expect(d.light).toBe('red');
    expect(d.milestones.map((m) => m.light)).toEqual(['green', 'red']);
    expect(d.variances.map((v) => v.task.name)).toEqual(['Übergabe an den Nutzer']);
    const t = texts(layoutReport(input));
    expect(t).toContain('Kritisch');
    expect(t).toContain('+15 t');
    expect(t.some((x) => x.includes('Stand 1'))).toBe(true);
    // within the limit it is yellow
    expect(reportData({ ...input, report: { ...defaultReport(), yellowDays: 20 } }).light).toBe('yellow');
  });

  it('marks an overdue milestone red and a reached one green', () => {
    const p = plan([{ name: 'Baugenehmigung', duration: 0 }, { name: 'Vertrag', duration: 0, percent: 100 }], start + 10);
    const d = reportData({ project: p, cal: getCal(p.calendar), report: defaultReport() });
    expect(d.milestones.find((m) => m.task.name === 'Baugenehmigung')?.status).toBe('Überfällig');
    expect(d.milestones.find((m) => m.task.name === 'Vertrag')?.light).toBe('green');
    expect(d.light).toBe('red');
    expect(d.reached).toBe(1);
  });

  it('continues a long list on further pages', () => {
    const many: Partial<Task>[] = Array.from({ length: 90 }, (_, i) => ({ name: `Meilenstein ${i + 1}`, duration: 0, constraint: 'SNET' as const, constraintDate: start + i * 3 }));
    const p = plan(many);
    const r = layoutReport({ project: p, cal: getCal(p.calendar), report: { ...defaultReport(), showPhases: false, comment: 'Ein Kommentar.\nZweite Zeile.' }, measure, brand: NEUTRAL });
    expect(r.pages.length).toBeGreaterThan(1);
    const t = texts(r);
    expect(t).toContain('Meilenstein 90');
    expect(t).toContain(`Seite ${r.pages.length} von ${r.pages.length}`);
    expect(r.pages.length).toBe(3);
    expect(t.filter((x) => x === 'Meilenstein').length).toBe(3); // table head on every page
    expect(t).toContain('Zweite Zeile.');
    for (const pg of r.pages) for (const it of pg.items) if (it.k === 'text') expect(it.y).toBeLessThanOrEqual(297 - 15);
  });
});
