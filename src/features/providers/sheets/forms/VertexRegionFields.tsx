import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Collapsible } from '@/components/ui/Collapsible';
import type { VertexRegionCatalog } from '@/services/api/vertexRegions';
import type { ModelEntryInput, ProviderEntryFormInput } from '../../types';
import { isVertexLocation, normalizeVertexLocation, vertexPresetModels } from '../../vertexRegions';
import { ModelEntriesEditor } from './ModelEntriesEditor';
import styles from './sharedForm.module.scss';
import regionStyles from './VertexRegions.module.scss';

type ProjectDraft = NonNullable<ProviderEntryFormInput['vertexProject']>;

interface VertexRegionFieldsProps {
  catalog: VertexRegionCatalog | null;
  project?: ProjectDraft;
  creating: boolean;
  disabled: boolean;
  onChange: (project?: ProjectDraft) => void;
}

export function VertexRegionFields({
  catalog,
  project,
  creating,
  disabled,
  onChange,
}: VertexRegionFieldsProps) {
  const { t } = useTranslation();
  const id = useId();
  const [customLocation, setCustomLocation] = useState('');
  if ((!creating || !catalog) && !project) return null;

  const presets = catalog?.regions ?? [];
  const selected = new Set(project?.routes.map((route) => normalizeVertexLocation(route.location)));
  const presetLocations = new Set(presets.map((preset) => preset.location));
  const locations = Array.from(
    new Set([...presetLocations, ...(catalog?.candidates.flatMap((item) => item.locations) ?? [])])
  );
  const custom = normalizeVertexLocation(customLocation);

  const addRegion = (location: string) => {
    if (!project || selected.has(location) || !isVertexLocation(location)) return;
    const preset = presets.find((item) => item.location === location);
    onChange({
      ...project,
      routes: [...project.routes, { location, models: preset ? vertexPresetModels(preset) : [] }],
    });
    setCustomLocation('');
  };

  const removeRegion = (location: string) => {
    if (!project) return;
    onChange({
      ...project,
      routes: project.routes.filter(
        (route) => normalizeVertexLocation(route.location) !== location
      ),
    });
  };

  const updateRoute = (index: number, patch: Partial<ProjectDraft['routes'][number]>) => {
    if (!project) return;
    onChange({
      ...project,
      routes: project.routes.map((route, i) => (i === index ? { ...route, ...patch } : route)),
    });
  };

  const mergePreset = (index: number, models: ModelEntryInput[], location: string) => {
    const preset = presets.find((item) => item.location === normalizeVertexLocation(location));
    if (!preset) return;
    const configured = new Set(models.map((model) => model.name.trim()));
    updateRoute(index, {
      models: [
        ...models,
        ...vertexPresetModels(preset).filter((model) => !configured.has(model.name)),
      ],
    });
  };

  return (
    <div className={styles.section}>
      {creating ? (
        <label className={styles.checkboxRow}>
          <input
            type="checkbox"
            className={styles.checkboxBox}
            checked={Boolean(project)}
            disabled={disabled}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? {
                      projectId: '',
                      routes: presets.map((preset) => ({
                        location: preset.location,
                        models: vertexPresetModels(preset),
                      })),
                    }
                  : undefined
              )
            }
          />
          <span className={styles.checkboxText}>{t('vertex_regions.project_mode')}</span>
        </label>
      ) : null}
      {project ? (
        <>
          <label className={styles.field}>
            <span className={styles.label}>{t('vertex_regions.project_id')}</span>
            <input
              className={styles.input}
              placeholder="my-google-cloud-project"
              value={project.projectId}
              disabled={disabled}
              onChange={(event) => onChange({ ...project, projectId: event.target.value })}
            />
          </label>
          {creating && catalog ? (
            <>
              <fieldset className={regionStyles.fieldset}>
                <legend className={styles.sectionTitle}>{t('vertex_regions.locations')}</legend>
                <p className={styles.sectionDesc}>
                  {t('vertex_regions.preset_date', { date: catalog.testedAt })}
                </p>
                <div className={regionStyles.locationChoices}>
                  {presets.map(({ location }) => (
                    <label key={location} className={styles.checkboxRow}>
                      <input
                        type="checkbox"
                        className={styles.checkboxBox}
                        checked={selected.has(location)}
                        disabled={disabled}
                        onChange={(event) =>
                          event.target.checked ? addRegion(location) : removeRegion(location)
                        }
                      />
                      <span className={styles.checkboxText}>{location}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className={styles.field}>
                <label htmlFor={`${id}-custom-location`} className={styles.label}>
                  {t('vertex_regions.custom_location')}
                </label>
                <div className={regionStyles.controlRow}>
                  <input
                    id={`${id}-custom-location`}
                    className={styles.input}
                    value={customLocation}
                    list={`${id}-locations`}
                    placeholder="asia-northeast1"
                    disabled={disabled}
                    onChange={(event) => setCustomLocation(event.target.value)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={disabled || !isVertexLocation(custom) || selected.has(custom)}
                    onClick={() => addRegion(custom)}
                  >
                    {t('vertex_regions.add_location')}
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <label className={styles.field}>
              <span className={styles.label}>{t('vertex_regions.location')}</span>
              <input
                className={styles.input}
                value={project.routes[0]?.location ?? ''}
                list={`${id}-locations`}
                disabled={disabled}
                onChange={(event) => updateRoute(0, { location: event.target.value })}
              />
            </label>
          )}
          <datalist id={`${id}-locations`}>
            {locations.map((location) => (
              <option key={location} value={location} />
            ))}
          </datalist>
          {project.routes.map(({ location, models }, index) => {
            const preset = presets.find(
              (item) => item.location === normalizeVertexLocation(location)
            );
            const presetHasMissingModels = preset?.defaultModels.some(
              (name) => !models.some((model) => model.name.trim() === name)
            );
            const modelCount = models.filter((model) => model.name.trim()).length;
            return (
              <Collapsible
                key={creating ? location : 'location'}
                label={t('vertex_regions.model_allowlist', { location })}
                hint={String(modelCount)}
                defaultOpen={!creating}
              >
                <div className={styles.entriesList}>
                  {creating && !presetLocations.has(location) ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={disabled}
                      onClick={() => removeRegion(location)}
                    >
                      {t('vertex_regions.remove_location', { location })}
                    </Button>
                  ) : null}
                  {modelCount === 0 ? (
                    <div className={styles.sectionDesc}>{t('vertex_regions.empty_model_list')}</div>
                  ) : null}
                  {presetHasMissingModels ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={disabled}
                      onClick={() => mergePreset(index, models, location)}
                    >
                      {t('vertex_regions.add_preset_models')}
                    </Button>
                  ) : null}
                  <ModelEntriesEditor
                    providerBrand="vertex"
                    models={models}
                    supportsImage={false}
                    supportsThinking
                    mutating={disabled}
                    removeDisabled={false}
                    onUpdate={(row, patch) =>
                      updateRoute(index, {
                        models: models.map((model, i) =>
                          i === row ? { ...model, ...patch } : model
                        ),
                      })
                    }
                    onAdd={() => updateRoute(index, { models: [...models, { name: '' }] })}
                    onRemove={(row) =>
                      updateRoute(index, { models: models.filter((_, i) => i !== row) })
                    }
                  />
                </div>
              </Collapsible>
            );
          })}
        </>
      ) : null}
    </div>
  );
}
