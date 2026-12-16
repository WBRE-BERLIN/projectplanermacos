import { useState } from 'react';
import { BUNDESLAENDER, holidays } from '../core/calendar';
import { fmt, fromIso, toIso, ymd } from '../core/dates';
import { addTerminstand, deleteTerminstand, formatPreds, parsePreds, restoreTerminstand, updateTask } from '../core/ops';
import { schedule } from '../core/scheduler';
import type { ConstraintType, Segment, Task } from '../core/types';
import { CONSTRAINT_DE, LPH_NAMES } from '../core/types';
import { apply, set, useApp } from '../store';

function Modal({ title, children, onClose, footer, wide }: { title: string; children: React.ReactNode; onClose: () => void; footer: React.ReactNode; wide?: boolean }) {
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-label={title} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <div className="modal-title">
          {title}
          <button className="x" onClick={onClose} aria-label="Schließen">
            ×
          </button>
        </div>
        <div className="modal-body">{children}</div>
        <div className="modal-foot">{footer}</div>
      </div>
    </div>
  );
}

const Field = ({ label, children, span }: { label: string; children: React.ReactNode; span?: number }) => (
  <label className="field" style={span ? { gridColumn: `span ${span}` } : undefined}>
    <span>{label}</span>
    {children}
  </label>
);

const DateInput = ({ value, onChange, disabled }: { value?: number; onChange: (v: number | undefined) => void; disabled?: boolean }) => (
  <input type="date" disabled={disabled} value={value === undefined ? '' : toIso(value)} onChange={(e) => onChange(e.target.value ? fromIso(e.target.value) : undefined)} />
);

/** "Informationen zum Vorgang" */
export function TaskDialog({ id }: { id: number }) {
  const app = useApp();
  const p = app.project;
  const original = p.tasks.find((t) => t.id === id);
  const [t, setT] = useState<Task | undefined>(original ? { ...original, segments: original.segments?.map((s) => ({ ...s })) } : undefined);
  const [preds, setPreds] = useState(original ? formatPreds(original, p.tasks) : '');
  const [error, setError] = useState('');
  const close = () => set({ dialog: null });
  if (!t || !original) return null;
  const up = (patch: Partial<Task>) => setT({ ...t, ...patch });
  const segs = t.segments ?? [];
  const segTotal = segs.reduce((s, x) => s + x.duration, 0);
  const setSeg = (i: number, patch: Partial<Segment>) => up({ segments: segs.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const hasDate = t.constraint !== 'ASAP' && t.constraint !== 'ALAP';

  const ok = () => {
    const links = parsePreds(preds, p.tasks);
    if (!links) return setError('Vorgänger nicht lesbar. Beispiele: 3 oder 3AA+2t;5');
    if (links.some((l) => l.pred === id)) return setError('Ein Vorgang kann nicht sein eigener Vorgänger sein.');
    if (hasDate && t.constraintDate === undefined) return setError('Für diese Einschränkungsart fehlt das Datum.');
    const segments = segs.filter((s) => s.name.trim() || s.duration > 0);
    apply(
      (proj) => {
        let next = updateTask(proj, id, {
          name: t.name,
          duration: segments.length ? segments.reduce((s, x) => s + x.duration, 0) : t.duration,
          manual: t.manual,
          start: t.start,
          percent: t.percent,
          actualStart: t.percent > 0 ? (t.actualStart ?? original.start) : undefined,
          constraint: t.constraint,
          constraintDate: hasDate ? t.constraintDate : undefined,
          deadline: t.deadline,
          resources: t.resources,
          notes: t.notes,
          lph: t.lph,
          gewerk: t.gewerk || undefined,
          bereich: t.bereich || undefined,
          segments: segments.length ? segments : undefined,
          preds: links,
        });
        if (t.gewerk && !next.gewerke.some((g) => g.name === t.gewerk)) next = { ...next, gewerke: [...next.gewerke, { name: t.gewerk, color: '#4f7fd9' }] };
        return next;
      },
      { dialog: null },
    );
  };

  return (
    <Modal
      title="Informationen zum Vorgang"
      onClose={close}
      wide
      footer={
        <>
          <span className="error">{error}</span>
          <button onClick={close}>Abbrechen</button>
          <button className="primary" onClick={ok}>
            OK
          </button>
        </>
      }
    >
      <div className="form">
        <Field label="Name" span={4}>
          <input autoFocus value={t.name} onChange={(e) => up({ name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && ok()} />
        </Field>
        <Field label="Dauer (Arbeitstage)">
          <input type="number" min={0} disabled={original.summary || segs.length > 0} value={segs.length ? segTotal : t.duration} onChange={(e) => up({ duration: Math.max(0, Math.round(+e.target.value) || 0) })} />
        </Field>
        <Field label="% abgeschlossen">
          <input type="number" min={0} max={100} disabled={original.summary} value={t.percent} onChange={(e) => up({ percent: Math.min(100, Math.max(0, Math.round(+e.target.value) || 0)) })} />
        </Field>
        <Field label="Planungsmodus">
          <select disabled={original.summary} value={t.manual ? 'm' : 'a'} onChange={(e) => up({ manual: e.target.value === 'm' })}>
            <option value="a">Automatisch geplant</option>
            <option value="m">Manuell geplant</option>
          </select>
        </Field>
        <Field label={t.manual ? 'Anfang' : 'Anfang (berechnet)'}>
          <DateInput value={t.start} disabled={!t.manual || original.summary} onChange={(v) => v !== undefined && up({ start: v })} />
        </Field>

        <Field label="Einschränkungsart" span={2}>
          <select disabled={original.summary || t.manual} value={t.constraint} onChange={(e) => up({ constraint: e.target.value as ConstraintType })}>
            {(Object.keys(CONSTRAINT_DE) as ConstraintType[]).map((c) => (
              <option key={c} value={c}>
                {CONSTRAINT_DE[c]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Einschränkungstermin">
          <DateInput value={hasDate ? t.constraintDate : undefined} disabled={!hasDate || original.summary || t.manual} onChange={(v) => up({ constraintDate: v })} />
        </Field>
        <Field label="Stichtag">
          <DateInput value={t.deadline} onChange={(v) => up({ deadline: v })} />
        </Field>

        {!original.summary && t.percent > 0 && (
          <Field label="Tatsächlicher Anfang" span={4}>
            <DateInput value={t.actualStart ?? original.start} onChange={(v) => up({ actualStart: v })} />
          </Field>
        )}
        <Field label="Vorgänger (Zeilennr., z. B. 3AA+2t;5)" span={2}>
          <input value={preds} onChange={(e) => setPreds(e.target.value)} />
        </Field>
        <Field label="Ressourcennamen" span={2}>
          <input value={t.resources} onChange={(e) => up({ resources: e.target.value })} />
        </Field>

        <Field label="Leistungsphase (HOAI)" span={2}>
          <select value={t.lph ?? ''} onChange={(e) => up({ lph: e.target.value === '' ? undefined : +e.target.value })}>
            <option value="">–</option>
            {LPH_NAMES.map((n, i) => (
              <option key={i} value={i}>
                {n}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Gewerk">
          <input list="gewerke-dlg" value={t.gewerk ?? ''} onChange={(e) => up({ gewerk: e.target.value })} />
          <datalist id="gewerke-dlg">
            {p.gewerke.map((g) => (
              <option key={g.name} value={g.name} />
            ))}
          </datalist>
        </Field>
        <Field label="Bereich / Bauabschnitt">
          <input value={t.bereich ?? ''} onChange={(e) => up({ bereich: e.target.value })} />
        </Field>

        {!original.summary && (
          <div className="segments" style={{ gridColumn: 'span 4' }}>
            <div className="seg-head">
              <b>Segmente</b>
              <span>Kleine Planungsschritte innerhalb dieses Vorgangs. Die Dauer des Vorgangs ist ihre Summe{segs.length ? `: ${segTotal} Tage` : ''}.</span>
            </div>
            {segs.map((s, i) => (
              <div className="seg-row" key={s.id}>
                <span className="seg-no">{i + 1}</span>
                <input placeholder="Bezeichnung" value={s.name} onChange={(e) => setSeg(i, { name: e.target.value })} />
                <input type="number" min={0} value={s.duration} onChange={(e) => setSeg(i, { duration: Math.max(0, Math.round(+e.target.value) || 0) })} />
                <span>Tage</span>
                <button title="Nach oben" disabled={i === 0} onClick={() => up({ segments: segs.map((x, k) => (k === i - 1 ? segs[i] : k === i ? segs[i - 1] : x)) })}>
                  ↑
                </button>
                <button title="Segment entfernen" onClick={() => up({ segments: segs.filter((_, k) => k !== i) })}>
                  ×
                </button>
              </div>
            ))}
            <button
              onClick={() => {
                const nextId = segs.reduce((m, s) => Math.max(m, s.id), 0) + 1;
                // the first segment takes over the current duration
                up({ segments: [...segs, { id: nextId, name: '', duration: segs.length ? 1 : Math.max(1, t.duration) }] });
              }}
            >
              + Segment
            </button>
          </div>
        )}

        <Field label="Notizen" span={4}>
          <textarea rows={3} value={t.notes} onChange={(e) => up({ notes: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

/** "Projektinformationen": name, start, state for public holidays. */
export function ProjectDialog() {
  const app = useApp();
  const p = app.project;
  const [name, setName] = useState(p.name);
  const [start, setStart] = useState(p.start);
  const [land, setLand] = useState(p.calendar.bundesland);
  const [saturday, setSaturday] = useState(p.calendar.workWeek[6]);
  const close = () => set({ dialog: null });
  const year = ymd(start).y;
  const list = holidays(year, land);
  const ok = () =>
    apply(
      (proj) => {
        const workWeek = [...proj.calendar.workWeek];
        workWeek[6] = saturday;
        return schedule({ ...proj, name: name.trim() || proj.name, start, calendar: { ...proj.calendar, bundesland: land, workWeek } });
      },
      { dialog: null },
    );
  return (
    <Modal
      title="Projektinformationen"
      onClose={close}
      footer={
        <>
          <button onClick={close}>Abbrechen</button>
          <button className="primary" onClick={ok}>
            OK
          </button>
        </>
      }
    >
      <div className="form two">
        <Field label="Projektname" span={2}>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Anfangstermin">
          <DateInput value={start} onChange={(v) => v !== undefined && setStart(v)} />
        </Field>
        <Field label="Feiertage nach Bundesland">
          <select value={land} onChange={(e) => setLand(e.target.value)}>
            <option value="">Keine Feiertage</option>
            {Object.entries(BUNDESLAENDER).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <label className="check" style={{ gridColumn: 'span 2' }}>
          <input type="checkbox" checked={saturday} onChange={(e) => setSaturday(e.target.checked)} /> Samstag ist Arbeitstag
        </label>
        {land && (
          <div className="holiday-list" style={{ gridColumn: 'span 2' }}>
            <b>Arbeitsfreie Feiertage {year}</b>
            <div>
              {list.map((h) => (
                <span key={h.day}>
                  {fmt(h.day)} {h.name}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Terminstände: save the current schedule, compare against a saved one, or go back to it. */
export function StaendeDialog() {
  const app = useApp();
  const p = app.project;
  const [name, setName] = useState('');
  const close = () => set({ dialog: null });
  const add = () => {
    apply((proj) => addTerminstand(proj, name));
    setName('');
  };
  return (
    <Modal title="Terminstände" onClose={close} footer={<button className="primary" onClick={close}>Schließen</button>}>
      <p className="hint">
        Ein Terminstand hält den Plan fest, wie er jetzt ist. Später lässt er sich als graue Balken unter den aktuellen Terminen einblenden oder vollständig
        wiederherstellen.
      </p>
      <div className="add-row">
        <input placeholder={`Name, z. B. „Stand Bauherrenfreigabe ${fmt(p.start).slice(3)}“`} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button className="primary" onClick={add}>
          Aktuellen Stand speichern
        </button>
      </div>
      {p.terminstaende.length === 0 ? (
        <p className="empty">Noch kein Terminstand gespeichert.</p>
      ) : (
        <table className="list">
          <thead>
            <tr>
              <th>Name</th>
              <th>Gespeichert</th>
              <th>Ende</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {p.terminstaende.map((ts) => (
              <tr key={ts.id} className={app.compareId === ts.id ? 'on' : ''}>
                <td>{ts.name}</td>
                <td>{new Date(ts.created).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</td>
                <td>{fmt(ts.tasks.reduce((m, t) => Math.max(m, t.finish), ts.start))}</td>
                <td className="actions">
                  <button onClick={() => set({ compareId: app.compareId === ts.id ? undefined : ts.id })}>{app.compareId === ts.id ? 'Vergleich aus' : 'Vergleichen'}</button>
                  <button onClick={() => apply((proj) => restoreTerminstand(proj, ts.id), { dialog: null, selection: [] })} title="Der aktuelle Plan wird ersetzt; mit Rückgängig kommt er zurück.">
                    Wiederherstellen
                  </button>
                  <button onClick={() => apply((proj) => deleteTerminstand(proj, ts.id), app.compareId === ts.id ? { compareId: undefined } : {})}>Löschen</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}
