import type { EnterpriseModelPolicyMode, EnterpriseModelPolicyState } from '@/types/authFile';
import { isModelExcluded } from './constants';

const ARGON_FAMILY_MODELS = ['gemini-4-argon', 'gemini-4-carbon'];
export const ENTERPRISE_HYDROGEN_MODEL = 'gemini-4-hydrogen';
const PAID_MODEL_GROUP = [...ARGON_FAMILY_MODELS, ENTERPRISE_HYDROGEN_MODEL];

function isConfirmedPaid(snapshot?: EnterpriseModelPolicyState): boolean {
  const subscription = snapshot?.subscription;
  return (
    (subscription?.status === 'ok' || subscription?.status === 'stale') &&
    subscription.freeTrial === false
  );
}

function isConfirmedTrial(snapshot?: EnterpriseModelPolicyState): boolean {
  const subscription = snapshot?.subscription;
  return (
    (subscription?.status === 'ok' || subscription?.status === 'stale') &&
    subscription.freeTrial === true
  );
}

function upstreamModelName(model: string): string {
  return model
    .trim()
    .replace(/^.*\//, '')
    .replace(/\([^()]*\)$/, '');
}

export function enterpriseHidesTrialModel(
  snapshot: EnterpriseModelPolicyState | undefined,
  model: string
): boolean {
  return (
    snapshot?.subscription.freeTrial === true &&
    snapshot.allModelsEnabled !== true &&
    /^gemini-4(?:$|[-.])/i.test(upstreamModelName(model))
  );
}

export function enterpriseModelPolicyLabel(mode: string, snapshot?: EnterpriseModelPolicyState) {
  const paidGroup =
    isConfirmedPaid(snapshot) && (mode === 'argon_only' || mode === 'exclude_argon');
  return 'gemini_enterprise.policy.mode_' + mode + (paidGroup ? '_paid' : '');
}

export const ENTERPRISE_MODEL_POLICIES = [
  'auto',
  'catalog',
  'argon_only',
  'exclude_argon',
  'custom',
] as const;

export type EnterprisePolicyDraft = {
  mode: EnterpriseModelPolicyMode;
  whitelistEnabled: boolean;
  allowedText: string;
  touched: { mode: boolean; allowed: boolean };
};

export type EnterprisePolicyField =
  'enterpriseModelPolicy' | 'enterpriseWhitelistEnabled' | 'enterpriseAllowedModelsText';

export function readEnterprisePolicy(value: Record<string, unknown>): EnterprisePolicyDraft {
  const mode = ENTERPRISE_MODEL_POLICIES.find((entry) => entry === value.model_policy) ?? 'auto';
  return {
    mode,
    whitelistEnabled: Array.isArray(value.allowed_models),
    allowedText: Array.isArray(value.allowed_models)
      ? value.allowed_models
          .filter((entry): entry is string => typeof entry === 'string')
          .join('\n')
      : '',
    touched: { mode: false, allowed: false },
  };
}

export function enterprisePolicyRoutingPaused(snapshot?: EnterpriseModelPolicyState): boolean {
  if (!snapshot || enterpriseForcesArgon(snapshot, ARGON_FAMILY_MODELS[0])) return false;
  if (
    snapshot.status === 'blocked' ||
    (!snapshot.allModelsEnabled &&
      snapshot.mode === 'custom' &&
      snapshot.allowedModels?.length === 0) ||
    (snapshot.catalogKnown && snapshot.effectiveModels.length === 0)
  )
    return true;
  if (snapshot.enforcedAllowedModels === undefined) return false;
  const candidates = finitePolicyCandidates(
    snapshot.effectiveMode,
    snapshot.allowedModels,
    snapshot.enforcedAllowedModels,
    isConfirmedPaid(snapshot)
  );
  return Boolean(
    candidates &&
    !candidates.some((id) =>
      policyAllowsModel(
        id,
        snapshot.effectiveMode,
        snapshot.allowedModels,
        [...snapshot.excludedModels, ...snapshot.globalExcludedModels],
        snapshot
      )
    )
  );
}

export function enterpriseForcesArgon(
  snapshot: EnterpriseModelPolicyState | undefined,
  model: string
): boolean {
  return (
    snapshot?.argonForceEnabled === true &&
    isConfirmedPaid(snapshot) &&
    ARGON_FAMILY_MODELS.includes(model.replace(/^models\//, ''))
  );
}

export function enterpriseEnforcedModelAllowed(
  snapshot: EnterpriseModelPolicyState | undefined,
  model: string
): boolean {
  const upstream = upstreamModelName(model);
  if (enterpriseHidesTrialModel(snapshot, upstream)) return false;
  if (
    upstream.toLowerCase() === ENTERPRISE_HYDROGEN_MODEL &&
    !isConfirmedPaid(snapshot) &&
    !(isConfirmedTrial(snapshot) && snapshot?.allModelsEnabled === true)
  )
    return false;
  if (
    isModelExcluded(upstream, 'gemini-enterprise', {
      'gemini-enterprise': snapshot?.enforcedExcludedModels ?? [],
    })
  )
    return false;
  return (
    !Array.isArray(snapshot?.enforcedAllowedModels) ||
    snapshot.enforcedAllowedModels.includes(model)
  );
}

export function enterprisePolicyModelSelectable(
  model: string,
  snapshot: EnterpriseModelPolicyState | undefined,
  excluded: string[]
): boolean {
  return (
    !isAutoModel(model) &&
    enterpriseEnforcedModelAllowed(snapshot, model) &&
    !isModelExcluded(model, 'gemini-enterprise', {
      'gemini-enterprise': [...excluded, ...(snapshot?.globalExcludedModels ?? [])],
    })
  );
}

function isAutoModel(model: string): boolean {
  return /^(?:auto|default)$|^auto-|-auto$/i.test(model);
}

function finitePolicyCandidates(
  mode: string,
  allowed: string[] | null,
  enforced: string[] | null,
  paid: boolean
): string[] | null {
  if (enforced !== null) return enforced;
  if (mode === 'argon_only') return paid ? PAID_MODEL_GROUP : ARGON_FAMILY_MODELS;
  return mode === 'custom' ? allowed : null;
}

function policyAllowsModel(
  id: string,
  mode: string,
  allowed: string[] | null,
  excluded: string[],
  snapshot: EnterpriseModelPolicyState
): boolean {
  if (!enterpriseEnforcedModelAllowed(snapshot, id)) return false;
  const group = isConfirmedPaid(snapshot) ? PAID_MODEL_GROUP : ARGON_FAMILY_MODELS;
  if (mode === 'argon_only' && !group.includes(id)) return false;
  if (mode === 'exclude_argon' && group.includes(id)) return false;
  if (mode === 'custom' && allowed && !allowed.includes(id)) return false;
  if (
    (mode === 'argon_only' ||
      mode === 'exclude_argon' ||
      (mode === 'custom' && allowed) ||
      excluded.length > 0 ||
      isConfirmedTrial(snapshot) ||
      (snapshot.enforcedExcludedModels?.length ?? 0) > 0 ||
      Array.isArray(snapshot.enforcedAllowedModels)) &&
    isAutoModel(id)
  )
    return false;
  return !isModelExcluded(id, 'gemini-enterprise', { 'gemini-enterprise': excluded });
}

export function parseEnterpriseAllowedModels(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\n,]+/)
        .map((entry) => entry.trim())
        .filter(Boolean)
    ),
  ];
}

export function enterprisePolicyError(draft?: EnterprisePolicyDraft): string | null {
  if (!draft?.whitelistEnabled || !draft.touched.allowed) return null;
  return parseEnterpriseAllowedModels(draft.allowedText).some(
    (entry) => entry.includes(String.fromCharCode(0)) || /[*?\s(),/\\]/.test(entry)
  )
    ? 'gemini_enterprise.policy.invalid_allowed'
    : null;
}

export function buildEnterprisePolicyPatch(
  original: Record<string, unknown>,
  draft?: EnterprisePolicyDraft,
  supported = false
): { model_policy?: EnterpriseModelPolicyMode; allowed_models?: string[] | null } {
  if (!supported || !draft) return {};
  const patch: { model_policy?: EnterpriseModelPolicyMode; allowed_models?: string[] | null } = {};
  if (draft.touched.mode && draft.mode !== (original.model_policy ?? 'auto')) {
    patch.model_policy = draft.mode;
  }
  if (draft.touched.allowed) {
    const next = draft.whitelistEnabled ? parseEnterpriseAllowedModels(draft.allowedText) : null;
    if (JSON.stringify(next) !== JSON.stringify(original.allowed_models ?? null)) {
      patch.allowed_models = next;
    }
  }
  return patch;
}

export function enterprisePolicyHasChanges(
  original: Record<string, unknown>,
  draft?: EnterprisePolicyDraft,
  supported = false
): boolean {
  return (
    supported &&
    (Boolean(enterprisePolicyError(draft)) ||
      Object.keys(buildEnterprisePolicyPatch(original, draft, supported)).length > 0)
  );
}

export function enterprisePolicyPreview(
  draft: EnterprisePolicyDraft,
  snapshot: EnterpriseModelPolicyState | undefined,
  excluded: string[]
): string[] | null {
  const allModels = snapshot?.allModelsEnabled === true;
  const allowed =
    !allModels && draft.whitelistEnabled ? parseEnterpriseAllowedModels(draft.allowedText) : null;
  const forced = ARGON_FAMILY_MODELS.filter((id) => enterpriseForcesArgon(snapshot, id));
  if (draft.mode === 'custom' && allowed?.length === 0) return forced;
  if (!snapshot) return null;
  let effective: string = allModels ? 'catalog' : draft.mode;
  if (allModels && snapshot.status === 'blocked') return forced;
  if (!allModels && draft.mode === 'auto') {
    const subscription = snapshot.subscription;
    if (subscription.status !== 'ok' && subscription.status !== 'stale') return forced;
    effective = 'catalog';
  }
  excluded = [...excluded, ...snapshot.globalExcludedModels];
  const allows = (id: string) => policyAllowsModel(id, effective, allowed, excluded, snapshot);
  if (snapshot.enforcedAllowedModels !== undefined) {
    const candidates = finitePolicyCandidates(
      effective,
      allowed,
      snapshot.enforcedAllowedModels,
      isConfirmedPaid(snapshot)
    );
    if (candidates && !candidates.some(allows)) return forced;
  }
  if (!snapshot.catalogKnown) return forced.length ? forced : null;
  const models = snapshot.catalogModels
    .filter(
      (entry) =>
        (!snapshot.enforcedExcludedModels?.length && !isConfirmedTrial(snapshot)) ||
        entry.displayName?.trim().toLowerCase() !== 'auto'
    )
    .map((entry) => entry.id)
    .filter(allows);
  return [...new Set([...models, ...forced])];
}
