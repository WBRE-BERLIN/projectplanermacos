import { today } from '../core/dates';
import { display, kindOf, numeric, parseNumeric } from './fields';
import { parents } from '../core/scheduler';
import type { Project, Task } from '../core/types';
import { LPH_COLORS, LPH_NAMES } from '../core/types';

/** One line of the table: a task, the header of a group, or the project summary. */
export type Row =
  | { kind: 'task'; index: number; task: Task; depth: number; hit?: boolean }
  | { kind: 'group'; key: string; label: string; count: number; color?: string }
  | { kind: 'project' };

export type GroupBy = 'none' | 'gewerk' | 'lph' | 'bereich' | 'resources' | 'critical' | 'status';

export interface RowOptions {
  /** 'all', a named filter, 'gewerk:<name>' or 'lph:<n>' */
  filter: string;
  group: GroupBy;
  sort: { key: string; dir: 1 | -1 } | null;
  projectSummary: boolean;
  highlight?: boolean;
  colFilters?: Record<string, string>;
  customFilters?: CustomFilter[];
}

export type FilterOp = 'contains' | 'eq' | 'ne' | 'gt' | 'lt' | 'empty' | 'notempty';

export const FILTER_OPS: [FilterOp, string][] = [
  ['contains', 'enthält'],
  ['eq', 'ist gleich'],
  ['ne', 'ist ungleich'],
  ['gt', 'ist größer / später als'],
  ['lt', 'ist kleiner / früher als'],
  ['empty', 'ist leer'],
  ['notempty', 'ist nicht leer'],
];

/** A filter the user has put together: conditions on columns, all or any of which must hold. */
export interface CustomFilter {
  name: string;
  any: boolean;
  conds: { key: string; op: FilterOp; value: string }[];
}

function condHolds(t: Task, c: CustomFilter['conds'][number], p: Project): boolean {
  const text = display(t, c.key, p);
  if (c.op === 'empty') return text === '';
  if (c.op === 'notempty') return text !== '';
  const want = c.value.trim();
  if (kindOf(c.key, p) !== 'text') {
    const a = numeric(t, c.key, p);
    const b = parseNumeric(c.key, p, want);
    if (b === undefined) return false;
    if (a === undefined) return c.op === 'ne';
    return c.op === 'gt' ? a > b : c.op === 'lt' ? a < b : c.op === 'ne' ? a !== b : a === b;
  }
  const a = text.toLocaleLowerCase('de');
  const b = want.toLocaleLowerCase('de');
  return c.op === 'contains' ? a.includes(b) : c.op === 'eq' ? a === b : c.op === 'ne' ? a !== b : c.op === 'gt' ? a.localeCompare(b, 'de') > 0 : a.localeCompare(b, 'de') < 0;
}

export function customMatches(t: Task, f: CustomFilter, p: Project): boolean {
  const conds = f.conds.filter((c) => c.key);
  if (!conds.length) return true;
  return f.any ? conds.some((c) => condHolds(t, c, p)) : conds.every((c) => condHolds(t, c, p));
}

export const FILTERS: [string, string][] = [
  ['all', 'Alle Vorgänge'],
  ['critical', 'Kritisch'],
  ['milestones', 'Meilensteine'],
  ['summary', 'Sammelvorgänge'],
  ['incomplete', 'Nicht abgeschlossen'],
  ['inprogress', 'In Arbeit'],
  ['done', 'Abgeschlossen'],
  ['late', 'Verspätet'],
  ['soon', 'Beginn in den nächsten 4 Wochen'],
  ['weeks:3', 'Vorschau: nächste 3 Wochen'],
  ['weeks:6', 'Vorschau: nächste 6 Wochen'],
  ['weeks:12', 'Vorschau: nächste 12 Wochen'],
  ['vertrag', 'Vertragstermine'],
  ['stoerung', 'Mit Störungen'],
  ['warn', 'Mit Warnung der Berechnung'],
  ['unlinked', 'Ohne Verknüpfung'],
  ['constrained', 'Mit Einschränkung oder Stichtag'],
];

export const GROUPS: [GroupBy, string][] = [
  ['none', 'Keine Gruppe'],
  ['gewerk', 'Gewerk'],
  ['lph', 'Leistungsphase'],
  ['bereich', 'Bereich'],
  ['resources', 'Ressource'],
  ['critical', 'Kritisch'],
  ['status', 'Status'],
];

/** Whether a task passes a filter. Summaries are judged like any task. */
export function matches(t: Task, filter: string, p: Project, hasSucc: Set<number>): boolean {
  const now = today();
  if (filter.startsWith('gewerk:')) return (t.gewerk ?? '') === filter.slice(7);
  if (filter.startsWith('lph:')) return String(t.lph ?? '') === filter.slice(4);
  // what is being worked on, or should be, within the coming weeks
  if (filter.startsWith('weeks:')) return !t.summary && t.percent < 100 && t.start <= (p.statusDate ?? now) + 7 * +filter.slice(6) && (t.finish >= (p.statusDate ?? now) || t.percent < 100);
  switch (filter) {
    case 'vertrag': return !!t.vertrag;
    case 'stoerung': return !!t.stoerungen?.length;
    case 'warn': return !!t.warn;
    case 'critical': return !!t.critical;
    case 'milestones': return !t.summary && t.duration === 0;
    case 'summary': return !!t.summary;
    case 'incomplete': return t.percent < 100;
    case 'inprogress': return t.percent > 0 && t.percent < 100;
    case 'done': return t.percent >= 100;
    case 'late': return t.percent < 100 && t.finish < now;
    case 'soon': return !t.summary && t.percent < 100 && t.start >= now && t.start <= now + 28;
    case 'unlinked': return !t.summary && t.preds.length === 0 && !hasSucc.has(t.id);
    case 'constrained': return !t.summary && (t.deadline !== undefined || (t.constraintDate !== undefined && t.constraint !== 'ASAP' && t.constraint !== 'ALAP'));
    default: return true;
  }
}

export function successorSet(p: Project): Set<number> {
  const s = new Set<number>();
  for (const t of p.tasks) for (const l of t.preds) s.add(l.pred);
  return s;
}

/** The value a column sorts by: dates and numbers by value, everything else by its text; empty cells last. */
export function sortValue(t: Task, key: string, p: Project): string | number {
  if (kindOf(key, p) !== 'text') return numeric(t, key, p) ?? Infinity;
  const text = display(t, key, p);
  return text ? text.toLocaleLowerCase('de') : '\uffff';
}

function groupOf(t: Task, by: GroupBy, p: Project): { key: string; label: string; order: number; color?: string } {
  switch (by) {
    case 'gewerk': {
      const i = p.gewerke.findIndex((g) => g.name === t.gewerk);
      return { key: t.gewerk ?? '', label: t.gewerk ?? 'Ohne Gewerk', order: i >= 0 ? i : 9999, color: i >= 0 ? p.gewerke[i].color : undefined };
    }
    case 'lph':
      return t.lph === undefined ? { key: '', label: 'Ohne Leistungsphase', order: 99 } : { key: String(t.lph), label: LPH_NAMES[t.lph], order: t.lph, color: LPH_COLORS[t.lph] };
    case 'bereich':
      return { key: t.bereich ?? '', label: t.bereich ?? 'Ohne Bereich', order: t.bereich ? 0 : 1 };
    case 'resources':
      return { key: t.resources, label: t.resources || 'Ohne Ressource', order: t.resources ? 0 : 1 };
    case 'critical':
      return t.critical ? { key: 'c', label: 'Kritisch', order: 0, color: '#d64545' } : { key: 'n', label: 'Nicht kritisch', order: 1 };
    default:
      if (t.percent >= 100) return { key: 'd', label: 'Abgeschlossen', order: 2 };
      if (t.percent > 0) return { key: 'p', label: 'In Arbeit', order: 0 };
      return { key: 'o', label: 'Noch nicht begonnen', order: 1 };
  }
}

/**
 * The lines to show. Filtering keeps the summaries above a matching task, sorting
 * reorders tasks within their summary, grouping lists the tasks flat under group headers.
 */
export function buildRows(p: Project, o: RowOptions): Row[] {
  const tasks = p.tasks;
  const rows: Row[] = [];
  if (o.projectSummary) rows.push({ kind: 'project' });
  const hasSucc = successorSet(p);
  const colFilters = Object.entries(o.colFilters ?? {});
  const custom = o.filter.startsWith('custom:') ? o.customFilters?.find((f) => f.name === o.filter.slice(7)) : undefined;
  const active = o.filter !== 'all' || colFilters.length > 0;
  const found = tasks.map(
    (t) =>
      (custom ? customMatches(t, custom, p) : matches(t, o.filter, p, hasSucc)) && colFilters.every(([key, value]) => display(t, key, p) === value),
  );
  // highlighting shows every task and only marks the hits
  const filtered = active && !o.highlight;
  const pass = tasks.map((_, i) => !filtered || found[i]);
  const hit = (i: number) => (active && o.highlight ? found[i] : undefined);
  const cmp = (a: number, b: number) => {
    if (!o.sort) return a - b;
    const va = sortValue(tasks[a], o.sort.key, p);
    const vb = sortValue(tasks[b], o.sort.key, p);
    return (va < vb ? -1 : va > vb ? 1 : a - b) * o.sort.dir || a - b;
  };

  if (o.group !== 'none') {
    const groups = new Map<string, { label: string; order: number; color?: string; items: number[] }>();
    tasks.forEach((t, i) => {
      if (t.summary || !pass[i]) return;
      const g = groupOf(t, o.group, p);
      const entry = groups.get(g.key) ?? { label: g.label, order: g.order, color: g.color, items: [] };
      entry.items.push(i);
      groups.set(g.key, entry);
    });
    [...groups.entries()]
      .sort((a, b) => a[1].order - b[1].order || a[1].label.localeCompare(b[1].label, 'de'))
      .forEach(([key, g]) => {
        rows.push({ kind: 'group', key, label: g.label, count: g.items.length, color: g.color });
        for (const i of g.items.sort(cmp)) rows.push({ kind: 'task', index: i, task: tasks[i], depth: 1, hit: hit(i) });
      });
    return rows;
  }

  const par = parents(tasks);
  // with a filter, a summary stays when anything below it matches
  const keep = [...pass];
  if (filtered) {
    for (let i = tasks.length - 1; i >= 0; i--) if (keep[i] && par[i] >= 0) keep[par[i]] = true;
  }
  const kids: number[][] = tasks.map(() => []);
  const top: number[] = [];
  par.forEach((pi, i) => (pi >= 0 ? kids[pi] : top).push(i));
  const walk = (list: number[]) => {
    for (const i of [...list].sort(cmp)) {
      if (!keep[i]) continue;
      rows.push({ kind: 'task', index: i, task: tasks[i], depth: tasks[i].level, hit: hit(i) });
      if (!tasks[i].collapsed) walk(kids[i]);
    }
  };
  walk(top);
  return rows;
}
