import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table';
import { apiClient } from '@/services/api/client';
import { providersApi } from '@/services/api/providers';
import type { VertexModelTestResult, VertexRegionCatalog } from '@/services/api/vertexRegions';
import type { ModelAlias, ProviderKeyConfig } from '@/types';
import { getErrorMessage } from '@/utils/helpers';
import { isVertexConfigConflict } from '../useVertexRegionCatalog';
import {
  isVertexModelId,
  vertexExcludedRules,
  vertexModelIsEnabled,
  vertexProbeAdditions,
} from '../vertexRegions';
import styles from './forms/sharedForm.module.scss';
import regionStyles from './forms/VertexRegions.module.scss';

interface Observations {
  revision: string;
  results: Map<string, VertexModelTestResult>;
  selected: Set<string>;
}

interface VertexModelProbePanelProps {
  config: ProviderKeyConfig;
  catalog: VertexRegionCatalog | null;
  disabled: boolean;
  onApply: (additions: ModelAlias[], revision: string) => Promise<void>;
}

export function VertexModelProbePanel({
  config,
  catalog,
  disabled,
  onApply,
}: VertexModelProbePanelProps) {
  const { t, i18n } = useTranslation();
  const modelInputId = useId();
  const [connectionRevision] = useState(() => apiClient.getConnectionRevision());
  const [customModel, setCustomModel] = useState('');
  const [testing, setTesting] = useState<string>();
  const [applying, setApplying] = useState(false);
  const [observations, setObservations] = useState<Observations>();
  const [error, setError] = useState('');
  const requestRef = useRef<AbortController>(null);
  useEffect(() => () => requestRef.current?.abort(), []);

  const candidates = catalog?.candidates.filter(
    (candidate) => candidate.retiredAt || candidate.locations.includes(config.location ?? '')
  );
  const visibleModels = Array.from(
    new Set([
      ...(config.models?.map((entry) => entry.name) ?? []),
      ...(candidates?.map((candidate) => candidate.model) ?? []),
      ...(observations?.results.keys() ?? []),
    ])
  );
  const additions = vertexProbeAdditions(config, Array.from(observations?.results.values() ?? []));
  const selectedAdditions = additions.filter(({ name }) => observations?.selected.has(name));
  const isCurrent = () => connectionRevision === apiClient.getConnectionRevision();
  const canTest = !disabled && !testing && !applying && Boolean(config.authIndex) && isCurrent();
  const describeError = (cause: unknown) =>
    isVertexConfigConflict(cause) ? t('vertex_regions.revision_conflict') : getErrorMessage(cause);

  const testModel = async (input: string) => {
    const model = input.trim();
    if (!canTest || requestRef.current || !isVertexModelId(model)) return;
    const controller = new AbortController();
    requestRef.current = controller;
    setTesting(model);
    setError('');
    try {
      const result = await providersApi.testVertexModel(config, model, controller.signal);
      if (controller.signal.aborted || !isCurrent()) return;
      setObservations((previous) => {
        const sameRevision = previous?.revision === result.revision;
        const results = new Map(sameRevision ? previous.results : undefined);
        const selected = new Set(sameRevision ? previous.selected : undefined);
        results.set(result.model, result);
        selected.delete(result.model);
        return { revision: result.revision, results, selected };
      });
      setCustomModel('');
    } catch (cause) {
      if (!controller.signal.aborted && isCurrent()) setError(describeError(cause));
    } finally {
      requestRef.current = null;
      if (!controller.signal.aborted && isCurrent()) setTesting(undefined);
    }
  };

  const apply = async () => {
    if (!observations || !selectedAdditions.length || !canTest) return;
    setApplying(true);
    setError('');
    try {
      await onApply(selectedAdditions, observations.revision);
      if (isCurrent()) setObservations(undefined);
    } catch (cause) {
      if (!isCurrent()) return;
      if (isVertexConfigConflict(cause)) setObservations(undefined);
      setError(describeError(cause));
    } finally {
      if (isCurrent()) setApplying(false);
    }
  };

  const formatTestTime = (value: string): string => {
    const timestamp = new Date(value);
    return Number.isNaN(timestamp.getTime())
      ? value
      : timestamp.toLocaleString(i18n.language, { dateStyle: 'short', timeStyle: 'medium' });
  };

  return (
    <section className={`${styles.section} ${regionStyles.probePanel}`}>
      <h3 className={styles.sectionTitle}>{t('vertex_regions.probe_title')}</h3>
      {!config.authIndex ? (
        <p className={styles.sectionDesc}>{t('vertex_regions.route_pending')}</p>
      ) : null}
      <form
        className={styles.field}
        onSubmit={(event) => {
          event.preventDefault();
          void testModel(customModel);
        }}
      >
        <label htmlFor={modelInputId} className={styles.label}>
          {t('vertex_regions.custom_model')}
        </label>
        <div className={regionStyles.controlRow}>
          <input
            id={modelInputId}
            className={styles.input}
            value={customModel}
            placeholder="gemini-3.8-flash"
            autoComplete="off"
            onChange={(event) => setCustomModel(event.target.value)}
            disabled={!canTest}
          />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={!canTest || !isVertexModelId(customModel)}
          >
            {t('providersPage.connectivity.test')}
          </Button>
        </div>
      </form>
      {error ? (
        <div role="alert" className={styles.connectivityError}>
          {error}
        </div>
      ) : null}
      {visibleModels.length ? (
        <Table aria-label={t('vertex_regions.probe_title')}>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">{t('providersPage.modelOptions.modelName')}</TableHead>
              <TableHead scope="col">{t('vertex_regions.routing_status')}</TableHead>
              <TableHead scope="col">{t('vertex_regions.latest_test')}</TableHead>
              <TableHead scope="col">{t('providersPage.connectivity.test')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleModels.map((model) => {
              const result = observations?.results.get(model);
              const retiredAt = candidates?.find(
                (candidate) => candidate.model === model
              )?.retiredAt;
              const enabled = vertexModelIsEnabled(config, model);
              const excludedRules = enabled ? [] : vertexExcludedRules(config, model);
              return (
                <TableRow key={model}>
                  <TableCell>
                    <div className={regionStyles.probeDetails}>
                      <code>{model}</code>
                      {retiredAt ? (
                        <span className={styles.labelHint}>
                          {t('vertex_regions.retired', { date: retiredAt })}
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className={regionStyles.probeDetails}>
                      {t(enabled ? 'providersPage.status.active' : 'providersPage.status.disabled')}
                      {excludedRules.length ? (
                        <span className={styles.labelHint}>
                          {t('vertex_regions.excluded_by', { rules: excludedRules.join(', ') })}
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className={regionStyles.probeDetails} aria-live="polite">
                      {result ? (
                        <>
                          <span>
                            {result.success
                              ? t('vertex_regions.test_success')
                              : result.statusCode
                                ? t('vertex_regions.test_http_error', { status: result.statusCode })
                                : t('providersPage.connectivity.requestFailed')}
                          </span>
                          <span className={styles.labelHint}>
                            <time dateTime={result.checkedAt}>
                              {formatTestTime(result.checkedAt)}
                            </time>
                            {' · '}
                            {t('vertex_regions.test_duration', { count: result.elapsedMs })}
                          </span>
                          {result.modelVersion && result.modelVersion !== model ? (
                            <span className={styles.labelHint}>{result.modelVersion}</span>
                          ) : null}
                          {result.googleStatus || result.message ? (
                            <span className={styles.labelHint}>
                              {[result.googleStatus, result.message].filter(Boolean).join(' · ')}
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <span className={styles.labelHint}>{t('vertex_regions.not_tested')}</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      aria-label={t('vertex_regions.test_named', { model })}
                      loading={testing === model}
                      disabled={!canTest}
                      onClick={() => void testModel(model)}
                    >
                      {t('providersPage.connectivity.test')}
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : null}
      {observations && additions.length ? (
        <fieldset className={regionStyles.preview}>
          <legend className={styles.sectionTitle}>{t('vertex_regions.preview')}</legend>
          {additions.map(({ name, alias }) => (
            <label key={name} className={styles.checkboxRow}>
              <input
                type="checkbox"
                className={styles.checkboxBox}
                checked={observations.selected.has(name)}
                disabled={!canTest}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setObservations((current) => {
                    if (!current) return current;
                    const selected = new Set(current.selected);
                    if (checked) selected.add(name);
                    else selected.delete(name);
                    return { ...current, selected };
                  });
                }}
              />
              <span className={styles.checkboxText}>
                <code>{alias}</code>
              </span>
            </label>
          ))}
          <Button
            type="button"
            size="sm"
            loading={applying}
            disabled={!canTest || selectedAdditions.length === 0}
            onClick={() => void apply()}
          >
            {t('vertex_regions.apply_selected', { count: selectedAdditions.length })}
          </Button>
        </fieldset>
      ) : null}
    </section>
  );
}
