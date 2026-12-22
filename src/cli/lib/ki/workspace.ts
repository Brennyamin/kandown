/**
 * @file Link "Open in Xcode" in the ticket (t124)
 * @description Which project files the open ticket can open, and opening one.
 * `.kandown/ki.json` names the file per repo, relative to the repo folder:
 *   { "key": "app", "path": ".", "open": "App/App.xcodeproj" }
 * A repo without "open" gets no link.
 *
 * 📖 The folder is looked up again on every click: the ticket's worktree
 * (`<worktreeRoot>/<repo>-<ticket>`, t107) while it exists, else the repo's
 * main folder (t124 Q.3 C). The browser only sends the repo key, never a path.
 *
 * @functions
 *  → ticketProjects    — the project files of a ticket, one per repo with "open"
 *  → openTicketProject — opens one with its usual program
 * @exports TicketProject, ticketProjects, openTicketProject
 */

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { taskElements } from '../../../lib/elements.js';
import type { ProjectLink } from '../../../lib/project-link.js';
import { openAttachment } from '../attachments-server.js';
import { findTaskPath, readTask } from '../board-reader.js';
import { loadKiSettings, reposForElements } from './settings.js';

export interface TicketProject extends ProjectLink {
  /** Absolute path of the project file; stays in the daemon. */
  file: string;
}

export function ticketProjects(kandownDir: string, id: string, home = homedir()): TicketProject[] {
  if (!findTaskPath(kandownDir, id)) return [];
  const settings = loadKiSettings(kandownDir, home);
  const elements = taskElements(readTask(kandownDir, id).frontmatter.element);
  return reposForElements(settings.repos, elements).flatMap(repo => {
    if (!repo.open) return [];
    const worktree = join(settings.worktreeRoot, `${repo.key}-${id}`);
    const folder = existsSync(worktree) ? worktree : repo.path;
    const file = join(folder, repo.open);
    // 📖 "open" must name something inside the repo folder.
    const inside = relative(folder, file);
    if (!inside || inside.startsWith('..') || isAbsolute(inside)) return [];
    return [{ key: repo.key, name: repo.open.replace(/\/+$/, '').split('/').pop() ?? repo.open, file }];
  });
}

/** 📖 KANDOWN_NO_OPEN: tests check the route without starting programs. */
export function openTicketProject(project: TicketProject): void {
  if (!existsSync(project.file)) throw new Error(`Not found: ${project.file}`);
  if (process.env.KANDOWN_NO_OPEN !== '1') openAttachment(project.file);
}
