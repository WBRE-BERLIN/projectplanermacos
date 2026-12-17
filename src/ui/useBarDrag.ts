import { useRef, useState } from 'react';

export interface BarDrag {
  id: number;
  /** move the bar, change its length, or (dragging up or down) link it to another task */
  mode: 'move' | 'resize' | 'link';
  /** Whole days moved so far. */
  delta: number;
  /** Pointer position in the window, for the link line. */
  x: number;
  y: number;
}

interface Options {
  draggable?: boolean;
  /** Dragging mostly up or down starts a link instead of a move. */
  linkable?: boolean;
  /** Moving up or down counts as a move too (lane view: into another lane). */
  vertical?: boolean;
}

/**
 * Dragging a bar to move it, or its right edge to change the duration.
 * A press without movement counts as a click.
 */
export function useBarDrag(px: number, onDrop: (d: BarDrag) => void, onClick: (id: number, e: PointerEvent) => void) {
  const [drag, setDrag] = useState<BarDrag | null>(null);
  const latest = useRef<BarDrag | null>(null);

  const begin = (e: React.PointerEvent, id: number, mode: 'move' | 'resize', options: Options = {}) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const { draggable = true, linkable = false, vertical = false } = options;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    let current: BarDrag['mode'] = mode;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      const dy = ev.clientY - y0;
      if (!moved) {
        if (linkable && mode === 'move' && Math.abs(dy) > 7 && Math.abs(dy) > Math.abs(dx)) current = 'link';
        else if (!draggable || (Math.abs(dx) < 4 && !(vertical && Math.abs(dy) > 7))) return;
        moved = true;
      }
      latest.current = { id, mode: current, delta: Math.round(dx / px), x: ev.clientX, y: ev.clientY };
      setDrag(latest.current);
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const d = latest.current;
      latest.current = null;
      setDrag(null);
      if (!moved) onClick(id, ev);
      else if (d && (d.mode === 'link' || d.delta !== 0 || vertical)) onDrop(d);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return { drag, begin };
}
