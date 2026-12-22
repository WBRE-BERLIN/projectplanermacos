/** Link types as in MS Project: FS = EA (Ende-Anfang), SS = AA, FF = EE, SF = AE. */
export type LinkType = 'FS' | 'SS' | 'FF' | 'SF';

export type ConstraintType = 'ASAP' | 'ALAP' | 'SNET' | 'SNLT' | 'FNET' | 'FNLT' | 'MSO' | 'MFO';

/** A dependency, stored on the successor. `pred` is the predecessor's task id, `lag` is in working days. */
export interface Link {
  pred: number;
  type: LinkType;
  lag: number;
  /** 'e' = the lag counts calendar days ("fortlaufend"), '%' = percent of the predecessor's duration. */
  unit?: 'e' | '%';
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

/** Something that held a task up ("Störung", "Behinderung"). Its days lengthen the task. */
export interface Stoerung {
  id: number;
  /** Day it was reported. */
  date: number;
  text: string;
  /** Working days the task is held up. */
  days: number;
  /** Who caused it, e.g. "Bauherr", "Vorunternehmer", "Witterung". */
  cause?: string;
  /** Reference of the letter, e.g. "Behinderungsanzeige Nr. 3". */
  ref?: string;
}

export type Rolle = 'Bauherr' | 'Planer' | 'Firma' | 'Behörde';
export const ROLLEN: Rolle[] = ['Bauherr', 'Planer', 'Firma', 'Behörde'];

/** Why a task starts where it starts; filled by the scheduler for the inspector. */
export type Reason = 'projectStart' | 'link' | 'constraint' | 'actual' | 'manual' | 'alap' | 'calcOff' | 'children' | 'projectFinish';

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

export type DurUnit = 'min' | 'h' | 'd' | 'w' | 'mo';

/** Where a text can stand at a bar. */
export type BarTextPos = 'left' | 'right' | 'top' | 'bottom' | 'inside';
/** Field keys of the table (see ui/fields.ts), e.g. 'name', 'resources', 'finish'. */
export type BarTexts = Partial<Record<BarTextPos, string>>;

/** Own look of one bar; wins over the styles of the chart. */
export interface BarFormat {
  color?: string;
  shape?: BarShape;
  texts?: BarTexts;
}

export type BarShape = 'bar' | 'thin' | 'frame' | 'hatch';
/** The kinds of bars that have a style of their own. */
export type BarKind = 'normal' | 'critical' | 'milestone' | 'summary' | 'manual' | 'slack' | 'deadline';
export interface BarStyle {
  color?: string;
  shape?: BarShape;
}
export type ScaleUnit = 'year' | 'half' | 'quarter' | 'month' | 'week' | 'day';
export type TextKind = 'normal' | 'summary' | 'milestone' | 'critical';
export interface TextStyle {
  bold?: boolean;
  italic?: boolean;
  color?: string;
}

/** "Format" of the Gantt chart; everything optional, missing means the built-in look. */
export interface ChartFormat {
  styles?: Partial<Record<BarKind, BarStyle>>;
  /** What is drawn besides the bars; slack is off, deadlines and progress are on when not set. */
  show?: { slack?: boolean; deadlines?: boolean; progress?: boolean };
  texts?: BarTexts;
  textStyles?: Partial<Record<TextKind, TextStyle>>;
  /** px; 30 when not set */
  rowHeight?: number;
  /** px; 13 when not set */
  fontSize?: number;
  /** Rows of the time scale from top to bottom, one to three; chosen by the zoom when not set. */
  tiers?: ScaleUnit[];
  /** Days that are free in the project calendar take no room in the chart. */
  hideNonWorking?: boolean;
  /** Free days are not shaded. */
  noShade?: boolean;
  grid?: { rows?: boolean; vertical?: 'auto' | 'none' | ScaleUnit; today?: boolean };
  links?: 'angled' | 'straight' | 'none';
}

/** Something drawn onto the chart: anchored to a date and a row offset in px. */
export interface Drawing {
  id: number;
  kind: 'text' | 'arrow' | 'box';
  /** day number (fractions allowed) and px from the top of the chart */
  day: number;
  y: number;
  /** size: days wide and px high; for an arrow the vector to its head */
  w: number;
  h: number;
  text?: string;
  color?: string;
}

export interface Task {
  /** Stable unique id (MS Project: UID). The visible number is the row position. */
  id: number;
  name: string;
  /** Outline level, 1 = top. A task is a summary when the next task has a higher level. */
  level: number;
  /** Working days of the task's calendar; fractions are hours and minutes. 0 = milestone. Computed for summaries. */
  duration: number;
  /** Unit the duration is shown in; days when not set. */
  durUnit?: DurUnit;
  /** Manually scheduled: start is kept as entered, links do not move the task. */
  manual: boolean;
  /** Day numbers (days since 1970-01-01). Computed unless `manual`. `finish` is the last working day. */
  start: number;
  finish: number;
  constraint: ConstraintType;
  constraintDate?: number;
  /** Clock time that goes with the constraint date, in minutes of the day. */
  constraintTime?: number;
  deadline?: number;
  /** Shown on the "Zeitachse". */
  timeline?: boolean;
  /** Own look of this task's bar. */
  bar?: BarFormat;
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
  /** "Fortlaufende Dauer": the duration counts calendar days, e.g. drying time over the weekend. */
  elapsed?: boolean;
  /** The duration is an estimate, shown as "5 Tage?". */
  estimated?: boolean;
  /** Id of one of the plan's calendars; without it the project calendar applies. */
  calendar?: string;
  /** Last day of work once the task is done. */
  actualFinish?: number;
  stoerungen?: Stoerung[];
  /** Contract date; 'strafe' = with a contractual penalty. */
  vertrag?: 'termin' | 'strafe';
  /** Who has to act, and their name. */
  rolle?: Rolle;
  beteiligter?: string;
  /** Three-point estimate in working days, for the schedule risk; `duration` is the likely value. */
  optimistic?: number;
  pessimistic?: number;
  /** A decision the client has to take (also sampling, "Bemusterung"). */
  entscheidung?: boolean;
  /** Work that stops in bad weather. */
  wetter?: boolean;
  /** Amount in Euro that falls due over the task, for the cash-flow plan. */
  cost?: number;

  /** On the summary of an inserted plan: the file it comes from, so that it can be read again. */
  sub?: { name: string; path?: string; read?: string };
  /** Id the task has in the file of its inserted plan. */
  subId?: number;

  // ---- computed by the scheduler ----
  summary?: boolean;
  critical?: boolean;
  /** Total slack in working days. */
  slack?: number;
  /** Working days the task can slip without moving any successor. */
  freeSlack?: number;
  /** Working days between early and late start, and between early and late finish. */
  startSlack?: number;
  finishSlack?: number;
  lateStart?: number;
  lateFinish?: number;
  /** Ids of the predecessors that decide the start. */
  drivers?: number[];
  reason?: Reason;
  /** A manually planned task that starts before its links allow: the text says so, `suggest` is the earliest start. */
  warn?: string;
  suggest?: number;
  wbs?: string;
  /** Clock times of start and finish in minutes of the day (480 = 08:00). For a manual task `startTime` is kept as entered. */
  startTime?: number;
  finishTime?: number;
  /** Milestone sits at the end of its day (driven by a finish), not at the start. */
  msEnd?: boolean;
}

export interface CalendarException {
  from: number;
  to: number;
  name: string;
  working: boolean;
  /** Comes back every year on the same days (e.g. winter break). */
  yearly?: boolean;
}

/** A further calendar of the plan, e.g. a six-day week for the shell construction. */
export interface NamedCalendar {
  id: string;
  name: string;
  def: CalendarDef;
}

export interface CalendarDef {
  /** Index 0 = Sunday … 6 = Saturday. */
  workWeek: boolean[];
  /** German state code (BE, BY, …) for automatic public holidays, or '' for none. */
  bundesland: string;
  exceptions: CalendarException[];
  /** Working hours of every working day as [from, to] in minutes of the day; 08:00–12:00 and 13:00–17:00 when not set. */
  hours?: [number, number][];
}

export type ResourceType = 'work' | 'material' | 'cost';

/** A row of the resource table. Tasks name their resources in `Task.resources`, e.g. "Müller[50%]; Beton[20 m³]". */
export interface Resource {
  id: number;
  name: string;
  /** work: people and machines; material: by quantity; cost: an amount per assignment */
  type: ResourceType;
  initials?: string;
  group?: string;
  /** Capacity, 1 = one person full time; work resources only. */
  maxUnits?: number;
  /** Euro per hour (work) or per unit (material). */
  rate?: number;
  /** Euro each time the resource is assigned. */
  perUse?: number;
  /** Label of the unit of a material, e.g. "m³". */
  unit?: string;
  notes?: string;
}

export interface Gewerk {
  name: string;
  color: string;
  /** Cost group after DIN 276, e.g. "330". */
  kg?: string;
  firma?: string;
  /** Cost tracking in Euro: approved budget, contract sum, invoiced so far, and an own forecast. */
  budget?: number;
  vergabe?: number;
  abgerechnet?: number;
  prognose?: number;
}

/** A promise for one week of the site meeting ("Last Planner"): who does what, and whether it was kept. */
export interface Zusage {
  id: number;
  /** Day number of the Monday of its week. */
  week: number;
  taskId?: number;
  text: string;
  wer: string;
  done?: boolean;
  /** Why it was not kept. */
  grund?: string;
}

/** A saved schedule state (Terminstand) to compare against or to restore. */
export interface Terminstand {
  id: number;
  name: string;
  created: string;
  tasks: Task[];
  /** The resource table as it was. */
  resources?: Resource[];
  start: number;
  comment?: string;
  /** Why it was saved, e.g. "Monatsbericht 03/2027". */
  anlass?: string;
  /** Who released it and when, e.g. the client. */
  freigabeDurch?: string;
  freigabeAm?: number;
}

export interface Project {
  name: string;
  /** Project start as day number. */
  start: number;
  /** Clock time of the project start in minutes of the day; the start of the working day when not set. */
  startTime?: number;
  calendar: CalendarDef;
  tasks: Task[];
  gewerke: Gewerk[];
  terminstaende: Terminstand[];
  customFields?: CustomField[];
  /** The resource table. */
  resources?: Resource[];
  zusagen?: Zusage[];
  /** Expected days of bad weather per month, January first; an assumption of the planner. */
  wetterTage?: number[];
  /** Fee plan: total fee in Euro and the share of each Leistungsphase in percent (index = LPH). */
  honorar?: { summe: number; anteile: number[] };
  /** Approved budget in Euro, to compare the cost of the plan with. */
  budget?: number;
  calendars?: NamedCalendar[];
  /** Schedule backwards from `finish`: every task lies as late as possible. */
  fromFinish?: boolean;
  finish?: number;
  /** Tasks with this much total slack or less are critical (working days, default 0). */
  criticalSlack?: number;
  /** Every chain of tasks gets its own critical path. */
  multiCritical?: boolean;
  /** Automatic calculation is off: tasks stay where they are until "Jetzt berechnen". */
  calcOff?: boolean;
  /** Day up to which progress has been reported. */
  statusDate?: number;
  /** Show clock times with start and finish. */
  showTime?: boolean;
  /** Areas as a tree, one path per entry: "Haus A", "Haus A / EG". */
  bereiche?: string[];
  /** "Seite einrichten" as last used for this plan. */
  print?: import('../print/model').PrintSettings;
  /** Look of the Gantt chart and what is drawn onto it. */
  format?: ChartFormat;
  drawings?: Drawing[];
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
