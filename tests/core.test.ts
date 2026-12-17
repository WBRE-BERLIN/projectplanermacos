import { describe, expect, it } from 'vitest';
import { easter, getCal, holidays } from '../src/core/calendar';
import { day, fmt, fmtDateTime, fmtDuration, isoWeek, parseDate, parseDateTime, parseDuration, parseDurationEx } from '../src/core/dates';
import { exportMspdi, importMspdi } from '../src/core/mspdi';
import {
  addLink, addTerminstand, asTemplate, blankTask, deleteTasks, deserialize, detachSubproject, formatPreds, refreshSubproject, indent, insertProject, linkTasks, moveTask, setActual,
  newProject, parsePreds, restoreTerminstand, serialize, setStart, updateTask, visibleRows,
} from '../src/core/ops';
import { schedule } from '../src/core/scheduler';
import { hoaiTemplate } from '../src/core/templates';
import type { Project, Task } from '../src/core/types';

function proj(tasks: Partial<Task>[], start = day(2026, 12, 14)): Project {
  const p = newProject('Test');
  p.start = start;
  p.tasks = tasks.map((t, i) => ({ ...blankTask(i + 1, 1, start), ...t }));
  p.nextId = tasks.length + 1;
  return schedule(p);
}
const d = (t: Task) => [fmt(t.start), fmt(t.finish)];

describe('dates', () => {
  it('formats and parses', () => {
    expect(fmt(day(2026, 12, 14))).toBe('Mo 14.12.26');
    expect(parseDate('14.12.26')).toBe(day(2026, 12, 14));
    expect(parseDate('Mo 14.12.2026')).toBe(day(2026, 12, 14));
    expect(parseDate('31.02.26')).toBeUndefined();
    expect(parseDuration('2w')).toBe(10);
    expect(parseDuration('3 Tage')).toBe(3);
    expect(parseDuration('1mo')).toBe(20);
    expect(parseDuration('x')).toBeUndefined();
    expect(isoWeek(day(2026, 12, 14))).toBe(51);
    expect(isoWeek(day(2027, 1, 1))).toBe(53);
    expect(isoWeek(day(2027, 1, 4))).toBe(1);
  });
});

describe('calendar', () => {
  it('knows Easter and German holidays', () => {
    expect(easter(2026)).toBe(day(2026, 4, 5));
    expect(easter(2027)).toBe(day(2027, 3, 28));
    const be = holidays(2026, 'BE').map((h) => h.name);
    expect(be).toContain('Internationaler Frauentag');
    expect(be).not.toContain('Fronleichnam');
    expect(holidays(2026, 'BY').map((h) => h.name)).toContain('Fronleichnam');
    expect(holidays(2026, 'SN').find((h) => h.name === 'Buß- und Bettag')!.day).toBe(day(2026, 11, 18));
    expect(holidays(2026, 'BE').find((h) => h.name === 'Christi Himmelfahrt')!.day).toBe(day(2026, 5, 14));
  });
  it('skips weekends and holidays', () => {
    const cal = getCal(newProject().calendar);
    expect(cal.isWorking(day(2026, 12, 25))).toBe(false);
    expect(cal.isWorking(day(2026, 12, 19))).toBe(false);
    expect(cal.workdaysBetween(day(2026, 12, 21), day(2027, 1, 1))).toBe(8);
  });
});

describe('scheduler', () => {
  it('chains tasks over weekends and holidays', () => {
    const p = proj([
      { name: 'A', duration: 5 },
      { name: 'B', duration: 5, preds: [{ pred: 1, type: 'FS', lag: 0 }] },
      { name: 'C', duration: 3, preds: [{ pred: 2, type: 'FS', lag: 0 }] },
    ]);
    expect(d(p.tasks[0])).toEqual(['Mo 14.12.26', 'Fr 18.12.26']);
    // 25.12. is a holiday, so five days from Mon 21.12. end on Mon 28.12.
    expect(d(p.tasks[1])).toEqual(['Mo 21.12.26', 'Mo 28.12.26']);
    // 01.01. is a holiday
    expect(d(p.tasks[2])).toEqual(['Di 29.12.26', 'Do 31.12.26']);
    expect(p.tasks.every((t) => t.critical)).toBe(true);
  });
  it('handles all link types and lag', () => {
    const p = proj([
      { name: 'A', duration: 10 },
      { name: 'SS+2', duration: 3, preds: [{ pred: 1, type: 'SS', lag: 2 }] },
      { name: 'FF', duration: 3, preds: [{ pred: 1, type: 'FF', lag: 0 }] },
      { name: 'SF', duration: 2, preds: [{ pred: 1, type: 'SF', lag: 5 }] },
      { name: 'FS-1', duration: 2, preds: [{ pred: 1, type: 'FS', lag: -1 }] },
    ], day(2026, 6, 1));
    expect(d(p.tasks[0])).toEqual(['Mo 01.06.26', 'Fr 12.06.26']);
    expect(fmt(p.tasks[1].start)).toBe('Mi 03.06.26');
    expect(fmt(p.tasks[2].finish)).toBe('Fr 12.06.26');
    expect(fmt(p.tasks[3].finish)).toBe('Fr 05.06.26');
    expect(fmt(p.tasks[4].start)).toBe('Fr 12.06.26');
  });
  it('rolls up summaries, slack and the critical path', () => {
    const p = proj([
      { name: 'S' },
      { name: 'A', level: 2, duration: 10 },
      { name: 'B', level: 2, duration: 4 },
      { name: 'End', duration: 0, preds: [{ pred: 1, type: 'FS', lag: 0 }] },
    ], day(2026, 6, 1));
    const [s, a, b, end] = p.tasks;
    expect(s.summary).toBe(true);
    expect(s.duration).toBe(10);
    expect(a.critical).toBe(true);
    expect(b.critical).toBe(false);
    expect(b.slack).toBe(6);
    // milestone after a finish shows the finish day
    expect(fmt(end.start)).toBe('Fr 12.06.26');
    expect(end.msEnd).toBe(true);
  });
  it('applies constraints and manual tasks', () => {
    let p = proj([{ name: 'A', duration: 2 }, { name: 'B', duration: 2, manual: true, start: day(2026, 6, 10), preds: [{ pred: 1, type: 'FS', lag: 0 }] }], day(2026, 6, 1));
    expect(fmt(p.tasks[1].start)).toBe('Mi 10.06.26');
    p = setStart(p, 1, day(2026, 6, 4));
    expect(p.tasks[0].constraint).toBe('SNET');
    expect(d(p.tasks[0])).toEqual(['Do 04.06.26', 'Fr 05.06.26']);
    p = updateTask(p, 1, { constraint: 'MFO', constraintDate: day(2026, 6, 19) });
    expect(d(p.tasks[0])).toEqual(['Do 18.06.26', 'Fr 19.06.26']);
  });
  it('survives circular links', () => {
    const p = proj([
      { name: 'A', preds: [{ pred: 2, type: 'FS', lag: 0 }] },
      { name: 'B', preds: [{ pred: 1, type: 'FS', lag: 0 }] },
    ]);
    expect(p.warnings!.length).toBe(1);
    expect(Number.isFinite(p.tasks[0].start)).toBe(true);
  });
  it('sums segments', () => {
    const p = proj([{ name: 'A', segments: [{ id: 1, name: 'x', duration: 3 }, { id: 2, name: 'y', duration: 4 }] }], day(2026, 6, 1));
    expect(p.tasks[0].duration).toBe(7);
    expect(fmt(p.tasks[0].finish)).toBe('Di 09.06.26');
  });
});

describe('ops', () => {
  it('parses and formats predecessors', () => {
    const p = proj([{ name: 'A' }, { name: 'B' }, { name: 'C' }]);
    const links = parsePreds('1;2AA+2t', p.tasks)!;
    expect(links).toEqual([{ pred: 1, type: 'FS', lag: 0 }, { pred: 2, type: 'SS', lag: 2 }]);
    const q = updateTask(p, 3, { preds: links });
    expect(formatPreds(q.tasks[2], q.tasks)).toBe('1;2AA+2t');
    expect(parsePreds('9', p.tasks)).toBeUndefined();
    expect(parsePreds('1XX', p.tasks)).toBeUndefined();
  });
  it('indents, moves, links and deletes', () => {
    let p = proj([{ name: 'A' }, { name: 'B' }, { name: 'C' }]);
    p = indent(p, [2, 3], 1);
    expect(p.tasks.map((t) => t.level)).toEqual([1, 2, 2]);
    expect(p.tasks[0].summary).toBe(true);
    p = updateTask(p, 1, { collapsed: true });
    expect(visibleRows(p.tasks)).toEqual([0]);
    p = linkTasks(p, [2, 3]);
    expect(p.tasks[2].preds).toEqual([{ pred: 2, type: 'FS', lag: 0 }]);
    p = moveTask(p, 3, -1);
    expect(p.tasks.map((t) => t.name)).toEqual(['A', 'C', 'B']);
    // a summary cannot be linked to its own child
    expect(addLink(p, 1, 2).tasks[1].preds.length).toBe(p.tasks[1].preds.length);
    p = deleteTasks(p, [2]);
    expect(p.tasks.map((t) => t.name)).toEqual(['A', 'C']);
    expect(p.tasks[1].preds).toEqual([]);
  });
  it('saves and restores Terminstände and files', () => {
    let p = proj([{ name: 'A', duration: 5 }]);
    p = addTerminstand(p, 'Stand 1');
    p = updateTask(p, 1, { duration: 8 });
    expect(p.terminstaende[0].tasks[0].duration).toBe(5);
    const back = deserialize(serialize(p));
    expect(back.tasks[0].duration).toBe(8);
    expect(restoreTerminstand(back, 1).tasks[0].duration).toBe(5);
  });
});

describe('MS Project XML', () => {
  it('round-trips the HOAI template', () => {
    const p = hoaiTemplate();
    expect(p.warnings).toEqual([]);
    const xml = exportMspdi(p);
    const q = importMspdi(xml);
    expect(q.tasks.length).toBe(p.tasks.length);
    for (let i = 0; i < p.tasks.length; i++) {
      const a = p.tasks[i];
      const b = q.tasks[i];
      expect([b.name, b.level, b.duration, fmt(b.start), fmt(b.finish), b.lph, b.gewerk]).toEqual([a.name, a.level, a.duration, fmt(a.start), fmt(a.finish), a.lph, a.gewerk]);
      expect(b.preds).toEqual(a.preds);
      expect(b.segments?.map((s) => [s.name, s.duration])).toEqual(a.segments?.map((s) => [s.name, s.duration]));
    }
  });
  it('reads a file as MS Project writes it', () => {
    const xml = `<?xml version="1.0"?><Project xmlns="http://schemas.microsoft.com/project"><Name>Demo.xml</Name><StartDate>2026-06-01T08:00:00</StartDate><CalendarUID>1</CalendarUID><MinutesPerDay>480</MinutesPerDay>
    <Calendars><Calendar><UID>1</UID><WeekDays><WeekDay><DayType>1</DayType><DayWorking>0</DayWorking></WeekDay><WeekDay><DayType>7</DayType><DayWorking>0</DayWorking></WeekDay></WeekDays></Calendar></Calendars>
    <Tasks><Task><UID>0</UID><ID>0</ID><Name>Demo</Name><OutlineLevel>0</OutlineLevel></Task>
    <Task><UID>5</UID><ID>1</ID><Name>Planung &amp; Bau</Name><OutlineLevel>1</OutlineLevel><Duration>PT80H0M0S</Duration><Start>2026-06-01T08:00:00</Start></Task>
    <Task><UID>9</UID><ID>2</ID><Name>Fertig</Name><OutlineLevel>1</OutlineLevel><Duration>PT0H0M0S</Duration><Milestone>1</Milestone><PredecessorLink><PredecessorUID>5</PredecessorUID><Type>1</Type><LinkLag>9600</LinkLag><LagFormat>7</LagFormat></PredecessorLink></Task></Tasks></Project>`;
    const p = importMspdi(xml);
    expect(p.name).toBe('Demo');
    expect(p.tasks.map((t) => t.name)).toEqual(['Planung & Bau', 'Fertig']);
    expect(p.tasks[0].duration).toBe(10);
    expect(p.tasks[1].preds).toEqual([{ pred: 5, type: 'FS', lag: 2 }]);
    expect(fmt(p.tasks[1].start)).toBe('Di 16.06.26');
  });
  it('takes the bar length from the dates and reports dates it cannot reproduce', () => {
    const task = (uid: number, name: string, dur: string, start: string, finish: string) =>
      `<Task><UID>${uid}</UID><Name>${name}</Name><OutlineLevel>1</OutlineLevel><Duration>${dur}</Duration><Start>${start}</Start><Finish>${finish}</Finish></Task>`;
    // 400 hours at 8 hours a day would be 50 days, but the dates span 10 working days
    const head = '<?xml version="1.0"?><Project xmlns="http://schemas.microsoft.com/project"><StartDate>2026-06-01T08:00:00</StartDate><Tasks>';
    const ok = importMspdi(`${head}${task(1, 'A', 'PT400H0M0S', '2026-06-01T08:00:00', '2026-06-12T17:00:00')}</Tasks></Project>`);
    expect(ok.tasks[0].duration).toBe(10);
    expect(ok.warnings).toEqual([]);
    // a start the plan gives no reason for cannot be reproduced and is reported
    const off = importMspdi(`${head}${task(1, 'B', 'PT16H0M0S', '2026-07-01T08:00:00', '2026-07-02T17:00:00')}</Tasks></Project>`);
    expect(fmt(off.tasks[0].start)).toBe('Mo 01.06.26');
    expect(off.warnings![0]).toContain('1 von 1');
  });
});

describe('progress', () => {
  it('fixes the start once work has begun', async () => {
    const { setPercent } = await import('../src/core/ops');
    let p = proj([{ name: 'A', duration: 5 }, { name: 'B', duration: 5, preds: [{ pred: 1, type: 'FS', lag: 0 }] }], day(2026, 6, 1));
    expect(fmt(p.tasks[1].start)).toBe('Mo 08.06.26');
    p = setPercent(p, [2], 25);
    p = updateTask(p, 1, { duration: 10 });
    expect(fmt(p.tasks[1].start)).toBe('Mo 08.06.26');
    p = setPercent(p, [2], 0);
    expect(fmt(p.tasks[1].start)).toBe('Mo 15.06.26');
  });
});

describe('table features', () => {
  it('leaves inactive tasks out of the calculation', () => {
    let p = proj([
      { name: 'A', duration: 5 },
      { name: 'B', duration: 20, preds: [{ pred: 1, type: 'FS', lag: 0 }] },
      { name: 'C', duration: 5, preds: [{ pred: 2, type: 'FS', lag: 0 }] },
    ], day(2026, 6, 1));
    expect(fmt(p.tasks[2].start)).toBe('Mo 06.07.26');
    p = updateTask(p, 2, { inactive: true });
    expect(fmt(p.tasks[2].start)).toBe('Mo 01.06.26');
    expect(p.tasks[1].critical).toBe(false);
  });
  it('computes free slack and late dates', () => {
    const p = proj([
      { name: 'A', duration: 10 },
      { name: 'B', duration: 4 },
      { name: 'C', duration: 2, preds: [{ pred: 2, type: 'FS', lag: 0 }] },
      { name: 'End', duration: 0, preds: [{ pred: 1, type: 'FS', lag: 0 }, { pred: 3, type: 'FS', lag: 0 }] },
    ], day(2026, 6, 1));
    expect(p.tasks[1].slack).toBe(4);
    expect(p.tasks[1].freeSlack).toBe(0);
    expect(p.tasks[2].freeSlack).toBe(4);
    expect(fmt(p.tasks[2].lateFinish!)).toBe('Fr 12.06.26');
  });
  it('pastes copies with their links and adds recurring tasks', async () => {
    const { pasteTasks, withSubtrees, addRecurring, formatSuccs, showOutlineLevel } = await import('../src/core/ops');
    let p = proj([{ name: 'S' }, { name: 'A', level: 2 }, { name: 'B', level: 2, preds: [{ pred: 2, type: 'FS', lag: 0 }] }]);
    const r = pasteTasks(p, 3, withSubtrees(p, [1]));
    p = r.project;
    expect(p.tasks.map((t) => t.name)).toEqual(['S', 'A', 'B', 'S', 'A', 'B']);
    expect(p.tasks[5].preds).toEqual([{ pred: p.tasks[4].id, type: 'FS', lag: 0 }]);
    expect(formatSuccs(p.tasks[1], p.tasks)).toBe('3');
    expect(showOutlineLevel(p, 1).tasks[0].collapsed).toBe(true);
    const q = addRecurring(p, 0, 'Baubesprechung', 1, [day(2026, 12, 15), day(2026, 12, 22)]).project;
    expect(q.tasks[0].summary).toBe(true);
    expect(fmt(q.tasks[2].start)).toBe('Di 22.12.26');
  });
});

describe('M1 additions', () => {
  it('interrupts a task and keeps the working days', async () => {
    const { addSplit, moveTasks, replaceText } = await import('../src/core/ops');
    const { workParts } = await import('../src/core/scheduler');
    let p = proj([{ name: 'A', duration: 5 }, { name: 'B', duration: 2, preds: [{ pred: 1, type: 'FS', lag: 0 }] }]);
    expect(d(p.tasks[0])).toEqual(['Mo 14.12.26', 'Fr 18.12.26']);
    const r = addSplit(p, 1, 2, 3);
    expect(typeof r).not.toBe('string');
    p = r as Project;
    // 2 days work, 3 days pause, 3 days work: Mon 14 – Tue 15, then Mon 21 – Wed 23
    expect(p.tasks[0].duration).toBe(5);
    expect(d(p.tasks[0])).toEqual(['Mo 14.12.26', 'Mi 23.12.26']);
    const parts = workParts(p.tasks[0], getCal(p.calendar)).map((x) => [fmt(x.start), fmt(x.finish)]);
    expect(parts).toEqual([['Mo 14.12.26', 'Di 15.12.26'], ['Mo 21.12.26', 'Mi 23.12.26']]);
    expect(fmt(p.tasks[1].start)).toBe('Do 24.12.26');
    expect(typeof addSplit(p, 1, 5, 1)).toBe('string');

    // moving rows keeps ids and links
    const m = moveTasks(p, [2], 0);
    expect(m.tasks.map((t) => t.name)).toEqual(['B', 'A']);
    expect(m.tasks[0].preds[0].pred).toBe(1);
    expect(moveTasks(p, [1], 1)).toBe(p);

    const rep = replaceText(p, 'name', 'a', 'Aushub (1.BA)');
    expect(rep.count).toBe(1);
    expect(rep.project.tasks[0].name).toBe('Aushub (1.BA)');
  });
  it('reads custom field values', async () => {
    const { parseCustom, setCustomFields, setCustom } = await import('../src/core/custom');
    expect(parseCustom({ id: 'a', name: 'Kosten', type: 'number' }, '1.250,5')).toEqual({ value: 1250.5 });
    expect(parseCustom({ id: 'a', name: 'Risiko', type: 'light' }, 'ro')).toEqual({ value: 'rot' });
    expect(parseCustom({ id: 'a', name: 'VE', type: 'list', options: ['VE 1', 'VE 2'] }, 've 2')).toEqual({ value: 'VE 2' });
    expect('error' in parseCustom({ id: 'a', name: 'VE', type: 'list', options: ['VE 1'] }, 'x')).toBe(true);
    let p = proj([{ name: 'A' }]);
    p = { ...p, customFields: [{ id: 'a', name: 'VE', type: 'text' }], tasks: p.tasks.map((t) => setCustom(t, 'a', 'VE 1')) };
    expect(deserialize(serialize(p)).tasks[0].custom).toEqual({ a: 'VE 1' });
    expect(setCustomFields(p, []).tasks[0].custom).toBeUndefined();
  });
});

describe('M2: Excel, CSV and printing', () => {
  it('writes and reads Excel and CSV', async () => {
    const { writeXlsx, readXlsx, writeCsv, readCsv } = await import('../src/core/xlsx');
    const rows = [
      ['Nr.', 'Vorgangsname', 'Dauer (Tage)', 'Anfang'],
      [1, 'Rohbau "Haus A"; Süd', 12.5, { day: day(2027, 3, 1) }],
      [2, '  Decke über EG'],
    ] as const;
    const back = readXlsx(writeXlsx(rows.map((r) => [...r]), 'Plan: 1'));
    expect(back).toEqual(rows.map((r) => [...r]));
    const csv = writeCsv(rows.map((r) => [...r]));
    expect(csv).toContain('"Rohbau ""Haus A""; Süd";12,5;01.03.2027');
    expect(readCsv(csv)[1][1]).toBe('Rohbau "Haus A"; Süd');
    expect(readCsv('a,b\n1,"x,y"\n')).toEqual([['a', 'b'], ['1', 'x,y']]);
  });
  it('builds a plan from a table', async () => {
    const { importTable } = await import('../src/core/tabular');
    const r = importTable(
      [
        ['Terminplan Musterstraße'],
        ['Nr.', 'Vorgangsname', 'Dauer', 'Anfang', 'Vorgänger', 'Gewerk', 'Farbe'],
        [1, 'Rohbau', '', '', '', '', ''],
        [2, '  Bodenplatte', '2w', { day: day(2027, 3, 1) }, '', 'Rohbau', 'x'],
        [3, '  Wände EG', 15, { day: day(2027, 3, 15) }, '2', 'Rohbau', ''],
        [4, 'Übergabe', '0', '', '3EA+5t', '', ''],
      ],
      'Muster',
    );
    const t = r.project.tasks;
    expect(t.map((x) => x.level)).toEqual([1, 2, 2, 1]);
    expect(t[0].summary).toBe(true);
    // 8 March is a holiday in Berlin
    expect(d(t[1])).toEqual(['Mo 01.03.27', 'Mo 15.03.27']);
    expect(t[2].constraint).toBe('ASAP');
    expect(fmt(t[2].start)).toBe('Di 16.03.27');
    expect(t[3].preds).toEqual([{ pred: 3, type: 'FS', lag: 5 }]);
    expect(r.ignored).toEqual(['Farbe']);
    expect(() => importTable([['a', 'b']], 'x')).toThrow(/Vorgangsname/);
  });
  it('lays a plan out on pages', async () => {
    const { layoutPrint } = await import('../src/print/layout');
    const { defaultSettings } = await import('../src/print/model');
    const { buildRows } = await import('../src/ui/rows');
    const p = hoaiTemplate();
    const rows = buildRows(p, { filter: 'all', group: 'none', sort: null, projectSummary: false });
    const columns = [{ key: 'name', title: 'Vorgangsname', width: 290 }, { key: 'start', title: 'Anfang', width: 98 }];
    const make = (patch: object) =>
      layoutPrint({
        project: p, cal: getCal(p.calendar), settings: { ...defaultSettings(p, 'gantt', ['name', 'start']), ...patch }, measure: (text, pt) => text.length * pt * 0.18,
        fileName: 'Test', color: () => '#4f7fd9', showCritical: false, rows, columns, cellText: (t, key) => (key === 'name' ? t.name : fmt(t.start)), groups: [], legend: [],
      });
    const a3 = make({});
    expect(a3.error).toBeUndefined();
    expect(a3.pages.length).toBe(2);
    expect([a3.pages[0].w, a3.pages[0].h]).toEqual([420, 297]);
    // every task name is on exactly one page
    const names = a3.pages.flatMap((pg) => pg.items.flatMap((it) => (it.k === 'text' ? [it.text] : [])));
    expect(names.filter((n) => n === 'Estrich').length).toBe(1);
    // nothing is drawn outside the sheet
    for (const pg of a3.pages) for (const it of pg.items) if (it.k === 'rect') expect(it.x >= -0.01 && it.x + it.w <= pg.w + 0.01 && it.y + it.h <= pg.h + 0.01).toBe(true);
    const wide = make({ paper: 'A4', pagesWide: 3 });
    expect(wide.pages.length % 3).toBe(0);
    expect(Math.abs(wide.dayMm * 3 - make({ paper: 'A4', pagesWide: 9 }).dayMm) < wide.dayMm).toBe(true);
    const a0 = make({ paper: 'A0', fontPt: 11 });
    expect(a0.pages.length).toBe(1);
    expect(make({ paper: 'roll', roll: 914, dayMm: 2 }).pages[0].h).toBe(914);
    expect(make({ paper: 'A4', landscape: false, fontPt: 16 }).error).toMatch(/Tabelle ist breiter/);
  });
});

describe('M3: calculation', () => {
  it('counts continuous durations and lags in calendar days', () => {
    // Monday 1 March 2027; 8 March is a holiday in Berlin
    const p = proj([
      { name: 'Estrich', duration: 2 },
      { name: 'Trocknung', duration: 10, elapsed: true, preds: [{ pred: 1, type: 'FS', lag: 0 }] },
      { name: 'Belag', duration: 1, preds: [{ pred: 2, type: 'FS', lag: 0 }] },
      { name: 'Abnahme', duration: 1, preds: [{ pred: 1, type: 'FS', lag: 5, unit: 'e' }] },
      { name: 'Halbzeit', duration: 1, preds: [{ pred: 2, type: 'SS', lag: 50, unit: '%' }] },
    ], day(2027, 3, 1));
    const t = schedule(p).tasks;
    expect(d(t[0])).toEqual(['Mo 01.03.27', 'Di 02.03.27']);
    // ten times 24 hours from Tuesday 17:00, weekend and holiday included, as in MS Project
    expect(d(t[1])).toEqual(['Di 02.03.27', 'Fr 12.03.27']);
    expect([t[1].startTime, t[1].finishTime]).toEqual([1020, 1020]);
    expect(fmt(t[2].start)).toBe('Mo 15.03.27');
    // five calendar days after Tuesday evening is Sunday evening; Monday 8 March is a holiday
    expect(fmt(t[3].start)).toBe('Di 09.03.27');
    // half of ten days after the start of the drying time
    expect(fmt(t[4].start)).toBe('Di 09.03.27');
    expect(formatPreds(t[3], t)).toBe('1EA+5ft');
    expect(parsePreds('2AA+50%;1EA-2ft', t)).toEqual([
      { pred: 2, type: 'SS', lag: 50, unit: '%' },
      { pred: 1, type: 'FS', lag: -2, unit: 'e' },
    ]);
    expect(parseDurationEx('3 fTage?')).toEqual({ days: 3, elapsed: true, estimated: true, unit: 'd' });
    expect(parseDurationEx('2fw')).toEqual({ days: 14, elapsed: true, estimated: false, unit: 'w' });
    expect(parseDurationEx('2w')).toEqual({ days: 10, elapsed: false, estimated: false, unit: 'w' });
  });
  it('plans a task in its own calendar', () => {
    let p = proj([
      { name: 'Rohbau', duration: 6, calendar: 'sechs' },
      { name: 'Danach', duration: 1, preds: [{ pred: 1, type: 'FS', lag: 0 }] },
    ], day(2027, 3, 1));
    p = { ...p, calendars: [{ id: 'sechs', name: '6-Tage-Woche', def: { workWeek: [false, true, true, true, true, true, true], bundesland: 'BE', exceptions: [] } }] };
    const t = schedule(p).tasks;
    // six days with Saturday: Monday to Saturday
    expect(d(t[0])).toEqual(['Mo 01.03.27', 'Sa 06.03.27']);
    // the follower works Monday to Friday, and Monday is a holiday
    expect(fmt(t[1].start)).toBe('Di 09.03.27');
    expect(t[0].critical).toBe(true);
  });
  it('repeats yearly exceptions', () => {
    const cal = getCal({ workWeek: [false, true, true, true, true, true, false], bundesland: '', exceptions: [{ from: day(2026, 12, 24), to: day(2027, 1, 6), name: 'Winterpause', working: false, yearly: true }] });
    expect(cal.isWorking(day(2028, 1, 5))).toBe(false);
    expect(cal.isWorking(day(2028, 1, 7))).toBe(true);
    expect(cal.holidayName(day(2029, 12, 27))).toBe('Winterpause');
  });
  it('schedules backwards from the project finish', () => {
    let p = proj([
      { name: 'A', duration: 5 },
      { name: 'B', duration: 3, preds: [{ pred: 1, type: 'FS', lag: 0 }] },
      { name: 'C', duration: 1 },
      { name: 'Ende', duration: 0, preds: [{ pred: 2, type: 'FS', lag: 0 }] },
    ]);
    p = schedule({ ...p, fromFinish: true, finish: day(2027, 3, 19) });
    const t = p.tasks;
    expect(d(t[1])).toEqual(['Mi 17.03.27', 'Fr 19.03.27']);
    expect(d(t[0])).toEqual(['Mi 10.03.27', 'Di 16.03.27']);
    expect(d(t[2])).toEqual(['Fr 19.03.27', 'Fr 19.03.27']);
    expect(fmt(t[3].start)).toBe('Fr 19.03.27');
    expect(fmt(p.start)).toBe('Mi 10.03.27');
    expect(t[0].reason).toBe('projectFinish');
  });
  it('finds several critical paths and honours the threshold', () => {
    const base = proj([
      { name: 'Lang', duration: 10 },
      { name: 'Kurz', duration: 4 },
      { name: 'Fast', duration: 9 },
    ]);
    expect(base.tasks.map((t) => t.critical)).toEqual([true, false, false]);
    expect(schedule({ ...base, multiCritical: true }).tasks.map((t) => t.critical)).toEqual([true, true, true]);
    expect(schedule({ ...base, criticalSlack: 1 }).tasks.map((t) => t.critical)).toEqual([true, false, true]);
    expect(base.tasks[1].startSlack).toBe(6);
  });
  it('explains starts and warns about manual tasks', () => {
    let p = proj([
      { name: 'A', duration: 5 },
      { name: 'B', duration: 2, preds: [{ pred: 1, type: 'FS', lag: 0 }] },
      { name: 'C', duration: 2, manual: true, preds: [{ pred: 1, type: 'FS', lag: 0 }] },
    ]);
    p = updateTask(p, 3, { start: p.start });
    expect(p.tasks[1].reason).toBe('link');
    expect(p.tasks[1].drivers).toEqual([1]);
    expect(p.tasks[0].reason).toBe('projectStart');
    expect(p.tasks[2].warn).toMatch(/frühestens/);
    expect(p.tasks[2].suggest).toBe(p.tasks[1].start);
    // with the calculation switched off nothing moves
    const frozen = schedule({ ...p, calcOff: true, tasks: p.tasks.map((t) => (t.id === 1 ? { ...t, duration: 8 } : t)) });
    expect(frozen.tasks[1].start).toBe(p.tasks[1].start);
    expect(frozen.tasks[1].warn).toMatch(/frühestens/);
    expect(schedule({ ...frozen, calcOff: false }).tasks[1].start).toBeGreaterThan(p.tasks[1].start);
  });
  it('lengthens a task by its disturbances and keeps reported finishes', () => {
    let p = proj([{ name: 'A', duration: 5 }, { name: 'B', duration: 1, preds: [{ pred: 1, type: 'FS', lag: 0 }] }]);
    const before = p.tasks[1].start;
    p = updateTask(p, 1, { stoerungen: [{ id: 1, date: p.start, text: 'Baugrund', days: 3 }] });
    expect(getCal(p.calendar).span(before, p.tasks[1].start)).toBe(3);
    expect(p.tasks[0].duration).toBe(5);
    p = updateTask(p, 1, { stoerungen: undefined, actualStart: p.tasks[0].start, actualFinish: p.tasks[0].start + 1, percent: 100 });
    expect(p.tasks[0].duration).toBe(2);
    expect(p.tasks[0].finish).toBe(p.tasks[0].start + 1);
  });
});

describe('M3/M4: exchange with MS Project', () => {
  it('keeps continuous durations, lag units, own fields, baselines and actual dates', () => {
    let p = proj([
      { name: 'Estrich', duration: 2 },
      { name: 'Trocknung', duration: 10, elapsed: true, estimated: true, preds: [{ pred: 1, type: 'FS', lag: 0 }] },
      { name: 'Belag', duration: 3, preds: [{ pred: 2, type: 'FS', lag: 2, unit: 'e' }, { pred: 1, type: 'SS', lag: 50, unit: '%' }] },
    ], day(2027, 3, 1));
    p = { ...p, customFields: [{ id: 'a', name: 'Vergabeeinheit', type: 'text' }, { id: 'b', name: 'Risiko', type: 'number' }, { id: 'c', name: 'Geprüft', type: 'flag' }, { id: 'd', name: 'Freigabe', type: 'date' }] };
    p = updateTask(p, 1, { custom: { a: 'VE 03', b: 2.5, c: true, d: day(2027, 4, 1) } });
    p = addTerminstand(p, 'Stand 1');
    p = updateTask(p, 1, { duration: 4, percent: 100, actualStart: p.tasks[0].start, actualFinish: p.tasks[0].start + 3 });
    p = schedule({ ...p, statusDate: day(2027, 3, 5) });
    const back = importMspdi(exportMspdi(p));
    const t = back.tasks;
    expect(t.map((x) => [x.start, x.finish])).toEqual(p.tasks.map((x) => [x.start, x.finish]));
    expect([t[1].elapsed, t[1].estimated, t[1].duration]).toEqual([true, true, 10]);
    expect(t[2].preds).toEqual(p.tasks[2].preds);
    expect(back.customFields?.map((f) => [f.name, f.type])).toEqual([['Vergabeeinheit', 'text'], ['Risiko', 'number'], ['Geprüft', 'flag'], ['Freigabe', 'date']]);
    const id = (name: string) => back.customFields!.find((f) => f.name === name)!.id;
    expect(t[0].custom).toEqual({ [id('Vergabeeinheit')]: 'VE 03', [id('Risiko')]: 2.5, [id('Geprüft')]: true, [id('Freigabe')]: day(2027, 4, 1) });
    expect(back.terminstaende.map((s) => s.name)).toEqual(['Basisplan']);
    expect(back.terminstaende[0].tasks[0].finish).toBe(p.terminstaende[0].tasks[0].finish);
    expect(t[0].actualFinish).toBe(p.tasks[0].actualFinish);
    expect(back.statusDate).toBe(day(2027, 3, 5));
    expect(back.warnings ?? []).toEqual([]);
  });
});

describe('M3–M5: plans in plans, templates, progress', () => {
  it('inserts another plan as a copy and keeps its dates', () => {
    const main = proj([{ name: 'Eigener Vorgang', duration: 5 }], day(2027, 3, 1));
    const other = proj([{ name: 'A', duration: 3 }, { name: 'B', duration: 2, preds: [{ pred: 1, type: 'FS', lag: 0 }] }], day(2027, 6, 7));
    const r = insertProject(main, 1, other, 'Teilprojekt');
    const t = r.project.tasks;
    expect(t.map((x) => [x.name, x.level])).toEqual([['Eigener Vorgang', 1], ['Teilprojekt', 1], ['A', 2], ['B', 2]]);
    expect(fmt(t[2].start)).toBe('Mo 07.06.27');
    expect(t[3].preds[0].pred).toBe(t[2].id);
    expect(t[1].summary).toBe(true);
  });
  it('turns a plan into a template', () => {
    let p = proj([{ name: 'A', duration: 3, deadline: day(2027, 3, 12) }, { name: 'B', duration: 2, constraint: 'SNET', constraintDate: day(2027, 3, 15) }], day(2027, 3, 1));
    p = addTerminstand(setActual(p, 1, { actualFinish: day(2027, 3, 4) }), 'Stand');
    expect(p.tasks[0].percent).toBe(100);
    expect(p.tasks[0].duration).toBe(4);
    const t = asTemplate(p, day(2028, 3, 6));
    expect(t.terminstaende).toEqual([]);
    expect(t.tasks[0].percent).toBe(0);
    expect(fmt(t.tasks[0].start)).toBe('Mo 06.03.28');
    expect(t.tasks[0].deadline! - p.tasks[0].deadline!).toBe(day(2028, 3, 6) - day(2027, 3, 1));
    expect(fmt(t.tasks[1].start)).toBe('Mo 20.03.28');
  });
  it('reads continuous durations from a table', async () => {
    const { importTable } = await import('../src/core/tabular');
    const r = importTable([['Vorgangsname', 'Dauer'], ['Trocknung', '10 fTage?'], ['Belag', '3 Tage']], 'x');
    expect([r.project.tasks[0].elapsed, r.project.tasks[0].estimated, r.project.tasks[0].duration]).toEqual([true, true, 10]);
    expect([r.project.tasks[1].elapsed, r.project.tasks[1].duration]).toEqual([undefined, 3]);
  });
});

describe('hours and minutes', () => {
  const at = (t: { start: number; startTime?: number; finish: number; finishTime?: number }) => `${fmtDateTime(t.start, t.startTime)} – ${fmtDateTime(t.finish, t.finishTime)}`;
  it('reads and writes durations in hours and minutes', () => {
    expect(parseDurationEx('4h')).toEqual({ days: 0.5, elapsed: false, estimated: false, unit: 'h' });
    expect(parseDurationEx('4 Std?')).toMatchObject({ days: 0.5, estimated: true, unit: 'h' });
    expect(parseDurationEx('30min')).toMatchObject({ days: 30 / 480, unit: 'min' });
    expect(parseDurationEx('12fh')).toMatchObject({ days: 0.5, elapsed: true, unit: 'h' });
    // ten-hour days: four hours are 0.4 of a day
    expect(parseDurationEx('4h', 600)!.days).toBeCloseTo(0.4);
    expect(fmtDuration(0.5)).toBe('4 Std');
    expect(fmtDuration(30 / 480, false, false, 'min')).toBe('30 Min');
    expect(fmtDuration(1.5)).toBe('1,5 Tage');
    expect(fmtDuration(10, false, false, 'w')).toBe('2 Wochen');
    expect(fmtDuration(0.5, true, true)).toBe('12 fStd?');
    expect(parseDateTime('14.12.26 13:30')).toEqual({ day: day(2026, 12, 14), time: 810 });
    expect(parseDateTime('14.12.26')).toEqual({ day: day(2026, 12, 14) });
  });
  it('plans to the minute, across the lunch break and the night', () => {
    const p = proj([
      { name: 'A', duration: 0.5 },
      { name: 'B', duration: 0.75, preds: [{ pred: 1, type: 'FS', lag: 0 }] },
      { name: 'C', duration: 1, preds: [{ pred: 2, type: 'FS', lag: 0.25 }] },
      { name: 'M', duration: 0, preds: [{ pred: 1, type: 'FS', lag: 0 }] },
      { name: 'D', duration: 2, constraint: 'SNET', constraintDate: day(2027, 3, 3), constraintTime: 780 },
    ], day(2027, 3, 1));
    const t = p.tasks;
    expect(at(t[0])).toBe('Mo 01.03.27 08:00 – Mo 01.03.27 12:00');
    // six hours: four on Monday afternoon, two on Tuesday morning
    expect(at(t[1])).toBe('Mo 01.03.27 13:00 – Di 02.03.27 10:00');
    // two hours later, one whole working day
    expect(at(t[2])).toBe('Di 02.03.27 13:00 – Mi 03.03.27 12:00');
    expect(at(t[3])).toBe('Mo 01.03.27 12:00 – Mo 01.03.27 12:00');
    expect(at(t[4])).toBe('Mi 03.03.27 13:00 – Fr 05.03.27 12:00');
    expect(formatPreds(t[2], t)).toBe('2EA+2Std');
    expect(parsePreds('2EA+2h', t)).toEqual([{ pred: 2, type: 'FS', lag: 0.25 }]);
    // whole days look as they always did
    const w = proj([{ name: 'A', duration: 5 }], day(2027, 3, 1)).tasks[0];
    expect(at(w)).toBe('Mo 01.03.27 08:00 – Fr 05.03.27 17:00');
    expect(w.slack).toBe(0);
  });
  it('counts a day in the hours of its calendar', () => {
    // early shift from 6 to 14 without a break, in a calendar of its own
    let p = proj([{ name: 'A', duration: 1.5 }, { name: 'B', duration: 1, preds: [{ pred: 1, type: 'FS', lag: 0 }] }], day(2027, 3, 1));
    p = schedule({ ...p, calendars: [{ id: 'f', name: 'Frühschicht', def: { ...p.calendar, hours: [[360, 840]] } }], tasks: p.tasks.map((t) => (t.id === 1 ? { ...t, calendar: 'f' } : t)) });
    // the project begins at 8; twelve hours of work end on Tuesday at noon
    expect(at(p.tasks[0])).toBe('Mo 01.03.27 08:00 – Di 02.03.27 12:00');
    // the successor works to the project calendar and starts after its lunch break
    expect(at(p.tasks[1])).toBe('Di 02.03.27 13:00 – Mi 03.03.27 12:00');
  });
  it('keeps hours in the MS Project file', () => {
    let p = proj([
      { name: 'A', duration: 240 / 510, durUnit: 'h' },
      { name: 'B', duration: 90 / 510, durUnit: 'min', preds: [{ pred: 1, type: 'FS', lag: 0.25 }] },
      { name: 'C', duration: 0.5, elapsed: true, durUnit: 'h', preds: [{ pred: 2, type: 'FS', lag: 0 }] },
    ], day(2027, 3, 1));
    p = schedule({ ...p, calendar: { ...p.calendar, hours: [[420, 720], [750, 960]] } });
    const xml = exportMspdi(p);
    expect(xml).toContain('<Duration>PT4H0M0S</Duration>');
    expect(xml).toContain('<FromTime>07:00:00</FromTime><ToTime>12:00:00</ToTime>');
    const back = importMspdi(xml);
    expect(back.calendar.hours).toEqual([[420, 720], [750, 960]]);
    expect(back.tasks.map((t) => [t.durUnit, t.elapsed])).toEqual([['h', undefined], ['min', undefined], ['h', true]]);
    back.tasks.forEach((t, i) => {
      expect(t.duration).toBeCloseTo(p.tasks[i].duration);
      expect(at(t)).toBe(at(p.tasks[i]));
    });
    expect(back.tasks[1].preds[0].lag).toBeCloseTo(0.25);
    expect(back.warnings ?? []).toEqual([]);
  });
});

describe('linked subprojects', () => {
  it('reads an inserted plan again and keeps the links around it', () => {
    const main = proj([{ name: 'Start', duration: 2 }, { name: 'Ende', duration: 1 }], day(2027, 3, 1));
    const sub = proj([{ name: 'A', duration: 3 }, { name: 'B', duration: 2, preds: [{ pred: 1, type: 'FS', lag: 0 }] }], day(2027, 3, 1));
    let p = insertProject(main, 1, sub, 'Rohbau', { name: 'rohbau.wbplan', path: '/x/rohbau.wbplan' }).project;
    const [head, a, b] = p.tasks.slice(1, 4);
    expect(head.sub).toMatchObject({ name: 'rohbau.wbplan', path: '/x/rohbau.wbplan' });
    expect([a.subId, b.subId]).toEqual([1, 2]);
    // links between the master plan and the inserted plan, in both directions
    p = updateTask(p, a.id, { constraint: 'ASAP', constraintDate: undefined, preds: [{ pred: 1, type: 'FS', lag: 0 }] });
    p = updateTask(p, 2, { preds: [{ pred: b.id, type: 'FS', lag: 0 }] });
    expect(fmt(p.tasks.find((t) => t.id === 2)!.start)).toBe('Do 11.03.27');
    // the file changes: B takes longer, C is new, and A is unchanged
    const changed = proj([
      { name: 'A', duration: 3 },
      { name: 'B lang', duration: 4, preds: [{ pred: 1, type: 'FS', lag: 0 }] },
      { name: 'C', duration: 1, preds: [{ pred: 2, type: 'FS', lag: 0 }] },
    ], day(2027, 3, 1));
    const r = refreshSubproject(p, head.id, changed);
    expect([r.added, r.removed]).toEqual([1, 0]);
    const t = r.project.tasks;
    expect(t.map((x) => x.name)).toEqual(['Start', 'Rohbau', 'A', 'B lang', 'C', 'Ende']);
    expect([t[2].id, t[3].id]).toEqual([a.id, b.id]);
    // A still follows "Start", and "Ende" still follows B
    expect(t[2].preds).toContainEqual({ pred: 1, type: 'FS', lag: 0 });
    expect(fmt(t[2].start)).toBe('Mi 03.03.27');
    expect(fmt(t[5].start)).toBe('Mo 15.03.27');
    // a task that left the file takes its links with it
    const less = refreshSubproject(r.project, head.id, proj([{ name: 'A', duration: 3 }], day(2027, 3, 1)));
    expect(less.removed).toBe(2);
    expect(less.project.tasks.find((x) => x.name === 'Ende')!.preds).toEqual([]);
    expect(detachSubproject(less.project, head.id).tasks.some((x) => x.sub || x.subId !== undefined)).toBe(false);
  });
});
