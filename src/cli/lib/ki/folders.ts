/**
 * @file Arbeitsordner (building block 5 of `kandown ki`, t107)
 * @description
 *  - In Progress: one git worktree per repo of the ticket (Q.2, Q.9 A, Q.16 A),
 *    branch = ticket id, rebased on the main branch before every run.
 *  - Other checked columns: one shared reading folder per repo on the main
 *    branch, reset before every run (Q.19 A).
 *  - The AI's memory of every folder is linked to the project's memory (Q.17 A).
 *  - Done/archived: worktree and merged branch away; back in Backlog: only the worktree (Q.9 A).
 * Writes nothing into tickets.
 *
 * @exports Folders
 */

import { existsSync, lstatSync, mkdirSync, readdirSync, rmdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { reposForElements, type KiRepo, type KiSettings } from './settings.js';
import { claudeProjectKey, type KiDeps, type KiFolder, type KiTask } from './types.js';

export class Folders {
  constructor(
    readonly projectRoot: string,
    readonly settings: KiSettings,
    readonly deps: Pick<KiDeps, 'git' | 'log'>,
  ) {}

  worktreePath(repo: KiRepo, id: string): string {
    return join(this.settings.worktreeRoot, `${repo.key}-${id}`);
  }

  private gitIdentity(): string[] {
    const args: string[] = [];
    if (this.settings.gitName) args.push('-c', `user.name=${this.settings.gitName}`);
    if (this.settings.gitEmail) args.push('-c', `user.email=${this.settings.gitEmail}`);
    return args;
  }

  /** t107 Q.17 A: the folder's memory points to the project's memory folder. */
  linkMemory(folder: string): void {
    const projects = this.settings.claudeProjectsDir;
    const target = join(projects, claudeProjectKey(this.projectRoot), 'memory');
    const link = join(projects, claudeProjectKey(folder), 'memory');
    if (!existsSync(target)) mkdirSync(target, { recursive: true });
    let stat: ReturnType<typeof lstatSync> | null = null;
    try { stat = lstatSync(link); } catch { stat = null; }
    if (stat?.isSymbolicLink()) return;
    if (stat?.isDirectory()) {
      if (readdirSync(link).length > 0) {
        this.deps.log(`Gedächtnis von ${folder} hat eigene Notizen; nicht verknüpft`);
        return;
      }
      rmdirSync(link);
    }
    mkdirSync(join(projects, claudeProjectKey(folder)), { recursive: true });
    symlinkSync(target, link);
  }

  /**
   * The folders of a run: worktrees in the active column, reading folders elsewhere. Throws when one cannot be created.
   * `slot` is the number of the run among the runs at the same time (t107 Q.31); each has its own reading folder.
   */
  prepare(task: KiTask, active: boolean, slot = 1): KiFolder[] {
    return active ? this.prepareWorktrees(task) : this.prepareReadFolders(task, slot);
  }

  /** Worktree per repo, created on first use and rebased before every run. */
  prepareWorktrees(task: KiTask): KiFolder[] {
    const out: KiFolder[] = [];
    for (const repo of reposForElements(this.settings.repos, task.elements)) {
      const path = this.worktreePath(repo, task.id);
      if (!existsSync(path)) {
        mkdirSync(this.settings.worktreeRoot, { recursive: true });
        const branchExists = this.deps.git(['rev-parse', '--verify', '--quiet', `refs/heads/${task.id}`], repo.path).status === 0;
        const add = this.deps.git(
          branchExists ? ['worktree', 'add', path, task.id] : ['worktree', 'add', '-b', task.id, path, repo.mainBranch],
          repo.path,
        );
        if (add.status !== 0) {
          throw new Error(`Ordner ${repo.key}-${task.id} nicht angelegt: ${(add.stderr || add.stdout).trim().split('\n')[0]}`);
        }
        this.deps.log(`${task.id}: Ordner ${path} angelegt (Zweig ${task.id})`);
      }
      const rebase = this.deps.git([...this.gitIdentity(), 'rebase', '--autostash', repo.mainBranch], path);
      this.linkMemory(path);
      out.push({ key: repo.key, path, mainBranch: repo.mainBranch, conflict: rebase.status !== 0 });
    }
    return out;
  }

  /**
   * t107 Q.19 A: one reading folder per repo on the main branch, e.g. ki/beatcut-main; changes are dropped before every run.
   * A second run at the same time reads in ki/beatcut-main-2 and so on (t107 Q.31), so one run never resets the folder of another.
   */
  prepareReadFolders(task: KiTask, slot = 1): KiFolder[] {
    const out: KiFolder[] = [];
    for (const repo of reposForElements(this.settings.repos, task.elements)) {
      const name = slot > 1 ? `${repo.key}-main-${slot}` : `${repo.key}-main`;
      const path = join(this.settings.worktreeRoot, name);
      if (!existsSync(path)) {
        mkdirSync(this.settings.worktreeRoot, { recursive: true });
        const add = this.deps.git(['worktree', 'add', '--detach', path, repo.mainBranch], repo.path);
        if (add.status !== 0) {
          throw new Error(`Lese-Ordner ${name} nicht angelegt: ${(add.stderr || add.stdout).trim().split('\n')[0]}`);
        }
      } else {
        this.deps.git(['reset', '--hard', '-q'], path);
        this.deps.git(['clean', '-fdq'], path);
        this.deps.git(['checkout', '--detach', '--force', '-q', repo.mainBranch], path);
      }
      this.linkMemory(path);
      out.push({ key: repo.key, path, mainBranch: repo.mainBranch, conflict: false, readOnly: true });
    }
    return out;
  }

  /** Q.9 A: Done or archived → worktree and merged branch away; back in Backlog → only the worktree. */
  cleanup(tasks: KiTask[], roleOf: (column: string) => string | undefined): void {
    if (!existsSync(this.settings.worktreeRoot)) return;
    const entries = readdirSync(this.settings.worktreeRoot);
    for (const repo of this.settings.repos) {
      const pattern = new RegExp(`^${repo.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(t\\d+)$`);
      for (const entry of entries) {
        const m = entry.match(pattern);
        if (!m) continue;
        const task = tasks.find(t => t.id === m[1]);
        if (!task) continue;
        const role = roleOf(task.status);
        const done = task.archived || role === 'terminal';
        if (!done && role !== 'backlog') continue;
        const path = join(this.settings.worktreeRoot, entry);
        const removed = this.deps.git(['worktree', 'remove', path], repo.path);
        if (removed.status !== 0) {
          this.deps.log(`${task.id}: Ordner ${path} nicht gelöscht (nicht committete Änderungen?)`);
          continue;
        }
        this.deps.log(`${task.id}: Ordner ${path} gelöscht`);
        if (done) {
          const branch = this.deps.git(['branch', '-d', task.id], repo.path);
          this.deps.log(branch.status === 0
            ? `${task.id}: Zweig ${task.id} in ${repo.key} gelöscht`
            : `${task.id}: Zweig ${task.id} in ${repo.key} bleibt (noch nicht im Hauptzweig)`);
        }
      }
    }
  }
}
