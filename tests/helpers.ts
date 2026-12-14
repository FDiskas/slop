import { deflateSync } from 'node:zlib';

const enc = new TextEncoder();

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function u32(n: number) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n);
  return b;
}

function chunk(type: string, data: Uint8Array) {
  // The parser does not verify CRCs, so a zero CRC is fine for tests.
  return concat([u32(data.length), enc.encode(type), data, new Uint8Array(4)]);
}

export type PngChunk =
  | { type: 'tEXt'; keyword: string; text: string }
  | { type: 'zTXt'; keyword: string; text: string }
  | { type: 'iTXt'; keyword: string; text: string; compressed?: boolean };

/** Builds a minimal PNG (header + IHDR + text chunks + IEND). */
export function makePng(width: number, height: number, chunks: PngChunk[]): Uint8Array {
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const parts: Uint8Array[] = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr)];
  for (const c of chunks) {
    const key = enc.encode(c.keyword);
    if (c.type === 'tEXt') parts.push(chunk('tEXt', concat([key, new Uint8Array([0]), enc.encode(c.text)])));
    if (c.type === 'zTXt')
      parts.push(chunk('zTXt', concat([key, new Uint8Array([0, 0]), deflateSync(enc.encode(c.text))])));
    if (c.type === 'iTXt') {
      const body = c.compressed ? deflateSync(enc.encode(c.text)) : enc.encode(c.text);
      parts.push(chunk('iTXt', concat([key, new Uint8Array([0, c.compressed ? 1 : 0, 0, 0, 0]), body])));
    }
  }
  parts.push(chunk('IEND', new Uint8Array()));
  return concat(parts);
}

function segment(marker: number, data: Uint8Array) {
  const len = data.length + 2;
  return concat([new Uint8Array([0xff, marker, len >> 8, len & 0xff]), data]);
}

/** Builds a JPEG-shaped byte stream with optional XMP and comment segments. */
export function makeJpeg(opts: { xmp?: string; comment?: string; width?: number; height?: number }): Uint8Array {
  const parts: Uint8Array[] = [new Uint8Array([0xff, 0xd8])];
  if (opts.xmp) parts.push(segment(0xe1, concat([enc.encode('http://ns.adobe.com/xap/1.0/\0'), enc.encode(opts.xmp)])));
  if (opts.comment) parts.push(segment(0xfe, enc.encode(opts.comment)));
  const w = opts.width ?? 640;
  const h = opts.height ?? 480;
  parts.push(
    segment(0xc0, new Uint8Array([8, h >> 8, h & 0xff, w >> 8, w & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]))
  );
  parts.push(segment(0xda, new Uint8Array([3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0])));
  parts.push(new Uint8Array([0, 0, 0xff, 0xd9]));
  return concat(parts);
}

export function xmpPacket(inner: string): string {
  return `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/" ${inner}</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
}

/** Bytes of a file in tests/fixtures/ (see scripts/make-fixtures.ts). */
export function fixture(name: string): Promise<Uint8Array> {
  return Bun.file(new URL(`./fixtures/${name}`, import.meta.url)).bytes();
}
