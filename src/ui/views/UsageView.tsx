import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { MONTHS_SHORT, day, fmt, isoWeek, today, ymd } from '../../core/dates';
import { RES_TYPE_DE, earnedValue, hoursText, usageOf, type Usage } from '../../core/resources';
import { projectFinish } from '../../core/scheduler';
import { writeXlsx, type Cell } from '../../core/xlsx';
import { saveBytes } from '../../files';
import { apply, set, useApp } from '../../store';
import { Modal } from '../Dialogs';
import { firstDay } from '../timescale';
import './reports.css';
import './usage.css';

type Grid = 'day' | 'week' | 'month';
const GRID_DE: Record<Grid, string> = { day: 'Tage', week: 'Wochen', month: 'Monate' };
const COL_W: Record<Grid, number> = { day: 34, week: 48, month: 64 };
const LEFT_W = 260;
const SUM_W = 92;
const CHART_H = 170;

const euro = (n: number) => `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const h1 = (n: number) => (n ? (Math.round(n * 10) / 10).toLocaleString('de-DE') : '');
const monday = (d: number) => d - ((ymd(d).wd + 6) % 7);

interface Bucket {
  from: number;
  to: number;
  label: string;
  /** shown above the label where a new month or year begins */
  top: string;
}

/** The columns of the time grid between two days. */
function buckets(grid: Grid, from: number, to: number): { list: Bucket[]; index: (d: number) => number } {
  const list: Bucket[] = [];
  if (grid === 'day') {
    for (let d = from; d <= to; d++) {
      const x = ymd(d);
      list.push({ from: d, to: d, label: String(x.d), top: x.d === 1 || d === from ? `${MONTHS_SHORT[x.m - 1]} ${String(x.y).slice(2)}` : '' });
    }
    return { list, index: (d) => d - from };
  }
  if (grid === 'week') {
    const start = monday(from);
    let last = -1;
    for (let d = start; d <= to; d += 7) {
      const x = ymd(d + 3);
      list.push({ from: d, to: d + 6, label: `KW ${isoWeek(d)}`, top: x.m !== last ? `${MONTHS_SHORT[x.m - 1]} ${String(x.y).slice(2)}` : '' });
      last = x.m;
    }
    return { list, index: (d) => Math.floor((d - start) / 7) };
  }
  const a = ymd(from);
  const b = ymd(to);
  const base = a.y * 12 + a.m - 1;
  for (let k = base; k <= b.y * 12 + b.m - 1; k++) {
    const y = Math.floor(k / 12);
    const m = (k % 12) + 1;
    list.push({ from: day(y, m, 1), to: day(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1) - 1, label: MONTHS_SHORT[m - 1], top: m === 1 || k === base ? String(y) : '' });
  }
  return {
    list,
    index: (d) => {
      const x = ymd(d);
      return x.y * 12 + x.m - 1 - base;
    },
  };
}

interface Line {
  usage: Usage;
  hours: number[];
  /** highest share of the working time in the column, 1 = 100 % */
  peak: number[];
  over: boolean[];
  rows: { id: number; name: string; units: number; hours: number[] }[];
}

/** "Ressource: Einsatz": hours per resource and column, with the load of one resource as a chart below. */
export function UsageView() {
  const app = useApp();
  const p = app.project;
  const [grid, setGrid] = useState<Grid>('week');
  const [onlyOver, setOnlyOver] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<string>();
  const tableRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<HTMLDivElement>(null);

  const { list } = usageOf(p);
  const from = firstDay(p);
  const to = Math.max(from, projectFinish(p));
  const cols = useMemo(() => buckets(grid, from, to), [grid, from, to]);
  const n = cols.list.length;
  const now = today();
  const nowCol = now >= from && now <= cols.list[n - 1]?.to ? cols.index(now) : -1;

  const lines = useMemo<Line[]>(
    () =>
      list.map((u) => {
        const hours = new Array<number>(n).fill(0);
        const peak = new Array<number>(n).fill(0);
        const over = new Array<boolean>(n).fill(false);
        const put = (arr: number[], d: number, v: number, max = false) => {
          const i = cols.index(d);
          if (i >= 0 && i < n) arr[i] = max ? Math.max(arr[i], v) : arr[i] + v;
        };
        for (const [d, v] of u.hours) put(hours, d, v);
        for (const [d, v] of u.units) put(peak, d, v, true);
        for (const d of u.over) {
          const i = cols.index(d);
          if (i >= 0 && i < n) over[i] = true;
        }
        const rows = u.rows.map((r) => {
          const hs = new Array<number>(n).fill(0);
          for (const d of r.days) put(hs, d, r.perDay);
          return { id: r.task.id, name: r.task.name, units: r.units, hours: hs };
        });
        return { usage: u, hours, peak, over, rows };
      }),
    [list, cols, n],
  );

  const overRes = list.filter((u) => u.over.length);
  const overDays = new Set(overRes.flatMap((u) => u.over)).size;
  const shown = onlyOver ? lines.filter((l) => l.usage.over.length) : lines;
  const key = (u: Usage) => u.resource.name.toLowerCase();
  const work = lines.filter((l) => l.usage.resource.type === 'work');
  const chosen = work.find((l) => key(l.usage) === picked) ?? work.find((l) => l.usage.over.length) ?? work[0];

  // table and chart scroll sideways together
  const sync = (src: HTMLDivElement | null, dst: HTMLDivElement | null) => {
    if (src && dst && dst.scrollLeft !== src.scrollLeft) dst.scrollLeft = src.scrollLeft;
  };
  useEffect(() => {
    // start near today when the plan is running
    if (nowCol > 2 && tableRef.current) tableRef.current.scrollLeft = (nowCol - 2) * COL_W[grid];
  }, [grid]); // eslint-disable-line react-hooks/exhaustive-deps

  const w = COL_W[grid];
  const toggle = (k: string) =>
    setOpen((old) => {
      const next = new Set(old);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const bar = (
    <div className="view-bar">
      <b>Ressource: Einsatz</b>
      <div className="seg usage-seg" role="group" aria-label="Zeitraster">
        {(Object.keys(GRID_DE) as Grid[]).map((g) => (
          <button key={g} className={grid === g ? 'on' : ''} onClick={() => setGrid(g)}>
            {GRID_DE[g]}
          </button>
        ))}
      </div>
      <label className="check small">
        <input type="checkbox" checked={onlyOver} onChange={(e) => setOnlyOver(e.target.checked)} /> nur überlastete
      </label>
      <span className="spacer" />
      <span className={overRes.length ? 'usage-over-note' : 'muted'}>
        {overRes.length ? `${overRes.length} ${overRes.length === 1 ? 'Ressource' : 'Ressourcen'} überlastet an ${overDays} ${overDays === 1 ? 'Tag' : 'Tagen'}` : 'Keine Ressource überlastet'}
      </span>
    </div>
  );

  if (!list.length)
    return (
      <div className="usage-view">
        {bar}
        <div className="usage-empty">
          Noch ist keine Ressource zugeordnet. Tragen Sie im Gantt-Diagramm in der Spalte „Ressourcennamen“ Namen ein, z. B. „Müller[50%]“, oder nutzen Sie im Register „Ressource“ die Schaltfläche „Ressourcen zuordnen“.
        </div>
      </div>
    );

  const peakMax = chosen ? Math.max(chosen.usage.resource.maxUnits ?? 1, ...chosen.peak) * 1.15 : 1;
  const cap = chosen?.usage.resource.maxUnits ?? 1;
  const plotH = CHART_H - 26;
  const yOf = (v: number) => 8 + (plotH - 8) * (1 - v / peakMax);

  return (
    <div className="usage-view">
      {bar}
      <div className="usage-scroll" ref={tableRef} onScroll={() => sync(tableRef.current, chartRef.current)}>
        <table className="usage-table" style={{ width: LEFT_W + SUM_W + n * w }}>
          <colgroup>
            <col style={{ width: LEFT_W }} />
            <col style={{ width: SUM_W }} />
            {cols.list.map((_, i) => (
              <col key={i} style={{ width: w }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="usage-name">Ressource</th>
              <th className="usage-sum">Arbeit</th>
              {cols.list.map((c, i) => (
                <th key={i} className={i === nowCol ? 'now' : ''} title={c.from === c.to ? fmt(c.from) : `${fmt(c.from)} – ${fmt(c.to)}`}>
                  <small>{c.top || '\u00a0'}</small>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => {
              const u = l.usage;
              const k = key(u);
              const isWork = u.resource.type === 'work';
              const isOpen = open.has(k);
              return (
                <Fragment key={k}>
                  <tr className={`usage-res${chosen && key(chosen.usage) === k ? ' picked' : ''}${u.over.length ? ' over' : ''}`} onClick={() => isWork && setPicked(k)}>
                    <td className="usage-name">
                     <div className="usage-cell">
                      <button
                        className="usage-twist"
                        aria-label={isOpen ? 'Zuklappen' : 'Aufklappen'}
                        disabled={!l.rows.length}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggle(k);
                        }}
                      >
                        {l.rows.length ? (isOpen ? '▾' : '▸') : ''}
                      </button>
                      <span title={u.resource.name}>{u.resource.name}</span>
                      {!isWork && <em>{RES_TYPE_DE[u.resource.type]}</em>}
                      {u.resource.id < 0 && <em title="Steht auf einem Vorgang, fehlt aber in der Ressourcentabelle">nicht in Tabelle</em>}
                     </div>
                    </td>
                    <td className="usage-sum" title={u.cost ? `Kosten: ${euro(u.cost)}` : undefined}>
                      {isWork ? hoursText(u.work) : euro(u.cost)}
                    </td>
                    {l.hours.map((v, i) => (
                      <td key={i} className={`${l.over[i] ? 'bad' : ''}${i === nowCol ? ' now' : ''}`} title={l.over[i] ? `Überlastet: bis ${Math.round(l.peak[i] * 100)} % bei ${Math.round((u.resource.maxUnits ?? 1) * 100)} % Kapazität` : undefined}>
                        {h1(v)}
                      </td>
                    ))}
                  </tr>
                  {isOpen &&
                    l.rows.map((r) => (
                      <tr key={r.id} className={`usage-task${app.selection.includes(r.id) ? ' sel' : ''}`} onClick={() => set({ selection: [r.id] })} onDoubleClick={() => set({ dialog: { type: 'task', id: r.id } })}>
                        <td className="usage-name">
                          <div className="usage-cell">
                            <span title={r.name}>{r.name}</span>
                            {isWork && Math.abs(r.units - 1) > 0.0001 && <em>{Math.round(r.units * 100)} %</em>}
                          </div>
                        </td>
                        <td className="usage-sum">{isWork ? hoursText(r.hours.reduce((a, b) => a + b, 0)) : ''}</td>
                        {r.hours.map((v, i) => (
                          <td key={i} className={i === nowCol ? 'now' : ''}>
                            {h1(v)}
                          </td>
                        ))}
                      </tr>
                    ))}
                </Fragment>
              );
            })}
            {!shown.length && (
              <tr>
                <td className="usage-name" colSpan={2}>
                  Keine Ressource ist überlastet.
                </td>
                <td colSpan={n} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {chosen && (
        <div className="usage-chart">
          <div className="usage-chart-side" style={{ width: LEFT_W + SUM_W }}>
            <b>Ressource: Grafik</b>
            <select value={key(chosen.usage)} onChange={(e) => setPicked(e.target.value)} aria-label="Ressource der Grafik">
              {work.map((l) => (
                <option key={key(l.usage)} value={key(l.usage)}>
                  {l.usage.resource.name}
                  {l.usage.over.length ? ' (überlastet)' : ''}
                </option>
              ))}
            </select>
            <span className="muted">Kapazität {Math.round(cap * 100)} % · höchste Auslastung {Math.round(Math.max(0, ...chosen.peak) * 100)} %</span>
            <span className="usage-legend">
              <i className="ok" /> verplant <i className="bad" /> über Kapazität
            </span>
          </div>
          <div className="usage-chart-scroll" ref={chartRef} onScroll={() => sync(chartRef.current, tableRef.current)}>
            <svg width={n * w} height={CHART_H} className="usage-svg">
              {nowCol >= 0 && <rect x={nowCol * w} y={0} width={w} height={CHART_H} className="now" />}
              {[0.5, 1, 1.5, 2, 3, 4].filter((v) => v < peakMax).map((v) => (
                <g key={v}>
                  <line x1={0} x2={n * w} y1={yOf(v)} y2={yOf(v)} className="rule" />
                  <text x={4} y={yOf(v) - 2} className="tick">
                    {v * 100} %
                  </text>
                </g>
              ))}
              {chosen.peak.map((v, i) => {
                if (!v) return null;
                const okTop = yOf(Math.min(v, cap));
                return (
                  <g key={i}>
                    <rect x={i * w + 3} width={w - 6} y={okTop} height={yOf(0) - okTop} className="ok">
                      <title>{`${cols.list[i].top ? `${cols.list[i].top} ` : ''}${cols.list[i].label}: ${Math.round(v * 100)} %, ${h1(chosen.hours[i])} Std.`}</title>
                    </rect>
                    {v > cap + 0.0001 && <rect x={i * w + 3} width={w - 6} y={yOf(v)} height={okTop - yOf(v)} className="bad" />}
                  </g>
                );
              })}
              <line x1={0} x2={n * w} y1={yOf(cap)} y2={yOf(cap)} className="cap" />
              <line x1={0} x2={n * w} y1={yOf(0)} y2={yOf(0)} className="axis" />
              {cols.list.map((c, i) => (w >= 44 || c.top ? <text key={i} x={i * w + w / 2} y={CHART_H - 8} className="lab">{w >= 44 ? c.label : c.top}</text> : null))}
            </svg>
          </div>
        </div>
      )}
    </div>
  );
}

async function saveXlsx(rows: Cell[][], name: string, widths: number[]) {
  try {
    const r = await saveBytes(writeXlsx(rows, name, widths), name, 'Excel-Arbeitsmappe', 'xlsx');
    if (r) set({ message: `Gespeichert: ${r.name}` });
  } catch (e) {
    set({ message: `Speichern nicht möglich: ${e instanceof Error ? e.message : String(e)}` });
  }
}

const signedEuro = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${euro(Math.abs(n))}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** "Ertragswert und Budget": planned against earned value at the status date, and the plan against the budget. */
export function EarnedValueDialog() {
  const { project: p, fileName } = useApp();
  const onClose = () => set({ dialog: null });
  const last = p.terminstaende[p.terminstaende.length - 1];
  const [useBase, setUseBase] = useState(!!last);
  const now = p.statusDate ?? today();
  const ev = useMemo(() => earnedValue(p, now, useBase && last ? { tasks: last.tasks, resources: last.resources } : undefined), [p, now, useBase, last]);
  const [budgetText, setBudgetText] = useState(p.budget === undefined ? '' : String(p.budget).replace('.', ','));
  const saveBudget = () => {
    const text = budgetText.trim();
    const v = text === '' ? undefined : Number(text.replace(/\./g, '').replace(',', '.'));
    if (v !== undefined && (!Number.isFinite(v) || v < 0)) return setBudgetText(p.budget === undefined ? '' : String(p.budget).replace('.', ','));
    if (v !== p.budget) apply((proj) => ({ ...proj, budget: v }));
  };
  const diff = p.budget === undefined ? undefined : ev.eac - p.budget;
  const excel = () => {
    const rows: Cell[][] = [
      [`Ertragswert ${p.name}, Stichtag ${fmt(now)}, Basis: ${ev.baseline && last ? `Terminstand „${last.name}“` : 'aktueller Plan'}`],
      ['Budget der Basis (BAC)', r2(ev.bac)],
      ['Planwert (PV)', r2(ev.pv)],
      ['Ertragswert (EV)', r2(ev.ev)],
      ['Planabweichung (SV)', r2(ev.sv)],
      ['Termin-Leistungsindex (SPI)', ev.spi === undefined ? '' : r2(ev.spi)],
      ['Kosten des Plans', r2(ev.eac)],
      ['Budget', p.budget ?? ''],
      [],
      ['Vorgang', 'Budget (€)', 'Planwert (€)', 'Ertragswert (€)', 'Planabweichung (€)'],
      ...ev.rows.map((r): Cell[] => [r.task.name, r2(r.bac), r2(r.pv), r2(r.ev), r2(r.ev - r.pv)]),
    ];
    void saveXlsx(rows, `${fileName} Ertragswert`, [44, 16, 16, 16, 18]);
  };
  return (
    <Modal
      title="Ertragswert und Budget"
      wide
      onClose={onClose}
      footer={
        <>
          <button onClick={excel} disabled={!ev.rows.length}>
            Als Excel speichern
          </button>
          <button className="primary" onClick={onClose}>
            Schließen
          </button>
        </>
      }
    >
      <div className="ev-dialog">
        <div className="ev-head">
          <span>
            Stichtag: <b>{fmt(now)}</b>
            {p.statusDate === undefined && <span className="muted"> (heute; ein Statusdatum ist nicht gesetzt)</span>}
          </span>
          <label>
            Vergleichsbasis{' '}
            <select value={useBase ? 'base' : 'plan'} onChange={(e) => setUseBase(e.target.value === 'base')} aria-label="Vergleichsbasis">
              {last && <option value="base">Terminstand „{last.name}“</option>}
              <option value="plan">Aktueller Plan</option>
            </select>
          </label>
          <label>
            Budget (€){' '}
            <input className="ev-budget" value={budgetText} placeholder="nicht gesetzt" aria-label="Budget" onChange={(e) => setBudgetText(e.target.value)} onBlur={saveBudget} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          </label>
        </div>
        {!ev.rows.length ? (
          <div className="usage-empty">
            Noch trägt kein Vorgang Kosten. Tragen Sie in der Tabelle „Kosten“ feste Kosten ein oder geben Sie den Ressourcen in der Ressourcentabelle einen Kostensatz; daraus rechnet sich der Ertragswert.
          </div>
        ) : (
          <>
            <div className="kpi-grid">
              <div className="kpi" title="Budget at Completion: Kosten aller Vorgänge der Vergleichsbasis">
                <span>Budget der Basis (BAC)</span>
                <b>{euro(ev.bac)}</b>
              </div>
              <div className="kpi" title="Planned Value: was bis zum Stichtag laut Basis hätte geleistet sein sollen">
                <span>Planwert (PV)</span>
                <b>{euro(ev.pv)}</b>
              </div>
              <div className="kpi" title="Earned Value: Budget × Fortschritt in %">
                <span>Ertragswert (EV)</span>
                <b>{euro(ev.ev)}</b>
              </div>
              <div className={`kpi ${ev.sv < -0.005 ? 'bad' : ev.sv > 0.005 ? 'good' : ''}`} title="Schedule Variance: Ertragswert minus Planwert; negativ = Rückstand">
                <span>Planabweichung (SV)</span>
                <b>{signedEuro(ev.sv)}</b>
              </div>
              <div className={`kpi ${ev.spi !== undefined && ev.spi < 0.995 ? 'bad' : ev.spi !== undefined && ev.spi > 1.005 ? 'good' : ''}`} title="Schedule Performance Index: Ertragswert durch Planwert; unter 1 = Rückstand">
                <span>Termin-Leistungsindex (SPI)</span>
                <b>{ev.spi === undefined ? '–' : ev.spi.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b>
              </div>
              <div className="kpi" title="Feste Kosten und Ressourcenkosten des Plans, wie er jetzt steht">
                <span>Kosten des Plans</span>
                <b>{euro(ev.eac)}</b>
              </div>
              <div className={`kpi ${diff !== undefined && diff > 0.005 ? 'bad' : diff !== undefined ? 'good' : ''}`}>
                <span>Plan gegen Budget</span>
                <b>{diff === undefined ? '–' : signedEuro(diff)}</b>
                <small>{diff === undefined ? 'kein Budget gesetzt' : diff > 0.005 ? 'über dem Budget' : 'im Budget'}</small>
              </div>
            </div>
            <p className="ev-note">
              Ist-Kosten führt ProjectPlaner nicht. Deshalb fehlen Kostenabweichung (CV) und Kosten-Leistungsindex (CPI); gezeigt wird nur, ob die Leistung dem Terminplan voraus ist oder zurückliegt.
              {!ev.baseline && ' Ohne Terminstand ist der aktuelle Plan der Maßstab; Verschiebungen seit Projektbeginn sieht man so nicht.'}
            </p>
            <div className="ev-scroll">
              <table className="ev-table">
                <thead>
                  <tr>
                    <th>Vorgang</th>
                    <th>Budget</th>
                    <th>Planwert</th>
                    <th>Ertragswert</th>
                    <th>Planabweichung</th>
                  </tr>
                </thead>
                <tbody>
                  {ev.rows.map((r) => (
                    <tr key={r.task.id}>
                      <td>{r.task.name}</td>
                      <td>{euro(r.bac)}</td>
                      <td>{euro(r.pv)}</td>
                      <td>{euro(r.ev)}</td>
                      <td className={r.ev - r.pv < -0.005 ? 'bad' : r.ev - r.pv > 0.005 ? 'good' : ''}>{Math.abs(r.ev - r.pv) < 0.005 ? '' : signedEuro(r.ev - r.pv)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
