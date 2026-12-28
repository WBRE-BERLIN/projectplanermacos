import { getCal, holidays } from './calendar';
import { toIso, ymd } from './dates';
import { endDay, parents, schedule } from './scheduler';
import type { LinkType, Project, Task } from './types';
import type { Cell } from './xlsx';

/**
 * A plan prepared for Takto, the web tool for site schedules. Takto reads Microsoft Project's XML, but
 * works in whole working days of one calendar, links tasks and milestones only (no summaries), knows
 * "not earlier than" as its only constraint and contract dates only on milestones. Everything else is
 * translated here, so that Takto calculates the same dates and has nothing to leave out.
 */

export interface TaktoCounts {
  groups: number;
  tasks: number;
  milestones: number;
  links: number;
  trades: number;
}

export interface TaktoPlan {
  xml: string;
  /** The list that gives the entries their trades, first row = heading; undefined when no task has one. */
  trades?: Cell[][];
  /** The same for the direct way, from any level: number of the task in the file => trade. */
  tradeByUid: Record<string, string>;
  /** What only the list of trades leaves out. */
  listNote?: string;
  counts: TaktoCounts;
  /** What was translated and what stays behind, one sentence each. */
  notes: string[];
}

/** An entry in Takto's terms. A point p is the start of working day p and the end of working day p - 1. */
interface Entry {
  t: Task;
  uid: number;
  level: number;
  name: string;
  kind: 'group' | 'task' | 'milestone';
  /** First and last point. */
  s: number;
  f: number;
  /** Has to be held on its day, because no link puts it there. */
  pin: boolean;
  day: number;
  last: number;
  deadline?: number;
}
interface TLink {
  from: number;
  to: number;
  type: LinkType;
  lag: number;
}

const LINK_NR: Record<LinkType, number> = { FF: 0, FS: 1, SF: 2, SS: 3 };
/** The list of trades names at most this many levels above an entry. */
const TRADE_LEVELS = 4;
/** More links than this are not made of one link between two summaries. */
const MAX_EXPANDED = 24;

const esc = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
/** "a, b und c" */
const listText = (parts: (string | number | false | undefined)[]) => parts.filter((v): v is string => typeof v === 'string').join(', ').replace(/, ([^,]*)$/, ' und $1');
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many.replace('#', String(n)));

export function toTakto(project: Project): TaktoPlan {
  const p = schedule(project);
  const cal = getCal(p.calendar);
  /** The last working day on or before a day. */
  const back = (d: number) => cal.endNorm(d + 1) - 1;
  const tasks = p.tasks;
  const par = parents(tasks);
  const index = new Map(tasks.map((t, i) => [t.id, i]));
  const off = tasks.map(() => false);
  tasks.forEach((t, i) => (off[i] = !!t.inactive || (par[i] >= 0 && off[par[i]])));
  const kids: number[][] = tasks.map(() => []);
  par.forEach((a, i) => a >= 0 && kids[a].push(i));
  const leavesOf = (i: number): number[] => (tasks[i].summary ? kids[i].flatMap(leavesOf) : off[i] ? [] : [i]);
  const inside = (i: number, top: number) => {
    for (let a = i; a >= 0; a = par[a]) if (a === top) return true;
    return false;
  };

  let summaryLinks = 0;
  let droppedLinks = 0;
  let changedLags = 0;
  let halfDays = 0;
  let movedOff = 0;

  // ---- links between leaves, with the lag the plan asks for ----
  const wanted: TLink[][] = tasks.map(() => []);
  const pairs = new Set<string>();
  const nominal = (from: number, to: number, l: Task['preds'][number]) => {
    if (l.unit === '%') return Math.round((l.lag / 100) * tasks[from].duration);
    // calendar days: the share of them that is worked in this week
    if (l.unit === 'e') return Math.round((l.lag * p.calendar.workWeek.filter(Boolean).length) / 7);
    const lag = (l.lag * getPerDay(to)) / cal.perDay;
    return lag < 0 ? Math.ceil(lag) : Math.round(lag);
  };
  const getPerDay = (i: number) => {
    const own = tasks[i].calendar ? p.calendars?.find((c) => c.id === tasks[i].calendar) : undefined;
    return own ? getCal(own.def).perDay : cal.perDay;
  };
  const add = (from: number, to: number, l: Task['preds'][number]) => {
    const key = `${from}>${to}`;
    if (from === to || pairs.has(key)) return;
    pairs.add(key);
    wanted[to].push({ from, to, type: l.type, lag: nominal(from, to, l) });
  };
  // the links between single tasks first: of two links between the same tasks the first one stays
  for (const summaries of [false, true]) {
    tasks.forEach((t, i) => {
      if (off[i]) return;
      for (const l of t.preds) {
        const a = index.get(l.pred);
        if (a === undefined || off[a]) continue;
        const viaSummary = !!t.summary || !!tasks[a].summary;
        if (viaSummary !== summaries) continue;
        if (!viaSummary) {
          add(a, i, l);
          continue;
        }
        summaryLinks++;
        // a summary planned by hand does not move with its links
        if (t.summary && t.manual) continue;
        // from the tasks that end (or begin) the one summary to those that begin the other
        const byEnd = l.type === 'FS' || l.type === 'FF';
        const all = leavesOf(a);
        let ends = byEnd ? all.filter((x) => !tasks.some((s, k) => k !== x && !off[k] && !s.summary && inside(k, a) && s.preds.some((q) => q.pred === tasks[x].id))) : all.filter((x) => !tasks[x].preds.some((q) => index.has(q.pred) && inside(index.get(q.pred)!, a)));
        if (!ends.length) ends = all;
        const inner = leavesOf(i);
        let begins = inner.filter((x) => !tasks[x].preds.some((q) => index.has(q.pred) && inside(index.get(q.pred)!, i)));
        if (!begins.length) begins = inner;
        if (ends.length * begins.length > MAX_EXPANDED && ends.length > 1) {
          const edge = (x: number) => (byEnd ? tasks[x].finish * 1440 + (tasks[x].finishTime ?? 1440) : -(tasks[x].start * 1440 + (tasks[x].startTime ?? 0)));
          ends = [ends.reduce((m, x) => (edge(x) > edge(m) ? x : m))];
        }
        if (ends.length * begins.length > MAX_EXPANDED) begins = begins.sort((x, y) => tasks[x].start - tasks[y].start).slice(0, MAX_EXPANDED);
        for (const x of ends) for (const y of begins) add(x, y, l);
      }
    });
  }
  // links that run in a circle: Takto refuses such a plan
  {
    const indeg = tasks.map((_, i) => wanted[i].length);
    const out: number[][] = tasks.map(() => []);
    wanted.flat().forEach((l) => out[l.from].push(l.to));
    const queue = indeg.flatMap((n, i) => (n === 0 ? [i] : []));
    for (let k = 0; k < queue.length; k++) for (const j of out[queue[k]]) if (--indeg[j] === 0) queue.push(j);
    if (queue.length < tasks.length) {
      const left = indeg.map((n) => n > 0);
      wanted.forEach((list, i) => {
        const keep = list.filter((l) => !(left[l.from] && left[l.to]));
        droppedLinks += list.length - keep.length;
        wanted[i] = keep;
      });
    }
  }

  // ---- where every entry lies in Takto's working days ----
  const at = new Map<number, Entry>();
  const links: TLink[] = [];
  const place = (i: number): Entry => {
    const known = at.get(i);
    if (known) return known;
    const t = tasks[i];
    const ms = t.duration === 0;
    // a date on a day off counts from the next working day, as Takto shows it
    const day = cal.fwd(t.start);
    if (day !== t.start) movedOff++;
    const last = ms ? day : Math.max(day, endDay(t, cal.dayStart) - 1);
    let s = cal.atOrAfter(day);
    let f = ms ? s : s + Math.max(1, cal.workdaysBetween(day, last));
    const span = !ms && !t.elapsed ? cal.workdaysBetween(day, last) : 0;
    if (!ms && !t.elapsed && !t.calendar && !t.splits?.length && Math.abs(span - t.duration) > 0.01 && t.duration % 1 !== 0) halfDays++;
    const reach = (l: TLink, e: { s: number; f: number }) => {
      const a = place(l.from);
      if (l.type === 'FS') return e.s - a.f;
      if (l.type === 'SS') return e.s - a.s;
      if (l.type === 'FF') return e.f - a.f;
      return e.f - a.s;
    };
    // a milestone at the end of its day is only that when a link puts it there
    let pin = true;
    let atEnd = false;
    if (ms && t.msEnd) {
      const end = cal.endAtOrBefore(day);
      if (wanted[i].some((l) => reach(l, { s: end, f: end }) <= l.lag)) {
        s = f = end;
        atEnd = true;
      }
    }
    const byHand = !!t.manual || t.actualStart !== undefined;
    for (const l of wanted[i]) {
      const max = reach(l, { s, f });
      if (l.lag > max) {
        // the task lies earlier than this link allows
        if (byHand && l.lag - max > 1) {
          droppedLinks++;
          continue;
        }
        if (l.lag - max >= 1) changedLags++;
        l.lag = max;
      }
      if (l.lag === max && (!ms || atEnd)) pin = false;
      links.push(l);
    }
    const e: Entry = { t, uid: t.id, level: t.level, name: '', kind: ms ? 'milestone' : 'task', s, f, pin, day, last };
    at.set(i, e);
    return e;
  };
  // deep chains of links are walked from their start, so that the recursion stays short
  const order = tasks.map((_, i) => i).filter((i) => !off[i] && !tasks[i].summary);
  order.sort((a, b) => tasks[a].start - tasks[b].start || tasks[a].finish - tasks[b].finish || a - b).forEach(place);

  // ---- entries in the order of the plan ----
  const entries: Entry[] = [];
  let nextUid = Math.max(0, ...tasks.map((t) => t.id)) + 1;
  const extraLinks: { from: number; to: number }[] = [];
  let extra = 0;
  tasks.forEach((t, i) => {
    if (off[i]) return;
    const name = t.name.trim().slice(0, 255) || (t.summary ? 'Ohne Namen' : t.duration === 0 ? 'Meilenstein' : 'Vorgang');
    if (t.summary) {
      if (!leavesOf(i).length) return;
      entries.push({ t, uid: t.id, level: t.level, name, kind: 'group', s: 0, f: 0, pin: false, day: t.start, last: t.finish });
      return;
    }
    const e = { ...at.get(i)!, name };
    entries.push(e);
    const due = t.deadline ?? (t.vertrag ? t.finish : undefined);
    if (due === undefined) return;
    const followed = links.some((l) => l.from === i);
    if (e.kind === 'milestone' && (cal.atOrAfter(due) === cal.atOrAfter(t.start) || (due < t.start && !followed))) {
      e.deadline = due;
      return;
    }
    // Takto fixes such a milestone on the contract date, so the task gets one of its own
    extra++;
    const label = `${t.vertrag ? 'Vertragstermin' : 'Stichtag'}: ${name}`.slice(0, 255);
    const uid = nextUid++;
    entries.push({ t, uid, level: t.level, name: label, kind: 'milestone', s: 0, f: 0, pin: true, day: back(due), last: back(due), deadline: back(due) });
    extraLinks.push({ from: t.id, to: uid });
  });

  // ---- the file ----
  const x: string[] = [];
  const stamp = (d: number, time: string) => `${toIso(d)}T${time}`;
  const leaves = entries.filter((e) => e.kind !== 'group');
  const firstDay = leaves.length ? Math.min(...leaves.map((e) => e.day)) : p.start;
  const lastDay = leaves.length ? Math.max(...leaves.map((e) => e.last)) : p.start;
  x.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', '<Project xmlns="http://schemas.microsoft.com/project">');
  x.push(`<SaveVersion>14</SaveVersion><Name>${esc(p.name)}</Name><Title>${esc(p.name)}</Title><ScheduleFromStart>1</ScheduleFromStart>`);
  x.push(`<StartDate>${stamp(Math.min(p.start, firstDay), '08:00:00')}</StartDate><FinishDate>${stamp(lastDay, '17:00:00')}</FinishDate>`);
  x.push('<CalendarUID>1</CalendarUID><MinutesPerDay>480</MinutesPerDay><MinutesPerWeek>2400</MinutesPerWeek><DaysPerMonth>20</DaysPerMonth>');
  const hours = '<WorkingTimes><WorkingTime><FromTime>08:00:00</FromTime><ToTime>12:00:00</ToTime></WorkingTime><WorkingTime><FromTime>13:00:00</FromTime><ToTime>17:00:00</ToTime></WorkingTime></WorkingTimes>';
  x.push('<Calendars><Calendar><UID>1</UID><Name>Standard</Name><IsBaseCalendar>1</IsBaseCalendar><WeekDays>');
  p.calendar.workWeek.forEach((w, k) => x.push(`<WeekDay><DayType>${k + 1}</DayType><DayWorking>${w ? 1 : 0}</DayWorking>${w ? hours : ''}</WeekDay>`));
  x.push('</WeekDays><Exceptions>');
  // the days that differ from the week, as runs, for the plan and a year after it
  const names = new Map<number, string>();
  for (let y = ymd(firstDay).y; y <= ymd(lastDay).y + 1; y++) for (const h of holidays(y, p.calendar.bundesland)) names.set(h.day, h.name);
  for (let d = Math.min(p.start, firstDay); d <= lastDay + 366; d++) {
    const worked = cal.isWorking(d);
    if (worked === !!p.calendar.workWeek[ymd(d).wd]) continue;
    const label = cal.holidayName(d) ?? names.get(d) ?? (worked ? 'Arbeitstag' : 'Arbeitsfrei');
    let to = d;
    while (to < lastDay + 366 && cal.isWorking(to + 1) === worked && !!p.calendar.workWeek[ymd(to + 1).wd] !== worked && (cal.holidayName(to + 1) ?? label) === label) to++;
    x.push(`<Exception><EnteredByOccurrences>0</EnteredByOccurrences><TimePeriod><FromDate>${stamp(d, '00:00:00')}</FromDate><ToDate>${stamp(to, '23:59:00')}</ToDate></TimePeriod><Occurrences>${to - d + 1}</Occurrences><Name>${esc(label)}</Name><Type>1</Type><DayWorking>${worked ? 1 : 0}</DayWorking>${worked ? hours : ''}</Exception>`);
    d = to;
  }
  x.push('</Exceptions></Calendar></Calendars><Tasks>');
  const incoming = new Map<number, TLink[]>();
  for (const l of links) incoming.set(tasks[l.to].id, [...(incoming.get(tasks[l.to].id) ?? []), l]);
  entries.forEach((e, k) => {
    const ms = e.kind === 'milestone';
    const end = ms && e.t.msEnd;
    x.push(
      `<Task><UID>${e.uid}</UID><ID>${k + 1}</ID><Name>${esc(e.name)}</Name><Active>1</Active><Manual>0</Manual><IsNull>0</IsNull><OutlineLevel>${e.level}</OutlineLevel>` +
        `<Start>${stamp(e.day, end ? '17:00:00' : '08:00:00')}</Start><Finish>${stamp(e.last, ms && !end ? '08:00:00' : '17:00:00')}</Finish>` +
        `<Duration>PT${e.kind === 'group' ? cal.workdaysBetween(e.day, e.last) * 8 : (e.f - e.s) * 8}H0M0S</Duration><DurationFormat>7</DurationFormat>` +
        `<Milestone>${ms ? 1 : 0}</Milestone><Summary>${e.kind === 'group' ? 1 : 0}</Summary><PercentComplete>${e.deadline !== undefined && e.uid !== e.t.id ? 0 : e.t.percent}</PercentComplete>` +
        (e.pin && e.kind !== 'group' ? `<ConstraintType>4</ConstraintType><ConstraintDate>${stamp(e.day, end ? '17:00:00' : '08:00:00')}</ConstraintDate>` : '<ConstraintType>0</ConstraintType>') +
        (e.deadline !== undefined ? `<Deadline>${stamp(e.deadline, '17:00:00')}</Deadline>` : '') +
        '<CalendarUID>-1</CalendarUID>' +
        (e.uid === e.t.id
          ? (incoming.get(e.uid) ?? []).map((l) => link(tasks[l.from].id, l.type, l.lag))
          : extraLinks.filter((l) => l.to === e.uid).map((l) => link(l.from, 'FS', 0))
        ).join('') +
        '</Task>',
    );
  });
  x.push('</Tasks></Project>');

  // ---- the trades: a list by name and place in the structure ----
  const rows: Cell[][] = [];
  let deep = 0;
  const path: string[] = [];
  const used = new Set<string>();
  const tradeByUid: Record<string, string> = {};
  for (const e of entries) {
    path.length = Math.max(0, e.level - 1);
    if (e.kind === 'group') {
      path[e.level - 1] = e.name;
      continue;
    }
    const trade = e.t.gewerk?.trim();
    if (!trade || e.uid !== e.t.id) continue;
    used.add(trade);
    tradeByUid[e.uid] = trade;
    if (path.length > TRADE_LEVELS) {
      deep++;
      continue;
    }
    rows.push([e.name, trade, { day: e.day }, { day: e.last }, e.t.percent, ...Array.from({ length: TRADE_LEVELS }, (_, k) => path[k] ?? null)]);
  }

  const inactive = off.filter((o, i) => o && !tasks[i].summary).length;
  const count = (f: (t: Task) => unknown) => tasks.filter((t, i) => !off[i] && !t.summary && f(t)).length;
  const notes: string[] = [];
  const note = (n: number, one: string, many: string) => n > 0 && notes.push(plural(n, one, many));
  note(count((t) => t.manual), 'Ein manuell geplanter Vorgang steht in Takto mit „frühestens am“ auf seinem Termin.', '# manuell geplante Vorgänge stehen in Takto mit „frühestens am“ auf ihren Terminen.');
  note(count((t) => t.constraintDate !== undefined && t.constraint !== 'SNET' && t.constraint !== 'ASAP' && t.constraint !== 'ALAP'), 'Eine Einschränkung wie „Muss anfangen am“ wird zu „frühestens am“; andere kennt Takto nicht.', '# Einschränkungen wie „Muss anfangen am“ werden zu „frühestens am“; andere kennt Takto nicht.');
  note(summaryLinks, 'Eine Verknüpfung an einem Sammelvorgang wird zu Verknüpfungen der Vorgänge darin.', '# Verknüpfungen an Sammelvorgängen werden zu Verknüpfungen der Vorgänge darin.');
  note(droppedLinks, 'Eine Verknüpfung entfällt, weil der Vorgang von Hand oder durch seinen Ist-Anfang früher liegt, als sie erlaubt.', '# Verknüpfungen entfallen, weil die Vorgänge von Hand oder durch ihren Ist-Anfang früher liegen, als sie erlauben.');
  note(changedLags, 'Ein Zeitabstand ist angepasst, damit der Termin bleibt.', '# Zeitabstände sind angepasst, damit die Termine bleiben.');
  note(halfDays, 'Eine Dauer mit halben Tagen ist auf ganze Arbeitstage gebracht.', '# Dauern mit halben Tagen sind auf ganze Arbeitstage gebracht.');
  note(count((t) => t.elapsed || t.calendar || t.splits?.length), 'Ein Vorgang mit fortlaufender Dauer, eigenem Kalender oder Unterbrechung zählt jetzt die Arbeitstage zwischen Anfang und Ende.', '# Vorgänge mit fortlaufender Dauer, eigenem Kalender oder Unterbrechung zählen jetzt die Arbeitstage zwischen Anfang und Ende.');
  note(movedOff, 'Ein Vorgang beginnt an einem arbeitsfreien Tag; in Takto steht er auf dem nächsten Arbeitstag.', '# Vorgänge beginnen an arbeitsfreien Tagen; in Takto stehen sie auf dem nächsten Arbeitstag.');
  note(extra, 'Ein Stichtag oder Vertragstermin bekommt in Takto einen eigenen Meilenstein.', '# Stichtage und Vertragstermine bekommen in Takto eigene Meilensteine.');
  note(inactive, 'Ein inaktiver Vorgang bleibt weg.', '# inaktive Vorgänge bleiben weg.');
  const stays = listText([
    count((t) => t.notes) && 'Notizen',
    count((t) => t.resources) && 'Ressourcen',
    p.terminstaende.length && 'Terminstände',
    count((t) => t.segments?.length) && 'Segmente',
    count((t) => t.cost) && 'Kosten',
    count((t) => t.custom && Object.keys(t.custom).length) && 'eigene Felder',
  ]);
  if (stays) notes.push(`Nur in ProjectPlaner bleiben: ${stays}.`);

  return {
    xml: x.join('\n'),
    trades: rows.length ? [['Vorgang', 'Gewerk', 'Start (IST)', 'Ende (IST)', 'Fortschritt in %', 'Strukturlevel 1 (Phase)', 'Strukturlevel 2', 'Strukturlevel 3', 'Strukturlevel 4'], ...rows] : undefined,
    tradeByUid,
    listNote: deep ? plural(deep, `Ein Vorgang liegt tiefer als ${TRADE_LEVELS} Ebenen; sein Gewerk passt nicht in die Excel-Liste.`, `# Vorgänge liegen tiefer als ${TRADE_LEVELS} Ebenen; ihre Gewerke passen nicht in die Excel-Liste.`) : undefined,
    counts: {
      groups: entries.filter((e) => e.kind === 'group').length,
      tasks: entries.filter((e) => e.kind === 'task').length,
      milestones: entries.filter((e) => e.kind === 'milestone').length,
      links: links.length + extraLinks.length,
      trades: used.size,
    },
    notes,
  };
}

const link = (from: number, type: LinkType, lag: number) => `<PredecessorLink><PredecessorUID>${from}</PredecessorUID><Type>${LINK_NR[type]}</Type><CrossProject>0</CrossProject><LinkLag>${lag * 4800}</LinkLag><LagFormat>7</LagFormat></PredecessorLink>`;
