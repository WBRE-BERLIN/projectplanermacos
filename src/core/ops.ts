import { taskCal } from './calendar';
import { day, parseDurationEx, today, ymd } from './dates';
import { leafDuration, parents, pauseDays, schedule, stoerDays, validSplits } from './scheduler';
import type { Link, LinkType, Project, Split, Task, Terminstand } from './types';
import { LINK_DE } from './types';

export const DEFAULT_GEWERKE = [
  { name: 'Planung', color: '#5b8def' },
  { name: 'Bauherr', color: '#7c8aa5' },
  { name: 'Behörde', color: '#9aa3b2' },
  { name: 'Vergabe', color: '#e3823a' },
  { name: 'Baustelleneinrichtung', color: '#8d6e63' },
  { name: 'Erdbau', color: '#a1887f' },
  { name: 'Rohbau', color: '#78909c' },
  { name: 'Dach', color: '#c0504d' },
  { name: 'Fassade', color: '#d9a520' },
  { name: 'Fenster', color: '#3aa6b9' },
  { name: 'Elektro', color: '#f2b233' },
  { name: 'HLS', color: '#34a372' },
  { name: 'Trockenbau', color: '#b05ac8' },
  { name: 'Estrich', color: '#8bb33a' },
  { name: 'Maler', color: '#e57fa5' },
  { name: 'Bodenbelag', color: '#7a6ad8' },
  { name: 'Außenanlagen', color: '#4caf50' },
];

export function newProject(name = 'Neues Projekt'): Project {
  const t = today();
  const wd = ymd(t).wd;
  const monday = t - ((wd + 6) % 7);
  return {
    name,
    start: monday,
    calendar: { workWeek: [false, true, true, true, true, true, false], bundesland: 'BE', exceptions: [] },
    tasks: [],
    gewerke: DEFAULT_GEWERKE.map((g) => ({ ...g })),
    terminstaende: [],
    nextId: 1,
  };
}

export function blankTask(id: number, level = 1, start = 0): Task {
  return {
    id,
    name: '',
    level,
    duration: 1,
    manual: false,
    start,
    finish: start,
    constraint: 'ASAP',
    preds: [],
    percent: 0,
    resources: '',
    notes: '',
  };
}

/** Index range [i, end) covering a task and all its descendants. */
export function subtreeEnd(tasks: Task[], i: number): number {
  let end = i + 1;
  while (end < tasks.length && tasks[end].level > tasks[i].level) end++;
  return end;
}

/** Rows that are visible when collapsed summaries hide their children. Returns task indices. */
export function visibleRows(tasks: Task[]): number[] {
  const rows: number[] = [];
  let hideBelow = Infinity;
  tasks.forEach((t, i) => {
    if (t.level > hideBelow) return;
    hideBelow = Infinity;
    rows.push(i);
    if (t.collapsed && i + 1 < tasks.length && tasks[i + 1].level > t.level) hideBelow = t.level;
  });
  return rows;
}

// ---------- predecessors as text, MS Project style: "3;5AA+2t;7EA-1t" ----------

const DE_TO_TYPE: Record<string, LinkType> = { EA: 'FS', AA: 'SS', EE: 'FF', AE: 'SF', FS: 'FS', SS: 'SS', FF: 'FF', SF: 'SF' };

/** Type and lag of a link as MS Project writes them: "", "AA", "EA+2t", "EA+3ft", "AA+50%". */
export function linkText(l: Link): string {
  const type = l.type === 'FS' && !l.lag ? '' : LINK_DE[l.type];
  const unit = l.unit === '%' ? '%' : l.unit === 'e' ? 'ft' : 't';
  const lag = l.lag ? `${l.lag > 0 ? '+' : '-'}${Math.abs(l.lag)}${unit}` : '';
  return `${type}${lag}`;
}

/** Reads a lag such as "2t", "1w", "3ft" or "50%". */
export function parseLag(text: string): { lag: number; unit?: 'e' | '%' } | undefined {
  const s = text.trim();
  if (!s) return { lag: 0 };
  const pct = /^(\d+(?:[.,]\d+)?)\s*%$/.exec(s);
  if (pct) return { lag: Math.round(parseFloat(pct[1].replace(',', '.'))), unit: '%' };
  const d = parseDurationEx(s);
  if (!d || d.estimated) return undefined;
  return d.elapsed ? { lag: d.days, unit: 'e' } : { lag: d.days };
}

export function formatPreds(task: Task, tasks: Task[]): string {
  return task.preds
    .map((l) => {
      const row = tasks.findIndex((t) => t.id === l.pred) + 1;
      if (!row) return '';
      return `${row}${linkText(l)}`;
    })
    .filter(Boolean)
    .join(';');
}

/** Returns undefined when the text cannot be read. Row numbers are 1-based positions. */
export function parsePreds(text: string, tasks: Task[]): Link[] | undefined {
  const out: Link[] = [];
  for (const part of text.split(/[;,]/)) {
    const s = part.trim();
    if (!s) continue;
    const m = /^(\d+)\s*([A-Za-z]{2})?\s*(?:([+-])\s*(\d+(?:[.,]\d+)?\s*(?:[A-Za-z]*|%)))?$/.exec(s);
    if (!m) return undefined;
    const target = tasks[+m[1] - 1];
    if (!target) return undefined;
    const type = m[2] ? DE_TO_TYPE[m[2].toUpperCase()] : 'FS';
    if (!type) return undefined;
    const lag = parseLag(m[4] ?? '');
    if (!lag) return undefined;
    if (m[3] === '-') lag.lag = -lag.lag;
    if (!out.some((l) => l.pred === target.id)) out.push({ pred: target.id, type, ...lag });
  }
  return out;
}

// ---------- edits. Each returns a new, rescheduled project. ----------

function withTasks(p: Project, tasks: Task[], extra: Partial<Project> = {}): Project {
  return schedule({ ...p, ...extra, tasks });
}

export function updateTask(p: Project, id: number, patch: Partial<Task>): Project {
  return withTasks(
    p,
    p.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
  );
}

/**
 * Progress as in MS Project: the first progress fixes the start where it is now
 * ("actual start"); back at 0 % the task follows its links again.
 */
export function setPercent(p: Project, ids: number[], percent: number): Project {
  const set = new Set(ids);
  return withTasks(
    p,
    p.tasks.map((t) => {
      if (!set.has(t.id) || t.summary) return t;
      return { ...t, percent, actualStart: percent > 0 ? (t.actualStart ?? t.start) : undefined, actualFinish: percent >= 100 ? (t.actualFinish ?? t.finish) : undefined };
    }),
  );
}

/**
 * Reports when work really began or ended. An actual finish completes the task;
 * taking it away again leaves the task in progress.
 */
export function setActual(p: Project, id: number, patch: { actualStart?: number | null; actualFinish?: number | null }): Project {
  const t = p.tasks.find((x) => x.id === id);
  if (!t || t.summary) return p;
  const next: Partial<Task> = {};
  if (patch.actualStart === null) Object.assign(next, { actualStart: undefined, actualFinish: undefined, percent: 0 });
  else if (patch.actualStart !== undefined) Object.assign(next, { actualStart: patch.actualStart, percent: Math.max(1, t.percent) });
  if (patch.actualFinish === null) Object.assign(next, { actualFinish: undefined, percent: t.percent >= 100 ? 50 : t.percent });
  else if (patch.actualFinish !== undefined) {
    const start = Math.min(next.actualStart ?? t.actualStart ?? t.start, patch.actualFinish);
    Object.assign(next, { actualStart: start, actualFinish: patch.actualFinish, percent: 100 });
  }
  return updateTask(p, id, next);
}

export function updateTasks(p: Project, ids: number[], patch: Partial<Task>): Project {
  const set = new Set(ids);
  return withTasks(
    p,
    p.tasks.map((t) => (set.has(t.id) ? { ...t, ...patch } : t)),
  );
}

/** Entering a start date: a manual task moves; an automatic one gets "Anfang nicht früher als", as in MS Project. */
export function setStart(p: Project, id: number, date: number): Project {
  const t = p.tasks.find((x) => x.id === id);
  if (!t || t.summary) return p;
  if (t.manual) return updateTask(p, id, { start: date });
  return updateTask(p, id, { constraint: 'SNET', constraintDate: date });
}

/** Entering a finish date: a manual task changes its duration; an automatic one gets "Ende nicht früher als". */
export function setFinish(p: Project, id: number, date: number): Project {
  const t = p.tasks.find((x) => x.id === id);
  if (!t || t.summary) return p;
  if (t.manual) {
    const d = taskCal(p, t).workdaysBetween(t.start, date) - pauseDays(t) - stoerDays(t);
    return updateTask(p, id, { duration: Math.max(0, d), segments: undefined });
  }
  return updateTask(p, id, { constraint: 'FNET', constraintDate: date });
}

/** Dragging the right edge of a bar: the finish date sets the duration. */
export function setDurationByFinish(p: Project, id: number, date: number): Project {
  const t = p.tasks.find((x) => x.id === id);
  if (!t || t.summary) return p;
  const d = Math.max(1, taskCal(p, t).workdaysBetween(t.start, date) - pauseDays(t) - stoerDays(t));
  return setDuration(p, id, d);
}

/** Changing the duration of a task with segments scales the last segment. */
export function setDuration(p: Project, id: number, duration: number): Project {
  const t = p.tasks.find((x) => x.id === id);
  if (!t || t.summary) return p;
  if (t.segments?.length) {
    const others = t.segments.slice(0, -1).reduce((s, x) => s + x.duration, 0);
    const last = t.segments[t.segments.length - 1];
    const segments = [...t.segments.slice(0, -1), { ...last, duration: Math.max(0, duration - others) }];
    return updateTask(p, id, { segments, duration });
  }
  return updateTask(p, id, { duration });
}

/** Inserts a blank task before row `index` (or appends), at the level of the row it displaces. */
export function insertTask(p: Project, index: number, patch: Partial<Task> = {}): { project: Project; id: number } {
  const at = Math.min(Math.max(index, 0), p.tasks.length);
  const level = p.tasks[at]?.level ?? p.tasks[at - 1]?.level ?? 1;
  const task = { ...blankTask(p.nextId, level, p.start), created: today(), ...patch, id: p.nextId };
  const tasks = [...p.tasks.slice(0, at), task, ...p.tasks.slice(at)];
  return { project: withTasks(p, tasks, { nextId: p.nextId + 1 }), id: task.id };
}

/** Appends a task after the last row; used when typing into the empty rows below the plan. */
export function appendTask(p: Project, patch: Partial<Task>): { project: Project; id: number } {
  const last = p.tasks[p.tasks.length - 1];
  const level = last ? (last.summary ? last.level + 1 : last.level) : 1;
  const task = { ...blankTask(p.nextId, level, p.start), created: today(), ...patch, id: p.nextId };
  return { project: withTasks(p, [...p.tasks, task], { nextId: p.nextId + 1 }), id: task.id };
}

export function deleteTasks(p: Project, ids: number[]): Project {
  const kill = new Set<number>();
  p.tasks.forEach((t, i) => {
    if (ids.includes(t.id)) for (let k = i; k < subtreeEnd(p.tasks, i); k++) kill.add(p.tasks[k].id);
  });
  const tasks = p.tasks
    .filter((t) => !kill.has(t.id))
    .map((t) => ({ ...t, preds: t.preds.filter((l) => !kill.has(l.pred)) }));
  return withTasks(p, tasks);
}

export function indent(p: Project, ids: number[], delta: 1 | -1): Project {
  const tasks = p.tasks.map((t) => ({ ...t }));
  const done = new Set<number>();
  for (let i = 0; i < tasks.length; i++) {
    if (!ids.includes(tasks[i].id) || done.has(i)) continue;
    const end = subtreeEnd(tasks, i);
    if (delta === 1 && (i === 0 || tasks[i].level > tasks[i - 1].level)) continue;
    if (delta === -1 && tasks[i].level <= 1) continue;
    for (let k = i; k < end; k++) {
      tasks[k].level += delta;
      done.add(k);
    }
  }
  return withTasks(p, tasks);
}

/** Moves the selected task (with its subtree) one sibling position up or down. */
export function moveTask(p: Project, id: number, dir: 1 | -1): Project {
  const tasks = p.tasks;
  const i = tasks.findIndex((t) => t.id === id);
  if (i < 0) return p;
  const end = subtreeEnd(tasks, i);
  const block = tasks.slice(i, end);
  const rest = [...tasks.slice(0, i), ...tasks.slice(end)];
  let at: number;
  if (dir === -1) {
    if (i === 0) return p;
    // jump over the previous sibling subtree
    let k = i - 1;
    while (k > 0 && tasks[k].level > tasks[i].level) k--;
    if (tasks[k].level !== tasks[i].level) return p;
    at = k;
  } else {
    if (end >= tasks.length || tasks[end].level !== tasks[i].level) return p;
    at = subtreeEnd(tasks, end) - block.length;
  }
  return withTasks(p, [...rest.slice(0, at), ...block, ...rest.slice(at)]);
}

/** Links the tasks in row order with Ende-Anfang, like the chain button in MS Project. */
export function linkTasks(p: Project, ids: number[]): Project {
  const ordered = p.tasks.filter((t) => ids.includes(t.id));
  if (ordered.length < 2) return p;
  const add = new Map<number, number>();
  for (let i = 1; i < ordered.length; i++) add.set(ordered[i].id, ordered[i - 1].id);
  return withTasks(
    p,
    p.tasks.map((t) => {
      const pred = add.get(t.id);
      if (pred === undefined || t.preds.some((l) => l.pred === pred)) return t;
      return { ...t, preds: [...t.preds, { pred, type: 'FS' as LinkType, lag: 0 }] };
    }),
  );
}

/** Removes links between the selected tasks; with one task selected, all its predecessors. */
export function unlinkTasks(p: Project, ids: number[]): Project {
  const set = new Set(ids);
  return withTasks(
    p,
    p.tasks.map((t) => {
      if (!set.has(t.id)) return t;
      return { ...t, preds: ids.length === 1 ? [] : t.preds.filter((l) => !set.has(l.pred)) };
    }),
  );
}

export function addLink(p: Project, predId: number, succId: number, type: LinkType = 'FS'): Project {
  if (predId === succId) return p;
  const par = parents(p.tasks);
  const pi = p.tasks.findIndex((t) => t.id === predId);
  const si = p.tasks.findIndex((t) => t.id === succId);
  if (pi < 0 || si < 0) return p;
  for (let k = par[si]; k >= 0; k = par[k]) if (k === pi) return p;
  for (let k = par[pi]; k >= 0; k = par[k]) if (k === si) return p;
  if (p.tasks[si].preds.some((l) => l.pred === predId)) return p;
  return updateTask(p, succId, { preds: [...p.tasks[si].preds, { pred: predId, type, lag: 0 }] });
}

// ---------- Terminstände ----------

export function addTerminstand(p: Project, name: string, meta: Pick<Terminstand, 'anlass' | 'comment'> = {}): Project {
  const id = p.terminstaende.reduce((m, t) => Math.max(m, t.id), 0) + 1;
  const ts: Terminstand = {
    id,
    name: name.trim() || `Terminstand ${id}`,
    created: new Date().toISOString(),
    tasks: p.tasks.map((t) => ({ ...t, preds: t.preds.map((l) => ({ ...l })), segments: t.segments?.map((s) => ({ ...s })) })),
    start: p.start,
    ...(meta.anlass ? { anlass: meta.anlass } : {}),
    ...(meta.comment ? { comment: meta.comment } : {}),
  };
  return { ...p, terminstaende: [...p.terminstaende, ts] };
}

export function updateTerminstand(p: Project, id: number, patch: Partial<Terminstand>): Project {
  return { ...p, terminstaende: p.terminstaende.map((t) => (t.id === id ? { ...t, ...patch } : t)) };
}

/** A saved state as a plan of its own, to try things out without touching the main plan. */
export function draftFrom(p: Project, id: number): Project | undefined {
  const ts = p.terminstaende.find((t) => t.id === id);
  if (!ts) return undefined;
  const tasks = ts.tasks.map((t) => ({ ...t, preds: t.preds.map((l) => ({ ...l })), segments: t.segments?.map((s) => ({ ...s })) }));
  // the draft keeps the state it came from, so that it can be compared with it
  return schedule({ ...p, name: `${p.name} – Entwurf`, start: ts.start, tasks, terminstaende: [{ ...ts, tasks: ts.tasks.map((t) => ({ ...t })) }], nextId: Math.max(p.nextId, ...tasks.map((t) => t.id + 1)) });
}

export function restoreTerminstand(p: Project, id: number): Project {
  const ts = p.terminstaende.find((t) => t.id === id);
  if (!ts) return p;
  const tasks = ts.tasks.map((t) => ({ ...t, preds: t.preds.map((l) => ({ ...l })), segments: t.segments?.map((s) => ({ ...s })) }));
  const nextId = Math.max(p.nextId, ...tasks.map((t) => t.id + 1));
  return schedule({ ...p, start: ts.start, tasks, nextId });
}

export function deleteTerminstand(p: Project, id: number): Project {
  return { ...p, terminstaende: p.terminstaende.filter((t) => t.id !== id) };
}

// ---------- file format ----------

export const FILE_VERSION = 1;

export function serialize(p: Project): string {
  const { warnings: _w, ...rest } = p;
  return JSON.stringify({ format: 'projectplaner', version: FILE_VERSION, project: rest }, null, 1);
}

export function deserialize(text: string): Project {
  const data = JSON.parse(text);
  if (data?.format !== 'projectplaner' || !data.project) throw new Error('Keine ProjectPlaner-Datei.');
  if (data.version > FILE_VERSION) throw new Error('Die Datei stammt aus einer neueren Version von ProjectPlaner.');
  const base = newProject();
  const p: Project = { ...base, ...data.project };
  p.tasks = (p.tasks ?? []).map((t: Task) => ({ ...blankTask(t.id), ...t }));
  p.terminstaende = p.terminstaende ?? [];
  p.nextId = Math.max(p.nextId ?? 1, ...p.tasks.map((t) => t.id + 1));
  return schedule(p);
}

export { day };

// ---------- outline, clipboard, recurring tasks ----------

/** Shows the outline down to `level`; deeper summaries are collapsed. 0 = everything. */
export function showOutlineLevel(p: Project, level: number): Project {
  return withTasks(
    p,
    p.tasks.map((t) => ({ ...t, collapsed: level > 0 && t.level >= level })),
  );
}

/** The selected tasks with everything below them, in plan order. */
export function withSubtrees(p: Project, ids: number[]): Task[] {
  const out: Task[] = [];
  const seen = new Set<number>();
  p.tasks.forEach((t, i) => {
    if (!ids.includes(t.id)) return;
    for (let k = i; k < subtreeEnd(p.tasks, i); k++) {
      if (!seen.has(p.tasks[k].id)) {
        seen.add(p.tasks[k].id);
        out.push(p.tasks[k]);
      }
    }
  });
  return out;
}

/**
 * Inserts copies of `tasks` before row `index`. Links among the copies are kept;
 * links to tasks outside are kept as long as those tasks exist.
 */
export function pasteTasks(p: Project, index: number, tasks: Task[]): { project: Project; ids: number[] } {
  if (!tasks.length) return { project: p, ids: [] };
  const at = Math.min(Math.max(index, 0), p.tasks.length);
  const targetLevel = p.tasks[at]?.level ?? p.tasks[at - 1]?.level ?? 1;
  const shift = targetLevel - Math.min(...tasks.map((t) => t.level));
  const newId = new Map<number, number>();
  tasks.forEach((t, i) => newId.set(t.id, p.nextId + i));
  const exists = new Set(p.tasks.map((t) => t.id));
  const copies = tasks.map((t) => ({
    ...t,
    id: newId.get(t.id)!,
    level: t.level + shift,
    segments: t.segments?.map((s) => ({ ...s })),
    created: today(),
    preds: t.preds.filter((l) => newId.has(l.pred) || exists.has(l.pred)).map((l) => ({ ...l, pred: newId.get(l.pred) ?? l.pred })),
  }));
  const all = [...p.tasks.slice(0, at), ...copies, ...p.tasks.slice(at)];
  return { project: withTasks(p, all, { nextId: p.nextId + tasks.length }), ids: copies.map((t) => t.id) };
}

/** A summary with one task per date, each pinned to its day ("periodischer Vorgang"). */
export function addRecurring(p: Project, index: number, name: string, duration: number, dates: number[]): { project: Project; id: number } {
  const at = Math.min(Math.max(index, 0), p.tasks.length);
  const level = p.tasks[at]?.level ?? p.tasks[at - 1]?.level ?? 1;
  const head = { ...blankTask(p.nextId, level, p.start), name };
  const items = dates.map((d, i) => ({
    ...blankTask(p.nextId + 1 + i, level + 1, d),
    name: `${name} ${i + 1}`,
    duration,
    constraint: 'SNET' as const,
    constraintDate: d,
  }));
  const tasks = [...p.tasks.slice(0, at), head, ...items, ...p.tasks.slice(at)];
  return { project: withTasks(p, tasks, { nextId: p.nextId + 1 + items.length }), id: head.id };
}

/** Changes or removes one link. */
export function setLink(p: Project, succId: number, predId: number, patch: Partial<Link> | null): Project {
  const t = p.tasks.find((x) => x.id === succId);
  if (!t) return p;
  const preds = patch === null ? t.preds.filter((l) => l.pred !== predId) : t.preds.map((l) => (l.pred === predId ? { ...l, ...patch } : l));
  return updateTask(p, succId, { preds });
}

/** Row numbers of the tasks that follow this one, MS Project style. */
export function formatSuccs(task: Task, tasks: Task[]): string {
  const out: string[] = [];
  tasks.forEach((t, i) => {
    const l = t.preds.find((x) => x.pred === task.id);
    if (!l) return;
    out.push(`${i + 1}${linkText(l)}`);
  });
  return out.join(';');
}

// ---------- moving rows, interruptions, replacing text ----------

/**
 * Moves the given tasks (with everything below them) so that they stand before row `index`.
 * They take the outline level of the row they displace; ids and links stay.
 */
export function moveTasks(p: Project, ids: number[], index: number): Project {
  const block = withSubtrees(p, ids);
  if (!block.length) return p;
  const moving = new Set(block.map((t) => t.id));
  const at = Math.min(Math.max(index, 0), p.tasks.length);
  // the row the block lands in front of; one of the moved rows is no target
  let anchor = at;
  while (anchor < p.tasks.length && moving.has(p.tasks[anchor].id)) anchor++;
  const before = p.tasks.slice(0, anchor).filter((t) => !moving.has(t.id));
  const after = p.tasks.slice(anchor).filter((t) => !moving.has(t.id));
  const targetLevel = after[0]?.level ?? before[before.length - 1]?.level ?? 1;
  const shift = targetLevel - Math.min(...block.map((t) => t.level));
  const next = [...before, ...block.map((t) => ({ ...t, level: t.level + shift })), ...after];
  if (next.every((t, i) => t.id === p.tasks[i].id && t.level === p.tasks[i].level)) return p;
  return withTasks(p, next);
}

/** Interrupts a task after `after` working days for `days` working days. */
export function addSplit(p: Project, id: number, after: number, days: number): Project | string {
  const t = p.tasks.find((x) => x.id === id);
  if (!t || t.summary) return 'Ein Sammelvorgang lässt sich nicht unterbrechen.';
  const work = leafDuration(t);
  if (work < 2) return 'Der Vorgang ist zu kurz, um ihn zu unterbrechen.';
  if (!(after > 0 && after < work)) return `Die Unterbrechung muss nach 1 bis ${work - 1} Arbeitstagen beginnen.`;
  if (!(days > 0)) return 'Die Unterbrechung dauert mindestens einen Arbeitstag.';
  const splits: Split[] = [...validSplits(t).filter((s) => s.after !== after), { after, days }];
  return updateTask(p, id, { splits });
}

export function clearSplits(p: Project, ids: number[]): Project {
  return updateTasks(p, ids, { splits: undefined });
}

export const TEXT_FIELDS: [('name' | 'resources' | 'gewerk' | 'bereich' | 'notes'), string][] = [
  ['name', 'Vorgangsname'],
  ['resources', 'Ressourcennamen'],
  ['gewerk', 'Gewerk'],
  ['bereich', 'Bereich'],
  ['notes', 'Notizen'],
];

/** Replaces text in one field, ignoring case. `ids` limits it to those tasks. */
export function replaceText(p: Project, key: (typeof TEXT_FIELDS)[number][0], find: string, replacement: string, ids?: number[]): { project: Project; count: number } {
  if (!find) return { project: p, count: 0 };
  const re = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  let count = 0;
  const tasks = p.tasks.map((t) => {
    if (ids && !ids.includes(t.id)) return t;
    const old = (t[key] ?? '') as string;
    const next = old.replace(re, () => replacement);
    if (next === old) return t;
    count++;
    return { ...t, [key]: key === 'gewerk' || key === 'bereich' ? next || undefined : next };
  });
  if (!count) return { project: p, count };
  const names = new Set(p.gewerke.map((g) => g.name));
  const added = key === 'gewerk' ? [...new Set(tasks.map((t) => t.gewerk).filter((g): g is string => !!g && !names.has(g)))].map((name) => ({ name, color: '#4f7fd9' })) : [];
  return { project: withTasks(p, tasks, { gewerke: [...p.gewerke, ...added] }), count };
}

// ---------- templates and inserted projects ----------

/** A plan as a fresh start: moved to begin on `start`, without progress, saved states and status date. */
export function asTemplate(p: Project, start: number, name?: string): Project {
  const delta = start - p.start;
  const move = (d: number | undefined) => (d === undefined ? undefined : d + delta);
  const tasks = p.tasks.map((t) => ({
    ...t,
    start: t.start + delta,
    finish: t.finish + delta,
    constraintDate: move(t.constraintDate),
    deadline: move(t.deadline),
    percent: 0,
    actualStart: undefined,
    actualFinish: undefined,
    stoerungen: undefined,
    created: today(),
  }));
  return schedule({ ...p, name: name ?? p.name, start, finish: move(p.finish), statusDate: undefined, tasks, terminstaende: [], print: undefined });
}

/**
 * Inserts another plan as a summary with all its tasks before row `index` ("Teilprojekt einfügen").
 * It is a copy: later changes to the other file do not arrive here. Tasks that hung on the
 * other plan's start keep their dates through "Anfang nicht früher als".
 */
export function insertProject(p: Project, index: number, other: Project, name: string): { project: Project; ids: number[] } {
  if (!other.tasks.length) return { project: p, ids: [] };
  const headId = Math.max(0, ...other.tasks.map((t) => t.id)) + 1;
  const head: Task = { ...blankTask(headId, 1, other.start), name };
  const body = other.tasks.map((t) => {
    const loose = !t.summary && !t.manual && t.actualStart === undefined && t.reason === 'projectStart';
    return { ...t, level: t.level + 1, ...(loose ? { constraint: 'SNET' as const, constraintDate: t.start } : {}) };
  });
  const known = new Set(p.gewerke.map((g) => g.name));
  const gewerke = [...p.gewerke, ...other.gewerke.filter((g) => !known.has(g.name))];
  // own fields with the same name are the same field
  const fields = [...(p.customFields ?? [])];
  const fieldId = new Map<string, string>();
  for (const f of other.customFields ?? []) {
    const same = fields.find((x) => x.name === f.name && x.type === f.type);
    if (same) fieldId.set(f.id, same.id);
    else {
      const id = fields.some((x) => x.id === f.id) ? `${f.id}_${headId}` : f.id;
      fields.push({ ...f, id });
      fieldId.set(f.id, id);
    }
  }
  const mapped = [head, ...body].map((t) => (t.custom ? { ...t, custom: Object.fromEntries(Object.entries(t.custom).map(([k, v]) => [fieldId.get(k) ?? k, v])) } : t));
  return pasteTasks({ ...p, gewerke, customFields: fields.length ? fields : undefined }, index, mapped);
}
