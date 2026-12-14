/**
 * Runs the same detection pipeline as the web app (metadata, C2PA, neural
 * detectors, verdict) on local files, for benchmarking and regression checks.
 *
 *   bun scripts/evaluate.ts <image-or-directory>...
 *
 * If a filename contains "ai"/"fake" or "real" as a word (e.g. ai_01.png,
 * real-cat.jpg), accuracy is reported for the detectors and the final verdict.
 */

import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { initSync, WasmReader } from '@contentauth/c2pa-wasm';
import { RawImage } from '@huggingface/transformers';
import { summarizeManifestStore } from '../src/lib/detect/c2pa-summary';
import { analyzeMetadata } from '../src/lib/detect/metadata';
import { MODELS, rawImageSource, runModel } from '../src/lib/detect/models';
import type { C2paReport, ModelResult } from '../src/lib/detect/types';
import { computeVerdict } from '../src/lib/detect/verdict';

const IMAGE = /\.(jpe?g|png|webp|avif|tiff?|bmp|gif)$/i;

async function collect(p: string): Promise<string[]> {
  const s = await stat(p);
  if (!s.isDirectory()) return [p];
  const entries = await readdir(p);
  return entries
    .filter((e) => IMAGE.test(e))
    .sort()
    .map((e) => path.join(p, e));
}

initSync({ module: await Bun.file(require.resolve('@contentauth/c2pa-wasm/c2pa.wasm')).arrayBuffer() });

async function readC2pa(bytes: Uint8Array, mime: string): Promise<C2paReport | undefined> {
  try {
    const reader = await WasmReader.fromBytes(mime, bytes);
    const report = summarizeManifestStore(JSON.parse(reader.json()));
    reader.free();
    return report;
  } catch {
    return undefined;
  }
}

const args = process.argv.slice(2);
if (!args.length) {
  console.error('usage: bun scripts/evaluate.ts <image-or-directory>...');
  process.exit(1);
}
const files = (await Promise.all(args.map(collect))).flat();

const label = (f: string) => {
  const name = path.basename(f).toLowerCase();
  if (/(^|[^a-z])(ai|fake|gen)([^a-z]|$)/.test(name)) return 'ai';
  if (/(^|[^a-z])real([^a-z]|$)/.test(name)) return 'real';
  return undefined;
};

const correct: Record<string, number> = {};
let labelled = 0;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(6);

console.log(
  ['file'.padEnd(28), ...MODELS.map((m) => m.id.slice(0, 12).padStart(12)), 'verdict'.padStart(20), 'score'].join(' ')
);
for (const f of files) {
  const bytes = await Bun.file(f).bytes();
  const mime = Bun.file(f).type;
  const metadata = await analyzeMetadata(bytes);
  const c2pa = await readC2pa(bytes, mime);
  const image = rawImageSource(await RawImage.read(f));
  const models: ModelResult[] = [];
  for (const m of MODELS) models.push(await runModel(m, image, 'cpu'));
  const v = computeVerdict({ metadata, c2pa, models });

  const truth = label(f);
  if (truth) {
    labelled++;
    const isAi = (p: number) => p >= 0.5;
    for (const r of models) correct[r.id] = (correct[r.id] ?? 0) + Number(isAi(r.pAI) === (truth === 'ai'));
    correct.verdict = (correct.verdict ?? 0) + Number(isAi(v.score) === (truth === 'ai'));
  }
  console.log(
    [
      path.basename(f).slice(0, 28).padEnd(28),
      ...models.map((r) => pct(r.pAI).padStart(12)),
      v.kind.padStart(20),
      pct(v.score),
    ].join(' ')
  );
}

if (labelled) {
  console.log(`\nAccuracy on ${labelled} labelled files:`);
  for (const [k, n] of Object.entries(correct)) console.log(`  ${k.padEnd(22)} ${pct(n / labelled)}`);
}
