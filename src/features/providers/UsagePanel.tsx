import { Activity, RotateCcw } from 'lucide-react';
import type { UsageSummary } from '@/types/aura';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

interface UsagePanelProps {
  usage: UsageSummary;
  onReset: () => void;
}

export function UsagePanel({ usage, onReset }: UsagePanelProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[12.5px] text-[var(--fg-secondary)]">
          <Activity className="h-4 w-4 text-[var(--accent)]" />
          <span>Session token usage reported by connected provider adapters.</span>
        </div>
        <Button variant="secondary" size="sm" onClick={onReset}>
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Counters
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <div className="text-[11px] font-medium text-[var(--fg-tertiary)]">
            Total Requests
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tabular-nums text-[var(--fg-primary)]">
            {usage.total_requests}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-[11px] font-medium text-[var(--fg-tertiary)]">
            Prompt Tokens
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tabular-nums text-[var(--fg-primary)]">
            {usage.total_prompt_tokens.toLocaleString()}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-[11px] font-medium text-[var(--fg-tertiary)]">
            Completion Tokens
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tabular-nums text-[var(--fg-primary)]">
            {usage.total_completion_tokens.toLocaleString()}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-[11px] font-medium text-[var(--fg-tertiary)]">
            Errors
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tabular-nums text-[var(--fg-primary)]">
            {usage.total_errors}
          </div>
        </Card>
      </div>

      {usage.records.length === 0 ? (
        <Card className="p-6 text-center text-[13px] text-[var(--fg-secondary)]">
          No requests recorded in this session yet. Token counts populate automatically when providers return usage metadata.
        </Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-[12.5px]">
            <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 text-[11px] uppercase tracking-[0.04em] text-[var(--fg-tertiary)]">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Provider</th>
                <th className="px-4 py-2.5 font-semibold">Model</th>
                <th className="px-4 py-2.5 font-semibold">Category</th>
                <th className="px-4 py-2.5 font-semibold text-right">Req</th>
                <th className="px-4 py-2.5 font-semibold text-right">Tokens</th>
                <th className="px-4 py-2.5 font-semibold text-right">Avg ms</th>
                <th className="px-4 py-2.5 font-semibold">Last Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {usage.records.map((rec) => {
                const avgMs =
                  rec.requests > 0
                    ? Math.round(rec.total_latency_ms / rec.requests)
                    : 0;
                return (
                  <tr key={`${rec.provider_id}-${rec.model}-${rec.category}`}>
                    <td className="px-4 py-2.5 font-medium text-[var(--fg-primary)]">
                      {rec.provider_id}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11.5px] text-[var(--fg-secondary)]">
                      {rec.model}
                    </td>
                    <td className="px-4 py-2.5 text-[var(--fg-secondary)]">
                      {rec.category.replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {rec.requests}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {rec.total_tokens.toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {avgMs}
                    </td>
                    <td className="px-4 py-2.5 text-[11.5px] text-rose-600 dark:text-rose-400 max-w-xs truncate">
                      {rec.last_error ?? '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
