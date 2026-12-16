import { today } from '../core/dates';
import { parents } from '../core/scheduler';
import type { Project, Task } from '../core/types';
import { LPH_COLORS, LPH_NAMES } from '../core/types';

/** One line of the table: a task, the header of a group, or the project summary. */
export type Row =
  | { kind: 'task'; index: number; task: Task; depth: number }
  | { kind: 'group'; key: string; label: string; count: number; color?: string }
  | { kind: 'project' };

export type GroupBy = 'none' | 'gewerk' | 'lph' | 'bereich' | 'resources' | 'critical' | 'status';

export interface RowOptions {
  /** 'all', a named filter, 'gewerk:<name>' or 'lph:<n>' */
  filter: string;
  group: GroupBy;
  sort: { key: string; dir: 1 | -1 } | null;
  projectSummary: boolean;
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
  switch (filter) {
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

/** The value a column sorts by. */
export function sortValue(t: Task, key: string, row: number): string | number {
  switch (key) {
    case 'name': return t.name.toLocaleLowerCase('de');
    case 'duration': return t.duration;
    case 'start': return t.start;
    case 'finish': return t.finish;
    case 'percent': return t.percent;
    case 'slack': return t.slack ?? 0;
    case 'freeSlack': return t.freeSlack ?? 0;
    case 'lph': return t.lph ?? 99;
    case 'gewerk': return (t.gewerk ?? '￿').toLocaleLowerCase('de');
    case 'bereich': return (t.bereich ?? '￿').toLocaleLowerCase('de');
    case 'resources': return (t.resources || '￿').toLocaleLowerCase('de');
    case 'lateStart': return t.lateStart ?? 0;
    case 'lateFinish': return t.lateFinish ?? 0;
    case 'deadline': return t.deadline ?? Infinity;
    default: return row;
  }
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
  const filtered = o.filter !== 'all';
  const pass = tasks.map((t) => !filtered || matches(t, o.filter, p, hasSucc));
  const cmp = (a: number, b: number) => {
    if (!o.sort) return a - b;
    const va = sortValue(tasks[a], o.sort.key, a);
    const vb = sortValue(tasks[b], o.sort.key, b);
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
        for (const i of g.items.sort(cmp)) rows.push({ kind: 'task', index: i, task: tasks[i], depth: 1 });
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
      rows.push({ kind: 'task', index: i, task: tasks[i], depth: tasks[i].level });
      if (!tasks[i].collapsed) walk(kids[i]);
    }
  };
  walk(top);
  return rows;
}
