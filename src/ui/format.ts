import type { BarFormat, BarKind, BarShape, BarTextPos, BarTexts, ChartFormat, Project, ScaleUnit, Task, TextKind, TextStyle } from '../core/types';
import { display, fieldDef } from './fields';

export const ROW_DEFAULT = 30;
export const FONT_DEFAULT = 13;

export const KIND_DE: Record<BarKind, string> = {
  normal: 'Vorgang',
  critical: 'Kritischer Vorgang',
  milestone: 'Meilenstein',
  summary: 'Sammelvorgang',
  manual: 'Manuell geplant',
  slack: 'Puffer',
  deadline: 'Stichtag',
};

/** Built-in colours; `normal` only shows where neither Gewerk nor Leistungsphase gives one. */
export const KIND_COLOR: Record<BarKind, string> = {
  normal: '#4f7fd9',
  critical: '#d64545',
  milestone: '#1f2937',
  summary: '#374151',
  manual: '#0f766e',
  slack: '#7a8597',
  deadline: '#1f7a4d',
};

export const SHAPE_DE: Record<BarShape, string> = { bar: 'Balken', thin: 'Schmaler Balken', frame: 'Rahmen', hatch: 'Schraffiert' };
export const POS_DE: Record<BarTextPos, string> = { left: 'Links', right: 'Rechts', top: 'Oben', bottom: 'Unten', inside: 'Im Balken' };
export const POSITIONS: BarTextPos[] = ['left', 'right', 'top', 'bottom', 'inside'];
export const UNIT_DE: Record<ScaleUnit, string> = { year: 'Jahre', half: 'Halbjahre', quarter: 'Quartale', month: 'Monate', week: 'Wochen', day: 'Tage' };
export const UNITS: ScaleUnit[] = ['year', 'half', 'quarter', 'month', 'week', 'day'];
export const TEXT_DE: Record<TextKind, string> = { normal: 'Vorgänge', summary: 'Sammelvorgänge', milestone: 'Meilensteine', critical: 'Kritische Vorgänge' };
/** Fields offered as bar text. */
export const TEXT_FIELDS = ['name', 'resources', 'start', 'finish', 'duration', 'percent', 'gewerk', 'lph', 'bereich', 'slack', 'notes', 'wbs'];

export const rowHeight = (p: Project) => Math.min(60, Math.max(20, p.format?.rowHeight ?? ROW_DEFAULT));
export const fontSize = (p: Project) => Math.min(18, Math.max(10, p.format?.fontSize ?? FONT_DEFAULT));

export function kindColor(p: Project, kind: BarKind): string | undefined {
  return p.format?.styles?.[kind]?.color;
}

/** The texts at a bar: the task's own, else the chart's, else resources on the right as always. */
export function barTexts(p: Project, t: Task): BarTexts {
  return t.bar?.texts ?? p.format?.texts ?? (t.summary ? {} : { right: 'resources' });
}

export function barTextValue(p: Project, t: Task, key: string | undefined): string {
  if (!key || !fieldDef(key, p)) return '';
  return display(t, key, p);
}

export function shapeOf(p: Project, t: Task, critical: boolean): BarShape {
  return t.bar?.shape ?? (critical ? p.format?.styles?.critical?.shape : undefined) ?? (t.manual ? p.format?.styles?.manual?.shape : undefined) ?? p.format?.styles?.normal?.shape ?? 'bar';
}

export function textStyleOf(p: Project, t: Task, critical: boolean): React.CSSProperties | undefined {
  const ts = p.format?.textStyles;
  if (!ts) return undefined;
  const kinds: TextKind[] = ['normal'];
  if (t.summary) kinds.push('summary');
  else if (t.duration === 0) kinds.push('milestone');
  if (critical && !t.summary) kinds.push('critical');
  const s: TextStyle = {};
  for (const k of kinds) Object.assign(s, clean(ts[k]));
  if (!Object.keys(s).length) return undefined;
  return { fontWeight: s.bold === undefined ? undefined : s.bold ? 700 : 400, fontStyle: s.italic ? 'italic' : undefined, color: s.color };
}

function clean<T extends object>(o: T | undefined): Partial<T> {
  const out: Partial<T> = {};
  if (o) for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== '') (out as Record<string, unknown>)[k] = v;
  return out;
}

/** Drops everything that is empty, so that an untouched format stays `undefined` in the file. */
export function tidyFormat(f: ChartFormat): ChartFormat | undefined {
  const deep = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.length ? v : undefined;
    if (v && typeof v === 'object') {
      const o: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) {
        const d = deep(x);
        if (d !== undefined && d !== '') o[k] = d;
      }
      return Object.keys(o).length ? o : undefined;
    }
    return v;
  };
  return deep(f) as ChartFormat | undefined;
}

export function tidyBar(b: BarFormat): BarFormat | undefined {
  return tidyFormat(b as ChartFormat) as BarFormat | undefined;
}
