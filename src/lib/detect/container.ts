/**
 * Minimal, dependency-free walkers for image containers. They pull out the
 * metadata payloads that matter for AI provenance: PNG text chunks (where
 * Stable Diffusion / ComfyUI / NovelAI / Midjourney write prompts), XMP packets,
 * EXIF blocks, JPEG comments and C2PA / JUMBF boxes.
 */

export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'gif' | 'heif' | 'avif' | 'tiff' | 'bmp' | 'unknown';

export interface TextChunk {
  keyword: string;
  text: string;
  chunk: string;
}

export interface ContainerInfo {
  format: ImageFormat;
  width?: number;
  height?: number;
  textChunks: TextChunk[];
  xmp: string[];
  comments: string[];
  hasExif: boolean;
  hasC2pa: boolean;
  hasIptc: boolean;
  hasIcc: boolean;
  /** Notable structural facts (e.g. JFIF header, chunk list). */
  notes: string[];
}

const latin1 = new TextDecoder('latin1');
const utf8 = new TextDecoder('utf-8');

function ascii(b: Uint8Array, start: number, len: number): string {
  return latin1.decode(b.subarray(start, Math.min(b.length, start + len)));
}

function startsWith(b: Uint8Array, offset: number, s: string): boolean {
  if (offset + s.length > b.length) return false;
  for (let i = 0; i < s.length; i++) if (b[offset + i] !== s.charCodeAt(i)) return false;
  return true;
}

export function indexOfBytes(hay: Uint8Array, needle: string, from = 0): number {
  const n0 = needle.charCodeAt(0);
  const last = hay.length - needle.length;
  outer: for (let i = from; i <= last; i++) {
    if (hay[i] !== n0) continue;
    for (let j = 1; j < needle.length; j++) if (hay[i + j] !== needle.charCodeAt(j)) continue outer;
    return i;
  }
  return -1;
}

export function detectFormat(b: Uint8Array): ImageFormat {
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
  if (startsWith(b, 0, '\x89PNG\r\n\x1a\n')) return 'png';
  if (startsWith(b, 0, 'RIFF') && startsWith(b, 8, 'WEBP')) return 'webp';
  if (startsWith(b, 0, 'GIF8')) return 'gif';
  if (startsWith(b, 0, 'BM')) return 'bmp';
  if (startsWith(b, 0, 'II*\0') || startsWith(b, 0, 'MM\0*')) return 'tiff';
  if (startsWith(b, 4, 'ftyp')) {
    const brand = ascii(b, 8, 4);
    if (brand === 'avif' || brand === 'avis') return 'avif';
    return 'heif';
  }
  return 'unknown';
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

interface PngChunk {
  type: string;
  data: Uint8Array;
}

/** PNG chunks in file order; stops at IEND or at a truncated chunk. */
function* pngChunks(b: Uint8Array): Generator<PngChunk> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let o = 8;
  while (o + 12 <= b.length) {
    const len = dv.getUint32(o);
    const type = ascii(b, o + 4, 4);
    const start = o + 8;
    const end = start + len;
    if (end > b.length) return;
    yield { type, data: b.subarray(start, end) };
    if (type === 'IEND') return;
    o = end + 4; // skip CRC
  }
}

/** tEXt: keyword \0 latin-1 text. */
function readTextChunk(data: Uint8Array): TextChunk | undefined {
  const z = data.indexOf(0);
  if (z <= 0) return undefined;
  return { keyword: ascii(data, 0, z), text: latin1.decode(data.subarray(z + 1)), chunk: 'tEXt' };
}

/** zTXt: keyword \0 method deflated-text. */
async function readZtxtChunk(data: Uint8Array): Promise<TextChunk | undefined> {
  const z = data.indexOf(0);
  if (z <= 0) return undefined;
  return { keyword: ascii(data, 0, z), text: utf8.decode(await inflate(data.subarray(z + 2))), chunk: 'zTXt' };
}

/** iTXt: keyword \0 compressed method language \0 translated-keyword \0 utf-8 text. */
async function readItxtChunk(data: Uint8Array): Promise<TextChunk | undefined> {
  const z = data.indexOf(0);
  if (z <= 0) return undefined;
  const compressed = data[z + 1] === 1;
  const languageEnd = data.indexOf(0, z + 3);
  const translatedEnd = data.indexOf(0, languageEnd + 1);
  const raw = data.subarray(translatedEnd + 1);
  const text = utf8.decode(compressed ? await inflate(raw) : raw);
  return { keyword: ascii(data, 0, z), text, chunk: 'iTXt' };
}

const PNG_FLAG_CHUNKS: Record<string, 'hasExif' | 'hasIcc' | 'hasC2pa'> = {
  eXIf: 'hasExif',
  iCCP: 'hasIcc',
  caBX: 'hasC2pa',
};

async function readPngText(chunk: PngChunk): Promise<TextChunk | undefined> {
  if (chunk.type === 'tEXt') return readTextChunk(chunk.data);
  if (chunk.type === 'zTXt') return readZtxtChunk(chunk.data);
  if (chunk.type === 'iTXt') return readItxtChunk(chunk.data);
  return undefined;
}

async function readPngChunk(chunk: PngChunk, info: ContainerInfo) {
  const flag = PNG_FLAG_CHUNKS[chunk.type];
  if (flag) {
    info[flag] = true;
    return;
  }
  if (chunk.type === 'IHDR' && chunk.data.length >= 8) {
    const dv = new DataView(chunk.data.buffer, chunk.data.byteOffset, chunk.data.byteLength);
    info.width = dv.getUint32(0);
    info.height = dv.getUint32(4);
    return;
  }
  const text = await readPngText(chunk);
  if (!text) return;
  if (text.keyword === 'XML:com.adobe.xmp') info.xmp.push(text.text);
  else info.textChunks.push(text);
}

async function parsePng(b: Uint8Array, info: ContainerInfo) {
  const seen = new Set<string>();
  for (const chunk of pngChunks(b)) {
    seen.add(chunk.type);
    try {
      await readPngChunk(chunk, info);
    } catch {
      info.notes.push(`Could not decode PNG ${chunk.type} chunk`);
    }
  }
  info.notes.push(`PNG chunks: ${[...seen].join(', ')}`);
}

interface JpegSegment {
  marker: number;
  /** Segment length field (includes its own 2 bytes). */
  length: number;
  data: Uint8Array;
}

const isStandaloneMarker = (m: number) => m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7);
/** Start-of-frame markers (SOF0–SOF15 except DHT, JPG and DAC) carry the image size. */
const isStartOfFrame = (m: number) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

/** JPEG marker segments up to the start of scan (image data follows, no more metadata). */
function* jpegSegments(b: Uint8Array): Generator<JpegSegment> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let o = 2;
  while (o + 4 <= b.length && b[o] === 0xff) {
    const marker = b[o + 1]!;
    if (marker === 0xff) {
      o++; // fill byte
      continue;
    }
    if (isStandaloneMarker(marker)) {
      o += 2;
      continue;
    }
    if (marker === 0xd9) return;
    const length = dv.getUint16(o + 2);
    const end = o + 2 + length;
    if (end > b.length) return;
    yield { marker, length, data: b.subarray(o + 4, end) };
    if (marker === 0xda) return;
    o = end;
  }
}

const XMP_SIGNATURE = 'http://ns.adobe.com/xap/1.0/\0';
const EXTENDED_XMP_SIGNATURE = 'http://ns.adobe.com/xmp/extension/\0';
// signature + 32-byte GUID + 4-byte full length + 4-byte offset
const EXTENDED_XMP_HEADER = EXTENDED_XMP_SIGNATURE.length + 32 + 8;

function readApp1(seg: Uint8Array, info: ContainerInfo, extendedXmp: Uint8Array[]) {
  if (startsWith(seg, 0, 'Exif\0')) info.hasExif = true;
  else if (startsWith(seg, 0, XMP_SIGNATURE)) info.xmp.push(utf8.decode(seg.subarray(XMP_SIGNATURE.length)));
  else if (startsWith(seg, 0, EXTENDED_XMP_SIGNATURE)) extendedXmp.push(seg.subarray(EXTENDED_XMP_HEADER));
}

function readJpegSegment({ marker, length, data }: JpegSegment, info: ContainerInfo, extendedXmp: Uint8Array[]) {
  if (marker === 0xe0 && startsWith(data, 0, 'JFIF')) info.notes.push('JFIF header');
  else if (marker === 0xe1) readApp1(data, info, extendedXmp);
  else if (marker === 0xe2 && startsWith(data, 0, 'ICC_PROFILE')) info.hasIcc = true;
  else if (marker === 0xeb && indexOfBytes(data, 'c2pa') >= 0) info.hasC2pa = true;
  else if (marker === 0xed && startsWith(data, 0, 'Photoshop 3.0')) info.hasIptc = true;
  else if (marker === 0xfe) info.comments.push(utf8.decode(data).replace(/\0+$/, ''));
  else if (isStartOfFrame(marker) && length >= 7) {
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    info.height = dv.getUint16(1);
    info.width = dv.getUint16(3);
  }
}

export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

function parseJpeg(b: Uint8Array, info: ContainerInfo) {
  const extendedXmp: Uint8Array[] = [];
  for (const segment of jpegSegments(b)) readJpegSegment(segment, info, extendedXmp);
  if (extendedXmp.length) info.xmp.push(utf8.decode(concatBytes(extendedXmp)));
}

function parseWebp(b: Uint8Array, info: ContainerInfo) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let o = 12;
  const seen: string[] = [];
  while (o + 8 <= b.length) {
    const type = ascii(b, o, 4);
    const len = dv.getUint32(o + 4, true);
    const start = o + 8;
    const end = start + len;
    if (end > b.length) break;
    seen.push(type.trim());
    const data = b.subarray(start, end);
    if (type === 'EXIF') info.hasExif = true;
    else if (type === 'XMP ') info.xmp.push(utf8.decode(data));
    else if (type === 'ICCP') info.hasIcc = true;
    else if (type === 'C2PA') info.hasC2pa = true;
    else if (type === 'VP8X' && len >= 10) {
      info.width = 1 + (data[4]! | (data[5]! << 8) | (data[6]! << 16));
      info.height = 1 + (data[7]! | (data[8]! << 8) | (data[9]! << 16));
    } else if (type === 'VP8 ' && len >= 10) {
      info.width = dv.getUint16(start + 6, true) & 0x3fff;
      info.height = dv.getUint16(start + 8, true) & 0x3fff;
    } else if (type === 'VP8L' && len >= 5) {
      const bits = dv.getUint32(start + 1, true);
      info.width = (bits & 0x3fff) + 1;
      info.height = ((bits >> 14) & 0x3fff) + 1;
    }
    o = end + (len & 1);
  }
  info.notes.push(`WebP chunks: ${seen.join(', ')}`);
}

/** Fallback for any format: look for raw XMP packets and JUMBF/C2PA boxes in the bytes. */
function scanGeneric(b: Uint8Array, info: ContainerInfo) {
  if (info.xmp.length === 0) {
    let from = 0;
    while (true) {
      const s = indexOfBytes(b, '<x:xmpmeta', from);
      if (s < 0) break;
      const e = indexOfBytes(b, '</x:xmpmeta>', s);
      if (e < 0) break;
      info.xmp.push(utf8.decode(b.subarray(s, e + 12)));
      from = e + 12;
    }
  }
  if (!info.hasC2pa) {
    const j = indexOfBytes(b, 'jumb');
    if (j >= 0 && indexOfBytes(b, 'c2pa', j) >= 0) info.hasC2pa = true;
  }
}

export async function parseContainer(input: ArrayBuffer | Uint8Array): Promise<ContainerInfo> {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const info: ContainerInfo = {
    format: detectFormat(b),
    textChunks: [],
    xmp: [],
    comments: [],
    hasExif: false,
    hasC2pa: false,
    hasIptc: false,
    hasIcc: false,
    notes: [],
  };
  try {
    if (info.format === 'png') await parsePng(b, info);
    else if (info.format === 'jpeg') parseJpeg(b, info);
    else if (info.format === 'webp') parseWebp(b, info);
  } catch (e) {
    info.notes.push(`Container parse error: ${(e as Error).message}`);
  }
  scanGeneric(b, info);
  return info;
}
