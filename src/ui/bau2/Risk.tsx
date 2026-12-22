import { useState } from 'react';
import { fmt } from '../../core/dates';
import { estimate, simulate, type RiskResult } from '../../core/risk';
import { writeXlsx } from '../../core/xlsx';
import type { Cell } from '../../core/xlsx';
import { saveBytes } from '../../files';
import { set, useApp } from '../../store';
import { Field, Modal } from '../Dialogs';
import '../report.css';
import './risk.css';

const pct = (n: number) => `${Math.round(n * 100)} %`;
const tage = (n: number | undefined) => (n === undefined ? '' : `${String(Math.round(n * 100) / 100).replace('.', ',')} t`);

const Close = ({ onClose, children }: { onClose: () => void; children?: React.ReactNode }) => (
  <>
    {children}
    <button className="primary" onClick={onClose}>
      Schließen
    </button>
  </>
);

/** "Terminrisiko": three-point estimates and a simulation of the project end. */
export function RiskDialog({ onClose }: { onClose: () => void }) {
  const { project: p, fileName } = useApp();
  const [runs, setRuns] = useState(500);
  const [minus, setMinus] = useState(10);
  const [plus, setPlus] = useState(25);
  const [dist, setDist] = useState<'pert' | 'triangle'>('pert');
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<RiskResult>();
  const [used, setUsed] = useState({ minus: 10, plus: 25 });

  const own = p.tasks.filter((t) => !t.summary && (t.optimistic !== undefined || t.pessimistic !== undefined)).length;
  const start = () => {
    setBusy(true);
    // let the button show "Rechnet …" before the runs block the window
    setTimeout(() => {
      const spread = { minus: Math.max(0, minus) / 100, plus: Math.max(0, plus) / 100 };
      setR(simulate(p, { runs: Math.min(5000, Math.max(50, runs || 500)), spread, dist, seed: 1 }));
      setUsed({ minus, plus });
      setBusy(false);
    }, 30);
  };

  const nr = (id: number) => p.tasks.findIndex((t) => t.id === id) + 1;
  const top = r
    ? p.tasks
        .filter((t) => !t.summary && !t.inactive && (r.criticality.get(t.id) ?? 0) > 0)
        .sort((a, b) => (r.criticality.get(b.id) ?? 0) - (r.criticality.get(a.id) ?? 0))
        .slice(0, 15)
    : [];
  const three = (t: (typeof p.tasks)[number]) => {
    const e = estimate(t, { minus: used.minus / 100, plus: used.plus / 100 });
    return { a: e?.a, m: t.duration, b: e?.b, own: t.optimistic !== undefined || t.pessimistic !== undefined };
  };

  const excel = async () => {
    if (!r) return;
    const rows: Cell[][] = [
      [`Terminrisiko ${fileName}`],
      ['Läufe', r.runs],
      ['Planende heute', { day: r.planEnd }],
      ['Ende mit 50 % Sicherheit', { day: r.p50 }],
      ['Ende mit 80 % Sicherheit', { day: r.p80 }],
      ['Ende mit 90 % Sicherheit', { day: r.p90 }],
      ['Sicherheit des Planendes (%)', Math.round(r.onTime * 100)],
      [],
      ['Nr.', 'Vorgang', 'Optimistisch (t)', 'Wahrscheinlich (t)', 'Pessimistisch (t)', 'Kritikalität (%)'],
      ...top.map((t): Cell[] => {
        const e = three(t);
        return [nr(t.id), t.name, e.a ?? null, e.m, e.b ?? null, Math.round((r.criticality.get(t.id) ?? 0) * 100)];
      }),
      [],
      ['Ende von', 'Ende bis', 'Läufe'],
      ...r.bins.map((b): Cell[] => [{ day: b.from }, { day: b.to }, b.count]),
    ];
    const name = `${fileName} Terminrisiko`;
    try {
      const s = await saveBytes(writeXlsx(rows, name, [26, 40, 16, 18, 18, 16]), name, 'Excel-Arbeitsmappe', 'xlsx');
      if (s) set({ message: `Gespeichert: ${s.name}` });
    } catch (e) {
      set({ message: `Speichern nicht möglich: ${e instanceof Error ? e.message : String(e)}` });
    }
  };

  return (
    <Modal title="Terminrisiko" wide onClose={onClose} footer={<Close onClose={onClose}><button onClick={() => void excel()} disabled={!r}>Als Excel speichern</button></Close>}>
      <div className="report risk">
        <div className="report-bar risk-bar">
          <Field label="Läufe">
            <input type="number" min={50} max={5000} step={50} value={runs} onChange={(e) => setRuns(+e.target.value)} aria-label="Läufe" />
          </Field>
          <Field label="Spanne kürzer (−%)">
            <input type="number" min={0} max={90} value={minus} onChange={(e) => setMinus(+e.target.value)} aria-label="Spanne kürzer in Prozent" />
          </Field>
          <Field label="Spanne länger (+%)">
            <input type="number" min={0} max={500} value={plus} onChange={(e) => setPlus(+e.target.value)} aria-label="Spanne länger in Prozent" />
          </Field>
          <Field label="Verteilung">
            <select value={dist} onChange={(e) => setDist(e.target.value as 'pert' | 'triangle')}>
              <option value="pert">PERT (wahrscheinlicher Wert zählt stärker)</option>
              <option value="triangle">Dreieck</option>
            </select>
          </Field>
          <button className="risk-start" onClick={start} disabled={busy}>
            {busy ? 'Rechnet …' : 'Simulation starten'}
          </button>
        </div>
        <div className="report-hint">
          Die Spanne gilt für Vorgänge ohne eigene Schätzung. Eigene Schätzungen tragen Sie in den Spalten „Dauer optimistisch“ und „Dauer pessimistisch“ ein
          {own ? ` – ${own} ${own === 1 ? 'Vorgang hat' : 'Vorgänge haben'} eine.` : ' – bisher hat kein Vorgang eine.'}
        </div>
        {r && (
          <>
            <div className="risk-kpis">
              <div className="risk-kpi"><span>Planende heute</span><b>{fmt(r.planEnd)}</b></div>
              <div className="risk-kpi"><span>Ende mit 50 % Sicherheit</span><b>{fmt(r.p50)}</b></div>
              <div className="risk-kpi"><span>Ende mit 80 % Sicherheit</span><b>{fmt(r.p80)}</b><small>{r.p80 > r.planEnd ? `${r.p80 - r.planEnd} Kalendertage nach dem Planende` : 'nicht nach dem Planende'}</small></div>
              <div className="risk-kpi"><span>Ende mit 90 % Sicherheit</span><b>{fmt(r.p90)}</b></div>
              <div className={`risk-kpi ${r.onTime < 0.5 ? 'bad' : 'ok'}`}><span>Sicherheit des Planendes</span><b>{pct(r.onTime)}</b><small>{r.runs} Läufe{r.runs < r.asked && r.varied ? ` (von ${r.asked}, Rechenzeit begrenzt)` : ''}</small></div>
            </div>
            {!r.varied ? (
              <div className="report-hint">Kein Vorgang hat eine Spanne: Mit 0 % und ohne eigene Schätzungen gibt es nichts zu simulieren.</div>
            ) : (
              <Histogram r={r} />
            )}
            {top.length > 0 && (
              <div className="report-scroll">
                <table className="report-table">
                  <thead>
                    <tr><th className="num">Nr.</th><th>Vorgang</th><th className="num">Optimistisch</th><th className="num">Wahrscheinlich</th><th className="num">Pessimistisch</th><th className="num">Kritikalität</th></tr>
                  </thead>
                  <tbody>
                    {top.map((t) => {
                      const e = three(t);
                      return (
                        <tr key={t.id}>
                          <td className="num">{nr(t.id)}</td>
                          <td className="wrap">{t.name}</td>
                          <td className="num">{tage(e.a)}</td>
                          <td className="num">{tage(e.m)}</td>
                          <td className="num">{tage(e.b)}{e.own ? '' : e.b !== undefined ? ' *' : ''}</td>
                          <td className="num">{pct(r.criticality.get(t.id) ?? 0)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="risk-note">
              Kritikalität: Anteil der Läufe, in denen der Vorgang auf dem kritischen Weg lag; gezeigt sind die 15 höchsten. * = aus der pauschalen Spanne, nicht eigens geschätzt.
            </p>
          </>
        )}
        <p className="risk-note">
          So wird gerechnet: Jeder Lauf zieht für jeden offenen Vorgang eine Dauer zwischen optimistisch und pessimistisch und berechnet den Plan neu. Annahmen: Die Vorgänge schwanken
          unabhängig voneinander – gemeinsame Ursachen wie ein harter Winter oder eine späte Genehmigung bildet das nicht ab; Verknüpfungen, Kalender und feste Termine bleiben, wie sie sind;
          abgeschlossene Vorgänge und der erledigte Anteil laufender Vorgänge ändern sich nicht. Das Ergebnis ist so gut wie die Schätzungen und sagt nichts über Kosten.
        </p>
      </div>
    </Modal>
  );
}

function Histogram({ r }: { r: RiskResult }) {
  const W = 900;
  const H = 230;
  const m = { l: 40, r: 16, t: 26, b: 30 };
  const lo = Math.min(r.bins[0].from, r.planEnd);
  const hi = Math.max(r.bins[r.bins.length - 1].to + 1, r.planEnd + 1);
  const x = (d: number) => m.l + ((d - lo) / Math.max(1, hi - lo)) * (W - m.l - m.r);
  const max = Math.max(1, ...r.bins.map((b) => b.count));
  const y = (n: number) => H - m.b - (n / max) * (H - m.t - m.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(lo + f * (hi - lo)));
  const planX = x(r.planEnd + 0.5);
  const p80X = x(r.p80 + 0.5);
  // keep the two labels apart
  const close = Math.abs(planX - p80X) < 90;
  return (
    <svg className="risk-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Verteilung der Endtermine">
      <line className="axis" x1={m.l} y1={H - m.b} x2={W - m.r} y2={H - m.b} />
      {r.bins.map((b) => (
        <rect key={b.from} className={`bar${b.from > r.planEnd ? ' late' : ''}`} x={x(b.from) + 0.5} y={y(b.count)} width={Math.max(1, x(b.to + 1) - x(b.from) - 1)} height={H - m.b - y(b.count)}>
          <title>{`${fmt(b.from)}${b.to > b.from ? ` – ${fmt(b.to)}` : ''}: ${b.count} Läufe`}</title>
        </rect>
      ))}
      <line className="plan" x1={planX} y1={m.t - 8} x2={planX} y2={H - m.b} />
      <text className="mark" x={planX} y={10} textAnchor={close && planX <= p80X ? 'end' : close ? 'start' : 'middle'}>Planende</text>
      <line className="p80" x1={p80X} y1={m.t - 8} x2={p80X} y2={H - m.b} />
      <text className="mark" x={p80X} y={10} textAnchor={close && planX <= p80X ? 'start' : close ? 'end' : 'middle'} dx={close ? (planX <= p80X ? 4 : -4) : 0}>80 %</text>
      {ticks.map((d, i) => (
        <text key={i} x={x(d)} y={H - 10} textAnchor={i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'}>{fmt(d)}</text>
      ))}
      <text x={m.l - 6} y={y(max) + 4} textAnchor="end">{max}</text>
      <text x={m.l - 6} y={H - m.b} textAnchor="end">0</text>
    </svg>
  );
}
