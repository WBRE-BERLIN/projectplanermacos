import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { projectFinish, validSplits, workParts } from '../core/scheduler';
import { getCal, taskCal } from '../core/calendar';
import { fmt, fmtDuration, today } from '../core/dates';
import { setDurationByFinish, setStart } from '../core/ops';
import type { LinkType, Task } from '../core/types';
import { apply, getState, set, useApp } from '../store';
import { actions, taskMenu } from './actions';
import { buildRows } from './rows';
import { DrawingLayer } from './Drawings';
import { barTexts, barTextValue, kindColor, KIND_COLOR, rowHeight, shapeOf } from './format';
import { BLANK_ROWS, TaskGrid } from './TaskGrid';
import { firstDay, HEAD_H, makeScale, taskColor, textOn, TimeGrid, TimeHeader, type Scale } from './timescale';
import { useBarDrag } from './useBarDrag';

/** Rows drawn above and below the visible part. */
const OVERSCAN = 40;

interface Box {
  x1: number;
  x2: number;
  y: number;
}

/** Right-angled connector between two bars, with an arrow head at the successor. */
export function linkPath(a: Box, b: Box, type: LinkType, rowH = 30): { d: string; head: string } {
  const mid = a.y + (b.y > a.y ? rowH / 2 : -rowH / 2);
  const arrow = (x: number, y: number, dir: 'r' | 'l' | 'd' | 'u') => {
    const s = 4.5;
    if (dir === 'r') return `${x},${y} ${x - s * 1.6},${y - s} ${x - s * 1.6},${y + s}`;
    if (dir === 'l') return `${x},${y} ${x + s * 1.6},${y - s} ${x + s * 1.6},${y + s}`;
    if (dir === 'd') return `${x},${y} ${x - s},${y - s * 1.6} ${x + s},${y - s * 1.6}`;
    return `${x},${y} ${x - s},${y + s * 1.6} ${x + s},${y + s * 1.6}`;
  };
  if (type === 'FS') {
    // straight out, then down (or up) into the successor's start
    const ms = b.x2 - b.x1 === 14;
    const x = ms ? b.x1 + 7 : b.x1 + 5;
    if (x >= a.x2 - 1 && b.y !== a.y) {
      const down = b.y > a.y;
      const yEnd = b.y + (down ? -8 : 8);
      return { d: `M${a.x2},${a.y}H${x}V${yEnd}`, head: arrow(x, yEnd, down ? 'd' : 'u') };
    }
    return { d: `M${a.x2},${a.y}H${a.x2 + 8}V${mid}H${b.x1 - 10}V${b.y}H${b.x1}`, head: arrow(b.x1, b.y, 'r') };
  }
  if (type === 'SS') {
    const x = Math.min(a.x1, b.x1) - 10;
    return { d: `M${a.x1},${a.y}H${x}V${b.y}H${b.x1}`, head: arrow(b.x1, b.y, 'r') };
  }
  if (type === 'FF') {
    const x = Math.max(a.x2, b.x2) + 10;
    return { d: `M${a.x2},${a.y}H${x}V${b.y}H${b.x2}`, head: arrow(b.x2, b.y, 'l') };
  }
  return { d: `M${a.x1},${a.y}H${a.x1 - 8}V${mid}H${b.x2 + 10}V${b.y}H${b.x2}`, head: arrow(b.x2, b.y, 'l') };
}

/** A straight line from the predecessor's end (or start) to the successor's start (or end). */
export function straightLink(a: Box, b: Box, type: LinkType): { d: string; head: string } {
  const x1 = type === 'FS' || type === 'FF' ? a.x2 : a.x1;
  const x2 = type === 'FS' || type === 'SS' ? b.x1 : b.x2;
  const ang = Math.atan2(b.y - a.y, x2 - x1);
  const pt = (r: number, da: number) => `${(x2 - r * Math.cos(ang + da)).toFixed(1)},${(b.y - r * Math.sin(ang + da)).toFixed(1)}`;
  return { d: `M${x1},${a.y}L${x2},${b.y}`, head: `${x2},${b.y} ${pt(8, 0.5)} ${pt(8, -0.5)}` };
}

/** Start and end of a bar in days; hours are a share of the working day `win` (from, to in minutes). */
export function barSpan(t: Task, win: [number, number]): [number, number] {
  const f = (time: number | undefined, fallback: number) => (time === undefined ? fallback : Math.min(1, Math.max(0, (time - win[0]) / (win[1] - win[0]))));
  return [t.start + f(t.startTime, 0), t.finish + f(t.finishTime, 1)];
}

function barBox(t: Task, s: Scale, row: number, win: [number, number], rowH: number): Box {
  const y = row * rowH + rowH / 2;
  if (!t.summary && t.duration === 0) {
    const cx = s.x(t.msEnd ? t.start + 1 : t.start);
    return { x1: cx - 7, x2: cx + 7, y };
  }
  const [a, b] = barSpan(t, win);
  return { x1: s.x(a), x2: s.x(b), y };
}

const PATH = { pred: '#e2b93b', driving: '#e8833a', succ: '#c39be6', driven: '#7d3fbf' };

export function GanttView() {
  const app = useApp();
  const p = app.project;
  const cal = useMemo(() => getCal(p.calendar), [p.calendar]);
  const hours = useMemo<[number, number]>(() => [cal.dayStart, cal.dayEnd], [cal]);
  const rows = useMemo(
    () => buildRows(p, { filter: app.filter, group: app.group, sort: app.sort, projectSummary: app.projectSummary, highlight: app.highlight, colFilters: app.colFilters, customFilters: app.customFilters }),
    [p, app.filter, app.group, app.sort, app.projectSummary, app.highlight, app.colFilters, app.customFilters],
  );
  const compare = app.compareId === undefined ? undefined : p.terminstaende.find((t) => t.id === app.compareId);
  const compareMap = useMemo(() => new Map((compare?.tasks ?? []).map((t) => [t.id, t])), [compare]);
  const F = p.format ?? {};
  const ROW_H = rowHeight(p);
  const scale = useMemo(() => makeScale(p, app.zoom, compare?.tasks, F.hideNonWorking ? cal : undefined), [p, app.zoom, compare, F.hideNonWorking, cal]);
  /** A day moved by `delta` days of the scale: working days when the free ones are hidden. */
  const shift = (d: number, delta: number) => (scale.compressed && delta ? Math.floor(scale.day(scale.x(d) + delta * scale.px + 0.01)) : d + delta);
  const span = (a: number, b: number) => scale.x(b) - scale.x(a);
  const chartRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [gridW, setGridW] = useState(800);
  const height = (rows.length + BLANK_ROWS) * ROW_H;
  // "Vorgangspfad": what leads to the selected task and what follows from it
  const pathColor = useMemo(() => {
    const m = new Map<number, string>();
    const own = app.path && app.selection.length === 1 ? p.tasks.find((t) => t.id === app.selection[0]) : undefined;
    if (!own) return m;
    const byId = new Map(p.tasks.map((t) => [t.id, t]));
    const succs = new Map<number, Task[]>();
    for (const t of p.tasks) for (const l of t.preds) succs.set(l.pred, [...(succs.get(l.pred) ?? []), t]);
    const walk = (from: Task, next: (t: Task) => Task[], color: string) => {
      const todo = [...next(from)];
      const seen = new Set<number>();
      while (todo.length) {
        const t = todo.pop()!;
        if (seen.has(t.id) || t.id === own.id) continue;
        seen.add(t.id);
        m.set(t.id, color);
        todo.push(...next(t));
      }
    };
    const some = (ids: number[] | undefined) => (ids ?? []).map((id) => byId.get(id)).filter((t): t is Task => !!t);
    walk(own, (t) => some(t.preds.map((l) => l.pred)), PATH.pred);
    walk(own, (t) => succs.get(t.id) ?? [], PATH.succ);
    walk(own, (t) => some(t.drivers), PATH.driving);
    walk(own, (t) => (succs.get(t.id) ?? []).filter((x) => x.drivers?.includes(t.id)), PATH.driven);
    return m;
  }, [p, app.path, app.selection]);
  const status = p.statusDate ?? today();
  const rowOf = useMemo(() => {
    const m = new Map<number, number>();
    rows.forEach((r, i) => r.kind === 'task' && m.set(r.task.id, i));
    return m;
  }, [rows]);

  // "Zum Vorgang scrollen"
  useEffect(() => {
    const el = chartRef.current;
    const t = app.scrollTo && p.tasks.find((x) => x.id === app.scrollTo!.id);
    if (!el || !t) return;
    el.scrollLeft = Math.max(0, scale.x(t.start) - 60);
    const row = rowOf.get(t.id);
    if (row !== undefined) el.scrollTop = Math.max(0, row * ROW_H - 90);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.scrollTo]);

  // "Gehe zu" a date
  useEffect(() => {
    const el = chartRef.current;
    if (el && app.scrollDate) el.scrollLeft = Math.max(0, scale.x(app.scrollDate.day) - 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.scrollDate]);

  // scroll to the project start once, and again when the zoom changes
  useEffect(() => {
    const el = chartRef.current;
    if (el) el.scrollLeft = Math.max(0, scale.x(firstDay(p)) - 30);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.zoom, scale.origin]);

  // Only the rows near the visible part are drawn, so that large plans stay quick.
  const [win, setWin] = useState({ first: 0, last: 120 });
  const updateWin = useCallback(() => {
    const el = chartRef.current;
    if (!el) return;
    const first = Math.max(0, Math.floor(el.scrollTop / ROW_H) - OVERSCAN);
    const last = Math.ceil((el.scrollTop + el.clientHeight) / ROW_H) + OVERSCAN;
    // move the window only after a good part of the margin is used up
    setWin((w) => (Math.abs(w.first - first) >= OVERSCAN / 2 || Math.abs(w.last - last) >= OVERSCAN / 2 || (first === 0 && w.first !== 0) ? { first, last } : w));
  }, []);
  useEffect(() => {
    updateWin();
    window.addEventListener('resize', updateWin);
    return () => window.removeEventListener('resize', updateWin);
  }, [updateWin]);
  const onChartScroll = () => {
    if (gridRef.current && chartRef.current) gridRef.current.scrollTop = chartRef.current.scrollTop;
    updateWin();
  };
  const ensureRow = useCallback((row: number) => {
    const el = chartRef.current;
    if (!el) return;
    const top = row * ROW_H;
    const view = el.clientHeight - HEAD_H;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_H > el.scrollTop + view) el.scrollTop = top + ROW_H - view;
  }, []);

  const variance = (t: Task) => {
    const b = compareMap.get(t.id);
    if (!b) return undefined;
    return t.finish >= b.finish ? cal.workdaysBetween(b.finish + 1, t.finish) : -cal.workdaysBetween(t.finish + 1, b.finish);
  };

  const { drag, begin } = useBarDrag(
    scale.px,
    (d) => {
      const t = getState().project.tasks.find((x) => x.id === d.id);
      if (!t) return;
      if (d.mode === 'link') {
        // dropped on another row: that task becomes the successor
        const rect = svgRef.current?.getBoundingClientRect();
        const target = rect && rows[Math.floor((d.y - rect.top) / ROW_H)];
        if (target?.kind === 'task' && target.task.id !== d.id) actions.link2(d.id, target.task.id);
      } else if (d.mode === 'move') apply((proj) => setStart(proj, d.id, shift(t.start, d.delta)));
      else apply((proj) => setDurationByFinish(proj, d.id, shift(t.finish, d.delta)));
    },
    (id, e) => {
      const sel = getState().selection;
      if (e.metaKey || e.ctrlKey) set({ selection: sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id] });
      else set({ selection: [id] });
    },
  );

  const startSplit = (e: React.PointerEvent) => {
    const x0 = e.clientX;
    const w0 = gridW;
    const onMove = (ev: PointerEvent) => setGridW(Math.min(Math.max(w0 + ev.clientX - x0, 160), window.innerWidth - 160));
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const bars: React.ReactNode[] = [];
  const links: React.ReactNode[] = [];
  const openMenu = (e: React.MouseEvent, id: number) => {
    e.preventDefault();
    e.stopPropagation();
    if (!getState().selection.includes(id)) set({ selection: [id] });
    set({ menu: { x: e.clientX, y: e.clientY, items: taskMenu() } });
  };
  const linkStyle = F.links ?? 'angled';
  const critColor = kindColor(p, 'critical') ?? KIND_COLOR.critical;
  const hatches = new Set<string>();
  const addLinks = (t: Task, row: number) => {
    if (linkStyle === 'none') return;
    for (const l of t.preds) {
      const pr = rowOf.get(l.pred);
      // a link is drawn when any part of it can be in view
      if (pr === undefined || Math.max(row, pr) < win.first || Math.min(row, pr) > win.last) continue;
      const pt = p.tasks.find((x) => x.id === l.pred);
      if (!pt) continue;
      const { d, head } = (linkStyle === 'straight' ? straightLink : linkPath)(barBox(pt, scale, pr, hours, ROW_H), barBox(t, scale, row, hours, ROW_H), l.type, ROW_H);
      const c = app.showCritical && t.critical && pt.critical;
      links.push(
        <g key={`${l.pred}-${t.id}`} className={`link${c ? ' crit' : ''}${t.inactive || pt.inactive ? ' inactive' : ''}`} onDoubleClick={() => set({ dialog: { type: 'link', pred: l.pred, succ: t.id } })}>
          <title>{`${pt.name} → ${t.name}\nDoppelklick: Verknüpfung bearbeiten`}</title>
          <path d={d} className="hit" />
          <path d={d} />
          <polygon points={head} />
        </g>,
      );
    }
  };
  rows.forEach((r, row) => {
    const top = row * ROW_H;
    if (row < win.first || row > win.last) {
      if (r.kind === 'task') addLinks(r.task, row);
      return;
    }
    if (r.kind === 'group') {
      bars.push(<rect key={`g${r.key}`} x={0} y={top} width={scale.width} height={ROW_H} className="group-band" />);
      return;
    }
    if (r.kind === 'project') {
      const x1 = scale.x(firstDay(p));
      const x2 = scale.x(projectFinish(p) + 1);
      const y = top + 9;
      bars.push(
        <g key="project" className="bar summary-bar project-bar">
          <title>{p.name}</title>
          <path d={`M${x1},${y}H${x2}V${y + 11}L${x2 - 6},${y + 6}H${x1 + 6}L${x1},${y + 11}Z`} />
        </g>,
      );
      return;
    }
    const t = r.task;
    const selected = app.selection.includes(t.id);
    const crit = app.showCritical && t.critical;
    const onPath = pathColor.get(t.id);
    const dragging = drag?.id === t.id && drag.mode !== 'link' ? drag : null;
    const off = t.inactive ? ' inactive' : '';
    const base = compareMap.get(t.id);
    const ms = !t.summary && t.duration === 0;
    const texts = barTexts(p, t);
    const text = (pos: keyof typeof texts) => barTextValue(p, t, texts[pos]);
    // room for texts above and below, and for the bar of the Terminstand
    const padTop = texts.top ? 11 : 0;
    const padBot = (texts.bottom ? 11 : 0) + (compare ? 9 : 0);
    const avail = ROW_H - padTop - padBot;
    const fullH = Math.max(5, Math.min(Math.round(ROW_H * 0.47), avail - (compare ? 4 : 6)));
    const mid = top + padTop + avail / 2;
    const shape = t.summary || ms ? 'bar' : shapeOf(p, t, !!crit);
    const barH = shape === 'thin' ? Math.max(4, Math.round(fullH / 2)) : fullH;
    const barY = mid - barH / 2;
    const tip = `${t.name}\n${fmt(t.start)} – ${fmt(t.finish)} · ${fmtDuration(t.duration, !!t.elapsed && !t.summary, !!t.estimated && !t.summary, t.summary ? undefined : t.durUnit, taskCal(p, t).perDay)}${t.vertrag ? `\n${t.vertrag === 'strafe' ? 'Vertragstermin mit Vertragsstrafe' : 'Vertragstermin'}` : ''}${t.warn ? `\n⚠ ${t.warn}` : ''}${t.gewerk ? `\nGewerk: ${t.gewerk}` : ''}${t.slack !== undefined && !t.summary ? `\nGesamtpuffer: ${t.slack}t` : ''}`;
    // left and right edge of what is drawn, for the texts beside it
    let edge: [number, number] = [0, 0];

    if (r.hit) bars.push(<rect key={`h${t.id}`} x={0} y={top} width={scale.width} height={ROW_H} className="row-hl" />);
    if (selected) bars.push(<rect key={`s${t.id}`} x={0} y={top} width={scale.width} height={ROW_H} className="row-sel" />);

    if (base) {
      // the saved Terminstand as a thin grey bar below
      const by = top + ROW_H - (texts.bottom ? 11 : 0) - 10;
      if (!base.summary && base.duration === 0) {
        const cx = scale.x(base.msEnd ? base.start + 1 : base.start);
        bars.push(<path key={`b${t.id}`} d={`M${cx},${by - 3}l5,5l-5,5l-5,-5z`} className="baseline-ms" />);
      } else {
        bars.push(<rect key={`b${t.id}`} x={scale.x(base.start)} y={by} width={Math.max(2, span(base.start, base.finish + 1))} height={5} rx={2} className="baseline" />);
      }
    }

    if (t.summary) {
      const x1 = scale.x(t.start);
      const x2 = scale.x(t.finish + 1);
      const y = mid - 6;
      const fill = t.bar?.color ?? (crit ? undefined : kindColor(p, 'summary'));
      edge = [x1, x2];
      bars.push(
        <g key={t.id} className={`bar summary-bar${crit ? ' crit' : ''}${off}`} onPointerDown={(e) => begin(e, t.id, 'move', { draggable: false, linkable: true })} onContextMenu={(e) => openMenu(e, t.id)} onDoubleClick={() => set({ dialog: { type: 'task', id: t.id } })}>
          <title>{tip}</title>
          <path d={`M${x1},${y}H${x2}V${y + 11}L${x2 - 6},${y + 6}H${x1 + 6}L${x1},${y + 11}Z`} style={fill ? { fill } : undefined} />
          {t.percent > 0 && F.show?.progress !== false && <rect x={x1 + 6} y={y + 2} width={Math.max(0, (x2 - x1 - 12) * (t.percent / 100))} height={2} className="summary-progress" />}
        </g>,
      );
    } else if (ms) {
      const cx = scale.x(shift(t.msEnd ? t.start + 1 : t.start, dragging ? dragging.delta : 0));
      const cy = mid;
      const r8 = Math.min(8, Math.max(5, fullH / 2 + 1));
      const fill = onPath ?? t.bar?.color ?? (crit ? critColor : kindColor(p, 'milestone'));
      edge = [cx - r8, cx + r8];
      bars.push(
        <g key={t.id} className={`bar milestone${crit ? ' crit' : ''}${selected ? ' selected' : ''}${off}`} onPointerDown={(e) => begin(e, t.id, 'move', { linkable: true })} onContextMenu={(e) => openMenu(e, t.id)} onDoubleClick={() => set({ dialog: { type: 'task', id: t.id } })}>
          <title>{tip}</title>
          <path d={`M${cx},${cy - r8}l${r8},${r8}l${-r8},${r8}l${-r8},${-r8}z`} style={fill ? { fill } : undefined} />
          {!t.bar?.texts && !F.texts && (
            <text x={cx + 13} y={cy + 4} className="bar-label">
              {fmt(shift(t.start, dragging ? dragging.delta : 0)).slice(3, 9)}
            </text>
          )}
        </g>,
      );
    } else {
      const moveBy = dragging?.mode === 'move' ? dragging.delta : 0;
      const growBy = dragging?.mode === 'resize' ? dragging.delta : 0;
      const [from, to] = barSpan(t, hours);
      const x = scale.x(moveBy ? shift(t.start, moveBy) + (from - t.start) : from);
      const w = Math.max(3, moveBy ? span(from, to) : scale.x(growBy ? shift(t.finish, growBy) + (to - t.finish) : to) - x);
      const color = onPath ?? t.bar?.color ?? (crit ? critColor : (t.manual ? kindColor(p, 'manual') : undefined) ?? taskColor(t, p, app.colorBy));
      if (shape === 'hatch') hatches.add(color);
      const fill = shape === 'hatch' ? `url(#hatch-${color.replace(/[^0-9a-zA-Z]/g, '')})` : shape === 'frame' ? 'var(--panel)' : color;
      const body = shape === 'frame' || shape === 'hatch' ? { stroke: color, strokeWidth: 1.6 } : undefined;
      edge = [x, x + w];
      // an interrupted task is drawn as its working stretches, joined by a dotted line
      const parts = validSplits(t).length && dragging?.mode !== 'resize' ? workParts(t, taskCal(p, t)) : null;
      // segment boundaries inside the bar, by working days
      const seg: React.ReactNode[] = [];
      if (t.segments && t.segments.length > 1 && !dragging && !parts) {
        let pt = cal.atOrAfter(t.start);
        t.segments.slice(0, -1).forEach((sg) => {
          pt += sg.duration;
          const sx = scale.x(cal.dayOf(pt));
          if (sx > x + 1 && sx < x + w - 1) seg.push(<line key={sg.id} x1={sx} x2={sx} y1={barY} y2={barY + barH} className="seg-line" />);
        });
      }
      // total slack as a thin line behind the bar
      if (F.show?.slack && !dragging && t.slack !== undefined && t.slack > 0 && t.percent < 100) {
        const sx = scale.x(taskCal(p, t).add(t.finish + 1, Math.ceil(t.slack)));
        if (sx > x + w) bars.push(<rect key={`sl${t.id}`} x={x + w} y={mid - 1.5} width={sx - x - w} height={3} className="slack-bar" style={{ fill: kindColor(p, 'slack') }}><title>{`Gesamtpuffer: ${t.slack}t`}</title></rect>);
      }
      const inside = text('inside');
      bars.push(
        <g key={t.id} className={`bar task-bar${selected ? ' selected' : ''}${t.manual ? ' manual' : ''}${off}`} onContextMenu={(e) => openMenu(e, t.id)} onDoubleClick={() => set({ dialog: { type: 'task', id: t.id } })}>
          <title>{tip}</title>
          {parts ? (
            <>
              <line x1={x} x2={x + w} y1={barY + barH / 2} y2={barY + barH / 2} className="split-line" stroke={color} />
              <rect x={x} y={barY} width={w} height={barH} className="split-hit" onPointerDown={(e) => begin(e, t.id, 'move', { linkable: true })} />
              {parts.map((part, i) => (
                <rect key={i} x={scale.x(shift(part.start, moveBy))} y={barY} width={Math.max(3, span(part.start, part.finish + 1))} height={barH} rx={3} fill={fill} style={body} className="bar-body" onPointerDown={(e) => begin(e, t.id, 'move', { linkable: true })} />
              ))}
            </>
          ) : (
            <rect x={x} y={barY} width={w} height={barH} rx={shape === 'thin' ? 2 : 3} fill={fill} style={body} className="bar-body" onPointerDown={(e) => begin(e, t.id, 'move', { linkable: true })} />
          )}
          {t.percent > 0 && !parts && F.show?.progress !== false && <rect x={x} y={barY + barH / 2 - 2} width={w * (t.percent / 100)} height={Math.min(4, barH)} className={`progress${shape === 'frame' || shape === 'hatch' ? ' on-light' : ''}`} style={shape === 'frame' || shape === 'hatch' ? { fill: color } : undefined} pointerEvents="none" />}
          {seg}
          {inside && shape === 'bar' && !parts && inside.length * 6.2 + 8 < w && (
            <text x={x + 5} y={barY + barH / 2 + 3.5} className="bar-label inside" style={{ fill: textOn(color) }}>
              {inside}
            </text>
          )}
          <rect x={x + w - 5} y={barY} width={7} height={barH} className="resize-handle" onPointerDown={(e) => begin(e, t.id, 'resize')} />
          {dragging && (
            <text x={x + w + 8} y={mid + 4} className="bar-label drag-label">
              {dragging.mode === 'move' ? fmt(shift(t.start, moveBy)) : fmt(shift(t.finish, growBy))}
            </text>
          )}
        </g>,
      );
    }
    if (t.deadline !== undefined && !t.summary && (ms ? !!F.show?.deadlines : F.show?.deadlines !== false)) {
      const dx = scale.x(t.deadline + 1);
      const missed = t.finish > t.deadline;
      bars.push(<path key={`d${t.id}`} d={`M${dx - 5},${mid - 9}h10l-5,7z`} className={missed ? 'deadline missed' : 'deadline'} style={missed ? undefined : { fill: kindColor(p, 'deadline') }}><title>{`Stichtag ${fmt(t.deadline)}`}</title></path>);
    }

    // texts around the bar
    const mark = t.vertrag ? 12 : 0;
    if (!dragging && scale.px >= 2) {
      const custom = !!(t.bar?.texts ?? F.texts);
      const right = ms && !custom ? '' : text('right');
      const left = text('left');
      const above = text('top');
      const below = text('bottom');
      if (right) bars.push(<text key={`tr${t.id}`} x={edge[1] + 8 + mark} y={mid + 4} className="bar-label">{right}</text>);
      if (left) bars.push(<text key={`tl${t.id}`} x={edge[0] - 6} y={mid + 4} textAnchor="end" className="bar-label">{left}</text>);
      if (above) bars.push(<text key={`tt${t.id}`} x={edge[0]} y={barY - 3} className="bar-label small">{above}</text>);
      if (below) bars.push(<text key={`tb${t.id}`} x={edge[0]} y={barY + barH + 10} className="bar-label small">{below}</text>);
    }

    if (t.vertrag) {
      const vx = edge[1] + (ms && !(t.bar?.texts ?? F.texts) ? 49 : 4);
      bars.push(
        <text key={`v${t.id}`} x={vx} y={mid - 2} className={`vertrag-mark${t.vertrag === 'strafe' ? ' strafe' : ''}`}>
          §<title>{t.vertrag === 'strafe' ? 'Vertragstermin mit Vertragsstrafe' : 'Vertragstermin'}</title>
        </text>,
      );
    }
    addLinks(t, row);
  });

  // progress line: from the status date to where each task really stands
  let progress: React.ReactNode = null;
  if (app.progressLine) {
    const sx = scale.x(status + 1);
    const pts: string[] = [`${sx},${Math.max(0, win.first) * ROW_H}`];
    rows.forEach((r, row) => {
      if (row < win.first || row > win.last || r.kind !== 'task') return;
      const t = r.task;
      const top = row * ROW_H;
      let px = sx;
      if (!t.summary && !t.inactive && t.duration > 0 && t.percent < 100 && (t.percent > 0 || t.start <= status)) px = scale.x(t.start) + span(t.start, t.finish + 1) * (t.percent / 100);
      if (px !== sx) pts.push(`${sx},${top + 2}`, `${px},${top + ROW_H / 2}`, `${sx},${top + ROW_H - 2}`);
    });
    pts.push(`${sx},${Math.min(rows.length, win.last + 1) * ROW_H}`);
    progress = <polyline points={pts.join(' ')} className="progress-line" />;
  }
  const statusLine = p.statusDate !== undefined ? <line x1={scale.x(status + 1)} x2={scale.x(status + 1)} y1={0} y2={height} className="status-line"><title>{`Statusdatum ${fmt(status)}`}</title></line> : null;

  // while a link is being dragged: a line from the source bar to the pointer
  let linkLine: React.ReactNode = null;
  if (drag?.mode === 'link') {
    const rect = svgRef.current?.getBoundingClientRect();
    const from = rowOf.get(drag.id);
    const src = p.tasks.find((x) => x.id === drag.id);
    if (rect && from !== undefined && src) {
      const row = Math.floor((drag.y - rect.top) / ROW_H);
      const over = rows[row];
      linkLine = (
        <g pointerEvents="none">
          {over?.kind === 'task' && over.task.id !== drag.id && <rect x={0} y={row * ROW_H} width={scale.width} height={ROW_H} className="link-target" />}
          <line x1={scale.x(src.finish + 1)} y1={from * ROW_H + ROW_H / 2} x2={drag.x - rect.left} y2={drag.y - rect.top} className="link-drag" />
        </g>
      );
    }
  }

  const grid = F.grid ?? {};
  return (
    <div className="gantt-view" style={{ ['--row-h' as string]: `${ROW_H}px`, ['--row-font' as string]: `${F.fontSize ?? 13}px` }}>
      <div className="grid-pane" style={{ width: gridW }}>
        <div className="grid-scroll" ref={gridRef} onWheel={(e) => { if (chartRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) chartRef.current.scrollTop += e.deltaY; }}>
          <TaskGrid rows={rows} range={win} ensureRow={ensureRow} variance={variance} base={(t) => compareMap.get(t.id)} />
        </div>
      </div>
      <div className="splitter" onPointerDown={startSplit} />
      <div className="chart-pane" ref={chartRef} onScroll={onChartScroll}>
        <TimeHeader scale={scale} cal={cal} tiers={F.tiers} />
        <svg ref={svgRef} width={scale.width} height={height} className={`chart${app.draw ? ' drawing' : ''}`} onPointerDown={() => set({ selection: [], drawingSel: null })}>
          <defs>
            {[...hatches].map((c) => (
              <pattern key={c} id={`hatch-${c.replace(/[^0-9a-zA-Z]/g, '')}`} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width={5} height={5} className="hatch-back" />
                <rect width={2.2} height={5} fill={c} />
              </pattern>
            ))}
          </defs>
          <TimeGrid scale={scale} cal={cal} height={height} options={{ noShade: F.noShade, vertical: grid.vertical, today: grid.today }} />
          {grid.rows !== false && rows.map((_, r) => (r < win.first || r > win.last ? null : <line key={r} x1={0} x2={scale.width} y1={(r + 1) * ROW_H - 0.5} y2={(r + 1) * ROW_H - 0.5} className="rowline" />))}
          {statusLine}
          {bars}
          <g className="links">{links}</g>
          {progress}
          {linkLine}
          <DrawingLayer scale={scale} height={height} svgRef={svgRef} />
        </svg>
      </div>
    </div>
  );
}
