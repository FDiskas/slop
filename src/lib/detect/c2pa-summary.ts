import { DIGITAL_SOURCE_TYPES, matchGenerators } from './generators';
import type { C2paAction, C2paReport, Signal } from './types';

/*
 * The subset of the c2pa-rs manifest store JSON this module reads. Everything
 * is optional: the data comes from arbitrary files.
 */
export interface ActionJson {
  action?: string;
  digitalSourceType?: string;
  parameters?: { digitalSourceType?: string };
  softwareAgent?: string | { name?: string; version?: string };
  when?: string;
  description?: string;
}

export interface ManifestJson {
  title?: string;
  claim_generator?: string;
  claim_generator_info?: { name?: string; version?: string }[];
  signature_info?: { issuer?: string; common_name?: string; time?: string };
  assertions?: { label?: unknown; data?: { actions?: ActionJson[] } }[];
  ingredients?: { title?: string; instance_id?: string }[];
}

export interface ManifestStoreJson {
  active_manifest?: string;
  manifests?: Record<string, ManifestJson>;
  validation_status?: { code?: string; explanation?: string }[];
  validation_state?: string;
}

const nameWithVersion = (o: { name?: string; version?: string }) => [o.name, o.version].filter(Boolean).join(' ');

function agentName(agent: ActionJson['softwareAgent']): string | undefined {
  if (!agent) return undefined;
  return typeof agent === 'string' ? agent : nameWithVersion(agent) || undefined;
}

/** Last path segment of an IPTC digital source type URI, e.g. "trainedAlgorithmicMedia". */
export function sourceTypeCode(uri: string | undefined): string | undefined {
  return uri?.match(/([A-Za-z]+)\/?$/)?.[1];
}

const sourceTypeOf = (action: C2paAction) => {
  const code = sourceTypeCode(action.digitalSourceType);
  const def = code ? DIGITAL_SOURCE_TYPES[code] : undefined;
  return code && def ? { code, def } : undefined;
};

export function manifestActions(manifest: ManifestJson): C2paAction[] {
  return (manifest.assertions ?? [])
    .filter((a) => typeof a.label === 'string' && a.label.startsWith('c2pa.actions'))
    .flatMap((a) => a.data?.actions ?? [])
    .map((act) => ({
      action: String(act.action ?? 'unknown'),
      digitalSourceType: act.digitalSourceType ?? act.parameters?.digitalSourceType,
      softwareAgent: agentName(act.softwareAgent),
      when: act.when,
      description: act.description,
    }));
}

export function claimGenerator(manifest: ManifestJson): string | undefined {
  const names = (manifest.claim_generator_info ?? []).map(nameWithVersion).filter(Boolean);
  return names.join(', ') || manifest.claim_generator || undefined;
}

/** C2PA success codes, e.g. claimSignature.validated, assertion.dataHash.match, signingCredential.trusted. */
const SUCCESS_CODE = /\.(validated|match|trusted|insideValidity)$|success/i;

/** Validation codes that are not a success, formatted for display. */
export function validationErrors(store: ManifestStoreJson): string[] {
  return (store.validation_status ?? [])
    .filter((s) => !SUCCESS_CODE.test(String(s.code ?? '')))
    .map((s) => `${s.code}${s.explanation ? `: ${s.explanation}` : ''}`);
}

const isValid = (state: string | undefined) => state === 'Valid' || state === 'Trusted';
const c2paSignal = (signal: Omit<Signal, 'source'>): Signal => ({ ...signal, source: 'c2pa' });
const suffix = (prefix: string, value: string | undefined) => (value ? `${prefix}${value}` : '');

/** Signals from the digital source type recorded on each action of the active manifest. */
function actionSignals(report: C2paReport, signer: string): Signal[] {
  const valid = isValid(report.validationState);
  return report.actions.flatMap((action): Signal[] => {
    const source = sourceTypeOf(action);
    if (!source) return [];
    const { code, def } = source;
    const tool = suffix(' · tool: ', action.softwareAgent);
    switch (def.direction) {
      case 'ai':
        return [
          c2paSignal({
            id: `c2pa-ai-${code}`,
            title: `Content Credentials declare AI generation (${action.action})`,
            detail: `${def.label}${tool}${suffix(' · signed by ', signer)}`,
            direction: 'ai',
            strength: 'conclusive',
          }),
        ];
      case 'ai-edit':
        return [
          c2paSignal({
            id: `c2pa-edit-${code}`,
            title: `Content Credentials declare AI-assisted editing (${action.action})`,
            detail: `${def.label}${tool}`,
            direction: 'ai-edit',
            strength: 'strong',
          }),
        ];
      case 'neutral':
        return [
          c2paSignal({
            id: `c2pa-dst-${code}`,
            title: `Content Credentials source type: ${code}`,
            detail: def.label,
            direction: 'neutral',
            strength: 'info',
          }),
        ];
      case 'real':
        if (action.action !== 'c2pa.created') return [];
        return [
          c2paSignal({
            id: `c2pa-capture-${code}`,
            title: 'Content Credentials declare a camera capture',
            detail: `${def.label}${suffix(' · signed by ', signer)}${valid ? '' : ' · signature NOT valid'}`,
            direction: 'real',
            strength: valid ? 'strong' : 'weak',
          }),
        ];
      default:
        return [];
    }
  });
}

/** AI tools named by the claim generator or the actions' software agents. */
function toolSignals(report: C2paReport): Signal[] {
  const names = [report.claimGenerator, ...report.actions.map((a) => a.softwareAgent)].filter(Boolean).join(' | ');
  return matchGenerators(names).map((g) =>
    c2paSignal({
      id: `c2pa-gen-${g.name}`,
      title: `Content Credentials name AI tool: ${g.name}`,
      detail: names.slice(0, 200),
      direction: g.editOnly ? 'ai-edit' : 'ai',
      strength: 'strong',
    })
  );
}

/** Earlier manifests in the chain (ingredients) that declare AI generation. */
function ingredientSignals(store: ManifestStoreJson): Signal[] {
  return Object.entries(store.manifests ?? {}).flatMap(([label, manifest]): Signal[] => {
    if (label === store.active_manifest) return [];
    const aiAction = manifestActions(manifest).find((a) => sourceTypeOf(a)?.def.direction === 'ai');
    if (!aiAction) return [];
    return [
      c2paSignal({
        id: `c2pa-ingredient-${label}`,
        title: 'An ingredient of this image was AI-generated',
        detail: `${manifest.title ?? label}${suffix(' · ', aiAction.softwareAgent)}`,
        direction: 'ai-edit',
        strength: 'strong',
      }),
    ];
  });
}

function invalidSignal(report: C2paReport): Signal[] {
  if (isValid(report.validationState)) return [];
  return [
    c2paSignal({
      id: 'c2pa-invalid',
      title: 'Content Credentials failed validation',
      detail: report.validationErrors.slice(0, 3).join('; ') || 'The image may have been modified after signing.',
      direction: 'neutral',
      strength: 'info',
    }),
  ];
}

function describeActiveManifest(manifest: ManifestJson): Partial<C2paReport> {
  return {
    claimGenerator: claimGenerator(manifest),
    issuer: manifest.signature_info?.issuer ?? manifest.signature_info?.common_name,
    signedAt: manifest.signature_info?.time,
    title: manifest.title,
    actions: manifestActions(manifest),
    ingredients: (manifest.ingredients ?? []).map((i) => String(i.title ?? i.instance_id ?? 'ingredient')),
  };
}

/** Turns a c2pa-rs manifest store (as JSON) into a report with provenance signals. */
export function summarizeManifestStore(store: ManifestStoreJson): C2paReport {
  const manifests = store.manifests ?? {};
  const active = store.active_manifest ? manifests[store.active_manifest] : undefined;
  const errors = validationErrors(store);
  const base: C2paReport = {
    present: true,
    manifestCount: Object.keys(manifests).length,
    validationState: store.validation_state ?? (errors.length ? 'Invalid' : active ? 'Valid' : undefined),
    validationErrors: errors,
    actions: [],
    ingredients: [],
    signals: [],
    raw: store,
  };
  if (!active) return { ...base, error: 'Manifest store has no active manifest' };

  const report: C2paReport = { ...base, ...describeActiveManifest(active) };
  const signer = [report.issuer, report.claimGenerator].filter(Boolean).join(' · ');
  report.signals = [
    ...actionSignals(report, signer),
    ...toolSignals(report),
    ...ingredientSignals(store),
    ...invalidSignal(report),
  ];
  return report;
}

/** Report for a file without Content Credentials. */
export const EMPTY_C2PA: C2paReport = Object.freeze({
  present: false,
  manifestCount: 0,
  validationErrors: [],
  actions: [],
  ingredients: [],
  signals: [],
}) as C2paReport;

/** c2pa-rs reports a missing or unsupported manifest as an error; for us that simply means "none". */
export function isMissingManifestError(message: string): boolean {
  return /not found|no manifest|unsupported|JumbfNotFound|ProvenanceMissing/i.test(message);
}
