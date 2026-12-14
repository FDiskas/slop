import { describe, expect, test } from 'bun:test';
import { initSync, WasmReader } from '@contentauth/c2pa-wasm';
import {
  claimGenerator,
  EMPTY_C2PA,
  isMissingManifestError,
  manifestActions,
  sourceTypeCode,
  summarizeManifestStore,
  validationErrors,
} from '@/lib/detect/c2pa-summary';
import { fixture } from '../../helpers';

const DST = 'http://cv.iptc.org/newscodes/digitalsourcetype/';

function store(manifest: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return { active_manifest: 'urn:active', manifests: { 'urn:active': manifest }, validation_state: 'Valid', ...extra };
}

describe('summarizeManifestStore', () => {
  test('AI generator manifest (OpenAI-style) is conclusive', () => {
    const r = summarizeManifestStore(
      store({
        claim_generator_info: [{ name: 'ChatGPT' }],
        signature_info: { issuer: 'OpenAI', time: '2025-05-01T10:00:00Z' },
        assertions: [
          {
            label: 'c2pa.actions.v2',
            data: {
              actions: [
                {
                  action: 'c2pa.created',
                  digitalSourceType: `${DST}trainedAlgorithmicMedia`,
                  softwareAgent: { name: 'GPT-4o' },
                },
              ],
            },
          },
        ],
      })
    );
    expect(r.issuer).toBe('OpenAI');
    expect(r.actions[0]?.softwareAgent).toBe('GPT-4o');
    expect(r.signals.some((s) => s.direction === 'ai' && s.strength === 'conclusive')).toBe(true);
    expect(r.signals.some((s) => s.id.startsWith('c2pa-gen-'))).toBe(true);
  });

  test('validly signed camera capture is strong authenticity evidence', () => {
    const r = summarizeManifestStore(
      store({
        claim_generator_info: [{ name: 'Leica M11-P' }],
        signature_info: { issuer: 'Leica Camera AG' },
        assertions: [
          {
            label: 'c2pa.actions',
            data: { actions: [{ action: 'c2pa.created', digitalSourceType: `${DST}digitalCapture` }] },
          },
        ],
      })
    );
    const s = r.signals.find((x) => x.direction === 'real');
    expect(s?.strength).toBe('strong');
  });

  test('invalid signature downgrades a capture claim', () => {
    const r = summarizeManifestStore(
      store(
        {
          assertions: [
            {
              label: 'c2pa.actions',
              data: { actions: [{ action: 'c2pa.created', digitalSourceType: `${DST}digitalCapture` }] },
            },
          ],
        },
        {
          validation_state: 'Invalid',
          validation_status: [{ code: 'assertion.dataHash.mismatch', explanation: 'hash mismatch' }],
        }
      )
    );
    expect(r.signals.find((x) => x.direction === 'real')?.strength).toBe('weak');
    expect(r.signals.some((x) => x.id === 'c2pa-invalid')).toBe(true);
  });

  test('an AI-generated ingredient marks the image as AI-edited', () => {
    const r = summarizeManifestStore({
      active_manifest: 'urn:edit',
      validation_state: 'Valid',
      manifests: {
        'urn:edit': {
          claim_generator: 'Adobe Photoshop',
          assertions: [{ label: 'c2pa.actions', data: { actions: [{ action: 'c2pa.opened' }] } }],
        },
        'urn:gen': {
          title: 'firefly.png',
          assertions: [
            {
              label: 'c2pa.actions',
              data: { actions: [{ action: 'c2pa.created', digitalSourceType: `${DST}trainedAlgorithmicMedia` }] },
            },
          ],
        },
      },
    });
    expect(r.signals.some((s) => s.direction === 'ai-edit')).toBe(true);
    expect(r.signals.some((s) => s.direction === 'ai')).toBe(false);
  });

  test('works on a real manifest read by the c2pa-rs WebAssembly build', async () => {
    const wasm = await Bun.file(require.resolve('@contentauth/c2pa-wasm/c2pa.wasm')).arrayBuffer();
    initSync({ module: wasm });
    const bytes = await fixture('c2pa-signed.jpg');
    const reader = await WasmReader.fromBytes('image/jpeg', bytes);
    const r = summarizeManifestStore(JSON.parse(reader.json()));
    reader.free();
    expect(r.present).toBe(true);
    expect(r.validationState).toBe('Valid');
    expect(r.issuer).toBe('C2PA Test Signing Cert');
    expect(r.actions[0]?.action).toBe('c2pa.created');
    // The fixture declares "algorithmicMedia" (procedural), which is not generative AI.
    expect(r.signals.some((s) => s.direction === 'ai')).toBe(false);
  });
});

describe('manifest helpers', () => {
  test('claim generator prefers claim_generator_info with versions', () => {
    expect(claimGenerator({ claim_generator_info: [{ name: 'Tool', version: '2.1' }, { name: 'SDK' }] })).toBe(
      'Tool 2.1, SDK'
    );
    expect(claimGenerator({ claim_generator: 'legacy/1.0' })).toBe('legacy/1.0');
    expect(claimGenerator({})).toBeUndefined();
  });

  test('actions are read from every c2pa.actions assertion version', () => {
    const actions = manifestActions({
      assertions: [
        { label: 'c2pa.actions', data: { actions: [{ action: 'c2pa.created', softwareAgent: 'A' }] } },
        {
          label: 'c2pa.actions.v2',
          data: {
            actions: [
              {
                action: 'c2pa.edited',
                softwareAgent: { name: 'B', version: '1' },
                parameters: { digitalSourceType: 'x/compositeWithTrainedAlgorithmicMedia' },
              },
            ],
          },
        },
        { label: 'stds.schema-org.CreativeWork', data: {} },
        { label: 42 },
      ],
    });
    expect(actions).toEqual([
      {
        action: 'c2pa.created',
        softwareAgent: 'A',
        digitalSourceType: undefined,
        when: undefined,
        description: undefined,
      },
      {
        action: 'c2pa.edited',
        softwareAgent: 'B 1',
        digitalSourceType: 'x/compositeWithTrainedAlgorithmicMedia',
        when: undefined,
        description: undefined,
      },
    ]);
  });

  test('source type code is the last URI segment', () => {
    expect(sourceTypeCode('http://cv.iptc.org/newscodes/digitalsourcetype/digitalCapture')).toBe('digitalCapture');
    expect(sourceTypeCode('http://cv.iptc.org/newscodes/digitalsourcetype/digitalCapture/')).toBe('digitalCapture');
    expect(sourceTypeCode(undefined)).toBeUndefined();
  });

  test('only non-success validation codes are errors', () => {
    expect(
      validationErrors({
        validation_status: [
          { code: 'claimSignature.validated' },
          { code: 'signingCredential.trusted' },
          { code: 'assertion.dataHash.mismatch', explanation: 'hash differs' },
          { code: 'signingCredential.untrusted' },
        ],
      })
    ).toEqual(['assertion.dataHash.mismatch: hash differs', 'signingCredential.untrusted']);
  });

  test('a store without an active manifest is reported as an error', () => {
    const report = summarizeManifestStore({ manifests: {} });
    expect(report).toMatchObject({ present: true, manifestCount: 0, error: 'Manifest store has no active manifest' });
  });

  test('a neutral source type is information, not evidence', () => {
    const report = summarizeManifestStore({
      active_manifest: 'm',
      validation_state: 'Valid',
      manifests: {
        m: {
          assertions: [
            {
              label: 'c2pa.actions',
              data: { actions: [{ action: 'c2pa.created', digitalSourceType: 'x/algorithmicMedia' }] },
            },
          ],
        },
      },
    });
    expect(report.signals.map((s) => [s.id, s.direction, s.strength])).toEqual([
      ['c2pa-dst-algorithmicMedia', 'neutral', 'info'],
    ]);
  });
});

describe('missing manifests', () => {
  test.each(['C2pa(JumbfNotFound)', 'No manifest found', 'Unsupported type', 'ProvenanceMissing'])('%s', (message) => {
    expect(isMissingManifestError(message)).toBe(true);
  });

  test('other errors are real failures', () => {
    expect(isMissingManifestError('ClaimDecoding')).toBe(false);
  });

  test('EMPTY_C2PA is immutable', () => {
    expect(Object.isFrozen(EMPTY_C2PA)).toBe(true);
  });
});
