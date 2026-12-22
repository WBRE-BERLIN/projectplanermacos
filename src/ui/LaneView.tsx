import { useEffect, useMemo, useRef } from 'react';
import { useChartNav } from './chartNav';
import { linkPath } from './GanttView';
import { getCal, taskCal } from '../core/calendar';
import { fmt, fmtDuration } from '../core/dates';
import { setDurationByFinish, setStart, updateTask } from '../core/ops';
import { parents } from '../core/scheduler';
import type { Project, Task } from '../core/types';
import { LPH_COLORS, LPH_NAMES } from '../core/types';
import { apply, getState, set, useApp, type LaneGroup } from '../store';
import { taskMenu } from './actions';
import { customMatches, matches, successorSet, type CustomFilter } from './rows';
import { makeScale, taskColor, textOn, TimeGrid, TimeHeader } from './timescale';
import { useBarDrag } from './useBarDrag';

const LANE_H = 28;
const PAD = 7;
const LABEL_W = 210;

export interface Group {
  key: string;
  label: string;
  color?: string;
  lanes: Task[][];
  top: number;
  height: number;
}

/** Sorts tasks into groups, and inside each group packs them side by side into as few lanes as possible. */
/** The lane a task belongs to. */
export function laneKey(t: Task, by: LaneGroup): string {
  return by === 'gewerk' ? (t.gewerk ?? '') : by === 'lph' ? (t.lph === undefined ? '' : String(t.lph)) : by === 'bereich' ? (t.bereich ?? '') : '';
}

export function buildGroups(p: Project, by: LaneGroup, px: number, filter: string, custom: CustomFilter | undefined, hidden?: Set<string>): Group[] {
  const par = parents(p.tasks);
  const hasSucc = successorSet(p);
  const map = new Map<string, { label: string; color?: string; order: number; tasks: Task[] }>();
  p.tasks.forEach((t, i) => {
    if (t.summary || (filter !== 'all' && !(custom ? customMatches(t, custom, p) : matches(t, filter, p, hasSucc)))) return;
    let key: string;
    let label: string;
    let color: string | undefined;
    let order: number;
    if (by === 'gewerk') {
      key = t.gewerk ?? '';
      label = t.gewerk ?? 'Ohne Gewerk';
      const gi = p.gewerke.findIndex((g) => g.name === t.gewerk);
      color = gi >= 0 ? p.gewerke[gi].color : undefined;
      order = gi >= 0 ? gi : 9999;
    } else if (by === 'lph') {
      key = t.lph === undefined ? '' : String(t.lph);
      label = t.lph === undefined ? 'Ohne Leistungsphase' : LPH_NAMES[t.lph];
      color = t.lph === undefined ? undefined : LPH_COLORS[t.lph];
      order = t.lph ?? 99;
    } else if (by === 'bereich') {
      key = t.bereich ?? '';
      label = t.bereich ?? 'Ohne Bereich';
      // the order of the areas as the plan lists them, e.g. from the basement upwards
      const bi = (p.bereiche ?? []).indexOf(t.bereich ?? '');
      order = !t.bereich ? 99999 : bi >= 0 ? bi : 9999;
    } else {
      let top = i;
      while (par[top] >= 0) top = par[top];
      key = String(p.tasks[top].id);
      label = top === i ? 'Ohne Sammelvorgang' : p.tasks[top].name;
      if (top === i) key = '';
      order = top === i ? 99999 : top;
    }
    if (hidden?.has(`${by}:${key}`)) return;
    const g = map.get(key) ?? { label, color, order, tasks: [] };
    g.tasks.push(t);
    map.set(key, g);
  });

  const groups: Group[] = [];
  let top = 0;
  [...map.entries()]
    .sort((a, b) => a[1].order - b[1].order || a[1].label.localeCompare(b[1].label, 'de'))
    .forEach(([key, g]) => {
      const lanes: Task[][] = [];
      const ends: number[] = [];
      // a milestone needs room for its label
      const endOf = (t: Task) => (t.duration === 0 ? t.start + Math.ceil(Math.min(160, 30 + t.name.length * 6.5) / px) : t.finish + 1);
      for (const t of [...g.tasks].sort((a, b) => a.start - b.start || a.finish - b.finish)) {
        let lane = ends.findIndex((e) => e <= t.start);
        if (lane < 0) {
          lane = ends.length;
          lanes.push([]);
          ends.push(0);
        }
        lanes[lane].push(t);
        ends[lane] = endOf(t);
      }
      const height = lanes.length * LANE_H + 2 * PAD;
      groups.push({ key, label: g.label, color: g.color, lanes, top, height });
      top += height;
    });
  return groups;
}

/**
 * The lane view: one row per trade, phase or area, with its tasks next to each
 * other on the time axis instead of one row per task.
 */
export function LaneView() {
  const app = useApp();
  const p = app.project;
  const cal = useMemo(() => getCal(p.calendar), [p.calendar]);
  const scale = useMemo(() => makeScale(p, app.zoom), [p, app.zoom]);
  const custom = app.filter.startsWith('custom:') ? app.customFilters.find((f) => f.name === app.filter.slice(7)) : undefined;
  const hidden = useMemo(() => new Set(app.hiddenLanes), [app.hiddenLanes]);
  const groups = useMemo(() => buildGroups(p, app.laneGroup, app.zoom, app.filter, custom, hidden), [p, app.laneGroup, app.zoom, app.filter, custom, hidden]);
  const hiddenHere = app.hiddenLanes.filter((k) => k.startsWith(`${app.laneGroup}:`));
  const svgRef = useRef<SVGSVGElement>(null);
  /** The lane under a pointer position. */
  const groupAt = (clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return undefined;
    const y = clientY - rect.top;
    return groups.find((g) => y >= g.top && y < g.top + g.height);
  };
  const canRegroup = app.laneGroup !== 'summary';
  const height = Math.max(groups.reduce((s, g) => s + g.height, 0), window.innerHeight);
  const ref = useRef<HTMLDivElement>(null);

  useChartNav(ref, scale, LABEL_W);
  // "Gehe zu" a date, "Heute", "Ganzes Projekt"
  useEffect(() => {
    if (ref.current && app.scrollDate) ref.current.scrollLeft = Math.max(0, scale.x(app.scrollDate.day) - 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.scrollDate]);

  const { drag, begin } = useBarDrag(
    scale.px,
    (d) => {
      const t = getState().project.tasks.find((x) => x.id === d.id);
      if (!t) return;
      if (d.mode !== 'move') {
        if (d.delta) apply((proj) => setDurationByFinish(proj, d.id, t.finish + d.delta));
        return;
      }
      // dropped onto another lane: the task changes its trade, phase or area
      const by = getState().laneGroup;
      const target = by === 'summary' ? undefined : groupAt(d.y);
      const patch: Partial<Task> | undefined =
        !target || target.key === laneKey(t, by) ? undefined : by === 'gewerk' ? { gewerk: target.key || undefined } : by === 'lph' ? { lph: target.key === '' ? undefined : +target.key } : { bereich: target.key || undefined };
      if (!d.delta && !patch) return;
      apply((proj) => {
        const moved = d.delta ? setStart(proj, d.id, t.start + d.delta) : proj;
        return patch ? updateTask(moved, d.id, patch) : moved;
      });
    },
    (id, e) => {
      const sel = getState().selection;
      if (e.metaKey || e.ctrlKey) set({ selection: sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id] });
      else set({ selection: [id] });
    },
  );

  // while a bar is dragged up or down: the lane it would land in
  const dragged = drag?.mode === 'move' ? p.tasks.find((t) => t.id === drag.id) : undefined;
  const over = dragged && canRegroup ? groupAt(drag!.y) : undefined;
  const dropLane = over && dragged && over.key !== laneKey(dragged, app.laneGroup) ? over : undefined;

  // links between the bars, when switched on
  const links: React.ReactNode[] = [];
  if (app.laneLinks) {
    const box = new Map<number, { x1: number; x2: number; y: number }>();
    for (const g of groups) {
      g.lanes.forEach((lane, li) => {
        for (const t of lane) {
          const y = g.top + PAD + li * LANE_H + (LANE_H - 4) / 2;
          if (t.duration === 0) {
            const cx = scale.x(t.msEnd ? t.start + 1 : t.start);
            box.set(t.id, { x1: cx - 8, x2: cx + 8, y });
          } else box.set(t.id, { x1: scale.x(t.start), x2: scale.x(t.finish + 1), y });
        }
      });
    }
    for (const t of p.tasks) {
      const to = box.get(t.id);
      if (!to) continue;
      for (const l of t.preds) {
        const from = box.get(l.pred);
        if (!from) continue;
        const { d, head } = linkPath(from, to, l.type);
        links.push(
          <g key={`${l.pred}-${t.id}`} className={`link${app.showCritical && t.critical && p.tasks.find((x) => x.id === l.pred)?.critical ? ' crit' : ''}`}>
            <path d={d} />
            <polygon points={head} />
          </g>,
        );
      }
    }
  }

  return (
    <div className="lane-view" ref={ref}>
      <div className="lane-head">
        <div className="lane-corner" style={{ width: LABEL_W }}>
          {{ gewerk: 'Gewerk', lph: 'Leistungsphase', summary: 'Sammelvorgang', bereich: 'Bereich' }[app.laneGroup]}
          {hiddenHere.length > 0 && (
            <button className="lane-show" title="Ausgeblendete Bahnen wieder zeigen" onClick={() => set({ hiddenLanes: app.hiddenLanes.filter((k) => !k.startsWith(`${app.laneGroup}:`)) })}>
              {hiddenHere.length} ausgeblendet – zeigen
            </button>
          )}
        </div>
        <TimeHeader scale={scale} cal={cal} />
      </div>
      <div className="lane-body" style={{ width: LABEL_W + scale.width, height }}>
        <div className="lane-labels" style={{ width: LABEL_W }}>
          {groups.map((g) => (
            <div key={g.key} className="lane-label" style={{ height: g.height }}>
              <span className="swatch" style={{ background: g.color ?? '#c5cbd6' }} />
              <span className="lane-name" title={g.label}>
                {g.label}
              </span>
              <span className="lane-count">{g.lanes.reduce((s, l) => s + l.length, 0)}</span>
              <button className="lane-hide" title="Bahn ausblenden" onClick={() => set({ hiddenLanes: [...app.hiddenLanes, `${app.laneGroup}:${g.key}`] })}>
                ×
              </button>
            </div>
          ))}
        </div>
        <svg ref={svgRef} width={scale.width} height={height} className="chart lanes" style={{ left: LABEL_W }} onPointerDown={() => set({ selection: [] })}>
          <TimeGrid scale={scale} cal={cal} height={height} />
          {dropLane && <rect x={0} y={dropLane.top} width={scale.width} height={dropLane.height} className="link-target" />}
          {groups.map((g, gi) => (
            <g key={g.key}>
              {gi % 2 === 1 && <rect x={0} y={g.top} width={scale.width} height={g.height} className="lane-stripe" />}
              <line x1={0} x2={scale.width} y1={g.top + g.height - 0.5} y2={g.top + g.height - 0.5} className="rowline strong" />
              {g.lanes.map((lane, li) =>
                lane.map((t) => {
                  const y = g.top + PAD + li * LANE_H;
                  const selected = app.selection.includes(t.id);
                  const crit = app.showCritical && t.critical;
                  const dragging = drag?.id === t.id && drag.mode !== 'link' ? drag : null;
                  const color = crit ? '#d64545' : taskColor(t, p, app.colorBy);
                  const tip = `${t.name}\n${fmt(t.start)} – ${fmt(t.finish)} · ${fmtDuration(t.duration, !!t.elapsed, !!t.estimated, t.durUnit, taskCal(p, t).perDay)}${t.segments?.length ? `\nSegmente: ${t.segments.map((s) => `${s.name} (${s.duration}t)`).join(', ')}` : ''}`;
                  const open = () => set({ dialog: { type: 'task', id: t.id } });
                  const menu = (e: React.MouseEvent) => {
                    e.preventDefault();
                    if (!getState().selection.includes(t.id)) set({ selection: [t.id] });
                    set({ menu: { x: e.clientX, y: e.clientY, items: taskMenu() } });
                  };
                  if (t.duration === 0) {
                    const cx = scale.x((t.msEnd ? t.start + 1 : t.start) + (dragging?.delta ?? 0));
                    const cy = y + (LANE_H - 4) / 2;
                    return (
                      <g key={t.id} className={`bar milestone${crit ? ' crit' : ''}${selected ? ' selected' : ''}`} onPointerDown={(e) => begin(e, t.id, 'move', { vertical: canRegroup })} onContextMenu={menu} onDoubleClick={open}>
                        <title>{tip}</title>
                        <path d={`M${cx},${cy - 9}l9,9l-9,9l-9,-9z`} />
                        <text x={cx + 13} y={cy + 4} className="bar-label">
                          {t.name}
                        </text>
                      </g>
                    );
                  }
                  const moveBy = dragging?.mode === 'move' ? dragging.delta : 0;
                  const growBy = dragging?.mode === 'resize' ? dragging.delta : 0;
                  const x = scale.x(t.start + moveBy);
                  const w = Math.max(4, (t.finish + 1 - t.start + growBy) * scale.px - 1);
                  const h = LANE_H - 4;
                  // segments as lighter and darker sections of the bar
                  const segs: React.ReactNode[] = [];
                  if (t.segments && t.segments.length > 1 && !dragging) {
                    let pt = cal.atOrAfter(t.start);
                    t.segments.forEach((sg, si) => {
                      const sx1 = si === 0 ? x : scale.x(cal.dayOf(pt));
                      pt += sg.duration;
                      const sx2 = si === t.segments!.length - 1 ? x + w : scale.x(cal.dayOf(pt));
                      if (sx2 <= sx1) return;
                      if (si % 2 === 1) segs.push(<rect key={sg.id} x={sx1} y={y} width={sx2 - sx1} height={h} className="seg-shade" pointerEvents="none" />);
                      if (si > 0) segs.push(<line key={`l${sg.id}`} x1={sx1} x2={sx1} y1={y} y2={y + h} className="seg-line" />);
                      if (sx2 - sx1 > 46) {
                        segs.push(
                          <text key={`t${sg.id}`} x={sx1 + 6} y={y + h - 4} className="seg-label" fill={textOn(color)} pointerEvents="none">
                            {sg.name.length * 5.2 > sx2 - sx1 - 10 ? `${sg.name.slice(0, Math.max(1, Math.floor((sx2 - sx1 - 16) / 5.2)))}…` : sg.name}
                          </text>,
                        );
                      }
                    });
                  }
                  const hasSegs = segs.length > 0;
                  const maxChars = Math.floor((w - 12) / 6.4);
                  const label = t.name.length > maxChars ? (maxChars >= 3 ? `${t.name.slice(0, maxChars - 1)}…` : '') : t.name;
                  return (
                    <g key={t.id} className={`bar lane-bar${selected ? ' selected' : ''}${t.inactive ? ' inactive' : ''}`} onContextMenu={menu} onDoubleClick={open}>
                      <title>{tip}</title>
                      <rect x={x} y={y} width={w} height={h} rx={4} fill={color} className="bar-body" onPointerDown={(e) => begin(e, t.id, 'move', { vertical: canRegroup })} />
                      {segs}
                      {t.percent > 0 && <rect x={x} y={y + h - 3} width={w * (t.percent / 100)} height={3} className="progress" pointerEvents="none" />}
                      <text x={x + 6} y={hasSegs ? y + 10 : y + h / 2 + 4} className={hasSegs ? 'lane-text small' : 'lane-text'} fill={textOn(color)} pointerEvents="none">
                        {dragging ? fmt(dragging.mode === 'move' ? t.start + moveBy : t.finish + growBy) : label}
                      </text>
                      <rect x={x + w - 5} y={y} width={7} height={h} className="resize-handle" onPointerDown={(e) => begin(e, t.id, 'resize')} />
                    </g>
                  );
                }),
              )}
            </g>
          ))}
          <g className="links" pointerEvents="none">
            {links}
          </g>
        </svg>
      </div>
    </div>
  );
}
