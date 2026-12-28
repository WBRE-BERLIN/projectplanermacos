import { isTauri } from './files';

/**
 * The connection to Takto. The native part of the app makes the requests and keeps the key in the
 * keychain (src-tauri/src/takto.rs); here are only the address and whose key it is.
 */
export interface Connection {
  address: string;
  user: string;
  organization: string;
}

export interface Handover {
  /** The new project's page. */
  url: string;
  /** What Takto did differently, one sentence each. */
  notes: string[];
}

/** The office's address stays on this computer and is never part of a plan. */
const ADDRESS_KEY = 'projectplaner.takto';
const CONNECTION_KEY = 'projectplaner.takto.verbindung';

const read = (key: string) => {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
};
const write = (key: string, value: string) => {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* asked for again next time */
  }
};

export const readAddress = () => read(ADDRESS_KEY);
export const keepAddress = (address: string) => write(ADDRESS_KEY, address);
export function readConnection(): Connection | undefined {
  if (!isTauri) return undefined;
  try {
    const c = JSON.parse(read(CONNECTION_KEY)) as Connection;
    return typeof c.address === 'string' ? c : undefined;
  } catch {
    return undefined;
  }
}

/** A failure with words for the user. */
export class TaktoError extends Error {
  constructor(
    message: string,
    /** The key is of no use any more: a new one is needed. */
    readonly keyGone = false,
  ) {
    super(message);
  }
}

/** The words for a code of the native part, or of Takto behind an HTTP status. */
export function explain(raw: string): TaktoError {
  const at = raw.indexOf(':');
  const code = at < 0 ? raw : raw.slice(0, at);
  const detail = at < 0 ? '' : raw.slice(at + 1);
  const error = (message: string, keyGone = false) => new TaktoError(message, keyGone);
  switch (code) {
    case 'address': return error('Das ist keine gültige Adresse. Kopieren Sie sie aus der Adresszeile des Browsers, in dem Takto offen ist.');
    case 'insecure': return error('Die Adresse muss mit https:// beginnen, sonst wäre der Schlüssel unterwegs lesbar.');
    case 'offline': return error('Takto ist nicht erreichbar. Bitte Adresse und Internetverbindung prüfen.');
    case 'lost': return error('Die Verbindung ist abgebrochen. Sehen Sie erst in Takto nach, ob das Projekt schon da ist, bevor Sie es noch einmal versuchen.');
    case 'no_takto': return error('Unter dieser Adresse antwortet kein Takto, das Verbindungen mit Programmen kennt.');
    case 'redirect': return error(`Diese Adresse leitet weiter${detail ? ` nach ${detail}` : ''}. Bitte die endgültige Adresse eintragen.`);
    case 'no_key': return error('Auf diesem Rechner liegt kein Schlüssel für Takto mehr. Bitte neu verbinden.', true);
    case 'keychain': return error(`Der Schlüsselbund hat den Schlüssel nicht angenommen (${detail}).`);
    case '401': return error('Takto kennt diesen Schlüssel nicht. Er ist abgelaufen, widerrufen oder unvollständig kopiert. Bitte in Takto unter „Konto“ einen neuen erstellen.', true);
    case '403': return error(detail === 'planner_required' ? 'In diesem Standort dürfen nur Admins und Planer Projekte anlegen.' : 'Dieser Schlüssel hat keinen Zugang mehr zu seinem Standort. Bitte in Takto unter „Konto“ einen neuen erstellen.', detail !== 'planner_required');
    case '404': return error('Unter dieser Adresse antwortet kein Takto, das Verbindungen mit Programmen kennt.');
    case '413': return error('Der Plan ist zu groß für Takto.');
    case '422': return error(detail === 'import_too_large' || /failed to upload/i.test(detail) ? 'Der Plan ist zu groß für Takto.' : `Takto konnte den Plan nicht lesen (${detail || 'ohne Angabe'}).`);
    case '429': return error('Zu viele Versuche. Bitte eine Minute warten.');
  }
  if (/^5\d\d$/.test(code)) return error(`Takto meldet einen Fehler (${code}). Sehen Sie erst in Takto nach, ob das Projekt schon da ist, bevor Sie es noch einmal versuchen.`);
  return error(`Takto hat abgelehnt (${raw}).`);
}

const NOTES: Record<string, (n: number) => string> = {
  trades_created: (n) => (n === 1 ? 'Ein Gewerk gab es im Standort nicht; es ist für dieses Projekt angelegt.' : `${n} Gewerke gab es im Standort nicht; sie sind für dieses Projekt angelegt.`),
  deadlines_missed: (n) => (n === 1 ? 'Ein Meilenstein liegt hinter seinem Stichtag; der Stichtag fehlt in Takto.' : `${n} Meilensteine liegen hinter ihrem Stichtag; die Stichtage fehlen in Takto.`),
  deadlines_later: (n) => (n === 1 ? 'Ein Stichtag liegt nach seinem Meilenstein und fehlt in Takto.' : `${n} Stichtage liegen nach ihren Meilensteinen und fehlen in Takto.`),
  finishes_differ: (n) => (n === 1 ? 'Ein Vorgang endet in Takto an einem anderen Tag.' : `${n} Vorgänge enden in Takto an einem anderen Tag.`),
  dates_later: (n) => (n === 1 ? 'Ein Vorgang liegt in Takto später.' : `${n} Vorgänge liegen in Takto später.`),
  dates_kept: (n) => (n === 1 ? 'Ein Vorgang steht in Takto mit „frühestens am“ auf seinem Termin.' : `${n} Vorgänge stehen in Takto mit „frühestens am“ auf ihren Terminen.`),
  split_tasks_stretched: (n) => (n === 1 ? 'Ein Vorgang hat in Takto eine längere Dauer, damit sein Ende passt.' : `${n} Vorgänge haben in Takto eine längere Dauer, damit ihr Ende passt.`),
  names_shortened: (n) => (n === 1 ? 'Ein Name ist gekürzt.' : `${n} Namen sind gekürzt.`),
  calendar_left_out: (n) => (n === 1 ? 'Ein arbeitsfreier Zeitraum fehlt in Takto.' : `${n} arbeitsfreie Zeiträume fehlen in Takto.`),
};
/** Holidays and days off arrive with every plan: nothing to report. */
const SILENT = new Set(['calendar_free', 'calendar_work']);

/** Takto's answer to a new project, in our words. */
export function readHandover(address: string, answer: unknown): Handover {
  const a = answer as { project?: { id?: unknown }; warnings?: { code?: unknown; detail?: unknown }[] } | null;
  if (typeof a?.project?.id !== 'string') throw explain('no_takto');
  const notes = (Array.isArray(a.warnings) ? a.warnings : []).flatMap((w) => {
    const code = String(w.code);
    if (SILENT.has(code)) return [];
    const n = Number(w.detail) || 1;
    return [Object.hasOwn(NOTES, code) ? NOTES[code](n) : `Weiterer Hinweis von Takto: ${code} (${n}).`];
  });
  return { url: `${address}/projekte/${encodeURIComponent(a.project.id)}`, notes };
}

async function call<T>(command: string, args: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  try {
    return await invoke<T>(command, args);
  } catch (e) {
    throw explain(String(e));
  }
}

/** Checks the key and keeps it on this computer. */
export async function connect(address: string, key: string): Promise<Connection> {
  const before = readConnection();
  const c = await call<Connection>('takto_connect', { address, key });
  if (before && before.address !== c.address) await call('takto_forget', { address: before.address });
  keepAddress(c.address);
  write(CONNECTION_KEY, JSON.stringify(c));
  return c;
}

export async function disconnect(c: Connection): Promise<void> {
  write(CONNECTION_KEY, '');
  await call('takto_forget', { address: c.address });
}

export async function handOver(c: Connection, name: string, xml: string, trades: Record<string, string>): Promise<Handover> {
  return readHandover(c.address, await call('takto_send', { address: c.address, name, xml, trades: JSON.stringify(trades) }));
}
