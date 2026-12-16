import { useEffect, useState } from 'react';
import { fmt, today } from '../core/dates';
import { exportMspdi, importMspdi } from '../core/mspdi';
import { deleteTasks, deserialize, indent, insertTask, linkTasks, moveTask, serialize, setPercent, unlinkTasks, updateTasks } from '../core/ops';
import { projectFinish } from '../core/scheduler';
import { hoaiTemplate } from '../core/templates';
import { checkForUpdate, isTauri, openAnyProject, openMsProject, saveText, type UpdateInfo } from '../files';
import { apply, getState, load, newBlank, redo, set, undo, useApp, ZOOMS, type ColorBy, type LaneGroup } from '../store';
import { ProjectDialog, StaendeDialog, TaskDialog } from './Dialogs';
import { GanttView } from './GanttView';
import { Icon } from './icons';
import { LaneView } from './LaneView';

const APP_VERSION = __APP_VERSION__;
const APP_CODENAME = __APP_CODENAME__;

function confirmDiscard(): boolean {
  return !getState().dirty || window.confirm('Ungespeicherte Änderungen verwerfen?');
}

async function guard(fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    set({ message: e instanceof Error ? e.message : String(e) });
  }
}

const actions = {
  newBlank: () => confirmDiscard() && newBlank(),
  newTemplate: () => confirmDiscard() && load(hoaiTemplate(), 'Unbenannt'),
  open: () =>
    guard(async () => {
      if (!confirmDiscard()) return;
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
      if (!confirmDiscard()) return;
      set({ message: undefined });
      const f = await openMsProject();
      if (f) load(importMspdi(f.xml), f.name.replace(/\.(xml|mpp|mpt)$/i, ''));
    }),
  exportXml: () =>
    guard(async () => {
      const s = getState();
      await saveText(exportMspdi(s.project), s.project.name, 'MS Project XML', 'xml');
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
  manual: (manual: boolean) => apply((p) => updateTasks(p, getState().selection.filter((id) => !p.tasks.find((t) => t.id === id)?.summary), { manual })),
  percent: (percent: number) => apply((p) => setPercent(p, getState().selection, percent)),
  info: () => {
    const sel = getState().selection;
    if (sel.length) set({ dialog: { type: 'task', id: sel[0] } });
  },
  zoom: (d: 1 | -1) => {
    const z = getState().zoom;
    const i = ZOOMS.indexOf(z);
    set({ zoom: ZOOMS[Math.min(Math.max(i + d, 0), ZOOMS.length - 1)] });
  },
  fit: () => {
    const p = getState().project;
    const days = projectFinish(p) - p.start + 30;
    const want = (window.innerWidth - (getState().view === 'gantt' ? 780 : 230)) / days;
    set({ zoom: [...ZOOMS].reverse().find((z) => z <= want) ?? ZOOMS[0] });
  },
};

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
            <Group title="Einfügen">
              <Btn big icon="task" label="Vorgang" title="Vorgang einfügen (Einfg)" onClick={() => actions.insert('task')} />
              <Stack>
                <Btn icon="milestone" label="Meilenstein" onClick={() => actions.insert('milestone')} />
                <Btn icon="summary" label="Sammelvorgang" onClick={() => actions.insert('summary')} />
                <Btn icon="delete" label="Löschen" title="Vorgang löschen (Entf)" disabled={!n} onClick={actions.remove} />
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
            </Group>
          </>
        )}
        {tab === 'Projekt' && (
          <>
            <Group title="Eigenschaften">
              <Btn big icon="project" label="Projektinformationen" title="Name, Anfangstermin, Feiertage" onClick={() => set({ dialog: { type: 'project' } })} />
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
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 's') { e.preventDefault(); actions.save(e.shiftKey); }
      else if (k === 'o') { e.preventDefault(); actions.open(); }
      else if (inField) return;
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
        <div className="brand">ProjectPlaner</div>
      </div>
      <Ribbon />
      <div className="main">{app.view === 'gantt' ? <GanttView /> : <LaneView />}</div>
      <div className="status">
        <span>{leaves.length} Vorgänge</span>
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
    </div>
  );
}
