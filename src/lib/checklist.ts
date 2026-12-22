/**
 * @file State of a ticket's checklist (t127)
 * @description Counts the DODs (subtasks) and questions of a ticket body. A
 * ticket is complete when it has at least one DOD and every DOD and question
 * is checked. 📖 A ticket without a DOD is NOT complete (same rule as t126):
 * nobody has tested anything there, so it must not be merged by itself.
 * Used by the move gates (extensions see `event.checklist`) and by the
 * selection of `kandown ki`, so both mean the same by "everything checked".
 *
 * @functions
 *  → checklistState      — DODs, all items and open items of a ticket body
 *  → isChecklistComplete — at least one DOD, nothing open
 * @exports ChecklistState, checklistState, isChecklistComplete
 */

import { extractSubtasks } from './parser.js';

export interface ChecklistState {
  /** DODs alone. */
  dods: number;
  /** DODs and questions together. */
  total: number;
  /** Items without a check. */
  open: number;
}

export function checklistState(body: string): ChecklistState {
  const { subtasks } = extractSubtasks(body);
  return { dods: subtasks.filter(item => typeof item.question !== 'number').length, total: subtasks.length, open: subtasks.filter(item => !item.done).length };
}

export function isChecklistComplete(state: ChecklistState | undefined): boolean {
  return !!state && state.dods > 0 && state.open === 0;
}
