import { getCal } from './calendar';
import type { Cal } from './calendar';
import type { Link, LinkType, Project, Split, Task } from './types';

interface Eff {
  from: number;
  to: number;
  type: LinkType;
  lag: number;
}

/** Leaf duration: the sum of the segments when a task has any. */
export function leafDuration(t: Task): number {
  if (t.segments && t.segments.length) return t.segments.reduce((s, x) => s + Math.max(0, x.duration), 0);
  return Math.max(0, Math.round(t.duration) || 0);
}

/** The interruptions that fall inside the task, in order. */
export function validSplits(t: Task): Split[] {
  const work = leafDuration(t);
  const seen = new Set<number>();
  return (t.splits ?? [])
    .map((s) => ({ after: Math.round(s.after), days: Math.round(s.days) }))
    .filter((s) => s.after > 0 && s.after < work && s.days > 0 && !seen.has(s.after) && !!seen.add(s.after))
    .sort((a, b) => a.after - b.after);
}

/** Working days a task stands still between its start and its finish. */
export function pauseDays(t: Task): number {
  return validSplits(t).reduce((s, x) => s + x.days, 0);
}

/** The stretches in which an interrupted task is worked on, as first and last day. */
export function workParts(t: Task, cal: Cal): { start: number; finish: number }[] {
  const splits = validSplits(t);
  if (!splits.length) return [{ start: t.start, finish: t.finish }];
  const parts: { start: number; finish: number }[] = [];
  let pt = cal.atOrAfter(t.start);
  let done = 0;
  for (const s of [...splits, { after: leafDuration(t), days: 0 }]) {
    const len = s.after - done;
    parts.push({ start: cal.dayOf(pt), finish: cal.dayOf(pt + len - 1) });
    pt += len + s.days;
    done = s.after;
  }
  return parts;
}

/** Parent index of every task, from the outline levels. -1 = top level. */
export function parents(tasks: Task[]): number[] {
  const par: number[] = [];
  const stack: number[] = [];
  tasks.forEach((t, i) => {
    while (stack.length && tasks[stack[stack.length - 1]].level >= t.level) stack.pop();
    par.push(stack.length ? stack[stack.length - 1] : -1);
    stack.push(i);
  });
  return par;
}

/**
 * Critical path method on working days. Returns a new project whose tasks carry
 * start, finish, summary, slack and critical flags.
 */
export function schedule(project: Project): Project {
  const cal = getCal(project.calendar);
  const tasks = project.tasks.map((t) => ({ ...t }));
  const n = tasks.length;
  const warnings: string[] = [];

  // Outline levels must not jump by more than one.
  let prev = 0;
  for (const t of tasks) {
    t.level = Math.min(Math.max(1, Math.round(t.level) || 1), prev + 1);
    prev = t.level;
  }

  const par = parents(tasks);
  const children: number[][] = tasks.map(() => []);
  par.forEach((p, i) => p >= 0 && children[p].push(i));
  const isSummary = children.map((c) => c.length > 0);
  const indexOf = new Map<number, number>();
  tasks.forEach((t, i) => indexOf.set(t.id, i));

  const isAncestor = (a: number, x: number) => {
    for (let p = par[x]; p >= 0; p = par[p]) if (p === a) return true;
    return false;
  };
  const leavesOf = (i: number): number[] => {
    if (!isSummary[i]) return [i];
    const out: number[] = [];
    const walk = (k: number) => (isSummary[k] ? children[k].forEach(walk) : out.push(k));
    walk(i);
    return out;
  };

  const work = tasks.map((t, i) => (isSummary[i] ? 0 : leafDuration(t)));
  // what the calculation moves around: the working days plus the interruptions
  const dur = work.map((w, i) => (isSummary[i] ? 0 : w + pauseDays(tasks[i])));

  // A task is out of the calculation when it or one of its summaries is inactive.
  const off = tasks.map(() => false);
  tasks.forEach((t, i) => {
    off[i] = !!t.inactive || (par[i] >= 0 && off[par[i]]);
  });
  /** Children that count for a summary's dates; if none is active, all of them. */
  const counted = children.map((c) => {
    const active = c.filter((k) => !off[k]);
    return active.length ? active : c;
  });

  // A link to a summary applies to every leaf below it.
  let eff: Eff[] = [];
  tasks.forEach((t, i) => {
    t.preds = t.preds.filter((l: Link) => {
      const p = indexOf.get(l.pred);
      return p !== undefined && p !== i && !isAncestor(p, i) && !isAncestor(i, p);
    });
    for (const l of t.preds) {
      const p = indexOf.get(l.pred)!;
      // links from or to an inactive task do not count
      if (off[p] || off[i]) continue;
      for (const leaf of leavesOf(i)) if (!off[leaf]) eff.push({ from: p, to: leaf, type: l.type, lag: l.lag });
    }
  });

  // Topological order (Kahn). Links inside a cycle are dropped with a warning.
  let order: number[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const indeg = new Array<number>(n).fill(0);
    const out: number[][] = tasks.map(() => []);
    par.forEach((p, i) => {
      if (p >= 0) {
        out[i].push(p);
        indeg[p]++;
      }
    });
    for (const e of eff) {
      out[e.from].push(e.to);
      indeg[e.to]++;
    }
    order = [];
    const queue: number[] = [];
    for (let i = 0; i < n; i++) if (indeg[i] === 0) queue.push(i);
    while (queue.length) {
      const i = queue.shift()!;
      order.push(i);
      for (const j of out[i]) if (--indeg[j] === 0) queue.push(j);
    }
    if (order.length === n) break;
    const stuck = new Set<number>();
    for (let i = 0; i < n; i++) if (indeg[i] > 0) stuck.add(i);
    eff = eff.filter((e) => !(stuck.has(e.from) && stuck.has(e.to)));
    warnings.push('Zirkelbezug: Verknüpfungen zwischen den betroffenen Vorgängen wurden bei der Berechnung ignoriert.');
  }

  const incoming: Eff[][] = tasks.map(() => []);
  const outgoing: Eff[][] = tasks.map(() => []);
  for (const e of eff) {
    incoming[e.to].push(e);
    outgoing[e.from].push(e);
  }

  // ---- forward pass ----
  const projStart = cal.atOrAfter(project.start);
  const s = new Array<number>(n).fill(projStart);
  const e = new Array<number>(n).fill(projStart);
  const msEnd = new Array<boolean>(n).fill(false);

  for (const i of order) {
    const t = tasks[i];
    if (isSummary[i]) {
      s[i] = Math.min(...counted[i].map((c) => s[c]));
      e[i] = Math.max(...counted[i].map((c) => e[c]));
      continue;
    }
    const d = dur[i];
    if (t.actualStart !== undefined) {
      // work has begun: the start is a fact and no longer follows the links
      s[i] = cal.atOrAfter(t.actualStart);
      e[i] = s[i] + d;
      continue;
    }
    if (t.manual) {
      s[i] = cal.atOrAfter(Number.isFinite(t.start) ? t.start : project.start);
      e[i] = s[i] + d;
      continue;
    }
    let start = projStart;
    let byFinish = false;
    for (const l of incoming[i]) {
      let bound: number;
      let fin: boolean;
      if (l.type === 'FS') [bound, fin] = [e[l.from] + l.lag, true];
      else if (l.type === 'SS') [bound, fin] = [s[l.from] + l.lag, false];
      else if (l.type === 'FF') [bound, fin] = [e[l.from] + l.lag - d, true];
      else [bound, fin] = [s[l.from] + l.lag - d, false];
      if (bound > start || (bound === start && fin)) {
        start = bound;
        byFinish = fin;
      }
    }
    const cd = t.constraintDate;
    if (cd !== undefined) {
      if (t.constraint === 'SNET' && cal.atOrAfter(cd) > start) [start, byFinish] = [cal.atOrAfter(cd), false];
      if (t.constraint === 'FNET' && cal.endAtOrBefore(cd) - d > start) [start, byFinish] = [cal.endAtOrBefore(cd) - d, true];
      if (t.constraint === 'MSO') [start, byFinish] = [cal.atOrAfter(cd), false];
      if (t.constraint === 'MFO') [start, byFinish] = [cal.endAtOrBefore(cd) - d, true];
    }
    s[i] = Math.max(0, start);
    e[i] = s[i] + d;
    msEnd[i] = byFinish;
  }

  // ---- backward pass ----
  const activeEnds = e.filter((_, i) => !off[i]);
  const projEnd = activeEnds.length ? Math.max(...activeEnds) : projStart;
  const ls = new Array<number>(n).fill(projEnd);
  const lf = new Array<number>(n).fill(projEnd);
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k];
    if (isSummary[i]) continue;
    const t = tasks[i];
    const d = dur[i];
    let late = projEnd;
    const apply = (l: Eff, own: boolean) => {
      if (l.type === 'FS') late = Math.min(late, ls[l.to] - l.lag);
      else if (l.type === 'FF') late = Math.min(late, lf[l.to] - l.lag);
      else if (own && l.type === 'SS') late = Math.min(late, ls[l.to] - l.lag + d);
      else if (own && l.type === 'SF') late = Math.min(late, lf[l.to] - l.lag + d);
    };
    for (const l of outgoing[i]) apply(l, true);
    for (let p = par[i]; p >= 0; p = par[p]) for (const l of outgoing[p]) apply(l, false);
    if (t.deadline !== undefined) late = Math.min(late, cal.endAtOrBefore(t.deadline));
    const cd = t.constraintDate;
    if (cd !== undefined && !t.manual) {
      if (t.constraint === 'SNLT') late = Math.min(late, cal.atOrAfter(cd) + d);
      if (t.constraint === 'FNLT') late = Math.min(late, cal.endAtOrBefore(cd));
      if (t.constraint === 'MSO' || t.constraint === 'MFO') late = Math.min(late, e[i]);
    }
    // an inactive task has no say and no slack
    if (off[i]) late = e[i];
    lf[i] = late;
    ls[i] = late - d;
  }

  // "As late as possible" tasks use up their slack.
  tasks.forEach((t, i) => {
    if (!isSummary[i] && !t.manual && t.actualStart === undefined && t.constraint === 'ALAP' && ls[i] > s[i]) {
      s[i] = ls[i];
      e[i] = lf[i];
    }
  });
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    if (isSummary[i]) {
      s[i] = Math.min(...counted[i].map((c) => s[c]));
      e[i] = Math.max(...counted[i].map((c) => e[c]));
    }
  }

  // ---- results ----
  const slack = new Array<number>(n).fill(0);
  const critical = new Array<boolean>(n).fill(false);
  const freeSlack = new Array<number>(n).fill(0);
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k];
    if (isSummary[i]) continue;
    slack[i] = ls[i] - s[i];
    critical[i] = slack[i] <= 0 && tasks[i].percent < 100 && !off[i];
    // free slack: room before the nearest successor has to move
    let free = projEnd - e[i];
    const gap = (l: Eff, own: boolean) => {
      if (l.type === 'FS') free = Math.min(free, s[l.to] - l.lag - e[i]);
      else if (l.type === 'FF') free = Math.min(free, e[l.to] - l.lag - e[i]);
      else if (own && l.type === 'SS') free = Math.min(free, s[l.to] - l.lag - s[i]);
      else if (own && l.type === 'SF') free = Math.min(free, e[l.to] - l.lag - s[i]);
    };
    for (const l of outgoing[i]) gap(l, true);
    for (let p = par[i]; p >= 0; p = par[p]) for (const l of outgoing[p]) gap(l, false);
    freeSlack[i] = off[i] ? 0 : Math.max(0, Math.min(free, slack[i]));
  }
  for (const i of order) {
    if (!isSummary[i]) continue;
    slack[i] = Math.min(...counted[i].map((c) => slack[c]));
    freeSlack[i] = Math.min(...counted[i].map((c) => freeSlack[c]));
    critical[i] = children[i].some((c) => critical[c]);
    ls[i] = Math.min(...counted[i].map((c) => ls[c]));
    lf[i] = Math.max(...counted[i].map((c) => lf[c]));
  }

  const counters: number[] = [];
  tasks.forEach((t, i) => {
    counters.length = t.level;
    counters[t.level - 1] = (counters[t.level - 1] ?? 0) + 1;
    for (let k = 0; k < t.level - 1; k++) counters[k] = counters[k] ?? 1;
    t.wbs = counters.join('.');
    t.summary = isSummary[i];
    t.slack = slack[i];
    t.freeSlack = freeSlack[i];
    t.critical = critical[i];
    t.lateStart = cal.dayOf(ls[i]);
    t.lateFinish = lf[i] > ls[i] ? cal.dayOf(lf[i] - 1) : t.lateStart;
    t.start = cal.dayOf(s[i]);
    if (isSummary[i]) {
      t.duration = e[i] - s[i];
      t.finish = e[i] > s[i] ? cal.dayOf(e[i] - 1) : t.start;
      t.msEnd = false;
      t.manual = false;
      const leaves = leavesOf(i);
      const total = leaves.reduce((a, c) => a + work[c], 0);
      t.percent = total
        ? Math.round(leaves.reduce((a, c) => a + work[c] * tasks[c].percent, 0) / total)
        : Math.round(leaves.reduce((a, c) => a + tasks[c].percent, 0) / leaves.length);
    } else {
      t.duration = work[i];
      if (dur[i] > 0) {
        t.finish = cal.dayOf(e[i] - 1);
        t.msEnd = false;
      } else {
        // A milestone driven by a finish is shown on that finish day, as in MS Project.
        t.msEnd = msEnd[i] && s[i] > 0;
        t.start = t.msEnd ? cal.dayOf(s[i] - 1) : cal.dayOf(s[i]);
        t.finish = t.start;
      }
    }
  });

  return { ...project, tasks, warnings };
}

/** Last finish of all tasks, or the project start for an empty plan. */
export function projectFinish(p: Project): number {
  return p.tasks.reduce((m, t) => Math.max(m, t.finish), p.start);
}
