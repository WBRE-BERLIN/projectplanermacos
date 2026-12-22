import type { Cal } from '../core/calendar';
import { taskCal } from '../core/calendar';
import { PALETTES, type Brand } from './brand';
import { fmt, isoWeek, MONTHS, MONTHS_SHORT, today, ymd, day } from '../core/dates';
import { projectFinish, validSplits, workParts } from '../core/scheduler';
import type { Project, Task } from '../core/types';
import type { Group } from '../ui/LaneView';
import type { Row } from '../ui/rows';
import { PAPERS, PT, type Item, type Measure, type Page, type PrintResult, type PrintSettings } from './model';

export interface PrintColumn {
  key: string;
  title: string;
  /** Width on screen in pixels; the print width follows the text size. */
  width: number;
  align?: 'right' | 'center';
}

export interface PrintInput {
  project: Project;
  cal: Cal;
  settings: PrintSettings;
  measure: Measure;
  /** house style; plain when not set */
  brand?: Brand;
  fileName: string;
  color: (t: Task) => string;
  showCritical: boolean;
  /** Gantt: the rows as on screen, the columns to print and their texts. */
  rows: Row[];
  columns: PrintColumn[];
  cellText: (t: Task, key: string) => string;
  /** The task in the Terminstand being compared, if any. */
  base?: (t: Task) => Task | undefined;
  /** Lanes: the groups with their packed tasks. */
  groups: Group[];
  /** Gantt: draw the progress line at the status date, as on screen. */
  progressLine?: boolean;
  /** Colours in use, for the legend. */
  legend: { label: string; color: string }[];
}

/** A drawing element of the chart in plan coordinates: x in mm from the first day, y in mm from the first row. */
type G =
  | { k: 'rect'; x: number; y: number; w: number; h: number; fill?: string; stroke?: string; lw?: number; r?: number }
  | { k: 'seg'; x1: number; y1: number; x2: number; y2: number; stroke: string; lw: number; dash?: number[] }
  /** drawn whole or not at all, depending on whether its anchor is on the page */
  | { k: 'poly'; pts: number[]; fill?: string; stroke?: string; lw?: number; ax: number; ay: number }
  /** `inBar`: text inside a bar, which moves right when the bar starts on the page before */
  | { k: 'text'; x: number; y: number; text: string; size: number; bold?: boolean; color?: string; maxW?: number; inBar?: boolean };

interface Sheet {
  rowH: number;
  rowCount: number;
  tableW: number;
  /** Table header, relative to the table's top left corner. */
  head: Item[];
  /** Table cells per row, relative to the row's top left corner. */
  table: Item[][];
  /** Rows with a tinted background across table and chart. */
  bands: Map<number, string>;
  chart: G[];
  symbols: Symbol[];
}

type Symbol = 'bar' | 'milestone' | 'summary' | 'critical' | 'base' | 'deadline' | 'nonwork' | 'split' | 'vertrag' | 'strafe' | 'progress' | 'status';

// set from the look at the start of each layout
let INK = '#1f2937';
let MUTED = '#6b7280';
const VERTRAG = '#2c6fbb';
let PROGRESS = '#d64545';
let LINE = '#c5cbd6';
let SOFT = '#e7eaef';
let DARK = '#374151';
let CRIT = '#d64545';
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/** Dark or light text for a background colour. */
function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.62 ? INK : '#ffffff';
}

/** The text, shortened with an ellipsis until it fits the width. */
function fit(measure: Measure, text: string, pt: number, w: number, bold = false): string {
  if (w <= 0) return '';
  if (measure(text, pt, bold) <= w) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (measure(`${text.slice(0, mid).trimEnd()}…`, pt, bold) <= w) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? `${text.slice(0, lo).trimEnd()}…` : '';
}

interface Cell {
  /** first day and the day after the last */
  a: number;
  b: number;
  labels: string[];
  off?: boolean;
}

function dayCells(from: number, to: number, cal: Cal): Cell[] {
  const out: Cell[] = [];
  for (let d = from; d <= to; d++) {
    const { d: dd, wd } = ymd(d);
    out.push({ a: d, b: d + 1, labels: [`${WD[wd]} ${dd}`, String(dd)], off: !cal.isWorking(d) });
  }
  return out;
}

function weekCells(from: number, to: number): Cell[] {
  const out: Cell[] = [];
  let d = from - ((ymd(from).wd + 6) % 7);
  for (; d <= to; d += 7) {
    const a = ymd(d);
    out.push({ a: d, b: d + 7, labels: [`KW ${isoWeek(d)} · ${a.d}. ${MONTHS_SHORT[a.m - 1]} ${a.y}`, `KW ${isoWeek(d)}`, String(isoWeek(d))] });
  }
  return out;
}

function monthCells(from: number, to: number, per: number, label: (y: number, m: number) => string[]): Cell[] {
  const out: Cell[] = [];
  let { y, m } = ymd(from);
  m = Math.floor((m - 1) / per) * per + 1;
  for (;;) {
    const a = day(y, m, 1);
    if (a > to) break;
    let nm = m + per;
    let ny = y;
    if (nm > 12) {
      nm -= 12;
      ny++;
    }
    out.push({ a, b: day(ny, nm, 1), labels: label(y, m) });
    m = nm;
    y = ny;
  }
  return out;
}

/** The two rows of the time scale and the days that get a vertical line, for a scale in mm per day. */
function timeScale(from: number, to: number, dayMm: number, fontPt: number, cal: Cal): { top: Cell[]; bottom: Cell[]; lines: number[]; shade: boolean } {
  const u = dayMm / (fontPt / 7);
  const years = () => monthCells(from, to, 12, (y) => [String(y), `'${String(y).slice(2)}`]);
  const months = (long: boolean) =>
    monthCells(from, to, 1, (y, m) => (long ? [`${MONTHS[m - 1]} ${y}`, `${MONTHS_SHORT[m - 1]} ${String(y).slice(2)}`, MONTHS_SHORT[m - 1], String(m)] : [MONTHS_SHORT[m - 1], MONTHS_SHORT[m - 1][0]]));
  if (u >= 3) {
    const weeks = weekCells(from, to);
    return { top: weeks, bottom: dayCells(from, to, cal), lines: weeks.map((c) => c.a), shade: true };
  }
  if (u >= 0.8) {
    const weeks = weekCells(from, to);
    return { top: months(true), bottom: weeks, lines: weeks.map((c) => c.a), shade: true };
  }
  if (u >= 0.2) {
    const m = months(false);
    return { top: years(), bottom: m, lines: m.map((c) => c.a), shade: dayMm >= 0.5 };
  }
  const q = monthCells(from, to, 3, (_y, m) => [`Q${(m - 1) / 3 + 1}`, String((m - 1) / 3 + 1)]);
  return { top: years(), bottom: q, lines: q.map((c) => c.a), shade: false };
}

/** Right-angled connector between two bars with an arrow head, as on screen. */
function linkGeometry(
  a: { x1: number; x2: number; y: number },
  b: { x1: number; x2: number; y: number; ms: boolean },
  type: string,
  rh: number,
): { pts: number[]; head: number[] } {
  const u = rh * 0.3;
  const s = rh * 0.13;
  const half = rh * 0.26;
  const mid = a.y + (b.y > a.y ? rh / 2 : -rh / 2);
  const arrow = (x: number, y: number, dir: 'r' | 'l' | 'd' | 'u') =>
    dir === 'r' ? [x, y, x - s * 1.7, y - s, x - s * 1.7, y + s] : dir === 'l' ? [x, y, x + s * 1.7, y - s, x + s * 1.7, y + s] : dir === 'd' ? [x, y, x - s, y - s * 1.7, x + s, y - s * 1.7] : [x, y, x - s, y + s * 1.7, x + s, y + s * 1.7];
  if (type === 'FS') {
    const x = b.ms ? (b.x1 + b.x2) / 2 : b.x1 + u;
    if (x >= a.x2 - 0.05 && b.y !== a.y) {
      const down = b.y > a.y;
      const yEnd = b.y + (down ? -half : half);
      return { pts: [a.x2, a.y, x, a.y, x, yEnd], head: arrow(x, yEnd, down ? 'd' : 'u') };
    }
    return { pts: [a.x2, a.y, a.x2 + u, a.y, a.x2 + u, mid, b.x1 - u * 1.3, mid, b.x1 - u * 1.3, b.y, b.x1, b.y], head: arrow(b.x1, b.y, 'r') };
  }
  if (type === 'SS') {
    const x = Math.min(a.x1, b.x1) - u * 1.3;
    return { pts: [a.x1, a.y, x, a.y, x, b.y, b.x1, b.y], head: arrow(b.x1, b.y, 'r') };
  }
  if (type === 'FF') {
    const x = Math.max(a.x2, b.x2) + u * 1.3;
    return { pts: [a.x2, a.y, x, a.y, x, b.y, b.x2, b.y], head: arrow(b.x2, b.y, 'l') };
  }
  return { pts: [a.x1, a.y, a.x1 - u, a.y, a.x1 - u, mid, b.x2 + u * 1.3, mid, b.x2 + u * 1.3, b.y, b.x2, b.y], head: arrow(b.x2, b.y, 'l') };
}

function ganttSheet(input: PrintInput, from: number, dayMm: number, rh: number, tableW: number, colW: number[], nrW: number): Sheet {
  const { project: p, settings: s, measure, rows, columns, cal } = input;
  const X = (d: number) => (d - from) * dayMm;
  const size = s.fontPt;
  const baseY = rh * 0.5 + size * PT * 0.36;
  const pad = Math.max(0.7, size * PT * 0.45);
  const symbols = new Set<Symbol>(['nonwork']);
  const bands = new Map<number, string>();
  const chart: G[] = [];
  const table: Item[][] = [];
  const rowOf = new Map<number, number>();
  rows.forEach((r, i) => r.kind === 'task' && rowOf.set(r.task.id, i));

  // table header
  const head: Item[] = [{ k: 'text', x: nrW / 2, y: rh + size * PT * 0.36, text: 'Nr.', size, bold: true, color: DARK, align: 'center' }];
  let hx = nrW;
  columns.forEach((c, i) => {
    const w = colW[i];
    const text = fit(measure, c.title, size, w - 2 * pad, true);
    head.push({ k: 'text', x: c.align === 'right' ? hx + w - pad : c.align === 'center' ? hx + w / 2 : hx + pad, y: rh + size * PT * 0.36, text, size, bold: true, color: DARK, align: c.align ?? 'left' });
    head.push({ k: 'line', x1: hx, y1: 0, x2: hx, y2: 2 * rh, stroke: LINE, lw: 0.1 });
    hx += w;
  });

  const cells = (texts: (c: PrintColumn) => string, nr: string, opts: { bold?: boolean; color?: string; indent?: number }): Item[] => {
    const out: Item[] = [];
    if (nr) out.push({ k: 'text', x: nrW / 2, y: baseY, text: nr, size: size * 0.9, color: MUTED, align: 'center' });
    let x = nrW;
    columns.forEach((c, i) => {
      const w = colW[i];
      const indent = c.key === 'name' ? (opts.indent ?? 0) : 0;
      const text = fit(measure, texts(c), size, w - 2 * pad - indent, opts.bold);
      if (text) out.push({ k: 'text', x: c.align === 'right' ? x + w - pad : c.align === 'center' ? x + w / 2 : x + pad + indent, y: baseY, text, size, bold: opts.bold, color: opts.color ?? INK, align: c.align ?? 'left' });
      x += w;
    });
    return out;
  };

  const barH = rh * (input.base ? 0.4 : 0.5);
  const barTop = rh * (input.base ? 0.14 : 0.25);
  const barH0 = barH;
  const barTop0 = barTop;
  const box = (t: Task, row: number) => {
    const y = row * rh + (t.summary ? rh * 0.42 : barTop + barH / 2);
    if (!t.summary && t.duration === 0) {
      const cx = X(t.msEnd ? t.start + 1 : t.start);
      return { x1: cx - rh * 0.26, x2: cx + rh * 0.26, y: row * rh + rh / 2, ms: true };
    }
    return { x1: X(t.start), x2: X(t.finish + 1), y, ms: false };
  };
  const summaryBar = (x1: number, x2: number, top: number, key: string, crit: boolean) => {
    const h = rh * 0.2;
    const c = crit ? CRIT : DARK;
    const tip = rh * 0.22;
    chart.push({ k: 'rect', x: x1, y: top, w: Math.max(0.3, x2 - x1), h, fill: c });
    chart.push({ k: 'poly', pts: [x1, top + h, x1 + tip, top + h, x1, top + h + tip], fill: c, ax: x1, ay: top });
    chart.push({ k: 'poly', pts: [x2, top + h, x2 - tip, top + h, x2, top + h + tip], fill: c, ax: x2 - 0.01, ay: top });
    void key;
  };

  // "§": a date fixed by contract, red when a penalty hangs on it
  const paraW = measure('§', size, true) + pad;
  const paragraph = (t: Task, x: number, top: number) => {
    symbols.add(t.vertrag === 'strafe' ? 'strafe' : 'vertrag');
    chart.push({ k: 'text', x, y: top + baseY, text: '§', size, bold: true, color: t.vertrag === 'strafe' ? CRIT : VERTRAG });
  };

  rows.forEach((r, row) => {
    const top = row * rh;
    if (r.kind === 'group') {
      bands.set(row, '#eef1f5');
      table.push([{ k: 'text', x: nrW + pad, y: baseY, text: fit(measure, `${r.label} (${r.count})`, size, tableW - nrW - 2 * pad, true), size, bold: true, color: DARK }]);
      return;
    }
    if (r.kind === 'project') {
      const first = p.tasks.length ? p.tasks.reduce((m, t) => Math.min(m, t.start), Infinity) : p.start;
      table.push(cells((c) => (c.key === 'name' ? p.name : c.key === 'start' ? fmt(first) : c.key === 'finish' ? fmt(projectFinish(p)) : ''), '0', { bold: true }));
      summaryBar(X(first), X(projectFinish(p) + 1), top + rh * 0.32, 'project', false);
      symbols.add('summary');
      return;
    }
    const t = r.task;
    const crit = input.showCritical && !!t.critical;
    // the chart format of the plan: colours, shapes and the texts beside the bars
    const F = p.format ?? {};
    const CRIT = F.styles?.critical?.color ?? PROGRESS;
    const texts = t.bar?.texts ?? F.texts;
    const sideText = (x1: number, x2: number, after: number) => {
      const right = texts ? (texts.right ? input.cellText(t, texts.right) : '') : !t.summary && t.duration !== 0 ? t.resources : '';
      const left = texts?.left ? input.cellText(t, texts.left) : '';
      if (right) chart.push({ k: 'text', x: x2 + after, y: top + baseY, text: right, size: size * 0.9, color: MUTED });
      if (left) chart.push({ k: 'text', x: x1 - pad - measure(left, size * 0.9), y: top + baseY, text: left, size: size * 0.9, color: MUTED });
    };
    table.push(cells((c) => input.cellText(t, c.key), String(r.index + 1), { bold: t.summary, color: t.inactive ? '#9ca3af' : INK, indent: (r.depth - 1) * size * PT * 0.9 }));

    const b = input.base?.(t);
    if (b) {
      symbols.add('base');
      if (!b.summary && b.duration === 0) {
        const cx = X(b.msEnd ? b.start + 1 : b.start);
        const q = rh * 0.14;
        chart.push({ k: 'poly', pts: [cx, top + rh * 0.62, cx + q, top + rh * 0.62 + q, cx, top + rh * 0.62 + 2 * q, cx - q, top + rh * 0.62 + q], fill: '#9ca3af', ax: cx, ay: top + rh / 2 });
      } else {
        chart.push({ k: 'rect', x: X(b.start), y: top + rh * 0.64, w: Math.max(0.3, X(b.finish + 1) - X(b.start)), h: rh * 0.18, fill: '#b6bcc7', r: rh * 0.05 });
      }
    }

    if (t.summary) {
      symbols.add('summary');
      summaryBar(X(t.start), X(t.finish + 1), top + rh * 0.32, String(t.id), crit);
      if (t.vertrag) paragraph(t, X(t.finish + 1) + pad * 0.6, top);
      if (texts) sideText(X(t.start), X(t.finish + 1), pad * 1.4 + (t.vertrag ? paraW : 0));
    } else if (t.duration === 0) {
      symbols.add('milestone');
      const cx = X(t.msEnd ? t.start + 1 : t.start);
      const cy = top + rh / 2;
      const q = rh * 0.3;
      chart.push({ k: 'poly', pts: [cx, cy - q, cx + q, cy, cx, cy + q, cx - q, cy], fill: t.inactive ? '#c5cbd6' : t.bar?.color ?? (crit ? CRIT : F.styles?.milestone?.color ?? INK), ax: cx, ay: cy });
      if (texts) {
        sideText(cx - q, cx + q, pad + (t.vertrag ? paraW : 0));
        if (t.vertrag) paragraph(t, cx + q + pad * 0.6, top);
      } else {
        chart.push({ k: 'text', x: cx + q + pad, y: top + baseY, text: fmt(t.start).slice(3, 9), size: size * 0.9, color: MUTED });
        if (t.vertrag) paragraph(t, cx + q + pad * 2 + measure(fmt(t.start).slice(3, 9), size * 0.9), top);
      }
    } else {
      symbols.add('bar');
      const color = t.inactive ? '#d5d9e0' : t.bar?.color ?? (crit ? CRIT : input.color(t));
      if (crit) symbols.add('critical');
      const shape = t.bar?.shape ?? (crit ? F.styles?.critical?.shape : undefined) ?? (t.manual ? F.styles?.manual?.shape : undefined) ?? F.styles?.normal?.shape ?? 'bar';
      // on paper a hatched bar is drawn as a frame
      const open = shape === 'frame' || shape === 'hatch';
      const barH = shape === 'thin' ? barH0 / 2 : barH0;
      const barTop = shape === 'thin' ? barTop0 + barH0 / 4 : barTop0;
      const x1 = X(t.start);
      const x2 = X(t.finish + 1);
      const parts = validSplits(t).length ? workParts(t, taskCal(input.project, t)) : null;
      if (parts) {
        symbols.add('split');
        chart.push({ k: 'seg', x1, y1: top + barTop + barH / 2, x2, y2: top + barTop + barH / 2, stroke: color, lw: 0.25, dash: [0.5, 0.6] });
        for (const part of parts) chart.push({ k: 'rect', x: X(part.start), y: top + barTop, w: Math.max(0.3, X(part.finish + 1) - X(part.start)), h: barH, fill: color, r: rh * 0.08 });
      } else {
        chart.push({ k: 'rect', x: x1, y: top + barTop, w: Math.max(0.3, x2 - x1), h: barH, fill: open ? '#ffffff' : color, r: rh * 0.08, ...(open ? { stroke: color, lw: 0.35 } : t.manual ? { stroke: '#2aa3a3', lw: 0.2 } : {}) });
        if (t.percent > 0 && F.show?.progress !== false) chart.push({ k: 'rect', x: x1, y: top + barTop + barH * 0.36, w: (x2 - x1) * (t.percent / 100), h: barH * 0.28, fill: INK });
        // segment boundaries inside the bar, by working days
        if (t.segments && t.segments.length > 1) {
          let pt = cal.atOrAfter(t.start);
          for (const sg of t.segments.slice(0, -1)) {
            pt += sg.duration;
            const sx = X(cal.dayOf(pt));
            if (sx > x1 + 0.2 && sx < x2 - 0.2) chart.push({ k: 'seg', x1: sx, y1: top + barTop, x2: sx, y2: top + barTop + barH, stroke: '#ffffff', lw: 0.2 });
          }
        }
      }
      if (t.vertrag) paragraph(t, x2 + pad * 0.6, top);
      sideText(x1, x2, pad * 1.4 + (t.vertrag ? paraW : 0));
      if (t.deadline !== undefined && F.show?.deadlines !== false) {
        symbols.add('deadline');
        const dx = X(t.deadline + 1);
        const q = rh * 0.16;
        chart.push({ k: 'poly', pts: [dx - q, top + rh * 0.12, dx + q, top + rh * 0.12, dx, top + rh * 0.12 + q * 1.5], fill: t.finish > t.deadline ? CRIT : '#2f9e6a', ax: dx, ay: top + rh * 0.2 });
      }
    }

    if (s.showLinks) {
      for (const l of t.preds) {
        const pr = rowOf.get(l.pred);
        const pt = p.tasks.find((x) => x.id === l.pred);
        if (pr === undefined || !pt) continue;
        const { pts, head: arrow } = linkGeometry(box(pt, pr), box(t, row), l.type, rh);
        const stroke = input.showCritical && t.critical && pt.critical ? CRIT : '#7b8494';
        for (let i = 0; i + 3 < pts.length; i += 2) chart.push({ k: 'seg', x1: pts[i], y1: pts[i + 1], x2: pts[i + 2], y2: pts[i + 3], stroke, lw: 0.15 });
        chart.push({ k: 'poly', pts: arrow, fill: stroke, ax: arrow[0], ay: arrow[1] });
      }
    }
  });
  // status date and progress line, as on screen: the line bends to where each running task really stands
  const status = p.statusDate ?? today();
  const sx = X(status + 1);
  if (p.statusDate !== undefined) {
    symbols.add('status');
    chart.push({ k: 'seg', x1: sx, y1: 0, x2: sx, y2: rows.length * rh, stroke: PROGRESS, lw: 0.2, dash: [0.6, 0.5] });
  }
  if (input.progressLine) {
    symbols.add('progress');
    const pts: [number, number][] = [[sx, 0]];
    rows.forEach((r, row) => {
      if (r.kind !== 'task') return;
      const t = r.task;
      const top = row * rh;
      if (t.summary || t.inactive || t.duration <= 0 || t.percent >= 100 || !(t.percent > 0 || t.start <= status)) return;
      const x = X(t.start) + (X(t.finish + 1) - X(t.start)) * (t.percent / 100);
      if (x !== sx) pts.push([sx, top + rh * 0.08], [x, top + rh / 2], [sx, top + rh * 0.92]);
    });
    pts.push([sx, rows.length * rh]);
    for (let i = 0; i + 1 < pts.length; i++) {
      chart.push({ k: 'seg', x1: pts[i][0], y1: pts[i][1], x2: pts[i + 1][0], y2: pts[i + 1][1], stroke: PROGRESS, lw: 0.3 });
    }
  }
  if (input.showCritical) symbols.add('critical');
  return { rowH: rh, rowCount: rows.length, tableW, head, table, bands, chart, symbols: [...symbols] };
}

function laneSheet(input: PrintInput, from: number, dayMm: number, rh: number, tableW: number): Sheet {
  const { settings: s, measure, groups } = input;
  const X = (d: number) => (d - from) * dayMm;
  const size = s.fontPt;
  const pad = Math.max(0.7, size * PT * 0.45);
  const baseY = rh * 0.5 + size * PT * 0.36;
  const chart: G[] = [];
  const table: Item[][] = [];
  const bands = new Map<number, string>();
  const symbols = new Set<Symbol>(['bar', 'nonwork']);
  const head: Item[] = [{ k: 'text', x: pad, y: rh + size * PT * 0.36, text: 'Bahn', size, bold: true, color: DARK }];
  let row = 0;
  for (const g of groups) {
    g.lanes.forEach((lane, li) => {
      const top = row * rh;
      const items: Item[] = [];
      if (li === 0) {
        // a line above each group, and its name with a colour patch
        if (row > 0) {
          items.push({ k: 'line', x1: 0, y1: 0, x2: tableW, y2: 0, stroke: '#9aa3b2', lw: 0.2 });
          chart.push({ k: 'seg', x1: -1e6, y1: top, x2: 1e6, y2: top, stroke: '#9aa3b2', lw: 0.2 });
        }
        const sw = size * PT * 0.9;
        items.push({ k: 'rect', x: pad, y: rh / 2 - sw / 2, w: sw, h: sw, fill: g.color ?? '#c5cbd6', r: sw * 0.2 });
        items.push({ k: 'text', x: pad * 2 + sw, y: baseY, text: fit(measure, g.label, size, tableW - 3 * pad - sw, true), size, bold: true, color: INK });
      }
      table.push(items);
      for (const t of lane) {
        const crit = input.showCritical && !!t.critical;
        const color = t.inactive ? '#d5d9e0' : input.color(t);
        if (t.duration === 0) {
          symbols.add('milestone');
          const cx = X(t.msEnd ? t.start + 1 : t.start);
          const cy = top + rh / 2;
          const q = rh * 0.3;
          chart.push({ k: 'poly', pts: [cx, cy - q, cx + q, cy, cx, cy + q, cx - q, cy], fill: crit ? CRIT : INK, ax: cx, ay: cy });
          chart.push({ k: 'text', x: cx + q + pad, y: top + baseY, text: t.name, size: size * 0.9, color: INK, maxW: Math.max(8, 26 * (size / 7)) });
        } else {
          const x1 = X(t.start);
          const w = Math.max(0.3, X(t.finish + 1) - x1);
          chart.push({ k: 'rect', x: x1, y: top + rh * 0.12, w, h: rh * 0.76, fill: color, r: rh * 0.1, ...(crit ? { stroke: CRIT, lw: 0.35 } : {}) });
          if (t.percent > 0) chart.push({ k: 'rect', x: x1, y: top + rh * 0.76, w: w * (t.percent / 100), h: rh * 0.1, fill: INK });
          chart.push({ k: 'text', x: x1 + pad, y: top + baseY, text: t.name, size: size * 0.92, color: textOn(color), maxW: w - 2 * pad, inBar: true });
        }
      }
      row++;
    });
  }
  if (input.showCritical) symbols.add('critical');
  return { rowH: rh, rowCount: row, tableW, head, table, bands, chart, symbols: [...symbols] };
}

const SYMBOL_NAMES: Record<Symbol, string> = {
  bar: 'Vorgang',
  milestone: 'Meilenstein',
  summary: 'Sammelvorgang',
  critical: 'Kritischer Weg',
  base: 'Terminstand (Vergleich)',
  deadline: 'Stichtag',
  nonwork: 'Arbeitsfrei',
  split: 'Unterbrechung',
  vertrag: 'Vertragstermin',
  strafe: 'Vertragstermin mit Vertragsstrafe',
  progress: 'Fortschrittslinie',
  status: 'Statusdatum',
};

/** Legend entry: a small drawing in a box of w × h at (x, y), then its name. */
function legendMark(sym: Symbol | string, x: number, y: number, w: number, h: number): Item[] {
  const cy = y + h / 2;
  switch (sym) {
    case 'milestone':
      return [{ k: 'poly', pts: [x + w / 2, cy - h * 0.45, x + w / 2 + h * 0.45, cy, x + w / 2, cy + h * 0.45, x + w / 2 - h * 0.45, cy], fill: INK }];
    case 'summary':
      return [
        { k: 'rect', x, y: cy - h * 0.25, w, h: h * 0.3, fill: DARK },
        { k: 'poly', pts: [x, cy + h * 0.05, x + h * 0.3, cy + h * 0.05, x, cy + h * 0.35], fill: DARK },
        { k: 'poly', pts: [x + w, cy + h * 0.05, x + w - h * 0.3, cy + h * 0.05, x + w, cy + h * 0.35], fill: DARK },
      ];
    case 'critical':
      return [{ k: 'rect', x, y: cy - h * 0.3, w, h: h * 0.6, fill: CRIT, r: h * 0.1 }];
    case 'base':
      return [{ k: 'rect', x, y: cy - h * 0.15, w, h: h * 0.3, fill: '#b6bcc7' }];
    case 'deadline':
      return [{ k: 'poly', pts: [x + w / 2 - h * 0.35, cy - h * 0.3, x + w / 2 + h * 0.35, cy - h * 0.3, x + w / 2, cy + h * 0.3], fill: '#2f9e6a' }];
    case 'nonwork':
      return [{ k: 'rect', x, y: cy - h * 0.4, w, h: h * 0.8, fill: '#eceef2', stroke: LINE, lw: 0.1 }];
    case 'split':
      return [
        { k: 'rect', x, y: cy - h * 0.3, w: w * 0.32, h: h * 0.6, fill: '#4f7fd9' },
        { k: 'line', x1: x + w * 0.32, y1: cy, x2: x + w * 0.68, y2: cy, stroke: '#4f7fd9', lw: 0.25, dash: [0.5, 0.6] },
        { k: 'rect', x: x + w * 0.68, y: cy - h * 0.3, w: w * 0.32, h: h * 0.6, fill: '#4f7fd9' },
      ];
    case 'vertrag':
    case 'strafe':
      return [{ k: 'text', x: x + w / 2, y: cy + h * 0.28, text: '§', size: (h / PT) * 0.75, bold: true, color: sym === 'strafe' ? CRIT : VERTRAG, align: 'center' }];
    case 'progress':
      return [{ k: 'poly', pts: [x + w * 0.7, cy - h * 0.42, x + w * 0.7, cy - h * 0.3, x + w * 0.2, cy, x + w * 0.7, cy + h * 0.3, x + w * 0.7, cy + h * 0.42], stroke: PROGRESS, lw: 0.3 }];
    case 'status':
      return [{ k: 'line', x1: x + w / 2, y1: cy - h * 0.42, x2: x + w / 2, y2: cy + h * 0.42, stroke: PROGRESS, lw: 0.2, dash: [0.6, 0.5] }];
    case 'bar':
      return [{ k: 'rect', x, y: cy - h * 0.3, w, h: h * 0.6, fill: '#4f7fd9', r: h * 0.1 }];
    default:
      // a colour
      return [{ k: 'rect', x, y: cy - h * 0.3, w, h: h * 0.6, fill: sym, r: h * 0.1 }];
  }
}

/** Works out all pages of a printout. */
export function layoutPrint(input: PrintInput): PrintResult {
  const { settings: s, measure, cal, project: p } = input;
  const pal = PALETTES[input.brand?.look ?? 'neutral'];
  INK = pal.ink;
  MUTED = pal.muted;
  DARK = pal.dark;
  LINE = pal.line;
  SOFT = pal.soft;
  PROGRESS = CRIT = pal.accent;
  const size = s.fontPt;
  const f = size / 9.75;
  const lanes = s.view === 'lanes';
  const rh = size * PT * (lanes ? 2.5 : 1.95);
  const m = s.margin;

  // table widths
  const nrW = lanes ? 0 : Math.max(6, measure('0000', size) + 2);
  const colW = lanes ? [] : input.columns.map((c) => c.width * 0.2646 * f);
  const tableW = lanes ? Math.min(70, Math.max(28, ...input.groups.map((g) => measure(g.label, size, true) + size * PT * 3))) : nrW + colW.reduce((a, b) => a + b, 0);

  // time range: what is printed, with a little room, starting on a Monday
  const tasks = lanes ? input.groups.flatMap((g) => g.lanes.flat()) : input.rows.flatMap((r) => (r.kind === 'task' ? [r.task] : []));
  let from = s.from ?? (tasks.length ? Math.min(...tasks.map((t) => t.start)) - 3 : p.start);
  let to = s.to ?? (tasks.length ? Math.max(...tasks.map((t) => Math.max(t.finish, t.deadline ?? 0))) + 10 : p.start + 30);
  if (s.from === undefined) from -= (ymd(from).wd + 6) % 7;
  if (to <= from) to = from + 7;
  const days = to - from + 1;

  // page
  let W: number;
  let H: number;
  if (s.paper === 'roll') {
    H = s.roll;
    W = Math.min(5000, Math.max(200, 2 * m + tableW + days * s.dayMm));
  } else {
    const [a, b] = PAPERS[s.paper];
    [W, H] = s.landscape ? [b, a] : [a, b];
  }
  const headerH = s.title ? size * PT * 1.7 + 3 : 0;
  const footerH = s.showDate || s.showPageNo ? size * PT + 2.5 : 0;
  const stripH = s.showLegend || s.showPlankopf ? Math.max(20, size * PT * 9) + 2 : 0;
  const bodyW = W - 2 * m;
  const bodyH = H - 2 * m - headerH - footerH - stripH;
  const th = 2 * rh;
  const perPage = Math.floor((bodyH - th) / rh);
  if (perPage < 1 || bodyW < 40) return { pages: [], dayMm: 0, error: 'Auf dieser Seite ist kein Platz für den Plan. Bitte ein größeres Format, kleinere Ränder oder kleinere Schrift wählen.' };
  const chartW = (i: number) => bodyW - (i === 0 || s.repeatTable ? tableW : 0);
  if (chartW(0) < 25) return { pages: [], dayMm: 0, error: 'Die Tabelle ist breiter als die Seite. Bitte weniger Spalten drucken, ein größeres Format oder kleinere Schrift wählen.' };

  // horizontal pages
  let dayMm: number;
  let across: number;
  if (s.fit === 'pages' && s.paper !== 'roll') {
    across = Math.max(1, Math.round(s.pagesWide));
    let total = 0;
    for (let i = 0; i < across; i++) total += chartW(i);
    dayMm = total / days;
  } else {
    dayMm = Math.max(0.02, s.dayMm);
    across = 1;
    let total = chartW(0);
    while (total < days * dayMm - 0.01 && across < 400) total += chartW(across++);
    if (across >= 400) return { pages: [], dayMm, error: 'Bei diesem Maßstab ergäben sich mehr als 400 Seiten nebeneinander. Bitte einen kleineren Maßstab wählen.' };
  }
  const xStart: number[] = [];
  for (let i = 0, x = 0; i < across; i++) {
    xStart.push(x);
    x += chartW(i);
  }
  const X = (d: number) => (d - from) * dayMm;
  const totalX = days * dayMm;

  const sheet = lanes ? laneSheet(input, from, dayMm, rh, tableW) : ganttSheet(input, from, dayMm, rh, tableW, colW, nrW);
  const down = Math.max(1, Math.ceil(sheet.rowCount / perPage));
  const scale = timeScale(from, to, dayMm, size, cal);
  const count = down * across;
  const printed = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const now = today();
  const pages: Page[] = [];

  for (let v = 0; v < down; v++) {
    for (let h = 0; h < across; h++) {
      const items: Item[] = [];
      const withTable = h === 0 || s.repeatTable;
      const bx = m;
      const by = m + headerH;
      const cx = bx + (withTable ? tableW : 0);
      const xa = xStart[h];
      const cw = Math.max(0, Math.min(chartW(h), totalX - xa));
      const xb = xa + cw;
      const ra = v * perPage;
      const rb = Math.min(sheet.rowCount, ra + perPage);
      const rowsH = Math.max(1, rb - ra) * rh;
      const ya = ra * rh;
      const yb = ya + rowsH;
      const px = (x: number) => cx + (x - xa);
      const py = (y: number) => by + th + (y - ya);
      const right = cx + cw;
      const bottom = by + th + rowsH;

      // ---- chart background: free days, time lines
      if (scale.shade && cw > 0) {
        let run = -1;
        const d0 = from + Math.floor(xa / dayMm);
        const d1 = Math.min(to, from + Math.ceil(xb / dayMm));
        for (let d = d0; d <= d1 + 1; d++) {
          const off = d <= d1 && !cal.isWorking(d);
          if (off && run < 0) run = d;
          if (!off && run >= 0) {
            const x1 = Math.max(xa, X(run));
            const x2 = Math.min(xb, X(d));
            if (x2 > x1) items.push({ k: 'rect', x: px(x1), y: by + th, w: x2 - x1, h: rowsH, fill: '#eff1f4' });
            run = -1;
          }
        }
      }
      // tinted rows (group headers)
      for (let r = ra; r < rb; r++) {
        const fill = sheet.bands.get(r);
        if (fill) items.push({ k: 'rect', x: bx, y: py(r * rh), w: right - bx, h: rh, fill });
      }
      for (const d of scale.lines) {
        const x = X(d);
        if (x > xa + 0.01 && x < xb - 0.01) items.push({ k: 'line', x1: px(x), y1: by + th, x2: px(x), y2: bottom, stroke: SOFT, lw: 0.1 });
      }
      if (!lanes) for (let r = ra + 1; r < rb; r++) items.push({ k: 'line', x1: bx, y1: py(r * rh), x2: right, y2: py(r * rh), stroke: SOFT, lw: 0.08 });

      // ---- chart content, cut to this page
      for (const g of sheet.chart) {
        if (g.k === 'rect') {
          const x1 = Math.max(g.x, xa);
          const x2 = Math.min(g.x + g.w, xb);
          const y1 = Math.max(g.y, ya);
          const y2 = Math.min(g.y + g.h, yb);
          if (x2 - x1 <= 0.001 || y2 - y1 <= 0.001) continue;
          const whole = x1 === g.x && x2 === g.x + g.w && y1 === g.y && y2 === g.y + g.h;
          items.push({ k: 'rect', x: px(x1), y: py(y1), w: x2 - x1, h: y2 - y1, fill: g.fill, stroke: whole ? g.stroke : undefined, lw: g.lw, r: whole ? g.r : undefined });
        } else if (g.k === 'seg' && g.x1 !== g.x2 && g.y1 !== g.y2) {
          // a slanted line: cut it to the page along its own direction
          const dx = g.x2 - g.x1;
          const dy = g.y2 - g.y1;
          let t0 = 0;
          let t1 = 1;
          for (const [pp, q] of [[-dx, g.x1 - xa], [dx, xb - g.x1], [-dy, g.y1 - ya], [dy, yb - g.y1]]) {
            const r = q / pp;
            if (pp < 0) t0 = Math.max(t0, r);
            else t1 = Math.min(t1, r);
          }
          if (t0 >= t1) continue;
          items.push({ k: 'line', x1: px(g.x1 + t0 * dx), y1: py(g.y1 + t0 * dy), x2: px(g.x1 + t1 * dx), y2: py(g.y1 + t1 * dy), stroke: g.stroke, lw: g.lw, dash: g.dash });
        } else if (g.k === 'seg') {
          const x1 = Math.max(Math.min(g.x1, g.x2), xa);
          const x2 = Math.min(Math.max(g.x1, g.x2), xb);
          const y1 = Math.max(Math.min(g.y1, g.y2), ya);
          const y2 = Math.min(Math.max(g.y1, g.y2), yb);
          if (x2 < x1 || y2 < y1 || (x2 === x1 && y2 === y1)) continue;
          // a line exactly on the lower or right edge belongs to the next page
          if ((g.y1 === g.y2 && (g.y1 >= yb || g.y1 < ya)) || (g.x1 === g.x2 && (g.x1 > xb || g.x1 < xa))) continue;
          items.push({ k: 'line', x1: px(x1), y1: py(y1), x2: px(x2), y2: py(y2), stroke: g.stroke, lw: g.lw, dash: g.dash });
        } else if (g.k === 'poly') {
          if (g.ax < xa || g.ax > xb || g.ay < ya || g.ay >= yb) continue;
          items.push({ k: 'poly', pts: g.pts.map((n, i) => (i % 2 ? py(n) : px(n))), fill: g.fill, stroke: g.stroke, lw: g.lw });
        } else {
          if (g.y < ya || g.y >= yb) continue;
          let x = g.x;
          let room = g.maxW ?? Infinity;
          if (g.inBar && x < xa && x + room > xa + 4) {
            // the bar began on the page before: its name starts again at the left edge
            room -= xa + 0.8 - x;
            x = xa + 0.8;
          }
          if (x < xa || x >= xb) continue;
          const text = fit(measure, g.text, g.size, Math.min(room, xb - x - 0.5), g.bold);
          if (text) items.push({ k: 'text', x: px(x), y: py(g.y), text, size: g.size, bold: g.bold, color: g.color });
        }
      }
      if (s.showToday && X(now) + dayMm / 2 > xa && X(now) + dayMm / 2 < xb) {
        items.push({ k: 'line', x1: px(X(now) + dayMm / 2), y1: by + th, x2: px(X(now) + dayMm / 2), y2: bottom, stroke: '#e07b39', lw: 0.25, dash: [0.8, 0.6] });
      }

      // ---- time scale
      items.push({ k: 'rect', x: cx, y: by, w: cw, h: th, fill: '#f4f5f7' });
      const scaleRow = (cellsOf: Cell[], y: number, bold: boolean) => {
        for (const c of cellsOf) {
          const x1 = Math.max(X(c.a), xa);
          const x2 = Math.min(X(c.b), xb);
          if (x2 - x1 <= 0.001) continue;
          if (c.off) items.push({ k: 'rect', x: px(x1), y, w: x2 - x1, h: rh, fill: '#e6e8ed' });
          if (X(c.a) > xa + 0.01) items.push({ k: 'line', x1: px(x1), y1: y, x2: px(x1), y2: y + rh, stroke: LINE, lw: 0.1 });
          const label = c.labels.find((l) => measure(l, size * 0.92, bold) <= x2 - x1 - 0.8);
          if (label) items.push({ k: 'text', x: px((x1 + x2) / 2), y: y + rh * 0.5 + size * PT * 0.34, text: label, size: size * 0.92, bold, color: DARK, align: 'center' });
        }
      };
      scaleRow(scale.top, by, true);
      scaleRow(scale.bottom, by + rh, false);
      items.push({ k: 'line', x1: cx, y1: by + rh, x2: right, y2: by + rh, stroke: LINE, lw: 0.1 });

      // ---- table
      if (withTable) {
        items.push({ k: 'rect', x: bx, y: by, w: tableW, h: th, fill: '#f4f5f7' });
        for (const it of sheet.head) items.push(shift(it, bx, by));
        for (let r = ra; r < rb; r++) for (const it of sheet.table[r] ?? []) items.push(shift(it, bx, py(r * rh)));
        if (!lanes) {
          let x = bx + nrW;
          items.push({ k: 'line', x1: x, y1: by, x2: x, y2: bottom, stroke: SOFT, lw: 0.1 });
          for (const w of colW.slice(0, -1)) {
            x += w;
            items.push({ k: 'line', x1: x, y1: by + th, x2: x, y2: bottom, stroke: SOFT, lw: 0.1 });
          }
        }
        items.push({ k: 'line', x1: cx, y1: by, x2: cx, y2: bottom, stroke: '#8b93a1', lw: 0.2 });
      }
      items.push({ k: 'line', x1: bx, y1: by + th, x2: right, y2: by + th, stroke: '#8b93a1', lw: 0.2 });
      items.push({ k: 'rect', x: bx, y: by, w: right - bx, h: th + rowsH, stroke: '#8b93a1', lw: 0.25 });

      // ---- page header and footer
      if (s.title) {
        items.push({ k: 'text', x: m, y: m + size * PT * 1.45, text: fit(measure, s.title, size * 1.7, bodyW * 0.7, true), size: size * 1.7, bold: true, color: INK });
        const sub = `${fmt(from).slice(3)} – ${fmt(to).slice(3)}`;
        items.push({ k: 'text', x: W - m, y: m + size * PT * 1.45, text: sub, size, color: MUTED, align: 'right' });
      }
      const fy = H - m - 0.6;
      if (s.showDate) items.push({ k: 'text', x: m, y: fy, text: fit(measure, `Gedruckt am ${printed} · ${input.fileName}`, size * 0.9, bodyW * 0.6), size: size * 0.9, color: MUTED });
      if (s.showPageNo) items.push({ k: 'text', x: W - m, y: fy, text: `Seite ${pages.length + 1} von ${count}`, size: size * 0.9, color: MUTED, align: 'right' });

      // ---- legend and title block
      if (stripH) {
        const sy = H - m - footerH - stripH + 2;
        const sh = stripH - 2 - (footerH ? 1 : 0);
        const kw = s.showPlankopf ? Math.min(120, Math.max(70, bodyW * 0.42)) : 0;
        if (s.showLegend) {
          const lh = size * PT * 1.55;
          const mw = lh * 1.6;
          const entries: [string, string][] = [...sheet.symbols.filter((x) => x !== 'bar' || !input.legend.length).map((x): [string, string] => [x, SYMBOL_NAMES[x]]), ...input.legend.map((l): [string, string] => [l.color, l.label])];
          const perCol = Math.max(1, Math.floor(sh / lh));
          let lx = m;
          for (let i = 0; i < entries.length; i += perCol) {
            const col = entries.slice(i, i + perCol);
            const w = mw + 1.2 + Math.max(...col.map(([, name]) => measure(name, size * 0.9))) + 4;
            if (lx + w > W - m - kw - 2) break;
            col.forEach(([sym, name], k) => {
              const y = sy + k * lh;
              items.push(...legendMark(sym, lx, y, mw, lh));
              items.push({ k: 'text', x: lx + mw + 1.2, y: y + lh / 2 + size * PT * 0.32, text: name, size: size * 0.9, color: DARK });
            });
            lx += w;
          }
        }
        if (s.showPlankopf) {
          const kx = W - m - kw;
          const k = s.plankopf;
          const r1 = sh * 0.36;
          const r2 = sh * 0.32;
          const label = size * 0.7;
          const value = size * 1.05;
          const cell = (x: number, y: number, w: number, h: number, name: string, text: string, big = false) => {
            items.push({ k: 'text', x: x + 1, y: y + label * PT + 0.6, text: name, size: label, color: MUTED });
            const vs = big ? size * 1.45 : value;
            items.push({ k: 'text', x: x + 1, y: y + h - Math.max(0.9, h * 0.16), text: fit(measure, text, vs, w - 2, big), size: vs, bold: big, color: INK });
          };
          items.push({ k: 'rect', x: kx, y: sy, w: kw, h: sh, fill: '#ffffff', stroke: DARK, lw: 0.3 });
          items.push({ k: 'line', x1: kx, y1: sy + r1, x2: kx + kw, y2: sy + r1, stroke: DARK, lw: 0.15 });
          items.push({ k: 'line', x1: kx, y1: sy + r1 + r2, x2: kx + kw, y2: sy + r1 + r2, stroke: DARK, lw: 0.15 });
          const logo = input.brand?.logo;
          const lh = Math.max(0, r1 - 1.6);
          const lw = logo ? lh * input.brand!.logoRatio : 0;
          if (logo) items.push({ k: 'image', x: kx + kw - lw - 1.2, y: sy + 0.8, w: lw, h: lh, src: logo });
          cell(kx, sy, kw - (lw ? lw + 2 : 0), r1, 'Projekt', p.name, true);
          items.push({ k: 'line', x1: kx + kw / 2, y1: sy + r1, x2: kx + kw / 2, y2: sy + r1 + r2, stroke: DARK, lw: 0.15 });
          cell(kx, sy + r1, kw / 2, r2, 'Bauherr', k.bauherr);
          cell(kx + kw / 2, sy + r1, kw / 2, r2, 'Planinhalt', k.planinhalt);
          const r3y = sy + r1 + r2;
          const r3 = sh - r1 - r2;
          const widths = [0.22, 0.14, 0.24, 0.4];
          const names = ['Stand', 'Index', 'Plan-Nr.', 'Verfasser'];
          const values = [k.stand, k.index, k.planNr, k.verfasser];
          let x = kx;
          widths.forEach((wf, i) => {
            if (i) items.push({ k: 'line', x1: x, y1: r3y, x2: x, y2: sy + sh, stroke: DARK, lw: 0.15 });
            cell(x, r3y, kw * wf, r3, names[i], values[i]);
            x += kw * wf;
          });
        }
      }
      pages.push({ w: W, h: H, no: pages.length + 1, items });
    }
  }
  return { pages, dayMm };
}

function shift(it: Item, dx: number, dy: number): Item {
  switch (it.k) {
    case 'rect':
      return { ...it, x: it.x + dx, y: it.y + dy };
    case 'line':
      return { ...it, x1: it.x1 + dx, y1: it.y1 + dy, x2: it.x2 + dx, y2: it.y2 + dy };
    case 'poly':
      return { ...it, pts: it.pts.map((n, i) => (i % 2 ? n + dy : n + dx)) };
    default:
      return { ...it, x: it.x + dx, y: it.y + dy };
  }
}
