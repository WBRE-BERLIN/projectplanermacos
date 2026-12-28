import { totals } from './resources';
import { getCal, taskCal } from './calendar';
import type { Cal } from './calendar';
import { today, ymd } from './dates';
import { leafDuration, parents, projectFinish, schedule, validSplits, workParts } from './scheduler';
import type { Project, Split, Stoerung, Task } from './types';

// ---------- comparing two states of a plan ----------

export type ChangeKind = 'neu' | 'entfallen' | 'verschoben' | 'dauer' | 'umbenannt' | 'fortschritt';

export const CHANGE_DE: Record<ChangeKind, string> = {
  neu: 'neu',
  entfallen: 'entfallen',
  verschoben: 'verschoben',
  dauer: 'Dauer geändert',
  umbenannt: 'umbenannt',
  fortschritt: 'Fortschritt',
};

export interface TaskState {
  name: string;
  start: number;
  finish: number;
  duration: number;
  percent: number;
}

/** One row per task that differs; a task can have changed in several ways at once. */
export interface Change {
  /** Id in the newer state, or in the older one for a task that is gone. */
  id: number;
  name: string;
  wbs?: string;
  summary: boolean;
  milestone: boolean;
  kinds: ChangeKind[];
  before?: TaskState;
  after?: TaskState;
  /** Working days, + = later. 0 for new and dropped tasks. */
  startDelta: number;
  finishDelta: number;
  durationDelta: number;
}

const stateOf = (t: Task): TaskState => ({ name: t.name, start: t.start, finish: t.finish, duration: t.duration, percent: t.percent });

/** Name with the names of all summaries above, to match tasks of two different files. */
function pathKeys(tasks: Task[]): string[] {
  const par = parents(tasks);
  return tasks.map((t, i) => {
    const parts = [t.name.trim().toLowerCase()];
    for (let p = par[i]; p >= 0; p = par[p]) parts.unshift(tasks[p].name.trim().toLowerCase());
    return parts.join(' / ');
  });
}

/**
 * Compares an older state `a` with a newer state `b`. Tasks are matched by id; with `byName`
 * (two separate files) by their name and outline path. Rows come in the order of `b`, dropped tasks last.
 */
export function diffTasks(a: Task[], b: Task[], cal: Cal, byName = false): Change[] {
  const partner = new Map<number, Task>(); // index in b → task in a
  const used = new Set<number>(); // indices in a
  if (byName) {
    const ka = pathKeys(a);
    const queues = new Map<string, number[]>();
    ka.forEach((k, i) => queues.set(k, [...(queues.get(k) ?? []), i]));
    pathKeys(b).forEach((k, i) => {
      const j = queues.get(k)?.shift();
      if (j !== undefined) {
        partner.set(i, a[j]);
        used.add(j);
      }
    });
  } else {
    const index = new Map<number, number>();
    a.forEach((t, i) => index.set(t.id, i));
    b.forEach((t, i) => {
      const j = index.get(t.id);
      if (j !== undefined) {
        partner.set(i, a[j]);
        used.add(j);
      }
    });
  }
  const row = (t: Task, kinds: ChangeKind[], before?: Task, after?: Task): Change => ({
    id: t.id,
    name: t.name,
    wbs: t.wbs,
    summary: !!t.summary,
    milestone: !t.summary && t.duration === 0,
    kinds,
    before: before && stateOf(before),
    after: after && stateOf(after),
    startDelta: before && after ? cal.span(before.start, after.start) : 0,
    finishDelta: before && after ? cal.span(before.finish, after.finish) : 0,
    durationDelta: before && after ? after.duration - before.duration : 0,
  });
  const out: Change[] = [];
  b.forEach((t, i) => {
    const old = partner.get(i);
    if (!old) {
      out.push(row(t, ['neu'], undefined, t));
      return;
    }
    const kinds: ChangeKind[] = [];
    if (old.start !== t.start || old.finish !== t.finish) kinds.push('verschoben');
    if (old.duration !== t.duration) kinds.push('dauer');
    if (old.name !== t.name) kinds.push('umbenannt');
    if (old.percent !== t.percent) kinds.push('fortschritt');
    if (kinds.length) out.push(row(t, kinds, old, t));
  });
  a.forEach((t, i) => {
    if (!used.has(i)) out.push(row(t, ['entfallen'], t, undefined));
  });
  return out;
}

export interface ChangeSummary {
  counts: Record<ChangeKind, number>;
  /** The task whose finish moved most (summaries left out). */
  largest?: Change;
  /** Working days the end of the plan moved, + = later. */
  endDelta: number;
}

export function summarize(changes: Change[], a: Task[], b: Task[], cal: Cal): ChangeSummary {
  const counts: Record<ChangeKind, number> = { neu: 0, entfallen: 0, verschoben: 0, dauer: 0, umbenannt: 0, fortschritt: 0 };
  let largest: Change | undefined;
  for (const c of changes) {
    if (c.summary) continue;
    for (const k of c.kinds) counts[k]++;
    if (c.kinds.includes('verschoben') && Math.abs(c.finishDelta) > Math.abs(largest?.finishDelta ?? 0)) largest = c;
  }
  const end = (tasks: Task[]) => tasks.filter((t) => !t.inactive).reduce((m, t) => Math.max(m, t.finish), -Infinity);
  const endDelta = a.length && b.length ? cal.span(end(a), end(b)) : 0;
  return { counts, largest, endDelta };
}

// ---------- milestone trend analysis ----------

export interface Trend {
  reports: { label: string; day: number }[];
  series: { id: number; name: string; points: (number | undefined)[] }[];
}

/** Dates of the plan's milestones in every saved state and now. */
export function trendData(p: Project): Trend {
  const staende = p.terminstaende
    .map((s) => ({ s, day: Math.floor(Date.parse(s.created) / 86400000) }))
    .filter((x) => Number.isFinite(x.day))
    .sort((x, y) => x.day - y.day);
  const reports = [...staende.map((x) => ({ label: x.s.name, day: x.day })), { label: 'Aktuell', day: p.statusDate ?? today() }];
  const series = p.tasks
    .filter((t) => !t.summary && t.duration === 0 && !t.inactive)
    .map((t) => ({
      id: t.id,
      name: t.name,
      points: [...staende.map((x) => x.s.tasks.find((o) => o.id === t.id)?.finish), t.finish] as (number | undefined)[],
    }));
  return { reports, series };
}

// ---------- cash flow ----------

export interface Cashflow {
  months: { y: number; m: number; amount: number; cumulative: number }[];
  total: number;
  byGewerk: { gewerk: string; amount: number }[];
}

/**
 * Spreads every task's amount evenly over its working days and adds it up per month.
 * An amount at a summary task counts only when none of the tasks below it carries one, so nothing is counted twice;
 * the days of an interruption get no money.
 */
export function cashflow(p: Project): Cashflow {
  const perMonth = new Map<number, number>(); // y * 12 + (m - 1)
  const perGewerk = new Map<string, number>();
  let total = 0;
  const pay = (d: number, amount: number) => {
    const { y, m } = ymd(d);
    perMonth.set(y * 12 + m - 1, (perMonth.get(y * 12 + m - 1) ?? 0) + amount);
  };
  // fixed amounts and the cost of the resources; a summary counts only while nothing below it does
  const sums = totals(p);
  const own = (t: Task) => (t.inactive ? 0 : t.summary ? (t.cost ?? 0) : (sums.get(t.id)?.fixed ?? 0) + (sums.get(t.id)?.resCost ?? 0));
  const has = (t: Task) => own(t) > 0;
  p.tasks.forEach((t, i) => {
    const cost = own(t);
    if (!has(t)) return;
    if (t.summary) {
      for (let k = i + 1; k < p.tasks.length && p.tasks[k].level > t.level; k++) if (has(p.tasks[k])) return;
    }
    total += cost;
    perGewerk.set(t.gewerk ?? '', (perGewerk.get(t.gewerk ?? '') ?? 0) + cost);
    const c = taskCal(p, t);
    const days: number[] = [];
    const parts = t.summary ? [{ start: t.start, finish: t.finish }] : workParts(t, c);
    for (const part of parts) for (let d = part.start; d <= part.finish; d++) if (c.isWorking(d)) days.push(d);
    if (!days.length) pay(t.finish, cost);
    else for (const d of days) pay(d, cost / days.length);
  });
  const keys = [...perMonth.keys()].sort((a, b) => a - b);
  const months: Cashflow['months'] = [];
  let cumulative = 0;
  if (keys.length) {
    for (let k = keys[0]; k <= keys[keys.length - 1]; k++) {
      const amount = perMonth.get(k) ?? 0;
      cumulative += amount;
      months.push({ y: Math.floor(k / 12), m: (k % 12) + 1, amount, cumulative });
    }
  }
  const byGewerk = [...perGewerk.entries()].map(([gewerk, amount]) => ({ gewerk, amount })).sort((a, b) => b.amount - a.amount);
  return { months, total, byGewerk };
}

// ---------- way-time diagram ----------

export interface WegZeit {
  bereiche: string[];
  lines: { gewerk: string; color: string; segments: { bereich: number; start: number; finish: number; id: number; name: string }[] }[];
}

/** Every trade as a line through the areas it works in, in the order of the plan's areas. */
export function wegZeit(p: Project): WegZeit {
  const tasks = p.tasks.filter((t) => !t.summary && !t.inactive && t.gewerk && t.bereich);
  const present = new Set(tasks.map((t) => t.bereich!));
  const bereiche = (p.bereiche ?? []).filter((b) => present.has(b));
  for (const t of tasks) if (!bereiche.includes(t.bereich!)) bereiche.push(t.bereich!);
  const lines: WegZeit['lines'] = [];
  for (const t of tasks) {
    let line = lines.find((l) => l.gewerk === t.gewerk);
    if (!line) {
      line = { gewerk: t.gewerk!, color: p.gewerke.find((g) => g.name === t.gewerk)?.color ?? '#4f7fd9', segments: [] };
      lines.push(line);
    }
    line.segments.push({ bereich: bereiche.indexOf(t.bereich!), start: t.start, finish: t.finish, id: t.id, name: t.name });
  }
  for (const l of lines) l.segments.sort((a, b) => a.start - b.start);
  return { bereiche, lines };
}

// ---------- disturbances ----------

export interface StoerungsReport {
  rows: { taskId: number; taskName: string; stoerung: Stoerung; endDelta: number }[];
  /** The same, summed up per cause ("Verursacher"); '' = none named. */
  byCause: { cause: string; count: number; days: number; endDelta: number }[];
  /** Working days the plan would end earlier without any disturbance. */
  totalDelta: number;
}

/** What each disturbance costs at the end of the plan: the plan is calculated once without it. */
export function stoerungsReport(p: Project): StoerungsReport {
  const cal = getCal(p.calendar);
  const end = projectFinish(p);
  const without = (keep: (t: Task, s: Stoerung) => boolean) => {
    const q = schedule({ ...p, tasks: p.tasks.map((t) => (t.stoerungen?.length ? { ...t, stoerungen: t.stoerungen.filter((s) => keep(t, s)) } : t)) });
    return cal.span(projectFinish(q), end);
  };
  const rows: StoerungsReport['rows'] = [];
  for (const t of p.tasks) {
    for (const s of t.stoerungen ?? []) {
      rows.push({ taskId: t.id, taskName: t.name, stoerung: s, endDelta: without((x, y) => !(x.id === t.id && y.id === s.id)) });
    }
  }
  rows.sort((a, b) => a.stoerung.date - b.stoerung.date);
  // per cause: what the plan would gain if only the disturbances of this one had not happened
  const causes = [...new Set(rows.map((r) => r.stoerung.cause?.trim() || ''))];
  const byCause = causes
    .map((cause) => {
      const own = rows.filter((r) => (r.stoerung.cause?.trim() || '') === cause);
      return { cause, count: own.length, days: own.reduce((n, r) => n + r.stoerung.days, 0), endDelta: without((_, y) => (y.cause?.trim() || '') !== cause) };
    })
    .sort((a, b) => b.endDelta - a.endDelta || b.days - a.days);
  return { rows, byCause, totalDelta: rows.length ? without(() => false) : 0 };
}

// ---------- reporting progress ----------

const chosen = (ids?: number[]) => {
  const set = ids && ids.length ? new Set(ids) : undefined;
  return (t: Task) => !t.summary && !t.inactive && (!set || set.has(t.id));
};

/**
 * "Projekt aktualisieren" / "Wie geplant aktualisieren": everything that should be done by the
 * status date is reported as done, tasks under way get their share.
 */
export function updateProgress(p: Project, status: number, ids?: number[]): Project {
  const pick = chosen(ids);
  let changed = false;
  const tasks = p.tasks.map((t) => {
    if (!pick(t) || t.start > status) return t;
    let next: Task;
    if (t.finish <= status) next = { ...t, percent: 100, actualStart: t.actualStart ?? t.start, actualFinish: t.actualFinish ?? t.finish };
    else {
      const c = taskCal(p, t);
      const all = c.workdaysBetween(t.start, t.finish);
      const pct = all ? Math.round((c.workdaysBetween(t.start, status) / all) * 100) : 0;
      next = { ...t, percent: Math.max(t.percent, Math.min(99, Math.max(1, pct))), actualStart: t.actualStart ?? t.start };
    }
    if (next.percent !== t.percent || next.actualStart !== t.actualStart || next.actualFinish !== t.actualFinish) changed = true;
    return next;
  });
  return changed ? schedule({ ...p, tasks }) : p;
}

/**
 * "Nicht erledigte Arbeit verschieben": tasks that have not begun move behind the status date,
 * tasks under way are interrupted so that the rest goes on the working day after it.
 */
export function rescheduleRemaining(p: Project, status: number, ids?: number[]): Project {
  const pick = chosen(ids);
  let changed = false;
  const tasks = p.tasks.map((t) => {
    if (!pick(t) || t.summary || t.percent >= 100 || t.actualFinish !== undefined || t.start > status) return t;
    const c = taskCal(p, t);
    const next = c.fwd(status + 1);
    if (t.percent <= 0 && t.actualStart === undefined) {
      changed = true;
      return t.manual ? { ...t, start: next } : { ...t, constraint: 'SNET' as const, constraintDate: next };
    }
    const work = leafDuration(t);
    const done = Math.max(1, Math.round((work * t.percent) / 100));
    if (done >= work) return t;
    const splits = validSplits(t);
    // the moment the reported work ends in the plan as it is
    const pausedBefore = splits.filter((s) => s.after < done).reduce((a, s) => a + s.days, 0);
    const doneEnd = c.add(t.start, done + pausedBefore);
    const gap = c.span(doneEnd, next);
    const existing = splits.find((s) => s.after === done)?.days ?? 0;
    if (gap <= existing) return t;
    changed = true;
    const merged: Split[] = [...splits.filter((s) => s.after !== done), { after: done, days: gap }].sort((a, b) => a.after - b.after);
    return { ...t, splits: merged };
  });
  return changed ? schedule({ ...p, tasks }) : p;
}
