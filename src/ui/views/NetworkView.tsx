import { useEffect, useMemo, useRef, useState } from 'react';
import { fmt } from '../../core/dates';
import { linkText } from '../../core/ops';
import { getState, set, useApp } from '../../store';
import { taskMenu } from '../actions';
import { durText } from '../fields';
import { taskColor } from '../timescale';
import { BOX_H, BOX_W, layoutNetwork } from './networkLayout';
import './reports.css';

const ZOOMS = [0.25, 0.35, 0.5, 0.7, 0.85, 1, 1.25, 1.5];

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** "Netzplandiagramm": one box per task, links as arrows from left to right. */
export function NetworkView() {
  const app = useApp();
  const p = app.project;
  const [summaries, setSummaries] = useState(false);
  const [zoom, setZoom] = useState(1);
  const ref = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => layoutNetwork(p.tasks, { summaries }), [p.tasks, summaries]);
  const sel = app.selection;

  const fit = () => {
    const el = ref.current;
    if (!el) return;
    setZoom(Math.min(1.5, Math.max(0.1, Math.min((el.clientWidth - 8) / layout.width, (el.clientHeight - 8) / layout.height))));
  };
  const step = (dir: 1 | -1) => {
    const i = dir > 0 ? ZOOMS.findIndex((z) => z > zoom + 0.001) : ZOOMS.length - 1 - [...ZOOMS].reverse().findIndex((z) => z < zoom - 0.001);
    if (i >= 0 && i < ZOOMS.length) setZoom(ZOOMS[i]);
  };

  // bring the selected box into view when the selection came from elsewhere
  useEffect(() => {
    const el = ref.current;
    const n = sel.length === 1 ? layout.nodes.find((x) => x.task.id === sel[0]) : undefined;
    if (!el || !n) return;
    const x = n.x * zoom;
    const y = n.y * zoom;
    if (x < el.scrollLeft || x + BOX_W * zoom > el.scrollLeft + el.clientWidth) el.scrollLeft = Math.max(0, x - 80);
    if (y < el.scrollTop || y + BOX_H * zoom > el.scrollTop + el.clientHeight) el.scrollTop = Math.max(0, y - 80);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);

  const edges = useMemo(
    () =>
      layout.edges.map((e) => {
        const crit = e.from.task.critical && e.to.task.critical;
        const label = linkText(e.link);
        return (
          <g key={`${e.from.task.id}-${e.to.task.id}`} className={`net-link${crit ? ' crit' : ''}`} onDoubleClick={() => set({ dialog: { type: 'link', pred: e.from.task.id, succ: e.to.task.id } })}>
            <title>{`${e.from.task.name} → ${e.to.task.name}\nDoppelklick: Verknüpfung bearbeiten`}</title>
            <path d={e.d} className="hit" />
            <path d={e.d} />
            <polygon points={e.head} />
            {label && (
              <text x={e.lx} y={e.ly} className="net-link-label">
                {label}
              </text>
            )}
          </g>
        );
      }),
    [layout],
  );

  const boxes = useMemo(
    () =>
      layout.nodes.map((n) => {
        const t = n.task;
        const ms = !t.summary && t.duration === 0;
        const on = sel.includes(t.id);
        const cls = `net-box${t.critical ? ' crit' : ''}${t.summary ? ' summary' : ''}${ms ? ' ms' : ''}${on ? ' sel' : ''}`;
        const w = BOX_W;
        const h = BOX_H;
        // hexagon for milestones, parallelogram for summaries, rectangle otherwise
        const shape = ms ? (
          <polygon points={`12,0 ${w - 12},0 ${w},${h / 2} ${w - 12},${h} 12,${h} 0,${h / 2}`} className="net-shape" />
        ) : t.summary ? (
          <polygon points={`10,0 ${w},0 ${w - 10},${h} 0,${h}`} className="net-shape" />
        ) : (
          <rect width={w} height={h} rx={5} className="net-shape" />
        );
        const pad = ms || t.summary ? 16 : 9;
        return (
          <g
            key={t.id}
            className={cls}
            transform={`translate(${n.x},${n.y})`}
            onPointerDown={(e) => {
              e.stopPropagation();
              const cur = getState().selection;
              if (e.metaKey || e.ctrlKey) set({ selection: cur.includes(t.id) ? cur.filter((x) => x !== t.id) : [...cur, t.id] });
              else if (!cur.includes(t.id) || e.button === 0) set({ selection: [t.id] });
            }}
            onDoubleClick={() => set({ dialog: { type: 'task', id: t.id } })}
            onContextMenu={(e) => {
              e.preventDefault();
              set({ menu: { x: e.clientX, y: e.clientY, items: taskMenu() } });
            }}
          >
            <title>{`${t.name}\n${fmt(t.start)} – ${fmt(t.finish)}${t.gewerk ? `\nGewerk: ${t.gewerk}` : ''}${t.slack !== undefined && !t.summary ? `\nGesamtpuffer: ${t.slack}t` : ''}`}</title>
            {shape}
            {!ms && !t.summary && <rect x={0} y={0} width={5} height={h} rx={2} fill={taskColor(t, p, app.colorBy)} />}
            <text x={pad + 2} y={18} className="net-name">
              {clip(t.name, ms || t.summary ? 22 : 25)}
            </text>
            <line x1={pad} x2={w - pad} y1={25} y2={25} className="net-rule" />
            <text x={pad + 2} y={41} className="net-text">{`Nr. ${n.no}`}</text>
            <text x={w - pad} y={41} className="net-text end">
              {ms ? 'Meilenstein' : durText(p, t)}
            </text>
            <text x={pad + 2} y={57} className="net-text">
              {fmt(t.start).slice(3)}
            </text>
            <text x={w - pad} y={57} className="net-text end">
              {fmt(t.finish).slice(3)}
            </text>
            {!ms && (
              <>
                <rect x={pad + 2} y={63} width={w - 2 * pad - 38} height={4} rx={2} className="net-track" />
                <rect x={pad + 2} y={63} width={((w - 2 * pad - 38) * Math.min(100, t.percent)) / 100} height={4} rx={2} className="net-done" />
                <text x={w - pad} y={69} className="net-text end small">{`${Math.round(t.percent)} %`}</text>
              </>
            )}
          </g>
        );
      }),
    [layout, sel, p, app.colorBy],
  );

  return (
    <div className="net-view">
      <div className="view-bar">
        <strong>Netzplandiagramm</strong>
        <span className="muted">{layout.nodes.length} Vorgänge, {layout.edges.length} Verknüpfungen</span>
        <label className="check">
          <input type="checkbox" checked={summaries} onChange={(e) => setSummaries(e.target.checked)} /> Sammelvorgänge zeigen
        </label>
        <span className="spacer" />
        <span className="net-legend"><i className="lg crit" /> kritisch <i className="lg ms" /> Meilenstein</span>
        <button onClick={() => step(-1)} title="Verkleinern" aria-label="Verkleinern">−</button>
        <span className="zoom-val">{Math.round(zoom * 100)} %</span>
        <button onClick={() => step(1)} title="Vergrößern" aria-label="Vergrößern">+</button>
        <button onClick={fit} title="Das ganze Netz in das Fenster einpassen">Einpassen</button>
      </div>
      <div className="net-scroll" ref={ref} onPointerDown={() => set({ selection: [] })}>
        {layout.nodes.length === 0 ? (
          <p className="empty">Noch keine Vorgänge. Im Gantt-Diagramm anlegen und verknüpfen, dann erscheint hier das Netz.</p>
        ) : (
          <svg width={layout.width * zoom} height={layout.height * zoom} viewBox={`0 0 ${layout.width} ${layout.height}`} className="net-svg">
            <g>{edges}</g>
            <g>{boxes}</g>
          </svg>
        )}
      </div>
    </div>
  );
}
