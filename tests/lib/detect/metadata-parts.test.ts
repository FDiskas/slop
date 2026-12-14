import { describe, expect, test } from 'bun:test';
import type { ContainerInfo } from '@/lib/detect/container';
import type { MetadataContext } from '@/lib/detect/metadata/context';
import { cameraRecord, decodeUserComment, stringifyValue, userCommentText } from '@/lib/detect/metadata/exif';
import { collectFields, MAX_FIELD_LENGTH } from '@/lib/detect/metadata/fields';
import { detectGenerationChunk, detectGenerationInUserComment } from '@/lib/detect/metadata/generation';
import {
  aigcLabelSignals,
  cameraSignals,
  detectSignals,
  dimensionSignals,
  editorSignals,
  iptcAiSystemSignals,
  MIN_EXPOSURE_FIELDS,
  missingMetadataSignals,
  type SignalDetector,
  toolNameSignals,
} from '@/lib/detect/metadata/signals';
import { decodeXmlEntities, extractXmpProps } from '@/lib/detect/metadata/xmp';

function container(overrides: Partial<ContainerInfo> = {}): ContainerInfo {
  return {
    format: 'jpeg',
    hasExif: false,
    hasIcc: false,
    hasIptc: false,
    hasC2pa: false,
    xmp: [],
    textChunks: [],
    comments: [],
    notes: [],
    ...overrides,
  };
}

function context(overrides: Partial<MetadataContext> = {}): MetadataContext {
  return {
    container: container(),
    exif: {},
    camera: {},
    xmpText: '',
    xmpProps: {},
    userComment: '',
    allText: '',
    ...overrides,
  };
}

const ids = (detector: SignalDetector, ctx: MetadataContext) => detector(ctx).map((s) => s.id);

describe('XMP', () => {
  test('decodes named, decimal and hex entities; leaves unknown ones', () => {
    expect(decodeXmlEntities('a &lt;b&gt; &amp; &quot;c&quot; &#169; &#x1F600; &nbsp;')).toBe(
      'a <b> & "c" © 😀 &nbsp;'
    );
  });

  test('reads rdf:resource references and merges repeated properties', () => {
    const props = extractXmpProps(
      '<a:Type rdf:resource="http://example.com/x"/><dc:subject>one</dc:subject><dc:subject>two</dc:subject>'
    );
    expect(props).toEqual({ 'a:Type': 'http://example.com/x', 'dc:subject': 'one; two' });
  });

  test('skips rdf/xmlns attributes and empty values', () => {
    expect(extractXmpProps('<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/" dc:title="  "/>')).toEqual({});
  });
});

describe('EXIF helpers', () => {
  const header = (name: string) => new TextEncoder().encode(name.padEnd(8, '\0'));

  test('decodes ASCII, UTF-16BE and header-less UserComment', () => {
    const ascii = new Uint8Array([...header('ASCII'), ...new TextEncoder().encode('Steps: 20\0\0')]);
    expect(decodeUserComment(ascii)).toBe('Steps: 20');
    const be = new Uint8Array([...header('UNICODE'), 0, 0x48, 0, 0x69]);
    expect(decodeUserComment(be)).toBe('Hi');
    expect(decodeUserComment(new TextEncoder().encode('plain text'))).toBe('plain text');
  });

  test('stringifyValue renders every EXIF value shape', () => {
    expect(stringifyValue(null)).toBe('');
    expect(stringifyValue(undefined)).toBe('');
    expect(stringifyValue('x')).toBe('x');
    expect(stringifyValue(2.8)).toBe('2.8');
    expect(stringifyValue(new Date('2024-06-01T10:00:00Z'))).toBe('2024-06-01T10:00:00.000Z');
    expect(stringifyValue(new Date('invalid'))).toBe('');
    expect(stringifyValue([1, 'a'])).toBe('1, a');
    expect(stringifyValue({ a: 1 })).toBe('{"a":1}');
  });

  test("userCommentText prefers exifr's separate userComment block", () => {
    const bytes = new Uint8Array([...header('ASCII'), ...new TextEncoder().encode('from block')]);
    expect(userCommentText({ userComment: bytes, exif: { UserComment: 'from exif' } })).toBe('from block');
    expect(userCommentText({ exif: { UserComment: 'from exif' } })).toBe('from exif');
    expect(userCommentText({})).toBe('');
  });

  test('cameraRecord merges IFD0 and the EXIF sub-IFD', () => {
    expect(cameraRecord({ ifd0: { Make: 'Nikon' }, exif: { ISO: 100 } })).toEqual({ Make: 'Nikon', ISO: 100 });
    expect(cameraRecord({})).toEqual({});
  });
});

describe('generation parameters', () => {
  const chunk = (keyword: string, text: string) => [{ keyword, text }];

  test.each([
    [chunk('parameters', 'x\nSteps: 20, Sampler: Euler, Version: f2.0.1'), 'Stable Diffusion WebUI Forge'],
    [chunk('parameters', '{"sui_image_params": {}}'), 'SwarmUI'],
    [chunk('parameters', 'Fooocus v2.5'), 'Fooocus'],
    [chunk('parameters', 'something else'), 'Unknown generator (parameters chunk)'],
    [chunk('workflow', '{"nodes": []}'), 'ComfyUI'],
    [chunk('invokeai_metadata', '{}'), 'InvokeAI'],
    [chunk('fooocus_scheme', 'fooocus'), 'Fooocus'],
    [chunk('generation_data', '{}'), 'Generator metadata (generation_data)'],
    [chunk('prompt', 'a cat'), 'Unknown generator (prompt chunk)'],
  ])('%j → %s', (chunks, tool) => {
    expect(detectGenerationChunk(chunks)?.tool).toBe(tool);
  });

  test('keywords match case-insensitively', () => {
    expect(detectGenerationChunk(chunk('Parameters', 'Steps: 1, Sampler: x'))?.tool).toContain('AUTOMATIC1111');
  });

  test('ordinary text chunks are not generation data', () => {
    expect(detectGenerationChunk(chunk('Description', 'Holiday photo'))).toBeUndefined();
    expect(detectGenerationChunk([])).toBeUndefined();
  });

  test('UserComment needs both Steps and Sampler', () => {
    expect(detectGenerationInUserComment('Steps: 20, Sampler: Euler a')?.tool).toContain('UserComment');
    expect(detectGenerationInUserComment('Steps: 20')).toBeUndefined();
  });
});

describe('signal detectors', () => {
  test('IPTC AI System Used, with or without a prompt', () => {
    expect(iptcAiSystemSignals(context({ xmpProps: { 'Iptc4xmpExt:AIPromptInformation': 'a cat' } }))[0]).toMatchObject(
      {
        id: 'iptc-ai-system',
        strength: 'conclusive',
        detail: 'Prompt: a cat',
      }
    );
    expect(ids(iptcAiSystemSignals, context())).toEqual([]);
  });

  test('AIGC label from XMP, PNG text or free text', () => {
    expect(ids(aigcLabelSignals, context({ xmpProps: { 'TC260:AIGC': '{"Label":"1"}' } }))).toEqual(['aigc-label']);
    const png = container({ textChunks: [{ keyword: 'aigc', text: '{"Label":"1"}', chunk: 'tEXt' }] });
    expect(ids(aigcLabelSignals, context({ container: png }))).toEqual(['aigc-label']);
    expect(ids(aigcLabelSignals, context({ allText: '"AIGC": {"Label": "1"}' }))).toEqual(['aigc-label']);
    expect(ids(aigcLabelSignals, context({ allText: 'nothing here' }))).toEqual([]);
  });

  test('a generator in a tool field is strong, in a caption moderate', () => {
    const strong = toolNameSignals(context({ camera: { Software: 'Midjourney' } }));
    expect(strong[0]).toMatchObject({ direction: 'ai', strength: 'strong', source: 'exif' });
    const moderate = toolNameSignals(context({ xmpProps: { 'dc:description': 'Made with Midjourney' } }));
    expect(moderate[0]).toMatchObject({ strength: 'moderate', source: 'xmp' });
  });

  test(`camera EXIF is moderate only with ${MIN_EXPOSURE_FIELDS}+ exposure fields`, () => {
    const make = { Make: 'FUJIFILM', Model: 'X-T5' };
    const full = cameraSignals(context({ camera: { ...make, ExposureTime: 0.01, FNumber: 2, ISO: 100 } }));
    expect(full[0]).toMatchObject({ id: 'camera', strength: 'moderate', title: 'Camera: FUJIFILM X-T5' });
    const thin = cameraSignals(context({ camera: { ...make, ISO: 100 } }));
    expect(thin[0]).toMatchObject({ id: 'camera', strength: 'weak' });
  });

  test('camera name is not repeated when the model includes the make', () => {
    const [signal] = cameraSignals(context({ camera: { Make: 'Canon', Model: 'Canon EOS R5' } }));
    expect(signal?.title).toBe('Camera: Canon EOS R5');
  });

  test('a generator posing as a camera make is not camera evidence', () => {
    expect(ids(cameraSignals, context({ camera: { Make: 'Midjourney', Model: 'v6' } }))).toEqual([]);
  });

  test('GPS and capture time are weak authenticity hints', () => {
    const ctx = context({ exif: { gps: { latitude: 54.7 } }, camera: { DateTimeOriginal: '2024:06:01 10:00:00' } });
    expect(ids(cameraSignals, ctx)).toEqual(['gps', 'dto']);
  });

  test('editing software is reported as neutral', () => {
    expect(editorSignals(context({ xmpProps: { 'xmp:CreatorTool': 'GIMP 2.10' } }))[0]?.direction).toBe('neutral');
    expect(ids(editorSignals, context({ camera: { Software: 'Firmware 1.0' } }))).toEqual([]);
  });

  test('generator output sizes are a weak hint, unless a camera is named', () => {
    const square = container({ width: 1024, height: 1024 });
    expect(dimensionSignals(context({ container: square }))[0]).toMatchObject({ id: 'size', strength: 'weak' });
    expect(ids(dimensionSignals, context({ container: square, camera: { Make: 'Sony' } }))).toEqual([]);
    expect(ids(dimensionSignals, context({ container: container({ width: 1000, height: 1000 }) }))).toEqual([]);
  });

  test('any metadata block means the file is not stripped', () => {
    expect(ids(missingMetadataSignals, context())).toEqual(['stripped']);
    expect(ids(missingMetadataSignals, context({ container: container({ hasIptc: true }) }))).toEqual([]);
  });

  test('detectSignals keeps the first signal of each id', () => {
    const a: SignalDetector = () => [{ id: 'x', title: 'first', direction: 'ai', strength: 'weak', source: 'file' }];
    const b: SignalDetector = () => [{ id: 'x', title: 'second', direction: 'ai', strength: 'weak', source: 'file' }];
    expect(detectSignals(context(), [a, b]).map((s) => s.title)).toEqual(['first']);
  });
});

describe('collectFields', () => {
  test('flattens EXIF groups, XMP, PNG text and comments with clipped values', () => {
    const fields = collectFields(
      context({
        exif: { ifd0: { Make: 'Canon' }, gps: { latitude: 1 }, userComment: new Uint8Array([1, 2, 3]) },
        userComment: 'Steps: 5',
        xmpProps: { 'dc:title': 'T' },
        container: container({
          textChunks: [{ keyword: 'parameters', text: 'p'.repeat(2000), chunk: 'tEXt' }],
          comments: ['hello'],
        }),
      })
    );
    expect(fields.map((f) => `${f.group}/${f.key}`)).toEqual([
      'EXIF/Make',
      'GPS/latitude',
      'EXIF/UserComment',
      'XMP/dc:title',
      'PNG tEXt/parameters',
      'JPEG comment/COM',
    ]);
    expect(fields.find((f) => f.key === 'parameters')?.value).toHaveLength(MAX_FIELD_LENGTH);
  });

  test('skips blobs too long to be useful', () => {
    const fields = collectFields(context({ exif: { ifd0: { Thumbnail: 'x'.repeat(10_000) } } }));
    expect(fields).toEqual([]);
  });
});
