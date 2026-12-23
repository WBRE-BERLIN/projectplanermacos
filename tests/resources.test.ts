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

  it('keeps names with a comma and reads decimals with a dot', () => {
    const known = [{ id: 1, name: 'Müller, Hans', type: 'work' as const }];
    expect(parseAssign('Kran, Müller, Hans[50%], Bagger', known).map((a) => [a.name, a.units])).toEqual([['Kran', 1], ['Müller, Hans', 0.5], ['Bagger', 1]]);
    expect(parseAssign('Müller[12.5%]')[0].units).toBe(0.125);
    expect(parseAssign('Beton[1.250 m³]')[0].qty).toBe(1250);
    let p = plan();
    p = renameResource(assign(p, [p.tasks[0].id], 'Müller', { units: 0.5 }), 1, 'Müller, Hans') as Project;
    p = syncResources(p);
    expect(p.resources!.map((r) => r.name)).toEqual(['Müller, Hans']);
    expect(importMspdi(exportMspdi(p)).tasks[0].resources).toBe('Müller, Hans[50%]');
  });

  it('counts part days and gives a milestone no work', () => {
    let p = plan();
    const [a, b] = p.tasks;
    p = updateTask(updateTask(p, a.id, { duration: 0.5 }), b.id, { duration: 0 });
    p = assign(p, [a.id, b.id], 'Müller', { units: 1 });
    expect(assignments(p).map((x) => x.work)).toEqual([4, 0]);
    const [u] = usage(p);
    expect([...u.hours.values()]).toEqual([4]);
    expect(u.over).toEqual([]);
  });

  it('writes money in hundredths and keeps the names on inactive tasks', () => {
    let p = plan();
    p = assign(p, p.tasks.map((t) => t.id), 'Kran', { units: 1 });
    p = { ...p, resources: [{ ...p.resources![0], rate: 50, perUse: 300 }, { id: 2, name: 'Gebühr', type: 'cost', perUse: 10 }] };
    p = assign(p, [p.tasks[0].id], 'Gebühr', { qty: 250 });
    p = updateTask(updateTask(p, p.tasks[0].id, { cost: 1000 }), p.tasks[1].id, { inactive: true });
    const xml = exportMspdi(p);
    expect(xml).toContain('<FixedCost>100000</FixedCost>');
    expect(xml).toContain('<CostPerUse>30000</CostPerUse>');
    const back = importMspdi(xml);
    expect(back.tasks[0].cost).toBe(1000);
    expect(back.tasks[0].resources).toBe('Kran; Gebühr[250]');
    expect(back.tasks[1].resources).toBe('Kran');
    expect(back.resources![0].perUse).toBe(300);
    expect(planCost(back)).toBe(planCost(p));
  });

  it('merges two resources of one name without losing assignments', () => {
    let p = plan();
    p = assign(p, [p.tasks[0].id], 'Kran', { units: 1 });
    p = assign(p, [p.tasks[1].id], 'Bagger', { units: 1 });
    const back = importMspdi(exportMspdi(p).replace('<Name>Bagger</Name>', '<Name>Kran</Name>'));
    expect(back.resources!.length).toBe(1);
    expect(back.tasks.map((t) => t.resources)).toEqual(['Kran', 'Kran']);
  });
});
