import { useEffect, useRef, useState } from 'react';
import { fmt, fmtDuration, fmtLong, parseDate, parseDuration } from '../core/dates';
import {
  appendTask, deleteTasks, formatPreds, formatSuccs, indent, insertTask, parsePreds, setDuration, setFinish, setPercent, setStart, updateTask,
} from '../core/ops';
import { projectFinish } from '../core/scheduler';
import type { Project, Task } from '../core/types';
import { CONSTRAINT_DE } from '../core/types';
import { apply, DEFAULT_COLUMNS, getState, set, setColumns, useApp, type ColState, type MenuItem } from '../store';
import { actions, taskMenu } from './actions';
import type { Row } from './rows';

export const ROW_H = 30;
export const BLANK_ROWS = 25;
export const ID_W = 40;

interface Field {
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
};

const cols = (...keys: string[]): ColState[] => keys.map((key) => ({ key, width: FIELDS[key].width }));

/** Ready-made column sets, as the "Tabellen" of MS Project. */
export const TABLES: [string, ColState[]][] = [
  ['Eingabe', DEFAULT_COLUMNS],
  ['Bau', cols('info', 'name', 'lph', 'gewerk', 'bereich', 'duration', 'start', 'finish', 'preds')],
  ['Berechnete Termine', cols('name', 'start', 'finish', 'lateStart', 'lateFinish', 'freeSlack', 'slack')],
  ['Überwachung', cols('info', 'name', 'percent', 'start', 'finish', 'baseStart', 'baseFinish', 'variance')],
  ['Einschränkungen', cols('name', 'duration', 'constraint', 'constraintDate', 'deadline', 'start', 'finish')],
];

const days = (n: number | undefined) => (n === undefined ? '' : `${n} t`);

function display(t: Task, key: string, p: Project): string {
  switch (key) {
    case 'name': return t.name;
    case 'duration': return fmtDuration(t.duration);
    case 'start': return fmt(t.start);
    case 'finish': return fmt(t.finish);
    case 'preds': return formatPreds(t, p.tasks);
    case 'succs': return formatSuccs(t, p.tasks);
    case 'resources': return t.resources;
    case 'lph': return t.lph === undefined ? '' : String(t.lph);
    case 'gewerk': return t.gewerk ?? '';
    case 'bereich': return t.bereich ?? '';
    case 'percent': return `${t.percent}%`;
    case 'wbs': return t.wbs ?? '';
    case 'slack': return days(t.slack);
    case 'freeSlack': return days(t.freeSlack);
    case 'lateStart': return fmt(t.lateStart);
    case 'lateFinish': return fmt(t.lateFinish);
    case 'constraint': return t.summary ? '' : CONSTRAINT_DE[t.constraint];
    case 'constraintDate': return t.summary || t.constraint === 'ASAP' || t.constraint === 'ALAP' ? '' : fmt(t.constraintDate);
    case 'deadline': return fmt(t.deadline);
    case 'notes': return t.notes;
    case 'link': return t.link ?? '';
    default: return '';
  }
}

function editText(t: Task, key: string, p: Project): string {
  if (key === 'start') return fmtLong(t.start);
  if (key === 'finish') return fmtLong(t.finish);
  if (key === 'deadline') return t.deadline === undefined ? '' : fmtLong(t.deadline);
  if (key === 'duration') return `${t.duration}t`;
  if (key === 'percent') return String(t.percent);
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
      const d = parseDuration(text);
      return d === undefined ? 'Dauer nicht lesbar. Beispiele: 5t, 2w, 1mo, 0 für einen Meilenstein.' : setDuration(p, id, d);
    }
    case 'start':
    case 'finish': {
      if (t.summary) return 'Die Termine eines Sammelvorgangs ergeben sich aus seinen Teilvorgängen.';
      const d = parseDate(text);
      if (d === undefined) return 'Datum nicht lesbar. Beispiel: 14.12.2026';
      return key === 'start' ? setStart(p, id, d) : setFinish(p, id, d);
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
      return updateTask(p, id, { resources: text });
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
    case 'percent': {
      const n = parseFloat(text.replace('%', '').replace(',', '.'));
      return Number.isFinite(n) ? setPercent(p, [id], Math.min(100, Math.max(0, Math.round(n)))) : 'Zahl zwischen 0 und 100.';
    }
  }
  return p;
}

function Indicators({ t }: { t: Task }) {
  const items: [string, string, string][] = [];
  if (t.inactive) items.push(['⊘', 'Inaktiv: bleibt im Plan, rechnet aber nicht mit', 'off']);
  if (t.percent >= 100) items.push(['✓', 'Abgeschlossen', 'ok']);
  else if (t.actualStart !== undefined && !t.summary) items.push(['▸', `Begonnen am ${fmt(t.actualStart)}; der Anfang folgt den Verknüpfungen nicht mehr`, 'run']);
  if (t.deadline !== undefined && t.finish > t.deadline) items.push(['!', `Stichtag ${fmt(t.deadline)} überschritten`, 'bad']);
  else if (t.deadline !== undefined) items.push(['↓', `Stichtag ${fmt(t.deadline)}`, 'dl']);
  if (!t.summary && t.constraintDate !== undefined && t.constraint !== 'ASAP' && t.constraint !== 'ALAP') {
    items.push(['▣', `${CONSTRAINT_DE[t.constraint]}: ${fmt(t.constraintDate)}`, 'con']);
  }
  if (t.segments?.length) items.push(['≡', `${t.segments.length} Segmente: ${t.segments.map((s) => `${s.name} (${s.duration}t)`).join(', ')}`, 'seg']);
  if (t.notes) items.push(['✎', t.notes, 'note']);
  return (
    <>
      {items.map(([g, title, cls]) => (
        <span key={cls} className={`ind ${cls}`} title={title}>
          {g}
        </span>
      ))}
      {t.link && (
        <span className="ind url" title={`Öffnen: ${t.link}`} onMouseDown={(e) => e.stopPropagation()} onClick={() => actions.openLink(t.link!)}>
          ↗
        </span>
      )}
    </>
  );
}

function ModeIcon({ manual }: { manual: boolean }) {
  return manual ? (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-label="Manuell geplant">
      <path d="M6 2h4l-.6 4.2 2.1 2.3H4.5l2.1-2.3z" fill="#2aa3a3" />
      <path d="M8 8.5V14" stroke="#2aa3a3" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  ) : (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-label="Automatisch geplant">
      <rect x="1.5" y="3" width="8" height="4" rx="1" fill="#4f7fd9" />
      <path d="M5 10.5h7.5m-2.5-2.5 2.5 2.5-2.5 2.5" fill="none" stroke="#4f7fd9" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Right-click on a column header: hide, insert, move, sort. */
function headerMenu(key: string): MenuItem[] {
  const s = getState();
  const columns = s.columns;
  const i = columns.findIndex((c) => c.key === key);
  const shown = new Set(columns.map((c) => c.key));
  const swap = (a: number, b: number) => {
    const next = [...columns];
    [next[a], next[b]] = [next[b], next[a]];
    setColumns(next);
  };
  const sortable = !['info', 'mode', 'preds', 'succs', 'notes', 'link', 'wbs', 'constraint', 'constraintDate', 'baseStart', 'baseFinish', 'variance'].includes(key);
  return [
    { label: 'Aufsteigend sortieren', disabled: !sortable, run: () => set({ sort: { key, dir: 1 } }) },
    { label: 'Absteigend sortieren', disabled: !sortable, run: () => set({ sort: { key, dir: -1 } }) },
    { label: 'Sortierung aufheben', disabled: !s.sort, run: () => set({ sort: null }) },
    {},
    {
      label: 'Spalte einfügen',
      items: Object.entries(FIELDS)
        .filter(([k]) => !shown.has(k))
        .map(([k, f]) => ({
          label: f.title === 'ⓘ' ? 'Indikatoren' : f.title,
          run: () => setColumns([...columns.slice(0, i), { key: k, width: f.width }, ...columns.slice(i)]),
        })),
    },
    { label: 'Spalte ausblenden', disabled: columns.length <= 1, run: () => setColumns(columns.filter((c) => c.key !== key)) },
    { label: 'Nach links', disabled: i <= 0, run: () => swap(i, i - 1) },
    { label: 'Nach rechts', disabled: i >= columns.length - 1, run: () => swap(i, i + 1) },
    {},
    { label: 'Standardspalten wiederherstellen', run: () => setColumns(DEFAULT_COLUMNS) },
  ];
}

interface Props {
  rows: Row[];
  /** Brings a row into view vertically (the chart owns the vertical scroll bar). */
  ensureRow: (row: number) => void;
  /** The task as it is in the Terminstand being compared, if any. */
  base: (t: Task) => Task | undefined;
  variance: (t: Task) => number | undefined;
}

export function TaskGrid({ rows, ensureRow, base, variance }: Props) {
  const app = useApp();
  const p = app.project;
  const columns = app.columns.filter((c) => FIELDS[c.key]);
  const [cell, setCell] = useState({ row: 0, col: Math.max(0, columns.findIndex((c) => c.key === 'name')) });
  const [editing, setEditing] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const anchor = useRef<number | null>(null);
  const open = useRef(false);
  const total = rows.length + BLANK_ROWS;
  const taskAt = (row: number): Task | undefined => {
    const r = rows[row];
    return r?.kind === 'task' ? r.task : undefined;
  };
  const keyAt = (col: number) => columns[Math.min(col, columns.length - 1)]?.key ?? 'name';
  const editable = (col: number) => !!FIELDS[keyAt(col)]?.editable;

  // keep the active cell on the selected task when the selection changes elsewhere (chart, ribbon)
  useEffect(() => {
    if (app.selection.length !== 1) return;
    const row = rows.findIndex((r) => r.kind === 'task' && r.task.id === app.selection[0]);
    if (row >= 0 && row !== cell.row) {
      setCell((c) => ({ ...c, row }));
      ensureRow(row);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.selection]);

  const select = (row: number, e?: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    const t = taskAt(row);
    if (!t) {
      set({ selection: [] });
      anchor.current = null;
      return;
    }
    if (e?.shiftKey && anchor.current !== null) {
      const [a, b] = [Math.min(anchor.current, row), Math.max(anchor.current, row)];
      const ids: number[] = [];
      for (let r = a; r <= b; r++) {
        const x = taskAt(r);
        if (x) ids.push(x.id);
      }
      set({ selection: ids });
    } else if (e && (e.metaKey || e.ctrlKey)) {
      const sel = getState().selection;
      set({ selection: sel.includes(t.id) ? sel.filter((x) => x !== t.id) : [...sel, t.id] });
      anchor.current = row;
    } else {
      set({ selection: [t.id] });
      anchor.current = row;
    }
  };

  const move = (row: number, col: number, e?: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    const r = Math.min(Math.max(row, 0), total - 1);
    const c = Math.min(Math.max(col, 0), columns.length - 1);
    setCell({ row: r, col: c });
    select(r, e);
    ensureRow(r);
  };

  /** Writes text into the cell of a row; in the empty rows below the plan this creates a task. */
  const write = (proj: Project, row: number, key: string, text: string): Project | string => {
    const existing = taskAt(row);
    if (existing) return commitCell(proj, existing.id, key, text);
    if (rows[row] || !text.trim()) return proj; // group and project lines take no input
    const { project: withNew, id } = appendTask(proj, { name: key === 'name' ? text.trim() : 'Neuer Vorgang' });
    return key === 'name' ? withNew : commitCell(withNew, id, key, text);
  };

  const run = (fn: (proj: Project) => Project | string): boolean => {
    let message: string | undefined;
    apply((proj) => {
      const r = fn(proj);
      if (typeof r === 'string') {
        message = r;
        return proj;
      }
      return r;
    });
    if (message) set({ message });
    else if (getState().message && !getState().project.warnings?.length) set({ message: undefined });
    return !message;
  };

  const commit = (text: string, then: 'down' | 'right' | 'stay') => {
    // Enter removes the input, which can fire a second commit through blur.
    if (!open.current) return;
    open.current = false;
    const key = keyAt(cell.col);
    const existing = taskAt(cell.row);
    const ok = existing && text === editText(existing, key, p) ? true : run((proj) => write(proj, cell.row, key, text));
    setEditing(null);
    rootRef.current?.focus();
    if (!ok) return;
    if (then === 'down') move(cell.row + 1, cell.col);
    if (then === 'right') move(cell.row, cell.col + 1);
  };

  const startEdit = (initial?: string) => {
    if (!editable(cell.col) || (rows[cell.row] && rows[cell.row].kind !== 'task')) return;
    const t = taskAt(cell.row);
    open.current = true;
    setEditing(initial ?? (t ? editText(t, keyAt(cell.col), p) : ''));
  };

  /** ⌘D: the value of the first selected row goes into all selected rows. */
  const fillDown = () => {
    const key = keyAt(cell.col);
    const sel = rows.flatMap((r) => (r.kind === 'task' && getState().selection.includes(r.task.id) ? [r.task] : []));
    if (!editable(cell.col) || sel.length < 2) return;
    const value = editText(sel[0], key, p);
    run((proj) => {
      let next: Project = proj;
      for (const t of sel.slice(1)) {
        if (t.summary && ['duration', 'start', 'finish', 'percent'].includes(key)) continue;
        const r = commitCell(next, t.id, key, value);
        if (typeof r === 'string') return r;
        next = r;
      }
      return next;
    });
  };

  /** Text from Excel or another table: lines are rows, tabs are columns, starting at the active cell. */
  const pasteText = (text: string) => {
    const lines = text.replace(/\r/g, '').replace(/\n+$/, '').split('\n');
    if (!lines.length) return;
    run((proj) => {
      let next: Project = proj;
      for (let i = 0; i < lines.length; i++) {
        const cells = lines[i].split('\t');
        const row = cell.row + i;
        const existing = taskAt(row);
        if (rows[row] && !existing) continue;
        let id = existing?.id;
        for (let j = 0; j < cells.length; j++) {
          const key = columns[cell.col + j]?.key;
          if (!key || !FIELDS[key].editable || !cells[j].trim()) continue;
          if (id === undefined) {
            // one new task per pasted line, filled column by column
            const made = appendTask(next, { name: key === 'name' ? cells[j].trim() : 'Neuer Vorgang' });
            next = made.project;
            id = made.id;
            if (key === 'name') continue;
          }
          const r = commitCell(next, id, key, cells[j]);
          if (typeof r === 'string') return `Zeile ${i + 1}: ${r}`;
          next = r;
        }
      }
      return next;
    });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (editing !== null) return;
    const mod = e.metaKey || e.ctrlKey;
    const sel = getState().selection;
    if (e.altKey && e.shiftKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      apply((proj) => indent(proj, sel, e.key === 'ArrowRight' ? 1 : -1));
    } else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); fillDown(); }
    else if (mod && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      set({ selection: rows.flatMap((r) => (r.kind === 'task' ? [r.task.id] : [])) });
    } else if (e.key === 'ArrowDown') { e.preventDefault(); move(cell.row + 1, cell.col, e.shiftKey ? e : undefined); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(cell.row - 1, cell.col, e.shiftKey ? e : undefined); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); move(cell.row, cell.col + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); move(cell.row, cell.col - 1); }
    else if (e.key === 'Tab') { e.preventDefault(); move(cell.row, cell.col + (e.shiftKey ? -1 : 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); move(cell.row + 1, cell.col); }
    else if (e.key === 'F2') { e.preventDefault(); startEdit(); }
    else if (e.key === 'Insert') {
      e.preventDefault();
      const t = taskAt(cell.row);
      apply((proj) => insertTask(proj, t ? proj.tasks.findIndex((x) => x.id === t.id) : proj.tasks.length, { name: 'Neuer Vorgang' }).project);
    } else if (e.key === 'Delete' || (e.key === 'Backspace' && mod)) {
      e.preventDefault();
      if (sel.length) apply((proj) => deleteTasks(proj, sel), { selection: [] });
    } else if (e.key.length === 1 && !mod && !e.altKey) {
      if (editable(cell.col)) {
        e.preventDefault();
        startEdit(e.key);
      }
    }
  };

  /** Selected rows as text for Excel: the visible columns, tab separated. */
  const selectionText = () =>
    rows
      .flatMap((r) => (r.kind === 'task' && getState().selection.includes(r.task.id) ? [r.task] : []))
      .map((t) => columns.filter((c) => c.key !== 'info' && c.key !== 'mode').map((c) => display(t, c.key, p).replace(/[\t\n]/g, ' ')).join('\t'))
      .join('\n');

  const onCopy = (e: React.ClipboardEvent, cut: boolean) => {
    if (editing !== null || !getState().selection.length) return;
    e.preventDefault();
    const text = selectionText();
    actions.copy(cut, true);
    // remember the exact text, so that a later paste can tell our own rows from foreign text
    const own = getState().clipboard;
    if (own) set({ clipboard: { tasks: own.tasks, text } });
    e.clipboardData.setData('text/plain', text);
  };

  const onPaste = (e: React.ClipboardEvent) => {
    if (editing !== null) return;
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    const own = getState().clipboard;
    if (own && (text === own.text || !text)) actions.paste();
    else if (text) pasteText(text);
  };

  const startResize = (e: React.PointerEvent, key: string) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const w0 = columns.find((c) => c.key === key)!.width;
    const onMove = (ev: PointerEvent) => set({ columns: getState().columns.map((c) => (c.key === key ? { ...c, width: Math.max(30, w0 + ev.clientX - x0) } : c)) });
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setColumns(getState().columns);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const width = ID_W + columns.reduce((s, c) => s + c.width, 0);

  const cellContent = (t: Task, key: string, depth: number): React.ReactNode => {
    if (key === 'info') return <Indicators t={t} />;
    if (key === 'mode') {
      return t.summary ? null : (
        <button className="mode-btn" title={t.manual ? 'Manuell geplant – Klick: automatisch' : 'Automatisch geplant – Klick: manuell'} onClick={() => apply((proj) => updateTask(proj, t.id, { manual: !t.manual }))}>
          <ModeIcon manual={t.manual} />
        </button>
      );
    }
    if (key === 'name') {
      return (
        <span className="name" style={{ paddingLeft: (depth - 1) * 16 }}>
          {t.summary && app.group === 'none' ? (
            <button className="twisty" onMouseDown={(e) => e.stopPropagation()} onClick={() => apply((proj) => updateTask(proj, t.id, { collapsed: !t.collapsed }))}>
              {t.collapsed ? '▸' : '▾'}
            </button>
          ) : (
            <span className="twisty-space" />
          )}
          <span className="name-text">{t.name}</span>
        </span>
      );
    }
    if (key === 'variance') {
      const v = variance(t);
      return v === undefined ? '' : <span className={v > 0 ? 'late' : v < 0 ? 'early' : ''}>{v > 0 ? `+${v} t` : `${v} t`}</span>;
    }
    if (key === 'baseStart') return fmt(base(t)?.start);
    if (key === 'baseFinish') return fmt(base(t)?.finish);
    if (key === 'slack' && (t.slack ?? 0) < 0) return <span className="late">{days(t.slack)}</span>;
    return display(t, key, p);
  };

  return (
    <div
      className="grid"
      ref={rootRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onCopy={(e) => onCopy(e, false)}
      onCut={(e) => onCopy(e, true)}
      onPaste={onPaste}
      style={{ width }}
    >
      <div className="grid-head">
        <div className="gh center" style={{ width: ID_W }} />
        {columns.map((c) => {
          const f = FIELDS[c.key];
          const sorted = app.sort?.key === c.key ? (app.sort.dir === 1 ? ' ▲' : ' ▼') : '';
          return (
            <div
              key={c.key}
              className={`gh ${f.align ?? ''}`}
              style={{ width: c.width }}
              title={`${f.hint ?? f.title} – Rechtsklick: Spalten, Sortieren`}
              onContextMenu={(e) => {
                e.preventDefault();
                set({ menu: { x: e.clientX, y: e.clientY, items: headerMenu(c.key) } });
              }}
            >
              <span className="gh-title">
                {f.title}
                {sorted}
              </span>
              <span className="col-resize" onPointerDown={(e) => startResize(e, c.key)} />
            </div>
          );
        })}
      </div>
      <div className="grid-body" style={{ height: total * ROW_H }}>
        {Array.from({ length: total }, (_, row) => {
          const r = rows[row];
          if (r?.kind === 'group') {
            return (
              <div key={`g${r.key}`} className="gr group-row" style={{ height: ROW_H }}>
                <div className="gc rowhead" style={{ width: ID_W }} />
                <div className="gc group-label" style={{ width: width - ID_W }}>
                  <span className="swatch" style={{ background: r.color ?? '#c5cbd6' }} />
                  {r.label}
                  <span className="lane-count">{r.count}</span>
                </div>
              </div>
            );
          }
          if (r?.kind === 'project') {
            return (
              <div key="project" className="gr summary project-row" style={{ height: ROW_H }} onDoubleClick={() => set({ dialog: { type: 'project' } })}>
                <div className="gc rowhead center" style={{ width: ID_W }}>
                  0
                </div>
                {columns.map((c) => (
                  <div key={c.key} className={`gc ${FIELDS[c.key].align ?? ''}`} style={{ width: c.width }}>
                    {c.key === 'name' ? p.name : c.key === 'start' ? fmt(p.start) : c.key === 'finish' ? fmt(projectFinish(p)) : ''}
                  </div>
                ))}
              </div>
            );
          }
          const t = r?.task;
          const selected = !!t && app.selection.includes(t.id);
          const cls = `gr${selected ? ' sel' : ''}${t?.summary ? ' summary' : ''}${t?.critical && app.showCritical ? ' crit' : ''}${t?.inactive ? ' inactive' : ''}`;
          return (
            <div
              key={t ? `t${t.id}` : `b${row}`}
              className={cls}
              style={{ height: ROW_H }}
              onContextMenu={(e) => {
                e.preventDefault();
                if (t && !getState().selection.includes(t.id)) {
                  set({ selection: [t.id] });
                  setCell((c) => ({ ...c, row }));
                }
                set({ menu: { x: e.clientX, y: e.clientY, items: taskMenu() } });
              }}
            >
              <div
                className="gc rowhead center"
                style={{ width: ID_W }}
                onMouseDown={(e) => {
                  setCell((c) => ({ ...c, row }));
                  select(row, e);
                }}
                onDoubleClick={() => t && set({ dialog: { type: 'task', id: t.id } })}
              >
                {r ? r.index + 1 : ''}
              </div>
              {columns.map((c, ci) => {
                const active = cell.row === row && cell.col === ci;
                const isEditing = active && editing !== null;
                const f = FIELDS[c.key];
                return (
                  <div
                    key={c.key}
                    className={`gc ${f.align ?? ''}${active ? ' active' : ''}${c.key === 'name' ? ' namecell' : ''}`}
                    style={{ width: c.width }}
                    onMouseDown={(e) => {
                      if (isEditing || e.button !== 0) return;
                      setCell({ row, col: ci });
                      select(row, e);
                    }}
                    onDoubleClick={() => {
                      if (!f.editable) {
                        if (t) set({ dialog: { type: 'task', id: t.id } });
                        return;
                      }
                      setCell({ row, col: ci });
                      open.current = true;
                      setEditing(t ? editText(t, c.key, p) : '');
                    }}
                  >
                    {isEditing ? (
                      <input
                        autoFocus
                        className="cell-input"
                        defaultValue={editing!}
                        list={c.key === 'gewerk' ? 'gewerke' : undefined}
                        onFocus={(e) => (editing!.length <= 1 ? e.target.setSelectionRange(editing!.length, editing!.length) : e.target.select())}
                        onBlur={(e) => commit(e.target.value, 'stay')}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') { e.preventDefault(); commit(e.currentTarget.value, 'down'); }
                          else if (e.key === 'Tab') { e.preventDefault(); commit(e.currentTarget.value, 'right'); }
                          else if (e.key === 'Escape') { open.current = false; setEditing(null); rootRef.current?.focus(); }
                        }}
                      />
                    ) : t ? (
                      cellContent(t, c.key, r!.depth)
                    ) : null}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <datalist id="gewerke">
        {p.gewerke.map((g) => (
          <option key={g.name} value={g.name} />
        ))}
      </datalist>
    </div>
  );
}
