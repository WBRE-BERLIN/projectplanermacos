import './sheet.css';
import { Field } from '../ui/Dialogs';
import type { ReportSettings } from './report';

/** The left side of the print window for the "Bauherrenbericht". */
export function ReportOptions({ report, up, hasBaseline }: { report: ReportSettings; up: (patch: Partial<ReportSettings>) => void; hasBaseline: boolean }) {
  const check = (key: 'showMilestones' | 'showVariance' | 'showPhases', label: string) => (
    <label className="check">
      <input type="checkbox" checked={report[key]} onChange={(e) => up({ [key]: e.target.checked })} />
      {label}
    </label>
  );
  const number = (value: number, min: number, max: number, set: (n: number) => void, label: string) => (
    <input
      type="number"
      aria-label={label}
      min={min}
      max={max}
      value={value}
      onChange={(e) => {
        const n = Math.round(Number(e.target.value));
        if (Number.isFinite(n)) set(Math.min(max, Math.max(min, n)));
      }}
    />
  );
  return (
    <>
      <p className="hint">Eine Übersicht für den Bauherrn auf A4: Gesamtampel, Kennzahlen, Meilensteine und Abweichungen zum Terminstand.</p>
      {!hasBaseline && <p className="hint">Kein Terminstand gespeichert: Soll-Termine und Abweichungen bleiben leer. Verglichen wird mit dem Terminstand der Ansicht, sonst mit dem zuletzt gespeicherten.</p>}

      <b className="print-h">Kopf</b>
      <Field label="Bauherr">
        <input value={report.bauherr} onChange={(e) => up({ bauherr: e.target.value })} placeholder="Name des Bauherrn" />
      </Field>

      <b className="print-h">Ampel</b>
      <Field label="Gelb bis … Arbeitstage Verzug, darüber rot">{number(report.yellowDays, 0, 250, (yellowDays) => up({ yellowDays }), 'Gelb bis Arbeitstage Verzug')}</Field>
      <p className="hint">Erreichte Meilensteine sind grün, überfällige rot. Die Gesamtampel zeigt den schlechtesten offenen Meilenstein und das Projektende.</p>

      <b className="print-h">Inhalt</b>
      {check('showMilestones', 'Meilensteine')}
      {check('showVariance', 'Abweichungen zum Terminstand')}
      {report.showVariance && <Field label="Höchstens so viele Vorgänge">{number(report.maxVariance, 1, 100, (maxVariance) => up({ maxVariance }), 'Höchstzahl der Abweichungen')}</Field>}
      {check('showPhases', 'Leistungsphasen und Abschnitte')}

      <b className="print-h">Anmerkungen</b>
      <textarea rows={5} value={report.comment} onChange={(e) => up({ comment: e.target.value })} placeholder="Text für den Bauherrn, erscheint am Ende des Berichts" aria-label="Anmerkungen" style={{ width: '100%', resize: 'vertical' }} />
    </>
  );
}
