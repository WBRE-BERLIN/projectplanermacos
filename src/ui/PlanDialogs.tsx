import { useState } from 'react';
import { BUNDESLAENDER, cleanHours, getCal, holidays, taskCal } from '../core/calendar';
import { day, fmt, fmtDuration, fmtTime, parseTime, ymd } from '../core/dates';
import { linkText, updateTask } from '../core/ops';
import { projectFinish, schedule } from '../core/scheduler';
import { schulferien, schulferienBis, SCHULFERIEN_QUELLE, SCHULFERIEN_STAND } from '../core/schulferien';
import type { CalendarDef, CalendarException, NamedCalendar, Task } from '../core/types';
import { CONSTRAINT_DE } from '../core/types';
import { apply, set, useApp } from '../store';
import { actions, BUILT_IN_TEMPLATES, ownTemplates } from './actions';
import { DateInput, Field, Modal } from './Dialogs';

const WEEK: [number, string][] = [[1, 'Mo'], [2, 'Di'], [3, 'Mi'], [4, 'Do'], [5, 'Fr'], [6, 'Sa'], [0, 'So']];

const PRESETS: [string, string, (base: CalendarDef) => CalendarDef][] = [
  ['copy', 'Kopie des Projektkalenders', (b) => ({ ...b, workWeek: [...b.workWeek], exceptions: b.exceptions.map((e) => ({ ...e })) })],
  ['six', '6-Tage-Woche (Montag bis Samstag)', (b) => ({ workWeek: [false, true, true, true, true, true, true], bundesland: b.bundesland, exceptions: [] })],
  ['all', 'Durchlaufbetrieb (jeden Tag, ohne Feiertage)', () => ({ workWeek: [true, true, true, true, true, true, true], bundesland: '', exceptions: [] })],
  ['four', '4-Tage-Woche (Montag bis Donnerstag)', (b) => ({ workWeek: [false, true, true, true, true, false, false], bundesland: b.bundesland, exceptions: [] })],
];

/** Days between a public holiday and the weekend, for the years the plan covers. */
function bridgeDays(land: string, from: number, to: number): CalendarException[] {
  const out: CalendarException[] = [];
  for (let y = ymd(from).y; y <= ymd(to).y; y++) {
    for (const h of holidays(y, land)) {
      const wd = ymd(h.day).wd;
      const d = wd === 2 ? h.day - 1 : wd === 4 ? h.day + 1 : undefined;
      if (d !== undefined) out.push({ from: d, to: d, name: `Brückentag (${h.name})`, working: false });
    }
  }
  return out;
}

/** "Arbeitszeit ändern": the project calendar and further calendars with their working days and exceptions. */
export function CalendarDialog() {
  const app = useApp();
  const p = app.project;
  const [main, setMain] = useState<CalendarDef>({ ...p.calendar, workWeek: [...p.calendar.workWeek], exceptions: p.calendar.exceptions.map((e) => ({ ...e })) });
  const [list, setList] = useState<NamedCalendar[]>((p.calendars ?? []).map((c) => ({ ...c, def: { ...c.def, workWeek: [...c.def.workWeek], exceptions: c.def.exceptions.map((e) => ({ ...e })) } })));
  const [key, setKey] = useState('');
  const close = () => set({ dialog: null });
  const current = key === '' ? main : (list.find((c) => c.id === key)?.def ?? main);
  const change = (patch: Partial<CalendarDef>) => {
    if (key === '') setMain({ ...main, ...patch });
    else setList(list.map((c) => (c.id === key ? { ...c, def: { ...c.def, ...patch } } : c)));
  };
  const setEx = (i: number, patch: Partial<CalendarException>) => change({ exceptions: current.exceptions.map((e, k) => (k === i ? { ...e, ...patch } : e)) });
  const addEx = (...ex: CalendarException[]) => change({ exceptions: [...current.exceptions, ...ex] });
  const year = ymd(p.start).y;
  const used = (id: string) => p.tasks.filter((t) => t.calendar === id).length;
  const add = (preset: string) => {
    const make = PRESETS.find(([k]) => k === preset);
    if (!make) return;
    const id = `k${Date.now().toString(36)}`;
    const name = make[0] === 'copy' ? `Kalender ${list.length + 2}` : make[1].replace(/ \(.*/, '');
    setList([...list, { id, name, def: make[2](main) }]);
    setKey(id);
  };
  const ok = () =>
    apply(
      (proj) => {
        const ids = new Set(list.map((c) => c.id));
        const clean = (c: CalendarDef) => ({ ...c, exceptions: c.exceptions.filter((e) => e.to >= e.from) });
        return schedule({
          ...proj,
          calendar: clean(main),
          calendars: list.length ? list.map((c) => ({ ...c, name: c.name.trim() || 'Kalender', def: clean(c.def) })) : undefined,
          tasks: proj.tasks.map((t) => (t.calendar && !ids.has(t.calendar) ? { ...t, calendar: undefined } : t)),
        });
      },
      { dialog: null },
    );
  const cal = getCal(current);
  const perYear = cal.workdaysBetween(day(year, 1, 1), day(year, 12, 31));
  return (
    <Modal
      title="Arbeitszeit ändern"
      onClose={close}
      wide
      footer={
        <>
          <span className="error" style={{ color: 'var(--muted)' }}>{perYear} Arbeitstage im Jahr {year}</span>
          <button onClick={close}>Abbrechen</button>
          <button className="primary" onClick={ok}>
            OK
          </button>
        </>
      }
    >
      <div className="form">
        <Field label="Kalender" span={2}>
          <select aria-label="Kalender" value={key} onChange={(e) => setKey(e.target.value)}>
            <option value="">Projektkalender</option>
            {list.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Neuer Kalender" span={2}>
          <select aria-label="Neuer Kalender" value="" onChange={(e) => add(e.target.value)}>
            <option value="">Anlegen als …</option>
            {PRESETS.map(([k, name]) => (
              <option key={k} value={k}>
                {name}
              </option>
            ))}
          </select>
        </Field>
        {key !== '' && (
          <>
            <Field label="Name" span={3}>
              <input value={list.find((c) => c.id === key)?.name ?? ''} onChange={(e) => setList(list.map((c) => (c.id === key ? { ...c, name: e.target.value } : c)))} />
            </Field>
            <button
              style={{ alignSelf: 'end' }}
              title={used(key) ? `${used(key)} Vorgänge nutzen diesen Kalender; sie fallen auf den Projektkalender zurück` : 'Kalender löschen'}
              onClick={() => {
                setList(list.filter((c) => c.id !== key));
                setKey('');
              }}
            >
              Kalender löschen
            </button>
          </>
        )}
        <div className="weekdays" style={{ gridColumn: 'span 2' }}>
          <span>Arbeitstage</span>
          {WEEK.map(([i, name]) => (
            <label key={i} className="check">
              <input
                type="checkbox"
                checked={current.workWeek[i]}
                onChange={(e) => {
                  const workWeek = [...current.workWeek];
                  workWeek[i] = e.target.checked;
                  if (workWeek.some(Boolean)) change({ workWeek });
                }}
              />{' '}
              {name}
            </label>
          ))}
        </div>
        <HoursRow hours={current.hours} onChange={(hours) => change({ hours })} />
        <Field label="Feiertage nach Bundesland" span={2}>
          <select value={current.bundesland} onChange={(e) => change({ bundesland: e.target.value })}>
            <option value="">Keine Feiertage</option>
            {Object.entries(BUNDESLAENDER).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="segments">
        <div className="seg-head">
          <b>Ausnahmen</b>
          <span>Arbeitsfreie Zeiten oder zusätzliche Arbeitstage. „Jährlich“ wiederholt die Tage in jedem Jahr.</span>
        </div>
        {current.exceptions.map((e, i) => (
          <div className="ex-row" key={i}>
            <input placeholder="Bezeichnung" value={e.name} onChange={(ev) => setEx(i, { name: ev.target.value })} />
            <DateInput value={e.from} onChange={(v) => v !== undefined && setEx(i, { from: v, to: Math.max(v, e.to) })} />
            <DateInput value={e.to} onChange={(v) => v !== undefined && setEx(i, { to: v })} />
            <select value={e.working ? 'w' : 'f'} onChange={(ev) => setEx(i, { working: ev.target.value === 'w' })}>
              <option value="f">arbeitsfrei</option>
              <option value="w">Arbeitstag</option>
            </select>
            <label className="check">
              <input type="checkbox" checked={!!e.yearly} onChange={(ev) => setEx(i, { yearly: ev.target.checked || undefined })} /> jährlich
            </label>
            <button title="Ausnahme entfernen" onClick={() => change({ exceptions: current.exceptions.filter((_, k) => k !== i) })}>
              ×
            </button>
          </div>
        ))}
        <div className="ex-add">
          <button onClick={() => addEx({ from: p.start, to: p.start, name: '', working: false })}>+ Ausnahme</button>
          <span>Bausteine:</span>
          <button title="24.12. bis 06.01., jedes Jahr" onClick={() => addEx({ from: day(year, 12, 24), to: day(year + 1, 1, 6), name: 'Winterpause', working: false, yearly: true })}>
            Winterpause
          </button>
          <button title="Drei Wochen im Sommer; die Tage lassen sich danach anpassen" onClick={() => addEx({ from: day(year, 7, 26), to: day(year, 8, 15), name: 'Betriebsferien', working: false })}>
            Betriebsferien
          </button>
          <button title="Schlechtwetterzeit 1. Dezember bis 31. März bleibt Arbeitszeit; dieser Baustein sperrt nur Januar und Februar, jedes Jahr" onClick={() => addEx({ from: day(year, 1, 1), to: day(year, 2, 28), name: 'Winterbaupause', working: false, yearly: true })}>
            Winterbaupause
          </button>
          <button
            disabled={!current.bundesland}
            title="Tage zwischen einem Feiertag und dem Wochenende, für die Jahre des Projekts"
            onClick={() => addEx(...bridgeDays(current.bundesland, p.start, projectFinish(p)).filter((b) => !current.exceptions.some((e) => e.from === b.from)))}
          >
            Brückentage
          </button>
          <button
            disabled={!current.bundesland}
            title={`Schulferien in ${BUNDESLAENDER[current.bundesland] ?? 'dem Bundesland des Kalenders'} als arbeitsfreie Zeit, für die Jahre des Projekts. Stand ${SCHULFERIEN_STAND}, Quelle ${SCHULFERIEN_QUELLE}.`}
            onClick={() =>
              addEx(
                ...schulferien(current.bundesland, p.start, projectFinish(p))
                  .filter((f) => !current.exceptions.some((e) => e.from === f.from && e.to === f.to))
                  .map((f) => ({ from: f.from, to: f.to, name: f.name, working: false })),
              )
            }
          >
            Schulferien
          </button>
          {current.bundesland && (schulferienBis(current.bundesland) ?? 0) < projectFinish(p) && (
            <span title={`Quelle ${SCHULFERIEN_QUELLE}`}>Schulferien liegen nur bis {fmt(schulferienBis(current.bundesland))} vor (Stand {SCHULFERIEN_STAND}).</span>
          )}
        </div>
      </div>
    </Modal>
  );
}

const rowNo = (tasks: Task[], id: number) => tasks.findIndex((t) => t.id === id) + 1;

/** "Vorgangsinspektor": why a task lies where it lies, and what could be done about it. */
export function InspectorDialog({ id }: { id: number }) {
  const app = useApp();
  const p = app.project;
  const t = p.tasks.find((x) => x.id === id);
  const close = () => set({ dialog: null });
  if (!t) return null;
  const go = (taskId: number) => set({ dialog: { type: 'inspector', id: taskId }, selection: [taskId], scrollTo: { id: taskId, n: Date.now() } });
  const cal = taskCal(p, t);
  const drivers = new Set(t.drivers ?? []);
  const links = t.preds.map((l) => ({ l, pred: p.tasks.find((x) => x.id === l.pred) })).filter((x): x is { l: (typeof t.preds)[number]; pred: Task } => !!x.pred);
  const succs = p.tasks.filter((x) => x.preds.some((l) => l.pred === id));
  const calName = t.elapsed ? 'alle Kalendertage (fortlaufende Dauer)' : (p.calendars?.find((c) => c.id === t.calendar)?.name ?? 'Projektkalender');
  const reasons: React.ReactNode[] = [];
  switch (t.reason) {
    case 'children':
      reasons.push('Sammelvorgang: Anfang und Ende ergeben sich aus den Teilvorgängen.');
      break;
    case 'actual':
      reasons.push(`Der Vorgang wurde am ${fmt(t.actualStart)} begonnen. Ein begonnener Vorgang bleibt an seinem tatsächlichen Anfang, auch wenn sich Vorgänger verschieben.`);
      break;
    case 'manual':
      reasons.push('Der Vorgang ist manuell geplant: Er bleibt, wo er eingetragen wurde, Verknüpfungen verschieben ihn nicht.');
      break;
    case 'calcOff':
      reasons.push('Die automatische Berechnung ist ausgeschaltet. Der Vorgang bleibt an seinem Platz, bis „Jetzt berechnen“ gewählt wird (F9).');
      break;
    case 'constraint':
      reasons.push(`Einschränkung „${CONSTRAINT_DE[t.constraint]}“ am ${fmt(t.constraintDate)}.`);
      break;
    case 'alap':
      reasons.push('Einschränkung „So spät wie möglich“: Der Vorgang liegt so spät, wie es seine Nachfolger und das Projektende zulassen.');
      break;
    case 'projectFinish':
      reasons.push(`Das Projekt wird vom Endtermin ${fmt(p.finish)} rückwärts berechnet: Jeder Vorgang liegt so spät wie möglich.`);
      break;
    case 'link':
      reasons.push('Der Anfang wird durch Vorgänger bestimmt (siehe unten, fett).');
      break;
    default:
      reasons.push(`Keine Vorgänger und keine Einschränkung: Der Vorgang beginnt am Projektanfang (${fmt(p.start)}).`);
  }
  const act = (fn: (proj: typeof p) => typeof p) => apply(fn);
  return (
    <Modal title="Vorgangsinspektor" onClose={close} wide footer={<><button onClick={() => set({ dialog: { type: 'task', id } })}>Informationen zum Vorgang …</button><button className="primary" onClick={close}>Schließen</button></>}>
      <div className="inspector">
        <h3>
          {rowNo(p.tasks, id)} · {t.name || '(ohne Namen)'}
        </h3>
        <p className="insp-dates">
          {fmt(t.start)} – {fmt(t.finish)} · {fmtDuration(t.duration, !!t.elapsed && !t.summary, !!t.estimated && !t.summary, t.summary ? undefined : t.durUnit, taskCal(p, t).perDay)} · Kalender: {calName}
        </p>
        <b>Warum liegt der Vorgang hier?</b>
        <ul>
          {reasons.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
          {t.reason !== 'constraint' && !t.summary && t.constraintDate !== undefined && t.constraint !== 'ASAP' && t.constraint !== 'ALAP' && (
            <li>
              Zusätzlich gilt die Einschränkung „{CONSTRAINT_DE[t.constraint]}“ am {fmt(t.constraintDate)}; sie bestimmt den Anfang derzeit nicht.
            </li>
          )}
          {t.warn && <li className="bad">{t.warn}</li>}
          {t.deadline !== undefined && (
            <li className={t.finish > t.deadline ? 'bad' : ''}>
              Stichtag {fmt(t.deadline)}: {t.finish > t.deadline ? `um ${cal.span(t.deadline + 1, t.finish + 1)} Arbeitstage überschritten` : 'wird eingehalten'}.
            </li>
          )}
        </ul>
        <div className="insp-actions">
          {t.suggest !== undefined && t.manual && (
            <button onClick={() => act((proj) => updateTask(proj, id, { start: t.suggest }))}>Auf {fmt(t.suggest)} verschieben (Verknüpfungen einhalten)</button>
          )}
          {t.manual && !t.summary && <button onClick={() => act((proj) => updateTask(proj, id, { manual: false }))}>Automatisch planen</button>}
          {!t.summary && t.constraintDate !== undefined && t.constraint !== 'ASAP' && t.constraint !== 'ALAP' && (
            <button onClick={() => act((proj) => updateTask(proj, id, { constraint: 'ASAP', constraintDate: undefined }))}>Einschränkung entfernen</button>
          )}
          {p.calcOff && <button onClick={() => act((proj) => schedule({ ...proj, calcOff: false }))}>Berechnung wieder einschalten</button>}
        </div>
        {links.length > 0 && (
          <>
            <b>Vorgänger</b>
            <table className="insp-table">
              <thead>
                <tr>
                  <th>Nr.</th>
                  <th>Vorgang</th>
                  <th>Art</th>
                  <th>Ende</th>
                  <th>Wirkung</th>
                </tr>
              </thead>
              <tbody>
                {links.map(({ l, pred }) => (
                  <tr key={pred.id} className={drivers.has(pred.id) ? 'driver' : ''} onClick={() => go(pred.id)} title="Zum Vorgänger wechseln">
                    <td>{rowNo(p.tasks, pred.id)}</td>
                    <td>{pred.name}</td>
                    <td>{linkText(l) || 'EA'}</td>
                    <td>{fmt(pred.finish)}</td>
                    <td>{drivers.has(pred.id) ? 'bestimmt den Anfang' : `hat Luft: ${pred.freeSlack ?? 0} t freier Puffer`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {succs.length > 0 && (
          <>
            <b>Nachfolger</b>
            <table className="insp-table">
              <thead>
                <tr>
                  <th>Nr.</th>
                  <th>Vorgang</th>
                  <th>Art</th>
                  <th>Anfang</th>
                  <th>Wirkung</th>
                </tr>
              </thead>
              <tbody>
                {succs.map((s) => (
                  <tr key={s.id} className={s.drivers?.includes(id) ? 'driver' : ''} onClick={() => go(s.id)} title="Zum Nachfolger wechseln">
                    <td>{rowNo(p.tasks, s.id)}</td>
                    <td>{s.name}</td>
                    <td>{linkText(s.preds.find((l) => l.pred === id)!) || 'EA'}</td>
                    <td>{fmt(s.start)}</td>
                    <td>{s.drivers?.includes(id) ? 'wird von diesem Vorgang bestimmt' : 'wird von anderen bestimmt'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {!t.summary && (
          <p className="insp-slack">
            Gesamtpuffer {t.slack ?? 0} t · freier Puffer {t.freeSlack ?? 0} t · spätester Anfang {fmt(t.lateStart)} · spätestes Ende {fmt(t.lateFinish)}
            {t.critical ? ' · kritisch' : ''}
          </p>
        )}
      </div>
    </Modal>
  );
}

/** "Vorlagen": start a new plan from a built-in or an own template, or keep the current plan as one. */
export function TemplatesDialog() {
  const app = useApp();
  const [own, setOwn] = useState(ownTemplates());
  const [name, setName] = useState(app.project.name);
  const close = () => set({ dialog: null });
  return (
    <Modal title="Vorlagen" onClose={close} footer={<button className="primary" onClick={close}>Schließen</button>}>
      <p className="hint">Ein neuer Plan aus einer Vorlage beginnt am Montag dieser Woche; Fortschritt und Terminstände der Vorlage bleiben außen vor.</p>
      <table className="list">
        <tbody>
          {BUILT_IN_TEMPLATES.map(([title, text, make]) => (
            <tr key={title}>
              <td>
                <b>{title}</b>
                <div className="tpl-text">{text}</div>
              </td>
              <td className="actions">
                <button onClick={() => actions.newFrom(make)}>Neuer Plan</button>
              </td>
            </tr>
          ))}
          {own.map((t) => (
            <tr key={t.name}>
              <td>
                <b>{t.name}</b>
                <div className="tpl-text">Eigene Vorlage</div>
              </td>
              <td className="actions">
                <button onClick={() => actions.newFromOwn(t)}>Neuer Plan</button>
                <button
                  onClick={() => {
                    actions.deleteTemplate(t.name);
                    setOwn(ownTemplates());
                  }}
                >
                  Löschen
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="add-row" style={{ marginTop: 14 }}>
        <input aria-label="Name der Vorlage" placeholder="Name der Vorlage" value={name} onChange={(e) => setName(e.target.value)} />
        <button
          disabled={!name.trim() || !app.project.tasks.length}
          onClick={() => {
            actions.saveTemplate(name.trim());
            setOwn(ownTemplates());
          }}
        >
          Aktuellen Plan als Vorlage speichern
        </button>
      </div>
    </Modal>
  );
}

/** Working hours of a calendar: from, to and one break. They apply to every working day. */
function HoursRow({ hours, onChange }: { hours?: [number, number][]; onChange: (h: [number, number][]) => void }) {
  const h = cleanHours(hours);
  const from = h[0][0];
  const to = h[h.length - 1][1];
  const pause: [number, number] | undefined = h.length > 1 ? [h[0][1], h[1][0]] : undefined;
  const total = h.reduce((a, [f, t]) => a + t - f, 0);
  const put = (f: number, t: number, p?: [number, number]) => {
    if (t <= f) return;
    onChange(p && p[0] > f && p[1] > p[0] && p[1] < t ? [[f, p[0]], [p[1], t]] : [[f, t]]);
  };
  const time = (label: string, value: number | undefined, done: (v: number | undefined) => void) => (
    <input type="time" aria-label={label} value={value === undefined ? '' : fmtTime(value)} onChange={(e) => done(e.target.value ? parseTime(e.target.value) : undefined)} />
  );
  return (
    <div className="hours-row" style={{ gridColumn: 'span 2' }} title="Gilt für jeden Arbeitstag dieses Kalenders. Ein Tag Dauer ist ein Arbeitstag mit diesen Stunden.">
      <span>Arbeitszeit</span>
      {time('Arbeitsbeginn', from, (v) => v !== undefined && put(v, to, pause))}
      <span>bis</span>
      {time('Arbeitsende', to, (v) => v !== undefined && put(from, v, pause))}
      <span>Pause</span>
      {time('Pause von', pause?.[0], (v) => put(from, to, v === undefined ? undefined : [v, pause?.[1] ?? v + 60]))}
      <span>bis</span>
      {time('Pause bis', pause?.[1], (v) => put(from, to, v === undefined ? undefined : [pause?.[0] ?? v - 60, v]))}
      <span className="muted">= {String(Math.round((total / 60) * 100) / 100).replace('.', ',')} Std je Tag</span>
    </div>
  );
}
