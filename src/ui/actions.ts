import { exportMspdi, importMspdi } from '../core/mspdi';
import {
  addLink, asTemplate, deleteTasks, deserialize, detachSubproject, indent, insertProject, refreshSubproject, insertTask, linkTasks, moveTask, pasteTasks, serialize, setPercent,
  clearSplits, replaceText, showOutlineLevel, TEXT_FIELDS, unlinkTasks, updateTasks, withSubtrees,
} from '../core/ops';
import { parseDate, today } from '../core/dates';
import { projectFinish, schedule } from '../core/scheduler';
import { ahoTemplate, mieterausbauTemplate, sanierungTemplate } from '../core/bau';
import { newProject } from '../core/ops';
import type { Project } from '../core/types';
import { hoaiTemplate } from '../core/templates';
import { ask, isTauri, openAnyProject, readProjectAt, openBytes, openMsProject, saveBytes, saveText } from '../files';
import { importTable } from '../core/tabular';
import { readCsv, readXlsx, writeCsv, writeXlsx } from '../core/xlsx';
import { exportTable } from './exportTable';
import { buildRows } from './rows';
import { zoomTo } from './chartNav';
import { firstDay } from './timescale';
import { apply, getState, load, newBlank, set, ZOOMS, type MenuItem } from '../store';

type TextKey = (typeof TEXT_FIELDS)[number][0];
const todayDay = () => today();

async function confirmDiscard(): Promise<boolean> {
  return !getState().dirty || ask('Ungespeicherte Änderungen verwerfen?');
}

async function guard(fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    set({ message: e instanceof Error ? e.message : String(e) });
  }
}

const TEMPLATES_KEY = 'projectplaner.templates';

export interface OwnTemplate {
  name: string;
  text: string;
}

/** Plans the user has kept as a starting point; they live with the app, not in a plan. */
export function ownTemplates(): OwnTemplate[] {
  try {
    const v = JSON.parse(localStorage.getItem(TEMPLATES_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x?.name === 'string' && typeof x?.text === 'string') : [];
  } catch {
    return [];
  }
}

function storeTemplates(list: OwnTemplate[]) {
  try {
    localStorage.setItem(TEMPLATES_KEY, JSON.stringify(list));
  } catch {
    set({ message: 'Die Vorlage ließ sich nicht speichern (Speicher voll).' });
  }
}

export const BUILT_IN_TEMPLATES: [string, string, () => Project][] = [
  ['Neubau nach HOAI', 'Leistungsphasen 0 bis 9 mit den üblichen Vorgängen und Verknüpfungen', hoaiTemplate],
  ['Sanierung im Bestand', 'Bestandsaufnahme, Schadstoffe, Rückbau, Sanierung in Abschnitten', sanierungTemplate],
  ['Mieterausbau', 'Mieterplanung, Vermieterfreigaben, Ausbau, Übergabe', mieterausbauTemplate],
  ['Projektsteuerung nach AHO', 'Projektstufen 1 bis 5 mit den Handlungsbereichen', ahoTemplate],
];

/** Opens a project file of any kind and returns the plan in it. */
async function pickProject(): Promise<{ project: Project; name: string; file: string; path?: string } | undefined> {
  const f = await openAnyProject();
  if (!f) return undefined;
  const name = f.name.replace(/\.(wbplan|xml|mpp|mpt)$/i, '');
  return { project: f.kind === 'wbplan' ? deserialize(f.text) : importMspdi(f.text), name, file: f.name, path: f.source };
}

export const actions = {
  newBlank: () => guard(async () => void ((await confirmDiscard()) && newBlank())),
  newTemplate: () => guard(async () => void ((await confirmDiscard()) && load(hoaiTemplate(), 'Unbenannt'))),
  /** A new plan from a built-in or an own template, starting on the Monday of this week. */
  newFrom: (make: () => Project) =>
    guard(async () => {
      if (await confirmDiscard()) load(asTemplate(make(), newProject().start), 'Unbenannt');
    }),
  newFromOwn: (t: OwnTemplate) =>
    guard(async () => {
      if (await confirmDiscard()) load(asTemplate(deserialize(t.text), newProject().start, t.name), 'Unbenannt');
    }),
  saveTemplate: (name: string) => {
    const p = getState().project;
    storeTemplates([...ownTemplates().filter((t) => t.name !== name), { name, text: serialize(asTemplate(p, p.start, name)) }]);
    set({ message: `Vorlage „${name}“ gespeichert.` });
  },
  deleteTemplate: (name: string) => storeTemplates(ownTemplates().filter((t) => t.name !== name)),
  /** "Teilprojekt einfügen": another file as a summary with its tasks, before the marked row. */
  insertProject: (linked = false) =>
    guard(async () => {
      const f = await pickProject();
      if (!f) return;
      const s = getState();
      const at = s.selection.length ? s.project.tasks.findIndex((t) => t.id === s.selection[0]) : s.project.tasks.length;
      let ids: number[] = [];
      apply((p) => {
        const r = insertProject(p, at < 0 ? p.tasks.length : at, f.project, f.project.name || f.name, linked ? { name: f.file, path: f.path } : undefined);
        ids = r.ids;
        return r.project;
      });
      if (ids.length) {
        set({
          selection: [ids[0]],
          scrollTo: { id: ids[0], n: Date.now() },
          message: linked
            ? `${ids.length - 1} Vorgänge aus „${f.name}“ als verknüpftes Teilprojekt eingefügt. „Teilprojekte aktualisieren“ liest die Datei neu.`
            : `${ids.length - 1} Vorgänge aus „${f.name}“ als Kopie eingefügt.`,
        });
      }
    }),
  /**
   * Reads the files of the inserted plans again: the marked one, or all of them when none is marked.
   * The desktop app knows where the files are; in the browser the file has to be picked again.
   */
  refreshSubprojects: () =>
    guard(async () => {
      const s = getState();
      const heads = s.project.tasks.filter((t) => t.sub);
      if (!heads.length) return set({ message: 'In diesem Plan gibt es kein verknüpftes Teilprojekt.' });
      const marked = heads.filter((t) => s.selection.includes(t.id));
      const todo = marked.length ? marked : heads;
      const notes: string[] = [];
      for (const h of todo) {
        let other: Project | undefined;
        if (isTauri && h.sub!.path) {
          try {
            const f = await readProjectAt(h.sub!.path);
            other = f.kind === 'wbplan' ? deserialize(f.text) : importMspdi(f.text);
          } catch (e) {
            notes.push(`„${h.name}“: Datei nicht lesbar (${e instanceof Error ? e.message : String(e)})`);
            continue;
          }
        } else {
          if (todo.length > 1) {
            notes.push(`„${h.name}“: bitte einzeln markieren und die Datei „${h.sub!.name}“ auswählen`);
            continue;
          }
          other = (await pickProject())?.project;
          if (!other) return;
        }
        let r = { added: 0, removed: 0 };
        apply((p) => {
          const x = refreshSubproject(p, h.id, other!);
          r = x;
          return x.project;
        });
        notes.push(`„${h.name}“ neu gelesen${r.added || r.removed ? ` (${r.added} neu, ${r.removed} entfallen)` : ''}`);
      }
      set({ message: `${notes.join('; ')}.` });
    }),
  detachSubproject: () => {
    const s = getState();
    const head = s.project.tasks.find((t) => t.sub && s.selection.includes(t.id));
    if (!head) return set({ message: 'Bitte den Sammelvorgang eines verknüpften Teilprojekts markieren.' });
    apply((p) => detachSubproject(p, head.id));
    set({ message: `„${head.name}“ ist jetzt ein gewöhnlicher Sammelvorgang; die Datei wird nicht mehr gelesen.` });
  },
  /** "Projekte vergleichen": the change report between this plan and another file. */
  compareFile: () =>
    guard(async () => {
      const f = await pickProject();
      if (f) set({ dialog: { type: 'tool', name: 'changes', other: { name: f.name, tasks: f.project.tasks } } });
    }),
  /** F9: calculate once while the automatic calculation is switched off. */
  calcNow: () => apply((p) => ({ ...schedule({ ...p, calcOff: undefined }), calcOff: p.calcOff })),
  toggleCalc: () => apply((p) => schedule({ ...p, calcOff: p.calcOff ? undefined : true })),
  tool: (name: string) => set({ dialog: { type: 'tool', name } }),
  inspect: () => {
    const id = getState().selection[0];
    if (id !== undefined) set({ dialog: { type: 'inspector', id } });
  },
  /** The coming weeks for the site meeting: filter, and the chart at the status date. */
  lookahead: (weeks: number) => {
    const p = getState().project;
    set({ filter: `weeks:${weeks}`, highlight: false, scrollDate: { day: p.statusDate ?? todayDay(), n: Date.now() } });
  },
  open: () =>
    guard(async () => {
      if (!(await confirmDiscard())) return;
      set({ message: undefined });
      const f = await openAnyProject();
      if (!f) return;
      const name = f.name.replace(/\.(wbplan|xml|mpp|mpt)$/i, '');
      if (f.kind === 'wbplan') load(deserialize(f.text), name, f.path);
      else load(importMspdi(f.text), name);
    }),
  save: (as = false) =>
    guard(async () => {
      const s = getState();
      const r = await saveText(serialize(s.project), s.fileName === 'Unbenannt' ? s.project.name : s.fileName, 'ProjectPlaner', 'wbplan', as ? undefined : s.filePath);
      if (r) set({ dirty: false, fileName: r.name.replace(/\.wbplan$/i, ''), filePath: r.path, message: undefined });
    }),
  importXml: () =>
    guard(async () => {
      if (!(await confirmDiscard())) return;
      set({ message: undefined });
      const f = await openMsProject();
      if (f) load(importMspdi(f.xml), f.name.replace(/\.(xml|mpp|mpt)$/i, ''));
    }),
  exportXml: () =>
    guard(async () => {
      const s = getState();
      await saveText(exportMspdi(s.project), s.project.name, 'MS Project XML', 'xml');
    }),
  /** The table as shown (columns, filter, sorting) as an Excel workbook or as CSV. */
  exportExcel: (format: 'xlsx' | 'csv') =>
    guard(async () => {
      const s = getState();
      const rows = buildRows(s.project, { filter: s.filter, group: 'none', sort: s.sort, projectSummary: false, colFilters: s.colFilters, customFilters: s.customFilters });
      const { cells, widths } = exportTable(s.project, rows, s.columns);
      const bytes = format === 'xlsx' ? writeXlsx(cells, s.project.name, widths) : new TextEncoder().encode(writeCsv(cells));
      const r = await saveBytes(bytes, s.project.name, format === 'xlsx' ? 'Excel-Arbeitsmappe' : 'CSV', format);
      if (r) set({ message: `${cells.length - 1} Vorgänge nach ${r.name} exportiert.` });
    }),
  /** A new plan from an Excel or CSV table with headings such as Vorgangsname, Dauer, Anfang, Vorgänger. */
  importExcel: () =>
    guard(async () => {
      if (!(await confirmDiscard())) return;
      const f = await openBytes('Excel oder CSV', ['xlsx', 'csv', 'txt']);
      if (!f) return;
      const cells = /\.xlsx$/i.test(f.name) ? readXlsx(f.bytes) : readCsv(new TextDecoder().decode(f.bytes));
      const r = importTable(cells, f.name.replace(/\.(xlsx|csv|txt)$/i, ''));
      load(r.project, f.name.replace(/\.(xlsx|csv|txt)$/i, ''));
      set({ message: `${r.project.tasks.length} Vorgänge aus ${f.name} übernommen.${r.ignored.length ? ` Nicht übernommene Spalten: ${r.ignored.join(', ')}.` : ''}` });
    }),
  insert: (kind: 'task' | 'milestone' | 'summary') => {
    const s = getState();
    const sel = s.selection[0];
    const at = sel === undefined ? s.project.tasks.length : s.project.tasks.findIndex((t) => t.id === sel);
    let newId = 0;
    apply((p) => {
      if (kind === 'summary') {
        // a summary with one task below it, as MS Project does
        const a = insertTask(p, at, { name: 'Neuer Sammelvorgang' });
        const level = a.project.tasks[at].level;
        const b = insertTask(a.project, at + 1, { name: 'Neuer Vorgang', level: level + 1 });
        newId = a.id;
        return b.project;
      }
      const r = insertTask(p, at, kind === 'milestone' ? { name: 'Neuer Meilenstein', duration: 0 } : { name: 'Neuer Vorgang' });
      newId = r.id;
      return r.project;
    });
    set({ selection: [newId] });
  },
  remove: () => {
    const sel = getState().selection;
    if (sel.length) apply((p) => deleteTasks(p, sel), { selection: [] });
  },
  indent: (d: 1 | -1) => apply((p) => indent(p, getState().selection, d)),
  move: (d: 1 | -1) => {
    const sel = getState().selection;
    if (sel.length === 1) apply((p) => moveTask(p, sel[0], d));
  },
  link: () => apply((p) => linkTasks(p, getState().selection)),
  unlink: () => apply((p) => unlinkTasks(p, getState().selection)),
  manual: (manual: boolean) => apply((p) => updateTasks(p, getState().selection.filter((id) => !manual || !p.tasks.find((t) => t.id === id)?.summary), { manual })),
  percent: (percent: number) => apply((p) => setPercent(p, getState().selection, percent)),
  setInactive: (inactive: boolean) => apply((p) => updateTasks(p, getState().selection, { inactive: inactive || undefined })),
  outline: (level: number) => apply((p) => showOutlineLevel(p, level)),
  /** Opens collapsed summaries above a task so that its row is visible. */
  reveal: (id: number) => {
    const p = getState().project;
    const i = p.tasks.findIndex((t) => t.id === id);
    const open: number[] = [];
    let level = p.tasks[i]?.level ?? 0;
    for (let k = i - 1; k >= 0 && level > 1; k--) {
      if (p.tasks[k].level < level) {
        level = p.tasks[k].level;
        if (p.tasks[k].collapsed) open.push(p.tasks[k].id);
      }
    }
    if (open.length) apply((proj) => updateTasks(proj, open, { collapsed: false }));
  },
  scrollTo: (id?: number) => {
    const target = id ?? getState().selection[0];
    if (target !== undefined) set({ scrollTo: { id: target, n: (getState().scrollTo?.n ?? 0) + 1 } });
  },
  /** Copies the selected tasks (with everything below them) inside the app. */
  copy: (cut = false, viaEvent = false): string => {
    const s = getState();
    const tasks = withSubtrees(s.project, s.selection);
    if (!tasks.length) return '';
    const text = tasks.map((t) => t.name).join('\n');
    set({ clipboard: { tasks, text } });
    // from the ribbon or the menu there is no copy event; the system clipboard gets the names if it allows it
    if (!viaEvent) navigator.clipboard?.writeText(text).catch(() => undefined);
    if (cut) apply((p) => deleteTasks(p, s.selection), { selection: [] });
    return text;
  },
  paste: () => {
    const s = getState();
    if (!s.clipboard) return;
    const sel = s.selection[0];
    const at = sel === undefined ? s.project.tasks.length : s.project.tasks.findIndex((t) => t.id === sel);
    let ids: number[] = [];
    apply((p) => {
      const r = pasteTasks(p, at, s.clipboard!.tasks);
      ids = r.ids;
      return r.project;
    });
    set({ selection: ids });
  },
  link2: (pred: number, succ: number) => apply((p) => addLink(p, pred, succ)),
  /** Opens a task's hyperlink in the browser or, for a file path, in its program. */
  openLink: (link: string) =>
    guard(async () => {
      const web = /^(https?:|mailto:)/i.test(link) ? link : /^[\w-]+(\.[\w-]+)+(\/|$)/.test(link) ? `https://${link}` : undefined;
      if (!isTauri) {
        if (web) window.open(web, '_blank', 'noopener');
        else throw new Error('Dateiverknüpfungen lassen sich nur in der Desktop-App öffnen.');
        return;
      }
      const opener = await import('@tauri-apps/plugin-opener');
      if (web) await opener.openUrl(web);
      else await opener.openPath(link);
    }),
  /**
   * Selects the next task that contains the text, in all text fields or in one.
   * A hit inside a collapsed summary or outside the filter is made visible.
   */
  find: (text: string, dir: 1 | -1 = 1, key?: TextKey): boolean => {
    const q = text.trim().toLocaleLowerCase('de');
    if (!q) return false;
    const s = getState();
    const tasks = s.project.tasks;
    const keys = key ? [key] : TEXT_FIELDS.map(([k]) => k);
    const from = tasks.findIndex((t) => t.id === s.selection[0]);
    for (let k = 1; k <= tasks.length; k++) {
      const t = tasks[(((from < 0 && dir === -1 ? 0 : from) + dir * k) % tasks.length + tasks.length) % tasks.length];
      if (keys.some((f) => (t[f] ?? '').toLocaleLowerCase('de').includes(q))) {
        if (!s.highlight && (s.filter !== 'all' || s.group !== 'none' || Object.keys(s.colFilters).length)) set({ filter: 'all', group: 'none', colFilters: {} });
        actions.reveal(t.id);
        set({ selection: [t.id], message: undefined });
        actions.scrollTo(t.id);
        return true;
      }
    }
    set({ message: `„${text.trim()}“ wurde nicht gefunden.` });
    return false;
  },
  /** Replaces in the selected task if it contains the text, then moves on to the next hit. Returns the number replaced. */
  replaceOne: (text: string, replacement: string, key: TextKey): number => {
    const s = getState();
    let count = 0;
    if (s.selection.length === 1) {
      apply((p) => {
        const r = replaceText(p, key, text.trim(), replacement, s.selection);
        count = r.count;
        return r.project;
      });
    }
    actions.find(text, 1, key);
    return count;
  },
  replaceAll: (text: string, replacement: string, key: TextKey): number => {
    let count = 0;
    apply((p) => {
      const r = replaceText(p, key, text.trim(), replacement);
      count = r.count;
      return r.project;
    });
    return count;
  },
  /** "Gehe zu": a row number selects that task, a date scrolls the chart there. */
  goTo: (text: string): string | void => {
    const s = getState();
    const t = text.trim();
    if (/^\d+$/.test(t)) {
      const task = s.project.tasks[+t - 1];
      if (!task) return `Es gibt keinen Vorgang Nr. ${t}.`;
      actions.reveal(task.id);
      set({ selection: [task.id], view: 'gantt' });
      actions.scrollTo(task.id);
      return;
    }
    const d = t.toLowerCase() === 'heute' ? todayDay() : parseDate(t);
    if (d === undefined) return 'Bitte eine Vorgangsnummer, ein Datum (z. B. 14.12.2026) oder „heute“ eingeben.';
    set({ scrollDate: { day: d, n: (s.scrollDate?.n ?? 0) + 1 } });
  },
  askGoTo: () =>
    set({ dialog: { type: 'prompt', title: 'Gehe zu', label: 'Vorgangsnummer, Datum oder „heute“', value: '', ok: (text) => actions.goTo(text) } }),
  split: () => {
    const sel = getState().selection;
    if (sel.length) set({ dialog: { type: 'split', id: sel[0] } });
  },
  clearSplits: () => apply((p) => clearSplits(p, getState().selection)),
  info: () => {
    const sel = getState().selection;
    if (sel.length) set({ dialog: { type: 'task', id: sel[0] } });
  },
  zoom: (d: 1 | -1) => {
    // the next step above or below, wherever wheel or slider left the zoom
    const z = getState().zoom;
    const next = d > 0 ? ZOOMS.find((x) => x > z * 1.01) : [...ZOOMS].reverse().find((x) => x < z * 0.99);
    if (next !== undefined) zoomTo(next);
  },
  fit: () => {
    const p = getState().project;
    const days = projectFinish(p) - firstDay(p) + 14;
    // the room the chart really has: the pane as it is on screen, less the lane labels
    const pane = document.querySelector<HTMLElement>('.chart-pane, .lane-view');
    const room = pane ? pane.clientWidth - (pane.classList.contains('lane-view') ? 210 : 0) - 50 : window.innerWidth - 780;
    const want = Math.max(room, 200) / days;
    // whole pixels where a day is wide enough to see, else exactly what fits
    zoomTo(want >= 3 ? Math.floor(want) : want);
    set({ scrollDate: { day: firstDay(p) - Math.round(20 / Math.max(want, 0.4)), n: (getState().scrollDate?.n ?? 0) + 1 } });
  },
};

/** The right-click menu of a task, in the table and on its bar. */
export function taskMenu(): MenuItem[] {
  const s = getState();
  const n = s.selection.length;
  const sel = s.project.tasks.filter((t) => s.selection.includes(t.id));
  const allOff = n > 0 && sel.every((t) => t.inactive);
  return [
    { label: 'Ausschneiden', hint: '⌘X', disabled: !n, run: () => actions.copy(true) },
    { label: 'Kopieren', hint: '⌘C', disabled: !n, run: () => actions.copy() },
    { label: 'Einfügen', hint: '⌘V', disabled: !s.clipboard, run: actions.paste },
    {},
    { label: 'Vorgang einfügen', hint: 'Einfg', run: () => actions.insert('task') },
    { label: 'Meilenstein einfügen', run: () => actions.insert('milestone') },
    { label: 'Periodischen Vorgang einfügen …', run: () => set({ dialog: { type: 'recurring' } }) },
    { label: 'Löschen', hint: 'Entf', disabled: !n, run: actions.remove },
    {},
    { label: 'Tiefer stufen', disabled: !n, run: () => actions.indent(1) },
    { label: 'Höher stufen', disabled: !n, run: () => actions.indent(-1) },
    { label: 'Verknüpfen', hint: '⌘F2', disabled: n < 2, run: actions.link },
    { label: 'Verknüpfung aufheben', disabled: !n, run: actions.unlink },
    {},
    { label: allOff ? 'Aktivieren' : 'Deaktivieren', disabled: !n, run: () => actions.setInactive(!allOff) },
    { label: 'Vorgang unterbrechen …', disabled: n !== 1 || !!sel[0]?.summary || (sel[0]?.duration ?? 0) < 2, run: actions.split },
    { label: 'Zum Vorgang scrollen', hint: '⌘⇧F5', disabled: !n, run: () => actions.scrollTo() },
    { label: 'Vorgangsinspektor …', disabled: n !== 1, run: actions.inspect },
    { label: 'Balken formatieren …', disabled: !n, run: () => set({ dialog: { type: 'barFormat' } }) },
    {
      label: sel.length > 0 && sel.every((t) => t.timeline) ? 'Von der Zeitachse entfernen' : 'Zur Zeitachse hinzufügen',
      disabled: !n,
      run: () => {
        const on = !sel.every((t) => t.timeline);
        apply((p) => ({ ...p, tasks: p.tasks.map((t) => (s.selection.includes(t.id) ? { ...t, timeline: on || undefined } : t)) }));
      },
    },
    { label: 'Informationen …', disabled: !n, run: actions.info },
  ];
}
