import { useMemo, useState } from 'react';
import { toTakto } from '../core/takto';
import { writeXlsx } from '../core/xlsx';
import { saveBytes, saveText } from '../files';
import { useApp } from '../store';
import { actions } from './actions';
import { Field, Modal } from './Dialogs';

/** The address of the office's Takto. It stays on this computer and is never part of a plan. */
const ADDRESS_KEY = 'projectplaner.takto';
const readAddress = () => {
  try {
    return localStorage.getItem(ADDRESS_KEY) ?? '';
  } catch {
    return '';
  }
};

const n = (count: number, one: string, many: string) => `${count.toLocaleString('de-DE')} ${count === 1 ? one : many}`;

/** "Als Projekt in Takto anlegen": writes the plan file and the list of trades, then opens Takto. */
export function TaktoDialog({ onClose }: { onClose: () => void }) {
  const { project } = useApp();
  const plan = useMemo(() => toTakto(project), [project]);
  const [address, setAddress] = useState(readAddress);
  const [saved, setSaved] = useState<{ plan?: string; trades?: string }>({});
  const [error, setError] = useState('');
  const { counts } = plan;
  const empty = counts.tasks + counts.milestones === 0;

  const save = async () => {
    setError('');
    try {
      const a = await saveText(plan.xml, `${project.name} – Takto`, 'Plan für Takto (XML)', 'xml');
      if (!a) return;
      setSaved({ plan: a.name });
      if (!plan.trades) return;
      const b = await saveBytes(writeXlsx(plan.trades, 'Vorgänge', [48, 24, 12, 12, 14, 28, 28, 28, 28]), `${project.name} – Takto Gewerke`, 'Gewerke für Takto (Excel)', 'xlsx');
      if (b) setSaved({ plan: a.name, trades: b.name });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const url = address.trim();
  const open = () => {
    try {
      localStorage.setItem(ADDRESS_KEY, url);
    } catch {
      /* the address is asked for again next time */
    }
    void actions.openLink(/^https?:\/\//i.test(url) ? url : `https://${url}`);
  };

  return (
    <Modal
      title="Als Projekt in Takto anlegen"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose}>Schließen</button>
          <button className={saved.plan ? '' : 'primary'} disabled={empty} onClick={save}>
            {saved.plan ? 'Erneut speichern' : plan.trades ? 'Beide Dateien speichern' : 'Datei speichern'}
          </button>
          <button className={saved.plan ? 'primary' : ''} disabled={!url} onClick={open}>
            Takto öffnen
          </button>
        </>
      }
    >
      <div className="report-options takto">
        {empty ? (
          <p className="hint">Der Plan enthält noch keine Vorgänge.</p>
        ) : (
          <p className="hint">
            Übernommen werden {n(counts.groups, 'Sammelvorgang', 'Sammelvorgänge')}, {n(counts.tasks, 'Vorgang', 'Vorgänge')}, {n(counts.milestones, 'Meilenstein', 'Meilensteine')}, {n(counts.links, 'Verknüpfung', 'Verknüpfungen')}, der Fortschritt, Arbeitstage und Feiertage
            {counts.trades ? ` und ${n(counts.trades, 'Gewerk', 'Gewerke')}` : ''}.
          </p>
        )}
        <ol className="takto-steps">
          <li className={saved.plan ? 'done' : ''}>
            {plan.trades ? 'Zwei Dateien speichern: den Plan (XML) und die Gewerke (Excel).' : 'Den Plan als Datei speichern (XML).'}
            {saved.plan && <span className="muted"> Gespeichert: {[saved.plan, saved.trades].filter(Boolean).join(', ')}</span>}
          </li>
          <li>
            In Takto <b>„Plan importieren“</b> wählen und die XML-Datei unter <b>„Datei“</b> angeben
            {plan.trades && (
              <>
                , die Excel-Datei unter <b>„Excel-Liste aus Koppla dazu“</b>
              </>
            )}
            . Daraus entsteht ein neues Projekt.
          </li>
        </ol>
        <Field label="Adresse von Takto (wird nur auf diesem Rechner gemerkt)">
          <input value={address} placeholder="https://…" onChange={(e) => setAddress(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && url && open()} />
        </Field>
        {plan.notes.length > 0 && (
          <details className="takto-notes">
            <summary>Was für Takto angepasst wird ({plan.notes.length})</summary>
            <ul>
              {plan.notes.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </details>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </Modal>
  );
}
