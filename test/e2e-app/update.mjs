// The reload offer (#137) in the real app: a production build served by the Docker image (nginx,
// with its headers), alice signed in against the Synapse of test/e2e-schedule/synapse.sh, seeded
// by ./seed.mjs. version.json is rewritten inside the running container, as a deploy would.
// See ./README.md, "Update card".
//
//   node test/e2e-app/update.mjs <playwright-core dir> <screenshot dir> <app url> <container> [homeserver]
//
// Prints PASS or FAIL per check; exits 1 if any failed. CHROME, if set, is the browser to run.
// Takes about five minutes: a check prompted by focus runs at most once a minute, and the script
// waits that minute out where it needs a second check.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [, , pwDir, shots, appUrl, container, hs = 'http://localhost:8448'] = process.argv;
if (!pwDir || !shots || !appUrl || !container) {
  console.error(
    'usage: node test/e2e-app/update.mjs <playwright-core dir> <screenshot dir> <app url> <container> [homeserver]'
  );
  process.exit(2);
}
const base = appUrl.replace(/\/$/, '');
const { chromium } = await import(path.join(path.resolve(pwDir), 'index.mjs'));
fs.mkdirSync(shots, { recursive: true });

const NEW = 'b'.repeat(40);
const NEWER = 'c'.repeat(40);
const MINUTE = 61 * 1000;
const CARD = '[data-update-card]';

let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed += 1;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`
  );
};

// What the image was built from: its own version.json, kept aside on the first run as
// version.json.orig, since a run rewrites the file (and one that stops early leaves it so).
execFileSync('docker', [
  'exec',
  container,
  'sh',
  '-c',
  '[ -f /app/version.json.orig ] || cp /app/version.json /app/version.json.orig',
]);
const OWN = JSON.parse(
  execFileSync('docker', ['exec', container, 'cat', '/app/version.json.orig'], {
    encoding: 'utf8',
  })
).commit;
const serve = (commit) =>
  execFileSync('docker', [
    'exec',
    container,
    'sh',
    '-c',
    `printf '{"commit":"%s"}\\n' "${commit}" > /app/version.json.new && mv /app/version.json.new /app/version.json`,
  ]);

const login = async () => {
  const res = await fetch(`${hs}/_matrix/client/v3/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'm.login.password',
      identifier: { type: 'm.id.user', user: 'alice' },
      password: 'alice-password',
      initial_device_display_name: 'e2e-update',
    }),
  });
  if (!res.ok) throw new Error(`login: ${res.status} ${await res.text()}`);
  return res.json();
};

const browser = await chromium.launch(
  process.env.CHROME ? { executablePath: process.env.CHROME } : {}
);

const open = async (form, { clock = false } = {}) => {
  const session = await login();
  const ctx = await browser.newContext(
    form === 'phone'
      ? {
          viewport: { width: 360, height: 760 },
          deviceScaleFactor: 2,
          hasTouch: true,
          isMobile: true,
        }
      : { viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 }
  );
  await ctx.addInitScript(
    (s) => {
      if (localStorage.getItem('cinny_access_token')) return;
      localStorage.setItem('cinny_hs_base_url', s.hs);
      localStorage.setItem('cinny_user_id', s.user_id);
      localStorage.setItem('cinny_device_id', s.device_id);
      localStorage.setItem('cinny_access_token', s.access_token);
    },
    { hs, ...session }
  );
  const page = await ctx.newPage();
  if (clock) await page.clock.install();
  const requests = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/version.json') requests.push(Date.now());
  });
  page.on('pageerror', (e) => console.log(`     pageerror: ${e.message.split('\n')[0]}`));
  return { ctx, page, requests };
};

/** Waits for the client's shell, then for the first check's answer to be drawn. */
const loaded = async (page) => {
  await page.locator('[data-update-slot]').waitFor({ state: 'attached', timeout: 60000 });
  await page.waitForTimeout(2000);
};
const shown = async (page) => (await page.locator(CARD).count()) === 1;
const focus = (page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));
const visible = (page) =>
  page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
/** Fires `fire`, and waits for the check it prompts to be answered and drawn. */
const checkNow = async (page, fire) => {
  const answer = page.waitForResponse((r) => new URL(r.url()).pathname === '/version.json', {
    timeout: 10000,
  });
  await fire(page);
  const response = await answer;
  await page.waitForTimeout(500);
  return response;
};
const composerOf = (page) => page.locator('div[role=textbox][contenteditable=true]').last();
const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`) });

console.log(`the image serves ${OWN}`);

// ---- a wide screen ----------------------------------------------------------------------------
serve(OWN);
{
  const { ctx, page, requests } = await open('desktop');
  await page.goto(`${base}/home/`);
  await loaded(page);
  const first = await page.request.get(`${base}/version.json`);
  check(
    'version.json is served with Cache-Control: no-cache',
    /no-cache/.test(first.headers()['cache-control'] ?? ''),
    first.headers()['cache-control']
  );
  check('the page checked once on load', requests.length === 1, { requests: requests.length });
  check('the same commit: no card', !(await shown(page)));

  serve(NEW);
  const before = requests.length;
  await focus(page);
  await visible(page);
  await page.waitForTimeout(2000);
  check(
    'focus and visibility within a minute of the last check: no request',
    requests.length === before,
    {
      requests: requests.length - before,
    }
  );
  check('so no card yet', !(await shown(page)));

  await page.waitForTimeout(MINUTE);
  const response = await checkNow(page, visible);
  // Chrome marks a fetch with cache: 'no-store' so on the wire
  const sent = await response.request().allHeaders();
  check(
    'visibilitychange a minute later checks, past the browser cache',
    sent['cache-control'] === 'no-cache' && sent.pragma === 'no-cache',
    { 'cache-control': sent['cache-control'], pragma: sent.pragma }
  );
  check('a new commit: the card appears', await shown(page));
  await shot(page, 'real-desktop-card');
  check(
    'the card is a live region and took no focus',
    (await page.locator('[data-update-slot]').getAttribute('role')) === 'status' &&
      (await page.evaluate(() => !document.activeElement?.closest('[data-update-slot]')))
  );

  // the card sits over the room list, beside the rail
  const geometry = await page.evaluate(() => {
    const c = document.querySelector('[data-update-card]').getBoundingClientRect();
    // the room list: the widest box under a point near the top of the column, narrower than 400
    let el = document.elementFromPoint(c.left + 1, 200);
    while (el.parentElement && el.parentElement.getBoundingClientRect().width < 400) {
      el = el.parentElement;
    }
    const nav = el.getBoundingClientRect();
    return { card: [c.left, c.right], list: [nav.left, nav.right] };
  });
  check(
    'over the room list column, inset from its edges',
    geometry.card[0] > geometry.list[0] && geometry.card[1] < geometry.list[1],
    geometry
  );

  // a room open: the card stays over the list, clear of the timeline and composer
  await page.getByText('bob', { exact: true }).first().click();
  await composerOf(page).waitFor({ timeout: 30000 });
  await page.waitForTimeout(1000);
  const composer = await composerOf(page).boundingBox();
  const card = await page.locator(CARD).boundingBox();
  check('a room open: the card is still shown', await shown(page));
  check('it does not cover the composer', card.x + card.width <= composer.x, {
    cardRight: card.x + card.width,
    composerLeft: composer.x,
  });
  await shot(page, 'real-desktop-card-room');

  // Not now hides it, and it stays hidden through another check of the same commit
  await page.locator('[data-update-action="dismiss"]').click();
  check('Not now hides the card', !(await shown(page)));
  const stored = await page.evaluate(() => localStorage.getItem('iris_update_dismissed'));
  check('Not now is kept in localStorage', JSON.parse(stored ?? '{}').commit === NEW, stored);
  await page.waitForTimeout(MINUTE);
  await checkNow(page, focus);
  check('another check of the same commit: still hidden', !(await shown(page)));
  await page.reload();
  await loaded(page);
  check('after a reload of the same build: still hidden', !(await shown(page)));

  // another commit brings it back
  serve(NEWER);
  await page.waitForTimeout(MINUTE);
  await checkNow(page, focus);
  check('another new commit: the card is back', await shown(page));

  // a failed fetch or a file that does not parse shows nothing, and leaves what was found
  await page.evaluate(() => localStorage.removeItem('iris_update_dismissed'));
  serve(OWN);
  await page.route('**/version.json', (route) => route.abort());
  await page.reload();
  await loaded(page);
  check('version.json unreachable: no card', !(await shown(page)));
  await page.unroute('**/version.json');
  execFileSync('docker', ['exec', container, 'sh', '-c', 'echo "<html>" > /app/version.json']);
  await page.waitForTimeout(MINUTE);
  await checkNow(page, focus);
  check('version.json not JSON: no card', !(await shown(page)));

  // 24 hours after Not now, the same commit shows again
  serve(NEW);
  await page.evaluate(
    (c) =>
      localStorage.setItem(
        'iris_update_dismissed',
        JSON.stringify({ commit: c, at: Date.now() - 24 * 60 * 60 * 1000 - 1000 })
      ),
    NEW
  );
  await page.reload();
  await loaded(page);
  check('dismissed over 24 hours ago: the card shows', await shown(page));

  // Tab reaches the buttons
  const reached = [];
  for (let i = 0; i < 400 && reached.length < 2; i += 1) {
    await page.keyboard.press('Tab');
    const action = await page.evaluate(() =>
      document.activeElement?.getAttribute('data-update-action')
    );
    if (action && !reached.includes(action)) reached.push(action);
  }
  check('Tab reaches Not now and Reload', reached.join() === 'dismiss,reload', reached);

  // Reload reloads the page
  await page.evaluate(() => {
    window.__beforeReload = true;
  });
  const navigated = page.waitForEvent('load', { timeout: 30000 });
  await page.locator('[data-update-action="reload"]').click();
  await navigated;
  check('Reload reloads the page', await page.evaluate(() => window.__beforeReload === undefined));
  await ctx.close();
}

// ---- every 30 minutes while visible (the page's clock run forward) ------------------------------
serve(OWN);
{
  const { ctx, page, requests } = await open('desktop', { clock: true });
  await page.goto(`${base}/home/`);
  await loaded(page);
  const before = requests.length;
  serve(NEW);
  await page.clock.runFor(29 * 60 * 1000);
  await page.waitForTimeout(1000);
  check('no check before 30 minutes', requests.length === before, {
    requests: requests.length - before,
  });
  await page.clock.runFor(60 * 1000 + 1000);
  await page.waitForTimeout(2000);
  check(
    'a check at 30 minutes, which shows the card',
    requests.length === before + 1 && (await shown(page)),
    {
      requests: requests.length - before,
    }
  );
  await ctx.close();
}

// ---- a 360 px phone ---------------------------------------------------------------------------
serve(NEW);
{
  const { ctx, page } = await open('phone');
  await page.goto(`${base}/home/`);
  await loaded(page);
  check('phone, Home: the card shows', await shown(page));
  await shot(page, 'real-phone-home');
  const card = await page.locator(CARD).boundingBox();
  check('phone: inset from the screen edges', card.x >= 8 && card.x + card.width <= 352, card);
  await page.getByText('bob', { exact: true }).first().click();
  await composerOf(page).waitFor({ timeout: 30000 });
  await page.waitForTimeout(1000);
  check('phone, a room open (whole screen, composer at the bottom): no card', !(await shown(page)));
  await shot(page, 'real-phone-room');
  await ctx.close();
}

serve(OWN);
await browser.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
