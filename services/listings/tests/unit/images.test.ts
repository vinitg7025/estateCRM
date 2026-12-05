// CR-014 step 4 (T130 server side, brief §32.6): renditions are at most 1,600 px, a 400 px thumbnail exists, and no
// EXIF or GPS survives.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { sharpProcessor } from '../../src/adapters/images.js';

describe('sharp renditions', () => {
  it('resizes to 1,600 px, makes a 400 px thumbnail and drops EXIF and GPS', async () => {
    const input = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#88aacc' } })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Make: 'TestCam' }, IFD3: { GPSLatitudeRef: 'N' } } })
      .toBuffer();
    expect((await sharp(input).metadata()).exif).toBeTruthy();
    const out = await sharpProcessor.sanitise(new Uint8Array(input));
    expect([out.width, out.height]).toEqual([1600, 1067]);
    expect(out.contentType).toBe('image/jpeg');
    const meta = await sharp(Buffer.from(out.bytes)).metadata();
    expect(meta.exif).toBeUndefined();
    expect(out.thumb?.width).toBe(400);
  });

  it('a small photo is never enlarged; an unreadable file is refused with a clear message', async () => {
    const small = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#fff' } }).png().toBuffer();
    expect((await sharpProcessor.sanitise(new Uint8Array(small))).width).toBe(600);
    await expect(sharpProcessor.sanitise(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow(/send JPG, PNG or WebP/);
  });
});
