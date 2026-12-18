// Run with `npm test`. The reload offer's decision (#137): whether a running Iris checks for a
// newer one at all, what it reads from version.json, and whether the card shows.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DISMISS_MS,
  MIN_CHECK_GAP_MS,
  checkDue,
  fetchServedCommit,
  parseDismissal,
  parseVersion,
  shouldCheck,
  shouldOffer,
} from '../src/app/update/updateCheck.ts';
import type { FetchVersion } from '../src/app/update/updateCheck.ts';

const OWN = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const NEWER = 'c'.repeat(40);
const NOW = Date.UTC(2026, 11, 18, 12);
const HOUR = 60 * 60 * 1000;

/** A fetch that answers once with this status and body, or throws `error`. */
const answering =
  (body: string, { ok = true, error }: { ok?: boolean; error?: Error } = {}): FetchVersion =>
  async () => {
    if (error) throw error;
    return { ok, text: async () => body };
  };

/** The whole decision: what the server answers, through to whether the card shows. */
const offerFor = async (
  fetchVersion: FetchVersion,
  dismissal?: { commit: string; at: number },
  now = NOW
) =>
  shouldOffer({
    ownCommit: OWN,
    servedCommit: await fetchServedCommit(fetchVersion, '/version.json'),
    dismissal,
    now,
  });

describe('shouldOffer', () => {
  it('same commit: no card', async () => {
    assert.equal(await offerFor(answering(JSON.stringify({ commit: OWN }))), false);
  });

  it('a new commit: card', async () => {
    assert.equal(await offerFor(answering(JSON.stringify({ commit: NEW }))), true);
  });

  it('dismissed on the same new commit, under 24 h ago: no card', async () => {
    const served = answering(JSON.stringify({ commit: NEW }));
    assert.equal(await offerFor(served, { commit: NEW, at: NOW - 1 }), false);
    assert.equal(await offerFor(served, { commit: NEW, at: NOW - DISMISS_MS + 1 }), false);
  });

  it('dismissed, and 24 h have passed: card', async () => {
    const served = answering(JSON.stringify({ commit: NEW }));
    assert.equal(await offerFor(served, { commit: NEW, at: NOW - DISMISS_MS }), true);
    assert.equal(await offerFor(served, { commit: NEW, at: NOW - 3 * DISMISS_MS }), true);
  });

  it('dismissed, then another new commit: card', async () => {
    const served = answering(JSON.stringify({ commit: NEWER }));
    assert.equal(await offerFor(served, { commit: NEW, at: NOW - HOUR }), true);
  });

  it('a dismissal dated ahead of now (the clock went back) has expired: card', async () => {
    const served = answering(JSON.stringify({ commit: NEW }));
    assert.equal(await offerFor(served, { commit: NEW, at: NOW + HOUR }), true);
  });

  it('a fetch that throws: no card', async () => {
    assert.equal(await offerFor(answering('', { error: new TypeError('offline') })), false);
  });

  it('an answer that is not 2xx: no card, even with a commit in its body', async () => {
    assert.equal(await offerFor(answering(JSON.stringify({ commit: NEW }), { ok: false })), false);
  });

  it('bad JSON (the SPA fallback serves index.html): no card', async () => {
    assert.equal(await offerFor(answering('<!DOCTYPE html><html></html>')), false);
    assert.equal(await offerFor(answering('{"commit": ')), false);
  });

  it('missing or empty commit: no card', async () => {
    for (const body of [
      '{}',
      '{"commit": ""}',
      '{"commit": "  "}',
      '{"commit": 7}',
      '[]',
      'null',
    ]) {
      assert.equal(await offerFor(answering(body)), false, body);
    }
  });

  it('a failed check followed by a good one: the next check tries again', async () => {
    assert.equal(await offerFor(answering('', { error: new TypeError('offline') })), false);
    assert.equal(await offerFor(answering(JSON.stringify({ commit: NEW }))), true);
  });
});

describe('fetchServedCommit', () => {
  it('asks with cache: no-store, at the given URL', async () => {
    const calls: unknown[] = [];
    const commit = await fetchServedCommit(async (url, init) => {
      calls.push([url, init]);
      return { ok: true, text: async () => JSON.stringify({ commit: NEW }) };
    }, '/version.json');
    assert.equal(commit, NEW);
    assert.deepEqual(calls, [['/version.json', { cache: 'no-store' }]]);
  });

  it('a body that cannot be read: undefined', async () => {
    const commit = await fetchServedCommit(
      async () => ({
        ok: true,
        text: async () => {
          throw new Error('cut off');
        },
      }),
      '/version.json'
    );
    assert.equal(commit, undefined);
  });
});

describe('parseVersion', () => {
  it('reads the commit, trimmed', () => {
    assert.equal(parseVersion(`{"commit": "${NEW}"}\n`), NEW);
    assert.equal(parseVersion(`{"commit": " ${NEW} "}`), NEW);
  });
});

describe('shouldCheck', () => {
  it('a production web build with its commit: checks', () => {
    assert.equal(shouldCheck({ ownCommit: OWN, dev: false, native: false }), true);
  });

  it('unknown own commit: no checks', () => {
    assert.equal(shouldCheck({ ownCommit: undefined, dev: false, native: false }), false);
    assert.equal(shouldCheck({ ownCommit: '', dev: false, native: false }), false);
  });

  it('the native platform (the Android app): no checks', () => {
    assert.equal(shouldCheck({ ownCommit: OWN, dev: false, native: true }), false);
  });

  it('the dev server: no checks', () => {
    assert.equal(shouldCheck({ ownCommit: OWN, dev: true, native: false }), false);
  });
});

describe('checkDue', () => {
  it('the first check, and one a minute after the last, may run; sooner may not', () => {
    assert.equal(checkDue(undefined, NOW), true);
    assert.equal(checkDue(NOW - MIN_CHECK_GAP_MS, NOW), true);
    assert.equal(checkDue(NOW - MIN_CHECK_GAP_MS + 1, NOW), false);
    assert.equal(checkDue(NOW, NOW), false);
  });
});

describe('parseDismissal', () => {
  it('reads what "Not now" stored', () => {
    assert.deepEqual(parseDismissal(JSON.stringify({ commit: NEW, at: NOW })), {
      commit: NEW,
      at: NOW,
    });
  });

  it('nothing stored, or anything malformed, is no dismissal', () => {
    for (const raw of [null, '', 'x', '{}', '{"commit": "", "at": 1}', `{"commit": "${NEW}"}`]) {
      assert.equal(parseDismissal(raw), undefined, String(raw));
    }
    assert.equal(parseDismissal(`{"commit": "${NEW}", "at": "1"}`), undefined);
  });
});
