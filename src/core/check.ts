import { usageOf } from './resources';
import { parents } from './scheduler';
import type { Project, Task } from './types';

export type Severity = 'bad' | 'warn' | 'info';
export const SEVERITY_DE: Record<Severity, string> = { bad: 'Fehler', warn: 'Auffällig', info: 'Hinweis' };

export interface Finding {
  key: string;
  severity: Severity;
  title: string;
  /** Why it matters and what to do. */
  why: string;
  tasks: Task[];
  /** Share of the tasks checked, 0..1, where a limit applies. */
  share?: number;
  /** Limit of the share above which the finding counts. */
  limit?: number;
}

export interface PlanCheck {
  findings: Finding[];
  /** Tasks that were looked at: no summaries, no inactive ones. */
  checked: number;
  /** Open (not finished) tasks among them. */
  open: number;
  /** 0–100; 100 = nothing found. */
  score: number;
}

export interface CheckOptions {
  /** Longest sensible task in working days. */
  maxDuration: number;
  /** Total slack in working days above which a task is probably not linked properly. */
  maxSlack: number;
}

export const CHECK_DEFAULTS: CheckOptions = { maxDuration: 44, maxSlack: 44 };

/**
 * Looks at the craft of a schedule, in the spirit of the usual schedule checks (e.g. the 14 points of the DCMA):
 * open ends, hard dates, long tasks, negative slack and so on. Thresholds are rules of thumb.
 */
export function checkPlan(p: Project, now: number, o: CheckOptions = CHECK_DEFAULTS): PlanCheck {
  const leaves = p.tasks.filter((t) => !t.summary && !t.inactive);
  const open = leaves.filter((t) => t.percent < 100);
  const hasSucc = new Set<number>();
  for (const t of p.tasks) if (!t.inactive) for (const l of t.preds) hasSucc.add(l.pred);
  // a link on a summary holds for everything below it
  const par = parents(p.tasks);
  const linked = (t: Task, test: (x: Task) => boolean): boolean => {
    for (let i = index.get(t.id)!; i >= 0; i = par[i]) if (test(p.tasks[i])) return true;
    return false;
  };
  const index = new Map(p.tasks.map((t, i) => [t.id, i]));
  const followed = (t: Task) => linked(t, (x) => hasSucc.has(x.id));
  const first = leaves.reduce((m, t) => Math.min(m, t.start), Infinity);
  const last = leaves.reduce((m, t) => Math.max(m, t.finish), -Infinity);
  const findings: Finding[] = [];
  const add = (key: string, severity: Severity, title: string, why: string, tasks: Task[], limit?: number) => {
    if (!tasks.length) return;
    const share = open.length ? tasks.length / open.length : 0;
    // below its limit a finding is only a note
    findings.push({ key, severity: limit !== undefined && share <= limit && severity !== 'bad' ? 'info' : severity, title, why, tasks, share, limit });
  };

  add('noSucc', 'warn', 'Vorgänge ohne Nachfolger', 'Ein Vorgang ohne Nachfolger kann sich verspäten, ohne dass der Plan es zeigt. Nur der letzte Vorgang oder Meilenstein darf offen enden.', open.filter((t) => !followed(t) && t.finish < last), 0.05);
  add('noPred', 'warn', 'Vorgänge ohne Vorgänger', 'Ohne Vorgänger hängt der Vorgang nur am Projektanfang oder an einem festen Termin. Nur der erste Vorgang darf so beginnen.', open.filter((t) => !linked(t, (x) => x.preds.length > 0) && t.start > first && !t.manual), 0.05);
  add('hard', 'warn', 'Harte Termineinschränkungen', '„Muss anfangen am“, „Muss enden am“ und „… nicht später als“ halten den Vorgang fest, auch wenn die Vorgänger rutschen. Besser: Stichtag setzen und verknüpfen.', open.filter((t) => ['MSO', 'MFO', 'SNLT', 'FNLT'].includes(t.constraint)), 0.05);
  add('soft', 'info', 'Feste Anfangs- oder Endtermine („nicht früher als“)', 'Unkritisch, wenn es einen Grund gibt (Lieferung, Genehmigung). Viele davon ersetzen aber Verknüpfungen.', open.filter((t) => ['SNET', 'FNET'].includes(t.constraint) && !t.manual), 0.15);
  add('manual', 'warn', 'Manuell geplante Vorgänge', 'Manuell geplante Vorgänge folgen ihren Verknüpfungen nicht. Für einen Plan, der fortgeschrieben wird, automatisch planen.', open.filter((t) => t.manual), 0.05);
  add('negSlack', 'bad', 'Negativer Puffer', 'Der Vorgang müsste früher fertig sein, als der Plan es hergibt: ein Stichtag oder eine Einschränkung ist nicht zu halten.', open.filter((t) => (t.slack ?? 0) < 0));
  add('deadline', 'bad', 'Stichtag überschritten', 'Das Ende liegt nach dem Stichtag des Vorgangs.', open.filter((t) => t.deadline !== undefined && t.finish > t.deadline));
  add('long', 'warn', `Vorgänge länger als ${o.maxDuration} Arbeitstage`, 'Lange Vorgänge lassen sich schlecht verfolgen und verstecken Abhängigkeiten. In Abschnitte oder Segmente teilen.', open.filter((t) => !t.elapsed && t.duration > o.maxDuration), 0.05);
  add('bigSlack', 'warn', `Gesamtpuffer über ${o.maxSlack} Arbeitstage`, 'Sehr viel Puffer heißt meist: Es fehlt ein Nachfolger.', open.filter((t) => (t.slack ?? 0) > o.maxSlack && followed(t)), 0.05);
  add('lead', 'warn', 'Negative Zeitabstände (Überlappung)', 'Ein Nachfolger, der vor dem Ende des Vorgängers beginnt, ist schwer zu prüfen. Besser den Vorgänger teilen und Anfang–Anfang verknüpfen.', open.filter((t) => t.preds.some((l) => l.lag < 0)));
  add('lag', 'info', 'Zeitabstände über 10 Tage', 'Lange Wartezeiten in einer Verknüpfung sind unsichtbare Vorgänge (z. B. Lieferzeit, Trocknung). Als eigenen Vorgang zeigen.', open.filter((t) => t.preds.some((l) => l.unit !== '%' && l.lag > 10)), 0.05);
  add('linkType', 'info', 'Andere Verknüpfungen als Ende–Anfang', 'Anfang–Anfang und Ende–Ende sind in Ordnung, in großer Zahl machen sie den kritischen Weg schwer lesbar. Anfang–Ende ist fast immer ein Versehen.', open.filter((t) => t.preds.some((l) => l.type !== 'FS')), 0.1);
  add('summaryLink', 'warn', 'Verknüpfungen an Sammelvorgängen', 'Verknüpfungen gehören an die Vorgänge, nicht an die Überschrift: sonst ist unklar, welcher Vorgang wartet.', p.tasks.filter((t) => t.summary && !t.inactive && (t.preds.length > 0 || hasSucc.has(t.id))));
  add('estimated', 'info', 'Geschätzte Dauern („?“)', 'Dauern mit Fragezeichen sind noch nicht bestätigt.', open.filter((t) => t.estimated));
  add('notStarted', 'warn', 'Hätte beginnen müssen, steht aber auf 0 %', 'Der Anfang liegt vor dem Stichtag, Fortschritt ist nicht gemeldet. Fortschritt eintragen oder den Rest neu terminieren.', open.filter((t) => t.percent === 0 && t.duration > 0 && t.start < now));
  add('overdue', 'bad', 'Hätte fertig sein müssen', 'Das Ende liegt vor dem Stichtag, der Vorgang ist nicht abgeschlossen.', open.filter((t) => t.finish < now && (t.percent > 0 || t.duration === 0)));
  add('future', 'bad', 'Fortschritt in der Zukunft', 'Ein Vorgang, der erst nach dem Stichtag beginnt, kann keinen Fortschritt haben.', leaves.filter((t) => t.percent > 0 && t.start > now));
  add('vertrag', 'info', 'Vertragstermine ohne Stichtag', 'Ein Vertragstermin ohne Stichtag zeigt keine Überschreitung an, wenn er rutscht.', open.filter((t) => t.vertrag && t.deadline === undefined));
  add('noGewerk', 'info', 'Vorgänge ohne Gewerk', 'Ohne Gewerk fehlt der Vorgang in Bahnen, Kostenverfolgung und Auswertungen je Gewerk.', open.filter((t) => !t.gewerk && t.duration > 0), 0.1);
  if (p.tasks.some((t) => t.resources)) {
    const over = usageOf(p).over;
    add('overload', 'warn', 'Überlastete Ressourcen', 'Eine Ressource dieser Vorgänge ist an mindestens einem Tag über ihre Kapazität verplant.', open.filter((t) => over.has(t.id)));
  }
  const crit = open.filter((t) => t.critical && t.duration > 0);
  const work = open.filter((t) => t.duration > 0);
  if (work.length >= 10 && crit.length / work.length > 0.5) add('critical', 'info', 'Mehr als die Hälfte der Vorgänge ist kritisch', 'Der Plan hat kaum Puffer. Das kann stimmen, oft sind es aber zu starre Verknüpfungen.', crit);

  const order: Severity[] = ['bad', 'warn', 'info'];
  findings.sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
  const penalty = findings.reduce((s, f) => s + (f.severity === 'bad' ? 12 : f.severity === 'warn' ? 6 : 0), 0);
  return { findings, checked: leaves.length, open: open.length, score: Math.max(0, 100 - penalty) };
}
