import { useMemo, useState } from 'react';
import { getCal } from '../core/calendar';
import { CHANGE_DE, cashflow, diffTasks, rescheduleRemaining, stoerungsReport, summarize, trendData, updateProgress, wegZeit } from '../core/compare';
import type { Change } from '../core/compare';
import { MONTHS_SHORT, day, fmt, fmtDuration, fmtLong, today, ymd } from '../core/dates';
import { projectFinish } from '../core/scheduler';
import type { Task } from '../core/types';
import { writeXlsx } from '../core/xlsx';
import type { Cell } from '../core/xlsx';
import { saveBytes } from '../files';
import { apply, set, useApp } from '../store';
import { DateInput, Field, Modal } from './Dialogs';
import './report.css';

const euro = (n: number) => `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const signed = (n: number) => (n > 0 ? `+${n} t` : n < 0 ? `−${-n} t` : '');
const tone = (n: number) => (n > 0 ? 'later' : n < 0 ? 'earlier' : '');
const SERIES = ['#3b6fd4', '#d9534f', '#2e9d63', '#e39a1c', '#8a56c8', '#1ba3b5', '#c2497f', '#6b7a8c', '#9a7b2f', '#4a4fbf'];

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

// ---------- Änderungsbericht ----------

/** What changed between two saved states, the current plan, or a second file. */
export function ChangeReportDialog({ onClose, other }: { onClose: () => void; other?: { name: string; tasks: Task[] } }) {
  const { project: p, fileName } = useApp();
  const sources = useMemo(() => {
    const list: { key: string; label: string; tasks: Task[]; file?: boolean }[] = p.terminstaende.map((s) => ({ key: `s${s.id}`, label: `${s.name} (${fmtLong(Math.floor(Date.parse(s.created) / 86400000))})`, tasks: s.tasks }));
    list.push({ key: 'now', label: 'Aktueller Plan', tasks: p.tasks });
    if (other) list.push({ key: 'other', label: `Datei: ${other.name}`, tasks: other.tasks, file: true });
    return list;
  }, [p, other]);
  const [from, setFrom] = useState(other ? 'other' : (sources[sources.length - 2]?.key ?? 'now'));
  const [to, setTo] = useState('now');
  const [all, setAll] = useState(false);
  const a = sources.find((s) => s.key === from) ?? sources[0];
  const b = sources.find((s) => s.key === to) ?? sources[0];
  const cal = getCal(p.calendar);
  const changes = useMemo(() => diffTasks(a.tasks, b.tasks, cal, !!a.file || !!b.file), [a, b, cal]);
  const sum = useMemo(() => summarize(changes, a.tasks, b.tasks, cal), [changes, a, b, cal]);
  const rows = all ? changes : changes.filter((c) => c.kinds.some((k) => k !== 'fortschritt'));
  const kinds = (c: Change) => c.kinds.map((k) => CHANGE_DE[k]).join(', ');
  const excel = () => {
    const head: Cell[] = ['PSP-Code', 'Vorgangsname', 'Änderung', 'Anfang alt', 'Anfang neu', 'Abw. Anfang (Tage)', 'Ende alt', 'Ende neu', 'Abw. Ende (Tage)', 'Dauer alt', 'Dauer neu', '% alt', '% neu'];
    const d = (n?: number): Cell => (n === undefined ? null : { day: n });
    const body: Cell[][] = rows.map((c) => [
      c.wbs ?? '', c.before && c.after && c.before.name !== c.after.name ? `${c.after.name} (vorher: ${c.before.name})` : c.name, kinds(c),
      d(c.before?.start), d(c.after?.start), c.before && c.after ? c.startDelta : null,
      d(c.before?.finish), d(c.after?.finish), c.before && c.after ? c.finishDelta : null,
      c.before?.duration ?? null, c.after?.duration ?? null, c.before?.percent ?? null, c.after?.percent ?? null,
    ]);
    void saveXlsx([[`Änderungsbericht ${fileName}: ${a.label} → ${b.label}`], head, ...body], `${fileName} Änderungsbericht`, [10, 40, 22, 12, 12, 10, 12, 12, 10, 9, 9, 7, 7]);
  };
  return (
    <Modal title="Änderungsbericht" wide onClose={onClose} footer={<Close onClose={onClose}><button onClick={excel} disabled={!rows.length}>Als Excel speichern</button></Close>}>
      <div className="report">
        <div className="report-bar">
          <Field label="Von (alt)">
            <select value={a.key} onChange={(e) => setFrom(e.target.value)}>
              {sources.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </Field>
          <Field label="Bis (neu)">
            <select value={b.key} onChange={(e) => setTo(e.target.value)}>
              {sources.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </Field>
          <label className="check">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> auch reine Fortschrittsänderungen
          </label>
        </div>
        {sources.length < 2 ? (
          <div className="report-hint">Es gibt noch keinen Terminstand zum Vergleichen. Speichern Sie zuerst einen Stand unter „Terminstände“.</div>
        ) : a.key === b.key ? (
          <div className="report-hint">Bitte zwei verschiedene Stände wählen.</div>
        ) : (
          <>
            <div className="report-sum">
              <span>{sum.counts.neu} neu</span>
              <span>{sum.counts.entfallen} entfallen</span>
              <span>{sum.counts.verschoben} verschoben</span>
              <span>{sum.counts.dauer} mit geänderter Dauer</span>
              <span>{sum.counts.umbenannt} umbenannt</span>
              <span className={sum.endDelta > 0 ? 'bad' : sum.endDelta < 0 ? 'good' : ''}>
                Projektende: {sum.endDelta === 0 ? 'unverändert' : `${Math.abs(sum.endDelta)} Arbeitstage ${sum.endDelta > 0 ? 'später' : 'früher'}`}
              </span>
              {sum.largest && <span>Größte Verschiebung: {sum.largest.name} ({signed(sum.largest.finishDelta)})</span>}
            </div>
            {rows.length === 0 ? (
              <div className="report-hint">Keine Änderungen zwischen den beiden Ständen.</div>
            ) : (
              <div className="report-scroll">
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>PSP</th><th>Vorgangsname</th><th>Änderung</th><th>Anfang alt</th><th>Anfang neu</th><th className="num">Abw.</th>
                      <th>Ende alt</th><th>Ende neu</th><th className="num">Abw.</th><th className="num">Dauer alt</th><th className="num">Dauer neu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c, i) => (
                      <tr key={`${c.id}-${i}`} className={c.summary ? 'summary' : ''}>
                        <td>{c.wbs}</td>
                        <td className="wrap">{c.name}{c.before && c.after && c.before.name !== c.after.name ? ` (vorher: ${c.before.name})` : ''}</td>
                        <td>{kinds(c)}</td>
                        <td>{fmt(c.before?.start)}</td>
                        <td>{fmt(c.after?.start)}</td>
                        <td className={`num ${tone(c.startDelta)}`}>{signed(c.startDelta)}</td>
                        <td>{fmt(c.before?.finish)}</td>
                        <td>{fmt(c.after?.finish)}</td>
                        <td className={`num ${tone(c.finishDelta)}`}>{signed(c.finishDelta)}</td>
                        <td className="num">{c.before ? fmtDuration(c.before.duration) : ''}</td>
                        <td className="num">{c.after ? fmtDuration(c.after.duration) : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

// ---------- Meilenstein-Trendanalyse ----------

/** Month lines between two days, for the time axes of the charts. */
function monthTicks(from: number, to: number): { day: number; label: string }[] {
  const out: { day: number; label: string }[] = [];
  let { y, m } = ymd(from);
  const step = to - from > 900 ? 3 : 1;
  for (;;) {
    const d = day(y, m, 1);
    if (d > to) break;
    if (d >= from && (m - 1) % step === 0) out.push({ day: d, label: `${MONTHS_SHORT[m - 1]} ${String(y % 100).padStart(2, '0')}` });
    m++;
    if (m > 12) [y, m] = [y + 1, 1];
  }
  return out;
}

export function TrendDialog({ onClose }: { onClose: () => void }) {
  const { project: p } = useApp();
  const data = useMemo(() => trendData(p), [p]);
  const all = data.series.flatMap((s) => s.points.filter((x): x is number => x !== undefined));
  const ok = data.reports.length >= 2 && data.series.length > 0;
  const W = 900;
  const H = 480;
  const m = { l: 70, r: 210, t: 20, b: 60 };
  const lo = Math.min(...all, ...data.reports.map((r) => r.day)) - 7;
  const hi = Math.max(...all, ...data.reports.map((r) => r.day)) + 7;
  const x = (i: number) => m.l + (data.reports.length > 1 ? (i * (W - m.l - m.r)) / (data.reports.length - 1) : 0);
  const y = (d: number) => H - m.b - ((d - lo) / Math.max(1, hi - lo)) * (H - m.t - m.b);
  // labels at the right edge must not sit on top of each other
  const labels = data.series
    .map((s, i) => ({ s, i, last: [...s.points].reverse().find((v) => v !== undefined) }))
    .filter((l) => l.last !== undefined)
    .sort((a, b) => y(a.last!) - y(b.last!));
  let prevY = -Infinity;
  const placed = labels.map((l) => {
    const ly = Math.max(y(l.last!), prevY + 13);
    prevY = ly;
    return { ...l, ly };
  });
  return (
    <Modal title="Meilenstein-Trendanalyse" wide onClose={onClose} footer={<Close onClose={onClose} />}>
      <div className="report">
        {!ok ? (
          <div className="report-hint">
            {data.series.length === 0
              ? 'Der Plan enthält keine Meilensteine (Vorgänge mit Dauer 0).'
              : 'Die Trendanalyse braucht mindestens einen gespeicherten Terminstand. Speichern Sie zu jedem Bericht einen Stand; die Linien zeigen dann, wie sich die Meilensteine von Bericht zu Bericht verschieben.'}
          </div>
        ) : (
          <>
            <div className="report-hint">Waagerechte Linie: Termin gehalten. Steigende Linie: Termin verschiebt sich nach hinten. Fallende Linie: Termin wird früher.</div>
            <div className="report-chart">
              <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
                {monthTicks(lo, hi).map((t) => (
                  <g key={t.day}>
                    <line x1={m.l} x2={W - m.r} y1={y(t.day)} y2={y(t.day)} stroke="#e6e9ee" />
                    <text x={m.l - 8} y={y(t.day) + 4} textAnchor="end">{t.label}</text>
                  </g>
                ))}
                {data.reports.map((r, i) => (
                  <g key={i}>
                    <line x1={x(i)} x2={x(i)} y1={m.t} y2={H - m.b} stroke="#e6e9ee" />
                    {/* the report date itself: a milestone below this mark lies in the past */}
                    {r.day >= lo && r.day <= hi && <line x1={x(i) - 6} x2={x(i) + 6} y1={y(r.day)} y2={y(r.day)} stroke="#8a94a3" strokeWidth={2} />}
                    <text x={x(i)} y={H - m.b + 16} textAnchor="middle">{r.label.length > 18 ? `${r.label.slice(0, 17)}…` : r.label}</text>
                    <text x={x(i)} y={H - m.b + 30} textAnchor="middle" fill="#8a94a3">{fmtLong(r.day)}</text>
                  </g>
                ))}
                <polyline fill="none" stroke="#8a94a3" strokeDasharray="4 3" points={data.reports.map((r, i) => `${x(i)},${y(r.day)}`).join(' ')} />
                {data.series.map((s, i) => {
                  const pts = s.points.map((v, k) => (v === undefined ? undefined : { px: x(k), py: y(v), v })).filter((q): q is { px: number; py: number; v: number } => !!q);
                  const color = SERIES[i % SERIES.length];
                  return (
                    <g key={s.id}>
                      <polyline fill="none" stroke={color} strokeWidth={2} points={pts.map((q) => `${q.px},${q.py}`).join(' ')} />
                      {pts.map((q, k) => (
                        <circle key={k} cx={q.px} cy={q.py} r={3.5} fill={color}>
                          <title>{`${s.name}: ${fmt(q.v)}`}</title>
                        </circle>
                      ))}
                    </g>
                  );
                })}
                {placed.map((l) => (
                  <g key={l.s.id}>
                    <line x1={W - m.r + 4} x2={W - m.r + 12} y1={y(l.last!)} y2={l.ly} stroke={SERIES[l.i % SERIES.length]} />
                    <text x={W - m.r + 15} y={l.ly + 4} style={{ fill: SERIES[l.i % SERIES.length] }}>
                      {l.s.name.length > 22 ? `${l.s.name.slice(0, 21)}…` : l.s.name} · {fmtLong(l.last!)}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

// ---------- Mittelabfluss ----------

export function CashflowDialog({ onClose }: { onClose: () => void }) {
  const { project: p, fileName } = useApp();
  const c = useMemo(() => cashflow(p), [p]);
  const W = Math.max(700, c.months.length * 34 + 110);
  const H = 240;
  const m = { l: 80, r: 20, t: 14, b: 34 };
  const maxMonth = Math.max(1, ...c.months.map((x) => x.amount));
  const bw = (W - m.l - m.r) / Math.max(1, c.months.length);
  const yBar = (v: number) => H - m.b - (v / maxMonth) * (H - m.t - m.b);
  const yCum = (v: number) => H - m.b - (v / Math.max(1, c.total)) * (H - m.t - m.b);
  const name = (x: { y: number; m: number }) => `${MONTHS_SHORT[x.m - 1]} ${x.y}`;
  const excel = () => {
    const rows: Cell[][] = [['Monat', 'Betrag (€)', 'Kumuliert (€)'], ...c.months.map((x): Cell[] => [name(x), Math.round(x.amount * 100) / 100, Math.round(x.cumulative * 100) / 100]), [], ['Gewerk', 'Betrag (€)'], ...c.byGewerk.map((g): Cell[] => [g.gewerk || 'Ohne Gewerk', g.amount])];
    void saveXlsx(rows, `${fileName} Mittelabfluss`, [16, 16, 16]);
  };
  return (
    <Modal title="Zahlungsplan und Mittelabfluss" wide onClose={onClose} footer={<Close onClose={onClose}><button onClick={excel} disabled={!c.months.length}>Als Excel speichern</button></Close>}>
      <div className="report">
        {!c.months.length ? (
          <div className="report-hint">Noch hat kein Vorgang einen Betrag. Blenden Sie die Spalte „Kosten“ ein und tragen Sie je Vorgang die Summe ein; sie wird gleichmäßig über die Arbeitstage des Vorgangs verteilt. Ein Meilenstein mit Betrag ist eine Zahlung an diesem Tag.</div>
        ) : (
          <>
            <div className="report-sum">
              <span>Summe: {euro(c.total)}</span>
              <span>{name(c.months[0])} bis {name(c.months[c.months.length - 1])}</span>
              <span>Höchster Monat: {euro(maxMonth)}</span>
            </div>
            <div className="report-chart">
              <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
                {[0, 0.5, 1].map((f) => (
                  <g key={f}>
                    <line x1={m.l} x2={W - m.r} y1={yBar(maxMonth * f)} y2={yBar(maxMonth * f)} stroke="#e6e9ee" />
                    <text x={m.l - 6} y={yBar(maxMonth * f) + 4} textAnchor="end">{Math.round(maxMonth * f).toLocaleString('de-DE')} €</text>
                  </g>
                ))}
                {c.months.map((x, i) => (
                  <g key={i}>
                    <rect x={m.l + i * bw + 3} width={Math.max(2, bw - 6)} y={yBar(x.amount)} height={H - m.b - yBar(x.amount)} fill="#7fa6e8">
                      <title>{`${name(x)}: ${euro(x.amount)}`}</title>
                    </rect>
                    {(c.months.length <= 24 || x.m === 1 || i === 0) && (
                      <text x={m.l + i * bw + bw / 2} y={H - m.b + 14} textAnchor="middle">{c.months.length <= 24 ? `${MONTHS_SHORT[x.m - 1]}` : x.y}</text>
                    )}
                    {c.months.length <= 24 && (x.m === 1 || i === 0) && <text x={m.l + i * bw + bw / 2} y={H - m.b + 27} textAnchor="middle" fill="#8a94a3">{x.y}</text>}
                  </g>
                ))}
                <polyline fill="none" stroke="#d9534f" strokeWidth={2} points={c.months.map((x, i) => `${m.l + i * bw + bw / 2},${yCum(x.cumulative)}`).join(' ')} />
              </svg>
            </div>
            <div className="report-legend">
              <span><i style={{ background: '#7fa6e8' }} />Betrag je Monat</span>
              <span><i style={{ background: '#d9534f' }} />Summenkurve (0 bis {euro(c.total)})</span>
            </div>
            <div className="report-scroll" style={{ maxHeight: '28vh' }}>
              <table className="report-table">
                <thead>
                  <tr><th>Monat</th><th className="num">Betrag</th><th className="num">Kumuliert</th><th className="num">Anteil</th></tr>
                </thead>
                <tbody>
                  {c.months.map((x, i) => (
                    <tr key={i}>
                      <td>{name(x)}</td>
                      <td className="num">{euro(x.amount)}</td>
                      <td className="num">{euro(x.cumulative)}</td>
                      <td className="num">{Math.round((x.cumulative / c.total) * 100)} %</td>
                    </tr>
                  ))}
                  <tr className="total"><td>Summe</td><td className="num">{euro(c.total)}</td><td /><td /></tr>
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

// ---------- Weg-Zeit-Diagramm ----------

export function WegZeitDialog({ onClose }: { onClose: () => void }) {
  const { project: p } = useApp();
  const w = useMemo(() => wegZeit(p), [p]);
  const segs = w.lines.flatMap((l) => l.segments);
  const lo = Math.min(...segs.map((s) => s.start)) - 3;
  const hi = Math.max(...segs.map((s) => s.finish)) + 4;
  const band = 56;
  const m = { l: 150, r: 20, t: 26, b: 10 };
  const W = Math.max(860, Math.min(2400, (hi - lo) * 4 + m.l + m.r));
  const H = m.t + w.bereiche.length * band + m.b;
  const x = (d: number) => m.l + ((d - lo) / Math.max(1, hi - lo)) * (W - m.l - m.r);
  // the first area is at the bottom, as on site: work goes upwards
  const yBottom = (b: number) => m.t + (w.bereiche.length - b) * band;
  return (
    <Modal title="Weg-Zeit-Diagramm" wide onClose={onClose} footer={<Close onClose={onClose} />}>
      <div className="report">
        {!segs.length ? (
          <div className="report-hint">Das Weg-Zeit-Diagramm zeigt Vorgänge, die ein Gewerk und einen Bereich haben. Tragen Sie beides in den Spalten „Gewerk“ und „Bereich“ ein oder erzeugen Sie die Vorgänge mit der Taktplanung.</div>
        ) : (
          <>
            <div className="report-chart">
              <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
                {w.bereiche.map((b, i) => (
                  <g key={b}>
                    <rect x={m.l} y={yBottom(i) - band} width={W - m.l - m.r} height={band} fill={i % 2 ? '#f7f9fb' : '#fff'} stroke="#e6e9ee" />
                    <text x={m.l - 8} y={yBottom(i) - band / 2 + 4} textAnchor="end">{b.length > 24 ? `…${b.slice(-23)}` : b}</text>
                  </g>
                ))}
                {monthTicks(lo, hi).map((t) => (
                  <g key={t.day}>
                    <line x1={x(t.day)} x2={x(t.day)} y1={m.t} y2={H - m.b} stroke="#dfe3e9" />
                    <text x={x(t.day) + 3} y={m.t - 8}>{t.label}</text>
                  </g>
                ))}
                {today() >= lo && today() <= hi && <line x1={x(today())} x2={x(today())} y1={m.t} y2={H - m.b} stroke="#d9534f" strokeDasharray="4 3" />}
                {w.lines.map((l) => (
                  <g key={l.gewerk} stroke={l.color} strokeWidth={2.5} fill="none">
                    {l.segments.map((s, k) => {
                      const next = l.segments[k + 1];
                      return (
                        <g key={s.id}>
                          <line x1={x(s.start)} y1={yBottom(s.bereich) - 3} x2={x(s.finish + 1)} y2={yBottom(s.bereich) - band + 3}>
                            <title>{`${l.gewerk} · ${w.bereiche[s.bereich]}: ${s.name}, ${fmt(s.start)} – ${fmt(s.finish)}`}</title>
                          </line>
                          {/* the move to the next area, thin and dashed */}
                          {next && <line x1={x(s.finish + 1)} y1={yBottom(s.bereich) - band + 3} x2={x(next.start)} y2={yBottom(next.bereich) - 3} strokeWidth={1} strokeDasharray="3 3" />}
                        </g>
                      );
                    })}
                  </g>
                ))}
              </svg>
            </div>
            <div className="report-legend">
              {w.lines.map((l) => (
                <span key={l.gewerk}><i style={{ background: l.color }} />{l.gewerk}</span>
              ))}
            </div>
            <div className="report-hint">Je steiler eine Linie, desto schneller geht das Gewerk durch den Bereich. Kreuzen sich zwei Linien in einem Bereich, arbeiten beide Gewerke dort zur selben Zeit.</div>
          </>
        )}
      </div>
    </Modal>
  );
}

// ---------- Störungen ----------

export function StoerungenDialog({ onClose }: { onClose: () => void }) {
  const { project: p, fileName } = useApp();
  const r = useMemo(() => stoerungsReport(p), [p]);
  const days = r.rows.reduce((s, x) => s + x.stoerung.days, 0);
  const nr = (id: number) => p.tasks.findIndex((t) => t.id === id) + 1;
  const excel = () => {
    const rows: Cell[][] = [
      ['Nr.', 'Vorgang', 'Datum', 'Störung', 'Verursacher', 'Schreiben', 'Tage', 'Auswirkung auf das Projektende (Tage)'],
      ...r.rows.map((x): Cell[] => [nr(x.taskId), x.taskName, { day: x.stoerung.date }, x.stoerung.text, x.stoerung.cause ?? '', x.stoerung.ref ?? '', x.stoerung.days, x.endDelta]),
      [null, 'Alle Störungen zusammen', null, null, null, null, days, r.totalDelta],
      [],
      [null, 'Je Verursacher', null, null, 'Verursacher', 'Störungen', 'Tage', 'Anteil am Projektende (Tage)'],
      ...r.byCause.map((c): Cell[] => [null, null, null, null, c.cause || 'ohne Angabe', c.count, c.days, c.endDelta]),
    ];
    void saveXlsx(rows, `${fileName} Störungen`, [6, 36, 12, 44, 18, 24, 8, 16]);
  };
  return (
    <Modal title="Störungen und Behinderungen" wide onClose={onClose} footer={<Close onClose={onClose}><button onClick={excel} disabled={!r.rows.length}>Als Excel speichern</button></Close>}>
      <div className="report">
        {!r.rows.length ? (
          <div className="report-hint">Im Plan ist keine Störung festgehalten. Störungen tragen Sie im Dialog „Informationen zum Vorgang“ ein; ihre Tage verlängern den Vorgang.</div>
        ) : (
          <>
            <div className="report-sum">
              <span>{r.rows.length} {r.rows.length === 1 ? 'Störung' : 'Störungen'}, {days} Arbeitstage</span>
              <span className={r.totalDelta > 0 ? 'bad' : ''}>Projektende ohne Störungen: {r.totalDelta === 0 ? 'unverändert' : `${r.totalDelta} Arbeitstage früher`} (jetzt {fmt(projectFinish(p))})</span>
            </div>
            <table className="report-table cause-table">
              <thead>
                <tr><th>Verursacher</th><th className="num">Störungen</th><th className="num">Tage</th><th className="num" title="So viele Arbeitstage endete das Projekt früher, wenn es nur die Störungen dieses Verursachers nicht gäbe">Anteil am Projektende (Tage)</th></tr>
              </thead>
              <tbody>
                {r.byCause.map((c) => (
                  <tr key={c.cause}>
                    <td>{c.cause || 'ohne Angabe'}</td>
                    <td className="num">{c.count}</td>
                    <td className="num">{c.days}</td>
                    <td className={`num ${c.endDelta > 0 ? 'later' : ''}`}>{c.endDelta || 'keiner'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="report-note">Die Anteile je Verursacher müssen sich nicht zur Gesamtwirkung addieren: Störungen auf verschiedenen Wegen überlagern sich. Für einen Bauzeitnachweis ersetzt das nicht die baubetriebliche Einzelbetrachtung.</div>
            <div className="report-scroll">
              <table className="report-table">
                <thead>
                  <tr><th className="num">Nr.</th><th>Vorgang</th><th>Datum</th><th>Störung</th><th>Verursacher</th><th>Schreiben</th><th className="num">Tage</th><th className="num">Auswirkung Projektende</th></tr>
                </thead>
                <tbody>
                  {r.rows.map((x, i) => (
                    <tr key={i}>
                      <td className="num">{nr(x.taskId)}</td>
                      <td className="wrap">{x.taskName}</td>
                      <td>{fmt(x.stoerung.date)}</td>
                      <td className="wrap">{x.stoerung.text}</td>
                      <td>{x.stoerung.cause}</td>
                      <td>{x.stoerung.ref}</td>
                      <td className="num">{x.stoerung.days}</td>
                      <td className={`num ${tone(x.endDelta)}`}>{x.endDelta ? signed(x.endDelta) : 'keine'}</td>
                    </tr>
                  ))}
                  <tr className="total"><td /><td>Alle Störungen zusammen</td><td /><td /><td /><td /><td className="num">{days}</td><td className={`num ${tone(r.totalDelta)}`}>{r.totalDelta ? signed(r.totalDelta) : 'keine'}</td></tr>
                </tbody>
              </table>
            </div>
            <div className="report-hint">Auswirkung = um so viele Arbeitstage endete das Projekt früher, wenn es diese eine Störung nicht gäbe. Störungen auf Vorgängen mit Puffer haben keine Auswirkung; die Einzelwerte lassen sich deshalb nicht addieren.</div>
          </>
        )}
      </div>
    </Modal>
  );
}

// ---------- Projekt aktualisieren ----------

export function UpdateProjectDialog({ onClose }: { onClose: () => void }) {
  const { project: p, selection } = useApp();
  const [status, setStatus] = useState<number | undefined>(p.statusDate ?? today());
  const [mode, setMode] = useState<'progress' | 'move'>('progress');
  const [scope, setScope] = useState<'all' | 'selection'>('all');
  const ok = () => {
    if (status === undefined) return;
    const ids = scope === 'selection' ? selection : undefined;
    apply((proj) => {
      const next = mode === 'progress' ? updateProgress(proj, status, ids) : rescheduleRemaining(proj, status, ids);
      return next === proj && proj.statusDate === status ? proj : { ...next, statusDate: status };
    });
    onClose();
  };
  return (
    <Modal
      title="Projekt aktualisieren"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose}>Abbrechen</button>
          <button className="primary" onClick={ok} disabled={status === undefined || (scope === 'selection' && !selection.length)}>
            OK
          </button>
        </>
      }
    >
      <div className="report-options">
        <Field label="Statusdatum">
          <DateInput value={status} onChange={setStatus} />
        </Field>
        <label className="check">
          <input type="radio" name="upd-mode" checked={mode === 'progress'} onChange={() => setMode('progress')} />
          Arbeit als abgeschlossen aktualisieren bis zum Statusdatum (wie geplant)
        </label>
        <label className="check">
          <input type="radio" name="upd-mode" checked={mode === 'move'} onChange={() => setMode('move')} />
          Nicht erledigte Arbeit verschieben auf nach dem Statusdatum
        </label>
        <Field label="Für">
          <select value={scope} onChange={(e) => setScope(e.target.value as 'all' | 'selection')}>
            <option value="all">Gesamtes Projekt</option>
            <option value="selection">Markierte Vorgänge ({selection.length})</option>
          </select>
        </Field>
        <div className="report-hint">
          {mode === 'progress'
            ? 'Vorgänge, die laut Plan bis zum Statusdatum enden, werden auf 100 % gesetzt. Laufende Vorgänge erhalten den Anteil, der bis dahin geplant war.'
            : 'Nicht begonnene Vorgänge mit einem Anfang vor dem Statusdatum beginnen am nächsten Arbeitstag danach. Begonnene Vorgänge werden unterbrochen; der Rest läuft nach dem Statusdatum weiter.'}
        </div>
      </div>
    </Modal>
  );
}
