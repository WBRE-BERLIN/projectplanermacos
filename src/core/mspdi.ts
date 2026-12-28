import { assignments, formatAssign, syncResources, type AssignText } from './resources';
import { XMLParser } from 'fast-xml-parser';
import { cleanHours, DEFAULT_HOURS, getCal, holidays, taskCal } from './calendar';
import { day, fromIso, toIso, ymd } from './dates';
import { blankTask, newProject } from './ops';
import { schedule, validSplits } from './scheduler';
import type { CalendarDef, CalendarException, ConstraintType, CustomField, CustomValue, LinkType, Project, Resource, Task } from './types';

/**
 * Microsoft Project XML (MSPDI). MS Project opens and saves this format directly
 * ("Datei > Öffnen" / "Speichern unter > XML-Format").
 */

const CONSTRAINTS: ConstraintType[] = ['ASAP', 'ALAP', 'MSO', 'MFO', 'SNET', 'SNLT', 'FNET', 'FNLT'];
const LINKS: LinkType[] = ['FF', 'FS', 'SF', 'SS'];
// Custom fields that carry the construction data through MS Project.
const F_GEWERK = 188743731; // Text1
const F_BEREICH = 188743734; // Text2
const F_SEGMENTS = 188743737; // Text3
const F_LPH = 188743767; // Number1

// The free custom fields of MS Project that the plan's own fields are written to.
const SLOTS: Record<'Text' | 'Number' | 'Date' | 'Flag', number[]> = {
  Text: [188743740, 188743743, 188743746, 188743747, 188743748, 188743749, 188743750],
  Number: [188743768, 188743769, 188743770, 188743771],
  Date: [188743945, 188743946, 188743947, 188743948, 188743949, 188743950, 188743951, 188743952, 188743953, 188743954],
  Flag: [188743752, 188743753, 188743754, 188743755, 188743756, 188743757, 188743758, 188743759, 188743760, 188743761],
};
const SLOT_NAMES: Record<number, string> = {};
SLOTS.Text.forEach((id, i) => (SLOT_NAMES[id] = `Text${i + 4}`));
SLOTS.Number.forEach((id, i) => (SLOT_NAMES[id] = `Number${i + 2}`));
SLOTS.Date.forEach((id, i) => (SLOT_NAMES[id] = `Date${i + 1}`));
SLOTS.Flag.forEach((id, i) => (SLOT_NAMES[id] = `Flag${i + 1}`));
const kindOfField = (f: CustomField) => (f.type === 'number' ? 'Number' : f.type === 'date' ? 'Date' : f.type === 'flag' ? 'Flag' : 'Text');

/** Which MS Project field each own field goes to; fields beyond the free slots are left out. */
function slotsFor(fields: CustomField[]): Map<string, number> {
  const next = { Text: 0, Number: 0, Date: 0, Flag: 0 };
  const out = new Map<string, number>();
  for (const f of fields) {
    const k = kindOfField(f);
    const id = SLOTS[k][next[k]++];
    if (id !== undefined) out.set(f.id, id);
  }
  return out;
}

const ELAPSED_FORMATS = new Set([4, 6, 8, 10, 12, 36, 38, 40, 42, 44, 20, 52]);
const PERCENT_FORMATS = new Set([19, 20, 51, 52]);

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

const p2 = (n: number) => String(n).padStart(2, '0');
const clock = (min: number) => `${p2(Math.floor(min / 60))}:${p2(min % 60)}:00`;
/** A day and a minute of that day; 24:00 is written as 00:00 of the next day. */
const stamp = (d: number, min: number) => (min >= 1440 ? `${toIso(d + 1)}T00:00:00` : `${toIso(d)}T${clock(min)}`);
/** Minutes as "PT8H30M0S". */
const ptMin = (min: number) => `PT${Math.floor(Math.round(min) / 60)}H${Math.round(min) % 60}M0S`;
const UNIT_FORMAT = { min: 3, h: 5, d: 7, w: 9, mo: 11 } as const;
const FORMAT_UNIT: Record<number, 'min' | 'h' | 'w' | 'mo'> = { 3: 'min', 4: 'min', 5: 'h', 6: 'h', 9: 'w', 10: 'w', 11: 'mo', 12: 'mo' };

/** Amounts of money stand in the file as hundredths. */
const cents = (euro: number) => Math.round(euro * 100);

export function exportMspdi(p: Project): string {
  const x: string[] = [];
  const tag = (name: string, value: string | number) => x.push(`<${name}>${typeof value === 'number' ? value : esc(value)}</${name}>`);
  const lastFinish = p.tasks.reduce((m, t) => Math.max(m, t.finish), p.start);
  const P = getCal(p.calendar);
  const startTime = (d: number, time?: number) => stamp(d, time ?? P.dayStart);
  const endTime = (d: number, time?: number) => stamp(d, time ?? P.dayEnd);
  // MS Project counts a day as the project's hours per day, whatever the task's calendar is
  const pt = (days: number) => ptMin(days * P.perDay);
  const times = P.shifts.map(([f, t]) => `<WorkingTime><FromTime>${clock(f)}</FromTime><ToTime>${t >= 1440 ? '00:00:00' : clock(t)}</ToTime></WorkingTime>`).join('');

  x.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
  x.push('<Project xmlns="http://schemas.microsoft.com/project">');
  tag('SaveVersion', 14);
  tag('Name', p.name);
  tag('Title', p.name);
  tag('ScheduleFromStart', p.fromFinish ? 0 : 1);
  tag('StartDate', startTime(p.start, p.fromFinish ? undefined : p.startTime));
  tag('FinishDate', endTime(lastFinish));
  if (p.statusDate !== undefined) tag('StatusDate', endTime(p.statusDate));
  tag('CalendarUID', 1);
  tag('MultipleCriticalPaths', p.multiCritical ? 1 : 0);
  tag('CriticalSlackLimit', p.criticalSlack ?? 0);
  tag('DefaultStartTime', clock(P.dayStart));
  tag('DefaultFinishTime', clock(Math.min(P.dayEnd, 1439)));
  tag('MinutesPerDay', P.perDay);
  tag('MinutesPerWeek', P.perDay * 5);
  tag('DaysPerMonth', 20);
  tag('DurationFormat', 7);
  tag('NewTasksAreManual', 0);

  x.push('<ExtendedAttributes>');
  for (const [id, name, alias] of [
    [F_GEWERK, 'Text1', 'Gewerk'],
    [F_BEREICH, 'Text2', 'Bereich'],
    [F_SEGMENTS, 'Text3', 'Segmente'],
    [F_LPH, 'Number1', 'LPH'],
  ] as const) {
    x.push(`<ExtendedAttribute><FieldID>${id}</FieldID><FieldName>${name}</FieldName><Alias>${alias}</Alias></ExtendedAttribute>`);
  }
  const slots = slotsFor(p.customFields ?? []);
  for (const f of p.customFields ?? []) {
    const id = slots.get(f.id);
    if (id !== undefined) x.push(`<ExtendedAttribute><FieldID>${id}</FieldID><FieldName>${SLOT_NAMES[id]}</FieldName><Alias>${esc(f.name)}</Alias></ExtendedAttribute>`);
  }
  x.push('</ExtendedAttributes>');

  // Calendar with public holidays as exceptions
  x.push('<Calendars><Calendar>');
  tag('UID', 1);
  tag('Name', 'Standard');
  tag('IsBaseCalendar', 1);
  x.push('<WeekDays>');
  for (let wd = 0; wd < 7; wd++) {
    x.push(`<WeekDay><DayType>${wd + 1}</DayType><DayWorking>${p.calendar.workWeek[wd] ? 1 : 0}</DayWorking>`);
    if (p.calendar.workWeek[wd]) {
      x.push(`<WorkingTimes>${times}</WorkingTimes>`);
    }
    x.push('</WeekDay>');
  }
  x.push('</WeekDays>');
  /** Public holidays and exceptions of a calendar for the years of the plan. */
  const exceptionsOf = (def: CalendarDef): CalendarException[] => {
    const out: CalendarException[] = [];
    const y0 = ymd(p.start).y - 1;
    const y1 = ymd(lastFinish).y + 2;
    for (let y = y0; y <= y1; y++) for (const h of holidays(y, def.bundesland)) if (def.workWeek[ymd(h.day).wd]) out.push({ from: h.day, to: h.day, name: h.name, working: false });
    for (const ex of def.exceptions) {
      if (!ex.yearly) out.push(ex);
      else for (let y = y0; y <= y1; y++) out.push({ ...ex, from: day(y, ymd(ex.from).m, ymd(ex.from).d), to: day(y, ymd(ex.from).m, ymd(ex.from).d) + ex.to - ex.from });
    }
    return out;
  };
  const exceptionXml = (ex: CalendarException, hours: string) =>
    '<Exception><EnteredByOccurrences>0</EnteredByOccurrences>' +
    `<TimePeriod><FromDate>${toIso(ex.from)}T00:00:00</FromDate><ToDate>${toIso(ex.to)}T23:59:00</ToDate></TimePeriod>` +
    `<Occurrences>${ex.to - ex.from + 1}</Occurrences><Name>${esc(ex.name)}</Name><Type>1</Type><DayWorking>${ex.working ? 1 : 0}</DayWorking>` +
    `${ex.working ? `<WorkingTimes>${hours}</WorkingTimes>` : ''}</Exception>`;
  const exceptions = exceptionsOf(p.calendar);
  if (exceptions.length) x.push('<Exceptions>', ...exceptions.map((ex) => exceptionXml(ex, times)), '</Exceptions>');
  x.push('</Calendar>');
  // the calendars tasks have of their own
  const calUid = new Map<string, number>();
  for (const c of p.calendars ?? []) {
    if (!p.tasks.some((t) => t.calendar === c.id)) continue;
    calUid.set(c.id, calUid.size + 2);
    const C = getCal(c.def);
    const hours = C.shifts.map(([f, t]) => `<WorkingTime><FromTime>${clock(f)}</FromTime><ToTime>${t >= 1440 ? '00:00:00' : clock(t)}</ToTime></WorkingTime>`).join('');
    x.push(`<Calendar><UID>${calUid.get(c.id)}</UID><Name>${esc(c.name)}</Name><IsBaseCalendar>1</IsBaseCalendar><WeekDays>`);
    for (let wd = 0; wd < 7; wd++) x.push(`<WeekDay><DayType>${wd + 1}</DayType><DayWorking>${c.def.workWeek[wd] ? 1 : 0}</DayWorking>${c.def.workWeek[wd] ? `<WorkingTimes>${hours}</WorkingTimes>` : ''}</WeekDay>`);
    x.push('</WeekDays>');
    const list = exceptionsOf(c.def);
    if (list.length) x.push('<Exceptions>', ...list.map((ex) => exceptionXml(ex, hours)), '</Exceptions>');
    x.push('</Calendar>');
  }
  x.push('</Calendars>');

  // Resources: the table, plus names that are only typed on tasks
  const full = syncResources(p);
  const resList = full.resources ?? [];

  x.push('<Tasks>');
  p.tasks.forEach((t, i) => {
    x.push('<Task>');
    tag('UID', t.id);
    tag('ID', i + 1);
    tag('Name', t.name);
    tag('Type', 0);
    tag('IsNull', 0);
    tag('WBS', t.wbs ?? '');
    tag('OutlineNumber', t.wbs ?? '');
    tag('OutlineLevel', t.level);
    const ms = !t.summary && t.duration === 0;
    const from = ms && t.msEnd ? endTime(t.start, t.startTime) : startTime(t.start, t.startTime);
    const to = ms && !t.msEnd ? startTime(t.finish, t.finishTime) : endTime(t.finish, t.finishTime);
    tag('Start', from);
    tag('Finish', to);
    const elapsed = !!t.elapsed && !t.summary;
    const length = elapsed ? ptMin(t.duration * 1440) : t.summary ? pt(t.duration) : ptMin(t.duration * taskCal(p, t).perDay);
    tag('Duration', length);
    if (t.manual) {
      tag('ManualStart', from);
      tag('ManualFinish', to);
      tag('ManualDuration', length);
    }
    tag('DurationFormat', UNIT_FORMAT[(!t.summary && t.durUnit) || 'd'] + (elapsed ? 1 : 0) + (t.estimated && !t.summary ? 32 : 0));
    tag('Estimated', t.estimated && !t.summary ? 1 : 0);
    tag('Milestone', ms ? 1 : 0);
    tag('Summary', t.summary ? 1 : 0);
    tag('Critical', t.critical ? 1 : 0);
    if (t.cost) tag('FixedCost', cents(t.cost));
    tag('PercentComplete', t.percent);
    if (t.actualStart !== undefined && !t.summary) tag('ActualStart', startTime(t.actualStart));
    if (t.actualFinish !== undefined && !t.summary && t.percent >= 100) tag('ActualFinish', endTime(t.actualFinish));
    tag('ConstraintType', t.constraintDate === undefined ? (t.constraint === 'ALAP' ? 1 : 0) : CONSTRAINTS.indexOf(t.constraint));
    if (t.constraintDate !== undefined && t.constraint !== 'ASAP' && t.constraint !== 'ALAP') {
      const finishType = t.constraint === 'FNET' || t.constraint === 'FNLT' || t.constraint === 'MFO';
      tag('ConstraintDate', finishType ? endTime(t.constraintDate, t.constraintTime) : startTime(t.constraintDate, t.constraintTime));
    }
    if (t.deadline !== undefined) tag('Deadline', endTime(t.deadline));
    tag('CalendarUID', (!t.summary && t.calendar && calUid.get(t.calendar)) || -1);
    tag('Manual', t.manual ? 1 : 0);
    tag('Active', t.inactive ? 0 : 1);
    tag('Priority', t.priority ?? 500);
    if (t.link) {
      tag('Hyperlink', t.link);
      tag('HyperlinkAddress', t.link);
    }
    if (t.notes) tag('Notes', t.notes);
    for (const l of t.preds) {
      x.push(
        `<PredecessorLink><PredecessorUID>${l.pred}</PredecessorUID><Type>${LINKS.indexOf(l.type)}</Type>` +
          `<CrossProject>0</CrossProject><LinkLag>${l.unit === '%' ? l.lag : Math.round(l.lag * (l.unit === 'e' ? 1440 : P.perDay) * 10)}</LinkLag><LagFormat>${l.unit === '%' ? 19 : (Math.abs(l.lag) < 1 && l.lag ? 5 : 7) + (l.unit === 'e' ? 1 : 0)}</LagFormat></PredecessorLink>`,
      );
    }
    const ext = (id: number, v: string) => v && x.push(`<ExtendedAttribute><FieldID>${id}</FieldID><Value>${esc(v)}</Value></ExtendedAttribute>`);
    ext(F_GEWERK, t.gewerk ?? '');
    ext(F_BEREICH, t.bereich ?? '');
    ext(F_SEGMENTS, (t.segments ?? []).map((s) => `${s.name.replace(/[|=]/g, ' ')}=${s.duration}`).join('|'));
    if (t.lph !== undefined) ext(F_LPH, String(t.lph));
    for (const f of p.customFields ?? []) {
      const id = slots.get(f.id);
      const v = t.custom?.[f.id];
      if (id === undefined || v === undefined || v === '') continue;
      ext(id, f.type === 'flag' ? (v ? '1' : '0') : f.type === 'date' && typeof v === 'number' ? startTime(v) : String(v));
    }
    // every Terminstand is a baseline: MS Project knows "Basisplan" and "Basisplan 1" to "10"
    p.terminstaende.slice(0, 11).forEach((ts, k) => {
      const b = ts.tasks.find((o) => o.id === t.id);
      if (b) x.push(`<Baseline><Number>${k}</Number><Start>${startTime(b.start)}</Start><Finish>${endTime(b.finish)}</Finish><Duration>${pt(b.duration)}</Duration><DurationFormat>7</DurationFormat></Baseline>`);
    });
    x.push('</Task>');
  });
  x.push('</Tasks>');

  x.push('<Resources>');
  for (const r of resList) {
    // elements in the order of the schema; amounts are in cents, the rate is per hour
    x.push(
      `<Resource><UID>${r.id}</UID><ID>${r.id}</ID><Name>${esc(r.name)}</Name><Type>${r.type === 'material' ? 0 : r.type === 'cost' ? 2 : 1}</Type>` +
        (r.initials ? `<Initials>${esc(r.initials)}</Initials>` : '') +
        (r.type === 'material' && r.unit ? `<MaterialLabel>${esc(r.unit)}</MaterialLabel>` : '') +
        (r.group ? `<Group>${esc(r.group)}</Group>` : '') +
        (r.type === 'work' ? `<MaxUnits>${r.maxUnits ?? 1}</MaxUnits>` : '') +
        `<StandardRate>${r.rate ?? 0}</StandardRate><StandardRateFormat>2</StandardRateFormat><CostPerUse>${cents(r.perUse ?? 0)}</CostPerUse>` +
        (r.notes ? `<Notes>${esc(r.notes)}</Notes>` : '') +
        '</Resource>',
    );
  }
  x.push('</Resources>');
  x.push('<Assignments>');
  let auid = 1;
  for (const a of assignments(full, true)) {
    const t = a.task;
    const work = a.resource.type === 'work';
    const minutes = Math.round(a.work * 60);
    x.push(
      `<Assignment><UID>${auid++}</UID><TaskUID>${t.id}</TaskUID><ResourceUID>${a.resource.id}</ResourceUID>` +
        `<Cost>${cents(a.cost)}</Cost><Finish>${endTime(t.finish, t.finishTime)}</Finish><Start>${startTime(t.start, t.startTime)}</Start>` +
        `<Units>${work ? a.units : a.resource.type === 'cost' ? 1 : (a.qty ?? 1)}</Units>` +
        (work ? `<Work>PT${Math.floor(minutes / 60)}H${minutes % 60}M0S</Work>` : '') +
        '</Assignment>',
    );
  }
  // work that begins some days after its task: MS Project keeps that on the assignment
  const assigned = new Set(assignments(full, true).map((a) => a.task.id));
  for (const t of p.tasks) {
    if (t.summary || assigned.has(t.id) || validSplits(t)[0]?.after !== 0) continue;
    const c = taskCal(p, t);
    const begin = c.mFwd(c.mSub(c.mAdd(t.start * 1440 + (t.startTime ?? 0), validSplits(t)[0].days * c.perDay + 1), 1));
    const at = Math.floor(begin / 1440);
    x.push(`<Assignment><UID>${auid++}</UID><TaskUID>${t.id}</TaskUID><ResourceUID>-65535</ResourceUID><Finish>${endTime(t.finish, t.finishTime)}</Finish><Start>${startTime(at, begin - at * 1440)}</Start><Units>1</Units></Assignment>`);
  }
  x.push('</Assignments>');
  x.push('</Project>');
  return x.join('\n');
}

const asArray = <T>(v: T | T[] | undefined): T[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);

function dateOf(v: unknown): number | undefined {
  return typeof v === 'string' ? fromIso(v) : undefined;
}

/** Clock time of "2026-12-14T13:00:00" in minutes of the day. */
function timeOf(v: unknown): number | undefined {
  const m = typeof v === 'string' ? /T(\d{2}):(\d{2})/.exec(v) : null;
  return m ? +m[1] * 60 + +m[2] : undefined;
}

/** "PT40H30M0S" → minutes. */
function minutesOf(v: unknown): number {
  if (typeof v !== 'string') return 0;
  const m = /^P(?:(\d+)D)?T?(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(v);
  if (!m) return 0;
  return Math.max(0, Math.round((+(m[1] ?? 0)) * 24 * 60 + (+(m[2] ?? 0)) * 60 + +(m[3] ?? 0) + (+(m[4] ?? 0)) / 60));
}

/** "PT40H0M0S" → whole working days. */
function daysOf(v: unknown, minutesPerDay: number): number {
  if (typeof v !== 'string') return 0;
  const m = /^P(?:(\d+)D)?T?(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(v);
  if (!m) return 0;
  const minutes = (+(m[1] ?? 0)) * 24 * 60 + (+(m[2] ?? 0)) * 60 + +(m[3] ?? 0) + (+(m[4] ?? 0)) / 60;
  return Math.max(0, Math.round(minutes / minutesPerDay));
}

/** Days of a rule that comes back every year (Type 2: on a date, Type 3: "the first Monday in May"), for as long as the file says. */
function yearlyDays(ex: any, from: number, to: number): number[] {
  const month = +(ex.Month ?? NaN) + 1;
  if (!(month >= 1 && month <= 12)) return [];
  const out: number[] = [];
  const times = +ex.Occurrences > 0 && String(ex.EnteredByOccurrences) === '1' ? +ex.Occurrences : 200;
  for (let y = ymd(from).y; y <= ymd(to).y && out.length < times; y++) {
    let d: number;
    if (+ex.Type === 2) d = day(y, month, +ex.MonthDay || 1);
    else {
      // MonthItem 3 … 9 = Sunday … Saturday; MonthPosition 0 … 3 = first … fourth, 4 = last
      const wd = +ex.MonthItem - 3;
      const pos = +(ex.MonthPosition ?? 0);
      if (!(wd >= 0 && wd <= 6)) return [];
      if (pos === 4) {
        const end = (month === 12 ? day(y + 1, 1, 1) : day(y, month + 1, 1)) - 1;
        d = end - ((ymd(end).wd - wd + 7) % 7);
      } else {
        const first = day(y, month, 1);
        d = first + ((wd - ymd(first).wd + 7) % 7) + pos * 7;
      }
    }
    if (d >= from && d <= to) out.push(d);
  }
  return out;
}

/** A calendar of the file with what it takes over from its base calendar. `skip` is called for every exception that cannot be read. */
function readCalendar(src: any, all: any[], skip: () => void, depth = 0): CalendarDef {
  const base = depth < 5 && +(src.BaseCalendarUID ?? -1) >= 0 ? all.find((c) => c !== src && String(c.UID) === String(src.BaseCalendarUID)) : undefined;
  const def: CalendarDef = base ? readCalendar(base, all, () => undefined, depth + 1) : { workWeek: [false, true, true, true, true, true, false], bundesland: '', exceptions: [] };
  const days = asArray<any>(src.WeekDays?.WeekDay);
  const hoursOf = (wd: any) =>
    asArray<any>(wd.WorkingTimes?.WorkingTime)
      .map((w): [number, number] => [timeOf(`T${w.FromTime}`) ?? 0, (timeOf(`T${w.ToTime}`) ?? 0) || 1440])
      .filter(([f, t]) => t > f);
  let first: [number, number][] | undefined;
  for (const wd of days) {
    const type = +wd.DayType;
    const working = String(wd.DayWorking) === '1';
    if (type >= 1 && type <= 7) {
      def.workWeek[type - 1] = working;
      // working hours: those of the first working day of the week; this app has one set per calendar
      if (working && !first && hoursOf(wd).length) first = hoursOf(wd);
    } else if (type === 0) {
      // files of Project 2003 and older keep the exceptions among the week days
      const from = dateOf(wd.TimePeriod?.FromDate);
      const to = dateOf(wd.TimePeriod?.ToDate);
      if (from !== undefined && to !== undefined && to >= from && to - from <= 1500 && !src.Exceptions) def.exceptions.push({ from, to, name: 'Ausnahme', working });
    }
  }
  if (first) {
    const clean = cleanHours(first);
    if (JSON.stringify(clean) !== JSON.stringify(DEFAULT_HOURS)) def.hours = clean;
    else delete def.hours;
  }
  for (const ex of asArray<any>(src.Exceptions?.Exception)) {
    const from = dateOf(ex.TimePeriod?.FromDate);
    const to = dateOf(ex.TimePeriod?.ToDate);
    const type = +(ex.Type ?? 1) || 1;
    const working = String(ex.DayWorking) === '1';
    const name = String(ex.Name ?? 'Ausnahme');
    if (from === undefined || to === undefined || to < from) continue;
    if ((type === 2 || type === 3) && to > from) {
      const list = yearlyDays(ex, from, to);
      if (!list.length) skip();
      for (const d of list) def.exceptions.push({ from: d, to: d, name, working });
    } else if (type > 3 && to > from) skip(); // weekly and monthly rules
    else if (to - from > 1500) skip();
    else def.exceptions.push({ from, to, name, working });
  }
  return def;
}

export function importMspdi(xml: string): Project {
  const parser = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true, processEntities: true });
  const doc = parser.parse(xml);
  const src = doc?.Project;
  if (!src) throw new Error('Keine MS-Project-XML-Datei (Element „Project“ fehlt).');
  const p = newProject(String(src.Title || src.Name || 'Import').replace(/\.(xml|mpp)$/i, ''));
  const minutesPerDay = +(src.MinutesPerDay ?? 480) || 480;
  p.start = dateOf(src.StartDate) ?? p.start;

  // Calendar: week days and exceptions of the project calendar
  const calendars = asArray<any>(src.Calendars?.Calendar);
  const calSrc = calendars.find((c) => String(c.UID) === String(src.CalendarUID)) ?? calendars[0];
  let skipped = 0;
  p.calendar = calSrc ? readCalendar(calSrc, calendars, () => skipped++) : { workWeek: [false, true, true, true, true, true, false], bundesland: '', exceptions: [] };
  /** A task's own calendar, added to the plan the first time a task uses it. */
  const ownCalendar = (uid: string): string | undefined => {
    const id = `ms${uid}`;
    if (p.calendars?.some((c) => c.id === id)) return id;
    const c = calendars.find((x) => String(x.UID) === uid);
    if (!c || c === calSrc) return undefined;
    p.calendars = [...(p.calendars ?? []), { id, name: String(c.Name ?? 'Kalender'), def: readCalendar(c, calendars, () => skipped++) }];
    return id;
  };

  // Resources and assignments → the resource table and the text in the resource column
  const resByUid = new Map<string, Resource>();
  const numOf = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : undefined);
  for (const r of asArray<any>(src.Resources?.Resource)) {
    const name = String(r.Name ?? '').replace(/[;[\]]/g, ' ').trim();
    if (!name) continue;
    const same = [...resByUid.values()].find((o) => o.name.toLowerCase() === name.toLowerCase());
    if (same) {
      // two resources of one name become one here; the assignments of both stay
      resByUid.set(String(r.UID), same);
      continue;
    }
    const type = String(r.Type) === '0' ? 'material' : String(r.Type) === '2' ? 'cost' : 'work';
    const res: Resource = { id: new Set(resByUid.values()).size + 1, name, type };
    if (r.Initials) res.initials = String(r.Initials);
    if (r.Group) res.group = String(r.Group);
    if (type === 'work') res.maxUnits = numOf(r.MaxUnits) ?? 1;
    if (type === 'material' && r.MaterialLabel) res.unit = String(r.MaterialLabel);
    res.rate = numOf(r.StandardRate);
    const perUse = numOf(r.CostPerUse);
    if (perUse) res.perUse = perUse / 100;
    if (r.Notes) res.notes = String(r.Notes);
    resByUid.set(String(r.UID), res);
  }
  if (resByUid.size) p.resources = [...new Set(resByUid.values())];
  const assignedList = new Map<string, AssignText[]>();
  for (const a of asArray<any>(src.Assignments?.Assignment)) {
    const res = resByUid.get(String(a.ResourceUID));
    if (!res) continue;
    const list = assignedList.get(String(a.TaskUID)) ?? [];
    if (list.some((o) => o.name === res.name)) continue;
    const units = numOf(a.Units) ?? 1;
    list.push(res.type === 'work' ? { name: res.name, units } : { name: res.name, units: 1, qty: res.type === 'cost' ? Math.max(0, (numOf(a.Cost) ?? 0) / 100 - (res.perUse ?? 0)) : units });
    assignedList.set(String(a.TaskUID), list);
  }

  // custom fields of the file: Text, Number, Date and Flag columns that have a name of their own
  const fieldOf = new Map<number, CustomField>();
  let tradeField = F_GEWERK;
  const OURS: Record<number, string> = { [F_GEWERK]: 'Gewerk', [F_BEREICH]: 'Bereich', [F_SEGMENTS]: 'Segmente', [F_LPH]: 'LPH' };
  for (const def of asArray<any>(src.ExtendedAttributes?.ExtendedAttribute)) {
    const id = +def.FieldID;
    const m = /^(Text|Number|Date|Flag)\d+$/.exec(String(def.FieldName ?? ''));
    const alias = String(def.Alias ?? '').trim();
    if (!m || OURS[id] === alias) continue;
    // a column the office itself calls "Gewerk" is the trade
    if (m[1] === 'Text' && /^gewerk$/i.test(alias)) {
      tradeField = id;
      continue;
    }
    const type = m[1] === 'Number' ? 'number' : m[1] === 'Date' ? 'date' : m[1] === 'Flag' ? 'flag' : 'text';
    fieldOf.set(id, { id: `ms${id}`, name: alias || String(def.FieldName), type });
  }
  /** The moment the first assignment of a task begins, when that is later than the task itself. */
  const lateWork = new Map<number, number>();
  const taskStart = new Map(asArray<any>(src.Tasks?.Task).map((t) => [String(t.UID), String(t.Start ?? '')]));
  const begins = new Map<string, string>();
  for (const a of asArray<any>(src.Assignments?.Assignment)) {
    const at = String(a.Start ?? '');
    const key = String(a.TaskUID);
    if (at && (!begins.has(key) || at < begins.get(key)!)) begins.set(key, at);
  }
  for (const [key, at] of begins) {
    const d = dateOf(at);
    if (d !== undefined && at > (taskStart.get(key) || at)) lateWork.set(+key, d * 1440 + (timeOf(at) ?? 0));
  }
  /** Baselines by number, each a list of the tasks' dates. */
  const baselines = new Map<number, Map<number, { start: number; finish: number; duration: number }>>();

  let segId = 1;
  const tasks: Task[] = [];
  const used = new Set<number>();
  const planCal = getCal(p.calendar);
  // a project that begins in the middle of the day
  const begin = timeOf(src.StartDate);
  if (begin !== undefined && begin > planCal.dayStart && begin < planCal.dayEnd) p.startTime = begin;
  /** Start and finish as the file states them, to compare with our own calculation. */
  const fileDates = new Map<number, [number, number]>();
  /** The same as moments, to tell "Tuesday 17:00" and "Wednesday 08:00" apart from a real difference. */
  const fileMoments = new Map<number, [number, number]>();
  for (const s of asArray<any>(src.Tasks?.Task)) {
    const level = +(s.OutlineLevel ?? 1);
    const uid = +s.UID;
    // UID 0 / level 0 is the project summary row; blank rows have IsNull = 1.
    if (String(s.IsNull) === '1' || level < 1 || !Number.isFinite(uid) || used.has(uid) || uid <= 0) continue;
    used.add(uid);
    const t = blankTask(uid, level, p.start);
    if (String(s.Summary) !== '1' && +(s.CalendarUID ?? -1) >= 0) t.calendar = ownCalendar(String(s.CalendarUID));
    const cal = taskCal(p, t);
    t.name = String(s.Name ?? '');
    t.manual = String(s.Manual) === '1';
    t.duration = String(s.Milestone) === '1' && daysOf(s.Duration, minutesPerDay) === 0 ? 0 : daysOf(s.Duration, minutesPerDay);
    t.start = dateOf(s.Start) ?? p.start;
    t.finish = dateOf(s.Finish) ?? t.start;
    const fileStart = dateOf(s.Start);
    const fileFinish = dateOf(s.Finish);
    if (fileStart !== undefined && fileFinish !== undefined) {
      fileDates.set(uid, [fileStart, fileFinish]);
      const format = +(s.DurationFormat ?? 7);
      const minutes = minutesOf(s.Duration);
      const from = fileStart * 1440 + (timeOf(s.Start) ?? cal.dayStart);
      const to = fileFinish * 1440 + (timeOf(s.Finish) ?? cal.dayEnd);
      const leaf = String(s.Summary) !== '1';
      fileMoments.set(uid, [from, to]);
      if (ELAPSED_FORMATS.has(format) && minutes > 0 && leaf) {
        // a continuous duration counts the clock, not the calendar
        t.elapsed = true;
        t.duration = Math.abs(to - from - minutes) <= 1 ? minutes / 1440 : Math.max(1, fileFinish - fileStart + 1);
      } else if (minutes > 0 && leaf && Math.abs(cal.mSpan(from, to) - minutes) <= 1) {
        // the duration fits the dates in our calendar: keep it to the minute
        t.duration = minutes / cal.perDay;
      } else if (t.manual && minutes > 0 && leaf && Math.abs(cal.mSpan(from, to) + (cal.isWorking(fileStart) ? 0 : cal.perDay) + (cal.isWorking(fileFinish) || fileFinish === fileStart ? 0 : cal.perDay) - minutes) <= 1) {
        // begins or ends on a day off, which MS Project then counts as a day of work
        t.duration = minutes / cal.perDay;
      } else if (minutes > 0 && leaf && lateWork.has(uid) && Math.abs(cal.mSpan(lateWork.get(uid)!, to) - minutes) <= 1 && cal.mSpan(from, lateWork.get(uid)!) % cal.perDay === 0) {
        // the work begins some days after the task: an interruption right at its start
        t.duration = minutes / cal.perDay;
        t.splits = [{ after: 0, days: cal.mSpan(from, lateWork.get(uid)!) / cal.perDay }];
      } else {
        // Hours per day differ between files and tasks (task calendars, night shifts), so the
        // working days between the two dates say more reliably how long the bar is.
        const span = cal.workdaysBetween(fileStart, fileFinish);
        if (t.duration > 0 && span > 0) t.duration = span;
      }
      const unit = FORMAT_UNIT[format % 32];
      if (unit && leaf && t.duration > 0) t.durUnit = unit;
      if (!leaf) t.summary = true;
      if (t.manual) {
        t.startTime = timeOf(s.Start);
        t.finishTime = timeOf(s.Finish);
      }
    }
    if (String(s.Estimated) === '1' && String(s.Summary) !== '1') t.estimated = true;
    t.percent = Math.min(100, Math.max(0, +(s.PercentComplete ?? 0) || 0));
    const ct = CONSTRAINTS[+(s.ConstraintType ?? 0)] ?? 'ASAP';
    const cd = dateOf(s.ConstraintDate);
    if (ct === 'ALAP') t.constraint = 'ALAP';
    else if (ct !== 'ASAP' && cd !== undefined) {
      t.constraint = ct;
      t.constraintDate = cd;
      // a clock time is kept only when it is not simply the start or the end of the day
      const time = timeOf(s.ConstraintDate);
      const finishType = ct === 'FNET' || ct === 'FNLT' || ct === 'MFO';
      if (time !== undefined && time !== 0 && time !== (finishType ? cal.dayEnd : cal.dayStart)) t.constraintTime = time;
    }
    t.deadline = dateOf(s.Deadline);
    t.actualStart = dateOf(s.ActualStart);
    if (t.actualStart !== undefined && t.percent >= 100) t.actualFinish = dateOf(s.ActualFinish);
    t.notes = String(s.Notes ?? '');
    if (String(s.Active) === '0') t.inactive = true;
    if (s.Priority !== undefined && Number.isFinite(+s.Priority) && +s.Priority !== 500) t.priority = +s.Priority;
    if (s.HyperlinkAddress) t.link = String(s.HyperlinkAddress);
    const fixed = numOf(s.FixedCost);
    if (fixed) t.cost = fixed / 100;
    t.resources = formatAssign(assignedList.get(String(s.UID)) ?? [], p.resources);
    for (const l of asArray<any>(s.PredecessorLink)) {
      const pred = +l.PredecessorUID;
      if (!Number.isFinite(pred) || String(l.CrossProject) === '1') continue;
      const lagFormat = +(l.LagFormat ?? 7);
      const raw = +(l.LinkLag ?? 0) || 0;
      const type = LINKS[+(l.Type ?? 1)] ?? 'FS';
      if (PERCENT_FORMATS.has(lagFormat)) t.preds.push({ pred, type, lag: Math.round(raw), ...(raw ? { unit: '%' as const } : {}) });
      else if (ELAPSED_FORMATS.has(lagFormat)) t.preds.push({ pred, type, lag: Math.round(raw / 10) / 1440, ...(raw ? { unit: 'e' as const } : {}) });
      else t.preds.push({ pred, type, lag: Math.round(raw / 10) / cal.perDay });
    }
    for (const a of asArray<any>(s.ExtendedAttribute)) {
      const id = +a.FieldID;
      const v = String(a.Value ?? '');
      const own = fieldOf.get(id);
      if (own) {
        const value: CustomValue | undefined = own.type === 'number' ? (Number.isFinite(+v) && v !== '' ? +v : undefined) : own.type === 'date' ? dateOf(v) : own.type === 'flag' ? v === '1' || undefined : v || undefined;
        if (value !== undefined) t.custom = { ...(t.custom ?? {}), [own.id]: value };
        continue;
      }
      if (id === tradeField && v) t.gewerk = v;
      if (id === F_BEREICH && v) t.bereich = v;
      if (id === F_LPH && v !== '' && Number.isFinite(+v)) t.lph = Math.min(9, Math.max(0, Math.round(+v)));
      if (id === F_SEGMENTS && v) {
        const segs = v.split('|').map((part) => {
          const k = part.lastIndexOf('=');
          return { id: segId++, name: part.slice(0, k), duration: Math.max(0, Math.round(+part.slice(k + 1)) || 0) };
        });
        if (segs.reduce((a, b) => a + b.duration, 0) === t.duration) t.segments = segs;
      }
    }
    for (const b of asArray<any>(s.Baseline)) {
      const nr = +(b.Number ?? 0);
      const bs = dateOf(b.Start);
      const bf = dateOf(b.Finish);
      if (!Number.isFinite(nr) || bs === undefined || bf === undefined) continue;
      if (!baselines.has(nr)) baselines.set(nr, new Map());
      baselines.get(nr)!.set(uid, { start: bs, finish: bf, duration: t.duration === 0 ? 0 : Math.max(1, cal.workdaysBetween(bs, bf)) });
    }
    tasks.push(t);
  }
  p.tasks = tasks;
  const usedFields = [...fieldOf.values()].filter((f) => tasks.some((t) => t.custom?.[f.id] !== undefined));
  if (usedFields.length) p.customFields = usedFields;
  if (String(src.ScheduleFromStart) === '0' && dateOf(src.FinishDate) !== undefined) {
    p.fromFinish = true;
    p.finish = dateOf(src.FinishDate);
  }
  p.statusDate = dateOf(src.StatusDate);
  if (String(src.MultipleCriticalPaths) === '1') p.multiCritical = true;
  const limit = Number(src.CriticalSlackLimit);
  if (Number.isFinite(limit) && limit > 0) p.criticalSlack = limit;
  p.nextId = tasks.reduce((m, t) => Math.max(m, t.id + 1), 1);
  for (const g of new Set(tasks.map((t) => t.gewerk).filter(Boolean) as string[])) {
    if (!p.gewerke.some((x) => x.name === g)) p.gewerke.push({ name: g, color: '#5b8def' });
  }
  const result = schedule(p);
  if (skipped) result.warnings = [...(result.warnings ?? []), `Import: ${skipped === 1 ? 'Eine Ausnahme des Kalenders kehrt' : `${skipped} Ausnahmen des Kalenders kehren`} nach einer Regel wieder, die nicht übernommen wurde. Bitte die freien Tage unter „Arbeitszeit ändern“ prüfen.`];
  // baselines become Terminstände: the plan as it is, with the dates the baseline holds
  for (const nr of [...baselines.keys()].sort((a, b) => a - b)) {
    const dates = baselines.get(nr)!;
    const kept = result.tasks.filter((t) => dates.has(t.id)).map((t) => ({ ...t, ...dates.get(t.id)!, preds: t.preds.map((l) => ({ ...l })) }));
    if (!kept.length) continue;
    result.terminstaende.push({
      id: result.terminstaende.length + 1,
      name: nr === 0 ? 'Basisplan' : `Basisplan ${nr}`,
      created: new Date().toISOString(),
      anlass: 'Aus MS Project übernommen',
      tasks: kept,
      start: Math.min(...kept.map((t) => t.start)),
    });
  }
  const off = result.tasks.filter((t) => {
    const d = fileDates.get(t.id);
    if (d === undefined || (d[0] === t.start && d[1] === t.finish)) return false;
    // the end of one working day and the start of the next are the same moment of work
    const m = fileMoments.get(t.id);
    const c = taskCal(result, t);
    const same = (file: number, day: number, time: number | undefined, fallback: number) => c.wm(file) === c.wm(day * 1440 + (time ?? fallback));
    return !(m && !t.elapsed && same(m[0], t.start, t.startTime, c.dayStart) && same(m[1], t.finish, t.finishTime, c.dayEnd));
  });
  if (off.length) {
    const names = off.slice(0, 3).map((t) => `„${t.name}“`).join(', ');
    result.warnings = [
      ...(result.warnings ?? []),
      `Import: Bei ${off.length} von ${result.tasks.length} Vorgängen weichen die berechneten Termine von der Datei ab (${names}${off.length > 3 ? ' …' : ''}).`,
    ];
  }
  return result;
}
