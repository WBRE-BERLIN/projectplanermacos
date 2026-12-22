import { PALETTES, type Brand } from './brand';
import type { Cal } from '../core/calendar';
import { isoWeek, MONTHS_SHORT, today, ymd } from '../core/dates';
import { LPH_NAMES, type LinkType, type Project, type Task } from '../core/types';
import { PAPERS, PT, type Item, type Measure, type Page, type PrintResult } from './model';

/**
 * The "Planblatt": the plan as one drawing with a narrow list on the left, either as areas
 * (a row per group, its tasks as cards side by side) or as a Gantt (a row per task).
 * Chooses its own filter, colouring and paper, independent of what the screen shows.
 */
export type Stand = 'open' | 'running' | 'late' | 'done';
export const STANDS: Stand[] = ['open', 'running', 'late', 'done'];
export const STAND_DE: Record<Stand, string> = { open: 'Offen', running: 'Läuft', late: 'Verspätet', done: 'Erledigt' };
export type AreasBy = 'gewerk' | 'lph' | 'summary' | 'bereich';
export const AREAS_DE: Record<AreasBy, string> = { gewerk: 'Gewerk', lph: 'Leistungsphase', summary: 'Sammelvorgang', bereich: 'Bereich' };
/** The value of the trade filter for tasks without a trade. */
export const NO_GEWERK = '';

export interface SheetSettings {
  layout: 'areas' | 'gantt';
  areasBy: AreasBy;
  from?: number;
  to?: number;
  color: 'trade' | 'status' | 'variance';
  format: 'din' | 'plotter' | 'digital';
  size: keyof typeof PAPERS;
  landscape: boolean;
  /** everything on one sheet, or rows and time running on over several */
  pages: 'one' | 'many';
  widthCm: number;
  heightCm: number;
  /** empty list = no restriction; `groups` are ids of top-level summaries */
  filter: { gewerke: string[]; groups: number[]; stands: Stand[] };
  /** null = everything open, 0 = everything closed, n = open down to level n */
  levels: number | null;
  show: { weekends: boolean; today: boolean; milestones: boolean; links: boolean };
  /** an image as data URL, and its width divided by its height */
  logo?: string;
  logoRatio?: number;
  title: string;
  subtitle: string;
  legend: 'page' | 'separate' | 'none';
  comment: string;
}

export function defaultSheet(): SheetSettings {
  return {
    layout: 'areas',
    areasBy: 'summary',
    color: 'trade',
    format: 'din',
    size: 'A3',
    landscape: true,
    pages: 'one',
    widthCm: 118.9,
    heightCm: 84.1,
    filter: { gewerke: [], groups: [], stands: [] },
    levels: null,
    show: { weekends: true, today: true, milestones: true, links: true },
    title: '',
    subtitle: '',
    legend: 'page',
    comment: '',
  };
}

/** Stored settings of any age, completed with the defaults. */
export function readSheet(raw: Partial<SheetSettings> | undefined): SheetSettings {
  const base = defaultSheet();
  if (!raw || typeof raw !== 'object') return base;
  return { ...base, ...raw, filter: { ...base.filter, ...raw.filter }, show: { ...base.show, ...raw.show } };
}

export interface SheetInput {
  project: Project;
  cal: Cal;
  sheet: SheetSettings;
  measure: Measure;
  /** house style: colours of text and lines, and the logo when the sheet has none of its own */
  brand?: Brand;
  /** the Terminstand to compare with, for the colouring by variance */
  baseline?: { name: string; tasks: Task[] };
  showCritical: boolean;
  /** "today" for the stand of the tasks and the line; the status date or the real day */
  now?: number;
}

export function standOf(t: Task, now: number): Stand {
  if (t.percent >= 100) return 'done';
  if (t.finish < now) return 'late';
  if (t.percent > 0 || t.start <= now) return 'running';
  return 'open';
}

const MARGIN = 10;
const ROW = 6;
const LANE = 6.4;
const AREA_HEAD = 5.6;
const HEAD = 9;
const TITLE = 14;
const DAY = 2;
const MIN_DAY = 0.35;
const NARROW_DAY = 0.5;
const MAX_DAY = 8;
const MAX_PAGE = 5000;

const C = {
  ink: '#1f2937',
  muted: '#6b7280',
  line: '#d5dae1',
  sunken: '#f1f3f6',
  bg: '#fafbfc',
  holiday: '#fbeeee',
  accent: '#e3823a',
  critical: '#d64545',
  ok: '#2f9e6a',
  info: '#2c6fbb',
  danger: '#d64545',
  none: '#8a93a3',
  white: '#ffffff',
};
const STAND_COLOR: Record<Stand, string> = { open: C.none, running: C.info, late: C.danger, done: C.ok };

interface RowT {
  task: Task;
  depth: number;
  number: string;
  closed: boolean;
}
interface Placed {
  row: RowT;
  start: number;
  finish: number;
  lane: number;
}
interface Area {
  label: string;
  depth: number;
  items: Placed[];
  lanes: number;
  marks: Placed[];
  span: [number, number] | null;
  closed: boolean;
}
type Band = { type: 'row'; height: number; row: RowT } | { type: 'head'; height: number; area: Area } | { type: 'lane'; height: number; area: Area; lane: number };
interface PagePlan {
  width: number;
  height: number;
  scale: number;
  virtualWidth: number;
  legend?: boolean;
  bands?: Band[];
  first?: number;
  days?: number;
  dayWidth?: number;
  tail?: boolean;
  bare?: boolean;
}
/** left, right, middle y, half the height of the line */
type Box = [number, number, number, number];

function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.62 ? C.ink : C.white;
}

const date2 = (d: number) => {
  const a = ymd(d);
  return `${String(a.d).padStart(2, '0')}.${String(a.m).padStart(2, '0')}.${String(a.y).slice(2)}`;
};

/** The tasks the sheet shows, in plan order: filtered, and without what lies below a closed summary. */
export function sheetRows(p: Project, s: SheetSettings, now: number): RowT[] {
  const tasks = p.tasks.filter((t) => !t.inactive);
  const f = s.filter;
  const filtering = f.gewerke.length > 0 || f.groups.length > 0 || f.stands.length > 0;
  // every task with its chain of summaries
  const parents = new Map<number, number[]>();
  const stack: Task[] = [];
  for (const t of tasks) {
    while (stack.length && stack[stack.length - 1].level >= t.level) stack.pop();
    parents.set(t.id, stack.map((x) => x.id));
    if (t.summary) stack.push(t);
  }
  const keep = new Set<number>();
  for (const t of tasks) {
    if (t.summary) continue;
    if (!s.show.milestones && t.duration === 0) continue;
    const chain = parents.get(t.id)!;
    if (f.gewerke.length && !f.gewerke.includes(t.gewerk ?? NO_GEWERK)) continue;
    if (f.groups.length && !(chain.length && f.groups.includes(chain[0]))) continue;
    if (f.stands.length && !f.stands.includes(standOf(t, now))) continue;
    keep.add(t.id);
    chain.forEach((id) => keep.add(id));
  }
  const rows: RowT[] = [];
  let closedLevel: number | null = null;
  tasks.forEach((t, i) => {
    if (closedLevel !== null && t.level > closedLevel) return;
    closedLevel = null;
    if (t.summary ? filtering && !keep.has(t.id) : !keep.has(t.id)) return;
    const closed = !!t.summary && (!!t.collapsed || (s.levels !== null && t.level > s.levels));
    if (closed) closedLevel = t.level;
    rows.push({ task: t, depth: t.level - 1, number: String(p.tasks.indexOf(t) + 1 || i + 1), closed });
  });
  return rows;
}

/** Tasks side by side on as few lines as possible: greedy by start. */
function place(rows: RowT[], withTasks = true): { items: Placed[]; marks: Placed[]; lanes: number } {
  const items: Placed[] = [];
  const marks: Placed[] = [];
  for (const row of rows) {
    const t = row.task;
    const e: Placed = { row, start: t.start, finish: Math.max(t.start, t.finish), lane: 0 };
    if (t.duration === 0) marks.push(e);
    else if (withTasks) items.push(e);
  }
  const order = (a: Placed, b: Placed) => a.start - b.start || a.finish - b.finish;
  items.sort(order);
  marks.sort(order);
  const last: number[] = [];
  for (const it of items) {
    let lane = 0;
    while (last[lane] !== undefined && last[lane] >= it.start) lane++;
    last[lane] = it.finish;
    it.lane = lane;
  }
  return { items, marks, lanes: last.length };
}

function areasOf(p: Project, s: SheetSettings, rows: RowT[]): Area[] {
  const areas: Area[] = [];
  if (s.areasBy === 'summary') {
    const direct = new Map<number | '', RowT[]>();
    const stack: RowT[] = [];
    for (const row of rows) {
      while (stack.length && stack[stack.length - 1].task.level >= row.task.level) stack.pop();
      if (row.task.summary) stack.push(row);
      else {
        const key = stack.length ? stack[stack.length - 1].task.id : '';
        direct.set(key, [...(direct.get(key) ?? []), row]);
      }
    }
    const loose = place(direct.get('') ?? []);
    if (loose.marks.length) areas.push({ label: 'Projekt', depth: 0, items: [], lanes: 0, marks: loose.marks, span: null, closed: false });
    if (loose.items.length) areas.push({ label: 'Ohne Sammelvorgang', depth: 0, items: loose.items, lanes: loose.lanes, marks: [], span: null, closed: false });
    for (const row of rows) {
      if (!row.task.summary) continue;
      const placed = place(direct.get(row.task.id) ?? [], !row.closed);
      areas.push({ label: row.task.name, depth: row.depth, items: placed.items, lanes: placed.lanes, marks: placed.marks, span: [row.task.start, Math.max(row.task.start, row.task.finish)], closed: row.closed });
    }
    return areas;
  }
  const keyOf = (t: Task) => (s.areasBy === 'gewerk' ? (t.gewerk ?? '') : s.areasBy === 'lph' ? (t.lph === undefined ? '' : String(t.lph)) : (t.bereich ?? ''));
  const groups = new Map<string, RowT[]>();
  for (const row of rows) if (!row.task.summary) groups.set(keyOf(row.task), [...(groups.get(keyOf(row.task)) ?? []), row]);
  const known = s.areasBy === 'gewerk' ? p.gewerke.map((g) => g.name) : s.areasBy === 'lph' ? LPH_NAMES.map((_, i) => String(i)) : (p.bereiche ?? []);
  const keys = ['', ...known.filter((k) => k !== ''), ...[...groups.keys()].filter((k) => k !== '' && !known.includes(k)).sort()];
  for (const key of keys) {
    const list = groups.get(key);
    if (!list) continue;
    const placed = place(list);
    const label = key === '' ? `Ohne ${AREAS_DE[s.areasBy]}` : s.areasBy === 'lph' ? (LPH_NAMES[Number(key)] ?? `LPH ${key}`) : key;
    areas.push({ label, depth: 0, items: placed.items, lanes: placed.lanes, marks: placed.marks, span: null, closed: false });
  }
  return areas;
}

export function layoutSheet(input: SheetInput): PrintResult {
  const { project: p, cal, measure } = input;
  const pal = PALETTES[input.brand?.look ?? 'neutral'];
  Object.assign(C, { ink: pal.ink, muted: pal.muted, accent: input.brand?.look === 'wbre' ? pal.accent : '#e3823a' });
  const o = !input.sheet.logo && input.brand?.logo ? { ...input.sheet, logo: input.brand.logo, logoRatio: input.brand.logoRatio } : input.sheet;
  const now = input.now ?? p.statusDate ?? today();
  const rows = sheetRows(p, o, now);
  if (!rows.length) return { pages: [], dayMm: 0, error: 'Mit diesem Filter bleibt kein Vorgang übrig.' };
  if (o.from !== undefined && o.to !== undefined && o.to < o.from) return { pages: [], dayMm: 0, error: 'Der Zeitraum endet vor seinem Anfang.' };
  const gantt = o.layout === 'gantt';
  const [short, long] = PAPERS[o.size] ?? PAPERS.A3;
  const [paperW, paperH] = o.format === 'plotter' ? [o.widthCm * 10, o.heightCm * 10] : o.landscape ? [long, short] : [short, long];
  const listWidth = gantt ? (o.format !== 'digital' && paperW < 400 ? 82 : 104) : 52;
  const chartLeft = MARGIN + listWidth;
  const base = new Map((input.baseline?.tasks ?? []).map((t) => [t.id, t]));
  const gewerkColor = new Map(p.gewerke.map((g) => [g.name, g.color]));
  const tradeColor = (t: Task) => t.bar?.color ?? (t.gewerk ? gewerkColor.get(t.gewerk) : undefined);

  // from the Monday of the first week to the Sunday after the last date, or the period asked for
  let first = o.from;
  let last = o.to;
  if (first === undefined || last === undefined) {
    let a = Infinity;
    let b = -Infinity;
    for (const r of rows) {
      a = Math.min(a, r.task.start);
      b = Math.max(b, r.task.finish);
    }
    b = Math.max(b, a + 27);
    first ??= Math.min(a, last ?? a);
    last ??= Math.max(b, first);
  }
  const firstDay = first - ((ymd(first).wd + 6) % 7);
  last += (7 - ymd(last).wd) % 7;
  const days = last - firstDay + 1;

  const bands: Band[] = [];
  if (gantt) for (const row of rows) bands.push({ type: 'row', height: ROW, row });
  else
    for (const area of areasOf(p, o, rows)) {
      bands.push({ type: 'head', height: AREA_HEAD, area });
      for (let lane = 0; lane < area.lanes; lane++) bands.push({ type: 'lane', height: LANE, area, lane });
    }

  // ── below the plan ──
  interface Entry {
    color: string;
    label: string;
    shape: 'box' | 'outline' | 'rule';
    width: number;
  }
  const legendEntries = (): Entry[] => {
    const out: Omit<Entry, 'width'>[] = [];
    if (o.color === 'status') STANDS.forEach((st) => out.push({ color: STAND_COLOR[st], label: STAND_DE[st], shape: 'box' }));
    else if (o.color === 'variance') {
      out.push({ color: C.danger, label: 'Später als im Terminstand', shape: 'box' }, { color: C.ok, label: 'Wie im Terminstand', shape: 'box' }, { color: C.info, label: 'Früher als im Terminstand', shape: 'box' }, { color: C.none, label: 'Nicht im Terminstand', shape: 'box' });
      if (input.baseline) out.push({ color: C.ink, label: `Terminstand: ${input.baseline.name}`, shape: 'rule' });
    } else {
      const used = new Set(rows.filter((r) => !r.task.summary).map((r) => r.task.gewerk ?? ''));
      [...p.gewerke].filter((g) => used.has(g.name)).sort((a, b) => a.name.localeCompare(b.name, 'de')).forEach((g) => out.push({ color: g.color, label: g.name, shape: 'box' }));
      if (used.has('')) out.push({ color: C.none, label: 'Ohne Gewerk', shape: 'box' });
      if (input.showCritical) out.push({ color: C.critical, label: 'Kritischer Weg', shape: 'outline' });
    }
    if (o.show.weekends) out.push({ color: C.sunken, label: 'Arbeitsfrei', shape: 'box' });
    return out.map((e) => ({ ...e, width: 6 + measure(e.label, 6) + 6 }));
  };
  const legendLines = (width: number): Entry[][] => {
    const lines: Entry[][] = [[]];
    let used = 0;
    for (const e of legendEntries()) {
      if (used + e.width > width && lines[lines.length - 1].length) {
        lines.push([]);
        used = 0;
      }
      lines[lines.length - 1].push(e);
      used += e.width;
    }
    return lines;
  };
  const legendHeight = (pageWidth: number) => legendLines(pageWidth - 2 * MARGIN).length * 5 + 1;
  const commentLines = (width: number): string[] => {
    const out: string[] = [];
    for (const para of o.comment.trim() ? o.comment.trim().split('\n') : []) {
      let line = '';
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (line && measure(next, 7) > width) {
          out.push(line);
          line = word;
        } else line = next;
      }
      out.push(line);
    }
    return out.slice(0, 40);
  };
  const tailHeight = (pageWidth: number) => (o.legend === 'page' ? 2 + legendHeight(pageWidth) : 0) + (commentLines(pageWidth - 2 * MARGIN).length ? commentLines(pageWidth - 2 * MARGIN).length * 3.6 + 3 : 0);

  // ── which bands and days go on which page ──
  const top = MARGIN + TITLE + HEAD;
  const height = bands.reduce((n, b) => n + b.height, 0);
  const whole = { bands, first: firstDay, days, tail: true };
  const plans: PagePlan[] = [];
  if (o.format === 'digital') {
    const dayWidth = Math.min(DAY * 1.2, (MAX_PAGE - chartLeft - MARGIN) / days);
    const width = Math.max(297, chartLeft + days * dayWidth + MARGIN);
    const needed = top + height + tailHeight(width) + MARGIN;
    const scale = Math.min(1, MAX_PAGE / needed);
    plans.push({ ...whole, width: width * scale, height: Math.max(120, needed) * scale, dayWidth, virtualWidth: width, scale });
  } else if (o.format === 'plotter' || o.pages === 'one') {
    // everything on one sheet: laid out in the proportions of the paper and scaled to it
    const aspect = paperW / paperH;
    let width = paperW;
    for (let pass = 0; pass < 3; pass++) width = Math.max((top + height + tailHeight(width) + MARGIN) * aspect, chartLeft + days * MIN_DAY + MARGIN);
    width = Math.max(width, paperW / 1.6);
    const dayWidth = Math.min(MAX_DAY, (width - chartLeft - MARGIN) / days);
    const needed = top + height + tailHeight(width) + MARGIN;
    plans.push({ ...whole, width: paperW, height: paperH, dayWidth, virtualWidth: width, scale: Math.min(paperW / width, paperH / needed) });
  } else {
    // rows run on downwards, a long time span on further pages to the right
    const chartWidth = paperW - MARGIN - chartLeft;
    if (chartWidth < 20) return { pages: [], dayMm: 0, error: 'Das Blatt ist für die Liste zu schmal. Bitte Querformat oder ein größeres Format wählen.' };
    const perPage = Math.max(7, Math.floor(chartWidth / NARROW_DAY / 7) * 7);
    const columns = Math.ceil(days / perPage);
    const dayWidth = columns === 1 ? chartWidth / days : chartWidth / perPage;
    const room = paperH - MARGIN - top;
    const chunks: Band[][] = [[]];
    let used = 0;
    for (const band of bands) {
      if (used + band.height > room && chunks[chunks.length - 1].length) {
        chunks.push([]);
        used = 0;
      }
      chunks[chunks.length - 1].push(band);
      used += band.height;
    }
    if (used + tailHeight(paperW) > room) chunks.push([]);
    chunks.forEach((chunk, index) => {
      const lastChunk = index === chunks.length - 1;
      const cols = chunk.length ? columns : 1;
      for (let col = 0; col < cols; col++)
        plans.push({ bands: chunk, first: firstDay + col * perPage, days: columns === 1 ? days : Math.min(perPage, days - col * perPage), tail: lastChunk && col === cols - 1, scale: 1, width: paperW, height: paperH, dayWidth, virtualWidth: paperW, bare: !chunk.length && chunks.length > 1 });
    });
  }
  if (o.legend === 'separate') {
    const width = o.format === 'digital' ? plans[0].width : paperW;
    plans.push({ legend: true, width, height: o.format === 'digital' ? Math.max(120, MARGIN * 2 + TITLE + legendHeight(width) + 4) : paperH, scale: 1, virtualWidth: width });
  }

  // ── drawing ──
  const fit = (text: string, width: number, size: number, bold = false): string => {
    if (width <= 0) return '';
    if (measure(text, size, bold) <= width) return text;
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (measure(`${text.slice(0, mid).trimEnd()}…`, size, bold) <= width) lo = mid;
      else hi = mid - 1;
    }
    return lo > 0 ? `${text.slice(0, lo).trimEnd()}…` : '';
  };

  const pages: Page[] = plans.map((plan, index) => {
    const items: Item[] = [];
    const k = plan.scale;
    const rect = (x: number, y: number, w: number, h: number, fill?: string, stroke?: string, lw = 0.1, r?: number) => items.push({ k: 'rect', x: x * k, y: y * k, w: w * k, h: h * k, fill, stroke, lw: lw * k, r: r === undefined ? undefined : r * k });
    const line = (x1: number, y1: number, x2: number, y2: number, stroke: string, lw = 0.1) => items.push({ k: 'line', x1: x1 * k, y1: y1 * k, x2: x2 * k, y2: y2 * k, stroke, lw: lw * k });
    const poly = (pts: number[], fill?: string, stroke?: string, lw = 0.1) => items.push({ k: 'poly', pts: pts.map((n) => n * k), fill, stroke, lw: lw * k });
    /** one line of text in a box, vertically centred, cut with an ellipsis */
    const text = (x: number, y: number, w: number, str: string, align: 'L' | 'R' | 'C' = 'L', bold = false, size = 7, color = C.ink, h = ROW, raw = false) => {
      const shown = raw ? str : fit(str, w - 1, size, bold);
      if (!shown) return;
      items.push({ k: 'text', x: (align === 'L' ? x + 0.5 : align === 'R' ? x + w - 0.5 : x + w / 2) * k, y: (y + h / 2 + size * PT * 0.36) * k, text: shown, size: size * k, bold, color, align: align === 'L' ? 'left' : align === 'R' ? 'right' : 'center' });
    };
    const width = plan.virtualWidth;

    // head of the page
    let tx = MARGIN;
    if (o.logo) {
      const w = Math.min(42, 10 * (o.logoRatio && o.logoRatio > 0 ? o.logoRatio : 1));
      items.push({ k: 'image', x: tx * k, y: MARGIN * k, w: w * k, h: 10 * k, src: o.logo });
      tx += w + 4;
    }
    const name = o.title.trim() || p.name;
    const room = width - MARGIN - 112 - tx;
    if (o.subtitle.trim()) {
      text(tx, MARGIN, room, name, 'L', true, 11, C.ink, 6);
      text(tx, MARGIN + 6, room, o.subtitle.trim(), 'L', false, 7, C.muted, 4);
    } else text(tx, MARGIN, room, name, 'L', true, 11, C.ink, o.logo ? 10 : 6);
    const end = rows.reduce((m, r) => Math.max(m, r.task.finish), -Infinity);
    text(width - MARGIN - 110, MARGIN, 110, `Ende: ${date2(end)} · Stand: ${new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })} · Seite ${index + 1}/${plans.length}`, 'R', false, 7, C.muted);

    const legend = (x: number, y: number, w: number) => {
      legendLines(w).forEach((entries, li) => {
        let lx = x;
        const ly = y + li * 5;
        for (const e of entries) {
          if (e.shape === 'rule') rect(lx, ly + 2.2, 4, 0.6, e.color);
          else if (e.shape === 'outline') rect(lx, ly + 0.9, 4, 3.2, C.white, e.color, 0.45, 0.6);
          else rect(lx, ly + 0.9, 4, 3.2, e.color, e.color === C.sunken ? C.line : undefined, 0.1, 0.6);
          text(lx + 4.5, ly, e.width - 5, e.label, 'L', false, 6, C.ink, 5, true);
          lx += e.width;
        }
      });
    };
    if (plan.legend) {
      legend(MARGIN, MARGIN + TITLE + 2, width - 2 * MARGIN);
      return { w: plan.width, h: plan.height, no: index + 1, items };
    }

    let y = top;
    if (!plan.bare) {
      const wFirst = plan.first!;
      const wDays = plan.days!;
      const dw = plan.dayWidth!;
      const x = (d: number) => chartLeft + (d - wFirst) * dw;
      const right = chartLeft + wDays * dw;
      const onPage = (px: number) => px >= chartLeft - 0.01 && px <= right + 0.01;
      const span = (from: number, to: number): [number, number] | null => (to < wFirst || from >= wFirst + wDays ? null : [Math.max(x(from), chartLeft), Math.min(x(to + 1), right)]);
      const h = plan.bands!.reduce((n, b) => n + b.height, 0);

      // days without work
      if (o.show.weekends && dw >= 0.25 && h > 0) {
        for (let d = wFirst; d < wFirst + wDays; d++) {
          if (cal.isWorking(d)) continue;
          const wd = ymd(d).wd;
          rect(x(d), top, dw, h, wd === 0 || wd === 6 ? C.sunken : C.holiday);
        }
      }

      // time scale: months on top, below them weeks or days
      const sy = top - HEAD;
      rect(MARGIN, sy, listWidth + wDays * dw, HEAD, C.sunken);
      if (gantt) {
        text(MARGIN + 1, sy + 1.5, 12, 'Nr.', 'L', true, 6, C.muted);
        text(MARGIN + 13, sy + 1.5, listWidth - 45, 'Vorgang', 'L', true, 6, C.muted);
        text(chartLeft - 32, sy + 1.5, 16, 'Anfang', 'L', true, 6, C.muted);
        text(chartLeft - 16, sy + 1.5, 16, 'Ende', 'L', true, 6, C.muted);
      } else text(MARGIN + 1.5, sy + 1.5, listWidth - 2, AREAS_DE[o.areasBy], 'L', true, 6, C.muted);
      const wEnd = wFirst + wDays;
      let monthStart = wFirst;
      for (let d = wFirst; d <= wEnd; d++) {
        if (d === wEnd || (d > wFirst && ymd(d).d === 1)) {
          const mw = x(d) - x(monthStart);
          const a = ymd(monthStart);
          if (mw > 7) text(x(monthStart), sy - 0.8, mw, `${MONTHS_SHORT[a.m - 1]} ${mw > 14 ? a.y : String(a.y).slice(2)}`, 'L', true, 6, C.muted);
          line(x(monthStart), sy, x(monthStart), sy + HEAD / 2, C.line);
          monthStart = d;
        }
      }
      const weekWidth = 7 * dw;
      for (let d = wFirst; d < wEnd; d++) {
        if (dw >= 3.2) text(x(d), sy + 3.6, dw, String(ymd(d).d), 'C', false, 5, C.muted, ROW, true);
        else if (weekWidth >= 5 && ymd(d).wd === 1) {
          text(x(d), sy + 3.6, weekWidth, `${weekWidth >= 9 ? 'KW ' : ''}${isoWeek(d)}`, 'L', false, 5, C.muted, ROW, true);
          line(x(d), sy + HEAD / 2, x(d), sy + HEAD, C.line);
        }
      }

      // how an entry is painted in the colouring asked for
      const paintOf = (t: Task) => {
        const b = base.get(t.id);
        const color = o.color === 'status' ? STAND_COLOR[standOf(t, now)] : o.color === 'variance' ? (!b ? C.none : t.finish > b.finish ? C.danger : t.finish < b.finish ? C.info : C.ok) : (tradeColor(t) ?? C.none);
        const critical = o.color === 'trade' && input.showCritical && !!t.critical;
        return { fill: color, ink: textOn(color), stroke: critical ? C.critical : color, line: critical ? 0.45 : 0.1 };
      };
      const baselineMark = (t: Task, my: number) => {
        const b = o.color === 'variance' ? base.get(t.id) : undefined;
        const sp = b ? span(b.start, Math.max(b.start, b.finish)) : null;
        if (sp) rect(sp[0], my, Math.max(0.4, sp[1] - sp[0]), 0.6, C.ink);
      };
      const milestone = (row: RowT, d: number, my: number, mh: number, labelUntil: number): Box | null => {
        const t = row.task;
        const middle = my + mh / 2;
        const mx = x(d + (t.msEnd ? 1 : 0));
        if (!onPage(mx)) return null;
        const r = 1.9;
        const overrun = t.deadline !== undefined && t.finish > t.deadline ? cal.workdaysBetween(t.deadline + 1, t.finish) : 0;
        const late = overrun > 0;
        if (late && onPage(x(t.deadline! + 1))) {
          // from the deadline to where the milestone lands
          line(x(t.deadline! + 1), my + 0.8, x(t.deadline! + 1), my + mh - 0.8, C.critical, 0.3);
          line(x(t.deadline! + 1), middle, mx, middle, C.critical, 0.3);
        }
        const fill = o.color === 'status' ? STAND_COLOR[standOf(t, now)] : (tradeColor(t) ?? C.ink);
        poly([mx, middle - r, mx + r, middle, mx, middle + r, mx - r, middle], fill, late ? C.critical : t.vertrag ? C.ink : C.white, t.vertrag ? 0.4 : 0.1);
        const lroom = Math.min(labelUntil, right) - (mx + r + 1);
        if (lroom > 8) text(mx + r + 0.5, my, lroom, `${t.name}${t.vertrag ? ' §' : ''}${late ? ` · ${overrun} ${overrun === 1 ? 'Tag' : 'Tage'} verspätet` : ''}`, 'L', true, 5.5, late ? C.critical : C.ink, mh);
        return [mx - r, mx + r, middle, mh / 2];
      };

      const boxes = new Map<number, Box>();
      for (const band of plan.bands!) {
        const bh = band.height;
        if (band.type === 'row') {
          const row = band.row;
          const t = row.task;
          const middle = y + ROW / 2;
          line(MARGIN, y + ROW, right, y + ROW, C.line);
          const indent = Math.min(row.depth, 6) * 2.5;
          text(MARGIN + 1, y, 12, row.number, 'L', false, 6, C.muted);
          text(MARGIN + 13 + indent, y, listWidth - 45 - indent, `${t.name}${row.closed ? ' …' : ''}`, 'L', t.summary);
          text(chartLeft - 32, y, 16, date2(t.start), 'L', false, 6);
          if (t.summary || t.duration !== 0) text(chartLeft - 16, y, 16, date2(t.finish), 'L', false, 6);
          const tc = t.summary ? undefined : tradeColor(t);
          if (tc) rect(MARGIN + 11, y + 1.2, 0.9, ROW - 2.4, tc);
          if (!t.summary && t.duration === 0) {
            const box = milestone(row, t.start, y, ROW, right);
            if (box) boxes.set(t.id, box);
          } else {
            const sp = span(t.start, Math.max(t.start, t.finish));
            if (sp) {
              const [l, r] = [sp[0], Math.max(sp[1], sp[0] + 0.6)];
              if (t.summary) {
                rect(l, middle - 0.9, r - l, 1.1, C.ink);
                poly([l, middle - 0.9, l + 1.2, middle - 0.9, l, middle + 1.2], C.ink);
                poly([r, middle - 0.9, r - 1.2, middle - 0.9, r, middle + 1.2], C.ink);
              } else {
                const paint = paintOf(t);
                rect(l, y + 1.3, r - l, ROW - 2.6, paint.fill, paint.stroke, paint.line);
                if (r - l > 12) text(l - 0.2, y, r - l - 0.6, t.name, 'L', false, 5.5, paint.ink);
                baselineMark(t, y + ROW - 1);
                boxes.set(t.id, [l, r, middle, ROW / 2]);
              }
            }
          }
        } else {
          const area = band.area;
          rect(MARGIN, y, listWidth, bh, area.depth === 0 ? C.sunken : C.bg);
          if (band.type === 'head') {
            line(MARGIN, y, right, y, area.depth === 0 ? C.muted : C.line);
            const indent = Math.min(area.depth, 6) * 2.5;
            text(MARGIN + 1 + indent, y, listWidth - 2 - indent, area.label, 'L', area.depth === 0, 6.5, C.ink, bh);
            // a closed area shows how long it lasts; an open one shows its cards
            const sp = area.span && area.closed ? span(area.span[0], area.span[1]) : null;
            if (sp) rect(sp[0], y + bh / 2 - 0.6, sp[1] - sp[0], 1.2, C.muted, undefined, 0.1, 0.6);
            area.marks.forEach((mark, mi) => {
              const next = area.marks[mi + 1];
              const box = milestone(mark.row, mark.start, y, bh, next ? x(next.start) - 2.5 : right);
              if (box) boxes.set(mark.row.task.id, box);
            });
          } else {
            for (const item of area.items) {
              if (item.lane !== band.lane) continue;
              const sp = span(item.start, item.finish);
              if (!sp) continue;
              const t = item.row.task;
              const [l, r] = [sp[0], Math.max(sp[1], sp[0] + 0.6)];
              const paint = paintOf(t);
              rect(l, y + 0.7, r - l, LANE - 1.4, paint.fill, paint.stroke, paint.line, 0.8);
              if (r - l > 7) text(l + 0.3, y, r - l - 0.8, t.name, 'L', false, 5.5, paint.ink, LANE);
              baselineMark(t, y + LANE - 0.6);
              boxes.set(t.id, [l, r, y + LANE / 2, LANE / 2]);
            }
          }
        }
        y += bh;
      }

      // right-angled connectors between entries on this page
      if (o.show.links) {
        const stub = 1.2;
        for (const r of rows) {
          const to = boxes.get(r.task.id);
          if (!to) continue;
          for (const l of r.task.preds) {
            const from = boxes.get(l.pred);
            if (!from) continue;
            const type: LinkType = l.type;
            const leavesRight = type === 'FS' || type === 'FF';
            const entersLeft = type === 'FS' || type === 'SS';
            const sx = leavesRight ? from[1] : from[0];
            const ex = entersLeft ? to[0] : to[1];
            const exit = sx + (leavesRight ? stub : -stub);
            const entry = ex + (entersLeft ? -stub : stub);
            if (!onPage(Math.min(exit, entry) + stub) || !onPage(Math.max(exit, entry) - stub)) continue;
            const [y1, y2] = [from[2], to[2]];
            let pts: number[];
            if (leavesRight === !entersLeft) {
              const lx = leavesRight ? Math.max(exit, entry) : Math.min(exit, entry);
              pts = [sx, y1, lx, y1, lx, y2, ex, y2];
            } else if ((leavesRight ? exit <= entry : exit >= entry) && Math.abs(y1 - y2) > 0.01) pts = [sx, y1, exit, y1, exit, y2, ex, y2];
            else if (Math.abs(y1 - y2) <= 0.01 && (leavesRight ? sx <= ex : sx >= ex)) pts = [sx, y1, ex, y2];
            else {
              const between = y1 + (y2 >= y1 ? from[3] : -from[3]);
              pts = [sx, y1, exit, y1, exit, between, entry, between, entry, y2, ex, y2];
            }
            for (let i = 2; i < pts.length; i += 2) line(pts[i - 2], pts[i - 1], pts[i], pts[i + 1], C.muted, 0.12);
            const back = entersLeft ? -1 : 1;
            poly([ex, y2, ex + back, y2 - 0.6, ex + back, y2 + 0.6], C.muted);
          }
        }
      }

      // today
      if (o.show.today && now >= wFirst && now < wFirst + wDays) {
        const nx = x(now);
        line(nx, top - HEAD, nx, top + h, C.accent, 0.35);
        const lw = measure('Heute', 5, true) + 2;
        rect(nx, top - HEAD, lw, 3.2, C.accent, undefined, 0.1, 0.5);
        text(nx, top - HEAD, lw, 'Heute', 'C', true, 5, C.white, 3.2, true);
      }
      // frame
      rect(MARGIN, top - HEAD, listWidth + wDays * dw, h + HEAD, undefined, C.muted);
      line(chartLeft, top - HEAD, chartLeft, top + h, C.muted);
      line(MARGIN, top, right, top, C.muted);
      y = top + h;
    }
    if (plan.tail) {
      const inner = width - 2 * MARGIN;
      if (o.legend === 'page') {
        legend(MARGIN, y + 2, inner);
        y += 2 + legendHeight(width);
      }
      commentLines(inner).forEach((ln, i) => text(MARGIN, y + 3 + i * 3.6, inner, ln, 'L', false, 7, C.ink, 3.6, true));
    }
    return { w: plan.width, h: plan.height, no: index + 1, items };
  });
  return { pages, dayMm: (plans[0].dayWidth ?? 0) * plans[0].scale };
}
