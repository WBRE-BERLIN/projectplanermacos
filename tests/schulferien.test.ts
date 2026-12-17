import { describe, expect, it } from 'vitest';
import { BUNDESLAENDER } from '../src/core/calendar';
import { day } from '../src/core/dates';
import { schulferien, schulferienBis } from '../src/core/schulferien';

describe('Schulferien', () => {
  it('has holidays for every Bundesland through summer 2030', () => {
    for (const land of Object.keys(BUNDESLAENDER)) {
      for (let y = 2026; y <= 2030; y++) {
        const summer = schulferien(land, day(y, 6, 1), day(y, 9, 30)).filter((f) => f.name === 'Sommerferien');
        expect(summer.length, `${land} ${y}`).toBe(1);
        expect(summer[0].to - summer[0].from, `${land} ${y}`).toBeGreaterThan(35);
      }
      expect(schulferienBis(land)!).toBeGreaterThanOrEqual(day(2030, 8, 1));
    }
  });
  it('returns only what touches the span, sorted and without overlaps', () => {
    const be = schulferien('BE', day(2027, 1, 1), day(2027, 12, 31));
    expect(be.find((f) => f.name === 'Sommerferien')).toEqual({ name: 'Sommerferien', from: day(2027, 7, 1), to: day(2027, 8, 14) });
    for (const land of Object.keys(BUNDESLAENDER)) {
      const all = schulferien(land, day(2026, 1, 1), day(2031, 1, 31));
      for (let i = 1; i < all.length; i++) expect(all[i].from, `${land} ${all[i].name}`).toBeGreaterThan(all[i - 1].to);
    }
    expect(schulferien('BE', day(2027, 9, 1), day(2027, 9, 30))).toEqual([]);
    expect(schulferien('XX', 0, 99999)).toEqual([]);
  });
});
