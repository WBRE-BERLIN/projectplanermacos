import { useSyncExternalStore } from 'react';
import { deserialize, newProject, serialize } from './core/ops';
import { schedule } from './core/scheduler';
import { hoaiTemplate } from './core/templates';
import type { Project } from './core/types';

export type View = 'gantt' | 'lanes';
export type LaneGroup = 'gewerk' | 'lph' | 'summary' | 'bereich';
export type ColorBy = 'gewerk' | 'lph' | 'none';
export type Dialog = { type: 'task'; id: number } | { type: 'project' } | { type: 'staende' } | null;

export interface AppState {
  project: Project;
  undo: Project[];
  redo: Project[];
  /** Selected task ids. */
  selection: number[];
  view: View;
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
}

export const ZOOMS = [1, 2, 4, 8, 14, 24, 36];
const AUTOSAVE_KEY = 'projectplaner.autosave';

function initial(): AppState {
  let project: Project | undefined;
  let fileName = 'Unbenannt';
  try {
    const saved = localStorage.getItem(AUTOSAVE_KEY);
    if (saved) {
      const data = JSON.parse(saved);
      project = deserialize(data.text);
      fileName = data.fileName ?? fileName;
    }
  } catch {
    project = undefined;
  }
  return {
    project: project ?? hoaiTemplate(),
    undo: [],
    redo: [],
    selection: [],
    view: 'gantt',
    zoom: 8,
    showCritical: false,
    laneGroup: 'gewerk',
    colorBy: 'gewerk',
    fileName,
    dirty: false,
    dialog: null,
    ribbonTab: 'Vorgang',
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
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ fileName: state.fileName, text: serialize(state.project) }));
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
  const next = fn(state.project);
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
  const scheduled = schedule(project);
  // notes from an import (e.g. dates that differ from the file) outlive the rescheduling
  const notes = [...(project.warnings ?? []), ...(scheduled.warnings ?? [])];
  state = {
    ...state,
    project: scheduled,
    undo: [],
    redo: [],
    selection: [],
    compareId: undefined,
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
