import { describe, expect, test } from 'bun:test';
import { DIGITAL_SOURCE_TYPES, findDigitalSourceTypes, GENERATORS, matchGenerators } from '@/lib/detect/generators';

const names = (text: string) => matchGenerators(text).map((g) => g.name);

describe('matchGenerators', () => {
  test.each([
    ['Adobe Firefly Image 3', 'Adobe Firefly'],
    ['Made with DALL·E 3', 'DALL·E'],
    ['Midjourney v6', 'Midjourney'],
    ['ComfyUI', 'ComfyUI'],
  ])('%s → %s', (text, expected) => {
    expect(names(text).join(' ')).toContain(expected.split(' ')[0]!);
  });

  test('ignores ordinary software and empty input', () => {
    expect(names('Adobe Photoshop Lightroom Classic 13.1')).toEqual([]);
    expect(names('Canon EOS R5')).toEqual([]);
    expect(matchGenerators('')).toEqual([]);
    expect(matchGenerators(undefined)).toEqual([]);
    expect(matchGenerators(null)).toEqual([]);
  });

  test('every pattern has a unique name', () => {
    const all = GENERATORS.map((g) => g.name);
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('digital source types', () => {
  test('finds IPTC codes in free text, without duplicates', () => {
    const text =
      'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia ... trainedAlgorithmicMedia ... digitalCapture';
    const found = findDigitalSourceTypes(text);
    expect(found).toContain('trainedAlgorithmicMedia');
    expect(new Set(found).size).toBe(found.length);
  });

  test('plain algorithmic media is neutral (not generative AI)', () => {
    expect(DIGITAL_SOURCE_TYPES.algorithmicMedia?.direction).toBe('neutral');
    expect(DIGITAL_SOURCE_TYPES.trainedAlgorithmicMedia?.direction).toBe('ai');
    expect(DIGITAL_SOURCE_TYPES.compositeWithTrainedAlgorithmicMedia?.direction).toBe('ai-edit');
    expect(DIGITAL_SOURCE_TYPES.digitalCapture?.direction).toBe('real');
  });
});
