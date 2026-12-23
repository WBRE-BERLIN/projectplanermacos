import { useMemo, useState } from 'react';
import {
  BAUSTEINE, FRISTEN_STAND, GEWAEHRLEISTUNG, VOB_B_FRISTEN, PLANLAUF_SCHRITTE, VERFAHREN, addYears, fristen, gewaehrleistung, insertBaustein, planlieferliste, taktplan,
  vergabeSchritte, vergabeplan,
} from '../core/bau';
import { getCal } from '../core/calendar';
import { fmt, today } from '../core/dates';
import { schedule } from '../core/scheduler';
import type { Gewerk, Project } from '../core/types';
import { apply, set, useApp } from '../store';
import { DateInput, Field, Modal } from './Dialogs';
import './bau.css';

type Props = { onClose: () => void };

const num = (v: string, min = 0) => Math.max(min, Math.round(+v.replace(',', '.')) || 0);

/** Earliest start of a task of each trade, as the proposal for its start of construction. */
function firstStarts(p: Project): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of p.tasks) {
    if (t.summary || !t.gewerk || t.lph === 6 || t.lph === 7) continue;
    out.set(t.gewerk, Math.min(out.get(t.gewerk) ?? Infinity, t.start));
  }
  return out;
}

interface Pick {
  gewerk: string;
  on: boolean;
  baubeginn: number;
}

/** Trades to tick, each with its start of construction. */
function usePicks(p: Project): [Pick[], (i: number, patch: Partial<Pick>) => void] {
  const [picks, setPicks] = useState<Pick[]>(() => {
    const starts = firstStarts(p);
    const skip = new Set(['Planung', 'Bauherr', 'Behörde', 'Vergabe', 'Projektsteuerung']);
    return p.gewerke.filter((g) => !skip.has(g.name)).map((g) => ({ gewerk: g.name, on: starts.has(g.name), baubeginn: starts.get(g.name) ?? p.start + 180 }));
  });
  return [picks, (i, patch) => setPicks(picks.map((x, k) => (k === i ? { ...x, ...patch } : x)))];
}

function PickTable({ picks, change }: { picks: Pick[]; change: (i: number, patch: Partial<Pick>) => void }) {
  return (
    <table className="list bau-picks">
      <thead>
        <tr>
          <th />
          <th>Gewerk</th>
          <th>Baubeginn</th>
        </tr>
      </thead>
      <tbody>
        {picks.map((x, i) => (
          <tr key={x.gewerk} className={x.on ? 'on' : ''}>
            <td>
              <input type="checkbox" aria-label={x.gewerk} checked={x.on} onChange={(e) => change(i, { on: e.target.checked })} />
            </td>
            <td>{x.gewerk}</td>
            <td>
              <DateInput value={x.baubeginn} onChange={(v) => v !== undefined && change(i, { baubeginn: v, on: true })} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function StepTable({ steps, change }: { steps: { name: string; days: number; elapsed?: boolean }[]; change: (i: number, days: number) => void }) {
  return (
    <table className="list bau-steps">
      <thead>
        <tr>
          <th>Schritt</th>
          <th>Dauer</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {steps.map((s, i) => (
          <tr key={i}>
            <td>{s.name}</td>
            <td>
              <input aria-label={`Dauer ${s.name}`} value={s.days} onChange={(e) => change(i, num(e.target.value))} />
            </td>
            <td className="unit">{s.elapsed ? 'Kalendertage' : 'Arbeitstage'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const Foot = ({ onClose, run, label, disabled, error }: { onClose: () => void; run: () => void; label: string; disabled?: boolean; error?: string }) => (
  <>
    {error && <span className="error">{error}</span>}
    <button onClick={onClose}>Abbrechen</button>
    <button className="primary" disabled={disabled} onClick={run}>
      {label}
    </button>
  </>
);

/** Award schedule: one chain per trade, backwards from its start of construction. */
export function VergabeDialog({ onClose }: Props) {
  const { project: p } = useApp();
  const [picks, change] = usePicks(p);
  const [verfahren, setVerfahren] = useState(VERFAHREN[0].id);
  const [elektronisch, setElektronisch] = useState(true);
  const [dauern, setDauern] = useState<Record<string, number>>({});
  const v = VERFAHREN.find((x) => x.id === verfahren)!;
  const steps = vergabeSchritte(verfahren, { elektronisch, dauern });
  const items = picks.filter((x) => x.on);
  const run = () => {
    apply((q) => vergabeplan(q, { verfahren, items, dauern, elektronisch }), { message: `Vergabeterminplan für ${items.length} Gewerke angelegt.` });
    onClose();
  };
  return (
    <Modal title="Vergabeterminplan" wide onClose={onClose} footer={<Foot onClose={onClose} run={run} label="Anlegen" disabled={!items.length} />}>
      <p className="hint">Je Gewerk entsteht eine Kette vom Leistungsverzeichnis bis zum Zuschlag. Sie endet am Baubeginn des Gewerks.</p>
      <div className="form two">
        <Field label="Verfahren">
          <select
            value={verfahren}
            onChange={(e) => {
              setVerfahren(e.target.value);
              setDauern({});
            }}
          >
            {VERFAHREN.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Angebote">
          <select value={elektronisch ? '1' : '0'} onChange={(e) => setElektronisch(e.target.value === '1')}>
            <option value="1">elektronische Abgabe</option>
            <option value="0">Abgabe in Papierform</option>
          </select>
        </Field>
      </div>
      <p className="hint bau-note">
        Grundlage: {v.grundlage}. Gesetzliche Mindestfristen lassen sich verlängern, aber nicht unterschreiten; alle übrigen Dauern sind Richtwerte. Stand {FRISTEN_STAND}, ohne Gewähr.
      </p>
      <ul className="hint bau-note">
        {steps.filter((x) => x.hinweis).map((x) => (
          <li key={x.key}>
            {x.name}: {x.hinweis}
          </li>
        ))}
      </ul>
      <div className="bau-cols">
        <PickTable picks={picks} change={change} />
        <StepTable steps={steps} change={(i, days) => setDauern({ ...dauern, [steps[i].key]: days })} />
      </div>
    </Modal>
  );
}

/** Drawing schedule: per trade the drawing run, backwards from its start of construction. */
export function PlanlaufDialog({ onClose }: Props) {
  const { project: p } = useApp();
  const [picks, change] = usePicks(p);
  const [steps, setSteps] = useState(PLANLAUF_SCHRITTE.map((s) => ({ ...s })));
  const items = picks.filter((x) => x.on);
  const run = () => {
    apply((q) => planlieferliste(q, { items, schritte: steps }), { message: `Planlieferliste für ${items.length} Gewerke angelegt.` });
    onClose();
  };
  return (
    <Modal title="Planlieferliste" wide onClose={onClose} footer={<Foot onClose={onClose} run={run} label="Anlegen" disabled={!items.length} />}>
      <p className="hint">Je Gewerk entsteht ein Planlauf mit Prüf- und Freigabefristen. Die Pläne sind zum Baubeginn des Gewerks freigegeben.</p>
      <div className="bau-cols">
        <PickTable picks={picks} change={change} />
        <StepTable steps={steps} change={(i, days) => setSteps(steps.map((s, k) => (k === i ? { ...s, days } : s)))} />
      </div>
    </Modal>
  );
}

/** Takt planning: a train of trades through the areas. */
export function TaktDialog({ onClose }: Props) {
  const { project: p } = useApp();
  const [name, setName] = useState('Taktplanung Ausbau');
  const [start, setStart] = useState(Math.max(p.start, today()));
  const [bereiche, setBereiche] = useState((p.bereiche?.length ? p.bereiche : ['EG', '1. OG', '2. OG']).join('\n'));
  const [zug, setZug] = useState<{ gewerk: string; days: number }[]>([
    { gewerk: 'Trockenbau', days: 5 },
    { gewerk: 'HLS', days: 5 },
    { gewerk: 'Elektro', days: 5 },
    { gewerk: 'Maler', days: 5 },
    { gewerk: 'Bodenbelag', days: 5 },
  ]);
  const list = bereiche.split('\n').map((b) => b.trim()).filter(Boolean);
  const wagons = zug.filter((z) => z.gewerk.trim() && z.days > 0);
  const up = (i: number, patch: Partial<{ gewerk: string; days: number }>) => setZug(zug.map((z, k) => (k === i ? { ...z, ...patch } : z)));
  const move = (i: number, d: number) => {
    const next = [...zug];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setZug(next);
  };
  const run = () => {
    apply((q) => taktplan(q, { bereiche: list, zug: wagons, start, name }), { message: `${list.length * wagons.length} Takte angelegt.` });
    onClose();
  };
  return (
    <Modal title="Taktplanung" wide onClose={onClose} footer={<Foot onClose={onClose} run={run} label="Takte erzeugen" disabled={!list.length || !wagons.length} />}>
      <p className="hint">Der Gewerkezug läuft in der angegebenen Reihenfolge durch die Bereiche. Je Gewerk und Bereich entsteht ein Vorgang.</p>
      <div className="form two">
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Beginn im ersten Bereich">
          <DateInput value={start} onChange={(v) => v !== undefined && setStart(v)} />
        </Field>
      </div>
      <div className="bau-cols">
        <Field label="Bereiche in der Reihenfolge des Zugs, einer je Zeile">
          <textarea rows={9} value={bereiche} onChange={(e) => setBereiche(e.target.value)} />
        </Field>
        <div>
          <table className="list bau-steps">
            <thead>
              <tr>
                <th>Gewerk</th>
                <th>Takt (Arbeitstage)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {zug.map((z, i) => (
                <tr key={i}>
                  <td>
                    <input list="bau-gewerke" aria-label="Gewerk" value={z.gewerk} onChange={(e) => up(i, { gewerk: e.target.value })} />
                  </td>
                  <td>
                    <input aria-label="Takt" value={z.days} onChange={(e) => up(i, { days: num(e.target.value) })} />
                  </td>
                  <td className="bau-btns">
                    <button disabled={i === 0} onClick={() => move(i, -1)} title="Nach vorn">
                      ↑
                    </button>
                    <button disabled={i === zug.length - 1} onClick={() => move(i, 1)} title="Nach hinten">
                      ↓
                    </button>
                    <button onClick={() => setZug(zug.filter((_, k) => k !== i))} title="Entfernen">
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <datalist id="bau-gewerke">
            {p.gewerke.map((g) => (
              <option key={g.name} value={g.name} />
            ))}
          </datalist>
          <button className="bau-add" onClick={() => setZug([...zug, { gewerk: '', days: 5 }])}>
            Gewerk hinzufügen
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Calculator for the periods of an award procedure. */
export function FristenDialog({ onClose }: Props) {
  const { project: p } = useApp();
  const cal = getCal(p.calendar);
  const [verfahren, setVerfahren] = useState('eu-offen');
  const [start, setStart] = useState(today());
  const [elektronisch, setElektronisch] = useState(true);
  const [dringlich, setDringlich] = useState(false);
  const [auswahl, setAuswahl] = useState(7);
  const [wertung, setWertung] = useState(14);
  const [tage, setTage] = useState<Record<string, number>>({});
  const v = VERFAHREN.find((x) => x.id === verfahren)!;
  const rows = fristen(verfahren, start, cal, { elektronisch, dringlich, auswahl, wertung, tage });
  return (
    <Modal title="Fristenrechner Vergabe" wide onClose={onClose} footer={<button onClick={onClose}>Schließen</button>}>
      <div className="form two">
        <Field label="Verfahren">
          <select
            value={verfahren}
            onChange={(e) => {
              setVerfahren(e.target.value);
              setTage({});
            }}
          >
            {VERFAHREN.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={v.eu ? 'Absendung der Bekanntmachung' : 'Versand der Vergabeunterlagen'}>
          <DateInput value={start} onChange={(d) => d !== undefined && setStart(d)} />
        </Field>
        <label className="bau-check">
          <input type="checkbox" checked={elektronisch} onChange={(e) => setElektronisch(e.target.checked)} /> elektronische Angebotsabgabe und Information
        </label>
        <label className="bau-check">
          <input type="checkbox" checked={dringlich} onChange={(e) => setDringlich(e.target.checked)} /> hinreichend begründete Dringlichkeit
        </label>
        {v.teilnahme && (
          <Field label="Auswahl der Bewerber bis zur Aufforderung (Kalendertage)">
            <input value={auswahl} onChange={(e) => setAuswahl(num(e.target.value))} />
          </Field>
        )}
        {v.wartefrist && (
          <Field label="Wertung bis zur Information der Bieter (Kalendertage)">
            <input value={wertung} onChange={(e) => setWertung(num(e.target.value))} />
          </Field>
        )}
      </div>
      <table className="list bau-fristen">
        <thead>
          <tr>
            <th>Frist</th>
            <th>läuft ab</th>
            <th>Kalendertage</th>
            <th>Fristende</th>
            <th>Quelle</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td>
                {r.name}
                <span className="unit"> {r.art === 'mindest' ? '(mindestens)' : r.art === 'hoechst' ? '(höchstens)' : '(Richtwert)'}</span>
              </td>
              <td>{fmt(r.von)}</td>
              <td>
                <input aria-label={`Tage ${r.name}`} value={r.tage} onChange={(e) => setTage({ ...tage, [r.key]: num(e.target.value) })} />
              </td>
              <td>
                <b>{fmt(r.ende)}</b>
              </td>
              <td className="unit">{r.quelle}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint bau-note">
        Stand {FRISTEN_STAND}, ohne Gewähr; verglichen mit VgV, GWB und VOB/A 2019. Grundlage: {v.grundlage}. Als Richtwert bezeichnete Fristen sind kein Gesetzeswert. Die Frist beginnt am Tag nach dem Ereignis; fällt das Ende auf einen Samstag,
        Sonntag oder Feiertag ({p.calendar.bundesland || 'kein Bundesland gewählt'}), endet sie am nächsten Werktag. Die Tage lassen sich in der Tabelle überschreiben.
      </p>
    </Modal>
  );
}

/** Acceptance and end of the warranty periods. */
export function GewaehrleistungDialog({ onClose }: Props) {
  const { project: p } = useApp();
  const lastFinish = p.tasks.reduce((m, t) => Math.max(m, t.finish), p.start);
  const [abnahme, setAbnahme] = useState(lastFinish);
  const [jahre, setJahre] = useState<number>(GEWAEHRLEISTUNG.VOB);
  const used = useMemo(() => new Set(p.tasks.filter((t) => t.lph === 8 && t.gewerk).map((t) => t.gewerk!)), [p]);
  const [on, setOn] = useState<Set<string>>(() => new Set(used));
  const toggle = (g: string) => {
    const next = new Set(on);
    if (!next.delete(g)) next.add(g);
    setOn(next);
  };
  const items = p.gewerke.map((g) => g.name).filter((g) => on.has(g));
  const run = () => {
    apply((q) => gewaehrleistung(q, { abnahme, items, jahre }), { message: `Abnahme und Gewährleistungsfristen für ${items.length} Gewerke angelegt.` });
    onClose();
  };
  return (
    <Modal title="Abnahme und Gewährleistung" onClose={onClose} footer={<Foot onClose={onClose} run={run} label="Anlegen" disabled={!items.length} />}>
      <div className="form two">
        <Field label="Abnahme am">
          <DateInput value={abnahme} onChange={(v) => v !== undefined && setAbnahme(v)} />
        </Field>
        <Field label="Verjährungsfrist für Mängelansprüche">
          <select value={[GEWAEHRLEISTUNG.VOB, GEWAEHRLEISTUNG.BGB].includes(jahre as 4 | 5) ? jahre : 'x'} onChange={(e) => e.target.value !== 'x' && setJahre(+e.target.value)}>
            <option value={GEWAEHRLEISTUNG.VOB}>4 Jahre – VOB/B § 13 Abs. 4 Nr. 1 (Bauwerke)</option>
            <option value={GEWAEHRLEISTUNG.BGB}>5 Jahre – BGB § 634a Abs. 1 Nr. 2 (Bauwerke)</option>
            <option value="x">eigene Frist</option>
          </select>
        </Field>
        <Field label="Jahre">
          <input value={jahre} onChange={(e) => setJahre(num(e.target.value, 1))} />
        </Field>
        <Field label="Ende der Gewährleistung">
          <input disabled value={fmt(addYears(abnahme, jahre))} />
        </Field>
      </div>
      <p className="hint bau-note">
        Vertraglich vereinbarte Fristen gehen vor; bitte je Gewerk mit dem Vertrag abgleichen. Die Frist beginnt mit der Abnahme. Die Mängelbeseitigung ist mit 20 Arbeitstagen als
        Richtwert angesetzt. Stand {FRISTEN_STAND}, ohne Gewähr.
      </p>
      <ul className="hint bau-note">
        {VOB_B_FRISTEN.map((x) => (
          <li key={x.quelle}>
            {x.text} ({x.quelle})
          </li>
        ))}
      </ul>
      <div className="bau-chips">
        {p.gewerke.map((g) => (
          <label key={g.name} className="bau-check">
            <input type="checkbox" checked={on.has(g.name)} onChange={() => toggle(g.name)} /> {g.name}
          </label>
        ))}
      </div>
    </Modal>
  );
}

/** Inserts a ready-made group of tasks before the selected task. */
export function BausteinDialog({ onClose }: Props) {
  const { project: p, selection } = useApp();
  const [id, setId] = useState(BAUSTEINE[0].id);
  const [gewerk, setGewerk] = useState('');
  const [prefix, setPrefix] = useState('');
  const b = BAUSTEINE.find((x) => x.id === id)!;
  const sel = p.tasks.findIndex((t) => t.id === selection[0]);
  const run = () => {
    let ids: number[] = [];
    apply((q) => {
      const at = q.tasks.findIndex((t) => t.id === selection[0]);
      const r = insertBaustein(q, at < 0 ? q.tasks.length : at, id, { gewerk: gewerk.trim() || undefined, prefix: prefix.trim() || undefined });
      ids = r.ids;
      return r.project;
    });
    if (ids.length) set({ selection: [ids[0]], message: `Baustein „${b.name}“ eingefügt.` });
    onClose();
  };
  return (
    <Modal title="Vorgangsbaustein einfügen" wide onClose={onClose} footer={<Foot onClose={onClose} run={run} label="Einfügen" />}>
      <p className="hint">{sel < 0 ? 'Der Baustein wird am Ende des Plans angefügt.' : `Der Baustein wird vor Zeile ${sel + 1} „${p.tasks[sel].name}“ eingefügt.`}</p>
      <div className="bau-cols">
        <div className="bau-pick">
          {BAUSTEINE.map((x) => (
            <button key={x.id} className={x.id === id ? 'on' : ''} onClick={() => setId(x.id)}>
              <b>{x.name}</b>
              <span>{x.description}</span>
            </button>
          ))}
        </div>
        <div>
          <div className="form two">
            <Field label="Gewerk (für Vorgänge ohne Gewerk)">
              <input list="bau-gewerke-b" value={gewerk} onChange={(e) => setGewerk(e.target.value)} />
            </Field>
            <Field label="Vorsatz im Namen, z. B. „Haus A“">
              <input value={prefix} onChange={(e) => setPrefix(e.target.value)} />
            </Field>
          </div>
          <datalist id="bau-gewerke-b">
            {p.gewerke.map((g) => (
              <option key={g.name} value={g.name} />
            ))}
          </datalist>
          <table className="list bau-preview">
            <tbody>
              {b.tasks.map((t, i) => (
                <tr key={i}>
                  <td style={{ paddingLeft: 6 + (t.level ?? 0) * 14, fontWeight: (t.level ?? 0) === 0 ? 600 : 400 }}>{t.name}</td>
                  <td className="unit">{(t.level ?? 0) === 0 && b.tasks[i + 1]?.level ? '' : t.dur === 0 ? 'Meilenstein' : `${t.dur ?? 1} ${t.elapsed ? 'Kalendertage' : 'Tage'}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}

interface GewerkRow extends Gewerk {
  /** Name the trade had when the dialog opened; '' for a new one. */
  was: string;
}

/** Manage the trades: name, colour, order, cost group, company. */
export function GewerkeDialog({ onClose }: Props) {
  const { project: p } = useApp();
  const [rows, setRows] = useState<GewerkRow[]>(() => p.gewerke.map((g) => ({ ...g, was: g.name })));
  const count = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of p.tasks) if (t.gewerk && !t.summary) m.set(t.gewerk, (m.get(t.gewerk) ?? 0) + 1);
    return m;
  }, [p]);
  const up = (i: number, patch: Partial<GewerkRow>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: number) => {
    const next = [...rows];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setRows(next);
  };
  const names = rows.map((r) => r.name.trim());
  const error = names.some((n) => !n) ? 'Jedes Gewerk braucht einen Namen.' : new Set(names).size !== names.length ? 'Zwei Gewerke haben denselben Namen.' : undefined;
  const save = () => {
    if (error) return;
    const rename = new Map(rows.filter((r) => r.was && r.was !== r.name.trim()).map((r) => [r.was, r.name.trim()]));
    const kept = new Set(rows.map((r) => r.was).filter(Boolean));
    apply((q) => {
      const tasks = q.tasks.map((t) => {
        if (!t.gewerk) return t;
        // a deleted trade leaves its tasks without a trade
        if (!kept.has(t.gewerk)) return q.gewerke.some((g) => g.name === t.gewerk) ? { ...t, gewerk: undefined } : t;
        const to = rename.get(t.gewerk);
        return to ? { ...t, gewerk: to } : t;
      });
      const gewerke: Gewerk[] = rows.map(({ was, ...r }) => ({
        // amounts of the cost tracking stay, also those entered since the dialog opened
        ...r, ...q.gewerke.find((g) => g.name === was), name: r.name.trim(), color: r.color, kg: r.kg?.trim() || undefined, firma: r.firma?.trim() || undefined }));
      return schedule({ ...q, tasks, gewerke });
    });
    onClose();
  };
  return (
    <Modal title="Gewerke verwalten" wide onClose={onClose} footer={<Foot onClose={onClose} run={save} label="Speichern" disabled={!!error} error={error} />}>
      <table className="list bau-gewerke">
        <thead>
          <tr>
            <th>Farbe</th>
            <th>Name</th>
            <th title="Kostengruppe nach DIN 276">KG</th>
            <th>Firma</th>
            <th>Vorgänge</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>
                <input type="color" aria-label="Farbe" value={r.color} onChange={(e) => up(i, { color: e.target.value })} />
              </td>
              <td>
                <input aria-label="Name" value={r.name} onChange={(e) => up(i, { name: e.target.value })} />
              </td>
              <td>
                <input aria-label="Kostengruppe" className="kg" value={r.kg ?? ''} placeholder="z. B. 330" onChange={(e) => up(i, { kg: e.target.value })} />
              </td>
              <td>
                <input aria-label="Firma" value={r.firma ?? ''} onChange={(e) => up(i, { firma: e.target.value })} />
              </td>
              <td className="unit">{count.get(r.was) ?? 0}</td>
              <td className="bau-btns">
                <button disabled={i === 0} onClick={() => move(i, -1)} title="Nach oben">
                  ↑
                </button>
                <button disabled={i === rows.length - 1} onClick={() => move(i, 1)} title="Nach unten">
                  ↓
                </button>
                <button onClick={() => setRows(rows.filter((_, k) => k !== i))} title={count.get(r.was) ? 'Löschen; die Vorgänge verlieren ihr Gewerk' : 'Löschen'}>
                  ×
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="bau-add" onClick={() => setRows([...rows, { name: '', color: '#4f7fd9', was: '' }])}>
        Neues Gewerk
      </button>
    </Modal>
  );
}

/** "Haus A / EG" paths → indented lines, and back. */
function toText(paths: string[]): string {
  return paths.map((path) => {
    const parts = path.split(' / ');
    return '  '.repeat(parts.length - 1) + parts[parts.length - 1];
  }).join('\n');
}

function toPaths(text: string): string[] {
  const stack: string[] = [];
  const out: string[] = [];
  for (const line of text.replace(/\t/g, '  ').split('\n')) {
    const name = line.trim().replace(/\s*\/\s*/g, '-');
    if (!name) continue;
    const depth = Math.min(Math.floor(/^ */.exec(line)![0].length / 2), stack.length);
    stack.length = depth;
    stack.push(name);
    const path = stack.join(' / ');
    if (!out.includes(path)) out.push(path);
  }
  return out;
}

/** Areas as a tree: building part, section, storey. */
export function BereicheDialog({ onClose }: Props) {
  const { project: p } = useApp();
  const [text, setText] = useState(() => {
    const known = p.bereiche ?? [];
    // areas that tasks use and the tree does not know yet
    const used = [...new Set(p.tasks.map((t) => t.bereich).filter((b): b is string => !!b && !known.includes(b)))];
    return toText([...known, ...used]);
  });
  const paths = toPaths(text);
  const save = () => {
    apply((q) => ({ ...q, bereiche: paths.length ? paths : undefined }));
    onClose();
  };
  return (
    <Modal title="Bereiche" onClose={onClose} footer={<Foot onClose={onClose} run={save} label="Speichern" />}>
      <p className="hint">Ein Bereich je Zeile. Zwei Leerzeichen Einrückung machen einen Unterbereich, z. B. Bauteil, Bauabschnitt, Geschoss.</p>
      <Field label="Bereiche">
        <textarea
          className="bau-tree"
          rows={14}
          autoFocus
          spellCheck={false}
          value={text}
          placeholder={'Haus A\n  EG\n  1. OG\nHaus B\n  EG'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Tab') return;
            // Tab indents the line the cursor is in
            e.preventDefault();
            const el = e.currentTarget;
            const at = el.selectionStart;
            const lineStart = text.lastIndexOf('\n', at - 1) + 1;
            const out = e.shiftKey && text.startsWith('  ', lineStart);
            if (e.shiftKey && !out) return;
            setText(out ? text.slice(0, lineStart) + text.slice(lineStart + 2) : `${text.slice(0, lineStart)}  ${text.slice(lineStart)}`);
            requestAnimationFrame(() => el.setSelectionRange(at + (out ? -2 : 2), at + (out ? -2 : 2)));
          }}
        />
      </Field>
      <p className="hint bau-note">
        {paths.length} Bereiche{paths.length ? `, z. B. „${paths[paths.length - 1]}“` : ''}. Am Vorgang steht der ganze Pfad.
      </p>
    </Modal>
  );
}
