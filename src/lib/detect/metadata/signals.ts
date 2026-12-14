import type { TextChunk } from '../container';
import { DIGITAL_SOURCE_TYPES, findDigitalSourceTypes, matchGenerators } from '../generators';
import type { Signal, SignalSource, Strength } from '../types';
import type { MetadataContext } from './context';
import { stringifyValue } from './exif';

export type SignalDetector = (ctx: MetadataContext) => Signal[];

const DETAIL_LENGTH = 200;

export const generationSignals: SignalDetector = ({ generation, container }) =>
  generation
    ? [
        {
          id: 'gen-params',
          title: `Embedded generation parameters from ${generation.tool}`,
          detail: generation.text.slice(0, 300),
          direction: 'ai',
          strength: 'conclusive',
          source: container.format === 'png' ? 'png' : 'exif',
        },
      ]
    : [];

function strengthFor(direction: Signal['direction']): Strength {
  if (direction === 'ai') return 'conclusive';
  if (direction === 'ai-edit') return 'strong';
  if (direction === 'real') return 'moderate';
  return 'info';
}

/** IPTC Digital Source Type, wherever it appears (XMP, IPTC, PNG text, comments). */
export const sourceTypeSignals: SignalDetector = ({ allText }) =>
  findDigitalSourceTypes(allText).flatMap((code) => {
    const def = DIGITAL_SOURCE_TYPES[code];
    if (!def) return [];
    return [
      {
        id: `dst-${code}`,
        title: `IPTC Digital Source Type: ${code}`,
        detail: def.label,
        direction: def.direction,
        strength: strengthFor(def.direction),
        source: 'xmp' as const,
      },
    ];
  });

/** IPTC Photo Metadata 2025: AI System Used / AI Prompt Information. */
export const iptcAiSystemSignals: SignalDetector = ({ xmpProps }) => {
  const system = xmpProps['Iptc4xmpExt:AISystemUsed'];
  const prompt = xmpProps['Iptc4xmpExt:AIPromptInformation'];
  if (!(system || prompt)) return [];
  return [
    {
      id: 'iptc-ai-system',
      title: `IPTC AI System Used${system ? `: ${system}` : ''}`,
      detail: prompt ? `Prompt: ${prompt.slice(0, DETAIL_LENGTH)}` : undefined,
      direction: 'ai',
      strength: 'conclusive',
      source: 'xmp',
    },
  ];
};

/** China's mandatory implicit AIGC label (GB 45438-2025 / TC260), written to XMP, EXIF or PNG text. */
export const aigcLabelSignals: SignalDetector = ({ xmpProps, container, allText }) => {
  const label =
    Object.entries(xmpProps).find(([key]) => /:AIGC$/i.test(key))?.[1] ??
    container.textChunks.find((c) => c.keyword.toUpperCase() === 'AIGC')?.text ??
    (/"?AIGC"?\s*[:=]\s*\{?[^}]*Label/i.test(allText) ? 'present' : undefined);
  if (!label) return [];
  return [
    {
      id: 'aigc-label',
      title: 'AIGC implicit label (GB 45438-2025 / TC260)',
      detail: label.slice(0, DETAIL_LENGTH),
      direction: 'ai',
      strength: 'conclusive',
      source: 'xmp',
    },
  ];
};

interface ToolField {
  name: string;
  value: string;
  source: SignalSource;
  /** Field identifies the producing software (vs. free text such as a caption). */
  identifiesTool: boolean;
}

/** Longest PNG text searched for generator names. */
const MAX_CHUNK_TEXT = 5000;
const TOOL_CHUNK_KEYWORDS = /^(software|source|generator|author|title|comment)$/i;

type FieldFactory = (name: string, value: unknown, source: SignalSource) => ToolField;

/** A field that names the producing software. */
const toolField: FieldFactory = (name, value, source) => ({
  name,
  value: stringifyValue(value),
  source,
  identifiesTool: true,
});

/** Free text, such as a caption, that may mention a tool in passing. */
const textField: FieldFactory = (name, value, source) => ({ ...toolField(name, value, source), identifiesTool: false });

const pngTextField = (chunk: TextChunk) =>
  (TOOL_CHUNK_KEYWORDS.test(chunk.keyword) ? toolField : textField)(
    `PNG ${chunk.keyword}`,
    chunk.text.slice(0, MAX_CHUNK_TEXT),
    'png'
  );

export function toolFields({ camera, exif, xmpProps, userComment, container }: MetadataContext): ToolField[] {
  const iptc = exif.iptc ?? {};
  return [
    toolField('EXIF Software', camera.Software, 'exif'),
    toolField('EXIF Make', camera.Make, 'exif'),
    toolField('EXIF Model', camera.Model, 'exif'),
    textField('EXIF Artist', camera.Artist, 'exif'),
    textField('EXIF ImageDescription', camera.ImageDescription, 'exif'),
    textField('EXIF UserComment', userComment, 'exif'),
    textField('EXIF Copyright', camera.Copyright, 'exif'),
    toolField('IPTC Credit', iptc.Credit, 'iptc'),
    textField('IPTC Byline', iptc.Byline, 'iptc'),
    textField('IPTC Caption', iptc.Caption, 'iptc'),
    textField('IPTC Source', iptc.Source, 'iptc'),
    toolField('XMP CreatorTool', xmpProps['xmp:CreatorTool'], 'xmp'),
    toolField('XMP Software', xmpProps['tiff:Software'], 'xmp'),
    toolField('XMP History', xmpProps['stEvt:softwareAgent'], 'xmp'),
    toolField('XMP Credit', xmpProps['photoshop:Credit'], 'xmp'),
    textField('XMP Creator', xmpProps['dc:creator'], 'xmp'),
    textField('XMP Description', xmpProps['dc:description'], 'xmp'),
    textField('XMP Title', xmpProps['dc:title'], 'xmp'),
    ...container.textChunks.map(pngTextField),
    ...container.comments.map((comment) => textField('JPEG comment', comment, 'jpeg')),
  ].filter((field) => field.value);
}

/** Generator names in fields that identify software (strong) or in free text (moderate). */
export const toolNameSignals: SignalDetector = (ctx) =>
  toolFields(ctx).flatMap((f) =>
    matchGenerators(f.value).map(
      (g): Signal => ({
        id: `gen-${g.name}-${f.name}`,
        title: `${f.name} mentions ${g.name}`,
        detail: f.value.slice(0, DETAIL_LENGTH),
        direction: g.editOnly ? 'ai-edit' : 'ai',
        strength: f.identifiesTool ? 'strong' : 'moderate',
        source: f.source,
      })
    )
  );

const EXPOSURE_KEYS = [
  'ExposureTime',
  'FNumber',
  'ISO',
  'FocalLength',
  'LensModel',
  'ShutterSpeedValue',
  'ApertureValue',
];
/** Exposure fields needed before camera EXIF counts as moderate evidence. */
export const MIN_EXPOSURE_FIELDS = 3;

function cameraName(make: string, model: string): string {
  return model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`;
}

export const cameraSignals: SignalDetector = ({ camera, exif }) => {
  const signals: Signal[] = [];
  const make = stringifyValue(camera.Make).trim();
  const model = stringifyValue(camera.Model).trim();
  const exposure = EXPOSURE_KEYS.filter((k) => camera[k] != null);
  const generatorAsCamera = matchGenerators(`${make} ${model}`).length > 0;

  if (make && model && !generatorAsCamera) {
    const full = exposure.length >= MIN_EXPOSURE_FIELDS;
    signals.push({
      id: 'camera',
      title: `Camera: ${cameraName(make, model)}`,
      detail: full
        ? `Full exposure data present (${exposure.join(', ')}). Can be forged, but generators rarely write it.`
        : 'Camera make/model present but little exposure data.',
      direction: 'real',
      strength: full ? 'moderate' : 'weak',
      source: 'exif',
    });
  }
  if (exif.gps && (exif.gps.latitude != null || exif.gps.GPSLatitude != null)) {
    signals.push({ id: 'gps', title: 'GPS location recorded', direction: 'real', strength: 'weak', source: 'exif' });
  }
  const captured = stringifyValue(camera.DateTimeOriginal);
  if (captured) {
    signals.push({
      id: 'dto',
      title: `Capture time: ${captured}`,
      direction: 'real',
      strength: 'weak',
      source: 'exif',
    });
  }
  return signals;
};

const EDITORS = /photoshop|lightroom|gimp|affinity|capture one|darktable|snapseed|pixelmator|luminar|paint\.net|canva/i;

export const editorSignals: SignalDetector = ({ camera, xmpProps }) => {
  const software = stringifyValue(camera.Software) || xmpProps['xmp:CreatorTool'] || '';
  if (!EDITORS.test(software)) return [];
  return [
    {
      id: 'editor',
      title: `Processed with ${software.slice(0, 60)}`,
      detail: 'Editing software was used; that by itself says nothing about AI generation.',
      direction: 'neutral',
      strength: 'info',
      source: 'exif',
    },
  ];
};

export const c2paPayloadSignals: SignalDetector = ({ container }) =>
  container.hasC2pa
    ? [
        {
          id: 'c2pa-payload',
          title: 'C2PA Content Credentials payload present',
          detail: 'See the Content Credentials section for the verified manifest.',
          direction: 'neutral',
          strength: 'info',
          source: 'c2pa',
        },
      ]
    : [];

/** Output sizes that popular generators emit by default. */
export const GENERATOR_SIZES: ReadonlySet<string> = new Set([
  '512x512',
  '768x768',
  '1024x1024',
  '2048x2048',
  '1792x1024', // DALL·E 3
  '1024x1792',
  '1536x1024', // GPT-Image
  '1024x1536',
  '1344x768', // SDXL buckets
  '768x1344',
  '1216x832',
  '832x1216',
  '1152x896',
  '896x1152',
  '1536x640',
  '640x1536',
  '1456x816', // Midjourney
  '816x1456',
  '1232x928',
  '928x1232',
  '1312x816',
  '816x1312',
  '1408x768', // Imagen / Gemini
  '768x1408',
  '1280x896',
  '896x1280',
]);

export const dimensionSignals: SignalDetector = ({ container, camera }) => {
  const { width, height } = container;
  if (!(width && height) || camera.Make || !GENERATOR_SIZES.has(`${width}x${height}`)) return [];
  return [
    {
      id: 'size',
      title: `Dimensions ${width}×${height} match a common AI generator output size`,
      detail: 'Weak hint only – many real images share these sizes.',
      direction: 'ai',
      strength: 'weak',
      source: 'file',
    },
  ];
};

export const missingMetadataSignals: SignalDetector = ({ container }) => {
  const { hasExif, xmp, textChunks, hasIptc, hasC2pa } = container;
  if (hasExif || xmp.length || textChunks.length || hasIptc || hasC2pa) return [];
  return [
    {
      id: 'stripped',
      title: 'No metadata found',
      detail:
        'Typical of AI output, screenshots, messaging apps and social-media re-uploads. Neither proves nor disproves AI generation.',
      direction: 'neutral',
      strength: 'info',
      source: 'file',
    },
  ];
};

/** All detectors, in the order their findings are listed. */
export const SIGNAL_DETECTORS: readonly SignalDetector[] = [
  generationSignals,
  sourceTypeSignals,
  iptcAiSystemSignals,
  aigcLabelSignals,
  toolNameSignals,
  cameraSignals,
  editorSignals,
  c2paPayloadSignals,
  dimensionSignals,
  missingMetadataSignals,
];

/** Runs every detector and drops duplicate ids (first finding wins). */
export function detectSignals(ctx: MetadataContext, detectors = SIGNAL_DETECTORS): Signal[] {
  const seen = new Set<string>();
  return detectors
    .flatMap((detect) => detect(ctx))
    .filter((s) => {
      if (seen.has(s.id)) return false;
      seen.add(s.id);
      return true;
    });
}
