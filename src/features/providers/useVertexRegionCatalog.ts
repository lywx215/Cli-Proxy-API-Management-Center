import { useEffect, useState } from 'react';
import { apiClient } from '@/services/api/client';
import { vertexRegionsApi, type VertexRegionCatalog } from '@/services/api/vertexRegions';
import { useAuthStore } from '@/stores';
import { isRecord } from '@/utils/helpers';

export function useVertexRegionCatalog(enabled: boolean): VertexRegionCatalog | null {
  const apiBase = useAuthStore((state) => state.apiBase);
  const managementKey = useAuthStore((state) => state.managementKey);
  const revision = apiClient.getConnectionRevision();
  const [state, setState] = useState<{ revision: number; catalog: VertexRegionCatalog }>();

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void vertexRegionsApi.catalog(controller.signal).then(
      (catalog) => {
        if (!controller.signal.aborted) setState({ revision, catalog });
      },
      () => {
        if (!controller.signal.aborted) setState(undefined);
      }
    );
    return () => controller.abort();
  }, [apiBase, managementKey, enabled, revision]);

  return enabled && state?.revision === revision ? state.catalog : null;
}

export const isVertexConfigConflict = (error: unknown) =>
  isRecord(error) && (error.status === 409 || error.status === 428);
