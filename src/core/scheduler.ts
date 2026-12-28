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
    .filter((s) => s.after >= 0 && s.after < work && s.days > 0 && !seen.has(s.after) && !!seen.add(s.after))
    .sort((a, b) => a.after - b.after);
}

/** The day a bar ends at, as a boundary: the morning of its last day when it ends as that day begins (08:00), else the next one. */
export function endDay(t: Task, dayStart = 480): number {
  return t.duration > 0 && t.finish > t.start && t.finishTime !== undefined && t.finishTime <= dayStart ? t.finish : t.finish + 1;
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
    // held up right at its start: the work begins after the pause
    if (s.after === 0 && s.days > 0) {
      pt += s.days * per;
      continue;
    }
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
  /** Manually planned summaries keep their own dates. A manual task that only now got tasks below it becomes an ordinary summary. */
  const fixedSum = tasks.map((t, i) => isSummary[i] && !!t.manual && !!t.summary && !project.fromFinish && Number.isFinite(t.start) && Number.isFinite(t.finish));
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
  const startOf = (i: number, d: number, time?: number) => d * DAY + (time ?? (cals[i] === ALL ? P : cals[i]).dayStart);
  const endOf = (i: number, d: number, time?: number) => d * DAY + (time ?? (cals[i] === ALL ? P : cals[i]).dayEnd);

  // A task is out of the calculation when it or one of its summaries is inactive.
  const off = tasks.map(() => false);
  tasks.forEach((t, i) => {
    off[i] = !!t.inactive || (par[i] >= 0 && off[par[i]]);
  });
  /** The nearest summary above that is planned by hand: links from outside end there, and its start holds for the tasks below. */
  const fixedAbove = tasks.map(() => -1);
  tasks.forEach((_, i) => {
    if (par[i] >= 0) fixedAbove[i] = fixedSum[par[i]] ? par[i] : fixedAbove[par[i]];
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
      for (const leaf of leavesOf(i)) {
        if (off[leaf] || (isSummary[i] && fixedAbove[leaf] >= 0 && (fixedAbove[leaf] === i || isAncestor(i, fixedAbove[leaf])))) continue;
        eff.push({ from: p, to: leaf, type: l.type, lag: l.lag, unit: l.unit, pred: l.pred });
      }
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
    // a summary planned by hand keeps its dates whatever its tasks do, so nothing beyond it depends on them
    for (let p = par[i]; p >= 0 && !fixedSum[p]; p = par[p]) for (const l of outgoing[p]) f(l, false);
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

  /** `alapAt`: the late starts of the first pass, for a second one in which the tasks planned as late as possible push their successors. */
  function pass(projStart: number, fixedEnd: number | undefined, allAlap: boolean, alapAt?: number[]) {
    const s = new Array<number>(n).fill(projStart);
    const e = new Array<number>(n).fill(projStart);
    const msEnd = new Array<boolean>(n).fill(false);
    // whether the finish is the end of some work (17:00) and not a point at the start of a day (08:00)
    const endKind = new Array<boolean>(n).fill(false);
    const reason = new Array<Reason>(n).fill('projectStart');
    const drivers: number[][] = tasks.map(() => []);
    const warn = new Array<string | undefined>(n).fill(undefined);
    const suggest = new Array<number | undefined>(n).fill(undefined);
    // The span a summary above sees: a summary planned by hand counts with its own dates and with those of its tasks.
    const lo = s.slice();
    const hi = e.slice();
    const rollUp = (i: number) => {
      for (const c of counted[i]) if (!isSummary[c]) [lo[c], hi[c]] = [s[c], e[c]];
      lo[i] = Math.min(...counted[i].map((c) => lo[c]));
      hi[i] = Math.max(...counted[i].map((c) => hi[c]));
      if (fixedSum[i]) {
        const t = tasks[i];
        s[i] = startOf(i, t.start, t.startTime);
        e[i] = Math.max(s[i], endOf(i, t.finish, t.finishTime));
        endKind[i] = true;
        lo[i] = Math.min(lo[i], s[i]);
        hi[i] = Math.max(hi[i], e[i]);
        return;
      }
      s[i] = lo[i];
      e[i] = hi[i];
      endKind[i] = counted[i].some((c) => e[c] === e[i] && endKind[c]);
    };

    // ---- forward pass ----
    for (const i of order) {
      const t = tasks[i];
      if (isSummary[i]) {
        rollUp(i);
        reason[i] = fixedSum[i] ? 'manual' : 'children';
        continue;
      }
      const c = cals[i];
      const d = dur[i];
      // Where the links and the project start would put the task. As in MS Project, a date before the
      // project start counts when it is asked for, and so do links to tasks that lie before it.
      const above = fixedAbove[i] >= 0 ? startOf(fixedAbove[i], tasks[fixedAbove[i]].start, tasks[fixedAbove[i]].startTime) : undefined;
      let floor = above ?? projStart;
      if (!project.fromFinish) {
        if (t.constraint === 'SNET' && t.constraintDate !== undefined && (above === undefined || fixedSum[par[i]])) floor = Math.min(floor, startOf(i, t.constraintDate, t.constraintTime));
        for (const l of incoming[i]) floor = Math.min(floor, Math.max(s[l.from], above ?? -Infinity));
      }
      let best = floor;
      let key = c.wm(floor);
      let byFinish = false;
      let why = 'projectStart' as Reason;
      let from: number[] = [];
      // a finish that a link puts at the start of a day (08:00) is shown there, as in MS Project
      let endsAt: number | undefined;
      const offer = (x: number, fin: boolean, r: Reason, pred?: number, end?: number) => {
        const k = c.wm(x);
        // the end of a day and the start of the next are the same moment of work: the later clock time decides
        if (k > key || (k === key && x > best) || (k === key && why === 'projectStart')) {
          [best, key, byFinish, why, endsAt] = [x, k, fin, r, end];
          from = pred === undefined ? [] : [pred];
        } else if (k === key && pred !== undefined && why === 'link') from.push(pred);
      };
      for (const l of incoming[i]) {
        const byEnd = l.type === 'FS' || l.type === 'FF';
        const lag = lagOf(l);
        // counting forward ends at the end of a day, counting back at the start of one
        const fin = lag > 0 || (lag === 0 && (byEnd ? endKind[l.from] : msEnd[l.from]));
        const x = shift(l, byEnd ? e[l.from] : s[l.from]);
        offer(l.type === 'FS' || l.type === 'SS' ? x : c.mSub(x, d), fin, 'link', l.pred, !byEnd || l.type === 'FF' ? (fin ? undefined : c.mFwd(x)) : undefined);
      }
      const place = (x: number, fin: boolean) => {
        // a milestone stays on the moment it was given; a task starts on a working day
        s[i] = d > 0 ? c.mFwd(x) : x;
        e[i] = d > 0 ? c.mAdd(s[i], d) : s[i];
        msEnd[i] = d === 0 && fin;
        endKind[i] = d > 0 || fin;
        if (d > 0 && endsAt !== undefined && c.wm(endsAt) === c.wm(e[i])) {
          e[i] = endsAt;
          endKind[i] = byFinish;
        }
      };
      const fixed = t.actualStart !== undefined ? 'actual' : t.manual ? 'manual' : project.calcOff ? 'calcOff' : undefined;
      if (fixed) {
        const at = fixed === 'actual' ? startOf(i, t.actualStart!) : Number.isFinite(t.start) ? startOf(i, t.start, t.startTime) : projStart;
        place(at, d === 0 && at - Math.floor(at / DAY) * DAY >= c.dayEnd && c !== ALL);
        if (fixed === 'manual' && d > 0) {
          // a date set by hand stays, also on a day off, and that day then counts as a day of work
          const first = Math.floor(at / DAY);
          s[i] = at;
          const off1 = c.isWorking(first) ? 0 : c.perDay;
          if (off1) e[i] = d <= c.perDay ? c.offDay(first, d) : c.mAdd((first + 1) * DAY, d - c.perDay);
          const last = t.finish;
          if (last > first && !c.isWorking(last) && c.mSpan(at, last * DAY) + off1 + c.perDay === d) e[i] = c.offDay(last, c.perDay);
        }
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
        if (t.constraint === 'SNET') offer(startOf(i, cd, ct), d === 0 && ct !== undefined && ct >= c.dayEnd && c !== ALL, 'constraint');
        if (t.constraint === 'FNET') offer(fin, true, 'constraint', undefined, endOf(i, cd, ct));
        if (t.constraint === 'MSO') [best, byFinish, why, from, endsAt] = [startOf(i, cd, ct), false, 'constraint', [], undefined];
        if (t.constraint === 'MFO') [best, byFinish, why, from, endsAt] = [fin, true, 'constraint', [], undefined];
      }
      const late = alapAt && t.constraint === 'ALAP' && c.wm(alapAt[i]) > c.wm(best) ? alapAt[i] : undefined;
      if (late !== undefined) [best, byFinish, why, from, endsAt] = [late, d === 0, 'alap', [], undefined];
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
      const multi = !!project.multiCritical && fixedEnd === undefined;
      // With several critical paths a task whose finish drives nothing is an end of its own. Links of its
      // summaries only have a say when it has none itself, as in MS Project.
      const linked = outgoing[i].length > 0;
      let drives = false;
      leaving(i, (l, own) => {
        if (multi && linked && !own) return;
        if (l.type === 'FS' || l.type === 'FF') drives = true;
        if (l.type === 'FS') late = Math.min(late, shift(l, ls[l.to], true));
        else if (l.type === 'FF') late = Math.min(late, shift(l, lf[l.to], true));
        else if (own && l.type === 'SS') late = Math.min(late, c.mAdd(shift(l, ls[l.to], true), d));
        else if (own && l.type === 'SF') late = Math.min(late, c.mAdd(shift(l, lf[l.to], true), d));
      });
      if (multi && !drives) late = Math.min(late, e[i]);
      // finished work has no slack left
      if (t.percent >= 100 && t.actualStart !== undefined) late = e[i];
      if (t.deadline !== undefined) late = Math.min(late, endOf(i, t.deadline));
      const cd = t.constraintDate;
      if (cd !== undefined && !t.manual) {
        if (t.constraint === 'SNLT') late = Math.min(late, c.mAdd(c.mFwd(startOf(i, cd, t.constraintTime)), d));
        if (t.constraint === 'FNLT') late = Math.min(late, endOf(i, cd, t.constraintTime));
        if (t.constraint === 'MSO' || t.constraint === 'MFO') late = Math.min(late, e[i]);
      }
      // planned as late as possible: it never lies later than it may
      if (t.constraint === 'ALAP' && !t.manual) late = Math.max(late, e[i]);
      // an inactive task has no say and no slack
      if (off[i]) late = e[i];
      lf[i] = d > 0 ? c.mEnd(late) : late;
      ls[i] = d > 0 ? c.mSub(lf[i], d) : late;
    }

    // Planned from its end, every task uses up its slack.
    tasks.forEach((t, i) => {
      const movable = !isSummary[i] && !off[i] && !t.manual && !project.calcOff && t.actualStart === undefined;
      if (movable && allAlap) reason[i] = 'projectFinish';
      if (movable && allAlap && cals[i].wm(ls[i]) > cals[i].wm(s[i])) {
        s[i] = dur[i] > 0 ? ls[i] : lf[i];
        e[i] = lf[i];
        // a milestone at the end of the plan sits on the last day, not on the day after
        msEnd[i] = dur[i] === 0;
        reason[i] = 'projectFinish';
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
  let done = pass(start, fixedEnd, !!project.fromFinish);
  // "As late as possible" uses up the slack and takes the successors along
  if (!project.fromFinish && !project.calcOff && tasks.some((t, i) => t.constraint === 'ALAP' && !isSummary[i])) done = pass(start, fixedEnd, false, done.ls);
  const { s, e, ls, lf, msEnd, reason, drivers, warn, suggest, projEnd } = done;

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
    // a summary's slack comes from its own first and last dates, as in MS Project
    const open = counted[i].filter((c) => !(tasks[c].percent >= 100 && tasks[c].actualStart !== undefined) || isSummary[c]);
    ls[i] = Math.min(...(open.length ? open : counted[i]).map((c) => ls[c]));
    lf[i] = Math.max(...counted[i].map((c) => lf[c]));
    startSlack[i] = days(P, P.mSpan(s[i], ls[i]));
    finishSlack[i] = days(P, P.mSpan(e[i], lf[i]));
    slack[i] = Math.min(startSlack[i], finishSlack[i]);
    freeSlack[i] = Math.max(0, Math.min(slack[i], ...counted[i].map((c) => freeSlack[c])));
    critical[i] = slack[i] <= limit && !off[i] && children[i].some((c) => !off[c]) && leavesOf(i).some((c) => tasks[c].percent < 100);
  }

  /** The day and clock time a moment is shown on, as a start or as an end. */
  const asStart = (m: number) => ({ day: Math.floor(m / DAY), time: m - Math.floor(m / DAY) * DAY });
  const asEnd = (m: number) => ({ day: Math.floor((m - 1) / DAY), time: m - Math.floor((m - 1) / DAY) * DAY });
  const counters: number[] = [];
  // leaves first, so that a summary can take the days its tasks show
  /** First and last shown moment below a summary, its own hand-set dates included. */
  const shown: [number, number][] = tasks.map(() => [Infinity, -Infinity]);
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
      const from = Math.min(...counted[i].map((k) => shown[k][0]));
      const to = Math.max(...counted[i].map((k) => shown[k][1]));
      const dayFrom = Math.floor(from / DAY);
      // a plan of 24-hour days ends at midnight, which still belongs to the day before
      const dayTo = to % DAY === 0 ? to / DAY - 1 : Math.floor(to / DAY);
      if (!fixedSum[i]) {
        t.start = dayFrom;
        t.finish = dayTo;
        t.startTime = from - t.start * DAY;
        t.finishTime = to - t.finish * DAY;
      }
      t.duration = e[i] > s[i] ? days(P, fixedSum[i] ? P.mSpan(s[i], e[i]) : P.mSpan(from, to)) : 0;
      t.durUnit = undefined;
      t.lateStart = Math.min(...kids.map((k) => k.lateStart ?? t.start));
      t.lateFinish = Math.max(...kids.map((k) => k.lateFinish ?? t.finish));
      t.msEnd = false;
      t.manual = fixedSum[i];
      const leaves = leavesOf(i);
      const total = leaves.reduce((a, k) => a + work[k], 0);
      t.percent = total
        ? Math.round(leaves.reduce((a, k) => a + work[k] * tasks[k].percent, 0) / total)
        : leaves.every((k) => tasks[k].percent >= 100) ? 100 : 0;
    } else if (dur[i] > 0) {
      const a = asStart(s[i]);
      const z = c !== ALL && e[i] - Math.floor(e[i] / DAY) * DAY === c.dayStart ? asStart(e[i]) : asEnd(e[i]);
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
      // It stays on a day off when it was put there.
      const at = reason[i] !== 'link' && reason[i] !== 'projectStart' ? (t.msEnd ? asEnd(s[i]) : asStart(s[i])) : t.msEnd ? asEnd(c.mEnd(s[i])) : asStart(c.mFwd(s[i]));
      t.start = at.day;
      t.finish = at.day;
      t.startTime = at.time;
      t.finishTime = at.time;
      t.duration = 0;
      t.lateStart = t.msEnd ? asEnd(c.mEnd(ls[i])).day : asStart(c.mFwd(ls[i])).day;
      t.lateFinish = t.lateStart;
    }
    const own: [number, number] = [t.start * DAY + (t.startTime ?? 0), t.finish * DAY + (t.finishTime ?? DAY)];
    const below = isSummary[i] ? counted[i] : [];
    shown[i] = [Math.min(own[0], ...below.map((k) => shown[k][0])), Math.max(own[1], ...below.map((k) => shown[k][1]))];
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
