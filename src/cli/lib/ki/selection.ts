/**
 * @file Auswahl (building block 2 of `kandown ki`, t107): which ticket next
 * @description Columns with the checkbox "AI works in this column" (t107
 * Q.13 A), from right to left (Q.11 A), inside a column by rank. A ticket
 * with assignee "Human" or "Money" (t125) is left alone, except in the active column (In
 * Progress), which the AI always takes (Q.12 D, Q.18 B). The caller passes
 * the tickets that are excluded right now (live run, pause, error).
 *
 * @exports PickResult, pickNext, isUsersTicket
 */

import { resolveColumnRole } from '../../../lib/config.js';
import { compareRanks, isValidRank } from '../../../lib/rank.js';
import type { KandownConfig } from '../../../lib/types.js';
import { ASSIGNEE_HUMAN, ASSIGNEE_MONEY, type KiTask } from './types.js';

function taskNumber(id: string): number {
  const n = Number(id.replace(/^\D+/, ''));
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

function byRank(a: KiTask, b: KiTask): number {
  const ra = isValidRank(a.rank) ? a.rank : null;
  const rb = isValidRank(b.rank) ? b.rank : null;
  if (ra && rb && ra !== rb) return compareRanks(ra, rb);
  if (ra && !rb) return -1;
  if (!ra && rb) return 1;
  return taskNumber(a.id) - taskNumber(b.id);
}

/** The ticket is with the user: "Human", or "Money" (t125), which has no other meaning of its own. */
export function isUsersTicket(assignee: string | undefined): boolean {
  const name = (assignee ?? '').trim().toLowerCase();
  return name === ASSIGNEE_HUMAN.toLowerCase() || name === ASSIGNEE_MONEY.toLowerCase();
}

export interface PickResult {
  task: KiTask | null;
  column?: string;
}

/** Picks the next ticket: checked columns from right to left, inside a column by rank. */
export function pickNext(
  tasks: KiTask[],
  config: Pick<KandownConfig, 'board'>,
  skip: (id: string) => boolean,
): PickResult {
  const columns = [...config.board.columns].reverse();
  for (const column of columns) {
    const meta = config.board.columnMeta?.[column];
    if (!meta?.aiWorks) continue;
    const role = resolveColumnRole(config, column);
    const candidates = tasks
      .filter(t => !t.archived && t.status.toLowerCase() === column.toLowerCase())
      .filter(t => !skip(t.id))
      .sort(byRank);
    for (const task of candidates) {
      if (isUsersTicket(task.assignee) && role !== 'active') continue;
      return { task, column };
    }
  }
  return { task: null };
}
