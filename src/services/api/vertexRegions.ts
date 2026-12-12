import { isRecord } from '@/utils/helpers';
import { apiClient } from './client';
import { guardConfigConnection } from './configValue';

export interface VertexRegionPreset {
  location: string;
  defaultModels: string[];
}

export interface VertexModelCandidate {
  model: string;
  locations: string[];
  retiredAt?: string;
}

export interface VertexRegionCatalog {
  testedAt: string;
  regions: VertexRegionPreset[];
  candidates: VertexModelCandidate[];
}

export interface VertexModelTestResult {
  authIndex: string;
  projectId: string;
  location: string;
  model: string;
  revision: string;
  checkedAt: string;
  elapsedMs: number;
  statusCode: number;
  success: boolean;
  googleStatus?: string;
  message?: string;
  modelVersion?: string;
}

const ROOT = '/vertex';

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

export function normalizeVertexRegionCatalog(value: unknown): VertexRegionCatalog {
  if (
    !isRecord(value) ||
    typeof value.tested_at !== 'string' ||
    !Array.isArray(value.regions) ||
    !Array.isArray(value.candidates)
  ) {
    throw new Error('Invalid Vertex region catalog.');
  }
  const regions = value.regions.map((item: unknown): VertexRegionPreset => {
    if (
      !isRecord(item) ||
      typeof item.location !== 'string' ||
      !isStringList(item.default_models)
    ) {
      throw new Error('Invalid Vertex region preset.');
    }
    return { location: item.location, defaultModels: item.default_models };
  });
  const candidates = value.candidates.map((item: unknown): VertexModelCandidate => {
    if (!isRecord(item) || typeof item.model !== 'string' || !isStringList(item.locations)) {
      throw new Error('Invalid Vertex model candidate.');
    }
    return {
      model: item.model,
      locations: item.locations,
      retiredAt: typeof item.retired_at === 'string' ? item.retired_at : undefined,
    };
  });
  return { testedAt: value.tested_at, regions, candidates };
}

export function normalizeVertexModelTest(value: unknown): VertexModelTestResult {
  if (
    !isRecord(value) ||
    typeof value.auth_index !== 'string' ||
    typeof value.project_id !== 'string' ||
    typeof value.location !== 'string' ||
    typeof value.model !== 'string' ||
    typeof value.revision !== 'string' ||
    typeof value.checked_at !== 'string' ||
    typeof value.elapsed_ms !== 'number' ||
    typeof value.status_code !== 'number' ||
    typeof value.success !== 'boolean'
  ) {
    throw new Error('Invalid Vertex model test result.');
  }
  return {
    authIndex: value.auth_index,
    projectId: value.project_id,
    location: value.location,
    model: value.model,
    revision: value.revision,
    checkedAt: value.checked_at,
    elapsedMs: value.elapsed_ms,
    statusCode: value.status_code,
    success: value.success && value.status_code === 200,
    googleStatus: typeof value.google_status === 'string' ? value.google_status : undefined,
    message: typeof value.message === 'string' ? value.message : undefined,
    modelVersion: typeof value.model_version === 'string' ? value.model_version : undefined,
  };
}

export const vertexRegionsApi = {
  async catalog(signal: AbortSignal): Promise<VertexRegionCatalog> {
    const assertConnection = guardConfigConnection();
    const response = await apiClient.get(`${ROOT}/regions`, { signal });
    assertConnection();
    return normalizeVertexRegionCatalog(response);
  },
  async testModel(
    authIndex: string,
    model: string,
    etag: string,
    signal: AbortSignal
  ): Promise<VertexModelTestResult> {
    const assertConnection = guardConfigConnection();
    const response = await apiClient.post(
      `${ROOT}/model-test`,
      { auth_index: authIndex, model },
      { headers: { 'If-Match': etag }, signal }
    );
    assertConnection();
    return normalizeVertexModelTest(response);
  },
};
