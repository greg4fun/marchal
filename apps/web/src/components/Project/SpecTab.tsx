import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useUpdateProject } from '../../hooks/useProjects';
import { MarkdownPreview } from '../Shared/MarkdownPreview';
import { SpecButton } from './SpecButton';

// "Specification" tab: the living SPEC.md plus the canonical Goal / Problem /
// Solution fields. The fields are the source of truth for those three sections
// (rendered into SPEC.md by the memory blueprint); agents maintain the rest
// (Capabilities / Architecture / Recent decisions) on every run.

const FUNDAMENTALS: { key: 'goal' | 'problem' | 'solution'; label: string; placeholder: string }[] = [
  { key: 'goal', label: 'Goal', placeholder: 'The outcome this project exists to reach' },
  { key: 'problem', label: 'Problem', placeholder: 'The problem it solves, and for whom' },
  { key: 'solution', label: 'Solution', placeholder: 'How it solves the problem' },
];

function FundamentalField({ label, value, placeholder, canEdit, onSave }: {
  label: string;
  value: string;
  placeholder: string;
  canEdit: boolean;
  onSave: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  if (!editing) {
    return (
      <button
        type="button"
        disabled={!canEdit}
        onClick={() => { setDraft(value); setEditing(true); }}
        className="text-left rounded-lg border border-gray-800 bg-gray-950/60 px-3 py-2 hover:border-gray-700 disabled:cursor-default transition-colors"
        title={canEdit ? `Edit ${label}` : undefined}
      >
        <div className="text-[10px] uppercase tracking-wide text-gray-600">{label}</div>
        <div className={`text-sm leading-snug ${value ? 'text-gray-200' : 'text-gray-600 italic'}`}>
          {value || placeholder}
        </div>
      </button>
    );
  }

  return (
    <div className="rounded-lg border border-indigo-700/60 bg-gray-950/60 px-3 py-2">
      <div className="text-[10px] uppercase tracking-wide text-gray-600 mb-1">{label}</div>
      <textarea
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setEditing(false);
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { onSave(draft.trim()); setEditing(false); }
        }}
        rows={3}
        placeholder={placeholder}
        className="w-full bg-transparent text-sm text-gray-200 placeholder-gray-700 focus:outline-none resize-y"
      />
      <div className="flex gap-2 mt-1">
        <button
          onClick={() => { onSave(draft.trim()); setEditing(false); }}
          className="px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors"
        >
          Save
        </button>
        <button onClick={() => setEditing(false)} className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-400 text-xs transition-colors">
          Cancel
        </button>
      </div>
    </div>
  );
}

export function SpecTab({ project, canEdit }: { project: any; canEdit: boolean }) {
  const updateProject = useUpdateProject();
  const specMd: string = project.spec_md || '';
  // Same shape rule as the API: ## Goal plus at least two other known sections.
  const isLivingSpec = /^## Goal[ \t]*$/mi.test(specMd)
    && ['Problem', 'Solution', 'Capabilities', 'Architecture', 'Recent decisions']
      .filter((s) => new RegExp(`^## ${s}[ \\t]*$`, 'mi').test(specMd)).length >= 2;

  return (
    <div className="space-y-4">
      {/* Canonical fundamentals — editable here, mirrored into SPEC.md on disk */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {FUNDAMENTALS.map((f) => (
          <FundamentalField
            key={f.key}
            label={f.label}
            placeholder={f.placeholder}
            value={project[f.key] || ''}
            canEdit={canEdit}
            onSave={(value) => updateProject.mutate({ id: project.id, [f.key]: value || null })}
          />
        ))}
      </div>

      {/* The living spec document */}
      <div className="rounded-xl border border-gray-800 bg-gray-950/40">
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-gray-800">
          <h3 className="text-sm font-semibold text-white flex-1">SPEC.md</h3>
          {canEdit && (
            <Link
              to={`/project/${project.slug}/spec`}
              className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm transition-colors"
              title="Edit the raw spec markdown"
            >
              Edit raw
            </Link>
          )}
          {canEdit && <SpecButton projectId={project.id} />}
        </div>
        <div className="px-4 py-4">
          {specMd ? (
            <>
              {!isLivingSpec && (
                <div className="mb-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300">
                  This is free-form spec text (not the living-spec format). Generate SPEC to bootstrap a
                  structured spec that agents keep current — it will replace this text.
                </div>
              )}
              <MarkdownPreview content={specMd} className="text-sm" />
            </>
          ) : (
            <div className="text-sm text-gray-500 space-y-2">
              <p>No specification yet.</p>
              <p>
                {canEdit
                  ? 'Use "Create SPEC" above to have the prompt agent explore the repo and write a living SPEC.md (Goal, Problem, Solution, Capabilities, Architecture, Recent decisions). Every agent run keeps it current afterwards.'
                  : 'A specification has not been generated for this project yet.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
