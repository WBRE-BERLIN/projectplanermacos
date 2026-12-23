import type { Cal } from './calendar';
import { ymd } from './dates';
import type { Project, Task, Zusage } from './types';

// ---------- decisions of the client ----------

export type DecisionState = 'done' | 'overdue' | 'due' | 'later';
export const DECISION_DE: Record<DecisionState, string> = { done: 'Entschieden', overdue: 'Überfällig', due: 'Fällig', later: 'Später' };

export interface Decision {
  task: Task;
  /** Row number in the plan. */
  nr: number;
  /** Day the decision is planned for (finish of the task). */
  planned: number;
  /** Last day without moving the end of the project: planned day plus total slack. */
  latest: number;
  /** Direct successors: what waits for the decision. */
  waiting: Task[];
  state: DecisionState;
}

/**
 * Everything the client has to decide, earliest first. "Due" means planned within `weeks` from `now`.
 */
export function decisions(p: Project, cal: Cal, now: number, weeks = 6): Decision[] {
  const out: Decision[] = [];
  p.tasks.forEach((t, i) => {
    if (!t.entscheidung || t.inactive) return;
    const slack = Math.floor(t.slack ?? 0);
    const planned = t.finish;
    // negative slack: the decision is needed before the day it is planned for
    const latest = slack ? cal.dayOf(cal.atOrAfter(planned) + slack) : planned;
    const waiting = p.tasks.filter((s) => !s.inactive && s.preds.some((l) => l.pred === t.id));
    const state: DecisionState = t.percent >= 100 ? 'done' : planned < now ? 'overdue' : planned <= now + weeks * 7 ? 'due' : 'later';
    out.push({ task: t, nr: i + 1, planned, latest, waiting, state });
  });
  return out.sort((a, b) => a.planned - b.planned || a.nr - b.nr);
}

// ---------- weekly plan ("Last Planner") ----------

export const GRUENDE = ['Vorleistung fehlt', 'Material fehlt', 'Personal fehlt', 'Planung/Freigabe fehlt', 'Witterung', 'Sonstiges'];

/** Day number of the Monday of the week `d` lies in. */
export function weekOf(d: number): number {
  const wd = ymd(d).wd; // 0 = Sunday
  return d - ((wd + 6) % 7);
}

/** Not kept yet, but the week is not over and no reason is given: nothing to judge. */
export const isOpen = (z: Zusage, now: number): boolean => !z.done && !z.grund && z.week + 6 >= now;

/** Share of kept promises, 0..1; undefined without promises and while some are still open on day `now`. */
export function ppc(list: Zusage[], now = Infinity): number | undefined {
  return list.length && !list.some((z) => isOpen(z, now)) ? list.filter((z) => z.done).length / list.length : undefined;
}

export const inWeek = (p: Project, week: number): Zusage[] => (p.zusagen ?? []).filter((z) => z.week === week);

/** Who answers for a task: the named party, else the company of its trade. */
export function werOf(p: Project, t: Task): string {
  return t.beteiligter || p.gewerke.find((g) => g.name === t.gewerk)?.firma || t.gewerk || '';
}

/**
 * Promises the plan suggests for a week: every task without children that runs in it
 * and is not finished, unless the week already holds a promise for it.
 */
export function proposals(p: Project, week: number): Omit<Zusage, 'id'>[] {
  const have = new Set(inWeek(p, week).map((z) => z.taskId));
  return p.tasks
    .filter((t) => !t.summary && !t.inactive && t.percent < 100 && t.start <= week + 6 && t.finish >= week && !have.has(t.id))
    .map((t) => ({ week, taskId: t.id, text: t.name, wer: werOf(p, t) }));
}

export function addZusagen(p: Project, items: Omit<Zusage, 'id'>[]): Project {
  if (!items.length) return p;
  let next = (p.zusagen ?? []).reduce((m, z) => Math.max(m, z.id), 0) + 1;
  return { ...p, zusagen: [...(p.zusagen ?? []), ...items.map((z) => ({ ...z, id: next++ }))] };
}

export function updateZusage(p: Project, id: number, patch: Partial<Zusage>): Project {
  return { ...p, zusagen: (p.zusagen ?? []).map((z) => (z.id === id ? { ...z, ...patch } : z)) };
}

export function removeZusage(p: Project, id: number): Project {
  const zusagen = (p.zusagen ?? []).filter((z) => z.id !== id);
  return { ...p, zusagen: zusagen.length ? zusagen : undefined };
}

/** The `n` weeks up to and including `week`, oldest first, with their share of kept promises. */
export function ppcTrend(p: Project, week: number, n = 8, now = Infinity): { week: number; count: number; done: number; ppc: number | undefined }[] {
  const out = [];
  for (let k = n - 1; k >= 0; k--) {
    const w = week - k * 7;
    const list = inWeek(p, w);
    out.push({ week: w, count: list.length, done: list.filter((z) => z.done).length, ppc: ppc(list, now) });
  }
  return out;
}

/** Why promises were not kept, most frequent first; promises without a reason count as "ohne Angabe", open ones not at all. */
export function reasons(list: Zusage[], now = Infinity): { grund: string; count: number }[] {
  const by = new Map<string, number>();
  for (const z of list) if (!z.done && !isOpen(z, now)) by.set(z.grund || 'ohne Angabe', (by.get(z.grund || 'ohne Angabe') ?? 0) + 1);
  return [...by.entries()].map(([grund, count]) => ({ grund, count })).sort((a, b) => b.count - a.count || a.grund.localeCompare(b.grund));
}
