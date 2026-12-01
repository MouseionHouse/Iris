// Screenshots of /mock-emoji.html (the emoji board's "Add emoji" panel), and checks on the way.
//
//   npx vite --port 5193 &
//   node scripts/mock-emoji-shots.mjs <dir with playwright-core> <out dir> [http://localhost:5193]
//
// playwright-core is not a dependency of Iris: point the first argument at any install of it.
// Set CHROMIUM_PATH to use a browser other than playwright-core's own.
import path from 'node:path';
import { createRequire } from 'node:module';

const [pwDir, outDir, base = 'http://localhost:5193'] = process.argv.slice(2);
if (!pwDir || !outDir) {
  console.error('usage: mock-emoji-shots.mjs <playwright-core dir> <out dir> [base url]');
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

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });

const open = async (query, { phone = false } = {}) => {
  const context = await browser.newContext(
    phone
      ? {
          viewport: { width: 360, height: 720 },
          deviceScaleFactor: 2,
          hasTouch: true,
          isMobile: true,
        }
      : { viewport: { width: 560, height: 560 }, deviceScaleFactor: 2 }
  );
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(`${base}/mock-emoji.html?${query}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  return page;
};
const shot = (page, name) => page.screenshot({ path: path.join(outDir, `${name}.png`) });

// a 512 × 384 still PNG, drawn in the page, so the panel has to shrink and pad it
const makePng = (page) =>
  page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 384;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#F5B445';
    ctx.beginPath();
    ctx.ellipse(256, 200, 230, 170, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(180, 170, 26, 0, Math.PI * 2);
    ctx.arc(332, 170, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(256, 220, 100, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
    ctx.fillStyle = '#A98BE8';
    ctx.beginPath();
    ctx.moveTo(256, 0);
    ctx.lineTo(206, 70);
    ctx.lineTo(306, 70);
    ctx.fill();
    return canvas.toDataURL('image/png').split(',')[1];
  });

const ADD = 'button[aria-label="Add emoji"]';
const NAME = 'input[aria-label="Emoji name"]';
const SAVE = 'button:has-text("Add emoji"):not([aria-label])';

const openPanel = async (page) => {
  await page.click(ADD);
  await page.waitForTimeout(250);
};
const chooseImage = async (page, { wait = 1800 } = {}) => {
  const png = await makePng(page);
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.click('button:has-text("Select image")'),
  ]);
  await chooser.setFiles({
    name: 'Party Blob.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await page.waitForTimeout(wait);
};

for (const phone of [false, true]) {
  for (const theme of ['light', 'dark']) {
    const tag = `${phone ? 'phone' : 'desktop'}-${theme}`;
    const q = theme === 'dark' ? 'dark' : '';

    // 1. the board, with the way in
    let page = await open(q, { phone });
    await shot(page, `${tag}-1-board`);
    if (!phone && theme === 'light') {
      check('the button shows on the emoji tab', await page.isVisible(ADD));
      await page.click('button:has-text("Sticker")');
      await page.waitForTimeout(300);
      check('the button does not show on the sticker tab', !(await page.isVisible(ADD)));
      await page.click('button:has-text("Emoji")');
      await page.waitForTimeout(300);
    }

    // 2. the empty panel
    await openPanel(page);
    await shot(page, `${tag}-2-empty`);
    if (!phone && theme === 'light') {
      const rows = await page.locator('[role="radio"]').allInnerTexts();
      check(
        'offers the space pack first and your own pack last, no sticker-only pack',
        rows.length === 2 && rows[0].startsWith('Mouseion') && rows[1].startsWith('Personal Pack'),
        rows
      );
      check(
        'the space pack is the default',
        (await page.locator('[role="radio"]').first().getAttribute('aria-checked')) === 'true'
      );
      check('Add emoji is disabled with no image', await page.locator(SAVE).isDisabled());
    }

    // 3. an image chosen and uploaded
    await chooseImage(page);
    await shot(page, `${tag}-3-chosen`);
    if (!phone && theme === 'light') {
      check(
        'the name is filled in from the file name',
        (await page.inputValue(NAME)) === 'party-blob',
        await page.inputValue(NAME)
      );
      check('Add emoji is enabled once uploaded', await page.locator(SAVE).isEnabled());
      // arrow keys move the choice within the group
      await page.locator('[role="radio"][aria-checked="true"]').focus();
      await page.keyboard.press('ArrowDown');
      check(
        'ArrowDown picks the next pack',
        (await page.locator('[role="radio"]').nth(1).getAttribute('aria-checked')) === 'true'
      );
      await page.keyboard.press('ArrowUp');
    }

    // 4. a name already in the pack
    await page.fill(NAME, 'cheese');
    await page.waitForTimeout(150);
    await shot(page, `${tag}-4-taken`);
    if (!phone && theme === 'light') {
      check(
        'a taken name is named',
        await page.getByText('“cheese” is already in this pack').isVisible()
      );
      check('Add emoji is disabled for a taken name', await page.locator(SAVE).isDisabled());
      await page.locator('[role="radio"]').nth(1).click();
      check(
        'changing the pack re-runs the check',
        !(await page.getByText('is already in this pack').isVisible())
      );
      await page.locator('[role="radio"]').first().click();
    }

    // 8. saved: the toast and the new emoji in its group
    await page.fill(NAME, 'party-blob');
    await page.press(NAME, 'Enter');
    await page.waitForTimeout(800);
    await shot(page, `${tag}-8-added`);
    if (!phone && theme === 'light') {
      check(
        'Enter saves, and the toast says where',
        await page.getByText('Added :party-blob: to Mouseion').isVisible()
      );
      const added = page.locator('button[data-emoji-shortcode="party-blob"] img').first();
      check('the new emoji shows on the board', (await added.count()) === 1);
      const size = await added
        .evaluate((img) => [img.naturalWidth, img.naturalHeight])
        .catch(() => null);
      check(
        'a large still PNG is shrunk and padded to 128 × 128',
        size?.[0] === 128 && size?.[1] === 128,
        size
      );
    }
    await page.context().close();

    // 5. uploading
    page = await open(`${q}&uploadMs=8000`, { phone });
    await openPanel(page);
    await chooseImage(page, { wait: 2600 });
    await shot(page, `${tag}-5-uploading`);
    if (!phone && theme === 'light') {
      check('shows the upload progress', await page.getByText(/Uploading… \d+%/).isVisible());
      check('Add emoji is disabled while uploading', await page.locator(SAVE).isDisabled());
      await page.click('button[aria-label="Cancel"]');
      await page.waitForTimeout(200);
      check('the back arrow closes the panel', !(await page.isVisible(NAME)));
    }
    await page.context().close();

    // 6. the upload failed
    page = await open(`${q}&failUploads&uploadMs=400`, { phone });
    await openPanel(page);
    await chooseImage(page, { wait: 800 });
    await shot(page, `${tag}-6-upload-error`);
    if (!phone && theme === 'light') {
      check(
        'a failed upload says so, with Retry',
        (await page.getByText('Couldn’t upload the image').isVisible()) &&
          (await page.getByRole('button', { name: 'Retry' }).isVisible())
      );
    }
    await page.context().close();

    // 7. someone who may edit no shared pack
    page = await open(`${q}&viewer`, { phone });
    await openPanel(page);
    await chooseImage(page);
    await shot(page, `${tag}-7-viewer`);
    if (!phone && theme === 'light') {
      const rows = await page.locator('[role="radio"]').allInnerTexts();
      check(
        'a viewer is offered only their own pack',
        rows.length === 1 && rows[0].startsWith('Personal Pack'),
        rows
      );
      // as on the board, Esc in the name field stays in the field; elsewhere it closes the board
      await page.locator('[role="radio"]').first().focus();
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      check(
        'Esc closes the board, as in the sticker add panel',
        await page.isVisible('#mock-reopen')
      );
    }
    await page.context().close();
  }
}

await browser.close();
const failed = checks.filter((c) => !c.ok);
console.log(`${checks.length - failed.length}/${checks.length} checks passed`);
process.exit(failed.length ? 1 : 0);
