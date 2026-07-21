import { useState } from 'react';
import { useLocalSpecs, useScanProject, useUpdateProject } from '../../hooks/useProjects';
import { motion, AnimatePresence } from 'framer-motion';
import { MarkdownPreview } from '../Shared/MarkdownPreview';

export function LocalSpecs({ project }: { project: any }) {
  const { data: specs = [], isLoading } = useLocalSpecs(project.id);
  const scanProject = useScanProject();
  const updateProject = useUpdateProject();
  const [localDir, setLocalDir] = useState(project.local_directory || '');
  const [expandedSpec, setExpandedSpec] = useState<string | null>(null);
  const [dirEditing, setDirEditing] = useState(!project.local_directory);

  async function handleSetDir(e: React.FormEvent) {
    e.preventDefault();
    if (!localDir.trim()) return;
    await updateProject.mutateAsync({ id: project.id, local_directory: localDir.trim() });
    setDirEditing(false);
    // Auto-scan after setting directory
    scanProject.mutate({ projectId: project.id, localDirectory: localDir.trim() });
  }

  async function handleScan() {
    if (project.local_directory) {
      scanProject.mutate({ projectId: project.id, localDirectory: project.local_directory });
    }
  }

  return (
    <div className="space-y-4">
      {/* Local directory config */}
      <div className="bg-gray-900 border border-gray-800 rounded-lg p-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-medium text-gray-300">Local Directory</h3>
          {project.local_directory && !dirEditing && (
            <div className="flex gap-2">
              <button
                onClick={() => setDirEditing(true)}
                className="text-xs text-gray-500 hover:text-gray-300"
              >
                Change
              </button>
              <button
                onClick={handleScan}
                disabled={scanProject.isPending}
                className="px-3 py-1 rounded-md text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white transition-colors disabled:opacity-50"
              >
                {scanProject.isPending ? 'Scanning...' : 'Scan Now'}
              </button>
            </div>
          )}
        </div>

        {dirEditing || !project.local_directory ? (
          <form onSubmit={handleSetDir} className="flex gap-2">
            <input
              value={localDir}
              onChange={(e) => setLocalDir(e.target.value)}
              placeholder="/Users/you/projects/my-project"
              className="flex-1 bg-gray-800 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="submit"
              className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm transition-colors"
            >
              Set & Scan
            </button>
            {project.local_directory && (
              <button
                type="button"
                onClick={() => { setDirEditing(false); setLocalDir(project.local_directory); }}
                className="px-3 py-2 rounded-lg text-gray-500 hover:text-white text-sm"
              >
                Cancel
              </button>
            )}
          </form>
        ) : (
          <code className="text-xs text-gray-500 font-mono">{project.local_directory}</code>
        )}

        {scanProject.isError && (
          <p className="mt-2 text-xs text-red-400">
            Scan failed. Is the scanner running? ({`npm run dev:scanner`})
          </p>
        )}

        {scanProject.isSuccess && scanProject.data && (
          <p className="mt-2 text-xs text-green-400">
            Found {scanProject.data.files_found} markdown files
          </p>
        )}
      </div>

      {/* Loading */}
      {isLoading && <div className="text-gray-500 text-sm">Loading specs...</div>}

      {/* Spec files list */}
      {specs.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-gray-400">
            Discovered Spec Files ({specs.length})
          </h3>
          <AnimatePresence>
            {specs.map((spec: any) => (
              <motion.div
                key={spec.id}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-gray-900 border border-gray-800 rounded-lg overflow-hidden"
              >
                <button
                  onClick={() => setExpandedSpec(expandedSpec === spec.id ? null : spec.id)}
                  className="w-full flex items-center justify-between p-3 hover:bg-gray-800/50 transition-colors text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-gray-500">📄</span>
                    <span className="text-sm text-white font-mono truncate">{spec.file_path}</span>
                  </div>
                  <div className="flex items-center gap-3 flex-shrink-0">
                    <span className="text-xs text-gray-600">
                      {formatBytes(spec.size_bytes)}
                    </span>
                    <span className="text-xs text-gray-600">
                      {new Date(spec.last_modified).toLocaleDateString()}
                    </span>
                    <svg
                      className={`w-4 h-4 text-gray-500 transition-transform ${expandedSpec === spec.id ? 'rotate-180' : ''}`}
                      fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </button>

                {expandedSpec === spec.id && (
                  <div className="border-t border-gray-800 p-4 max-h-96 overflow-y-auto">
                    <MarkdownPreview content={spec.content} />
                  </div>
                )}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}

      {!isLoading && specs.length === 0 && project.local_directory && (
        <p className="text-center text-gray-600 py-6 text-sm">
          No markdown files found. Click "Scan Now" to search.
        </p>
      )}

      {!project.local_directory && (
        <p className="text-center text-gray-600 py-6 text-sm">
          Set a local directory above to discover spec files.
        </p>
      )}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}
