/**
 * @file What a run is doing, in words (t107 Q.37 C)
 * @description The texts for the terminal: the line per tool ("t99 → move_task
 * Review") and the status line that is renewed every few seconds ("⏳ t99 läuft
 * seit 0:48, 2.172 Output-Tokens, zuletzt: add_report"). `StatusLine` keeps the
 * status lines at the bottom: they are cleared before every other output and
 * drawn again after it. Without a terminal (output into a file) nothing is drawn.
 *
 * @functions
 *  → describeTool: short tool name and what it works on
 *  → formatDuration: "0:48", "12:05", "1:02:05"
 *  → runStatusLine: the status line of one run
 *
 * @exports describeTool, formatDuration, runStatusLine, RunActivity, StatusLineOut, StatusLine
 */

import { basename } from 'node:path';

const TARGET_LENGTH = 60;

/** The one field that says what a tool works on; other fields (texts, contents) are not shown. */
function targetOf(input: Record<string, unknown>): string {
  const text = (key: string) => typeof input[key] === 'string' ? (input[key] as string) : '';
  if (text('file_path')) return basename(text('file_path'));
  return text('status') || text('description') || text('pattern') || text('query') || text('skill');
}

/** "mcp__kandown__move_task" with status "Review" → "move_task Review"; tools of other servers keep the server's name. */
export function describeTool(name: string, input: unknown): string {
  const mcp = name.match(/^mcp__(.+?)__(.+)$/);
  const short = !mcp ? name : mcp[1] === 'kandown' ? mcp[2]! : `${mcp[1]}: ${mcp[2]}`;
  const target = input && typeof input === 'object' ? targetOf(input as Record<string, unknown>).replace(/\s+/g, ' ').trim() : '';
  if (!target) return short;
  return `${short} ${target.length > TARGET_LENGTH ? `${target.slice(0, TARGET_LENGTH - 1)}…` : target}`;
}

export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  return h ? `${h}:${two(m)}:${two(seconds % 60)}` : `${m}:${two(seconds % 60)}`;
}

export interface RunActivity {
  ticket: string;
  /** ISO start time of the run. */
  since: string;
  /** Output tokens of this run so far. */
  output: number;
  lastTool?: string;
}

export function runStatusLine(run: RunActivity, now: Date): string {
  const duration = formatDuration(now.getTime() - new Date(run.since).getTime());
  const last = run.lastTool ? `, zuletzt: ${run.lastTool}` : '';
  return `⏳ ${run.ticket} läuft seit ${duration}, ${run.output.toLocaleString('de-DE')} Output-Tokens${last}`;
}

/** The part of `process.stderr` the status line needs. */
export interface StatusLineOut {
  isTTY?: boolean;
  columns?: number;
  write(text: string): unknown;
}

export class StatusLine {
  private lines: string[] = [];
  /** Lines on the screen right now. */
  private drawn = 0;

  constructor(private readonly out: StatusLineOut) {}

  /** Shows these lines at the bottom in place of the ones before. */
  update(lines: string[]): void {
    this.clear();
    this.lines = lines;
    this.draw();
  }

  /** Other output: above the status lines. */
  print(write: () => void): void {
    this.clear();
    write();
    this.draw();
  }

  private clear(): void {
    if (!this.drawn) return;
    this.out.write(`\r\x1b[2K${'\x1b[1A\x1b[2K'.repeat(this.drawn - 1)}`);
    this.drawn = 0;
  }

  private draw(): void {
    if (!this.out.isTTY || !this.lines.length) return;
    // 📖 A wrapped line could not be cleared; the hourglass is two columns wide.
    const width = Math.max(10, (this.out.columns || 80) - 2);
    this.out.write(this.lines.map(l => l.length > width ? `${l.slice(0, width - 1)}…` : l).join('\n'));
    this.drawn = this.lines.length;
  }
}
