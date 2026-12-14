import type { GenerationInfo } from '../types';

interface KeyedText {
  keyword: string;
  text: string;
}

type Lookup = (keyword: string) => string | undefined;

function lookup(chunks: KeyedText[]): Lookup {
  const map = new Map(chunks.map((c) => [c.keyword.toLowerCase(), c.text]));
  return (keyword) => map.get(keyword.toLowerCase());
}

const A1111_MARKERS = [/Steps:\s*\d+/, /Sampler:/, /Negative prompt:/];

function fromParameters(params: string): GenerationInfo {
  if (params.includes('sui_image_params')) return { tool: 'SwarmUI', text: params };
  if (/fooocus/i.test(params)) return { tool: 'Fooocus', text: params };
  if (A1111_MARKERS.some((re) => re.test(params))) {
    const forge = /Version:\s*f\d/.test(params);
    return { tool: forge ? 'Stable Diffusion WebUI Forge' : 'Stable Diffusion WebUI (AUTOMATIC1111)', text: params };
  }
  return { tool: 'Unknown generator (parameters chunk)', text: params };
}

function fromComfyUi(get: Lookup): GenerationInfo | undefined {
  const prompt = get('prompt');
  const workflow = get('workflow');
  if (prompt && /"class_type"/.test(prompt)) return { tool: 'ComfyUI', text: prompt };
  if (workflow && /"nodes"/.test(workflow)) return { tool: 'ComfyUI', text: workflow };
  return undefined;
}

function fromNovelAi(get: Lookup): GenerationInfo | undefined {
  if (!/novelai/i.test(get('Software') ?? '')) return undefined;
  return { tool: 'NovelAI', text: [get('Description'), get('Comment')].filter(Boolean).join('\n\n') };
}

function firstPresent(get: Lookup, keywords: string[]): [string, string] | undefined {
  for (const k of keywords) {
    const text = get(k);
    if (text) return [k, text];
  }
  return undefined;
}

/**
 * Recognises the generation-parameter formats that local and hosted
 * generators write into PNG text chunks.
 */
export function detectGenerationChunk(chunks: KeyedText[]): GenerationInfo | undefined {
  const get = lookup(chunks);

  const params = get('parameters');
  if (params) return fromParameters(params);

  const known = fromComfyUi(get) ?? fromNovelAi(get);
  if (known) return known;

  const invoke = firstPresent(get, ['invokeai_metadata', 'invokeai_graph', 'sd-metadata', 'Dream']);
  if (invoke) return { tool: 'InvokeAI', text: invoke[1] };

  const fooocus = get('fooocus_scheme');
  if (fooocus) return { tool: 'Fooocus', text: fooocus };

  const description = get('Description');
  if (description && /Job ID:/i.test(description)) return { tool: 'Midjourney', text: description };

  const generic = firstPresent(get, ['generation_data', 'sd_metadata', 'ai_metadata', 'negative_prompt']);
  if (generic) return { tool: `Generator metadata (${generic[0]})`, text: generic[1] };

  const prompt = get('prompt');
  if (prompt) return { tool: 'Unknown generator (prompt chunk)', text: prompt };
  return undefined;
}

/** A1111 writes its parameters into EXIF UserComment when saving JPEG/WebP. */
export function detectGenerationInUserComment(userComment: string): GenerationInfo | undefined {
  return /Steps:\s*\d+.*Sampler:/s.test(userComment)
    ? { tool: 'Stable Diffusion WebUI (EXIF UserComment)', text: userComment }
    : undefined;
}
