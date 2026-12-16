import { blankTask, newProject } from './ops';
import { schedule } from './scheduler';
import type { LinkType, Project, Task } from './types';

interface Row {
  key?: string;
  name: string;
  level: number;
  dur?: number;
  lph?: number;
  gewerk?: string;
  /** [key, type, lag] */
  preds?: [string, LinkType?, number?][];
  segments?: [string, number][];
}

function build(name: string, rows: Row[]): Project {
  const p = newProject(name);
  const ids = new Map<string, number>();
  rows.forEach((r, i) => r.key && ids.set(r.key, i + 1));
  let segId = 1;
  const tasks: Task[] = rows.map((r, i) => ({
    ...blankTask(i + 1, r.level, p.start),
    name: r.name,
    duration: r.dur ?? 1,
    lph: r.lph,
    gewerk: r.gewerk,
    preds: (r.preds ?? []).map(([k, type, lag]) => ({ pred: ids.get(k)!, type: type ?? 'FS', lag: lag ?? 0 })),
    segments: r.segments?.map(([n, d]) => ({ id: segId++, name: n, duration: d })),
  }));
  return schedule({ ...p, tasks, nextId: tasks.length + 1 });
}

/** A building project along the HOAI service phases, as a starting point. */
export function hoaiTemplate(): Project {
  const P = 'Planung';
  return build('Neubau – Rahmenterminplan', [
    { name: 'LPH 0 – Projektvorbereitung', level: 1 },
    { key: 'bedarf', name: 'Bedarfsplanung (DIN 18205)', level: 2, dur: 15, lph: 0, gewerk: 'Bauherr' },
    { key: 'org', name: 'Projektorganisation und Projekthandbuch', level: 2, dur: 10, lph: 0, gewerk: 'Bauherr', preds: [['bedarf', 'SS', 5]] },
    { key: 'planer', name: 'Planerauswahl und Beauftragung', level: 2, dur: 20, lph: 0, gewerk: 'Bauherr', preds: [['bedarf']] },
    { key: 'm0', name: 'Projektstart Planung', level: 2, dur: 0, lph: 0, gewerk: 'Bauherr', preds: [['planer'], ['org']] },

    { name: 'LPH 1 – Grundlagenermittlung', level: 1 },
    { key: 'grund', name: 'Grundlagen klären, Bestandsaufnahme', level: 2, dur: 15, lph: 1, gewerk: P, preds: [['m0']] },
    { key: 'baugrund', name: 'Baugrundgutachten und Vermessung', level: 2, dur: 20, lph: 1, gewerk: P, preds: [['m0']] },

    { name: 'LPH 2 – Vorplanung', level: 1 },
    { key: 'vor', name: 'Vorplanung mit Varianten', level: 2, dur: 30, lph: 2, gewerk: P, preds: [['grund']] },
    { key: 'kschaetz', name: 'Kostenschätzung (DIN 276)', level: 2, dur: 10, lph: 2, gewerk: P, preds: [['vor', 'FF']] },
    { key: 'f2', name: 'Freigabe Vorplanung durch Bauherrn', level: 2, dur: 0, lph: 2, gewerk: 'Bauherr', preds: [['vor', 'FS', 5], ['kschaetz', 'FS', 5]] },

    { name: 'LPH 3 – Entwurfsplanung', level: 1 },
    { key: 'entw', name: 'Entwurfsplanung Objekt und Fachplaner', level: 2, dur: 40, lph: 3, gewerk: P, preds: [['f2'], ['baugrund']] },
    { key: 'kber', name: 'Kostenberechnung (DIN 276)', level: 2, dur: 10, lph: 3, gewerk: P, preds: [['entw', 'FF']] },
    { key: 'f3', name: 'Freigabe Entwurf durch Bauherrn', level: 2, dur: 0, lph: 3, gewerk: 'Bauherr', preds: [['entw', 'FS', 10], ['kber', 'FS', 10]] },

    { name: 'LPH 4 – Genehmigungsplanung', level: 1 },
    { key: 'antrag', name: 'Bauantrag erstellen', level: 2, dur: 20, lph: 4, gewerk: P, preds: [['f3']] },
    { key: 'einr', name: 'Bauantrag eingereicht', level: 2, dur: 0, lph: 4, gewerk: P, preds: [['antrag']] },
    { key: 'pruef', name: 'Prüfung durch Bauaufsicht', level: 2, dur: 60, lph: 4, gewerk: 'Behörde', preds: [['einr']] },
    { key: 'bg', name: 'Baugenehmigung erteilt', level: 2, dur: 0, lph: 4, gewerk: 'Behörde', preds: [['pruef']] },

    { name: 'LPH 5 – Ausführungsplanung', level: 1 },
    { key: 'ap', name: 'Ausführungsplanung Objekt', level: 2, dur: 60, lph: 5, gewerk: P, preds: [['einr']] },
    { key: 'aptga', name: 'Ausführungsplanung TGA und Tragwerk', level: 2, dur: 50, lph: 5, gewerk: P, preds: [['ap', 'SS', 10]] },

    { name: 'LPH 6 – Vorbereitung der Vergabe', level: 1 },
    { key: 'lvroh', name: 'Leistungsverzeichnisse Rohbau', level: 2, dur: 20, lph: 6, gewerk: 'Vergabe', preds: [['ap', 'SS', 20]] },
    { key: 'lvaus', name: 'Leistungsverzeichnisse Ausbau und TGA', level: 2, dur: 30, lph: 6, gewerk: 'Vergabe', preds: [['aptga', 'SS', 25]] },

    { name: 'LPH 7 – Mitwirkung bei der Vergabe', level: 1 },
    {
      key: 'vroh', name: 'Vergabe Rohbau', level: 2, lph: 7, gewerk: 'Vergabe', preds: [['lvroh']],
      segments: [['Angebotsfrist', 20], ['Prüfung und Wertung', 8], ['Bietergespräche', 4], ['Vergabevorschlag', 3]],
    },
    { key: 'aroh', name: 'Auftrag Rohbau erteilt', level: 2, dur: 0, lph: 7, gewerk: 'Bauherr', preds: [['vroh', 'FS', 5], ['bg']] },
    {
      key: 'vaus', name: 'Vergabe Ausbau und TGA', level: 2, lph: 7, gewerk: 'Vergabe', preds: [['lvaus']],
      segments: [['Angebotsfrist', 20], ['Prüfung und Wertung', 10], ['Bietergespräche', 5], ['Vergabevorschlag', 3]],
    },

    { name: 'LPH 8 – Bauausführung', level: 1 },
    { key: 'be', name: 'Baustelleneinrichtung', level: 2, dur: 10, lph: 8, gewerk: 'Baustelleneinrichtung', preds: [['aroh', 'FS', 10]] },
    { key: 'bb', name: 'Baubeginn', level: 2, dur: 0, lph: 8, gewerk: 'Bauherr', preds: [['be', 'SS']] },
    { key: 'erd', name: 'Erdarbeiten und Baugrube', level: 2, dur: 20, lph: 8, gewerk: 'Erdbau', preds: [['be']] },
    { name: 'Rohbau', level: 2 },
    {
      key: 'gruend', name: 'Gründung und Bodenplatte', level: 3, lph: 8, gewerk: 'Rohbau', preds: [['erd']],
      segments: [['Sauberkeitsschicht', 3], ['Bewehrung', 7], ['Betonage', 2], ['Aushärten', 5]],
    },
    { key: 'ug', name: 'Untergeschoss', level: 3, dur: 25, lph: 8, gewerk: 'Rohbau', preds: [['gruend']] },
    { key: 'eg', name: 'Erdgeschoss', level: 3, dur: 20, lph: 8, gewerk: 'Rohbau', preds: [['ug']] },
    { key: 'og', name: 'Obergeschosse', level: 3, dur: 45, lph: 8, gewerk: 'Rohbau', preds: [['eg']] },
    { key: 'rohfertig', name: 'Rohbau fertig', level: 3, dur: 0, lph: 8, gewerk: 'Rohbau', preds: [['og']] },
    { name: 'Gebäudehülle', level: 2 },
    { key: 'dach', name: 'Dachabdichtung und Dachaufbau', level: 3, dur: 20, lph: 8, gewerk: 'Dach', preds: [['rohfertig']] },
    { key: 'fenster', name: 'Fenster und Außentüren', level: 3, dur: 20, lph: 8, gewerk: 'Fenster', preds: [['og', 'FS', -10]] },
    { key: 'fassade', name: 'Fassade / WDVS', level: 3, dur: 40, lph: 8, gewerk: 'Fassade', preds: [['fenster']] },
    { key: 'dicht', name: 'Gebäude dicht', level: 3, dur: 0, lph: 8, gewerk: 'Bauherr', preds: [['dach'], ['fenster']] },
    { name: 'Ausbau und TGA', level: 2 },
    { key: 'rohinst', name: 'Rohinstallation HLS', level: 3, dur: 35, lph: 8, gewerk: 'HLS', preds: [['dicht'], ['vaus']] },
    { key: 'elroh', name: 'Rohinstallation Elektro', level: 3, dur: 30, lph: 8, gewerk: 'Elektro', preds: [['rohinst', 'SS', 5]] },
    { key: 'tb', name: 'Trockenbau', level: 3, dur: 30, lph: 8, gewerk: 'Trockenbau', preds: [['elroh', 'SS', 10]] },
    {
      key: 'estrich', name: 'Estrich', level: 3, lph: 8, gewerk: 'Estrich', preds: [['rohinst'], ['elroh']],
      segments: [['Dämmung und Folie', 4], ['Einbau', 6], ['Trocknung', 20]],
    },
    { key: 'maler', name: 'Malerarbeiten', level: 3, dur: 25, lph: 8, gewerk: 'Maler', preds: [['tb'], ['estrich']] },
    { key: 'boden', name: 'Bodenbeläge', level: 3, dur: 20, lph: 8, gewerk: 'Bodenbelag', preds: [['maler', 'SS', 10]] },
    { key: 'fein', name: 'Feininstallation HLS und Elektro', level: 3, dur: 20, lph: 8, gewerk: 'HLS', preds: [['maler', 'SS', 15]] },
    { key: 'aussen', name: 'Außenanlagen', level: 2, dur: 40, lph: 8, gewerk: 'Außenanlagen', preds: [['fassade']] },
    {
      key: 'abn', name: 'Abnahmen', level: 2, lph: 8, gewerk: 'Bauherr', preds: [['boden'], ['fein'], ['aussen']],
      segments: [['Inbetriebnahme TGA', 10], ['Sachverständigenabnahmen', 5], ['Abnahmebegehungen', 5], ['Mängelbeseitigung', 10]],
    },
    { key: 'ueb', name: 'Übergabe an den Nutzer', level: 2, dur: 0, lph: 8, gewerk: 'Bauherr', preds: [['abn']] },

    { name: 'LPH 9 – Objektbetreuung', level: 1 },
    { key: 'doku', name: 'Dokumentation und Kostenfeststellung', level: 2, dur: 30, lph: 9, gewerk: P, preds: [['ueb']] },
    { key: 'gew', name: 'Mängelverfolgung in der Gewährleistung', level: 2, dur: 60, lph: 9, gewerk: P, preds: [['ueb']] },
  ]);
}
