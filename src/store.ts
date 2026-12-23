import { syncResources, tidyAssignments } from './core/resources';
import { useSyncExternalStore } from 'react';
import { deserialize, newProject, serialize } from './core/ops';
import { schedule } from './core/scheduler';
import { hoaiTemplate } from './core/templates';
import type { ChartFormat, Project, Task } from './core/types';
import type { CustomFilter, GroupBy } from './ui/rows';

export type View = 'gantt' | 'lanes' | 'timeline' | 'network' | 'calendar' | 'milestones' | 'reports' | 'resources' | 'usage';
export type Report = 'dashboard' | 'overview' | 'critical' | 'late' | 'upcoming' | 'milestones';
export type Theme = 'light' | 'dark' | 'auto';
export type LaneGroup = 'gewerk' | 'lph' | 'summary' | 'bereich';
export type ColorBy = 'gewerk' | 'lph' | 'none';
export type Dialog =
  | { type: 'task'; id: number }
  | { type: 'project' }
  | { type: 'staende' }
  | { type: 'recurring' }
  | { type: 'link'; pred: number; succ: number }
  | { type: 'split'; id: number }
  | { type: 'replace' }
  | { type: 'customFields' }
  | { type: 'filter' }
  | { type: 'print' }
  | { type: 'calendar' }
  | { type: 'inspector'; id: number }
  | { type: 'templates' }
  | { type: 'format' }
  | { type: 'barFormat' }
  | { type: 'views' }
  | { type: 'assign' }
  | { type: 'earned' }
  /** the tools of the "Bau" and "Berichte" tabs; `other` is a second file to compare with */
  | { type: 'tool'; name: string; other?: { name: string; tasks: Task[] } }
  /** asks for one line of text; `ok` returns a message when the text is not acceptable */
  | { type: 'prompt'; title: string; label: string; value: string; ok: (text: string) => string | void }
  | null;

export interface ColState {
  key: string;
  width: number;
  /** own heading instead of the field's name */
  title?: string;
}

export interface SavedTable {
  name: string;
  columns: ColState[];
}

/** A named arrangement: which view, table, filter, grouping, zoom and chart format. */
export interface SavedView {
  name: string;
  view: View;
  columns: ColState[];
  filter: string;
  group: GroupBy;
  sort: { key: string; dir: 1 | -1 } | null;
  zoom: number;
  colorBy: ColorBy;
  showCritical: boolean;
  laneGroup: LaneGroup;
  paneTimeline: boolean;
  paneForm: boolean;
  format?: ChartFormat;
  /** own filters the view needs, taken along when it is passed on */
  customFilters?: CustomFilter[];
}

export interface MenuItem {
  label?: string;
  hint?: string;
  disabled?: boolean;
  checked?: boolean;
  run?: () => void;
  /** opens a second list instead of running */
  items?: MenuItem[];
}

export const DEFAULT_COLUMNS: ColState[] = [
  { key: 'info', width: 46 },
  { key: 'mode', width: 52 },
  { key: 'name', width: 290 },
  { key: 'duration', width: 78 },
  { key: 'start', width: 98 },
  { key: 'finish', width: 98 },
  { key: 'preds', width: 96 },
  { key: 'resources', width: 140 },
  { key: 'lph', width: 48 },
  { key: 'gewerk', width: 130 },
  { key: 'percent', width: 60 },
];

export interface AppState {
  project: Project;
  undo: Project[];
  redo: Project[];
  /** Selected task ids. */
  selection: number[];
  /** Counts the plans loaded, so that views know when to start at the beginning again. */
  loaded: number;
  view: View;
  /** Which report the view "Berichte" shows. */
  report: Report;
  /** Panes around the main view: the "Zeitachse" above, the "Vorgangsmaske" below. */
  paneTimeline: boolean;
  paneForm: boolean;
  theme: Theme;
  /** Tool for drawing onto the Gantt chart, and the selected drawing. */
  draw: 'text' | 'arrow' | 'box' | null;
  drawingSel: number | null;
  views: SavedView[];
  /** Pixels per day. */
  zoom: number;
  showCritical: boolean;
  compareId?: number;
  laneGroup: LaneGroup;
  colorBy: ColorBy;
  fileName: string;
  filePath?: string;
  dirty: boolean;
  dialog: Dialog;
  ribbonTab: string;
  message?: string;
  columns: ColState[];
  filter: string;
  group: GroupBy;
  sort: { key: string; dir: 1 | -1 } | null;
  projectSummary: boolean;
  /** show everything and mark what the filter finds, instead of hiding the rest */
  highlight: boolean;
  /** AutoFilter: column key → the value its cells must show */
  colFilters: Record<string, string>;
  customFilters: CustomFilter[];
  tables: SavedTable[];
  /** "Vorgangspfad": colour predecessors and successors of the selected task. */
  path: boolean;
  /** Zigzag line through the progress of every task at the status date. */
  progressLine: boolean;
  /** Lane view: draw the links, and the lanes that are switched off. */
  laneLinks: boolean;
  hiddenLanes: string[];
  /** Asks the chart to bring a date into view. */
  scrollDate: { day: number; n: number } | null;
  menu: { x: number; y: number; items: MenuItem[] } | null;
  /** Tasks copied or cut inside the app, with the text that went to the system clipboard. */
  clipboard: { tasks: Task[]; text: string } | null;
  /** Asks the Gantt chart to bring a task into view; the counter makes repeats count. */
  scrollTo: { id: number; n: number } | null;
}

/** The steps of the zoom buttons; wheel and slider move without steps. */
export const ZOOMS = [0.5, 1, 2, 4, 8, 14, 24, 36, 56];
const AUTOSAVE_KEY = 'projectplaner.autosave';
const COLUMNS_KEY = 'projectplaner.columns';
const TABLES_KEY = 'projectplaner.tables';
const FILTERS_KEY = 'projectplaner.filters';
const VIEWS_KEY = 'projectplaner.views';
const THEME_KEY = 'projectplaner.theme';

function savedColumns(): ColState[] {
  try {
    const c = JSON.parse(localStorage.getItem(COLUMNS_KEY) ?? 'null');
    if (Array.isArray(c) && c.length && c.every((x) => typeof x.key === 'string' && typeof x.width === 'number')) return c;
  } catch {
    // fall through to the default
  }
  return DEFAULT_COLUMNS;
}

function saved<T>(key: string): T[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function remember(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // not being able to remember a personal setting is harmless
  }
}

/** Own tables and filters are personal settings, kept across plans. */
export function setTables(tables: SavedTable[]) {
  remember(TABLES_KEY, tables);
  set({ tables });
}

export function setViews(views: SavedView[]) {
  remember(VIEWS_KEY, views);
  set({ views });
}

export function setTheme(theme: Theme) {
  remember(THEME_KEY, theme);
  set({ theme });
}

function savedTheme(): Theme {
  try {
    const t = JSON.parse(localStorage.getItem(THEME_KEY) ?? 'null');
    if (t === 'light' || t === 'dark' || t === 'auto') return t;
  } catch {
    // fall through
  }
  return 'light';
}

export function setCustomFilters(customFilters: CustomFilter[]) {
  remember(FILTERS_KEY, customFilters);
  set({ customFilters });
}

/** Column layout is a personal setting, kept across plans. */
export function setColumns(columns: ColState[]) {
  try {
    localStorage.setItem(COLUMNS_KEY, JSON.stringify(columns));
  } catch {
    // not being able to remember the layout is harmless
  }
  set({ columns });
}

function initial(): AppState {
  let project: Project | undefined;
  let fileName = 'Unbenannt';
  let dirty = false;
  try {
    const saved = localStorage.getItem(AUTOSAVE_KEY);
    if (saved) {
      const data = JSON.parse(saved);
      project = deserialize(data.text);
      fileName = data.fileName ?? fileName;
      // still not in a file: ask before it is thrown away
      dirty = !!data.dirty;
    }
  } catch {
    project = undefined;
  }
  return {
    project: project ?? hoaiTemplate(),
    undo: [],
    redo: [],
    selection: [],
    loaded: 0,
    view: 'gantt',
    report: 'dashboard',
    paneTimeline: false,
    paneForm: false,
    theme: savedTheme(),
    draw: null,
    drawingSel: null,
    views: saved<SavedView>(VIEWS_KEY),
    zoom: 8,
    showCritical: false,
    laneGroup: 'gewerk',
    colorBy: 'gewerk',
    fileName,
    dirty,
    dialog: null,
    ribbonTab: 'Vorgang',
    columns: savedColumns(),
    filter: 'all',
    group: 'none',
    sort: null,
    projectSummary: false,
    highlight: false,
    colFilters: {},
    customFilters: saved<CustomFilter>(FILTERS_KEY),
    tables: saved<SavedTable>(TABLES_KEY),
    path: false,
    progressLine: false,
    laneLinks: false,
    hiddenLanes: [],
    scrollDate: null,
    menu: null,
    clipboard: null,
    scrollTo: null,
  };
}

let state: AppState = initial();
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function emit() {
  listeners.forEach((l) => l());
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ fileName: state.fileName, dirty: state.dirty, text: serialize(state.project) }));
    } catch {
      // storage full or unavailable: the explicit save still works
    }
  }, 500);
}

export function getState(): AppState {
  return state;
}

export function useApp(): AppState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** UI state that is not part of the undo history. */
export function set(patch: Partial<AppState>) {
  state = { ...state, ...patch };
  emit();
}

/** A change to the plan. Goes onto the undo stack. */
export function apply(fn: (p: Project) => Project, patch: Partial<AppState> = {}) {
  const made = fn(state.project);
  // names typed on tasks, by whatever way, get their row in the resource table
  const next = made === state.project ? made : syncResources(made.resources !== state.project.resources ? tidyAssignments(made) : made);
  if (next === state.project) {
    if (Object.keys(patch).length) set(patch);
    return;
  }
  state = {
    ...state,
    ...patch,
    project: next,
    undo: [...state.undo.slice(-99), state.project],
    redo: [],
    dirty: true,
    message: next.warnings?.[0],
  };
  emit();
}

export function undo() {
  const prev = state.undo[state.undo.length - 1];
  if (!prev) return;
  state = { ...state, project: prev, undo: state.undo.slice(0, -1), redo: [...state.redo, state.project], dirty: true };
  emit();
}

export function redo() {
  const next = state.redo[state.redo.length - 1];
  if (!next) return;
  state = { ...state, project: next, redo: state.redo.slice(0, -1), undo: [...state.undo, state.project], dirty: true };
  emit();
}

/** Replaces the whole plan, e.g. after opening a file. */
export function load(project: Project, fileName: string, filePath?: string) {
  const scheduled = schedule(syncResources(project));
  // notes from an import (e.g. dates that differ from the file) outlive the rescheduling
  const notes = [...(project.warnings ?? []), ...(scheduled.warnings ?? [])];
  state = {
    ...state,
    project: scheduled,
    loaded: state.loaded + 1,
    undo: [],
    redo: [],
    selection: [],
    compareId: undefined,
    filter: 'all',
    group: 'none',
    sort: null,
    colFilters: {},
    fileName,
    filePath,
    dirty: false,
    dialog: null,
    message: [...new Set(notes)].join(' ') || undefined,
  };
  emit();
}

export function newBlank() {
  load(newProject(), 'Unbenannt');
}
