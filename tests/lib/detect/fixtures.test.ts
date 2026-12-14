/**
 * End-to-end metadata analysis of the files in tests/fixtures/ (made by
 * scripts/make-fixtures.ts, plus a real C2PA-signed JPEG): each must yield the
 * listed signals, and the verdict that provenance alone supports.
 */
import { describe, expect, test } from 'bun:test';
import { analyzeMetadata } from '@/lib/detect/metadata';
import type { VerdictKind } from '@/lib/detect/types';
import { computeVerdict } from '@/lib/detect/verdict';
import { fixture } from '../../helpers';

interface Case {
  file: string;
  format: string;
  size: [number, number];
  generator?: string;
  signals: string[];
  /** Verdict with no detector scores: provenance alone. */
  verdict: VerdictKind;
}

const CASES: Case[] = [
  {
    file: 'a1111-parameters.png',
    format: 'png',
    size: [1024, 1024],
    generator: 'Stable Diffusion WebUI (AUTOMATIC1111)',
    signals: ['gen-params', 'size'],
    verdict: 'ai-declared',
  },
  {
    file: 'a1111-usercomment.jpg',
    format: 'jpeg',
    size: [512, 768],
    generator: 'Stable Diffusion WebUI (EXIF UserComment)',
    signals: ['gen-params'],
    verdict: 'ai-declared',
  },
  {
    file: 'comfyui-prompt.png',
    format: 'png',
    size: [832, 1216],
    generator: 'ComfyUI',
    // the workflow loads a FLUX checkpoint
    signals: ['gen-params', 'gen-FLUX (Black Forest Labs)-PNG prompt', 'size'],
    verdict: 'ai-declared',
  },
  {
    file: 'midjourney-description.png',
    format: 'png',
    size: [1456, 816],
    generator: 'Midjourney',
    signals: ['gen-params', 'size'],
    verdict: 'ai-declared',
  },
  { file: 'aigc-label.png', format: 'png', size: [640, 640], signals: ['aigc-label'], verdict: 'ai-declared' },
  {
    file: 'firefly-xmp.jpg',
    format: 'jpeg',
    size: [1024, 1024],
    signals: ['dst-trainedAlgorithmicMedia', 'gen-Adobe Firefly-XMP CreatorTool', 'size'],
    verdict: 'ai-declared',
  },
  {
    file: 'iptc-ai-system.webp',
    format: 'webp',
    size: [768, 768],
    signals: ['iptc-ai-system', 'size'],
    verdict: 'ai-declared',
  },
  { file: 'camera-exif.jpg', format: 'jpeg', size: [600, 400], signals: ['camera', 'dto'], verdict: 'uncertain' },
  { file: 'photoshop-edit.jpg', format: 'jpeg', size: [800, 600], signals: ['editor'], verdict: 'uncertain' },
  { file: 'stripped.png', format: 'png', size: [390, 844], signals: ['stripped'], verdict: 'uncertain' },
  { file: 'c2pa-signed.jpg', format: 'jpeg', size: [2048, 1365], signals: ['c2pa-payload'], verdict: 'uncertain' },
];

describe.each(CASES)('$file', ({ file, format, size, generator, signals, verdict }) => {
  test('format, size and generator', async () => {
    const report = await analyzeMetadata(await fixture(file));
    expect(report.format).toBe(format as typeof report.format);
    expect([report.width, report.height]).toEqual(size);
    expect(report.generation?.tool).toBe(generator as string);
  });

  test('signals', async () => {
    const report = await analyzeMetadata(await fixture(file));
    expect(report.signals.map((s) => s.id).sort()).toEqual([...signals].sort());
  });

  test(`provenance-only verdict: ${verdict}`, async () => {
    const metadata = await analyzeMetadata(await fixture(file));
    expect(computeVerdict({ metadata, models: [] }).kind).toBe(verdict);
  });
});

test('camera EXIF lowers a borderline detector score below "possibly AI"', async () => {
  const metadata = await analyzeMetadata(await fixture('camera-exif.jpg'));
  const models = [{ id: 'm', pAI: 0.6, ms: 1 }];
  expect(computeVerdict({ models }).kind).toBe('possibly-ai');
  expect(computeVerdict({ metadata, models }).kind).toBe('uncertain');
});

test('a truncated camera JPEG still yields what it can, without throwing', async () => {
  const report = await analyzeMetadata(await fixture('truncated.jpg'));
  expect(report.format).toBe('jpeg');
  expect(report.signals.map((s) => s.id)).toContain('camera');
});

test('garbage input is reported as an unknown, stripped file', async () => {
  const report = await analyzeMetadata(new TextEncoder().encode('definitely not an image'));
  expect(report.format).toBe('unknown');
  expect(report.signals.map((s) => s.id)).toEqual(['stripped']);
});
