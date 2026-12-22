/**
 * @file The two counts and the € amount of a ticket (t126)
 * @description DODs and questions are counted apart everywhere a ticket shows
 * a number. The € amount is "used / limit": the same sum as in the Sessions
 * table, and the limit the KI script checks (the ticket's own one, otherwise
 * the general one of ki.json). Tickets without KI run and without own limit
 * show no amount.
 *
 * @functions
 *  → showsEur: has the ticket an amount to show
 *  → EurBadge: used € / limit, red from the limit on
 *  → ChecklistCounts: "DOD 3/5 · Q 1/2" as text
 * @exports showsEur, EurBadge, ChecklistCounts
 */

import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { formatEuro, parseEurLimit, usedEur } from '../lib/ki-limit';
import { parseSessions } from '../lib/sessions';
import { useStore } from '../lib/store';
import type { TaskProgress } from '../lib/types';
import { loadGeneralEurLimit, useGeneralEurLimit } from '../lib/general-eur-limit';

/** A KI run or an own limit: there is an amount to show. */
export function showsEur(frontmatter: Record<string, unknown>): boolean {
  return parseSessions(frontmatter.sessions).length > 0 || parseEurLimit(frontmatter.eur_limit) !== undefined;
}

export function EurBadge({ frontmatter, className = '' }: { frontmatter: Record<string, unknown>; className?: string }) {
  const { t, i18n } = useTranslation();
  const eurPerUsd = useStore(s => s.config.agent?.eurPerUsd);
  const general = useGeneralEurLimit(s => s.eur);
  const sessions = parseSessions(frontmatter.sessions);
  const own = parseEurLimit(frontmatter.eur_limit);
  const shown = showsEur(frontmatter);
  useEffect(() => { if (shown) void loadGeneralEurLimit(); }, [shown]);
  if (!shown) return null;
  const language = i18n.language || 'en';
  const used = usedEur(sessions, eurPerUsd);
  const limit = own ?? general;
  // 📖 "≈" as in the Sessions table: a session written without a € amount.
  const estimated = sessions.some(s => s.eur === undefined);
  return (
    <span
      data-task-eur
      className={`font-mono text-[11px] leading-none tabular-nums whitespace-nowrap ${used >= limit ? 'font-semibold text-red-600 dark:text-red-400' : 'text-fg-muted'} ${className}`}
      title={t('card.eurUsed', 'Used by KI runs / limit of this ticket')}
    >
      {estimated ? '≈ ' : ''}{formatEuro(used, language)} / {formatEuro(limit, language)}
    </span>
  );
}

export function ChecklistCounts({ progress, questions }: { progress: TaskProgress | null; questions: TaskProgress | null }) {
  const { t } = useTranslation();
  const name = useStore(s => s.config.ui.checklistLabel === 'dod') ? 'DOD' : 'Subtasks';
  const parts = [
    ...(progress ? [`${name} ${progress.done}/${progress.total}`] : []),
    ...(questions ? [`Q ${questions.done}/${questions.total}`] : []),
  ];
  return <span data-checklist-counts>{parts.join(' · ')}</span>;
}
