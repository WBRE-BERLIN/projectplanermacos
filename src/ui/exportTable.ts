import { customField } from '../core/custom';
import type { Project, Task } from '../core/types';
import type { Cell } from '../core/xlsx';
import type { ColState } from '../store';
import { display, fieldDef, kindOf, numeric } from './fields';
import type { Row } from './rows';

/** The table as on screen, for Excel: headings, then one line per task. Dates and numbers stay dates and numbers. */
export function exportTable(p: Project, rows: Row[], columns: ColState[]): { cells: Cell[][]; widths: number[] } {
  const cols = columns.filter((c) => c.key !== 'info' && c.key !== 'mode' && !['baseStart', 'baseFinish', 'variance', 'varianceStart'].includes(c.key) && fieldDef(c.key, p));
  const value = (t: Task, key: string): Cell => {
    const kind = kindOf(key, p);
    if (kind === 'date') {
      const d = numeric(t, key, p);
      return d === undefined ? null : { day: d };
    }
    if (kind === 'number') return numeric(t, key, p) ?? null;
    const cf = customField(p, key);
    if (cf?.type === 'flag') return t.custom?.[cf.id] ? 'Ja' : 'Nein';
    // indentation shows the outline in Excel and is understood again on import
    if (key === 'name') return `${'  '.repeat(Math.max(0, t.level - 1))}${t.name}`;
    return display(t, key, p);
  };
  const head: Cell[] = ['Nr.', ...cols.map((c) => (c.key === 'duration' ? 'Dauer (Tage)' : (c.title ?? fieldDef(c.key, p)!.title))), 'Gliederungsebene'];
  const cells: Cell[][] = [head];
  for (const r of rows) if (r.kind === 'task') cells.push([r.index + 1, ...cols.map((c) => value(r.task, c.key)), r.task.level]);
  return { cells, widths: [6, ...cols.map((c) => Math.max(8, Math.round(c.width / 7))), 10] };
}
