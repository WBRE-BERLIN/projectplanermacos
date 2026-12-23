import { useEffect, useMemo, useRef, useState } from 'react';
import { hoursText, parseAssign, readDe, removeResources, renameResource, RES_TYPE_DE, usageOf } from '../../core/resources';
import type { Project, Resource, ResourceType } from '../../core/types';
import { ask } from '../../files';
import { apply, useApp } from '../../store';
import './resources.css';

type Key = 'name' | 'type' | 'unit' | 'initials' | 'group' | 'maxUnits' | 'rate' | 'perUse' | 'work' | 'cost' | 'notes';

const COLS: { key: Key; title: string; width: number; num?: boolean; ro?: boolean; hint?: string }[] = [
  { key: 'name', title: 'Ressourcenname', width: 220 },
  { key: 'type', title: 'Art', width: 96, hint: 'Arbeit: Personen und Geräte; Material: nach Menge; Kosten: Betrag je Zuordnung' },
  { key: 'unit', title: 'Materialbeschriftung', width: 140, hint: 'Einheit eines Materials, z. B. m³' },
  { key: 'initials', title: 'Kürzel', width: 70 },
  { key: 'group', title: 'Gruppe', width: 130 },
  { key: 'maxUnits', title: 'Max.', width: 70, num: true, hint: 'Kapazität: 100 % = eine Person in Vollzeit' },
  { key: 'rate', title: 'Standardsatz', width: 120, num: true, hint: 'Euro je Stunde, bei Material Euro je Einheit' },
  { key: 'perUse', title: 'Kosten/Einsatz', width: 110, num: true, hint: 'Euro je Zuordnung' },
  { key: 'work', title: 'Arbeit', width: 100, num: true, ro: true, hint: 'Summe der Stunden aller Zuordnungen' },
  { key: 'cost', title: 'Kosten', width: 110, num: true, ro: true, hint: 'Summe der Kosten aller Zuordnungen' },
  { key: 'notes', title: 'Notiz', width: 240 },
];
const TYPES: ResourceType[] = ['work', 'material', 'cost'];

const de = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 2 });
const euro = (n: number) => `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

/** Reads "1.250,50", "80 €/Std." or "50 %"; undefined when it is no number. */
function readNumber(text: string): number | undefined {
  const m = /-?\d[\d.]*(?:,\d+)?/.exec(text.trim());
  if (!m) return undefined;
  const n = m[0].startsWith('-') ? -readDe(m[0].slice(1)) : readDe(m[0]);
  return Number.isFinite(n) ? n : undefined;
}

/** Whether the column means anything for this kind of resource. */
function applies(r: Resource | undefined, key: Key): boolean {
  if (!r) return key === 'name';
  if (key === 'unit') return r.type === 'material';
  if (key === 'maxUnits') return r.type === 'work';
  if (key === 'rate') return r.type !== 'cost';
  if (key === 'work') return r.type === 'work';
  return true;
}

function show(r: Resource, key: Key, sums: { work: number; cost: number } | undefined): string {
  switch (key) {
    case 'name': return r.name;
    case 'type': return RES_TYPE_DE[r.type];
    case 'unit': return r.unit ?? '';
    case 'initials': return r.initials ?? '';
    case 'group': return r.group ?? '';
    case 'maxUnits': return `${de((r.maxUnits ?? 1) * 100)} %`;
    case 'rate': return r.rate ? `${euro(r.rate)}/${r.type === 'material' ? (r.unit || 'Einh.') : 'Std.'}` : '';
    case 'perUse': return r.perUse ? euro(r.perUse) : '';
    case 'work': return sums?.work ? hoursText(sums.work) : '';
    case 'cost': return sums?.cost ? euro(sums.cost) : '';
    case 'notes': return r.notes ?? '';
  }
}

function editText(r: Resource | undefined, key: Key): string {
  if (!r) return '';
  switch (key) {
    case 'maxUnits': return de((r.maxUnits ?? 1) * 100);
    case 'rate': return r.rate ? de(r.rate) : '';
    case 'perUse': return r.perUse ? de(r.perUse) : '';
    case 'type': return r.type;
    case 'work':
    case 'cost': return '';
    default: return show(r, key, undefined);
  }
}

/** One cell written into the plan; a text is the reason why not. */
function commit(p: Project, id: number, key: Key, text: string): Project | string {
  const list = p.resources ?? [];
  const r = list.find((x) => x.id === id);
  if (!r) return p;
  const patch = (x: Partial<Resource>) => ({ ...p, resources: list.map((o) => (o.id === id ? { ...o, ...x } : o)) });
  const clean = text.trim();
  switch (key) {
    case 'name':
      return clean === r.name ? p : renameResource(p, id, clean);
    case 'type': {
      const type = TYPES.find((t) => t === clean || RES_TYPE_DE[t].toLowerCase() === clean.toLowerCase());
      if (!type) return 'Art nicht lesbar: Arbeit, Material oder Kosten.';
      if (type === r.type) return p;
      return patch({ type, maxUnits: type === 'work' ? (r.maxUnits ?? 1) : undefined, unit: type === 'material' ? r.unit : undefined, rate: type === 'cost' ? undefined : r.rate });
    }
    case 'unit': return patch({ unit: clean.replace(/[;[\]]/g, '') || undefined });
    case 'initials': return patch({ initials: clean || undefined });
    case 'group': return patch({ group: clean || undefined });
    case 'notes': return patch({ notes: clean || undefined });
    case 'maxUnits': {
      const n = readNumber(clean);
      if (n === undefined || n < 0) return 'Kapazität nicht lesbar. Beispiel: 100 oder 50 %';
      return patch({ maxUnits: n / 100 });
    }
    case 'rate':
    case 'perUse': {
      if (!clean) return patch({ [key]: undefined });
      const n = readNumber(clean);
      if (n === undefined || n < 0) return 'Betrag nicht lesbar. Beispiel: 85 oder 1.250,50';
      return patch({ [key]: n || undefined });
    }
    default:
      return p;
  }
}

/** "Ressource: Tabelle": every resource of the plan, edited in place as in MS Project. */
export function ResourceView() {
  const app = useApp();
  const p = app.project;
  const list = p.resources ?? [];
  const use = useMemo(() => usageOf(p), [p]);
  const sums = useMemo(() => new Map(use.list.map((u) => [u.resource.id, u])), [use]);
  const [sel, setSel] = useState<number[]>([]);
  const [anchor, setAnchor] = useState<number | undefined>();
  const [cur, setCur] = useState<{ row: number; col: number }>({ row: 0, col: 0 });
  const [edit, setEditState] = useState<{ row: number; col: number; text: string } | null>(null);
  // the open cell as it is right now: a blur can arrive after the cell was already written
  const editRef = useRef(edit);
  const setEdit = (e: { row: number; col: number; text: string } | null) => {
    editRef.current = e;
    setEditState(e);
  };
  const [error, setError] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const skipBlur = useRef(false);

  // ids that are gone (undo, delete) leave the selection
  useEffect(() => {
    setSel((s) => (s.every((id) => list.some((r) => r.id === id)) ? s : s.filter((id) => list.some((r) => r.id === id))));
  }, [list]);

  const editable = (row: number, col: number) => {
    const c = COLS[col];
    return !c.ro && applies(list[row], c.key);
  };

  const begin = (row: number, col: number, text?: string) => {
    if (!editable(row, col)) return;
    setError('');
    setCur({ row, col });
    setEdit({ row, col, text: text ?? editText(list[row], COLS[col].key) });
  };

  /** Writes the open cell; false when the text was refused. */
  const finish = (e = edit): boolean => {
    if (!e) return true;
    const key = COLS[e.col].key;
    const r = list[e.row];
    if (!r) {
      // the empty last row: a name makes a new resource
      const name = e.text.trim().replace(/[;[\]]/g, '');
      if (name) {
        if (list.some((x) => x.name.toLowerCase() === name.toLowerCase())) {
          setError(`„${name}“ gibt es schon.`);
          return false;
        }
        apply((proj) => {
          const all = proj.resources ?? [];
          return { ...proj, resources: [...all, { id: all.reduce((m, x) => Math.max(m, x.id), 0) + 1, name, type: 'work', maxUnits: 1 }] };
        });
      }
      setEdit(null);
      return true;
    }
    if (e.text === editText(r, key)) {
      setEdit(null);
      return true;
    }
    const result = commit(p, r.id, key, e.text);
    if (typeof result === 'string') {
      setError(result);
      return false;
    }
    if (result !== p) apply((proj) => {
      const again = commit(proj, r.id, key, e.text);
      return typeof again === 'string' ? proj : again;
    });
    setError('');
    setEdit(null);
    return true;
  };

  const focusRoot = () => root.current?.focus();

  /** Next cell that can be edited, row by row. */
  const next = (row: number, col: number, back: boolean): { row: number; col: number } | undefined => {
    let r = row;
    let c = col;
    for (let i = 0; i < COLS.length * 2; i++) {
      c += back ? -1 : 1;
      if (c >= COLS.length) (c = 0), r++;
      if (c < 0) (c = COLS.length - 1), r--;
      if (r < 0 || r > list.length) return undefined;
      if (editable(r, c)) return { row: r, col: c };
    }
    return undefined;
  };

  const remove = async () => {
    if (!sel.length) return;
    const names = new Set(list.filter((r) => sel.includes(r.id)).map((r) => r.name.toLowerCase()));
    const used = p.tasks.filter((t) => t.resources && parseAssign(t.resources, list).some((a) => names.has(a.name.toLowerCase()))).length;
    if (used && !(await ask(`${sel.length === 1 ? 'Die Ressource ist' : 'Die Ressourcen sind'} ${used} ${used === 1 ? 'Vorgang' : 'Vorgängen'} zugeordnet. Löschen und überall entfernen?`))) return;
    apply((proj) => removeResources(proj, sel));
    setSel([]);
    setCur((c) => ({ ...c, row: Math.min(c.row, Math.max(0, list.length - sel.length)) }));
  };

  const pick = (row: number, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    const r = list[row];
    if (!r) return setSel([]);
    if (e.shiftKey && anchor !== undefined) {
      const a = list.findIndex((x) => x.id === anchor);
      const [from, to] = a <= row ? [a, row] : [row, a];
      setSel(list.slice(Math.max(0, from), to + 1).map((x) => x.id));
    } else if (e.metaKey || e.ctrlKey) {
      setSel((s) => (s.includes(r.id) ? s.filter((id) => id !== r.id) : [...s, r.id]));
      setAnchor(r.id);
    } else {
      setSel([r.id]);
      setAnchor(r.id);
    }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (edit) return;
    const { row, col } = cur;
    const go = (r: number, c: number) => {
      const nr = Math.max(0, Math.min(list.length, r));
      const nc = Math.max(0, Math.min(COLS.length - 1, c));
      setCur({ row: nr, col: nc });
      pick(nr, { shiftKey: e.shiftKey && r !== row, metaKey: false, ctrlKey: false });
      e.preventDefault();
    };
    if (e.key === 'ArrowDown') go(row + 1, col);
    else if (e.key === 'ArrowUp') go(row - 1, col);
    else if (e.key === 'ArrowRight') go(row, col + 1);
    else if (e.key === 'ArrowLeft') go(row, col - 1);
    else if (e.key === 'Enter' || e.key === 'F2') {
      begin(row, col);
      e.preventDefault();
    } else if (e.key === 'Tab') {
      const n = next(row, col, e.shiftKey);
      if (n) {
        setCur(n);
        e.preventDefault();
      }
    } else if (e.key === 'Delete' || (e.key === 'Backspace' && (e.metaKey || !list[row]))) {
      remove();
      e.preventDefault();
    } else if (e.key === 'Backspace') {
      begin(row, col, '');
      e.preventDefault();
    } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && COLS[col].key !== 'type') {
      // typing starts the entry, as in a spreadsheet
      begin(row, col, e.key);
      e.preventDefault();
    }
  };

  const onEditKey = (e: React.KeyboardEvent) => {
    if (!edit) return;
    e.stopPropagation();
    if (e.key === 'Escape') {
      setEdit(null);
      setError('');
      focusRoot();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      skipBlur.current = true;
      if (finish()) {
        setCur({ row: Math.min(list.length + (list[edit.row] ? 0 : 1), edit.row + 1), col: edit.col });
        focusRoot();
      }
      skipBlur.current = false;
    } else if (e.key === 'Tab') {
      e.preventDefault();
      skipBlur.current = true;
      const wasNew = !list[edit.row];
      const n = wasNew ? { row: edit.row, col: 1 } : next(edit.row, edit.col, e.shiftKey);
      if (finish()) {
        // in a fresh row the kind of resource comes next; its cells exist after the render
        if (n && !(wasNew && !edit.text.trim())) {
          setCur(n);
          if (!wasNew) begin(n.row, n.col);
          else setTimeout(() => setEdit({ row: n.row, col: n.col, text: n.row === edit.row ? 'work' : '' }), 0);
        } else focusRoot();
      }
      skipBlur.current = false;
    }
  };

  const over = (r: Resource) => (sums.get(r.id)?.over.length ?? 0) > 0;
  const width = 44 + 28 + COLS.reduce((a, c) => a + c.width, 0);

  return (
    <div className="res-view" ref={root} tabIndex={0} onKeyDown={onKey} aria-label="Ressource: Tabelle">
      <div className="v-bar">
        <strong>Ressource: Tabelle</strong>
        <button onClick={() => begin(list.length, 0)}>Neue Ressource</button>
        <button onClick={remove} disabled={!sel.length}>
          Löschen
        </button>
        <span className="v-note">
          {list.length} {list.length === 1 ? 'Ressource' : 'Ressourcen'}
          {use.list.some((u) => u.over.length) ? ' · Überlastete stehen in Rot' : ''}
        </span>
        {error && (
          <span className="res-error" role="alert">
            {error}
          </span>
        )}
      </div>
      <div className="res-body">
        <table className="res-table" style={{ width }}>
          <colgroup>
            <col style={{ width: 44 }} />
            <col style={{ width: 28 }} />
            {COLS.map((c) => (
              <col key={c.key} style={{ width: c.width }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="num">Nr.</th>
              <th title="Indikatoren">ⓘ</th>
              {COLS.map((c) => (
                <th key={c.key} className={c.num ? 'num' : ''} title={c.hint}>
                  {c.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...list, undefined].map((r, row) => {
              const u = r ? sums.get(r.id) : undefined;
              const isOver = !!r && over(r);
              return (
                <tr key={r?.id ?? 'new'} className={`${r && sel.includes(r.id) ? 'sel' : ''}${isOver ? ' over' : ''}${r ? '' : ' new'}`}>
                  <td
                    className="nr"
                    onMouseDown={(e) => {
                      if (edit && !finish()) return;
                      pick(row, e);
                      setCur((c) => ({ ...c, row }));
                    }}
                  >
                    {r ? row + 1 : ''}
                  </td>
                  <td className="rind" title={isOver && u ? `Überlastet an ${u.over.length} ${u.over.length === 1 ? 'Tag' : 'Tagen'}: mehr verplant als die Kapazität von ${de((r!.maxUnits ?? 1) * 100)} %` : undefined}>
                    {isOver ? '!' : ''}
                  </td>
                  {COLS.map((c, col) => {
                    const editing = edit?.row === row && edit.col === col;
                    const on = applies(r, c.key);
                    const cls = `${c.key === 'name' ? 'rname ' : ''}${c.num ? 'num ' : ''}${c.ro ? 'ro ' : ''}${!on && r ? 'off ' : ''}${editing ? 'editing ' : ''}${!editing && cur.row === row && cur.col === col ? 'cur' : ''}`;
                    if (editing && edit) {
                      return (
                        <td key={c.key} className={cls}>
                          {c.key === 'type' ? (
                            <select
                              autoFocus
                              aria-label={c.title}
                              value={edit.text}
                              onChange={(e) => {
                                const e2 = { ...edit, text: e.target.value };
                                setEdit(e2);
                                skipBlur.current = true;
                                finish(e2);
                                skipBlur.current = false;
                                focusRoot();
                              }}
                              onKeyDown={onEditKey}
                              onBlur={() => !skipBlur.current && editRef.current?.row === row && editRef.current.col === col && finish()}
                            >
                              {TYPES.map((t) => (
                                <option key={t} value={t}>
                                  {RES_TYPE_DE[t]}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              autoFocus
                              aria-label={c.title}
                              value={edit.text}
                              onChange={(e) => setEdit({ ...edit, text: e.target.value })}
                              onKeyDown={onEditKey}
                              onBlur={() => {
                                if (skipBlur.current || editRef.current?.row !== row || editRef.current.col !== col) return;
                                if (!finish()) setEdit(null);
                              }}
                            />
                          )}
                        </td>
                      );
                    }
                    return (
                      <td
                        key={c.key}
                        className={cls}
                        title={r && on ? show(r, c.key, u) || undefined : undefined}
                        onMouseDown={(e) => {
                          if (edit && !finish()) return;
                          const same = cur.row === row && cur.col === col;
                          pick(row, e);
                          setCur({ row, col });
                          // a second click on the cell opens it
                          if ((same || !r) && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
                            e.preventDefault();
                            begin(row, r ? col : 0);
                          }
                        }}
                        onDoubleClick={() => begin(row, r ? col : 0)}
                      >
                        {r ? (on ? show(r, c.key, u) : '') : c.key === 'name' ? 'Neue Ressource …' : ''}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        {!list.length && (
          <p className="res-empty">
            Noch keine Ressourcen. Tippen Sie oben in die leere Zeile einen Namen, etwa eine Person, eine Firma, ein Gerät oder ein Material. Oder tragen Sie im Gantt-Diagramm in der Spalte „Ressourcennamen“ Namen ein, zum Beispiel
            „Müller[50%]; Kran“ – sie erscheinen dann hier und lassen sich mit Kapazität und Kostensatz versehen.
          </p>
        )}
      </div>
    </div>
  );
}
