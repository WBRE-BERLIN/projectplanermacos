import { useState } from 'react';
import { taskCal } from '../core/calendar';
import { CUSTOM_TYPES, customKey, setCustomFields } from '../core/custom';
import { fmt } from '../core/dates';
import { addSplit, TEXT_FIELDS, updateTask } from '../core/ops';
import { leafDuration, schedule, validSplits, workParts } from '../core/scheduler';
import type { CustomField, CustomType } from '../core/types';
import { apply, getState, set, setColumns, setCustomFilters, useApp } from '../store';
import { actions } from './actions';
import { Field, Modal } from './Dialogs';
import { fieldDef, FIELDS } from './fields';
import { FILTER_OPS, type CustomFilter, type FilterOp } from './rows';

const close = () => set({ dialog: null });

/** One line of text, e.g. a new column heading or the target of "Gehe zu". */
export function PromptDialog({ title, label, value, ok }: { title: string; label: string; value: string; ok: (text: string) => string | void }) {
  const [text, setText] = useState(value);
  const [error, setError] = useState('');
  const done = () => {
    const message = ok(text);
    if (message) setError(message);
    else if (getState().dialog?.type === 'prompt') close();
  };
  return (
    <Modal
      title={title}
      onClose={close}
      footer={
        <>
          <span className="error">{error}</span>
          <button onClick={close}>Abbrechen</button>
          <button className="primary" onClick={done}>
            OK
          </button>
        </>
      }
    >
      <div className="form two">
        <Field label={label} span={2}>
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()} onKeyDown={(e) => e.key === 'Enter' && done()} />
        </Field>
      </div>
    </Modal>
  );
}

/** "Ersetzen": search one text field and replace hit by hit or all at once. */
export function ReplaceDialog() {
  const [find, setFind] = useState('');
  const [repl, setRepl] = useState('');
  const [key, setKey] = useState<(typeof TEXT_FIELDS)[number][0]>('name');
  const [note, setNote] = useState('');
  const next = () => setNote(actions.find(find, 1, key) ? '' : 'Nicht gefunden.');
  return (
    <Modal
      title="Suchen und Ersetzen"
      onClose={close}
      footer={
        <>
          <span className="error" style={{ color: 'var(--muted)' }}>
            {note}
          </span>
          <button disabled={!find.trim()} onClick={next}>
            Weitersuchen
          </button>
          <button disabled={!find.trim()} onClick={() => setNote(actions.replaceOne(find, repl, key) ? 'Ersetzt.' : '')}>
            Ersetzen
          </button>
          <button
            disabled={!find.trim()}
            onClick={() => {
              const n = actions.replaceAll(find, repl, key);
              setNote(n ? `In ${n} ${n === 1 ? 'Vorgang' : 'Vorgängen'} ersetzt.` : 'Nicht gefunden.');
            }}
          >
            Alle ersetzen
          </button>
          <button className="primary" onClick={close}>
            Schließen
          </button>
        </>
      }
    >
      <div className="form two">
        <Field label="Suchen nach">
          <input autoFocus value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && next()} />
        </Field>
        <Field label="Ersetzen durch">
          <input value={repl} onChange={(e) => setRepl(e.target.value)} />
        </Field>
        <Field label="Feld" span={2}>
          <select value={key} onChange={(e) => setKey(e.target.value as typeof key)}>
            {TEXT_FIELDS.map(([k, name]) => (
              <option key={k} value={k}>
                {name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <p className="hint" style={{ marginTop: 10 }}>
        Groß- und Kleinschreibung spielt keine Rolle. „Ersetzen“ ändert den markierten Vorgang und springt zum nächsten Treffer; alles lässt sich rückgängig machen.
      </p>
    </Modal>
  );
}

/** "Vorgang unterbrechen": pauses inside a task. */
export function SplitDialog({ id }: { id: number }) {
  const p = useApp().project;
  const t = p.tasks.find((x) => x.id === id);
  const [after, setAfter] = useState(t ? Math.max(1, Math.floor(leafDuration(t) / 2)) : 1);
  const [days, setDays] = useState(5);
  const [error, setError] = useState('');
  if (!t) return null;
  const splits = validSplits(t);
  const parts = workParts(t, taskCal(p, t));
  const add = () => {
    let message = '';
    apply((proj) => {
      const r = addSplit(proj, id, after, days);
      if (typeof r === 'string') {
        message = r;
        return proj;
      }
      return r;
    });
    setError(message);
  };
  return (
    <Modal
      title="Vorgang unterbrechen"
      onClose={close}
      footer={
        <>
          <span className="error">{error}</span>
          <button disabled={!splits.length} onClick={() => apply((proj) => updateTask(proj, id, { splits: undefined }))}>
            Alle entfernen
          </button>
          <button className="primary" onClick={close}>
            Schließen
          </button>
        </>
      }
    >
      <p className="hint">
        <b>{t.name}</b> · {t.duration} Arbeitstage · {fmt(t.start)} – {fmt(t.finish)}
        <br />
        Während einer Unterbrechung ruht der Vorgang. Seine Dauer bleibt gleich, das Ende verschiebt sich.
      </p>
      <div className="add-row split-add">
        <span>Nach</span>
        <input type="number" min={1} max={Math.max(1, t.duration - 1)} value={after} onChange={(e) => setAfter(Math.round(+e.target.value) || 0)} />
        <span>Arbeitstagen für</span>
        <input type="number" min={1} value={days} onChange={(e) => setDays(Math.round(+e.target.value) || 0)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <span>Arbeitstage</span>
        <button className="primary" onClick={add}>
          Unterbrechen
        </button>
      </div>
      {splits.length === 0 ? (
        <p className="empty">Der Vorgang läuft ohne Unterbrechung durch.</p>
      ) : (
        <table className="list">
          <thead>
            <tr>
              <th>Abschnitt</th>
              <th>Von</th>
              <th>Bis</th>
              <th>Danach Unterbrechung</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {parts.map((part, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{fmt(part.start)}</td>
                <td>{fmt(part.finish)}</td>
                <td>{splits[i] ? `${splits[i].days} Arbeitstage` : ''}</td>
                <td className="actions">
                  {splits[i] && <button onClick={() => apply((proj) => updateTask(proj, id, { splits: splits.filter((_, k) => k !== i) }))}>Entfernen</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}

/** "Benutzerdefinierte Felder": the plan's own columns. */
export function CustomFieldsDialog() {
  const p = useApp().project;
  const [fields, setFields] = useState<(CustomField & { optionText?: string })[]>((p.customFields ?? []).map((f) => ({ ...f, optionText: (f.options ?? []).join(', ') })));
  const [error, setError] = useState('');
  const up = (i: number, patch: Partial<CustomField & { optionText: string }>) => setFields(fields.map((f, k) => (k === i ? { ...f, ...patch } : f)));
  const ok = () => {
    const clean: CustomField[] = [];
    for (const f of fields) {
      const name = f.name.trim();
      if (!name) return setError('Jedes Feld braucht einen Namen.');
      if (clean.some((x) => x.name.toLowerCase() === name.toLowerCase()) || Object.values(FIELDS).some((x) => x.title.toLowerCase() === name.toLowerCase())) return setError(`Den Namen „${name}“ gibt es schon.`);
      const options = f.type === 'list' ? [...new Set((f.optionText ?? '').split(/[,;\n]/).map((o) => o.trim()).filter(Boolean))] : undefined;
      if (f.type === 'list' && !options!.length) return setError(`„${name}“: Die Auswahlliste braucht mindestens einen Eintrag.`);
      clean.push({ id: f.id, name, type: f.type, ...(options ? { options } : {}) });
    }
    const known = new Set((p.customFields ?? []).map((f) => f.id));
    apply((proj) => schedule(setCustomFields(proj, clean)), { dialog: null });
    // new fields appear as columns at once; columns of removed fields go
    const columns = getState().columns.filter((c) => !c.key.startsWith('cf:') || clean.some((f) => customKey(f.id) === c.key));
    const added = clean.filter((f) => !known.has(f.id) && !columns.some((c) => c.key === customKey(f.id)));
    const next = getState().project;
    setColumns([...columns, ...added.map((f) => ({ key: customKey(f.id), width: fieldDef(customKey(f.id), next)?.width ?? 120 }))]);
  };
  return (
    <Modal
      title="Eigene Felder"
      wide
      onClose={close}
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
      <p className="hint">Eigene Felder gehören zu diesem Plan und stehen als Spalten, in Filtern und im Dialog „Informationen zum Vorgang“ bereit.</p>
      {fields.map((f, i) => (
        <div className="cf-row" key={f.id}>
          <input placeholder="Name, z. B. Vergabeeinheit" value={f.name} onChange={(e) => up(i, { name: e.target.value })} />
          <select value={f.type} onChange={(e) => up(i, { type: e.target.value as CustomType })}>
            {CUSTOM_TYPES.map(([k, name]) => (
              <option key={k} value={k}>
                {name}
              </option>
            ))}
          </select>
          {f.type === 'list' ? <input placeholder="Einträge, durch Komma getrennt" value={f.optionText ?? ''} onChange={(e) => up(i, { optionText: e.target.value })} /> : <span />}
          <button title="Feld entfernen (seine Werte gehen verloren)" onClick={() => setFields(fields.filter((_, k) => k !== i))}>
            ×
          </button>
        </div>
      ))}
      {fields.length === 0 && <p className="empty">Noch kein eigenes Feld.</p>}
      <button onClick={() => setFields([...fields, { id: `f${Date.now().toString(36)}${fields.length}`, name: '', type: 'text' }])}>+ Feld</button>
    </Modal>
  );
}

const NO_FILTER = ['info', 'mode', 'baseStart', 'baseFinish', 'variance', 'varianceStart'];
const emptyFilter = (): CustomFilter => ({ name: '', any: false, conds: [{ key: 'name', op: 'contains', value: '' }] });

/** "Eigener Filter": conditions on columns, kept under a name. */
export function FilterDialog() {
  const app = useApp();
  const p = app.project;
  const current = app.filter.startsWith('custom:') ? app.customFilters.find((f) => f.name === app.filter.slice(7)) : undefined;
  const [original, setOriginal] = useState(current?.name ?? '');
  const [f, setF] = useState<CustomFilter>(current ? { ...current, conds: current.conds.map((c) => ({ ...c })) } : emptyFilter());
  const [error, setError] = useState('');
  const keys = [...Object.keys(FIELDS).filter((k) => !NO_FILTER.includes(k)), ...(p.customFields ?? []).map((c) => customKey(c.id))];
  const cond = (i: number, patch: Partial<CustomFilter['conds'][number]>) => setF({ ...f, conds: f.conds.map((c, k) => (k === i ? { ...c, ...patch } : c)) });
  const pick = (name: string) => {
    const hit = app.customFilters.find((x) => x.name === name);
    setOriginal(hit?.name ?? '');
    setF(hit ? { ...hit, conds: hit.conds.map((c) => ({ ...c })) } : emptyFilter());
    setError('');
  };
  const save = () => {
    const name = f.name.trim();
    if (!name) return setError('Der Filter braucht einen Namen.');
    if (name !== original && app.customFilters.some((x) => x.name === name)) return setError(`Einen Filter „${name}“ gibt es schon.`);
    const conds = f.conds.filter((c) => c.op === 'empty' || c.op === 'notempty' || c.value.trim());
    if (!conds.length) return setError('Mindestens eine Bedingung mit Wert angeben.');
    const saved = { name, any: f.any, conds };
    setCustomFilters(original ? app.customFilters.map((x) => (x.name === original ? saved : x)) : [...app.customFilters, saved]);
    set({ filter: `custom:${name}`, dialog: null });
  };
  const remove = () => {
    setCustomFilters(app.customFilters.filter((x) => x.name !== original));
    if (app.filter === `custom:${original}`) set({ filter: 'all' });
    pick('');
  };
  return (
    <Modal
      title="Eigener Filter"
      wide
      onClose={close}
      footer={
        <>
          <span className="error">{error}</span>
          {original && (
            <button style={{ marginRight: 'auto' }} onClick={remove}>
              Filter löschen
            </button>
          )}
          <button onClick={close}>Abbrechen</button>
          <button className="primary" onClick={save}>
            Speichern und anwenden
          </button>
        </>
      }
    >
      <div className="form">
        <Field label="Filter" span={2}>
          <select value={original} onChange={(e) => pick(e.target.value)}>
            <option value="">Neuer Filter</option>
            {app.customFilters.map((x) => (
              <option key={x.name} value={x.name}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Name" span={2}>
          <input autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
      </div>
      <div className="conds">
        {f.conds.map((c, i) => (
          <div className="cond-row" key={i}>
            <span className="cond-join">{i === 0 ? 'Zeige, wenn' : f.any ? 'oder' : 'und'}</span>
            <select value={c.key} onChange={(e) => cond(i, { key: e.target.value })}>
              {keys.map((k) => (
                <option key={k} value={k}>
                  {fieldDef(k, p)?.title}
                </option>
              ))}
            </select>
            <select value={c.op} onChange={(e) => cond(i, { op: e.target.value as FilterOp })}>
              {FILTER_OPS.map(([k, name]) => (
                <option key={k} value={k}>
                  {name}
                </option>
              ))}
            </select>
            <input disabled={c.op === 'empty' || c.op === 'notempty'} placeholder="Wert, z. B. Rohbau, 10t, 01.03.2027" value={c.value} onChange={(e) => cond(i, { value: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} />
            <button title="Bedingung entfernen" disabled={f.conds.length === 1} onClick={() => setF({ ...f, conds: f.conds.filter((_, k) => k !== i) })}>
              ×
            </button>
          </div>
        ))}
      </div>
      <div className="cond-foot">
        <button disabled={f.conds.length >= 6} onClick={() => setF({ ...f, conds: [...f.conds, { key: 'name', op: 'contains', value: '' }] })}>
          + Bedingung
        </button>
        <label className="check">
          <input type="checkbox" checked={f.any} onChange={(e) => setF({ ...f, any: e.target.checked })} /> Eine Bedingung genügt (oder)
        </label>
      </div>
    </Modal>
  );
}
