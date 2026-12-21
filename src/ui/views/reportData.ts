import { getCal } from '../../core/calendar';
import { today } from '../../core/dates';
import type { Project, Task } from '../../core/types';

/** The day the reports look from: the status date, or today. */
export function reportDay(p: Project): number {
  return p.statusDate ?? today();
}

const active = (p: Project) => p.tasks.filter((t) => !t.inactive);
export const isMilestone = (t: Task) => !t.summary && t.duration === 0;
/** Tasks that carry work: no summaries, no inactive ones. */
export function leaves(p: Project): Task[] {
  return active(p).filter((t) => !t.summary);
}

/** Finished before the report day but not reported complete. */
export function isLate(t: Task, now: number): boolean {
  return !t.summary && !t.inactive && t.percent < 100 && t.finish < now;
}

export interface LateRow {
  task: Task;
  /** working days between the planned finish and the report day */
  days: number;
}

export function lateTasks(p: Project, now = reportDay(p)): LateRow[] {
  const cal = getCal(p.calendar);
  return leaves(p)
    .filter((t) => isLate(t, now))
    .map((task) => ({ task, days: cal.workdaysBetween(task.finish + 1, now) }))
    .sort((a, b) => b.days - a.days);
}

export function missedDeadlines(p: Project): Task[] {
  return active(p).filter((t) => t.deadline !== undefined && t.finish > t.deadline);
}

export function criticalTasks(p: Project): Task[] {
  return leaves(p).filter((t) => t.critical && t.percent < 100).sort((a, b) => a.start - b.start);
}

/** Not finished and starting or running within the next `days` calendar days. */
export function upcomingTasks(p: Project, days: number, now = reportDay(p)): Task[] {
  return leaves(p)
    .filter((t) => t.percent < 100 && t.start <= now + days && t.finish >= now)
    .sort((a, b) => a.start - b.start);
}

export type MsStatus = 'done' | 'late' | 'open';
export interface MilestoneRow {
  task: Task;
  status: MsStatus;
  /** calendar days later (+) or earlier (−) than in the last Terminstand */
  delta?: number;
}

export function lastStand(p: Project) {
  return p.terminstaende[p.terminstaende.length - 1];
}

export function milestoneRows(p: Project, now = reportDay(p)): MilestoneRow[] {
  const base = new Map((lastStand(p)?.tasks ?? []).map((t) => [t.id, t]));
  return leaves(p)
    .filter(isMilestone)
    .map((task) => {
      const b = base.get(task.id);
      return { task, status: (task.percent >= 100 ? 'done' : task.finish < now ? 'late' : 'open') as MsStatus, delta: b ? task.finish - b.finish : undefined };
    })
    .sort((a, b) => a.task.start - b.task.start);
}

/** Share done, weighted by duration; milestones count as one day so that they are not lost. */
export function percentDone(tasks: Task[]): number {
  let sum = 0;
  let done = 0;
  for (const t of tasks) {
    const w = t.duration || 1;
    sum += w;
    done += (w * Math.min(100, Math.max(0, t.percent))) / 100;
  }
  return sum ? Math.round((done / sum) * 100) : 0;
}

export interface Kpis {
  percent: number;
  total: number;
  done: number;
  running: number;
  open: number;
  critical: number;
  late: number;
  milestones: number;
  start: number;
  finish: number;
  /** calendar days from the report day to the project finish; negative when it is past */
  daysLeft: number;
  /** project finish against the last Terminstand, calendar days */
  delta?: number;
  standName?: string;
}

export function kpis(p: Project, now = reportDay(p)): Kpis {
  const l = leaves(p);
  const finish = l.length ? l.reduce((m, t) => Math.max(m, t.finish), -Infinity) : p.start;
  const start = l.length ? l.reduce((m, t) => Math.min(m, t.start), Infinity) : p.start;
  const stand = lastStand(p);
  const standFinish = stand?.tasks.filter((t) => !t.inactive).reduce((m, t) => Math.max(m, t.finish), -Infinity);
  const done = l.filter((t) => t.percent >= 100).length;
  const running = l.filter((t) => t.percent > 0 && t.percent < 100).length;
  return {
    percent: percentDone(l),
    total: l.length,
    done,
    running,
    open: l.length - done - running,
    critical: criticalTasks(p).length,
    late: l.filter((t) => isLate(t, now)).length,
    milestones: l.filter(isMilestone).length,
    start,
    finish,
    daysLeft: finish - now,
    delta: stand && Number.isFinite(standFinish) ? finish - (standFinish as number) : undefined,
    standName: stand?.name,
  };
}

/** Children of every level-1 task, the task itself when it has none. */
export interface PhaseRow {
  task: Task;
  percent: number;
  late: number;
  count: number;
}

export function phases(p: Project, now = reportDay(p)): PhaseRow[] {
  const out: PhaseRow[] = [];
  let cur: { task: Task; kids: Task[] } | null = null;
  const flush = () => {
    if (!cur) return;
    const kids = cur.kids.length ? cur.kids : [cur.task];
    out.push({ task: cur.task, percent: percentDone(kids), late: kids.filter((t) => isLate(t, now)).length, count: kids.length });
  };
  for (const t of p.tasks) {
    if (t.level === 1) {
      flush();
      cur = t.inactive ? null : { task: t, kids: [] };
    } else if (cur && !t.summary && !t.inactive) cur.kids.push(t);
  }
  flush();
  return out;
}

export interface GewerkRow {
  name: string;
  color: string;
  count: number;
  percent: number;
}

export function byGewerk(p: Project): GewerkRow[] {
  const m = new Map<string, Task[]>();
  for (const t of leaves(p)) if (t.gewerk) m.set(t.gewerk, [...(m.get(t.gewerk) ?? []), t]);
  return [...m].map(([name, ts]) => ({ name, color: p.gewerke.find((g) => g.name === name)?.color ?? '#4f7fd9', count: ts.length, percent: percentDone(ts) })).sort((a, b) => b.count - a.count);
}

/** Planned share finished over time (0..100), sampled at `n` points from start to finish. */
export function planCurve(p: Project, n = 40): { day: number; value: number }[] {
  const l = leaves(p);
  if (!l.length) return [];
  const k = kpis(p);
  const span = Math.max(1, k.finish + 1 - k.start);
  const total = l.reduce((s, t) => s + (t.duration || 1), 0);
  const pts: { day: number; value: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const d = k.start + (span * i) / n;
    let v = 0;
    for (const t of l) {
      const w = t.duration || 1;
      const len = t.finish + 1 - t.start;
      v += w * Math.min(1, Math.max(0, len > 0 ? (d - t.start) / len : d >= t.start ? 1 : 0));
    }
    pts.push({ day: d, value: (v / total) * 100 });
  }
  return pts;
}
