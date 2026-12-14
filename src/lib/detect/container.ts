/**
 * Minimal, dependency-free walkers for image containers. They pull out the
 * metadata payloads that matter for AI provenance: PNG text chunks (where
 * Stable Diffusion / ComfyUI / NovelAI / Midjourney write prompts), XMP packets,
 * EXIF blocks, JPEG comments and C2PA / JUMBF boxes.
 *
 * Each format parser yields findings; `parseContainer` folds them into one
 * `ContainerInfo`, so no parser mutates shared state.
 */

export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'gif' | 'heif' | 'avif' | 'tiff' | 'bmp' | 'unknown';

export interface TextChunk {
  keyword: string;
  text: string;
  chunk: string;
}

type PresenceFlag = 'hasExif' | 'hasC2pa' | 'hasIptc' | 'hasIcc';

export interface ContainerInfo extends Record<PresenceFlag, boolean> {
  format: ImageFormat;
  width?: number;
  height?: number;
  textChunks: TextChunk[];
  xmp: string[];
  comments: string[];
  /** Notable structural facts (e.g. JFIF header, chunk list). */
  notes: string[];
}

/** One fact read from a container. */
type Finding =
  | { kind: 'size'; width: number; height: number }
  | { kind: 'xmp'; text: string }
  | { kind: 'text'; chunk: TextChunk }
  | { kind: 'comment'; text: string }
  | { kind: 'present'; flag: PresenceFlag }
  | { kind: 'note'; text: string };

const latin1 = new TextDecoder('latin1');
const utf8 = new TextDecoder('utf-8');

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return latin1.decode(bytes.subarray(start, Math.min(bytes.length, start + length)));
}

function startsWith(bytes: Uint8Array, offset: number, prefix: string): boolean {
  if (offset + prefix.length > bytes.length) return false;
  for (let i = 0; i < prefix.length; i++) if (bytes[offset + i] !== prefix.charCodeAt(i)) return false;
  return true;
}

export function indexOfBytes(haystack: Uint8Array, needle: string, from = 0): number {
  const first = needle.charCodeAt(0);
  const last = haystack.length - needle.length;
  outer: for (let i = from; i <= last; i++) {
    if (haystack[i] !== first) continue;
    for (let j = 1; j < needle.length; j++) if (haystack[i + j] !== needle.charCodeAt(j)) continue outer;
    return i;
  }
  return -1;
}

export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

export function detectFormat(bytes: Uint8Array): ImageFormat {
  if (bytes[0] === 0xff && bytes[1] === JPEG.SOI) return 'jpeg';
  if (startsWith(bytes, 0, '\x89PNG\r\n\x1a\n')) return 'png';
  if (startsWith(bytes, 0, 'RIFF') && startsWith(bytes, 8, 'WEBP')) return 'webp';
  if (startsWith(bytes, 0, 'GIF8')) return 'gif';
  if (startsWith(bytes, 0, 'BM')) return 'bmp';
  if (startsWith(bytes, 0, 'II*\0') || startsWith(bytes, 0, 'MM\0*')) return 'tiff';
  if (startsWith(bytes, 4, 'ftyp')) {
    const brand = ascii(bytes, 8, 4);
    return brand === 'avif' || brand === 'avis' ? 'avif' : 'heif';
  }
  return 'unknown';
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ---------- PNG ----------

const PNG_SIGNATURE_LENGTH = 8;
/** Length field + type + CRC around each chunk's data. */
const PNG_CHUNK_OVERHEAD = 12;
const XMP_PNG_KEYWORD = 'XML:com.adobe.xmp';

interface PngChunk {
  type: string;
  data: Uint8Array;
}

/** PNG chunks in file order; stops at IEND or at a truncated chunk. */
function* pngChunks(bytes: Uint8Array): Generator<PngChunk> {
  const view = viewOf(bytes);
  let offset = PNG_SIGNATURE_LENGTH;
  while (offset + PNG_CHUNK_OVERHEAD <= bytes.length) {
    const type = ascii(bytes, offset + 4, 4);
    const start = offset + 8;
    const end = start + view.getUint32(offset);
    if (end > bytes.length) return;
    yield { type, data: bytes.subarray(start, end) };
    if (type === 'IEND') return;
    offset = end + 4; // CRC
  }
}

/** tEXt: keyword \0 latin-1 text. */
function readTextChunk(data: Uint8Array): TextChunk | undefined {
  const keywordEnd = data.indexOf(0);
  if (keywordEnd <= 0) return undefined;
  return { keyword: ascii(data, 0, keywordEnd), text: latin1.decode(data.subarray(keywordEnd + 1)), chunk: 'tEXt' };
}

/** zTXt: keyword \0 method deflated-text. */
async function readZtxtChunk(data: Uint8Array): Promise<TextChunk | undefined> {
  const keywordEnd = data.indexOf(0);
  if (keywordEnd <= 0) return undefined;
  const text = utf8.decode(await inflate(data.subarray(keywordEnd + 2)));
  return { keyword: ascii(data, 0, keywordEnd), text, chunk: 'zTXt' };
}

/** iTXt: keyword \0 compressed method language \0 translated-keyword \0 utf-8 text. */
async function readItxtChunk(data: Uint8Array): Promise<TextChunk | undefined> {
  const keywordEnd = data.indexOf(0);
  if (keywordEnd <= 0) return undefined;
  const compressed = data[keywordEnd + 1] === 1;
  const languageEnd = data.indexOf(0, keywordEnd + 3);
  const translatedEnd = data.indexOf(0, languageEnd + 1);
  const raw = data.subarray(translatedEnd + 1);
  const text = utf8.decode(compressed ? await inflate(raw) : raw);
  return { keyword: ascii(data, 0, keywordEnd), text, chunk: 'iTXt' };
}

const PNG_TEXT_READERS: Record<string, (data: Uint8Array) => Promise<TextChunk | undefined> | TextChunk | undefined> = {
  tEXt: readTextChunk,
  zTXt: readZtxtChunk,
  iTXt: readItxtChunk,
};

const PNG_PRESENCE_CHUNKS: Record<string, PresenceFlag> = { eXIf: 'hasExif', iCCP: 'hasIcc', caBX: 'hasC2pa' };

async function readPngChunk({ type, data }: PngChunk): Promise<Finding | undefined> {
  const flag = PNG_PRESENCE_CHUNKS[type];
  if (flag) return { kind: 'present', flag };
  if (type === 'IHDR' && data.length >= 8) {
    const view = viewOf(data);
    return { kind: 'size', width: view.getUint32(0), height: view.getUint32(4) };
  }
  const text = await PNG_TEXT_READERS[type]?.(data);
  if (!text) return undefined;
  return text.keyword === XMP_PNG_KEYWORD ? { kind: 'xmp', text: text.text } : { kind: 'text', chunk: text };
}

async function* parsePng(bytes: Uint8Array): AsyncGenerator<Finding> {
  const seen = new Set<string>();
  for (const chunk of pngChunks(bytes)) {
    seen.add(chunk.type);
    try {
      const finding = await readPngChunk(chunk);
      if (finding) yield finding;
    } catch {
      yield { kind: 'note', text: `Could not decode PNG ${chunk.type} chunk` };
    }
  }
  yield { kind: 'note', text: `PNG chunks: ${[...seen].join(', ')}` };
}

// ---------- JPEG ----------

/** JPEG marker codes (the byte after 0xFF). */
const JPEG = {
  SOI: 0xd8,
  EOI: 0xd9,
  SOS: 0xda,
  TEM: 0x01,
  APP0: 0xe0,
  APP1: 0xe1,
  APP2: 0xe2,
  APP11: 0xeb,
  APP13: 0xed,
  COM: 0xfe,
  FILL: 0xff,
} as const;

interface JpegSegment {
  marker: number;
  /** Segment length field (includes its own 2 bytes). */
  length: number;
  data: Uint8Array;
}

/** SOI, TEM and the restart markers RST0–RST7 have no length field. */
const isStandaloneMarker = (marker: number) =>
  marker === JPEG.SOI || marker === JPEG.TEM || (marker >= 0xd0 && marker <= 0xd7);
/** Start-of-frame markers (SOF0–SOF15 except DHT, JPG and DAC) carry the image size. */
const isStartOfFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
const MIN_FRAME_HEADER = 7;

/** JPEG marker segments up to the start of scan (image data follows, no more metadata). */
function* jpegSegments(bytes: Uint8Array): Generator<JpegSegment> {
  const view = viewOf(bytes);
  let offset = 2;
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1]!;
    if (marker === JPEG.FILL) {
      offset++;
      continue;
    }
    if (isStandaloneMarker(marker)) {
      offset += 2;
      continue;
    }
    if (marker === JPEG.EOI) return;
    const length = view.getUint16(offset + 2);
    const end = offset + 2 + length;
    if (end > bytes.length) return;
    yield { marker, length, data: bytes.subarray(offset + 4, end) };
    if (marker === JPEG.SOS) return;
    offset = end;
  }
}

const XMP_SIGNATURE = 'http://ns.adobe.com/xap/1.0/\0';
const EXTENDED_XMP_SIGNATURE = 'http://ns.adobe.com/xmp/extension/\0';
// signature + 32-byte GUID + 4-byte full length + 4-byte offset
const EXTENDED_XMP_HEADER = EXTENDED_XMP_SIGNATURE.length + 32 + 8;

function readApp1(data: Uint8Array): Finding | undefined {
  if (startsWith(data, 0, 'Exif\0')) return { kind: 'present', flag: 'hasExif' };
  if (startsWith(data, 0, XMP_SIGNATURE))
    return { kind: 'xmp', text: utf8.decode(data.subarray(XMP_SIGNATURE.length)) };
  return undefined;
}

function readFrameSize(data: Uint8Array): Finding {
  const view = viewOf(data);
  return { kind: 'size', height: view.getUint16(1), width: view.getUint16(3) };
}

function readJpegSegment({ marker, length, data }: JpegSegment): Finding | undefined {
  if (marker === JPEG.APP0 && startsWith(data, 0, 'JFIF')) return { kind: 'note', text: 'JFIF header' };
  if (marker === JPEG.APP1) return readApp1(data);
  if (marker === JPEG.APP2 && startsWith(data, 0, 'ICC_PROFILE')) return { kind: 'present', flag: 'hasIcc' };
  if (marker === JPEG.APP11 && indexOfBytes(data, 'c2pa') >= 0) return { kind: 'present', flag: 'hasC2pa' };
  if (marker === JPEG.APP13 && startsWith(data, 0, 'Photoshop 3.0')) return { kind: 'present', flag: 'hasIptc' };
  if (marker === JPEG.COM) return { kind: 'comment', text: utf8.decode(data).replace(/\0+$/, '') };
  if (isStartOfFrame(marker) && length >= MIN_FRAME_HEADER) return readFrameSize(data);
  return undefined;
}

const isExtendedXmp = ({ marker, data }: JpegSegment) =>
  marker === JPEG.APP1 && startsWith(data, 0, EXTENDED_XMP_SIGNATURE);

function* parseJpeg(bytes: Uint8Array): Generator<Finding> {
  const extendedXmp: Uint8Array[] = [];
  for (const segment of jpegSegments(bytes)) {
    if (isExtendedXmp(segment)) extendedXmp.push(segment.data.subarray(EXTENDED_XMP_HEADER));
    const finding = readJpegSegment(segment);
    if (finding) yield finding;
  }
  if (extendedXmp.length) yield { kind: 'xmp', text: utf8.decode(concatBytes(extendedXmp)) };
}

// ---------- WebP ----------

const RIFF_HEADER_LENGTH = 12;
const RIFF_CHUNK_HEADER = 8;
const VP8_DIMENSION_MASK = 0x3fff;
const VP8L_HEIGHT_SHIFT = 14;

const uint24 = (data: Uint8Array, offset: number) =>
  data[offset]! | (data[offset + 1]! << 8) | (data[offset + 2]! << 16);

/** Canvas size of the extended (VP8X), lossy (VP8) and lossless (VP8L) formats. */
const WEBP_SIZE_READERS: Record<string, { minLength: number; read: (data: Uint8Array) => Finding }> = {
  VP8X: { minLength: 10, read: (data) => ({ kind: 'size', width: 1 + uint24(data, 4), height: 1 + uint24(data, 7) }) },
  'VP8 ': {
    minLength: 10,
    read: (data) => ({
      kind: 'size',
      width: viewOf(data).getUint16(6, true) & VP8_DIMENSION_MASK,
      height: viewOf(data).getUint16(8, true) & VP8_DIMENSION_MASK,
    }),
  },
  VP8L: {
    minLength: 5,
    read: (data) => {
      const bits = viewOf(data).getUint32(1, true);
      return {
        kind: 'size',
        width: (bits & VP8_DIMENSION_MASK) + 1,
        height: ((bits >> VP8L_HEIGHT_SHIFT) & VP8_DIMENSION_MASK) + 1,
      };
    },
  },
};

const WEBP_PRESENCE_CHUNKS: Record<string, PresenceFlag> = { EXIF: 'hasExif', ICCP: 'hasIcc', C2PA: 'hasC2pa' };

function readWebpChunk(type: string, data: Uint8Array): Finding | undefined {
  const flag = WEBP_PRESENCE_CHUNKS[type];
  if (flag) return { kind: 'present', flag };
  if (type === 'XMP ') return { kind: 'xmp', text: utf8.decode(data) };
  const size = WEBP_SIZE_READERS[type];
  return size && data.length >= size.minLength ? size.read(data) : undefined;
}

function* parseWebp(bytes: Uint8Array): Generator<Finding> {
  const view = viewOf(bytes);
  const seen: string[] = [];
  let offset = RIFF_HEADER_LENGTH;
  while (offset + RIFF_CHUNK_HEADER <= bytes.length) {
    const type = ascii(bytes, offset, 4);
    const length = view.getUint32(offset + 4, true);
    const start = offset + RIFF_CHUNK_HEADER;
    const end = start + length;
    if (end > bytes.length) break;
    seen.push(type.trim());
    const finding = readWebpChunk(type, bytes.subarray(start, end));
    if (finding) yield finding;
    offset = end + (length % 2); // chunks are padded to even length
  }
  yield { kind: 'note', text: `WebP chunks: ${seen.join(', ')}` };
}

// ---------- Any format ----------

const XMP_OPEN = '<x:xmpmeta';
const XMP_CLOSE = '</x:xmpmeta>';

function* rawXmpPackets(bytes: Uint8Array): Generator<Finding> {
  let from = 0;
  while (true) {
    const start = indexOfBytes(bytes, XMP_OPEN, from);
    if (start < 0) return;
    const close = indexOfBytes(bytes, XMP_CLOSE, start);
    if (close < 0) return;
    from = close + XMP_CLOSE.length;
    yield { kind: 'xmp', text: utf8.decode(bytes.subarray(start, from)) };
  }
}

const hasJumbfC2pa = (bytes: Uint8Array) => {
  const jumbf = indexOfBytes(bytes, 'jumb');
  return jumbf >= 0 && indexOfBytes(bytes, 'c2pa', jumbf) >= 0;
};

/** Fallback for any format: raw XMP packets and JUMBF/C2PA boxes the format parser did not find. */
function* genericFindings(bytes: Uint8Array, found: ContainerInfo): Generator<Finding> {
  if (found.xmp.length === 0) yield* rawXmpPackets(bytes);
  if (!found.hasC2pa && hasJumbfC2pa(bytes)) yield { kind: 'present', flag: 'hasC2pa' };
}

// ---------- Assembly ----------

function emptyInfo(format: ImageFormat): ContainerInfo {
  return {
    format,
    textChunks: [],
    xmp: [],
    comments: [],
    hasExif: false,
    hasC2pa: false,
    hasIptc: false,
    hasIcc: false,
    notes: [],
  };
}

function withFinding(info: ContainerInfo, finding: Finding): ContainerInfo {
  switch (finding.kind) {
    case 'size':
      return { ...info, width: finding.width, height: finding.height };
    case 'xmp':
      return { ...info, xmp: [...info.xmp, finding.text] };
    case 'text':
      return { ...info, textChunks: [...info.textChunks, finding.chunk] };
    case 'comment':
      return { ...info, comments: [...info.comments, finding.text] };
    case 'present':
      return { ...info, [finding.flag]: true };
    case 'note':
      return { ...info, notes: [...info.notes, finding.text] };
  }
}

const FORMAT_PARSERS: Partial<Record<ImageFormat, (bytes: Uint8Array) => AsyncIterable<Finding> | Iterable<Finding>>> =
  { png: parsePng, jpeg: parseJpeg, webp: parseWebp };

async function collectFindings(
  info: ContainerInfo,
  findings: AsyncIterable<Finding> | Iterable<Finding>
): Promise<ContainerInfo> {
  let result = info;
  try {
    for await (const finding of findings) result = withFinding(result, finding);
  } catch (error) {
    result = withFinding(result, { kind: 'note', text: `Container parse error: ${(error as Error).message}` });
  }
  return result;
}

export async function parseContainer(input: ArrayBuffer | Uint8Array): Promise<ContainerInfo> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const format = detectFormat(bytes);
  const parse = FORMAT_PARSERS[format];
  const parsed = parse ? await collectFindings(emptyInfo(format), parse(bytes)) : emptyInfo(format);
  return collectFindings(parsed, genericFindings(bytes, parsed));
}
