import { describe, expect, test } from 'bun:test';
import sharp from 'sharp';
import { parseContainer } from '@/lib/detect/container';
import { analyzeMetadata, decodeUserComment, extractXmpProps } from '@/lib/detect/metadata';
import { fixture, makeJpeg, makePng, xmpPacket } from '../../helpers';

const A1111 =
  'a photo of an astronaut riding a horse\nNegative prompt: blurry\nSteps: 30, Sampler: DPM++ 2M Karras, CFG scale: 7, Seed: 1234, Size: 1024x1024, Model: sd_xl_base_1.0';

describe('container parsing', () => {
  test('reads PNG dimensions and tEXt/zTXt/iTXt chunks', async () => {
    const png = makePng(832, 1216, [
      { type: 'tEXt', keyword: 'Software', text: 'Example' },
      { type: 'zTXt', keyword: 'prompt', text: '{"3":{"class_type":"KSampler"}}' },
      { type: 'iTXt', keyword: 'Comment', text: 'compressed comment', compressed: true },
    ]);
    const info = await parseContainer(png);
    expect(info.format).toBe('png');
    expect(info.width).toBe(832);
    expect(info.height).toBe(1216);
    expect(info.textChunks.map((c) => [c.keyword, c.text])).toEqual([
      ['Software', 'Example'],
      ['prompt', '{"3":{"class_type":"KSampler"}}'],
      ['Comment', 'compressed comment'],
    ]);
  });

  test('reads JPEG XMP, comments and frame size', async () => {
    const jpg = makeJpeg({ xmp: xmpPacket('/>'), comment: 'hello', width: 1792, height: 1024 });
    const info = await parseContainer(jpg);
    expect(info.format).toBe('jpeg');
    expect(info.xmp[0]).toContain('x:xmpmeta');
    expect(info.comments).toEqual(['hello']);
    expect([info.width, info.height]).toEqual([1792, 1024]);
  });

  test('detects a C2PA JUMBF payload in a signed JPEG', async () => {
    const bytes = await fixture('c2pa-signed.jpg');
    expect((await parseContainer(bytes)).hasC2pa).toBe(true);
  });
});

describe('generation parameters', () => {
  test('Stable Diffusion WebUI parameters chunk is conclusive', async () => {
    const r = await analyzeMetadata(makePng(1024, 1024, [{ type: 'tEXt', keyword: 'parameters', text: A1111 }]));
    expect(r.generation?.tool).toBe('Stable Diffusion WebUI (AUTOMATIC1111)');
    expect(r.signals.find((s) => s.id === 'gen-params')?.strength).toBe('conclusive');
  });

  test('ComfyUI prompt/workflow chunks', async () => {
    const r = await analyzeMetadata(
      makePng(512, 512, [{ type: 'tEXt', keyword: 'prompt', text: '{"3":{"inputs":{},"class_type":"KSampler"}}' }])
    );
    expect(r.generation?.tool).toBe('ComfyUI');
  });

  test('Midjourney description with Job ID', async () => {
    const r = await analyzeMetadata(
      makePng(1456, 816, [{ type: 'iTXt', keyword: 'Description', text: 'a cat in space --ar 16:9 Job ID: 1234-abcd' }])
    );
    expect(r.generation?.tool).toBe('Midjourney');
  });

  test('NovelAI software chunk', async () => {
    const r = await analyzeMetadata(
      makePng(832, 1216, [
        { type: 'tEXt', keyword: 'Software', text: 'NovelAI' },
        { type: 'tEXt', keyword: 'Comment', text: '{"steps": 28, "sampler": "k_euler"}' },
      ])
    );
    expect(r.generation?.tool).toBe('NovelAI');
  });
});

describe('IPTC / XMP declarations', () => {
  test('DigitalSourceType trainedAlgorithmicMedia is conclusive', async () => {
    const xmp = xmpPacket(
      'Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"/>'
    );
    const r = await analyzeMetadata(makeJpeg({ xmp }));
    const s = r.signals.find((x) => x.id === 'dst-trainedAlgorithmicMedia');
    expect(s?.direction).toBe('ai');
    expect(s?.strength).toBe('conclusive');
  });

  test('composite with AI is reported as AI editing', async () => {
    const xmp = xmpPacket(
      '><Iptc4xmpExt:DigitalSourceType rdf:resource="http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia"/></rdf:Description>'
    );
    const r = await analyzeMetadata(makeJpeg({ xmp }));
    expect(r.signals.find((x) => x.id === 'dst-compositeWithTrainedAlgorithmicMedia')?.direction).toBe('ai-edit');
  });

  test('IPTC 2025 AI System Used property', async () => {
    const xmp = xmpPacket('Iptc4xmpExt:AISystemUsed="Imagen 4" Iptc4xmpExt:AIPromptInformation="a lighthouse"/>');
    const r = await analyzeMetadata(makeJpeg({ xmp }));
    expect(r.signals.find((x) => x.id === 'iptc-ai-system')?.title).toContain('Imagen 4');
  });

  test('CreatorTool naming a generator is strong evidence', async () => {
    const xmp = xmpPacket('xmp:CreatorTool="Adobe Firefly"/>');
    const r = await analyzeMetadata(makeJpeg({ xmp }));
    const s = r.signals.find((x) => x.title.includes('Adobe Firefly'));
    expect(s?.strength).toBe('strong');
  });

  test('XMP property extraction handles attributes, elements and lists', () => {
    const props = extractXmpProps(
      xmpPacket(
        'xmp:CreatorTool="Tool &amp; Co"><dc:creator><rdf:Seq><rdf:li>Ann</rdf:li><rdf:li>Bob</rdf:li></rdf:Seq></dc:creator></rdf:Description>'
      )
    );
    expect(props['xmp:CreatorTool']).toBe('Tool & Co');
    expect(props['dc:creator']).toBe('Ann, Bob');
  });
});

describe('camera evidence and absence of metadata', () => {
  test('camera EXIF produces an authenticity signal', async () => {
    const jpg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#888' } })
      .jpeg()
      .withExif({ IFD0: { Make: 'Canon', Model: 'Canon EOS R5' } })
      .toBuffer();
    const r = await analyzeMetadata(new Uint8Array(jpg));
    const cam = r.signals.find((s) => s.id === 'camera');
    expect(cam?.direction).toBe('real');
    expect(cam?.title).toContain('EOS R5');
  });

  test('a bare image reports that metadata is missing', async () => {
    const png = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#000' } })
      .png()
      .toBuffer();
    const r = await analyzeMetadata(new Uint8Array(png));
    expect(r.signals.map((s) => s.id)).toContain('stripped');
    expect(r.signals.some((s) => s.direction === 'ai' && s.strength !== 'weak')).toBe(false);
  });

  test('decodes UTF-16 EXIF UserComment written by A1111', () => {
    const text = 'Steps: 20, Sampler: Euler a';
    const body = new Uint8Array(text.length * 2);
    for (let i = 0; i < text.length; i++) body[i * 2 + 1] = text.charCodeAt(i); // UTF-16BE
    const raw = new Uint8Array([...new TextEncoder().encode('UNICODE\0'), ...body]);
    expect(decodeUserComment(raw)).toBe(text);
  });
});
