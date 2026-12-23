import { useCallback, useEffect, useRef, useState } from 'react';
import { ask, findUpdate, isTauri, restartApp } from '../files';
import { getState, set } from '../store';

const AUTO_KEY = 'projectplaner.autoUpdate';
/** How often a running app asks again. */
const EVERY_MS = 4 * 60 * 60 * 1000;

export type UpdateState =
  | { step: 'idle' }
  | { step: 'checking' }
  /** A newer version is there and waits for a click (automatic installation is switched off). */
  | { step: 'found'; version: string }
  | { step: 'loading'; version: string; share?: number }
  /** Installed; it runs from the next start. */
  | { step: 'ready'; version: string };

const autoOn = () => {
  try {
    return localStorage.getItem(AUTO_KEY) !== 'off';
  } catch {
    return true;
  }
};

/**
 * Keeps the app up to date: asks the update server at the start and every few hours, and
 * installs a new version in the background. Nothing restarts by itself; the new version
 * runs from the next start, or at once with "Jetzt neu starten".
 */
export function useUpdater() {
  const [state, setState] = useState<UpdateState>({ step: 'idle' });
  const [auto, setAutoState] = useState(autoOn);
  const busy = useRef(false);
  const pending = useRef<{ version: string; install: (p?: (share: number | undefined) => void) => Promise<void> } | undefined>(undefined);
  const done = useRef<string | undefined>(undefined);

  const install = useCallback(async () => {
    const u = pending.current;
    if (!u || busy.current) return;
    busy.current = true;
    setState({ step: 'loading', version: u.version });
    try {
      await u.install((share) => setState({ step: 'loading', version: u.version, share }));
      done.current = u.version;
      pending.current = undefined;
      setState({ step: 'ready', version: u.version });
    } catch (e) {
      setState({ step: 'found', version: u.version });
      set({ message: `Update ${u.version} konnte nicht installiert werden: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      busy.current = false;
    }
  }, []);

  /** `loud` = the user asked, so every outcome is reported. */
  const check = useCallback(
    async (loud: boolean) => {
      if (busy.current) return;
      if (done.current) {
        if (loud) set({ message: `Version ${done.current} ist installiert und läuft ab dem nächsten Start.` });
        return;
      }
      if (loud) setState({ step: 'checking' });
      const r = await findUpdate();
      if (r.state === 'found') {
        pending.current = r;
        if (autoOn()) await install();
        else setState({ step: 'found', version: r.version });
        return;
      }
      setState({ step: 'idle' });
      if (!loud) return;
      if (r.state === 'off') {
        set({ message: isTauri ? 'Diese Version sucht nicht nach Updates: Sie ist ein Testbuild ohne Update-Adresse.' : 'Updates gibt es nur in der Mac-App, nicht im Browser.' });
      } else if (r.state === 'current') set({ message: 'ProjectPlaner ist auf dem neuesten Stand.' });
      else set({ message: `Der Update-Server ist nicht erreichbar: ${r.message}` });
    },
    [install],
  );

  useEffect(() => {
    void check(false);
    const timer = window.setInterval(() => void check(false), EVERY_MS);
    return () => window.clearInterval(timer);
  }, [check]);

  const setAuto = (on: boolean) => {
    try {
      localStorage.setItem(AUTO_KEY, on ? 'on' : 'off');
    } catch {
      // the setting then holds for this session only
    }
    setAutoState(on);
    if (on && pending.current) void install();
  };

  const restart = async () => {
    if (getState().dirty && !(await ask('Der Plan hat ungespeicherte Änderungen. Trotzdem neu starten?'))) return;
    restartApp().catch((e) => set({ message: `Neustart fehlgeschlagen: ${e}` }));
  };

  return { state, auto, setAuto, check: () => check(true), install, restart };
}
