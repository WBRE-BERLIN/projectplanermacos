import { useMemo, useState } from 'react';
import { MONTHS, MONTHS_SHORT, fmt } from '../../core/dates';
import { HOAI_GEBAEUDE, WETTER_ANNAHME, honorarPlan, kostenGruppen, kostenRows, kostenSum, wetterAusfall, wetterEintragen, wetterVorschlag } from '../../core/money';
import type { KostenRow, KostenSum } from '../../core/money';
import { planCost } from '../../core/resources';
import { LPH_NAMES } from '../../core/types';
import type { Gewerk, Task } from '../../core/types';
import { writeXlsx } from '../../core/xlsx';
import type { Cell } from '../../core/xlsx';
import { saveBytes } from '../../files';
import { apply, set, useApp } from '../../store';
import { Modal } from '../Dialogs';
import '../report.css';
import './money.css';

const euro = (n: number) => `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const r2 = (n: number) => Math.round(n * 100) / 100;
const de1 = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Reads "125.000,50", "125000.5" or "125000"; undefined when empty, NaN when not a number. */
function readNumber(text: string): number | undefined {
  const s = text.replace(/[€\s]/g, '');
  if (!s) return undefined;
  const n = s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.')) : /^\d{1,3}(\.\d{3})+$/.test(s) ? Number(s.replace(/\./g, '')) : Number(s);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

async function saveXlsx(rows: Cell[][], name: string, widths: number[]) {
  try {
    const r = await saveBytes(writeXlsx(rows, name, widths), name, 'Excel-Arbeitsmappe', 'xlsx');
    if (r) set({ message: `Gespeichert: ${r.name}` });
  } catch (e) {
    set({ message: `Speichern nicht möglich: ${e instanceof Error ? e.message : String(e)}` });
  }
}

const Close = ({ onClose, children }: { onClose: () => void; children?: React.ReactNode }) => (
  <>
    {children}
    <button className="primary" onClick={onClose}>
      Schließen
    </button>
  </>
);

/** A number field that is written to the plan when it is left or Enter is pressed. */
function Amount({ value, onCommit, placeholder, label, className }: { value: number | undefined; onCommit: (n: number | undefined) => void; placeholder?: string; label: string; className?: string }) {
  const shown = value === undefined ? '' : value.toLocaleString('de-DE', { maximumFractionDigits: 2 });
  const [text, setText] = useState<string | null>(null);
  const bad = text !== null && Number.isNaN(readNumber(text));
  const commit = () => {
    if (text === null) return;
    const n = readNumber(text);
    if (!Number.isNaN(n) && n !== value) onCommit(n);
    setText(null);
  };
  return (
    <input
      className={`money-in${bad ? ' bad' : ''}${className ? ` ${className}` : ''}`}
      aria-label={label}
      title={bad ? 'Betrag nicht lesbar. Beispiel: 125000 oder 125.000,50' : undefined}
      inputMode="decimal"
      value={text ?? shown}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.stopPropagation();
          setText(null);
        }
      }}
    />
  );
}

// ---------- Kostenverfolgung ----------

type GewerkField = 'budget' | 'vergabe' | 'abgerechnet' | 'prognose';

export function KostenDialog({ onClose }: { onClose: () => void }) {
  const { project: p, fileName } = useApp();
  const [grouped, setGrouped] = useState(false);
  const rows = useMemo(() => kostenRows(p), [p]);
  const total = useMemo(() => kostenSum(rows), [rows]);
  const groups = useMemo(() => kostenGruppen(rows), [rows]);
  const plan = useMemo(() => planCost(p), [p]);
  const put = (name: string, key: GewerkField, n: number | undefined) =>
    apply((q) => ({ ...q, gewerke: q.gewerke.map((g): Gewerk => (g.name === name ? { ...g, [key]: n } : g)) }));
  const pct = (n: number | undefined) => (n === undefined ? '' : `${Math.round(n * 100)} %`);
  const diff = (n: number | undefined) => (n === undefined ? '' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${euro(Math.abs(n))}`);

  const excel = () => {
    const line = (r: KostenRow): Cell[] => [
      r.gewerk.name, r.gewerk.kg ?? '', r.gewerk.firma ?? '', r.gewerk.budget ?? null, r.gewerk.vergabe ?? null, r.gewerk.abgerechnet ?? null,
      r.prognose === undefined ? null : r2(r.prognose), r.abweichung === undefined ? null : r2(r.abweichung), r.stand === undefined ? null : Math.round(r.stand * 100), r2(r.plan),
    ];
    const sumLine = (name: string, s: KostenSum): Cell[] => [name, '', '', r2(s.budget), r2(s.vergabe), r2(s.abgerechnet), r2(s.prognose), r2(s.abweichung), s.vergabe ? Math.round((s.abgerechnet / s.vergabe) * 100) : null, r2(s.plan)];
    const out: Cell[][] = [['Gewerk', 'Kostengruppe', 'Firma', 'Budget (€)', 'Vergabe (€)', 'Abgerechnet (€)', 'Prognose (€)', 'Prognose − Budget (€)', 'Abrechnungsstand (%)', 'Kosten laut Terminplan (€)']];
    if (grouped) for (const g of groups) out.push(...g.rows.map(line), sumLine(g.name, g.sum), []);
    else out.push(...rows.map(line));
    out.push(sumLine('Summe', total));
    if (p.budget !== undefined) out.push([], ['Budget des Projekts', '', '', p.budget], ['Prognose − Budget des Projekts', '', '', r2(total.prognose - p.budget)]);
    void saveXlsx(out, `${fileName} Kostenverfolgung`, [26, 13, 24, 14, 14, 16, 14, 20, 18, 22]);
  };

  const rowOf = (r: KostenRow) => (
    <tr key={r.gewerk.name}>
      <td>
        <i className="money-dot" style={{ background: r.gewerk.color }} />
        {r.gewerk.name}
      </td>
      <td>{r.gewerk.kg}</td>
      <td>{r.gewerk.firma}</td>
      {(['budget', 'vergabe', 'abgerechnet'] as const).map((k) => (
        <td key={k} className="num">
          <Amount label={`${r.gewerk.name}: ${k}`} value={r.gewerk[k]} onCommit={(n) => put(r.gewerk.name, k, n)} />
        </td>
      ))}
      <td className="num">
        <Amount label={`${r.gewerk.name}: prognose`} value={r.gewerk.prognose} placeholder={r.prognoseAuto && r.prognose !== undefined ? r.prognose.toLocaleString('de-DE', { maximumFractionDigits: 2 }) : undefined} onCommit={(n) => put(r.gewerk.name, 'prognose', n)} />
      </td>
      <td className={`num ${(r.abweichung ?? 0) > 0 ? 'later' : (r.abweichung ?? 0) < 0 ? 'earlier' : ''}`}>{diff(r.abweichung)}</td>
      <td className={`num ${(r.stand ?? 0) > 1 ? 'later' : ''}`}>{pct(r.stand)}</td>
      <td className="num">{r.plan ? euro(r.plan) : ''}</td>
    </tr>
  );
  const sumOf = (name: string, s: KostenSum, cls: string) => (
    <tr className={cls} key={`sum-${name}`}>
      <td colSpan={3}>{name}</td>
      <td className="num">{euro(s.budget)}</td>
      <td className="num">{euro(s.vergabe)}</td>
      <td className="num">{euro(s.abgerechnet)}</td>
      <td className="num">{euro(s.prognose)}</td>
      <td className={`num ${s.abweichung > 0 ? 'later' : s.abweichung < 0 ? 'earlier' : ''}`}>{diff(s.abweichung)}</td>
      <td className="num">{s.vergabe ? pct(s.abgerechnet / s.vergabe) : ''}</td>
      <td className="num">{s.plan ? euro(s.plan) : ''}</td>
    </tr>
  );
  const overProject = p.budget !== undefined ? total.prognose - p.budget : undefined;

  return (
    <Modal title="Kostenverfolgung nach Gewerk und DIN 276" wide onClose={onClose} footer={<Close onClose={onClose}><button onClick={excel} disabled={!rows.length}>Als Excel speichern</button></Close>}>
      <div className="report money">
        {!rows.length ? (
          <div className="report-hint">Der Plan hat noch keine Gewerke. Legen Sie sie unter „Bau → Gewerke“ an, am besten mit Kostengruppe und Firma.</div>
        ) : (
          <>
            <div className="report-bar">
              <label className="check">
                <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} /> nach Kostengruppe (1. Ebene) gliedern
              </label>
            </div>
            <div className="report-sum">
              <span>Budget: {euro(total.budget)}</span>
              <span>Vergeben: {euro(total.vergabe)}</span>
              <span>Abgerechnet: {euro(total.abgerechnet)}</span>
              <span className={total.abweichung > 0 ? 'bad' : total.abweichung < 0 ? 'good' : ''}>Prognose: {euro(total.prognose)}{total.abweichung ? ` (${diff(total.abweichung)} zum Budget der Gewerke)` : ''}</span>
              {overProject !== undefined && <span className={overProject > 0 ? 'bad' : 'good'}>Budget des Projekts: {euro(p.budget!)} – Prognose {overProject > 0 ? `${euro(overProject)} darüber` : `${euro(-overProject)} darunter`}</span>}
              {plan > 0 && <span>Kosten laut Terminplan: {euro(plan)}</span>}
            </div>
            <div className="report-scroll">
              <table className="report-table money-table">
                <thead>
                  <tr>
                    <th>Gewerk</th><th>Kostengruppe</th><th>Firma</th>
                    <th className="num">Budget</th><th className="num">Vergabe</th><th className="num">Abgerechnet</th>
                    <th className="num" title="Leer: die Vergabesumme, sonst das Budget">Prognose</th>
                    <th className="num">Prognose − Budget</th>
                    <th className="num" title="Abgerechnet im Verhältnis zur Vergabesumme">Abrechnungsstand</th>
                    <th className="num" title="Feste Kosten und Ressourcenkosten der Vorgänge dieses Gewerks">Laut Terminplan</th>
                  </tr>
                </thead>
                <tbody>
                  {grouped
                    ? groups.flatMap((g) => [
                        <tr className="summary money-group" key={`g-${g.gruppe}`}><td colSpan={10}>{g.name}</td></tr>,
                        ...g.rows.map(rowOf),
                        sumOf(`Summe ${g.gruppe ? `KG ${g.gruppe}` : 'ohne Kostengruppe'}`, g.sum, 'summary'),
                      ])
                    : rows.map(rowOf)}
                  {sumOf('Summe', total, 'total')}
                </tbody>
              </table>
            </div>
            <div className="report-hint">
              Beträge in Euro, direkt in der Tabelle zu ändern. Eine leere Prognose folgt der Vergabesumme, solange es keine gibt dem Budget. Kostengruppe und Firma pflegen Sie unter „Bau → Gewerke“.
              „Laut Terminplan“ sind die Kosten der Vorgänge des Gewerks und dienen nur dem Vergleich.
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

// ---------- Honorarplan ----------

export function HonorarDialog({ onClose }: { onClose: () => void }) {
  const { project: p, fileName } = useApp();
  const h = p.honorar ?? { summe: 0, anteile: HOAI_GEBAEUDE };
  const plan = useMemo(() => honorarPlan(p, h), [p, h.summe, h.anteile]);
  const save = (next: { summe: number; anteile: number[] }) => apply((q) => ({ ...q, honorar: next }));
  const setAnteil = (lph: number, n: number | undefined) => save({ summe: h.summe, anteile: Array.from({ length: 10 }, (_, i) => (i === lph ? (n ?? 0) : (h.anteile[i] ?? 0))) });
  const sumOk = Math.abs(plan.anteile - 100) < 0.005;
  const name = (x: { y: number; m: number }) => `${MONTHS_SHORT[x.m - 1]} ${x.y}`;
  const placed = plan.months.length ? plan.months[plan.months.length - 1].cumulative : 0;

  const W = Math.max(700, plan.months.length * 30 + 110);
  const H = 200;
  const m = { l: 80, r: 20, t: 14, b: 34 };
  const maxMonth = Math.max(1, ...plan.months.map((x) => x.amount));
  const bw = (W - m.l - m.r) / Math.max(1, plan.months.length);
  const yBar = (v: number) => H - m.b - (v / maxMonth) * (H - m.t - m.b);
  const yCum = (v: number) => H - m.b - (v / Math.max(1, placed)) * (H - m.t - m.b);

  const excel = () => {
    const rows: Cell[][] = [
      ['Leistungsphase', 'Anteil (%)', 'Honorar (€)', 'Von', 'Bis'],
      ...plan.rows.map((r): Cell[] => [LPH_NAMES[r.lph], r.anteil, r2(r.betrag), r.start === undefined ? null : { day: r.start }, r.finish === undefined ? null : { day: r.finish }]),
      ['Summe', r2(plan.anteile), r2((h.summe * plan.anteile) / 100)],
      [],
      ['Monat', 'Betrag (€)', 'Kumuliert (€)'],
      ...plan.months.map((x): Cell[] => [name(x), r2(x.amount), r2(x.cumulative)]),
    ];
    void saveXlsx(rows, `${fileName} Honorarplan`, [44, 12, 16, 12, 12]);
  };

  return (
    <Modal title="Honorarplan nach Leistungsphasen" wide onClose={onClose} footer={<Close onClose={onClose}><button onClick={excel} disabled={!h.summe}>Als Excel speichern</button></Close>}>
      <div className="report money">
        <div className="report-bar">
          <label className="field">
            <span>Honorarsumme (Euro, netto)</span>
            <Amount className="wide" label="Honorarsumme" value={h.summe || undefined} onCommit={(n) => save({ summe: n ?? 0, anteile: h.anteile })} placeholder="z. B. 480.000" />
          </label>
          <button onClick={() => save({ summe: h.summe, anteile: HOAI_GEBAEUDE })} title="Anteile der Leistungsphasen für Gebäude und Innenräume nach § 34 HOAI">Anteile nach § 34 HOAI (Gebäude)</button>
        </div>
        <div className="report-sum">
          <span className={sumOk ? '' : 'bad'}>Summe der Anteile: {plan.anteile.toLocaleString('de-DE', { maximumFractionDigits: 2 })} %{sumOk ? '' : ' – sollte 100 % sein'}</span>
          {h.summe > 0 && <span>Verteilt: {euro(placed)}</span>}
          {plan.ohneZeitraum > 0 && <span className="bad">{euro(plan.ohneZeitraum)} ohne Zeitraum: zu dieser Leistungsphase gibt es keinen Vorgang im Plan</span>}
        </div>
        <div className="report-scroll" style={{ maxHeight: '34vh' }}>
          <table className="report-table money-table">
            <thead>
              <tr><th>Leistungsphase</th><th className="num">Anteil (%)</th><th className="num">Honorar</th><th>Von</th><th>Bis</th></tr>
            </thead>
            <tbody>
              {plan.rows.map((r) => (
                <tr key={r.lph}>
                  <td>{LPH_NAMES[r.lph]}</td>
                  <td className="num"><Amount label={`Anteil LPH ${r.lph}`} value={r.anteil || undefined} placeholder="0" onCommit={(n) => setAnteil(r.lph, n)} /></td>
                  <td className="num">{r.betrag ? euro(r.betrag) : ''}</td>
                  <td>{r.start === undefined ? <span className="money-muted">kein Vorgang</span> : fmt(r.start)}</td>
                  <td>{r.finish === undefined ? '' : fmt(r.finish)}</td>
                </tr>
              ))}
              <tr className="total"><td>Summe</td><td className="num">{plan.anteile.toLocaleString('de-DE', { maximumFractionDigits: 2 })}</td><td className="num">{euro((h.summe * plan.anteile) / 100)}</td><td /><td /></tr>
            </tbody>
          </table>
        </div>
        {plan.months.length > 0 && (
          <>
            <div className="report-chart">
              <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
                {[0, 0.5, 1].map((f) => (
                  <g key={f}>
                    <line x1={m.l} x2={W - m.r} y1={yBar(maxMonth * f)} y2={yBar(maxMonth * f)} stroke="#e6e9ee" />
                    <text x={m.l - 6} y={yBar(maxMonth * f) + 4} textAnchor="end">{Math.round(maxMonth * f).toLocaleString('de-DE')} €</text>
                  </g>
                ))}
                {plan.months.map((x, i) => (
                  <g key={i}>
                    <rect x={m.l + i * bw + 3} width={Math.max(2, bw - 6)} y={yBar(x.amount)} height={H - m.b - yBar(x.amount)} fill="#7fa6e8">
                      <title>{`${name(x)}: ${euro(x.amount)}, kumuliert ${euro(x.cumulative)}`}</title>
                    </rect>
                    {(plan.months.length <= 24 || x.m === 1 || i === 0) && <text x={m.l + i * bw + bw / 2} y={H - m.b + 14} textAnchor="middle">{plan.months.length <= 24 ? MONTHS_SHORT[x.m - 1] : x.y}</text>}
                    {plan.months.length <= 24 && (x.m === 1 || i === 0) && <text x={m.l + i * bw + bw / 2} y={H - m.b + 27} textAnchor="middle" fill="#8a94a3">{x.y}</text>}
                  </g>
                ))}
                <polyline fill="none" stroke="#d9534f" strokeWidth={2} points={plan.months.map((x, i) => `${m.l + i * bw + bw / 2},${yCum(x.cumulative)}`).join(' ')} />
              </svg>
            </div>
            <div className="report-legend">
              <span><i style={{ background: '#7fa6e8' }} />Honorar je Monat</span>
              <span><i style={{ background: '#d9534f' }} />Summenkurve (0 bis {euro(placed)})</span>
            </div>
            <div className="report-scroll" style={{ maxHeight: '20vh' }}>
              <table className="report-table">
                <thead><tr><th>Monat</th><th className="num">Betrag</th><th className="num">Kumuliert</th></tr></thead>
                <tbody>
                  {plan.months.map((x, i) => (
                    <tr key={i}><td>{name(x)}</td><td className="num">{euro(x.amount)}</td><td className="num">{euro(x.cumulative)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <div className="report-hint">
          Das Honorar jeder Leistungsphase verteilt sich gleichmäßig über die Zeit, die ihre Vorgänge im Plan einnehmen. Die vorbelegten Prozentsätze sind die der HOAI für Gebäude und Innenräume (§ 34);
          für andere Leistungsbilder bitte anpassen. Der Honorarplan ersetzt keine Honorarermittlung und fließt nicht in den Mittelabfluss ein.
        </div>
      </div>
    </Modal>
  );
}

// ---------- Schlechtwetter ----------

export function WetterDialog({ onClose }: { onClose: () => void }) {
  const { project: p, selection, fileName } = useApp();
  const tage = p.wetterTage ?? WETTER_ANNAHME;
  const r = useMemo(() => wetterAusfall(p), [p]);
  const [proposal, setProposal] = useState<Task[] | null>(null);
  const nr = (id: number) => p.tasks.findIndex((t) => t.id === id) + 1;
  const chosen = p.tasks.filter((t) => selection.includes(t.id) && !t.summary);
  const mark = (ids: number[], on: boolean) => {
    const s = new Set(ids);
    apply((q) => ({ ...q, tasks: q.tasks.map((t) => (s.has(t.id) && !t.summary && !!t.wetter !== on ? { ...t, wetter: on || undefined } : t)) }));
  };
  const setTag = (i: number, n: number | undefined) => apply((q) => ({ ...q, wetterTage: Array.from({ length: 12 }, (_, k) => (k === i ? Math.min(31, n ?? 0) : ((q.wetterTage ?? WETTER_ANNAHME)[k] ?? 0))) }));
  const enter = () => {
    apply((q) => wetterEintragen(q));
    set({ message: `Schlechtwetter als Störung „Witterung“ eingetragen: ${r.tage} Arbeitstage an ${r.rows.filter((x) => x.tage >= 1).length} Vorgängen.` });
  };
  const excel = () => {
    const rows: Cell[][] = [
      ['Monat', ...MONTHS_SHORT],
      ['Erwartete Schlechtwettertage', ...tage.slice(0, 12)],
      [],
      ['Nr.', 'Vorgang', 'Gewerk', 'Anfang', 'Ende', 'Erwarteter Ausfall (Arbeitstage)', 'Ansatz als Störung (Arbeitstage)'],
      ...r.rows.map((x): Cell[] => [nr(x.task.id), x.task.name, x.task.gewerk ?? '', { day: x.task.start }, { day: x.task.finish }, Math.round(x.ausfall * 10) / 10, x.tage]),
      [null, 'Summe', null, null, null, Math.round(r.ausfall * 10) / 10, r.tage],
      [null, 'Wirkung auf das Projektende (Arbeitstage)', null, null, null, null, r.endDelta],
    ];
    void saveXlsx(rows, `${fileName} Schlechtwetter`, [8, 36, 18, 12, 12, 16, 16, 8, 8, 8, 8, 8, 8]);
  };

  return (
    <Modal title="Schlechtwetter" wide onClose={onClose} footer={<Close onClose={onClose}><button onClick={excel} disabled={!r.rows.length}>Als Excel speichern</button></Close>}>
      <div className="report money">
        <div>
          <b className="money-h">Erwartete Schlechtwettertage je Monat</b>
          <div className="wetter-months">
            {MONTHS.map((name, i) => (
              <label key={name} title={name}>
                <span>{MONTHS_SHORT[i]}</span>
                <Amount label={`Schlechtwettertage ${name}`} value={tage[i] ?? 0} onCommit={(n) => setTag(i, n)} />
              </label>
            ))}
          </div>
          <div className="money-muted">{p.wetterTage ? 'Ihre Werte, mit dem Plan gespeichert.' : 'Annahme, bitte an Ort und Gewerk anpassen – keine Wetterstatistik.'}</div>
        </div>
        <div className="report-bar">
          <button disabled={!chosen.some((t) => !t.wetter)} onClick={() => mark(chosen.map((t) => t.id), true)} title="Die im Plan markierten Vorgänge als witterungsabhängig kennzeichnen">
            Markierte kennzeichnen ({chosen.filter((t) => !t.wetter).length})
          </button>
          <button disabled={!chosen.some((t) => t.wetter)} onClick={() => mark(chosen.map((t) => t.id), false)}>Kennzeichen entfernen ({chosen.filter((t) => t.wetter).length})</button>
          <button onClick={() => setProposal(wetterVorschlag(p))} title="Vorgänge der Gewerke Erdbau, Rohbau, Dach, Fassade, Gerüst und Außenanlagen heraussuchen">Nach Gewerk vorschlagen …</button>
        </div>
        {proposal && (
          <div className="wetter-proposal">
            {proposal.length ? (
              <>
                <b>{proposal.length} Vorgänge aus Gewerken, die im Freien arbeiten:</b>
                <div className="wetter-list">{proposal.map((t) => `${nr(t.id)} ${t.name} (${t.gewerk})`).join(' · ')}</div>
                <div className="report-bar">
                  <button className="primary" onClick={() => (mark(proposal.map((t) => t.id), true), setProposal(null))}>Alle kennzeichnen</button>
                  <button onClick={() => setProposal(null)}>Verwerfen</button>
                </div>
              </>
            ) : (
              <>
                Kein weiterer Vorgang aus den Gewerken Erdbau, Rohbau, Dach, Fassade, Gerüst oder Außenanlagen gefunden. <button onClick={() => setProposal(null)}>Schließen</button>
              </>
            )}
          </div>
        )}
        {!r.rows.length ? (
          <div className="report-hint">
            Noch ist kein Vorgang als witterungsabhängig gekennzeichnet. Markieren Sie Vorgänge im Plan und öffnen Sie diesen Dialog erneut, lassen Sie sich Vorgänge nach Gewerk vorschlagen
            oder blenden Sie die Spalte „Witterungsabhängig“ ein und tragen dort „Ja“ ein.
          </div>
        ) : (
          <>
            <div className="report-sum">
              <span>{r.rows.length} witterungsabhängige Vorgänge</span>
              <span>Erwarteter Ausfall: {de1(r.ausfall)} Arbeitstage</span>
              <span className={r.endDelta > 0 ? 'bad' : ''}>Als Störung angesetzt ({r.tage} Tage): Projektende {r.endDelta > 0 ? `${r.endDelta} Arbeitstage später` : 'unverändert'}</span>
              {r.eingetragen && <span className="good">Ein Ansatz ist bereits im Plan eingetragen</span>}
            </div>
            <div className="report-scroll" style={{ maxHeight: '34vh' }}>
              <table className="report-table">
                <thead>
                  <tr><th className="num">Nr.</th><th>Vorgang</th><th>Gewerk</th><th>Anfang</th><th>Ende</th><th className="num">Erwarteter Ausfall</th><th className="num">Ansatz</th><th /></tr>
                </thead>
                <tbody>
                  {r.rows.map((x) => (
                    <tr key={x.task.id}>
                      <td className="num">{nr(x.task.id)}</td>
                      <td className="wrap">{x.task.name}</td>
                      <td>{x.task.gewerk}</td>
                      <td>{fmt(x.task.start)}</td>
                      <td>{fmt(x.task.finish)}</td>
                      <td className="num">{de1(x.ausfall)} t</td>
                      <td className="num">{x.tage >= 1 ? `${x.tage} t` : '–'}</td>
                      <td><button className="money-link" onClick={() => mark([x.task.id], false)} title="Kennzeichen „witterungsabhängig“ entfernen">entfernen</button></td>
                    </tr>
                  ))}
                  <tr className="total"><td /><td>Summe</td><td /><td /><td /><td className="num">{de1(r.ausfall)} t</td><td className="num">{r.tage} t</td><td /></tr>
                </tbody>
              </table>
            </div>
            <div className="report-bar">
              <button className="primary" disabled={r.tage < 1} onClick={enter} title="Je Vorgang eine Störung „Schlechtwetter (Ansatz)“ mit Verursacher „Witterung“; ein früherer Ansatz wird ersetzt">
                {r.eingetragen ? 'Ansatz im Plan ersetzen' : 'Ausfall als Störung eintragen'}
              </button>
              {r.eingetragen && <button onClick={() => apply((q) => wetterEintragen(q, Array(12).fill(0)))}>Ansatz aus dem Plan nehmen</button>}
            </div>
            <div className="report-hint">
              Gerechnet wird je Monat: Anteil der Arbeitstage des Monats, an denen der Vorgang läuft, mal erwartete Schlechtwettertage. Bereits eingetragene Ansätze bleiben dabei außen vor.
              Als Störung eingetragen wird der gerundete Ausfall, sofern er mindestens einen Arbeitstag ergibt; die Störung verlängert den Vorgang und erscheint unter „Störungen“ mit dem Verursacher „Witterung“.
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
