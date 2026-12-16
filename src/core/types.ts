/** Link types as in MS Project: FS = EA (Ende-Anfang), SS = AA, FF = EE, SF = AE. */
export type LinkType = 'FS' | 'SS' | 'FF' | 'SF';

export type ConstraintType = 'ASAP' | 'ALAP' | 'SNET' | 'SNLT' | 'FNET' | 'FNLT' | 'MSO' | 'MFO';

/** A dependency, stored on the successor. `pred` is the predecessor's task id, `lag` is in working days. */
export interface Link {
  pred: number;
  type: LinkType;
  lag: number;
}

/** A small planning step inside one task. The task's duration is the sum of its segments. */
export interface Segment {
  id: number;
  name: string;
  duration: number;
}

/** A pause inside a task: after `after` working days of work, nothing happens for `days` working days. */
export interface Split {
  after: number;
  days: number;
}

export type CustomType = 'text' | 'number' | 'date' | 'flag' | 'list' | 'light';

/** A field the user has added to the plan, e.g. "Vergabeeinheit" or a traffic light for risks. */
export interface CustomField {
  id: string;
  name: string;
  type: CustomType;
  /** Choices of a list field. */
  options?: string[];
}

export type CustomValue = string | number | boolean;

export interface Task {
  /** Stable unique id (MS Project: UID). The visible number is the row position. */
  id: number;
  name: string;
  /** Outline level, 1 = top. A task is a summary when the next task has a higher level. */
  level: number;
  /** Working days. 0 = milestone. Computed for summaries. */
  duration: number;
  /** Manually scheduled: start is kept as entered, links do not move the task. */
  manual: boolean;
  /** Day numbers (days since 1970-01-01). Computed unless `manual`. `finish` is the last working day. */
  start: number;
  finish: number;
  constraint: ConstraintType;
  constraintDate?: number;
  deadline?: number;
  /** Set once work has begun: the task then stays at this start, whatever its predecessors do. */
  actualStart?: number;
  preds: Link[];
  /** 0..100 */
  percent: number;
  resources: string;
  notes: string;
  /** HOAI Leistungsphase 0..9 */
  lph?: number;
  gewerk?: string;
  bereich?: string;
  segments?: Segment[];
  collapsed?: boolean;
  /** Stays in the plan but takes no part in the calculation. */
  inactive?: boolean;
  /** Web address or file link. */
  link?: string;
  /** Further links and files. */
  attachments?: string[];
  /** Interruptions ("Vorgang unterbrechen"). The duration counts the working days only. */
  splits?: Split[];
  /** Values of the plan's own fields, by field id. */
  custom?: Record<string, CustomValue>;
  /** 0–1000 as in MS Project, 500 when not set. */
  priority?: number;
  /** Day the task was added. */
  created?: number;

  // ---- computed by the scheduler ----
  summary?: boolean;
  critical?: boolean;
  /** Total slack in working days. */
  slack?: number;
  /** Working days the task can slip without moving any successor. */
  freeSlack?: number;
  lateStart?: number;
  lateFinish?: number;
  wbs?: string;
  /** Milestone sits at the end of its day (driven by a finish), not at the start. */
  msEnd?: boolean;
}

export interface CalendarException {
  from: number;
  to: number;
  name: string;
  working: boolean;
}

export interface CalendarDef {
  /** Index 0 = Sunday … 6 = Saturday. */
  workWeek: boolean[];
  /** German state code (BE, BY, …) for automatic public holidays, or '' for none. */
  bundesland: string;
  exceptions: CalendarException[];
}

export interface Gewerk {
  name: string;
  color: string;
}

/** A saved schedule state (Terminstand) to compare against or to restore. */
export interface Terminstand {
  id: number;
  name: string;
  created: string;
  tasks: Task[];
  start: number;
}

export interface Project {
  name: string;
  /** Project start as day number. */
  start: number;
  calendar: CalendarDef;
  tasks: Task[];
  gewerke: Gewerk[];
  terminstaende: Terminstand[];
  customFields?: CustomField[];
  /** "Seite einrichten" as last used for this plan. */
  print?: import('../print/model').PrintSettings;
  nextId: number;
  /** Messages from the last scheduling run, e.g. circular links that were ignored. */
  warnings?: string[];
}

export const LINK_DE: Record<LinkType, string> = { FS: 'EA', SS: 'AA', FF: 'EE', SF: 'AE' };

export const CONSTRAINT_DE: Record<ConstraintType, string> = {
  ASAP: 'So früh wie möglich',
  ALAP: 'So spät wie möglich',
  SNET: 'Anfang nicht früher als',
  SNLT: 'Anfang nicht später als',
  FNET: 'Ende nicht früher als',
  FNLT: 'Ende nicht später als',
  MSO: 'Muss anfangen am',
  MFO: 'Muss enden am',
};

export const LPH_NAMES: string[] = [
  'LPH 0 – Projektvorbereitung / Bedarfsplanung',
  'LPH 1 – Grundlagenermittlung',
  'LPH 2 – Vorplanung',
  'LPH 3 – Entwurfsplanung',
  'LPH 4 – Genehmigungsplanung',
  'LPH 5 – Ausführungsplanung',
  'LPH 6 – Vorbereitung der Vergabe',
  'LPH 7 – Mitwirkung bei der Vergabe',
  'LPH 8 – Objektüberwachung / Bauausführung',
  'LPH 9 – Objektbetreuung',
];

export const LPH_COLORS: string[] = [
  '#7c8aa5', '#5b8def', '#3aa6b9', '#34a372', '#8bb33a',
  '#d9a520', '#e3823a', '#d95f5f', '#b05ac8', '#7a6ad8',
];
