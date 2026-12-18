import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { trimTrailingSlash } from '../utils/common';
import {
  CHECK_INTERVAL_MS,
  DISMISS_KEY,
  Dismissal,
  VERSION_FILE,
  checkDue,
  fetchServedCommit,
  parseDismissal,
  shouldCheck,
  shouldOffer,
} from './updateCheck';

/** The commit this build was made from (vite.config.js), or undefined when it is not known. */
const OWN_COMMIT = (import.meta.env.VITE_IRIS_COMMIT as string | undefined) || undefined;

const readDismissal = (): Dismissal | undefined => {
  try {
    return parseDismissal(localStorage.getItem(DISMISS_KEY));
  } catch {
    return undefined;
  }
};

export type UpdateCheck = {
  /** A newer commit is on the server, and "Not now" does not hide it. */
  available: boolean;
  /** Reloads the page, which loads the newer build. */
  reload: () => void;
  /** Hides the card until another commit turns up or DISMISS_MS pass (updateCheck.ts). */
  dismiss: () => void;
};

/**
 * Checks the server's version.json when the page becomes visible or the window gains focus (at
 * most once a minute), on mount, and every 30 minutes while the page is visible. A check that
 * fails leaves what the last good one found. Nothing is checked in the dev server, without the
 * build's own commit, or in the Android app (shouldCheck).
 */
export const useUpdateCheck = (): UpdateCheck => {
  const enabled = shouldCheck({
    ownCommit: OWN_COMMIT,
    dev: import.meta.env.DEV,
    native: Capacitor.isNativePlatform(),
  });

  const [served, setServed] = useState<string | undefined>(undefined);
  // When the decision was last made: the end of a check, or the press of "Not now".
  const [decidedAt, setDecidedAt] = useState(0);
  const [dismissal, setDismissal] = useState<Dismissal | undefined>(readDismissal);
  const lastCheck = useRef<number | undefined>(undefined);

  const check = useCallback(async () => {
    lastCheck.current = Date.now();
    const url = `${trimTrailingSlash(import.meta.env.BASE_URL)}/${VERSION_FILE}`;
    const commit = await fetchServedCommit((u, init) => fetch(u, init), url);
    // Another tab may have pressed "Not now" since.
    setDismissal(readDismissal());
    if (commit) setServed(commit);
    setDecidedAt(Date.now());
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;

    const onShown = () => {
      if (document.visibilityState !== 'visible') return;
      if (checkDue(lastCheck.current, Date.now())) check();
    };
    const onTick = () => {
      if (document.visibilityState === 'visible') check();
    };
    const onStorage = (evt: StorageEvent) => {
      if (evt.key !== DISMISS_KEY) return;
      setDismissal(readDismissal());
      setDecidedAt(Date.now());
    };

    onShown();
    document.addEventListener('visibilitychange', onShown);
    window.addEventListener('focus', onShown);
    window.addEventListener('storage', onStorage);
    const interval = window.setInterval(onTick, CHECK_INTERVAL_MS);
    return () => {
      document.removeEventListener('visibilitychange', onShown);
      window.removeEventListener('focus', onShown);
      window.removeEventListener('storage', onStorage);
      window.clearInterval(interval);
    };
  }, [enabled, check]);

  const dismiss = useCallback(() => {
    if (!served) return;
    const next: Dismissal = { commit: served, at: Date.now() };
    try {
      localStorage.setItem(DISMISS_KEY, JSON.stringify(next));
    } catch {
      // Storage refused (private mode, full): the card still hides for this page.
    }
    setDismissal(next);
    setDecidedAt(next.at);
  }, [served]);

  const reload = useCallback(() => window.location.reload(), []);

  const available =
    enabled &&
    shouldOffer({
      ownCommit: OWN_COMMIT ?? '',
      servedCommit: served,
      dismissal,
      now: decidedAt,
    });

  return { available, reload, dismiss };
};
