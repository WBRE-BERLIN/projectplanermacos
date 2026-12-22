import { useMemo, useState } from 'react';
import { getCal } from '../../core/calendar';
import { fmt, isoWeek, today } from '../../core/dates';
import { addZusagen, decisions, DECISION_DE, GRUENDE, inWeek, ppc, ppcTrend, proposals, reasons, removeZusage, updateZusage, weekOf } from '../../core/lean';
import { setPercent, updateTasks } from '../../core/ops';
import type { Zusage } from '../../core/types';
import { writeXlsx } from '../../core/xlsx';
import type { Cell } from '../../core/xlsx';
import { saveBytes } from '../../files';
import { apply, set, useApp } from '../../store';
import { Modal } from '../Dialogs';
import './lean.css';

async function saveXlsx(rows: Cell[][], name: string, widths: number[]) {
  try {
    const r = await saveBytes(writeXlsx(rows, name, widths), name, 'Excel-Arbeitsmappe', 'xlsx');
    if (r) set({ message: `Gespeichert: ${r.name}` });
  } catch (e) {
    set({ message: `Speichern nicht möglich: ${e instanceof Error ? e.message : String(e)}` });
  }
}

const Close = ({ onClose, children }: { onClose: () => void; children?: React.ReactNode }) => (
  <>
    {children}
    <button className="primary" onClick={onClose}>
      Schließen
    </button>
  </>
);

const pct = (v: number | undefined) => (v === undefined ? '–' : `${Math.round(v * 100)} %`);

// ---------- Entscheidungen des Bauherrn ----------

type DecisionFilter = 'weeks' | 'open' | 'all';

/** What the client has to decide, until when, and what waits for it. */
export function EntscheidungenDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const p = app.project;
  const now = p.statusDate ?? today();
  const cal = useMemo(() => getCal(p.calendar), [p.calendar]);
  const all = useMemo(() => decisions(p, cal, now), [p, cal, now]);
  const [filter, setFilter] = useState<DecisionFilter>('open');
  const rows = all.filter((d) => (filter === 'all' ? true : filter === 'open' ? d.state !== 'done' : d.state === 'overdue' || d.state === 'due'));
  const [picked, setPicked] = useState<number | undefined>();
  const current = rows.find((d) => d.task.id === picked);
  const overdue = all.filter((d) => d.state === 'overdue').length;
  const due = all.filter((d) => d.state === 'due').length;
  const open = all.filter((d) => d.state !== 'done').length;

  // tasks marked in the plan can get or lose the flag here
  const marked = p.tasks.filter((t) => app.selection.includes(t.id) && !t.summary);
  const allFlagged = marked.length > 0 && marked.every((t) => t.entscheidung);
  const flag = (on: boolean) => apply((proj) => updateTasks(proj, marked.map((t) => t.id), { entscheidung: on || undefined }));

  const waitingText = (d: (typeof all)[number]) => (d.waiting.length ? `${d.waiting.length}: ${d.waiting.slice(0, 2).map((t) => t.name).join(', ')}${d.waiting.length > 2 ? ' …' : ''}` : '–');
  const excel = () => {
    const out: Cell[][] = [
      ['Nr.', 'Entscheidung', 'Beteiligter', 'Geplant am', 'Spätestens am', 'Hängt daran', 'Status'],
      ...rows.map((d): Cell[] => [d.nr, d.task.name, d.task.beteiligter ?? d.task.rolle ?? '', { day: d.planned }, { day: d.latest }, d.waiting.map((t) => t.name).join('; '), DECISION_DE[d.state]]),
    ];
    void saveXlsx(out, `${app.fileName} Entscheidungen`, [6, 40, 20, 12, 13, 50, 12]);
  };
  const pick = (id: number) => {
    setPicked(id);
    set({ selection: [id] });
  };

  return (
    <Modal
      title="Entscheidungen des Bauherrn"
      wide
      onClose={onClose}
      footer={
        <Close onClose={onClose}>
          <button onClick={excel} disabled={!rows.length}>
            Als Excel speichern
          </button>
        </Close>
      }
    >
      <div className="lean">
        <div className="lean-bar">
          <select value={filter} onChange={(e) => setFilter(e.target.value as DecisionFilter)} aria-label="Anzeigen">
            <option value="weeks">Überfällig und nächste 6 Wochen</option>
            <option value="open">Nur offene</option>
            <option value="all">Alle</option>
          </select>
          <button disabled={!current || current.state === 'done'} onClick={() => current && apply((proj) => setPercent(proj, [current.task.id], 100))} title="Setzt den markierten Eintrag auf 100 %">
            Als entschieden markieren
          </button>
          <span className="grow" />
          {marked.length > 0 && (
            <button onClick={() => flag(!allFlagged)} title="Wirkt auf die im Plan markierten Vorgänge">
              {allFlagged ? `Kennzeichen entfernen (${marked.length})` : `Im Plan markierte als Entscheidung kennzeichnen (${marked.length})`}
            </button>
          )}
        </div>
        {!all.length ? (
          <div className="lean-hint">
            Im Plan ist noch keine Entscheidung gekennzeichnet. So kommen Einträge in die Liste:
            <br />– Spalte „Entscheidung Bauherr“ einblenden und beim Vorgang „ja“ eintragen,
            <br />– Vorgänge im Plan markieren und hier oben kennzeichnen,
            <br />– oder über „Bau → Baustein“ den Baustein „Bemusterung und Bestellung“ einfügen.
            <br />
            „Spätestens am“ ist der geplante Termin plus Gesamtpuffer: Ab diesem Tag verschiebt eine fehlende Entscheidung das Projektende.
          </div>
        ) : (
          <>
            <div className="lean-chips">
              <span>
                {open} offen von {all.length}
              </span>
              <span className={overdue ? 'bad' : ''}>{overdue} überfällig</span>
              <span>{due} in den nächsten 6 Wochen</span>
              <span>Stand: {fmt(now)}</span>
            </div>
            <div className="lean-scroll">
              <table className="lean-table">
                <thead>
                  <tr>
                    <th className="num">Nr.</th>
                    <th>Entscheidung</th>
                    <th>Beteiligter</th>
                    <th>Geplant am</th>
                    <th title="Geplanter Termin plus Gesamtpuffer: ab hier rutscht das Projektende">Spätestens am</th>
                    <th>Hängt daran</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d) => (
                    <tr key={d.task.id} className={`pick${picked === d.task.id ? ' on' : ''}`} onClick={() => pick(d.task.id)}>
                      <td className="num">{d.nr}</td>
                      <td className="wrap">{d.task.name}</td>
                      <td>{d.task.beteiligter ?? d.task.rolle ?? ''}</td>
                      <td>{fmt(d.planned)}</td>
                      <td>{d.latest === d.planned ? <span title="Kein Puffer: die Entscheidung liegt auf dem kritischen Weg">{fmt(d.latest)} ·&nbsp;kein Puffer</span> : fmt(d.latest)}</td>
                      <td className="wrap" title={d.waiting.map((t) => t.name).join('\n')}>
                        {waitingText(d)}
                      </td>
                      <td>
                        <span className={`lean-state ${d.state}`}>{DECISION_DE[d.state]}</span>
                      </td>
                    </tr>
                  ))}
                  {!rows.length && (
                    <tr>
                      <td colSpan={7} className="muted">
                        Mit diesem Filter bleibt kein Eintrag übrig.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

// ---------- Wochenplan (Last Planner) ----------

/** Promises of the companies for one week, and how many of them were kept. */
export function ZusagenDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const p = app.project;
  const [week, setWeek] = useState(() => weekOf(today()));
  const list = useMemo(() => inWeek(p, week), [p, week]);
  const offer = useMemo(() => proposals(p, week), [p, week]);
  const trend = useMemo(() => ppcTrend(p, week, 8), [p, week]);
  const why = useMemo(() => reasons((p.zusagen ?? []).filter((z) => z.week <= week && z.week > week - 56)), [p, week]);
  const share = ppc(list);
  const nr = (id: number | undefined) => (id === undefined ? 0 : p.tasks.findIndex((t) => t.id === id) + 1);
  const patch = (id: number, x: Partial<Zusage>) => apply((proj) => updateZusage(proj, id, x));
  const title = `KW ${isoWeek(week)} · ${fmt(week)} – ${fmt(week + 6)}`;

  const excel = () => {
    const out: Cell[][] = [
      ['Zusage', 'Wer', 'Vorgang Nr.', 'Vorgang', 'Erledigt', 'Grund'],
      ...list.map((z): Cell[] => [z.text, z.wer, nr(z.taskId) || null, p.tasks.find((t) => t.id === z.taskId)?.name ?? '', z.done ? 'ja' : 'nein', z.done ? '' : (z.grund ?? '')]),
      [],
      ['Eingehaltene Zusagen', pct(share)],
    ];
    void saveXlsx(out, `${app.fileName} Wochenplan KW ${isoWeek(week)}`, [44, 22, 10, 36, 10, 24]);
  };

  // small columns for the last eight weeks
  const W = 240;
  const H = 70;
  const bw = W / trend.length;

  return (
    <Modal
      title="Wochenplan – Zusagen der Woche"
      wide
      onClose={onClose}
      footer={
        <Close onClose={onClose}>
          <button onClick={excel} disabled={!list.length}>
            Als Excel speichern
          </button>
        </Close>
      }
    >
      <div className="lean">
        <div className="lean-bar">
          <button onClick={() => setWeek(week - 7)} aria-label="Woche zurück">
            ‹
          </button>
          <span className="lean-week">{title}</span>
          <button onClick={() => setWeek(week + 7)} aria-label="Woche vor">
            ›
          </button>
          <button onClick={() => setWeek(weekOf(today()))} disabled={week === weekOf(today())}>
            Diese Woche
          </button>
          <span className="grow" />
          <button disabled={!offer.length} onClick={() => apply((proj) => addZusagen(proj, proposals(proj, week)))} title="Alle Vorgänge, die in dieser Woche laufen und nicht fertig sind">
            Aus dem Plan übernehmen ({offer.length})
          </button>
          <button onClick={() => apply((proj) => addZusagen(proj, [{ week, text: '', wer: '' }]))}>Neue Zusage</button>
        </div>
        {!list.length ? (
          <div className="lean-hint">
            Für diese Woche ist noch nichts zugesagt. „Aus dem Plan übernehmen“ schlägt alle Vorgänge vor, die in der Woche laufen; mit „Neue Zusage“ tragen Sie eine von Hand ein.
            <br />
            In der Baubesprechung haken Sie ab, was eingehalten wurde, und halten bei den übrigen den Grund fest. Daraus ergibt sich der Anteil eingehaltener Zusagen.
          </div>
        ) : (
          <div className="lean-scroll">
            <table className="lean-table">
              <thead>
                <tr>
                  <th title="Zusage eingehalten">Erl.</th>
                  <th>Zusage</th>
                  <th>Wer</th>
                  <th>Vorgang</th>
                  <th>Grund, wenn nicht eingehalten</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((z) => {
                  const t = p.tasks.find((x) => x.id === z.taskId);
                  return (
                    <tr key={z.id}>
                      <td>
                        <input type="checkbox" checked={!!z.done} onChange={(e) => patch(z.id, { done: e.target.checked || undefined, grund: e.target.checked ? undefined : z.grund })} aria-label="Erledigt" />
                      </td>
                      <td className="text">
                        <input type="text" defaultValue={z.text} key={`t${z.id}${z.text}`} placeholder="Was wird zugesagt?" onBlur={(e) => e.target.value !== z.text && patch(z.id, { text: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} aria-label="Zusage" />
                      </td>
                      <td className="wer">
                        <input type="text" defaultValue={z.wer} key={`w${z.id}${z.wer}`} placeholder="Firma oder Person" onBlur={(e) => e.target.value !== z.wer && patch(z.id, { wer: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} aria-label="Wer" />
                      </td>
                      <td className={t ? 'pick' : 'muted'} onClick={() => t && set({ selection: [t.id] })} title={t ? `${t.name} · ${fmt(t.start)} – ${fmt(t.finish)} · ${t.percent} %` : 'Ohne Vorgang'} style={t ? { cursor: 'pointer' } : undefined}>
                        {t ? `Nr. ${nr(t.id)}` : '–'}
                      </td>
                      <td>
                        <select value={z.done ? '' : (z.grund ?? '')} disabled={!!z.done} onChange={(e) => patch(z.id, { grund: e.target.value || undefined })} aria-label="Grund">
                          <option value="">{z.done ? 'eingehalten' : '– offen –'}</option>
                          {GRUENDE.map((g) => (
                            <option key={g}>{g}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <button className="mini" onClick={() => apply((proj) => removeZusage(proj, z.id))} aria-label="Zusage löschen" title="Zusage löschen">
                          ×
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="lean-stats">
          <div>
            <h4>Eingehaltene Zusagen</h4>
            <div className="lean-ppc">
              {pct(share)}
              <small>{list.length ? `${list.filter((z) => z.done).length} von ${list.length} in dieser Woche` : 'keine Zusagen in dieser Woche'}</small>
            </div>
          </div>
          <div>
            <h4>Verlauf der letzten 8 Wochen</h4>
            <svg className="lean-trend" width={W} height={H + 14} role="img" aria-label="Anteil eingehaltener Zusagen je Woche">
              {trend.map((x, i) => {
                const h = x.ppc === undefined ? 0 : Math.max(1, x.ppc * H);
                return (
                  <g key={x.week}>
                    <title>{`KW ${isoWeek(x.week)}: ${x.ppc === undefined ? 'keine Zusagen' : `${pct(x.ppc)} (${x.done} von ${x.count})`}`}</title>
                    <rect className="rest" x={i * bw + 3} y={0} width={bw - 6} height={H} rx={2} />
                    {x.ppc !== undefined && <rect className="bar" x={i * bw + 3} y={H - h} width={bw - 6} height={h} rx={2} />}
                    <text x={i * bw + bw / 2} y={H + 11} textAnchor="middle">
                      {isoWeek(x.week)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
          <div>
            <h4>Häufigste Gründe (8 Wochen)</h4>
            {why.length ? (
              <ul className="lean-reasons">
                {why.slice(0, 5).map((r) => (
                  <li key={r.grund}>
                    <b>{r.count}</b> {r.grund}
                  </li>
                ))}
              </ul>
            ) : (
              <span className="muted" style={{ fontSize: 12, color: 'var(--muted)' }}>
                keine offenen Zusagen
              </span>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
