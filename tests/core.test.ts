import { describe, expect, it } from 'vitest';
import { easter, getCal, holidays } from '../src/core/calendar';
import { day, fmt, isoWeek, parseDate, parseDuration } from '../src/core/dates';
import { exportMspdi, importMspdi } from '../src/core/mspdi';
import {
  addLink, addTerminstand, blankTask, deleteTasks, deserialize, formatPreds, indent, linkTasks, moveTask,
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
