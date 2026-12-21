import type { TokenUsage } from '@/types/aura';

export const CHAT_STORAGE_KEY = 'aura.chat.sessions.v1';
export const MAX_CHAT_SESSIONS = 12;
export const MAX_TURNS_PER_SESSION = 80;

export interface DisplayedTurnImage {
  id: string;
  label?: string | null;
  mime_type: string;
  /** Kept in memory during the session only; stripped before localStorage persistence. */
  preview_data_url?: string;
}

export interface DisplayedTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  reasoning?: string | null;
  images?: DisplayedTurnImage[];
  meta?: {
    providerId: string;
    model: string;
    latencyMs: number;
    usage: TokenUsage | null;
    usedFallback: boolean;
  };
  createdAtMs?: number;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAtMs: number;
  updatedAtMs: number;
  turns: DisplayedTurn[];
}

export function createEmptySession(): ChatSession {
  const now = Date.now();
  return {
    id: `chat-${now}-${Math.random().toString(36).slice(2, 6)}`,
    title: 'New Chat',
    createdAtMs: now,
    updatedAtMs: now,
    turns: [],
  };
}

export function deriveSessionTitle(firstPrompt: string): string {
  const cleaned = firstPrompt.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New Chat';
  return cleaned.length > 36 ? `${cleaned.slice(0, 35)}…` : cleaned;
}

export function sanitizeSessionsForStorage(sessions: ChatSession[]): ChatSession[] {
  return sessions.slice(0, MAX_CHAT_SESSIONS).map((s) => ({
    ...s,
    turns: s.turns.slice(-MAX_TURNS_PER_SESSION).map((t) => ({
      ...t,
      images: t.images?.map(({ id, label, mime_type }) => ({
        id,
        label: label ?? null,
        mime_type,
      })),
    })),
  }));
}

export function loadChatSessions(): ChatSession[] {
  if (typeof window === 'undefined') {
    return [createEmptySession()];
  }
  try {
    const raw = window.localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return [createEmptySession()];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [createEmptySession()];
    }
    const valid = parsed.filter(
      (s): s is ChatSession =>
        Boolean(s) &&
        typeof s.id === 'string' &&
        typeof s.title === 'string' &&
        Array.isArray(s.turns),
    );
    return valid.length > 0 ? valid.slice(0, MAX_CHAT_SESSIONS) : [createEmptySession()];
  } catch {
    return [createEmptySession()];
  }
}

export function saveChatSessions(sessions: ChatSession[]): void {
  if (typeof window === 'undefined') return;
  try {
    const cleaned = sanitizeSessionsForStorage(sessions);
    window.localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(cleaned));
  } catch {
    // Ignore storage quota errors gracefully in constrained environments.
  }
}
