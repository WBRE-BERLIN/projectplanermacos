import { taskCal } from './calendar';
import { DAY, workParts } from './scheduler';
import type { Project, Resource, ResourceType, Task } from './types';

export const RES_TYPE_DE: Record<ResourceType, string> = { work: 'Arbeit', material: 'Material', cost: 'Kosten' };

/** One entry of the "Ressourcennamen" text: "Müller[50%]", "Beton[20 m³]", "Kran". */
export interface AssignText {
  name: string;
  /** Share of the working time, 1 = 100 %; for people and machines. */
  units: number;
  /** Quantity (material) or amount in Euro (cost resource), when the bracket holds a plain number. */
  qty?: number;
}

/** Reads "1.250,50", "1.250" and "85.5": a dot groups thousands only where it can. NaN when it is no number. */
export function readDe(s: string): number {
  if (s.includes(',')) return Number(s.replace(/\./g, '').replace(',', '.'));
  return Number(/^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s);
}

/** Cuts the text into entries. A comma separates too, unless it belongs to a known name such as "Müller, Hans". */
function pieces(text: string, known?: Resource[]): string[] {
  const out: string[] = [];
  for (const part of text.split(';')) {
    const tokens = part.split(/,(?![^[]*\])/);
    for (let i = 0; i < tokens.length; i++) {
      let end = i;
      for (let j = tokens.length - 1; j > i; j--) {
        if (findResource(known, tokens.slice(i, j + 1).join(',').replace(/\[[^\]]*\]\s*$/, ''))) {
          end = j;
          break;
        }
      }
      out.push(tokens.slice(i, end + 1).join(','));
      i = end;
    }
  }
  return out;
}

/** Reads the resource text of a task, as MS Project writes it; `known` is the resource table of the plan. */
export function parseAssign(text: string, known?: Resource[]): AssignText[] {
  const out: AssignText[] = [];
  for (const raw of pieces(text, known)) {
    const m = /^\s*(.*?)\s*(?:\[\s*([^\]]*)\s*\])?\s*$/.exec(raw);
    const name = m?.[1] ?? '';
    if (!name) continue;
    const inner = (m?.[2] ?? '').trim();
    const entry: AssignText = { name, units: 1 };
    const pct = /^(\d+(?:[.,]\d+)?)\s*%$/.exec(inner);
    const plain = /^(\d[\d.]*(?:,\d+)?)/.exec(inner);
    if (pct) entry.units = Math.max(0, readDe(pct[1]) / 100);
    else if (plain && Number.isFinite(readDe(plain[1]))) entry.qty = readDe(plain[1]);
    if (!out.some((o) => o.name.toLowerCase() === name.toLowerCase())) out.push(entry);
  }
  return out;
}

const de = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

/** Writes assignments back as text; `resources` tells material and cost from people. */
export function formatAssign(list: AssignText[], resources: Resource[] = []): string {
  return list
    .map((a) => {
      const r = findResource(resources, a.name);
      if (r && r.type !== 'work') return a.qty === undefined ? a.name : `${a.name}[${de(a.qty)}${r.type === 'material' && r.unit ? ` ${r.unit}` : ''}]`;
      return Math.abs(a.units - 1) < 0.0001 ? a.name : `${a.name}[${de(a.units * 100)}%]`;
    })
    .join('; ');
}

export function findResource(resources: Resource[] | undefined, name: string): Resource | undefined {
  const key = name.trim().toLowerCase();
  return resources?.find((r) => r.name.trim().toLowerCase() === key);
}

/** Every name used on a task gets a row in the resource table, as in MS Project. */
export function syncResources(p: Project): Project {
  const list = [...(p.resources ?? [])];
  let next = list.reduce((m, r) => Math.max(m, r.id), 0) + 1;
  for (const t of p.tasks) {
    if (!t.resources) continue;
    for (const a of parseAssign(t.resources, list)) if (!findResource(list, a.name)) list.push({ id: next++, name: a.name, type: 'work', maxUnits: 1 });
  }
  return list.length === (p.resources?.length ?? 0) ? p : { ...p, resources: list };
}

/** After a change of the table (e.g. work became material): the texts on the tasks follow the kind of their resource. */
export function tidyAssignments(p: Project): Project {
  let changed = false;
  const tasks = p.tasks.map((t) => {
    if (!t.resources) return t;
    const text = formatAssign(parseAssign(t.resources, p.resources), p.resources);
    if (text === t.resources) return t;
    changed = true;
    return { ...t, resources: text };
  });
  return changed ? { ...p, tasks } : p;
}

/** Renames a resource in the table and on every task that uses it. */
export function renameResource(p: Project, id: number, name: string): Project | string {
  const r = p.resources?.find((x) => x.id === id);
  const clean = name.trim().replace(/[;[\]]/g, '');
  if (!r || !clean) return 'Der Name darf nicht leer sein.';
  const other = findResource(p.resources, clean);
  if (other && other.id !== id) return `„${clean}“ gibt es schon.`;
  const old = r.name.toLowerCase();
  const resources = p.resources!.map((x) => (x.id === id ? { ...x, name: clean } : x));
  const tasks = p.tasks.map((t) => {
    if (!t.resources) return t;
    const list = parseAssign(t.resources, p.resources);
    if (!list.some((a) => a.name.toLowerCase() === old)) return t;
    return { ...t, resources: formatAssign(list.map((a) => (a.name.toLowerCase() === old ? { ...a, name: clean } : a)), resources) };
  });
  return { ...p, resources, tasks };
}

/** Removes resources from the table and from all tasks. */
export function removeResources(p: Project, ids: number[]): Project {
  const gone = new Set((p.resources ?? []).filter((r) => ids.includes(r.id)).map((r) => r.name.toLowerCase()));
  const resources = (p.resources ?? []).filter((r) => !ids.includes(r.id));
  const tasks = p.tasks.map((t) => {
    if (!t.resources) return t;
    const list = parseAssign(t.resources, p.resources);
    const keep = list.filter((a) => !gone.has(a.name.toLowerCase()));
    return keep.length === list.length ? t : { ...t, resources: formatAssign(keep, resources) };
  });
  return { ...p, resources, tasks };
}

/** Sets or removes (units/qty undefined) one resource on the given tasks. */
export function assign(p: Project, taskIds: number[], name: string, value: { units?: number; qty?: number } | undefined): Project {
  const ids = new Set(taskIds);
  const key = name.toLowerCase();
  const tasks = p.tasks.map((t) => {
    if (!ids.has(t.id) || t.summary) return t;
    const list = parseAssign(t.resources, p.resources).filter((a) => a.name.toLowerCase() !== key);
    if (value) list.push({ name, units: value.units ?? 1, qty: value.qty });
    return { ...t, resources: formatAssign(list, p.resources) };
  });
  return syncResources({ ...p, tasks });
}

export interface Assignment {
  task: Task;
  resource: Resource;
  units: number;
  qty?: number;
  /** Hours of work; 0 for material and cost. */
  work: number;
  cost: number;
}

/** Working days of a task, without the days of an interruption. */
export function workDaysOf(p: Project, t: Task): number[] {
  const c = taskCal(p, t);
  const days: number[] = [];
  for (const part of workParts(t, c)) for (let d = part.start; d <= part.finish; d++) if (c.isWorking(d)) days.push(d);
  return days;
}

/** The working days of a task with the share of each day it takes: half a day of work is 0.5, a milestone nothing. */
export function loadOf(p: Project, t: Task): { day: number; share: number }[] {
  const c = taskCal(p, t);
  const from = t.start * DAY + (t.startTime ?? 0);
  const to = t.finish * DAY + (t.finishTime ?? DAY);
  if (t.duration === 0) return [];
  return workDaysOf(p, t)
    .map((day) => ({ day, share: c.mSpan(Math.max(from, day * DAY), Math.min(to, (day + 1) * DAY)) / c.perDay }))
    .filter((x) => x.share > 0);
}

const UNKNOWN = (name: string): Resource => ({ id: -1, name, type: 'work', maxUnits: 1 });

/** All assignments of the plan with work and cost; summaries and inactive tasks carry none, unless `all` is set (for the exchange). */
export function assignments(p: Project, all = false): Assignment[] {
  const out: Assignment[] = [];
  for (const t of p.tasks) {
    if (!t.resources || (!all && (t.summary || t.inactive))) continue;
    const list = parseAssign(t.resources, p.resources);
    if (!list.length) continue;
    const hours = (loadOf(p, t).reduce((s, x) => s + x.share, 0) * taskCal(p, t).perDay) / 60;
    for (const a of list) {
      const resource = findResource(p.resources, a.name) ?? UNKNOWN(a.name);
      const rate = resource.rate ?? 0;
      const perUse = resource.perUse ?? 0;
      if (resource.type === 'work') {
        const work = hours * a.units;
        out.push({ task: t, resource, units: a.units, work, cost: work * rate + perUse });
      } else if (resource.type === 'material') {
        const qty = a.qty ?? 1;
        out.push({ task: t, resource, units: 0, qty, work: 0, cost: qty * rate + perUse });
      } else out.push({ task: t, resource, units: 0, qty: a.qty ?? 0, work: 0, cost: (a.qty ?? 0) + perUse });
    }
  }
  return out;
}

export interface TaskTotals {
  /** hours */
  work: number;
  /** from resources */
  resCost: number;
  /** fixed amount typed on the task */
  fixed: number;
  total: number;
}

/**
 * Work and cost of every task. A summary adds up what lies below it; an amount typed
 * on a summary counts only while nothing below carries cost, as in the cash-flow plan.
 */
export function totals(p: Project): Map<number, TaskTotals> {
  const map = new Map<number, TaskTotals>();
  for (const t of p.tasks) map.set(t.id, { work: 0, resCost: 0, fixed: t.inactive ? 0 : (t.cost ?? 0), total: 0 });
  for (const a of assignments(p)) {
    const x = map.get(a.task.id)!;
    x.work += a.work;
    x.resCost += a.cost;
  }
  // bottom up
  for (let i = p.tasks.length - 1; i >= 0; i--) {
    const t = p.tasks[i];
    const x = map.get(t.id)!;
    if (!t.summary) {
      x.total = x.fixed + x.resCost;
      continue;
    }
    let below = 0;
    for (let k = i + 1; k < p.tasks.length && p.tasks[k].level > t.level; k++) {
      if (p.tasks[k].level !== t.level + 1) continue;
      const c = map.get(p.tasks[k].id)!;
      x.work += c.work;
      x.resCost += c.resCost;
      below += c.total;
    }
    x.total = below > 0 ? below : x.fixed;
  }
  return map;
}

/** Cost of the whole plan. */
export function planCost(p: Project): number {
  const t = totals(p);
  return p.tasks.filter((x) => x.level === 1).reduce((s, x) => s + (t.get(x.id)?.total ?? 0), 0);
}

export interface Usage {
  resource: Resource;
  /** hours per day number */
  hours: Map<number, number>;
  /** share of the working time per day number, 1 = 100 % */
  units: Map<number, number>;
  /** per task: hours of every day */
  rows: { task: Task; units: number; load: { day: number; hours: number }[] }[];
  work: number;
  cost: number;
  /** days on which more is planned than the resource has */
  over: number[];
}

/** Who works when: per resource the hours of every day, and the days of overload. */
export function usage(p: Project): Usage[] {
  const by = new Map<string, Usage>();
  for (const r of p.resources ?? []) by.set(r.name.toLowerCase(), { resource: r, hours: new Map(), units: new Map(), rows: [], work: 0, cost: 0, over: [] });
  for (const a of assignments(p)) {
    const key = a.resource.name.toLowerCase();
    let u = by.get(key);
    if (!u) by.set(key, (u = { resource: a.resource, hours: new Map(), units: new Map(), rows: [], work: 0, cost: 0, over: [] }));
    u.work += a.work;
    u.cost += a.cost;
    if (a.resource.type !== 'work') {
      u.rows.push({ task: a.task, units: 0, load: [] });
      continue;
    }
    const full = (taskCal(p, a.task).perDay / 60) * a.units;
    const load = loadOf(p, a.task).map((x) => ({ ...x, hours: x.share * full }));
    u.rows.push({ task: a.task, units: a.units, load });
    for (const x of load) {
      u.hours.set(x.day, (u.hours.get(x.day) ?? 0) + x.hours);
      u.units.set(x.day, (u.units.get(x.day) ?? 0) + x.share * a.units);
    }
  }
  for (const u of by.values()) {
    const max = u.resource.maxUnits ?? 1;
    for (const [d, n] of u.units) if (n > max + 0.0001) u.over.push(d);
    u.over.sort((a, b) => a - b);
  }
  return [...by.values()];
}

/** Ids of the tasks that take part in an overload. */
export function overloadedTasks(list: Usage[]): Set<number> {
  const ids = new Set<number>();
  for (const u of list) {
    if (!u.over.length) continue;
    const over = new Set(u.over);
    for (const r of u.rows) if (r.load.some((x) => over.has(x.day))) ids.add(r.task.id);
  }
  return ids;
}

export interface EarnedValue {
  /** Budget at completion: cost of the Terminstand, or of the plan when there is none. */
  bac: number;
  /** Planned value up to the status date. */
  pv: number;
  /** Earned value: budget times progress. */
  ev: number;
  sv: number;
  /** 1 = on schedule, below 1 = behind. */
  spi: number | undefined;
  /** Cost of the plan as it stands now. */
  eac: number;
  rows: { task: Task; bac: number; pv: number; ev: number }[];
  /** Whether a Terminstand was the yardstick. */
  baseline: boolean;
}

/**
 * Earned value at `now`. The yardstick is the given Terminstand (dates and cost as saved),
 * else the current plan. Actual cost is not kept in the plan, so cost variance is left out.
 */
export function earnedValue(p: Project, now: number, base?: { tasks: Task[]; resources?: Resource[] }): EarnedValue {
  const plan = base ? ({ ...p, tasks: base.tasks, resources: base.resources ?? p.resources } as Project) : p;
  const cost = totals(plan);
  const rows: EarnedValue['rows'] = [];
  let bac = 0;
  let pv = 0;
  let ev = 0;
  for (const b of plan.tasks) {
    if (b.summary || b.inactive) continue;
    const c = cost.get(b.id);
    const amount = c ? c.fixed + c.resCost : 0;
    if (!amount) continue;
    const days = workDaysOf(plan, b);
    const done = days.filter((d) => d <= now).length;
    const share = days.length ? done / days.length : b.finish <= now ? 1 : 0;
    const current = p.tasks.find((t) => t.id === b.id);
    const row = { task: current ?? b, bac: amount, pv: amount * share, ev: amount * ((current?.percent ?? 0) / 100) };
    rows.push(row);
    bac += row.bac;
    pv += row.pv;
    ev += row.ev;
  }
  return { bac, pv, ev, sv: ev - pv, spi: pv > 0 ? ev / pv : undefined, eac: planCost(p), rows, baseline: !!base };
}

const totalsCache = new WeakMap<Project, Map<number, TaskTotals>>();
/** `totals`, kept per project object: tables ask for it cell by cell. */
export function totalsOf(p: Project): Map<number, TaskTotals> {
  let m = totalsCache.get(p);
  if (!m) totalsCache.set(p, (m = totals(p)));
  return m;
}

const usageCache = new WeakMap<Project, { list: Usage[]; over: Set<number> }>();
export function usageOf(p: Project): { list: Usage[]; over: Set<number> } {
  let u = usageCache.get(p);
  if (!u) {
    const list = usage(p);
    usageCache.set(p, (u = { list, over: overloadedTasks(list) }));
  }
  return u;
}

export const hoursText = (h: number) => `${(Math.round(h * 10) / 10).toLocaleString('de-DE')} Std.`;
