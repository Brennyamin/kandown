/**
 * @file Does the KI session of a card really run? (t129)
 * @description Browser side of GET /api/agent/ki-live. While at least one
 * visible card carries the note „läuft“, the daemon is asked every 15 s which
 * runs have a living process; without such a card nothing is asked.
 *
 * 📖 Until the first answer, and when the daemon cannot answer (older daemon,
 * demo, file mode), the note in the ticket counts: `live` stays null.
 *
 * @functions
 *  → isKiLivePayload: narrows the response body (pure)
 *  → isRunAlive: note „läuft“ confirmed by the answer (pure)
 *  → watchKiLive: registers a card, starts and stops the polling
 *  → useKiLive: small zustand store with the last answer
 *
 * @exports KiLiveState, isKiLivePayload, isRunAlive, watchKiLive, useKiLive, KI_LIVE_POLL_MS
 * @see src/cli/lib/ki/live.ts
 * @see src/components/agent/TaskGlow.tsx
 */

import { create } from 'zustand';
import { isDemoMode, isServerMode } from './filesystem';

export const KI_LIVE_POLL_MS = 15_000;

export interface KiLiveState {
  script: boolean;
  tickets: string[];
}

export const useKiLive = create<{ live: KiLiveState | null }>(() => ({ live: null }));

export function isKiLivePayload(value: unknown): value is KiLiveState {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.script === 'boolean' && Array.isArray(v.tickets) && v.tickets.every(t => typeof t === 'string');
}

export function isRunAlive(live: KiLiveState | null, taskId: string): boolean {
  return live === null || live.script || live.tickets.includes(taskId);
}

async function ask(): Promise<void> {
  let live: KiLiveState | null = null;
  try {
    const token = typeof window.__KANDOWN_TOKEN__ === 'string' ? window.__KANDOWN_TOKEN__ : null;
    const res = await fetch('/api/agent/ki-live', { headers: token ? { 'X-Kandown-Token': token } : undefined });
    const body: unknown = res.ok ? await res.json() : null;
    if (isKiLivePayload(body)) live = body;
  } catch {
    // 📖 Daemon not reachable: the note in the ticket counts.
  }
  // 📖 An answer that arrives after the last card left would be stale for the next one.
  if (watchers > 0) useKiLive.setState({ live });
}

let watchers = 0;
let timer: ReturnType<typeof setInterval> | null = null;

export function watchKiLive(): () => void {
  if (!isServerMode() || isDemoMode()) return () => undefined;
  watchers += 1;
  if (!timer) {
    void ask();
    timer = setInterval(() => { void ask(); }, KI_LIVE_POLL_MS);
  }
  return () => {
    watchers -= 1;
    if (watchers > 0 || !timer) return;
    clearInterval(timer);
    timer = null;
    useKiLive.setState({ live: null });
  };
}
