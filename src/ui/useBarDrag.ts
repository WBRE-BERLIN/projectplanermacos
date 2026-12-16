import { useRef, useState } from 'react';

export interface BarDrag {
  id: number;
  mode: 'move' | 'resize';
  /** Whole days moved so far. */
  delta: number;
}

/**
 * Dragging a bar to move it, or its right edge to change the duration.
 * A press without movement counts as a click.
 */
export function useBarDrag(px: number, onDrop: (d: BarDrag) => void, onClick: (id: number, e: PointerEvent) => void) {
  const [drag, setDrag] = useState<BarDrag | null>(null);
  const latest = useRef<BarDrag | null>(null);

  const begin = (e: React.PointerEvent, id: number, mode: 'move' | 'resize', draggable = true) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const x0 = e.clientX;
    let moved = false;
    const onMove = (ev: PointerEvent) => {
      if (!draggable) return;
      const dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 4) return;
      moved = true;
      latest.current = { id, mode, delta: Math.round(dx / px) };
      setDrag(latest.current);
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const d = latest.current;
      latest.current = null;
      setDrag(null);
      if (!moved) onClick(id, ev);
      else if (d && d.delta !== 0) onDrop(d);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return { drag, begin };
}
