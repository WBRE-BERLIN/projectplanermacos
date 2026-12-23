/** File access that works in the desktop app (Tauri) and, for development, in a plain browser. */

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/**
 * Asks yes or no. In the desktop app `window.confirm` is replaced by one that answers later,
 * with a promise: never use it without waiting, or every answer counts as yes.
 */
export async function ask(question: string): Promise<boolean> {
  return !!(await (window.confirm(question) as boolean | Promise<boolean>));
}

export interface OpenedFile {
  name: string;
  path?: string;
  text: string;
}

const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;

export async function openText(label: string, extensions: string[]): Promise<OpenedFile | undefined> {
  if (isTauri) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const { readTextFile } = await import('@tauri-apps/plugin-fs');
    const path = await open({ multiple: false, filters: [{ name: label, extensions }] });
    if (typeof path !== 'string') return undefined;
    return { name: baseName(path), path, text: await readTextFile(path) };
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = extensions.map((e) => `.${e}`).join(',');
    input.onchange = async () => {
      const file = input.files?.[0];
      resolve(file ? { name: file.name, text: await file.text() } : undefined);
    };
    input.oncancel = () => resolve(undefined);
    input.click();
  });
}

/**
 * Saves text. With `path` the file is overwritten without asking (desktop app only).
 * Returns the path or name written, or undefined when the user cancelled.
 */
export async function saveText(
  text: string,
  suggestedName: string,
  label: string,
  extension: string,
  path?: string,
): Promise<{ name: string; path?: string } | undefined> {
  const name = suggestedName.toLowerCase().endsWith(`.${extension}`) ? suggestedName : `${suggestedName}.${extension}`;
  if (isTauri) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeTextFile } = await import('@tauri-apps/plugin-fs');
    const target = path ?? (await save({ defaultPath: name, filters: [{ name: label, extensions: [extension] }] }));
    if (!target) return undefined;
    await writeTextFile(target, text);
    return { name: baseName(target), path: target };
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { name };
}

/**
 * Lets the user pick a Microsoft Project file and returns it as MS Project XML.
 * .mpp and .mpt are converted by the desktop app; a plain browser can only take XML.
 */
export async function openMsProject(): Promise<{ name: string; xml: string } | undefined> {
  if (!isTauri) {
    const f = await openText('MS Project XML', ['xml']);
    return f && { name: f.name, xml: f.text };
  }
  const { open } = await import('@tauri-apps/plugin-dialog');
  const path = await open({ multiple: false, filters: [{ name: 'Microsoft Project', extensions: ['mpp', 'mpt', 'xml'] }] });
  if (typeof path !== 'string') return undefined;
  if (/\.xml$/i.test(path)) {
    const { readTextFile } = await import('@tauri-apps/plugin-fs');
    return { name: baseName(path), xml: await readTextFile(path) };
  }
  const { invoke } = await import('@tauri-apps/api/core');
  try {
    return { name: baseName(path), xml: await invoke<string>('convert_mpp', { path }) };
  } catch (e) {
    throw new Error(typeof e === 'string' ? e : String(e));
  }
}

/**
 * "Öffnen": takes the app's own files and Microsoft Project files alike.
 * `kind` says how to read the text: as a .wbplan file or as MS Project XML.
 */
/** Reads a project file of any kind from a known place (desktop app only). */
export async function readProjectAt(path: string): Promise<{ name: string; kind: 'wbplan' | 'mspdi'; text: string }> {
  const name = baseName(path);
  if (/\.(mpp|mpt)$/i.test(path)) {
    const { invoke } = await import('@tauri-apps/api/core');
    try {
      return { name, kind: 'mspdi', text: await invoke<string>('convert_mpp', { path }) };
    } catch (e) {
      throw new Error(typeof e === 'string' ? e : String(e));
    }
  }
  const { readTextFile } = await import('@tauri-apps/plugin-fs');
  return { name, kind: /\.xml$/i.test(path) ? 'mspdi' : 'wbplan', text: await readTextFile(path) };
}

export async function openAnyProject(): Promise<(OpenedFile & { kind: 'wbplan' | 'mspdi'; source?: string }) | undefined> {
  if (!isTauri) {
    const f = await openText('Projektdateien', ['wbplan', 'xml']);
    return f && { ...f, kind: /\.xml$/i.test(f.name) ? 'mspdi' : 'wbplan' };
  }
  const { open } = await import('@tauri-apps/plugin-dialog');
  const path = await open({
    multiple: false,
    filters: [
      { name: 'Alle Projektdateien', extensions: ['wbplan', 'mpp', 'mpt', 'xml'] },
      { name: 'ProjectPlaner', extensions: ['wbplan'] },
      { name: 'Microsoft Project', extensions: ['mpp', 'mpt', 'xml'] },
    ],
  });
  if (typeof path !== 'string') return undefined;
  const name = baseName(path);
  if (/\.(mpp|mpt)$/i.test(path)) {
    const { invoke } = await import('@tauri-apps/api/core');
    try {
      return { name, kind: 'mspdi', source: path, text: await invoke<string>('convert_mpp', { path }) };
    } catch (e) {
      throw new Error(typeof e === 'string' ? e : String(e));
    }
  }
  const { readTextFile } = await import('@tauri-apps/plugin-fs');
  const text = await readTextFile(path);
  // only the app's own file keeps its path, so that "Speichern" never overwrites a Project file
  return /\.xml$/i.test(path) ? { name, kind: 'mspdi', source: path, text } : { name, path, source: path, kind: 'wbplan', text };
}

/** What asking the update server came to. `off` = this build has no update address (test build, browser). */
export type UpdateCheck =
  | { state: 'off' }
  | { state: 'current' }
  | { state: 'error'; message: string }
  | {
      state: 'found';
      version: string;
      /** Downloads the new version and puts it in place of this one; it runs from the next start. `share` is 0..1. */
      install: (onProgress?: (share: number | undefined) => void) => Promise<void>;
    };

/** Asks the update server for a newer version. Never throws. */
export async function findUpdate(): Promise<UpdateCheck> {
  if (!isTauri) return { state: 'off' };
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    if (!(await invoke<boolean>('has_updater'))) return { state: 'off' };
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update) return { state: 'current' };
    return {
      state: 'found',
      version: update.version,
      install: async (onProgress) => {
        let total: number | undefined;
        let done = 0;
        await update.downloadAndInstall((e) => {
          if (e.event === 'Started') total = e.data.contentLength || undefined;
          else if (e.event === 'Progress') {
            done += e.data.chunkLength;
            onProgress?.(total ? Math.min(1, done / total) : undefined);
          } else onProgress?.(1);
        });
      },
    };
  } catch (e) {
    return { state: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}

/** Starts the app again, e.g. into a version that was just installed. */
export async function restartApp(): Promise<void> {
  const { relaunch } = await import('@tauri-apps/plugin-process');
  await relaunch();
}

/** Saves binary data such as a PDF or an Excel file. Returns what was written, or undefined when cancelled. */
export async function saveBytes(bytes: Uint8Array, suggestedName: string, label: string, extension: string): Promise<{ name: string; path?: string } | undefined> {
  const name = suggestedName.toLowerCase().endsWith(`.${extension}`) ? suggestedName : `${suggestedName}.${extension}`;
  if (isTauri) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeFile } = await import('@tauri-apps/plugin-fs');
    const target = await save({ defaultPath: name, filters: [{ name: label, extensions: [extension] }] });
    if (!target) return undefined;
    await writeFile(target, bytes);
    return { name: baseName(target), path: target };
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { name };
}

/** Lets the user pick a file and returns its bytes. */
export async function openBytes(label: string, extensions: string[]): Promise<{ name: string; bytes: Uint8Array } | undefined> {
  if (isTauri) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const { readFile } = await import('@tauri-apps/plugin-fs');
    const path = await open({ multiple: false, filters: [{ name: label, extensions }] });
    if (typeof path !== 'string') return undefined;
    return { name: baseName(path), bytes: await readFile(path) };
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = extensions.map((e) => `.${e}`).join(',');
    input.onchange = async () => {
      const file = input.files?.[0];
      resolve(file ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } : undefined);
    };
    input.oncancel = () => resolve(undefined);
    input.click();
  });
}
