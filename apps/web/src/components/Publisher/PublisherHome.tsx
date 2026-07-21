// Publisher mode landing (/publisher): "Is the world hearing about what's
// live?" Next scheduled publish/launch step across all GrowthTracks, then the
// tracks themselves. Products without a track get a create CTA.

import { useMemo, useState } from 'react';
import {
  useGrowthTracks, useCreateGrowthTrack, usePublisherNextUp,
} from '../../hooks/useCeoPublisher';
import { useDashboard } from '../../hooks/useProjects';
import { GrowthTrackView } from './GrowthTrackView';

export function PublisherHome() {
  const { data: tracks = [], isLoading } = useGrowthTracks();
  const { data: nextUp } = usePublisherNextUp();
  const { data: dashboardData } = useDashboard();
  const createTrack = useCreateGrowthTrack();
  const [openProject, setOpenProject] = useState<{ id: string; name: string } | null>(null);

  const trackless = useMemo(() => {
    const tracked = new Set((tracks as any[]).map((t) => t.project_id));
    return ((dashboardData?.projects as any[]) || [])
      .filter((p) => ['building', 'launched'].includes(p.status) && !p.archived_at && !tracked.has(p.id));
  }, [tracks, dashboardData]);

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Next up */}
      <div className="bg-gray-900/70 backdrop-blur border border-gray-800 rounded-2xl p-4 sm:p-5">
        <div className="flex items-center gap-2.5 mb-3">
          <span className="w-8 h-8 rounded-xl flex items-center justify-center text-[15px]" style={{ background: 'var(--mode-accent-soft)' }}>📣</span>
          <h2 className="text-[15px] font-semibold text-gray-100 tracking-tight">Next up</h2>
        </div>
        {(nextUp?.next_content || []).length === 0 && (nextUp?.next_steps || []).length === 0 ? (
          <p className="text-[12px] text-gray-600">
            Nothing scheduled and no pending launch steps — the world hears nothing this week. Draft something below.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {(nextUp?.next_content || []).map((c: any) => (
              <li key={c.id} className="flex items-center gap-2.5 text-[13px]">
                <span className="text-[10px] font-medium text-teal-300 border border-teal-500/40 bg-teal-500/10 rounded px-1.5 py-0.5 w-16 text-center flex-shrink-0">publish</span>
                <span className="text-gray-200 flex-1 truncate">{c.project_icon} {c.title}</span>
                <span className="text-[11px] text-gray-500 flex-shrink-0">{(c.scheduled_for || '').slice(0, 10)}{c.channel ? ` · ${c.channel}` : ''}</span>
              </li>
            ))}
            {(nextUp?.next_steps || []).map((s: any) => (
              <li key={s.track_id} className="flex items-center gap-2.5 text-[13px]">
                <span className="text-[10px] font-medium text-amber-300 border border-amber-500/40 bg-amber-500/10 rounded px-1.5 py-0.5 w-16 text-center flex-shrink-0">launch</span>
                <span className="text-gray-200 flex-1 truncate">{s.project_icon} {s.project_name}: {s.step?.title}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Growth tracks */}
      <div className="space-y-3">
        <h2 className="text-[15px] font-semibold text-gray-100">Growth tracks</h2>
        {isLoading ? (
          <p className="text-xs text-gray-500 animate-pulse">Loading tracks…</p>
        ) : (
          <>
            {(tracks as any[]).map((t) => (
              <div key={t.id} className="rounded-2xl border border-gray-800 bg-gray-900/70 p-4">
                <button
                  className="w-full flex items-center gap-3 text-left"
                  onClick={() => setOpenProject(openProject?.id === t.project_id ? null : { id: t.project_id, name: t.project_name })}
                >
                  <span className="text-[14px] font-semibold text-white flex-1 truncate">{t.project_icon} {t.project_name}</span>
                  <span className="text-[11px] text-gray-500">{t.scheduled_count} scheduled · {t.published_7d} published 7d · {t.partner_count} partner{t.partner_count === 1 ? '' : 's'}</span>
                  <span className="text-gray-600">{openProject?.id === t.project_id ? '▾' : '▸'}</span>
                </button>
                {openProject?.id === t.project_id && (
                  <div className="mt-4">
                    <GrowthTrackView projectId={t.project_id} projectName={t.project_name} />
                  </div>
                )}
              </div>
            ))}
            {(tracks as any[]).length === 0 && (
              <p className="text-[12px] text-gray-600">No growth tracks yet — start one for a live product below.</p>
            )}
          </>
        )}

        {trackless.length > 0 && (
          <div className="rounded-2xl border border-dashed border-gray-800 p-4">
            <p className="text-[11px] text-gray-500 mb-2">Live products without a growth track:</p>
            <div className="flex flex-wrap gap-2">
              {trackless.map((p: any) => (
                <button
                  key={p.id}
                  onClick={() => createTrack.mutate(p.id)}
                  disabled={createTrack.isPending}
                  className="text-[12px] rounded-lg px-3 py-1.5 border border-gray-700 text-gray-300 hover:text-white hover:border-gray-500 transition-colors disabled:opacity-40"
                >
                  + {p.icon} {p.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
