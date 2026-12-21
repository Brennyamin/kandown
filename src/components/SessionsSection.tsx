/**
 * @file Sessions of the open task (t102, t107)
 * @description The section between attachments and report: one row per KI
 * session (oldest first), all twelve columns side by side (t102 Q.11 B), and
 * a sum row. When the task window is too narrow, the table scrolls sideways.
 * A session paused by the usage limit is tinted like in the t107 example
 * (t107-sessions-pausiert.png). Read-only: the KI script writes the records
 * (src/lib/sessions.ts, src/cli/lib/ki/session-log.ts). Hidden when the task
 * has no sessions.
 *
 * @functions
 *  → SessionsSection — table with sum row
 * @exports SessionsSection
 */

import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { formatModelName, formatTokenCount, parseSessions, parseTokenLimit, sumSessions } from '../lib/sessions';

interface SessionsSectionProps {
  /** The `sessions` frontmatter value. */
  value: unknown;
  /** The `token_limit` frontmatter value (t107 Q.20 A). */
  limit?: unknown;
  /** Writes the new own limit; undefined = general limit. Without it the field is read-only. */
  onLimitChange?: (limit: number | undefined) => void;
}

/** 📖 t107 Q.20 A: own output-token limit of the ticket, above the table; empty = general limit of the script. */
function TokenLimitField({ limit, onLimitChange }: { limit: number | undefined; onLimitChange?: (limit: number | undefined) => void }) {
  const [text, setText] = useState(limit !== undefined ? String(limit) : '');
  useEffect(() => { setText(limit !== undefined ? String(limit) : ''); }, [limit]);
  const commit = () => {
    const next = parseTokenLimit(text);
    if (next !== limit) onLimitChange?.(next);
    setText(next !== undefined ? String(next) : '');
  };
  return (
    <label data-session-limit className="mb-2 flex items-center gap-2 text-[12px] text-fg-muted">
      Token limit (output)
      <input
        type="text"
        inputMode="numeric"
        value={text}
        readOnly={!onLimitChange}
        placeholder="general limit"
        onChange={event => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={event => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur(); }}
        className="w-28 rounded border border-border bg-bg-2 px-2 py-1 text-[12px] text-fg tabular-nums"
      />
    </label>
  );
}

function formatWhen(iso: string, language: string): string {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(language, {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(date);
}

function formatEuro(value: number | undefined, language: string): string {
  if (value === undefined) return '–';
  return new Intl.NumberFormat(language, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2 }).format(value);
}

export function SessionsSection({ value, limit, onLimitChange }: SessionsSectionProps) {
  const { t, i18n } = useTranslation();
  const sessions = parseSessions(value);
  if (sessions.length === 0) return null;
  const language = i18n.language || 'en';
  const totals = sumSessions(sessions);
  const tokens = (n: number) => formatTokenCount(n, language);
  const cell = 'px-2 py-1.5 whitespace-nowrap';
  const num = `${cell} text-right tabular-nums`;

  return (
    <div data-task-section="sessions" className="scroll-mt-3">
      <div className="mb-2 flex items-center gap-2">
        <div className="text-[12px] font-semibold uppercase tracking-wider text-fg-muted">
          {t('sessions.title', 'Sessions')}
        </div>
        <span className="font-mono text-[11px] text-fg-muted tabular-nums">{sessions.length}</span>
      </div>
      <TokenLimitField limit={parseTokenLimit(limit)} onLimitChange={onLimitChange} />
      <div className="overflow-x-auto" data-sessions-scroll>
        <table className="min-w-full border-collapse text-[12.5px] text-fg" data-sessions-table>
          <thead>
            <tr className="bg-bg-2 text-left text-[11.5px] font-semibold text-fg-muted">
              <th className={cell}>{t('sessions.session', 'Session')}</th>
              <th className={cell}>{t('sessions.last', 'Last worked')}</th>
              <th className={`${cell} text-right`}>{t('sessions.history', 'History')}</th>
              <th className={`${cell} text-right`}>{t('sessions.input', 'Input')}</th>
              <th className={`${cell} text-right`}>{t('sessions.cacheWrite', 'Cache write')}</th>
              <th className={`${cell} text-right`}>{t('sessions.cacheRead', 'Cache read')}</th>
              <th className={`${cell} text-right`}>{t('sessions.output', 'Output')}</th>
              <th className={cell}>{t('sessions.model', 'Model')}</th>
              <th className={cell}>{t('sessions.effort', 'Effort')}</th>
              <th className={cell}>{t('sessions.source', 'Source')}</th>
              <th className={`${cell} text-right`}>€</th>
              <th className={cell}>{t('sessions.note', 'Note')}</th>
            </tr>
          </thead>
          <tbody>
            {sessions.map(s => {
              const paused = (s.note ?? '').startsWith('pausiert');
              return (
                <tr
                  key={s.id}
                  data-session={s.id}
                  data-session-paused={paused || undefined}
                  className={`border-b border-border ${paused ? 'bg-amber-500/10' : ''}`}
                >
                  <td className={`${cell} font-mono`} title={s.id}>{s.id.slice(0, 4)}…</td>
                  <td className={cell}>{formatWhen(s.last, language)}</td>
                  <td className={num}>{s.kb !== undefined ? `${s.kb} kB` : ''}</td>
                  <td className={num}>{tokens(s.input)}</td>
                  <td className={num}>{tokens(s.cacheWrite)}</td>
                  <td className={num}>{tokens(s.cacheRead)}</td>
                  <td className={num}>{tokens(s.output)}</td>
                  <td className={cell} title={s.model}>{formatModelName(s.model)}</td>
                  <td className={cell}>{s.effort ?? ''}</td>
                  <td className={cell}>{s.source ?? ''}</td>
                  <td className={num}>{formatEuro(s.eur, language)}</td>
                  <td className={`${cell} ${paused ? 'font-semibold text-amber-700 dark:text-amber-400' : ''}`}>{s.note ?? ''}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr data-sessions-total className="border-t-2 border-border font-semibold">
              <td className={cell}>{t('sessions.total', 'Total')}</td>
              <td className={cell} />
              <td className={num}>{`${totals.kb} kB`}</td>
              <td className={num}>{tokens(totals.input)}</td>
              <td className={num}>{tokens(totals.cacheWrite)}</td>
              <td className={num}>{tokens(totals.cacheRead)}</td>
              <td className={num}>{parseTokenLimit(limit) !== undefined ? `${tokens(totals.output)} of ${tokens(parseTokenLimit(limit)!)}` : tokens(totals.output)}</td>
              <td className={cell} />
              <td className={cell} />
              <td className={cell} />
              <td className={num}>{formatEuro(totals.eur, language)}</td>
              <td className={cell} />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
