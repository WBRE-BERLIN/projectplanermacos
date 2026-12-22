import { describe, expect, it } from 'vitest';
import { getCal } from '../src/core/calendar';
import { day } from '../src/core/dates';
import { HOAI_GEBAEUDE, WETTER_TEXT, honorarPlan, kgGruppe, kostenGruppen, kostenRows, kostenSum, wetterAusfall, wetterEintragen, wetterVorschlag } from '../src/core/money';
import { appendTask, newProject, updateTask } from '../src/core/ops';
import { projectFinish, schedule } from '../src/core/scheduler';
import type { Project } from '../src/core/types';

function plan(): Project {
  let p: Project = { ...newProject('Test'), tasks: [], start: day(2027, 1, 4) };
  p = { ...p, calendar: { ...p.calendar, bundesland: '' } };
  p = appendTask(p, { name: 'Rohbau', duration: 20, gewerk: 'Rohbau', lph: 8 }).project;
  p = appendTask(p, { name: 'Maler', duration: 10, gewerk: 'Maler', lph: 8 }).project;
  p = appendTask(p, { name: 'Entwurf', duration: 10, lph: 3 }).project;
  p = updateTask(p, p.tasks[1].id, { preds: [{ pred: p.tasks[0].id, type: 'FS', lag: 0 }] });
  p = {
    ...p,
    gewerke: [
      { name: 'Rohbau', color: '#888', kg: '330', budget: 100000, vergabe: 110000, abgerechnet: 55000 },
      { name: 'Maler', color: '#999', kg: '345', budget: 20000 },
      { name: 'HLS', color: '#777', kg: '420', budget: 50000, vergabe: 45000, prognose: 48000 },
      { name: 'Sonstiges', color: '#666' },
    ],
  };
  return schedule(p);
}

describe('cost tracking', () => {
  it('reads the first level of the cost group', () => {
    expect([kgGruppe('330'), kgGruppe(' 421 '), kgGruppe('7'), kgGruppe(undefined)]).toEqual(['300', '400', '', '']);
  });

  it('forecasts from contract sum, else budget, else the own value', () => {
    let p = plan();
    p = updateTask(p, p.tasks[0].id, { cost: 90000 });
    const rows = kostenRows(p);
    expect(rows.map((r) => r.prognose)).toEqual([110000, 20000, 48000, undefined]);
    expect(rows.map((r) => r.abweichung)).toEqual([10000, 0, -2000, undefined]);
    expect(rows[0].stand).toBe(0.5);
    expect(rows[0].plan).toBe(90000);
    expect(rows[2].prognoseAuto).toBe(false);
    const s = kostenSum(rows);
    expect([s.budget, s.vergabe, s.prognose, s.abweichung]).toEqual([170000, 155000, 178000, 8000]);
    const g = kostenGruppen(rows);
    expect(g.map((x) => x.gruppe)).toEqual(['300', '400', '']);
    expect(g[0].sum.budget).toBe(120000);
  });
});

describe('fee plan', () => {
  it('uses shares that add up to 100', () => {
    expect(HOAI_GEBAEUDE.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('spreads the fee over the months of each phase', () => {
    const p = plan();
    const h = honorarPlan(p, { summe: 100000, anteile: [0, 0, 0, 40, 0, 0, 0, 0, 60, 0] });
    expect(h.anteile).toBe(100);
    expect(h.ohneZeitraum).toBe(0);
    expect(h.rows[3].betrag).toBe(40000);
    expect(h.rows[8].start).toBe(p.tasks[0].start);
    expect(h.rows[8].finish).toBe(p.tasks[1].finish);
    expect(h.months[h.months.length - 1].cumulative).toBeCloseTo(100000, 6);
    expect(h.months[0]).toMatchObject({ y: 2027, m: 1 });
    // a phase without tasks keeps its money apart
    expect(honorarPlan(p, { summe: 100000, anteile: [0, 10, 0, 30, 0, 0, 0, 0, 60, 0] }).ohneZeitraum).toBe(10000);
  });
});

describe('bad weather', () => {
  it('expects loss by the share of each month and moves the end', () => {
    let p = plan();
    expect(wetterVorschlag(p).map((t) => t.name)).toEqual(['Rohbau']);
    p = updateTask(p, p.tasks[0].id, { wetter: true });
    const cal = getCal(p.calendar);
    // 20 working days from Mon 4 Jan 2027: all of January from the 4th on
    const jan = cal.workdaysBetween(day(2027, 1, 1), day(2027, 1, 31));
    const r = wetterAusfall(p, [10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(r.rows.length).toBe(1);
    expect(r.rows[0].ausfall).toBeCloseTo((20 / jan) * 10, 6);
    expect(r.endDelta).toBe(r.rows[0].tage);
    expect(wetterVorschlag(p)).toEqual([]);
  });

  it('enters the allowance once, however often it is asked for', () => {
    let p = plan();
    p = updateTask(p, p.tasks[0].id, { wetter: true });
    const tage = [10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const before = projectFinish(p);
    const once = wetterEintragen(p, tage);
    const twice = wetterEintragen(once, tage);
    expect(once.tasks[0].stoerungen?.filter((s) => s.text === WETTER_TEXT).length).toBe(1);
    expect(twice.tasks[0].stoerungen).toEqual(once.tasks[0].stoerungen);
    expect(projectFinish(twice)).toBe(projectFinish(once));
    expect(projectFinish(once)).toBeGreaterThan(before);
    expect(wetterAusfall(once, tage).eingetragen).toBe(true);
    expect(wetterAusfall(once, tage).tage).toBe(wetterAusfall(p, tage).tage);
    // nothing expected: the allowance goes
    const none = wetterEintragen(once, Array(12).fill(0));
    expect(none.tasks[0].stoerungen).toBeUndefined();
    expect(projectFinish(none)).toBe(before);
  });
});
