import { useMemo, useState } from 'react';
import { toTakto } from '../core/takto';
import { writeXlsx } from '../core/xlsx';
import { isTauri, saveBytes, saveText } from '../files';
import { useApp } from '../store';
import { connect, disconnect, handOver, keepAddress, readAddress, readConnection, TaktoError, type Handover } from '../takto';
import { actions } from './actions';
import { Field, Modal } from './Dialogs';

const n = (count: number, one: string, many: string) => `${count.toLocaleString('de-DE')} ${count === 1 ? one : many}`;

/**
 * "Als Projekt in Takto anlegen": hands the plan over directly once Takto is connected. The way with
 * files stays for a Takto that does not know the connection, and for the browser version.
 */
export function TaktoDialog({ onClose }: { onClose: () => void }) {
  const { project } = useApp();
  const plan = useMemo(() => toTakto(project), [project]);
  const [connection, setConnection] = useState(readConnection);
  const [byFile, setByFile] = useState(!isTauri);
  const [address, setAddress] = useState(readAddress);
  const [key, setKey] = useState('');
  const [name, setName] = useState(project.name);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Handover>();
  const [saved, setSaved] = useState<{ plan?: string; trades?: string }>({});
  const [error, setError] = useState('');
  const { counts } = plan;
  const empty = counts.tasks + counts.milestones === 0;
  const url = address.trim();

  const run = async (work: () => Promise<void>) => {
    setError('');
    setBusy(true);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      if (e instanceof TaktoError && e.keyGone) setConnection(undefined);
    } finally {
      setBusy(false);
    }
  };
  const link = () =>
    run(async () => {
      setConnection(await connect(url, key));
      setKey('');
    });
  const unlink = () =>
    run(async () => {
      if (!connection) return;
      setConnection(undefined);
      await disconnect(connection);
    });
  const send = () => run(async () => connection && setMade(await handOver(connection, name.trim(), plan.xml, plan.tradeByUid)));
  const save = () =>
    run(async () => {
      const a = await saveText(plan.xml, `${project.name} – Takto`, 'Plan für Takto (XML)', 'xml');
      if (!a) return;
      setSaved({ plan: a.name });
      if (!plan.trades) return;
      const b = await saveBytes(writeXlsx(plan.trades, 'Vorgänge', [48, 24, 12, 12, 14, 28, 28, 28, 28]), `${project.name} – Takto Gewerke`, 'Gewerke für Takto (Excel)', 'xlsx');
      if (b) setSaved({ plan: a.name, trades: b.name });
    });
  const open = () => {
    keepAddress(url);
    void actions.openLink(/^https?:\/\//i.test(url) ? url : `https://${url}`);
  };

  const buttons = made ? (
    <button className="primary" onClick={() => void actions.openLink(made.url)}>
      In Takto öffnen
    </button>
  ) : byFile ? (
    <>
      <button className={saved.plan ? '' : 'primary'} disabled={empty || busy} onClick={save}>
        {saved.plan ? 'Erneut speichern' : plan.trades ? 'Beide Dateien speichern' : 'Datei speichern'}
      </button>
      <button className={saved.plan ? 'primary' : ''} disabled={!url} onClick={open}>
        Takto öffnen
      </button>
    </>
  ) : connection ? (
    <button className="primary" disabled={empty || busy || !name.trim()} onClick={send}>
      {busy ? 'Wird angelegt …' : 'Projekt anlegen'}
    </button>
  ) : (
    <button className="primary" disabled={busy || !url || !key.trim()} onClick={link}>
      {busy ? 'Wird verbunden …' : 'Verbinden'}
    </button>
  );
  const notes = byFile && plan.listNote ? [...plan.notes, plan.listNote] : plan.notes;

  return (
    <Modal
      title="Als Projekt in Takto anlegen"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose}>Schließen</button>
          {buttons}
        </>
      }
    >
      <div className="report-options takto">
        {made ? (
          <p className="hint">
            <b>Das Projekt „{name.trim()}“ ist in Takto angelegt.</b> Änderungen hier kommen dort nicht an: Noch einmal anlegen ergibt ein zweites Projekt.
          </p>
        ) : empty ? (
          <p className="hint">Der Plan enthält noch keine Vorgänge.</p>
        ) : (
          <p className="hint">
            Übernommen werden {n(counts.groups, 'Sammelvorgang', 'Sammelvorgänge')}, {n(counts.tasks, 'Vorgang', 'Vorgänge')}, {n(counts.milestones, 'Meilenstein', 'Meilensteine')}, {n(counts.links, 'Verknüpfung', 'Verknüpfungen')}, der Fortschritt, Arbeitstage und Feiertage
            {counts.trades ? ` und ${n(counts.trades, 'Gewerk', 'Gewerke')}` : ''}.
          </p>
        )}
        {!made && byFile && (
          <>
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
          </>
        )}
        {!made && !byFile && !connection && (
          <>
            <ol className="takto-steps">
              <li>
                In Takto unter <b>„Konto“</b> bei <b>„Programme verbinden“</b> einen Schlüssel erstellen und kopieren.
              </li>
              <li>Adresse und Schlüssel hier einfügen. Das ist nur einmal nötig.</li>
            </ol>
            <Field label="Adresse von Takto">
              <input value={address} placeholder="https://…" disabled={busy} onChange={(e) => setAddress(e.target.value)} />
            </Field>
            <Field label="Schlüssel (kommt in den Schlüsselbund dieses Macs)">
              <input type="password" autoComplete="off" value={key} placeholder="takto_…" disabled={busy} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !busy && url && key.trim() && link()} />
            </Field>
          </>
        )}
        {!made && !byFile && connection && (
          <>
            <Field label="Name des Projekts in Takto">
              <input value={name} maxLength={255} disabled={busy} onChange={(e) => setName(e.target.value)} />
            </Field>
            <p className="hint">
              Verbunden als {connection.user} mit dem Standort „{connection.organization}“.{' '}
              <button className="linklike" disabled={busy} onClick={unlink}>
                Verbindung trennen
              </button>
            </p>
          </>
        )}
        {made && made.notes.length > 0 && (
          <ul className="takto-made">
            {made.notes.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        )}
        {!made && notes.length > 0 && (
          <details className="takto-notes">
            <summary>Was für Takto angepasst wird ({notes.length})</summary>
            <ul>
              {notes.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </details>
        )}
        {!made && isTauri && (
          <p className="hint">
            <button className="linklike" disabled={busy} onClick={() => setByFile(!byFile)}>
              {byFile ? 'Direkt anlegen statt mit Dateien' : 'Stattdessen Dateien speichern'}
            </button>
          </p>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </Modal>
  );
}
