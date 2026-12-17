import { ALL_DAYS, getCal, taskCal } from './calendar';
import type { Cal } from './calendar';
import { fmt } from './dates';
import type { Link, LinkType, Project, Reason, Split, Task } from './types';

interface Eff {
  from: number;
  to: number;
  type: LinkType;
  lag: number;
  unit?: 'e' | '%';
  /** Id of the task the link is stored on comes from `pred`: the predecessor's id. */
  pred: number;
}

/** Minutes of a day: moments are day * DAY + minute of the day. */
export const DAY = 1440;

/** Leaf duration: the sum of the segments when a task has any. */
export function leafDuration(t: Task): number {
  if (t.segments && t.segments.length) return t.segments.reduce((s, x) => s + Math.max(0, x.duration), 0);
  return Math.max(0, +t.duration || 0);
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

/** Working days a task is held up by reported disturbances. */
export function stoerDays(t: Task): number {
  return (t.stoerungen ?? []).reduce((s, x) => s + Math.max(0, Math.round(x.days) || 0), 0);
}

/** The stretches in which an interrupted task is worked on, as first and last day. */
export function workParts(t: Task, cal: Cal): { start: number; finish: number }[] {
  const splits = validSplits(t);
  if (!splits.length) return [{ start: t.start, finish: t.finish }];
  const parts: { start: number; finish: number }[] = [];
  const per = cal.perDay;
  let pt = cal.wm(t.start * DAY + (t.startTime ?? 0));
  let done = 0;
  const work = leafDuration(t);
  for (const s of [...splits, { after: work, days: 0 }]) {
    // days lost to disturbances lengthen the last stretch
    const len = Math.round((s.after - done + (s.after === work ? stoerDays(t) : 0)) * per);
    const from = cal.mFwd(cal.mSub(cal.mAdd(0, pt + 1), 1));
    parts.push({ start: Math.floor(from / DAY), finish: Math.floor((cal.mAdd(from, len) - 1) / DAY) });
    pt += len + s.days * per;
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
 * Critical path method. Positions are moments in minutes (day * 1440 + minute of the day).
 * Every task counts its duration in the working minutes of its own calendar.
 * Returns a new project whose tasks carry start, finish, summary, slack and critical flags.
 */
export function schedule(project: Project): Project {
  const P = getCal(project.calendar);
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

  const cals = tasks.map((t, i) => (isSummary[i] ? P : taskCal(project, { ...t, summary: false })));
  const work = tasks.map((t, i) => (isSummary[i] ? 0 : leafDuration(t)));
  // what the calculation moves around, in working minutes: the work plus interruptions and disturbances
  const dur = work.map((w, i) => (isSummary[i] ? 0 : Math.round((w + pauseDays(tasks[i]) + stoerDays(tasks[i])) * cals[i].perDay)));
  const ALL = getCal(ALL_DAYS);
  /** A day given as a start or as an end. Continuous tasks keep the project's hours, as in MS Project. */
  const startOf = (i: number, d: number, time?: number) => d * DAY + (time ?? (cals[i] === ALL ? P.dayStart : 0));
  const endOf = (i: number, d: number, time?: number) => (time !== undefined ? d * DAY + time : cals[i] === ALL ? d * DAY + P.dayEnd : (d + 1) * DAY);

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
      for (const leaf of leavesOf(i)) if (!off[leaf]) eff.push({ from: p, to: leaf, type: l.type, lag: l.lag, unit: l.unit, pred: l.pred });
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
  /** Links that leave a task or one of its summaries. `own` = the task's own. */
  const leaving = (i: number, f: (l: Eff, own: boolean) => void) => {
    for (const l of outgoing[i]) f(l, true);
    for (let p = par[i]; p >= 0; p = par[p]) for (const l of outgoing[p]) f(l, false);
  };

  /** A link's lag in minutes: percent lags refer to the predecessor's duration. */
  const lagOf = (l: Eff) =>
    l.unit === '%'
      ? Math.round((l.lag / 100) * (isSummary[l.from] ? 0 : dur[l.from]))
      : Math.round(l.lag * (l.unit === 'e' ? DAY : cals[l.to].perDay));
  /** Moves a moment by the link's lag, counted in the successor's working time or in clock time. */
  const shift = (l: Eff, b: number, back = false) => {
    const lag = back ? -lagOf(l) : lagOf(l);
    if (!lag) return b;
    // a share of a continuous duration is continuous as well
    if (l.unit === 'e' || (l.unit === '%' && tasks[l.from].elapsed)) return b + lag;
    const c = cals[l.to];
    return lag > 0 ? c.mAdd(b, lag) : c.mSub(b, -lag);
  };

  function pass(projStart: number, fixedEnd: number | undefined, allAlap: boolean) {
    const s = new Array<number>(n).fill(projStart);
    const e = new Array<number>(n).fill(projStart);
    const msEnd = new Array<boolean>(n).fill(false);
    const reason = new Array<Reason>(n).fill('projectStart');
    const drivers: number[][] = tasks.map(() => []);
    const warn = new Array<string | undefined>(n).fill(undefined);
    const suggest = new Array<number | undefined>(n).fill(undefined);
    const rollUp = (i: number) => {
      s[i] = Math.min(...counted[i].map((c) => s[c]));
      e[i] = Math.max(...counted[i].map((c) => e[c]));
    };

    // ---- forward pass ----
    for (const i of order) {
      const t = tasks[i];
      if (isSummary[i]) {
        rollUp(i);
        reason[i] = 'children';
        continue;
      }
      const c = cals[i];
      const d = dur[i];
      // where the links and the project start would put the task
      let best = projStart;
      let key = c.wm(projStart);
      let byFinish = false;
      let why = 'projectStart' as Reason;
      let from: number[] = [];
      const offer = (x: number, fin: boolean, r: Reason, pred?: number) => {
        const k = c.wm(x);
        if (k > key || (k === key && fin && !byFinish)) {
          [best, key, byFinish, why] = [x, k, fin, r];
          from = pred === undefined ? [] : [pred];
        } else if (k === key && pred !== undefined && why === 'link' && fin === byFinish) from.push(pred);
      };
      for (const l of incoming[i]) {
        if (l.type === 'FS') offer(shift(l, e[l.from]), true, 'link', l.pred);
        else if (l.type === 'SS') offer(shift(l, s[l.from]), false, 'link', l.pred);
        else if (l.type === 'FF') offer(c.mSub(shift(l, e[l.from]), d), true, 'link', l.pred);
        else offer(c.mSub(shift(l, s[l.from]), d), false, 'link', l.pred);
      }
      const place = (x: number, fin: boolean) => {
        // a milestone stays on the boundary it was given; a task starts on a working day
        s[i] = d > 0 || !fin ? c.mFwd(x) : x;
        e[i] = d > 0 ? c.mAdd(s[i], d) : s[i];
        msEnd[i] = fin;
      };
      const fixed = t.actualStart !== undefined ? 'actual' : t.manual ? 'manual' : project.calcOff ? 'calcOff' : undefined;
      if (fixed) {
        place(fixed === 'actual' ? startOf(i, t.actualStart!) : Number.isFinite(t.start) ? startOf(i, t.start, t.startTime) : projStart, false);
        if (t.actualStart !== undefined && t.actualFinish !== undefined && d > 0) {
          // reported finished: the end of that day's work, or of the day itself when it was a day off
          const af = t.actualFinish;
          e[i] = Math.max(s[i] + 1, c !== ALL && c.isWorking(af) ? af * DAY + c.dayEnd : endOf(i, af));
        }
        reason[i] = fixed;
        drivers[i] = from;
        if (fixed !== 'actual' && why === 'link' && key > c.wm(s[i])) {
          suggest[i] = Math.floor(c.mFwd(best) / DAY);
          warn[i] = `Die Verknüpfungen lassen den Anfang frühestens am ${fmt(suggest[i])} zu.`;
        }
        continue;
      }
      const cd = t.constraintDate;
      if (cd !== undefined) {
        const ct = t.constraintTime;
        const fin = d > 0 ? c.mSub(endOf(i, cd, ct), d) : endOf(i, cd, ct);
        if (t.constraint === 'SNET') offer(startOf(i, cd, ct), false, 'constraint');
        if (t.constraint === 'FNET') offer(fin, true, 'constraint');
        if (t.constraint === 'MSO') [best, byFinish, why, from] = [startOf(i, cd, ct), false, 'constraint', []];
        if (t.constraint === 'MFO') [best, byFinish, why, from] = [fin, true, 'constraint', []];
      }
      place(best, byFinish);
      reason[i] = why;
      drivers[i] = from;
    }

    // ---- backward pass ----
    const activeEnds = e.filter((_, i) => !off[i] && !isSummary[i]);
    const projEnd = fixedEnd ?? (activeEnds.length ? Math.max(...activeEnds) : projStart);
    const ls = new Array<number>(n).fill(projEnd);
    const lf = new Array<number>(n).fill(projEnd);
    for (let k = order.length - 1; k >= 0; k--) {
      const i = order[k];
      if (isSummary[i]) continue;
      const t = tasks[i];
      const c = cals[i];
      const d = dur[i];
      let late = projEnd;
      let free = true;
      leaving(i, (l, own) => {
        if (l.type === 'FS') late = Math.min(late, shift(l, ls[l.to], true));
        else if (l.type === 'FF') late = Math.min(late, shift(l, lf[l.to], true));
        else if (own && l.type === 'SS') late = Math.min(late, c.mAdd(shift(l, ls[l.to], true), d));
        else if (own && l.type === 'SF') late = Math.min(late, c.mAdd(shift(l, lf[l.to], true), d));
        else return;
        free = false;
      });
      // with several critical paths, a task nothing depends on is its own end
      if (free && project.multiCritical && fixedEnd === undefined) late = e[i];
      if (t.deadline !== undefined) late = Math.min(late, endOf(i, t.deadline));
      const cd = t.constraintDate;
      if (cd !== undefined && !t.manual) {
        if (t.constraint === 'SNLT') late = Math.min(late, c.mAdd(c.mFwd(startOf(i, cd, t.constraintTime)), d));
        if (t.constraint === 'FNLT') late = Math.min(late, endOf(i, cd, t.constraintTime));
        if (t.constraint === 'MSO' || t.constraint === 'MFO') late = Math.min(late, e[i]);
      }
      // an inactive task has no say and no slack
      if (off[i]) late = e[i];
      lf[i] = d > 0 ? c.mEnd(late) : late;
      ls[i] = d > 0 ? c.mSub(lf[i], d) : late;
    }

    // "As late as possible" tasks use up their slack.
    tasks.forEach((t, i) => {
      const movable = !isSummary[i] && !off[i] && !t.manual && !project.calcOff && t.actualStart === undefined;
      if (movable && allAlap) reason[i] = 'projectFinish';
      if (movable && (allAlap || t.constraint === 'ALAP') && cals[i].wm(ls[i]) > cals[i].wm(s[i])) {
        s[i] = dur[i] > 0 ? ls[i] : lf[i];
        e[i] = lf[i];
        // a milestone at the end of the plan sits on the last day, not on the day after
        msEnd[i] = dur[i] === 0;
        reason[i] = allAlap ? 'projectFinish' : 'alap';
      }
    });
    for (const i of order) if (isSummary[i]) rollUp(i);
    return { s, e, ls, lf, msEnd, reason, drivers, warn, suggest, projEnd };
  }

  let start = P.mFwd(project.start * DAY + (project.startTime ?? 0));
  let fixedEnd: number | undefined;
  if (project.fromFinish) {
    // first find out how early the plan has to begin to end on the given day
    fixedEnd = P.mEnd(((project.finish ?? project.start) + 1) * DAY);
    const probe = pass((P.base + 7) * DAY, fixedEnd, false);
    const starts = probe.ls.filter((_, i) => !isSummary[i] && !off[i]);
    start = starts.length ? P.mFwd(Math.min(...starts)) : P.mFwd(fixedEnd - DAY);
  }
  const { s, e, ls, lf, msEnd, reason, drivers, warn, suggest, projEnd } = pass(start, fixedEnd, !!project.fromFinish);

  // ---- results ----
  const limit = Math.max(0, project.criticalSlack ?? 0);
  /** Working minutes as days of the task's calendar. */
  const days = (c: Cal, m: number) => Math.round((m / c.perDay) * 100) / 100;
  const slack = new Array<number>(n).fill(0);
  const startSlack = new Array<number>(n).fill(0);
  const finishSlack = new Array<number>(n).fill(0);
  const critical = new Array<boolean>(n).fill(false);
  const freeSlack = new Array<number>(n).fill(0);
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k];
    if (isSummary[i]) continue;
    const c = cals[i];
    startSlack[i] = days(c, c.mSpan(s[i], ls[i]));
    finishSlack[i] = days(c, c.mSpan(e[i], lf[i]));
    slack[i] = Math.min(startSlack[i], finishSlack[i]);
    critical[i] = slack[i] <= limit && tasks[i].percent < 100 && !off[i];
    // free slack: room before the nearest successor has to move
    let free = c.mSpan(e[i], projEnd);
    leaving(i, (l, own) => {
      if (l.type === 'FS') free = Math.min(free, c.mSpan(e[i], shift(l, s[l.to], true)));
      else if (l.type === 'FF') free = Math.min(free, c.mSpan(e[i], shift(l, e[l.to], true)));
      else if (own && l.type === 'SS') free = Math.min(free, c.mSpan(s[i], shift(l, s[l.to], true)));
      else if (own && l.type === 'SF') free = Math.min(free, c.mSpan(s[i], shift(l, e[l.to], true)));
    });
    freeSlack[i] = off[i] ? 0 : Math.max(0, Math.min(days(c, free), slack[i]));
  }
  for (const i of order) {
    if (!isSummary[i]) continue;
    slack[i] = Math.min(...counted[i].map((c) => slack[c]));
    startSlack[i] = Math.min(...counted[i].map((c) => startSlack[c]));
    finishSlack[i] = Math.min(...counted[i].map((c) => finishSlack[c]));
    freeSlack[i] = Math.min(...counted[i].map((c) => freeSlack[c]));
    critical[i] = children[i].some((c) => critical[c]);
    ls[i] = Math.min(...counted[i].map((c) => ls[c]));
    lf[i] = Math.max(...counted[i].map((c) => lf[c]));
  }

  /** The day and clock time a moment is shown on, as a start or as an end. */
  const asStart = (m: number) => ({ day: Math.floor(m / DAY), time: m - Math.floor(m / DAY) * DAY });
  const asEnd = (m: number) => ({ day: Math.floor((m - 1) / DAY), time: m - Math.floor((m - 1) / DAY) * DAY });
  const counters: number[] = [];
  // leaves first, so that a summary can take the days its tasks show
  const byDepth = tasks.map((_, i) => i).sort((a, b) => Number(isSummary[a]) - Number(isSummary[b]) || tasks[b].level - tasks[a].level);
  for (const i of byDepth) {
    const t = tasks[i];
    const c = cals[i];
    t.summary = isSummary[i];
    t.slack = slack[i];
    t.startSlack = startSlack[i];
    t.finishSlack = finishSlack[i];
    t.freeSlack = freeSlack[i];
    t.critical = critical[i];
    t.reason = reason[i];
    t.drivers = drivers[i].length ? drivers[i] : undefined;
    t.warn = warn[i];
    t.suggest = suggest[i];
    if (isSummary[i]) {
      const kids = counted[i].map((k) => tasks[k]);
      const from = Math.min(...kids.map((k) => k.start * DAY + (k.startTime ?? 0)));
      const to = Math.max(...kids.map((k) => k.finish * DAY + (k.finishTime ?? DAY)));
      t.start = Math.min(...kids.map((k) => k.start));
      t.finish = Math.max(...kids.map((k) => k.finish));
      t.startTime = from - t.start * DAY;
      t.finishTime = to - t.finish * DAY;
      t.duration = e[i] > s[i] ? days(P, P.mSpan(from, to)) : 0;
      t.durUnit = undefined;
      t.lateStart = Math.min(...kids.map((k) => k.lateStart ?? t.start));
      t.lateFinish = Math.max(...kids.map((k) => k.lateFinish ?? t.finish));
      t.msEnd = false;
      t.manual = false;
      const leaves = leavesOf(i);
      const total = leaves.reduce((a, k) => a + work[k], 0);
      t.percent = total
        ? Math.round(leaves.reduce((a, k) => a + work[k] * tasks[k].percent, 0) / total)
        : Math.round(leaves.reduce((a, k) => a + tasks[k].percent, 0) / leaves.length);
    } else if (dur[i] > 0) {
      const a = asStart(s[i]);
      const z = asEnd(e[i]);
      t.start = a.day;
      t.startTime = a.time;
      t.finish = z.day;
      // a finish reported for a day off is shown at the usual end of the day
      t.finishTime = z.time === DAY && c !== ALL ? c.dayEnd : z.time;
      // a task that was reported finished shows the days it really took
      t.duration =
        t.actualStart !== undefined && t.actualFinish !== undefined
          ? Math.max(Math.min(1, work[i]), days(c, c.mSpan(s[i], e[i])) - pauseDays(t) - stoerDays(t))
          : work[i];
      t.lateStart = asStart(ls[i]).day;
      t.lateFinish = asEnd(lf[i]).day;
      t.msEnd = false;
    } else {
      // A milestone driven by a finish is shown at that finish, as in MS Project.
      t.msEnd = msEnd[i] && c.wm(s[i]) > 0;
      const at = t.msEnd ? asEnd(c.mEnd(s[i])) : asStart(c.mFwd(s[i]));
      t.start = at.day;
      t.finish = at.day;
      t.startTime = at.time;
      t.finishTime = at.time;
      t.duration = 0;
      t.lateStart = t.msEnd ? asEnd(c.mEnd(ls[i])).day : asStart(c.mFwd(ls[i])).day;
      t.lateFinish = t.lateStart;
    }
  }
  tasks.forEach((t) => {
    counters.length = t.level;
    counters[t.level - 1] = (counters[t.level - 1] ?? 0) + 1;
    for (let k = 0; k < t.level - 1; k++) counters[k] = counters[k] ?? 1;
    t.wbs = counters.join('.');
  });

  return { ...project, start: project.fromFinish ? Math.floor(start / DAY) : project.start, tasks, warnings };
}

/** Last finish of all tasks, or the project start for an empty plan. */
export function projectFinish(p: Project): number {
  return p.tasks.reduce((m, t) => Math.max(m, t.finish), p.start);
}
