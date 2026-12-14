import type { ContainerInfo } from '../container';
import type { GenerationInfo } from '../types';
import type { ExifGroups, ExifRecord } from './exif';

/** Everything the signal detectors may look at, parsed once. */
export interface MetadataContext {
  container: ContainerInfo;
  exif: ExifGroups;
  /** IFD0 + EXIF sub-IFD merged. */
  camera: ExifRecord;
  xmpText: string;
  xmpProps: Record<string, string>;
  userComment: string;
  /** All free-text metadata concatenated, for vocabulary searches. */
  allText: string;
  generation?: GenerationInfo;
}
