/**
 * @file The two counts and the € amount of a ticket (t126)
 * @description DODs and questions are counted apart everywhere a ticket shows
 * a number, on cards and list rows each with its own bar. The € amount is "used / limit": the same sum as in the Sessions
 * table, and the limit the KI script checks (the ticket's own one, otherwise
 * the general one of ki.json). Tickets without KI run and without own limit
 * show no amount.
 *
 * @functions
 *  → showsEur: has the ticket an amount to show
 *  → EurBadge: used € / limit, red from the limit on
 *  → CountBars: one bar with its number for the DODs, one for the questions
 *  → ChecklistCounts: "DOD 3/5 · Q 1/2" as text
 * @exports showsEur, EurBadge, CountBars, ChecklistCounts
 */

import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { formatEuro, parseEurLimit, shownEur, usedEur } from '../lib/ki-limit';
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
  // 📖 Amount and mark ("≥", "≈") as in the Sessions table; red follows the script's own check.
  const { eur, mark } = shownEur(sessions, eurPerUsd);
  return (
    <span
      data-task-eur
      className={`font-mono text-[11px] leading-none tabular-nums whitespace-nowrap ${used >= limit ? 'font-semibold text-red-600 dark:text-red-400' : 'text-fg-muted'} ${className}`}
      title={t('card.eurUsed', 'Used by KI runs / limit of this ticket')}
    >
      {mark ? `${mark} ` : ''}{formatEuro(eur, language)} / {formatEuro(limit, language)}
    </span>
  );
}

function CountBar({ kind, label, count, className }: { kind: 'dods' | 'questions'; label: string; count: TaskProgress | null; className: string }) {
  const done = count?.done ?? 0;
  const total = count?.total ?? 0;
  const color = total > 0 && done === total ? '#22c55e' : kind === 'dods' ? '#737078' : '#3b82f6';
  return (
    <div data-count-bar={kind} data-count-empty={total === 0 || undefined} className="contents">
      {total === 0 ? (
        // 📖 None of the kind: the bar is only hinted at.
        <div className={`${className} rounded-full border border-dashed border-black/20 dark:border-white/25`} />
      ) : (
        <div className={`${className} overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.1]`}>
          <div
            data-count-fill
            className="h-full rounded-full transition-[width] duration-300 ease-out"
            style={{ width: `${Math.round((done / total) * 100)}%`, backgroundColor: color }}
          />
        </div>
      )}
      <span className={`font-mono text-[11px] leading-none tabular-nums whitespace-nowrap ${total === 0 ? 'text-fg-faint' : 'text-fg-muted'}`}>
        {label} {done}/{total}
      </span>
    </div>
  );
}

/** 📖 t126: always both bars, so every ticket reads the same; `row` puts them side by side for the list. */
export function CountBars({ progress, questions, row = false }: { progress: TaskProgress | null; questions: TaskProgress | null; row?: boolean }) {
  const name = useStore(s => s.config.ui.checklistLabel === 'dod') ? 'DOD' : 'Subtasks';
  const bar = row ? 'h-[5px] w-8' : 'h-[6px] w-full';
  return (
    <div data-count-bars className={row ? 'inline-flex items-center gap-1.5 flex-none' : 'grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1'}>
      <CountBar kind="dods" label={name} count={progress} className={bar} />
      <CountBar kind="questions" label="Q" count={questions} className={bar} />
    </div>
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
