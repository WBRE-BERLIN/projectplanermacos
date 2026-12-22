import { useState } from 'react';
import type { BarFormat, BarKind, BarShape, BarTexts, ChartFormat, ScaleUnit, TextKind } from '../core/types';
import { openText, saveText } from '../files';
import { apply, getState, set, setColumns, setCustomFilters, setViews, useApp, type SavedView } from '../store';
import { Field, Modal } from './Dialogs';
import { fieldDef } from './fields';
import { FONT_DEFAULT, KIND_COLOR, KIND_DE, POS_DE, POSITIONS, ROW_DEFAULT, SHAPE_DE, TEXT_DE, TEXT_FIELDS, tidyBar, tidyFormat, UNIT_DE, UNITS } from './format';
import { autoTiers } from './timescale';

const close = () => set({ dialog: null });

function Color({ value, fallback, onChange, label }: { value?: string; fallback: string; onChange: (c: string | undefined) => void; label: string }) {
  return (
    <span className="color-pick">
      <input type="color" aria-label={label} value={value ?? fallback} onChange={(e) => onChange(e.target.value)} />
      {value ? (
        <button type="button" className="mini" title="Wieder die Vorgabe nehmen" onClick={() => onChange(undefined)}>
          Vorgabe
        </button>
      ) : (
        <span className="muted">Vorgabe</span>
      )}
    </span>
  );
}

function TextsEditor({ texts, onChange, project }: { texts: BarTexts; onChange: (t: BarTexts) => void; project: ReturnType<typeof getState>['project'] }) {
  const keys = [...TEXT_FIELDS.filter((k) => fieldDef(k, project)), ...(project.customFields ?? []).map((f) => `cf:${f.id}`)];
  return (
    <div className="form two">
      {POSITIONS.map((pos) => (
        <Field key={pos} label={POS_DE[pos]}>
          <select aria-label={`Text ${POS_DE[pos]}`} value={texts[pos] ?? ''} onChange={(e) => onChange({ ...texts, [pos]: e.target.value || undefined })}>
            <option value="">(kein Text)</option>
            {keys.map((k) => (
              <option key={k} value={k}>
                {fieldDef(k, project)?.title ?? k}
              </option>
            ))}
          </select>
        </Field>
      ))}
    </div>
  );
}

const TABS = ['Balkenarten', 'Balkentext', 'Text und Zeilen', 'Zeitskala', 'Linien'] as const;
const STYLED: BarKind[] = ['normal', 'critical', 'manual', 'milestone', 'summary', 'slack', 'deadline'];
const SHAPED: BarKind[] = ['normal', 'critical', 'manual'];
const TEXT_KINDS: TextKind[] = ['normal', 'summary', 'milestone', 'critical'];

/** "Format": the look of the whole Gantt chart. Saved with the plan. */
export function FormatDialog() {
  const app = useApp();
  const p = app.project;
  const [f, setF] = useState<ChartFormat>(() => structuredClone(p.format ?? {}));
  const [tab, setTab] = useState<(typeof TABS)[number]>('Balkenarten');
  const style = (k: BarKind, patch: { color?: string; shape?: BarShape }) => setF({ ...f, styles: { ...f.styles, [k]: { ...f.styles?.[k], ...patch } } });
  const ownTexts = f.texts !== undefined;
  const tiers = f.tiers ?? [];
  const setTier = (i: number, u: string) => {
    const base = tiers.length ? [...tiers] : autoTiers(app.zoom);
    if (u) base[i] = u as ScaleUnit;
    else base.splice(i, 1);
    setF({ ...f, tiers: base });
  };
  const save = () => {
    apply((q) => ({ ...q, format: tidyFormat(f) }));
    close();
  };
  return (
    <Modal
      title="Diagramm formatieren"
      wide
      onClose={close}
      footer={
        <>
          <button style={{ marginRight: 'auto' }} title="Alles wieder wie mitgeliefert" onClick={() => setF({})}>
            Zurücksetzen
          </button>
          <button onClick={close}>Abbrechen</button>
          <button className="primary" onClick={save}>
            OK
          </button>
        </>
      }
    >
      <div className="dlg-tabs">
        {TABS.map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'Balkenarten' && (
        <>
          <p className="hint">Welche Farbe und Form die Balken je nach Art bekommen. Ein einzelner Balken lässt sich über „Balken formatieren" abweichend gestalten. Die Farbe „Vorgang" gilt dort, wo weder Gewerk noch Leistungsphase eine Farbe geben.</p>
          <table className="list">
            <thead>
              <tr>
                <th>Art</th>
                <th>Farbe</th>
                <th>Form</th>
              </tr>
            </thead>
            <tbody>
              {STYLED.map((k) => (
                <tr key={k}>
                  <td>{KIND_DE[k]}</td>
                  <td>
                    <Color label={`Farbe ${KIND_DE[k]}`} value={f.styles?.[k]?.color} fallback={KIND_COLOR[k]} onChange={(c) => style(k, { color: c })} />
                  </td>
                  <td>
                    {SHAPED.includes(k) ? (
                      <select aria-label={`Form ${KIND_DE[k]}`} className="inline-select" value={f.styles?.[k]?.shape ?? ''} onChange={(e) => style(k, { shape: (e.target.value || undefined) as BarShape | undefined })}>
                        <option value="">{k === 'normal' ? SHAPE_DE.bar : 'wie Vorgang'}</option>
                        {(Object.keys(SHAPE_DE) as BarShape[]).filter((s) => k !== 'normal' || s !== 'bar').map((s) => (
                          <option key={s} value={s}>
                            {SHAPE_DE[s]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="muted">{k === 'milestone' ? 'Raute' : k === 'summary' ? 'Klammer' : k === 'slack' ? 'Linie hinter dem Balken' : 'Dreieck'}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="print-checks" style={{ marginTop: 14 }}>
            <label className="check">
              <input type="checkbox" checked={!!f.show?.slack} onChange={(e) => setF({ ...f, show: { ...f.show, slack: e.target.checked || undefined } })} /> Gesamtpuffer zeigen
            </label>
            <label className="check">
              <input type="checkbox" checked={f.show?.deadlines !== false} onChange={(e) => setF({ ...f, show: { ...f.show, deadlines: e.target.checked ? undefined : false } })} /> Stichtage zeigen
            </label>
            <label className="check">
              <input type="checkbox" checked={f.show?.progress !== false} onChange={(e) => setF({ ...f, show: { ...f.show, progress: e.target.checked ? undefined : false } })} /> Fortschritt im Balken zeigen
            </label>
          </div>
        </>
      )}
      {tab === 'Balkentext' && (
        <>
          <p className="hint">Was an den Balken steht. Ohne eigene Angabe stehen rechts die Ressourcen und am Meilenstein das Datum. Texte oben und unten brauchen Platz: dafür unter „Text und Zeilen" die Zeilen höher stellen.</p>
          <label className="check" style={{ marginBottom: 10 }}>
            <input type="checkbox" checked={ownTexts} onChange={(e) => setF({ ...f, texts: e.target.checked ? { right: 'resources' } : undefined })} /> Eigene Balkentexte
          </label>
          {ownTexts && <TextsEditor texts={f.texts!} project={p} onChange={(t) => setF({ ...f, texts: t })} />}
        </>
      )}
      {tab === 'Text und Zeilen' && (
        <>
          <div className="form">
            <Field label="Zeilenhöhe (px)">
              <input type="number" min={20} max={60} aria-label="Zeilenhöhe" value={f.rowHeight ?? ROW_DEFAULT} onChange={(e) => setF({ ...f, rowHeight: Number(e.target.value) === ROW_DEFAULT ? undefined : Math.min(60, Math.max(20, Number(e.target.value) || ROW_DEFAULT)) })} />
            </Field>
            <Field label="Schriftgröße der Tabelle (px)">
              <input type="number" min={10} max={18} aria-label="Schriftgröße" value={f.fontSize ?? FONT_DEFAULT} onChange={(e) => setF({ ...f, fontSize: Number(e.target.value) === FONT_DEFAULT ? undefined : Math.min(18, Math.max(10, Number(e.target.value) || FONT_DEFAULT)) })} />
            </Field>
          </div>
          <table className="list" style={{ marginTop: 14 }}>
            <thead>
              <tr>
                <th>Textart</th>
                <th>Fett</th>
                <th>Kursiv</th>
                <th>Farbe</th>
              </tr>
            </thead>
            <tbody>
              {TEXT_KINDS.map((k) => {
                const ts = f.textStyles?.[k] ?? {};
                const upd = (patch: typeof ts) => setF({ ...f, textStyles: { ...f.textStyles, [k]: { ...ts, ...patch } } });
                return (
                  <tr key={k}>
                    <td>{TEXT_DE[k]}</td>
                    <td>
                      <select className="inline-select" aria-label={`Fett ${TEXT_DE[k]}`} value={ts.bold === undefined ? '' : ts.bold ? '1' : '0'} onChange={(e) => upd({ bold: e.target.value === '' ? undefined : e.target.value === '1' })}>
                        <option value="">Vorgabe</option>
                        <option value="1">fett</option>
                        <option value="0">normal</option>
                      </select>
                    </td>
                    <td>
                      <input type="checkbox" aria-label={`Kursiv ${TEXT_DE[k]}`} checked={!!ts.italic} onChange={(e) => upd({ italic: e.target.checked || undefined })} />
                    </td>
                    <td>
                      <Color label={`Textfarbe ${TEXT_DE[k]}`} value={ts.color} fallback="#1f2937" onChange={(c) => upd({ color: c })} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
      {tab === 'Zeitskala' && (
        <>
          <p className="hint">Bis zu drei Zeilen im Kopf des Diagramms. Ohne eigene Angabe richten sie sich nach dem Zoom. Wie breit ein Tag ist, bestimmt weiter der Zoom.</p>
          <label className="check" style={{ marginBottom: 10 }}>
            <input type="checkbox" checked={tiers.length > 0} onChange={(e) => setF({ ...f, tiers: e.target.checked ? autoTiers(app.zoom) : undefined })} /> Eigene Zeitskala
          </label>
          {tiers.length > 0 && (
            <div className="form">
              {[0, 1, 2].map((i) => (
                <Field key={i} label={['Obere Zeile', 'Mittlere Zeile', 'Untere Zeile'][i]}>
                  <select aria-label={['Obere Zeile', 'Mittlere Zeile', 'Untere Zeile'][i]} value={tiers[i] ?? ''} disabled={i > tiers.length} onChange={(e) => setTier(i, e.target.value)}>
                    {(i > 0 || tiers.length > 1) && <option value="">(keine)</option>}
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {UNIT_DE[u]}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
            </div>
          )}
          <div className="print-checks" style={{ marginTop: 14 }}>
            <label className="check" title="Wochenenden und Feiertage des Projektkalenders nehmen im Diagramm keinen Platz ein">
              <input type="checkbox" checked={!!f.hideNonWorking} onChange={(e) => setF({ ...f, hideNonWorking: e.target.checked || undefined })} /> Arbeitsfreie Tage ausblenden
            </label>
            <label className="check">
              <input type="checkbox" checked={!f.noShade} disabled={!!f.hideNonWorking} onChange={(e) => setF({ ...f, noShade: e.target.checked ? undefined : true })} /> Arbeitsfreie Tage tönen
            </label>
          </div>
        </>
      )}
      {tab === 'Linien' && (
        <div className="form two">
          <Field label="Senkrechte Gitternetzlinien">
            <select aria-label="Senkrechte Gitternetzlinien" value={f.grid?.vertical ?? 'auto'} onChange={(e) => setF({ ...f, grid: { ...f.grid, vertical: e.target.value === 'auto' ? undefined : (e.target.value as ScaleUnit | 'none') } })}>
              <option value="auto">Nach Zoom</option>
              <option value="none">Keine</option>
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {UNIT_DE[u]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Verknüpfungslinien">
            <select aria-label="Verknüpfungslinien" value={f.links ?? 'angled'} onChange={(e) => setF({ ...f, links: e.target.value === 'angled' ? undefined : (e.target.value as 'straight' | 'none') })}>
              <option value="angled">Rechtwinklig</option>
              <option value="straight">Gerade</option>
              <option value="none">Nicht zeigen</option>
            </select>
          </Field>
          <label className="check">
            <input type="checkbox" checked={f.grid?.rows !== false} onChange={(e) => setF({ ...f, grid: { ...f.grid, rows: e.target.checked ? undefined : false } })} /> Waagerechte Linien zwischen den Zeilen
          </label>
          <label className="check">
            <input type="checkbox" checked={f.grid?.today !== false} onChange={(e) => setF({ ...f, grid: { ...f.grid, today: e.target.checked ? undefined : false } })} /> Linie für heute
          </label>
        </div>
      )}
    </Modal>
  );
}

/** "Balken formatieren": the look of the selected bars only. */
export function BarFormatDialog() {
  const app = useApp();
  const p = app.project;
  const sel = p.tasks.filter((t) => app.selection.includes(t.id));
  const [b, setB] = useState<BarFormat>(() => structuredClone(sel[0]?.bar ?? {}));
  if (!sel.length) return null;
  const write = (bar: BarFormat | undefined) => {
    const ids = new Set(sel.map((t) => t.id));
    apply((q) => ({ ...q, tasks: q.tasks.map((t) => (ids.has(t.id) ? { ...t, bar } : t)) }));
    close();
  };
  return (
    <Modal
      title={sel.length === 1 ? `Balken formatieren: ${sel[0].name}` : `Balken formatieren: ${sel.length} Vorgänge`}
      onClose={close}
      footer={
        <>
          <button style={{ marginRight: 'auto' }} title="Die Balken sehen wieder aus wie alle anderen" onClick={() => write(undefined)}>
            Zurücksetzen
          </button>
          <button onClick={close}>Abbrechen</button>
          <button className="primary" onClick={() => write(tidyBar(b))}>
            OK
          </button>
        </>
      }
    >
      <div className="form two">
        <Field label="Farbe">
          <Color label="Farbe des Balkens" value={b.color} fallback={KIND_COLOR.normal} onChange={(c) => setB({ ...b, color: c })} />
        </Field>
        <Field label="Form">
          <select aria-label="Form des Balkens" value={b.shape ?? ''} onChange={(e) => setB({ ...b, shape: (e.target.value || undefined) as BarShape | undefined })}>
            <option value="">wie im Diagramm</option>
            {(Object.keys(SHAPE_DE) as BarShape[]).map((s) => (
              <option key={s} value={s}>
                {SHAPE_DE[s]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <label className="check" style={{ margin: '14px 0 10px' }}>
        <input type="checkbox" checked={b.texts !== undefined} onChange={(e) => setB({ ...b, texts: e.target.checked ? { right: 'name' } : undefined })} /> Eigene Texte an diesen Balken
      </label>
      {b.texts !== undefined && <TextsEditor texts={b.texts} project={p} onChange={(t) => setB({ ...b, texts: t })} />}
      <p className="hint small">Form gilt für Vorgangsbalken; Meilensteine und Sammelvorgänge nehmen nur Farbe und Texte an.</p>
    </Modal>
  );
}

/** The current arrangement as a saved view. */
export function currentView(name: string): SavedView {
  const s = getState();
  const custom = s.filter.startsWith('custom:') ? s.customFilters.filter((c) => c.name === s.filter.slice(7)) : [];
  return {
    name,
    view: s.view,
    columns: s.columns,
    filter: s.filter,
    group: s.group,
    sort: s.sort,
    zoom: s.zoom,
    colorBy: s.colorBy,
    showCritical: s.showCritical,
    laneGroup: s.laneGroup,
    paneTimeline: s.paneTimeline,
    paneForm: s.paneForm,
    format: s.project.format,
    customFilters: custom.length ? custom : undefined,
  };
}

export function applyView(v: SavedView) {
  const s = getState();
  if (v.customFilters?.length) setCustomFilters([...s.customFilters.filter((c) => !v.customFilters!.some((n) => n.name === c.name)), ...v.customFilters]);
  setColumns(v.columns.filter((c) => fieldDef(c.key, s.project)));
  const patch = { view: v.view, filter: v.filter, group: v.group, sort: v.sort, zoom: v.zoom, colorBy: v.colorBy, showCritical: v.showCritical, laneGroup: v.laneGroup, paneTimeline: !!v.paneTimeline, paneForm: !!v.paneForm, colFilters: {} };
  // the chart format belongs to the plan, so taking it over can be undone
  if (JSON.stringify(v.format ?? null) !== JSON.stringify(s.project.format ?? null)) apply((p) => ({ ...p, format: v.format }), patch);
  else set(patch);
}

const VIEW_DE: Record<SavedView['view'], string> = { resources: 'Ressource: Tabelle', usage: 'Ressource: Einsatz', gantt: 'Gantt-Diagramm', lanes: 'Bahnenansicht', timeline: 'Zeitachse', network: 'Netzplandiagramm', calendar: 'Kalender', milestones: 'Meilensteinplan', reports: 'Berichte' };

function validView(v: unknown): v is SavedView {
  const x = v as SavedView;
  return !!x && typeof x.name === 'string' && typeof x.view === 'string' && x.view in VIEW_DE && Array.isArray(x.columns) && x.columns.every((c) => typeof c?.key === 'string' && typeof c?.width === 'number') && typeof x.filter === 'string' && typeof x.zoom === 'number';
}

/** "Ansichten": save the arrangement under a name, use it again, pass it on as a file. */
export function ViewsDialog() {
  const app = useApp();
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const save = (n: string) => {
    const clean = n.trim();
    if (!clean) return setNote('Die Ansicht braucht einen Namen.');
    setViews([...app.views.filter((v) => v.name !== clean), currentView(clean)]);
    setName('');
    setNote(`„${clean}“ gespeichert.`);
  };
  const exportAll = async () => {
    const done = await saveText(JSON.stringify({ format: 'projectplaner-ansichten', version: 1, views: app.views }, null, 1), 'Ansichten', 'ProjectPlaner-Ansichten', 'ppviews');
    if (done) setNote(`${app.views.length} Ansichten in „${done.name}“ geschrieben.`);
  };
  const importFile = async () => {
    try {
      const file = await openText('ProjectPlaner-Ansichten', ['ppviews', 'json']);
      if (!file) return;
      const data = JSON.parse(file.text);
      const views: unknown[] = data?.format === 'projectplaner-ansichten' && Array.isArray(data.views) ? data.views : [];
      const good = views.filter(validView);
      if (!good.length) return setNote('In der Datei stehen keine Ansichten.');
      setViews([...app.views.filter((v) => !good.some((g) => g.name === v.name)), ...good]);
      setNote(`${good.length} Ansichten übernommen.`);
    } catch {
      setNote('Die Datei ließ sich nicht lesen.');
    }
  };
  return (
    <Modal
      title="Ansichten"
      wide
      onClose={close}
      footer={
        <>
          <span className="created" style={{ marginRight: 'auto' }}>
            {note}
          </span>
          <button onClick={importFile}>Aus Datei übernehmen …</button>
          <button onClick={exportAll} disabled={!app.views.length}>
            Als Datei weitergeben …
          </button>
          <button className="primary" onClick={close}>
            Schließen
          </button>
        </>
      }
    >
      <p className="hint">Eine Ansicht merkt sich, was Sie gerade sehen: Diagramm oder Bahnen, Spalten, Filter, Gruppierung, Sortierung, Zoom, Farben und das Format des Diagramms. Ansichten gehören zu Ihrem Rechner, nicht zum Plan; als Datei lassen sie sich an Kollegen weitergeben.</p>
      <div className="add-row">
        <input aria-label="Name der Ansicht" placeholder="Name, z. B. Bauherrenbesprechung" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save(name)} />
        <button onClick={() => save(name)}>Aktuelle Ansicht speichern</button>
      </div>
      {app.views.length === 0 ? (
        <div className="empty">Noch keine eigene Ansicht gespeichert.</div>
      ) : (
        <table className="list">
          <thead>
            <tr>
              <th>Name</th>
              <th>Art</th>
              <th>Filter</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {app.views.map((v) => (
              <tr key={v.name}>
                <td>{v.name}</td>
                <td>{VIEW_DE[v.view]}</td>
                <td>{v.filter === 'all' ? '–' : v.filter.replace(/^(gewerk|custom):/, '').replace(/^lph:/, 'LPH ')}</td>
                <td>
                  <div className="actions">
                    <button
                      onClick={() => {
                        applyView(v);
                        close();
                      }}
                    >
                      Anwenden
                    </button>
                    <button title="Mit dem überschreiben, was gerade zu sehen ist" onClick={() => save(v.name)}>
                      Aktualisieren
                    </button>
                    <button onClick={() => setViews(app.views.filter((x) => x.name !== v.name))}>Löschen</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}
