/**
 * @file Board (building block 7 of `kandown ki`, t107): the only place of the script that writes into a ticket
 * @description Reads the tickets and writes what the script itself is
 * responsible for: the assignee ("KI"/"Human"/"Money"), the session row with its note
 * (numbers from the Claude Code log, t102) and the column, only in the
 * script's own cases (table in states.ts). Everything else in a ticket
 * (questions, report, checks, attachments, the AI's own moves) the AI writes
 * itself during the run, through the board's MCP tools (t107 Q.27 note).
 *
 * @exports Board
 */

import { resolveColumnNameByRole, resolveColumnRole } from '../../../lib/config.js';
import { checklistState } from '../../../lib/checklist.js';
import { taskElements } from '../../../lib/elements.js';
import { parseEffort, parseEurLimit } from '../../../lib/ki-limit.js';
import { parseSessions, upsertSession, type SessionRecord } from '../../../lib/sessions.js';
import { serializeTaskFile } from '../../../lib/serializer.js';
import { stampUpdated } from '../../../lib/task-meta.js';
import type { KandownConfig, TaskFrontmatter } from '../../../lib/types.js';
import { atomicWriteFileSync } from '../atomic-write.js';
import { listTaskIds, moveTaskToColumnDetailed, readTask } from '../board-reader.js';
import { readTaskFile } from '../cli-shared.js';
import { loadConfig } from '../config.js';
import { readSessionRecord } from './session-log.js';
import { STATES, NOTES, type Outcome } from './states.js';
import { ASSIGNEE_HUMAN, ASSIGNEE_KI, ASSIGNEE_MONEY, type KiDeps, type KiTask } from './types.js';

export class Board {
  constructor(
    readonly kandownDir: string,
    readonly claudeProjectsDir: string,
    readonly deps: Pick<KiDeps, 'now' | 'sleep' | 'log'>,
  ) {}

  config(): KandownConfig {
    return loadConfig(this.kandownDir);
  }

  roleOf(column: string): string | undefined {
    return resolveColumnRole(this.config(), column);
  }

  readTasks(): KiTask[] {
    const config = this.config();
    const out: KiTask[] = [];
    for (const id of listTaskIds(this.kandownDir)) {
      try {
        const t = readTask(this.kandownDir, id, config.board.columns[0]);
        const fm = t.frontmatter as TaskFrontmatter & { elements?: unknown };
        out.push({
          id,
          status: fm.status || config.board.columns[0] || 'Backlog',
          rank: typeof fm.rank === 'string' ? fm.rank : undefined,
          assignee: typeof fm.assignee === 'string' ? fm.assignee : undefined,
          archived: fm.archived === true,
          elements: taskElements(fm.element),
          sessions: typeof fm.sessions === 'string' ? fm.sessions : undefined,
          eurLimit: parseEurLimit(fm.eur_limit),
          model: typeof fm.model === 'string' && fm.model.trim() ? fm.model.trim() : undefined,
          effort: parseEffort(fm.effort),
          checklist: checklistState(t.body),
        });
      } catch { /* a broken file is skipped, as everywhere on the board */ }
    }
    return out;
  }

  readTask(id: string): KiTask | undefined {
    return this.readTasks().find(t => t.id === id);
  }

  /** Read, change and write the frontmatter of one ticket; retried, the board may write at the same moment. */
  async changeTask(id: string, change: (fm: TaskFrontmatter) => void): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const file = readTaskFile(this.kandownDir, id);
        if (!file) return false;
        const fm: TaskFrontmatter = { ...file.frontmatter, id };
        change(fm);
        atomicWriteFileSync(file.path, serializeTaskFile(stampUpdated(fm), file.body));
        return true;
      } catch (e) {
        this.deps.log(`${id}: Schreiben ins Ticket fehlgeschlagen (${(e as Error).message}), neuer Versuch`);
        await this.deps.sleep(1000);
      }
    }
    return false;
  }

  async writeSession(id: string, record: SessionRecord, assignee?: string): Promise<void> {
    await this.changeTask(id, fm => {
      fm.sessions = upsertSession(fm.sessions, record);
      if (assignee) fm.assignee = assignee;
    });
  }

  /** The session row with fresh numbers from the log, or the old row (or an empty one) when there is no log. */
  sessionRecord(sessionId: string, note: string, previous?: SessionRecord): SessionRecord {
    const eurPerUsd = this.config().agent?.eurPerUsd;
    const fromLog = readSessionRecord(this.claudeProjectsDir, sessionId, { eurPerUsd, source: 'claude-code', note });
    if (fromLog) return fromLog;
    return {
      ...(previous ?? this.emptyRow(sessionId)),
      note,
    };
  }

  emptyRow(sessionId: string): SessionRecord {
    return { id: sessionId, last: this.deps.now().toISOString(), input: 0, cacheWrite: 0, cacheRead: 0, output: 0, source: 'claude-code' };
  }

  /** State "läuft": assignee KI, the row of the session with the note. Returns the row. */
  async markRunning(task: KiTask, sessionId: string): Promise<SessionRecord> {
    const sessions = parseSessions(task.sessions);
    const latest = sessions[sessions.length - 1];
    const row: SessionRecord = latest?.id === sessionId
      ? { ...latest, note: NOTES.running }
      : { ...this.emptyRow(sessionId), note: NOTES.running };
    await this.writeSession(task.id, row, ASSIGNEE_KI);
    return row;
  }

  /** Only the note of a session row changes (usage-limit pause during a run); numbers from the log. */
  async noteSession(id: string, sessionId: string, note: string, previous: SessionRecord): Promise<void> {
    await this.writeSession(id, this.sessionRecord(sessionId, note, previous));
  }

  /** Claude Code chose its own session id: the row under the planned id goes away. */
  async dropRow(id: string, sessionId: string): Promise<void> {
    await this.changeTask(id, fm => {
      fm.sessions = parseSessions(fm.sessions).filter(r => r.id !== sessionId).map(r => JSON.stringify(r)).join('\n');
    });
  }

  /**
   * t107 Q.34: appends a line to the ticket's report, with the date as a prefix.
   * Used when the AI stopped without moving the ticket, so the user sees why.
   */
  async appendReport(id: string, line: string): Promise<void> {
    const stamp = this.deps.now().toISOString().slice(0, 10);
    await this.changeTask(id, fm => {
      const previous = typeof fm.report === 'string' ? fm.report : '';
      const entry = `**${stamp}**\n\n${line}`;
      fm.report = previous.trim() ? `${previous}\n\n${entry}` : entry;
    });
  }

  /**
   * Writes a state of the table (states.ts): the session row with the note,
   * the assignee and, in the script's own cases, the move to Todo.
   * `row` null = no session row (the ticket has none yet): only the assignee.
   */
  async applyState(id: string, outcome: Outcome, row: SessionRecord | null, fromActiveColumn: boolean): Promise<void> {
    const rule = STATES[outcome.kind];
    const names = { KI: ASSIGNEE_KI, Human: ASSIGNEE_HUMAN, Money: ASSIGNEE_MONEY };
    const assignee = rule.assignee ? names[rule.assignee] : undefined;
    if (row) await this.writeSession(id, { ...row, note: outcome.note }, assignee);
    else if (assignee) await this.changeTask(id, fm => { fm.assignee = assignee; });
    const move = rule.toReady === 'always' || (rule.toReady === 'fromActive' && fromActiveColumn);
    if (move) {
      const ready = resolveColumnNameByRole(this.config(), 'ready');
      if (ready) moveTaskToColumnDetailed(this.kandownDir, id, ready);
    }
  }
}
