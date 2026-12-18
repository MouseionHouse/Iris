// Whether a newer Iris is deployed than the one running, decided from the commit the build was
// made from and the commit the server's version.json names (#137). Nothing here reads the DOM,
// the network or the clock: the hook in useUpdateCheck.ts brings those in, and the tests in
// test/updateCheck.test.ts drive these functions directly. It imports nothing, so Node's test
// runner can load it as it is.

/** The file the web build writes beside index.html: `{"commit": "<full sha>"}`. */
export const VERSION_FILE = 'version.json';

/** "Not now" hides the card for this long, unless another commit turns up first. */
export const DISMISS_MS = 24 * 60 * 60 * 1000;
/** The page becoming visible or focused checks at most this often. */
export const MIN_CHECK_GAP_MS = 60 * 1000;
/** While the page is visible, it checks this often as well. */
export const CHECK_INTERVAL_MS = 30 * 60 * 1000;

/** The localStorage key that holds what "Not now" was pressed on. */
export const DISMISS_KEY = 'iris_update_dismissed';

/** What "Not now" was pressed on: the served commit then, and when (ms since the epoch). */
export type Dismissal = { commit: string; at: number };

const isCommit = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

/**
 * Whether this build checks at all. It does not in the dev server, when its own commit is
 * unknown, or in the Android app, which bundles its web build and updates with its releases.
 */
export const shouldCheck = (opts: {
  ownCommit: string | undefined;
  dev: boolean;
  native: boolean;
}): boolean => !opts.dev && !opts.native && isCommit(opts.ownCommit);

/**
 * The commit a version.json names, or undefined when the text is not JSON, not an object, or has
 * no non-empty `commit` string.
 */
export const parseVersion = (text: string): string | undefined => {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return undefined;
  const { commit } = json as { commit?: unknown };
  return isCommit(commit) ? commit.trim() : undefined;
};

/** The slice of `fetch` the check uses, so a test can stand in for it. */
export type FetchVersion = (
  url: string,
  init: { cache: 'no-store' }
) => Promise<{ ok: boolean; text: () => Promise<string> }>;

/**
 * The commit the server names now, or undefined when the fetch fails, the answer is not 2xx, or
 * its body does not parse (parseVersion). Never throws.
 */
export const fetchServedCommit = async (
  fetchVersion: FetchVersion,
  url: string
): Promise<string | undefined> => {
  try {
    const response = await fetchVersion(url, { cache: 'no-store' });
    if (!response.ok) return undefined;
    return parseVersion(await response.text());
  } catch {
    return undefined;
  }
};

/**
 * Reads what localStorage holds under DISMISS_KEY. Anything but `{"commit": <non-empty string>,
 * "at": <finite number>}` counts as no dismissal.
 */
export const parseDismissal = (raw: string | null): Dismissal | undefined => {
  if (raw === null) return undefined;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof json !== 'object' || json === null) return undefined;
  const { commit, at } = json as { commit?: unknown; at?: unknown };
  if (!isCommit(commit) || typeof at !== 'number' || !Number.isFinite(at)) return undefined;
  return { commit, at };
};

/**
 * Whether to show the card: the server names a commit, it is not this build's, and "Not now" was
 * not pressed on that same commit less than DISMISS_MS ago.
 */
export const shouldOffer = (opts: {
  ownCommit: string;
  servedCommit: string | undefined;
  dismissal: Dismissal | undefined;
  now: number;
}): boolean => {
  const { ownCommit, servedCommit, dismissal, now } = opts;
  if (!isCommit(servedCommit) || servedCommit === ownCommit) return false;
  // A dismissal dated ahead of now (the clock was turned back) counts as expired.
  const elapsed = dismissal ? now - dismissal.at : Infinity;
  if (dismissal?.commit === servedCommit && elapsed >= 0 && elapsed < DISMISS_MS) {
    return false;
  }
  return true;
};

/**
 * Whether a check prompted by the page becoming visible or focused may run: none has started
 * yet, or the last started at least MIN_CHECK_GAP_MS ago.
 */
export const checkDue = (lastCheck: number | undefined, now: number): boolean =>
  lastCheck === undefined || now - lastCheck >= MIN_CHECK_GAP_MS;
