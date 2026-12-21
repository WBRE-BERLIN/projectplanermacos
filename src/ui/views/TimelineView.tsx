import { useEffect, useMemo, useRef, useState } from 'react';
import { day, fmt, MONTHS_SHORT, today, ymd } from '../../core/dates';
import { projectFinish } from '../../core/scheduler';
import type { Task } from '../../core/types';
import { apply, set, useApp } from '../../store';
import { firstDay, taskColor, textOn } from '../timescale';
import { packRows } from './viewsLogic';
import './views.css';

const isMs = (t: Task) => !t.summary && t.duration === 0;

/** The plan at a glance: one band with the tasks that were added to it. */
export function TimelineView({ pane }: { pane?: boolean }) {
  const app = useApp();
  const p = app.project;
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(300, el.clientWidth)));
    ro.observe(el);
    setWidth(Math.max(300, el.clientWidth));
    return () => ro.disconnect();
  }, []);

  const model = useMemo(() => {
    const live = p.tasks.filter((t) => !t.inactive);
    const picked = live.filter((t) => t.timeline);
    const shown = picked.length ? picked : live.filter((t) => (t.summary && t.level === 1) || isMs(t));
    const from = live.length ? firstDay(p) : p.start;
    const to = Math.max(from + 1, live.length ? projectFinish(p) + 1 : from + 30);
    return { shown, preset: !picked.length, from, to, bars: shown.filter((t) => !isMs(t)), stones: shown.filter(isMs) };
  }, [p]);

  const pad = 24;
  const inner = width - pad * 2;
  const x = (d: number) => pad + ((d - model.from) / (model.to - model.from)) * inner;
  const rowH = pane ? 18 : 24;
  const barRows = packRows(model.bars.map((t) => ({ from: x(t.start), to: x(t.finish + 1) })), 1);
  const nBars = Math.max(1, ...barRows.map((r) => r + 1));
  // milestone labels above the band, stacked when they would overlap
  const labelW = (t: Task) => Math.min(190, (Math.min(22, t.name.length) + 8) * 6.6 + 16);
  const stoneRows = packRows(model.stones.map((t) => ({ from: x(t.msEnd ? t.start + 1 : t.start) - 6, to: x(t.msEnd ? t.start + 1 : t.start) + labelW(t) })), 4);
  const nStones = model.stones.length ? Math.min(pane ? 2 : 6, Math.max(...stoneRows) + 1) : 0;
  const labelH = 15;
  const bandTop = 8 + nStones * labelH + (nStones ? 8 : 0);
  const bandH = nBars * rowH + 8;
  const axisY = bandTop + bandH;
  const height = axisY + 38;

  // month or year ticks, whichever leaves room for the text
  const ticks: { x: number; label: string; strong: boolean }[] = [];
  const pxMonth = (inner / (model.to - model.from)) * 30.4;
  const step = pxMonth >= 38 ? 1 : pxMonth >= 13 ? 3 : 12;
  let { y, m } = ymd(model.from);
  m = Math.floor((m - 1) / step) * step + 1;
  for (let guard = 0; guard < 600; guard++) {
    const d = day(y, m, 1);
    if (d > model.to) break;
    if (d >= model.from) ticks.push({ x: x(d), label: step === 12 ? String(y) : m === 1 ? `${MONTHS_SHORT[0]} ${y}` : step === 3 ? `Q${(m - 1) / 3 + 1}` : MONTHS_SHORT[m - 1], strong: m === 1 });
    m += step;
    if (m > 12) {
      m -= 12;
      y++;
    }
  }
  const t0 = today();
  const mark = (ids: number[], on: boolean) => apply((proj) => ({ ...proj, tasks: proj.tasks.map((t) => (ids.includes(t.id) && !!t.timeline !== on ? { ...t, timeline: on || undefined } : t)) }));
  const pick = (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    set({ selection: [id] });
  };
  const open = (id: number) => set({ dialog: { type: 'task', id } });
  const selIn = app.selection.filter((id) => p.tasks.find((t) => t.id === id)?.timeline);

  return (
    <div className={`tl-view${pane ? ' pane' : ''}`}>
      {!pane && (
        <div className="v-bar">
          <strong>Zeitachse</strong>
          <button disabled={!app.selection.length} onClick={() => mark(app.selection, true)} title="Die markierten Vorgänge auf der Zeitachse zeigen">
            Markierte hinzufügen
          </button>
          <button disabled={!selIn.length} onClick={() => mark(selIn, false)}>
            Markierte entfernen
          </button>
          <button disabled={model.preset} onClick={() => mark(p.tasks.map((t) => t.id), false)}>
            Alle entfernen
          </button>
          <span className="v-note">
            {model.preset
              ? 'Noch nichts hinzugefügt – gezeigt werden die obersten Sammelvorgänge und alle Meilensteine. Vorgänge im Gantt-Diagramm markieren, dann „Markierte hinzufügen".'
              : `${model.shown.length} Vorgänge auf der Zeitachse`}
          </span>
        </div>
      )}
      <div className="tl-body" ref={ref}>
        <svg width={width} height={height} className="tl-svg" onClick={() => set({ selection: [] })}>
          <rect x={pad} y={bandTop} width={inner} height={bandH} rx={5} className="tl-band" />
          {ticks.map((t) => (
            <g key={t.x}>
              <line x1={t.x} x2={t.x} y1={bandTop} y2={axisY + 5} className={t.strong ? 'tl-tick strong' : 'tl-tick'} />
              <text x={t.x + 3} y={axisY + 17} className="tl-tick-text">
                {t.label}
              </text>
            </g>
          ))}
          {model.bars.map((t, i) => {
            const x1 = x(t.start);
            const w = Math.max(3, x(t.finish + 1) - x1);
            const color = t.summary ? undefined : taskColor(t, p, app.colorBy);
            const sel = app.selection.includes(t.id);
            const top = bandTop + 4 + barRows[i] * rowH;
            return (
              <g key={t.id} className={`tl-bar${t.summary ? ' sum' : ''}${sel ? ' sel' : ''}`} onClick={(e) => pick(e, t.id)} onDoubleClick={() => open(t.id)}>
                <title>{`${t.name}\n${fmt(t.start)} – ${fmt(t.finish)}`}</title>
                <rect x={x1} y={top} width={w} height={rowH - 3} rx={3} style={color ? { fill: color } : undefined} />
                {w > 34 && (
                  <svg x={x1} y={top} width={w} height={rowH - 3}>
                    <text x={5} y={(rowH - 3) / 2 + 4} style={color ? { fill: textOn(color) } : undefined}>
                      {t.name}
                    </text>
                  </svg>
                )}
              </g>
            );
          })}
          {t0 >= model.from && t0 <= model.to && (
            <g>
              <line x1={x(t0 + 0.5)} x2={x(t0 + 0.5)} y1={bandTop - 4} y2={axisY + 5} className="tl-today" />
              <title>Heute</title>
            </g>
          )}
          {model.stones.map((t, i) => {
            if (stoneRows[i] >= nStones) return null;
            const cx = x(t.msEnd ? t.start + 1 : t.start);
            const ly = 8 + (nStones - 1 - stoneRows[i]) * labelH + 11;
            const sel = app.selection.includes(t.id);
            const cy = bandTop;
            return (
              <g key={t.id} className={`tl-stone${sel ? ' sel' : ''}${t.critical && app.showCritical ? ' crit' : ''}`} onClick={(e) => pick(e, t.id)} onDoubleClick={() => open(t.id)}>
                <title>{`${t.name}\n${fmt(t.start)}`}</title>
                <line x1={cx} x2={cx} y1={ly - 3} y2={cy} className="tl-lead" />
                <path d={`M${cx},${cy - 6}l6,6l-6,6l-6,-6z`} />
                <text x={cx + 5} y={ly}>
                  <tspan className="tl-date">{fmt(t.start).slice(0, 6)}</tspan> {t.name.length > 22 ? `${t.name.slice(0, 21)}…` : t.name}
                </text>
              </g>
            );
          })}
          <text x={pad} y={height - 5} className="tl-end">
            {fmt(model.from)}
          </text>
          <text x={width - pad} y={height - 5} textAnchor="end" className="tl-end">
            {fmt(model.to - 1)}
          </text>
        </svg>
      </div>
    </div>
  );
}
