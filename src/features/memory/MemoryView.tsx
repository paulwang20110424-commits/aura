import { useEffect, useState, type FormEvent } from 'react';
import {
  Brain,
  Database,
  Download,
  Lock,
  Pencil,
  Pin,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  MEMORY_KIND_META,
  type AuraSettings,
  type MemoryContextSelection,
  type MemoryImportReport,
  type MemoryKind,
  type MemoryPreferences,
  type MemoryRecord,
  type MemorySaveInput,
  type MemorySaveOutcome,
  type MemorySnapshot,
  type MemoryUpdateInput,
  type RetrievedMemory,
} from '@/types/aura';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface MemoryViewProps {
  settings: AuraSettings;
  memorySnapshot: MemorySnapshot;
  isTauri: boolean;
  onUpdateMemoryPrefs: (prefs: MemoryPreferences) => Promise<void>;
  onSearchMemories: (query: string, kind?: MemoryKind | null) => Promise<RetrievedMemory[]>;
  onSaveMemory: (input: MemorySaveInput) => Promise<MemorySaveOutcome>;
  onUpdateMemory: (input: MemoryUpdateInput) => Promise<MemoryRecord>;
  onDeleteMemory: (id: string) => Promise<void>;
  onSummarizeToMemory: (
    kind: MemoryKind,
    title: string,
    rawText: string,
    tags: string[],
  ) => Promise<MemorySaveOutcome>;
  onRetrieveContext: (query: string) => Promise<MemoryContextSelection>;
  onExportJson: () => Promise<string>;
  onImportJson: (json: string) => Promise<MemoryImportReport>;
}

const KIND_LABEL: Record<MemoryKind, string> = {
  user_preference: 'User Preference',
  personal_instruction: 'Personal Instruction',
  project_info: 'Project Info',
  task_history: 'Task History',
  conversation_summary: 'Conversation Summary',
  frequent_workflow: 'Frequent Workflow',
};

export function MemoryView({
  settings,
  memorySnapshot,
  isTauri,
  onUpdateMemoryPrefs,
  onSearchMemories,
  onSaveMemory,
  onUpdateMemory,
  onDeleteMemory,
  onSummarizeToMemory,
  onRetrieveContext,
  onExportJson,
  onImportJson,
}: MemoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterKind, setFilterKind] = useState<MemoryKind | 'all'>('all');
  const [results, setResults] = useState<RetrievedMemory[] | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  // Add / summarize form
  const [newKind, setNewKind] = useState<MemoryKind>('user_preference');
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newTags, setNewTags] = useState('');
  const [sumTitle, setSumTitle] = useState('');
  const [sumText, setSumText] = useState('');

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');

  // Context tester
  const [ctxQuery, setCtxQuery] = useState('');
  const [ctxResult, setCtxResult] = useState<MemoryContextSelection | null>(null);

  // Export / Import
  const [exportJson, setExportJson] = useState('');
  const [importJson, setImportJson] = useState('');

  useEffect(() => {
    if (!searchQuery.trim() && filterKind === 'all') {
      setResults(null);
    }
  }, [searchQuery, filterKind, memorySnapshot.total_count]);

  const displayedMemories: Array<{ record: MemoryRecord; score?: number; reason?: string }> =
    results !== null
      ? results.map((r) => ({ record: r.record, score: r.score, reason: r.match_reason }))
      : memorySnapshot.memories
          .filter((m) => filterKind === 'all' || m.kind === filterKind)
          .map((record) => ({ record }));

  const patchPrefs = (patch: Partial<MemoryPreferences>) => {
    setFeedback(null);
    void onUpdateMemoryPrefs({ ...settings.memory, ...patch }).catch((err) => {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    });
  };

  const handleSearch = async (e?: FormEvent) => {
    e?.preventDefault();
    setFeedback(null);
    try {
      const hits = await onSearchMemories(
        searchQuery,
        filterKind === 'all' ? null : filterKind,
      );
      setResults(hits);
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSaveNew = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const tags = newTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const out = await onSaveMemory({
        kind: newKind,
        title: newTitle,
        content: newContent,
        tags,
      });
      setNewTitle('');
      setNewContent('');
      setNewTags('');
      setFeedback({
        kind: out.merged_duplicate ? 'warn' : 'ok',
        text: out.merged_duplicate
          ? out.duplicate_reason ?? 'Duplicate merged with existing memory.'
          : `Saved "${out.record.title}" to local memory.`,
      });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSummarize = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const out = await onSummarizeToMemory(
        'conversation_summary',
        sumTitle || 'Conversation summary',
        sumText,
        ['summary'],
      );
      setSumTitle('');
      setSumText('');
      setFeedback({
        kind: out.merged_duplicate ? 'warn' : 'ok',
        text: out.merged_duplicate
          ? out.duplicate_reason ?? 'Duplicate summary merged.'
          : `Summarized and saved "${out.record.title}".`,
      });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const beginEdit = (rec: MemoryRecord) => {
    setEditingId(rec.id);
    setEditTitle(rec.title);
    setEditContent(rec.content);
  };

  const commitEdit = async (rec: MemoryRecord) => {
    setFeedback(null);
    try {
      await onUpdateMemory({
        id: rec.id,
        kind: rec.kind,
        title: editTitle,
        content: editContent,
        tags: rec.tags,
        pinned: rec.pinned,
      });
      setEditingId(null);
      setFeedback({ kind: 'ok', text: `Updated "${editTitle}".` });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleTestRetrieve = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const sel = await onRetrieveContext(ctxQuery);
    setCtxResult(sel);
  };

  const handleExport = async () => {
    setFeedback(null);
    const json = await onExportJson();
    setExportJson(json);
    setFeedback({ kind: 'ok', text: 'Exported memory bundle as JSON.' });
  };

  const handleImport = async () => {
    setFeedback(null);
    try {
      const report = await onImportJson(importJson);
      setFeedback({
        kind: report.blocked_sensitive > 0 ? 'warn' : 'ok',
        text: `Imported ${report.imported_count}, merged ${report.merged_duplicates} duplicate(s), blocked ${report.blocked_sensitive} sensitive item(s).`,
      });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <Brain className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--fg-primary)]">
                Memory
              </h2>
              <Badge variant={settings.memory.enabled ? 'success' : 'warning'}>
                {settings.memory.enabled ? 'Enabled' : 'Disabled'}
              </Badge>
              <Badge variant="neutral">{memorySnapshot.total_count} saved</Badge>
              {settings.memory.local_only && <Badge variant="accent">Local-only</Badge>}
            </div>
            <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-[var(--fg-secondary)]">
              Persistent local SQLite (WAL + FTS5) memory with relevance-based semantic retrieval, duplicate detection, and secret/media guards.
            </p>
          </div>
        </div>
      </div>

      {!isTauri && (
        <div
          role="note"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-[12px] text-amber-800 dark:text-amber-200"
        >
          <strong>Preview Harness Active:</strong> In-memory privacy guard, deduplication, relevance retrieval, and JSON export/import run here. Durable SQLite WAL + FTS5 storage persists inside the compiled Tauri 2 Rust backend (<code>crates/aura-memory</code>).
        </div>
      )}

      {feedback && (
        <div
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-2.5 text-[12.5px] ${
            feedback.kind === 'err'
              ? 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-200'
              : feedback.kind === 'warn'
                ? 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Privacy & Control Settings */}
      <Card className="divide-y divide-[var(--border-hairline)] p-0 overflow-hidden">
        <div className="flex items-center justify-between gap-4 p-4">
          <div>
            <div className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--fg-primary)]">
              <Brain className="h-4 w-4 text-[var(--accent)]" />
              Enable persistent memory
            </div>
            <p className="mt-0.5 text-[12px] text-[var(--fg-secondary)]">
              Turn off to pause both memory writes and prompt retrieval immediately.
            </p>
          </div>
          <Switch
            aria-label="Enable persistent memory"
            checked={settings.memory.enabled}
            onCheckedChange={(checked) => patchPrefs({ enabled: checked })}
          />
        </div>

        <div className="flex items-center justify-between gap-4 p-4">
          <div>
            <div className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--fg-primary)]">
              <Lock className="h-4 w-4 text-[var(--accent)]" />
              Local-only storage
            </div>
            <p className="mt-0.5 text-[12px] text-[var(--fg-secondary)]">
              Keep all indexed memories and local semantic vectors strictly on this device.
            </p>
          </div>
          <Switch
            aria-label="Local-only memory storage"
            checked={settings.memory.local_only}
            onCheckedChange={(checked) => patchPrefs({ local_only: checked })}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div>
            <div className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--fg-primary)]">
              <Database className="h-4 w-4 text-[var(--accent)]" />
              Relevance-based auto-retrieval &amp; retention
            </div>
            <p className="mt-0.5 text-[12px] text-[var(--fg-secondary)]">
              Only top relevant entries are attached to a request — never the whole database.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-[12px]">
              <span className="text-[var(--fg-secondary)]">Max items:</span>
              <select
                aria-label="Max context items"
                value={settings.memory.max_context_items}
                onChange={(e) => patchPrefs({ max_context_items: Number(e.target.value) })}
                className="h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 font-mono text-[12px]"
              >
                {[2, 4, 6, 10].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-1">
              {[30, 90, 180, 365].map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => patchPrefs({ retention_days: days })}
                  className={`rounded-lg border px-2.5 py-1 text-[11.5px] font-medium tabular-nums cursor-pointer ${
                    settings.memory.retention_days === days
                      ? 'border-transparent bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--fg-secondary)]'
                  }`}
                >
                  {days}d
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-[var(--bg-subtle)]/40 px-4 py-2.5 text-[11.5px] text-[var(--fg-secondary)]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />
          Passwords, API keys, private keys, payment numbers, and camera recordings are automatically blocked by <code>MemoryPrivacyGuard</code>.
        </div>
      </Card>

      <Tabs defaultValue="saved">
        <TabsList>
          <TabsTrigger value="saved">Saved Memories ({memorySnapshot.total_count})</TabsTrigger>
          <TabsTrigger value="add">Add &amp; Summarize</TabsTrigger>
          <TabsTrigger value="retrieve">Relevance Retrieval</TabsTrigger>
          <TabsTrigger value="transfer">Export &amp; Import</TabsTrigger>
        </TabsList>

        <TabsContent value="saved" className="space-y-4">
          <form onSubmit={(e) => void handleSearch(e)} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search memories"
              placeholder="Search memories by keyword or meaning…"
              className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[13px]"
            />
            <Button type="submit" size="sm">
              <Search className="h-3.5 w-3.5" />
              Search
            </Button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setFilterKind('all')}
              className={`rounded-full border px-3 py-1 text-[11.5px] cursor-pointer ${
                filterKind === 'all'
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-hairline)] text-[var(--fg-secondary)]'
              }`}
            >
              All
            </button>
            {MEMORY_KIND_META.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => setFilterKind(k.id)}
                className={`rounded-full border px-3 py-1 text-[11.5px] cursor-pointer ${
                  filterKind === k.id
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border-hairline)] text-[var(--fg-secondary)]'
                }`}
              >
                {k.label}
              </button>
            ))}
          </div>

          {displayedMemories.length === 0 ? (
            <Card className="p-6 text-[13px] text-[var(--fg-secondary)]">
              No memories match the current view. Add a memory in the <strong>Add &amp; Summarize</strong> tab.
            </Card>
          ) : (
            <div className="space-y-2.5">
              {displayedMemories.map(({ record, score, reason }) => (
                <Card key={record.id} className="space-y-2">
                  {editingId === record.id ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        aria-label="Edit memory title"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[13px]"
                      />
                      <textarea
                        rows={3}
                        aria-label="Edit memory content"
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[13px]"
                      />
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => void commitEdit(record)}>
                          Save Changes
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13.5px] font-semibold text-[var(--fg-primary)]">
                            {record.title}
                          </span>
                          <Badge variant="neutral">{KIND_LABEL[record.kind]}</Badge>
                          {record.pinned && <Badge variant="accent">Pinned</Badge>}
                          {score !== undefined && (
                            <Badge variant="success">
                              {Math.round(score * 100)}% {reason}
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Pin ${record.title}`}
                            onClick={() =>
                              void onUpdateMemory({
                                id: record.id,
                                kind: record.kind,
                                title: record.title,
                                content: record.content,
                                tags: record.tags,
                                pinned: !record.pinned,
                              })
                            }
                          >
                            <Pin className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Edit ${record.title}`}
                            onClick={() => beginEdit(record)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Delete ${record.title}`}
                            onClick={() => void onDeleteMemory(record.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                          </Button>
                        </div>
                      </div>
                      <p className="text-[12.5px] text-[var(--fg-secondary)]">{record.content}</p>
                      {record.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {record.tags.map((t) => (
                            <code
                              key={t}
                              className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--fg-tertiary)]"
                            >
                              #{t}
                            </code>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="add" className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Plus className="h-4 w-4 text-[var(--accent)]" />
                Save Memory
              </CardTitle>
              <CardDescription>
                Duplicate detection merges identical or near-identical entries automatically.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleSaveNew(e)} className="space-y-3">
                <select
                  aria-label="Memory type"
                  value={newKind}
                  onChange={(e) => setNewKind(e.target.value as MemoryKind)}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px]"
                >
                  {MEMORY_KIND_META.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  aria-label="Memory title"
                  placeholder="Title (e.g. Preferred code style)"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px]"
                />
                <textarea
                  rows={4}
                  aria-label="Memory content"
                  placeholder="Content to remember…"
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px]"
                />
                <input
                  type="text"
                  aria-label="Memory tags"
                  placeholder="Tags (comma-separated)"
                  value={newTags}
                  onChange={(e) => setNewTags(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px]"
                />
                <Button type="submit" disabled={!newTitle.trim() || !newContent.trim()}>
                  Save Memory
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                Summarize Conversation / Notes
              </CardTitle>
              <CardDescription>
                Compacts multi-line transcripts while stripping any sensitive lines before saving.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleSummarize(e)} className="space-y-3">
                <input
                  type="text"
                  aria-label="Summary title"
                  placeholder="Summary title"
                  value={sumTitle}
                  onChange={(e) => setSumTitle(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px]"
                />
                <textarea
                  rows={6}
                  aria-label="Transcript to summarize"
                  placeholder="Paste conversation turns or task notes…"
                  value={sumText}
                  onChange={(e) => setSumText(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px]"
                />
                <Button type="submit" variant="secondary" disabled={!sumText.trim()}>
                  Summarize &amp; Save
                </Button>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="retrieve" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Relevance Context Tester</CardTitle>
              <CardDescription>
                Inspect the exact bounded subset of memories selected for a user request.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={(e) => void handleTestRetrieve(e)} className="flex gap-2">
                <input
                  type="text"
                  aria-label="Test retrieval query"
                  placeholder="Enter a sample prompt to inspect retrieved memories…"
                  value={ctxQuery}
                  onChange={(e) => setCtxQuery(e.target.value)}
                  className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[13px]"
                />
                <Button type="submit">Test Retrieval</Button>
              </form>

              {ctxResult && (
                <div className="space-y-2 text-[12.5px]">
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="accent">
                      Selected {ctxResult.items.length} of {ctxResult.total_memories} total
                    </Badge>
                    <Badge variant="neutral">
                      Budget: {ctxResult.used_chars}/{ctxResult.budget_chars} chars
                    </Badge>
                    {!ctxResult.memory_enabled && (
                      <Badge variant="warning">Memory Disabled</Badge>
                    )}
                  </div>
                  {ctxResult.formatted_prompt_block ? (
                    <pre className="whitespace-pre-wrap rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 p-3 font-mono text-[11.5px]">
                      {ctxResult.formatted_prompt_block}
                    </pre>
                  ) : (
                    <p className="text-[var(--fg-tertiary)]">
                      No memories met the relevance threshold for this prompt.
                    </p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="transfer" className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Download className="h-4 w-4 text-[var(--accent)]" />
                Export Memories
              </CardTitle>
              <CardDescription>Generate a portable JSON backup of your local memory store.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Button size="sm" onClick={() => void handleExport()}>
                Export JSON
              </Button>
              <textarea
                rows={8}
                readOnly
                aria-label="Exported memory JSON"
                value={exportJson}
                placeholder="Click Export JSON to generate bundle…"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-2.5 font-mono text-[11px]"
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Upload className="h-4 w-4 text-[var(--accent)]" />
                Import Memories
              </CardTitle>
              <CardDescription>
                Every imported item is re-checked by Privacy Guard and deduplication.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <textarea
                rows={8}
                aria-label="Import memory JSON"
                value={importJson}
                onChange={(e) => setImportJson(e.target.value)}
                placeholder='Paste exported JSON bundle { "memories": [...] }'
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[11px]"
              />
              <Button size="sm" disabled={!importJson.trim()} onClick={() => void handleImport()}>
                Import JSON
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
