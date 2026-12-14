import { describe, expect, test } from 'bun:test';
import { concatBytes, detectFormat, indexOfBytes, parseContainer } from '@/lib/detect/container';
import { fixture, makeJpeg, makePng } from '../../helpers';

const bytes = (...values: (number | string)[]) =>
  concatBytes(values.map((v) => (typeof v === 'string' ? new TextEncoder().encode(v) : new Uint8Array([v]))));

describe('detectFormat', () => {
  test.each([
    ['jpeg', bytes(0xff, 0xd8, 0xff, 0xe0)],
    ['png', bytes(0x89, 'PNG\r\n', 0x1a, '\n')],
    ['gif', bytes('GIF89a')],
    ['webp', bytes('RIFF', 0, 0, 0, 0, 'WEBP')],
    ['bmp', bytes('BM')],
    ['tiff', bytes('II*', 0)],
    ['tiff', bytes('MM', 0, '*')],
    ['avif', bytes(0, 0, 0, 0x1c, 'ftypavif')],
    ['heif', bytes(0, 0, 0, 0x1c, 'ftypheic')],
    ['unknown', bytes('hello world')],
    ['unknown', new Uint8Array()],
  ])('%s', (format, input) => {
    expect(detectFormat(input)).toBe(format as ReturnType<typeof detectFormat>);
  });
});

describe('byte helpers', () => {
  test('indexOfBytes finds ASCII needles from an offset', () => {
    const hay = bytes('abc-c2pa-c2pa');
    expect(indexOfBytes(hay, 'c2pa')).toBe(4);
    expect(indexOfBytes(hay, 'c2pa', 5)).toBe(9);
    expect(indexOfBytes(hay, 'jumb')).toBe(-1);
  });

  test('concatBytes joins in order', () => {
    expect([...concatBytes([bytes(1, 2), new Uint8Array(), bytes(3)])]).toEqual([1, 2, 3]);
  });
});

describe('parseContainer', () => {
  test('reads XMP from a PNG iTXt chunk instead of listing it as text', async () => {
    const png = makePng(10, 20, [{ type: 'iTXt', keyword: 'XML:com.adobe.xmp', text: '<x:xmpmeta/>' }]);
    const info = await parseContainer(png);
    expect(info.xmp).toEqual(['<x:xmpmeta/>']);
    expect(info.textChunks).toEqual([]);
  });

  test('decodes compressed iTXt', async () => {
    const png = makePng(1, 1, [{ type: 'iTXt', keyword: 'prompt', text: 'zipped ✓', compressed: true }]);
    expect((await parseContainer(png)).textChunks).toEqual([{ keyword: 'prompt', text: 'zipped ✓', chunk: 'iTXt' }]);
  });

  test('joins extended XMP segments of a JPEG', async () => {
    const header = (part: string) =>
      concatBytes([bytes('http://ns.adobe.com/xmp/extension/', 0), new Uint8Array(32 + 8), bytes(part)]);
    const app1 = (data: Uint8Array) =>
      concatBytes([bytes(0xff, 0xe1, (data.length + 2) >> 8, (data.length + 2) & 0xff), data]);
    const base = makeJpeg({});
    const jpeg = concatBytes([
      base.subarray(0, 2),
      app1(header('<part1/>')),
      app1(header('<part2/>')),
      base.subarray(2),
    ]);
    expect((await parseContainer(jpeg)).xmp).toEqual(['<part1/><part2/>']);
  });

  test.each(['a1111-parameters.png', 'camera-exif.jpg', 'iptc-ai-system.webp'])(
    'survives truncation at any point: %s',
    async (name) => {
      const full = await fixture(name);
      for (let cut = 0; cut < full.length; cut += Math.max(1, Math.floor(full.length / 40))) {
        const info = await parseContainer(full.subarray(0, cut));
        expect(info.format).toBeDefined();
      }
    }
  );

  test('reads WebP canvas size and XMP', async () => {
    const info = await parseContainer(await fixture('iptc-ai-system.webp'));
    expect(info.format).toBe('webp');
    expect([info.width, info.height]).toEqual([768, 768]);
    expect(info.xmp.join('')).toContain('AISystemUsed');
  });

  test('flags EXIF and reads SOF size in a JPEG', async () => {
    const info = await parseContainer(await fixture('camera-exif.jpg'));
    expect(info).toMatchObject({ format: 'jpeg', width: 600, height: 400, hasExif: true });
  });

  test('accepts an ArrayBuffer', async () => {
    const png = makePng(3, 4, []);
    const info = await parseContainer(png.slice().buffer);
    expect([info.width, info.height]).toEqual([3, 4]);
  });
});
