import { useEffect, useState } from 'react';
import { fmt, today } from '../core/dates';
import { projectFinish } from '../core/scheduler';
import { checkForUpdate, isTauri, type UpdateInfo } from '../files';
import { redo, set, setColumns, setTables, undo, useApp, ZOOMS, type ColorBy, type LaneGroup } from '../store';
import { actions } from './actions';
import { LinkDialog, ProjectDialog, RecurringDialog, StaendeDialog, TaskDialog } from './Dialogs';
import { GanttView } from './GanttView';
import { Icon } from './icons';
import { LaneView } from './LaneView';
import { ContextMenu } from './Menu';
import { PrintDialog } from '../print/PrintDialog';
import { CustomFieldsDialog, FilterDialog, PromptDialog, ReplaceDialog, SplitDialog } from './MoreDialogs';
import { FILTERS, GROUPS, type GroupBy } from './rows';
import { TABLES } from './TaskGrid';

const APP_VERSION = __APP_VERSION__;
const APP_CODENAME = __APP_CODENAME__;

function Btn({ icon, label, onClick, disabled, active, big, title }: { icon: string; label: string; onClick: () => void; disabled?: boolean; active?: boolean; big?: boolean; title?: string }) {
  return (
    <button className={`rb${big ? ' big' : ''}${active ? ' active' : ''}`} onClick={onClick} disabled={disabled} title={title ?? label}>
      <Icon name={icon} size={big ? 24 : 18} />
      <span>{label}</span>
    </button>
  );
}

const Group = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="rgroup">
    <div className="rgroup-body">{children}</div>
    <div className="rgroup-title">{title}</div>
  </div>
);

const Stack = ({ children }: { children: React.ReactNode }) => <div className="rstack">{children}</div>;

function Ribbon() {
  const app = useApp();
  const n = app.selection.length;
  const tab = app.ribbonTab;
  const sel = app.project.tasks.filter((t) => app.selection.includes(t.id));
  const allManual = sel.length > 0 && sel.every((t) => t.manual);
  const allOff = sel.length > 0 && sel.every((t) => t.inactive);
  const gewerke = [...new Set(app.project.tasks.map((t) => t.gewerk).filter(Boolean) as string[])];
  const phases = [...new Set(app.project.tasks.map((t) => t.lph).filter((x) => x !== undefined) as number[])].sort();
  const sameCols = (c: { key: string }[]) => c.map((x) => x.key).join() === app.columns.map((x) => x.key).join();
  const ownTable = app.tables.find((t) => sameCols(t.columns));
  const tableName = ownTable ? `own:${ownTable.name}` : (TABLES.find(([, c]) => sameCols(c))?.[0] ?? '');
  const pickTable = (value: string) => {
    if (value === '__save') {
      set({
        dialog: {
          type: 'prompt',
          title: 'Tabelle speichern',
          label: 'Name für die aktuellen Spalten',
          value: ownTable?.name ?? '',
          ok: (text) => {
            const name = text.trim();
            if (!name) return 'Die Tabelle braucht einen Namen.';
            if (TABLES.some(([n]) => n === name)) return `„${name}“ ist eine feste Tabelle. Bitte einen anderen Namen wählen.`;
            setTables([...app.tables.filter((t) => t.name !== name), { name, columns: app.columns }]);
          },
        },
      });
    } else if (value === '__delete') {
      if (ownTable) setTables(app.tables.filter((t) => t.name !== ownTable.name));
    } else if (value.startsWith('own:')) {
      const t = app.tables.find((x) => x.name === value.slice(4));
      if (t) setColumns(t.columns);
    } else {
      const t = TABLES.find(([name]) => name === value);
      if (t) setColumns(t[1]);
    }
  };
  const filtering = app.filter !== 'all' || Object.keys(app.colFilters).length > 0;
  return (
    <div className="ribbon">
      <div className="tabs">
        {['Datei', 'Vorgang', 'Projekt', 'Ansicht'].map((t) => (
          <button key={t} className={`tab${tab === t ? ' on' : ''}`} onClick={() => set({ ribbonTab: t })}>
            {t}
          </button>
        ))}
        <div className="view-switch">
          <button className={app.view === 'gantt' ? 'on' : ''} onClick={() => set({ view: 'gantt' })}>
            <Icon name="gantt" size={16} /> Gantt
          </button>
          <button className={app.view === 'lanes' ? 'on' : ''} onClick={() => set({ view: 'lanes' })}>
            <Icon name="lanes" size={16} /> Bahnen
          </button>
        </div>
      </div>
      <div className="rbody">
        {tab === 'Datei' && (
          <>
            <Group title="Neu">
              <Btn big icon="new" label="Leeres Projekt" onClick={actions.newBlank} />
              <Btn big icon="template" label="HOAI-Vorlage" title="Neues Projekt mit den Leistungsphasen 0 bis 9" onClick={actions.newTemplate} />
            </Group>
            <Group title="Datei">
              <Btn big icon="open" label="Öffnen" title={isTauri ? 'Öffnen (⌘O): ProjectPlaner-Dateien und MS Project (.mpp, .mpt, XML)' : 'Öffnen (⌘O)'} onClick={actions.open} />
              <Btn big icon="save" label="Speichern" title="Speichern (⌘S)" onClick={() => actions.save()} />
              <Btn big icon="save" label="Speichern unter" onClick={() => actions.save(true)} />
            </Group>
            <Group title="Ausgabe">
              <Btn big icon="print" label="Drucken und PDF" title="Seite einrichten, Seitenansicht, PDF (⌘P)" onClick={() => set({ dialog: { type: 'print' } })} />
            </Group>
            <Group title="Excel">
              <Btn big icon="excel" label="Excel exportieren" title="Die Tabelle mit ihren Spalten und dem Filter als Excel-Arbeitsmappe (.xlsx)" onClick={() => actions.exportExcel('xlsx')} />
              <Stack>
                <Btn icon="export" label="CSV exportieren" title="Als CSV-Datei mit Semikolon, wie Excel sie in Deutschland erwartet" onClick={() => actions.exportExcel('csv')} />
                <Btn icon="import" label="Excel importieren" title="Neuer Plan aus einer Excel- oder CSV-Tabelle mit Überschriften wie Vorgangsname, Dauer, Anfang, Ende, Vorgänger" onClick={actions.importExcel} />
              </Stack>
            </Group>
            <Group title="MS Project">
              <Btn
                big
                icon="import"
                label={isTauri ? 'MS Project öffnen' : 'XML importieren'}
                title={isTauri ? 'MS-Project-Datei öffnen (.mpp, .mpt oder XML)' : 'MS-Project-XML öffnen (in MS Project: Speichern unter > XML-Format)'}
                onClick={actions.importXml}
              />
              <Btn big icon="export" label="XML exportieren" title="Als MS-Project-XML speichern; MS Project öffnet die Datei direkt" onClick={actions.exportXml} />
            </Group>
          </>
        )}
        {tab === 'Vorgang' && (
          <>
            <Group title="Zwischenablage">
              <Btn big icon="paste" label="Einfügen" title="Kopierte Vorgänge vor der markierten Zeile einfügen (⌘V)" disabled={!app.clipboard} onClick={actions.paste} />
              <Stack>
                <Btn icon="cut" label="Ausschneiden" title="Ausschneiden (⌘X)" disabled={!n} onClick={() => actions.copy(true)} />
                <Btn icon="copy" label="Kopieren" title="Kopieren (⌘C)" disabled={!n} onClick={() => actions.copy()} />
                <Btn icon="delete" label="Löschen" title="Vorgang löschen (Entf)" disabled={!n} onClick={actions.remove} />
              </Stack>
            </Group>
            <Group title="Bearbeiten">
              <Stack>
                <Btn icon="search" label="Suchen" title="Suchen (⌘F)" onClick={() => document.querySelector<HTMLInputElement>('.find')?.select()} />
                <Btn icon="replace" label="Ersetzen" title="Suchen und Ersetzen (⌥⌘F oder Strg+H)" onClick={() => set({ dialog: { type: 'replace' } })} />
                <Btn icon="goto" label="Gehe zu" title="Zu einer Vorgangsnummer oder einem Datum springen (F5 oder ⌘G)" onClick={actions.askGoTo} />
              </Stack>
            </Group>
            <Group title="Einfügen">
              <Btn big icon="task" label="Vorgang" title="Vorgang einfügen (Einfg)" onClick={() => actions.insert('task')} />
              <Stack>
                <Btn icon="milestone" label="Meilenstein" onClick={() => actions.insert('milestone')} />
                <Btn icon="summary" label="Sammelvorgang" onClick={() => actions.insert('summary')} />
                <Btn icon="recurring" label="Periodisch" title="Periodischer Vorgang, z. B. Baubesprechung jeden Dienstag" onClick={() => set({ dialog: { type: 'recurring' } })} />
              </Stack>
            </Group>
            <Group title="Gliederung">
              <Stack>
                <Btn icon="indent" label="Tiefer stufen" title="Tiefer stufen (Alt+Umschalt+→)" disabled={!n} onClick={() => actions.indent(1)} />
                <Btn icon="outdent" label="Höher stufen" title="Höher stufen (Alt+Umschalt+←)" disabled={!n} onClick={() => actions.indent(-1)} />
              </Stack>
              <Stack>
                <Btn icon="up" label="Nach oben" disabled={n !== 1} onClick={() => actions.move(-1)} />
                <Btn icon="down" label="Nach unten" disabled={n !== 1} onClick={() => actions.move(1)} />
              </Stack>
            </Group>
            <Group title="Planen">
              <Stack>
                <Btn icon="link" label="Verknüpfen" title="Ausgewählte Vorgänge mit Ende-Anfang verknüpfen (⌘F2)" disabled={n < 2} onClick={actions.link} />
                <Btn icon="unlink" label="Verknüpfung aufheben" disabled={!n} onClick={actions.unlink} />
              </Stack>
              <div className="pct">
                {[0, 25, 50, 75, 100].map((v) => (
                  <button key={v} disabled={!n} title={`${v} % abgeschlossen`} onClick={() => actions.percent(v)}>
                    {v}%
                  </button>
                ))}
              </div>
            </Group>
            <Group title="Vorgangsmodus">
              <Btn big icon="manual" label="Manuell planen" active={allManual} disabled={!n} onClick={() => actions.manual(true)} />
              <Btn big icon="auto" label="Automatisch planen" active={n > 0 && !allManual && sel.every((t) => !t.manual)} disabled={!n} onClick={() => actions.manual(false)} />
            </Group>
            <Group title="Eigenschaften">
              <Btn big icon="info" label="Informationen" title="Informationen zum Vorgang (Doppelklick)" disabled={!n} onClick={actions.info} />
              <Stack>
                <Btn icon="goto" label="Zum Vorgang" title="Diagramm zum markierten Vorgang scrollen (⌘⇧F5)" disabled={!n} onClick={() => actions.scrollTo()} />
                <Btn icon="split" label="Unterbrechen" title="Vorgang unterbrechen: eine Pause innerhalb des Vorgangs" disabled={n !== 1 || !!sel[0]?.summary || (sel[0]?.duration ?? 0) < 2} onClick={actions.split} />
                <Btn icon="inactive" label={allOff ? 'Aktivieren' : 'Deaktivieren'} title="Inaktive Vorgänge bleiben im Plan, rechnen aber nicht mit" disabled={!n} active={allOff} onClick={() => actions.setInactive(!allOff)} />
              </Stack>
            </Group>
          </>
        )}
        {tab === 'Projekt' && (
          <>
            <Group title="Eigenschaften">
              <Btn big icon="project" label="Projekt-informationen" title="Projektinformationen: Name, Anfangstermin, Feiertage" onClick={() => set({ dialog: { type: 'project' } })} />
              <Btn big icon="fields" label="Eigene Felder" title="Eigene Spalten für diesen Plan: Text, Zahl, Datum, Kennzeichen, Auswahlliste, Ampel" onClick={() => set({ dialog: { type: 'customFields' } })} />
            </Group>
            <Group title="Terminstände">
              <Btn big icon="snapshot" label="Terminstände" title="Stand speichern, vergleichen, wiederherstellen" onClick={() => set({ dialog: { type: 'staende' } })} />
              <label className="rselect">
                <span>Vergleichen mit</span>
                <select value={app.compareId ?? ''} onChange={(e) => set({ compareId: e.target.value === '' ? undefined : +e.target.value })}>
                  <option value="">– kein Vergleich –</option>
                  {app.project.terminstaende.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            </Group>
          </>
        )}
        {tab === 'Ansicht' && (
          <>
            <Group title="Vorgangsansichten">
              <Btn big icon="gantt" label="Gantt-Diagramm" active={app.view === 'gantt'} onClick={() => set({ view: 'gantt' })} />
              <Btn big icon="lanes" label="Bahnenansicht" title="Vorgänge nebeneinander, eine Zeile je Gewerk, Leistungsphase oder Bereich" active={app.view === 'lanes'} onClick={() => set({ view: 'lanes' })} />
              <label className="rselect">
                <span>Bahnen nach</span>
                <select value={app.laneGroup} onChange={(e) => set({ laneGroup: e.target.value as LaneGroup, view: 'lanes' })}>
                  <option value="gewerk">Gewerk</option>
                  <option value="lph">Leistungsphase</option>
                  <option value="summary">Sammelvorgang</option>
                  <option value="bereich">Bereich</option>
                </select>
              </label>
            </Group>
            <Group title="Daten">
              <div className="rgrid">
                <label className="rselect">
                  <span>Filter</span>
                  <select value={app.filter} onChange={(e) => set({ filter: e.target.value })}>
                    {FILTERS.map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                    {app.customFilters.length > 0 && (
                      <optgroup label="Eigene Filter">
                        {app.customFilters.map((f) => (
                          <option key={f.name} value={`custom:${f.name}`}>
                            {f.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {gewerke.length > 0 && (
                      <optgroup label="Gewerk">
                        {gewerke.map((g) => (
                          <option key={g} value={`gewerk:${g}`}>
                            {g}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {phases.length > 0 && (
                      <optgroup label="Leistungsphase">
                        {phases.map((l) => (
                          <option key={l} value={`lph:${l}`}>
                            LPH {l}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>
                <label className="rselect">
                  <span>Gruppieren nach</span>
                  <select value={app.group} onChange={(e) => set({ group: e.target.value as GroupBy, view: 'gantt' })}>
                    {GROUPS.map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="rselect">
                  <span>Tabelle</span>
                  <select value={tableName} onChange={(e) => pickTable(e.target.value)}>
                    {tableName === '' && <option value="">Eigene Spalten</option>}
                    {TABLES.map(([name]) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                    {app.tables.length > 0 && (
                      <optgroup label="Eigene Tabellen">
                        {app.tables.map((t) => (
                          <option key={t.name} value={`own:${t.name}`}>
                            {t.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="Verwalten">
                      <option value="__save">Aktuelle Spalten speichern …</option>
                      {ownTable && <option value="__delete">„{ownTable.name}“ löschen</option>}
                    </optgroup>
                  </select>
                </label>
                <label className="rselect">
                  <span>Gliederung</span>
                  <select value="" onChange={(e) => e.target.value !== '' && actions.outline(+e.target.value)}>
                    <option value="">Ebene wählen …</option>
                    <option value="0">Alle Teilvorgänge</option>
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => (
                      <option key={l} value={l}>
                        Ebene {l}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <Stack>
                <label className="check small">
                  <input type="checkbox" checked={app.projectSummary} onChange={(e) => set({ projectSummary: e.target.checked })} /> Projektsammelvorgang
                </label>
                <button className="rb" disabled={!app.sort} onClick={() => set({ sort: null })} title="Sortieren: Rechtsklick auf einen Spaltenkopf">
                  Sortierung aufheben
                </button>
                <button className="rb" disabled={!filtering && app.group === 'none'} onClick={() => set({ filter: 'all', group: 'none', colFilters: {} })}>
                  Filter und Gruppe aufheben
                </button>
              </Stack>
              <Stack>
                <button className="rb" onClick={() => set({ dialog: { type: 'filter' } })} title="Eigene Filter aus Bedingungen zusammenstellen und speichern">
                  Eigener Filter …
                </button>
                <label className="check small" title="Zeigt alle Vorgänge und hebt hervor, was der Filter findet">
                  <input type="checkbox" checked={app.highlight} onChange={(e) => set({ highlight: e.target.checked })} /> Hervorheben statt filtern
                </label>
              </Stack>
            </Group>
            <Group title="Zoom">
              <Stack>
                <Btn icon="zoomin" label="Vergrößern" disabled={app.zoom === ZOOMS[ZOOMS.length - 1]} onClick={() => actions.zoom(1)} />
                <Btn icon="zoomout" label="Verkleinern" disabled={app.zoom === ZOOMS[0]} onClick={() => actions.zoom(-1)} />
                <Btn icon="fit" label="Ganzes Projekt" onClick={actions.fit} />
              </Stack>
            </Group>
            <Group title="Darstellung">
              <Btn big icon="critical" label="Kritischer Pfad" active={app.showCritical} onClick={() => set({ showCritical: !app.showCritical })} />
              <label className="rselect">
                <span>Balkenfarbe nach</span>
                <select value={app.colorBy} onChange={(e) => set({ colorBy: e.target.value as ColorBy })}>
                  <option value="gewerk">Gewerk</option>
                  <option value="lph">Leistungsphase</option>
                  <option value="none">Einheitlich</option>
                </select>
              </label>
            </Group>
          </>
        )}
      </div>
    </div>
  );
}

export function App() {
  const app = useApp();
  const p = app.project;
  const [update, setUpdate] = useState<UpdateInfo>();
  const [find, setFind] = useState('');

  const findNext = (dir: 1 | -1) => actions.find(find, dir);

  useEffect(() => {
    checkForUpdate().then(setUpdate);
  }, []);

  useEffect(() => {
    document.title = `${app.dirty ? '• ' : ''}${app.fileName} – ProjectPlaner`;
  }, [app.fileName, app.dirty]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const inField = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
      const k = e.key.toLowerCase();
      if (e.key === 'F5' && !inField) {
        // F5: Gehe zu; with ⌘⇧: scroll the chart to the selected task
        e.preventDefault();
        if (mod && e.shiftKey) actions.scrollTo();
        else actions.askGoTo();
        return;
      }
      if (!mod) return;
      if (k === 's') { e.preventDefault(); actions.save(e.shiftKey); }
      else if ((k === 'f' && e.altKey) || (k === 'h' && e.ctrlKey && !e.metaKey)) { e.preventDefault(); set({ dialog: { type: 'replace' } }); }
      else if (k === 'f') { e.preventDefault(); document.querySelector<HTMLInputElement>('.find')?.select(); }
      else if (k === 'o') { e.preventDefault(); actions.open(); }
      else if (k === 'p') { e.preventDefault(); set({ dialog: { type: 'print' } }); }
      else if (inField) return;
      else if (k === 'g') { e.preventDefault(); actions.askGoTo(); }
      else if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (k === 'y') { e.preventDefault(); redo(); }
      else if (e.key === 'F2') { e.preventDefault(); if (e.shiftKey) actions.unlink(); else actions.link(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const leaves = p.tasks.filter((t) => !t.summary);
  return (
    <div className="app">
      <div className="titlebar" data-tauri-drag-region>
        <div className="quick">
          <button title="Speichern (⌘S)" onClick={() => actions.save()}>
            <Icon name="save" size={16} />
          </button>
          <button title="Rückgängig (⌘Z)" disabled={!app.undo.length} onClick={undo}>
            <Icon name="undo" size={16} />
          </button>
          <button title="Wiederholen (⌘⇧Z)" disabled={!app.redo.length} onClick={redo}>
            <Icon name="redo" size={16} />
          </button>
        </div>
        <div className="doc-title" data-tauri-drag-region>
          <b>{p.name}</b>
          <span>
            {app.fileName}
            {app.dirty ? ' · geändert' : ''}
          </span>
        </div>
        <input
          className="find"
          type="search"
          placeholder="Suchen (⌘F)"
          value={find}
          onChange={(e) => setFind(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') findNext(e.shiftKey ? -1 : 1);
            if (e.key === 'Escape') e.currentTarget.blur();
          }}
        />
        <div className="brand">ProjectPlaner</div>
      </div>
      <Ribbon />
      <div className="main">{app.view === 'gantt' ? <GanttView /> : <LaneView />}</div>
      <div className="status">
        <span>{leaves.length} Vorgänge</span>
        {app.filter !== 'all' && <span className="tag">{app.highlight ? 'Hervorgehoben' : 'Filter'}: {FILTERS.find(([k]) => k === app.filter)?.[1] ?? app.filter.replace(/^(gewerk|custom):/, '').replace(/^lph:/, 'LPH ')}</span>}
        {Object.keys(app.colFilters).length > 0 && <span className="tag" title="Rechtsklick auf den Spaltenkopf: Filter dieser Spalte aufheben">Spaltenfilter: {Object.keys(app.colFilters).length}</span>}
        {app.group !== 'none' && <span className="tag">Gruppe: {GROUPS.find(([k]) => k === app.group)?.[1]}</span>}
        {app.sort && <span className="tag">Sortiert</span>}
        <span>
          Projekt: {fmt(p.start)} – {fmt(projectFinish(p))}
        </span>
        <span>Heute: {fmt(today())}</span>
        {app.compareId !== undefined && <span className="tag">Vergleich: {p.terminstaende.find((t) => t.id === app.compareId)?.name}</span>}
        {app.message && (
          <span className="warn" onClick={() => set({ message: undefined })} title="Klicken zum Ausblenden">
            {app.message}
          </span>
        )}
        <span className="spacer" />
        {update && (
          <button className="update" onClick={() => update.install().catch((e) => set({ message: `Update fehlgeschlagen: ${e}` }))}>
            Update {update.version} installieren und neu starten
          </button>
        )}
        <span title="Codename des Releases, siehe Roadmap">
          Version {APP_VERSION}
          {APP_CODENAME ? ` „${APP_CODENAME}“` : ''}
        </span>
      </div>
      {app.dialog?.type === 'task' && <TaskDialog key={app.dialog.id} id={app.dialog.id} />}
      {app.dialog?.type === 'project' && <ProjectDialog />}
      {app.dialog?.type === 'staende' && <StaendeDialog />}
      {app.dialog?.type === 'recurring' && <RecurringDialog />}
      {app.dialog?.type === 'link' && <LinkDialog key={`${app.dialog.pred}-${app.dialog.succ}`} pred={app.dialog.pred} succ={app.dialog.succ} />}
      {app.dialog?.type === 'split' && <SplitDialog key={app.dialog.id} id={app.dialog.id} />}
      {app.dialog?.type === 'replace' && <ReplaceDialog />}
      {app.dialog?.type === 'customFields' && <CustomFieldsDialog />}
      {app.dialog?.type === 'filter' && <FilterDialog />}
      {app.dialog?.type === 'print' && <PrintDialog />}
      {app.dialog?.type === 'prompt' && <PromptDialog key={app.dialog.title} {...app.dialog} />}
      <ContextMenu />
    </div>
  );
}
