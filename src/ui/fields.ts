import { formatAssign, hoursText, parseAssign, syncResources, totalsOf } from '../core/resources';
import { customField, customText, parseCustom, setCustom } from '../core/custom';
import { taskCal } from '../core/calendar';
import { fmt, fmtDateTime, fmtDuration, fmtLong, parseDate, parseDateTime, parseDuration, parseDurationEx } from '../core/dates';
import { formatPreds, formatSuccs, parsePreds, setActual, setDuration, setFinish, setPercent, setStart, updateTask } from '../core/ops';
import { pauseDays, stoerDays } from '../core/scheduler';
import type { Project, Task } from '../core/types';
import { CONSTRAINT_DE, ROLLEN } from '../core/types';
import { DEFAULT_COLUMNS, type ColState } from '../store';

export interface Field {
  title: string;
  width: number;
  align?: 'right' | 'center';
  hint?: string;
  editable?: boolean;
}

/** Every column the table can show. */
export const FIELDS: Record<string, Field> = {
  info: { title: 'ⓘ', width: 46, align: 'center', hint: 'Indikatoren' },
  mode: { title: 'Modus', width: 52, align: 'center', hint: 'Vorgangsmodus: automatisch oder manuell geplant (Klick wechselt)' },
  name: { title: 'Vorgangsname', width: 290, editable: true },
  duration: { title: 'Dauer', width: 78, editable: true },
  start: { title: 'Anfang', width: 98, editable: true },
  finish: { title: 'Ende', width: 98, editable: true },
  preds: { title: 'Vorgänger', width: 96, editable: true, hint: 'z. B. 3 oder 3AA+2t (EA, AA, EE, AE)' },
  succs: { title: 'Nachfolger', width: 96 },
  resources: { title: 'Ressourcennamen', width: 140, editable: true },
  percent: { title: '% Abg.', width: 60, align: 'right', editable: true },
  lph: { title: 'LPH', width: 48, align: 'center', editable: true, hint: 'HOAI-Leistungsphase 0–9' },
  gewerk: { title: 'Gewerk', width: 130, editable: true },
  bereich: { title: 'Bereich', width: 120, editable: true },
  wbs: { title: 'PSP-Code', width: 76 },
  level: { title: 'Gliederungsebene', width: 70, align: 'right' },
  priority: { title: 'Priorität', width: 76, align: 'right', editable: true, hint: 'Priorität 0–1000, Standard 500' },
  created: { title: 'Erstellt am', width: 98 },
  pause: { title: 'Unterbrechung', width: 100, align: 'right', hint: 'Arbeitstage, die der Vorgang unterbrochen ist' },
  slack: { title: 'Gesamtpuffer', width: 96, align: 'right' },
  freeSlack: { title: 'Freier Puffer', width: 96, align: 'right' },
  lateStart: { title: 'Spätester Anfang', width: 118 },
  lateFinish: { title: 'Spätestes Ende', width: 118 },
  constraint: { title: 'Einschränkungsart', width: 170 },
  constraintDate: { title: 'Einschränkungstermin', width: 140 },
  deadline: { title: 'Stichtag', width: 98, editable: true },
  notes: { title: 'Notizen', width: 200, editable: true },
  link: { title: 'Hyperlink', width: 180, editable: true },
  baseStart: { title: 'Anfang (Terminstand)', width: 140, hint: 'Anfang im gewählten Terminstand' },
  baseFinish: { title: 'Ende (Terminstand)', width: 130, hint: 'Ende im gewählten Terminstand' },
  variance: { title: 'Abw. Ende', width: 80, align: 'right', hint: 'Abweichung des Endes zum gewählten Terminstand in Arbeitstagen' },
  varianceStart: { title: 'Abw. Anfang', width: 86, align: 'right', hint: 'Abweichung des Anfangs zum gewählten Terminstand in Arbeitstagen' },
  startSlack: { title: 'Anfangspuffer', width: 100, align: 'right', hint: 'Arbeitstage zwischen frühestem und spätestem Anfang' },
  finishSlack: { title: 'Endpuffer', width: 90, align: 'right', hint: 'Arbeitstage zwischen frühestem und spätestem Ende' },
  drivers: { title: 'Steuernde Vorgänger', width: 130, hint: 'Vorgänger, die den Anfang bestimmen' },
  warn: { title: 'Warnung', width: 260, hint: 'Hinweis der Terminberechnung, z. B. bei manuell geplanten Vorgängen' },
  calendar: { title: 'Vorgangskalender', width: 130, editable: true, hint: 'Name eines Kalenders des Plans; leer = Projektkalender' },
  actualStart: { title: 'Akt. Anfang', width: 98, editable: true, hint: 'Tatsächlicher Anfang' },
  actualFinish: { title: 'Akt. Ende', width: 98, editable: true, hint: 'Tatsächliches Ende; schließt den Vorgang ab' },
  actualDuration: { title: 'Akt. Dauer', width: 86, align: 'right', hint: 'Bereits geleistete Arbeitstage' },
  optimistic: { title: 'Dauer optimistisch', width: 124, align: 'right', editable: true, hint: 'Kürzeste Dauer in Arbeitstagen, für das Terminrisiko; leer = keine Schätzung' },
  pessimistic: { title: 'Dauer pessimistisch', width: 128, align: 'right', editable: true, hint: 'Längste Dauer in Arbeitstagen, für das Terminrisiko; leer = keine Schätzung' },
  remaining: { title: 'Verbl. Dauer', width: 90, align: 'right', editable: true, hint: 'Verbleibende Arbeitstage' },
  stoerung: { title: 'Störungen', width: 86, align: 'right', hint: 'Arbeitstage, um die Störungen und Behinderungen den Vorgang verlängern' },
  vertrag: { title: 'Vertragstermin', width: 116, editable: true, hint: 'leer, „Vertragstermin“ oder „Vertragsstrafe“' },
  rolle: { title: 'Rolle', width: 90, editable: true, hint: 'Bauherr, Planer, Firma oder Behörde' },
  beteiligter: { title: 'Beteiligter', width: 140, editable: true },
  entscheidung: { title: 'Entscheidung Bauherr', width: 140, editable: true, hint: 'Ja, wenn der Bauherr hier entscheiden oder bemustern muss; erscheint in der Entscheidungsliste' },
  cost: { title: 'Feste Kosten', width: 100, align: 'right', editable: true, hint: 'Fester Betrag in Euro, zusätzlich zu den Kosten der Ressourcen' },
  totalCost: { title: 'Kosten', width: 104, align: 'right', hint: 'Feste Kosten plus Kosten der Ressourcen; bei Sammelvorgängen die Summe' },
  resCost: { title: 'Ressourcenkosten', width: 120, align: 'right', hint: 'Arbeit × Kostensatz, Material × Preis, Kosten je Einsatz' },
  work: { title: 'Arbeit', width: 90, align: 'right', hint: 'Stunden aller zugeordneten Ressourcen' },
  wetter: { title: 'Witterungsabhängig', width: 130, align: 'center', editable: true, hint: 'Ja oder leer: Arbeit, die bei Schlechtwetter ruht' },
  kg: { title: 'Kostengruppe', width: 100, hint: 'Kostengruppe nach DIN 276 des Gewerks' },
  firma: { title: 'Firma', width: 140, hint: 'Firma des Gewerks' },
};

export const VERTRAG_DE = { termin: 'Vertragstermin', strafe: 'Vertragsstrafe' } as const;
export const euro = (n: number | undefined) => (n === undefined ? '' : `${n.toLocaleString('de-DE', { maximumFractionDigits: 2 })} €`);
/** Working days already done, from the progress. */
export const actualDuration = (t: Task) => Math.round(t.duration * t.percent) / 100;
/** The duration as the task shows it: in its own unit, hours counted in its own calendar. */
export const durText = (p: Project, t: Task) =>
  fmtDuration(t.duration, !t.summary && !!t.elapsed, !t.summary && !!t.estimated, t.summary ? undefined : t.durUnit, taskCal(p, t).perDay);

const cols = (...keys: string[]): ColState[] => keys.map((key) => ({ key, width: FIELDS[key].width }));

/** Ready-made column sets, as the "Tabellen" of MS Project. */
export const TABLES: [string, ColState[]][] = [
  ['Eingabe', DEFAULT_COLUMNS],
  ['Bau', cols('info', 'name', 'lph', 'gewerk', 'bereich', 'duration', 'start', 'finish', 'preds')],
  ['Berechnete Termine', cols('name', 'start', 'finish', 'lateStart', 'lateFinish', 'freeSlack', 'slack')],
  ['Überwachung', cols('info', 'name', 'percent', 'start', 'finish', 'baseStart', 'baseFinish', 'varianceStart', 'variance')],
  ['Fortschritt', cols('info', 'name', 'percent', 'actualStart', 'actualFinish', 'actualDuration', 'remaining', 'duration', 'stoerung')],
  ['Vertrag und Beteiligte', cols('info', 'name', 'vertrag', 'rolle', 'beteiligter', 'gewerk', 'firma', 'start', 'finish', 'deadline')],
  ['Kosten', cols('name', 'gewerk', 'kg', 'firma', 'cost', 'resCost', 'totalCost', 'start', 'finish')],
  ['Arbeit', cols('name', 'resources', 'work', 'duration', 'start', 'finish', 'resCost')],
  ['Einschränkungen', cols('name', 'duration', 'constraint', 'constraintDate', 'deadline', 'start', 'finish')],
];

export const days = (n: number | undefined) => (n === undefined ? '' : `${String(n).replace('.', ',')} t`);

export function display(t: Task, key: string, p: Project): string {
  switch (key) {
    case 'name': return t.name;
    case 'duration': return durText(p, t);
    case 'startSlack': return days(t.startSlack);
    case 'finishSlack': return days(t.finishSlack);
    case 'drivers': return (t.drivers ?? []).map((id) => p.tasks.findIndex((x) => x.id === id) + 1).filter(Boolean).join(';');
    case 'warn': return t.warn ?? '';
    case 'calendar': return t.summary ? '' : (p.calendars?.find((c) => c.id === t.calendar)?.name ?? '');
    case 'actualStart': return t.summary ? '' : fmt(t.actualStart);
    case 'actualFinish': return t.summary ? '' : fmt(t.actualFinish);
    case 'actualDuration': return t.summary ? '' : days(actualDuration(t));
    case 'remaining': return t.summary ? '' : days(t.duration - actualDuration(t));
    case 'stoerung': return stoerDays(t) ? days(stoerDays(t)) : '';
    case 'vertrag': return t.vertrag ? VERTRAG_DE[t.vertrag] : '';
    case 'rolle': return t.rolle ?? '';
    case 'wetter': return t.wetter ? 'Ja' : '';
    case 'beteiligter': return t.beteiligter ?? '';
    case 'entscheidung': return t.entscheidung ? 'Ja' : '';
    case 'cost': return euro(t.cost);
    case 'optimistic': return t.summary ? '' : days(t.optimistic);
    case 'pessimistic': return t.summary ? '' : days(t.pessimistic);
    case 'totalCost': { const x = totalsOf(p).get(t.id); return x && x.total ? euro(x.total) : ''; }
    case 'resCost': { const x = totalsOf(p).get(t.id); return x && x.resCost ? euro(x.resCost) : ''; }
    case 'work': { const x = totalsOf(p).get(t.id); return x && x.work ? hoursText(x.work) : ''; }
    case 'kg': return p.gewerke.find((g) => g.name === t.gewerk)?.kg ?? '';
    case 'firma': return p.gewerke.find((g) => g.name === t.gewerk)?.firma ?? '';
    case 'start': return p.showTime ? fmtDateTime(t.start, t.startTime) : fmt(t.start);
    case 'finish': return p.showTime ? fmtDateTime(t.finish, t.finishTime) : fmt(t.finish);
    case 'preds': return formatPreds(t, p.tasks);
    case 'succs': return formatSuccs(t, p.tasks);
    case 'resources': return t.resources;
    case 'lph': return t.lph === undefined ? '' : String(t.lph);
    case 'gewerk': return t.gewerk ?? '';
    case 'bereich': return t.bereich ?? '';
    case 'percent': return `${t.percent}%`;
    case 'wbs': return t.wbs ?? '';
    case 'level': return String(t.level);
    case 'priority': return String(t.priority ?? 500);
    case 'created': return fmt(t.created);
    case 'pause': return t.summary || !pauseDays(t) ? '' : days(pauseDays(t));
    case 'slack': return days(t.slack);
    case 'freeSlack': return days(t.freeSlack);
    case 'lateStart': return fmt(t.lateStart);
    case 'lateFinish': return fmt(t.lateFinish);
    case 'constraint': return t.summary ? '' : CONSTRAINT_DE[t.constraint];
    case 'constraintDate': return t.summary || t.constraint === 'ASAP' || t.constraint === 'ALAP' ? '' : fmtDateTime(t.constraintDate, t.constraintTime);
    case 'deadline': return fmt(t.deadline);
    case 'notes': return t.notes;
    case 'link': return t.link ?? '';
    default: {
      const f = customField(p, key);
      return f ? customText(f, t.custom?.[f.id]) : '';
    }
  }
}

export function editText(t: Task, key: string, p: Project): string {
  if (key === 'start') return fmtLong(t.start);
  if (key === 'finish') return fmtLong(t.finish);
  if (key === 'deadline') return t.deadline === undefined ? '' : fmtLong(t.deadline);
  if (key === 'duration') return `${t.duration}${t.elapsed ? 'ft' : 't'}${t.estimated ? '?' : ''}`;
  if (key === 'actualStart') return t.actualStart === undefined ? '' : fmtLong(t.actualStart);
  if (key === 'actualFinish') return t.actualFinish === undefined ? '' : fmtLong(t.actualFinish);
  if (key === 'remaining') return `${t.duration - actualDuration(t)}t`;
  if (key === 'optimistic' || key === 'pessimistic') return t[key] === undefined ? '' : `${String(t[key]).replace('.', ',')}t`;
  if (key === 'cost') return t.cost === undefined ? '' : String(t.cost).replace('.', ',');
  if (key === 'percent') return String(t.percent);
  const f = customField(p, key);
  if (f) return customText(f, t.custom?.[f.id], true);
  return display(t, key, p);
}

/** Applies typed text to a cell. Returns the new project or an error message. */
export function commitCell(p: Project, id: number, key: string, raw: string): Project | string {
  const t = p.tasks.find((x) => x.id === id);
  if (!t) return p;
  const text = raw.trim();
  switch (key) {
    case 'name':
      return updateTask(p, id, { name: text });
    case 'duration': {
      if (t.summary) return 'Die Dauer eines Sammelvorgangs ergibt sich aus seinen Teilvorgängen.';
      const d = parseDurationEx(text, taskCal(p, t).perDay);
      if (!d) return 'Dauer nicht lesbar. Beispiele: 5t, 2w, 1mo, 4h, 30min, 3ft (fortlaufend), 5t? (geschätzt), 0 für einen Meilenstein.';
      const next = setDuration(p, id, d.days);
      const unit = d.unit === 'd' ? undefined : d.unit;
      return !!t.elapsed === d.elapsed && !!t.estimated === d.estimated && t.durUnit === unit
        ? next
        : updateTask(next, id, { elapsed: d.elapsed || undefined, estimated: d.estimated || undefined, durUnit: unit });
    }
    case 'actualStart':
    case 'actualFinish': {
      if (t.summary) return 'Die Termine eines Sammelvorgangs ergeben sich aus seinen Teilvorgängen.';
      if (text === '') return setActual(p, id, { [key]: null });
      const d = parseDate(text);
      return d === undefined ? 'Datum nicht lesbar. Beispiel: 14.12.2026' : setActual(p, id, { [key]: d });
    }
    case 'remaining': {
      if (t.summary) return 'Die Dauer eines Sammelvorgangs ergibt sich aus seinen Teilvorgängen.';
      const d = parseDuration(text);
      if (d === undefined) return 'Dauer nicht lesbar. Beispiel: 5t';
      // the days already done stay; the rest is what was typed
      const done = actualDuration(t);
      const total = done + d;
      const next = setDuration(p, id, total);
      return setPercent(next, [id], total ? Math.round((done / total) * 100) : 100);
    }
    case 'calendar': {
      if (text === '') return updateTask(p, id, { calendar: undefined });
      const c = p.calendars?.find((x) => x.name.toLowerCase() === text.toLowerCase());
      return c ? updateTask(p, id, { calendar: c.id }) : `Einen Kalender „${text}“ gibt es nicht. Vorhanden: ${(p.calendars ?? []).map((x) => x.name).join(', ') || 'nur der Projektkalender'}.`;
    }
    case 'vertrag': {
      const v = text.toLowerCase();
      if (v === '' || v === 'nein') return updateTask(p, id, { vertrag: undefined });
      return updateTask(p, id, { vertrag: v.includes('straf') || v.includes('pön') ? 'strafe' : 'termin' });
    }
    case 'wetter':
      return updateTask(p, id, { wetter: /^(ja|j|x|1|wahr|true)$/i.test(text.trim()) || undefined });
    case 'rolle': {
      if (text === '') return updateTask(p, id, { rolle: undefined });
      const r = ROLLEN.find((x) => x.toLowerCase().startsWith(text.toLowerCase()));
      return r ? updateTask(p, id, { rolle: r }) : `Rolle: ${ROLLEN.join(', ')}.`;
    }
    case 'beteiligter':
      return updateTask(p, id, { beteiligter: text || undefined });
    case 'entscheidung': {
      const v = text.trim().toLowerCase();
      if (['', 'nein', 'n', '0', '-'].includes(v)) return updateTask(p, id, { entscheidung: undefined });
      return ['ja', 'j', 'x', '1'].includes(v) ? updateTask(p, id, { entscheidung: true }) : 'Bitte „ja“ oder „nein“ eingeben.';
    }
    case 'optimistic':
    case 'pessimistic': {
      if (t.summary) return 'Die Dauer eines Sammelvorgangs ergibt sich aus seinen Teilvorgängen.';
      if (text === '') return updateTask(p, id, { [key]: undefined });
      const d = parseDuration(text);
      if (d === undefined || d < 0) return 'Dauer nicht lesbar. Beispiel: 5t';
      if (key === 'optimistic' && d > t.duration) return `Die optimistische Dauer kann nicht über der Dauer (${t.duration} t) liegen.`;
      if (key === 'pessimistic' && d < t.duration) return `Die pessimistische Dauer kann nicht unter der Dauer (${t.duration} t) liegen.`;
      return updateTask(p, id, { [key]: d });
    }
    case 'cost': {
      if (text === '') return updateTask(p, id, { cost: undefined });
      const n = parseFloat(text.replace(/[€\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
      return Number.isFinite(n) && n >= 0 ? updateTask(p, id, { cost: n }) : 'Betrag nicht lesbar. Beispiel: 125000 oder 125.000,50';
    }
    case 'start':
    case 'finish': {
      if (t.summary) return 'Die Termine eines Sammelvorgangs ergeben sich aus seinen Teilvorgängen.';
      const d = parseDateTime(text);
      if (d === undefined) return 'Datum nicht lesbar. Beispiele: 14.12.2026 oder 14.12.2026 13:00';
      return key === 'start' ? setStart(p, id, d.day, d.time) : setFinish(p, id, d.day, d.time);
    }
    case 'deadline': {
      if (text === '') return updateTask(p, id, { deadline: undefined });
      const d = parseDate(text);
      return d === undefined ? 'Datum nicht lesbar. Beispiel: 14.12.2026' : updateTask(p, id, { deadline: d });
    }
    case 'preds': {
      const links = parsePreds(text, p.tasks);
      if (!links) return 'Vorgänger nicht lesbar. Beispiele: 3 oder 3AA+2t;5 (EA, AA, EE, AE).';
      if (links.some((l) => l.pred === id)) return 'Ein Vorgang kann nicht sein eigener Vorgänger sein.';
      return updateTask(p, id, { preds: links });
    }
    case 'resources':
      // written back in one spelling; new names get a row in the resource table
      return syncResources(updateTask(p, id, { resources: formatAssign(parseAssign(text, p.resources), p.resources) }));
    case 'notes':
      return updateTask(p, id, { notes: text });
    case 'link':
      return updateTask(p, id, { link: text || undefined });
    case 'bereich':
      return updateTask(p, id, { bereich: text || undefined });
    case 'lph': {
      if (text === '') return updateTask(p, id, { lph: undefined });
      const n = +text;
      return Number.isInteger(n) && n >= 0 && n <= 9 ? updateTask(p, id, { lph: n }) : 'Leistungsphase: 0 bis 9.';
    }
    case 'gewerk': {
      const next = updateTask(p, id, { gewerk: text || undefined });
      if (text && !next.gewerke.some((g) => g.name === text)) return { ...next, gewerke: [...next.gewerke, { name: text, color: '#4f7fd9' }] };
      return next;
    }
    case 'priority': {
      if (text === '') return updateTask(p, id, { priority: undefined });
      const n = +text;
      return Number.isInteger(n) && n >= 0 && n <= 1000 ? updateTask(p, id, { priority: n === 500 ? undefined : n }) : 'Priorität: 0 bis 1000.';
    }
    case 'percent': {
      const n = parseFloat(text.replace('%', '').replace(',', '.'));
      return Number.isFinite(n) ? setPercent(p, [id], Math.min(100, Math.max(0, Math.round(n)))) : 'Zahl zwischen 0 und 100.';
    }
  }
  const f = customField(p, key);
  if (f) {
    const r = parseCustom(f, text);
    if ('error' in r) return r.error;
    return updateTask(p, id, { custom: setCustom(t, f.id, r.value).custom });
  }
  return p;
}

/** The definition of a column: a built-in field or one of the plan's own fields. */
export function fieldDef(key: string, p: Project): Field | undefined {
  if (FIELDS[key]) return FIELDS[key];
  const f = customField(p, key);
  if (!f) return undefined;
  return {
    title: f.name,
    width: f.type === 'flag' || f.type === 'light' ? 70 : 120,
    align: f.type === 'number' ? 'right' : f.type === 'flag' || f.type === 'light' ? 'center' : undefined,
    editable: true,
    hint: `Eigenes Feld (${f.type === 'list' ? `Auswahl: ${(f.options ?? []).join(', ')}` : f.type === 'light' ? 'Ampel: grün, gelb, rot' : f.type === 'flag' ? 'Ja/Nein' : f.type === 'date' ? 'Datum' : f.type === 'number' ? 'Zahl' : 'Text'})`,
  };
}

const DATE_KEYS = new Set(['start', 'finish', 'deadline', 'lateStart', 'lateFinish', 'created', 'constraintDate', 'actualStart', 'actualFinish']);
const NUM_KEYS = new Set(['duration', 'percent', 'slack', 'freeSlack', 'startSlack', 'finishSlack', 'lph', 'level', 'priority', 'pause', 'cost', 'totalCost', 'resCost', 'work', 'optimistic', 'pessimistic', 'remaining', 'actualDuration', 'stoerung']);

/** How a column compares: as a date, a number, or text. */
export function kindOf(key: string, p: Project): 'date' | 'number' | 'text' {
  if (DATE_KEYS.has(key)) return 'date';
  if (NUM_KEYS.has(key)) return 'number';
  const f = customField(p, key);
  return f?.type === 'date' ? 'date' : f?.type === 'number' ? 'number' : 'text';
}

/** The value of a date or number column; undefined when the task has none. */
export function numeric(t: Task, key: string, p: Project): number | undefined {
  switch (key) {
    case 'pause': return pauseDays(t);
    case 'totalCost': return totalsOf(p).get(t.id)?.total || undefined;
    case 'resCost': return totalsOf(p).get(t.id)?.resCost || undefined;
    case 'work': return totalsOf(p).get(t.id)?.work || undefined;
    case 'stoerung': return stoerDays(t);
    case 'actualDuration': return actualDuration(t);
    case 'remaining': return t.duration - actualDuration(t);
    case 'optimistic': return t.optimistic;
    case 'pessimistic': return t.pessimistic;
    case 'priority': return t.priority ?? 500;
    case 'constraintDate': return t.constraint === 'ASAP' || t.constraint === 'ALAP' ? undefined : t.constraintDate;
  }
  const f = customField(p, key);
  if (f) {
    const v = t.custom?.[f.id];
    return typeof v === 'number' ? v : undefined;
  }
  const v = (t as unknown as Record<string, unknown>)[key];
  return typeof v === 'number' ? v : undefined;
}

/** Reads text typed for a comparison with a date or number column. */
export function parseNumeric(key: string, p: Project, text: string): number | undefined {
  if (kindOf(key, p) === 'date') return parseDate(text);
  if (['duration', 'slack', 'freeSlack', 'startSlack', 'finishSlack', 'pause', 'remaining', 'actualDuration', 'stoerung', 'optimistic', 'pessimistic'].includes(key)) return parseDuration(text);
  const n = parseFloat(text.replace('%', '').replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
}


