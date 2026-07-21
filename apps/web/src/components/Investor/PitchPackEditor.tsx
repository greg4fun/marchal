// The pitch pack editor (/investor/pack/:id): one-pager, deck (+lint),
// diligence answers, unit economics vs benchmark strip, traction (+static
// calibration), GTM evidence, compliance, moat. Authored fields save on blur;
// bound values render via BoundField with source badges — never editable,
// never persisted (docs/MODES.md D11).

import { useMemo, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import type { DeckSlide, DDAnswer } from '@shared/types';
import { usePitchPack, useUpdatePitchPack } from '../../hooks/useInvestor';
import {
  DD_QUESTIONS, DD_QUESTION_KEYS, GROSS_MARGIN_BENCHMARKS, MARGIN_HELP,
  COGS_LEVERS, PRICING_MODELS, PRICING_HELP, TRACTION_CALIBRATION,
  EU_AI_ACT_TIMELINE, GTM_HELP,
} from '../../lib/pitchBenchmarks';
import { DeckEditor } from './DeckEditor';
import { BoundField } from './BoundField';

type Panel = 'one_pager' | 'deck' | 'dd' | 'economics' | 'traction' | 'gtm' | 'compliance' | 'moat';

const PANELS: { key: Panel; label: string }[] = [
  { key: 'one_pager', label: 'One-pager' },
  { key: 'deck', label: 'Deck' },
  { key: 'dd', label: 'Diligence' },
  { key: 'economics', label: 'Economics' },
  { key: 'traction', label: 'Traction' },
  { key: 'gtm', label: 'GTM' },
  { key: 'compliance', label: 'Compliance' },
  { key: 'moat', label: 'Moat' },
];

function parse<T>(raw: any, fb: T): T {
  if (raw && typeof raw === 'object') return raw as T;
  try { return raw ? JSON.parse(raw) : fb; } catch { return fb; }
}

export function PitchPackEditor() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data: pack, isLoading } = usePitchPack(id ?? null);
  const update = useUpdatePitchPack(id!);
  const [panel, setPanel] = useState<Panel>('one_pager');

  const deck = useMemo<DeckSlide[]>(() => parse(pack?.deck, []), [pack]);
  const dd = useMemo<DDAnswer[]>(() => parse(pack?.dd_answers, []), [pack]);
  const ue = useMemo<any>(() => parse(pack?.unit_economics, {}), [pack]);
  const gtm = useMemo<any>(() => parse(pack?.gtm_evidence, {}), [pack]);
  const traction = useMemo<any>(() => parse(pack?.traction, {}), [pack]);
  const compliance = useMemo<any>(() => parse(pack?.compliance, {}), [pack]);

  if (isLoading || !pack) return <p className="text-xs text-gray-500 animate-pulse">Loading pack…</p>;
  const pct = Math.round((pack.completeness_score || 0) * 100);

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={() => navigate('/investor')} className="text-[11px] text-gray-500 hover:text-white transition-colors">← Readiness board</button>
        <h1 className="text-lg font-bold text-white flex-1 truncate">{pack.project_icon} {pack.project_name}</h1>
        <select
          value={pack.audience}
          onChange={(e) => update.mutate({ audience: e.target.value })}
          className="bg-gray-900 border border-gray-700 rounded-lg px-2 py-1.5 text-[12px] text-gray-300"
          title="Audience tunes the ask; the evidence stays identical"
        >
          <option value="vc">Audience: VC</option>
          <option value="internal">Audience: Internal leadership</option>
          <option value="enterprise">Audience: Enterprise sponsor</option>
        </select>
        <span className="text-[15px] font-bold" style={{ color: pct >= 80 ? '#4ade80' : 'var(--mode-accent-text)' }}>{pct}%</span>
        <Link
          to={`/investor/pack/${pack.id}/demo`}
          className="text-[12px] font-medium rounded-lg px-3 py-1.5 border transition-all active:scale-95"
          style={{ background: 'var(--mode-accent-soft)', borderColor: 'var(--mode-accent-border)', color: 'var(--mode-accent-text)' }}
        >
          ▶ Demo Mode
        </Link>
      </div>

      {/* Fundamentals from the living spec — read-only here; edited on the
          project page (Goal/Problem/Solution) and mirrored into SPEC.md. */}
      {(pack.project_goal || pack.project_problem || pack.project_solution) && (
        <div className="grid sm:grid-cols-3 gap-2">
          {([['Goal', pack.project_goal], ['Problem', pack.project_problem], ['Solution', pack.project_solution]] as const)
            .filter(([, v]) => v)
            .map(([label, value]) => (
              <div key={label} className="rounded-lg border border-gray-800 bg-gray-950/60 px-3 py-2">
                <div className="text-[10px] uppercase tracking-wide text-gray-600">{label}</div>
                <div className="text-[12px] text-gray-300 leading-snug">{value}</div>
              </div>
            ))}
        </div>
      )}

      {/* Live bindings strip — measurement, not claim */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
        <BoundField label="Eval pass rate" binding={pack.bindings?.eval_pass_rate} render={(v) => `${Math.round(v * 100)}%`} />
        <BoundField label="Cost / Mtok (30d)" binding={pack.bindings?.cost_per_mtok} render={(v) => `$${v}`} />
        <BoundField label="Design partners" binding={pack.bindings?.partner_roi}
          render={(v) => `${v.partners} (${v.active_pilots} pilot+)${v.roi_usd ? ` · $${Math.round(v.roi_usd)} ROI` : ''}`} />
        <BoundField label="Channel signals (30d)" binding={pack.bindings?.channel_signals}
          render={(v) => (v as any[]).map((s) => `${s.channel || 'untagged'}: ${s.published}`).join(' · ')} />
      </div>

      {/* Panel tabs */}
      <div className="flex gap-1 flex-wrap">
        {PANELS.map((p) => (
          <button
            key={p.key} onClick={() => setPanel(p.key)}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-medium border transition-colors ${panel === p.key ? '' : 'border-gray-800 text-gray-500 hover:text-gray-300'}`}
            style={panel === p.key ? { background: 'var(--mode-accent-soft)', borderColor: 'var(--mode-accent-border)', color: 'var(--mode-accent-text)' } : undefined}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* One-pager */}
      {panel === 'one_pager' && (
        <div className="space-y-2">
          {pack.one_pager_needs_review === 1 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300">
              Seeded from the project README — review and edit; saving clears this flag.
            </div>
          )}
          <textarea
            key={pack.updated_at}
            defaultValue={pack.one_pager_md || ''}
            rows={16}
            placeholder="The one-pager: what it does, for whom, why now, the evidence, the ask…"
            onBlur={(e) => { if (e.target.value !== (pack.one_pager_md || '')) update.mutate({ one_pager_md: e.target.value }); }}
            className="w-full bg-gray-950/60 border border-gray-800 focus:border-gray-600 rounded-xl px-4 py-3 text-[13px] text-gray-200 placeholder-gray-700 focus:outline-none resize-y font-mono leading-relaxed"
          />
        </div>
      )}

      {/* Deck */}
      {panel === 'deck' && (
        <DeckEditor deck={deck} audience={pack.audience} onChange={(next) => update.mutate({ deck: next })} />
      )}

      {/* Diligence answers */}
      {panel === 'dd' && (
        <div className="space-y-3">
          {DD_QUESTION_KEYS.map((key) => {
            const spec = DD_QUESTIONS[key];
            const answer = dd.find((a) => a.question_key === key) ?? { question_key: key, answer_md: '', status: 'empty' as const };
            const setAnswer = (patch: Partial<DDAnswer>) => {
              const has = dd.some((a) => a.question_key === key);
              const next = has ? dd.map((a) => (a.question_key === key ? { ...a, ...patch } : a)) : [...dd, { ...answer, ...patch }];
              update.mutate({ dd_answers: next });
            };
            return (
              <div key={key} className="rounded-xl border border-gray-800 bg-gray-950/40 p-3.5">
                <div className="flex items-start gap-2 mb-1">
                  <p className="text-[13px] text-gray-200 flex-1">{spec.question}</p>
                  <select
                    value={answer.status}
                    onChange={(e) => setAnswer({ status: e.target.value as any })}
                    className={`text-[11px] rounded px-1.5 py-1 border bg-gray-950/60 ${
                      answer.status === 'pitch_ready' ? 'text-green-300 border-green-500/40'
                      : answer.status === 'draft' ? 'text-amber-300 border-amber-500/40'
                      : 'text-gray-500 border-gray-700'
                    }`}
                  >
                    <option value="empty">empty</option>
                    <option value="draft">draft</option>
                    <option value="pitch_ready">pitch-ready</option>
                  </select>
                </div>
                <p className="text-[11px] text-gray-600 mb-1.5">{spec.guidance}{spec.antiAnswer && <span className="text-red-400/80"> {spec.antiAnswer}</span>}</p>
                <textarea
                  key={`${key}-${pack.updated_at}`}
                  defaultValue={answer.answer_md}
                  rows={3}
                  placeholder="Write the answer that survives scrutiny…"
                  onBlur={(e) => { if (e.target.value !== answer.answer_md) setAnswer({ answer_md: e.target.value }); }}
                  className="w-full bg-gray-950/60 border border-gray-800 focus:border-gray-600 rounded-lg px-3 py-2 text-[12px] text-gray-200 placeholder-gray-700 focus:outline-none resize-y"
                />
                {key === 'reliability' && (
                  <div className="mt-2">
                    <BoundField label="Live eval pass rate" binding={pack.bindings?.eval_pass_rate} render={(v) => `${Math.round(v * 100)}% (latest completed run)`} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Unit economics */}
      {panel === 'economics' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-gray-800 bg-gray-950/40 p-3.5">
            <p className="text-[11px] text-gray-500 mb-2">Gross margin vs benchmarks <span className="text-gray-700">— {MARGIN_HELP}</span></p>
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <label className="text-[12px] text-gray-400">Current</label>
              <input
                type="number" key={`gm-${pack.updated_at}`} defaultValue={ue.gross_margin_pct ?? ''}
                onBlur={(e) => update.mutate({ unit_economics: { ...ue, gross_margin_pct: e.target.value === '' ? null : Number(e.target.value) } })}
                className="w-20 bg-gray-950/60 border border-gray-700 rounded px-2 py-1 text-[12px] text-white focus:outline-none" placeholder="%"
              />
              <label className="text-[12px] text-gray-400">Target</label>
              <input
                type="number" key={`tm-${pack.updated_at}`} defaultValue={ue.target_margin_pct ?? ''}
                onBlur={(e) => update.mutate({ unit_economics: { ...ue, target_margin_pct: e.target.value === '' ? null : Number(e.target.value) } })}
                className="w-20 bg-gray-950/60 border border-gray-700 rounded px-2 py-1 text-[12px] text-white focus:outline-none" placeholder="%"
              />
            </div>
            {/* Benchmark strip */}
            <div className="space-y-1.5">
              {GROSS_MARGIN_BENCHMARKS.map((b) => {
                const val = 'medianPct' in b && b.medianPct ? b.medianPct : (b as any).rangePct?.[0];
                return (
                  <div key={b.segment} className="flex items-center gap-2">
                    <span className="text-[10px] text-gray-500 w-56 truncate">{b.segment}</span>
                    <div className="flex-1 h-1.5 rounded-full bg-gray-800 relative overflow-hidden">
                      <div className="h-full bg-gray-600 rounded-full" style={{ width: `${val}%` }} />
                      {ue.gross_margin_pct != null && (
                        <div className="absolute top-[-2px] h-3 w-0.5" style={{ left: `${Math.min(100, ue.gross_margin_pct)}%`, background: 'var(--mode-accent)' }} />
                      )}
                    </div>
                    <span className="text-[10px] text-gray-400 w-14 text-right">{'rangePct' in b && b.rangePct ? `${b.rangePct[0]}–${b.rangePct[1]}%` : `${val}%`}</span>
                  </div>
                );
              })}
              <p className="text-[9px] text-gray-700 text-right">source: {GROSS_MARGIN_BENCHMARKS[0].source}</p>
            </div>
          </div>

          <BoundField label="AI COGS — cost / Mtok, isolated from hosting" binding={pack.bindings?.cost_per_mtok} render={(v) => `$${v} per million tokens (30d)`} />

          {/* COGS levers */}
          <div className="rounded-xl border border-gray-800 bg-gray-950/40 p-3.5">
            <p className="text-[11px] text-gray-500 mb-2">COGS levers</p>
            <ul className="space-y-1.5">
              {COGS_LEVERS.map((lever) => {
                const state = (ue.cogs_levers || []).find((l: any) => l.key === lever.key);
                const done = !!state?.done;
                return (
                  <li key={lever.key} className="flex items-start gap-2.5">
                    <button
                      onClick={() => {
                        const others = (ue.cogs_levers || []).filter((l: any) => l.key !== lever.key);
                        update.mutate({ unit_economics: { ...ue, cogs_levers: [...others, { key: lever.key, done: !done }] } });
                      }}
                      className={`mt-0.5 w-4 h-4 rounded border flex-shrink-0 ${done ? 'bg-green-500/30 border-green-500' : 'border-gray-600'}`}
                    />
                    <span>
                      <span className={`block text-[12px] ${done ? 'text-gray-200' : 'text-gray-400'}`}>{lever.label}</span>
                      <span className="block text-[10px] text-gray-600">{lever.help}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Pricing model */}
          <div className="rounded-xl border border-gray-800 bg-gray-950/40 p-3.5">
            <p className="text-[11px] text-gray-500 mb-2">Pricing model <span className="text-gray-700">— {PRICING_HELP}</span></p>
            <div className="flex flex-wrap gap-1.5">
              {PRICING_MODELS.map((pm) => (
                <button
                  key={pm.key}
                  onClick={() => update.mutate({ unit_economics: { ...ue, pricing_model: pm.key } })}
                  className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors ${ue.pricing_model === pm.key ? '' : 'border-gray-700 text-gray-500 hover:text-gray-300'}`}
                  style={ue.pricing_model === pm.key ? { background: 'var(--mode-accent-soft)', borderColor: 'var(--mode-accent-border)', color: 'var(--mode-accent-text)' } : undefined}
                >
                  {pm.label}
                </button>
              ))}
            </div>
            <textarea
              key={`mp-${pack.updated_at}`}
              defaultValue={ue.margin_path_md || ''}
              rows={2}
              placeholder="12–24 month margin expansion path (short narrative)…"
              onBlur={(e) => update.mutate({ unit_economics: { ...ue, margin_path_md: e.target.value } })}
              className="w-full mt-2 bg-gray-950/60 border border-gray-800 focus:border-gray-600 rounded-lg px-3 py-2 text-[12px] text-gray-200 placeholder-gray-700 focus:outline-none resize-y"
            />
          </div>
        </div>
      )}

      {/* Traction */}
      {panel === 'traction' && (
        <div className="space-y-3">
          <div className="grid sm:grid-cols-2 gap-2">
            <BoundField label="Design-partner ROI" binding={pack.bindings?.partner_roi}
              render={(v) => `${v.partners} partners, ${v.active_pilots} in pilot+${v.roi_usd ? `, $${Math.round(v.roi_usd)} documented ROI` : ''}`} />
            <BoundField label="Channel signals (30d)" binding={pack.bindings?.channel_signals}
              render={(v) => (v as any[]).map((s) => `${s.channel || 'untagged'}: ${s.published} published`).join(' · ')} />
          </div>
          <textarea
            key={`tr-${pack.updated_at}`}
            defaultValue={traction.narrative_md || ''}
            rows={6}
            placeholder="Traction narrative: paid pilots, pilot→paid conversions, expansions, retention, reference quotes…"
            onBlur={(e) => update.mutate({ traction: { ...traction, narrative_md: e.target.value } })}
            className="w-full bg-gray-950/60 border border-gray-800 focus:border-gray-600 rounded-xl px-4 py-3 text-[13px] text-gray-200 placeholder-gray-700 focus:outline-none resize-y"
          />
          <div className="rounded-xl border border-gray-800 bg-gray-950/40 p-3.5">
            <p className="text-[10px] uppercase tracking-wide text-gray-600 mb-1.5">Calibration (2026 reference — editable in pitchBenchmarks.ts)</p>
            <ul className="space-y-1">
              {TRACTION_CALIBRATION.map((cal) => (
                <li key={cal.label} className="text-[11px] text-gray-500">
                  <span className="text-gray-400">{cal.label}:</span> {cal.value}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* GTM evidence */}
      {panel === 'gtm' && (
        <div className="space-y-3">
          <div className="grid sm:grid-cols-2 gap-2">
            <BoundField label="Design-partner ROI (from Publisher)" binding={pack.bindings?.partner_roi}
              render={(v) => `${v.partners} partners${v.roi_usd ? `, $${Math.round(v.roi_usd)} ROI` : ''}`} />
            <BoundField label="Active channels (from Publisher)" binding={pack.bindings?.channel_signals}
              render={(v) => (v as any[]).map((s) => s.channel || 'untagged').join(', ')} />
          </div>
          {([
            ['buying_committee_md', 'Buying-committee map', GTM_HELP.buyingCommittee],
            ['pilot_to_paid_md', 'Pilot → paid criteria', GTM_HELP.pilotToPaid],
            ['positioning_md', 'Positioning note', GTM_HELP.positioning],
          ] as const).map(([key, label, help]) => (
            <div key={key} className="rounded-xl border border-gray-800 bg-gray-950/40 p-3.5">
              <p className="text-[12px] text-gray-300 mb-0.5">{label}</p>
              <p className="text-[10px] text-gray-600 mb-1.5">{help}</p>
              <textarea
                key={`${key}-${pack.updated_at}`}
                defaultValue={gtm[key] || ''}
                rows={3}
                onBlur={(e) => update.mutate({ gtm_evidence: { ...gtm, [key]: e.target.value } })}
                className="w-full bg-gray-950/60 border border-gray-800 focus:border-gray-600 rounded-lg px-3 py-2 text-[12px] text-gray-200 focus:outline-none resize-y"
              />
            </div>
          ))}
        </div>
      )}

      {/* Compliance */}
      {panel === 'compliance' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-gray-800 bg-gray-950/40 p-3.5 space-y-2.5">
            {([
              ['eu_ai_act_tier', 'EU AI Act tier classification', 'e.g. minimal / limited / high-risk / prohibited'],
              ['gdpr_status', 'GDPR / UK processor duties', 'lawful basis & LIA status, DLP measures, anonymization approach'],
              ['tdm_audit_status', 'Training data / TDM audit', 'UK Data (Use and Access) Act 2025 — what the models were trained on and under what rights'],
            ] as const).map(([key, label, help]) => (
              <div key={key}>
                <label className="block text-[12px] text-gray-300">{label}</label>
                <p className="text-[10px] text-gray-600 mb-1">{help}</p>
                <input
                  key={`${key}-${pack.updated_at}`}
                  defaultValue={compliance[key] || ''}
                  onBlur={(e) => update.mutate({ compliance: { ...compliance, [key]: e.target.value } })}
                  className="w-full bg-gray-950/60 border border-gray-800 focus:border-gray-600 rounded-lg px-3 py-1.5 text-[12px] text-gray-200 focus:outline-none"
                />
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-gray-800 bg-gray-950/40 p-3.5">
            <p className="text-[10px] uppercase tracking-wide text-gray-600 mb-1.5">EU AI Act timeline (static reference)</p>
            <ul className="space-y-1">
              {EU_AI_ACT_TIMELINE.map((t) => (
                <li key={t.item} className="text-[11px] text-gray-500"><span className="text-gray-400 font-mono">{t.date}</span> — {t.item}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Moat */}
      {panel === 'moat' && (
        <textarea
          key={`moat-${pack.updated_at}`}
          defaultValue={pack.moat_statement_md || ''}
          rows={8}
          placeholder='The moat statement. ("Our code is proprietary" is an anti-answer — data flywheel, workflow embedding, switching costs.)'
          onBlur={(e) => { if (e.target.value !== (pack.moat_statement_md || '')) update.mutate({ moat_statement_md: e.target.value }); }}
          className="w-full bg-gray-950/60 border border-gray-800 focus:border-gray-600 rounded-xl px-4 py-3 text-[13px] text-gray-200 placeholder-gray-700 focus:outline-none resize-y"
        />
      )}
    </div>
  );
}
