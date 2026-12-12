import type { AuthFileItem } from '@/types';

const globalEndpoint = 'https://discoveryengine.googleapis.com';
const regionEndpoints = new Map([
  ['global', globalEndpoint],
  ['us', 'https://us-discoveryengine.googleapis.com'],
  ['eu', 'https://eu-discoveryengine.googleapis.com'],
  ['ca', 'https://ca-discoveryengine.googleapis.com'],
  ['au', 'https://au-discoveryengine.googleapis.com'],
  ['in', 'https://in-discoveryengine.googleapis.com'],
  ['kr', 'https://kr-discoveryengine.googleapis.com'],
  ['sg', 'https://sg-discoveryengine.googleapis.com'],
  ['br', 'https://br-discoveryengine.googleapis.com'],
  ['asia-northeast1', 'https://asia-northeast1-discoveryengine.googleapis.com'],
  ['europe-west2', 'https://europe-west2-discoveryengine.googleapis.com'],
]);
export const ENTERPRISE_REGIONS: readonly string[] = [...regionEndpoints.keys()];
export const ENTERPRISE_RESOURCE_FIELDS = [
  'projectId',
  'location',
  'collectionId',
  'engineId',
  'assistantId',
] as const;
export type EnterpriseResources = Record<(typeof ENTERPRISE_RESOURCE_FIELDS)[number], string>;

export function enterpriseResources(
  binding: AuthFileItem['geminiEnterprise']
): EnterpriseResources {
  return {
    projectId: binding?.projectId?.trim() ?? '',
    location: binding?.location?.trim() || 'global',
    collectionId: binding?.collectionId?.trim() || 'default_collection',
    engineId: binding?.engineId?.trim() ?? '',
    assistantId: binding?.assistantId?.trim() || 'default_assistant',
  };
}

export function enterpriseRegionOptions(current: string) {
  const values = regionEndpoints.has(current)
    ? ENTERPRISE_REGIONS
    : [current, ...ENTERPRISE_REGIONS];
  return values.map((value) => ({ value, label: value }));
}

export function enterpriseRegionEndpoint(region: string): string {
  return regionEndpoints.get(region) ?? globalEndpoint;
}

export function sameEnterpriseResources(a: EnterpriseResources, b: EnterpriseResources) {
  return ENTERPRISE_RESOURCE_FIELDS.every((field) => a[field].trim() === b[field].trim());
}

export function validEnterpriseResources(value: EnterpriseResources) {
  return ENTERPRISE_RESOURCE_FIELDS.every((field) => /^[A-Za-z0-9_-]+$/.test(value[field].trim()));
}

export function serializeEnterpriseResources(value: EnterpriseResources) {
  return {
    project_id: value.projectId.trim(),
    location: value.location.trim(),
    collection_id: value.collectionId.trim(),
    engine_id: value.engineId.trim(),
    assistant_id: value.assistantId.trim(),
  };
}
