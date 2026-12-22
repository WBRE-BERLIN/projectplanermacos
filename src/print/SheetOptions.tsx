import './sheet.css';
import type { Project } from '../core/types';
import { DateInput, Field } from '../ui/Dialogs';
import { PAPERS } from './model';
import { AREAS_DE, NO_GEWERK, STAND_DE, STANDS, type AreasBy, type SheetSettings } from './sheet';

const MAX_LOGO = 600_000;

function Chips<T extends string | number>({ all, chosen, onChange, label }: { all: { id: T; name: string; color?: string }[]; chosen: T[]; onChange: (next: T[]) => void; label: string }) {
  return (
    <div className="sheet-chips" role="group" aria-label={label}>
      {all.map((x) => {
        const on = chosen.includes(x.id);
        return (
          <button key={String(x.id)} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => onChange(on ? chosen.filter((c) => c !== x.id) : [...chosen, x.id])}>
            {x.color && <i style={{ background: x.color }} />}
            {x.name}
          </button>
        );
      })}
    </div>
  );
}

/** The left side of the print window for the "Planblatt". */
export function SheetOptions({ s, up, project, hasBaseline, note }: { s: SheetSettings; up: (patch: Partial<SheetSettings>) => void; project: Project; hasBaseline: boolean; note: (text: string) => void }) {
  const tops = project.tasks.filter((t) => t.summary && t.level === 1 && !t.inactive);
  const used = new Set(project.tasks.filter((t) => !t.summary && !t.inactive).map((t) => t.gewerk ?? NO_GEWERK));
  const gewerke = [...project.gewerke.filter((g) => used.has(g.name)).map((g) => ({ id: g.name, name: g.name, color: g.color })), ...(used.has(NO_GEWERK) ? [{ id: NO_GEWERK, name: 'Ohne Gewerk' }] : [])];
  const depth = project.tasks.reduce((m, t) => (t.summary ? Math.max(m, t.level) : m), 0);
  const filters = [s.filter.gewerke, s.filter.groups, s.filter.stands].filter((l) => l.length).length;
  const seg = <T extends string>(value: T, options: [T, string][], set: (v: T) => void, label: string) => (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([k, name]) => (
        <button key={k} type="button" className={value === k ? 'on' : ''} onClick={() => set(k)}>
          {name}
        </button>
      ))}
    </div>
  );
  const pickLogo = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type)) return note('Als Logo gehen PNG und JPEG.');
    if (file.size > MAX_LOGO) return note('Das Logo ist zu groß (höchstens 600 KB), weil es mit dem Plan gespeichert wird.');
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result);
      const img = new Image();
      img.onload = () => up({ logo: src, logoRatio: img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1 });
      img.onerror = () => note('Das Bild ließ sich nicht lesen.');
      img.src = src;
    };
    reader.readAsDataURL(file);
  };
  return (
    <>
      <b className="print-h">Darstellung</b>
      {seg(s.layout, [['areas', 'Bereiche'], ['gantt', 'Gantt']], (layout) => up({ layout }), 'Darstellung')}
      {s.layout === 'areas' && (
        <div className="form two" style={{ marginTop: 8 }}>
          <Field label="Eine Zeile je" span={2}>
            <select aria-label="Eine Zeile je" value={s.areasBy} onChange={(e) => up({ areasBy: e.target.value as AreasBy })}>
              {(Object.keys(AREAS_DE) as AreasBy[]).map((k) => (
                <option key={k} value={k}>
                  {AREAS_DE[k]}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
      <p className="hint small">{s.layout === 'areas' ? 'Je Bereich eine Zeile, die Vorgänge darin als Karten nebeneinander; Meilensteine stehen in der Kopfzeile des Bereichs.' : 'Je Vorgang eine Zeile mit Nummer, Name, Anfang und Ende.'}</p>

      <b className="print-h">Zeitraum</b>
      <div className="form two">
        <Field label="Von (leer = Plananfang)">
          <DateInput value={s.from} onChange={(v) => up({ from: v })} />
        </Field>
        <Field label="Bis (leer = Planende)">
          <DateInput value={s.to} onChange={(v) => up({ to: v })} />
        </Field>
      </div>

      <b className="print-h">Farbe</b>
      <div className="form two">
        <Field label="Einfärben nach" span={2}>
          <select aria-label="Einfärben nach" value={s.color === 'variance' && !hasBaseline ? 'trade' : s.color} onChange={(e) => up({ color: e.target.value as SheetSettings['color'] })}>
            <option value="trade">Gewerk</option>
            <option value="status">Stand (offen, läuft, verspätet, erledigt)</option>
            <option value="variance" disabled={!hasBaseline}>
              Abweichung zum Terminstand{hasBaseline ? '' : ' (kein Terminstand)'}
            </option>
          </select>
        </Field>
      </div>

      <b className="print-h">Format</b>
      {seg(s.format, [['din', 'DIN'], ['plotter', 'Plotter'], ['digital', 'Digital']], (format) => up({ format }), 'Format')}
      <div className="form two" style={{ marginTop: 8 }}>
        {s.format === 'din' && (
          <>
            <Field label="Größe">
              <select aria-label="Größe" value={s.size} onChange={(e) => up({ size: e.target.value as SheetSettings['size'] })}>
                {Object.entries(PAPERS).map(([k, [a, b]]) => (
                  <option key={k} value={k}>
                    {k} ({a} × {b} mm)
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Ausrichtung">
              <select aria-label="Ausrichtung" value={s.landscape ? 'l' : 'p'} onChange={(e) => up({ landscape: e.target.value === 'l' })}>
                <option value="l">Querformat</option>
                <option value="p">Hochformat</option>
              </select>
            </Field>
            <Field label="Seiten" span={2}>
              <select aria-label="Seiten" value={s.pages} onChange={(e) => up({ pages: e.target.value as 'one' | 'many' })}>
                <option value="one">Alles auf eine Seite</option>
                <option value="many">Auf mehrere Seiten verteilen</option>
              </select>
            </Field>
          </>
        )}
        {s.format === 'plotter' && (
          <>
            <Field label="Breite (cm)">
              <input aria-label="Breite" type="number" min={20} max={500} step={0.1} value={s.widthCm} onChange={(e) => up({ widthCm: Math.min(500, Math.max(20, +e.target.value || 20)) })} />
            </Field>
            <Field label="Höhe (cm)">
              <input aria-label="Höhe" type="number" min={20} max={500} step={0.1} value={s.heightCm} onChange={(e) => up({ heightCm: Math.min(500, Math.max(20, +e.target.value || 20)) })} />
            </Field>
          </>
        )}
      </div>
      {s.format === 'digital' && <p className="hint small">Eine Seite, so lang und breit wie der Plan – zum Ansehen am Bildschirm und zum Weitergeben.</p>}

      <b className="print-h">Filter{filters ? ` (${filters})` : ''}</b>
      {gewerke.length > 1 && (
        <>
          <span className="sheet-label">Gewerke</span>
          <Chips label="Gewerke" all={gewerke} chosen={s.filter.gewerke} onChange={(g) => up({ filter: { ...s.filter, gewerke: g } })} />
        </>
      )}
      {tops.length > 1 && (
        <>
          <span className="sheet-label">Abschnitte</span>
          <Chips label="Abschnitte" all={tops.map((t) => ({ id: t.id, name: t.name }))} chosen={s.filter.groups} onChange={(g) => up({ filter: { ...s.filter, groups: g } })} />
        </>
      )}
      <span className="sheet-label">Stand</span>
      <Chips label="Stand" all={STANDS.map((st) => ({ id: st, name: STAND_DE[st] }))} chosen={s.filter.stands} onChange={(st) => up({ filter: { ...s.filter, stands: st } })} />
      {filters > 0 && (
        <button type="button" className="sheet-link" onClick={() => up({ filter: { gewerke: [], groups: [], stands: [] } })}>
          Filter aufheben
        </button>
      )}
      {depth > 0 && (
        <div className="form two" style={{ marginTop: 8 }}>
          <Field label="Ebenen" span={2}>
            <select aria-label="Ebenen" value={s.levels === null ? '' : String(Math.min(s.levels, depth))} onChange={(e) => up({ levels: e.target.value === '' ? null : +e.target.value })}>
              <option value="">Wie im Plan auf- und zugeklappt</option>
              <option value="0">Alles zugeklappt</option>
              {Array.from({ length: depth }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  Offen bis Ebene {i + 1}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}

      <b className="print-h">Anzeigen</b>
      <div className="print-checks">
        {(
          [
            ['weekends', 'Arbeitsfreie Tage'],
            ['today', 'Heute'],
            ['milestones', 'Meilensteine'],
            ['links', 'Verknüpfungen'],
          ] as const
        ).map(([k, name]) => (
          <label className="check small" key={k}>
            <input type="checkbox" checked={s.show[k]} onChange={(e) => up({ show: { ...s.show, [k]: e.target.checked } })} /> {name}
          </label>
        ))}
      </div>

      <b className="print-h">Kopf</b>
      <div className="form two">
        <Field label="Titel (leer = Name des Plans)" span={2}>
          <input aria-label="Titel" maxLength={120} placeholder={project.name} value={s.title} onChange={(e) => up({ title: e.target.value })} />
        </Field>
        <Field label="Untertitel" span={2}>
          <input aria-label="Untertitel" maxLength={160} value={s.subtitle} onChange={(e) => up({ subtitle: e.target.value })} />
        </Field>
      </div>
      <div className="sheet-logo">
        {s.logo ? <img src={s.logo} alt="Logo" /> : <span className="sheet-label">Kein Logo</span>}
        <label className="sheet-file">
          {s.logo ? 'Anderes Logo …' : 'Logo wählen …'}
          <input type="file" accept="image/png,image/jpeg" aria-label="Logo wählen" onChange={(e) => (pickLogo(e.target.files?.[0]), (e.target.value = ''))} />
        </label>
        {s.logo && (
          <button type="button" className="sheet-link" onClick={() => up({ logo: undefined, logoRatio: undefined })}>
            Entfernen
          </button>
        )}
      </div>

      <b className="print-h">Fuß</b>
      <div className="form two">
        <Field label="Legende" span={2}>
          <select aria-label="Legende" value={s.legend} onChange={(e) => up({ legend: e.target.value as SheetSettings['legend'] })}>
            <option value="page">Unter dem Plan</option>
            <option value="separate">Auf einer eigenen Seite</option>
            <option value="none">Keine</option>
          </select>
        </Field>
        <Field label="Kommentar unter dem Plan" span={2}>
          <textarea aria-label="Kommentar" rows={3} maxLength={1000} value={s.comment} onChange={(e) => up({ comment: e.target.value })} />
        </Field>
      </div>
    </>
  );
}
