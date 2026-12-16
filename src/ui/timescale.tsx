import { useMemo } from 'react';
import type { Cal } from '../core/calendar';
import { day, isoWeek, MONTHS, MONTHS_SHORT, today, ymd } from '../core/dates';
import type { Project, Task } from '../core/types';
import { LPH_COLORS } from '../core/types';
import type { ColorBy } from '../store';

export const HEAD_H = 48;

export interface Scale {
  origin: number;
  days: number;
  px: number;
  width: number;
  x: (d: number) => number;
}

/** The visible time range: the plan with some room before and after, aligned to Mondays. */
/** Where the plan begins on screen: the first task, not the project start, which in imported files can lie years earlier. */
export function firstDay(project: Project): number {
  return project.tasks.length ? project.tasks.reduce((m, t) => Math.min(m, t.start), Infinity) : project.start;
}

export function makeScale(project: Project, px: number, extra: Task[] = []): Scale {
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
  return { origin, days, px, width: days * px, x: (d) => (d - origin) * px };
}

interface Cell {
  x: number;
  w: number;
  label: string;
  title?: string;
  off?: boolean;
}

function monthCells(s: Scale, label: (y: number, m: number, w: number) => string): Cell[] {
  const cells: Cell[] = [];
  let { y, m } = ymd(s.origin);
  const end = s.origin + s.days;
  for (;;) {
    const from = Math.max(day(y, m, 1), s.origin);
    if (from >= end) break;
    const to = Math.min(m === 12 ? day(y + 1, 1, 1) : day(y, m + 1, 1), end);
    const w = (to - from) * s.px;
    cells.push({ x: s.x(from), w, label: label(y, m, w) });
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return cells;
}

function groupCells(s: Scale, monthsPer: number, label: (y: number, idx: number) => string): Cell[] {
  const cells: Cell[] = [];
  let { y, m } = ymd(s.origin);
  m = Math.floor((m - 1) / monthsPer) * monthsPer + 1;
  const end = s.origin + s.days;
  for (;;) {
    const from = Math.max(day(y, m, 1), s.origin);
    if (from >= end) break;
    const nm = m + monthsPer;
    const to = Math.min(nm > 12 ? day(y + 1, nm - 12, 1) : day(y, nm, 1), end);
    cells.push({ x: s.x(from), w: (to - from) * s.px, label: label(y, Math.floor((m - 1) / monthsPer) + 1) });
    m = nm;
    if (m > 12) {
      m -= 12;
      y++;
    }
  }
  return cells;
}

function weekCells(s: Scale, label: (monday: number) => string): Cell[] {
  const cells: Cell[] = [];
  for (let d = s.origin; d < s.origin + s.days; d += 7) cells.push({ x: s.x(d), w: 7 * s.px, label: label(d) });
  return cells;
}

const WD1 = ['S', 'M', 'D', 'M', 'D', 'F', 'S'];

export function TimeHeader({ scale, cal }: { scale: Scale; cal: Cal }) {
  const [top, bottom] = useMemo<[Cell[], Cell[]]>(() => {
    const s = scale;
    if (s.px >= 18) {
      const days: Cell[] = [];
      for (let d = s.origin; d < s.origin + s.days; d++) {
        const { d: dd, wd } = ymd(d);
        days.push({ x: s.x(d), w: s.px, label: s.px >= 30 ? `${WD1[wd]} ${dd}` : String(dd), off: !cal.isWorking(d), title: cal.holidayName(d) });
      }
      return [
        weekCells(s, (m) => {
          const a = ymd(m);
          return `KW ${isoWeek(m)} · ${a.d}. ${MONTHS_SHORT[a.m - 1]} ${a.y}`;
        }),
        days,
      ];
    }
    if (s.px >= 6) {
      return [
        monthCells(s, (y, m, w) => (w > 90 ? `${MONTHS[m - 1]} ${y}` : w > 40 ? `${MONTHS_SHORT[m - 1]} ${String(y).slice(2)}` : '')),
        weekCells(s, (m) => (s.px >= 8 ? `KW ${isoWeek(m)}` : String(isoWeek(m)))),
      ];
    }
    if (s.px >= 2) {
      return [groupCells(s, 12, (y) => String(y)), monthCells(s, (_y, m, w) => (w > 26 ? MONTHS_SHORT[m - 1] : MONTHS_SHORT[m - 1][0]))];
    }
    return [groupCells(s, 12, (y) => String(y)), groupCells(s, 3, (_y, q) => `Q${q}`)];
  }, [scale, cal]);

  const row = (cells: Cell[], cls: string) => (
    <div className={`th-row ${cls}`}>
      {cells.map((c) => (
        <div key={c.x} className={`th-cell${c.off ? ' off' : ''}`} style={{ left: c.x, width: c.w }} title={c.title}>
          {c.label}
        </div>
      ))}
    </div>
  );
  return (
    <div className="time-head" style={{ width: scale.width, height: HEAD_H }}>
      {row(top, 'top')}
      {row(bottom, 'bottom')}
    </div>
  );
}

/** Shaded non-working days, week or month lines and the "today" line, as SVG. */
export function TimeGrid({ scale, cal, height }: { scale: Scale; cal: Cal; height: number }) {
  const content = useMemo(() => {
    const s = scale;
    const out: React.ReactNode[] = [];
    if (s.px >= 4) {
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
    if (s.px >= 6) {
      for (let d = s.origin; d < s.origin + s.days; d += 7) out.push(<line key={`w${d}`} x1={s.x(d)} x2={s.x(d)} y1={0} y2={height} className="gridline" />);
    } else {
      let { y, m } = ymd(s.origin);
      for (;;) {
        if (++m > 12) {
          m = 1;
          y++;
        }
        const d = day(y, m, 1);
        if (d >= s.origin + s.days) break;
        if (s.px >= 2 || (m - 1) % 3 === 0) out.push(<line key={`m${d}`} x1={s.x(d)} x2={s.x(d)} y1={0} y2={height} className="gridline" />);
      }
    }
    const t = today();
    if (t >= s.origin && t < s.origin + s.days) {
      out.push(<line key="today" x1={s.x(t) + s.px / 2} x2={s.x(t) + s.px / 2} y1={0} y2={height} className="today-line" />);
    }
    return out;
  }, [scale, cal, height]);
  return <g>{content}</g>;
}

export function taskColor(t: Task, project: Project, colorBy: ColorBy): string {
  if (colorBy === 'gewerk' && t.gewerk) return project.gewerke.find((g) => g.name === t.gewerk)?.color ?? '#4f7fd9';
  if (colorBy === 'lph' && t.lph !== undefined) return LPH_COLORS[t.lph] ?? '#4f7fd9';
  return '#4f7fd9';
}

/** Dark or light text for a background colour. */
export function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.62 ? '#1f2937' : '#ffffff';
}
