/**
 * Writes small, realistic image fixtures to tests/fixtures/. Each one mimics
 * the metadata a real tool writes; the pixels are a plain gradient, which
 * keeps the files tiny.
 *
 *   bun run fixtures
 *
 * The files are committed: rerun this only when adding or changing a fixture,
 * and keep tests/fixtures/README.md in step.
 */
import path from 'node:path';
import sharp from 'sharp';
import { concatBytes } from '../src/lib/detect/container';

const OUT = path.join(import.meta.dir, '..', 'tests', 'fixtures');
const enc = new TextEncoder();

// ---------- PNG text chunks (sharp cannot write them) ----------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeAndData = concatBytes([enc.encode(type), data]);
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(typeAndData, 4);
  dv.setUint32(8 + data.length, crc32(typeAndData));
  return out;
}

type PngText = { type: 'tEXt' | 'iTXt'; keyword: string; text: string };

function textChunk({ type, keyword, text }: PngText): Uint8Array {
  const key = enc.encode(keyword);
  // iTXt: keyword \0 compression-flag compression-method language \0 translated-keyword \0 text
  const header = type === 'tEXt' ? [0] : [0, 0, 0, 0, 0];
  return pngChunk(type, concatBytes([key, new Uint8Array(header), enc.encode(text)]));
}

/** Inserts text chunks right after IHDR (8-byte signature + 25-byte IHDR chunk). */
function withPngText(png: Uint8Array, chunks: PngText[]): Uint8Array {
  const afterIhdr = 8 + 25;
  return concatBytes([png.subarray(0, afterIhdr), ...chunks.map(textChunk), png.subarray(afterIhdr)]);
}

// ---------- Images ----------

function gradient(width: number, height: number) {
  return sharp({
    create: { width, height, channels: 3, background: { r: 64, g: 96, b: 160 } },
  }).composite([
    {
      input: Buffer.from(
        `<svg width="${width}" height="${height}"><defs><linearGradient id="g"><stop offset="0" stop-color="#203040"/><stop offset="1" stop-color="#c08040"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`
      ),
    },
  ]);
}

const pngOf = async (width: number, height: number) =>
  new Uint8Array(await gradient(width, height).png({ compressionLevel: 9, palette: true }).toBuffer());

function xmpPacket(attributes: string, body = ''): string {
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"
    xmlns:TC260="http://www.tc260.org.cn/ns/AIGC/1.0/"
    ${attributes}>${body}</rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

const A1111_PARAMETERS = `a lighthouse on a cliff at sunset, oil painting
Negative prompt: blurry, lowres
Steps: 30, Sampler: DPM++ 2M Karras, CFG scale: 7, Seed: 1234567890, Size: 1024x1024, Model hash: 31e35c80fc, Model: sd_xl_base_1.0, Version: v1.10.1`;

const COMFYUI_PROMPT = JSON.stringify({
  '3': { class_type: 'KSampler', inputs: { seed: 42, steps: 20, cfg: 8, sampler_name: 'euler' } },
  '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'flux1-dev.safetensors' } },
  '6': { class_type: 'CLIPTextEncode', inputs: { text: 'a red fox in the snow' } },
});

const fixtures: Record<string, () => Promise<Uint8Array>> = {
  /** AUTOMATIC1111 "parameters" tEXt chunk at a default SDXL size. */
  'a1111-parameters.png': async () =>
    withPngText(await pngOf(1024, 1024), [{ type: 'tEXt', keyword: 'parameters', text: A1111_PARAMETERS }]),

  /** ComfyUI API graph in an iTXt "prompt" chunk. */
  'comfyui-prompt.png': async () =>
    withPngText(await pngOf(832, 1216), [{ type: 'iTXt', keyword: 'prompt', text: COMFYUI_PROMPT }]),

  /** Midjourney writes the prompt and a Job ID to the PNG Description. */
  'midjourney-description.png': async () =>
    withPngText(await pngOf(1456, 816), [
      {
        type: 'iTXt',
        keyword: 'Description',
        text: 'a misty forest at dawn --ar 16:9 --v 6.1 Job ID: 1b2c3d4e-0000-4000-8000-123456789abc',
      },
    ]),

  /** China's implicit AIGC label in a PNG text chunk (GB 45438-2025). */
  'aigc-label.png': async () =>
    withPngText(await pngOf(640, 640), [
      {
        type: 'tEXt',
        keyword: 'AIGC',
        text: '{"Label":"1","ContentProducer":"001191110108MA01KP2T5U00000","ProduceID":"demo-123"}',
      },
    ]),

  /** Adobe Firefly export: IPTC digital source type in XMP. */
  'firefly-xmp.jpg': async () =>
    new Uint8Array(
      await gradient(1024, 1024)
        .jpeg({ quality: 40 })
        .withXmp(
          xmpPacket(
            'xmp:CreatorTool="Adobe Firefly" Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"'
          )
        )
        .toBuffer()
    ),

  /** IPTC 2025 "AI System Used" and prompt properties, in a WebP. */
  'iptc-ai-system.webp': async () =>
    new Uint8Array(
      await gradient(768, 768)
        .webp({ quality: 40 })
        .withXmp(
          xmpPacket(
            'Iptc4xmpExt:AISystemUsed="Imagen 4" Iptc4xmpExt:AIPromptInformation="a watercolor map of an imaginary island"'
          )
        )
        .toBuffer()
    ),

  /** A camera JPEG with full exposure data and capture time. */
  'camera-exif.jpg': async () =>
    new Uint8Array(
      await gradient(600, 400)
        .jpeg({ quality: 40 })
        .withExif({
          IFD0: { Make: 'Canon', Model: 'Canon EOS R5', Software: 'Firmware Version 1.8.1' },
          IFD2: {
            ExposureTime: '1/250',
            FNumber: '28/10',
            ISOSpeedRatings: '200',
            FocalLength: '50/1',
            DateTimeOriginal: '2024:06:01 18:42:11',
          },
        })
        .toBuffer()
    ),

  /** A photo saved by an editor: editing software is not evidence of AI. */
  'photoshop-edit.jpg': async () =>
    new Uint8Array(
      await gradient(800, 600)
        .jpeg({ quality: 40 })
        .withExif({ IFD0: { Software: 'Adobe Photoshop 25.0 (Macintosh)' } })
        .toBuffer()
    ),

  /** A1111 saves JPEGs with the parameters in EXIF UserComment. */
  'a1111-usercomment.jpg': async () =>
    new Uint8Array(
      await gradient(512, 768)
        .jpeg({ quality: 40 })
        .withExif({ IFD2: { UserComment: A1111_PARAMETERS } })
        .toBuffer()
    ),

  /** No metadata at all, as after a social-media re-upload or a screenshot. */
  'stripped.png': () => pngOf(390, 844),
};

for (const [name, make] of Object.entries(fixtures)) {
  const bytes = await make();
  await Bun.write(path.join(OUT, name), bytes);
  console.info(`${name.padEnd(28)} ${(bytes.length / 1024).toFixed(1)} KB`);
}

// A camera JPEG cut off mid-file: parsers must not throw.
const camera = await Bun.file(path.join(OUT, 'camera-exif.jpg')).bytes();
await Bun.write(path.join(OUT, 'truncated.jpg'), camera.subarray(0, Math.floor(camera.length / 3)));
console.info('truncated.jpg');
