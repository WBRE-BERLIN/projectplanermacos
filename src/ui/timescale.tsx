import { useMemo } from 'react';
import type { Cal } from '../core/calendar';
import { day, isoWeek, MONTHS, MONTHS_SHORT, today, ymd } from '../core/dates';
import type { Project, ScaleUnit, Task } from '../core/types';
import { LPH_COLORS } from '../core/types';
import type { ColorBy } from '../store';

export const HEAD_H = 48;

export interface Scale {
  origin: number;
  days: number;
  px: number;
  width: number;
  /** Day (fractions allowed) → px. With hidden free days these take no room. */
  x: (d: number) => number;
  /** px → day */
  day: (x: number) => number;
  /** Free days of the calendar are left out. */
  compressed?: boolean;
}

/** Where the plan begins on screen: the first task, not the project start, which in imported files can lie years earlier. */
export function firstDay(project: Project): number {
  return project.tasks.length ? project.tasks.reduce((m, t) => Math.min(m, t.start), Infinity) : project.start;
}

/** The visible time range: the plan with some room before and after, aligned to Mondays. `hide` leaves out the free days of that calendar. */
export function makeScale(project: Project, px: number, extra: Task[] = [], hide?: Cal): Scale {
  let min = firstDay(project);
  let max = min + 30;
  for (const t of [...project.tasks, ...extra]) {
    if (t.start < min) min = t.start;
    if (t.finish > max) max = t.finish;
    if (t.deadline !== undefined && t.deadline > max) max = t.deadline;
  }
  let origin = min - 14;
  origin -= (ymd(origin).wd + 6) % 7;
  const minDays = Math.ceil(1600 / px);
  const days = Math.max(max - origin + Math.max(60, Math.round(200 / px)), minDays);
  if (!hide) return { origin, days, px, width: days * px, x: (d) => (d - origin) * px, day: (x) => origin + x / px };
  // pos[i]: working days before origin + i
  const pos = new Float64Array(days + 2);
  for (let i = 0; i <= days; i++) pos[i + 1] = pos[i] + (hide.isWorking(origin + i) ? 1 : 0);
  const x = (d: number) => {
    const i = Math.min(days, Math.max(0, Math.floor(d - origin)));
    const frac = Math.min(1, Math.max(0, d - origin - i));
    return (pos[i] + (pos[i + 1] - pos[i]) * frac) * px;
  };
  const dayAt = (xx: number) => {
    const w = xx / px;
    let lo = 0;
    let hi = days;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (pos[mid] <= w) lo = mid;
      else hi = mid - 1;
    }
    return origin + lo + Math.min(0.999, w - pos[lo]);
  };
  return { origin, days, px, width: pos[days] * px, x, day: dayAt, compressed: true };
}

interface Cell {
  x: number;
  w: number;
  label: string;
  title?: string;
  off?: boolean;
}

const cell = (s: Scale, from: number, to: number, label: (w: number) => string, more: Partial<Cell> = {}): Cell | null => {
  const x = s.x(from);
  const w = s.x(to) - x;
  return w > 0.5 ? { x, w, label: label(w), ...more } : null;
};

/** Cells of `monthsPer` months each: months, quarters, half years, years. */
function monthsCells(s: Scale, monthsPer: number, label: (y: number, idx: number, w: number) => string): Cell[] {
  const cells: Cell[] = [];
  let { y, m } = ymd(s.origin);
  m = Math.floor((m - 1) / monthsPer) * monthsPer + 1;
  const end = s.origin + s.days;
  for (;;) {
    const from = Math.max(day(y, m, 1), s.origin);
    if (from >= end) break;
    const nm = m + monthsPer;
    const to = Math.min(nm > 12 ? day(y + 1, nm - 12, 1) : day(y, nm, 1), end);
    const idx = Math.floor((m - 1) / monthsPer) + 1;
    const c = cell(s, from, to, (w) => label(y, idx, w));
    if (c) cells.push(c);
    m = nm;
    if (m > 12) {
      m -= 12;
      y++;
    }
  }
  return cells;
}

const WD1 = ['S', 'M', 'D', 'M', 'D', 'F', 'S'];
const WD2 = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/** One row of the time scale. `detail`: the row is the lowest one, so short labels are fine. */
function unitCells(s: Scale, unit: ScaleUnit, cal: Cal, lowest: boolean): Cell[] {
  switch (unit) {
    case 'year':
      return monthsCells(s, 12, (y, _i, w) => (w > 34 ? String(y) : w > 18 ? String(y).slice(2) : ''));
    case 'half':
      return monthsCells(s, 6, (y, i, w) => (w > 70 ? `${i}. Halbjahr ${y}` : w > 44 ? `H${i} ${String(y).slice(2)}` : w > 18 ? `H${i}` : ''));
    case 'quarter':
      return monthsCells(s, 3, (y, i, w) => (w > 80 ? `${i}. Quartal ${y}` : w > 44 ? `Q${i} ${String(y).slice(2)}` : w > 16 ? `Q${i}` : ''));
    case 'month':
      return monthsCells(s, 1, (y, m, w) => (w > 90 ? `${MONTHS[m - 1]} ${y}` : w > 48 ? `${MONTHS_SHORT[m - 1]} ${String(y).slice(2)}` : w > 26 ? MONTHS_SHORT[m - 1] : w > 9 ? MONTHS_SHORT[m - 1][0] : ''));
    case 'week': {
      const cells: Cell[] = [];
      for (let d = s.origin; d < s.origin + s.days; d += 7) {
        const c = cell(s, d, d + 7, (w) => {
          const a = ymd(d);
          if (!lowest && w > 150) return `KW ${isoWeek(d)} · ${a.d}. ${MONTHS_SHORT[a.m - 1]} ${a.y}`;
          return w > 44 ? `KW ${isoWeek(d)}` : w > 15 ? String(isoWeek(d)) : '';
        });
        if (c) cells.push(c);
      }
      return cells;
    }
    case 'day': {
      const cells: Cell[] = [];
      for (let d = s.origin; d < s.origin + s.days; d++) {
        const { d: dd, wd } = ymd(d);
        const c = cell(s, d, d + 1, (w) => (w >= 44 ? `${WD2[wd]} ${dd}.` : w >= 28 ? `${WD1[wd]} ${dd}` : w >= 13 ? String(dd) : ''), { off: !cal.isWorking(d), title: cal.holidayName(d) });
        if (c) cells.push(c);
      }
      return cells;
    }
  }
}

/** The rows the zoom gives when nothing is set. */
export function autoTiers(px: number): ScaleUnit[] {
  if (px >= 18) return ['week', 'day'];
  if (px >= 6) return ['month', 'week'];
  if (px >= 2) return ['year', 'month'];
  return ['year', 'quarter'];
}

export function TimeHeader({ scale, cal, tiers }: { scale: Scale; cal: Cal; tiers?: ScaleUnit[] }) {
  const units = tiers?.length ? tiers.slice(0, 3) : autoTiers(scale.px);
  const rows = useMemo(() => units.map((u, i) => unitCells(scale, u, cal, i === units.length - 1 && units.length > 1)), [scale, cal, units.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const h = HEAD_H / units.length;
  return (
    <div className="time-head" style={{ width: scale.width, height: HEAD_H }}>
      {rows.map((cells, i) => (
        <div key={i} className={`th-row ${i === rows.length - 1 && rows.length > 1 ? 'bottom' : 'top'}`} style={{ height: h }}>
          {cells.map((c) => (
            <div key={c.x} className={`th-cell${c.off ? ' off' : ''}`} style={{ left: c.x, width: c.w, height: h, lineHeight: `${h - 1}px`, fontSize: h < 20 ? 10.5 : undefined }} title={c.title}>
              {c.label}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export interface GridOptions {
  /** no shading of free days */
  noShade?: boolean;
  vertical?: 'auto' | 'none' | ScaleUnit;
  today?: boolean;
}

/** First days of the units inside the scale. */
function unitStarts(s: Scale, unit: ScaleUnit): number[] {
  const out: number[] = [];
  const end = s.origin + s.days;
  if (unit === 'day') for (let d = s.origin; d < end; d++) out.push(d);
  else if (unit === 'week') for (let d = s.origin; d < end; d += 7) out.push(d);
  else {
    const per = unit === 'month' ? 1 : unit === 'quarter' ? 3 : unit === 'half' ? 6 : 12;
    let { y, m } = ymd(s.origin);
    for (;;) {
      if (++m > 12) {
        m = 1;
        y++;
      }
      const d = day(y, m, 1);
      if (d >= end) break;
      if ((m - 1) % per === 0) out.push(d);
    }
  }
  return out;
}

/** Shaded non-working days, vertical lines and the "today" line, as SVG. */
export function TimeGrid({ scale, cal, height, options }: { scale: Scale; cal: Cal; height: number; options?: GridOptions }) {
  const { noShade, vertical = 'auto', today: showToday = true } = options ?? {};
  const content = useMemo(() => {
    const s = scale;
    const out: React.ReactNode[] = [];
    if (s.px >= 4 && !s.compressed && !noShade) {
      let runStart = -1;
      for (let d = s.origin; d <= s.origin + s.days; d++) {
        const off = d < s.origin + s.days && !cal.isWorking(d);
        if (off && runStart < 0) runStart = d;
        if (!off && runStart >= 0) {
          const names: string[] = [];
          for (let k = runStart; k < d; k++) {
            const n = cal.holidayName(k);
            if (n) names.push(n);
          }
          out.push(
            <rect key={`o${runStart}`} x={s.x(runStart)} y={0} width={(d - runStart) * s.px} height={height} className={names.length ? 'nonwork holiday' : 'nonwork'}>
              {names.length ? <title>{names.join(', ')}</title> : null}
            </rect>,
          );
          runStart = -1;
        }
      }
    }
    if (vertical !== 'none') {
      const unit: ScaleUnit = vertical !== 'auto' ? vertical : s.px >= 6 ? 'week' : s.px >= 2 ? 'month' : 'quarter';
      // lines closer than 4 px would only be a grey area
      const starts = unitStarts(s, unit);
      if (starts.length < 2 || s.width / starts.length >= 4) for (const d of starts) out.push(<line key={`v${d}`} x1={s.x(d)} x2={s.x(d)} y1={0} y2={height} className="gridline" />);
    }
    const t = today();
    if (showToday && t >= s.origin && t < s.origin + s.days) {
      const x = (s.x(t) + s.x(t + 1)) / 2;
      out.push(<line key="today" x1={x} x2={x} y1={0} y2={height} className="today-line" />);
    }
    return out;
  }, [scale, cal, height, noShade, vertical, showToday]);
  return <g>{content}</g>;
}

export function taskColor(t: Task, project: Project, colorBy: ColorBy): string {
  if (t.bar?.color) return t.bar.color;
  const plain = project.format?.styles?.normal?.color ?? '#4f7fd9';
  if (colorBy === 'gewerk' && t.gewerk) return project.gewerke.find((g) => g.name === t.gewerk)?.color ?? plain;
  if (colorBy === 'lph' && t.lph !== undefined) return LPH_COLORS[t.lph] ?? plain;
  return plain;
}

/** Dark or light text for a background colour. */
export function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.62 ? '#1f2937' : '#ffffff';
}
