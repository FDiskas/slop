import exifr from 'exifr';

export type ExifRecord = Record<string, unknown>;

/** exifr output with `mergeOutput: false`: one record per metadata block. */
export interface ExifGroups {
  ifd0?: ExifRecord;
  exif?: ExifRecord;
  gps?: ExifRecord;
  iptc?: ExifRecord;
  /** With `userComment: true` exifr returns EXIF UserComment as its own block (raw bytes). */
  userComment?: Uint8Array;
  [group: string]: ExifRecord | Uint8Array | undefined;
}

const EXIFR_OPTIONS = {
  tiff: true,
  ifd0: true,
  exif: true,
  gps: true,
  iptc: true,
  xmp: false, // parsed by our own XMP reader, which also sees PNG/WebP packets
  icc: false,
  jfif: false,
  ihdr: false,
  interop: false,
  ifd1: false,
  makerNote: false,
  userComment: true,
  mergeOutput: false,
  translateKeys: true,
  translateValues: true,
  reviveValues: true,
  sanitize: true,
} as const;

/** Reads EXIF, GPS and IPTC blocks. Never throws: unreadable files yield `{}`. */
export async function readExif(bytes: Uint8Array): Promise<ExifGroups> {
  try {
    const out = await exifr.parse(bytes, EXIFR_OPTIONS as unknown as Parameters<typeof exifr.parse>[1]);
    return (out ?? {}) as ExifGroups;
  } catch {
    return {};
  }
}

/** EXIF UserComment: 8-byte charset header followed by text (A1111 writes UTF-16 here). */
export function decodeUserComment(bytes: Uint8Array): string {
  const header = new TextDecoder('latin1').decode(bytes.subarray(0, 8));
  const body = bytes.subarray(8);
  const trim = (s: string) => s.replace(/\0+$/, '').trim();
  if (header.startsWith('UNICODE')) {
    // Big-endian text starts with a zero byte for ASCII characters.
    const bigEndian = body.length > 1 && body[0] === 0 && body[1] !== 0;
    return trim(new TextDecoder(bigEndian ? 'utf-16be' : 'utf-16le').decode(body));
  }
  if (header.startsWith('ASCII') || header === '\0'.repeat(8)) return trim(new TextDecoder().decode(body));
  return trim(new TextDecoder().decode(bytes));
}

/** Renders any EXIF/IPTC value as display text. */
export function stringifyValue(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  if (value instanceof Uint8Array) return decodeUserComment(value);
  if (Array.isArray(value)) return value.map(stringifyValue).join(', ');
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

/** EXIF UserComment as text, wherever exifr put it. */
export function userCommentText(groups: ExifGroups): string {
  return stringifyValue(groups.userComment ?? groups.exif?.UserComment);
}

/** IFD0 and EXIF sub-IFD merged: the fields we reason about live in both. */
export function cameraRecord(groups: ExifGroups): ExifRecord {
  return { ...(groups.ifd0 ?? {}), ...(groups.exif ?? {}) };
}
