// One product's GrowthTrack: channels (two-channel rule), launch playbook,
// content calendar + drafts, seeding list, design-partner pipeline.

import { useState } from 'react';
import {
  useGrowthTrack, useUpdateGrowthTrack, useTrackContent, useCreateContentItem,
  useUpdateContentItem, useTrackPartners, useCreatePartner, useUpdatePartner,
} from '../../hooks/useCeoPublisher';

const PARTNER_STAGES = ['identified', 'contacted', 'in_talks', 'pilot', 'converted', 'lost'];

function parseJson<T>(raw: any, fallback: T): T {
  if (Array.isArray(raw) || typeof raw === 'object' && raw != null) return raw as T;
  try { return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
}

export function GrowthTrackView({ projectId, projectName }: { projectId: string; projectName: string }) {
  const { data: track } = useGrowthTrack(projectId);
  const update = useUpdateGrowthTrack();
  const [tab, setTab] = useState<'channels' | 'playbook' | 'content' | 'seeding' | 'partners'>('channels');
  const [capError, setCapError] = useState<string | null>(null);

  if (!track || track.error) return null;

  const channels = parseJson<any[]>(track.channels, []);
  const playbook = parseJson<any[]>(track.launch_playbook, []);
  const seeding = parseJson<any[]>(track.seeding_list, []);
  const activeChannels = channels.filter((ch) => ch.status === 'active');

  const saveChannels = (next: any[]) => {
    setCapError(null);
    update.mutate(
      { id: track.id, channels: next },
      { onError: (e: any) => setCapError(e?.message || 'Save failed') },
    );
  };

  return (
    <div className="space-y-4">
      {/* Tabs */}
      <div className="flex gap-1 flex-wrap">
        {([['channels', `Channels ${activeChannels.length}/2`], ['playbook', 'Playbook'], ['content', 'Content'], ['seeding', 'Seeding'], ['partners', 'Partners']] as const).map(([key, label]) => (
          <button
            key={key} onClick={() => setTab(key)}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-medium border transition-colors ${tab === key ? '' : 'border-gray-800 text-gray-500 hover:text-gray-300'}`}
            style={tab === key ? { background: 'var(--mode-accent-soft)', borderColor: 'var(--mode-accent-border)', color: 'var(--mode-accent-text)' } : undefined}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'channels' && (
        <ChannelsPanel channels={channels} onSave={saveChannels} capError={capError} />
      )}
      {tab === 'playbook' && (
        <PlaybookPanel playbook={playbook} onSave={(next) => update.mutate({ id: track.id, launch_playbook: next })} />
      )}
      {tab === 'content' && <ContentPanel trackId={track.id} channels={channels} />}
      {tab === 'seeding' && (
        <SeedingPanel seeding={seeding} onSave={(next) => update.mutate({ id: track.id, seeding_list: next })} />
      )}
      {tab === 'partners' && <PartnersPanel trackId={track.id} projectName={projectName} />}
    </div>
  );
}

// ── Channels — the two-channel rule made visible ──
function ChannelsPanel({ channels, onSave, capError }: { channels: any[]; onSave: (c: any[]) => void; capError: string | null }) {
  const [name, setName] = useState('');
  const activeCount = channels.filter((ch) => ch.status === 'active').length;
  const capped = activeCount >= 2;

  return (
    <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 space-y-3">
      <p className="text-[11px] text-gray-500">
        <strong className="text-gray-400">Two-channel rule:</strong> a product broadcasts on at most two active channels. Depth beats spray.
      </p>
      {capError && <p className="text-[11px] text-red-400">{capError}</p>}
      <ul className="space-y-1.5">
        {channels.map((ch, i) => (
          <li key={ch.key || i} className="flex items-center gap-2.5">
            <span className={`w-2 h-2 rounded-full ${ch.status === 'active' ? 'bg-teal-400' : 'bg-gray-600'}`} />
            <span className={`flex-1 text-[13px] ${ch.status === 'active' ? 'text-gray-200' : 'text-gray-500'}`}>{ch.name}</span>
            <button
              onClick={() => {
                const next = channels.map((c, j) => j === i ? { ...c, status: c.status === 'active' ? 'paused' : 'active' } : c);
                onSave(next);
              }}
              className="text-[10px] text-gray-500 hover:text-white border border-gray-700 rounded px-1.5 py-0.5 transition-colors"
            >
              {ch.status === 'active' ? 'pause' : 'activate'}
            </button>
            <button onClick={() => onSave(channels.filter((_, j) => j !== i))} className="text-gray-600 hover:text-red-400 text-[11px]">✕</button>
          </li>
        ))}
        {channels.length === 0 && <li className="text-[12px] text-gray-600">No channels yet — add the first (e.g. LinkedIn, Show HN, newsletter).</li>}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onSave([...channels, { key: name.trim().toLowerCase().replace(/\s+/g, '-'), name: name.trim(), status: capped ? 'paused' : 'active', started_at: new Date().toISOString().slice(0, 10) }]);
          setName('');
        }}
      >
        <input
          value={name} onChange={(e) => setName(e.target.value)}
          placeholder={capped ? 'Add (will start paused — two-channel rule)' : 'Add channel…'}
          className="flex-1 bg-gray-950/60 border border-gray-700/70 rounded-lg px-2.5 py-1.5 text-[12px] text-gray-200 placeholder-gray-600 focus:outline-none focus:border-gray-500"
        />
        <button type="submit" disabled={!name.trim()} className="text-[12px] rounded-lg px-3 py-1.5 border border-gray-700 text-gray-300 hover:text-white transition-colors disabled:opacity-40">
          Add
        </button>
      </form>
    </div>
  );
}

// ── Launch playbook — sequenced steps with status ──
function PlaybookPanel({ playbook, onSave }: { playbook: any[]; onSave: (p: any[]) => void }) {
  const [title, setTitle] = useState('');
  const cycle: Record<string, string> = { todo: 'doing', doing: 'done', done: 'todo' };

  return (
    <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 space-y-3">
      <ol className="space-y-1.5">
        {playbook.map((st, i) => (
          <li key={i} className="flex items-center gap-2.5">
            <button
              onClick={() => onSave(playbook.map((s, j) => j === i ? { ...s, status: cycle[s.status] || 'doing' } : s))}
              className={`text-[10px] font-medium rounded px-1.5 py-0.5 border w-14 text-center transition-colors ${
                st.status === 'done' ? 'text-green-300 border-green-500/40 bg-green-500/10'
                : st.status === 'doing' ? 'text-teal-300 border-teal-500/40 bg-teal-500/10'
                : 'text-gray-500 border-gray-700'
              }`}
            >
              {st.status || 'todo'}
            </button>
            <span className={`flex-1 text-[13px] ${st.status === 'done' ? 'text-gray-600 line-through' : 'text-gray-200'}`}>
              {i + 1}. {st.title}
            </span>
            <button onClick={() => onSave(playbook.filter((_, j) => j !== i))} className="text-gray-600 hover:text-red-400 text-[11px]">✕</button>
          </li>
        ))}
        {playbook.length === 0 && (
          <li className="text-[12px] text-gray-600">No launch steps yet — sequence the launch (e.g. ① polish landing ② seed 10 people ③ Show HN ④ follow-ups).</li>
        )}
      </ol>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          onSave([...playbook, { step: playbook.length + 1, title: title.trim(), status: 'todo' }]);
          setTitle('');
        }}
      >
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Next step…"
          className="flex-1 bg-gray-950/60 border border-gray-700/70 rounded-lg px-2.5 py-1.5 text-[12px] text-gray-200 placeholder-gray-600 focus:outline-none focus:border-gray-500" />
        <button type="submit" disabled={!title.trim()} className="text-[12px] rounded-lg px-3 py-1.5 border border-gray-700 text-gray-300 hover:text-white transition-colors disabled:opacity-40">Add</button>
      </form>
    </div>
  );
}

// ── Content: drafts + schedule + publish ──
function ContentPanel({ trackId, channels }: { trackId: string; channels: any[] }) {
  const { data: items = [] } = useTrackContent(trackId);
  const create = useCreateContentItem(trackId);
  const updateItem = useUpdateContentItem();
  const [title, setTitle] = useState('');
  const [channel, setChannel] = useState('');
  const [when, setWhen] = useState('');

  return (
    <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 space-y-3">
      <ul className="space-y-1.5">
        {(items as any[]).map((it) => (
          <li key={it.id} className="flex items-center gap-2.5">
            <span className={`text-[10px] font-medium rounded px-1.5 py-0.5 border w-16 text-center ${
              it.status === 'published' ? 'text-green-300 border-green-500/40 bg-green-500/10'
              : it.status === 'scheduled' ? 'text-teal-300 border-teal-500/40 bg-teal-500/10'
              : it.status === 'killed' ? 'text-gray-600 border-gray-800'
              : 'text-amber-300 border-amber-500/40 bg-amber-500/10'
            }`}>{it.status}</span>
            <span className="flex-1 min-w-0 text-[13px] text-gray-200 truncate">{it.title}</span>
            {it.channel && <span className="text-[10px] text-gray-600">{it.channel}</span>}
            {it.scheduled_for && it.status === 'scheduled' && <span className="text-[10px] text-gray-500">{it.scheduled_for.slice(0, 10)}</span>}
            {it.status === 'draft' && (
              <button
                onClick={() => updateItem.mutate({ id: it.id, status: 'scheduled', scheduled_for: it.scheduled_for || new Date(Date.now() + 86400_000).toISOString().slice(0, 10) })}
                className="text-[10px] text-teal-300 border border-teal-500/40 rounded px-1.5 py-0.5 hover:bg-teal-500/10 transition-colors"
              >schedule</button>
            )}
            {it.status === 'scheduled' && (
              <button
                onClick={() => updateItem.mutate({ id: it.id, status: 'published' })}
                className="text-[10px] text-green-300 border border-green-500/40 rounded px-1.5 py-0.5 hover:bg-green-500/10 transition-colors"
              >mark published</button>
            )}
          </li>
        ))}
        {(items as any[]).length === 0 && <li className="text-[12px] text-gray-600">No content yet — draft the first post below.</li>}
      </ul>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          create.mutate({ title: title.trim(), channel: channel || undefined, status: when ? 'scheduled' : 'draft', scheduled_for: when || undefined });
          setTitle(''); setWhen('');
        }}
      >
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Draft title…"
          className="flex-1 min-w-[180px] bg-gray-950/60 border border-gray-700/70 rounded-lg px-2.5 py-1.5 text-[12px] text-gray-200 placeholder-gray-600 focus:outline-none focus:border-gray-500" />
        <select value={channel} onChange={(e) => setChannel(e.target.value)}
          className="bg-gray-950/60 border border-gray-700/70 rounded-lg px-2 py-1.5 text-[12px] text-gray-300">
          <option value="">channel…</option>
          {channels.map((ch) => <option key={ch.key} value={ch.name}>{ch.name}</option>)}
        </select>
        <input type="date" value={when} onChange={(e) => setWhen(e.target.value)}
          className="bg-gray-950/60 border border-gray-700/70 rounded-lg px-2 py-1.5 text-[12px] text-gray-300" />
        <button type="submit" disabled={!title.trim() || create.isPending}
          className="text-[12px] rounded-lg px-3 py-1.5 border border-gray-700 text-gray-300 hover:text-white transition-colors disabled:opacity-40">
          {when ? 'Schedule' : 'Draft'}
        </button>
      </form>
    </div>
  );
}

// ── Seeding list ──
function SeedingPanel({ seeding, onSave }: { seeding: any[]; onSave: (s: any[]) => void }) {
  const [name, setName] = useState('');
  const [where, setWhere] = useState('');
  const cycle: Record<string, string> = { todo: 'reached', reached: 'replied', replied: 'todo' };

  return (
    <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 space-y-3">
      <p className="text-[11px] text-gray-500">Named people/communities to reach before and at launch.</p>
      <ul className="space-y-1.5">
        {seeding.map((sd, i) => (
          <li key={i} className="flex items-center gap-2.5">
            <button
              onClick={() => onSave(seeding.map((x, j) => j === i ? { ...x, status: cycle[x.status] || 'reached' } : x))}
              className={`text-[10px] font-medium rounded px-1.5 py-0.5 border w-14 text-center transition-colors ${
                sd.status === 'replied' ? 'text-green-300 border-green-500/40 bg-green-500/10'
                : sd.status === 'reached' ? 'text-teal-300 border-teal-500/40 bg-teal-500/10'
                : 'text-gray-500 border-gray-700'
              }`}
            >{sd.status || 'todo'}</button>
            <span className="flex-1 text-[13px] text-gray-200">{sd.name}</span>
            {sd.where && <span className="text-[10px] text-gray-600">{sd.where}</span>}
            <button onClick={() => onSave(seeding.filter((_, j) => j !== i))} className="text-gray-600 hover:text-red-400 text-[11px]">✕</button>
          </li>
        ))}
        {seeding.length === 0 && <li className="text-[12px] text-gray-600">Empty — list the first 10 people who should hear about this.</li>}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onSave([...seeding, { name: name.trim(), where: where.trim(), status: 'todo' }]);
          setName(''); setWhere('');
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Who…"
          className="flex-1 bg-gray-950/60 border border-gray-700/70 rounded-lg px-2.5 py-1.5 text-[12px] text-gray-200 placeholder-gray-600 focus:outline-none focus:border-gray-500" />
        <input value={where} onChange={(e) => setWhere(e.target.value)} placeholder="Where (community, DM…)"
          className="flex-1 bg-gray-950/60 border border-gray-700/70 rounded-lg px-2.5 py-1.5 text-[12px] text-gray-200 placeholder-gray-600 focus:outline-none focus:border-gray-500" />
        <button type="submit" disabled={!name.trim()} className="text-[12px] rounded-lg px-3 py-1.5 border border-gray-700 text-gray-300 hover:text-white transition-colors disabled:opacity-40">Add</button>
      </form>
    </div>
  );
}

// ── Design-partner pipeline (feeds Investor ROI bindings read-only) ──
function PartnersPanel({ trackId, projectName }: { trackId: string; projectName: string }) {
  const { data: partners = [] } = useTrackPartners(trackId);
  const create = useCreatePartner(trackId);
  const updatePartner = useUpdatePartner();
  const [name, setName] = useState('');

  return (
    <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 space-y-3">
      <p className="text-[11px] text-gray-500">
        Design partners for {projectName} — stage + documented ROI. Investor mode binds these read-only.
      </p>
      <ul className="space-y-2">
        {(partners as any[]).map((pt) => (
          <li key={pt.id} className="rounded-lg border border-gray-800 bg-gray-950/40 p-2.5">
            <div className="flex items-center gap-2.5">
              <span className="flex-1 text-[13px] text-gray-200">{pt.name}</span>
              <select
                value={pt.stage}
                onChange={(e) => updatePartner.mutate({ id: pt.id, stage: e.target.value })}
                className="bg-gray-950/60 border border-gray-700/70 rounded px-1.5 py-1 text-[11px] text-gray-300"
              >
                {PARTNER_STAGES.map((st) => <option key={st} value={st}>{st.replace('_', ' ')}</option>)}
              </select>
            </div>
            <input
              defaultValue={pt.roi_note || ''}
              placeholder="Documented ROI (hours saved, error reduction)…"
              onBlur={(e) => { if (e.target.value !== (pt.roi_note || '')) updatePartner.mutate({ id: pt.id, roi_note: e.target.value }); }}
              className="w-full mt-2 bg-transparent border-b border-gray-800 focus:border-gray-600 px-0.5 py-1 text-[11px] text-gray-400 placeholder-gray-700 focus:outline-none"
            />
          </li>
        ))}
        {(partners as any[]).length === 0 && <li className="text-[12px] text-gray-600">No partners in the pipeline yet.</li>}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          create.mutate({ name: name.trim() });
          setName('');
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Partner name…"
          className="flex-1 bg-gray-950/60 border border-gray-700/70 rounded-lg px-2.5 py-1.5 text-[12px] text-gray-200 placeholder-gray-600 focus:outline-none focus:border-gray-500" />
        <button type="submit" disabled={!name.trim() || create.isPending}
          className="text-[12px] rounded-lg px-3 py-1.5 border border-gray-700 text-gray-300 hover:text-white transition-colors disabled:opacity-40">Add</button>
      </form>
    </div>
  );
}
