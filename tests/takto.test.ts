import { describe, expect, it } from 'vitest';
import { getCal } from '../src/core/calendar';
import { day, toIso } from '../src/core/dates';
import { importMspdi } from '../src/core/mspdi';
import { blankTask, newProject } from '../src/core/ops';
import { endDay, schedule } from '../src/core/scheduler';
import { toTakto } from '../src/core/takto';
import type { Project, Task } from '../src/core/types';

const START = day(2027, 3, 1); // a Monday
const plan = (list: (Partial<Task> & { id: number })[], more: Partial<Project> = {}): Project => ({
  ...newProject('Probe'),
  start: START,
  calendar: { workWeek: [false, true, true, true, true, true, false], bundesland: 'BE', exceptions: [] },
  tasks: list.map((t) => ({ ...blankTask(t.id, t.level ?? 1, START), name: `Vorgang ${t.id}`, ...t })),
  ...more,
});
const fs = (pred: number, lag = 0, more = {}) => ({ pred, type: 'FS' as const, lag, ...more });

interface Row {
  uid: number;
  name: string;
  kind: 'group' | 'task' | 'milestone';
  days: number;
  start: string;
  finish: string;
  pin?: string;
  deadline?: string;
  preds: { from: number; type: string; lag: number }[];
}
/** The file as Takto reads it. */
const read = (xml: string): Row[] =>
  [...xml.matchAll(/<Task>(.*?)<\/Task>/g)].map(([, x]) => {
    const get = (tag: string) => new RegExp(`<${tag}>([^<]*)<`).exec(x)?.[1];
    return {
      uid: +get('UID')!,
      name: get('Name')!,
      kind: get('Summary') === '1' ? 'group' : get('Milestone') === '1' ? 'milestone' : 'task',
      days: +/PT(\d+)H/.exec(get('Duration')!)![1] / 8,
      start: get('Start')!.slice(0, 10),
      finish: get('Finish')!.slice(0, 10),
      pin: get('ConstraintType') === '4' ? get('ConstraintDate')!.slice(0, 10) : undefined,
      deadline: get('Deadline')?.slice(0, 10),
      preds: [...x.matchAll(/<PredecessorUID>(\d+)<\/PredecessorUID><Type>(\d)<\/Type>.*?<LinkLag>(-?\d+)</g)].map((m) => ({ from: +m[1], type: ['FF', 'FS', 'SF', 'SS'][+m[2]], lag: +m[3] / 4800 })),
    };
  });

/** Takto's rule: point p is the start of working day p and the end of working day p - 1; nothing but links and "not earlier than" moves an entry. */
function calculate(p: Project, rows: Row[]): Map<number, [string, string]> {
  const cal = getCal(p.calendar);
  const iso = new Map<string, number>();
  for (let d = START - 400; d < START + 1200; d++) iso.set(toIso(d), d);
  const point = (s: string) => cal.atOrAfter(iso.get(s)!);
  const origin = Math.min(...rows.filter((r) => r.kind !== 'group').map((r) => point(r.start)), cal.atOrAfter(p.start));
  const at = new Map<number, { s: number; f: number; pushed: boolean }>();
  const visit = (r: Row): { s: number; f: number; pushed: boolean } => {
    const known = at.get(r.uid);
    if (known) return known;
    const len = r.kind === 'milestone' ? 0 : r.days;
    const floor = r.pin ? point(r.pin) : origin;
    let s = floor;
    for (const l of r.preds) {
      const a = visit(rows.find((x) => x.uid === l.from)!);
      s = Math.max(s, (l.type[0] === 'F' ? a.f : a.s) + l.lag - (l.type[1] === 'F' ? len : 0));
    }
    const e = { s, f: s + len, pushed: s > floor };
    at.set(r.uid, e);
    return e;
  };
  const out = new Map<number, [string, string]>();
  for (const r of rows) {
    if (r.kind === 'group') continue;
    const e = visit(r);
    const ms = toIso(cal.dayOf(e.pushed ? e.s - 1 : e.s));
    out.set(r.uid, r.kind === 'milestone' ? [ms, ms] : [toIso(cal.dayOf(e.s)), toIso(cal.dayOf(e.f - 1))]);
  }
  return out;
}

/** Takto arrives at the dates of this app. */
const same = (p: Project) => {
  const q = schedule(p);
  const r = toTakto(p);
  const rows = read(r.xml);
  const got = calculate(q, rows);
  for (const t of q.tasks) {
    if (t.summary || t.inactive) continue;
    expect([t.name, ...got.get(t.id)!]).toEqual([t.name, toIso(t.start), toIso(t.duration ? endDay(t) - 1 : t.finish)]); // an end at 08:00 is the day before
  }
  return { ...r, rows, got, by: (id: number) => rows.find((x) => x.uid === id)! };
};

describe('plan for Takto', () => {
  it('keeps links, lags, milestones and public holidays', () => {
    const r = same(
      plan([
        { id: 1, name: 'Rohbau', level: 1 },
        { id: 2, level: 2, duration: 22 },
        { id: 3, level: 2, duration: 0, preds: [fs(2)] },
        { id: 4, level: 2, duration: 5, preds: [fs(3, 2)] },
        { id: 5, level: 2, duration: 4, preds: [{ pred: 4, type: 'SS', lag: 1 }] },
        { id: 6, level: 2, duration: 3, preds: [{ pred: 4, type: 'FF', lag: 0 }] },
        { id: 7, level: 1, duration: 0 },
      ]),
    );
    expect(r.counts).toEqual({ groups: 1, tasks: 4, milestones: 2, links: 4, trades: 0 });
    expect(r.by(4).preds).toEqual([{ from: 3, type: 'FS', lag: 2 }]);
    expect(r.by(4).pin).toBeUndefined();
    expect(r.xml).toContain('<Name>Karfreitag</Name>');
    expect(r.notes).toEqual([]);
    expect(r.trades).toBeUndefined();
  });

  it('turns links of summaries into links of the tasks inside', () => {
    const r = same(
      plan([
        { id: 1, level: 1 },
        { id: 2, level: 2, duration: 3 },
        { id: 3, level: 2, duration: 5, preds: [fs(2)] },
        { id: 4, level: 1, preds: [fs(1)] },
        { id: 5, level: 2, duration: 2 },
        { id: 6, level: 2, duration: 2, preds: [fs(5)] },
        { id: 7, level: 1, duration: 1, preds: [fs(4, 1)] },
      ]),
    );
    expect(r.by(5).preds).toEqual([{ from: 3, type: 'FS', lag: 0 }]);
    expect(r.by(6).preds).toEqual([{ from: 5, type: 'FS', lag: 0 }]);
    expect(r.by(7).preds).toEqual([{ from: 6, type: 'FS', lag: 1 }]);
    expect(r.by(4).preds).toEqual([]);
  });

  it('holds tasks on their day that Takto would move', () => {
    const r = same(
      plan([
        { id: 1, duration: 4 },
        { id: 2, duration: 2, manual: true, start: START + 1, preds: [fs(1)] },
        { id: 3, duration: 3, constraint: 'MSO', constraintDate: START + 14 },
        { id: 4, duration: 2, constraint: 'ALAP' },
        { id: 5, duration: 0, constraint: 'SNET', constraintDate: START + 15 },
      ]),
    );
    expect(r.by(2)).toMatchObject({ pin: toIso(START + 1), preds: [] });
    expect(r.notes.join(' ')).toContain('Eine Verknüpfung entfällt');
  });

  it('translates percent and calendar day lags, calendar day durations and own calendars', () => {
    const six = { workWeek: [false, true, true, true, true, true, true], bundesland: '' as const, exceptions: [] };
    const q = plan(
      [
        { id: 1, duration: 10 },
        { id: 2, duration: 2, preds: [fs(1, 50, { unit: '%' })] },
        { id: 3, duration: 2, preds: [fs(1, 7, { unit: 'e' })] },
        { id: 4, duration: 9, elapsed: true },
        { id: 5, duration: 5, calendar: 'k' },
      ],
      { calendars: [{ id: 'k', name: '6 Tage', def: six }] },
    );
    const r = same(q);
    expect(r.by(2).preds[0].lag).toBe(5);
    expect(r.by(3).preds[0].lag).toBe(5);
    expect(r.by(4).days).toBe(6); // 8 March is a holiday in Berlin
    expect(r.xml).not.toContain('%');
  });

  it('puts contract dates on milestones and leaves out what is inactive', () => {
    const p = plan([
      { id: 1, duration: 5, deadline: START + 11 },
      { id: 2, duration: 0, preds: [fs(1)], deadline: START + 4 },
      { id: 3, duration: 3, inactive: true, preds: [fs(1)] },
    ]);
    const r = same(p);
    expect(r.rows.map((x) => [x.uid, x.kind, x.deadline])).toEqual([
      [1, 'task', undefined],
      [4, 'milestone', toIso(START + 11)],
      [2, 'milestone', toIso(START + 4)],
    ]);
    expect(r.by(4)).toMatchObject({ name: 'Stichtag: Vorgang 1', preds: [{ from: 1, type: 'FS', lag: 0 }] });
    expect(r.counts.links).toBe(2);
  });

  it('lists the trades by name and place in the structure, four levels deep', () => {
    const r = toTakto(
      plan([
        { id: 1, level: 1, name: 'Ausbau' },
        { id: 2, level: 2, name: '1. OG' },
        { id: 3, level: 3, name: 'Wände', duration: 2, gewerk: 'Trockenbau' },
        { id: 4, level: 1, name: 'Ohne Gewerk', duration: 1 },
        { id: 5, level: 1, name: 'Abnahme', duration: 0, gewerk: 'Bauherr' },
        ...[1, 2, 3, 4, 5].map((level) => ({ id: 5 + level, level, name: `E${level}` })),
        { id: 11, level: 6, name: 'Zu tief', duration: 1, gewerk: 'Maler' },
      ]),
    );
    expect(r.trades![0].slice(0, 4)).toEqual(['Vorgang', 'Gewerk', 'Start (IST)', 'Ende (IST)']);
    expect(r.trades!.slice(1)).toEqual([
      ['Wände', 'Trockenbau', { day: START }, { day: START + 1 }, 0, 'Ausbau', '1. OG', null, null],
      ['Abnahme', 'Bauherr', { day: START }, { day: START }, 0, null, null, null, null],
    ]);
    expect(r.counts.trades).toBe(3);
    expect(r.listNote).toBe('Ein Vorgang liegt tiefer als 4 Ebenen; sein Gewerk passt nicht in die Excel-Liste.');
    // the direct way knows them from every level
    expect(r.tradeByUid).toEqual({ 3: 'Trockenbau', 5: 'Bauherr', 11: 'Maler' });
  });

  it('writes a file this app reads back with the same dates', () => {
    const p = schedule(plan([{ id: 1 }, { id: 2, level: 2, duration: 3 }, { id: 3, level: 2, duration: 2, preds: [fs(2, -1)] }]));
    const q = importMspdi(toTakto(p).xml);
    expect(q.tasks.map((t) => [t.name, t.start, t.finish])).toEqual(p.tasks.map((t) => [t.name, t.start, t.finish]));
  });
});
