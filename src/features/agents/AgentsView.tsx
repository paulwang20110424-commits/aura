import { useState, type FormEvent } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Square,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  AGENT_EXAMPLE_PROMPTS,
  AGENT_KIND_LABELS,
  type AgentControlCenterSnapshot,
  type AgentPreferences,
  type AgentTaskRecord,
  type AuraSettings,
  type InterruptionCommand,
} from '@/types/aura';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

interface AgentsViewProps {
  settings: AuraSettings;
  agentCenter: AgentControlCenterSnapshot;
  isTauri: boolean;
  onSubmitTask: (goal: string) => Promise<void>;
  onInterruptTask: (taskId: string, command: InterruptionCommand) => Promise<void>;
  onVoiceInterrupt: (taskId: string | null, utterance: string) => Promise<void>;
  onRecoverTask: (taskId: string) => Promise<void>;
  onUpdateAgentPrefs: (prefs: AgentPreferences) => Promise<void>;
}

const STATUS_BADGE: Record<
  AgentTaskRecord['status'],
  { label: string; variant: 'neutral' | 'accent' | 'success' | 'warning' }
> = {
  pending: { label: 'Pending', variant: 'neutral' },
  planning: { label: 'Planning', variant: 'accent' },
  running: { label: 'Running', variant: 'accent' },
  paused: { label: 'Paused', variant: 'warning' },
  completed: { label: 'Completed', variant: 'success' },
  cancelled: { label: 'Cancelled', variant: 'warning' },
  failed: { label: 'Failed', variant: 'warning' },
};

export function AgentsView({
  settings,
  agentCenter,
  isTauri,
  onSubmitTask,
  onInterruptTask,
  onVoiceInterrupt,
  onRecoverTask,
  onUpdateAgentPrefs,
}: AgentsViewProps) {
  const [goal, setGoal] = useState('');
  const [voiceInput, setVoiceInput] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const activeTasks = agentCenter.tasks.filter(
    (t) => t.status === 'running' || t.status === 'paused' || t.status === 'planning',
  );
  const pendingTasks = agentCenter.tasks.filter((t) => t.status === 'pending');
  const completedTasks = agentCenter.tasks.filter((t) => t.status === 'completed');
  const failedTasks = agentCenter.tasks.filter(
    (t) => t.status === 'failed' || t.status === 'cancelled',
  );

  const targetTaskId =
    selectedTaskId && activeTasks.some((t) => t.id === selectedTaskId)
      ? selectedTaskId
      : activeTasks[0]?.id ?? null;

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitGoal = (e: FormEvent) => {
    e.preventDefault();
    if (!goal.trim()) return;
    const text = goal.trim();
    setGoal('');
    void run(() => onSubmitTask(text));
  };

  const handleVoiceSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!voiceInput.trim()) return;
    const phrase = voiceInput.trim();
    setVoiceInput('');
    void run(() => onVoiceInterrupt(targetTaskId, phrase));
  };

  const toggleSpecialist = (id: string, enabled: boolean) => {
    const current = settings.agents.enabled_specialists;
    const next = enabled
      ? Array.from(new Set([...current, id]))
      : current.filter((item) => item !== id);
    void run(() => onUpdateAgentPrefs({ ...settings.agents, enabled_specialists: next }));
  };

  const renderTaskCard = (task: AgentTaskRecord) => {
    const badge = STATUS_BADGE[task.status];
    const isSelected = task.id === targetTaskId;
    const canControl =
      task.status === 'running' || task.status === 'paused' || task.status === 'planning';
    const canRecover =
      task.status === 'failed' || task.status === 'cancelled' || task.status === 'paused';

    return (
      <Card
        key={task.id}
        className={cn(
          'space-y-3',
          isSelected && canControl && 'border-[var(--accent)]/60',
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedTaskId(task.id)}
                className="text-left text-[14px] font-semibold text-[var(--fg-primary)] hover:underline cursor-pointer"
              >
                {task.goal}
              </button>
              <Badge variant={badge.variant}>{badge.label}</Badge>
              <Badge variant={task.complexity === 'simple' ? 'neutral' : 'accent'}>
                {task.complexity === 'simple' ? 'Direct (0 specialists)' : `${task.plan.specialists_used.length} specialist(s)`}
              </Badge>
            </div>
            <p className="text-[12px] text-[var(--fg-secondary)]">
              {task.plan.summary}
              {task.active_target ? ` · Target: "${task.active_target}"` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {task.status === 'running' && (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => void run(() => onInterruptTask(task.id, { type: 'wait' }))}
              >
                <Pause className="h-3.5 w-3.5" />
                Wait
              </Button>
            )}
            {task.status === 'paused' && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void run(() => onInterruptTask(task.id, { type: 'continue' }))}
              >
                <Play className="h-3.5 w-3.5" />
                Continue
              </Button>
            )}
            {canControl && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void run(() => onInterruptTask(task.id, { type: 'skip_step' }))}
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  Skip Step
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => void run(() => onInterruptTask(task.id, { type: 'stop' }))}
                >
                  <Square className="h-3.5 w-3.5" />
                  Stop
                </Button>
              </>
            )}
            {canRecover && (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => void run(() => onRecoverTask(task.id))}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Recover from Checkpoint
              </Button>
            )}
          </div>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
            style={{ width: `${task.progress_percent}%` }}
          />
        </div>

        <ol className="space-y-1.5 text-[12px]">
          {task.plan.steps.map((step) => (
            <li
              key={step.index}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-3 py-1.5"
            >
              <div className="min-w-0 flex-1">
                <span className="font-medium text-[var(--fg-primary)]">
                  {step.index + 1}. {step.title}
                </span>{' '}
                <span className="text-[11px] text-[var(--fg-tertiary)]">
                  ({AGENT_KIND_LABELS[step.agent]} · <code>{step.tool_name}</code>)
                </span>
                {step.instruction.includes('[Updated target:') && (
                  <span className="ml-2 inline-flex items-center gap-1 text-[11px] text-[var(--accent)]">
                    <Target className="h-3 w-3" />
                    Retargeted
                  </span>
                )}
              </div>
              <Badge
                variant={
                  step.status === 'verified'
                    ? 'success'
                    : step.status === 'running' || step.status === 'retrying'
                      ? 'accent'
                      : step.status === 'failed' || step.status === 'cancelled' || step.status === 'skipped'
                        ? 'warning'
                        : 'neutral'
                }
              >
                {step.status}
              </Badge>
            </li>
          ))}
        </ol>

        {task.result_summary && (
          <p className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-2.5 text-[12px] text-[var(--fg-secondary)]">
            {task.result_summary}
          </p>
        )}
      </Card>
    );
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--fg-primary)]">
            Autonomous Agents
          </h2>
          <p className="mt-1 text-[13.5px] text-[var(--fg-secondary)]">
            Central orchestrator, task planner, optional specialists, parallel limits, and real-time voice interruption.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="accent">Active: {agentCenter.running_count}/{agentCenter.max_parallel_tasks}</Badge>
          <Badge variant="neutral">Pending: {agentCenter.pending_count}</Badge>
          <Badge variant="success">Completed: {agentCenter.completed_count}</Badge>
          <Badge variant="warning">Failed: {agentCenter.failed_count}</Badge>
        </div>
      </div>

      {!isTauri && (
        <div
          role="note"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-[12.5px] text-amber-800 dark:text-amber-200"
        >
          <strong>Preview Harness Active:</strong> Task planning, Direct-vs-Specialist routing, parallel queueing, voice interruptions, and checkpoint recovery run locally here. Real LLM/browser/OS execution happens inside the compiled Tauri 2 Rust backend (<code>crates/aura-agents</code>) — no fabricated reports are generated.
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-[12.5px] text-rose-700 dark:text-rose-200">
          {error}
        </p>
      )}

      {/* Goal Launcher */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--accent)]" />
            Delegate Goal
          </CardTitle>
          <CardDescription>
            Simple questions run directly (0 specialists). Complex multi-step goals decompose across enabled agents.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={handleSubmitGoal} className="flex flex-col gap-2.5 sm:flex-row">
            <input
              type="text"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              aria-label="Autonomous agent goal"
              placeholder='e.g. "Find information about five aerospace engineering programs, compare them, and create a report."'
              className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[13.5px] text-[var(--fg-primary)] placeholder:text-[var(--fg-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            <Button type="submit" disabled={busy || !goal.trim()}>
              <Bot className="h-3.5 w-3.5" />
              Start Agent Task
            </Button>
          </form>

          <div className="flex flex-wrap gap-2">
            {AGENT_EXAMPLE_PROMPTS.map((ex) => (
              <button
                key={ex.label}
                type="button"
                disabled={busy}
                onClick={() => void run(() => onSubmitTask(ex.goal))}
                className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-1 text-[12px] font-medium text-[var(--fg-secondary)] hover:border-[var(--accent)]/40 hover:text-[var(--fg-primary)] cursor-pointer transition-colors"
              >
                {ex.label}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Real-Time Voice Interruption Bar */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2">
            <Mic className="h-4 w-4 text-[var(--accent)]" />
            Real-Time Voice Interruption
          </CardTitle>
          <CardDescription>
            Say or type: Stop · Wait · Continue · Skip this step · Change the target to … · Do something else: …
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={handleVoiceSubmit} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={voiceInput}
              onChange={(e) => setVoiceInput(e.target.value)}
              aria-label="Voice interruption command"
              placeholder='Try "Change the target to robotics programs" or "Skip this step"'
              className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[13px] text-[var(--fg-primary)] placeholder:text-[var(--fg-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            <Button type="submit" size="sm" disabled={busy || !voiceInput.trim()}>
              Send Command
            </Button>
          </form>
          <div className="flex flex-wrap gap-1.5">
            {['Stop', 'Wait', 'Continue', 'Skip this step'].map((cmd) => (
              <Button
                key={cmd}
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy || !targetTaskId}
                onClick={() => void run(() => onVoiceInterrupt(targetTaskId, cmd))}
              >
                {cmd}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Control Center Tabs */}
      <Tabs defaultValue="active">
        <TabsList>
          <TabsTrigger value="active">Active ({activeTasks.length})</TabsTrigger>
          <TabsTrigger value="pending">Pending ({pendingTasks.length})</TabsTrigger>
          <TabsTrigger value="completed">Completed ({completedTasks.length})</TabsTrigger>
          <TabsTrigger value="failed">Failed ({failedTasks.length})</TabsTrigger>
          <TabsTrigger value="specialists">Specialized Agents (6)</TabsTrigger>
          <TabsTrigger value="activity">Activity &amp; History</TabsTrigger>
        </TabsList>

        <TabsContent value="active" className="space-y-3">
          {activeTasks.length === 0 ? (
            <Card className="p-6 text-[13px] text-[var(--fg-secondary)]">
              No active autonomous tasks. Delegate a goal above to begin.
            </Card>
          ) : (
            activeTasks.map(renderTaskCard)
          )}
        </TabsContent>

        <TabsContent value="pending" className="space-y-3">
          {pendingTasks.length === 0 ? (
            <Card className="p-6 text-[13px] text-[var(--fg-secondary)]">
              No tasks queued. Tasks exceeding the concurrency limit ({agentCenter.max_parallel_tasks}) wait here.
            </Card>
          ) : (
            pendingTasks.map(renderTaskCard)
          )}
        </TabsContent>

        <TabsContent value="completed" className="space-y-3">
          {completedTasks.length === 0 ? (
            <Card className="p-6 text-[13px] text-[var(--fg-secondary)]">
              No completed tasks yet.
            </Card>
          ) : (
            completedTasks.map(renderTaskCard)
          )}
        </TabsContent>

        <TabsContent value="failed" className="space-y-3">
          {failedTasks.length === 0 ? (
            <Card className="p-6 text-[13px] text-[var(--fg-secondary)]">
              No failed or cancelled tasks.
            </Card>
          ) : (
            failedTasks.map(renderTaskCard)
          )}
        </TabsContent>

        <TabsContent value="specialists" className="space-y-4">
          <Card className="p-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="text-[13.5px] font-semibold text-[var(--fg-primary)]">
                Parallel Execution Limit &amp; Routing
              </div>
              <p className="text-[12px] text-[var(--fg-secondary)]">
                Cap concurrent tasks and control whether complex goals may invoke specialized agents.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-[12.5px]">
                <span className="text-[var(--fg-secondary)]">Max parallel:</span>
                <select
                  aria-label="Max parallel tasks"
                  value={settings.agents.max_parallel_tasks}
                  onChange={(e) =>
                    void run(() =>
                      onUpdateAgentPrefs({
                        ...settings.agents,
                        max_parallel_tasks: Number(e.target.value),
                      }),
                    )
                  }
                  className="h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 font-mono text-[12px]"
                >
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex items-center gap-2 text-[12.5px]">
                <span className="text-[var(--fg-secondary)]">Auto-spawn specialists</span>
                <Switch
                  aria-label="Auto-spawn specialists"
                  checked={settings.agents.auto_spawn_specialists}
                  onCheckedChange={(checked) =>
                    void run(() =>
                      onUpdateAgentPrefs({
                        ...settings.agents,
                        auto_spawn_specialists: checked,
                      }),
                    )
                  }
                />
              </div>
            </div>
          </Card>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {agentCenter.specialists.map((spec) => (
              <Card key={spec.id} className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[13.5px] font-semibold text-[var(--fg-primary)]">
                      {spec.name}
                    </div>
                    <Badge variant={spec.enabled ? 'success' : 'neutral'} className="mt-1">
                      {spec.enabled ? 'Enabled' : 'Disabled'}
                    </Badge>
                  </div>
                  <Switch
                    aria-label={`Toggle ${spec.name}`}
                    checked={settings.agents.enabled_specialists.includes(spec.id)}
                    onCheckedChange={(checked) => toggleSpecialist(spec.id, checked)}
                  />
                </div>
                <p className="text-[12px] text-[var(--fg-secondary)]">{spec.description}</p>
                <div className="text-[11px] text-[var(--fg-tertiary)]">
                  Category: <span className="font-mono">{spec.model_category}</span> · Active: {spec.active_tasks}
                </div>
                <div className="flex flex-wrap gap-1">
                  {spec.tools.map((tool) => (
                    <code
                      key={tool}
                      className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--fg-secondary)]"
                    >
                      {tool}
                    </code>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="activity" className="space-y-3">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[var(--accent)]" />
                Agent Activity &amp; Execution History
              </CardTitle>
              <CardDescription>
                Chronological trace of planning, specialist routing, interruptions, and checkpoints.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {agentCenter.activity.length === 0 ? (
                <p className="text-[12.5px] text-[var(--fg-tertiary)]">No activity recorded yet.</p>
              ) : (
                <ul className="max-h-80 space-y-1.5 overflow-y-auto font-mono text-[11.5px]">
                  {agentCenter.activity.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex items-start gap-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-2.5 py-1.5"
                    >
                      {entry.level === 'info' ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      ) : (
                        <Activity className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                      )}
                      <span className="text-[var(--accent)]">[{AGENT_KIND_LABELS[entry.agent]}]</span>
                      <span className="text-[var(--fg-primary)]">{entry.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
