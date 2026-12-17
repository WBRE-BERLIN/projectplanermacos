/** Dates are day numbers: whole days since 1970-01-01 (UTC), so there are no time-zone or DST effects. */

const MS = 86400000;
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const MONTHS_SHORT = ['Jan', 'Feb', 'Mrz', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

export function day(y: number, m: number, d: number): number {
  return Math.round(Date.UTC(y, m - 1, d) / MS);
}

export function ymd(n: number): { y: number; m: number; d: number; wd: number } {
  const dt = new Date(n * MS);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate(), wd: dt.getUTCDay() };
}

export function today(): number {
  const t = new Date();
  return day(t.getFullYear(), t.getMonth() + 1, t.getDate());
}

const p2 = (n: number) => String(n).padStart(2, '0');

/** "Mo 14.12.26", the MS Project default in German. */
export function fmt(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return '';
  const { y, m, d, wd } = ymd(n);
  return `${WD[wd]} ${p2(d)}.${p2(m)}.${p2(y % 100)}`;
}

export function fmtLong(n: number): string {
  const { y, m, d } = ymd(n);
  return `${p2(d)}.${p2(m)}.${y}`;
}

export function toIso(n: number): string {
  const { y, m, d } = ymd(n);
  return `${y}-${p2(m)}-${p2(d)}`;
}

export function fromIso(s: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? day(+m[1], +m[2], +m[3]) : undefined;
}

/** Parses "14.12.26", "14.12.2026", "14.12." (current year), "Mo 14.12.26" or ISO. */
export function parseDate(input: string): number | undefined {
  const s = input.trim().replace(/^[A-Za-z]{2}\.?\s+/, '');
  if (!s) return undefined;
  const iso = fromIso(s);
  if (iso !== undefined) return iso;
  const m = /^(\d{1,2})\.(\d{1,2})\.?(\d{2}|\d{4})?$/.exec(s);
  if (!m) return undefined;
  let y = m[3] ? +m[3] : ymd(today()).y;
  if (y < 100) y += 2000;
  const d = +m[1];
  const mo = +m[2];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return undefined;
  const n = day(y, mo, d);
  return ymd(n).d === d ? n : undefined;
}

/** ISO 8601 week number. */
export function isoWeek(n: number): number {
  const wd = (ymd(n).wd + 6) % 7; // Mon = 0
  const thursday = n - wd + 3;
  const { y } = ymd(thursday);
  const jan4 = day(y, 1, 4);
  const week1Monday = jan4 - ((ymd(jan4).wd + 6) % 7);
  return 1 + Math.round((thursday - 3 - week1Monday) / 7);
}

/** "5 t", "2w", "1 mo", "3 Tage", "0" → working days. A week is 5 days, a month 20, as in MS Project. */
export function parseDuration(input: string): number | undefined {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*([a-zA-Z]*)\.?\s*\??\s*$/.exec(input);
  if (!m) return undefined;
  const v = parseFloat(m[1].replace(',', '.'));
  const u = m[2].toLowerCase();
  let days: number;
  if (u === '' || u.startsWith('t') || u === 'd' || u.startsWith('day')) days = v;
  else if (u.startsWith('w')) days = v * 5;
  else if (u.startsWith('mo') || u === 'm') days = v * 20;
  else return undefined;
  return Math.max(0, Math.round(days));
}

export interface DurationInput {
  days: number;
  /** "ft", "fw", "fmo": calendar days instead of working days. */
  elapsed: boolean;
  /** A trailing question mark marks an estimate. */
  estimated: boolean;
}

/** As `parseDuration`, and also reads continuous durations ("3ft", "2fw", "5 fTage") and estimates ("5t?"). */
export function parseDurationEx(input: string): DurationInput | undefined {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*([a-zA-Z]*)\.?\s*(\?)?\s*$/.exec(input);
  if (!m) return undefined;
  const v = parseFloat(m[1].replace(',', '.'));
  let u = m[2].toLowerCase();
  // MS Project: "f" (fortlaufend) in German, "e" (elapsed) in English
  const elapsed = /^(f(t|w|m)|e(d|w|m))/.test(u);
  if (elapsed) u = u.slice(1);
  let days: number;
  if (u === '' || u.startsWith('t') || u === 'd' || u.startsWith('day')) days = v;
  else if (u.startsWith('w')) days = v * (elapsed ? 7 : 5);
  else if (u.startsWith('mo') || u === 'm') days = v * (elapsed ? 30 : 20);
  else return undefined;
  return { days: Math.max(0, Math.round(days)), elapsed, estimated: !!m[3] };
}

export function fmtDuration(d: number, elapsed = false, estimated = false): string {
  const unit = elapsed ? (d === 1 ? 'fTag' : 'fTage') : d === 1 ? 'Tag' : 'Tage';
  return `${d} ${unit}${estimated ? '?' : ''}`;
}
