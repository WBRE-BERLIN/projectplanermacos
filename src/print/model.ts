import type { Project } from '../core/types';

export type Paper = 'A4' | 'A3' | 'A2' | 'A1' | 'A0' | 'roll';

/** Short and long side in millimetres. */
export const PAPERS: Record<Exclude<Paper, 'roll'>, [number, number]> = {
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
  A0: [841, 1189],
};

/** Usual plotter roll widths in millimetres. */
export const ROLLS = [297, 420, 594, 610, 841, 914, 1067];

export interface Plankopf {
  bauherr: string;
  planinhalt: string;
  verfasser: string;
  index: string;
  stand: string;
  planNr: string;
}

/** "Seite einrichten": everything that decides how a plan goes onto paper. Kept with the plan. */
export interface PrintSettings {
  view: 'gantt' | 'lanes';
  paper: Paper;
  /** Height of the roll in mm; the length follows from the plan. */
  roll: number;
  landscape: boolean;
  /** Margin on all sides, mm. */
  margin: number;
  /** 'pages': the time axis is stretched over `pagesWide` pages; 'scale': `dayMm` millimetres per day. */
  fit: 'pages' | 'scale';
  pagesWide: number;
  dayMm: number;
  /** Text size in points; rows and bars follow it. */
  fontPt: number;
  /** Table columns to print, by key. */
  columns: string[];
  repeatTable: boolean;
  from?: number;
  to?: number;
  title: string;
  showLegend: boolean;
  showPlankopf: boolean;
  showDate: boolean;
  showPageNo: boolean;
  showLinks: boolean;
  showToday: boolean;
  plankopf: Plankopf;
  /** 'sheet': the "Planblatt" with its own settings; classic when not set */
  mode?: 'classic' | 'sheet' | 'report';
  report?: Partial<import('./report').ReportSettings>;
  /** house style of the pages; WBRE when not set */
  look?: import('./brand').Look;
  sheet?: import('./sheet').SheetSettings;
}

export function defaultSettings(p: Project, view: 'gantt' | 'lanes', columns: string[]): PrintSettings {
  const d = new Date();
  return {
    view,
    paper: 'A3',
    roll: 914,
    landscape: true,
    margin: 10,
    fit: 'pages',
    pagesWide: 1,
    dayMm: 1,
    fontPt: 7,
    columns,
    repeatTable: false,
    title: p.name,
    showLegend: true,
    showPlankopf: true,
    showDate: true,
    showPageNo: true,
    showLinks: true,
    showToday: true,
    plankopf: { bauherr: '', planinhalt: view === 'lanes' ? 'Terminplan – Bahnenansicht' : 'Rahmenterminplan', verfasser: '', index: '', stand: d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }), planNr: '' },
  };
}

/** What a page consists of. Coordinates in mm from the top left corner of the page; text sizes in points. */
export type Item =
  | { k: 'rect'; x: number; y: number; w: number; h: number; fill?: string; stroke?: string; lw?: number; r?: number }
  | { k: 'line'; x1: number; y1: number; x2: number; y2: number; stroke: string; lw: number; dash?: number[] }
  | { k: 'poly'; pts: number[]; fill?: string; stroke?: string; lw?: number }
  | { k: 'text'; x: number; y: number; text: string; size: number; bold?: boolean; color?: string; align?: 'left' | 'right' | 'center' }
  /** a PNG or JPEG as data URL */
  | { k: 'image'; x: number; y: number; w: number; h: number; src: string };

export interface Page {
  w: number;
  h: number;
  no: number;
  items: Item[];
}

export interface PrintResult {
  pages: Page[];
  /** Millimetres per day actually used. */
  dayMm: number;
  /** Set instead of pages when the settings cannot work, e.g. the table is wider than the sheet. */
  error?: string;
}

/** Width of a text in mm for a size in points. */
export type Measure = (text: string, pt: number, bold?: boolean) => number;

export const PT = 0.3528;
