// The pure parts of adding a custom emoji from the emoji board: which packs it may go into and
// in what order, the name a file suggests, and which images are shrunk on the way in. No runtime
// imports, so `npm test` can load this file on its own.

/** An emoji is drawn at text height, so a still image is shrunk to fit a square this big. */
export const EMOJI_MAX_SIDE = 128;

export type AddTargetCandidate<T> = {
  pack: T;
  /** The pack lives in a space, not a room. */
  space: boolean;
  /** You may change the pack (`canEditRoomPacks`). */
  editable: boolean;
  deleted: boolean;
  /** The pack's usage; empty or missing means unset, which allows emoji. */
  usage?: readonly string[];
};

const allowsEmoticon = (usage: readonly string[] | undefined): boolean =>
  !usage || usage.length === 0 || usage.includes('emoticon');

/**
 * The packs a new emoji may go into, in the order they are offered: editable space packs, then
 * editable room packs, then your own pack, always last. The first one is the default.
 */
export function addEmojiTargets<T>(shared: AddTargetCandidate<T>[], own: T): T[] {
  const offered = shared.filter((c) => c.editable && !c.deleted && allowsEmoticon(c.usage));
  return [
    ...offered.filter((c) => c.space).map((c) => c.pack),
    ...offered.filter((c) => !c.space).map((c) => c.pack),
    own,
  ];
}

/** The name a file suggests: no extension, spaces as dashes, lowercase. */
export function emojiNameFromFile(fileName: string): string {
  const extStart = fileName.lastIndexOf('.');
  const base = extStart > 0 ? fileName.slice(0, extStart) : fileName;
  return base.trim().replace(/\s+/g, '-').toLowerCase();
}

const ascii = (bytes: Uint8Array, start: number, length: number): string =>
  String.fromCharCode(...bytes.subarray(start, start + length));

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** An APNG carries an `acTL` chunk before its first `IDAT`. */
function isAnimatedPng(bytes: Uint8Array): boolean {
  if (!PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return false;
  const data = view(bytes);
  let at = PNG_SIGNATURE.length;
  while (at + 8 <= bytes.length) {
    const type = ascii(bytes, at + 4, 4);
    if (type === 'acTL') return true;
    if (type === 'IDAT' || type === 'IEND') return false;
    at += 12 + data.getUint32(at);
  }
  return false;
}

/** An animated WebP sets the animation flag of its `VP8X` chunk, and has an `ANIM` chunk. */
function isAnimatedWebp(bytes: Uint8Array): boolean {
  if (ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP') return false;
  const data = view(bytes);
  let at = 12;
  while (at + 8 <= bytes.length) {
    const type = ascii(bytes, at, 4);
    // the animation flag is bit 1 of VP8X's first byte
    if (type === 'VP8X' && Math.floor(bytes[at + 8] / 2) % 2 === 1) return true;
    if (type === 'ANIM') return true;
    const size = data.getUint32(at + 4, true);
    at += 8 + size + (size % 2);
  }
  return false;
}

const SHRINKABLE = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

/**
 * Whether an image is shrunk and padded before upload: a still JPEG, PNG or WebP larger than
 * `EMOJI_MAX_SIDE` on either side. Animated images (GIF, APNG, animated WebP), SVG and small
 * images are left as they are.
 */
export function shouldShrinkEmoji(
  mimetype: string,
  bytes: Uint8Array,
  width: number,
  height: number
): boolean {
  if (!SHRINKABLE.includes(mimetype)) return false;
  if (width <= EMOJI_MAX_SIDE && height <= EMOJI_MAX_SIDE) return false;
  if (mimetype === 'image/png' && isAnimatedPng(bytes)) return false;
  if (mimetype === 'image/webp' && isAnimatedWebp(bytes)) return false;
  return true;
}

/** The size an image is drawn at to fit a `max` square without cropping or growing. */
export function fitEmojiSize(
  width: number,
  height: number,
  max = EMOJI_MAX_SIDE
): { width: number; height: number } {
  const scale = Math.min(1, max / width, max / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
