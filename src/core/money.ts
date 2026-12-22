import { getCal } from './calendar';
import { day, ymd } from './dates';
import { totalsOf, workDaysOf } from './resources';
import { projectFinish, schedule } from './scheduler';
import type { Gewerk, Project, Stoerung, Task } from './types';

// ---------- cost tracking by trade and DIN 276 ----------

export interface KostenRow {
  gewerk: Gewerk;
  /** first level of the cost group, e.g. "300"; '' without one */
  gruppe: string;
  /** cost of the tasks of this trade in the schedule */
  plan: number;
  /** own forecast, else contract sum, else budget */
  prognose?: number;
  prognoseAuto: boolean;
  /** forecast minus budget; above 0 = over budget */
  abweichung?: number;
  /** invoiced / contract sum, 0..1 and above */
  stand?: number;
}

export interface KostenSum {
  budget: number;
  vergabe: number;
  abgerechnet: number;
  prognose: number;
  plan: number;
  abweichung: number;
}

export const kgGruppe = (kg?: string): string => {
  const m = /^\s*(\d)\d{2}/.exec(kg ?? '');
  return m ? `${m[1]}00` : '';
};

/** Names of the first level of DIN 276. */
export const KG_NAMEN: Record<string, string> = {
  '100': 'Grundstück',
  '200': 'Vorbereitende Maßnahmen',
  '300': 'Bauwerk – Baukonstruktionen',
  '400': 'Bauwerk – Technische Anlagen',
  '500': 'Außenanlagen und Freiflächen',
  '600': 'Ausstattung und Kunstwerke',
  '700': 'Baunebenkosten',
  '800': 'Finanzierung',
};

export function kostenRows(p: Project): KostenRow[] {
  const sums = totalsOf(p);
  const plan = new Map<string, number>();
  for (const t of p.tasks) {
    if (t.summary || t.inactive || !t.gewerk) continue;
    const x = sums.get(t.id);
    if (x) plan.set(t.gewerk, (plan.get(t.gewerk) ?? 0) + x.fixed + x.resCost);
  }
  return p.gewerke.map((g) => {
    const prognose = g.prognose ?? g.vergabe ?? g.budget;
    return {
      gewerk: g,
      gruppe: kgGruppe(g.kg),
      plan: plan.get(g.name) ?? 0,
      prognose,
      prognoseAuto: g.prognose === undefined,
      abweichung: prognose !== undefined && g.budget !== undefined ? prognose - g.budget : undefined,
      stand: g.vergabe ? (g.abgerechnet ?? 0) / g.vergabe : undefined,
    };
  });
}

export function kostenSum(rows: KostenRow[]): KostenSum {
  const s: KostenSum = { budget: 0, vergabe: 0, abgerechnet: 0, prognose: 0, plan: 0, abweichung: 0 };
  for (const r of rows) {
    s.budget += r.gewerk.budget ?? 0;
    s.vergabe += r.gewerk.vergabe ?? 0;
    s.abgerechnet += r.gewerk.abgerechnet ?? 0;
    s.prognose += r.prognose ?? 0;
    s.plan += r.plan;
    s.abweichung += r.abweichung ?? 0;
  }
  return s;
}

/** Rows by first level of the cost group, groups in ascending order, those without one last. */
export function kostenGruppen(rows: KostenRow[]): { gruppe: string; name: string; rows: KostenRow[]; sum: KostenSum }[] {
  const keys = [...new Set(rows.map((r) => r.gruppe))].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)));
  return keys.map((k) => {
    const list = rows.filter((r) => r.gruppe === k);
    return { gruppe: k, name: k ? `KG ${k}${KG_NAMEN[k] ? ` – ${KG_NAMEN[k]}` : ''}` : 'Ohne Kostengruppe', rows: list, sum: kostenSum(list) };
  });
}

// ---------- fee plan ----------

/** Shares of the Leistungsphasen for buildings and interiors, § 34 HOAI; index = LPH. */
export const HOAI_GEBAEUDE = [0, 2, 7, 15, 3, 25, 10, 4, 32, 2];

export interface HonorarRow {
  lph: number;
  anteil: number;
  betrag: number;
  /** span of the tasks of this phase in the plan */
  start?: number;
  finish?: number;
}

export interface HonorarPlan {
  rows: HonorarRow[];
  /** sum of the shares in percent */
  anteile: number;
  months: { y: number; m: number; amount: number; cumulative: number }[];
  /** money of phases that have a share but no task in the plan */
  ohneZeitraum: number;
}

/** Spreads the fee of every phase evenly over the calendar days its tasks cover. */
export function honorarPlan(p: Project, h: { summe: number; anteile: number[] }): HonorarPlan {
  const perMonth = new Map<number, number>();
  const rows: HonorarRow[] = [];
  let ohneZeitraum = 0;
  for (let lph = 0; lph < 10; lph++) {
    const anteil = h.anteile[lph] ?? 0;
    const betrag = (h.summe * anteil) / 100;
    let list = p.tasks.filter((t) => t.lph === lph && !t.inactive && !t.summary);
    if (!list.length) list = p.tasks.filter((t) => t.lph === lph && !t.inactive);
    const row: HonorarRow = { lph, anteil, betrag };
    if (list.length) {
      row.start = Math.min(...list.map((t) => t.start));
      row.finish = Math.max(...list.map((t) => t.finish));
      const days = row.finish - row.start + 1;
      if (betrag) {
        for (let d = row.start; d <= row.finish; d++) {
          const { y, m } = ymd(d);
          perMonth.set(y * 12 + m - 1, (perMonth.get(y * 12 + m - 1) ?? 0) + betrag / days);
        }
      }
    } else ohneZeitraum += betrag;
    rows.push(row);
  }
  const keys = [...perMonth.keys()].sort((a, b) => a - b);
  const months: HonorarPlan['months'] = [];
  let cumulative = 0;
  if (keys.length) {
    for (let k = keys[0]; k <= keys[keys.length - 1]; k++) {
      const amount = perMonth.get(k) ?? 0;
      cumulative += amount;
      months.push({ y: Math.floor(k / 12), m: (k % 12) + 1, amount, cumulative });
    }
  }
  return { rows, anteile: rows.reduce((s, r) => s + r.anteil, 0), months, ohneZeitraum };
}

// ---------- bad weather ----------

/** An assumption to start from, January first; the planner adjusts it to place and trade. */
export const WETTER_ANNAHME = [5, 5, 3, 1, 1, 1, 1, 1, 1, 1, 3, 5];
export const WETTER_TEXT = 'Schlechtwetter (Ansatz)';
export const WETTER_CAUSE = 'Witterung';
/** Trades that usually work outdoors, matched by name. */
export const WETTER_GEWERKE = ['erdbau', 'erdarbeit', 'rohbau', 'dach', 'fassade', 'gerüst', 'außenanlage', 'aussenanlage'];

const isAnsatz = (s: Stoerung) => s.text === WETTER_TEXT && s.cause === WETTER_CAUSE;

/** The plan without the weather allowances entered earlier. */
export function ohneWetterAnsatz(p: Project): Project {
  if (!p.tasks.some((t) => t.stoerungen?.some(isAnsatz))) return p;
  return schedule({
    ...p,
    tasks: p.tasks.map((t) => {
      if (!t.stoerungen?.some(isAnsatz)) return t;
      const rest = t.stoerungen.filter((s) => !isAnsatz(s));
      return { ...t, stoerungen: rest.length ? rest : undefined };
    }),
  });
}

export interface WetterRow {
  task: Task;
  /** expected loss in working days, not rounded */
  ausfall: number;
  /** what would be entered as a disturbance; 0 = nothing */
  tage: number;
}

export interface WetterReport {
  rows: WetterRow[];
  ausfall: number;
  tage: number;
  /** working days the project end moves when the loss is entered */
  endDelta: number;
  /** whether allowances are in the plan already */
  eingetragen: boolean;
}

/**
 * Expected loss of every weather-dependent task: for each month, the share of the month's
 * working days the task covers, times the bad-weather days expected for that month.
 * Allowances entered earlier are taken out first, so that the result does not feed on itself.
 */
export function wetterAusfall(p: Project, tage: number[] = p.wetterTage ?? WETTER_ANNAHME): WetterReport {
  const eingetragen = p.tasks.some((t) => t.stoerungen?.some(isAnsatz));
  const base = ohneWetterAnsatz(p);
  const cal = getCal(base.calendar);
  const monthDays = new Map<number, number>();
  const rows: WetterRow[] = [];
  for (const t of base.tasks) {
    if (!t.wetter || t.summary || t.inactive) continue;
    const per = new Map<number, number>();
    for (const d of workDaysOf(base, t)) {
      const { y, m } = ymd(d);
      per.set(y * 12 + m - 1, (per.get(y * 12 + m - 1) ?? 0) + 1);
    }
    let ausfall = 0;
    for (const [k, n] of per) {
      let all = monthDays.get(k);
      if (all === undefined) {
        const y = Math.floor(k / 12);
        const m = (k % 12) + 1;
        const first = day(y, m, 1);
        const last = (m === 12 ? day(y + 1, 1, 1) : day(y, m + 1, 1)) - 1;
        monthDays.set(k, (all = cal.workdaysBetween(first, last)));
      }
      if (all > 0) ausfall += Math.min(1, n / all) * Math.max(0, tage[k % 12] ?? 0);
    }
    rows.push({ task: t, ausfall, tage: Math.round(ausfall) });
  }
  const withLoss = applyWetter(base, rows);
  return {
    rows,
    ausfall: rows.reduce((s, r) => s + r.ausfall, 0),
    tage: rows.reduce((s, r) => s + r.tage, 0),
    endDelta: withLoss === base ? 0 : cal.span(projectFinish(base), projectFinish(withLoss)),
    eingetragen,
  };
}

function applyWetter(base: Project, rows: WetterRow[]): Project {
  const by = new Map(rows.filter((r) => r.tage >= 1).map((r) => [r.task.id, r.tage]));
  if (!by.size) return base;
  return schedule({
    ...base,
    tasks: base.tasks.map((t) => {
      const days = by.get(t.id);
      if (!days) return t;
      const list = t.stoerungen ?? [];
      const id = list.reduce((m, s) => Math.max(m, s.id), 0) + 1;
      return { ...t, stoerungen: [...list, { id, date: t.start, text: WETTER_TEXT, days, cause: WETTER_CAUSE }] };
    }),
  });
}

/** Enters the expected loss as one disturbance per task; earlier allowances are replaced. */
export function wetterEintragen(p: Project, tage: number[] = p.wetterTage ?? WETTER_ANNAHME): Project {
  const r = wetterAusfall(p, tage);
  return applyWetter(ohneWetterAnsatz(p), r.rows);
}

/** Tasks whose trade usually works outdoors and that are not marked yet. */
export function wetterVorschlag(p: Project): Task[] {
  return p.tasks.filter((t) => !t.summary && !t.inactive && !t.wetter && t.duration > 0 && !!t.gewerk && WETTER_GEWERKE.some((w) => t.gewerk!.toLowerCase().includes(w)));
}
