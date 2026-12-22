import { describe, expect, it } from 'vitest';
import { getCal } from '../src/core/calendar';
import { day } from '../src/core/dates';
import { hoaiTemplate } from '../src/core/templates';
import { barTexts, rowHeight, shapeOf, tidyFormat } from '../src/ui/format';
import { wheelFactor, zoomClamp, ZOOM_MAX, ZOOM_MIN } from '../src/ui/chartNav';
import { autoTiers, makeScale, taskColor } from '../src/ui/timescale';

describe('chart format', () => {
  const p = hoaiTemplate();
  const cal = getCal(p.calendar);

  it('keeps an untouched format out of the file', () => {
    expect(tidyFormat({})).toBeUndefined();
    expect(tidyFormat({ styles: { normal: {} }, show: { slack: undefined }, tiers: [] })).toBeUndefined();
    expect(tidyFormat({ show: { deadlines: false }, rowHeight: 36 })).toEqual({ show: { deadlines: false }, rowHeight: 36 });
  });

  it('limits the row height', () => {
    expect(rowHeight(p)).toBe(30);
    expect(rowHeight({ ...p, format: { rowHeight: 500 } })).toBe(60);
  });

  it('lets a bar of its own win over the chart', () => {
    const t = p.tasks.find((x) => !x.summary && x.duration > 0)!;
    const q = { ...p, format: { styles: { normal: { color: '#111111', shape: 'thin' as const } }, texts: { left: 'name' } } };
    expect(shapeOf(q, t, false)).toBe('thin');
    expect(barTexts(q, t)).toEqual({ left: 'name' });
    const own = { ...t, bar: { color: '#abcdef', shape: 'frame' as const, texts: {} } };
    expect(shapeOf(q, own, false)).toBe('frame');
    expect(taskColor(own, q, 'gewerk')).toBe('#abcdef');
    expect(barTexts(q, own)).toEqual({});
    expect(taskColor({ ...t, gewerk: undefined }, q, 'gewerk')).toBe('#111111');
  });

  it('hides free days: they take no room and px map back to working days', () => {
    const plain = makeScale(p, 10);
    const tight = makeScale(p, 10, [], cal);
    expect(tight.width).toBeLessThan(plain.width * 0.75);
    // a Saturday and the Monday after it share one position
    const sat = day(2027, 1, 9);
    expect(tight.x(sat)).toBe(tight.x(sat + 2));
    expect(tight.x(sat + 3) - tight.x(sat + 2)).toBe(10);
    // the middle of a working day comes back as that day
    const wed = day(2027, 1, 13);
    expect(Math.floor(tight.day(tight.x(wed) + 5))).toBe(wed);
    expect(Math.floor(plain.day(plain.x(wed) + 5))).toBe(wed);
  });

  it('chooses the rows of the time scale by zoom', () => {
    expect(autoTiers(24)).toEqual(['week', 'day']);
    expect(autoTiers(8)).toEqual(['month', 'week']);
    expect(autoTiers(1)).toEqual(['year', 'quarter']);
  });

  it('zooms gently and within limits', () => {
    expect(wheelFactor(-100, 0)).toBeCloseTo(Math.exp(0.3));
    expect(wheelFactor(3, 1)).toBeCloseTo(Math.exp(-0.3));
    expect(wheelFactor(2, 0)).toBeCloseTo(Math.exp(-0.02));
    expect(zoomClamp(1000)).toBe(ZOOM_MAX);
    expect(zoomClamp(0.001)).toBe(ZOOM_MIN);
  });
});
