// Pictures of the update card (#137) on the mock pages, and a few checks on the way:
// /mock.html?update (desktop, a room open and none) and /mock-home-phone-build.html?update (a
// 360 px phone), light and dark.
//
//   npx vite --port 5194 &
//   CHROME=… node scripts/mock-update-shots.mjs <dir with playwright-core> <out dir> [http://localhost:5194]
//
// playwright-core is not a dependency of Iris: point the first argument at any install of it.
// CHROME, if set, is the browser to run.
import path from 'node:path';
import { createRequire } from 'node:module';

const [pwDir, outDir, base = 'http://localhost:5194'] = process.argv.slice(2);
if (!pwDir || !outDir) {
  console.error('usage: mock-update-shots.mjs <playwright-core dir> <out dir> [base url]');
  process.exit(2);
}
const { chromium } = createRequire(path.join(path.resolve(pwDir), 'x.js'))('playwright-core');

const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok, detail });
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`
  );
};

const browser = await chromium.launch(
  process.env.CHROME ? { executablePath: process.env.CHROME } : {}
);

const card = '[data-update-card]';

/** Whether any text in the card is cut off: wider or taller than its box shows. */
const clipped = (page) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return ['no card'];
    return [...el.querySelectorAll('*')]
      .filter((n) => n.childElementCount === 0 && n.textContent.trim())
      .filter((n) => n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1)
      .map((n) => n.textContent.trim());
  }, card);

const desktop = async (theme, { noRoom = false, longText = false } = {}) => {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 1400 },
    deviceScaleFactor: 2,
  });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  const q = `update${theme === 'dark' ? '&dark' : ''}${noRoom ? '&noroom' : ''}`;
  await page.goto(`${base}/mock.html?${q}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const frame = page.locator('div[style*="width: 1100px"]').first();
  const box = await frame.boundingBox();
  const cardBox = await page.locator(card).boundingBox();
  const slot = page.locator('[data-update-slot]');
  // the room list column: the PageNav right of the rail
  const list = await page.locator('[data-update-slot]').evaluate((el) => {
    const nav = el.parentElement.firstElementChild;
    const r = nav.getBoundingClientRect();
    return { x: r.x, width: r.width };
  });
  return { page, frame, box, cardBox, slot, list };
};

for (const theme of ['light', 'dark']) {
  for (const noRoom of [false, true]) {
    const { page, box, cardBox, slot, list } = await desktop(theme, { noRoom });
    const name = `desktop-${theme}-${noRoom ? 'home' : 'room'}`;
    await page.screenshot({
      path: path.join(outDir, `${name}.png`),
      clip: { x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8 },
    });
    check(`${name}: role=status`, (await slot.getAttribute('role')) === 'status');
    check(
      `${name}: inside the room list column, inset`,
      cardBox.x >= list.x + 8 && cardBox.x + cardBox.width <= list.x + list.width - 8,
      { card: [cardBox.x, cardBox.width], column: [list.x, list.width] }
    );
    check(`${name}: nothing cut off`, (await clipped(page)).length === 0, await clipped(page));
    check(
      `${name}: nothing focused`,
      await page.evaluate(() => document.activeElement === document.body)
    );
    await page.close();
  }
}

// a card too narrow for its text (a smaller window than any the app supports): the title and
// the buttons wrap onto more lines, and nothing is cut off
{
  const { page } = await desktop('light');
  await page.addStyleTag({ content: '[data-update-slot] { width: 150px !important; }' });
  await page.waitForTimeout(300);
  await page.locator(card).screenshot({ path: path.join(outDir, 'desktop-light-narrow.png') });
  const title = await page.getByText('Update available').boundingBox();
  const buttons = await page
    .locator('[data-update-action]')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
  check(
    'narrow: the title wraps, the buttons stack, nothing cut off',
    title.height > 30 && buttons[0] !== buttons[1] && (await clipped(page)).length === 0,
    { titleHeight: title.height, buttonTops: buttons, clipped: await clipped(page) }
  );
  await page.close();
}

// keyboard: Tab reaches Not now and Reload; Not now hides the card
{
  const { page } = await desktop('light');
  const reached = [];
  for (let i = 0; i < 60 && reached.length < 2; i += 1) {
    await page.keyboard.press('Tab');
    const action = await page.evaluate(() =>
      document.activeElement?.getAttribute('data-update-action')
    );
    if (action && !reached.includes(action)) reached.push(action);
  }
  check('Tab reaches Not now, then Reload', reached.join() === 'dismiss,reload', reached);
  await page.locator('[data-update-action="dismiss"]').click();
  check('Not now hides the card', (await page.locator(card).count()) === 0);
  await page.close();
}

// the longest text the card can carry: the browser's text at 200 % (WCAG 1.4.4) wraps, uncut
{
  const { page } = await desktop('light');
  // the app is sized in rem, so a larger root font is what a larger browser text size does (the
  // mock's frame is in px, so only the card is pictured)
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.waitForTimeout(300);
  await page.locator(card).screenshot({ path: path.join(outDir, 'desktop-light-text-200.png') });
  check('text at 200 %: nothing cut off', (await clipped(page)).length === 0, await clipped(page));
  await page.close();
}

for (const theme of ['light', 'dark']) {
  const page = await browser.newPage({
    viewport: { width: 360, height: 760 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(`${base}/mock-home-phone-build.html?update&${theme}`, {
    waitUntil: 'networkidle',
  });
  await page.waitForTimeout(600);
  const name = `phone-${theme}-home`;
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
  const cardBox = await page.locator(card).boundingBox();
  const bar = await page.locator('nav, [class*="BottomNav"]').last().boundingBox();
  check(
    `${name}: the screen's width, inset, above the bottom bar`,
    cardBox.x >= 8 && cardBox.x + cardBox.width <= 352 && cardBox.y + cardBox.height <= bar.y,
    { card: cardBox, bar: bar.y }
  );
  const fab = await page.locator('[aria-label="Create or join"]').boundingBox();
  check(
    `${name}: the list's + button stays clear`,
    cardBox.x + cardBox.width <= fab.x && cardBox.y + cardBox.height <= bar.y,
    { cardRight: cardBox.x + cardBox.width, fab: fab.x }
  );
  check(`${name}: nothing cut off`, (await clipped(page)).length === 0, await clipped(page));
  await page.close();
}

await browser.close();
const failed = checks.filter((c) => !c.ok).length;
console.log(`${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
