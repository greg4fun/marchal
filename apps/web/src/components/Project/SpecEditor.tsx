import { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useProject, useUpdateProject } from '../../hooks/useProjects';
import { MarkdownPreview } from '../Shared/MarkdownPreview';

export function SpecEditor() {
  const { slug } = useParams<{ slug: string }>();
  const { data: project, isLoading } = useProject(slug!);
  const updateProject = useUpdateProject();
  const [content, setContent] = useState('');
  const [saved, setSaved] = useState(true);
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    if (project?.spec_md != null) {
      setContent(project.spec_md);
    }
  }, [project?.spec_md]);

  // Debounced auto-save
  useEffect(() => {
    if (!project || content === (project.spec_md || '')) return;
    setSaved(false);
    const timeout = setTimeout(async () => {
      await updateProject.mutateAsync({ id: project.id, spec_md: content });
      setSaved(true);
    }, 1500);
    return () => clearTimeout(timeout);
  }, [content]);

  // Manual save with Cmd+S
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        if (project) {
          updateProject.mutateAsync({ id: project.id, spec_md: content });
          setSaved(true);
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [project, content]);

  if (isLoading) {
    return <div className="flex items-center justify-center h-64 text-gray-500">Loading...</div>;
  }

  if (!project) {
    return <div className="text-center text-gray-400">Project not found</div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link to={`/project/${slug}`} className="text-sm text-gray-500 hover:text-gray-300">
            ← {project.icon} {project.name}
          </Link>
          <span className="text-gray-700">|</span>
          <h2 className="text-lg font-semibold text-white">Specification</h2>
        </div>
        <div className="flex items-center gap-3">
          <span className={`text-xs ${saved ? 'text-green-500' : 'text-yellow-500'}`}>
            {saved ? 'Saved' : 'Saving...'}
          </span>
          <button
            onClick={() => setPreview(!preview)}
            className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm"
          >
            {preview ? 'Edit' : 'Preview'}
          </button>
        </div>
      </div>

      {preview ? (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-6 max-w-none min-h-[60vh]">
          <MarkdownPreview content={content} />
        </div>
      ) : (
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          className="w-full bg-gray-900 border border-gray-800 rounded-xl p-6 text-gray-200 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none min-h-[60vh]"
          placeholder="Write your project specification in Markdown..."
          spellCheck={false}
        />
      )}
    </div>
  );
}
