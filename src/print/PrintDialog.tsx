import { useEffect, useMemo, useRef, useState } from 'react';
import { getCal } from '../core/calendar';
import { customField } from '../core/custom';
import { fmt } from '../core/dates';
import { LPH_COLORS, LPH_NAMES, type Task } from '../core/types';
import { isTauri, saveBytes } from '../files';
import { apply, set, useApp } from '../store';
import { DateInput, Field } from '../ui/Dialogs';
import { display, fieldDef, FIELDS } from '../ui/fields';
import { buildGroups } from '../ui/LaneView';
import { buildRows } from '../ui/rows';
import { taskColor } from '../ui/timescale';
import { FONT_FAMILY, loadBrand, LOOK_DE, measureFor, NEUTRAL, type Brand, type Look } from './brand';
import { layoutPrint, type PrintColumn } from './layout';
import { defaultSettings, PAPERS, ROLLS, type Paper, type PrintSettings } from './model';
import { PageSvg, svgToPng } from './PageSvg';
import { toPdf } from './pdf';
import { layoutReport, readReport, type ReportSettings } from './report';
import { ReportOptions } from './ReportOptions';
import { layoutSheet, readSheet, type SheetSettings } from './sheet';
import { SheetOptions } from './SheetOptions';

const NOT_PRINTED = ['info', 'mode'];

/** "Drucken": page setup on the left, the pages as they will be on the right. */
export function PrintDialog() {
  const app = useApp();
  const p = app.project;
  const cal = useMemo(() => getCal(p.calendar), [p.calendar]);
  const allKeys = useMemo(() => [...Object.keys(FIELDS), ...(p.customFields ?? []).map((f) => `cf:${f.id}`)].filter((k) => !NOT_PRINTED.includes(k)), [p.customFields]);
  const [s, setS] = useState<PrintSettings>(() => {
    const visible = app.columns.map((c) => c.key).filter((k) => !NOT_PRINTED.includes(k) && fieldDef(k, p));
    const base = defaultSettings(p, app.view === 'lanes' ? 'lanes' : 'gantt', visible);
    if (!p.print) return base;
    const columns = p.print.columns.filter((k) => fieldDef(k, p) && !NOT_PRINTED.includes(k));
    return { ...base, ...p.print, plankopf: { ...base.plankopf, ...p.print.plankopf }, view: base.view, columns: columns.length ? columns : visible };
  });
  const sheetMode = s.mode === 'sheet';
  const reportMode = s.mode === 'report';
  const look: Look = s.look ?? 'wbre';
  // font and logo of the house style load once; until then the pages are plain
  const [brand, setBrand] = useState<Brand>(NEUTRAL);
  useEffect(() => {
    let live = true;
    loadBrand(look).then(
      (b) => live && setBrand(b),
      () => live && setBrand(NEUTRAL),
    );
    return () => void (live = false);
  }, [look]);
  const measureText = useMemo(() => measureFor(brand.look), [brand]);
  const report = useMemo(() => readReport(s.report), [s.report]);
  const upReport = (patch: Partial<ReportSettings>) => setS((old) => ({ ...old, report: { ...readReport(old.report), ...patch } }));
  const sheet = useMemo(() => readSheet(s.sheet), [s.sheet]);
  const upSheet = (patch: Partial<SheetSettings>) => setS((old) => ({ ...old, sheet: { ...readSheet(old.sheet), ...patch } }));
  const [pageNo, setPageNo] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const paneRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [pane, setPane] = useState({ w: 800, h: 600 });
  const up = (patch: Partial<PrintSettings>) => setS((old) => ({ ...old, ...patch }));
  const kopf = (patch: Partial<PrintSettings['plankopf']>) => setS((old) => ({ ...old, plankopf: { ...old.plankopf, ...patch } }));

  useEffect(() => {
    const measure = () => paneRef.current && setPane({ w: paneRef.current.clientWidth - 32, h: paneRef.current.clientHeight - 32 });
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const compare = app.compareId === undefined ? undefined : p.terminstaende.find((t) => t.id === app.compareId);
  // the Planblatt compares with the Terminstand of the view, else with the latest one
  const sheetBase = compare ?? p.terminstaende[p.terminstaende.length - 1];
  const result = useMemo(() => {
    if (reportMode) return layoutReport({ project: p, cal, report, measure: measureText, brand, baseline: sheetBase ? { name: sheetBase.name, tasks: sheetBase.tasks } : undefined, fileName: app.fileName });
    if (sheetMode) return layoutSheet({ brand, project: p, cal, sheet: sheet.color === 'variance' && !sheetBase ? { ...sheet, color: 'trade' } : sheet, measure: measureText, baseline: sheetBase ? { name: sheetBase.name, tasks: sheetBase.tasks } : undefined, showCritical: app.showCritical });
    const compareMap = new Map((compare?.tasks ?? []).map((t) => [t.id, t]));
    const variance = (t: Task) => {
      const b = compareMap.get(t.id);
      if (!b) return '';
      const v = t.finish >= b.finish ? cal.workdaysBetween(b.finish + 1, t.finish) : -cal.workdaysBetween(t.finish + 1, b.finish);
      return v > 0 ? `+${v} t` : `${v} t`;
    };
    const rows = buildRows(p, { filter: app.filter, group: app.group, sort: app.sort, projectSummary: app.projectSummary, colFilters: app.colFilters, customFilters: app.customFilters });
    const columns: PrintColumn[] = s.columns.flatMap((key) => {
      const f = fieldDef(key, p);
      if (!f) return [];
      const shown = app.columns.find((c) => c.key === key);
      return [{ key, title: shown?.title ?? f.title, width: shown?.width ?? f.width, align: f.align }];
    });
    const custom = app.filter.startsWith('custom:') ? app.customFilters.find((f) => f.name === app.filter.slice(7)) : undefined;
    const used = new Set<string>();
    const tasks = s.view === 'lanes' ? p.tasks.filter((t) => !t.summary) : rows.flatMap((r) => (r.kind === 'task' && !r.task.summary ? [r.task] : []));
    for (const t of tasks) used.add(app.colorBy === 'gewerk' ? (t.gewerk ?? '') : app.colorBy === 'lph' ? String(t.lph ?? '') : '');
    const legend =
      app.colorBy === 'gewerk'
        ? p.gewerke.filter((g) => used.has(g.name)).map((g) => ({ label: g.name, color: g.color }))
        : app.colorBy === 'lph'
          ? LPH_NAMES.flatMap((name, i) => (used.has(String(i)) ? [{ label: name.split(' – ')[0], color: LPH_COLORS[i] }] : []))
          : [];
    const input = (px: number) => ({
      project: p,
      cal,
      settings: s,
      measure: measureText,
      brand,
      fileName: app.fileName,
      color: (t: Task) => taskColor(t, p, app.colorBy),
      showCritical: app.showCritical,
      rows,
      columns,
      cellText: (t: Task, key: string) => {
        if (key === 'baseStart') return fmt(compareMap.get(t.id)?.start);
        if (key === 'baseFinish') return fmt(compareMap.get(t.id)?.finish);
        if (key === 'variance') return variance(t);
        const cf = customField(p, key);
        if (cf?.type === 'flag') return t.custom?.[cf.id] ? 'Ja' : '';
        return display(t, key, p);
      },
      base: compare ? (t: Task) => compareMap.get(t.id) : undefined,
      groups: s.view === 'lanes' ? buildGroups(p, app.laneGroup, px, app.filter, custom, new Set(app.hiddenLanes)) : [],
      progressLine: s.view !== 'lanes' && app.progressLine,
      legend,
    });
    const first = layoutPrint(input(app.zoom));
    if (s.view !== 'lanes' || first.error) return first;
    // lanes are packed for the scale of the paper, which is only known after a first pass
    return layoutPrint(input(Math.max(0.3, first.dayMm / (0.2646 * (s.fontPt / 9.75)))));
  }, [brand, measureText, report, reportMode, p, s, cal, compare, app.filter, app.group, app.sort, app.projectSummary, app.colFilters, app.customFilters, app.columns, app.colorBy, app.showCritical, app.laneGroup, app.zoom, app.fileName, app.progressLine, app.hiddenLanes, sheetMode, sheet, sheetBase]);

  const pages = result.pages;
  const current = pages[Math.min(pageNo, pages.length - 1)];
  const fitW = current ? Math.min(pane.w, (pane.h * current.w) / current.h) : pane.w;

  const close = () => {
    // the page setup stays with the plan
    const { view: _v, ...keep } = s;
    const { view: _o, ...old } = p.print ?? ({} as PrintSettings);
    if (JSON.stringify(keep) !== JSON.stringify(old)) apply((proj) => ({ ...proj, print: s }));
    set({ dialog: null });
  };

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label);
    setNote('');
    try {
      setNote((await fn()) ?? '');
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    }
    setBusy('');
  };

  const savePdf = (open: boolean) =>
    run('PDF wird erzeugt …', async () => {
      const title = reportMode ? `Bauherrenbericht ${p.name}` : (sheetMode ? sheet.title.trim() : s.title) || p.name;
      const bytes = await toPdf(pages, title, brand.look);
      const r = await saveBytes(bytes, `${title.replace(/[\\/:*?"<>|]/g, '-')}${!sheetMode && !reportMode && s.plankopf.index ? `_${s.plankopf.index}` : ''}`, 'PDF', 'pdf');
      if (!r) return;
      if (open && r.path) {
        const opener = await import('@tauri-apps/plugin-opener');
        await opener.openPath(r.path);
      }
      return `Gespeichert: ${r.name} (${pages.length} ${pages.length === 1 ? 'Seite' : 'Seiten'})`;
    });

  const copyImage = () =>
    run('Bild wird erzeugt …', async () => {
      if (!svgRef.current || !current) return;
      const blob = svgToPng(svgRef.current, current, 5000, brand.look);
      try {
        // handing over the promise keeps the click as the reason for the clipboard access (required by Safari)
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        return `Seite ${current.no} liegt als Bild in der Zwischenablage.`;
      } catch {
        const r = await saveBytes(new Uint8Array(await (await blob).arrayBuffer()), `${s.title || p.name}_Seite${current.no}`, 'Bild', 'png');
        return r ? `Die Zwischenablage nahm das Bild nicht an; gespeichert als ${r.name}.` : '';
      }
    });

  const roll = s.paper === 'roll';
  const scaleText = result.dayMm ? (result.dayMm >= 1 ? `1 Tag = ${result.dayMm.toFixed(1).replace('.', ',')} mm` : `1 Woche = ${(result.dayMm * 7).toFixed(1).replace('.', ',')} mm`) : '';
  return (
    <div className="backdrop">
      <div className="print-dialog" role="dialog" aria-label="Drucken" onKeyDown={(e) => e.key === 'Escape' && close()}>
        <div className="modal-title">
          Drucken und PDF
          <button className="x" onClick={close} aria-label="Schließen">
            ×
          </button>
        </div>
        <div className="print-main">
          <div className="print-setup">
            <b className="print-h">Druckart</b>
            <div className="seg print-mode" role="group" aria-label="Druckart">
              <button className={!sheetMode && !reportMode ? 'on' : ''} onClick={() => (up({ mode: 'classic' }), setPageNo(0))} title="Die Ansicht, wie sie auf dem Bildschirm steht, mit Tabelle und Plankopf">
                Klassisch
              </button>
              <button className={sheetMode ? 'on' : ''} onClick={() => (up({ mode: 'sheet' }), setPageNo(0))} title="Der Plan als ein Blatt: Bereiche oder Gantt, mit eigenem Filter, eigener Farbgebung und Legende">
                Planblatt
              </button>
              <button className={reportMode ? 'on' : ''} onClick={() => (up({ mode: 'report' }), setPageNo(0))} title="Bauherrenbericht: Ampeln, Meilensteine und Abweichungen zum Terminstand auf A4">
                Bericht
              </button>
            </div>
            <Field label="Gestaltung">
              <select value={look} onChange={(e) => up({ look: e.target.value as Look })} aria-label="Gestaltung" title="WBRE: Logo, Farben und Schrift des Hauses. Neutral: ohne Logo, in Grau und Helvetica.">
                {(Object.keys(LOOK_DE) as Look[]).map((l) => (
                  <option key={l} value={l}>
                    {LOOK_DE[l]}
                  </option>
                ))}
              </select>
            </Field>
            {reportMode ? (
              <ReportOptions report={report} up={upReport} hasBaseline={!!sheetBase} />
            ) : sheetMode ? (
              <SheetOptions s={sheet} up={upSheet} project={p} hasBaseline={!!sheetBase} note={setNote} />
            ) : (
              <>
            <b className="print-h">Ansicht</b>
            <div className="seg">
              <button className={s.view === 'gantt' ? 'on' : ''} onClick={() => (set({ view: 'gantt' }), up({ view: 'gantt' }))}>
                Gantt-Diagramm
              </button>
              <button className={s.view === 'lanes' ? 'on' : ''} onClick={() => (set({ view: 'lanes' }), up({ view: 'lanes' }))}>
                Bahnenansicht
              </button>
            </div>
            <p className="hint small">Gedruckt wird, was die Ansicht zeigt: Filter, Gruppe, Sortierung, eingeklappte Sammelvorgänge und Balkenfarben.</p>

            <b className="print-h">Seite</b>
            <div className="form two">
              <Field label="Format">
                <select aria-label="Format" value={s.paper} onChange={(e) => up({ paper: e.target.value as Paper, ...(e.target.value === 'roll' ? { fit: 'scale' as const } : {}) })}>
                  {Object.entries(PAPERS).map(([k, [a, b]]) => (
                    <option key={k} value={k}>
                      {k} ({a} × {b} mm)
                    </option>
                  ))}
                  <option value="roll">Rolle (Plotter)</option>
                </select>
              </Field>
              {roll ? (
                <Field label="Rollenbreite">
                  <select value={s.roll} onChange={(e) => up({ roll: +e.target.value })}>
                    {ROLLS.map((r) => (
                      <option key={r} value={r}>
                        {r} mm
                      </option>
                    ))}
                  </select>
                </Field>
              ) : (
                <Field label="Ausrichtung">
                  <select aria-label="Ausrichtung" value={s.landscape ? 'l' : 'p'} onChange={(e) => up({ landscape: e.target.value === 'l' })}>
                    <option value="l">Querformat</option>
                    <option value="p">Hochformat</option>
                  </select>
                </Field>
              )}
              <Field label="Ränder (mm)">
                <input type="number" min={0} max={50} value={s.margin} onChange={(e) => up({ margin: Math.min(50, Math.max(0, +e.target.value || 0)) })} />
              </Field>
              <Field label="Schriftgröße (pt)">
                <input aria-label="Schriftgröße" type="number" min={4} max={16} step={0.5} value={s.fontPt} onChange={(e) => up({ fontPt: Math.min(16, Math.max(4, +e.target.value || 7)) })} />
              </Field>
            </div>

            <b className="print-h">Zeitachse</b>
            <div className="form two">
              {!roll && (
                <Field label="Skalierung" span={2}>
                  <select aria-label="Skalierung" value={s.fit} onChange={(e) => up({ fit: e.target.value as 'pages' | 'scale', ...(e.target.value === 'scale' && result.dayMm ? { dayMm: +result.dayMm.toFixed(2) } : {}) })}>
                    <option value="pages">Auf Seitenzahl anpassen</option>
                    <option value="scale">Fester Maßstab</option>
                  </select>
                </Field>
              )}
              {s.fit === 'pages' && !roll ? (
                <Field label="Seiten nebeneinander">
                  <input aria-label="Seiten nebeneinander" type="number" min={1} max={50} value={s.pagesWide} onChange={(e) => up({ pagesWide: Math.min(50, Math.max(1, Math.round(+e.target.value) || 1)) })} />
                </Field>
              ) : (
                <Field label="Millimeter je Tag">
                  <input aria-label="Millimeter je Tag" type="number" min={0.05} max={20} step={0.05} value={s.dayMm} onChange={(e) => up({ dayMm: Math.min(20, Math.max(0.05, +e.target.value || 1)) })} />
                </Field>
              )}
              <Field label="Maßstab">
                <input readOnly value={scaleText} />
              </Field>
              <Field label="Von (leer = Plananfang)">
                <DateInput value={s.from} onChange={(v) => up({ from: v })} />
              </Field>
              <Field label="Bis (leer = Planende)">
                <DateInput value={s.to} onChange={(v) => up({ to: v })} />
              </Field>
            </div>

            {s.view === 'gantt' && (
              <>
                <b className="print-h">Spalten</b>
                <div className="print-cols">
                  {allKeys.map((k) => (
                    <label className="check small" key={k}>
                      <input
                        type="checkbox"
                        checked={s.columns.includes(k)}
                        onChange={(e) => {
                          // keep the order of the screen, then the rest
                          const order = [...app.columns.map((c) => c.key), ...allKeys];
                          const next = e.target.checked ? [...s.columns, k] : s.columns.filter((x) => x !== k);
                          up({ columns: [...new Set(order)].filter((x) => next.includes(x)) });
                        }}
                      />{' '}
                      {app.columns.find((c) => c.key === k)?.title ?? fieldDef(k, p)?.title}
                    </label>
                  ))}
                </div>
                <label className="check small">
                  <input type="checkbox" checked={s.repeatTable} onChange={(e) => up({ repeatTable: e.target.checked })} /> Tabelle auf jeder Seite wiederholen
                </label>
              </>
            )}

            <b className="print-h">Kopf, Fuß und Inhalt</b>
            <div className="form two">
              <Field label="Titel in der Kopfzeile (leer = keine Kopfzeile)" span={2}>
                <input value={s.title} onChange={(e) => up({ title: e.target.value })} />
              </Field>
            </div>
            <div className="print-checks">
              {(
                [
                  ['showLegend', 'Legende'],
                  ['showPlankopf', 'Plankopf'],
                  ['showPageNo', 'Seitenzahlen'],
                  ['showDate', 'Druckdatum und Dateiname'],
                  ['showLinks', 'Verknüpfungspfeile'],
                  ['showToday', 'Heute-Linie'],
                ] as const
              ).map(([k, name]) => (
                <label className="check small" key={k}>
                  <input type="checkbox" checked={s[k]} onChange={(e) => up({ [k]: e.target.checked })} /> {name}
                </label>
              ))}
            </div>

            {s.showPlankopf && (
              <>
                <b className="print-h">Plankopf</b>
                <div className="form two">
                  <Field label="Bauherr">
                    <input value={s.plankopf.bauherr} onChange={(e) => kopf({ bauherr: e.target.value })} />
                  </Field>
                  <Field label="Planinhalt">
                    <input value={s.plankopf.planinhalt} onChange={(e) => kopf({ planinhalt: e.target.value })} />
                  </Field>
                  <Field label="Stand">
                    <input value={s.plankopf.stand} onChange={(e) => kopf({ stand: e.target.value })} />
                  </Field>
                  <Field label="Index">
                    <input value={s.plankopf.index} onChange={(e) => kopf({ index: e.target.value })} />
                  </Field>
                  <Field label="Plan-Nr.">
                    <input value={s.plankopf.planNr} onChange={(e) => kopf({ planNr: e.target.value })} />
                  </Field>
                  <Field label="Verfasser">
                    <input value={s.plankopf.verfasser} onChange={(e) => kopf({ verfasser: e.target.value })} />
                  </Field>
                </div>
              </>
            )}
              </>
            )}
          </div>

          <div className="print-preview">
            <div className="print-bar">
              <button disabled={pageNo <= 0} onClick={() => setPageNo(Math.max(0, pageNo - 1))} title="Vorherige Seite">
                ‹
              </button>
              <span className="print-count">{pages.length ? `Seite ${Math.min(pageNo, pages.length - 1) + 1} von ${pages.length}` : 'Keine Seite'}</span>
              <button disabled={pageNo >= pages.length - 1} onClick={() => setPageNo(Math.min(pages.length - 1, pageNo + 1))} title="Nächste Seite">
                ›
              </button>
              {current && (
                <span className="print-size">
                  {Math.round(current.w)} × {Math.round(current.h)} mm
                </span>
              )}
              <span className="spacer" />
              <button onClick={() => setZoom(Math.max(1, zoom / 1.5))} disabled={zoom <= 1} title="Verkleinern">
                −
              </button>
              <span className="print-count">{zoom === 1 ? 'Ganze Seite' : `${Math.round(zoom * 100)} %`}</span>
              <button onClick={() => setZoom(Math.min(12, zoom * 1.5))} title="Vergrößern">
                +
              </button>
            </div>
            <div className="print-pane" ref={paneRef}>
              {result.error ? <p className="print-error">{result.error}</p> : current ? <PageSvg ref={svgRef} page={current} width={Math.max(100, fitW * zoom)} font={FONT_FAMILY[brand.look]} /> : null}
            </div>
          </div>
        </div>
        <div className="modal-foot">
          <span className="error" style={{ color: 'var(--muted)' }}>
            {busy || note}
          </span>
          <button disabled={!current || !!busy} onClick={copyImage} title="Die angezeigte Seite als Bild in die Zwischenablage, für E-Mail und PowerPoint">
            Seite als Bild kopieren
          </button>
          <button onClick={close}>Schließen</button>
          {isTauri && (
            <button disabled={!pages.length || !!busy} onClick={() => savePdf(true)} title="Speichert das PDF und öffnet es in der Vorschau; von dort lässt es sich drucken oder plotten">
              PDF speichern und zum Drucken öffnen
            </button>
          )}
          <button className="primary" disabled={!pages.length || !!busy} onClick={() => savePdf(false)}>
            PDF speichern
          </button>
        </div>
      </div>
    </div>
  );
}
