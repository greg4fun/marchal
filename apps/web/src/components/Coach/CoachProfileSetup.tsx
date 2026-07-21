import { useState, useEffect, useRef, useCallback } from 'react';
import { useCoachProfile, useUpdateCoachProfile } from '../../hooks/useCoach';

const QUESTIONS = [
  {
    key: 'strengths',
    label: 'Your Strengths',
    why: 'Knowing your strengths helps the coach suggest work that plays to them, instead of fighting against your nature.',
    placeholder: 'e.g., rapid prototyping, connecting ideas, deep technical work...',
  },
  {
    key: 'flow_work',
    label: 'Flow State Work',
    why: 'Understanding what puts you in flow helps the coach prioritize tasks that energize you, especially on low-energy days.',
    placeholder: 'e.g., building UI components, writing specs, debugging complex systems...',
  },
  {
    key: 'avoidance_patterns',
    label: 'Avoidance Patterns',
    why: 'Everyone avoids certain work. Naming your patterns lets the coach spot them in real time and call them out gently.',
    placeholder: 'e.g., admin tasks, writing docs, making sales calls, finishing the last 10%...',
  },
  {
    key: 'twelve_month_vision',
    label: '12-Month Vision',
    why: 'A clear vision gives the coach a north star to reference when helping you decide where to spend your time.',
    placeholder: 'e.g., one profitable SaaS with 100 paying customers, or...',
  },
  {
    key: 'sabotage_pattern',
    label: 'Self-Sabotage Pattern',
    why: 'Your biggest recurring pattern is the thing that costs you the most. Naming it takes away its power.',
    placeholder: 'e.g., starting new projects when existing ones get hard, perfectionism...',
  },
  {
    key: 'work_style_scores',
    label: 'Work Style Energy',
    why: 'Rating your energy for each work type helps the coach match tasks to your current capacity.',
    type: 'sliders',
  },
  {
    key: 'conflicted_projects',
    label: 'Conflicted Projects',
    why: 'Projects you feel conflicted about drain energy even when you\'re not working on them. Let\'s name them.',
    placeholder: 'e.g., Project X — not sure if the market exists, but I love the tech...',
  },
  {
    key: 'limiting_belief',
    label: 'Limiting Belief',
    why: 'The belief that holds you back most is often invisible until you write it down.',
    placeholder: 'e.g., I\'m not a "real" founder, I always lose interest, I can\'t focus...',
  },
];

export function CoachProfileSetup({ onClose }: { onClose: () => void }) {
  const { data: profile, isLoading } = useCoachProfile();
  const update = useUpdateCoachProfile();
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<Record<string, string>>({});
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (profile) setValues(profile);
  }, [profile]);

  const debouncedSave = useCallback((key: string, value: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      update.mutate({ key, value });
    }, 500);
  }, [update]);

  function handleChange(key: string, value: string) {
    setValues(v => ({ ...v, [key]: value }));
    debouncedSave(key, value);
  }

  const completedCount = QUESTIONS.filter(q => {
    const val = values[q.key];
    return val && val !== '' && val !== '{"building":5,"research":5,"strategy":5,"admin":5}';
  }).length;

  if (isLoading) return null;

  const q = QUESTIONS[step];

  return (
    <div className="fixed inset-0 z-[60] bg-gray-950/95 flex items-center justify-center p-4">
      <div className="w-full max-w-lg space-y-6">
        {/* Progress */}
        <div className="flex items-center justify-between">
          <span className="text-sm text-gray-400">{completedCount} of {QUESTIONS.length} complete</span>
          <button onClick={onClose} className="text-sm text-gray-500 hover:text-white transition-colors">
            Done
          </button>
        </div>
        <div className="h-1.5 bg-gray-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-indigo-500 rounded-full transition-all"
            style={{ width: `${(completedCount / QUESTIONS.length) * 100}%` }}
          />
        </div>

        {/* Step indicator */}
        <div className="flex justify-center gap-1.5">
          {QUESTIONS.map((_, i) => (
            <button
              key={i}
              onClick={() => setStep(i)}
              className={`w-2 h-2 rounded-full transition-colors ${
                i === step ? 'bg-indigo-500' : values[QUESTIONS[i].key] && values[QUESTIONS[i].key] !== '' && values[QUESTIONS[i].key] !== '{"building":5,"research":5,"strategy":5,"admin":5}' ? 'bg-green-500/50' : 'bg-gray-700'
              }`}
            />
          ))}
        </div>

        {/* Question */}
        <div className="space-y-4">
          <div>
            <h2 className="text-xl font-bold text-white">{q.label}</h2>
            <p className="text-sm text-gray-400 mt-1">{q.why}</p>
          </div>

          {q.type === 'sliders' ? (
            <WorkStyleSliders
              value={values.work_style_scores || '{"building":5,"research":5,"strategy":5,"admin":5}'}
              onChange={(v) => handleChange('work_style_scores', v)}
            />
          ) : (
            <textarea
              value={values[q.key] || ''}
              onChange={(e) => handleChange(q.key, e.target.value)}
              placeholder={q.placeholder}
              className="w-full bg-gray-800 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
              rows={4}
              autoFocus
            />
          )}
        </div>

        {/* Navigation */}
        <div className="flex justify-between">
          <button
            onClick={() => setStep(Math.max(0, step - 1))}
            disabled={step === 0}
            className="px-4 py-2 rounded-lg text-gray-400 hover:text-white text-sm disabled:opacity-30 transition-colors"
          >
            Previous
          </button>
          {step < QUESTIONS.length - 1 ? (
            <button
              onClick={() => setStep(step + 1)}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors"
            >
              Next
            </button>
          ) : (
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-500 text-white text-sm font-medium transition-colors"
            >
              Finish
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function WorkStyleSliders({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  let scores = { building: 5, research: 5, strategy: 5, admin: 5 };
  try { scores = { ...scores, ...JSON.parse(value) }; } catch {}

  function handleSlider(key: string, val: number) {
    const updated = { ...scores, [key]: val };
    onChange(JSON.stringify(updated));
  }

  const labels: Record<string, string> = {
    building: 'Building / Coding',
    research: 'Research / Learning',
    strategy: 'Strategy / Planning',
    admin: 'Admin / Operations',
  };

  return (
    <div className="space-y-4">
      {Object.entries(labels).map(([key, label]) => (
        <div key={key}>
          <div className="flex items-center justify-between mb-1">
            <span className="text-sm text-gray-300">{label}</span>
            <span className="text-sm text-indigo-400 font-mono w-6 text-right">
              {(scores as any)[key]}
            </span>
          </div>
          <input
            type="range"
            min={1}
            max={10}
            value={(scores as any)[key]}
            onChange={(e) => handleSlider(key, parseInt(e.target.value))}
            className="w-full h-1.5 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-indigo-500"
          />
        </div>
      ))}
    </div>
  );
}
