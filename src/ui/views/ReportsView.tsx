import { useMemo, useState } from 'react';
import { getCal } from '../../core/calendar';
import { fmt, fmtLong, MONTHS_SHORT, ymd } from '../../core/dates';
import type { Project, Task } from '../../core/types';
import { set, useApp, type Report } from '../../store';
import { durText } from '../fields';
import { byGewerk, criticalTasks, isMilestone, kpis, lateTasks, leaves, milestoneRows, missedDeadlines, phases, planCurve, reportDay, upcomingTasks, type Kpis, type MsStatus } from './reportData';
import './reports.css';

const REPORTS: [Report, string, string][] = [
  ['dashboard', 'Dashboard', 'Kennzahlen und Diagramme'],
  ['overview', 'Projektübersicht', 'Eckdaten und Stand der Abschnitte'],
  ['critical', 'Kritische Vorgänge', 'Was das Projektende bestimmt'],
  ['late', 'Verspätete Vorgänge', 'Überfällig und Stichtage überschritten'],
  ['upcoming', 'Anstehende Vorgänge', 'Was in den nächsten Wochen läuft'],
  ['milestones', 'Meilensteine', 'Termine, Stand und Abweichung'],
];

// status colours: readable on light and dark
const C = { done: '#2f9e68', running: '#4f7fd9', open: '#9aa3b0', late: '#d9534f', warn: '#e0a030' };

const pick = (id: number) => set({ selection: [id] });
const open = (id: number) => set({ dialog: { type: 'task', id } });
const signed = (n: number, unit = 'T') => (n === 0 ? '±0' : `${n > 0 ? '+' : '−'}${Math.abs(n)} ${unit}`);

function Row({ t, sel, children }: { t: Task; sel: number[]; children: React.ReactNode }) {
  return (
    <tr className={sel.includes(t.id) ? 'on' : ''} onClick={() => pick(t.id)} onDoubleClick={() => open(t.id)} title="Klick markiert den Vorgang, Doppelklick öffnet ihn">
      {children}
    </tr>
  );
}

function Kpi({ value, label, note, tone }: { value: string; label: string; note?: string; tone?: 'bad' | 'good' }) {
  return (
    <div className={`kpi${tone ? ` ${tone}` : ''}`}>
      <b>{value}</b>
      <span>{label}</span>
      {note && <small>{note}</small>}
    </div>
  );
}

/** Ring with the share of finished, running, late and open tasks. */
function StatusRing({ k }: { k: Kpis }) {
  const lateOpen = Math.min(k.late, k.total - k.done);
  const parts: [string, number, string][] = [
    ['Erledigt', k.done, C.done],
    ['Verspätet', lateOpen, C.late],
    ['Offen, im Plan', k.total - k.done - lateOpen, C.running],
  ];
  const r = 52;
  const len = 2 * Math.PI * r;
  let off = 0;
  return (
    <>
      <svg viewBox="0 0 420 140" role="img" aria-label="Status der Vorgänge">
        <g transform="translate(75,70) rotate(-90)">
          <circle r={r} fill="none" strokeWidth={20} className="ch-ring-bg" stroke="var(--nonwork)" />
          {k.total > 0 &&
            parts.map(([name, n, color]) => {
              const l = (n / k.total) * len;
              const el = <circle key={name} r={r} fill="none" stroke={color} strokeWidth={20} strokeDasharray={`${Math.max(0, l - (l > 3 ? 1.5 : 0))} ${len}`} strokeDashoffset={-off} />;
              off += l;
              return el;
            })}
        </g>
        <text x={75} y={72} className="ch-text big mid">{`${k.percent} %`}</text>
        <text x={75} y={88} className="ch-text muted mid">fertig</text>
        {parts.map(([name, n, color], i) => (
          <g key={name} transform={`translate(160,${34 + i * 30})`}>
            <rect width={10} height={10} rx={2} fill={color} />
            <text x={18} y={9} className="ch-text">{`${n} ${name}`}</text>
          </g>
        ))}
      </svg>
    </>
  );
}

/** Planned share finished over time, with the reported state at the report day. */
function PlanCurve({ p, k, now }: { p: Project; k: Kpis; now: number }) {
  const pts = useMemo(() => planCurve(p), [p]);
  if (!pts.length) return <p className="empty">Noch keine Vorgänge.</p>;
  const W = 900, H = 260, L = 44, R = 14, T = 12, B = 28;
  const span = Math.max(1, k.finish + 1 - k.start);
  const x = (d: number) => L + ((d - k.start) / span) * (W - L - R);
  const y = (v: number) => T + (1 - v / 100) * (H - T - B);
  // month ticks, thinned out so that labels do not collide
  const ticks: number[] = [];
  {
    let { y: yy, m } = ymd(k.start);
    for (;;) {
      if (++m > 12) { m = 1; yy++; }
      const d = Date.UTC(yy, m - 1, 1) / 86400000;
      if (d > k.finish) break;
      ticks.push(d);
    }
  }
  const every = Math.max(1, Math.ceil(ticks.length / 10));
  const nowIn = now >= k.start && now <= k.finish + 1;
  const planNow = pts.reduce((best, q) => (Math.abs(q.day - now) < Math.abs(best.day - now) ? q : best), pts[0]).value;
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Soll-Ist-Kurve">
        {[0, 25, 50, 75, 100].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v === 0 ? 'ch-axis' : 'ch-grid'} />
            <text x={L - 6} y={y(v) + 4} className="ch-text muted end">{`${v} %`}</text>
          </g>
        ))}
        {ticks.filter((_, i) => i % every === 0).map((d) => (
          <g key={d}>
            <line x1={x(d)} x2={x(d)} y1={H - B} y2={H - B + 4} className="ch-axis" />
            <text x={x(d)} y={H - 8} className="ch-text muted mid">{`${MONTHS_SHORT[ymd(d).m - 1]} ${String(ymd(d).y).slice(2)}`}</text>
          </g>
        ))}
        <polyline points={pts.map((q) => `${x(q.day).toFixed(1)},${y(q.value).toFixed(1)}`).join(' ')} className="ch-plan" />
        {nowIn && (
          <>
            <line x1={x(now)} x2={x(now)} y1={T} y2={H - B} className="ch-now" />
            <circle cx={x(now)} cy={y(k.percent)} r={6} className="ch-ist">
              <title>{`Ist am ${fmt(now)}: ${k.percent} %, Soll: ${Math.round(planNow)} %`}</title>
            </circle>
            <text x={x(now) + (x(now) > W - 170 ? -10 : 10)} y={y(k.percent) + (k.percent > 85 ? 16 : -8)} className={`ch-text${x(now) > W - 170 ? ' end' : ''}`}>{`Ist ${k.percent} % · Soll ${Math.round(planNow)} %`}</text>
          </>
        )}
      </svg>
      <div className="ch-legend">
        <span><i style={{ background: '#4f7fd9' }} />Soll: Anteil, der nach Plan fertig sein müsste</span>
        <span><i style={{ background: '#e8833a', borderRadius: '50%' }} />Ist: gemeldeter Fortschritt am {p.statusDate !== undefined ? 'Statusdatum' : 'heutigen Tag'}</span>
      </div>
    </>
  );
}

function Dashboard({ p, now, sel }: { p: Project; now: number; sel: number[] }) {
  const k = useMemo(() => kpis(p, now), [p, now]);
  const ph = useMemo(() => phases(p, now), [p, now]);
  const gw = useMemo(() => byGewerk(p), [p]);
  const ms = useMemo(() => milestoneRows(p, now).filter((r) => r.status !== 'done').slice(0, 5), [p, now]);
  const maxGw = Math.max(1, ...gw.map((g) => g.count));
  if (!k.total) return <p className="empty">Der Plan hat noch keine Vorgänge. Sobald es welche gibt, stehen hier die Kennzahlen.</p>;
  return (
    <>
      <div className="kpi-grid">
        <Kpi value={`${k.percent} %`} label="Fertigstellung" note="nach Dauer gewichtet" />
        <Kpi value={String(k.total)} label="Vorgänge" note={`${k.done} erledigt · ${k.running} laufend · ${k.open} offen`} />
        <Kpi value={String(k.critical)} label="Kritische Vorgänge" note="noch nicht erledigt" />
        <Kpi value={String(k.late)} label="Verspätete Vorgänge" tone={k.late ? 'bad' : 'good'} note={k.late ? 'Ende vorbei, nicht fertig' : 'alles im Plan'} />
        <Kpi value={fmt(k.finish).slice(3)} label="Projektende" note={fmt(k.finish).slice(0, 2)} />
        <Kpi value={k.daysLeft >= 0 ? `${k.daysLeft} Tage` : `${-k.daysLeft} Tage`} label={k.daysLeft >= 0 ? 'bis zum Projektende' : 'seit dem Projektende'} note="Kalendertage" />
        {k.delta !== undefined && <Kpi value={signed(k.delta, 'Tage')} label="Ende gegenüber Terminstand" tone={k.delta > 0 ? 'bad' : k.delta < 0 ? 'good' : undefined} note={k.standName} />}
      </div>
      <div className="chart-grid">
        <div className="card">
          <h3>Status der Vorgänge</h3>
          <StatusRing k={k} />
        </div>
        <div className="card">
          <h3>Nächste Meilensteine</h3>
          {ms.length === 0 ? (
            <p className="empty">Keine offenen Meilensteine.</p>
          ) : (
            <table className="rep">
              <tbody>
                {ms.map((r) => (
                  <Row key={r.task.id} t={r.task} sel={sel}>
                    <td className="nm">{r.task.name}</td>
                    <td className={r.status === 'late' ? 'bad' : ''}>{fmt(r.task.finish)}</td>
                    <td className="num">{r.status === 'late' ? 'überfällig' : `in ${r.task.finish - now} T`}</td>
                  </Row>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="card wide">
          <h3>Soll und Ist</h3>
          <PlanCurve p={p} k={k} now={now} />
        </div>
        <div className="card">
          <h3>Fortschritt je Abschnitt</h3>
          {ph.map((r) => (
            <div key={r.task.id} className="hbar click" onClick={() => pick(r.task.id)} title={`${r.count} Vorgänge${r.late ? `, ${r.late} verspätet` : ''}`}>
              <span className="nm">{r.task.name}</span>
              <span className="tr"><i style={{ width: `${r.percent}%`, background: r.late ? C.warn : undefined }} /></span>
              <span className="vl">{r.percent} %{r.late ? ` · ${r.late} spät` : ''}</span>
            </div>
          ))}
          <div className="ch-legend">
            <span><i style={{ background: 'var(--accent)' }} />im Plan</span>
            <span><i style={{ background: C.warn }} />mit verspäteten Vorgängen</span>
          </div>
        </div>
        <div className="card">
          <h3>Vorgänge je Gewerk</h3>
          {gw.length === 0 ? (
            <p className="empty">Den Vorgängen ist noch kein Gewerk zugeordnet.</p>
          ) : (
            gw.slice(0, 14).map((g) => (
              <div key={g.name} className="hbar" title={`${g.count} Vorgänge, ${g.percent} % fertig`}>
                <span className="nm">{g.name}</span>
                <span className="tr"><i style={{ width: `${(g.count / maxGw) * 100}%`, background: g.color }} /></span>
                <span className="vl">{g.count} · {g.percent} %</span>
              </div>
            ))
          )}
          {gw.length > 0 && <div className="ch-legend"><span>Balken: Anzahl der Vorgänge · Zahl dahinter: Fertigstellung</span></div>}
        </div>
      </div>
    </>
  );
}

function Overview({ p, now, sel }: { p: Project; now: number; sel: number[] }) {
  const k = useMemo(() => kpis(p, now), [p, now]);
  const ph = useMemo(() => phases(p, now), [p, now]);
  const cal = getCal(p.calendar);
  const lamp = (r: { percent: number; late: number; task: Task }) => (r.percent >= 100 ? [C.done, 'erledigt'] : r.late ? [C.late, `${r.late} verspätet`] : r.task.start > now ? [C.open, 'noch nicht begonnen'] : [C.running, 'läuft im Plan']);
  return (
    <>
      <dl className="facts">
        <dt>Projekt</dt><dd>{p.name}</dd>
        <dt>Fertigstellung</dt><dd>{k.percent} %</dd>
        <dt>Anfang</dt><dd>{k.total ? fmtLong(k.start) : '–'}</dd>
        <dt>Ende</dt><dd>{k.total ? fmtLong(k.finish) : '–'}</dd>
        <dt>Dauer</dt><dd>{k.total ? `${cal.workdaysBetween(k.start, k.finish)} Arbeitstage (${k.finish + 1 - k.start} Kalendertage)` : '–'}</dd>
        <dt>Statusdatum</dt><dd>{p.statusDate !== undefined ? fmtLong(p.statusDate) : `nicht gesetzt (heute, ${fmt(now)})`}</dd>
        <dt>Vorgänge</dt><dd>{k.total}, davon {k.milestones} Meilensteine</dd>
        <dt>Kritisch / verspätet</dt><dd>{k.critical} / {k.late}</dd>
        <dt>Kalender</dt><dd>{p.calendars?.length ? `Projektkalender und ${p.calendars.length} weitere` : 'Projektkalender'}, {Math.round((cal.perDay / 60) * 100) / 100} Std. je Tag</dd>
        <dt>Terminstände</dt><dd>{p.terminstaende.length ? `${p.terminstaende.length}, zuletzt „${k.standName}“${k.delta !== undefined ? ` (Ende ${signed(k.delta, 'Tage')})` : ''}` : 'keine'}</dd>
      </dl>
      <h3>Abschnitte</h3>
      {ph.length === 0 ? (
        <p className="empty">Noch keine Vorgänge.</p>
      ) : (
        <table className="rep">
          <thead>
            <tr><th>Abschnitt</th><th>Anfang</th><th>Ende</th><th className="num">Vorgänge</th><th className="num">Fertig</th><th>Stand</th></tr>
          </thead>
          <tbody>
            {ph.map((r) => {
              const [color, text] = lamp(r);
              return (
                <Row key={r.task.id} t={r.task} sel={sel}>
                  <td className="nm">{r.task.name}</td>
                  <td>{fmt(r.task.start)}</td>
                  <td>{fmt(r.task.finish)}</td>
                  <td className="num">{r.count}</td>
                  <td className="num">{r.percent} %</td>
                  <td><i className="lamp" style={{ background: color }} />{text}</td>
                </Row>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

function TaskTable({ p, tasks, sel, extra }: { p: Project; tasks: Task[]; sel: number[]; extra?: { head: string; cell: (t: Task) => React.ReactNode } }) {
  return (
    <table className="rep">
      <thead>
        <tr><th>Vorgang</th><th>Anfang</th><th>Ende</th><th className="num">Dauer</th><th className="num">Fertig</th><th className="num">Puffer</th><th>Gewerk</th>{extra && <th className="num">{extra.head}</th>}</tr>
      </thead>
      <tbody>
        {tasks.map((t) => (
          <Row key={t.id} t={t} sel={sel}>
            <td className="nm">{t.name}</td>
            <td>{fmt(t.start)}</td>
            <td>{fmt(t.finish)}</td>
            <td className="num">{isMilestone(t) ? 'Meilenstein' : durText(p, t)}</td>
            <td className="num">{Math.round(t.percent)} %</td>
            <td className="num">{t.slack !== undefined ? `${String(t.slack).replace('.', ',')} T` : ''}</td>
            <td>{t.gewerk ?? ''}</td>
            {extra && <td className="num">{extra.cell(t)}</td>}
          </Row>
        ))}
      </tbody>
    </table>
  );
}

const MS_TEXT: Record<MsStatus, string> = { done: 'erreicht', late: 'überfällig', open: 'offen' };

function Body({ report, p, now, sel }: { report: Report; p: Project; now: number; sel: number[] }) {
  const [days, setDays] = useState(30);
  if (report === 'dashboard') return <Dashboard p={p} now={now} sel={sel} />;
  if (report === 'overview') return <Overview p={p} now={now} sel={sel} />;
  if (report === 'critical') {
    const list = criticalTasks(p);
    return list.length ? <TaskTable p={p} tasks={list} sel={sel} /> : <p className="empty">Keine offenen kritischen Vorgänge. {leaves(p).length ? 'Alles Kritische ist erledigt.' : 'Der Plan hat noch keine Vorgänge.'}</p>;
  }
  if (report === 'late') {
    const late = lateTasks(p, now);
    const days = new Map(late.map((r) => [r.task.id, r.days]));
    const missed = missedDeadlines(p);
    return (
      <>
        {late.length ? (
          <TaskTable p={p} tasks={late.map((r) => r.task)} sel={sel} extra={{ head: 'Verzug', cell: (t) => <span className="bad">{days.get(t.id)} AT</span> }} />
        ) : (
          <p className="empty">Kein Vorgang ist verspätet: Alles, was bis {fmt(now)} enden sollte, ist als fertig gemeldet.</p>
        )}
        <h3>Überschrittene Stichtage</h3>
        {missed.length ? (
          <table className="rep">
            <thead><tr><th>Vorgang</th><th>Stichtag</th><th>Ende</th><th className="num">Überschreitung</th></tr></thead>
            <tbody>
              {missed.map((t) => (
                <Row key={t.id} t={t} sel={sel}>
                  <td className="nm">{t.name}</td>
                  <td>{fmt(t.deadline)}</td>
                  <td className="bad">{fmt(t.finish)}</td>
                  <td className="num bad">{t.finish - t.deadline!} Kalendertage</td>
                </Row>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="empty">Kein Stichtag ist überschritten.</p>
        )}
      </>
    );
  }
  if (report === 'upcoming') {
    const list = upcomingTasks(p, days, now);
    return (
      <>
        <label className="rep-opts">
          Zeitraum
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Zeitraum">
            <option value={14}>nächste 14 Tage</option>
            <option value={30}>nächste 30 Tage</option>
            <option value={60}>nächste 60 Tage</option>
          </select>
          <span>{fmt(now)} bis {fmt(now + days)}</span>
        </label>
        {list.length ? (
          <TaskTable p={p} tasks={list} sel={sel} extra={{ head: 'Beginn', cell: (t) => (t.start <= now ? 'läuft' : `in ${t.start - now} T`) }} />
        ) : (
          <p className="empty">In diesem Zeitraum steht nichts an.</p>
        )}
      </>
    );
  }
  const ms = milestoneRows(p, now);
  if (!ms.length) return <p className="empty">Der Plan hat keine Meilensteine. Ein Vorgang mit der Dauer 0 ist ein Meilenstein.</p>;
  const hasBase = ms.some((r) => r.delta !== undefined);
  return (
    <table className="rep">
      <thead>
        <tr><th>Meilenstein</th><th>Termin</th><th>Stand</th><th>Vertragstermin</th>{hasBase && <th className="num">Zum Terminstand</th>}<th className="num">Puffer</th></tr>
      </thead>
      <tbody>
        {ms.map((r) => (
          <Row key={r.task.id} t={r.task} sel={sel}>
            <td className="nm">{r.task.name}</td>
            <td>{fmt(r.task.finish)}</td>
            <td className={r.status === 'late' ? 'bad' : r.status === 'done' ? 'good' : ''}><i className="lamp" style={{ background: r.status === 'done' ? C.done : r.status === 'late' ? C.late : C.open }} />{MS_TEXT[r.status]}</td>
            <td>{r.task.vertrag === 'strafe' ? '§ mit Vertragsstrafe' : r.task.vertrag ? '§ Vertragstermin' : ''}</td>
            {hasBase && <td className={`num${(r.delta ?? 0) > 0 ? ' bad' : (r.delta ?? 0) < 0 ? ' good' : ''}`}>{r.delta === undefined ? 'neu' : signed(r.delta)}</td>}
            <td className="num">{r.task.slack !== undefined ? `${String(r.task.slack).replace('.', ',')} T` : ''}</td>
          </Row>
        ))}
      </tbody>
    </table>
  );
}

/** "Berichte": a list of reports on the left, the page on the right. */
export function ReportsView() {
  const app = useApp();
  const p = app.project;
  const now = reportDay(p);
  const cur = REPORTS.find(([k]) => k === app.report) ?? REPORTS[0];
  return (
    <div className="reports">
      <nav className="report-nav">
        <h4>Berichte</h4>
        {REPORTS.map(([k, name, hint]) => (
          <button key={k} className={k === cur[0] ? 'on' : ''} title={hint} onClick={() => set({ report: k })}>
            {name}
          </button>
        ))}
        <button className="print" onClick={() => window.print()} title="Druckt den Bericht; im Druckdialog lässt er sich auch als PDF sichern">
          Drucken
        </button>
      </nav>
      <div className="rep-scroll">
        <div className="report-page">
          <div className="report-head">
            <h2>{cur[1]}</h2>
            <span className="sub">{p.name}</span>
            <span className="when">{p.statusDate !== undefined ? 'Statusdatum' : 'Stand'} {fmt(now)}</span>
          </div>
          <Body report={cur[0]} p={p} now={now} sel={app.selection} />
        </div>
      </div>
    </div>
  );
}
