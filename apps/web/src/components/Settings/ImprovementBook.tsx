import { useState } from 'react';
import { MarkdownPreview } from '../Shared/MarkdownPreview';
import { useDashboard } from '../../hooks/useProjects';
import {
  useImprovementBook, useDoctorRuns, useDoctorCursors, useRunDoctorCheck,
  useUpdateBookEntry, usePromoteBookEntry,
  type BookEntry, type BookSeverity, type DoctorRun,
} from '../../hooks/useImprovementBook';

const SEVERITY_STYLE: Record<BookSeverity, string> = {
  critical: 'bg-red-500/15 text-red-300 border-red-500/30',
  high: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  medium: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  low: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  info: 'bg-gray-500/15 text-gray-400 border-gray-600/30',
};

const STATUS_FILTERS = [
  { key: 'open', label: 'Open' },
  { key: 'acknowledged', label: 'Acknowledged' },
  { key: 'actioned', label: 'Actioned' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'dismissed', label: 'Dismissed' },
  { key: 'all', label: 'All' },
];

const RUN_STATUS_STYLE: Record<string, string> = {
  complete: 'text-emerald-400',
  error: 'text-red-400',
  queued: 'text-amber-400',
  scanning: 'text-amber-400',
  analyzing: 'text-amber-400',
};

function timeAgo(iso?: string | null): string {
  if (!iso) return 'never';
  const then = new Date(String(iso).replace(' ', 'T') + (iso.endsWith('Z') ? '' : 'Z')).getTime();
  const mins = Math.round((Date.now() - then) / 60000);
  if (!Number.isFinite(mins)) return 'unknown';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (mins < 1440) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
}

export function ImprovementBook() {
  const [filter, setFilter] = useState('open');
  const [expanded, setExpanded] = useState<string | null>(null);
  const { data: book, isLoading } = useImprovementBook(filter);
  const { data: runs } = useDoctorRuns(5);
  const { data: cursors } = useDoctorCursors();
  const { data: dashboardData } = useDashboard();
  const runDoctor = useRunDoctorCheck();

  const lastRun = book?.last_run;
  const running = !!lastRun && ['queued', 'scanning', 'analyzing'].includes(lastRun.status);
  const chapters = book?.chapters || [];
  const populated = chapters.filter(ch => ch.entries.length > 0);

  return (
    <div className="space-y-6">
      {/* What this is — the book is unusual enough to need explaining in place. */}
      <div>
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-lg font-semibold text-white">Platform Improvement Book</h2>
            <p className="text-sm text-gray-400 mt-1 max-w-2xl">
              A book marshal writes about itself. Every day the <strong className="text-gray-300">doctor agent</strong> checks
              each board agent's health, reads the platform's own error logs and LLM outputs, and files what it
              learns here as durable, evidenced findings. Nothing is written by hand — the book is generated
              entirely from how the platform actually behaves as you use it.
            </p>
          </div>
          <button
            onClick={() => runDoctor.mutate()}
            disabled={runDoctor.isPending || running}
            className="shrink-0 px-3 py-2 rounded-lg text-sm font-medium bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white transition-colors"
          >
            {running ? 'Doctor running…' : runDoctor.isPending ? 'Starting…' : 'Run doctor now'}
          </button>
        </div>
        <p className="text-xs text-gray-600 mt-3 max-w-2xl">
          The doctor tracks exactly which log records and LLM outputs it has already read, so each day it only
          analyses what is new — it never reviews the same material twice. A recurring problem folds into its
          existing entry as another occurrence rather than becoming a duplicate.
        </p>
      </div>

      {/* Doctor status */}
      <div className="bg-gray-900 border border-gray-800 rounded-lg p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-medium text-gray-300">Doctor</h3>
          <span className="text-xs text-gray-600">Runs daily at 06:00</span>
        </div>
        {!lastRun ? (
          <p className="text-sm text-gray-500">
            The doctor has not run yet. It runs automatically each morning, or start it now to write the first pages.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
              <Stat label="Last run" value={timeAgo(lastRun.started_at)} sub={lastRun.status} subClass={RUN_STATUS_STYLE[lastRun.status] || 'text-gray-500'} />
              <Stat label="Agents checked" value={String(lastRun.agents_checked)} sub={lastRun.agents_unhealthy > 0 ? `${lastRun.agents_unhealthy} unhealthy` : 'all nominal'} subClass={lastRun.agents_unhealthy > 0 ? 'text-amber-400' : 'text-emerald-400'} />
              <Stat label="Records read" value={String(lastRun.records_scanned)} sub="new since last run" />
              <Stat label="Entries" value={String(book?.total_entries ?? 0)} sub={`${lastRun.entries_created} new, ${lastRun.entries_updated} updated`} />
            </div>
            {lastRun.summary_md && (
              <div className="text-sm text-gray-400 border-l-2 border-gray-700 pl-3">
                <MarkdownPreview content={lastRun.summary_md} />
              </div>
            )}
            {lastRun.error && (
              <p className="text-sm text-red-400 mt-2">Last run failed: {lastRun.error}</p>
            )}
          </>
        )}
      </div>

      {/* Filters */}
      <div className="flex gap-1 flex-wrap">
        {STATUS_FILTERS.map(f => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              filter === f.key ? 'bg-gray-800 text-white' : 'text-gray-500 hover:text-gray-300 hover:bg-gray-800/50'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Chapters */}
      {isLoading ? (
        <p className="text-sm text-gray-500">Loading the book…</p>
      ) : populated.length === 0 ? (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-8 text-center">
          <p className="text-sm text-gray-400">
            {filter === 'open' ? 'No open findings.' : `No ${filter} findings.`}
          </p>
          <p className="text-xs text-gray-600 mt-1">
            {filter === 'open'
              ? 'Either the doctor has not run yet, or it found nothing worth writing — an empty book beats a padded one.'
              : 'Try a different filter.'}
          </p>
        </div>
      ) : (
        populated.map(chapter => (
          <div key={chapter.id}>
            <div className="flex items-baseline gap-2 mb-2">
              <h3 className="text-sm font-semibold text-white">{chapter.title}</h3>
              <span className="text-xs text-gray-600">{chapter.entries.length}</span>
            </div>
            {chapter.description && <p className="text-xs text-gray-600 mb-3">{chapter.description}</p>}
            <div className="space-y-2">
              {chapter.entries.map(entry => (
                <EntryCard
                  key={entry.id}
                  entry={entry}
                  expanded={expanded === entry.id}
                  onToggle={() => setExpanded(expanded === entry.id ? null : entry.id)}
                  projects={dashboardData?.projects || []}
                />
              ))}
            </div>
          </div>
        ))
      )}

      {/* Reading ledger — makes the "never read twice" tracking visible */}
      {(cursors?.length ?? 0) > 0 && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-4">
          <h3 className="text-sm font-medium text-gray-300 mb-1">Reading ledger</h3>
          <p className="text-xs text-gray-600 mb-3">
            What the doctor has already read. Records counted here are never analysed again.
          </p>
          <div className="space-y-1">
            {cursors!.map(cur => (
              <div key={cur.source} className="flex items-center justify-between text-xs py-1">
                <code className="text-gray-400">{cur.source}</code>
                <span className="text-gray-600">
                  {cur.seen_count} read · up to {timeAgo(cur.last_seen_at)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Run history */}
      {(runs?.length ?? 0) > 0 && (
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-4">
          <h3 className="text-sm font-medium text-gray-300 mb-3">Recent doctor runs</h3>
          <div className="space-y-1">
            {runs!.map((run: DoctorRun) => (
              <div key={run.id} className="flex items-center justify-between text-xs py-1">
                <span className="text-gray-500">
                  {timeAgo(run.started_at)} · {run.trigger}
                </span>
                <span className={RUN_STATUS_STYLE[run.status] || 'text-gray-500'}>
                  {run.status === 'complete'
                    ? `${run.findings_count} finding${run.findings_count === 1 ? '' : 's'} · ${run.records_scanned} records`
                    : run.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, sub, subClass }: { label: string; value: string; sub?: string; subClass?: string }) {
  return (
    <div>
      <div className="text-xs text-gray-600">{label}</div>
      <div className="text-lg font-semibold text-white leading-tight">{value}</div>
      {sub && <div className={`text-xs ${subClass || 'text-gray-600'}`}>{sub}</div>}
    </div>
  );
}

function EntryCard({ entry, expanded, onToggle, projects }: {
  entry: BookEntry;
  expanded: boolean;
  onToggle: () => void;
  projects: any[];
}) {
  const [promoteTo, setPromoteTo] = useState('');
  const updateEntry = useUpdateBookEntry();
  const promote = usePromoteBookEntry();

  const evidence: any[] = (() => {
    if (!entry.evidence) return [];
    try {
      const parsed = JSON.parse(entry.evidence);
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  })();

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-lg overflow-hidden">
      <button onClick={onToggle} className="w-full text-left p-3 hover:bg-gray-800/40 transition-colors">
        <div className="flex items-start gap-2">
          <span className={`shrink-0 px-1.5 py-0.5 rounded border text-[10px] font-medium uppercase ${SEVERITY_STYLE[entry.severity]}`}>
            {entry.severity}
          </span>
          <span className="flex-1 text-sm text-gray-200 leading-snug">{entry.title}</span>
          {entry.occurrences > 1 && (
            <span className="shrink-0 text-[10px] text-gray-500" title={`Seen on ${entry.occurrences} separate doctor runs`}>
              ×{entry.occurrences}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 mt-1 pl-1 text-[11px] text-gray-600">
          <span>{entry.status}</span>
          <span>·</span>
          <span>last seen {timeAgo(entry.last_seen_at)}</span>
          {entry.task_id && <><span>·</span><span className="text-emerald-500">task created</span></>}
        </div>
      </button>

      {expanded && (
        <div className="px-3 pb-3 space-y-3 border-t border-gray-800 pt-3">
          <div className="text-sm text-gray-300">
            <MarkdownPreview content={entry.body_md} />
          </div>

          {entry.recommendation_md && (
            <div>
              <div className="text-xs font-medium text-gray-500 mb-1">Recommendation</div>
              <div className="text-sm text-gray-300 border-l-2 border-indigo-500/40 pl-3">
                <MarkdownPreview content={entry.recommendation_md} />
              </div>
            </div>
          )}

          {evidence.length > 0 && (
            <div>
              <div className="text-xs font-medium text-gray-500 mb-1">Evidence</div>
              <div className="space-y-1">
                {evidence.map((ev, i) => (
                  <div key={i} className="text-[11px] text-gray-500 bg-gray-950 rounded p-2 border border-gray-800">
                    <code className="text-gray-400">{ev.source}</code>
                    {ev.record_id && <span className="text-gray-700"> · {String(ev.record_id).substring(0, 12)}</span>}
                    {ev.excerpt && <div className="mt-1 text-gray-500 font-mono break-words">{ev.excerpt}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Triage — the book exists to close the loop back into real work. */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {(['acknowledged', 'resolved', 'dismissed'] as const)
              .filter(s => s !== entry.status)
              .map(s => (
                <button
                  key={s}
                  onClick={() => updateEntry.mutate({ id: entry.id, data: { status: s } })}
                  disabled={updateEntry.isPending}
                  className="px-2.5 py-1 rounded text-xs bg-gray-800 hover:bg-gray-700 text-gray-300 disabled:opacity-50 transition-colors"
                >
                  Mark {s}
                </button>
              ))}

            {!entry.task_id && (
              <div className="flex items-center gap-1 ml-auto">
                <select
                  value={promoteTo}
                  onChange={e => setPromoteTo(e.target.value)}
                  className="bg-gray-950 border border-gray-800 rounded px-2 py-1 text-xs text-gray-300"
                >
                  <option value="">Create task in…</option>
                  {projects.map((p: any) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
                <button
                  onClick={() => promoteTo && promote.mutate({ id: entry.id, project_id: promoteTo })}
                  disabled={!promoteTo || promote.isPending}
                  className="px-2.5 py-1 rounded text-xs bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {promote.isPending ? 'Creating…' : 'Create task'}
                </button>
              </div>
            )}
          </div>
          {promote.isError && (
            <p className="text-xs text-red-400">{(promote.error as any)?.message || 'Failed to create task'}</p>
          )}
        </div>
      )}
    </div>
  );
}
