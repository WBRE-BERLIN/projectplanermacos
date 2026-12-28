import { day, ymd } from './dates';
import type { CalendarDef } from './types';

export const BUNDESLAENDER: Record<string, string> = {
  BW: 'Baden-Württemberg',
  BY: 'Bayern',
  BE: 'Berlin',
  BB: 'Brandenburg',
  HB: 'Bremen',
  HH: 'Hamburg',
  HE: 'Hessen',
  MV: 'Mecklenburg-Vorpommern',
  NI: 'Niedersachsen',
  NW: 'Nordrhein-Westfalen',
  RP: 'Rheinland-Pfalz',
  SL: 'Saarland',
  SN: 'Sachsen',
  ST: 'Sachsen-Anhalt',
  SH: 'Schleswig-Holstein',
  TH: 'Thüringen',
};

/** Easter Sunday (Gregorian, Gauss/Butcher algorithm). */
export function easter(year: number): number {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const dd = ((h + l - 7 * m + 114) % 31) + 1;
  return day(year, month, dd);
}

export interface Holiday {
  day: number;
  name: string;
}

/**
 * Statutory public holidays of a German state. Holidays that apply only in some
 * municipalities (e.g. Mariä Himmelfahrt in parts of Bavaria, Fronleichnam in parts
 * of Saxony and Thuringia) are left out; add them as calendar exceptions.
 */
export function holidays(year: number, land: string): Holiday[] {
  if (!land) return [];
  const e = easter(year);
  const is = (...l: string[]) => l.includes(land);
  const out: Holiday[] = [
    { day: day(year, 1, 1), name: 'Neujahr' },
    { day: e - 2, name: 'Karfreitag' },
    { day: e + 1, name: 'Ostermontag' },
    { day: day(year, 5, 1), name: 'Tag der Arbeit' },
    { day: e + 39, name: 'Christi Himmelfahrt' },
    { day: e + 50, name: 'Pfingstmontag' },
    { day: day(year, 10, 3), name: 'Tag der Deutschen Einheit' },
    { day: day(year, 12, 25), name: '1. Weihnachtstag' },
    { day: day(year, 12, 26), name: '2. Weihnachtstag' },
  ];
  if (is('BW', 'BY', 'ST')) out.push({ day: day(year, 1, 6), name: 'Heilige Drei Könige' });
  if ((land === 'BE' && year >= 2019) || (land === 'MV' && year >= 2023)) {
    out.push({ day: day(year, 3, 8), name: 'Internationaler Frauentag' });
  }
  if (land === 'BE' && year === 2025) out.push({ day: day(2025, 5, 8), name: '80. Jahrestag der Befreiung' });
  if (is('BW', 'BY', 'HE', 'NW', 'RP', 'SL')) out.push({ day: e + 60, name: 'Fronleichnam' });
  if (land === 'SL') out.push({ day: day(year, 8, 15), name: 'Mariä Himmelfahrt' });
  if (land === 'TH' && year >= 2019) out.push({ day: day(year, 9, 20), name: 'Weltkindertag' });
  if (is('BB', 'MV', 'SN', 'ST', 'TH') || (is('HB', 'HH', 'NI', 'SH') && year >= 2018)) {
    out.push({ day: day(year, 10, 31), name: 'Reformationstag' });
  }
  if (is('BW', 'BY', 'NW', 'RP', 'SL')) out.push({ day: day(year, 11, 1), name: 'Allerheiligen' });
  if (land === 'SN') {
    // Wednesday before 23 November
    const nov23 = day(year, 11, 23);
    const wd = ymd(nov23).wd;
    out.push({ day: nov23 - ((wd + 4) % 7 || 7), name: 'Buß- und Bettag' });
  }
  return out.sort((a, b) => a.day - b.day);
}

const BASE_YEAR = 1990;
const END_YEAR = 2100;

/**
 * A working-day calendar. Scheduling runs on "points": point p is the start of
 * working day number p, which is also the end of working day p - 1.
 */
export class Cal {
  readonly base = day(BASE_YEAR, 1, 1);
  private readonly work: Uint8Array;
  /** Day number of each working day. */
  private readonly days: Int32Array;
  /** For each calendar day: index of the first working day on or after it. */
  private readonly next: Int32Array;
  private readonly names = new Map<number, string>();
  /** Working hours of every working day, as minutes of the day. */
  readonly shifts: [number, number][];
  /** Working minutes of one day. */
  readonly perDay: number;

  constructor(def: CalendarDef) {
    this.shifts = cleanHours(def.hours);
    this.perDay = this.shifts.reduce((a, [f, t]) => a + t - f, 0);
    const end = day(END_YEAR, 12, 31);
    const n = end - this.base + 1;
    this.work = new Uint8Array(n);
    for (let i = 0; i < n; i++) this.work[i] = def.workWeek[(i + ymd(this.base).wd) % 7] ? 1 : 0;
    for (let y = BASE_YEAR; y <= END_YEAR; y++) {
      for (const h of holidays(y, def.bundesland)) {
        this.work[h.day - this.base] = 0;
        this.names.set(h.day, h.name);
      }
    }
    const mark = (from: number, to: number, ex: { name: string; working: boolean }) => {
      for (let d = Math.max(from, this.base); d <= Math.min(to, end); d++) {
        this.work[d - this.base] = ex.working ? 1 : 0;
        if (ex.working) this.names.delete(d);
        else this.names.set(d, ex.name);
      }
    };
    for (const ex of def.exceptions) {
      if (!ex.yearly) {
        mark(ex.from, ex.to, ex);
        continue;
      }
      // the same days every year; a span over New Year keeps its length
      const a = ymd(ex.from);
      const len = Math.max(0, ex.to - ex.from);
      for (let y = BASE_YEAR; y <= END_YEAR; y++) {
        const from = day(y, a.m, a.d);
        mark(from, from + len, ex);
      }
    }
    let count = 0;
    for (let i = 0; i < n; i++) count += this.work[i];
    this.days = new Int32Array(count);
    this.next = new Int32Array(n + 1);
    let k = 0;
    for (let i = 0; i < n; i++) {
      this.next[i] = k;
      if (this.work[i]) this.days[k++] = this.base + i;
    }
    this.next[n] = k;
  }

  private clamp(d: number): number {
    return Math.min(Math.max(d - this.base, 0), this.work.length - 1);
  }

  isWorking(d: number): boolean {
    return this.work[this.clamp(d)] === 1;
  }

  holidayName(d: number): string | undefined {
    return this.names.get(d);
  }

  /** Point of the first working day on or after `d`. */
  atOrAfter(d: number): number {
    return this.next[this.clamp(d)];
  }

  /** Point just after the last working day on or before `d` (an exclusive end). */
  endAtOrBefore(d: number): number {
    return this.next[this.clamp(d) + 1];
  }

  /** Day number of working day `p`. */
  dayOf(p: number): number {
    return this.days[Math.min(Math.max(p, 0), this.days.length - 1)];
  }

  // ---- boundaries: boundary b is the moment day b begins, which is also the end of day b - 1 ----

  /** Start of the first working day on or after boundary `b`. */
  fwd(b: number): number {
    return this.dayOf(this.atOrAfter(b));
  }

  /** End of `n` working days that begin at or after `b`. */
  add(b: number, n: number): number {
    return n <= 0 ? b : this.dayOf(this.atOrAfter(b) + n - 1) + 1;
  }

  /** Start of the working day from which `n` working days end at or before `b`. */
  sub(b: number, n: number): number {
    return n <= 0 ? b : this.dayOf(this.endAtOrBefore(b - 1) - n);
  }

  /** End of the last working day before boundary `b`. */
  endNorm(b: number): number {
    return this.dayOf(this.endAtOrBefore(b - 1) - 1) + 1;
  }

  /** Working days from boundary `a` to boundary `b`; negative when `b` lies before `a`. */
  span(a: number, b: number): number {
    return this.atOrAfter(b) - this.atOrAfter(a);
  }

  // ---- minutes: a moment is day * 1440 + minute of the day; durations are working minutes ----

  /** Clock time the working day begins and ends. */
  get dayStart(): number {
    return this.shifts[0][0];
  }
  get dayEnd(): number {
    return this.shifts[this.shifts.length - 1][1];
  }

  /** Working minutes that lie before moment `m`. */
  wm(m: number): number {
    const d = Math.floor(m / 1440);
    const idx = this.atOrAfter(d) * this.perDay;
    if (!this.isWorking(d) || d < this.base) return idx;
    const c = m - d * 1440;
    let done = 0;
    for (const [f, t] of this.shifts) done += Math.min(Math.max(c - f, 0), t - f);
    return idx + done;
  }

  /** The moment working minute `w` begins. */
  private startAt(w: number): number {
    const k = Math.floor(w / this.perDay);
    let r = w - k * this.perDay;
    for (const [f, t] of this.shifts) {
      if (r < t - f) return this.dayOf(k) * 1440 + f + r;
      r -= t - f;
    }
    return this.dayOf(k) * 1440 + this.dayStart;
  }

  /** The moment `w` working minutes are over. */
  private endAt(w: number): number {
    if (w <= 0) return this.startAt(0);
    const k = Math.ceil(w / this.perDay) - 1;
    let r = w - k * this.perDay;
    for (const [f, t] of this.shifts) {
      if (r <= t - f) return this.dayOf(k) * 1440 + f + r;
      r -= t - f;
    }
    return this.dayOf(k) * 1440 + this.dayEnd;
  }

  /** First working moment at or after `m`. */
  mFwd(m: number): number {
    return this.startAt(this.wm(m));
  }

  /** End of `n` working minutes that begin at or after `m`. */
  mAdd(m: number, n: number): number {
    return n <= 0 ? m : this.endAt(this.wm(m) + n);
  }

  /** Moment from which `n` working minutes end at or before `m`. */
  mSub(m: number, n: number): number {
    return n <= 0 ? m : this.startAt(this.wm(m) - n);
  }

  /** End of `n` working minutes on day `d`, as if it were a working day. */
  offDay(d: number, n: number): number {
    let r = n;
    for (const [f, t] of this.shifts) {
      if (r <= t - f) return d * 1440 + f + r;
      r -= t - f;
    }
    return d * 1440 + this.dayEnd;
  }

  /** `m` as an end: the last working moment at or before it. */
  mEnd(m: number): number {
    return this.endAt(this.wm(m));
  }

  /** Working minutes from `a` to `b`; negative when `b` lies before `a`. */
  mSpan(a: number, b: number): number {
    return this.wm(b) - this.wm(a);
  }

  /** Working days between two dates, both inclusive. */
  workdaysBetween(from: number, to: number): number {
    return Math.max(0, this.endAtOrBefore(to) - this.atOrAfter(from));
  }
}

/** 08:00–12:00 and 13:00–17:00, as in MS Project. */
export const DEFAULT_HOURS: [number, number][] = [[480, 720], [780, 1020]];

/** Working hours in order, without overlaps; the default when nothing usable is given. */
export function cleanHours(hours?: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let last = 0;
  for (const [f, t] of [...(hours ?? [])].sort((a, b) => a[0] - b[0])) {
    const from = Math.max(last, Math.min(1440, Math.round(f) || 0));
    const to = Math.min(1440, Math.round(t) || 0);
    if (to > from) {
      out.push([from, to]);
      last = to;
    }
  }
  return out.length ? out : DEFAULT_HOURS;
}

const cache = new Map<string, Cal>();

export function getCal(def: CalendarDef): Cal {
  const key = JSON.stringify(def);
  let c = cache.get(key);
  if (!c) {
    if (cache.size > 40) cache.clear();
    c = new Cal(def);
    cache.set(key, c);
  }
  return c;
}

/** Every day counts: the calendar of tasks with a continuous ("fortlaufende") duration. */
export const ALL_DAYS: CalendarDef = { workWeek: [true, true, true, true, true, true, true], bundesland: '', exceptions: [], hours: [[0, 1440]] };

/** The calendar a task is planned in: all days for a continuous duration, its own calendar, or the project's. */
export function taskCal(p: { calendar: CalendarDef; calendars?: { id: string; def: CalendarDef }[] }, t: { elapsed?: boolean; calendar?: string; summary?: boolean }): Cal {
  if (!t.summary) {
    if (t.elapsed) return getCal(ALL_DAYS);
    const own = t.calendar ? p.calendars?.find((c) => c.id === t.calendar) : undefined;
    if (own) return getCal(own.def);
  }
  return getCal(p.calendar);
}
