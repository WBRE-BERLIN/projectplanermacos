import { fmt, fmtLong, parseDate } from './dates';
import type { CustomField, CustomType, CustomValue, Project, Task } from './types';

export const CUSTOM_TYPES: [CustomType, string][] = [
  ['text', 'Text'],
  ['number', 'Zahl'],
  ['date', 'Datum'],
  ['flag', 'Kennzeichen (Ja/Nein)'],
  ['list', 'Auswahlliste'],
  ['light', 'Ampel'],
];

export const LIGHTS: [string, string][] = [
  ['grün', '#34a372'],
  ['gelb', '#e0b020'],
  ['rot', '#d64545'],
];

/** Column key of a custom field. */
export const customKey = (id: string) => `cf:${id}`;

export function customField(p: Project, key: string): CustomField | undefined {
  return key.startsWith('cf:') ? p.customFields?.find((f) => f.id === key.slice(3)) : undefined;
}

export function customText(f: CustomField, v: CustomValue | undefined, long = false): string {
  if (v === undefined || v === '') return '';
  if (f.type === 'flag') return v ? 'Ja' : 'Nein';
  if (f.type === 'date') return typeof v === 'number' ? (long ? fmtLong(v) : fmt(v)) : '';
  if (f.type === 'number') return typeof v === 'number' ? String(v).replace('.', ',') : '';
  return String(v);
}

/** Reads typed text as a value of the field. `null` clears it; a string in `error` explains what is wrong. */
export function parseCustom(f: CustomField, raw: string): { value: CustomValue | null } | { error: string } {
  const text = raw.trim();
  if (text === '') return { value: null };
  switch (f.type) {
    case 'number': {
      const n = parseFloat(text.replace(/\./g, text.includes(',') ? '' : '.').replace(',', '.'));
      return Number.isFinite(n) ? { value: n } : { error: `${f.name}: Zahl erwartet.` };
    }
    case 'date': {
      const d = parseDate(text);
      return d === undefined ? { error: `${f.name}: Datum nicht lesbar. Beispiel: 14.12.2026` } : { value: d };
    }
    case 'flag': {
      const t = text.toLowerCase();
      if (['ja', 'j', 'x', '1', 'true', 'yes'].includes(t)) return { value: true };
      if (['nein', 'n', '0', 'false', 'no', '-'].includes(t)) return { value: null };
      return { error: `${f.name}: Ja oder Nein.` };
    }
    case 'light': {
      const t = text.toLowerCase();
      const hit = LIGHTS.find(([name]) => name.startsWith(t) || (t === 'gruen' && name === 'grün') || (t === 'gr' && name === 'grün'));
      // "g" alone is ambiguous; green is the usual first choice
      return hit ? { value: hit[0] } : { error: `${f.name}: grün, gelb oder rot.` };
    }
    case 'list': {
      const hit = (f.options ?? []).find((o) => o.toLowerCase() === text.toLowerCase());
      return hit ? { value: hit } : { error: `${f.name}: „${text}“ steht nicht in der Auswahlliste (${(f.options ?? []).join(', ')}).` };
    }
    default:
      return { value: text };
  }
}

export function setCustom(t: Task, id: string, value: CustomValue | null): Task {
  const custom = { ...(t.custom ?? {}) };
  if (value === null) delete custom[id];
  else custom[id] = value;
  return { ...t, custom: Object.keys(custom).length ? custom : undefined };
}

/** Saves the field list; values of removed fields go, values that no longer fit a changed type too. */
export function setCustomFields(p: Project, fields: CustomField[]): Project {
  const byId = new Map(fields.map((f) => [f.id, f]));
  const old = new Map((p.customFields ?? []).map((f) => [f.id, f]));
  const tasks = p.tasks.map((t) => {
    if (!t.custom) return t;
    const custom: Record<string, CustomValue> = {};
    for (const [id, v] of Object.entries(t.custom)) {
      const f = byId.get(id);
      if (!f) continue;
      if (old.get(id)?.type !== f.type) continue;
      if (f.type === 'list' && !(f.options ?? []).includes(String(v))) continue;
      custom[id] = v;
    }
    return { ...t, custom: Object.keys(custom).length ? custom : undefined };
  });
  return { ...p, tasks, customFields: fields.length ? fields : undefined };
}
