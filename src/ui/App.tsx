import { PlanCheckDialog } from './bau2/Check';
import { EntscheidungenDialog, ZusagenDialog } from './bau2/Lean';
import { HonorarDialog, KostenDialog, WetterDialog } from './bau2/Money';
import { RiskDialog } from './bau2/Risk';
import { AssignDialog } from './ResourceDialogs';
import { EarnedValueDialog } from './views/UsageView';
import { ResourceView } from './views/ResourceView';
import { UsageView } from './views/UsageView';
import { useEffect, useState } from 'react';
import { fmt, today } from '../core/dates';
import { projectFinish } from '../core/scheduler';
import { isTauri } from '../files';
import { useUpdater } from './updater';
import { apply, redo, set, setColumns, setTables, setTheme, undo, useApp, type ColorBy, type LaneGroup, type Theme } from '../store';
import { actions } from './actions';
import { LinkDialog, ProjectDialog, RecurringDialog, StaendeDialog, TaskDialog } from './Dialogs';
import { CalendarView } from './views/CalendarView';
import { MilestoneView } from './views/MilestoneView';
import { NetworkView } from './views/NetworkView';
import { ReportsView } from './views/ReportsView';
import { TimelineView } from './views/TimelineView';
import { TaktoDialog } from './TaktoDialog';
import { TaskForm } from './TaskForm';
import { ZOOM_MAX, ZOOM_MIN, zoomTo } from './chartNav';
import { applyView, BarFormatDialog, FormatDialog, ViewsDialog } from './FormatDialogs';
import { DRAW_COLORS, editDrawingText, removeDrawing, setDrawing } from './Drawings';
import { tidyFormat } from './format';
import type { ChartFormat } from '../core/types';
import { GanttView } from './GanttView';
import { Icon } from './icons';
import { LaneView } from './LaneView';
import { ContextMenu } from './Menu';
import { PrintDialog } from '../print/PrintDialog';
import { CustomFieldsDialog, FilterDialog, PromptDialog, ReplaceDialog, SplitDialog } from './MoreDialogs';
import { CalendarDialog, InspectorDialog, TemplatesDialog } from './PlanDialogs';
import { BausteinDialog, BereicheDialog, FristenDialog, GewaehrleistungDialog, GewerkeDialog, PlanlaufDialog, TaktDialog, VergabeDialog } from './BauDialogs';
import { CashflowDialog, ChangeReportDialog, StoerungenDialog, TrendDialog, UpdateProjectDialog, WegZeitDialog } from './ReportDialogs';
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

function Ribbon({ updater }: { updater: ReturnType<typeof useUpdater> }) {
  const app = useApp();
  const n = app.selection.length;
  const tab = app.ribbonTab;
  const chartFmt = app.project.format ?? {};
  const setFormat = (patch: Partial<ChartFormat>) => apply((q) => ({ ...q, format: tidyFormat({ ...q.format, ...patch }) }));
  const drawing = app.drawingSel === null ? undefined : app.project.drawings?.find((d) => d.id === app.drawingSel);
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
  const fixedTable = (name: string) => {
    const t = TABLES.find(([n]) => n === name);
    if (t) setColumns(t[1]);
    set({ view: 'gantt' });
  };
  const filtering = app.filter !== 'all' || Object.keys(app.colFilters).length > 0;
  return (
    <div className="ribbon">
      <div className="tabs">
        {['Datei', 'Vorgang', 'Ressource', 'Projekt', 'Bau', 'Berichte', 'Ansicht', 'Format'].map((t) => (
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
          <button className={app.view === 'network' ? 'on' : ''} onClick={() => set({ view: 'network' })}>
            <Icon name="network" size={16} /> Netzplan
          </button>
          <button className={app.view === 'calendar' ? 'on' : ''} onClick={() => set({ view: 'calendar' })}>
            <Icon name="today" size={16} /> Kalender
          </button>
          <button className={app.view === 'resources' || app.view === 'usage' ? 'on' : ''} onClick={() => set({ view: app.view === 'resources' ? 'usage' : 'resources' })} title="Ressourcentabelle; noch einmal klicken für den Einsatz">
            <Icon name="views" size={16} /> Ressourcen
          </button>
          <button className={app.view === 'reports' ? 'on' : ''} onClick={() => set({ view: 'reports' })}>
            <Icon name="report" size={16} /> Berichte
          </button>
        </div>
      </div>
      <div className="rbody">
        {tab === 'Datei' && (
          <>
            <Group title="Neu">
              <Btn big icon="new" label="Leeres Projekt" onClick={actions.newBlank} />
              <Btn big icon="template" label="Vorlagen" title="Neuer Plan aus einer Vorlage: Neubau nach HOAI, Sanierung, Mieterausbau, Projektsteuerung nach AHO oder eine eigene; aktuellen Plan als Vorlage speichern" onClick={() => set({ dialog: { type: 'templates' } })} />
            </Group>
            <Group title="Datei">
              <Btn big icon="open" label="Öffnen" title={isTauri ? 'Öffnen (⌘O): ProjectPlaner-Dateien und MS Project (.mpp, .mpt, XML)' : 'Öffnen (⌘O)'} onClick={actions.open} />
              <Btn big icon="save" label="Speichern" title="Speichern (⌘S)" onClick={() => actions.save()} />
              <Btn big icon="save" label="Speichern unter" onClick={() => actions.save(true)} />
            </Group>
            <Group title="Ausgabe">
              <Btn big icon="print" label="Drucken und PDF" title="Seite einrichten, Seitenansicht, PDF (⌘P)" onClick={() => set({ dialog: { type: 'print' } })} />
            </Group>
            <Group title="Updates">
              <Btn big icon="refresh" label={updater.state.step === 'checking' ? 'Suche …' : 'Nach Updates suchen'} title="Fragt den Update-Server nach einer neueren Version. Die App fragt auch von selbst: beim Start und alle vier Stunden." disabled={updater.state.step === 'checking' || updater.state.step === 'loading'} onClick={updater.check} />
              <label className="check small" title="Neue Versionen werden im Hintergrund geladen und installiert; sie laufen ab dem nächsten Start. Ohne Haken erscheint nur ein Hinweis in der Statusleiste.">
                <input type="checkbox" checked={updater.auto} onChange={(e) => updater.setAuto(e.target.checked)} /> Automatisch installieren
              </label>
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
            <Group title="Takto">
              <Btn big icon="export" label="In Takto anlegen" title="Als Projekt in Takto anlegen: Plan und Gewerke so speichern, dass Takto sie ohne Verluste als neues Projekt übernimmt" onClick={() => set({ dialog: { type: 'tool', name: 'takto' } })} />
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
              <Btn big icon="search" label="Inspektor" title="Vorgangsinspektor: Warum liegt dieser Vorgang hier?" disabled={n !== 1} onClick={actions.inspect} />
              <Stack>
                <Btn icon="goto" label="Zum Vorgang" title="Diagramm zum markierten Vorgang scrollen (⌘⇧F5)" disabled={!n} onClick={() => actions.scrollTo()} />
                <Btn icon="split" label="Unterbrechen" title="Vorgang unterbrechen: eine Pause innerhalb des Vorgangs" disabled={n !== 1 || !!sel[0]?.summary || (sel[0]?.duration ?? 0) < 2} onClick={actions.split} />
                <Btn icon="inactive" label={allOff ? 'Aktivieren' : 'Deaktivieren'} title="Inaktive Vorgänge bleiben im Plan, rechnen aber nicht mit" disabled={!n} active={allOff} onClick={() => actions.setInactive(!allOff)} />
              </Stack>
            </Group>
          </>
        )}
        {tab === 'Ressource' && (
          <>
            <Group title="Ansicht">
              <Btn big icon="views" label="Ressource: Tabelle" title="Alle Ressourcen des Plans: Art, Kürzel, Gruppe, Kapazität, Kostensätze" active={app.view === 'resources'} onClick={() => set({ view: 'resources' })} />
              <Btn big icon="report" label="Ressource: Einsatz" title="Wer arbeitet wann wie viel; Überlastung in Rot, darunter die Auslastung als Grafik" active={app.view === 'usage'} onClick={() => set({ view: 'usage' })} />
            </Group>
            <Group title="Zuordnungen">
              <Btn big icon="link" label="Ressourcen zuordnen" title="Den markierten Vorgängen Ressourcen mit Einheiten zuordnen oder wegnehmen" disabled={!app.selection.length} onClick={() => set({ dialog: { type: 'assign' } })} />
            </Group>
            <Group title="Tabellen">
              <Stack>
                <Btn icon="fields" label="Tabelle: Arbeit" title="Vorgangstabelle mit Ressourcen, Arbeit und Ressourcenkosten" onClick={() => fixedTable('Arbeit')} />
                <Btn icon="excel" label="Tabelle: Kosten" title="Vorgangstabelle mit festen Kosten, Ressourcenkosten und Gesamtkosten" onClick={() => fixedTable('Kosten')} />
              </Stack>
            </Group>
            <Group title="Kosten">
              <Btn big icon="excel" label="Mittelabfluss" title="Zahlungsplan aus festen Kosten und Ressourcenkosten" onClick={() => actions.tool('cashflow')} />
              <Btn big icon="critical" label="Ertragswert" title="Ertragswertanalyse: Planwert, Ertragswert, Planabweichung und Budget" onClick={() => set({ dialog: { type: 'earned' } })} />
            </Group>
          </>
        )}
        {tab === 'Projekt' && (
          <>
            <Group title="Eigenschaften">
              <Btn big icon="project" label="Projekt-informationen" title="Projektinformationen: Name, Anfangstermin, Feiertage" onClick={() => set({ dialog: { type: 'project' } })} />
              <Btn big icon="today" label="Arbeitszeit ändern" title="Kalender: Arbeitstage, Feiertage, Ausnahmen, weitere Kalender (z. B. 6-Tage-Woche)" onClick={() => set({ dialog: { type: 'calendar' } })} />
              <Btn big icon="fields" label="Eigene Felder" title="Eigene Spalten für diesen Plan: Text, Zahl, Datum, Kennzeichen, Auswahlliste, Ampel" onClick={() => set({ dialog: { type: 'customFields' } })} />
            </Group>
            <Group title="Berechnung">
              <Btn big icon="auto" label="Jetzt berechnen" title="Plan neu berechnen (F9); nötig, wenn die automatische Berechnung aus ist" disabled={!app.project.calcOff} onClick={actions.calcNow} />
              <Stack>
                <label className="check small" title="Aus: Vorgänge bleiben, wo sie sind, bis „Jetzt berechnen“ gewählt wird">
                  <input type="checkbox" checked={!app.project.calcOff} onChange={actions.toggleCalc} /> Automatisch berechnen
                </label>
                <span className="rnote">{app.project.fromFinish ? 'Rückwärts vom Projektende' : 'Vorwärts vom Projektanfang'}</span>
              </Stack>
            </Group>
            <Group title="Fortschritt">
              <Btn big icon="history" label="Projekt aktualisieren" title="Statusdatum setzen, Fortschritt wie geplant eintragen, nicht erledigte Arbeit hinter das Statusdatum verschieben" onClick={() => actions.tool('update')} />
              <Stack>
                <label className="check small" title="Linie vom Statusdatum zum tatsächlichen Stand jedes Vorgangs">
                  <input type="checkbox" checked={app.progressLine} onChange={(e) => set({ progressLine: e.target.checked, view: 'gantt' })} /> Fortschrittslinie
                </label>
                <span className="rnote">Statusdatum: {app.project.statusDate === undefined ? 'heute' : fmt(app.project.statusDate)}</span>
              </Stack>
            </Group>
            <Group title="Mehrere Projekte">
              <Stack>
                <Btn icon="import" label="Teilprojekt einfügen" title="Eine andere Datei als verknüpftes Teilprojekt einfügen: Der Plan merkt sich die Datei und liest sie mit „Teilprojekte aktualisieren“ neu. Verknüpfungen zwischen den Teilprojekten und dem übrigen Plan bleiben dabei erhalten." onClick={() => actions.insertProject(true)} />
                <Btn icon="refresh" label="Teilprojekte aktualisieren" title="Die Dateien der verknüpften Teilprojekte neu lesen (das markierte oder alle). Änderungen, die hier an deren Vorgängen gemacht wurden, gehen dabei verloren." onClick={actions.refreshSubprojects} />
                <Btn icon="copy" label="Als Kopie einfügen" title="Eine andere Datei als Sammelvorgang mit ihren Vorgängen einfügen, ohne Verbindung zur Datei" onClick={() => actions.insertProject(false)} />
                <Btn icon="unlink" label="Teilprojekt lösen" title="Das markierte Teilprojekt in gewöhnliche Vorgänge umwandeln; die Datei wird nicht mehr gelesen" onClick={actions.detachSubproject} />
                <Btn icon="copy" label="Projekte vergleichen" title="Änderungsbericht zwischen diesem Plan und einer anderen Datei" onClick={actions.compareFile} />
              </Stack>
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
        {tab === 'Bau' && (
          <>
            <Group title="Struktur">
              <Btn big icon="fields" label="Gewerke" title="Gewerke verwalten: Farbe, Reihenfolge, Kostengruppe nach DIN 276, Firma" onClick={() => actions.tool('gewerke')} />
              <Btn big icon="summary" label="Bereiche" title="Bereiche als Baum: Bauteil, Bauabschnitt, Geschoss" onClick={() => actions.tool('bereiche')} />
            </Group>
            <Group title="Einfügen">
              <Btn big icon="template" label="Baustein" title="Fertige Vorgangsfolge einfügen, z. B. Vergabe eines Gewerks, Planlauf, Estrich mit Trocknung" onClick={() => actions.tool('baustein')} />
            </Group>
            <Group title="Vergabe und Planung">
              <Btn big icon="project" label="Vergabe-terminplan" title="Je Gewerk die Vergabe rückwärts vom Baubeginn: LV, Veröffentlichung, Angebotsfrist, Wertung, Zuschlag, Vorlauf" onClick={() => actions.tool('vergabe')} />
              <Btn big icon="goto" label="Planlieferliste" title="Planlauf mit Prüf- und Freigabefristen, rückwärts vom Baubeginn je Gewerk" onClick={() => actions.tool('planlauf')} />
              <Btn big icon="today" label="Fristenrechner" title="Mindestfristen nach VOB/A und VgV berechnen" onClick={() => actions.tool('fristen')} />
            </Group>
            <Group title="Bauablauf">
              <Btn big icon="lanes" label="Taktplanung" title="Gewerkezug durch die Bereiche: Takte mit Verknüpfungen erzeugen" onClick={() => actions.tool('takt')} />
              <Btn big icon="critical" label="Weg-Zeit-Diagramm" title="Gewerke als Linien durch die Bereiche über die Zeit" onClick={() => actions.tool('wegzeit')} />
              <Stack>
                <Btn icon="today" label="Vorschau 3 Wochen" title="Was in den nächsten drei Wochen läuft oder beginnt" onClick={() => actions.lookahead(3)} />
                <Btn icon="today" label="Vorschau 6 Wochen" title="Was in den nächsten sechs Wochen läuft oder beginnt, für die Baubesprechung" onClick={() => actions.lookahead(6)} />
                <button className="rb" disabled={!app.filter.startsWith('weeks:')} onClick={() => set({ filter: 'all' })}>
                  Vorschau beenden
                </button>
              </Stack>
            </Group>
            <Group title="Abnahme">
              <Btn big icon="milestone" label="Abnahme und Gewährleistung" title="Abnahme, Mängelbeseitigung und Ende der Gewährleistung je Gewerk (VOB/B 4 Jahre, BGB 5 Jahre)" onClick={() => actions.tool('gewaehr')} />
            </Group>
            <Group title="Prüfen und Steuern">
              <Stack>
                <Btn icon="critical" label="Plan prüfen" title="Plan-Prüfung: offene Enden, harte Termine, überlange Vorgänge, negative Puffer und mehr" onClick={() => actions.tool('check')} />
                <Btn icon="report" label="Terminrisiko" title="Drei-Punkt-Schätzung und Simulation: mit welcher Sicherheit wird welcher Endtermin gehalten" onClick={() => actions.tool('risk')} />
                <Btn icon="today" label="Schlechtwetter" title="Witterungsabhängige Vorgänge und der Ansatz für Schlechtwettertage" onClick={() => actions.tool('wetter')} />
              </Stack>
              <Stack>
                <Btn icon="goto" label="Entscheidungen" title="Entscheidungen und Bemusterungen des Bauherrn: bis wann, was hängt daran" onClick={() => actions.tool('entscheidungen')} />
                <Btn icon="views" label="Wochenplan" title="Zusagen der Firmen je Woche (Last Planner) und der Anteil eingehaltener Zusagen" onClick={() => actions.tool('zusagen')} />
              </Stack>
            </Group>
            <Group title="Kosten und Honorar">
              <Stack>
                <Btn icon="excel" label="Mittelabfluss" title="Zahlungsplan aus den Kosten der Vorgänge: je Monat und als Summenkurve" onClick={() => actions.tool('cashflow')} />
                <Btn icon="excel" label="Kostenverfolgung" title="Je Gewerk und Kostengruppe nach DIN 276: Budget, Vergabe, Abrechnung, Prognose" onClick={() => actions.tool('kosten276')} />
                <Btn icon="project" label="Honorarplan" title="Honorar nach Leistungsphasen verteilen und als Zahlungsplan sehen" onClick={() => actions.tool('honorar')} />
              </Stack>
            </Group>
          </>
        )}
        {tab === 'Berichte' && (
          <>
            <Group title="Berichte">
              <Btn big icon="report" label="Dashboard" title="Kennzahlen und Diagramme zum Stand des Projekts" active={app.view === 'reports' && app.report === 'dashboard'} onClick={() => set({ view: 'reports', report: 'dashboard' })} />
              <Stack>
                <Btn icon="project" label="Projektübersicht" onClick={() => set({ view: 'reports', report: 'overview' })} />
                <Btn icon="critical" label="Kritische Vorgänge" onClick={() => set({ view: 'reports', report: 'critical' })} />
                <Btn icon="history" label="Verspätete Vorgänge" onClick={() => set({ view: 'reports', report: 'late' })} />
              </Stack>
              <Stack>
                <Btn icon="goto" label="Anstehende Vorgänge" onClick={() => set({ view: 'reports', report: 'upcoming' })} />
                <Btn icon="milestone" label="Meilensteine" onClick={() => set({ view: 'reports', report: 'milestones' })} />
              </Stack>
            </Group>
            <Group title="Soll-Ist">
              <Btn big icon="history" label="Änderungsbericht" title="Was hat sich zwischen zwei Terminständen geändert: neu, entfallen, verschoben, Dauer geändert" onClick={() => actions.tool('changes')} />
              <Btn big icon="critical" label="Meilenstein-Trend" title="Meilenstein-Trendanalyse über alle Terminstände" onClick={() => actions.tool('trend')} />
              <Btn big icon="inactive" label="Störungen" title="Störungen und Behinderungen mit ihrer Auswirkung auf das Projektende" onClick={() => actions.tool('stoerungen')} />
            </Group>
            <Group title="Überwachung">
              <Btn
                big
                icon="gantt"
                label="Gantt Überwachung"
                title="Tabelle „Überwachung“ mit Abweichungen und dem letzten Terminstand als graue Balken"
                disabled={!app.project.terminstaende.length}
                onClick={() => {
                  const t = TABLES.find(([name]) => name === 'Überwachung');
                  if (t) setColumns(t[1]);
                  set({ view: 'gantt', compareId: app.compareId ?? app.project.terminstaende[app.project.terminstaende.length - 1]?.id });
                }}
              />
              <Btn big icon="snapshot" label="Terminstände" title="Stand speichern, freigeben, vergleichen, als Entwurf öffnen" onClick={() => set({ dialog: { type: 'staende' } })} />
            </Group>
            <Group title="Weitere">
              <Btn big icon="excel" label="Mittelabfluss" onClick={() => actions.tool('cashflow')} />
              <Btn big icon="critical" label="Weg-Zeit-Diagramm" onClick={() => actions.tool('wegzeit')} />
              <Btn big icon="copy" label="Projekte vergleichen" title="Änderungsbericht zwischen diesem Plan und einer anderen Datei" onClick={actions.compareFile} />
            </Group>
          </>
        )}
        {tab === 'Ansicht' && (
          <>
            <Group title="Vorgangsansichten">
              <Btn big icon="gantt" label="Gantt-Diagramm" active={app.view === 'gantt'} onClick={() => set({ view: 'gantt' })} />
              <Btn big icon="lanes" label="Bahnenansicht" title="Vorgänge nebeneinander, eine Zeile je Gewerk, Leistungsphase oder Bereich" active={app.view === 'lanes'} onClick={() => set({ view: 'lanes' })} />
              <Stack>
                <Btn icon="network" label="Netzplandiagramm" title="Vorgänge als Kästen, Verknüpfungen als Pfeile" active={app.view === 'network'} onClick={() => set({ view: 'network' })} />
                <Btn icon="today" label="Kalender" title="Vorgänge im Monatskalender" active={app.view === 'calendar'} onClick={() => set({ view: 'calendar' })} />
                <Btn icon="milestone" label="Meilensteinplan" title="Nur die Meilensteine, mit Stand und Abweichung" active={app.view === 'milestones'} onClick={() => set({ view: 'milestones' })} />
              </Stack>
              <Stack>
                <Btn icon="timeline" label="Zeitachse" title="Der Plan auf einem Blick: ein Band mit den Vorgängen, die Sie zur Zeitachse hinzufügen" active={app.view === 'timeline'} onClick={() => set({ view: 'timeline' })} />
                <label className="check small" title="Zeitachse über der Ansicht zeigen">
                  <input type="checkbox" checked={app.paneTimeline} onChange={(e) => set({ paneTimeline: e.target.checked })} /> Zeitachse oben
                </label>
                <label className="check small" title="Geteilte Ansicht: unten die Angaben zum markierten Vorgang">
                  <input type="checkbox" checked={app.paneForm} onChange={(e) => set({ paneForm: e.target.checked })} /> Vorgangsmaske unten
                </label>
              </Stack>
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
            <Group title="Ansichten">
              <label className="rselect">
                <span>Eigene Ansicht</span>
                <select
                  aria-label="Eigene Ansicht"
                  value=""
                  onChange={(e) => {
                    const v = app.views.find((x) => x.name === e.target.value);
                    if (v) applyView(v);
                  }}
                >
                  <option value="">{app.views.length ? 'Anwenden …' : '(noch keine)'}</option>
                  {app.views.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <Btn big icon="views" label="Ansichten verwalten" title="Die aktuelle Ansicht unter einem Namen speichern, wieder anwenden, als Datei weitergeben" onClick={() => set({ dialog: { type: 'views' } })} />
            </Group>
            <Group title="Zoom">
              <Stack>
                <Btn icon="zoomin" label="Vergrößern" disabled={app.zoom >= ZOOM_MAX} onClick={() => actions.zoom(1)} />
                <Btn icon="zoomout" label="Verkleinern" disabled={app.zoom <= ZOOM_MIN} onClick={() => actions.zoom(-1)} />
                <Btn icon="fit" label="Ganzes Projekt" onClick={actions.fit} />
              </Stack>
            </Group>
            <Group title="Darstellung">
              <Btn big icon="critical" label="Kritischer Pfad" active={app.showCritical} onClick={() => set({ showCritical: !app.showCritical })} />
              <Stack>
                <label className="check small" title="Färbt zum markierten Vorgang: Vorgänger (gelb), steuernde Vorgänger (orange), Nachfolger (hellviolett), beeinflusste Nachfolger (violett)">
                  <input type="checkbox" checked={app.path} onChange={(e) => set({ path: e.target.checked, view: 'gantt' })} /> Vorgangspfad
                </label>
                <label className="check small" title="Bahnenansicht: Verknüpfungen als Pfeile zeigen">
                  <input type="checkbox" checked={app.laneLinks} onChange={(e) => set({ laneLinks: e.target.checked })} /> Pfeile in Bahnen
                </label>
              </Stack>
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
        {tab === 'Format' && (
          <>
            <Group title="Diagramm">
              <Btn big icon="format" label="Diagramm formatieren" title="Balkenarten, Balkentexte, Textarten, Zeilenhöhe, Zeitskala, Gitternetz und Verknüpfungslinien" onClick={() => set({ dialog: { type: 'format' }, view: 'gantt' })} />
              <Btn big icon="task" label="Balken formatieren" title="Farbe, Form und Texte nur für die markierten Vorgänge" disabled={!n} onClick={() => set({ dialog: { type: 'barFormat' } })} />
            </Group>
            <Group title="Anzeigen">
              <Stack>
                <label className="check small">
                  <input type="checkbox" checked={app.showCritical} onChange={(e) => set({ showCritical: e.target.checked })} /> Kritische Vorgänge
                </label>
                <label className="check small" title="Gesamtpuffer als Linie hinter dem Balken">
                  <input type="checkbox" checked={!!chartFmt.show?.slack} onChange={(e) => setFormat({ show: { ...chartFmt.show, slack: e.target.checked || undefined } })} /> Puffer
                </label>
                <label className="check small">
                  <input type="checkbox" checked={chartFmt.show?.deadlines !== false} onChange={(e) => setFormat({ show: { ...chartFmt.show, deadlines: e.target.checked ? undefined : false } })} /> Stichtage
                </label>
              </Stack>
              <Stack>
                <label className="check small">
                  <input type="checkbox" checked={chartFmt.show?.progress !== false} onChange={(e) => setFormat({ show: { ...chartFmt.show, progress: e.target.checked ? undefined : false } })} /> Fortschritt
                </label>
                <label className="check small" title="Zickzacklinie durch den Stand aller Vorgänge am Statusdatum">
                  <input type="checkbox" checked={app.progressLine} onChange={(e) => set({ progressLine: e.target.checked })} /> Fortschrittslinie
                </label>
                <label className="check small" title="Wochenenden und Feiertage nehmen im Diagramm keinen Platz ein">
                  <input type="checkbox" checked={!!chartFmt.hideNonWorking} onChange={(e) => setFormat({ hideNonWorking: e.target.checked || undefined })} /> Freie Tage ausblenden
                </label>
              </Stack>
            </Group>
            <Group title="Zeichnen">
              <Stack>
                <Btn icon="text" label="Textfeld" title="Im Diagramm klicken oder aufziehen" active={app.draw === 'text'} onClick={() => set({ draw: app.draw === 'text' ? null : 'text', view: 'gantt' })} />
                <Btn icon="arrow" label="Pfeil" title="Im Diagramm vom Anfang zur Spitze ziehen" active={app.draw === 'arrow'} onClick={() => set({ draw: app.draw === 'arrow' ? null : 'arrow', view: 'gantt' })} />
                <Btn icon="box" label="Markierung" title="Einen Bereich im Diagramm aufziehen, z. B. Winterpause oder Sperrzeit" active={app.draw === 'box'} onClick={() => set({ draw: app.draw === 'box' ? null : 'box', view: 'gantt' })} />
              </Stack>
              <Stack>
                <div className="swatches" title="Farbe der markierten Zeichnung">
                  {DRAW_COLORS.map((c) => (
                    <button key={c} aria-label={`Farbe ${c}`} disabled={!drawing} className={drawing?.color === c ? 'on' : ''} style={{ background: c }} onClick={() => drawing && setDrawing(drawing.id, { color: c })} />
                  ))}
                </div>
                <button className="rb" disabled={!drawing || drawing.kind === 'arrow'} onClick={() => drawing && editDrawingText(drawing.id)}>
                  Text ändern …
                </button>
                <Btn icon="delete" label="Zeichnung löschen" disabled={!drawing} onClick={() => drawing && removeDrawing(drawing.id)} />
              </Stack>
            </Group>
            <Group title="Erscheinungsbild">
              <label className="rselect">
                <span>Oberfläche</span>
                <select aria-label="Erscheinungsbild" value={app.theme} onChange={(e) => setTheme(e.target.value as Theme)}>
                  <option value="light">Hell</option>
                  <option value="dark">Dunkel</option>
                  <option value="auto">Wie das System</option>
                </select>
              </label>
            </Group>
          </>
        )}
      </div>
    </div>
  );
}

/** The dialogs of the "Bau" and "Berichte" tabs. */
function Tool({ name, other }: { name: string; other?: { name: string; tasks: import('../core/types').Task[] } }) {
  const onClose = () => set({ dialog: null });
  switch (name) {
    case 'vergabe': return <VergabeDialog onClose={onClose} />;
    case 'planlauf': return <PlanlaufDialog onClose={onClose} />;
    case 'takt': return <TaktDialog onClose={onClose} />;
    case 'fristen': return <FristenDialog onClose={onClose} />;
    case 'gewaehr': return <GewaehrleistungDialog onClose={onClose} />;
    case 'baustein': return <BausteinDialog onClose={onClose} />;
    case 'gewerke': return <GewerkeDialog onClose={onClose} />;
    case 'bereiche': return <BereicheDialog onClose={onClose} />;
    case 'changes': return <ChangeReportDialog onClose={onClose} other={other} />;
    case 'trend': return <TrendDialog onClose={onClose} />;
    case 'cashflow': return <CashflowDialog onClose={onClose} />;
    case 'wegzeit': return <WegZeitDialog onClose={onClose} />;
    case 'stoerungen': return <StoerungenDialog onClose={onClose} />;
    case 'update': return <UpdateProjectDialog onClose={onClose} />;
    case 'check': return <PlanCheckDialog onClose={onClose} />;
    case 'risk': return <RiskDialog onClose={onClose} />;
    case 'zusagen': return <ZusagenDialog onClose={onClose} />;
    case 'entscheidungen': return <EntscheidungenDialog onClose={onClose} />;
    case 'honorar': return <HonorarDialog onClose={onClose} />;
    case 'kosten276': return <KostenDialog onClose={onClose} />;
    case 'wetter': return <WetterDialog onClose={onClose} />;
    case 'takto': return <TaktoDialog onClose={onClose} />;
    default: return null;
  }
}

export function App() {
  const app = useApp();
  const p = app.project;
  const updater = useUpdater();
  const [find, setFind] = useState('');

  const findNext = (dir: 1 | -1) => actions.find(find, dir);

  // light or dark, or whatever the system says
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const use = () => {
      document.documentElement.dataset.theme = app.theme === 'dark' || (app.theme === 'auto' && mq?.matches) ? 'dark' : 'light';
    };
    use();
    mq?.addEventListener?.('change', use);
    return () => mq?.removeEventListener?.('change', use);
  }, [app.theme]);

  useEffect(() => {
    document.title = `${app.dirty ? '• ' : ''}${app.fileName} – ProjectPlaner`;
  }, [app.fileName, app.dirty]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const inField = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
      const k = e.key.toLowerCase();
      if (e.key === 'F9') {
        e.preventDefault();
        actions.calcNow();
        return;
      }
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
      else if (k === '+' || k === '=') { e.preventDefault(); actions.zoom(1); }
      else if (k === '-') { e.preventDefault(); actions.zoom(-1); }
      else if (k === '0') { e.preventDefault(); actions.fit(); }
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
      <Ribbon updater={updater} />
      <div className="main-col">
        {app.paneTimeline && app.view !== 'timeline' && app.view !== 'reports' && app.view !== 'resources' && app.view !== 'usage' && (
          <div className="pane-top">
            <TimelineView pane />
          </div>
        )}
        <div className="main">
          {app.view === 'gantt' && <GanttView />}
          {app.view === 'lanes' && <LaneView />}
          {app.view === 'timeline' && <TimelineView />}
          {app.view === 'network' && <NetworkView />}
          {app.view === 'calendar' && <CalendarView />}
          {app.view === 'milestones' && <MilestoneView />}
          {app.view === 'reports' && <ReportsView />}
          {app.view === 'resources' && <ResourceView />}
          {app.view === 'usage' && <UsageView />}
        </div>
        {app.paneForm && app.view !== 'reports' && app.view !== 'resources' && app.view !== 'usage' && <TaskForm />}
      </div>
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
        {p.calcOff && <span className="tag" title="F9 berechnet den Plan einmal">Berechnung aus</span>}
        {app.compareId !== undefined && <span className="tag">Vergleich: {p.terminstaende.find((t) => t.id === app.compareId)?.name}</span>}
        {app.message && (
          <span className="warn" onClick={() => set({ message: undefined })} title="Klicken zum Ausblenden">
            {app.message}
          </span>
        )}
        <span className="spacer" />
        {(app.view === 'gantt' || app.view === 'lanes') && (
          <span className="zoom-box">
            <button title="Zum heutigen Tag" onClick={() => set({ scrollDate: { day: today(), n: (app.scrollDate?.n ?? 0) + 1 } })}>
              Heute
            </button>
            <button title="Ganzes Projekt zeigen (⌘0)" onClick={actions.fit}>
              Ganzes Projekt
            </button>
            <button aria-label="Verkleinern" title="Verkleinern (⌘−)" disabled={app.zoom <= ZOOM_MIN} onClick={() => actions.zoom(-1)}>
              −
            </button>
            <input
              type="range"
              aria-label="Zoom"
              title="Zoom: Breite eines Tages. Auch mit ⌘ + Mausrad oder zwei Fingern auf dem Trackpad, um den Mauszeiger herum."
              min={Math.log(ZOOM_MIN)}
              max={Math.log(ZOOM_MAX)}
              step={0.01}
              value={Math.log(app.zoom)}
              onChange={(e) => zoomTo(Math.exp(Number(e.target.value)))}
            />
            <button aria-label="Vergrößern" title="Vergrößern (⌘+)" disabled={app.zoom >= ZOOM_MAX} onClick={() => actions.zoom(1)}>
              +
            </button>
          </span>
        )}
        {updater.state.step === 'loading' && (
          <span className="update-note">
            Update {updater.state.version} wird geladen{updater.state.share !== undefined ? ` … ${Math.round(updater.state.share * 100)} %` : ' …'}
          </span>
        )}
        {updater.state.step === 'found' && (
          <button className="update" onClick={() => void updater.install()}>
            Update {updater.state.version} installieren
          </button>
        )}
        {updater.state.step === 'ready' && (
          <button className="update" title="Die neue Version ist installiert und läuft ab dem nächsten Start" onClick={updater.restart}>
            Version {updater.state.version} ist installiert – jetzt neu starten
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
      {app.dialog?.type === 'calendar' && <CalendarDialog />}
      {app.dialog?.type === 'inspector' && <InspectorDialog key={app.dialog.id} id={app.dialog.id} />}
      {app.dialog?.type === 'templates' && <TemplatesDialog />}
      {app.dialog?.type === 'format' && <FormatDialog />}
      {app.dialog?.type === 'barFormat' && <BarFormatDialog />}
      {app.dialog?.type === 'views' && <ViewsDialog />}
      {app.dialog?.type === 'assign' && <AssignDialog />}
      {app.dialog?.type === 'earned' && <EarnedValueDialog />}
      {app.dialog?.type === 'tool' && <Tool name={app.dialog.name} other={app.dialog.other} />}
      {app.dialog?.type === 'prompt' && <PromptDialog key={app.dialog.title} {...app.dialog} />}
      <ContextMenu />
    </div>
  );
}
