import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { set, useApp, type MenuItem } from '../store';

function List({ items, x, y, close }: { items: MenuItem[]; x: number; y: number; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  const [sub, setSub] = useState<{ items: MenuItem[]; x: number; y: number } | null>(null);
  // keep the menu inside the window
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ x: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)), y: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) });
  }, [x, y]);
  return (
    <>
      <div className="menu" ref={ref} style={{ left: pos.x, top: pos.y }} role="menu">
        {items.map((it, i) =>
          it.label === undefined ? (
            <div key={i} className="menu-sep" />
          ) : (
            <button
              key={i}
              role="menuitem"
              disabled={it.disabled || (it.items !== undefined && it.items.length === 0)}
              onMouseEnter={(e) => {
                if (!it.items) return setSub(null);
                const r = e.currentTarget.getBoundingClientRect();
                setSub({ items: it.items, x: r.right - 2, y: r.top - 4 });
              }}
              onClick={() => {
                if (it.items) return;
                close();
                it.run?.();
              }}
            >
              <span>
                {it.checked !== undefined && <span className="menu-check">{it.checked ? '✓' : ''}</span>}
                {it.label}
              </span>
              <span className="menu-hint">{it.items ? '▸' : (it.hint ?? '')}</span>
            </button>
          ),
        )}
      </div>
      {sub && <List items={sub.items} x={sub.x} y={sub.y} close={close} />}
    </>
  );
}

/** The right-click menu. Closes on a click elsewhere, on Escape and on scrolling. */
export function ContextMenu() {
  const menu = useApp().menu;
  useEffect(() => {
    if (!menu) return;
    const close = () => set({ menu: null });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
    };
  }, [menu]);
  if (!menu) return null;
  const close = () => set({ menu: null });
  return (
    <div className="menu-layer" onMouseDown={(e) => e.target === e.currentTarget && close()} onContextMenu={(e) => { e.preventDefault(); close(); }}>
      <List items={menu.items} x={menu.x} y={menu.y} close={close} />
    </div>
  );
}
