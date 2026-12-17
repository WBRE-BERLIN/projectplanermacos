import { XMLParser } from 'fast-xml-parser';
import { getCal, holidays } from './calendar';
import { fromIso, toIso, ymd } from './dates';
import { blankTask, newProject } from './ops';
import { schedule } from './scheduler';
import type { CalendarException, ConstraintType, CustomField, CustomValue, LinkType, Project, Task } from './types';

/**
 * Microsoft Project XML (MSPDI). MS Project opens and saves this format directly
 * ("Datei > Öffnen" / "Speichern unter > XML-Format").
 */

const CONSTRAINTS: ConstraintType[] = ['ASAP', 'ALAP', 'MSO', 'MFO', 'SNET', 'SNLT', 'FNET', 'FNLT'];
const LINKS: LinkType[] = ['FF', 'FS', 'SF', 'SS'];
const HOURS_PER_DAY = 8;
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

const startTime = (d: number) => `${toIso(d)}T08:00:00`;
const endTime = (d: number) => `${toIso(d)}T17:00:00`;
const pt = (days: number) => `PT${days * HOURS_PER_DAY}H0M0S`;

export function exportMspdi(p: Project): string {
  const x: string[] = [];
  const tag = (name: string, value: string | number) => x.push(`<${name}>${typeof value === 'number' ? value : esc(value)}</${name}>`);
  const lastFinish = p.tasks.reduce((m, t) => Math.max(m, t.finish), p.start);

  x.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
  x.push('<Project xmlns="http://schemas.microsoft.com/project">');
  tag('SaveVersion', 14);
  tag('Name', p.name);
  tag('Title', p.name);
  tag('ScheduleFromStart', p.fromFinish ? 0 : 1);
  tag('StartDate', startTime(p.start));
  tag('FinishDate', endTime(lastFinish));
  if (p.statusDate !== undefined) tag('StatusDate', endTime(p.statusDate));
  tag('CalendarUID', 1);
  tag('DefaultStartTime', '08:00:00');
  tag('DefaultFinishTime', '17:00:00');
  tag('MinutesPerDay', HOURS_PER_DAY * 60);
  tag('MinutesPerWeek', HOURS_PER_DAY * 60 * 5);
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
      x.push(
        '<WorkingTimes><WorkingTime><FromTime>08:00:00</FromTime><ToTime>12:00:00</ToTime></WorkingTime>' +
          '<WorkingTime><FromTime>13:00:00</FromTime><ToTime>17:00:00</ToTime></WorkingTime></WorkingTimes>',
      );
    }
    x.push('</WeekDay>');
  }
  x.push('</WeekDays>');
  const exceptions: CalendarException[] = [];
  for (let y = ymd(p.start).y - 1; y <= ymd(lastFinish).y + 2; y++) {
    for (const h of holidays(y, p.calendar.bundesland)) {
      if (p.calendar.workWeek[ymd(h.day).wd]) exceptions.push({ from: h.day, to: h.day, name: h.name, working: false });
    }
  }
  exceptions.push(...p.calendar.exceptions);
  if (exceptions.length) {
    x.push('<Exceptions>');
    for (const ex of exceptions) {
      x.push('<Exception><EnteredByOccurrences>0</EnteredByOccurrences>');
      x.push(`<TimePeriod><FromDate>${toIso(ex.from)}T00:00:00</FromDate><ToDate>${toIso(ex.to)}T23:59:00</ToDate></TimePeriod>`);
      x.push(`<Occurrences>${ex.to - ex.from + 1}</Occurrences>`);
      tag('Name', ex.name);
      tag('Type', 1);
      tag('DayWorking', ex.working ? 1 : 0);
      if (ex.working) {
        x.push(
          '<WorkingTimes><WorkingTime><FromTime>08:00:00</FromTime><ToTime>12:00:00</ToTime></WorkingTime>' +
            '<WorkingTime><FromTime>13:00:00</FromTime><ToTime>17:00:00</ToTime></WorkingTime></WorkingTimes>',
        );
      }
      x.push('</Exception>');
    }
    x.push('</Exceptions>');
  }
  x.push('</Calendar></Calendars>');

  // Resources, from the names typed into the resource column
  const resIds = new Map<string, number>();
  const namesOf = (t: Task) => t.resources.split(/[;,]/).map((s) => s.trim()).filter(Boolean);
  for (const t of p.tasks) for (const r of namesOf(t)) if (!resIds.has(r)) resIds.set(r, resIds.size + 1);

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
    tag('Start', ms && t.msEnd ? endTime(t.start) : startTime(t.start));
    tag('Finish', ms && !t.msEnd ? startTime(t.finish) : endTime(t.finish));
    const elapsed = !!t.elapsed && !t.summary;
    tag('Duration', elapsed ? `PT${t.duration * 24}H0M0S` : pt(t.duration));
    if (t.manual) {
      tag('ManualStart', startTime(t.start));
      tag('ManualFinish', endTime(t.finish));
      tag('ManualDuration', pt(t.duration));
    }
    tag('DurationFormat', (elapsed ? 8 : 7) + (t.estimated && !t.summary ? 32 : 0));
    tag('Estimated', t.estimated && !t.summary ? 1 : 0);
    tag('Milestone', ms ? 1 : 0);
    tag('Summary', t.summary ? 1 : 0);
    tag('Critical', t.critical ? 1 : 0);
    tag('PercentComplete', t.percent);
    if (t.actualStart !== undefined && !t.summary) tag('ActualStart', startTime(t.actualStart));
    if (t.actualFinish !== undefined && !t.summary && t.percent >= 100) tag('ActualFinish', endTime(t.actualFinish));
    tag('ConstraintType', t.constraintDate === undefined ? (t.constraint === 'ALAP' ? 1 : 0) : CONSTRAINTS.indexOf(t.constraint));
    if (t.constraintDate !== undefined && t.constraint !== 'ASAP' && t.constraint !== 'ALAP') {
      const finishType = t.constraint === 'FNET' || t.constraint === 'FNLT' || t.constraint === 'MFO';
      tag('ConstraintDate', finishType ? endTime(t.constraintDate) : startTime(t.constraintDate));
    }
    if (t.deadline !== undefined) tag('Deadline', endTime(t.deadline));
    tag('CalendarUID', -1);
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
          `<CrossProject>0</CrossProject><LinkLag>${l.unit === '%' ? l.lag : l.lag * (l.unit === 'e' ? 24 : HOURS_PER_DAY) * 600}</LinkLag><LagFormat>${l.unit === '%' ? 19 : l.unit === 'e' ? 8 : 7}</LagFormat></PredecessorLink>`,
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
  for (const [name, uid] of resIds) x.push(`<Resource><UID>${uid}</UID><ID>${uid}</ID><Name>${esc(name)}</Name><Type>1</Type></Resource>`);
  x.push('</Resources>');
  x.push('<Assignments>');
  let auid = 1;
  for (const t of p.tasks) {
    for (const r of namesOf(t)) {
      x.push(
        `<Assignment><UID>${auid++}</UID><TaskUID>${t.id}</TaskUID><ResourceUID>${resIds.get(r)}</ResourceUID><Units>1</Units>` +
          `<Start>${startTime(t.start)}</Start><Finish>${endTime(t.finish)}</Finish></Assignment>`,
      );
    }
  }
  x.push('</Assignments>');
  x.push('</Project>');
  return x.join('\n');
}

const asArray = <T>(v: T | T[] | undefined): T[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);

function dateOf(v: unknown): number | undefined {
  return typeof v === 'string' ? fromIso(v) : undefined;
}

/** "PT40H0M0S" → working days. */
function daysOf(v: unknown, minutesPerDay: number): number {
  if (typeof v !== 'string') return 0;
  const m = /^P(?:(\d+)D)?T?(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(v);
  if (!m) return 0;
  const minutes = (+(m[1] ?? 0)) * 24 * 60 + (+(m[2] ?? 0)) * 60 + +(m[3] ?? 0) + (+(m[4] ?? 0)) / 60;
  return Math.max(0, Math.round(minutes / minutesPerDay));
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
  p.calendar = { workWeek: [false, true, true, true, true, true, false], bundesland: '', exceptions: [] };
  if (calSrc) {
    for (const wd of asArray<any>(calSrc.WeekDays?.WeekDay)) {
      const type = +wd.DayType;
      if (type >= 1 && type <= 7) p.calendar.workWeek[type - 1] = String(wd.DayWorking) === '1';
    }
    for (const ex of asArray<any>(calSrc.Exceptions?.Exception)) {
      const from = dateOf(ex.TimePeriod?.FromDate);
      const to = dateOf(ex.TimePeriod?.ToDate);
      if (from === undefined || to === undefined || to < from || to - from > 366) continue;
      p.calendar.exceptions.push({ from, to, name: String(ex.Name ?? 'Ausnahme'), working: String(ex.DayWorking) === '1' });
    }
  }

  // Resources and assignments → names in the resource column
  const resName = new Map<string, string>();
  for (const r of asArray<any>(src.Resources?.Resource)) if (r.Name) resName.set(String(r.UID), String(r.Name));
  const assigned = new Map<string, string[]>();
  for (const a of asArray<any>(src.Assignments?.Assignment)) {
    const name = resName.get(String(a.ResourceUID));
    if (!name) continue;
    const list = assigned.get(String(a.TaskUID)) ?? [];
    if (!list.includes(name)) list.push(name);
    assigned.set(String(a.TaskUID), list);
  }

  // custom fields of the file: Text, Number, Date and Flag columns that have a name of their own
  const fieldOf = new Map<number, CustomField>();
  const OURS: Record<number, string> = { [F_GEWERK]: 'Gewerk', [F_BEREICH]: 'Bereich', [F_SEGMENTS]: 'Segmente', [F_LPH]: 'LPH' };
  for (const def of asArray<any>(src.ExtendedAttributes?.ExtendedAttribute)) {
    const id = +def.FieldID;
    const m = /^(Text|Number|Date|Flag)\d+$/.exec(String(def.FieldName ?? ''));
    const alias = String(def.Alias ?? '').trim();
    if (!m || !alias || OURS[id] === alias) continue;
    const type = m[1] === 'Number' ? 'number' : m[1] === 'Date' ? 'date' : m[1] === 'Flag' ? 'flag' : 'text';
    fieldOf.set(id, { id: `ms${id}`, name: alias, type });
  }
  /** Baselines by number, each a list of the tasks' dates. */
  const baselines = new Map<number, Map<number, { start: number; finish: number; duration: number }>>();

  let segId = 1;
  const tasks: Task[] = [];
  const used = new Set<number>();
  const cal = getCal(p.calendar);
  /** Start and finish as the file states them, to compare with our own calculation. */
  const fileDates = new Map<number, [number, number]>();
  for (const s of asArray<any>(src.Tasks?.Task)) {
    const level = +(s.OutlineLevel ?? 1);
    const uid = +s.UID;
    // UID 0 / level 0 is the project summary row; blank rows have IsNull = 1.
    if (String(s.IsNull) === '1' || level < 1 || !Number.isFinite(uid) || used.has(uid) || uid <= 0) continue;
    used.add(uid);
    const t = blankTask(uid, level, p.start);
    t.name = String(s.Name ?? '');
    t.manual = String(s.Manual) === '1';
    t.duration = String(s.Milestone) === '1' && daysOf(s.Duration, minutesPerDay) === 0 ? 0 : daysOf(s.Duration, minutesPerDay);
    t.start = dateOf(s.Start) ?? p.start;
    t.finish = dateOf(s.Finish) ?? t.start;
    const fileStart = dateOf(s.Start);
    const fileFinish = dateOf(s.Finish);
    if (fileStart !== undefined && fileFinish !== undefined) {
      fileDates.set(uid, [fileStart, fileFinish]);
      // This app plans in whole working days. Hours per day differ between files and
      // tasks (and "elapsed" durations ignore the calendar), so the working days
      // between the two dates say more reliably how long the bar is.
      const span = cal.workdaysBetween(fileStart, fileFinish);
      if (t.duration > 0 && span > 0) t.duration = span;
      // a continuous duration counts every day between the two dates
      if (ELAPSED_FORMATS.has(+(s.DurationFormat ?? 7)) && t.duration > 0 && String(s.Summary) !== '1') {
        t.elapsed = true;
        t.duration = Math.max(1, fileFinish - fileStart + 1);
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
    }
    t.deadline = dateOf(s.Deadline);
    t.actualStart = dateOf(s.ActualStart);
    if (t.actualStart !== undefined && t.percent >= 100) t.actualFinish = dateOf(s.ActualFinish);
    t.notes = String(s.Notes ?? '');
    if (String(s.Active) === '0') t.inactive = true;
    if (s.Priority !== undefined && Number.isFinite(+s.Priority) && +s.Priority !== 500) t.priority = +s.Priority;
    if (s.HyperlinkAddress) t.link = String(s.HyperlinkAddress);
    t.resources = (assigned.get(String(s.UID)) ?? []).join('; ');
    for (const l of asArray<any>(s.PredecessorLink)) {
      const pred = +l.PredecessorUID;
      if (!Number.isFinite(pred) || String(l.CrossProject) === '1') continue;
      const lagFormat = +(l.LagFormat ?? 7);
      const raw = +(l.LinkLag ?? 0) || 0;
      const type = LINKS[+(l.Type ?? 1)] ?? 'FS';
      if (PERCENT_FORMATS.has(lagFormat)) t.preds.push({ pred, type, lag: Math.round(raw), ...(raw ? { unit: '%' as const } : {}) });
      else if (ELAPSED_FORMATS.has(lagFormat)) t.preds.push({ pred, type, lag: Math.round(raw / 10 / 1440), ...(raw ? { unit: 'e' as const } : {}) });
      else t.preds.push({ pred, type, lag: Math.round(raw / 10 / minutesPerDay) });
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
      if (id === F_GEWERK && v) t.gewerk = v;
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
  p.nextId = tasks.reduce((m, t) => Math.max(m, t.id + 1), 1);
  for (const g of new Set(tasks.map((t) => t.gewerk).filter(Boolean) as string[])) {
    if (!p.gewerke.some((x) => x.name === g)) p.gewerke.push({ name: g, color: '#5b8def' });
  }
  const result = schedule(p);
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
    return d !== undefined && (d[0] !== t.start || d[1] !== t.finish);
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
