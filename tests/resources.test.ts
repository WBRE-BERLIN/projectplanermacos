import { describe, expect, it } from 'vitest';
import { exportMspdi, importMspdi } from '../src/core/mspdi';
import { appendTask, newProject, updateTask } from '../src/core/ops';
import { assign, assignments, earnedValue, formatAssign, parseAssign, planCost, removeResources, renameResource, syncResources, totals, usage, overloadedTasks } from '../src/core/resources';
import { cashflow } from '../src/core/compare';
import type { Project } from '../src/core/types';

function plan(): Project {
  let p = newProject('Test');
  p = { ...p, tasks: [] };
  p = appendTask(p, { name: 'A', duration: 5 }).project;
  p = appendTask(p, { name: 'B', duration: 5 }).project;
  return p;
}

describe('resources', () => {
  it('reads and writes the resource text', () => {
    const list = parseAssign('Müller[50%]; Kran, Beton[20 m³];  müller');
    expect(list.map((a) => a.name)).toEqual(['Müller', 'Kran', 'Beton']);
    expect(list[0].units).toBe(0.5);
    expect(list[2].qty).toBe(20);
    const res = [{ id: 1, name: 'Beton', type: 'material' as const, unit: 'm³' }];
    expect(formatAssign(list, res)).toBe('Müller[50%]; Kran; Beton[20 m³]');
  });

  it('adds typed names to the table, renames and removes them everywhere', () => {
    let p = plan();
    const [a, b] = p.tasks;
    p = assign(p, [a.id, b.id], 'Müller', { units: 0.5 });
    expect(p.resources?.map((r) => r.name)).toEqual(['Müller']);
    const renamed = renameResource(p, p.resources![0].id, 'Meier') as Project;
    expect(renamed.tasks[0].resources).toBe('Meier[50%]');
    expect(removeResources(renamed, [renamed.resources![0].id]).tasks[0].resources).toBe('');
  });

  it('computes work, cost and overload', () => {
    let p = plan();
    const [a, b] = p.tasks;
    p = assign(p, [a.id, b.id], 'Müller', { units: 1 });
    p = { ...p, resources: p.resources!.map((r) => ({ ...r, rate: 100 })) };
    p = updateTask(p, a.id, { cost: 1000 });
    const t = totals(p);
    expect(t.get(a.id)!.work).toBe(40);
    expect(t.get(a.id)!.total).toBe(5000);
    expect(planCost(p)).toBe(9000);
    expect(cashflow(p).total).toBe(9000);
    // both tasks start together: Müller is planned twice
    const u = usage(p);
    expect(u[0].over.length).toBe(5);
    expect(overloadedTasks(u).size).toBe(2);
    expect(usage({ ...p, resources: p.resources!.map((r) => ({ ...r, maxUnits: 2 })) })[0].over.length).toBe(0);
  });

  it('keeps resources through MS Project XML', () => {
    let p = plan();
    p = assign(p, [p.tasks[0].id], 'Müller', { units: 0.5 });
    p = syncResources({ ...p, resources: [...p.resources!, { id: 9, name: 'Beton', type: 'material', unit: 'm³', rate: 120 }] });
    p = assign(p, [p.tasks[0].id], 'Beton', { qty: 20 });
    p = { ...p, resources: p.resources!.map((r) => (r.name === 'Müller' ? { ...r, rate: 80, group: 'Bauleitung', initials: 'MÜ' } : r)) };
    const back = importMspdi(exportMspdi(p));
    expect(back.tasks[0].resources).toBe('Müller[50%]; Beton[20 m³]');
    const m = back.resources!.find((r) => r.name === 'Müller')!;
    expect([m.rate, m.group, m.initials, m.type]).toEqual([80, 'Bauleitung', 'MÜ', 'work']);
    expect(assignments(back).map((x) => x.cost)).toEqual([1600, 2400]);
  });

  it('gives the earned value', () => {
    let p = plan();
    p = updateTask(p, p.tasks[0].id, { cost: 1000, percent: 50 });
    const ev = earnedValue(p, p.tasks[0].finish);
    expect([ev.bac, ev.pv, ev.ev, ev.spi]).toEqual([1000, 1000, 500, 0.5]);
  });
});
