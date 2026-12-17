import { getCal } from './calendar';
import { parseDate, parseDurationEx } from './dates';
import { blankTask, newProject, parsePreds } from './ops';
import { schedule } from './scheduler';
import type { Project, Task } from './types';
import type { Cell } from './xlsx';

/** Column headings a table from Excel may use, per field. Compared without case, dots and spaces. */
const HEADINGS: Record<string, string[]> = {
  nr: ['nr', 'id', 'nummer', 'pos', 'position'],
  name: ['vorgangsname', 'name', 'vorgang', 'bezeichnung', 'taskname', 'aufgabe', 'titel'],
  duration: ['dauer', 'duration', 'dauertage', 'tage', 'dauerarbeitstage'],
  start: ['anfang', 'start', 'beginn', 'anfangstermin'],
  finish: ['ende', 'finish', 'fertigstellung', 'endtermin', 'end'],
  preds: ['vorgänger', 'vorganger', 'predecessors'],
  resources: ['ressourcennamen', 'ressourcen', 'ressource', 'resourcenames', 'zuständig', 'verantwortlich'],
  percent: ['%abg', '%abgeschlossen', '%complete', 'fortschritt', 'abgeschlossen'],
  lph: ['lph', 'leistungsphase'],
  gewerk: ['gewerk'],
  bereich: ['bereich', 'bauabschnitt', 'bereichbauabschnitt'],
  notes: ['notizen', 'notiz', 'notes', 'bemerkung', 'bemerkungen'],
  level: ['gliederungsebene', 'ebene', 'outlinelevel', 'gliederung'],
  wbs: ['pspcode', 'psp', 'wbs', 'gliederungsnummer'],
  deadline: ['stichtag', 'deadline'],
};

const norm = (s: string) => s.toLowerCase().replace(/[\s._\-()/]/g, '');
const str = (c: Cell | undefined): string => (c === null || c === undefined ? '' : typeof c === 'object' ? '' : String(c)).trim();
const dateOf = (c: Cell | undefined): number | undefined => (c !== null && typeof c === 'object' ? c.day : typeof c === 'string' ? parseDate(c) : undefined);

export interface TableImport {
  project: Project;
  /** Fields that were recognised, for the message to the user. */
  fields: string[];
  /** Column headings nobody knew what to do with. */
  ignored: string[];
}

/**
 * Builds a plan from a table: the first row with a name column is the heading, every further row a task.
 * Start dates become "Anfang nicht früher als" unless the task has predecessors, as when MS Project imports Excel.
 */
export function importTable(rows: Cell[][], name: string): TableImport {
  const headRow = rows.findIndex((r) => r.some((c) => HEADINGS.name.includes(norm(str(c)))));
  if (headRow < 0) throw new Error('In der Tabelle wurde keine Spalte „Vorgangsname“ (oder „Name“) gefunden. Die erste Zeile muss die Spaltenüberschriften enthalten.');
  const col: Record<string, number> = {};
  const ignored: string[] = [];
  rows[headRow].forEach((c, i) => {
    const h = norm(str(c));
    if (!h) return;
    const key = Object.keys(HEADINGS).find((k) => HEADINGS[k].includes(h));
    if (key && col[key] === undefined) col[key] = i;
    else if (!key) ignored.push(str(c));
  });

  const p = newProject(name);
  const cal = getCal(p.calendar);
  const tasks: Task[] = [];
  const predText: string[] = [];
  const get = (r: Cell[], key: string) => (col[key] === undefined ? undefined : r[col[key]]);
  for (const r of rows.slice(headRow + 1)) {
    const title = str(get(r, 'name'));
    if (!title) continue;
    const t = blankTask(tasks.length + 1);
    t.name = title;
    const level = get(r, 'level');
    const wbs = str(get(r, 'wbs'));
    if (typeof level === 'number' || /^\d+$/.test(str(level))) t.level = Math.max(1, Math.round(+str(level)));
    else if (wbs) t.level = wbs.split('.').filter(Boolean).length || 1;
    else {
      // indentation with spaces, as when a table was copied out of a schedule
      const raw = get(r, 'name');
      const lead = typeof raw === 'string' ? /^\s*/.exec(raw)![0].length : 0;
      t.level = 1 + Math.floor(lead / 2);
    }
    const start = dateOf(get(r, 'start'));
    const finish = dateOf(get(r, 'finish'));
    const dur = get(r, 'duration');
    // "10 fTage?" from our own export keeps its continuous duration and the estimate mark
    const typed = typeof dur === 'number' ? undefined : parseDurationEx(str(dur).replace(/\s*f?Tag(e)?/i, (m) => (/f/i.test(m) ? 'ft' : 't')));
    const d = typeof dur === 'number' ? Math.max(0, Math.round(dur)) : typed?.days;
    if (typed?.elapsed) t.elapsed = true;
    if (typed?.estimated) t.estimated = true;
    if (typed && typed.unit !== 'd') t.durUnit = typed.unit;
    if (d !== undefined) t.duration = d;
    else if (start !== undefined && finish !== undefined) t.duration = Math.max(0, cal.workdaysBetween(start, finish));
    if (start !== undefined) {
      t.start = start;
      t.constraint = 'SNET';
      t.constraintDate = start;
    } else if (finish !== undefined && d !== undefined) {
      t.constraint = 'FNET';
      t.constraintDate = finish;
    }
    const pc = get(r, 'percent');
    const pct = typeof pc === 'number' ? (pc <= 1 && pc > 0 ? pc * 100 : pc) : parseFloat(str(pc).replace('%', '').replace(',', '.'));
    if (Number.isFinite(pct)) t.percent = Math.min(100, Math.max(0, Math.round(pct)));
    if (t.percent > 0 && start !== undefined) t.actualStart = start;
    t.resources = str(get(r, 'resources'));
    t.notes = str(get(r, 'notes'));
    const lph = str(get(r, 'lph')).replace(/^lph\s*/i, '');
    if (/^\d$/.test(lph)) t.lph = +lph;
    t.gewerk = str(get(r, 'gewerk')) || undefined;
    t.bereich = str(get(r, 'bereich')) || undefined;
    t.deadline = dateOf(get(r, 'deadline'));
    predText.push(str(get(r, 'preds')));
    tasks.push(t);
  }
  if (!tasks.length) throw new Error('Die Tabelle enthält unter den Überschriften keine Vorgänge.');
  // predecessors refer to row numbers, so they can only be read once all tasks exist
  tasks.forEach((t, i) => {
    const links = predText[i] ? parsePreds(predText[i], tasks) : [];
    if (links?.length) {
      t.preds = links.filter((l) => l.pred !== t.id);
      // a linked task follows its predecessors; the date in the table was their result
      if (t.constraint === 'SNET') {
        t.constraint = 'ASAP';
        t.constraintDate = undefined;
      }
    }
  });
  const starts = tasks.map((t) => t.constraintDate ?? t.start).filter((x) => x > 0);
  if (starts.length) p.start = Math.min(...starts);
  for (const t of tasks) if (!t.start) t.start = p.start;
  const known = new Set(p.gewerke.map((g) => g.name));
  for (const t of tasks) {
    if (t.gewerk && !known.has(t.gewerk)) {
      known.add(t.gewerk);
      p.gewerke.push({ name: t.gewerk, color: '#4f7fd9' });
    }
  }
  p.tasks = tasks;
  p.nextId = tasks.length + 1;
  return { project: schedule(p), fields: Object.keys(col).filter((k) => k !== 'nr'), ignored };
}
