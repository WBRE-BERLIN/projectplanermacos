import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { XMLParser } from 'fast-xml-parser';
import { fmtLong, parseDate } from './dates';

/** A cell of a table going to or coming from Excel. A date is a day number wrapped in an object. */
export type Cell = string | number | { day: number } | null;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

function colName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    if (ch < 'A' || ch > 'Z') break;
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n - 1;
}

/** Days between 30.12.1899 (Excel's day 0) and 1.1.1970. */
const EXCEL_EPOCH = 25569;

/** Writes one sheet as an .xlsx file. The first row is formatted as the heading. */
export function writeXlsx(rows: Cell[][], sheetName: string, widths: number[] = []): Uint8Array {
  const sheetRows = rows
    .map((row, r) => {
      const cells = row
        .map((v, c) => {
          const ref = `${colName(c)}${r + 1}`;
          if (v === null || v === '') return '';
          if (typeof v === 'number') return `<c r="${ref}"${r === 0 ? ' s="1"' : ''}><v>${v}</v></c>`;
          if (typeof v === 'object') return `<c r="${ref}" s="2"><v>${v.day + EXCEL_EPOCH}</v></c>`;
          return `<c r="${ref}" t="inlineStr"${r === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join('');
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const files: Record<string, string> = {
    '[Content_Types].xml': `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(sheetName.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Plan')}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${head}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF4"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Standard" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    'xl/worksheets/sheet1.xml': `${head}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${sheetRows}</sheetData></worksheet>`,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}

const asArray = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/** Reads the first sheet of an .xlsx file. Cells formatted as dates come back as `{ day }`. */
export function readXlsx(bytes: Uint8Array): Cell[][] {
  let zip: Record<string, Uint8Array>;
  try {
    zip = unzipSync(bytes);
  } catch {
    throw new Error('Die Datei ist keine Excel-Arbeitsmappe (.xlsx).');
  }
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, parseAttributeValue: false, trimValues: false, htmlEntities: true });
  const xml = (name: string) => (zip[name] ? parser.parse(strFromU8(zip[name])) : undefined);
  const text = (node: unknown): string => {
    if (node === undefined || node === null) return '';
    if (typeof node === 'string') return node;
    const n = node as { t?: unknown; r?: unknown; '#text'?: unknown };
    if (n.r !== undefined) return asArray(n.r as unknown[]).map((r) => text((r as { t?: unknown }).t)).join('');
    if (n.t !== undefined) return text(n.t);
    return n['#text'] === undefined ? '' : String(n['#text']);
  };

  const shared = asArray<unknown>(xml('xl/sharedStrings.xml')?.sst?.si).map(text);
  // which cell styles are dates
  const styles = xml('xl/styles.xml')?.styleSheet;
  const custom = new Map<string, string>(asArray<{ '@numFmtId': string; '@formatCode': string }>(styles?.numFmts?.numFmt).map((f) => [f['@numFmtId'], f['@formatCode']]));
  const isDate = asArray<{ '@numFmtId'?: string }>(styles?.cellXfs?.xf).map((xf) => {
    const id = +(xf['@numFmtId'] ?? 0);
    if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47)) return true;
    const code = custom.get(String(id));
    return !!code && /[dmyDMYT]/.test(code.replace(/\[[^\]]*\]|"[^"]*"/g, '')) && !/^[#0,.%\s]*$/.test(code);
  });

  // the first sheet, wherever the workbook keeps it
  const rels = asArray<{ '@Id': string; '@Target': string }>(xml('xl/_rels/workbook.xml.rels')?.Relationships?.Relationship);
  const firstSheet = asArray<{ '@r:id'?: string }>(xml('xl/workbook.xml')?.workbook?.sheets?.sheet)[0];
  const target = rels.find((r) => r['@Id'] === firstSheet?.['@r:id'])?.['@Target'] ?? 'worksheets/sheet1.xml';
  const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  const sheet = xml(path)?.worksheet;
  if (!sheet) throw new Error('In der Arbeitsmappe wurde kein Tabellenblatt gefunden.');

  const out: Cell[][] = [];
  for (const row of asArray<{ '@r'?: string; c?: unknown }>(sheet.sheetData?.row)) {
    const r = row['@r'] ? +row['@r'] - 1 : out.length;
    const line: Cell[] = (out[r] = out[r] ?? []);
    let next = 0;
    for (const c of asArray<{ '@r'?: string; '@t'?: string; '@s'?: string; v?: unknown; is?: unknown }>(row.c as never)) {
      const ci = c['@r'] ? colIndex(c['@r']) : next;
      next = ci + 1;
      const raw = c.v === undefined ? '' : text(c.v);
      let value: Cell;
      if (c['@t'] === 's') value = shared[+raw] ?? '';
      else if (c['@t'] === 'inlineStr') value = text(c.is);
      else if (c['@t'] === 'str' || c['@t'] === 'e') value = raw;
      else if (c['@t'] === 'b') value = raw === '1' ? 'Ja' : 'Nein';
      else if (raw === '') value = null;
      else if (c['@t'] === 'd') value = dateCell(raw);
      else if (isDate[+(c['@s'] ?? 0)]) value = { day: Math.floor(+raw) - EXCEL_EPOCH };
      else value = Number.isFinite(+raw) ? +raw : raw;
      line[ci] = value;
    }
  }
  for (let r = 0; r < out.length; r++) out[r] = Array.from(out[r] ?? [], (v) => v ?? null);
  return out;
}

function dateCell(iso: string): Cell {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(iso);
  const d = m ? parseDate(`${m[3]}.${m[2]}.${m[1]}`) : undefined;
  return d === undefined ? iso : { day: d };
}

/** German Excel opens this directly: semicolons, quotes where needed, a byte order mark for the umlauts. */
export function writeCsv(rows: Cell[][]): string {
  const cell = (v: Cell) => {
    const s = v === null ? '' : typeof v === 'object' ? fmtLong(v.day) : typeof v === 'number' ? String(v).replace('.', ',') : v;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `﻿${rows.map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`;
}

/** Reads CSV with semicolons, commas or tabs; the separator is taken from the first line. */
export function readCsv(text: string): Cell[][] {
  const src = text.replace(/^﻿/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const count = (ch: string) => first.split(ch).length - 1;
  const sep = count('\t') > count(';') && count('\t') >= count(',') ? '\t' : count(';') >= count(',') ? ';' : ',';
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"' && cur === '') quoted = true;
    else if (ch === sep) {
      row.push(cur);
      cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cur);
      cur = '';
      rows.push(row);
      row = [];
    } else cur += ch;
  }
  if (cur !== '' || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c !== '' && c !== null));
}
