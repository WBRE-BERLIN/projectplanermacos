import { useEffect, useRef, useState } from 'react';
import { fmt, fmtDuration, fmtLong, parseDate, parseDuration } from '../core/dates';
import { appendTask, deleteTasks, formatPreds, indent, insertTask, parsePreds, setDuration, setFinish, setPercent, setStart, updateTask } from '../core/ops';
import type { Project, Task } from '../core/types';
import { CONSTRAINT_DE } from '../core/types';
import { apply, getState, set, useApp } from '../store';

export const ROW_H = 30;
export const BLANK_ROWS = 25;

interface Col {
  key: string;
  title: string;
  width: number;
  align?: 'right' | 'center';
  hint?: string;
}

const COLS: Col[] = [
  { key: 'id', title: '', width: 40, align: 'center' },
  { key: 'info', title: 'ⓘ', width: 46, align: 'center', hint: 'Indikatoren' },
  { key: 'mode', title: 'Modus', width: 52, align: 'center', hint: 'Vorgangsmodus: automatisch oder manuell geplant (Klick wechselt)' },
  { key: 'name', title: 'Vorgangsname', width: 290 },
  { key: 'duration', title: 'Dauer', width: 78 },
  { key: 'start', title: 'Anfang', width: 98 },
  { key: 'finish', title: 'Ende', width: 98 },
  { key: 'preds', title: 'Vorgänger', width: 96, hint: 'z. B. 3 oder 3AA+2t (EA, AA, EE, AE)' },
  { key: 'resources', title: 'Ressourcennamen', width: 140 },
  { key: 'lph', title: 'LPH', width: 48, align: 'center', hint: 'HOAI-Leistungsphase 0–9' },
  { key: 'gewerk', title: 'Gewerk', width: 130 },
  { key: 'percent', title: '% Abg.', width: 60, align: 'right' },
  { key: 'variance', title: 'Abw.', width: 60, align: 'right', hint: 'Abweichung des Endes zum gewählten Terminstand in Arbeitstagen' },
];
const EDITABLE = new Set(['name', 'duration', 'start', 'finish', 'preds', 'resources', 'lph', 'gewerk', 'percent']);

export const GRID_WIDTH = COLS.reduce((s, c) => s + c.width, 0);

function display(t: Task, key: string, p: Project, row: number): string {
  switch (key) {
    case 'id': return String(row + 1);
    case 'name': return t.name;
    case 'duration': return fmtDuration(t.duration);
    case 'start': return fmt(t.start);
    case 'finish': return fmt(t.finish);
    case 'preds': return formatPreds(t, p.tasks);
    case 'resources': return t.resources;
    case 'lph': return t.lph === undefined ? '' : String(t.lph);
    case 'gewerk': return t.gewerk ?? '';
    case 'percent': return `${t.percent}%`;
    default: return '';
  }
}

function editText(t: Task, key: string, p: Project): string {
  if (key === 'start') return fmtLong(t.start);
  if (key === 'finish') return fmtLong(t.finish);
  if (key === 'duration') return `${t.duration}t`;
  if (key === 'percent') return String(t.percent);
  return display(t, key, p, 0);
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
    case 'preds': {
      const links = parsePreds(text, p.tasks);
      if (!links) return 'Vorgänger nicht lesbar. Beispiele: 3 oder 3AA+2t;5 (EA, AA, EE, AE).';
      const row = p.tasks.indexOf(t);
      if (links.some((l) => p.tasks[row].id === l.pred)) return 'Ein Vorgang kann nicht sein eigener Vorgänger sein.';
      return updateTask(p, id, { preds: links });
    }
    case 'resources':
      return updateTask(p, id, { resources: text });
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

interface Props {
  rows: number[];
  /** Brings a row into view vertically (the chart owns the vertical scroll bar). */
  ensureRow: (row: number) => void;
  variance: (t: Task) => number | undefined;
}

export function TaskGrid({ rows, ensureRow, variance }: Props) {
  const app = useApp();
  const p = app.project;
  const [cell, setCell] = useState({ row: 0, col: 3 });
  const [editing, setEditing] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const anchor = useRef<number | null>(null);
  const open = useRef(false);
  const cols = app.compareId === undefined ? COLS.filter((c) => c.key !== 'variance') : COLS;
  const total = rows.length + BLANK_ROWS;
  const taskAt = (row: number): Task | undefined => (row < rows.length ? p.tasks[rows[row]] : undefined);

  // keep the active cell on the selected task when the selection changes elsewhere (chart, ribbon)
  useEffect(() => {
    if (app.selection.length !== 1) return;
    const row = rows.findIndex((i) => p.tasks[i].id === app.selection[0]);
    if (row >= 0 && row !== cell.row) setCell((c) => ({ ...c, row }));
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
    const c = Math.min(Math.max(col, 0), cols.length - 1);
    setCell({ row: r, col: c });
    select(r, e);
    ensureRow(r);
  };

  const commit = (text: string, then: 'down' | 'right' | 'stay') => {
    // Enter removes the input, which can fire a second commit through blur.
    if (!open.current) return;
    open.current = false;
    const key = cols[cell.col].key;
    const existing = taskAt(cell.row);
    let message: string | undefined;
    if (existing) {
      if (text !== editText(existing, key, p)) {
        apply((proj) => {
          const r = commitCell(proj, existing.id, key, text);
          if (typeof r === 'string') {
            message = r;
            return proj;
          }
          return r;
        });
      }
    } else if (text.trim()) {
      // typing into an empty row below the plan creates a task
      apply((proj) => {
        const { project: withNew, id } = appendTask(proj, { name: key === 'name' ? text.trim() : 'Neuer Vorgang' });
        if (key === 'name') return withNew;
        const r = commitCell(withNew, id, key, text);
        if (typeof r === 'string') {
          message = r;
          return proj;
        }
        return r;
      });
    }
    setEditing(null);
    if (message) set({ message });
    else if (getState().message && !getState().project.warnings?.length) set({ message: undefined });
    rootRef.current?.focus();
    if (message) return;
    if (then === 'down') move(cell.row + 1, cell.col);
    if (then === 'right') move(cell.row, cell.col + 1);
  };

  const startEdit = (initial?: string) => {
    const key = cols[cell.col].key;
    if (!EDITABLE.has(key)) return;
    const t = taskAt(cell.row);
    open.current = true;
    setEditing(initial ?? (t ? editText(t, key, p) : ''));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (editing !== null) return;
    const mod = e.metaKey || e.ctrlKey;
    const sel = getState().selection;
    if (e.altKey && e.shiftKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      apply((proj) => indent(proj, sel, e.key === 'ArrowRight' ? 1 : -1));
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
      if (EDITABLE.has(cols[cell.col].key)) {
        e.preventDefault();
        startEdit(e.key);
      }
    }
  };

  return (
    <div className="grid" ref={rootRef} tabIndex={0} onKeyDown={onKeyDown} style={{ width: cols.reduce((s, c) => s + c.width, 0) }}>
      <div className="grid-head">
        {cols.map((c) => (
          <div key={c.key} className={`gh ${c.align ?? ''}`} style={{ width: c.width }} title={c.hint}>
            {c.title}
          </div>
        ))}
      </div>
      <div className="grid-body" style={{ height: total * ROW_H }}>
        {Array.from({ length: total }, (_, row) => {
          const t = taskAt(row);
          const selected = !!t && app.selection.includes(t.id);
          return (
            <div key={t ? `t${t.id}` : `b${row}`} className={`gr${selected ? ' sel' : ''}${t?.summary ? ' summary' : ''}${t?.critical && app.showCritical ? ' crit' : ''}`} style={{ height: ROW_H }}>
              {cols.map((c, ci) => {
                const active = cell.row === row && cell.col === ci;
                const isEditing = active && editing !== null;
                let content: React.ReactNode = null;
                if (isEditing) {
                  content = (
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
                  );
                } else if (t) {
                  if (c.key === 'info') content = <Indicators t={t} />;
                  else if (c.key === 'mode') {
                    content = t.summary ? null : (
                      <button className="mode-btn" title={t.manual ? 'Manuell geplant – Klick: automatisch' : 'Automatisch geplant – Klick: manuell'} onClick={() => apply((proj) => updateTask(proj, t.id, { manual: !t.manual }))}>
                        <ModeIcon manual={t.manual} />
                      </button>
                    );
                  } else if (c.key === 'name') {
                    content = (
                      <span className="name" style={{ paddingLeft: (t.level - 1) * 16 }}>
                        {t.summary ? (
                          <button className="twisty" onClick={(e) => { e.stopPropagation(); apply((proj) => updateTask(proj, t.id, { collapsed: !t.collapsed })); }}>
                            {t.collapsed ? '▸' : '▾'}
                          </button>
                        ) : (
                          <span className="twisty-space" />
                        )}
                        <span className="name-text">{t.name}</span>
                      </span>
                    );
                  } else if (c.key === 'variance') {
                    const v = variance(t);
                    content = v === undefined ? '' : <span className={v > 0 ? 'late' : v < 0 ? 'early' : ''}>{v > 0 ? `+${v}t` : `${v}t`}</span>;
                  } else content = display(t, c.key, p, rows[row]);
                } else if (c.key === 'id') content = '';
                return (
                  <div
                    key={c.key}
                    className={`gc ${c.align ?? ''}${active ? ' active' : ''}${c.key === 'id' ? ' rowhead' : ''}`}
                    style={{ width: c.width }}
                    onMouseDown={(e) => {
                      if (isEditing) return;
                      setCell({ row, col: ci });
                      select(row, e);
                    }}
                    onDoubleClick={() => {
                      if (!EDITABLE.has(c.key) || c.key === 'id') {
                        if (t) set({ dialog: { type: 'task', id: t.id } });
                        return;
                      }
                      const tt = taskAt(row);
                      setCell({ row, col: ci });
                      open.current = true;
                      setEditing(tt ? editText(tt, c.key, p) : '');
                    }}
                  >
                    {content}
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
