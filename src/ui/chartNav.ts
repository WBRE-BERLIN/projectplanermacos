import { useEffect, useLayoutEffect, useRef } from 'react';
import { getState, set } from '../store';
import { firstDay, type Scale } from './timescale';

export const ZOOM_MIN = 0.4;
export const ZOOM_MAX = 60;
export const zoomClamp = (px: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(px * 100) / 100));

/** The day that keeps its place on screen through the next change of zoom, and where on screen that is (px from the chart's left edge). */
let anchor: { day: number; offset: number } | null = null;

/** Changes the width of a day. Without `at` the middle of the chart stays where it is. */
export function zoomTo(px: number, at?: { day: number; offset: number }) {
  const next = zoomClamp(px);
  if (next === getState().zoom) return;
  anchor = at ?? null;
  set({ zoom: next });
}

/** How much one wheel event changes the zoom; a pinch on a trackpad arrives as Ctrl + wheel with small deltas. */
export function wheelFactor(deltaY: number, deltaMode: number): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 100 : deltaY;
  // one notch of a mouse wheel is a third at most, so the plan never jumps
  return Math.exp(-Math.max(-30, Math.min(30, px)) / 100);
}

const GESTURES = ['gesturestart', 'gesturechange', 'gestureend'];

/** Things a press on which is not a press on the empty chart. */
const BUSY = '.bar, .link, .drawing-item, .draw-catch, .time-head, .lane-head, .lane-labels, button, input, select';

/**
 * Moving around in a chart, the same in every view that has a time axis:
 * Ctrl/⌘ + wheel or a pinch zooms around the pointer, dragging the empty chart moves it,
 * as does dragging anywhere with the space bar held or with the middle button.
 * `side` is the width of what sticks to the left edge inside the scroller (lane labels).
 */
export function useChartNav(ref: React.RefObject<HTMLDivElement | null>, scale: Scale, side = 0) {
  const live = useRef(scale);
  const prev = useRef<{ scale: Scale; loaded: number } | null>(null);
  const loaded = getState().loaded;

  // keep the place on screen when the scale changes
  useLayoutEffect(() => {
    const el = ref.current;
    const before = prev.current;
    prev.current = { scale, loaded };
    live.current = scale;
    if (!el) return;
    if (!before || before.loaded !== loaded) {
      // a new plan: begin where it begins
      el.scrollLeft = Math.max(0, scale.x(firstDay(getState().project)) - 30);
      anchor = null;
      return;
    }
    if (before.scale === scale) return;
    const view = el.clientWidth - side;
    const a = before.scale.px !== scale.px ? (anchor ?? { day: before.scale.day(el.scrollLeft + view / 2), offset: view / 2 }) : { day: before.scale.day(el.scrollLeft), offset: 0 };
    anchor = null;
    el.scrollLeft = Math.max(0, scale.x(a.day) - a.offset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scale, loaded]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let space = false;
    let spaceUsed = false;
    let pending = 1;
    let at: { day: number; offset: number } | null = null;
    let frame = 0;
    let hold: { day: number; offset: number; x: number; time: number } | null = null;

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const offset = Math.max(0, e.clientX - rect.left - side);
      // one anchor for the whole gesture: taking it anew from the rounded scroll position at every step would let the plan creep
      if (!hold || e.timeStamp - hold.time > 250 || Math.abs(hold.x - e.clientX) > 2) hold = { day: live.current.day(el.scrollLeft + offset), offset, x: e.clientX, time: 0 };
      hold.time = e.timeStamp;
      at = hold;
      pending *= wheelFactor(e.deltaY, e.deltaMode);
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const target = at;
        const factor = pending;
        at = null;
        pending = 1;
        if (target) zoomTo(getState().zoom * factor, target);
      });
    };

    // Safari's engine, and so the Mac app, reports a pinch as gesture events instead of Ctrl + wheel
    let pinch: { zoom: number; day: number; offset: number } | null = null;
    const onGesture = (ev: Event) => {
      const e = ev as Event & { scale: number; clientX: number };
      e.preventDefault();
      if (e.type === 'gesturestart') {
        const offset = Math.max(0, e.clientX - el.getBoundingClientRect().left - side);
        pinch = { zoom: getState().zoom, day: live.current.day(el.scrollLeft + offset), offset };
      } else if (e.type === 'gestureend') pinch = null;
      else if (pinch && e.scale > 0) zoomTo(pinch.zoom * e.scale, pinch);
    };

    const typing = (t: EventTarget | null) => {
      const n = t as HTMLElement | null;
      return !!n && (n.tagName === 'INPUT' || n.tagName === 'TEXTAREA' || n.tagName === 'SELECT' || n.isContentEditable);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || typing(e.target) || getState().dialog) return;
      // a button that has the focus must not be pressed by the space bar that just moved the plan
      if (e.type === 'keyup' && spaceUsed) e.preventDefault();
      if (e.type === 'keyup') spaceUsed = false;
      space = e.type === 'keydown';
      // a pressed space bar would also scroll the page
      if (space && !(e.target as Element | null)?.closest?.('button, a, summary')) e.preventDefault();
      el.classList.toggle('pan-ready', space);
    };
    const onBlur = () => {
      space = false;
      el.classList.remove('pan-ready');
    };

    const onDown = (e: PointerEvent) => {
      const forced = e.button === 1 || (space && e.button === 0);
      const target = e.target as Element;
      if (!forced && (e.button !== 0 || getState().draw || target.closest(BUSY) || !target.closest('svg.chart'))) return;
      if (forced) {
        // before a bar under the pointer begins its own drag
        e.preventDefault();
        e.stopPropagation();
      }
      const x0 = e.clientX;
      const y0 = e.clientY;
      const left = el.scrollLeft;
      const top = el.scrollTop;
      let moved = false;
      const onMove = (ev: PointerEvent) => {
        // the button was let go where we could not see it, e.g. over a context menu
        if (!ev.buttons) return onUp();
        const dx = ev.clientX - x0;
        const dy = ev.clientY - y0;
        if (!moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
        moved = true;
        if (space) spaceUsed = true;
        el.classList.add('panning');
        el.scrollLeft = left - dx;
        el.scrollTop = top - dy;
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        el.classList.remove('panning');
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', onDown, true);
    for (const g of GESTURES) el.addEventListener(g, onGesture);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('blur', onBlur);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onDown, true);
      for (const g of GESTURES) el.removeEventListener(g, onGesture);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', onBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [side]);
}
