import type { Cal } from '../core/calendar';
import { fmt, today } from '../core/dates';
import type { Project, Task } from '../core/types';
import { isLate, isMilestone, leaves, percentDone, phases } from '../ui/views/reportData';
import { PALETTES, type Brand } from './brand';
import { PT, type Item, type Measure, type Page, type PrintResult } from './model';

/** The "Bauherrenbericht": one or more A4 pages with traffic lights, milestones and variances. */
export interface ReportSettings {
  bauherr: string;
  comment: string;
  /** up to this many working days late a date is yellow, beyond it red */
  yellowDays: number;
  showMilestones: boolean;
  showVariance: boolean;
  showPhases: boolean;
  /** how many tasks the list of variances holds at most */
  maxVariance: number;
}

export function defaultReport(): ReportSettings {
  return { bauherr: '', comment: '', yellowDays: 5, showMilestones: true, showVariance: true, showPhases: true, maxVariance: 12 };
}

export function readReport(raw?: Partial<ReportSettings>): ReportSettings {
  const d = defaultReport();
  const num = (v: unknown, fallback: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback);
  return {
    bauherr: typeof raw?.bauherr === 'string' ? raw.bauherr : d.bauherr,
    comment: typeof raw?.comment === 'string' ? raw.comment : d.comment,
    yellowDays: num(raw?.yellowDays, d.yellowDays, 0, 250),
    showMilestones: raw?.showMilestones ?? d.showMilestones,
    showVariance: raw?.showVariance ?? d.showVariance,
    showPhases: raw?.showPhases ?? d.showPhases,
    maxVariance: num(raw?.maxVariance, d.maxVariance, 1, 100),
  };
}

export interface ReportInput {
  project: Project;
  cal: Cal;
  report: ReportSettings;
  measure: Measure;
  brand: Brand;
  /** the Terminstand to compare with */
  baseline?: { name: string; tasks: Task[] };
  /** the day the report looks from; the status date or today when not given */
  now?: number;
  fileName?: string;
}

export type Ampel = 'green' | 'yellow' | 'red';
export const AMPEL_DE: Record<Ampel, string> = { green: 'Im Plan', yellow: 'Leicht verzögert', red: 'Kritisch' };
const GREEN = '#2f9e6a';
const YELLOW = '#d9a514';
const RANK: Record<Ampel, number> = { green: 0, yellow: 1, red: 2 };
const worse = (a: Ampel, b: Ampel): Ampel => (RANK[b] > RANK[a] ? b : a);

/**
 * Traffic light of one date. `delay` is the slip against the Terminstand in working days,
 * undefined when there is nothing to compare with.
 */
export function ampel(x: { done: boolean; overdue: boolean; delay?: number }, yellowDays: number): Ampel {
  if (x.done) return 'green';
  if (x.overdue) return 'red';
  if (x.delay !== undefined && x.delay > yellowDays) return 'red';
  if (x.delay !== undefined && x.delay > 0) return 'yellow';
  return 'green';
}

/** Working days a finish lies after (+) or before (−) the finish it is compared with. */
export function slip(cal: Cal, finish: number, base: number): number {
  return finish >= base ? cal.workdaysBetween(base + 1, finish) : -cal.workdaysBetween(finish + 1, base);
}

const days = (v: number | undefined) => (v === undefined ? '' : v > 0 ? `+${v} t` : v < 0 ? `−${-v} t` : '0 t');
const date = (n: number | undefined) => (n === undefined || !Number.isFinite(n) ? '' : fmt(n).slice(3));

export interface ReportMilestone {
  task: Task;
  base?: number;
  delay?: number;
  light: Ampel;
  status: string;
}

export interface ReportData {
  now: number;
  percent: number;
  finish: number;
  /** slip of the project finish, working days */
  finishDelay?: number;
  late: number;
  milestones: ReportMilestone[];
  reached: number;
  light: Ampel;
  reason: string;
  variances: { task: Task; base: number; delay: number }[];
}

/** Everything the report says, without any layout. */
export function reportData(input: Pick<ReportInput, 'project' | 'cal' | 'report' | 'baseline' | 'now'>): ReportData {
  const { project: p, cal, report: o } = input;
  const now = input.now ?? p.statusDate ?? today();
  const l = leaves(p);
  const base = input.baseline ? new Map(input.baseline.tasks.map((t) => [t.id, t])) : undefined;
  const finish = l.length ? l.reduce((m, t) => Math.max(m, t.finish), -Infinity) : p.start;
  const baseFinish = input.baseline?.tasks.filter((t) => !t.inactive && !t.summary).reduce((m, t) => Math.max(m, t.finish), -Infinity);
  const finishDelay = baseFinish !== undefined && Number.isFinite(baseFinish) ? slip(cal, finish, baseFinish) : undefined;

  const milestones = l
    .filter(isMilestone)
    .map((task): ReportMilestone => {
      const b = base?.get(task.id);
      const delay = b ? slip(cal, task.finish, b.finish) : undefined;
      const done = task.percent >= 100;
      const overdue = !done && task.finish < now;
      const light = ampel({ done, overdue, delay }, o.yellowDays);
      return { task, base: b?.finish, delay, light, status: done ? 'Erreicht' : overdue ? 'Überfällig' : light === 'red' ? 'Gefährdet' : light === 'yellow' ? 'Verzögert' : 'Im Plan' };
    })
    .sort((a, b) => a.task.start - b.task.start);

  const open = milestones.filter((m) => m.task.percent < 100);
  let light: Ampel = open.reduce<Ampel>((w, m) => worse(w, m.light), 'green');
  if (finishDelay !== undefined) light = worse(light, finishDelay > o.yellowDays ? 'red' : finishDelay > 0 ? 'yellow' : 'green');
  const late = l.filter((t) => isLate(t, now)).length;
  const overdue = open.filter((m) => m.status === 'Überfällig').length;
  const slipped = open.filter((m) => (m.delay ?? 0) > 0).length;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const reasons: string[] = [];
  if (finishDelay !== undefined && finishDelay > 0) reasons.push(`das Projektende liegt ${plural(finishDelay, 'Arbeitstag', 'Arbeitstage')} hinter dem Terminstand`);
  if (overdue) reasons.push(`${plural(overdue, 'Meilenstein ist', 'Meilensteine sind')} überfällig`);
  else if (slipped) reasons.push(`${plural(slipped, 'Meilenstein liegt', 'Meilensteine liegen')} hinter dem Terminstand`);
  let reason: string;
  if (reasons.length) {
    const s = reasons.join(' und ');
    reason = `${s[0].toUpperCase()}${s.slice(1)}.`;
  } else if (late) reason = `Meilensteine und Projektende sind im Plan; ${plural(late, 'Vorgang ist', 'Vorgänge sind')} verspätet.`;
  else reason = input.baseline ? 'Meilensteine und Projektende liegen im Terminstand.' : 'Kein offener Meilenstein ist überfällig.';

  const variances = base
    ? l
        .flatMap((task) => {
          const b = base.get(task.id);
          const delay = b ? slip(cal, task.finish, b.finish) : 0;
          return b && delay !== 0 ? [{ task, base: b.finish, delay }] : [];
        })
        .sort((a, b) => b.delay - a.delay || a.task.finish - b.task.finish)
        .slice(0, o.maxVariance)
    : [];

  return { now, percent: percentDone(l), finish, finishDelay, late, milestones, reached: milestones.length - open.length, light, reason, variances };
}

const W = 210;
const H = 297;
const M = 15;
const FOOT = 9;

export function layoutReport(input: ReportInput): PrintResult {
  const { project: p, report: o, measure, brand } = input;
  const c = PALETTES[brand.look];
  const d = reportData(input);
  const lightColor: Record<Ampel, string> = { green: GREEN, yellow: YELLOW, red: c.accent };
  const bodyW = W - 2 * M;
  const bottom = H - M - FOOT;
  const pages: Item[][] = [[]];
  let items = pages[0];
  let y = M;

  const fit = (text: string, w: number, size: number, bold = false) => {
    if (measure(text, size, bold) <= w) return text;
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (measure(`${text.slice(0, mid).trimEnd()}…`, size, bold) <= w) lo = mid;
      else hi = mid - 1;
    }
    return lo ? `${text.slice(0, lo).trimEnd()}…` : '';
  };
  const text = (x: number, base: number, str: string, size: number, opt: { bold?: boolean; color?: string; align?: 'left' | 'right' | 'center'; w?: number } = {}) => {
    const shown = opt.w === undefined ? str : fit(str, opt.w, size, opt.bold);
    if (shown) items.push({ k: 'text', x, y: base, text: shown, size, bold: opt.bold, color: opt.color ?? c.ink, align: opt.align });
  };
  const wrap = (str: string, w: number, size: number): string[] => {
    const out: string[] = [];
    for (const para of str.split(/\r?\n/)) {
      let line = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (line && measure(next, size) > w) {
          out.push(line);
          line = word;
        } else line = next;
      }
      out.push(line);
    }
    return out;
  };
  // a round traffic light, as a rounded square: the same in preview and PDF
  const dot = (cx: number, cy: number, r: number, light: Ampel) => items.push({ k: 'rect', x: cx - r, y: cy - r, w: 2 * r, h: 2 * r, r, fill: lightColor[light] });

  const runningHead = () => {
    text(M, M + 3, `Bauherrenbericht · ${p.name}`, 8, { color: c.muted, w: bodyW });
    items.push({ k: 'line', x1: M, y1: M + 5, x2: W - M, y2: M + 5, stroke: c.line, lw: 0.2 });
    y = M + 10;
  };
  const newPage = () => {
    items = [];
    pages.push(items);
    runningHead();
  };
  /** Moves to a new page when `h` millimetres do not fit; true when it did. */
  const need = (h: number) => {
    if (y + h <= bottom) return false;
    newPage();
    return true;
  };
  const heading = (title: string, keep: number) => {
    need(8 + keep);
    y += 3;
    text(M, y + 4, title, 11, { bold: true });
    items.push({ k: 'line', x1: M, y1: y + 6, x2: W - M, y2: y + 6, stroke: c.dark, lw: 0.35 });
    y += 9;
  };

  interface Col {
    title: string;
    w: number;
    align?: 'left' | 'right';
  }
  const ROW = 5.6;
  const table = <T>(cols: Col[], rows: T[], cell: (row: T, i: number) => string, mark?: (row: T) => Ampel, bold?: (row: T, i: number) => boolean, color?: (row: T, i: number) => string | undefined) => {
    const lead = mark ? 6 : 0;
    const head = () => {
      items.push({ k: 'rect', x: M, y, w: bodyW, h: ROW, fill: c.soft });
      let x = M + lead;
      for (const col of cols) {
        text(col.align === 'right' ? x + col.w - 1.5 : x + 1.5, y + ROW / 2 + 7.5 * PT * 0.36, col.title, 7.5, { bold: true, color: c.dark, align: col.align, w: col.w - 3 });
        x += col.w;
      }
      y += ROW;
    };
    head();
    for (const row of rows) {
      if (need(ROW)) head();
      const base = y + ROW / 2 + 8.5 * PT * 0.36;
      if (mark) dot(M + 3, y + ROW / 2, 1.3, mark(row));
      let x = M + lead;
      cols.forEach((col, i) => {
        text(col.align === 'right' ? x + col.w - 1.5 : x + 1.5, base, cell(row, i), 8.5, { bold: bold?.(row, i), color: color?.(row, i), align: col.align, w: col.w - 3 });
        x += col.w;
      });
      y += ROW;
      items.push({ k: 'line', x1: M, y1: y, x2: W - M, y2: y, stroke: c.line, lw: 0.12 });
    }
    y += 2;
  };

  // ---- head of the report
  const logoH = 16;
  const logoW = brand.logo ? logoH * (brand.logoRatio > 0 ? brand.logoRatio : 1) : 0;
  if (brand.logo) items.push({ k: 'image', x: W - M - logoW, y: M, w: logoW, h: logoH, src: brand.logo });
  const headW = bodyW - (logoW ? logoW + 6 : 0);
  text(M, M + 3.2, 'BAUHERRENBERICHT', 9, { bold: true, color: c.accent });
  text(M, M + 11.5, p.name, 18, { bold: true, w: headW });
  const facts = [o.bauherr.trim() && `Bauherr: ${o.bauherr.trim()}`, `Stand: ${date(d.now)}`, input.baseline && `Vergleich mit Terminstand „${input.baseline.name}“`].filter(Boolean).join('  ·  ');
  text(M, M + 17.5, facts, 9, { color: c.muted, w: headW });
  y = M + 21;
  items.push({ k: 'line', x1: M, y1: y, x2: W - M, y2: y, stroke: c.dark, lw: 0.5 });
  y += 5;

  // ---- overall traffic light
  const boxH = 17;
  items.push({ k: 'rect', x: M, y, w: bodyW, h: boxH, fill: c.soft, r: 1.5 });
  items.push({ k: 'rect', x: M, y, w: 2.2, h: boxH, fill: lightColor[d.light] });
  dot(M + 11, y + boxH / 2, 4.2, d.light);
  text(M + 19, y + 7.2, AMPEL_DE[d.light], 13, { bold: true });
  text(M + 19, y + 12.8, d.reason, 9, { color: c.muted, w: bodyW - 22 });
  y += boxH + 5;

  // ---- key figures
  const tiles: { label: string; value: string; sub?: string; color?: string }[] = [
    { label: 'Fortschritt', value: `${d.percent} %` },
    { label: 'Projektende', value: date(d.finish) },
    {
      label: 'Abweichung Projektende',
      value: d.finishDelay === undefined ? '–' : days(d.finishDelay),
      sub: d.finishDelay === undefined ? 'kein Terminstand' : 'Arbeitstage zum Terminstand',
      color: d.finishDelay === undefined || d.finishDelay <= 0 ? undefined : d.finishDelay > o.yellowDays ? c.accent : YELLOW,
    },
    { label: 'Verspätete Vorgänge', value: String(d.late), color: d.late ? c.accent : undefined },
    { label: 'Meilensteine erreicht', value: `${d.reached} von ${d.milestones.length}` },
  ];
  const gap = 3;
  const tileW = (bodyW - gap * (tiles.length - 1)) / tiles.length;
  const tileH = 19;
  tiles.forEach((t, i) => {
    const x = M + i * (tileW + gap);
    items.push({ k: 'rect', x, y, w: tileW, h: tileH, stroke: c.line, lw: 0.25, r: 1.2, fill: '#ffffff' });
    text(x + 2.5, y + 4.6, t.label, 7, { color: c.muted, w: tileW - 5 });
    text(x + 2.5, y + 11.8, t.value, 14, { bold: true, color: t.color ?? c.ink, w: tileW - 5 });
    if (t.sub) text(x + 2.5, y + 16.4, t.sub, 6.5, { color: c.muted, w: tileW - 5 });
  });
  y += tileH + 3;

  if (!input.baseline) {
    wrap('Kein Terminstand gespeichert – Soll-Termine und Abweichungen bleiben leer. Ein Terminstand lässt sich über die Schaltfläche „Terminstände“ anlegen.', bodyW, 8.5).forEach((line) => {
      text(M, y + 3.2, line, 8.5, { color: c.muted });
      y += 4.2;
    });
    y += 1;
  }

  // ---- milestones
  if (o.showMilestones) {
    heading('Meilensteine', ROW * 2);
    if (!d.milestones.length) {
      text(M, y + 3.2, 'Der Plan enthält keine Meilensteine.', 8.5, { color: c.muted });
      y += 6;
    } else {
      const lead = 6;
      const fixed = [26, 26, 24, 26];
      const cols: Col[] = [
        { title: 'Meilenstein', w: bodyW - lead - fixed.reduce((a, b) => a + b, 0) },
        { title: 'Soll (Terminstand)', w: fixed[0] },
        { title: 'Aktuell', w: fixed[1] },
        { title: 'Abweichung', w: fixed[2], align: 'right' },
        { title: 'Status', w: fixed[3] },
      ];
      table(
        cols,
        d.milestones,
        (m, i) => [m.task.name, date(m.base), date(m.task.finish), days(m.delay), m.status][i],
        (m) => m.light,
        undefined,
        (m, i) => (i === 3 && (m.delay ?? 0) > 0 ? (m.delay! > o.yellowDays ? c.accent : '#a67c00') : i === 4 && m.light === 'red' ? c.accent : undefined),
      );
    }
  }

  // ---- variances
  if (o.showVariance) {
    heading('Abweichungen zum Terminstand', ROW * 2);
    if (!input.baseline) {
      text(M, y + 3.2, 'Kein Terminstand gespeichert – ohne ihn lassen sich keine Abweichungen zeigen.', 8.5, { color: c.muted });
      y += 6;
    } else if (!d.variances.length) {
      text(M, y + 3.2, `Kein Vorgang weicht vom Terminstand „${input.baseline.name}“ ab.`, 8.5, { color: c.muted });
      y += 6;
    } else {
      const fixed = [30, 26, 26, 24];
      const cols: Col[] = [
        { title: 'Vorgang', w: bodyW - fixed.reduce((a, b) => a + b, 0) },
        { title: 'Gewerk', w: fixed[0] },
        { title: 'Ende Soll', w: fixed[1] },
        { title: 'Ende aktuell', w: fixed[2] },
        { title: 'Abweichung', w: fixed[3], align: 'right' },
      ];
      table(
        cols,
        d.variances,
        (v, i) => [v.task.name, v.task.gewerk ?? '', date(v.base), date(v.task.finish), days(v.delay)][i],
        undefined,
        (_v, i) => i === 4,
        (v, i) => (i === 4 ? (v.delay > o.yellowDays ? c.accent : v.delay > 0 ? '#a67c00' : GREEN) : undefined),
      );
    }
  }

  // ---- phases
  if (o.showPhases) {
    const rows = phases(p, d.now);
    if (rows.length) {
      heading('Leistungsphasen und Abschnitte', 7 * 2);
      const nameW = bodyW * 0.42;
      const noteW = 34;
      const barX = M + nameW + 2;
      const barW = bodyW - nameW - noteW - 16;
      for (const r of rows) {
        need(7);
        const mid = y + 3.5;
        text(M, mid + 8.5 * PT * 0.36, r.task.name, 8.5, { w: nameW });
        items.push({ k: 'rect', x: barX, y: mid - 1.6, w: barW, h: 3.2, fill: c.soft, r: 1.2 });
        if (r.percent > 0) items.push({ k: 'rect', x: barX, y: mid - 1.6, w: Math.max(2.4, (barW * r.percent) / 100), h: 3.2, fill: r.late ? c.accent : c.dark, r: 1.2 });
        text(barX + barW + 12, mid + 8.5 * PT * 0.36, `${r.percent} %`, 8.5, { bold: true, align: 'right' });
        text(W - M, mid + 7.5 * PT * 0.36, r.late ? `${r.late} verspätet` : '', 7.5, { color: c.accent, align: 'right' });
        y += 7;
      }
      y += 2;
    }
  }

  // ---- comment
  if (o.comment.trim()) {
    heading('Anmerkungen', 4.6 * 2);
    for (const line of wrap(o.comment.trim(), bodyW, 9)) {
      need(4.6);
      if (line) text(M, y + 3.4, line, 9);
      y += 4.6;
    }
  }

  // ---- footer, once the number of pages is known
  const printed = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const out: Page[] = pages.map((list, i) => {
    items = list;
    const fy = H - M;
    items.push({ k: 'line', x1: M, y1: fy - 4.5, x2: W - M, y2: fy - 4.5, stroke: c.line, lw: 0.2 });
    text(M, fy - 0.6, `Erstellt am ${printed}${input.fileName ? ` · ${input.fileName}` : ''}`, 7.5, { color: c.muted, w: bodyW - 34 });
    text(W - M, fy - 0.6, `Seite ${i + 1} von ${pages.length}`, 7.5, { color: c.muted, align: 'right' });
    return { w: W, h: H, no: i + 1, items: list };
  });
  return { pages: out, dayMm: 0 };
}
