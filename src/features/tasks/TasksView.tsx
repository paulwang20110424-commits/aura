import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  OctagonX,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  Square,
  XCircle,
} from 'lucide-react';
import {
  EXECUTION_PHASES,
  type ApprovalDecision,
  type NavSectionId,
  type TaskSnapshot,
} from '@/types/aura';
import { cn } from '@/lib/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface TasksViewProps {
  taskSnapshot: TaskSnapshot;
  isTauri: boolean;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onRespondApproval: (approvalId: string, decision: ApprovalDecision) => Promise<void>;
  onEmergencyStop: () => void;
  onResetEmergencyStop: () => void;
  onNavigate: (section: NavSectionId) => void;
}

const STATUS_BADGE: Record<
  TaskSnapshot['status'],
  { label: string; variant: 'neutral' | 'accent' | 'success' | 'warning' }
> = {
  idle: { label: 'Idle', variant: 'neutral' },
  running: { label: 'Running', variant: 'accent' },
  paused: { label: 'Paused', variant: 'warning' },
  awaiting_approval: { label: 'Awaiting Approval', variant: 'warning' },
  completed: { label: 'Completed', variant: 'success' },
  cancelled: { label: 'Cancelled', variant: 'neutral' },
  emergency_stopped: { label: 'Emergency Stopped', variant: 'warning' },
  failed: { label: 'Stopped / Error', variant: 'warning' },
};

interface TaskHistoryItem {
  key: string;
  goal: string;
  status: TaskSnapshot['status'];
  stepsCompleted: number;
  stepsTotal: number;
  updatedAtMs: number;
  error: string | null;
}

const TERMINAL_STATUSES = new Set<TaskSnapshot['status']>([
  'completed',
  'failed',
  'cancelled',
  'emergency_stopped',
]);

export function TasksView({
  taskSnapshot,
  isTauri,
  onPause,
  onResume,
  onCancel,
  onRespondApproval,
  onEmergencyStop,
  onResetEmergencyStop,
  onNavigate,
}: TasksViewProps) {
  const [recentRuns, setRecentRuns] = useState<TaskHistoryItem[]>([]);

  useEffect(() => {
    if (!taskSnapshot.goal || !TERMINAL_STATUSES.has(taskSnapshot.status)) {
      return;
    }
    const key = `${taskSnapshot.task_id ?? 'task'}-${taskSnapshot.updated_at_ms}`;
    setRecentRuns((prev) => {
      if (prev.some((item) => item.key === key)) return prev;
      return [
        {
          key,
          goal: taskSnapshot.goal ?? 'Untitled task',
          status: taskSnapshot.status,
          stepsCompleted: taskSnapshot.steps_completed,
          stepsTotal: taskSnapshot.steps_total,
          updatedAtMs: taskSnapshot.updated_at_ms || Date.now(),
          error: taskSnapshot.last_error,
        },
        ...prev,
      ].slice(0, 8);
    });
  }, [
    taskSnapshot.goal,
    taskSnapshot.last_error,
    taskSnapshot.status,
    taskSnapshot.steps_completed,
    taskSnapshot.steps_total,
    taskSnapshot.task_id,
    taskSnapshot.updated_at_ms,
  ]);

  const statusInfo = STATUS_BADGE[taskSnapshot.status];
  const isActive =
    taskSnapshot.status === 'running' ||
    taskSnapshot.status === 'paused' ||
    taskSnapshot.status === 'awaiting_approval';
  const currentPhaseIndex = EXECUTION_PHASES.findIndex(
    (p) => p.id === taskSnapshot.current_phase,
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--fg-primary)]">
            Tasks
          </h2>
          <p className="mt-1 text-[13.5px] text-[var(--fg-secondary)]">
            Live execution monitor for OBSERVE → PLAN → ACT → VERIFY → CONTINUE desktop workflows.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {taskSnapshot.status === 'running' && (
            <Button variant="secondary" size="sm" onClick={onPause}>
              <Pause className="h-3.5 w-3.5" />
              Pause
            </Button>
          )}
          {taskSnapshot.status === 'paused' && (
            <Button variant="default" size="sm" onClick={onResume}>
              <Play className="h-3.5 w-3.5" />
              Resume
            </Button>
          )}
          {isActive && (
            <Button variant="secondary" size="sm" onClick={onCancel}>
              <Square className="h-3.5 w-3.5" />
              Cancel
            </Button>
          )}
          {taskSnapshot.emergency_stop_active ? (
            <Button variant="secondary" size="sm" onClick={onResetEmergencyStop}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Stop
            </Button>
          ) : (
            <Button variant="destructive" size="sm" onClick={onEmergencyStop}>
              <OctagonX className="h-3.5 w-3.5" />
              Emergency Stop
            </Button>
          )}
        </div>
      </div>

      {/* Explicit Approval Gate */}
      {taskSnapshot.pending_approval && (
        <Card className="border-amber-500/45 bg-amber-500/8">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-amber-800 dark:text-amber-200">
              <ShieldAlert className="h-4 w-4" />
              Explicit Approval Required
            </CardTitle>
            <CardDescription className="text-amber-900/80 dark:text-amber-100/80">
              {taskSnapshot.pending_approval.reason}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg border border-amber-500/30 bg-[var(--bg-elevated)] p-3 text-[13px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[var(--fg-primary)]">
                  {taskSnapshot.pending_approval.action_summary}
                </span>
                {taskSnapshot.pending_approval.category && (
                  <Badge variant="warning">
                    {taskSnapshot.pending_approval.category.replace(/_/g, ' ')}
                  </Badge>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="default"
                size="sm"
                onClick={() =>
                  void onRespondApproval(taskSnapshot.pending_approval!.id, 'approve_once')
                }
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Approve Once
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() =>
                  void onRespondApproval(taskSnapshot.pending_approval!.id, 'deny')
                }
              >
                <XCircle className="h-3.5 w-3.5" />
                Deny
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 5-phase execution loop stepper */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                {taskSnapshot.goal ?? 'No Active Task'}
                <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
              </CardTitle>
              <CardDescription className="mt-1">
                {taskSnapshot.current_operation ??
                  'Launch a desktop command from Computer Control to start a verified execution loop.'}
              </CardDescription>
            </div>
            <div className="text-right text-[12px] text-[var(--fg-secondary)]">
              <div>
                App:{' '}
                <span className="font-medium text-[var(--fg-primary)]">
                  {taskSnapshot.current_app ?? '—'}
                </span>
              </div>
              <div className="tabular-nums">
                Progress: {taskSnapshot.progress_percent}% ({taskSnapshot.steps_completed}/
                {taskSnapshot.steps_total})
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Progress bar */}
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
              style={{ width: `${taskSnapshot.progress_percent}%` }}
            />
          </div>

          {/* Stepper */}
          <div className="grid grid-cols-5 gap-2" aria-label="Execution loop phases">
            {EXECUTION_PHASES.map((phase, idx) => {
              const reached = taskSnapshot.status !== 'idle' && idx <= currentPhaseIndex;
              const current = taskSnapshot.status !== 'idle' && idx === currentPhaseIndex;
              return (
                <div
                  key={phase.id}
                  className={cn(
                    'rounded-lg border px-2 py-2 text-center text-[11px] font-semibold tracking-wide transition-colors',
                    current
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : reached
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 text-[var(--fg-tertiary)]',
                  )}
                >
                  {phase.label}
                </div>
              );
            })}
          </div>

          {!taskSnapshot.goal && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-[var(--border-hairline)] p-4">
              <p className="text-[12.5px] text-[var(--fg-secondary)]">
                {isTauri
                  ? 'Ready for native computer-use execution.'
                  : 'Preview mode ready — test high-risk approval gates, pause/resume, cancel, and emergency stop.'}
              </p>
              <Button variant="secondary" size="sm" onClick={() => onNavigate('computer-control')}>
                Open Computer Control
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Steps & verification */}
        <Card>
          <CardHeader>
            <CardTitle>Steps &amp; Verification</CardTitle>
            <CardDescription>Every significant action records a post-step verification check.</CardDescription>
          </CardHeader>
          <CardContent>
            {taskSnapshot.steps.length === 0 ? (
              <p className="text-[12.5px] text-[var(--fg-tertiary)]">No steps recorded yet.</p>
            ) : (
              <ol className="space-y-2.5">
                {taskSnapshot.steps.map((step) => (
                  <li
                    key={step.index}
                    className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-3 text-[12.5px]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-medium text-[var(--fg-primary)]">
                        {step.index + 1}. {step.action_summary}
                      </div>
                      <Badge
                        variant={
                          step.verified
                            ? 'success'
                            : step.status === 'blocked' || step.status === 'failed' || step.status === 'denied'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {step.status.replace(/_/g, ' ')}
                      </Badge>
                    </div>
                    {step.verification_result && (
                      <p className="mt-1 flex items-center gap-1.5 text-[11.5px] text-[var(--fg-secondary)]">
                        {step.verified ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        ) : (
                          <Clock className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                        )}
                        {step.verification_result}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>

        {/* Verification Screenshot & Logs */}
        <div className="space-y-4">
          {taskSnapshot.latest_screenshot && (
            <Card>
              <CardHeader>
                <CardTitle>Latest Verification Screenshot</CardTitle>
                <CardDescription>
                  {taskSnapshot.latest_screenshot.label ?? 'Desktop capture'} (
                  {taskSnapshot.latest_screenshot.width}×{taskSnapshot.latest_screenshot.height})
                </CardDescription>
              </CardHeader>
              <CardContent>
                <img
                  src={`data:${taskSnapshot.latest_screenshot.mime_type};base64,${taskSnapshot.latest_screenshot.data_base64}`}
                  alt="Task verification screenshot"
                  className="max-h-56 w-full rounded-lg border border-[var(--border-hairline)] object-contain bg-black/5"
                />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Execution Log</CardTitle>
              <CardDescription>Chronological trace across all execution phases.</CardDescription>
            </CardHeader>
            <CardContent>
              {taskSnapshot.logs.length === 0 ? (
                <p className="text-[12.5px] text-[var(--fg-tertiary)]">No log entries yet.</p>
              ) : (
                <ul className="max-h-64 space-y-1.5 overflow-y-auto font-mono text-[11.5px]">
                  {taskSnapshot.logs.map((entry) => (
                    <li
                      key={entry.id}
                      className="rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-2.5 py-1.5"
                    >
                      <span className="mr-2 uppercase text-[var(--accent)]">[{entry.phase}]</span>
                      <span
                        className={cn(
                          entry.level === 'error'
                            ? 'text-rose-600 dark:text-rose-300'
                            : entry.level === 'warn'
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-[var(--fg-primary)]',
                        )}
                      >
                        {entry.message}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {recentRuns.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Recent Runs</CardTitle>
            <CardDescription>
              Last {recentRuns.length} finished computer-control tasks in this session.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {recentRuns.map((run) => {
                const badge = STATUS_BADGE[run.status];
                return (
                  <li
                    key={run.key}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-3 py-2 text-[12.5px]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-[var(--fg-primary)]">
                        {run.goal}
                      </div>
                      <div className="text-[11px] text-[var(--fg-tertiary)] font-mono">
                        {run.stepsCompleted}/{run.stepsTotal} steps ·{' '}
                        {new Date(run.updatedAtMs).toLocaleTimeString()}
                        {run.error ? ` · ${run.error}` : ''}
                      </div>
                    </div>
                    <Badge variant={badge.variant}>{badge.label}</Badge>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
