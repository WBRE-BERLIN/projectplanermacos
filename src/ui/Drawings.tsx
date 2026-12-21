import { useEffect, useState } from 'react';
import type { Drawing, Project } from '../core/types';
import { apply, getState, set, useApp } from '../store';
import type { Scale } from './timescale';

export const DRAW_COLORS = ['#d64545', '#e3823a', '#c9a227', '#1f7a4d', '#2c6fbb', '#7d3fbf', '#6b7280'];

const change = (p: Project, id: number, patch: Partial<Drawing>): Project => ({ ...p, drawings: (p.drawings ?? []).map((d) => (d.id === id ? { ...d, ...patch } : d)) });

export function removeDrawing(id: number) {
  apply((p) => ({ ...p, drawings: (p.drawings ?? []).filter((d) => d.id !== id) }), { drawingSel: null });
}

export function setDrawing(id: number, patch: Partial<Drawing>) {
  apply((p) => change(p, id, patch));
}

export function editDrawingText(id: number) {
  const d = getState().project.drawings?.find((x) => x.id === id);
  if (!d || d.kind === 'arrow') return;
  set({
    dialog: {
      type: 'prompt',
      title: d.kind === 'text' ? 'Textfeld' : 'Markierung',
      label: 'Text',
      value: d.text ?? '',
      ok: (text) => {
        setDrawing(id, { text: text.trim() || undefined });
      },
    },
  });
}

/** What is drawn onto the chart, and the catching of the pointer while a drawing tool is on. */
export function DrawingLayer({ scale, height, svgRef }: { scale: Scale; height: number; svgRef: React.RefObject<SVGSVGElement | null> }) {
  const app = useApp();
  const list = app.project.drawings ?? [];
  const [fresh, setFresh] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [moving, setMoving] = useState<{ id: number; dx: number; dy: number } | null>(null);

  // Entf removes the selected drawing, Esc leaves the tool
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
      const s = getState();
      if (s.dialog) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && s.drawingSel !== null) {
        e.preventDefault();
        e.stopPropagation();
        removeDrawing(s.drawingSel);
      } else if (e.key === 'Escape' && (s.draw || s.drawingSel !== null)) set({ draw: null, drawingSel: null });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const startNew = (e: React.PointerEvent) => {
    if (e.button !== 0 || !app.draw) return;
    e.stopPropagation();
    const kind = app.draw;
    const a = local(e);
    let box = { x0: a.x, y0: a.y, x1: a.x, y1: a.y };
    setFresh(box);
    const onMove = (ev: PointerEvent) => {
      const b = local(ev);
      box = { ...box, x1: b.x, y1: b.y };
      setFresh(box);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setFresh(null);
      const arrow = kind === 'arrow';
      const small = Math.abs(box.x1 - box.x0) < 6 && Math.abs(box.y1 - box.y0) < 6;
      // a mere click gives a default size
      if (small) box = arrow ? { ...box, x1: box.x0 + 60, y1: box.y0 + 30 } : { ...box, x1: box.x0 + (kind === 'text' ? 140 : 120), y1: box.y0 + (kind === 'text' ? 24 : 60) };
      const xa = arrow ? box.x0 : Math.min(box.x0, box.x1);
      const xb = arrow ? box.x1 : Math.max(box.x0, box.x1);
      const ya = arrow ? box.y0 : Math.min(box.y0, box.y1);
      const yb = arrow ? box.y1 : Math.max(box.y0, box.y1);
      const day = scale.day(xa);
      let id = 0;
      apply(
        (p) => {
          id = Math.max(0, ...(p.drawings ?? []).map((d) => d.id)) + 1;
          const d: Drawing = { id, kind, day, y: Math.round(ya), w: scale.day(xb) - day, h: Math.round(yb - ya), color: arrow ? DRAW_COLORS[0] : kind === 'box' ? DRAW_COLORS[1] : undefined, text: kind === 'text' ? 'Text' : undefined };
          return { ...p, drawings: [...(p.drawings ?? []), d] };
        },
        { draw: null },
      );
      set({ drawingSel: id, selection: [] });
      if (kind === 'text') editDrawingText(id);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startMove = (e: React.PointerEvent, d: Drawing) => {
    if (e.button !== 0 || app.draw) return;
    e.stopPropagation();
    set({ drawingSel: d.id, selection: [] });
    const a = local(e);
    let m = { id: d.id, dx: 0, dy: 0 };
    const onMove = (ev: PointerEvent) => {
      const b = local(ev);
      m = { id: d.id, dx: b.x - a.x, dy: b.y - a.y };
      setMoving(m);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setMoving(null);
      if (Math.abs(m.dx) < 3 && Math.abs(m.dy) < 3) return;
      const x = scale.x(d.day) + m.dx;
      // keep the width in days as drawn
      setDrawing(d.id, { day: scale.day(Math.max(0, x)), y: Math.max(0, Math.round(d.y + m.dy)) });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <g className="drawings">
      {list.map((d) => {
        const mv = moving?.id === d.id ? moving : null;
        const x = scale.x(d.day) + (mv?.dx ?? 0);
        const y = d.y + (mv?.dy ?? 0);
        const w = scale.x(d.day + d.w) - scale.x(d.day);
        const sel = app.drawingSel === d.id;
        const color = d.color ?? 'var(--text-2)';
        const lines = (d.text ?? '').split('\n');
        const common = { className: `drawing-item${sel ? ' sel' : ''}`, onPointerDown: (e: React.PointerEvent) => startMove(e, d), onDoubleClick: () => editDrawingText(d.id) };
        if (d.kind === 'arrow') {
          const x2 = x + w;
          const y2 = y + d.h;
          const ang = Math.atan2(d.h, w);
          const pt = (da: number) => `${x2 - 11 * Math.cos(ang + da)},${y2 - 11 * Math.sin(ang + da)}`;
          return (
            <g key={d.id} {...common}>
              <line x1={x} y1={y} x2={x2} y2={y2} stroke="transparent" strokeWidth={10} />
              <line x1={x} y1={y} x2={x2} y2={y2} className="dr-line" stroke={color} />
              <polygon points={`${x2},${y2} ${pt(0.45)} ${pt(-0.45)}`} fill={color} />
              {sel && <rect x={Math.min(x, x2) - 4} y={Math.min(y, y2) - 4} width={Math.abs(w) + 8} height={Math.abs(d.h) + 8} className="dr-outline" />}
            </g>
          );
        }
        return (
          <g key={d.id} {...common}>
            <rect x={x} y={y} width={Math.max(8, w)} height={Math.max(8, d.h)} rx={3} className={d.kind === 'box' ? 'dr-box' : 'dr-textbox'} fill={d.kind === 'box' ? color : undefined} stroke={color} />
            {lines.map((line, i) => (
              <text key={i} x={x + 6} y={y + 16 + i * 15} style={d.kind === 'text' && d.color ? { fill: d.color } : undefined}>
                {line}
              </text>
            ))}
            {sel && <rect x={x - 3} y={y - 3} width={Math.max(8, w) + 6} height={Math.max(8, d.h) + 6} className="dr-outline" />}
          </g>
        );
      })}
      {app.draw && <rect x={0} y={0} width={scale.width} height={height} className="draw-catch" onPointerDown={startNew} />}
      {fresh &&
        (app.draw === 'arrow' ? (
          <line x1={fresh.x0} y1={fresh.y0} x2={fresh.x1} y2={fresh.y1} className="drawing-new" />
        ) : (
          <rect x={Math.min(fresh.x0, fresh.x1)} y={Math.min(fresh.y0, fresh.y1)} width={Math.abs(fresh.x1 - fresh.x0)} height={Math.abs(fresh.y1 - fresh.y0)} className="drawing-new" />
        ))}
    </g>
  );
}
