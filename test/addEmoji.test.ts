// Run with `npm test`. Adding a custom emoji from the emoji board (#132): the packs offered and
// their order, the name a file suggests, and which images are shrunk on the way in.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addEmojiTargets,
  EMOJI_MAX_SIDE,
  emojiNameFromFile,
  fitEmojiSize,
  shouldShrinkEmoji,
} from '../src/app/plugins/custom-emoji/addEmoji.ts';
import type { AddTargetCandidate } from '../src/app/plugins/custom-emoji/addEmoji.ts';

const candidate = (
  pack: string,
  more: Partial<AddTargetCandidate<string>> = {}
): AddTargetCandidate<string> => ({
  pack,
  space: false,
  editable: true,
  deleted: false,
  usage: ['emoticon'],
  ...more,
});

describe('addEmojiTargets', () => {
  it('offers only your own pack when no shared pack is editable', () => {
    assert.deepEqual(addEmojiTargets([candidate('Garden', { editable: false })], 'Personal Pack'), [
      'Personal Pack',
    ]);
    assert.deepEqual(addEmojiTargets([], 'Personal Pack'), ['Personal Pack']);
  });

  it('puts space packs first, then room packs, then your own pack', () => {
    const order = addEmojiTargets(
      [candidate('Household'), candidate('Mouseion', { space: true }), candidate('Book club')],
      'Personal Pack'
    );
    assert.deepEqual(order, ['Mouseion', 'Household', 'Book club', 'Personal Pack']);
  });

  it('defaults to the first pack offered', () => {
    const [first] = addEmojiTargets(
      [candidate('Household'), candidate('Mouseion', { space: true })],
      'Personal Pack'
    );
    assert.equal(first, 'Mouseion');
  });

  it('leaves out packs you may not edit, deleted packs and sticker-only packs', () => {
    const order = addEmojiTargets(
      [
        candidate('Garden', { editable: false }),
        candidate('Old', { deleted: true }),
        candidate('Stickers', { usage: ['sticker'] }),
        candidate('Both', { usage: ['sticker', 'emoticon'] }),
      ],
      'Personal Pack'
    );
    assert.deepEqual(order, ['Both', 'Personal Pack']);
  });

  it('offers a pack whose usage is unset', () => {
    assert.deepEqual(
      addEmojiTargets(
        [candidate('Unset', { usage: undefined }), candidate('Empty', { usage: [] })],
        'Personal Pack'
      ),
      ['Unset', 'Empty', 'Personal Pack']
    );
  });
});

describe('emojiNameFromFile', () => {
  it('drops the extension, turns spaces into dashes and lowercases', () => {
    assert.equal(emojiNameFromFile('Party Blob.png'), 'party-blob');
    assert.equal(emojiNameFromFile('  Very   Happy Cat .GIF'), 'very-happy-cat');
  });

  it('keeps only the last extension', () => {
    assert.equal(emojiNameFromFile('ship.it.webp'), 'ship.it');
  });

  it('keeps a name with no extension, or a dotfile, whole', () => {
    assert.equal(emojiNameFromFile('Thumbs'), 'thumbs');
    assert.equal(emojiNameFromFile('.hidden'), '.hidden');
  });
});

const bytes = (...parts: Array<string | number[]>): Uint8Array =>
  Uint8Array.from(
    parts.flatMap((part) =>
      typeof part === 'string' ? [...part].map((c) => c.charCodeAt(0)) : part
    )
  );
const u32 = (n: number, littleEndian: boolean) => {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n, littleEndian);
  return [...out];
};
const be32 = (n: number) => u32(n, false);
const le32 = (n: number) => u32(n, true);
const pngChunk = (type: string, length: number) => [
  ...be32(length),
  ...bytes(type),
  ...new Array(length + 4).fill(0),
];
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const stillPng = bytes(PNG_SIG, pngChunk('IHDR', 13), pngChunk('IDAT', 4), pngChunk('IEND', 0));
const animatedPng = bytes(
  PNG_SIG,
  pngChunk('IHDR', 13),
  pngChunk('acTL', 8),
  pngChunk('IDAT', 4),
  pngChunk('IEND', 0)
);
const webp = (chunks: number[][]) => {
  const body = chunks.flat();
  return bytes('RIFF', le32(4 + body.length), 'WEBP', body);
};
const vp8x = (flags: number) => [...bytes('VP8X'), ...le32(10), flags, ...new Array(9).fill(0)];
const stillWebp = webp([[...bytes('VP8 '), ...le32(4), 0, 0, 0, 0]]);
const animatedWebp = webp([vp8x(0x02), [...bytes('ANIM'), ...le32(6), 0, 0, 0, 0, 0, 0]]);
const extendedStillWebp = webp([vp8x(0x10), [...bytes('VP8L'), ...le32(2), 0, 0]]);
const gif = bytes('GIF89a', [0, 0, 0, 0]);
const svg = bytes('<svg xmlns="http://www.w3.org/2000/svg"/>');

describe('shouldShrinkEmoji', () => {
  it('shrinks a large still PNG, JPEG or WebP', () => {
    assert.equal(shouldShrinkEmoji('image/png', stillPng, 512, 512), true);
    assert.equal(shouldShrinkEmoji('image/jpeg', bytes([0xff, 0xd8]), 1024, 768), true);
    assert.equal(shouldShrinkEmoji('image/webp', stillWebp, 300, 100), true);
    assert.equal(shouldShrinkEmoji('image/webp', extendedStillWebp, 300, 100), true);
  });

  it('shrinks when only one side is too large', () => {
    assert.equal(shouldShrinkEmoji('image/png', stillPng, 129, 40), true);
    assert.equal(shouldShrinkEmoji('image/png', stillPng, 40, 129), true);
  });

  it('leaves an animated PNG alone', () => {
    assert.equal(shouldShrinkEmoji('image/png', animatedPng, 512, 512), false);
  });

  it('leaves an animated WebP alone', () => {
    assert.equal(shouldShrinkEmoji('image/webp', animatedWebp, 512, 512), false);
  });

  it('leaves a GIF alone, however large', () => {
    assert.equal(shouldShrinkEmoji('image/gif', gif, 512, 512), false);
  });

  it('leaves an SVG alone', () => {
    assert.equal(shouldShrinkEmoji('image/svg+xml', svg, 512, 512), false);
  });

  it('leaves a still image that is already small enough alone', () => {
    assert.equal(shouldShrinkEmoji('image/png', stillPng, EMOJI_MAX_SIDE, EMOJI_MAX_SIDE), false);
    assert.equal(shouldShrinkEmoji('image/jpeg', bytes([0xff, 0xd8]), 64, 32), false);
  });
});

describe('fitEmojiSize', () => {
  it('fits a wide image to the width', () => {
    assert.deepEqual(fitEmojiSize(512, 256), { width: 128, height: 64 });
  });

  it('fits a tall image to the height', () => {
    assert.deepEqual(fitEmojiSize(100, 400), { width: 32, height: 128 });
  });

  it('fits a square image to the square', () => {
    assert.deepEqual(fitEmojiSize(300, 300), { width: 128, height: 128 });
  });

  it('never grows an image that is already small', () => {
    assert.deepEqual(fitEmojiSize(64, 40), { width: 64, height: 40 });
  });

  it('keeps a very thin image at least a pixel across', () => {
    assert.deepEqual(fitEmojiSize(2000, 1), { width: 128, height: 1 });
  });
});
