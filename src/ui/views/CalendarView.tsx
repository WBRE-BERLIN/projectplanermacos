import { useMemo, useState } from 'react';
import { getCal } from '../../core/calendar';
import { day, fmt, isoWeek, MONTHS, today, ymd } from '../../core/dates';
import { projectFinish } from '../../core/scheduler';
import type { Task } from '../../core/types';
import { set, useApp } from '../../store';
import { firstDay, taskColor, textOn } from '../timescale';
import { monday, packRows } from './viewsLogic';
import './views.css';

const WD = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const BAR_H = 19;
const HEAD = 22;

interface Piece {
  t: Task;
  /** columns 0..6, inclusive */
  a: number;
  b: number;
  cutL: boolean;
  cutR: boolean;
  ms: boolean;
}

/** Tasks in a month or week calendar. */
export function CalendarView() {
  const app = useApp();
  const p = app.project;
  const cal = useMemo(() => getCal(p.calendar), [p.calendar]);
  const now = today();
  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [summaries, setSummaries] = useState(false);
  // the day the shown month or week is built around
  const [anchor, setAnchor] = useState(() => {
    if (!p.tasks.length) return now;
    const a = firstDay(p);
    return now >= a && now <= projectFinish(p) ? now : a;
  });

  const { y, m } = ymd(anchor);
  const first = mode === 'month' ? day(y, m, 1) : anchor;
  const last = mode === 'month' ? (m === 12 ? day(y + 1, 1, 1) : day(y, m + 1, 1)) - 1 : anchor;
  const start = monday(first, ymd(first).wd);
  const weeks = Math.ceil((last - start + 1) / 7);
  const maxRows = mode === 'month' ? (weeks > 5 ? 4 : 5) : 24;

  const tasks = useMemo(() => p.tasks.filter((t) => !t.inactive && (summaries || !t.summary)), [p.tasks, summaries]);

  const move = (dir: number) => {
    if (mode === 'week') return setAnchor(anchor + dir * 7);
    const nm = m + dir;
    setAnchor(nm < 1 ? day(y - 1, 12, 1) : nm > 12 ? day(y + 1, 1, 1) : day(y, nm, 1));
  };
  const a = ymd(start);
  const e = ymd(start + 6);
  const title = mode === 'month' ? `${MONTHS[m - 1]} ${y}` : `KW ${isoWeek(start)} · ${a.d}. ${MONTHS[a.m - 1]} – ${e.d}. ${MONTHS[e.m - 1]} ${e.y}`;

  return (
    <div className="cal-view">
      <div className="v-bar">
        <button onClick={() => move(-1)} title="Zurück" aria-label="Zurück">
          ‹
        </button>
        <button onClick={() => setAnchor(now)}>Heute</button>
        <button onClick={() => move(1)} title="Weiter" aria-label="Weiter">
          ›
        </button>
        <strong className="cal-title">{title}</strong>
        <div className="v-seg">
          <button className={mode === 'month' ? 'on' : ''} onClick={() => setMode('month')}>
            Monat
          </button>
          <button className={mode === 'week' ? 'on' : ''} onClick={() => setMode('week')}>
            Woche
          </button>
        </div>
        <label className="check">
          <input type="checkbox" checked={summaries} onChange={(ev) => setSummaries(ev.target.checked)} /> Sammelvorgänge zeigen
        </label>
      </div>
      <div className="cal-head">
        <div className="cal-kw">KW</div>
        {WD.map((w) => (
          <div key={w}>{w}</div>
        ))}
      </div>
      <div className={`cal-grid ${mode}`}>
        {Array.from({ length: weeks }, (_, w) => {
          const ws = start + w * 7;
          const pieces: Piece[] = [];
          for (const t of tasks) {
            const ms = !t.summary && t.duration === 0;
            const s = ms && t.msEnd ? t.start + 1 : t.start;
            const f = ms ? s : t.finish;
            if (f < ws || s > ws + 6) continue;
            pieces.push({ t, a: Math.max(0, s - ws), b: Math.min(6, f - ws), cutL: s < ws, cutR: f > ws + 6, ms });
          }
          const rows = packRows(pieces.map((x) => ({ from: x.a, to: x.b })));
          // what does not fit is counted per day
          const more: string[][] = Array.from({ length: 7 }, () => []);
          pieces.forEach((x, i) => {
            if (rows[i] >= maxRows) for (let c = x.a; c <= x.b; c++) more[c].push(x.t.name);
          });
          return (
            <div key={ws} className="cal-week" style={mode === 'week' ? { minHeight: HEAD + (Math.max(0, ...rows) + 2) * (BAR_H + 2) } : undefined}>
              <div className="cal-kw">{isoWeek(ws)}</div>
              <div className="cal-days">
                {Array.from({ length: 7 }, (_, c) => {
                  const d = ws + c;
                  const dd = ymd(d);
                  const hol = cal.holidayName(d);
                  const out = mode === 'month' && dd.m !== m;
                  return (
                    <div key={c} className={`cal-day${!cal.isWorking(d) ? (hol ? ' holiday' : ' off') : ''}${out ? ' out' : ''}${d === now ? ' today' : ''}`} title={hol}>
                      <span className="cal-num">{dd.d === 1 || mode === 'week' ? `${dd.d}. ${MONTHS[dd.m - 1].slice(0, 3)}` : dd.d}</span>
                      {hol && <span className="cal-hol">{hol}</span>}
                      {more[c].length > 0 && (
                        <span className="cal-more" title={more[c].join('\n')}>
                          + {more[c].length} weitere
                        </span>
                      )}
                    </div>
                  );
                })}
                {pieces.map((x, i) => {
                  if (rows[i] >= maxRows) return null;
                  const color = x.t.summary ? undefined : taskColor(x.t, p, app.colorBy);
                  const sel = app.selection.includes(x.t.id);
                  const style: React.CSSProperties = {
                    left: `calc(${(x.a / 7) * 100}% + 3px)`,
                    width: `calc(${((x.b - x.a + 1) / 7) * 100}% - 6px)`,
                    top: HEAD + rows[i] * (BAR_H + 2),
                    height: BAR_H,
                  };
                  if (!x.ms && color) Object.assign(style, { background: color, color: textOn(color) });
                  return (
                    <div
                      key={x.t.id}
                      className={`cal-bar${x.ms ? ' ms' : ''}${x.t.summary ? ' sum' : ''}${sel ? ' sel' : ''}${x.cutL ? ' cut-l' : ''}${x.cutR ? ' cut-r' : ''}${app.showCritical && x.t.critical ? ' crit' : ''}`}
                      style={style}
                      title={`${x.t.name}\n${x.ms ? fmt(x.t.start) : `${fmt(x.t.start)} – ${fmt(x.t.finish)}`}`}
                      onClick={() => set({ selection: [x.t.id] })}
                      onDoubleClick={() => set({ dialog: { type: 'task', id: x.t.id } })}
                    >
                      {x.ms && <span className="cal-diamond">◆</span>}
                      {x.t.name}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
