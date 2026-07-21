import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useMachines, useExecutionQueue } from '../../hooks/useProjects';
import {
  SchedulerJob, useSchedulerJobs, useCreateSchedulerJob, useUpdateSchedulerJob,
  useDeleteSchedulerJob, useRunSchedulerJobNow, useSchedulerJobRuns,
} from '../../hooks/useScheduler';
import {
  humanizeSchedule, expandOccurrences, groupOccurrences, timeSince,
  parseDbUtc, parseRunOnDays, JOB_TYPE_META, Occurrence,
} from './scheduleUtils';

const DAY_CHIPS = [
  { d: 1, label: 'Mon' }, { d: 2, label: 'Tue' }, { d: 3, label: 'Wed' }, { d: 4, label: 'Thu' },
  { d: 5, label: 'Fri' }, { d: 6, label: 'Sat' }, { d: 0, label: 'Sun' },
];

const PAYLOAD_HINTS: Record<string, string> = {
  prompt: '{"project_id": "…", "prompt_id": "…"} or {"project_id": "…", "prompt_md": "…", "prompt_title": "…"}',
  ai_news: '{"topic": "what the digest should focus on"}',
  chairman_checkin: '{"instruction": "what the Chairman should review and ask"}',
  board_query: '{"query_text": "question for the board"}',
  board_meeting: '{"title": "optional meeting title"}',
};

const STATUS_COLORS: Record<string, string> = {
  success: 'bg-green-500/20 text-green-400',
  error: 'bg-red-500/20 text-red-400',
  skipped: 'bg-amber-500/20 text-amber-400',
  running: 'bg-blue-500/20 text-blue-400',
};

// ─── Fleet health strip ─────────────────────────────────────

function FleetHealthStrip() {
  const { data: machines = [] } = useMachines();
  const { data: queue = [] } = useExecutionQueue();
  const depthByMachine = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of queue as any[]) {
      if (['queued', 'waiting_for_machine', 'picked_up', 'executing'].includes(item.status)) {
        map[item.target_machine_id] = (map[item.target_machine_id] || 0) + 1;
      }
    }
    return map;
  }, [queue]);

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {(machines as any[]).map(m => {
        const online = m.status === 'online';
        const depth = depthByMachine[m.id] || 0;
        return (
          <div key={m.id} className="bg-gray-900 border border-gray-800 rounded-lg px-3 py-2.5">
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${online ? 'bg-green-500' : 'bg-red-500'}`} />
              <span className="text-sm text-white font-medium truncate">{m.display_name || m.hostname}</span>
            </div>
            <div className="text-[10px] text-gray-500 mt-1">
              {online ? 'Online' : 'Offline'} · seen {timeSince(m.last_heartbeat_at)}
            </div>
            <div className="text-[10px] mt-0.5">
              <span className={depth > 0 ? 'text-amber-400' : 'text-gray-600'}>queue: {depth}</span>
            </div>
          </div>
        );
      })}
      {(machines as any[]).length === 0 && (
        <p className="text-xs text-gray-500 col-span-full">No fleet machines registered.</p>
      )}
    </div>
  );
}

// ─── Next-up timeline ───────────────────────────────────────

function NextUpTimeline({ jobs, rangeHours }: { jobs: SchedulerJob[]; rangeHours: number }) {
  const groups = useMemo(() => {
    const from = new Date();
    const to = new Date(Date.now() + rangeHours * 3600 * 1000);
    const occurrences: Occurrence[] = jobs
      .filter(j => j.enabled)
      .flatMap(job => expandOccurrences(job, from, to).map(at => ({ job, at })));
    return groupOccurrences(occurrences);
  }, [jobs, rangeHours]);

  if (groups.length === 0) {
    return <p className="text-xs text-gray-500 py-4">Nothing scheduled in the next {rangeHours >= 48 ? `${rangeHours / 24} days` : `${rangeHours}h`}.</p>;
  }
  return (
    <div className="space-y-4">
      {groups.map(group => (
        <div key={group.label}>
          <h4 className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-2">{group.label}</h4>
          <div className="space-y-1.5">
            {group.items.map((occ, i) => {
              const meta = JOB_TYPE_META[occ.job.job_type] || { emoji: '❔', label: occ.job.job_type };
              const machineOffline = occ.job.target_machine_id && occ.job.machine_status !== 'online';
              return (
                <div key={`${occ.job.id}-${i}`} className="flex items-center gap-2 text-sm bg-gray-900/60 border border-gray-800 rounded-lg px-3 py-1.5">
                  <span className="text-xs text-gray-400 font-mono w-12">
                    {occ.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span>{meta.emoji}</span>
                  <span className="text-gray-200 truncate flex-1">{occ.job.name}</span>
                  {occ.job.target_machine_id && (
                    <span className={`text-[10px] ${machineOffline ? 'text-amber-400' : 'text-gray-500'}`}>
                      {machineOffline ? '⚠ ' : '● '}{occ.job.machine_name || 'machine'}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Job editor modal ───────────────────────────────────────

interface JobForm {
  name: string; description: string; job_type: SchedulerJob['job_type'];
  schedule_kind: SchedulerJob['schedule_kind'];
  interval_value: number; interval_unit: 'minutes' | 'hours';
  run_at_time: string; run_on_days: number[];
  active_from: string; active_to: string; use_window: boolean;
  payload: string; target_machine_id: string; enabled: boolean;
}

const EMPTY_FORM: JobForm = {
  name: '', description: '', job_type: 'board_query', schedule_kind: 'daily',
  interval_value: 3, interval_unit: 'hours', run_at_time: '09:00', run_on_days: [1],
  active_from: '08:00', active_to: '22:00', use_window: false,
  payload: PAYLOAD_HINTS.board_query.startsWith('{') ? '{\n  "query_text": ""\n}' : '{}',
  target_machine_id: '', enabled: true,
};

function jobToForm(job: SchedulerJob): JobForm {
  const mins = job.interval_minutes || 180;
  let payloadPretty = job.payload || '{}';
  try { payloadPretty = JSON.stringify(JSON.parse(job.payload || '{}'), null, 2); } catch { /* keep raw */ }
  return {
    name: job.name, description: job.description || '',
    job_type: job.job_type, schedule_kind: job.schedule_kind,
    interval_value: mins % 60 === 0 ? mins / 60 : mins,
    interval_unit: mins % 60 === 0 ? 'hours' : 'minutes',
    run_at_time: job.run_at_time || '09:00',
    run_on_days: parseRunOnDays(job).length ? parseRunOnDays(job) : [1],
    active_from: job.active_from || '08:00', active_to: job.active_to || '22:00',
    use_window: !!(job.active_from && job.active_to),
    payload: payloadPretty, target_machine_id: job.target_machine_id || '',
    enabled: !!job.enabled,
  };
}

function JobEditorModal({ job, onClose }: { job: SchedulerJob | null; onClose: () => void }) {
  const { data: machines = [] } = useMachines();
  const createJob = useCreateSchedulerJob();
  const updateJob = useUpdateSchedulerJob();
  const [form, setForm] = useState<JobForm>(() => (job ? jobToForm(job) : EMPTY_FORM));
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<JobForm>) => setForm(f => ({ ...f, ...patch }));

  const selectedMachine = (machines as any[]).find(m => m.id === form.target_machine_id);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.name.trim()) { setError('Name is required'); return; }
    try { JSON.parse(form.payload); } catch { setError('Payload must be valid JSON'); return; }
    if (form.schedule_kind === 'weekly' && form.run_on_days.length === 0) { setError('Pick at least one day'); return; }
    const intervalMinutes = form.interval_unit === 'hours' ? form.interval_value * 60 : form.interval_value;
    if (form.schedule_kind === 'interval' && intervalMinutes < 5) { setError('Minimum interval is 5 minutes'); return; }
    const data: any = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      job_type: form.job_type,
      schedule_kind: form.schedule_kind,
      interval_minutes: form.schedule_kind === 'interval' ? intervalMinutes : null,
      run_at_time: form.schedule_kind !== 'interval' ? form.run_at_time : null,
      run_on_days: form.schedule_kind === 'weekly' ? form.run_on_days : null,
      active_from: form.schedule_kind === 'interval' && form.use_window ? form.active_from : null,
      active_to: form.schedule_kind === 'interval' && form.use_window ? form.active_to : null,
      payload: form.payload,
      target_machine_id: form.target_machine_id || null,
      enabled: form.enabled,
    };
    try {
      if (job) await updateJob.mutateAsync({ id: job.id, ...data });
      else await createJob.mutateAsync(data);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save job');
    }
  }

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/60 z-50 flex items-start justify-center pt-16 px-4"
        onClick={onClose}
      >
        <motion.form
          initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }}
          onClick={e => e.stopPropagation()}
          onSubmit={handleSubmit}
          className="bg-gray-900 border border-gray-700 rounded-xl w-full max-w-lg p-5 space-y-4 max-h-[85vh] overflow-y-auto"
        >
          <h3 className="text-base font-semibold text-white">{job ? 'Edit job' : 'New scheduled job'}</h3>

          <div className="space-y-3">
            <input
              type="text" value={form.name} onChange={e => set({ name: e.target.value })}
              placeholder="Job name"
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500"
            />
            <div className="flex gap-3">
              <label className="flex-1 text-xs text-gray-400">
                Type
                <select
                  value={form.job_type}
                  onChange={e => {
                    const t = e.target.value as JobForm['job_type'];
                    set({ job_type: t, payload: form.payload === '{}' || !job ? `{\n  ${PAYLOAD_HINTS[t].includes('"') ? PAYLOAD_HINTS[t].slice(1, -1) : ''}\n}` : form.payload });
                  }}
                  className="w-full mt-1 bg-gray-800 border border-gray-700 rounded-lg px-2 py-2 text-sm text-white"
                >
                  {Object.entries(JOB_TYPE_META).map(([k, v]) => (
                    <option key={k} value={k}>{v.emoji} {v.label}</option>
                  ))}
                </select>
              </label>
              <label className="flex-1 text-xs text-gray-400">
                Machine
                <select
                  value={form.target_machine_id}
                  onChange={e => set({ target_machine_id: e.target.value })}
                  className="w-full mt-1 bg-gray-800 border border-gray-700 rounded-lg px-2 py-2 text-sm text-white"
                >
                  <option value="">Auto (master / server picks)</option>
                  {(machines as any[]).map(m => (
                    <option key={m.id} value={m.id}>
                      {m.status === 'online' ? '●' : '○'} {m.display_name || m.hostname}{m.status !== 'online' ? ' (offline)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {selectedMachine && selectedMachine.status !== 'online' && (
              <p className="text-[11px] text-amber-400">⚠ This machine is offline — jobs targeting it will wait or be skipped.</p>
            )}

            {/* Schedule preset picker */}
            <div className="text-xs text-gray-400 space-y-2">
              <span>Schedule</span>
              <div className="flex gap-2">
                {(['interval', 'daily', 'weekly'] as const).map(kind => (
                  <button
                    key={kind} type="button" onClick={() => set({ schedule_kind: kind })}
                    className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                      form.schedule_kind === kind
                        ? 'bg-indigo-600/30 border-indigo-500/50 text-indigo-200'
                        : 'border-gray-700 text-gray-400 hover:text-gray-200'
                    }`}
                  >
                    {kind === 'interval' ? 'Every N' : kind === 'daily' ? 'Daily at' : 'Weekly'}
                  </button>
                ))}
              </div>
              {form.schedule_kind === 'interval' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    Every
                    <input
                      type="number" min={1} value={form.interval_value}
                      onChange={e => set({ interval_value: Math.max(1, parseInt(e.target.value || '1', 10)) })}
                      className="w-16 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-sm text-white"
                    />
                    <select
                      value={form.interval_unit}
                      onChange={e => set({ interval_unit: e.target.value as 'minutes' | 'hours' })}
                      className="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-sm text-white"
                    >
                      <option value="minutes">minutes</option>
                      <option value="hours">hours</option>
                    </select>
                  </div>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={form.use_window} onChange={e => set({ use_window: e.target.checked })} />
                    Only between
                    <input
                      type="time" value={form.active_from} disabled={!form.use_window}
                      onChange={e => set({ active_from: e.target.value })}
                      className="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-sm text-white disabled:opacity-40"
                    />
                    and
                    <input
                      type="time" value={form.active_to} disabled={!form.use_window}
                      onChange={e => set({ active_to: e.target.value })}
                      className="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-sm text-white disabled:opacity-40"
                    />
                  </label>
                </div>
              )}
              {form.schedule_kind !== 'interval' && (
                <div className="flex items-center gap-3 flex-wrap">
                  {form.schedule_kind === 'weekly' && (
                    <div className="flex gap-1">
                      {DAY_CHIPS.map(({ d, label }) => (
                        <button
                          key={d} type="button"
                          onClick={() => set({
                            run_on_days: form.run_on_days.includes(d)
                              ? form.run_on_days.filter(x => x !== d)
                              : [...form.run_on_days, d],
                          })}
                          className={`px-2 py-1 rounded text-[11px] border transition-colors ${
                            form.run_on_days.includes(d)
                              ? 'bg-indigo-600/30 border-indigo-500/50 text-indigo-200'
                              : 'border-gray-700 text-gray-500 hover:text-gray-300'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                  at
                  <input
                    type="time" value={form.run_at_time} onChange={e => set({ run_at_time: e.target.value })}
                    className="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-sm text-white"
                  />
                  <span className="text-gray-600">(Europe/London)</span>
                </div>
              )}
            </div>

            <label className="block text-xs text-gray-400">
              Payload (JSON) — <span className="text-gray-600">{PAYLOAD_HINTS[form.job_type]}</span>
              <textarea
                value={form.payload} onChange={e => set({ payload: e.target.value })} rows={4}
                className="w-full mt-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-indigo-500"
              />
            </label>

            <label className="flex items-center gap-2 text-xs text-gray-300">
              <input type="checkbox" checked={form.enabled} onChange={e => set({ enabled: e.target.checked })} />
              Enabled
            </label>
          </div>

          {error && <p className="text-xs text-red-400">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="px-3 py-1.5 text-sm text-gray-400 hover:text-white">Cancel</button>
            <button
              type="submit"
              disabled={createJob.isPending || updateJob.isPending}
              className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg"
            >
              {job ? 'Save' : 'Create'}
            </button>
          </div>
        </motion.form>
      </motion.div>
    </AnimatePresence>
  );
}

// ─── Run history drawer ─────────────────────────────────────

function RunHistoryDrawer({ job, onClose }: { job: SchedulerJob; onClose: () => void }) {
  const { data: runs = [], isLoading } = useSchedulerJobRuns(job.id);
  return (
    <AnimatePresence>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/40 z-50" onClick={onClose}>
        <motion.div
          initial={{ x: 420 }} animate={{ x: 0 }} exit={{ x: 420 }} transition={{ type: 'tween', duration: 0.2 }}
          onClick={e => e.stopPropagation()}
          className="fixed right-0 top-0 bottom-0 w-[420px] max-w-full bg-gray-950 border-l border-gray-700 p-4 overflow-y-auto"
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-white truncate">Runs · {job.name}</h3>
            <button onClick={onClose} className="text-gray-500 hover:text-white text-lg leading-none">×</button>
          </div>
          {isLoading && <p className="text-xs text-gray-500">Loading…</p>}
          {!isLoading && (runs as any[]).length === 0 && <p className="text-xs text-gray-500">No runs yet.</p>}
          <div className="space-y-2">
            {(runs as any[]).map(run => {
              const started = parseDbUtc(run.started_at);
              const durationSec = run.finished_at
                ? Math.max(0, Math.round((parseDbUtc(run.finished_at).getTime() - started.getTime()) / 1000))
                : null;
              return (
                <div key={run.id} className="bg-gray-900 border border-gray-800 rounded-lg px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${STATUS_COLORS[run.status] || 'bg-gray-700 text-gray-300'}`}>{run.status}</span>
                    <span className="text-xs text-gray-400">{started.toLocaleString()}</span>
                    {durationSec !== null && <span className="text-[10px] text-gray-600">{durationSec}s</span>}
                    {run.machine_name && <span className="text-[10px] text-gray-600 ml-auto">{run.machine_name}</span>}
                  </div>
                  {run.detail && <p className="text-[11px] text-gray-500 mt-1 break-words">{run.detail}</p>}
                </div>
              );
            })}
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}

// ─── Page ───────────────────────────────────────────────────

export function SchedulerPage() {
  const { data: jobs = [], isLoading } = useSchedulerJobs();
  const updateJob = useUpdateSchedulerJob();
  const deleteJob = useDeleteSchedulerJob();
  const runNow = useRunSchedulerJobNow();
  const [rangeHours, setRangeHours] = useState<24 | 168>(24);
  const [editorJob, setEditorJob] = useState<SchedulerJob | null | 'new'>(null);
  const [historyJob, setHistoryJob] = useState<SchedulerJob | null>(null);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Scheduler</h1>
          <p className="text-sm text-gray-500 mt-1">Master scheduler runs on the always-on studio; jobs dispatch across the fleet</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-gray-700 overflow-hidden text-xs">
            {([24, 168] as const).map(h => (
              <button
                key={h} onClick={() => setRangeHours(h)}
                className={`px-3 py-1.5 ${rangeHours === h ? 'bg-indigo-600/30 text-indigo-200' : 'text-gray-400 hover:text-white'}`}
              >
                {h === 24 ? '24h' : '7d'}
              </button>
            ))}
          </div>
          <button
            onClick={() => setEditorJob('new')}
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium rounded-lg"
          >
            + New job
          </button>
        </div>
      </div>

      <FleetHealthStrip />

      <div className="flex flex-col lg:flex-row gap-6">
        {/* Next up */}
        <div className="lg:w-2/5 bg-gray-900/40 border border-gray-800 rounded-lg p-4">
          <h3 className="text-sm font-semibold text-white mb-3">Next up</h3>
          <NextUpTimeline jobs={jobs} rangeHours={rangeHours} />
        </div>

        {/* Jobs table */}
        <div className="flex-1 bg-gray-900/40 border border-gray-800 rounded-lg p-4 overflow-x-auto">
          <h3 className="text-sm font-semibold text-white mb-3">Jobs</h3>
          {isLoading && <p className="text-xs text-gray-500">Loading…</p>}
          {!isLoading && jobs.length === 0 && <p className="text-xs text-gray-500">No scheduled jobs yet.</p>}
          <div className="space-y-2">
            {jobs.map(job => {
              const meta = JOB_TYPE_META[job.job_type] || { emoji: '❔', label: job.job_type };
              return (
                <div key={job.id} className={`bg-gray-900 border border-gray-800 rounded-lg px-3 py-2.5 ${job.enabled ? '' : 'opacity-60'}`}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span>{meta.emoji}</span>
                    <span className="text-sm text-white font-medium">{job.name}</span>
                    <span className="text-[10px] text-gray-500">{humanizeSchedule(job)}</span>
                    {job.target_machine_id && (
                      <span className={`text-[10px] ${job.machine_status === 'online' ? 'text-gray-500' : 'text-amber-400'}`}>
                        {job.machine_status === 'online' ? '●' : '⚠'} {job.machine_name}
                      </span>
                    )}
                    {job.last_status && (
                      <span className={`text-[10px] px-1.5 py-0.5 rounded ${STATUS_COLORS[job.last_status] || 'bg-gray-700 text-gray-300'}`}>
                        {job.last_status}
                      </span>
                    )}
                    <div className="ml-auto flex items-center gap-1.5">
                      {/* enable toggle */}
                      <button
                        onClick={() => updateJob.mutate({ id: job.id, enabled: !job.enabled })}
                        className={`w-8 h-[18px] rounded-full relative transition-colors ${job.enabled ? 'bg-indigo-600' : 'bg-gray-700'}`}
                        title={job.enabled ? 'Disable' : 'Enable'}
                      >
                        <span className={`absolute top-0.5 w-3.5 h-3.5 bg-white rounded-full transition-all ${job.enabled ? 'left-4' : 'left-0.5'}`} />
                      </button>
                      <button onClick={() => runNow.mutate(job.id)} className="text-[10px] text-gray-500 hover:text-white px-1.5 py-0.5 rounded hover:bg-gray-800" title="Run on the next scheduler tick">▶ now</button>
                      <button onClick={() => setEditorJob(job)} className="text-[10px] text-gray-500 hover:text-white px-1.5 py-0.5 rounded hover:bg-gray-800">edit</button>
                      <button onClick={() => setHistoryJob(job)} className="text-[10px] text-gray-500 hover:text-white px-1.5 py-0.5 rounded hover:bg-gray-800">runs</button>
                      <button
                        onClick={() => { if (confirm(`Delete scheduled job "${job.name}"?`)) deleteJob.mutate(job.id); }}
                        className="text-[10px] text-gray-600 hover:text-red-400 px-1.5 py-0.5 rounded hover:bg-gray-800"
                      >
                        del
                      </button>
                    </div>
                  </div>
                  <div className="text-[10px] text-gray-600 mt-1">
                    last run {timeSince(job.last_run_at)} · next {job.next_run_at ? parseDbUtc(job.next_run_at).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '—'}
                    {job.last_error && <span className="text-red-400/80"> · {job.last_error.substring(0, 120)}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {editorJob !== null && (
        <JobEditorModal job={editorJob === 'new' ? null : editorJob} onClose={() => setEditorJob(null)} />
      )}
      {historyJob && <RunHistoryDrawer job={historyJob} onClose={() => setHistoryJob(null)} />}
    </div>
  );
}
