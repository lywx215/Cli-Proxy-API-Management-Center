import { afterEach, describe, expect, test } from 'bun:test';
import { vertexToResource } from '@/features/providers/adapters';
import {
  vertexExcludedRules,
  vertexPresetModels,
  vertexProbeAdditions,
} from '@/features/providers/vertexRegions';
import { apiClient } from '@/services/api/client';
import { providersApi } from '@/services/api/providers';
import { normalizeProviderGroups } from '@/services/api/transformers';
import {
  normalizeVertexModelTest,
  normalizeVertexRegionCatalog,
  type VertexModelTestResult,
} from '@/services/api/vertexRegions';
import type { ProviderKeyConfig } from '@/types';

const originalGetRaw = apiClient.getRaw;
const originalPut = apiClient.put;
const originalPost = apiClient.post;

afterEach(() => {
  apiClient.getRaw = originalGetRaw;
  apiClient.put = originalPut;
  apiClient.post = originalPost;
});

const configRows = (groups: Record<string, unknown>[]) =>
  normalizeProviderGroups(groups) as ProviderKeyConfig[];

const fakeGroup = (location: string, index: string, field = 'auth_index') => ({
  name: `region-${location}`,
  headers: { 'auth-index': 'keep-this-header' },
  keys: [
    {
      'api-key': 'fixture-key',
      [field]: index,
      'project-id': '1234',
      location,
      models:
        location === 'global'
          ? []
          : [{ name: 'gemini-4-argon', alias: `gemini-4-argon-${location}`, future: 'keep' }],
      future: true,
    },
  ],
});

function configBackend(groups: Record<string, unknown>[], revision = 'current') {
  let stored = structuredClone(groups);
  const writes: Array<{ etag: unknown; groups: Record<string, unknown>[] }> = [];
  apiClient.getRaw = (async (url: string) => {
    expect(url).toBe('/config');
    return {
      data: { 'api-keys': { vertex: structuredClone(stored) } },
      headers: { etag: `"${revision}"` },
    };
  }) as typeof apiClient.getRaw;
  apiClient.put = (async (
    url: string,
    data: Record<string, unknown>[],
    options?: { headers?: Record<string, unknown> }
  ) => {
    expect(url).toBe('/config/api-keys/vertex');
    const etag = options?.headers?.['If-Match'];
    writes.push({ etag, groups: data });
    if (etag !== `"${revision}"`) {
      throw Object.assign(new Error('conflict'), { status: 409 });
    }
    stored = structuredClone(data);
  }) as typeof apiClient.put;
  return { writes, groups: () => stored };
}

describe('Vertex regional config', () => {
  test('one revision-guarded write adds preset routes with an explicit empty global list', async () => {
    const previous = fakeGroup('asia-southeast1', 'south-east-auth');
    const backend = configBackend([previous]);

    await providersApi.createVertexRegionConfigs([
      { apiKey: 'fixture-key', projectId: '1234', location: 'global', models: [] },
      {
        apiKey: 'fixture-key',
        projectId: '1234',
        location: 'eu',
        models: [{ name: 'gemini-4-argon', alias: 'gemini-4-argon-eu' }],
      },
    ]);

    expect(backend.writes).toHaveLength(1);
    expect(backend.writes[0].etag).toBe('"current"');
    const stored = backend.groups();
    expect(stored[0].headers).toEqual(previous.headers);
    expect(stored[0].keys).not.toContainEqual(previous.keys[0]);
    expect(stored[1].keys).toEqual([
      { 'api-key': 'fixture-key', 'project-id': '1234', location: 'global', models: [] },
    ]);
    expect(configRows(stored).map((row) => row.location)).toEqual([
      'asia-southeast1',
      'global',
      'eu',
    ]);
  });

  test('edit and delete isolate two routes using the same key', async () => {
    const euGroup = fakeGroup('eu', 'eu-auth');
    const initial = [
      fakeGroup('us', 'us-auth', 'auth-index'),
      { ...euGroup, keys: [{ ...euGroup.keys[0], 'project-id': 1234 }] },
    ];
    const editBackend = configBackend(initial);
    const [us, eu] = configRows(initial);
    expect(us.authIndex).toBe('us-auth');
    expect(eu.authIndex).toBe('eu-auth');
    expect(eu.projectId).toBe('1234');
    expect(vertexToResource(eu, 1)).toMatchObject({
      id: 'vertex:eu-auth',
      projectId: '1234',
      location: 'eu',
    });

    await providersApi.updateVertexConfig(eu.apiKey, eu.baseUrl, {
      ...eu,
      models: [
        { ...eu.models![0], alias: 'my-eu-argon' },
        { name: 'gemini-3.8-flash', alias: 'gemini-3.8-flash-eu', sourceIndex: null },
      ],
    });
    expect(editBackend.writes[0].etag).toBe('"current"');
    expect(configRows(editBackend.groups())[0].models).toEqual(us.models);
    const edited = editBackend.groups()[1].keys as Record<string, unknown>[];
    expect(edited[0]).toMatchObject({
      'project-id': 1234,
      location: 'eu',
      future: true,
      models: [
        { name: 'gemini-4-argon', alias: 'my-eu-argon', future: 'keep' },
        { name: 'gemini-3.8-flash', alias: 'gemini-3.8-flash-eu' },
      ],
    });

    const deleteBackend = configBackend(initial);
    await providersApi.deleteVertexConfig(eu.apiKey, eu.baseUrl, eu.source, eu);
    expect(deleteBackend.writes[0].etag).toBe('"current"');
    expect(configRows(deleteBackend.groups()).map((row) => row.location)).toEqual(['us']);
  });

  test('a successful preview applies only against its tested revision', async () => {
    const initial = [fakeGroup('global', 'global-auth')];
    const backend = configBackend(initial, 'new-revision');
    const [global] = configRows(initial);
    await expect(
      providersApi.updateVertexConfig(
        global.apiKey,
        global.baseUrl,
        { ...global, models: [{ name: 'gemini-3.8-flash', alias: 'gemini-3.8-flash-global' }] },
        'tested-revision'
      )
    ).rejects.toMatchObject({ status: 409 });
    expect(backend.writes[0].etag).toBe('"tested-revision"');
    expect(backend.groups()).toEqual(initial);
  });
});

const wireTest = {
  auth_index: 'global-auth',
  project_id: '1234',
  location: 'global',
  model: 'gemini-3.8-flash',
  revision: 'current',
  checked_at: '2026-11-26T07:34:35Z',
  elapsed_ms: 20,
  status_code: 200,
  success: true,
};

describe('Vertex regional probe and defaults', () => {
  test('tests an unlisted model by saved auth-index and does not write upstream errors to config', async () => {
    const stored = [fakeGroup('global', 'global-auth')];
    const backend = configBackend(stored);
    const [global] = configRows(stored);
    apiClient.post = (async (
      url: string,
      body: unknown,
      config: { headers?: Record<string, string> }
    ) => {
      expect(url).toBe('/vertex/model-test');
      expect(body).toEqual({ auth_index: 'global-auth', model: 'gemini-3.8-flash' });
      expect(config.headers?.['If-Match']).toBe('"current"');
      return { ...wireTest, status_code: 403, success: false, google_status: 'PERMISSION_DENIED' };
    }) as typeof apiClient.post;

    const result = await providersApi.testVertexModel(
      global,
      'gemini-3.8-flash',
      new AbortController().signal
    );
    expect(result).toMatchObject({ statusCode: 403, googleStatus: 'PERMISSION_DENIED' });
    expect(vertexProbeAdditions(global, [result])).toEqual([]);
    expect(backend.writes).toHaveLength(0);
  });

  test('only successful observations for the same saved route become eligible additions', () => {
    const [global] = configRows([fakeGroup('global', 'global-auth')]);
    const passed = normalizeVertexModelTest(wireTest);
    const failed: VertexModelTestResult[] = [
      { ...passed, model: 'gemini-3.1-pro-preview', success: false, statusCode: 403 },
      { ...passed, model: 'gemini-2.5-pro', success: false, statusCode: 404 },
      { ...passed, model: 'rate-limited', success: false, statusCode: 429 },
      { ...passed, model: 'wrong-region', location: 'eu' },
      { ...passed, model: 'wrong-key', authIndex: 'us-auth' },
      { ...passed, model: 'wrong-project', projectId: '9876' },
    ];
    expect(vertexProbeAdditions(global, [...failed, passed])).toEqual([
      { name: 'gemini-3.8-flash', alias: 'gemini-3.8-flash-global', sourceIndex: null },
    ]);
    const excluded = { ...global, excludedModels: ['*-global'] };
    expect(vertexProbeAdditions(excluded, [passed])).toEqual([]);
    expect(vertexExcludedRules(excluded, passed.model)).toEqual(['*-global']);
  });

  test('presets create location-scoped aliases and carry retired models only as test candidates', () => {
    const catalog = normalizeVertexRegionCatalog({
      tested_at: '2026-11-26',
      regions: [
        { location: 'eu', default_models: ['gemini-4-argon'] },
        { location: 'global', default_models: [] },
      ],
      candidates: [
        { model: 'gemini-2.5-pro', locations: [], retired_at: '2026-10-20' },
        { model: 'gemini-3.8-flash', locations: ['global', 'us', 'eu'] },
      ],
    });
    expect(vertexPresetModels(catalog.regions[0])).toEqual([
      { name: 'gemini-4-argon', alias: 'gemini-4-argon-eu' },
    ]);
    expect(vertexPresetModels(catalog.regions[1])).toEqual([]);
    expect(catalog.candidates[0]).toMatchObject({ retiredAt: '2026-10-20' });
  });
});
