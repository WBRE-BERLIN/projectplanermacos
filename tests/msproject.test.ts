import { describe, expect, it } from 'vitest';
import { fmt, fromIso } from '../src/core/dates';
import { exportMspdi, importMspdi } from '../src/core/mspdi';
import { schedule } from '../src/core/scheduler';
import type { Project } from '../src/core/types';

// The rules by which MS Project places tasks, each with an invented plan. The dates are those MS Project shows.

const DAY_HOURS = '<WorkingTimes><WorkingTime><FromTime>08:00:00</FromTime><ToTime>12:00:00</ToTime></WorkingTime><WorkingTime><FromTime>13:00:00</FromTime><ToTime>17:00:00</ToTime></WorkingTime></WorkingTimes>';
const week = (working: number[]) => `<WeekDays>${[1, 2, 3, 4, 5, 6, 7].map((d) => `<WeekDay><DayType>${d}</DayType><DayWorking>${working.includes(d) ? 1 : 0}</DayWorking>${working.includes(d) ? DAY_HOURS : ''}</WeekDay>`).join('')}</WeekDays>`;
const MON_FRI = week([2, 3, 4, 5, 6]);

interface T {
  id: number;
  level?: number;
  start: string;
  finish: string;
  days?: number;
  sum?: boolean;
  manual?: boolean;
  /** Type and date of the constraint. */
  c?: [number, string];
  /** [predecessor, link type as in the file, lag in days] */
  preds?: [number, number, number?][];
  x?: string;
}
const plan = (tasks: T[], o: { start?: string; head?: string; exceptions?: string; calendars?: string; assignments?: string } = {}): Project =>
  importMspdi(
    `<Project xmlns="http://schemas.microsoft.com/project"><Title>Probe</Title><ScheduleFromStart>1</ScheduleFromStart><StartDate>${o.start ?? '2027-03-01T08:00:00'}</StartDate><CalendarUID>1</CalendarUID><MinutesPerDay>480</MinutesPerDay>${o.head ?? ''}` +
      `<Calendars><Calendar><UID>1</UID><Name>Standard</Name><BaseCalendarUID>-1</BaseCalendarUID>${MON_FRI}${o.exceptions ?? ''}</Calendar>${o.calendars ?? ''}</Calendars><Tasks>` +
      tasks
        .map(
          (t) =>
            `<Task><UID>${t.id}</UID><ID>${t.id}</ID><Name>Vorgang ${t.id}</Name><Active>1</Active><Manual>${t.manual ? 1 : 0}</Manual><OutlineLevel>${t.level ?? 1}</OutlineLevel><Start>${t.start}:00</Start><Finish>${t.finish}:00</Finish>` +
            `<Duration>PT${(t.days ?? 0) * 8}H0M0S</Duration><DurationFormat>7</DurationFormat><Milestone>${!t.sum && !t.days ? 1 : 0}</Milestone><Summary>${t.sum ? 1 : 0}</Summary><PercentComplete>0</PercentComplete>` +
            `<ConstraintType>${t.c?.[0] ?? 0}</ConstraintType>${t.c ? `<ConstraintDate>${t.c[1]}:00</ConstraintDate>` : ''}${t.x ?? '<CalendarUID>-1</CalendarUID>'}` +
            (t.preds ?? []).map(([p, type, lag]) => `<PredecessorLink><PredecessorUID>${p}</PredecessorUID><Type>${type}</Type><LinkLag>${(lag ?? 0) * 4800}</LinkLag><LagFormat>7</LagFormat></PredecessorLink>`).join('') +
            '</Task>',
        )
        .join('') +
      `</Tasks><Assignments>${o.assignments ?? ''}</Assignments></Project>`,
  );

/** Every task on the days the file names, with nothing to warn about; also after another calculation and a trip through our own export. */
const keeps = (p: Project, tasks: T[]) => {
  const days = (q: Project) => q.tasks.map((t) => `${fmt(t.start)} ${fmt(t.finish)}`);
  const want = tasks.map((t) => `${fmt(fromIso(t.start)!)} ${fmt(fromIso(t.finish)!)}`);
  expect(days(p)).toEqual(want);
  expect(p.warnings ?? []).toEqual([]);
  expect(days(schedule(p))).toEqual(want);
  expect(days(importMspdi(exportMspdi(p)))).toEqual(want);
};
const FS = 1;
const SF = 2;

describe('dates as MS Project calculates them', () => {
  it('keeps a milestone at 08:00 on its day, also behind another milestone', () => {
    const t: T[] = [
      { id: 1, start: '2027-03-10T08:00', finish: '2027-03-10T08:00', c: [4, '2027-03-10T08:00'] },
      { id: 2, start: '2027-03-10T08:00', finish: '2027-03-10T08:00', preds: [[1, FS]] },
      { id: 3, start: '2027-03-10T08:00', finish: '2027-03-11T17:00', days: 2, preds: [[2, FS]] },
      { id: 4, start: '2027-03-11T17:00', finish: '2027-03-11T17:00', preds: [[3, FS]] },
      { id: 5, start: '2027-03-18T17:00', finish: '2027-03-18T17:00', preds: [[4, FS, 5]] },
      { id: 6, start: '2027-03-09T08:00', finish: '2027-03-09T08:00', preds: [[3, FS, -3]] },
    ];
    keeps(plan(t), t);
  });

  it('keeps a milestone at the end of a day and on a day off', () => {
    const t: T[] = [
      { id: 1, start: '2027-03-12T17:00', finish: '2027-03-12T17:00', c: [4, '2027-03-12T17:00'] },
      { id: 2, start: '2027-03-14T08:00', finish: '2027-03-14T08:00', c: [4, '2027-03-14T08:00'] },
      { id: 3, start: '2027-03-15T08:00', finish: '2027-03-15T17:00', days: 1, preds: [[1, FS], [2, FS]] },
    ];
    keeps(plan(t), t);
  });

  it('keeps manual dates on days off and counts them as days of work', () => {
    const t: T[] = [
      { id: 1, start: '2027-03-06T08:00', finish: '2027-03-09T17:00', days: 3, manual: true },
      { id: 2, start: '2027-03-08T08:00', finish: '2027-03-13T17:00', days: 6, manual: true },
      { id: 3, start: '2027-03-14T08:00', finish: '2027-03-14T08:00', manual: true },
      { id: 4, start: '2027-03-09T17:00', finish: '2027-03-10T17:00', days: 1, manual: true },
    ];
    const p = plan(t);
    keeps(p, t);
    expect(p.tasks.map((x) => x.duration)).toEqual([3, 6, 0, 1]);
  });

  it('ends a task at 08:00 when a start-to-finish link puts it there', () => {
    const t: T[] = [
      { id: 1, start: '2027-03-15T08:00', finish: '2027-03-19T17:00', days: 5, c: [4, '2027-03-15T08:00'] },
      { id: 2, start: '2027-03-08T08:00', finish: '2027-03-15T08:00', days: 5, preds: [[1, SF]] },
      { id: 3, start: '2027-03-15T08:00', finish: '2027-03-15T17:00', days: 1, preds: [[2, FS]] },
    ];
    const p = plan(t);
    keeps(p, t);
    expect(p.tasks[1].duration).toBe(5);
  });

  it('lets a task lie before the project start when its date or its predecessor asks for it', () => {
    const t: T[] = [
      { id: 1, start: '2027-02-10T08:00', finish: '2027-02-11T17:00', days: 2, c: [4, '2027-02-10T08:00'] },
      { id: 2, start: '2027-02-12T08:00', finish: '2027-02-12T17:00', days: 1, preds: [[1, FS]] },
      { id: 3, start: '2027-03-01T08:00', finish: '2027-03-01T17:00', days: 1 },
    ];
    keeps(plan(t), t);
  });

  it('keeps the dates of a manual summary and starts the tasks below it there', () => {
    const t: T[] = [
      { id: 1, start: '2027-04-01T08:00', finish: '2027-04-30T17:00', sum: true },
      { id: 2, level: 2, start: '2027-04-01T08:00', finish: '2027-04-09T17:00', sum: true, manual: true, preds: [[5, FS]] },
      { id: 3, level: 3, start: '2027-04-01T08:00', finish: '2027-04-02T17:00', days: 2 },
      { id: 4, level: 3, start: '2027-04-29T08:00', finish: '2027-04-30T17:00', days: 2, c: [4, '2027-04-29T08:00'] },
      { id: 5, start: '2027-06-01T08:00', finish: '2027-06-01T17:00', days: 1, c: [4, '2027-06-01T08:00'] },
      { id: 6, start: '2027-04-12T08:00', finish: '2027-04-12T17:00', days: 1, preds: [[2, FS]] },
    ];
    const p = plan(t);
    keeps(p, t);
    expect(p.tasks[1]).toMatchObject({ manual: true, summary: true });
    // set back to automatic it follows its tasks again
    const auto = schedule({ ...p, tasks: p.tasks.map((x) => (x.id === 2 ? { ...x, manual: false } : x)) });
    expect(auto.tasks[1].finish).toBe(auto.tasks[3].finish);
  });

  it('lets a task planned as late as possible push its successor', () => {
    const t: T[] = [
      { id: 1, start: '2027-03-24T08:00', finish: '2027-03-25T17:00', days: 2, c: [1, '2027-03-01T08:00'] },
      { id: 2, start: '2027-03-26T08:00', finish: '2027-03-29T17:00', days: 2, preds: [[1, FS]] },
      { id: 3, start: '2027-03-01T08:00', finish: '2027-03-29T17:00', days: 21 },
    ];
    keeps(plan(t), t);
  });

  it('keeps an end that a date puts on a day off', () => {
    const t: T[] = [{ id: 1, start: '2027-03-11T08:00', finish: '2027-03-13T17:00', days: 2, c: [6, '2027-03-13T17:00'] }];
    keeps(plan(t), t);
  });

  it('knows work that begins some days after its task', () => {
    const t: T[] = [
      { id: 1, start: '2027-03-01T08:00', finish: '2027-03-12T17:00', days: 5 },
      { id: 2, start: '2027-03-15T08:00', finish: '2027-03-15T17:00', days: 1, preds: [[1, FS]] },
    ];
    const p = plan(t, { assignments: '<Assignment><UID>1</UID><TaskUID>1</TaskUID><ResourceUID>-65535</ResourceUID><Start>2027-03-08T08:00:00</Start><Finish>2027-03-12T17:00:00</Finish></Assignment>' });
    keeps(p, t);
    expect(p.tasks[0]).toMatchObject({ duration: 5, splits: [{ after: 0, days: 5 }] });
    expect(importMspdi(exportMspdi(p)).tasks[0].duration).toBe(5);
  });
});

describe('calendars of the file', () => {
  it('plans a task in its own calendar, with the days off of the calendar it is based on', () => {
    const t: T[] = [
      { id: 1, start: '2027-03-01T08:00', finish: '2027-03-09T17:00', days: 7, x: '<CalendarUID>3</CalendarUID>' },
      { id: 2, start: '2027-03-10T08:00', finish: '2027-03-10T17:00', days: 1, preds: [[1, FS]] },
    ];
    const six = `<Calendar><UID>2</UID><Name>Sechs Tage</Name><IsBaseCalendar>1</IsBaseCalendar><BaseCalendarUID>-1</BaseCalendarUID>${week([2, 3, 4, 5, 6, 7])}<Exceptions><Exception><TimePeriod><FromDate>2027-03-03T00:00:00</FromDate><ToDate>2027-03-03T23:59:00</ToDate></TimePeriod><Name>Sperrtag</Name><Type>1</Type><DayWorking>0</DayWorking></Exception></Exceptions></Calendar><Calendar><UID>3</UID><Name>Rohbau</Name><BaseCalendarUID>2</BaseCalendarUID></Calendar>`;
    const p = plan(t, { calendars: six });
    keeps(p, t);
    expect(p.calendars).toHaveLength(1);
    expect(p.calendars![0].name).toBe('Rohbau');
  });

  it('reads days off that come back every year', () => {
    const rule = (type: number, more: string) =>
      `<Exception><EnteredByOccurrences>0</EnteredByOccurrences><TimePeriod><FromDate>2026-01-01T00:00:00</FromDate><ToDate>2030-12-31T23:59:00</ToDate></TimePeriod><Occurrences>5</Occurrences><Name>Frei</Name><Type>${type}</Type>${more}<DayWorking>0</DayWorking></Exception>`;
    // every 3 March, and the first Monday in March
    const exceptions = `<Exceptions>${rule(2, '<Month>2</Month><MonthDay>3</MonthDay>')}${rule(3, '<Month>2</Month><MonthItem>4</MonthItem><MonthPosition>0</MonthPosition>')}</Exceptions>`;
    const t: T[] = [{ id: 1, start: '2027-03-02T08:00', finish: '2027-03-04T17:00', days: 2 }];
    const p = plan(t, { exceptions });
    keeps(p, t);
    expect(p.calendar.exceptions).toHaveLength(10);
  });
});

describe('critical path as in MS Project', () => {
  const t: T[] = [
    { id: 1, start: '2027-03-01T08:00', finish: '2027-03-02T17:00', days: 2 },
    { id: 2, start: '2027-03-01T08:00', finish: '2027-03-12T17:00', days: 10 },
    { id: 3, start: '2027-03-01T08:00', finish: '2027-03-04T17:00', sum: true },
    { id: 4, level: 2, start: '2027-03-01T08:00', finish: '2027-03-01T17:00', days: 1, preds: [] },
    { id: 5, level: 2, start: '2027-03-03T08:00', finish: '2027-03-04T17:00', days: 2, preds: [[1, FS]] },
    { id: 6, start: '2027-03-05T08:00', finish: '2027-03-05T17:00', days: 1, preds: [[3, FS]] },
  ];

  it('takes over the setting for several critical paths', () => {
    const one = plan(t, { head: '<MultipleCriticalPaths>0</MultipleCriticalPaths>' });
    expect(one.tasks.map((x) => !!x.critical)).toEqual([false, true, false, false, false, false]);
    const many = plan(t, { head: '<MultipleCriticalPaths>1</MultipleCriticalPaths><CriticalSlackLimit>0</CriticalSlackLimit>' });
    // task 5 has no link of its own, so the link of its summary counts; task 1 ends the day before task 5
    expect(many.tasks.map((x) => !!x.critical)).toEqual([true, true, true, false, true, true]);
    expect(importMspdi(exportMspdi(many)).multiCritical).toBe(true);
  });

  it('gives a summary the slack between its own dates', () => {
    const p = plan([
      { id: 1, start: '2027-03-01T08:00', finish: '2027-03-12T17:00', sum: true },
      { id: 2, level: 2, start: '2027-03-01T08:00', finish: '2027-03-02T17:00', days: 2 },
      { id: 3, level: 2, start: '2027-03-01T08:00', finish: '2027-03-12T17:00', days: 10 },
    ]);
    expect(p.tasks[0].slack).toBe(0);
    expect(p.tasks[1].slack).toBe(8);
  });
});

describe('columns of the file', () => {
  it('takes a column named "Gewerk" as the trade and keeps unnamed columns', () => {
    const def = (id: number, name: string, alias: string) => `<ExtendedAttribute><FieldID>${id}</FieldID><FieldName>${name}</FieldName>${alias ? `<Alias>${alias}</Alias>` : ''}</ExtendedAttribute>`;
    const val = (id: number, v: string) => `<ExtendedAttribute><FieldID>${id}</FieldID><Value>${v}</Value></ExtendedAttribute>`;
    const p = plan([{ id: 1, start: '2027-03-01T08:00', finish: '2027-03-01T17:00', days: 1, x: `<CalendarUID>-1</CalendarUID>${val(188743731, 'Haus A')}${val(188743737, 'Trockenbau')}` }], {
      head: `<ExtendedAttributes>${def(188743731, 'Text1', '')}${def(188743737, 'Text3', 'Gewerk')}</ExtendedAttributes>`,
    });
    expect(p.tasks[0].gewerk).toBe('Trockenbau');
    expect(p.customFields?.map((f) => f.name)).toEqual(['Text1']);
    expect(Object.values(p.tasks[0].custom ?? {})).toEqual(['Haus A']);
  });
});
