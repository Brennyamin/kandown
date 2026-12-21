/**
 * @file Prüfungen vor dem Start (building block 3 of `kandown ki`, t107)
 * @description Decides, without writing anything, whether a ticket may start
 * now. Today: the token limit (Q.5 A, Q.20 A, Q.22: start only while the used
 * output is below the limit; during the run stop at twice the limit). A
 * refusal is a state of states.ts; the board block writes it.
 * Later checks for resources (the VM, t107 Q.23 to Q.26) come here too.
 *
 * @exports outputLimit, usedOutput, StartCheck, checkStart
 */

import { parseSessions, sumSessions } from '../../../lib/sessions.js';
import type { Outcome } from './states.js';
import { NOTES } from './states.js';
import type { KiTask } from './types.js';

/** t107 Q.20 A: the ticket's own limit, otherwise the general one (ki.json, default 50.000). */
export function outputLimit(task: KiTask, defaultLimit: number): number {
  return task.tokenLimit ?? defaultLimit;
}

/** Output tokens of all sessions of the ticket. */
export function usedOutput(task: KiTask): number {
  return sumSessions(parseSessions(task.sessions)).output;
}

export type StartCheck =
  | { ok: true; used: number; limit: number; stopAt: number }
  | { ok: false; outcome: Outcome; used: number; limit: number };

export function checkStart(task: KiTask, defaultLimit: number): StartCheck {
  const used = usedOutput(task);
  const limit = outputLimit(task, defaultLimit);
  if (used >= limit) return { ok: false, outcome: { kind: 'limit', note: NOTES.limit }, used, limit };
  return { ok: true, used, limit, stopAt: 2 * limit };
}
