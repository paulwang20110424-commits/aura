import { AlertTriangle, CheckCircle2, Route } from 'lucide-react';
import {
  MODEL_CATEGORIES,
  type AuraSettings,
  type CategoryRoute,
  type ModelCategory,
  type ModelRoutingConfig,
} from '@/types/aura';
import { resolveEffectiveCategoryModel } from './providerPresets';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';

interface ModelRoutingPanelProps {
  settings: AuraSettings;
  onUpdateRouting: (routing: ModelRoutingConfig) => void;
}

export function ModelRoutingPanel({
  settings,
  onUpdateRouting,
}: ModelRoutingPanelProps) {
  const updateCategory = (
    category: ModelCategory,
    patch: Partial<CategoryRoute> | null,
  ) => {
    const nextRoutes = { ...settings.model_routing.routes };
    if (patch === null) {
      delete nextRoutes[category];
    } else {
      const existing = nextRoutes[category];
      const providerId =
        patch.provider_id ?? existing?.provider_id ?? settings.active_provider_id;
      const provider = settings.providers.find((p) => p.id === providerId);
      const model =
        patch.model ??
        (patch.provider_id && provider
          ? resolveEffectiveCategoryModel(provider, category)
          : existing?.model ?? provider?.default_model ?? '');
      nextRoutes[category] = {
        provider_id: providerId,
        model,
        fallback_provider_id:
          patch.fallback_provider_id !== undefined
            ? patch.fallback_provider_id
            : existing?.fallback_provider_id ?? null,
        fallback_model:
          patch.fallback_model !== undefined
            ? patch.fallback_model
            : existing?.fallback_model ?? null,
      };
    }
    onUpdateRouting({ routes: nextRoutes });
  };

  return (
    <div className="space-y-3.5">
      <div className="flex items-start gap-2.5 text-[12.5px] text-[var(--fg-secondary)]">
        <Route className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
        <p>
          Assign different providers and models independently across all 7 task categories. Capability mismatches are flagged automatically before routing.
        </p>
      </div>

      <div className="space-y-3">
        {MODEL_CATEGORIES.map((category) => {
          const route = settings.model_routing.routes[category.id];
          const selectedProvider = route
            ? settings.providers.find((p) => p.id === route.provider_id)
            : undefined;
          const compatible = selectedProvider
            ? selectedProvider.capabilities.supported_categories.includes(category.id)
            : true;

          return (
            <Card key={category.id} className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-[13.5px] font-semibold text-[var(--fg-primary)]">
                      {category.label}
                    </h3>
                    {!route ? (
                      <Badge variant="neutral">Unassigned</Badge>
                    ) : compatible ? (
                      <Badge variant="success">
                        <CheckCircle2 className="h-3 w-3" />
                        Compatible
                      </Badge>
                    ) : (
                      <Badge variant="warning">
                        <AlertTriangle className="h-3 w-3" />
                        Capability not declared
                      </Badge>
                    )}
                  </div>
                  <p className="mt-0.5 text-[12px] text-[var(--fg-secondary)]">
                    {category.description}
                  </p>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium text-[var(--fg-tertiary)]">
                    Primary provider
                  </span>
                  <select
                    aria-label={`${category.label} provider`}
                    value={route?.provider_id ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) {
                        updateCategory(category.id, null);
                      } else {
                        updateCategory(category.id, { provider_id: val });
                      }
                    }}
                    className="h-8.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-[12.5px] text-[var(--fg-primary)]"
                  >
                    <option value="">— Unassigned —</option>
                    {settings.providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {!p.capabilities.supported_categories.includes(category.id)
                          ? ' (unverified)'
                          : ''}
                        {!p.enabled ? ' [disabled]' : ''}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium text-[var(--fg-tertiary)]">
                    Model identifier
                  </span>
                  <input
                    type="text"
                    aria-label={`${category.label} model`}
                    disabled={!route}
                    value={route?.model ?? ''}
                    onChange={(e) =>
                      updateCategory(category.id, { model: e.target.value })
                    }
                    placeholder="Select provider first"
                    className="h-8.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 font-mono text-[12px] text-[var(--fg-primary)] disabled:opacity-45"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium text-[var(--fg-tertiary)]">
                    Fallback provider (optional)
                  </span>
                  <select
                    aria-label={`${category.label} fallback provider`}
                    disabled={!route}
                    value={route?.fallback_provider_id ?? ''}
                    onChange={(e) =>
                      updateCategory(category.id, {
                        fallback_provider_id: e.target.value || null,
                      })
                    }
                    className="h-8.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-[12.5px] text-[var(--fg-primary)] disabled:opacity-45"
                  >
                    <option value="">None</option>
                    {settings.providers
                      .filter((p) => p.id !== route?.provider_id)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
