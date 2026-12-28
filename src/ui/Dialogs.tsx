import { useState } from 'react';
import { BUNDESLAENDER, getCal, holidays, taskCal } from '../core/calendar';
import { day, fmt, fromIso, toIso, today, ymd } from '../core/dates';
import { LIGHTS } from '../core/custom';
import { SEGMENT_VORLAGEN } from '../core/bau';
import { addRecurring, addTerminstand, deleteTerminstand, draftFrom, restoreTerminstand, setLink, updateTerminstand } from '../core/ops';
import { projectFinish, schedule } from '../core/scheduler';
import type { ConstraintType, CustomValue, DurUnit, LinkType, Rolle, Segment, Stoerung, Task } from '../core/types';
import { CONSTRAINT_DE, LINK_DE, LPH_NAMES, ROLLEN } from '../core/types';
import { ask } from '../files';
import { apply, getState, load, set, setColumns, useApp } from '../store';

export function Modal({ title, children, onClose, footer, wide }: { title: string; children: React.ReactNode; onClose: () => void; footer: React.ReactNode; wide?: boolean }) {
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

export const Field = ({ label, children, span }: { label: string; children: React.ReactNode; span?: number }) => (
  <label className="field" style={span ? { gridColumn: `span ${span}` } : undefined}>
    <span>{label}</span>
    {children}
  </label>
);

export const DateInput = ({ value, onChange, disabled }: { value?: number; onChange: (v: number | undefined) => void; disabled?: boolean }) => (
  <input type="date" disabled={disabled} value={value === undefined ? '' : toIso(value)} onChange={(e) => onChange(e.target.value ? fromIso(e.target.value) : undefined)} />
);

const LINK_NAMES: Record<LinkType, string> = {
  FS: 'Ende-Anfang (EA)',
  SS: 'Anfang-Anfang (AA)',
  FF: 'Ende-Ende (EE)',
  SF: 'Anfang-Ende (AE)',
};

interface LinkRow {
  nr: string;
  type: LinkType;
  lag: number;
  unit?: 'e' | '%';
}

/** Predecessors or successors as a small table: row number, name, type, lag. */
function LinkTable({ title, rows, onChange, names, own }: { title: string; rows: LinkRow[]; onChange: (rows: LinkRow[]) => void; names: string[]; own: number }) {
  const up = (i: number, patch: Partial<LinkRow>) => onChange(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  return (
    <div className="link-table">
      <b>{title}</b>
      {rows.length > 0 && (
        <div className="link-row head">
          <span>Nr.</span>
          <span>Vorgangsname</span>
          <span>Art</span>
          <span>Zeitabstand</span>
          <span />
        </div>
      )}
      {rows.map((r, i) => {
        const n = +r.nr;
        const name = r.nr.trim() === '' ? '' : n === own ? 'der Vorgang selbst' : (names[n - 1] ?? 'gibt es nicht');
        return (
          <div className="link-row" key={i}>
            <input type="number" min={1} aria-label={`${title} Nr.`} value={r.nr} onChange={(e) => up(i, { nr: e.target.value })} />
            <span className={`link-name${names[n - 1] === undefined || n === own ? ' bad' : ''}`}>{name}</span>
            <select value={r.type} onChange={(e) => up(i, { type: e.target.value as LinkType })}>
              {(Object.keys(LINK_DE) as LinkType[]).map((k) => (
                <option key={k} value={k}>
                  {LINK_NAMES[k]}
                </option>
              ))}
            </select>
            <span className="lag">
              <input type="number" step="any" aria-label="Zeitabstand" title="Tage; Stunden als Bruchteil, z. B. 0,5 für einen halben Tag" value={r.lag} onChange={(e) => up(i, { lag: Math.round((+e.target.value || 0) * 1000) / 1000 })} />
              <select aria-label="Einheit des Zeitabstands" value={r.unit ?? ''} onChange={(e) => up(i, { unit: (e.target.value || undefined) as LinkRow['unit'] })}>
                <option value="">Arbeitstage</option>
                <option value="e">fortlaufende Tage</option>
                <option value="%">% der Dauer des Vorgängers</option>
              </select>
            </span>
            <button title="Verknüpfung entfernen" onClick={() => onChange(rows.filter((_, k) => k !== i))}>
              ×
            </button>
          </div>
        );
      })}
      <button onClick={() => onChange([...rows, { nr: '', type: 'FS', lag: 0 }])}>+ {title === 'Vorgänger' ? 'Vorgänger' : 'Nachfolger'}</button>
    </div>
  );
}

const TASK_TABS = ['Allgemein', 'Vorgänger und Nachfolger', 'Segmente', 'Bau und Störungen', 'Weitere'] as const;

/** "Informationen zum Vorgang" */
export function TaskDialog({ id }: { id: number }) {
  const app = useApp();
  const p = app.project;
  const original = p.tasks.find((t) => t.id === id);
  const rowOf = (taskId: number) => String(p.tasks.findIndex((x) => x.id === taskId) + 1);
  const [t, setT] = useState<Task | undefined>(original ? { ...original, segments: original.segments?.map((s) => ({ ...s })), custom: { ...(original.custom ?? {}) } } : undefined);
  const [preds, setPreds] = useState<LinkRow[]>((original?.preds ?? []).map((l) => ({ nr: rowOf(l.pred), type: l.type, lag: l.lag, unit: l.unit })));
  const [succs, setSuccs] = useState<LinkRow[]>(
    p.tasks.flatMap((x) => {
      const l = x.preds.find((k) => k.pred === id);
      return l ? [{ nr: rowOf(x.id), type: l.type, lag: l.lag, unit: l.unit }] : [];
    }),
  );
  const [attachments, setAttachments] = useState((original?.attachments ?? []).join('\n'));
  const [tab, setTab] = useState<(typeof TASK_TABS)[number]>('Allgemein');
  const [error, setError] = useState('');
  const close = () => set({ dialog: null });
  if (!t || !original) return null;
  const up = (patch: Partial<Task>) => setT({ ...t, ...patch });
  const segs = t.segments ?? [];
  const segTotal = segs.reduce((s, x) => s + x.duration, 0);
  // the duration is kept in days; the dialog shows it in the unit of the task
  const durPer = t.elapsed ? 1440 : taskCal(p, { ...t, summary: false }).perDay;
  const durUnit: DurUnit = (original.summary ? undefined : t.durUnit) ?? 'd';
  const durFactor = durUnit === 'min' ? 1 / durPer : durUnit === 'h' ? 60 / durPer : durUnit === 'w' ? (t.elapsed ? 7 : 5) : durUnit === 'mo' ? (t.elapsed ? 30 : 20) : 1;
  const setSeg = (i: number, patch: Partial<Segment>) => up({ segments: segs.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const hasDate = t.constraint !== 'ASAP' && t.constraint !== 'ALAP';
  const stoer = (t.stoerungen ?? []).filter((x) => x.text.trim() || x.days > 0);
  const setStoer = (i: number, patch: Partial<Stoerung>) => up({ stoerungen: (t.stoerungen ?? []).map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  const ownRow = +rowOf(id);
  const names = p.tasks.map((x) => x.name);
  const fields = p.customFields ?? [];
  const setCf = (fieldId: string, v: CustomValue | undefined) => {
    const custom = { ...(t.custom ?? {}) };
    if (v === undefined || v === '' || v === false) delete custom[fieldId];
    else custom[fieldId] = v;
    up({ custom });
  };

  /** Reads a link table; a string is the complaint. */
  const read = (rows: LinkRow[], what: string): { id: number; type: LinkType; lag: number; unit?: 'e' | '%' }[] | string => {
    const out: { id: number; type: LinkType; lag: number; unit?: 'e' | '%' }[] = [];
    for (const r of rows) {
      if (r.nr.trim() === '') continue;
      const target = p.tasks[+r.nr - 1];
      if (!target) return `${what}: Einen Vorgang Nr. ${r.nr} gibt es nicht.`;
      if (target.id === id) return `Ein Vorgang kann nicht sein eigener ${what} sein.`;
      if (!out.some((x) => x.id === target.id)) out.push({ id: target.id, type: r.type, lag: r.lag, unit: r.unit });
    }
    return out;
  };

  const ok = () => {
    const before = read(preds, 'Vorgänger');
    const after = read(succs, 'Nachfolger');
    const fail = (message: string, where: (typeof TASK_TABS)[number]) => {
      setTab(where);
      setError(message);
    };
    if (typeof before === 'string') return fail(before, 'Vorgänger und Nachfolger');
    if (typeof after === 'string') return fail(after, 'Vorgänger und Nachfolger');
    if (hasDate && t.constraintDate === undefined) return fail('Für diese Einschränkungsart fehlt das Datum.', 'Allgemein');
    const segments = segs.filter((s) => s.name.trim() || s.duration > 0);
    const files = attachments.split('\n').map((s) => s.trim()).filter(Boolean);
    const succOf = new Map(after.map((l) => [l.id, l]));
    apply(
      (proj) => {
        const patch: Partial<Task> = {
          name: t.name,
          duration: segments.length ? segments.reduce((s, x) => s + x.duration, 0) : t.duration,
          manual: t.manual,
          start: t.start,
          percent: t.percent,
          actualStart: t.percent > 0 ? (t.actualStart ?? original.start) : undefined,
          actualFinish: t.percent >= 100 ? (t.actualFinish ?? original.finish) : undefined,
          elapsed: t.elapsed || undefined,
          estimated: t.estimated || undefined,
          calendar: t.calendar || undefined,
          vertrag: t.vertrag,
          rolle: t.rolle,
          beteiligter: t.beteiligter?.trim() || undefined,
          cost: t.cost,
          stoerungen: stoer.length ? stoer : undefined,
          constraint: t.constraint,
          constraintDate: hasDate ? t.constraintDate : undefined,
          // a clock time belongs to the date it was typed with
          constraintTime: hasDate && t.constraint === original.constraint && t.constraintDate === original.constraintDate ? original.constraintTime : undefined,
          durUnit: t.durUnit,
          deadline: t.deadline,
          resources: t.resources,
          notes: t.notes,
          lph: t.lph,
          gewerk: t.gewerk || undefined,
          bereich: t.bereich || undefined,
          segments: segments.length ? segments : undefined,
          inactive: t.inactive || undefined,
          link: t.link?.trim() || undefined,
          attachments: files.length ? files : undefined,
          priority: t.priority === undefined || t.priority === 500 ? undefined : t.priority,
          custom: t.custom && Object.keys(t.custom).length ? t.custom : undefined,
          preds: before.map((l) => ({ pred: l.id, type: l.type, lag: l.lag, ...(l.unit ? { unit: l.unit } : {}) })),
        };
        // successors live on the other tasks as their predecessors
        const tasks = proj.tasks.map((x) => {
          if (x.id === id) return { ...x, ...patch };
          const want = succOf.get(x.id);
          const has = x.preds.some((l) => l.pred === id);
          if (!want && !has) return x;
          const rest = x.preds.filter((l) => l.pred !== id);
          return { ...x, preds: want ? [...rest, { pred: id, type: want.type, lag: want.lag, ...(want.unit ? { unit: want.unit } : {}) }] : rest };
        });
        const gewerke = t.gewerk && !proj.gewerke.some((g) => g.name === t.gewerk) ? [...proj.gewerke, { name: t.gewerk, color: '#4f7fd9' }] : proj.gewerke;
        return schedule({ ...proj, tasks, gewerke });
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
      <div className="dlg-tabs" role="tablist">
        {TASK_TABS.map((name) => (
          <button key={name} role="tab" className={tab === name ? 'on' : ''} onClick={() => setTab(name)}>
            {name}
            {name === 'Vorgänger und Nachfolger' && preds.length + succs.length > 0 ? ` (${preds.length + succs.length})` : ''}
            {name === 'Segmente' && segs.length > 0 ? ` (${segs.length})` : ''}
            {name === 'Bau und Störungen' && stoer.length > 0 ? ` (${stoer.length})` : ''}
          </button>
        ))}
      </div>
      {tab === 'Allgemein' && (
        <div className="form">
          <Field label="Name" span={4}>
            <input autoFocus value={t.name} onChange={(e) => up({ name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && ok()} />
          </Field>
          <Field label={t.elapsed ? 'Dauer (fortlaufend)' : 'Dauer (Arbeitszeit)'}>
            <span className="dur-input">
              <input
                type="number"
                min={0}
                step="any"
                aria-label="Dauer"
                disabled={original.summary || segs.length > 0}
                value={Math.round(((segs.length ? segTotal : t.duration) / durFactor) * 100) / 100}
                onChange={(e) => up({ duration: Math.max(0, Math.round((+e.target.value || 0) * durFactor * durPer) / durPer) })}
              />
              <select aria-label="Einheit der Dauer" disabled={original.summary} value={durUnit} onChange={(e) => up({ durUnit: e.target.value === 'd' ? undefined : (e.target.value as DurUnit) })}>
                <option value="min">Minuten</option>
                <option value="h">Stunden</option>
                <option value="d">Tage</option>
                <option value="w">Wochen</option>
                <option value="mo">Monate</option>
              </select>
            </span>
          </Field>
          <Field label="% abgeschlossen">
            <input type="number" min={0} max={100} disabled={original.summary} value={t.percent} onChange={(e) => up({ percent: Math.min(100, Math.max(0, Math.round(+e.target.value) || 0)) })} />
          </Field>
          <Field label="Planungsmodus">
            <select disabled={original.summary && !original.manual} value={t.manual ? 'm' : 'a'} onChange={(e) => up({ manual: e.target.value === 'm' })}>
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

          {!original.summary && (
            <>
              <label className="check" style={{ gridColumn: 'span 2' }} title="Die Dauer zählt Kalendertage, auch Wochenenden und Feiertage – z. B. Trocknungs- und Aushärtezeiten">
                <input type="checkbox" checked={!!t.elapsed} onChange={(e) => up({ elapsed: e.target.checked })} /> Fortlaufende Dauer (Kalendertage)
              </label>
              <label className="check" title="Die Dauer ist eine Schätzung und wird mit Fragezeichen gezeigt">
                <input type="checkbox" checked={!!t.estimated} onChange={(e) => up({ estimated: e.target.checked })} /> Geschätzt
              </label>
              <Field label="Vorgangskalender">
                <select value={t.calendar ?? ''} disabled={!!t.elapsed || !p.calendars?.length} onChange={(e) => up({ calendar: e.target.value || undefined })}>
                  <option value="">Projektkalender</option>
                  {(p.calendars ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
          {!original.summary && t.percent > 0 && (
            <>
              <Field label="Tatsächlicher Anfang" span={2}>
                <DateInput value={t.actualStart ?? original.start} onChange={(v) => up({ actualStart: v })} />
              </Field>
              <Field label="Tatsächliches Ende" span={2}>
                <DateInput value={t.percent >= 100 ? (t.actualFinish ?? original.finish) : undefined} disabled={t.percent < 100} onChange={(v) => up({ actualFinish: v })} />
              </Field>
            </>
          )}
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
          <Field label="Gewerk" span={2}>
            <input list="gewerke-dlg" value={t.gewerk ?? ''} onChange={(e) => up({ gewerk: e.target.value })} />
            <datalist id="gewerke-dlg">
              {p.gewerke.map((g) => (
                <option key={g.name} value={g.name} />
              ))}
            </datalist>
          </Field>
          <Field label="Bereich / Bauabschnitt" span={2}>
            <input list="bereiche-dlg" value={t.bereich ?? ''} onChange={(e) => up({ bereich: e.target.value })} />
            <datalist id="bereiche-dlg">
              {(p.bereiche ?? []).map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
          </Field>
          <Field label="Notizen" span={4}>
            <textarea rows={3} value={t.notes} onChange={(e) => up({ notes: e.target.value })} />
          </Field>
        </div>
      )}
      {tab === 'Vorgänger und Nachfolger' && (
        <>
          <LinkTable title="Vorgänger" rows={preds} onChange={setPreds} names={names} own={ownRow} />
          <LinkTable title="Nachfolger" rows={succs} onChange={setSuccs} names={names} own={ownRow} />
        </>
      )}
      {tab === 'Segmente' &&
        (original.summary ? (
          <p className="empty">Ein Sammelvorgang hat keine Segmente.</p>
        ) : (
          <div className="segments">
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
            <select
              aria-label="Segment-Vorlage"
              value=""
              style={{ marginLeft: 8 }}
              onChange={(e) => {
                const v = SEGMENT_VORLAGEN.find((x) => x.name === e.target.value);
                if (v) up({ segments: v.segments.map((x, i) => ({ id: i + 1, ...x })) });
              }}
            >
              <option value="">Aus Vorlage …</option>
              {SEGMENT_VORLAGEN.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name} ({v.segments.reduce((a, x) => a + x.duration, 0)} Tage)
                </option>
              ))}
            </select>
          </div>
        ))}
      {tab === 'Bau und Störungen' && (
        <>
          <div className="form">
            <Field label="Vertragstermin" span={2}>
              <select value={t.vertrag ?? ''} onChange={(e) => up({ vertrag: (e.target.value || undefined) as Task['vertrag'] })}>
                <option value="">Kein Vertragstermin</option>
                <option value="termin">Vertragstermin</option>
                <option value="strafe">Vertragstermin mit Vertragsstrafe</option>
              </select>
            </Field>
            <Field label="Feste Kosten (Euro)" span={2}>
              <input type="number" min={0} step="any" disabled={original.summary} value={t.cost ?? ''} onChange={(e) => up({ cost: e.target.value === '' ? undefined : Math.max(0, +e.target.value) })} />
            </Field>
            <Field label="Wer ist am Zug?" span={2}>
              <select value={t.rolle ?? ''} onChange={(e) => up({ rolle: (e.target.value || undefined) as Rolle | undefined })}>
                <option value="">–</option>
                {ROLLEN.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Beteiligter (Name, Büro, Firma)" span={2}>
              <input value={t.beteiligter ?? ''} onChange={(e) => up({ beteiligter: e.target.value })} />
            </Field>
          </div>
          {original.summary ? null : (
            <div className="segments">
              <div className="seg-head">
                <b>Störungen und Behinderungen</b>
                <span>Jede Störung verlängert den Vorgang um ihre Arbeitstage. Die Auswirkung auf das Projektende zeigt der Bericht „Störungen“.</span>
              </div>
              {(t.stoerungen ?? []).map((x, i) => (
                <div className="stoer-row" key={x.id}>
                  <DateInput value={x.date} onChange={(v) => v !== undefined && setStoer(i, { date: v })} />
                  <input placeholder="Was ist passiert?" value={x.text} onChange={(e) => setStoer(i, { text: e.target.value })} />
                  <input placeholder="Verursacher" list="ursachen-dlg" value={x.cause ?? ''} onChange={(e) => setStoer(i, { cause: e.target.value || undefined })} />
                  <input placeholder="Schreiben / Az." value={x.ref ?? ''} onChange={(e) => setStoer(i, { ref: e.target.value || undefined })} />
                  <input type="number" min={0} aria-label="Arbeitstage" value={x.days} onChange={(e) => setStoer(i, { days: Math.max(0, Math.round(+e.target.value) || 0) })} />
                  <span>Tage</span>
                  <button title="Störung entfernen" onClick={() => up({ stoerungen: (t.stoerungen ?? []).filter((_, k) => k !== i) })}>
                    ×
                  </button>
                </div>
              ))}
              <datalist id="ursachen-dlg">
                {['Bauherr', 'Planer', 'Vorunternehmer', 'Witterung', 'Behörde', 'Eigene Firma', 'Höhere Gewalt'].map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
              <button onClick={() => up({ stoerungen: [...(t.stoerungen ?? []), { id: (t.stoerungen ?? []).reduce((m, x) => Math.max(m, x.id), 0) + 1, date: today(), text: '', days: 1 }] })}>+ Störung</button>
            </div>
          )}
        </>
      )}
      {tab === 'Weitere' && (
        <div className="form">
          <Field label="Hyperlink (Webadresse oder Dateipfad)" span={3}>
            <input value={t.link ?? ''} onChange={(e) => up({ link: e.target.value })} />
          </Field>
          <Field label="Priorität (0–1000)">
            <input type="number" min={0} max={1000} value={t.priority ?? 500} onChange={(e) => up({ priority: Math.min(1000, Math.max(0, Math.round(+e.target.value) || 0)) })} />
          </Field>
          <Field label="Weitere Links und Dateien (je Zeile einer)" span={4}>
            <textarea rows={3} value={attachments} onChange={(e) => setAttachments(e.target.value)} />
          </Field>
          <label className="check" style={{ gridColumn: 'span 4' }} title="Bleibt im Plan sichtbar, rechnet aber nicht mit">
            <input type="checkbox" checked={!!t.inactive} onChange={(e) => up({ inactive: e.target.checked })} /> Inaktiv (bleibt sichtbar, rechnet nicht mit)
          </label>
          {fields.length > 0 && (
            <b className="form-head" style={{ gridColumn: 'span 4' }}>
              Eigene Felder
            </b>
          )}
          {fields.map((f) => {
            const v = t.custom?.[f.id];
            return f.type === 'flag' ? (
              <label className="check" key={f.id} style={{ gridColumn: 'span 2', alignSelf: 'end', paddingBottom: 6 }}>
                <input type="checkbox" checked={!!v} onChange={(e) => setCf(f.id, e.target.checked)} /> {f.name}
              </label>
            ) : (
              <Field label={f.name} key={f.id} span={2}>
                {f.type === 'date' ? (
                  <DateInput value={typeof v === 'number' ? v : undefined} onChange={(d) => setCf(f.id, d)} />
                ) : f.type === 'number' ? (
                  <input type="number" value={typeof v === 'number' ? v : ''} onChange={(e) => setCf(f.id, e.target.value === '' ? undefined : +e.target.value)} />
                ) : f.type === 'list' || f.type === 'light' ? (
                  <select value={typeof v === 'string' ? v : ''} onChange={(e) => setCf(f.id, e.target.value)}>
                    <option value="">–</option>
                    {(f.type === 'light' ? LIGHTS.map(([name]) => name) : (f.options ?? [])).map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input value={typeof v === 'string' ? v : ''} onChange={(e) => setCf(f.id, e.target.value)} />
                )}
              </Field>
            );
          })}
          <span className="created" style={{ gridColumn: 'span 4' }}>
            {original.created !== undefined ? `Erstellt am ${fmt(original.created)}` : ''}
          </span>
        </div>
      )}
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
  const [fromFinish, setFromFinish] = useState(!!p.fromFinish);
  const [finish, setFinish] = useState(p.finish ?? projectFinish(p));
  const [statusDate, setStatusDate] = useState(p.statusDate);
  const [criticalSlack, setCriticalSlack] = useState(p.criticalSlack ?? 0);
  const [multiCritical, setMultiCritical] = useState(!!p.multiCritical);
  const [calcOff, setCalcOff] = useState(!!p.calcOff);
  const [showTime, setShowTime] = useState(!!p.showTime);
  const close = () => set({ dialog: null });
  const year = ymd(start).y;
  const list = holidays(year, land);
  const ok = () => {
    // dates with a clock time need wider columns
    if (showTime && !p.showTime) setColumns(app.columns.map((c) => ((c.key === 'start' || c.key === 'finish') && c.width < 150 ? { ...c, width: 150 } : c)));
    applyProject();
  };
  const applyProject = () =>
    apply(
      (proj) => {
        const workWeek = [...proj.calendar.workWeek];
        workWeek[6] = saturday;
        return schedule({
          ...proj,
          name: name.trim() || proj.name,
          start,
          calendar: { ...proj.calendar, bundesland: land, workWeek },
          fromFinish: fromFinish || undefined,
          finish: fromFinish ? finish : undefined,
          statusDate,
          criticalSlack: criticalSlack || undefined,
          multiCritical: multiCritical || undefined,
          calcOff: calcOff || undefined,
          showTime: showTime || undefined,
        });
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
        <Field label="Berechnung vom">
          <select value={fromFinish ? 'f' : 's'} onChange={(e) => setFromFinish(e.target.value === 'f')}>
            <option value="s">Projektanfang (vorwärts)</option>
            <option value="f">Projektende (rückwärts, alles so spät wie möglich)</option>
          </select>
        </Field>
        {fromFinish ? (
          <Field label="Endtermin">
            <DateInput value={finish} onChange={(v) => v !== undefined && setFinish(v)} />
          </Field>
        ) : (
          <Field label="Anfangstermin">
            <DateInput value={start} onChange={(v) => v !== undefined && setStart(v)} />
          </Field>
        )}
        <Field label="Statusdatum (Stand des Fortschritts)">
          <DateInput value={statusDate} onChange={setStatusDate} />
        </Field>
        <Field label="Kritisch ab Gesamtpuffer ≤ (Arbeitstage)">
          <input type="number" min={0} value={criticalSlack} onChange={(e) => setCriticalSlack(Math.max(0, Math.round(+e.target.value) || 0))} />
        </Field>
        <label className="check" title="Jede Kette von Vorgängen bekommt ihren eigenen kritischen Weg, auch wenn sie vor dem Projektende aufhört">
          <input type="checkbox" checked={multiCritical} onChange={(e) => setMultiCritical(e.target.checked)} /> Mehrere kritische Wege berechnen
        </label>
        <label className="check" title="Anfang und Ende zeigen die Uhrzeit, z. B. „Mo 14.12.26 08:00“. Dauern lassen sich immer in Stunden und Minuten eingeben (4h, 30min).">
          <input type="checkbox" checked={showTime} onChange={(e) => setShowTime(e.target.checked)} /> Uhrzeiten bei Anfang und Ende anzeigen
        </label>
        <label className="check" title="Vorgänge bleiben, wo sie sind, bis „Jetzt berechnen“ (F9) gewählt wird">
          <input type="checkbox" checked={calcOff} onChange={(e) => setCalcOff(e.target.checked)} /> Automatische Berechnung aus
        </label>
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
          <button type="button" style={{ marginLeft: 16 }} onClick={() => set({ dialog: { type: 'calendar' } })}>
            Arbeitszeit ändern …
          </button>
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
  const [anlass, setAnlass] = useState('');
  const [comment, setComment] = useState('');
  const close = () => set({ dialog: null });
  const add = () => {
    apply((proj) => addTerminstand(proj, name, { anlass: anlass.trim(), comment: comment.trim() }));
    setName('');
    setAnlass('');
    setComment('');
  };
  const draft = async (id: number) => {
    if (getState().dirty && !(await ask('Der Entwurf öffnet sich als eigener Plan. Ungespeicherte Änderungen am aktuellen Plan verwerfen?'))) return;
    const d = draftFrom(p, id);
    if (d) load(d, `${app.fileName} – Entwurf`);
  };
  return (
    <Modal
      title="Terminstände"
      wide
      onClose={close}
      footer={
        <>
          <button style={{ marginRight: 'auto' }} disabled={!p.terminstaende.length} onClick={() => set({ dialog: { type: 'tool', name: 'changes' } })}>
            Änderungsbericht …
          </button>
          <button className="primary" onClick={close}>
            Schließen
          </button>
        </>
      }
    >
      <p className="hint">
        Ein Terminstand hält den Plan fest, wie er jetzt ist. Später lässt er sich als graue Balken unter den aktuellen Terminen einblenden, mit jedem anderen
        Stand vergleichen, als Entwurf weiterbearbeiten oder vollständig wiederherstellen.
      </p>
      <div className="add-row stand-add">
        <input placeholder={`Name, z. B. „Stand Bauherrenfreigabe ${fmt(p.start).slice(3)}“`} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <input placeholder="Anlass, z. B. Monatsbericht 03" value={anlass} onChange={(e) => setAnlass(e.target.value)} />
        <input placeholder="Kommentar" value={comment} onChange={(e) => setComment(e.target.value)} />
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
              <th>Anlass und Kommentar</th>
              <th>Freigegeben durch</th>
              <th>am</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {p.terminstaende.map((ts) => (
              <tr key={ts.id} className={app.compareId === ts.id ? 'on' : ''}>
                <td>{ts.name}</td>
                <td>{new Date(ts.created).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</td>
                <td>{fmt(ts.tasks.reduce((m, t) => Math.max(m, t.finish), ts.start))}</td>
                <td>
                  <input className="inline-input" aria-label="Anlass und Kommentar" value={[ts.anlass, ts.comment].filter(Boolean).join(' – ')} onChange={(e) => apply((proj) => updateTerminstand(proj, ts.id, { anlass: undefined, comment: e.target.value || undefined }))} />
                </td>
                <td>
                  <input className="inline-input" aria-label="Freigegeben durch" placeholder="z. B. Bauherr" value={ts.freigabeDurch ?? ''} onChange={(e) => apply((proj) => updateTerminstand(proj, ts.id, { freigabeDurch: e.target.value || undefined, freigabeAm: e.target.value ? (ts.freigabeAm ?? today()) : undefined }))} />
                </td>
                <td>
                  <DateInput value={ts.freigabeAm} disabled={!ts.freigabeDurch} onChange={(v) => apply((proj) => updateTerminstand(proj, ts.id, { freigabeAm: v }))} />
                </td>
                <td className="actions">
                  <button onClick={() => set({ compareId: app.compareId === ts.id ? undefined : ts.id })}>{app.compareId === ts.id ? 'Vergleich aus' : 'Vergleichen'}</button>
                  <button onClick={() => draft(ts.id)} title="Öffnet diesen Stand als eigenen Plan. Der Hauptplan bleibt, wie er ist.">
                    Als Entwurf öffnen
                  </button>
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


/** "Anordnungsbeziehung": type and lag of one link, or remove it. */
export function LinkDialog({ pred, succ }: { pred: number; succ: number }) {
  const p = useApp().project;
  const from = p.tasks.find((t) => t.id === pred);
  const to = p.tasks.find((t) => t.id === succ);
  const link = to?.preds.find((l) => l.pred === pred);
  const [type, setType] = useState<LinkType>(link?.type ?? 'FS');
  const [lag, setLag] = useState(link?.lag ?? 0);
  const close = () => set({ dialog: null });
  if (!from || !to || !link) return null;
  return (
    <Modal
      title="Anordnungsbeziehung"
      onClose={close}
      footer={
        <>
          <button style={{ marginRight: 'auto' }} onClick={() => apply((proj) => setLink(proj, succ, pred, null), { dialog: null })}>
            Löschen
          </button>
          <button onClick={close}>Abbrechen</button>
          <button className="primary" onClick={() => apply((proj) => setLink(proj, succ, pred, { type, lag }), { dialog: null })}>
            OK
          </button>
        </>
      }
    >
      <p className="hint">
        Von: <b>{from.name}</b>
        <br />
        Nach: <b>{to.name}</b>
      </p>
      <div className="form two">
        <Field label="Art">
          <select autoFocus value={type} onChange={(e) => setType(e.target.value as LinkType)}>
            {(Object.keys(LINK_DE) as LinkType[]).map((k) => (
              <option key={k} value={k}>
                {LINK_NAMES[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Zeitabstand (Arbeitstage, negativ = Überlappung)">
          <input type="number" step="any" value={lag} onChange={(e) => setLag(Math.round((+e.target.value || 0) * 1000) / 1000)} />
        </Field>
      </div>
    </Modal>
  );
}

const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

/** Dates of a recurring task. A date on a non-working day moves to the next working day. */
function recurringDates(pattern: 'daily' | 'weekly' | 'monthly', every: number, weekday: number, monthDay: number, from: number, to: number, isWorking: (d: number) => boolean): number[] {
  const out: number[] = [];
  const add = (d: number) => {
    let x = d;
    while (!isWorking(x) && x < d + 14) x++;
    if (x >= from && x <= to && out[out.length - 1] !== x) out.push(x);
  };
  const step = Math.max(1, every);
  if (pattern === 'daily') {
    let n = 0;
    for (let d = from; d <= to && out.length < 500; d++) if (isWorking(d) && n++ % step === 0) out.push(d);
  } else if (pattern === 'weekly') {
    let d = from;
    while (ymd(d).wd !== weekday) d++;
    for (; d <= to && out.length < 500; d += 7 * step) add(d);
  } else {
    let { y, m } = ymd(from);
    for (let i = 0; i < 600 && out.length < 500; i += 1) {
      const last = ymd(day(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1) - 1).d;
      const d = day(y, m, Math.min(monthDay, last));
      if (d > to) break;
      if (d >= from && i % step === 0) add(d);
      if (++m > 12) {
        m = 1;
        y++;
      }
    }
  }
  return out;
}

/** "Periodischer Vorgang", e.g. the site meeting every Tuesday. */
export function RecurringDialog() {
  const app = useApp();
  const p = app.project;
  const cal = getCal(p.calendar);
  const [name, setName] = useState('Baubesprechung');
  const [duration, setDuration] = useState(1);
  const [pattern, setPattern] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [every, setEvery] = useState(1);
  const [weekday, setWeekday] = useState(2);
  const [monthDay, setMonthDay] = useState(1);
  const [from, setFrom] = useState(p.start);
  const [to, setTo] = useState(Math.max(p.start + 90, p.tasks.reduce((m, t) => Math.max(m, t.finish), p.start)));
  const close = () => set({ dialog: null });
  const dates = recurringDates(pattern, every, weekday, monthDay, from, to, (d) => cal.isWorking(d));
  const ok = () => {
    if (!dates.length || !name.trim()) return;
    const sel = app.selection[0];
    const at = sel === undefined ? p.tasks.length : p.tasks.findIndex((t) => t.id === sel);
    let id = 0;
    apply(
      (proj) => {
        const r = addRecurring(proj, at, name.trim(), duration, dates);
        id = r.id;
        return r.project;
      },
      { dialog: null },
    );
    set({ selection: [id] });
  };
  return (
    <Modal
      title="Periodischer Vorgang"
      onClose={close}
      footer={
        <>
          <span className="error" style={{ color: 'var(--muted)' }}>
            {dates.length ? `${dates.length} Termine, ${fmt(dates[0])} bis ${fmt(dates[dates.length - 1])}` : 'Kein Termin im Zeitraum'}
          </span>
          <button onClick={close}>Abbrechen</button>
          <button className="primary" disabled={!dates.length || !name.trim()} onClick={ok}>
            OK
          </button>
        </>
      }
    >
      <div className="form two">
        <Field label="Name">
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Dauer je Termin (Arbeitstage)">
          <input type="number" min={0} value={duration} onChange={(e) => setDuration(Math.max(0, Math.round(+e.target.value) || 0))} />
        </Field>
        <Field label="Wiederholung">
          <select value={pattern} onChange={(e) => setPattern(e.target.value as typeof pattern)}>
            <option value="daily">Täglich (Arbeitstage)</option>
            <option value="weekly">Wöchentlich</option>
            <option value="monthly">Monatlich</option>
          </select>
        </Field>
        <Field label={pattern === 'daily' ? 'Alle … Arbeitstage' : pattern === 'weekly' ? 'Alle … Wochen' : 'Alle … Monate'}>
          <input type="number" min={1} value={every} onChange={(e) => setEvery(Math.max(1, Math.round(+e.target.value) || 1))} />
        </Field>
        {pattern === 'weekly' && (
          <Field label="Wochentag" span={2}>
            <select value={weekday} onChange={(e) => setWeekday(+e.target.value)}>
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <option key={d} value={d}>
                  {WEEKDAYS[d]}
                </option>
              ))}
            </select>
          </Field>
        )}
        {pattern === 'monthly' && (
          <Field label="Tag im Monat" span={2}>
            <input type="number" min={1} max={31} value={monthDay} onChange={(e) => setMonthDay(Math.min(31, Math.max(1, Math.round(+e.target.value) || 1)))} />
          </Field>
        )}
        <Field label="Von">
          <DateInput value={from} onChange={(v) => v !== undefined && setFrom(v)} />
        </Field>
        <Field label="Bis">
          <DateInput value={to} onChange={(v) => v !== undefined && setTo(v)} />
        </Field>
      </div>
    </Modal>
  );
}
