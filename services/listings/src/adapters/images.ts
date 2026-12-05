// Photo renditions with sharp (CR-014 step 4, S4-7, brief §32.6): orientation applied, resized to 1,600 px on the long
// side (never enlarged), JPEG, and every metadata block dropped (sharp keeps none unless asked), so EXIF and the GPS
// position never leave listings. A 400 px thumbnail is made the same way. HEIC needs a decoder the prebuilt sharp
// does not carry; such files fail here with a clear message and staff upload a JPG instead.
import sharp from 'sharp';
import type { ImageProcessor } from '../application/ports.js';

export const MAIN_PX = 1600;
export const THUMB_PX = 400;

async function render(bytes: Uint8Array, px: number) {
  const { data, info } = await sharp(bytes, { failOn: 'error' })
    .rotate()
    .resize({ width: px, height: px, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  return { bytes: new Uint8Array(data), width: info.width, height: info.height };
}

export const sharpProcessor: ImageProcessor = {
  async sanitise(bytes) {
    let main;
    try {
      main = await render(bytes, MAIN_PX);
    } catch (err) {
      throw new Error(`unsupported image (send JPG, PNG or WebP): ${(err as Error).message}`, { cause: err });
    }
    const thumb = await render(bytes, THUMB_PX);
    return { ...main, contentType: 'image/jpeg', ext: 'jpg', thumb };
  },
};
