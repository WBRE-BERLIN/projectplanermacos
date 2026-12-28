import { usageOf } from '../core/resources';
import { useEffect, useRef, useState } from 'react';
import { customField } from '../core/custom';
import { fmt } from '../core/dates';
import { getCal } from '../core/calendar';
import { appendTask, deleteTasks, indent, insertTask, moveTasks, updateTask } from '../core/ops';
import { pauseDays, projectFinish } from '../core/scheduler';
import type { Project, Task } from '../core/types';
import { CONSTRAINT_DE } from '../core/types';
import { LIGHTS } from '../core/custom';
import { rowHeight, textStyleOf } from './format';
import { apply, DEFAULT_COLUMNS, getState, set, setColumns, useApp, type MenuItem } from '../store';
import { actions, taskMenu } from './actions';
import { commitCell, days, display, editText, fieldDef, FIELDS } from './fields';
import type { Row } from './rows';

export { commitCell, FIELDS, TABLES } from './fields';

export const BLANK_ROWS = 25;
export const ID_W = 40;

/** Columns whose value is calculated for a summary and cannot be typed there. */
const COMPUTED = ['duration', 'start', 'finish', 'percent'];

function Indicators({ t, over }: { t: Task; over?: boolean }) {
  const items: [string, string, string][] = [];
  if (over) items.push(['👤', 'Überlastet: eine Ressource dieses Vorgangs ist an mindestens einem Tag über ihre Kapazität verplant', 'bad']);
  if (t.inactive) items.push(['⊘', 'Inaktiv: bleibt im Plan, rechnet aber nicht mit', 'off']);
  if (t.percent >= 100) items.push(['✓', 'Abgeschlossen', 'ok']);
  else if (t.actualStart !== undefined && !t.summary) items.push(['▸', `Begonnen am ${fmt(t.actualStart)}; der Anfang folgt den Verknüpfungen nicht mehr`, 'run']);
  if (t.deadline !== undefined && t.finish > t.deadline) items.push(['!', `Stichtag ${fmt(t.deadline)} überschritten`, 'bad']);
  else if (t.deadline !== undefined) items.push(['↓', `Stichtag ${fmt(t.deadline)}`, 'dl']);
  if (!t.summary && t.constraintDate !== undefined && t.constraint !== 'ASAP' && t.constraint !== 'ALAP') {
    items.push(['▣', `${CONSTRAINT_DE[t.constraint]}: ${fmt(t.constraintDate)}`, 'con']);
  }
  if (t.sub) items.push(['⧉', `Verknüpftes Teilprojekt aus „${t.sub.name}“${t.sub.read ? `, zuletzt gelesen am ${new Date(t.sub.read).toLocaleString('de-DE')}` : ''}`, 'con']);
  if (t.warn) items.push(['⚠', t.warn, 'bad']);
  if (t.vertrag) items.push(['§', t.vertrag === 'strafe' ? 'Vertragstermin mit Vertragsstrafe' : 'Vertragstermin', t.vertrag === 'strafe' ? 'bad' : 'con']);
  if (t.stoerungen?.length) items.push(['⚡', `${t.stoerungen.length} Störung(en): ${t.stoerungen.map((x) => `${x.text || 'ohne Text'} (${x.days} t)`).join('; ')}`, 'bad']);
  if (!t.summary && pauseDays(t)) items.push(['┄', `Unterbrochen für ${pauseDays(t)} Arbeitstage`, 'split']);
  if (t.segments?.length) items.push(['≡', `${t.segments.length} Segmente: ${t.segments.map((s) => `${s.name} (${s.duration}t)`).join(', ')}`, 'seg']);
  if (t.notes) items.push(['✎', t.notes, 'note']);
  const links = [t.link, ...(t.attachments ?? [])].filter((l): l is string => !!l);
  return (
    <>
      {items.map(([g, title, cls]) => (
        <span key={cls + g} className={`ind ${cls}`} title={title}>
          {g}
        </span>
      ))}
      {links.length > 0 && (
        <span
          className="ind url"
          title={links.length === 1 ? `Öffnen: ${links[0]}` : `${links.length} Links und Dateien`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => (links.length === 1 ? actions.openLink(links[0]) : set({ menu: { x: e.clientX, y: e.clientY, items: links.map((l) => ({ label: l.length > 60 ? `${l.slice(0, 57)}…` : l, run: () => actions.openLink(l) })) } }))}
        >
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

/** Right-click on a column header: sort, filter, insert, hide, move, rename. */
function headerMenu(key: string): MenuItem[] {
  const s = getState();
  const p = s.project;
  const columns = s.columns;
  const i = columns.findIndex((c) => c.key === key);
  const shown = new Set(columns.map((c) => c.key));
  const swap = (a: number, b: number) => {
    const next = [...columns];
    [next[a], next[b]] = [next[b], next[a]];
    setColumns(next);
  };
  const title = (k: string) => (k === 'info' ? 'Indikatoren' : (fieldDef(k, p)?.title ?? k));
  const sortable = !['info', 'mode', 'preds', 'succs', 'notes', 'link', 'wbs', 'baseStart', 'baseFinish', 'variance', 'varianceStart', 'drivers', 'warn'].includes(key);
  const all = [...Object.keys(FIELDS), ...(p.customFields ?? []).map((f) => `cf:${f.id}`)];
  // AutoFilter: the values this column shows, to pick one
  const values = [...new Set(p.tasks.map((t) => display(t, key, p)))].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
  const current = s.colFilters[key];
  const setFilter = (v: string | undefined) => {
    const next = { ...s.colFilters };
    if (v === undefined) delete next[key];
    else next[key] = v;
    set({ colFilters: next });
  };
  const filterable = !['info', 'mode', 'baseStart', 'baseFinish', 'variance', 'varianceStart', 'drivers', 'warn'].includes(key) && values.length > 0;
  return [
    { label: 'Aufsteigend sortieren', disabled: !sortable, run: () => set({ sort: { key, dir: 1 } }) },
    { label: 'Absteigend sortieren', disabled: !sortable, run: () => set({ sort: { key, dir: -1 } }) },
    { label: 'Sortierung aufheben', disabled: !s.sort, run: () => set({ sort: null }) },
    {},
    {
      label: 'Filtern nach',
      disabled: !filterable,
      items: [
        { label: '(Alle)', checked: current === undefined, run: () => setFilter(undefined) },
        {},
        ...values.slice(0, 40).map((v) => ({ label: v === '' ? '(Leer)' : v.length > 48 ? `${v.slice(0, 45)}…` : v, checked: current === v, run: () => setFilter(v) })),
      ],
    },
    { label: 'Filter dieser Spalte aufheben', disabled: current === undefined, run: () => setFilter(undefined) },
    {},
    {
      label: 'Spalte einfügen',
      items: all.filter((k) => !shown.has(k) && fieldDef(k, p)).map((k) => ({
        label: title(k),
        run: () => setColumns([...columns.slice(0, i), { key: k, width: fieldDef(k, p)!.width }, ...columns.slice(i)]),
      })),
    },
    { label: 'Spalte ausblenden', disabled: columns.length <= 1, run: () => setColumns(columns.filter((c) => c.key !== key)) },
    {
      label: 'Spalte umbenennen …',
      run: () =>
        set({
          dialog: {
            type: 'prompt',
            title: 'Spalte umbenennen',
            label: `Überschrift für „${title(key)}“ (leer = ursprünglicher Name)`,
            value: columns[i]?.title ?? '',
            ok: (text) => setColumns(getState().columns.map((c) => (c.key === key ? { key: c.key, width: c.width, ...(text.trim() ? { title: text.trim() } : {}) } : c))),
          },
        }),
    },
    { label: 'Nach links', disabled: i <= 0, run: () => swap(i, i - 1) },
    { label: 'Nach rechts', disabled: i >= columns.length - 1, run: () => swap(i, i + 1) },
    {},
    { label: 'Eigene Felder …', run: () => set({ dialog: { type: 'customFields' } }) },
    { label: 'Standardspalten wiederherstellen', run: () => setColumns(DEFAULT_COLUMNS) },
  ];
}

interface Props {
  rows: Row[];
  /** The rows to draw; the others are outside the visible part. */
  range: { first: number; last: number };
  /** Brings a row into view vertically (the chart owns the vertical scroll bar). */
  ensureRow: (row: number) => void;
  /** The task as it is in the Terminstand being compared, if any. */
  base: (t: Task) => Task | undefined;
  variance: (t: Task) => number | undefined;
}

type Mods = { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean };
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

export function TaskGrid({ rows, range, ensureRow, base, variance }: Props) {
  const app = useApp();
  const p = app.project;
  const ROW_H = rowHeight(p);
  const columns = app.columns.filter((c) => fieldDef(c.key, p));
  const [cell, setCell] = useState({ row: 0, col: Math.max(0, columns.findIndex((c) => c.key === 'name')) });
  const [editing, setEditing] = useState<string | null>(null);
  /** while rows are dragged: the row they would land in front of */
  const [dropRow, setDropRow] = useState<number | null>(null);
  /** while a column is dragged: the position it would take */
  const [colDrop, setColDrop] = useState<number | null>(null);
  /** while the fill handle is dragged: the last row to fill */
  const [fillTo, setFillTo] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const anchor = useRef<number | null>(null);
  const open = useRef(false);
  const total = rows.length + BLANK_ROWS;
  const taskAt = (row: number): Task | undefined => {
    const r = rows[row];
    return r?.kind === 'task' ? r.task : undefined;
  };
  const keyAt = (col: number) => columns[Math.min(col, columns.length - 1)]?.key ?? 'name';
  const editable = (col: number) => !!fieldDef(keyAt(col), p)?.editable;
  /** Rows are in plan order, so dragging them has a clear meaning. */
  const planOrder = app.group === 'none' && !app.sort && (app.highlight || (app.filter === 'all' && !Object.keys(app.colFilters).length));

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

  const select = (row: number, e?: Mods) => {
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

  const move = (row: number, col: number, e?: Mods) => {
    const r = clamp(row, 0, total - 1);
    const c = clamp(col, 0, columns.length - 1);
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

  /** The same text into one column of several tasks. */
  const writeAll = (proj: Project, tasks: Task[], key: string, text: string): Project | string => {
    let next: Project = proj;
    for (const t of tasks) {
      if (t.summary && COMPUTED.includes(key)) continue;
      const r = commitCell(next, t.id, key, text);
      if (typeof r === 'string') return r;
      next = r;
    }
    return next;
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

  const selectedTasks = () => rows.flatMap((r) => (r.kind === 'task' && getState().selection.includes(r.task.id) ? [r.task] : []));

  const commit = (text: string, then: 'down' | 'right' | 'stay', all = false) => {
    // Enter removes the input, which can fire a second commit through blur.
    if (!open.current) return;
    open.current = false;
    const key = keyAt(cell.col);
    const existing = taskAt(cell.row);
    const sel = selectedTasks();
    let ok: boolean;
    // ⌘Enter: the value goes into every selected row
    if (all && existing && sel.length > 1) ok = run((proj) => writeAll(proj, sel, key, text));
    else ok = existing && text === editText(existing, key, p) ? true : run((proj) => write(proj, cell.row, key, text));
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
    const sel = selectedTasks();
    if (!editable(cell.col) || sel.length < 2) return;
    run((proj) => writeAll(proj, sel.slice(1), key, editText(sel[0], key, p)));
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
          if (!key || !fieldDef(key, next)?.editable || !cells[j].trim()) continue;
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
    else if (e.key === 'Home') { e.preventDefault(); move(mod ? 0 : cell.row, 0); }
    else if (e.key === 'End') { e.preventDefault(); move(mod ? Math.max(0, rows.length - 1) : cell.row, columns.length - 1); }
    else if (e.key === 'Tab') { e.preventDefault(); move(cell.row, cell.col + (e.shiftKey ? -1 : 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); move(cell.row + 1, cell.col); }
    else if (e.key === 'F2' && !mod) { e.preventDefault(); startEdit(); }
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
    selectedTasks()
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

  /** Follows the pointer until the button is released. */
  const track = (onMove: (ev: PointerEvent) => void, onUp: (ev: PointerEvent) => void) => {
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', up);
      onUp(ev);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', up);
  };

  const rowAt = (clientY: number, boundary = false) => {
    const top = bodyRef.current?.getBoundingClientRect().top ?? 0;
    const v = (clientY - top) / ROW_H;
    return boundary ? Math.round(v) : Math.floor(v);
  };

  const startResize = (e: React.PointerEvent, key: string) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const w0 = columns.find((c) => c.key === key)!.width;
    track(
      (ev) => set({ columns: getState().columns.map((c) => (c.key === key ? { ...c, width: Math.max(30, w0 + ev.clientX - x0) } : c)) }),
      () => setColumns(getState().columns),
    );
  };

  /** Dragging a column header moves the column. */
  const startColDrag = (e: React.PointerEvent, key: string) => {
    if (e.button !== 0) return;
    const x0 = e.clientX;
    let target: number | null = null;
    track(
      (ev) => {
        if (target === null && Math.abs(ev.clientX - x0) < 6) return;
        const left = (rootRef.current?.getBoundingClientRect().left ?? 0) + ID_W;
        let x = left;
        let idx = columns.length;
        for (let i = 0; i < columns.length; i++) {
          if (ev.clientX < x + columns[i].width / 2) {
            idx = i;
            break;
          }
          x += columns[i].width;
        }
        target = idx;
        setColDrop(idx);
      },
      () => {
        setColDrop(null);
        if (target === null) return;
        const all = getState().columns;
        const from = all.findIndex((c) => c.key === key);
        // positions refer to the visible columns; translate to the stored list
        const beforeKey = columns[target]?.key;
        const moved = all[from];
        const rest = all.filter((c) => c.key !== key);
        const at = beforeKey === undefined ? rest.length : beforeKey === key ? from : rest.findIndex((c) => c.key === beforeKey);
        rest.splice(at, 0, moved);
        if (rest.some((c, i) => c.key !== all[i].key)) setColumns(rest);
      },
    );
  };

  /** Dragging a row number: marked rows move, unmarked ones extend the selection. */
  const startRowDrag = (e: React.PointerEvent, row: number) => {
    if (e.button !== 0) return;
    const t = taskAt(row);
    const marked = !!t && getState().selection.includes(t.id) && !e.shiftKey && !e.metaKey && !e.ctrlKey;
    setCell((c) => ({ ...c, row }));
    if (!marked) select(row, e);
    rootRef.current?.focus();
    const y0 = e.clientY;
    let mode: 'none' | 'move' | 'range' | 'refused' = 'none';
    let target: number | null = null;
    track(
      (ev) => {
        if (mode === 'none') {
          if (Math.abs(ev.clientY - y0) < 5) return;
          mode = !marked ? 'range' : planOrder ? 'move' : 'refused';
          if (mode === 'refused') set({ message: 'Zeilen lassen sich nur ohne Filter, Gruppe und Sortierung verschieben.' });
        }
        if (mode === 'move') {
          target = clamp(rowAt(ev.clientY, true), 0, rows.length);
          setDropRow(target);
        } else if (mode === 'range') {
          select(clamp(rowAt(ev.clientY), 0, Math.max(0, rows.length - 1)), { shiftKey: true, metaKey: false, ctrlKey: false });
        }
      },
      () => {
        setDropRow(null);
        if (mode === 'none' && marked) select(row);
        if (mode !== 'move' || target === null) return;
        const r = rows[target];
        const index = r?.kind === 'task' ? r.index : r ? 0 : getState().project.tasks.length;
        apply((proj) => moveTasks(proj, getState().selection, index));
      },
    );
  };

  /** The small square at the active cell: dragging it down copies the value into the rows below. */
  const startFill = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const key = keyAt(cell.col);
    const from = cell.row;
    const source = taskAt(from);
    if (!source) return;
    let last = from;
    track(
      (ev) => {
        last = clamp(rowAt(ev.clientY), from, Math.max(from, rows.length - 1));
        setFillTo(last);
      },
      () => {
        setFillTo(null);
        const targets: Task[] = [];
        for (let r = from + 1; r <= last; r++) {
          const t = taskAt(r);
          if (t) targets.push(t);
        }
        if (targets.length) run((proj) => writeAll(proj, targets, key, editText(source, key, p)));
        rootRef.current?.focus();
      },
    );
  };

  const first = clamp(range.first, 0, total - 1);
  const last = clamp(range.last, first, total - 1);
  const width = ID_W + columns.reduce((s, c) => s + c.width, 0);
  const colX = (i: number) => ID_W + columns.slice(0, i).reduce((s, c) => s + c.width, 0);

  const cellContent = (t: Task, key: string, depth: number): React.ReactNode => {
    if (key === 'info') return <Indicators t={t} over={usageOf(p).over.has(t.id)} />;
    if (key === 'mode') {
      return t.summary && !t.manual ? null : (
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
    if (key === 'varianceStart') {
      const b = base(t);
      if (!b) return '';
      const v = getCal(p.calendar).span(b.start, t.start);
      return <span className={v > 0 ? 'late' : v < 0 ? 'early' : ''}>{v > 0 ? `+${v} t` : `${v} t`}</span>;
    }
    if (key === 'baseStart') return fmt(base(t)?.start);
    if (key === 'baseFinish') return fmt(base(t)?.finish);
    if (key === 'slack' && (t.slack ?? 0) < 0) return <span className="late">{days(t.slack)}</span>;
    const cf = customField(p, key);
    if (cf?.type === 'flag' || cf?.type === 'light') {
      const v = t.custom?.[cf.id];
      const put = (text: string) =>
        apply((proj) => {
          const r = commitCell(proj, t.id, key, text);
          return typeof r === 'string' ? proj : r;
        });
      if (cf.type === 'flag') {
        return (
          <button className={`flag-btn${v ? ' on' : ''}`} title={v ? 'Ja – Klick: Nein' : 'Nein – Klick: Ja'} onClick={() => put(v ? '' : 'ja')}>
            {v ? '✓' : ''}
          </button>
        );
      }
      const i = LIGHTS.findIndex(([name]) => name === v);
      return (
        <button className="light-btn" title={`${i >= 0 ? LIGHTS[i][0] : 'nicht gesetzt'} – Klick wechselt`} onClick={() => put(i + 1 < LIGHTS.length ? LIGHTS[i + 1][0] : '')}>
          <span style={{ background: i >= 0 ? LIGHTS[i][1] : 'transparent', borderColor: i >= 0 ? LIGHTS[i][1] : '#c5cbd6' }} />
        </button>
      );
    }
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
          const f = fieldDef(c.key, p)!;
          const sorted = app.sort?.key === c.key ? (app.sort.dir === 1 ? ' ▲' : ' ▼') : '';
          return (
            <div
              key={c.key}
              className={`gh ${f.align ?? ''}`}
              style={{ width: c.width }}
              title={`${f.hint ?? f.title} – ziehen: verschieben, Rechtsklick: Spalten, Sortieren, Filtern`}
              onPointerDown={(e) => startColDrag(e, c.key)}
              onContextMenu={(e) => {
                e.preventDefault();
                set({ menu: { x: e.clientX, y: e.clientY, items: headerMenu(c.key) } });
              }}
            >
              <span className="gh-title">
                {app.colFilters[c.key] !== undefined && <span className="gh-filter" title={`Gefiltert: ${app.colFilters[c.key] || '(Leer)'}`} />}
                {c.title ?? f.title}
                {sorted}
              </span>
              <span className="col-resize" onPointerDown={(e) => startResize(e, c.key)} />
            </div>
          );
        })}
        {colDrop !== null && <div className="col-drop" style={{ left: colX(colDrop) - 1 }} />}
      </div>
      <div className="grid-body" ref={bodyRef} style={{ height: total * ROW_H, paddingTop: first * ROW_H }}>
        {Array.from({ length: Math.max(0, last - first + 1) }, (_, k) => {
          const row = first + k;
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
                  <div key={c.key} className={`gc ${fieldDef(c.key, p)!.align ?? ''}`} style={{ width: c.width }}>
                    {c.key === 'name' ? p.name : c.key === 'start' ? fmt(p.start) : c.key === 'finish' ? fmt(projectFinish(p)) : ''}
                  </div>
                ))}
              </div>
            );
          }
          const t = r?.task;
          const selected = !!t && app.selection.includes(t.id);
          const filling = fillTo !== null && row > cell.row && row <= fillTo;
          const cls = `gr${selected ? ' sel' : ''}${t?.summary ? ' summary' : ''}${t?.critical && app.showCritical ? ' crit' : ''}${t?.inactive ? ' inactive' : ''}${r?.hit ? ' hl' : ''}`;
          return (
            <div
              key={t ? `t${t.id}` : `b${row}`}
              className={cls}
              style={{ height: ROW_H, ...(t ? textStyleOf(p, t, !!t.critical && app.showCritical) : undefined) }}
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
                className={`gc rowhead center${selected && planOrder ? ' grab' : ''}`}
                style={{ width: ID_W }}
                title={t ? 'Ziehen: markierte Zeilen verschieben' : undefined}
                onPointerDown={(e) => startRowDrag(e, row)}
                onDoubleClick={() => t && set({ dialog: { type: 'task', id: t.id } })}
              >
                {r ? r.index + 1 : ''}
              </div>
              {columns.map((c, ci) => {
                const active = cell.row === row && cell.col === ci;
                const isEditing = active && editing !== null;
                const f = fieldDef(c.key, p)!;
                const cf = customField(p, c.key);
                return (
                  <div
                    key={c.key}
                    className={`gc ${f.align ?? ''}${active ? ' active' : ''}${c.key === 'name' ? ' namecell' : ''}${filling && cell.col === ci ? ' filling' : ''}`}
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
                        title="Eingabe: übernehmen · ⌘Eingabe: in alle markierten Zeilen übernehmen"
                        list={c.key === 'gewerk' ? 'gewerke' : cf?.type === 'list' ? `cf-${cf.id}` : cf?.type === 'light' ? 'cf-lights' : undefined}
                        onFocus={(e) => (editing!.length <= 1 ? e.target.setSelectionRange(editing!.length, editing!.length) : e.target.select())}
                        onBlur={(e) => commit(e.target.value, 'stay')}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') { e.preventDefault(); commit(e.currentTarget.value, e.metaKey || e.ctrlKey ? 'stay' : 'down', e.metaKey || e.ctrlKey); }
                          else if (e.key === 'Tab') { e.preventDefault(); commit(e.currentTarget.value, 'right'); }
                          else if (e.key === 'Escape') { open.current = false; setEditing(null); rootRef.current?.focus(); }
                        }}
                      />
                    ) : t ? (
                      cellContent(t, c.key, r!.depth)
                    ) : null}
                    {active && !isEditing && t && f.editable && <span className="fill-handle" title="Ziehen: Wert nach unten ausfüllen" onPointerDown={startFill} />}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      {dropRow !== null && <div className="row-drop" style={{ top: 48 + dropRow * ROW_H - 1, width }} />}
      <datalist id="gewerke">
        {p.gewerke.map((g) => (
          <option key={g.name} value={g.name} />
        ))}
      </datalist>
      <datalist id="cf-lights">
        {LIGHTS.map(([name]) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {(p.customFields ?? [])
        .filter((f) => f.type === 'list')
        .map((f) => (
          <datalist key={f.id} id={`cf-${f.id}`}>
            {(f.options ?? []).map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
        ))}
    </div>
  );
}
