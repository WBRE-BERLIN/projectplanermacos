import { useEffect, useMemo, useRef, useState } from 'react';
import { getCal } from '../../core/calendar';
import { day, fmt, MONTHS_SHORT, today, ymd } from '../../core/dates';
import type { Task } from '../../core/types';
import { set, useApp } from '../../store';
import './views.css';

type Status = 'done' | 'late' | 'crit' | 'open';
const STATUS: Record<Status, string> = { done: 'erledigt', late: 'überfällig', crit: 'kritisch', open: 'offen' };

/** Only the milestones: a table with status and variance, and a strip with their dates. */
export function MilestoneView() {
  const app = useApp();
  const p = app.project;
  const cal = useMemo(() => getCal(p.calendar), [p.calendar]);
  const base = app.compareId === undefined ? undefined : p.terminstaende.find((s) => s.id === app.compareId);
  const baseMap = useMemo(() => new Map((base?.tasks ?? []).map((t) => [t.id, t])), [base]);
  const now = p.statusDate ?? today();
  const at = (t: Task) => (t.msEnd ? t.start + 1 : t.start);

  const rows = useMemo(() => {
    const out: { t: Task; no: number; parent: string; status: Status }[] = [];
    const stack: Task[] = [];
    p.tasks.forEach((t, i) => {
      stack.length = Math.max(0, t.level - 1);
      if (t.summary) stack[t.level - 1] = t;
      else if (t.duration === 0 && !t.inactive) {
        const status: Status = t.percent >= 100 ? 'done' : t.start < now ? 'late' : t.critical ? 'crit' : 'open';
        out.push({ t, no: i + 1, parent: stack.filter(Boolean).at(-1)?.name ?? '', status });
      }
    });
    return out.sort((a, b) => a.t.start - b.t.start || a.no - b.no);
  }, [p.tasks, now]);

  const variance = (t: Task) => {
    const b = baseMap.get(t.id);
    if (!b) return undefined;
    return t.start >= b.start ? cal.workdaysBetween(b.start + 1, t.start) : -cal.workdaysBetween(t.start + 1, b.start);
  };

  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(300, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // strip
  const days = rows.flatMap((r) => [at(r.t), ...(baseMap.has(r.t.id) ? [baseMap.get(r.t.id)!.start] : [])]);
  const from = (days.length ? Math.min(...days, now) : now) - 10;
  const to = (days.length ? Math.max(...days, now) : now + 30) + 10;
  const pad = 20;
  const x = (d: number) => pad + ((d - from) / (to - from)) * (width - 2 * pad);
  const ticks: { x: number; label: string }[] = [];
  const pxMonth = ((width - 2 * pad) / (to - from)) * 30.4;
  const step = pxMonth >= 38 ? 1 : pxMonth >= 13 ? 3 : 12;
  let { y, m } = ymd(from);
  m = Math.floor((m - 1) / step) * step + 1;
  for (let guard = 0; guard < 600; guard++) {
    const d = day(y, m, 1);
    if (d > to) break;
    if (d >= from) ticks.push({ x: x(d), label: step === 12 || m === 1 ? `${step === 12 ? '' : `${MONTHS_SHORT[0]} `}${y}` : step === 3 ? `Q${(m - 1) / 3 + 1}` : MONTHS_SHORT[m - 1] });
    m += step;
    if (m > 12) {
      m -= 12;
      y++;
    }
  }
  const count = (s: Status) => rows.filter((r) => r.status === s).length;

  return (
    <div className="ms-view">
      <div className="v-bar">
        <strong>Meilensteinplan</strong>
        <label className="v-select">
          Vergleich mit
          <select value={app.compareId ?? ''} onChange={(e) => set({ compareId: e.target.value === '' ? undefined : Number(e.target.value) })}>
            <option value="">kein Terminstand</option>
            {p.terminstaende.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <span className="v-note">
          {rows.length} Meilensteine · {count('done')} erledigt · {count('late')} überfällig · {count('crit')} kritisch · Stand {fmt(now)}
        </span>
      </div>
      <div className="ms-strip" ref={ref}>
        <svg width={width} height={74} onClick={() => set({ selection: [] })}>
          <line x1={pad} x2={width - pad} y1={36} y2={36} className="ms-axis" />
          {ticks.map((t) => (
            <g key={t.x}>
              <line x1={t.x} x2={t.x} y1={30} y2={42} className="ms-axis" />
              <text x={t.x + 3} y={62} className="ms-tick">
                {t.label}
              </text>
            </g>
          ))}
          <line x1={x(now + 0.5)} x2={x(now + 0.5)} y1={8} y2={66} className="tl-today" />
          {rows.map((r) => {
            const b = baseMap.get(r.t.id);
            if (!b) return null;
            const bx = x(b.msEnd ? b.start + 1 : b.start);
            return <path key={`b${r.t.id}`} d={`M${bx},${29}l7,7l-7,7l-7,-7z`} className="ms-base" />;
          })}
          {rows.map((r) => {
            const cx = x(at(r.t));
            return (
              <g key={r.t.id} className={`ms-dot ${r.status}${app.selection.includes(r.t.id) ? ' sel' : ''}`} onClick={(e) => { e.stopPropagation(); set({ selection: [r.t.id] }); }} onDoubleClick={() => set({ dialog: { type: 'task', id: r.t.id } })}>
                <title>{`${r.t.name}\n${fmt(r.t.start)} · ${STATUS[r.status]}`}</title>
                <path d={`M${cx},${28}l8,8l-8,8l-8,-8z`} />
              </g>
            );
          })}
        </svg>
      </div>
      <div className="ms-table">
        {rows.length === 0 ? (
          <p className="empty">Dieser Plan hat keine Meilensteine. Ein Vorgang mit der Dauer 0 ist ein Meilenstein.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th className="num">Nr.</th>
                <th>Meilenstein</th>
                <th>Sammelvorgang</th>
                <th>Termin</th>
                <th>Vertragstermin</th>
                <th>Stichtag</th>
                {base && <th>Terminstand</th>}
                {base && <th className="num">Abweichung</th>}
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const v = variance(r.t);
                const b = baseMap.get(r.t.id);
                return (
                  <tr key={r.t.id} className={app.selection.includes(r.t.id) ? 'sel' : ''} onClick={() => set({ selection: [r.t.id] })} onDoubleClick={() => set({ dialog: { type: 'task', id: r.t.id } })}>
                    <td className="num">{r.no}</td>
                    <td className="ms-name">{r.t.name}</td>
                    <td className="ms-muted">{r.parent}</td>
                    <td>{fmt(r.t.start)}</td>
                    <td className={r.t.vertrag === 'strafe' ? 'ms-bad' : ''}>{r.t.vertrag === 'strafe' ? '§ Strafe' : r.t.vertrag ? '§' : ''}</td>
                    <td className={r.t.deadline !== undefined && r.t.start > r.t.deadline ? 'ms-bad' : ''}>{r.t.deadline !== undefined ? fmt(r.t.deadline) : ''}</td>
                    {base && <td className="ms-muted">{b ? fmt(b.start) : '–'}</td>}
                    {base && <td className={`num${v ? (v > 0 ? ' ms-bad' : ' ms-good') : ''}`}>{v === undefined ? '' : v === 0 ? '0' : `${v > 0 ? '+' : ''}${v} AT`}</td>}
                    <td>
                      <span className={`ms-status ${r.status}`}>{STATUS[r.status]}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
