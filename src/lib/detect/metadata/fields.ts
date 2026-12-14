import type { MetaField } from '../types';
import type { MetadataContext } from './context';
import { stringifyValue } from './exif';

export const MAX_FIELD_LENGTH = 600;
/** Values longer than this are binary blobs or thumbnails, not worth listing. */
const MAX_SOURCE_LENGTH = 4000;

const GROUP_LABELS: Record<string, string> = { ifd0: 'EXIF', exif: 'EXIF', gps: 'GPS', iptc: 'IPTC' };

const clip = (value: string) => value.slice(0, MAX_FIELD_LENGTH);

/** Flattens every metadata block into display rows. */
export function collectFields({ exif, xmpProps, container, userComment }: MetadataContext): MetaField[] {
  const fields: MetaField[] = [];
  for (const [group, record] of Object.entries(exif)) {
    if (!record || typeof record !== 'object' || record instanceof Uint8Array) continue;
    for (const [key, raw] of Object.entries(record)) {
      const value = stringifyValue(raw);
      if (value && value.length <= MAX_SOURCE_LENGTH) {
        fields.push({ group: GROUP_LABELS[group] ?? group.toUpperCase(), key, value: clip(value) });
      }
    }
  }
  if (userComment && !fields.some((f) => f.key === 'UserComment')) {
    fields.push({ group: 'EXIF', key: 'UserComment', value: clip(userComment) });
  }
  for (const [key, value] of Object.entries(xmpProps)) fields.push({ group: 'XMP', key, value: clip(value) });
  for (const chunk of container.textChunks) {
    fields.push({ group: `PNG ${chunk.chunk}`, key: chunk.keyword, value: clip(chunk.text) });
  }
  for (const comment of container.comments) fields.push({ group: 'JPEG comment', key: 'COM', value: clip(comment) });
  return fields;
}
