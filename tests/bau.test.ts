import { describe, expect, it } from 'vitest';
import {
  BAUSTEINE, GEWAEHRLEISTUNG, SEGMENT_VORLAGEN, VERFAHREN, ahoTemplate, fristEnde, fristen, vergabeSchritte, gewaehrleistung, insertBaustein,
  mieterausbauTemplate, planlieferliste, sanierungTemplate, taktplan, vergabeplan,
} from '../src/core/bau';
import { getCal } from '../src/core/calendar';
import { day, fmt } from '../src/core/dates';
import { newProject } from '../src/core/ops';
import { schedule } from '../src/core/scheduler';
import { hoaiTemplate } from '../src/core/templates';

describe('M5: Bau', () => {
  it('builds templates that calculate without warnings', () => {
    for (const make of [sanierungTemplate, mieterausbauTemplate, ahoTemplate]) {
      const p = make();
      expect(p.warnings).toEqual([]);
      expect(p.tasks.length).toBeGreaterThanOrEqual(25);
      expect(p.tasks.length).toBeLessThanOrEqual(45);
      expect(p.tasks.every((t) => t.name && t.finish >= t.start)).toBe(true);
      expect(p.tasks.filter((t) => !t.summary).every((t) => p.gewerke.some((g) => g.name === t.gewerk))).toBe(true);
    }
    expect(SEGMENT_VORLAGEN.length).toBeGreaterThanOrEqual(6);
  });

  it('ends every award chain at the start of construction', () => {
    const base = schedule({ ...newProject('V'), start: day(2027, 1, 4) });
    // Easter 2027 is 28 March; 8 March and 1 May are holidays in Berlin
    const items = [
      { gewerk: 'Rohbau', baubeginn: day(2027, 4, 1) },
      { gewerk: 'Dach', baubeginn: day(2027, 5, 3) },
      { gewerk: 'Elektro', baubeginn: day(2027, 6, 14) },
    ];
    for (const v of VERFAHREN) {
      const p = vergabeplan(base, { verfahren: v.id, items, elektronisch: true });
      expect(p.warnings).toEqual([]);
      const cal = getCal(p.calendar);
      for (const it of items) {
        const ms = p.tasks.find((t) => t.name === `Baubeginn ${it.gewerk}`)!;
        expect(fmt(ms.start)).toBe(fmt(it.baubeginn));
        const vorlauf = p.tasks.find((t) => t.name === `Vorlauf / Arbeitsvorbereitung ${it.gewerk}`)!;
        // the chain ends just before the start of construction; periods in calendar days can leave a small gap
        expect(vorlauf.finish).toBeLessThan(it.baubeginn);
        expect(cal.workdaysBetween(vorlauf.finish + 1, it.baubeginn - 1)).toBeLessThanOrEqual(4);
        expect(vorlauf.gewerk).toBe(it.gewerk);
      }
      expect(p.tasks.some((t) => t.name.startsWith('Informations- und Wartefrist'))).toBe(v.eu);
    }
    const p = vergabeplan(base, { verfahren: 'eu-offen', items: [items[0]], dauern: { lv: 30 } });
    expect(p.tasks.find((t) => t.name === 'LV erstellen Rohbau')!.duration).toBe(30);
    // this chain has to begin before the project start: the project begins earlier, the plan stays where it was
    expect(p.start).toBeLessThan(base.start);
    expect(p.tasks.find((t) => t.name === 'LV erstellen Rohbau')!.start).toBe(p.start);
    const plan = hoaiTemplate();
    const early = vergabeplan(plan, { verfahren: 'eu-offen', items: [{ gewerk: 'Rohbau', baubeginn: plan.start + 30 }] });
    expect(early.start).toBeLessThan(plan.start);
    expect(early.tasks.slice(0, plan.tasks.length).map((t) => [t.start, t.finish])).toEqual(plan.tasks.map((t) => [t.start, t.finish]));
    expect(p.tasks.find((t) => t.name === 'Angebotsfrist Rohbau')).toMatchObject({ duration: 35, elapsed: true });
    expect(p.nextId).toBe(p.tasks.length + 1);
  });

  it('never goes below a statutory minimum and names usual values', () => {
    const below = vergabeSchritte('vob-oeffentlich');
    expect(below.find((x) => x.key === 'angebot')).toMatchObject({ days: 21, min: 10 });
    expect(below.find((x) => x.key === 'angebot')!.hinweis).toContain('üblich');
    expect(vergabeSchritte('vob-oeffentlich', { dauern: { angebot: 5 } }).find((x) => x.key === 'angebot')!.days).toBe(10);
    expect(vergabeSchritte('vob-oeffentlich', { dauern: { angebot: 14 } }).find((x) => x.key === 'angebot')!.days).toBe(14);
    const eu = vergabeSchritte('eu-nichtoffen', { elektronisch: true, dauern: { angebot: 3, teilnahme: 3, wartefrist: 3, wertung: 2 } });
    expect(['teilnahme', 'angebot', 'wartefrist', 'wertung'].map((k) => eu.find((x) => x.key === k)!.days)).toEqual([15, 10, 10, 2]);
    expect(vergabeSchritte('vgv-offen').find((x) => x.key === 'wartefrist')!.days).toBe(15);
    for (const v of VERFAHREN) {
      const a = vergabeSchritte(v.id).find((x) => x.key === 'angebot')!;
      expect(a.days).toBeGreaterThanOrEqual(v.angebot.tage);
      expect(v.bindefrist.art).not.toBe('mindest');
    }
    expect(VERFAHREN.find((v) => v.id === 'vob-freihaendig')!.angebot.art).toBe('richtwert');
  });

  it('plans the drawing run backwards', () => {
    const p = planlieferliste(hoaiTemplate(), { items: [{ gewerk: 'Rohbau', baubeginn: day(2028, 3, 1) }] });
    const ms = p.tasks.find((t) => t.name === 'Pläne freigegeben Rohbau')!;
    expect(fmt(ms.start)).toBe('Mi 01.03.28');
    expect(p.tasks.find((t) => t.name === 'Vorlauf Werk- und Montageplanung Rohbau')!.finish).toBe(day(2028, 2, 29));
    expect(new Set(p.tasks.map((t) => t.id)).size).toBe(p.tasks.length);
  });

  it('links a takt train through the areas', () => {
    const p = taktplan(schedule({ ...newProject('T'), start: day(2027, 3, 1) }), {
      bereiche: ['EG', '1. OG', '2. OG'],
      zug: [{ gewerk: 'Trockenbau', days: 5 }, { gewerk: 'Elektro', days: 5 }, { gewerk: 'Maler', days: 5 }],
      start: day(2027, 3, 1),
    });
    expect(p.tasks.length).toBe(1 + 3 * 4);
    const by = (name: string) => p.tasks.find((t) => t.name === name)!;
    expect(by('Elektro 1. OG').preds.map((l) => l.pred).sort()).toEqual([by('Elektro EG').id, by('Trockenbau 1. OG').id].sort());
    expect(by('Trockenbau EG').preds).toEqual([]);
    expect(by('Maler 2. OG')).toMatchObject({ gewerk: 'Maler', bereich: '2. OG' });
    // every trade follows itself one takt later
    const cal = getCal(p.calendar);
    expect(cal.span(by('Trockenbau EG').start, by('Trockenbau 1. OG').start)).toBe(5);
    expect(cal.span(by('Trockenbau EG').start, by('Maler 2. OG').start)).toBe(20);
    expect(by('1. OG').summary).toBe(true);
  });

  it('ends periods on working days', () => {
    const cal = getCal(newProject().calendar);
    // 10 days from Wednesday 3 March 2027 end on Saturday 13 March → Monday 15 March
    expect(fmt(fristEnde(day(2027, 3, 3), 10, cal))).toBe('Mo 15.03.27');
    // 35 days from Friday 19 February 2027 end on Good Friday 26 March → Tuesday after Easter
    expect(fmt(fristEnde(day(2027, 2, 19), 35, cal))).toBe('Di 30.03.27');
    expect(fmt(fristEnde(day(2027, 3, 1), 30, cal))).toBe('Mi 31.03.27');
    const rows = fristen('eu-nichtoffen', day(2027, 3, 1), cal, { elektronisch: true });
    expect(rows.map((r) => r.key)).toEqual(['teilnahme', 'angebot', 'bindefrist', 'wartefrist']);
    expect(rows.map((r) => r.tage)).toEqual([30, 25, 60, 10]);
    expect(fristen('vob-oeffentlich', day(2027, 3, 1), cal).map((r) => r.tage)).toEqual([10, 30]);
    expect(fristen('eu-offen', day(2027, 3, 1), cal, { dringlich: true })[0].tage).toBe(15);
  });

  it('inserts a building block with its links', () => {
    const base = hoaiTemplate();
    const { project, ids } = insertBaustein(base, 3, 'estrich', { prefix: 'Haus A' });
    const block = BAUSTEINE.find((b) => b.id === 'estrich')!;
    expect(ids.length).toBe(block.tasks.length);
    expect(project.tasks.slice(3, 3 + ids.length).map((t) => t.id)).toEqual(ids);
    expect(project.tasks[3]).toMatchObject({ name: 'Haus A Estrich', summary: true, level: base.tasks[3].level });
    expect(project.tasks[6]).toMatchObject({ name: 'Trocknungszeit', elapsed: true, duration: 28 });
    expect(project.tasks[6].preds).toEqual([{ pred: ids[2], type: 'FS', lag: 0 }]);
    // 28 times 24 hours from the evening the screed is laid
    expect(project.tasks[6].finish - project.tasks[6].start).toBe(28);
    // the plan around it keeps its links
    expect(project.tasks.length).toBe(base.tasks.length + ids.length);
    expect(project.tasks.filter((t) => !ids.includes(t.id)).map((t) => t.preds)).toEqual(base.tasks.map((t) => t.preds));
    expect(project.warnings).toEqual([]);
    for (const b of BAUSTEINE) expect(insertBaustein(base, 0, b.id).project.warnings).toEqual([]);
  });

  it('puts the end of the warranty on the calendar date', () => {
    const p = gewaehrleistung(hoaiTemplate(), { abnahme: day(2028, 2, 29), items: ['Rohbau', 'Dach'], jahre: GEWAEHRLEISTUNG.VOB });
    expect(fmt(p.tasks.find((t) => t.name === 'Abnahme' && !t.summary)!.start)).toBe('Di 29.02.28');
    // 28 February 2032 is a Saturday: the date stays, it is a calendar date
    expect(p.tasks.find((t) => t.name === 'Ende Gewährleistung Dach')!.start).toBe(day(2032, 2, 29));
    const q = gewaehrleistung(hoaiTemplate(), { abnahme: day(2027, 2, 28), items: ['Rohbau'], jahre: GEWAEHRLEISTUNG.BGB });
    expect(q.tasks.find((t) => t.name === 'Ende Gewährleistung Rohbau')!.start).toBe(day(2032, 2, 28));
  });
});
