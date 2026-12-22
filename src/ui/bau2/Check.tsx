import { useMemo, useState } from 'react';
import { CHECK_DEFAULTS, checkPlan, SEVERITY_DE, type Finding } from '../../core/check';
import { fmt, today } from '../../core/dates';
import { writeXlsx, type Cell } from '../../core/xlsx';
import { saveBytes } from '../../files';
import { set, useApp } from '../../store';
import { Modal } from '../Dialogs';
import '../report.css';
import './check.css';

/** "Plan prüfen": the craft of the schedule, finding by finding, with the tasks behind each. */
export function PlanCheckDialog({ onClose }: { onClose: () => void }) {
  const { project: p, fileName } = useApp();
  const now = p.statusDate ?? today();
  const [maxDuration, setMaxDuration] = useState(CHECK_DEFAULTS.maxDuration);
  const [maxSlack, setMaxSlack] = useState(CHECK_DEFAULTS.maxSlack);
  const [openKey, setOpenKey] = useState<string>();
  const r = useMemo(() => checkPlan(p, now, { maxDuration, maxSlack }), [p, now, maxDuration, maxSlack]);
  const nr = (id: number) => p.tasks.findIndex((t) => t.id === id) + 1;
  const count = (s: Finding['severity']) => r.findings.filter((f) => f.severity === s).length;
  const show = (f: Finding) => {
    // the tasks of a finding, marked in the plan
    set({ selection: f.tasks.map((t) => t.id), dialog: null, view: 'gantt', filter: 'all', message: `${f.title}: ${f.tasks.length} Vorgänge markiert` });
  };
  const excel = async () => {
    const rows: Cell[][] = [[`Plan-Prüfung ${fileName}, Stand ${fmt(now)}`], ['Einstufung', 'Befund', 'Anzahl', 'Anteil', 'Nr.', 'Vorgang', 'Anfang', 'Ende']];
    for (const f of r.findings) {
      rows.push([SEVERITY_DE[f.severity], f.title, f.tasks.length, f.share === undefined ? null : `${Math.round(f.share * 100)} %`, null, null, null, null]);
      for (const t of f.tasks) rows.push([null, null, null, null, nr(t.id), t.name, { day: t.start }, { day: t.finish }]);
    }
    const res = await saveBytes(writeXlsx(rows, 'Plan-Prüfung', [12, 46, 8, 8, 6, 44, 12, 12]), `${fileName} Plan-Prüfung`, 'Excel-Arbeitsmappe', 'xlsx');
    if (res) set({ message: `Gespeichert: ${res.name}` });
  };
  return (
    <Modal
      title="Plan prüfen"
      wide
      onClose={onClose}
      footer={
        <>
          <button onClick={() => void excel()} disabled={!r.findings.length}>
            Als Excel speichern
          </button>
          <button className="primary" onClick={onClose}>
            Schließen
          </button>
        </>
      }
    >
      <div className="report check">
        <div className="report-bar">
          <label className="field">
            <span>Vorgang gilt als lang ab (Arbeitstage)</span>
            <input type="number" min={5} value={maxDuration} onChange={(e) => setMaxDuration(Math.max(5, +e.target.value || CHECK_DEFAULTS.maxDuration))} />
          </label>
          <label className="field">
            <span>Puffer gilt als hoch ab (Arbeitstage)</span>
            <input type="number" min={5} value={maxSlack} onChange={(e) => setMaxSlack(Math.max(5, +e.target.value || CHECK_DEFAULTS.maxSlack))} />
          </label>
        </div>
        <div className="report-sum">
          <span>
            {r.checked} Vorgänge geprüft, {r.open} offen · Stand {fmt(now)}
          </span>
          <span className={count('bad') ? 'bad' : 'good'}>{count('bad')} Fehler</span>
          <span className={count('warn') ? 'bad' : 'good'}>{count('warn')} auffällig</span>
          <span>{count('info')} Hinweise</span>
          <span className={r.score >= 80 ? 'good' : 'bad'}>Wertung {r.score} von 100</span>
        </div>
        {!r.findings.length ? (
          <div className="report-hint">Nichts gefunden: keine offenen Enden, keine harten Termine, kein negativer Puffer.</div>
        ) : (
          <div className="report-scroll check-list">
            {r.findings.map((f) => (
              <div key={f.key} className={`check-item ${f.severity}`}>
                <div className="check-head" onClick={() => setOpenKey(openKey === f.key ? undefined : f.key)}>
                  <span className="check-twist">{openKey === f.key ? '▾' : '▸'}</span>
                  <span className={`check-badge ${f.severity}`}>{SEVERITY_DE[f.severity]}</span>
                  <b>{f.title}</b>
                  <span className="check-count">
                    {f.tasks.length}
                    {f.share !== undefined && f.limit !== undefined ? ` · ${Math.round(f.share * 100)} % (Richtwert bis ${Math.round(f.limit * 100)} %)` : ''}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      show(f);
                    }}
                    title="Dialog schließen und diese Vorgänge im Plan markieren"
                  >
                    Im Plan zeigen
                  </button>
                </div>
                <div className="check-why">{f.why}</div>
                {openKey === f.key && (
                  <table className="report-table">
                    <tbody>
                      {f.tasks.slice(0, 200).map((t) => (
                        <tr key={t.id}>
                          <td className="num">{nr(t.id)}</td>
                          <td className="wrap">{t.name}</td>
                          <td>{fmt(t.start)}</td>
                          <td>{fmt(t.finish)}</td>
                          <td>{t.gewerk}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ))}
          </div>
        )}
        <div className="check-note">Die Richtwerte sind Faustregeln üblicher Terminplan-Prüfungen, kein Maßstab aus einer Norm. Die Wertung zieht je Fehler 12 und je Auffälligkeit 6 Punkte ab.</div>
      </div>
    </Modal>
  );
}
