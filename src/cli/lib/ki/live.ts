/**
 * @file Live KI runs of a project (t129)
 * @description Answers the board's question "is the session marked „läuft“
 * really running?". The note stays in the ticket when `kandown ki` is killed,
 * so the board checks the processes before it lets a card glow.
 *
 * 📖 `script` true = the script itself runs. Then every „läuft“ is right: the
 * script corrects the note of a dead run by itself (recoverAborted), and there
 * is no gap between writing the note and writing the PID file. Without the
 * script only tickets whose own Claude process still lives count.
 *
 * @functions
 *  → processCommands: command lines of the given PIDs, one `ps` call
 *  → readKiLive: script and tickets with a living process
 *
 * @exports KiLive, processCommands, readKiLive
 * @see src/lib/ki-live.ts: the browser side
 */

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Instance } from './instance.js';
import { RunRegistry } from './run.js';
import { loadKiSettings } from './settings.js';
import { claudeProjectKey } from './types.js';

export interface KiLive {
  script: boolean;
  tickets: string[];
}

export function processCommands(pids: number[]): Map<number, string> {
  const commands = new Map<number, string>();
  const valid = pids.filter(pid => Number.isInteger(pid) && pid > 0);
  if (!valid.length) return commands;
  const r = spawnSync('ps', ['-p', valid.join(','), '-o', 'pid=,command='], { encoding: 'utf8' });
  for (const line of (r.stdout ?? '').split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(.*)$/);
    if (m) commands.set(Number(m[1]), m[2] ?? '');
  }
  return commands;
}

export function readKiLive(
  kandownDir: string,
  commandsOf: (pids: number[]) => Map<number, string> = processCommands,
  settings: { stateDir: string } = loadKiSettings(kandownDir),
): KiLive {
  const projectRoot = resolve(kandownDir, '..');
  const runs = new RunRegistry(settings.stateDir, claudeProjectKey(projectRoot)).all();
  const script = new Instance(settings.stateDir, projectRoot, {
    pid: -1,
    now: () => new Date(),
    isScriptAlive: () => false,
    sendStop: () => undefined,
    sleep: () => Promise.resolve(),
  }).read();
  const commands = commandsOf([...runs.map(r => r.pid), ...(script ? [script.pid] : [])]);
  // 📖 The command is checked too: after a restart of the Mac a PID can belong to another program.
  return {
    script: !!script && /\bki\b/.test(commands.get(script.pid) ?? ''),
    tickets: runs.filter(r => /claude/i.test(commands.get(r.pid) ?? '')).map(r => r.ticket),
  };
}
