import { useEffect, useMemo, useRef, useState } from 'react';
import { assign, findResource, hoursText, parseAssign, RES_TYPE_DE, totalsOf } from '../core/resources';
import type { Resource } from '../core/types';
import { apply, set, useApp } from '../store';
import { Modal } from './Dialogs';
import './views/resources.css';

const de = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
const euro = (n: number) => `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

function readNumber(text: string): number | undefined {
  const m = /\d[\d.]*(?:,\d+)?/.exec(text.trim());
  if (!m) return undefined;
  const n = Number(m[0].replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
}

/** What the field behind a resource means. */
const suffix = (r: Resource) => (r.type === 'work' ? '%' : r.type === 'material' ? r.unit || 'Einh.' : '€');

function Tri({ state, label, onChange }: { state: 'all' | 'some' | 'none'; label: string; onChange: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 'some';
  }, [state]);
  return <input ref={ref} type="checkbox" aria-label={label} checked={state === 'all'} onChange={onChange} />;
}

/** "Ressourcen zuordnen": stays open while tasks are picked and resources given or taken, as in MS Project. */
export function AssignDialog() {
  const app = useApp();
  const p = app.project;
  const close = () => set({ dialog: null });
  const tasks = useMemo(() => p.tasks.filter((t) => app.selection.includes(t.id) && !t.summary), [p.tasks, app.selection]);
  const ids = useMemo(() => tasks.map((t) => t.id), [tasks]);
  const resources = p.resources ?? [];
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  // what was typed behind a resource, until it is assigned
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [fresh, setFresh] = useState('');
  const [note, setNote] = useState('');

  /** Per resource: on how many of the tasks it is, and with what. */
  const state = useMemo(() => {
    const m = new Map<number, { count: number; values: number[] }>();
    for (const t of tasks) {
      for (const a of parseAssign(t.resources)) {
        const r = findResource(resources, a.name);
        if (!r) continue;
        const s = m.get(r.id) ?? { count: 0, values: [] };
        s.count++;
        s.values.push(r.type === 'work' ? a.units * 100 : (a.qty ?? (r.type === 'material' ? 1 : 0)));
        m.set(r.id, s);
      }
    }
    return m;
  }, [tasks, resources]);

  const shown = resources.filter((r) => {
    const q = query.trim().toLowerCase();
    return !q || r.name.toLowerCase().includes(q) || (r.group ?? '').toLowerCase().includes(q) || (r.initials ?? '').toLowerCase().includes(q);
  });

  const current = (r: Resource): string => {
    if (typed[r.id] !== undefined) return typed[r.id];
    const s = state.get(r.id);
    if (!s) return r.type === 'work' ? '100' : '';
    return s.values.every((v) => Math.abs(v - s.values[0]) < 0.0001) ? de(s.values[0]) : '';
  };

  const valueOf = (r: Resource): { units?: number; qty?: number } | string => {
    const text = current(r);
    const n = text.trim() ? readNumber(text) : undefined;
    if (text.trim() && n === undefined) return `„${text}“ bei ${r.name} ist keine Zahl.`;
    if (r.type === 'work') return { units: (n ?? 100) / 100 };
    return { qty: n ?? (r.type === 'material' ? 1 : 0) };
  };

  const give = (list: Resource[]) => {
    if (!ids.length || !list.length) return;
    const values: [string, { units?: number; qty?: number }][] = [];
    for (const r of list) {
      const v = valueOf(r);
      if (typeof v === 'string') return setNote(v);
      values.push([r.name, v]);
    }
    apply((proj) => values.reduce((q, [name, v]) => assign(q, ids, name, v), proj));
    setTyped((t) => Object.fromEntries(Object.entries(t).filter(([id]) => !list.some((r) => r.id === Number(id)))));
    setNote('');
  };

  const take = (list: Resource[]) => {
    if (!ids.length || !list.length) return;
    apply((proj) => list.reduce((q, r) => assign(q, ids, r.name, undefined), proj));
    setNote('');
  };

  const add = () => {
    const name = fresh.trim().replace(/[;[\]]/g, '');
    if (!name) return;
    const there = findResource(resources, name);
    if (there) {
      setPicked([there.id]);
      setQuery('');
      setFresh('');
      return setNote(`„${there.name}“ gibt es schon; sie ist jetzt markiert.`);
    }
    const id = resources.reduce((m, r) => Math.max(m, r.id), 0) + 1;
    apply((proj) => ({ ...proj, resources: [...(proj.resources ?? []), { id, name, type: 'work', maxUnits: 1 }] }));
    setPicked([id]);
    setQuery('');
    setFresh('');
    setNote('');
  };

  const pick = (id: number, e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) => {
    if (e.metaKey || e.ctrlKey) setPicked((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
    else if (e.shiftKey && picked.length) {
      const a = shown.findIndex((r) => r.id === picked[picked.length - 1]);
      const b = shown.findIndex((r) => r.id === id);
      setPicked(shown.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => r.id));
    } else setPicked([id]);
  };

  const chosen = resources.filter((r) => picked.includes(r.id));
  const sums = totalsOf(p);
  const work = tasks.reduce((a, t) => a + (sums.get(t.id)?.work ?? 0), 0);
  const cost = tasks.reduce((a, t) => a + (sums.get(t.id)?.total ?? 0), 0);

  return (
    <Modal
      title="Ressourcen zuordnen"
      wide
      onClose={close}
      footer={
        <>
          <span className="assign-sum">
            {tasks.length} {tasks.length === 1 ? 'Vorgang' : 'Vorgänge'} markiert · Arbeit {hoursText(work)} · Kosten {euro(cost)}
          </span>
          <button onClick={() => take(chosen)} disabled={!ids.length || !chosen.some((r) => state.has(r.id))}>
            Entfernen
          </button>
          <button className="primary" onClick={() => give(chosen)} disabled={!ids.length || !chosen.length}>
            Zuordnen
          </button>
          <button onClick={close}>Schließen</button>
        </>
      }
    >
      {!ids.length && <p className="hint">Kein Vorgang markiert. Markieren Sie im Plan einen oder mehrere Vorgänge (keine Sammelvorgänge); der Dialog kann dabei offen bleiben.</p>}
      <div className="assign-top">
        <input placeholder="Ressource suchen …" aria-label="Ressource suchen" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
      </div>
      <div className="assign-list">
        {shown.length ? (
          <table className="list">
            <thead>
              <tr>
                <th />
                <th>Ressourcenname</th>
                <th>Art</th>
                <th>Gruppe</th>
                <th>Einheiten</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const s = state.get(r.id);
                const tri = !s ? 'none' : s.count === tasks.length ? 'all' : 'some';
                return (
                  <tr key={r.id} className={picked.includes(r.id) ? 'on' : ''} onClick={(e) => pick(r.id, e)}>
                    <td className="chk" onClick={(e) => e.stopPropagation()}>
                      <Tri state={tri} label={`${r.name} zuordnen`} onChange={() => (tri === 'all' ? take([r]) : give([r]))} />
                    </td>
                    <td title={tri === 'some' ? `Nur ${s!.count} von ${tasks.length} markierten Vorgängen zugeordnet` : undefined}>{r.name}</td>
                    <td className="kind">{RES_TYPE_DE[r.type]}</td>
                    <td className="kind">{r.group ?? ''}</td>
                    <td className="amount" onClick={(e) => e.stopPropagation()}>
                      <input
                        aria-label={`Einheiten ${r.name}`}
                        value={current(r)}
                        placeholder={s && typed[r.id] === undefined && current(r) === '' ? 'versch.' : ''}
                        onChange={(e) => setTyped({ ...typed, [r.id]: e.target.value })}
                        onFocus={() => !picked.includes(r.id) && setPicked([r.id])}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            give([r]);
                          }
                          if (e.key === 'Escape' && typed[r.id] !== undefined) {
                            e.stopPropagation();
                            setTyped(Object.fromEntries(Object.entries(typed).filter(([id]) => Number(id) !== r.id)));
                          }
                        }}
                      />
                      <span>{suffix(r)}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="assign-none">{resources.length ? 'Keine Ressource passt zur Suche.' : 'Der Plan hat noch keine Ressourcen. Legen Sie unten die erste an.'}</div>
        )}
      </div>
      <div className="assign-top" style={{ marginTop: 10, marginBottom: 0 }}>
        <input
          placeholder="Neue Ressource: Name"
          aria-label="Neue Ressource"
          value={fresh}
          onChange={(e) => setFresh(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
        <button onClick={add} disabled={!fresh.trim()}>
          Anlegen
        </button>
      </div>
      <p className="hint" style={{ margin: '10px 0 0' }}>
        {note || 'Arbeit in Prozent der Arbeitszeit, Material als Menge, Kosten als Betrag. Art, Kapazität und Kostensätze stehen in „Ressource: Tabelle“.'}
      </p>
    </Modal>
  );
}
