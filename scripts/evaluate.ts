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
import type { C2paReport, ModelResult, Verdict } from '../src/lib/detect/types';
import { computeVerdict } from '../src/lib/detect/verdict';

type Label = 'ai' | 'real';

interface Evaluation {
  file: string;
  models: ModelResult[];
  verdict: Verdict;
}

const IMAGE = /\.(jpe?g|png|webp|avif|tiff?|bmp|gif)$/i;
const AI_LABEL = /(^|[^a-z])(ai|fake|gen)([^a-z]|$)/;
const REAL_LABEL = /(^|[^a-z])real([^a-z]|$)/;
const AI_THRESHOLD = 0.5;
const COLUMN = { file: 28, model: 12, verdict: 20, accuracy: 22, percent: 6 } as const;

async function collectImages(target: string): Promise<string[]> {
  const info = await stat(target);
  if (!info.isDirectory()) return [target];
  const entries = await readdir(target);
  return entries
    .filter((entry) => IMAGE.test(entry))
    .sort()
    .map((entry) => path.join(target, entry));
}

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

function labelOf(file: string): Label | undefined {
  const name = path.basename(file).toLowerCase();
  if (AI_LABEL.test(name)) return 'ai';
  if (REAL_LABEL.test(name)) return 'real';
  return undefined;
}

async function evaluate(file: string): Promise<Evaluation> {
  const bytes = await Bun.file(file).bytes();
  const metadata = await analyzeMetadata(bytes);
  const c2pa = await readC2pa(bytes, Bun.file(file).type);
  const image = rawImageSource(await RawImage.read(file));
  const models: ModelResult[] = [];
  for (const model of MODELS) models.push(await runModel(model, image, { device: 'cpu' }));
  return { file, models, verdict: computeVerdict({ metadata, c2pa, models }) };
}

const percent = (fraction: number) => `${(fraction * 100).toFixed(1)}%`.padStart(COLUMN.percent);

const isCorrect = (score: number, label: Label) => score >= AI_THRESHOLD === (label === 'ai');

function headerRow(): string {
  return [
    'file'.padEnd(COLUMN.file),
    ...MODELS.map((model) => model.id.slice(0, COLUMN.model).padStart(COLUMN.model)),
    'verdict'.padStart(COLUMN.verdict),
    'score',
  ].join(' ');
}

function resultRow({ file, models, verdict }: Evaluation): string {
  return [
    path.basename(file).slice(0, COLUMN.file).padEnd(COLUMN.file),
    ...models.map((result) => percent(result.pAI).padStart(COLUMN.model)),
    verdict.kind.padStart(COLUMN.verdict),
    percent(verdict.score),
  ].join(' ');
}

/** Number of correct answers per detector id, plus "verdict" for the final result. */
function countCorrect(evaluations: readonly Evaluation[]): Map<string, number> {
  const correct = new Map<string, number>();
  const add = (key: string, score: number, label: Label) =>
    correct.set(key, (correct.get(key) ?? 0) + Number(isCorrect(score, label)));
  for (const { file, models, verdict } of evaluations) {
    const label = labelOf(file);
    if (!label) continue;
    for (const result of models) add(result.id, result.pAI, label);
    add('verdict', verdict.score, label);
  }
  return correct;
}

function printAccuracy(evaluations: readonly Evaluation[]): void {
  const labelled = evaluations.filter(({ file }) => labelOf(file)).length;
  if (!labelled) return;
  console.log(`\nAccuracy on ${labelled} labelled files:`);
  for (const [key, count] of countCorrect(evaluations)) {
    console.log(`  ${key.padEnd(COLUMN.accuracy)} ${percent(count / labelled)}`);
  }
}

async function main(targets: readonly string[]): Promise<void> {
  if (!targets.length) {
    console.error('usage: bun scripts/evaluate.ts <image-or-directory>...');
    process.exit(1);
  }
  initSync({ module: await Bun.file(require.resolve('@contentauth/c2pa-wasm/c2pa.wasm')).arrayBuffer() });
  const files = (await Promise.all(targets.map(collectImages))).flat();
  const evaluations: Evaluation[] = [];
  console.log(headerRow());
  for (const file of files) {
    const evaluation = await evaluate(file);
    console.log(resultRow(evaluation));
    evaluations.push(evaluation);
  }
  printAccuracy(evaluations);
}

await main(process.argv.slice(2));
