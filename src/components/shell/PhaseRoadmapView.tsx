import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ArrowRight, type LucideIcon } from 'lucide-react';

interface PhaseRoadmapViewProps {
  icon: LucideIcon;
  phase: string;
  title: string;
  summary: string;
  architectureNote: string;
  capabilities: Array<{ title: string; detail: string }>;
  ctaLabel?: string;
  onCtaClick?: () => void;
}

export function PhaseRoadmapView({
  icon: Icon,
  phase,
  title,
  summary,
  architectureNote,
  capabilities,
  ctaLabel,
  onCtaClick,
}: PhaseRoadmapViewProps) {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--fg-primary)]">
                {title}
              </h2>
              <Badge variant="neutral">{phase} — Planned</Badge>
            </div>
            <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-[var(--fg-secondary)]">
              {summary}
            </p>
          </div>
        </div>
        {ctaLabel && onCtaClick && (
          <Button variant="secondary" onClick={onCtaClick} className="shrink-0">
            <span>{ctaLabel}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2">
        {capabilities.map((cap) => (
          <Card key={cap.title} className="p-4">
            <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--fg-primary)]">
              {cap.title}
            </h3>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--fg-secondary)]">
              {cap.detail}
            </p>
          </Card>
        ))}
      </div>

      <Card className="bg-[var(--bg-subtle)]/70 p-4 shadow-none">
        <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--fg-tertiary)]">
          Architecture Contract
        </div>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--fg-secondary)]">
          {architectureNote}
        </p>
      </Card>
    </div>
  );
}
