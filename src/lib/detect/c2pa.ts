import { type C2pa, createC2pa, Reader } from '@contentauth/c2pa-web';
import { EMPTY_C2PA, isMissingManifestError, type ManifestStoreJson, summarizeManifestStore } from './c2pa-summary';
import type { C2paReport } from './types';

/** Served at a fixed path by the dev server (src/index.ts) and copied there by build.ts. */
export const C2PA_WASM_PATH = 'c2pa.wasm';

let instance: Promise<C2pa> | null = null;

function getC2pa(): Promise<C2pa> {
  instance ??= createC2pa({ wasmSrc: new URL(C2PA_WASM_PATH, document.baseURI).href }).catch((e) => {
    instance = null;
    throw e;
  });
  return instance;
}

/** Reads and validates C2PA Content Credentials using the official c2pa-rs WebAssembly build. */
export async function readContentCredentials(file: Blob): Promise<C2paReport> {
  let reader: Reader | null = null;
  try {
    reader = await Reader.fromBlob(await getC2pa(), file.type || undefined, file);
    if (!reader) return { ...EMPTY_C2PA };
    return summarizeManifestStore((await reader.manifestStore()) as ManifestStoreJson);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return isMissingManifestError(message) ? { ...EMPTY_C2PA } : { ...EMPTY_C2PA, error: message };
  } finally {
    await reader?.free().catch(() => {});
  }
}
