import { parseContainer } from '../container';
import type { MetadataReport } from '../types';
import type { MetadataContext } from './context';
import { cameraRecord, readExif, stringifyValue, userCommentText } from './exif';
import { collectFields } from './fields';
import { detectGenerationChunk, detectGenerationInUserComment } from './generation';
import { detectSignals } from './signals';
import { extractXmpProps } from './xmp';

export { decodeUserComment } from './exif';
export { detectGenerationChunk } from './generation';
export { extractXmpProps } from './xmp';

/** Parses the file once into the context every detector works from. */
export async function buildMetadataContext(input: ArrayBuffer | Uint8Array): Promise<MetadataContext> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const [container, exif] = await Promise.all([parseContainer(bytes), readExif(bytes)]);
  const camera = cameraRecord(exif);
  const xmpText = container.xmp.join('\n');
  const userComment = userCommentText(exif);
  const allText = [
    xmpText,
    ...container.textChunks.map((c) => c.text),
    ...container.comments,
    stringifyValue(exif.iptc),
  ].join('\n');
  return {
    container,
    exif,
    camera,
    xmpText,
    xmpProps: extractXmpProps(xmpText),
    userComment,
    allText,
    generation: detectGenerationChunk(container.textChunks) ?? detectGenerationInUserComment(userComment),
  };
}

/** Reads every metadata block of an image and turns it into provenance signals. */
export async function analyzeMetadata(input: ArrayBuffer | Uint8Array): Promise<MetadataReport> {
  const ctx = await buildMetadataContext(input);
  return {
    format: ctx.container.format,
    width: ctx.container.width,
    height: ctx.container.height,
    hasC2paPayload: ctx.container.hasC2pa,
    signals: detectSignals(ctx),
    fields: collectFields(ctx),
    generation: ctx.generation,
  };
}
