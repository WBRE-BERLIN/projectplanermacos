import { useEffect, useState } from 'react';
import { linkText } from '../core/ops';
import { fmt } from '../core/dates';
import { CONSTRAINT_DE, type Project, type Task } from '../core/types';
import { apply, set, useApp } from '../store';
import { commitCell, editText, fieldDef } from './fields';

/** One field of the task; typed text is taken over on Enter or when the field is left. */
function Cell({ p, t, name, wide }: { p: Project; t: Task; name: string; wide?: boolean }) {
  const def = fieldDef(name, p);
  const shown = editText(t, name, p);
  const [text, setText] = useState(shown);
  const [error, setError] = useState('');
  useEffect(() => {
    setText(shown);
    setError('');
  }, [shown, t.id]);
  const locked = !def?.editable || (t.summary && ['duration', 'start', 'finish', 'percent'].includes(name));
  const commit = () => {
    if (text === shown) return;
    const res = commitCell(p, t.id, name, text);
    if (typeof res === 'string') setError(res);
    else apply(() => res);
  };
  return (
    <label className={`field${wide ? ' wide' : ''}`}>
      <span>{def?.title ?? name}</span>
      <input
        aria-label={`Maske ${def?.title ?? name}`}
        value={text}
        disabled={locked}
        title={error || undefined}
        className={error ? 'bad' : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setText(shown);
          e.stopPropagation();
        }}
      />
    </label>
  );
}

/** "Vorgangsmaske": the lower half of the split view, with the selected task and its links. */
export function TaskForm() {
  const app = useApp();
  const p = app.project;
  const [h, setH] = useState(210);
  const t = app.selection.length ? p.tasks.find((x) => x.id === app.selection[0]) : undefined;
  const index = t ? p.tasks.indexOf(t) : -1;
  const step = (d: number) => {
    const n = p.tasks[index < 0 ? 0 : index + d];
    if (n) set({ selection: [n.id], scrollTo: { id: n.id, n: (app.scrollTo?.n ?? 0) + 1 } });
  };
  const resize = (e: React.PointerEvent) => {
    const y0 = e.clientY;
    const h0 = h;
    const onMove = (ev: PointerEvent) => setH(Math.min(Math.max(h0 - (ev.clientY - y0), 120), window.innerHeight - 260));
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  const no = (id: number) => p.tasks.findIndex((x) => x.id === id) + 1;
  const succs = t ? p.tasks.filter((x) => x.preds.some((l) => l.pred === t.id)) : [];
  return (
    <div className="task-form" style={{ height: h }}>
      <div className="form-split" onPointerDown={resize} title="Ziehen: Höhe ändern" />
      {!t ? (
        <div className="empty">Vorgangsmaske: Markieren Sie oben einen Vorgang.</div>
      ) : (
        <div className="tf-body">
          <div className="tf-fields">
            <div className="tf-head">
              <b>
                {index + 1} · {t.summary ? 'Sammelvorgang' : t.duration === 0 ? 'Meilenstein' : 'Vorgang'}
              </b>
              <span className="muted">
                {t.manual ? 'manuell geplant' : 'automatisch geplant'} · {CONSTRAINT_DE[t.constraint ?? 'ASAP']}
                {t.constraintDate !== undefined ? ` ${fmt(t.constraintDate)}` : ''}
                {t.critical ? ' · kritisch' : ''}
                {t.slack !== undefined && !t.summary ? ` · Puffer ${String(t.slack).replace('.', ',')} t` : ''}
              </span>
              <span className="spacer" />
              <button disabled={index <= 0} onClick={() => step(-1)}>
                ‹ Vorheriger
              </button>
              <button disabled={index >= p.tasks.length - 1} onClick={() => step(1)}>
                Nächster ›
              </button>
              <button onClick={() => set({ dialog: { type: 'task', id: t.id } })}>Alle Angaben …</button>
            </div>
            <div className="tf-grid">
              <Cell p={p} t={t} name="name" wide />
              <Cell p={p} t={t} name="duration" />
              <Cell p={p} t={t} name="start" />
              <Cell p={p} t={t} name="finish" />
              <Cell p={p} t={t} name="percent" />
              <Cell p={p} t={t} name="resources" wide />
              <Cell p={p} t={t} name="gewerk" />
              <Cell p={p} t={t} name="lph" />
              <Cell p={p} t={t} name="deadline" />
              <Cell p={p} t={t} name="notes" wide />
            </div>
          </div>
          <LinkList title="Vorgänger" rows={t.preds.map((l) => ({ id: l.pred, text: linkText(l), pred: l.pred, succ: t.id }))} p={p} no={no} />
          <LinkList title="Nachfolger" rows={succs.flatMap((s) => s.preds.filter((l) => l.pred === t.id).map((l) => ({ id: s.id, text: linkText(l), pred: t.id, succ: s.id })))} p={p} no={no} />
        </div>
      )}
    </div>
  );
}

function LinkList({ title, rows, p, no }: { title: string; rows: { id: number; text: string; pred: number; succ: number }[]; p: Project; no: (id: number) => number }) {
  return (
    <div className="tf-links">
      <table className="insp-table">
        <thead>
          <tr>
            <th>Nr.</th>
            <th>{title}</th>
            <th>Art</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const o = p.tasks.find((x) => x.id === r.id);
            return (
              <tr key={`${r.pred}-${r.succ}`} title="Klick: zum Vorgang · Doppelklick: Verknüpfung bearbeiten" onClick={() => set({ selection: [r.id] })} onDoubleClick={() => set({ dialog: { type: 'link', pred: r.pred, succ: r.succ } })}>
                <td>{no(r.id)}</td>
                <td>{o?.name ?? '?'}</td>
                <td>{r.text || 'EA'}</td>
              </tr>
            );
          })}
          {!rows.length && (
            <tr>
              <td colSpan={3} className="muted">
                keine
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
