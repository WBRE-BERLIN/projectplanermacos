import { getCal } from './calendar';
import type { Cal } from './calendar';
import { day, ymd } from './dates';
import { blankTask, newProject } from './ops';
import { schedule } from './scheduler';
import type { ConstraintType, LinkType, Project, Task } from './types';

// ---------------------------------------------------------------------------------------------
// Blocks of tasks: the common form of templates, building blocks and the generators below
// ---------------------------------------------------------------------------------------------

/** A task of a block. `level` is relative to the block (0 = top), `preds` point at rows of the block. */
export interface BlockTask {
  name: string;
  level?: number;
  /** Working days; calendar days with `elapsed`. Default 1, 0 = milestone. */
  dur?: number;
  elapsed?: boolean;
  lph?: number;
  gewerk?: string;
  bereich?: string;
  /** [row index within the block, type, lag in working days] */
  preds?: [number, LinkType?, number?][];
  segments?: [string, number][];
  constraint?: ConstraintType;
  constraintDate?: number;
  rolle?: Task['rolle'];
  vertrag?: Task['vertrag'];
  entscheidung?: boolean;
}

/** Turns block rows into tasks with ids from `firstId`, at outline level `baseLevel`. */
function blockTasks(rows: BlockTask[], firstId: number, baseLevel: number, start: number, patch: (t: Task, r: BlockTask) => Task = (t) => t): Task[] {
  let segId = 1;
  return rows.map((r, i) =>
    patch(
      {
        ...blankTask(firstId + i, baseLevel + (r.level ?? 0), start),
        name: r.name,
        duration: r.dur ?? 1,
        elapsed: r.elapsed || undefined,
        lph: r.lph,
        gewerk: r.gewerk,
        bereich: r.bereich,
        rolle: r.rolle,
        vertrag: r.vertrag,
        entscheidung: r.entscheidung || undefined,
        constraint: r.constraint ?? 'ASAP',
        constraintDate: r.constraintDate,
        preds: (r.preds ?? []).map(([k, type, lag]) => ({ pred: firstId + k, type: type ?? 'FS', lag: lag ?? 0 })),
        segments: r.segments?.map(([n, d]) => ({ id: segId++, name: n, duration: d })),
      },
      r,
    ),
  );
}

/** Adds gewerke that the new tasks use and the plan does not know yet. */
function withGewerke(p: Project, tasks: Task[]): Project['gewerke'] {
  const known = new Set(p.gewerke.map((g) => g.name));
  const out = [...p.gewerke];
  for (const t of tasks) {
    if (t.gewerk && !known.has(t.gewerk)) {
      known.add(t.gewerk);
      out.push({ name: t.gewerk, color: '#4f7fd9' });
    }
  }
  return out;
}

/** Appends block rows at the end of the plan, top level. */
function appendBlock(p: Project, rows: BlockTask[]): Project {
  const tasks = blockTasks(rows, p.nextId, 1, p.start);
  return schedule({ ...p, tasks: [...p.tasks, ...tasks], gewerke: withGewerke(p, tasks), nextId: p.nextId + tasks.length });
}

// ---------------------------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------------------------

interface Row extends Omit<BlockTask, 'preds' | 'level'> {
  key?: string;
  level: number;
  preds?: [string, LinkType?, number?][];
}

function build(name: string, rows: Row[]): Project {
  const p = newProject(name);
  const idx = new Map<string, number>();
  rows.forEach((r, i) => r.key && idx.set(r.key, i));
  const block: BlockTask[] = rows.map((r) => ({ ...r, level: r.level - 1, preds: (r.preds ?? []).map(([k, t, l]) => [idx.get(k)!, t, l] as [number, LinkType?, number?]) }));
  const tasks = blockTasks(block, 1, 1, p.start);
  return schedule({ ...p, tasks, gewerke: withGewerke(p, tasks), nextId: tasks.length + 1 });
}

/** Refurbishment of an existing building while parts of it stay in use. */
export function sanierungTemplate(): Project {
  const P = 'Planung';
  return build('Sanierung im Bestand – Rahmenterminplan', [
    { name: 'Grundlagen und Bestand', level: 1 },
    { key: 'auf', name: 'Bestandsaufnahme und Aufmaß', level: 2, dur: 15, lph: 1, gewerk: P },
    { key: 'schad', name: 'Schadstoffuntersuchung', level: 2, dur: 15, lph: 1, gewerk: P, preds: [['auf', 'SS', 5]] },
    { key: 'trag', name: 'Untersuchung Tragwerk und Brandschutz im Bestand', level: 2, dur: 15, lph: 1, gewerk: P, preds: [['auf', 'SS', 5]] },
    { key: 'denk', name: 'Abstimmung Denkmalschutz', level: 2, dur: 20, lph: 2, gewerk: 'Behörde', preds: [['auf']] },

    { name: 'Planung', level: 1 },
    { key: 'vor', name: 'Vorplanung mit Sanierungskonzept', level: 2, dur: 25, lph: 2, gewerk: P, preds: [['schad'], ['trag']] },
    { key: 'entw', name: 'Entwurfsplanung und Kostenberechnung', level: 2, dur: 30, lph: 3, gewerk: P, preds: [['vor'], ['denk']] },
    { key: 'f3', name: 'Freigabe Entwurf durch Bauherrn', level: 2, dur: 0, lph: 3, gewerk: 'Bauherr', preds: [['entw', 'FS', 5]] },
    { key: 'antrag', name: 'Bauantrag erstellen und einreichen', level: 2, dur: 15, lph: 4, gewerk: P, preds: [['f3']] },
    { key: 'bg', name: 'Prüfung und Baugenehmigung', level: 2, dur: 60, lph: 4, gewerk: 'Behörde', preds: [['antrag']] },
    { key: 'ap', name: 'Ausführungsplanung', level: 2, dur: 40, lph: 5, gewerk: P, preds: [['f3']] },

    { name: 'Vergabe', level: 1 },
    { key: 'lv', name: 'Leistungsverzeichnisse', level: 2, dur: 20, lph: 6, gewerk: 'Vergabe', preds: [['ap', 'SS', 15]] },
    { key: 'ang', name: 'Angebotsphase', level: 2, dur: 20, lph: 7, gewerk: 'Vergabe', preds: [['lv']] },
    { key: 'verg', name: 'Wertung und Beauftragung', level: 2, dur: 15, lph: 7, gewerk: 'Vergabe', preds: [['ang']] },

    { name: 'Ausführung', level: 1 },
    { key: 'frei', name: 'Freizug und Interimsmaßnahmen', level: 2, dur: 15, lph: 8, gewerk: 'Bauherr', preds: [['verg'], ['bg']] },
    { key: 'be', name: 'Baustelleneinrichtung und Schutzmaßnahmen', level: 2, dur: 5, lph: 8, gewerk: 'Baustelleneinrichtung', preds: [['frei']] },
    { key: 'schadsan', name: 'Schadstoffsanierung', level: 2, dur: 20, lph: 8, gewerk: 'Abbruch', preds: [['be']] },
    { key: 'abbr', name: 'Entkernung und Abbruch', level: 2, dur: 25, lph: 8, gewerk: 'Abbruch', preds: [['schadsan']] },
    { key: 'roh', name: 'Rohbau- und Ertüchtigungsarbeiten', level: 2, dur: 30, lph: 8, gewerk: 'Rohbau', preds: [['abbr']] },
    { key: 'dach', name: 'Dachsanierung', level: 2, dur: 25, lph: 8, gewerk: 'Dach', preds: [['roh', 'SS', 10]] },
    { key: 'fass', name: 'Fassade und Fenster', level: 2, dur: 35, lph: 8, gewerk: 'Fassade', preds: [['roh', 'SS', 15]] },
    { key: 'tga', name: 'TGA Rohinstallation', level: 2, dur: 35, lph: 8, gewerk: 'HLS', preds: [['roh']] },
    { key: 'elt', name: 'Elektro Rohinstallation', level: 2, dur: 30, lph: 8, gewerk: 'Elektro', preds: [['roh']] },
    { key: 'tb', name: 'Trockenbau', level: 2, dur: 30, lph: 8, gewerk: 'Trockenbau', preds: [['tga', 'SS', 15], ['elt', 'SS', 15]] },
    { key: 'estr', name: 'Estrich', level: 2, dur: 10, lph: 8, gewerk: 'Estrich', preds: [['tb', 'FS', -10], ['tga']] },
    { key: 'trock', name: 'Trocknungszeit Estrich', level: 2, dur: 28, elapsed: true, lph: 8, gewerk: 'Estrich', preds: [['estr']] },
    { key: 'maler', name: 'Maler- und Bodenbelagsarbeiten', level: 2, dur: 25, lph: 8, gewerk: 'Maler', preds: [['trock'], ['tb']] },
    { key: 'fein', name: 'TGA und Elektro Feininstallation', level: 2, dur: 15, lph: 8, gewerk: 'HLS', preds: [['maler', 'SS', 10]] },
    { key: 'abn', name: 'Abnahmen und Inbetriebnahme', level: 2, dur: 10, lph: 8, gewerk: 'Bauherr', preds: [['fein'], ['maler'], ['fass'], ['dach']] },
    { key: 'ueb', name: 'Übergabe an Nutzer', level: 2, dur: 0, lph: 8, gewerk: 'Bauherr', preds: [['abn']] },
  ]);
}

/** Fit-out of a rented area up to the handover to the tenant. */
export function mieterausbauTemplate(): Project {
  const P = 'Planung';
  return build('Mieterausbau – Terminplan', [
    { name: 'Grundlagen', level: 1 },
    { key: 'mv', name: 'Mietvertrag unterzeichnet', level: 2, dur: 0, lph: 0, gewerk: 'Bauherr' },
    { key: 'bed', name: 'Nutzerbedarf und Raumprogramm', level: 2, dur: 10, lph: 1, gewerk: 'Bauherr', preds: [['mv']] },
    { key: 'best', name: 'Bestandsprüfung Mietfläche und Schnittstellen Vermieter', level: 2, dur: 5, lph: 1, gewerk: P, preds: [['mv']] },

    { name: 'Planung', level: 1 },
    { key: 'bel', name: 'Belegungsplanung und Layout', level: 2, dur: 15, lph: 2, gewerk: P, preds: [['bed'], ['best']] },
    { key: 'fl', name: 'Freigabe Layout durch Mieter', level: 2, dur: 0, lph: 2, gewerk: 'Bauherr', preds: [['bel', 'FS', 5]] },
    { key: 'entw', name: 'Entwurf mit Mieterbaubeschreibung', level: 2, dur: 15, lph: 3, gewerk: P, preds: [['fl']] },
    { key: 'kost', name: 'Kostenberechnung und Abgrenzung Vermieter/Mieter', level: 2, dur: 5, lph: 3, gewerk: P, preds: [['entw', 'FF']] },
    { key: 'verm', name: 'Zustimmung Vermieter', level: 2, dur: 10, lph: 3, gewerk: 'Bauherr', preds: [['entw'], ['kost']] },
    { key: 'bs', name: 'Brandschutznachweis und Nutzungsänderung (falls nötig)', level: 2, dur: 30, lph: 4, gewerk: 'Behörde', preds: [['entw']] },
    { key: 'ap', name: 'Ausführungsplanung Ausbau und TGA', level: 2, dur: 20, lph: 5, gewerk: P, preds: [['verm']] },
    { key: 'bem', name: 'Bemusterung', level: 2, dur: 10, lph: 5, gewerk: 'Bauherr', preds: [['ap', 'SS', 5]] },

    { name: 'Vergabe', level: 1 },
    { key: 'lv', name: 'Leistungsverzeichnisse', level: 2, dur: 10, lph: 6, gewerk: 'Vergabe', preds: [['ap', 'SS', 10]] },
    { key: 'ang', name: 'Angebote einholen und werten', level: 2, dur: 15, lph: 7, gewerk: 'Vergabe', preds: [['lv']] },
    { key: 'auf', name: 'Beauftragung', level: 2, dur: 0, lph: 7, gewerk: 'Vergabe', preds: [['ang', 'FS', 5]] },
    { key: 'moeb', name: 'Bestellung Möbel und Langläufer', level: 2, dur: 40, lph: 7, gewerk: 'Bauherr', preds: [['bem']] },

    { name: 'Ausbau', level: 1 },
    { key: 'ueb', name: 'Übernahme der Mietfläche', level: 2, dur: 0, lph: 8, gewerk: 'Bauherr', preds: [['auf'], ['bs']] },
    { key: 'rueck', name: 'Rückbau und Baustelleneinrichtung', level: 2, dur: 5, lph: 8, gewerk: 'Baustelleneinrichtung', preds: [['ueb']] },
    { key: 'tb1', name: 'Trockenbau Ständerwerk und einseitige Beplankung', level: 2, dur: 10, lph: 8, gewerk: 'Trockenbau', preds: [['rueck']] },
    { key: 'tga', name: 'HLS-Installation', level: 2, dur: 15, lph: 8, gewerk: 'HLS', preds: [['tb1', 'SS', 3]] },
    { key: 'elt', name: 'Elektro- und Dateninstallation', level: 2, dur: 15, lph: 8, gewerk: 'Elektro', preds: [['tb1', 'SS', 3]] },
    { key: 'tb2', name: 'Trockenbau schließen, Decken', level: 2, dur: 10, lph: 8, gewerk: 'Trockenbau', preds: [['tga'], ['elt']] },
    { key: 'maler', name: 'Malerarbeiten', level: 2, dur: 8, lph: 8, gewerk: 'Maler', preds: [['tb2']] },
    { key: 'boden', name: 'Bodenbelag', level: 2, dur: 8, lph: 8, gewerk: 'Bodenbelag', preds: [['maler', 'SS', 4]] },
    { key: 'tuer', name: 'Türen, Glastrennwände, Einbauten', level: 2, dur: 8, lph: 8, gewerk: 'Trockenbau', preds: [['boden', 'SS', 3]] },
    { key: 'fein', name: 'Feininstallation und Inbetriebnahme TGA', level: 2, dur: 5, lph: 8, gewerk: 'Elektro', preds: [['maler'], ['boden']] },
    { key: 'moebl', name: 'Möblierung und IT', level: 2, dur: 5, lph: 8, gewerk: 'Bauherr', preds: [['fein'], ['tuer'], ['moeb']] },
    { key: 'abn', name: 'Abnahmen und Mängelbeseitigung', level: 2, dur: 5, lph: 8, gewerk: 'Bauherr', preds: [['fein'], ['tuer']] },
    { key: 'ein', name: 'Übergabe an Mieter, Einzug', level: 2, dur: 0, lph: 8, gewerk: 'Bauherr', preds: [['abn'], ['moebl']] },
  ]);
}

/** Project control after AHO booklet 9: project stages 1 to 5 from the controller's point of view. */
export function ahoTemplate(): Project {
  const S = 'Projektsteuerung';
  return build('Projektsteuerung nach AHO – Projektstufen 1–5', [
    { name: 'Projektstufe 1 – Projektvorbereitung', level: 1 },
    { key: 'ziel', name: 'Projektziele und Bedarfsplanung abstimmen', level: 2, dur: 15, lph: 0, gewerk: S },
    { key: 'org', name: 'Organisationshandbuch und Projektstruktur', level: 2, dur: 15, lph: 0, gewerk: S, preds: [['ziel', 'SS', 5]] },
    { key: 'rtp', name: 'Rahmenterminplan aufstellen', level: 2, dur: 10, lph: 0, gewerk: S, preds: [['ziel']] },
    { key: 'kr', name: 'Kostenrahmen und Mittelbedarf', level: 2, dur: 10, lph: 0, gewerk: S, preds: [['ziel']] },
    { key: 'plv', name: 'Vergabe der Planungsleistungen', level: 2, dur: 40, lph: 0, gewerk: 'Bauherr', preds: [['org'], ['kr']] },
    { key: 'e1', name: 'Entscheidung: Planungsauftrag', level: 2, dur: 0, lph: 0, gewerk: 'Bauherr', preds: [['plv'], ['rtp']] },

    { name: 'Projektstufe 2 – Planung', level: 1 },
    { key: 'lph12', name: 'Steuerung Grundlagenermittlung und Vorplanung', level: 2, dur: 45, lph: 2, gewerk: S, preds: [['e1']] },
    { key: 'p2', name: 'Prüfung Vorplanung, Kostenschätzung, Termine', level: 2, dur: 10, lph: 2, gewerk: S, preds: [['lph12']] },
    { key: 'e2', name: 'Entscheidung: Freigabe Vorplanung', level: 2, dur: 0, lph: 2, gewerk: 'Bauherr', preds: [['p2', 'FS', 5]] },
    { key: 'lph3', name: 'Steuerung Entwurfsplanung', level: 2, dur: 40, lph: 3, gewerk: S, preds: [['e2']] },
    { key: 'p3', name: 'Prüfung Entwurf und Kostenberechnung', level: 2, dur: 10, lph: 3, gewerk: S, preds: [['lph3']] },
    { key: 'e3', name: 'Entscheidung: Freigabe Entwurf', level: 2, dur: 0, lph: 3, gewerk: 'Bauherr', preds: [['p3', 'FS', 5]] },
    { key: 'lph4', name: 'Genehmigungsverfahren begleiten', level: 2, dur: 80, lph: 4, gewerk: S, preds: [['e3']] },
    { key: 'bg', name: 'Baugenehmigung liegt vor', level: 2, dur: 0, lph: 4, gewerk: 'Behörde', preds: [['lph4']] },

    { name: 'Projektstufe 3 – Ausführungsvorbereitung', level: 1 },
    { key: 'lph5', name: 'Steuerung Ausführungsplanung', level: 2, dur: 60, lph: 5, gewerk: S, preds: [['e3']] },
    { key: 'vst', name: 'Vergabestrategie und Vergabeterminplan', level: 2, dur: 10, lph: 6, gewerk: S, preds: [['e3']] },
    { key: 'lvp', name: 'Prüfung der Verdingungsunterlagen', level: 2, dur: 30, lph: 6, gewerk: S, preds: [['lph5', 'SS', 20], ['vst']] },
    { key: 'vv', name: 'Vergabeverfahren begleiten, Vergabevorschläge prüfen', level: 2, dur: 45, lph: 7, gewerk: S, preds: [['lvp', 'SS', 15]] },
    { key: 'ka', name: 'Kostenanschlag und Abgleich mit Budget', level: 2, dur: 10, lph: 7, gewerk: S, preds: [['vv', 'FF']] },
    { key: 'e4', name: 'Entscheidung: Baubeschluss und Beauftragung', level: 2, dur: 0, lph: 7, gewerk: 'Bauherr', preds: [['vv'], ['ka'], ['bg']] },

    { name: 'Projektstufe 4 – Ausführung', level: 1 },
    { key: 'bau', name: 'Steuerung der Bauausführung', level: 2, dur: 280, lph: 8, gewerk: S, preds: [['e4']] },
    { key: 'ber', name: 'Berichtswesen, Kosten- und Terminkontrolle', level: 2, dur: 280, lph: 8, gewerk: S, preds: [['bau', 'SS']] },
    { key: 'nm', name: 'Änderungs- und Nachtragsmanagement', level: 2, dur: 270, lph: 8, gewerk: S, preds: [['bau', 'SS', 10]] },
    { key: 'abn', name: 'Abnahmen und Inbetriebnahme koordinieren', level: 2, dur: 20, lph: 8, gewerk: S, preds: [['bau', 'FF']] },
    { key: 'ueb', name: 'Übergabe an Nutzer', level: 2, dur: 0, lph: 8, gewerk: 'Bauherr', preds: [['abn'], ['bau']] },

    { name: 'Projektstufe 5 – Projektabschluss', level: 1 },
    { key: 'kf', name: 'Kostenfeststellung und Schlussrechnungen', level: 2, dur: 60, lph: 9, gewerk: S, preds: [['ueb']] },
    { key: 'dok', name: 'Projektdokumentation zusammenstellen', level: 2, dur: 30, lph: 9, gewerk: S, preds: [['ueb']] },
    { key: 'gew', name: 'Mängelverfolgung und Gewährleistungsverzeichnis', level: 2, dur: 40, lph: 9, gewerk: S, preds: [['ueb']] },
    { key: 'ende', name: 'Projektabschluss', level: 2, dur: 0, lph: 9, gewerk: 'Bauherr', preds: [['kf'], ['dok'], ['gew']] },
  ]);
}

// ---------------------------------------------------------------------------------------------
// Building blocks and segment templates
// ---------------------------------------------------------------------------------------------

export interface Baustein {
  id: string;
  name: string;
  description: string;
  tasks: BlockTask[];
}

export const BAUSTEINE: Baustein[] = [
  {
    id: 'vergabe',
    name: 'Vergabe eines Gewerks',
    description: 'Vom Leistungsverzeichnis bis zum Zuschlag, mit Angebotsfrist in Kalendertagen.',
    tasks: [
      { name: 'Vergabe' },
      { name: 'Leistungsverzeichnis erstellen', level: 1, dur: 15, lph: 6 },
      { name: 'LV prüfen und freigeben', level: 1, dur: 5, lph: 6, rolle: 'Bauherr', preds: [[1]] },
      { name: 'Versand der Vergabeunterlagen', level: 1, dur: 0, lph: 7, preds: [[2]] },
      { name: 'Angebotsfrist', level: 1, dur: 21, elapsed: true, lph: 7, preds: [[3]] },
      { name: 'Prüfung und Wertung der Angebote', level: 1, dur: 10, lph: 7, preds: [[4]] },
      { name: 'Vergabevorschlag und Freigabe Bauherr', level: 1, dur: 5, lph: 7, rolle: 'Bauherr', preds: [[5]] },
      { name: 'Zuschlag', level: 1, dur: 0, lph: 7, preds: [[6]] },
    ],
  },
  {
    id: 'planlauf',
    name: 'Planlauf',
    description: 'Planerstellung, Prüfung, Überarbeitung und Freigabe.',
    tasks: [
      { name: 'Planlauf' },
      { name: 'Planerstellung', level: 1, dur: 15, lph: 5, rolle: 'Planer' },
      { name: 'Prüfung', level: 1, dur: 10, lph: 5, preds: [[1]] },
      { name: 'Überarbeitung', level: 1, dur: 5, lph: 5, rolle: 'Planer', preds: [[2]] },
      { name: 'Freigabe', level: 1, dur: 0, lph: 5, rolle: 'Bauherr', preds: [[3, 'FS', 3]] },
    ],
  },
  {
    id: 'baugenehmigung',
    name: 'Baugenehmigung',
    description: 'Bauantrag, Vollständigkeitsprüfung, Prüfung durch die Bauaufsicht, Genehmigung.',
    tasks: [
      { name: 'Baugenehmigung' },
      { name: 'Bauantrag erstellen', level: 1, dur: 20, lph: 4, gewerk: 'Planung', rolle: 'Planer' },
      { name: 'Bauantrag eingereicht', level: 1, dur: 0, lph: 4, gewerk: 'Planung', preds: [[1]] },
      { name: 'Vollständigkeitsprüfung', level: 1, dur: 10, lph: 4, gewerk: 'Behörde', rolle: 'Behörde', preds: [[2]] },
      { name: 'Nachforderungen bearbeiten', level: 1, dur: 10, lph: 4, gewerk: 'Planung', rolle: 'Planer', preds: [[3]] },
      { name: 'Prüfung durch Bauaufsicht', level: 1, dur: 60, lph: 4, gewerk: 'Behörde', rolle: 'Behörde', preds: [[4]] },
      { name: 'Baugenehmigung erteilt', level: 1, dur: 0, lph: 4, gewerk: 'Behörde', rolle: 'Behörde', preds: [[5]] },
    ],
  },
  {
    id: 'estrich',
    name: 'Estrich mit Trocknung',
    description: 'Estricheinbau und Trocknungszeit als fortlaufende Dauer, danach Belegreife.',
    tasks: [
      { name: 'Estrich' },
      { name: 'Dämmung und Randstreifen', level: 1, dur: 2, lph: 8, gewerk: 'Estrich' },
      { name: 'Estrich einbauen', level: 1, dur: 3, lph: 8, gewerk: 'Estrich', preds: [[1]] },
      { name: 'Trocknungszeit', level: 1, dur: 28, elapsed: true, lph: 8, gewerk: 'Estrich', preds: [[2]] },
      { name: 'CM-Messung, Belegreife', level: 1, dur: 0, lph: 8, gewerk: 'Estrich', preds: [[3]] },
    ],
  },
  {
    id: 'lieferung',
    name: 'Bauteil mit langer Lieferzeit',
    description: 'Für Aufzug, Fassade, Lüftungsgeräte, Trafo und Ähnliches: Werkplanung, Freigabe, Fertigung, Lieferung, Montage. Dauern sind Platzhalter – bitte nach Angebot der Firma eintragen.',
    tasks: [
      { name: 'Bauteil mit Lieferzeit' },
      { name: 'Auftrag erteilt', level: 1, dur: 0, lph: 7, rolle: 'Bauherr' },
      { name: 'Werk- und Montageplanung', level: 1, dur: 20, lph: 8, rolle: 'Firma', preds: [[1]] },
      { name: 'Prüfung und Freigabe der Werkplanung', level: 1, dur: 10, lph: 8, rolle: 'Planer', preds: [[2]] },
      { name: 'Fertigung und Lieferzeit', level: 1, dur: 84, elapsed: true, lph: 8, rolle: 'Firma', preds: [[3]] },
      { name: 'Anlieferung auf der Baustelle', level: 1, dur: 0, lph: 8, rolle: 'Firma', preds: [[4]] },
      { name: 'Montage', level: 1, dur: 15, lph: 8, rolle: 'Firma', preds: [[5]] },
    ],
  },
  {
    id: 'inbetriebnahme',
    name: 'Inbetriebnahme und Sachverständigenabnahmen',
    description: 'Vom Einregulieren der Technik über die Prüfungen durch Sachverständige bis zur Übergabe. Welche Prüfungen nötig sind, regeln Baugenehmigung und Landesrecht – die Liste ist ein Gerüst.',
    tasks: [
      { name: 'Inbetriebnahme und Abnahmen' },
      { name: 'Technische Anlagen fertig montiert', level: 1, dur: 0, lph: 8, rolle: 'Firma' },
      { name: 'Einregulierung und Probebetrieb', level: 1, dur: 15, lph: 8, rolle: 'Firma', preds: [[1]] },
      { name: 'Wirk-Prinzip-Prüfung (Zusammenwirken der Sicherheitstechnik)', level: 1, dur: 5, lph: 8, preds: [[2]] },
      { name: 'Sachverständigenprüfung Brandmelde- und Alarmierungsanlage', level: 1, dur: 3, lph: 8, preds: [[2]] },
      { name: 'Sachverständigenprüfung Lüftung und Entrauchung', level: 1, dur: 3, lph: 8, preds: [[2]] },
      { name: 'Sachverständigenprüfung Sicherheitsbeleuchtung und Elektro', level: 1, dur: 3, lph: 8, preds: [[2]] },
      { name: 'Prüfung der Aufzugsanlage', level: 1, dur: 2, lph: 8, preds: [[2]] },
      { name: 'Mängel aus den Prüfungen beseitigen', level: 1, dur: 10, lph: 8, rolle: 'Firma', preds: [[3], [4], [5], [6], [7]] },
      { name: 'Prüfberichte ohne wesentliche Mängel liegen vor', level: 1, dur: 0, lph: 8, preds: [[8]] },
      { name: 'Anzeige der Nutzungsaufnahme, Bauzustandsbesichtigung', level: 1, dur: 10, lph: 8, rolle: 'Behörde', preds: [[9]] },
      { name: 'Einweisung des Betreibers, Übergabe der Dokumentation', level: 1, dur: 5, lph: 8, preds: [[9]] },
      { name: 'Übergabe an den Nutzer', level: 1, dur: 0, lph: 8, rolle: 'Bauherr', preds: [[10], [11]] },
    ],
  },
  {
    id: 'abnahme',
    name: 'Abnahme mit Mängelbeseitigung',
    description: 'Vorbegehung, Abnahme, Mängelbeseitigung und Nachbegehung.',
    tasks: [
      { name: 'Abnahme' },
      { name: 'Vorbegehung', level: 1, dur: 2, lph: 8 },
      { name: 'Restarbeiten', level: 1, dur: 5, lph: 8, rolle: 'Firma', preds: [[1]] },
      { name: 'Abnahme', level: 1, dur: 0, lph: 8, rolle: 'Bauherr', preds: [[2]] },
      { name: 'Mängelbeseitigung', level: 1, dur: 15, lph: 8, rolle: 'Firma', preds: [[3]] },
      { name: 'Nachbegehung, Mängel abgemeldet', level: 1, dur: 0, lph: 8, preds: [[4]] },
    ],
  },
  {
    id: 'bemusterung',
    name: 'Bemusterung und Bestellung',
    description: 'Muster vorlegen, Entscheidung des Bauherrn, Bestellung, Lieferzeit und Einbau. Die Entscheidung erscheint in der Entscheidungsliste.',
    tasks: [
      { name: 'Bemusterung' },
      { name: 'Muster vorlegen', level: 1, dur: 10, lph: 8, rolle: 'Planer' },
      { name: 'Entscheidung Bauherr', level: 1, dur: 0, lph: 8, rolle: 'Bauherr', entscheidung: true, preds: [[1, 'FS', 5]] },
      { name: 'Bestellung', level: 1, dur: 3, lph: 8, rolle: 'Firma', preds: [[2]] },
      { name: 'Lieferzeit', level: 1, dur: 42, elapsed: true, lph: 8, rolle: 'Firma', preds: [[3]] },
      { name: 'Einbau', level: 1, dur: 5, lph: 8, rolle: 'Firma', preds: [[4]] },
    ],
  },
  {
    id: 'innenausbau',
    name: 'Innenausbau je Geschoss',
    description: 'Ausbaugewerke eines Geschosses in üblicher Reihenfolge.',
    tasks: [
      { name: 'Innenausbau Geschoss' },
      { name: 'Trockenbau Ständerwerk', level: 1, dur: 8, lph: 8, gewerk: 'Trockenbau' },
      { name: 'HLS Rohinstallation', level: 1, dur: 10, lph: 8, gewerk: 'HLS', preds: [[1, 'SS', 3]] },
      { name: 'Elektro Rohinstallation', level: 1, dur: 10, lph: 8, gewerk: 'Elektro', preds: [[1, 'SS', 3]] },
      { name: 'Trockenbau schließen', level: 1, dur: 6, lph: 8, gewerk: 'Trockenbau', preds: [[2], [3]] },
      { name: 'Estrich', level: 1, dur: 3, lph: 8, gewerk: 'Estrich', preds: [[4]] },
      { name: 'Trocknungszeit Estrich', level: 1, dur: 28, elapsed: true, lph: 8, gewerk: 'Estrich', preds: [[5]] },
      { name: 'Malerarbeiten', level: 1, dur: 8, lph: 8, gewerk: 'Maler', preds: [[6]] },
      { name: 'Bodenbelag', level: 1, dur: 6, lph: 8, gewerk: 'Bodenbelag', preds: [[7]] },
      { name: 'Feininstallation', level: 1, dur: 5, lph: 8, gewerk: 'Elektro', preds: [[7]] },
      { name: 'Geschoss fertig', level: 1, dur: 0, lph: 8, preds: [[8], [9]] },
    ],
  },
];

/**
 * Inserts a building block before row `index`, at the level of the row it displaces.
 * `gewerk` fills tasks that have none, `prefix` is put in front of the block's summary name.
 */
export function insertBaustein(p: Project, index: number, id: string, opts: { gewerk?: string; prefix?: string } = {}): { project: Project; ids: number[] } {
  const b = BAUSTEINE.find((x) => x.id === id);
  if (!b) return { project: p, ids: [] };
  const at = Math.min(Math.max(index, 0), p.tasks.length);
  const level = p.tasks[at]?.level ?? p.tasks[at - 1]?.level ?? 1;
  const tasks = blockTasks(b.tasks, p.nextId, level, p.start, (t, r) => ({
    ...t,
    gewerk: t.gewerk ?? opts.gewerk,
    name: (r.level ?? 0) === 0 && opts.prefix ? `${opts.prefix} ${t.name}`.trim() : t.name,
  }));
  const all = [...p.tasks.slice(0, at), ...tasks, ...p.tasks.slice(at)];
  return { project: schedule({ ...p, tasks: all, gewerke: withGewerke(p, tasks), nextId: p.nextId + tasks.length }), ids: tasks.map((t) => t.id) };
}

export const SEGMENT_VORLAGEN: { name: string; segments: { name: string; duration: number }[] }[] = [
  { name: 'Estrich', segments: [{ name: 'Dämmung', duration: 2 }, { name: 'Einbau', duration: 3 }, { name: 'Trocknung', duration: 20 }] },
  { name: 'Trockenbauwand', segments: [{ name: 'Ständerwerk', duration: 3 }, { name: 'Einseitig beplanken', duration: 2 }, { name: 'Installation', duration: 4 }, { name: 'Schließen und spachteln', duration: 3 }] },
  { name: 'Stahlbetondecke', segments: [{ name: 'Schalen', duration: 4 }, { name: 'Bewehren', duration: 3 }, { name: 'Betonieren', duration: 1 }, { name: 'Aushärten und ausschalen', duration: 7 }] },
  { name: 'Bad', segments: [{ name: 'Rohinstallation', duration: 3 }, { name: 'Abdichtung', duration: 2 }, { name: 'Fliesen', duration: 5 }, { name: 'Sanitärobjekte', duration: 2 }] },
  { name: 'Stahlbetonwände', segments: [{ name: 'Bewehren', duration: 2 }, { name: 'Schalen', duration: 2 }, { name: 'Betonieren', duration: 1 }, { name: 'Ausschalen', duration: 1 }] },
  { name: 'Fassade WDVS', segments: [{ name: 'Gerüst', duration: 3 }, { name: 'Dämmung', duration: 8 }, { name: 'Armierung', duration: 4 }, { name: 'Oberputz und Anstrich', duration: 5 }] },
  { name: 'Flachdach', segments: [{ name: 'Dampfsperre', duration: 2 }, { name: 'Dämmung', duration: 3 }, { name: 'Abdichtung', duration: 4 }, { name: 'Anschlüsse und Attika', duration: 3 }] },
  { name: 'Malerarbeiten', segments: [{ name: 'Spachteln und schleifen', duration: 3 }, { name: 'Grundieren', duration: 1 }, { name: 'Anstrich', duration: 4 }] },
];

// ---------------------------------------------------------------------------------------------
// Deadlines in public procurement
// ---------------------------------------------------------------------------------------------

/** A statutory period in calendar days. The values are data so that the user can check and override them. */
export interface Frist {
  name: string;
  tage: number;
  /** With electronic submission of tenders, or electronic information for the standstill period. */
  elektronisch?: number;
  /** In case of urgency. */
  dringlich?: number;
  /** 'mindest' = may not be shorter, 'hoechst' = should not be longer, 'richtwert' = usual value, not fixed by law. */
  art: 'mindest' | 'hoechst' | 'richtwert';
  quelle: string;
}

export interface Verfahren {
  id: string;
  name: string;
  grundlage: string;
  /** Above the EU threshold. */
  eu: boolean;
  teilnahme?: Frist;
  angebot: Frist;
  bindefrist: Frist;
  wartefrist?: Frist;
}

/** When the periods below were last compared with the published texts (VgV, GWB, BGB, VOB/A 2019, VOB/B 2016). */
export const FRISTEN_STAND = 'Dezember 2026';

/** Usual period for tenders below the EU threshold; the legal minimum of § 10 Abs. 1 VOB/A is 10 calendar days. */
export const ANGEBOT_UEBLICH_UNTERSCHWELLE = 21;

const WARTE: Frist = { name: 'Wartefrist vor Zuschlag', tage: 15, elektronisch: 10, art: 'mindest', quelle: '§ 134 Abs. 2 GWB: 15 Kalendertage, bei elektronischer Information oder Fax 10; ab dem Tag nach Absendung' };
const BINDE_VOB: Frist = { name: 'Bindefrist', tage: 30, art: 'hoechst', quelle: '§ 10 Abs. 4 VOB/A: mehr als 30 Kalendertage nur in begründeten Fällen' };
const BINDE_EU: Frist = { name: 'Bindefrist', tage: 60, art: 'richtwert', quelle: '§ 10a EU Abs. 8, § 10b EU Abs. 8 VOB/A: regelmäßig 60 Kalendertage' }
const BINDE_VGV: Frist = { name: 'Bindefrist', tage: 60, art: 'richtwert', quelle: 'in der VgV nicht festgelegt; üblicher Wert' };

export const VERFAHREN: Verfahren[] = [
  { id: 'vob-oeffentlich', name: 'VOB/A – Öffentliche Ausschreibung', grundlage: '§ 3 Nr. 1, § 10 VOB/A', eu: false, angebot: { name: 'Angebotsfrist', tage: 10, art: 'mindest', quelle: '§ 10 Abs. 1 VOB/A: auch bei Dringlichkeit nicht unter 10 Kalendertagen' }, bindefrist: BINDE_VOB },
  { id: 'vob-beschraenkt', name: 'VOB/A – Beschränkte Ausschreibung', grundlage: '§ 3 Nr. 2, § 10 VOB/A', eu: false, angebot: { name: 'Angebotsfrist', tage: 10, art: 'mindest', quelle: '§ 10 Abs. 1 VOB/A: auch bei Dringlichkeit nicht unter 10 Kalendertagen' }, bindefrist: BINDE_VOB },
  { id: 'vob-freihaendig', name: 'VOB/A – Freihändige Vergabe', grundlage: '§ 3 Nr. 3, § 10 VOB/A', eu: false, angebot: { name: 'Angebotsfrist', tage: 10, art: 'richtwert', quelle: 'Richtwert; § 10 Abs. 6 VOB/A verweist für die Freihändige Vergabe nur auf die Bindefrist (Abs. 4, 5)' }, bindefrist: BINDE_VOB },
  { id: 'eu-offen', name: 'VOB/A-EU – Offenes Verfahren', grundlage: '§ 3 EU Nr. 1, § 10a EU VOB/A', eu: true, angebot: { name: 'Angebotsfrist', tage: 35, elektronisch: 30, dringlich: 15, art: 'mindest', quelle: '§ 10a EU Abs. 1, 3, 4 VOB/A; mit Vorinformation 15 Kalendertage (Abs. 2)' }, bindefrist: BINDE_EU, wartefrist: WARTE },
  {
    id: 'eu-nichtoffen', name: 'VOB/A-EU – Nicht offenes Verfahren', grundlage: '§ 3 EU Nr. 2, § 10b EU VOB/A', eu: true,
    teilnahme: { name: 'Teilnahmefrist', tage: 30, dringlich: 15, art: 'mindest', quelle: '§ 10b EU Abs. 1, 5 VOB/A' },
    angebot: { name: 'Angebotsfrist', tage: 30, elektronisch: 25, dringlich: 10, art: 'mindest', quelle: '§ 10b EU Abs. 2, 4, 5 VOB/A; mit Vorinformation 10 Kalendertage (Abs. 3)' }, bindefrist: BINDE_EU, wartefrist: WARTE,
  },
  {
    id: 'eu-verhandlung', name: 'VOB/A-EU – Verhandlungsverfahren mit Teilnahmewettbewerb', grundlage: '§ 3 EU Nr. 3, § 10c EU VOB/A', eu: true,
    teilnahme: { name: 'Teilnahmefrist', tage: 30, dringlich: 15, art: 'mindest', quelle: '§ 10c EU Abs. 1 i. V. m. § 10b EU Abs. 1, 5 VOB/A' },
    angebot: { name: 'Frist für Erstangebote', tage: 30, elektronisch: 25, dringlich: 10, art: 'mindest', quelle: '§ 10c EU Abs. 1 i. V. m. § 10b EU Abs. 2, 4, 5 VOB/A' }, bindefrist: BINDE_EU, wartefrist: WARTE,
  },
  { id: 'vgv-offen', name: 'VgV – Offenes Verfahren', grundlage: '§ 15 VgV', eu: true, angebot: { name: 'Angebotsfrist', tage: 35, elektronisch: 30, dringlich: 15, art: 'mindest', quelle: '§ 15 Abs. 2–4 VgV' }, bindefrist: BINDE_VGV, wartefrist: WARTE },
  {
    id: 'vgv-nichtoffen', name: 'VgV – Nicht offenes Verfahren', grundlage: '§ 16 VgV', eu: true,
    teilnahme: { name: 'Teilnahmefrist', tage: 30, dringlich: 15, art: 'mindest', quelle: '§ 16 Abs. 2, 3 VgV' },
    angebot: { name: 'Angebotsfrist', tage: 30, elektronisch: 25, dringlich: 10, art: 'mindest', quelle: '§ 16 Abs. 5, 7, 8 VgV; einvernehmlich festgelegt auch kürzer (Abs. 6)' }, bindefrist: BINDE_VGV, wartefrist: WARTE,
  },
  {
    id: 'vgv-verhandlung', name: 'VgV – Verhandlungsverfahren mit Teilnahmewettbewerb', grundlage: '§ 17 VgV', eu: true,
    teilnahme: { name: 'Teilnahmefrist', tage: 30, dringlich: 15, art: 'mindest', quelle: '§ 17 Abs. 2, 3 VgV' },
    angebot: { name: 'Frist für Erstangebote', tage: 30, elektronisch: 25, dringlich: 10, art: 'mindest', quelle: '§ 17 Abs. 6, 8, 9 VgV; einvernehmlich festgelegt auch kürzer (Abs. 7)' }, bindefrist: BINDE_VGV, wartefrist: WARTE,
  },
];

export interface FristOptionen {
  elektronisch?: boolean;
  dringlich?: boolean;
}

/** Calendar days of a period under the given options. */
export function fristTage(f: Frist, o: FristOptionen = {}): number {
  if (o.dringlich && f.dringlich !== undefined) return f.dringlich;
  if (o.elektronisch && f.elektronisch !== undefined) return f.elektronisch;
  return f.tage;
}

/**
 * Last day of a period of `kalendertage` that begins on the day after `start`.
 * If it falls on a Saturday, Sunday or public holiday, the period ends on the next working day (§ 193 BGB).
 */
export function fristEnde(start: number, kalendertage: number, cal: Cal): number {
  let end = start + Math.max(0, Math.round(kalendertage));
  for (let i = 0; i < 30; i++) {
    const wd = ymd(end).wd;
    if (wd !== 0 && wd !== 6 && !cal.holidayName(end)) break;
    end++;
  }
  return end;
}

export interface FristZeile {
  key: 'teilnahme' | 'angebot' | 'bindefrist' | 'wartefrist';
  name: string;
  /** Day the period starts to run from. */
  von: number;
  tage: number;
  ende: number;
  art: Frist['art'];
  quelle: string;
}

/**
 * The periods of a procedure as dates. `start` = day the notice is sent; `auswahl` = calendar days between the end of
 * the request period and the invitation to tender; `wertung` = calendar days from the end of the tender period to the
 * information of the unsuccessful bidders. `tage` overrides single periods.
 */
export function fristen(verfahrenId: string, start: number, cal: Cal, o: FristOptionen & { auswahl?: number; wertung?: number; tage?: Partial<Record<FristZeile['key'], number>> } = {}): FristZeile[] {
  const v = VERFAHREN.find((x) => x.id === verfahrenId);
  if (!v) return [];
  const out: FristZeile[] = [];
  const row = (key: FristZeile['key'], f: Frist, von: number) => {
    const tage = o.tage?.[key] ?? fristTage(f, o);
    const z = { key, name: f.name, von, tage, ende: fristEnde(von, tage, cal), art: f.art, quelle: f.quelle };
    out.push(z);
    return z.ende;
  };
  let at = start;
  if (v.teilnahme) at = row('teilnahme', v.teilnahme, at) + (o.auswahl ?? 7);
  const angebot = row('angebot', v.angebot, at);
  row('bindefrist', v.bindefrist, angebot);
  if (v.wartefrist) row('wartefrist', v.wartefrist, angebot + (o.wertung ?? 14));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Generators that work backwards from the start of construction
// ---------------------------------------------------------------------------------------------

/**
 * Appends one chain of steps per item so that each chain ends just before the item's date,
 * and a milestone sits on that date. Returns the scheduled project.
 */
function backwardChains(p: Project, title: string, chains: { head: string; gewerk: string; ziel: number; milestone: string; steps: BlockTask[] }[]): Project {
  if (!chains.length) return p;
  const P = getCal(p.calendar);
  const rows: BlockTask[] = [{ name: title }];
  let earliest = Infinity;
  for (const c of chains) {
    const first = rows.length + 1;
    const steps: BlockTask[] = c.steps.map((s, i) => ({ ...s, level: 2, gewerk: c.gewerk, preds: i ? [[first + i - 1]] : [] }));
    // the latest start with which the last step is over before the target day
    const scratch = { ...newProject('x'), calendar: p.calendar, calendars: p.calendars };
    const finishFor = (x: number) => {
      const ts = blockTasks(steps.map((s, i) => ({ ...s, level: 0, preds: i ? [[i - 1]] : [], ...(i ? {} : { constraint: 'SNET' as const, constraintDate: x }) })), 1, 1, x);
      const done = schedule({ ...scratch, start: Math.min(x, scratch.start), tasks: ts, nextId: ts.length + 1 }).tasks;
      return Math.max(...done.map((t) => t.finish));
    };
    const workGuess = c.steps.reduce((s, x) => s + (x.elapsed ? Math.ceil(((x.dur ?? 1) * 5) / 7) + 2 : (x.dur ?? 1)), 0);
    let x = P.sub(c.ziel, workGuess + 1);
    for (let i = 0; i < 60; i++) {
      const f = finishFor(x);
      if (f < c.ziel) break;
      x = P.sub(x, Math.max(1, P.span(c.ziel, f + 1)));
    }
    for (let i = 0; i < 400; i++) {
      const next = P.fwd(x + 1);
      if (finishFor(next) >= c.ziel) break;
      x = next;
    }
    steps[0] = { ...steps[0], constraint: 'SNET', constraintDate: x };
    earliest = Math.min(earliest, x);
    rows.push({ name: c.head, level: 1 }, ...steps);
    rows.push({ name: c.milestone, level: 2, dur: 0, gewerk: c.gewerk, lph: steps[steps.length - 1]?.lph, preds: [[rows.length - 1]], constraint: 'MSO', constraintDate: c.ziel });
  }
  if (earliest >= P.fwd(p.start)) return appendBlock(p, rows);
  // Nothing is calculated to before the project start, so the project has to begin earlier.
  // Tasks that hung on the old project start are pinned to where they are, so the plan stays as it was.
  const pinned = p.tasks.map((t) => (!t.summary && !t.manual && t.reason === 'projectStart' && t.constraint === 'ASAP' ? { ...t, constraint: 'SNET' as const, constraintDate: t.start } : t));
  return appendBlock({ ...p, start: earliest, tasks: pinned }, rows);
}

/** The steps of an award, in order, with their default durations. Keys are those of `dauern`. */
export interface VergabeSchritt {
  key: string;
  name: string;
  days: number;
  elapsed?: boolean;
  lph: number;
  /** Lower limit set by law, in calendar days; the generator never goes below it. */
  min?: number;
  /** Where the default comes from. */
  hinweis?: string;
}

/** The shortest a statutory minimum period can be under any option. */
const fristMin = (f: Frist) => (f.art === 'mindest' ? Math.min(f.tage, f.elektronisch ?? f.tage, f.dringlich ?? f.tage) : 0);

export function vergabeSchritte(verfahrenId: string, opts: { elektronisch?: boolean; dringlich?: boolean; dauern?: Record<string, number> } = {}): VergabeSchritt[] {
  const v = VERFAHREN.find((x) => x.id === verfahrenId) ?? VERFAHREN[0];
  const steps: VergabeSchritt[] = [
    { key: 'lv', name: 'LV erstellen', days: 15, lph: 6 },
    { key: 'lvpruef', name: 'LV prüfen und freigeben', days: 5, lph: 6 },
    { key: 'veroeff', name: v.eu ? 'Veröffentlichung (Bekanntmachung)' : 'Veröffentlichung / Versand der Unterlagen', days: 1, lph: 7 },
  ];
  if (v.teilnahme) {
    steps.push({ key: 'teilnahme', name: v.teilnahme.name, days: fristTage(v.teilnahme, opts), elapsed: true, lph: 7, min: fristMin(v.teilnahme), hinweis: `Mindestfrist, ${v.teilnahme.quelle}` });
    steps.push({ key: 'auswahl', name: 'Auswahl der Bewerber, Aufforderung zur Angebotsabgabe', days: 5, lph: 7 });
  }
  steps.push(
    {
      key: 'angebot', name: v.angebot.name, elapsed: true, lph: 7, min: fristMin(v.angebot),
      days: v.eu ? fristTage(v.angebot, opts) : Math.max(fristTage(v.angebot, opts), ANGEBOT_UEBLICH_UNTERSCHWELLE),
      hinweis: v.eu ? `Mindestfrist, ${v.angebot.quelle}` : `üblich ${ANGEBOT_UEBLICH_UNTERSCHWELLE} Kalendertage (kein Gesetzeswert)${v.angebot.art === 'mindest' ? `; Minimum ${v.angebot.tage}, ${v.angebot.quelle}` : ''}`,
    },
    { key: 'submission', name: 'Submission', days: 0, lph: 7 },
    { key: 'wertung', name: 'Prüfung und Wertung', days: 10, lph: 7 },
    { key: 'vorschlag', name: 'Vergabevorschlag', days: 3, lph: 7 },
    { key: 'freigabe', name: 'Freigabe Bauherr', days: 5, lph: 7 },
  );
  if (v.wartefrist) steps.push({ key: 'wartefrist', name: 'Informations- und Wartefrist', days: fristTage(v.wartefrist, { elektronisch: opts.elektronisch }), elapsed: true, lph: 7, min: fristTage(v.wartefrist, { elektronisch: opts.elektronisch }), hinweis: `Mindestfrist, ${v.wartefrist.quelle}` });
  steps.push({ key: 'zuschlag', name: 'Zuschlag', days: 0, lph: 7 }, { key: 'vorlauf', name: 'Vorlauf / Arbeitsvorbereitung', days: 20, lph: 7 });
  return steps.map((s) => ({ ...s, days: Math.max(s.min ?? 0, Math.round(opts.dauern?.[s.key] ?? s.days)) }));
}

/** Appends a summary "Vergabe" with one award chain per trade, each ending at its start of construction. */
export function vergabeplan(p: Project, o: { verfahren: string; items: { gewerk: string; baubeginn: number }[]; dauern?: Record<string, number>; elektronisch?: boolean; dringlich?: boolean }): Project {
  const steps = vergabeSchritte(o.verfahren, o);
  return backwardChains(
    p,
    'Vergabe',
    o.items.map((it) => ({
      head: `Vergabe ${it.gewerk}`,
      gewerk: it.gewerk,
      ziel: it.baubeginn,
      milestone: `Baubeginn ${it.gewerk}`,
      steps: steps.map((s) => ({ name: `${s.name} ${it.gewerk}`, dur: s.days, elapsed: s.elapsed && s.days > 0, lph: s.lph })),
    })),
  );
}

export const PLANLAUF_SCHRITTE: { name: string; days: number }[] = [
  { name: 'Planerstellung', days: 15 },
  { name: 'Prüflauf', days: 10 },
  { name: 'Überarbeitung', days: 5 },
  { name: 'Freigabe', days: 3 },
  { name: 'Vorlauf Werk- und Montageplanung', days: 15 },
];

/** Appends a summary "Planlieferliste": per trade the drawing run, backwards from its start of construction. */
export function planlieferliste(p: Project, o: { items: { gewerk: string; baubeginn: number }[]; schritte?: { name: string; days: number }[] }): Project {
  const steps = o.schritte?.length ? o.schritte : PLANLAUF_SCHRITTE;
  return backwardChains(
    p,
    'Planlieferliste',
    o.items.map((it) => ({
      head: `Pläne ${it.gewerk}`,
      gewerk: it.gewerk,
      ziel: it.baubeginn,
      milestone: `Pläne freigegeben ${it.gewerk}`,
      steps: steps.map((s) => ({ name: `${s.name} ${it.gewerk}`, dur: Math.max(0, Math.round(s.days)), lph: 5 })),
    })),
  );
}

/**
 * Takt planning: a train of trades runs through the areas. One task per trade and area, linked to the
 * same trade in the area before and to the trade before in the same area.
 */
export function taktplan(p: Project, o: { bereiche: string[]; zug: { gewerk: string; days: number }[]; start: number; name?: string }): Project {
  const bereiche = o.bereiche.map((b) => b.trim()).filter(Boolean);
  const zug = o.zug.filter((z) => z.gewerk.trim() && z.days > 0);
  if (!bereiche.length || !zug.length) return p;
  const rows: BlockTask[] = [{ name: o.name?.trim() || 'Taktplanung' }];
  const at = (b: number, g: number) => 1 + b * (zug.length + 1) + 1 + g;
  bereiche.forEach((bereich, b) => {
    rows.push({ name: bereich, level: 1 });
    zug.forEach((z, g) => {
      const preds: [number, LinkType?, number?][] = [];
      if (b > 0) preds.push([at(b - 1, g)]);
      if (g > 0) preds.push([at(b, g - 1)]);
      rows.push({
        name: `${z.gewerk} ${bereich}`,
        level: 2,
        dur: Math.round(z.days),
        lph: 8,
        gewerk: z.gewerk.trim(),
        bereich,
        preds,
        ...(b === 0 && g === 0 ? { constraint: 'SNET' as const, constraintDate: o.start } : {}),
      });
    });
  });
  const next = appendBlock(p, rows);
  const known = new Set(next.bereiche ?? []);
  const added = bereiche.filter((b) => !known.has(b));
  return added.length && next.bereiche ? { ...next, bereiche: [...next.bereiche, ...added] } : next;
}

/** Limitation periods for defects of buildings, in years: § 13 Abs. 4 Nr. 1 VOB/B and § 634a Abs. 1 Nr. 2 BGB. */
export const GEWAEHRLEISTUNG = { VOB: 4, BGB: 5 } as const;

/** Further periods of the VOB/B, for the hints in the dialog. */
export const VOB_B_FRISTEN: { text: string; quelle: string }[] = [
  { text: 'Bauwerke 4 Jahre; andere Werke an einer Sache und vom Feuer berührte Teile von Feuerungsanlagen 2 Jahre; feuerberührte Teile industrieller Feuerungsanlagen 1 Jahr', quelle: '§ 13 Abs. 4 Nr. 1 VOB/B' },
  { text: 'Maschinelle und elektrotechnische Anlagen ohne Wartungsvertrag mit dem Auftragnehmer: 2 Jahre', quelle: '§ 13 Abs. 4 Nr. 2 VOB/B' },
  { text: 'Nach schriftlicher Mängelrüge 2 Jahre ab Zugang, nach Abnahme der Mängelbeseitigung 2 Jahre für diese Leistung – jeweils nicht vor Ablauf der Regelfrist', quelle: '§ 13 Abs. 5 Nr. 1 VOB/B' },
  { text: 'Abnahme binnen 12 Werktagen nach Verlangen; ohne Verlangen gilt die Leistung 12 Werktage nach schriftlicher Fertigstellungsmitteilung oder 6 Werktage nach Beginn der Benutzung als abgenommen', quelle: '§ 12 Abs. 1, Abs. 5 VOB/B' },
  { text: 'Planungs- und Überwachungsleistungen für Bauwerke: 5 Jahre ab Abnahme', quelle: '§ 634a Abs. 1 Nr. 2, Abs. 2 BGB' },
];

/** The same day `years` later; 29 February becomes 28 February. */
export function addYears(d: number, years: number): number {
  const a = ymd(d);
  const n = day(a.y + years, a.m, a.d);
  return ymd(n).d === a.d ? n : n - 1;
}

/** Appends acceptance, rectification of defects and the end of the warranty period per trade. */
export function gewaehrleistung(p: Project, o: { abnahme: number; items: string[]; jahre: number }): Project {
  const ende = addYears(o.abnahme, o.jahre);
  const rows: BlockTask[] = [
    { name: 'Abnahme und Gewährleistung' },
    { name: 'Abnahme', level: 1, dur: 0, lph: 8, elapsed: true, constraint: 'MSO', constraintDate: o.abnahme },
    { name: 'Mängelbeseitigung', level: 1, dur: 20, lph: 8, rolle: 'Firma', preds: [[1]] },
    ...o.items.map((g): BlockTask => ({ name: `Ende Gewährleistung ${g}`, level: 1, dur: 0, lph: 9, gewerk: g, elapsed: true, constraint: 'MSO', constraintDate: ende })),
  ];
  return appendBlock(p, rows);
}
