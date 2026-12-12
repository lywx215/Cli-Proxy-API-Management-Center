import {
  isModelExcluded,
  matchesExcludedRule,
} from '@/components/excludedModels/excludedModelRules';
import type { VertexModelTestResult, VertexRegionPreset } from '@/services/api/vertexRegions';
import type { ModelAlias, ProviderKeyConfig } from '@/types';
import type { ModelEntryInput } from './types';

export const normalizeVertexLocation = (location: string) => location.trim().toLowerCase();

export const vertexModelAlias = (model: string, location: string) =>
  `${model.trim()}-${normalizeVertexLocation(location)}`;

export const vertexPresetModels = (preset: VertexRegionPreset): ModelEntryInput[] =>
  preset.defaultModels.map((name) => ({
    name,
    alias: vertexModelAlias(name, preset.location),
  }));

export const isVertexProjectId = (projectId: string) =>
  /^[a-z\d][a-z\d-]{0,62}$/.test(projectId.trim());

export const isVertexLocation = (location: string) => {
  const value = normalizeVertexLocation(location);
  return value.length <= 63 && /^[a-z][a-z\d]*(?:-[a-z\d]+)*$/.test(value);
};

export const isVertexModelId = (model: string) => /^[a-z\d][a-z\d._@-]{0,127}$/i.test(model.trim());

export function vertexModelIsEnabled(config: ProviderKeyConfig, model: string): boolean {
  return (
    config.models?.some(
      (entry) =>
        entry.name === model &&
        !isModelExcluded(config.excludedModels ?? [], entry.alias ?? entry.name)
    ) ?? false
  );
}

export function vertexExcludedRules(config: ProviderKeyConfig, model: string): string[] {
  const aliases = (config.models ?? [])
    .filter((entry) => entry.name === model)
    .map((entry) => entry.alias ?? entry.name);
  if (!aliases.length && config.location) aliases.push(vertexModelAlias(model, config.location));
  return (config.excludedModels ?? []).filter((rule) =>
    aliases.some((alias) => matchesExcludedRule(rule, alias))
  );
}

export function vertexProbeAdditions(
  config: ProviderKeyConfig,
  results: VertexModelTestResult[]
): ModelAlias[] {
  if (!config.location) return [];
  const location = config.location;
  const configuredNames = new Set(config.models?.map((model) => model.name));
  const aliases = new Set(config.models?.map((model) => (model.alias ?? model.name).toLowerCase()));
  return results.flatMap((result) => {
    if (
      !result.success ||
      result.statusCode !== 200 ||
      result.location !== location ||
      result.projectId !== config.projectId ||
      result.authIndex !== config.authIndex ||
      !isVertexModelId(result.model) ||
      configuredNames.has(result.model)
    ) {
      return [];
    }
    const alias = vertexModelAlias(result.model, location);
    if (aliases.has(alias.toLowerCase()) || isModelExcluded(config.excludedModels ?? [], alias)) {
      return [];
    }
    configuredNames.add(result.model);
    aliases.add(alias.toLowerCase());
    return [{ name: result.model, alias, sourceIndex: null }];
  });
}
