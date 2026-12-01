import { IImageInfo } from '../../../types/matrix/common';
import { getImageFileUrl, loadImageElement } from '../../utils/dom';
import { getFileNameWithoutExt } from '../../utils/mimeTypes';
import { EMOJI_MAX_SIDE, fitEmojiSize, shouldShrinkEmoji } from './addEmoji';

export type EmojiImageFile = {
  file: File;
  /** Describes `file`, the image actually uploaded. */
  info: IImageInfo;
};

// enough to find an APNG's acTL or an animated WebP's VP8X flags, which come before the frames
const HEADER_BYTES = 64 * 1024;

const canvasToBlob = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Couldn’t encode the image'))),
      'image/png'
    );
  });

/**
 * The file to upload as an emoji. A large still image is scaled to fit a 128 × 128 square,
 * centred on a transparent one and encoded as PNG; anything else is uploaded as it is.
 */
export async function prepareEmojiImage(file: File): Promise<EmojiImageFile> {
  const url = getImageFileUrl(file);
  try {
    const img = await loadImageElement(url);
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    const header = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer());

    if (!shouldShrinkEmoji(file.type, header, width, height)) {
      return {
        file,
        info: {
          w: width || undefined,
          h: height || undefined,
          mimetype: file.type,
          size: file.size,
        },
      };
    }

    const size = fitEmojiSize(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = EMOJI_MAX_SIDE;
    canvas.height = EMOJI_MAX_SIDE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Couldn’t draw the image');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      img,
      Math.round((EMOJI_MAX_SIDE - size.width) / 2),
      Math.round((EMOJI_MAX_SIDE - size.height) / 2),
      size.width,
      size.height
    );
    const blob = await canvasToBlob(canvas);
    const shrunk = new File([blob], `${getFileNameWithoutExt(file.name)}.png`, {
      type: 'image/png',
    });
    return {
      file: shrunk,
      info: { w: EMOJI_MAX_SIDE, h: EMOJI_MAX_SIDE, mimetype: 'image/png', size: shrunk.size },
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
