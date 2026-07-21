import { useState, useEffect } from 'react';
import { useAiSummarize, useAiResearch } from '../../hooks/useProjects';
import { MarkdownPreview } from '../Shared/MarkdownPreview';

interface AiAnalysisProps {
  project: any;
}

export function AiAnalysis({ project }: AiAnalysisProps) {
  const summarize = useAiSummarize();
  const research = useAiResearch();
  const [summaryData, setSummaryData] = useState<{ short_summary: string; long_summary: string } | null>(null);
  const [researchData, setResearchData] = useState<string | null>(null);
  const [expandedSection, setExpandedSection] = useState<'short' | 'long' | 'research' | null>(null);

  // Load existing AI data from project
  useEffect(() => {
    if (project.ai_recommendation) {
      try {
        const parsed = JSON.parse(project.ai_recommendation);
        if (parsed.short_summary) setSummaryData(parsed);
      } catch { /* not JSON, ignore */ }
    }
  }, [project.ai_recommendation]);

  async function handleSummarize() {
    const result = await summarize.mutateAsync(project.id);
    setSummaryData(result);
    setExpandedSection('short');
  }

  async function handleResearch() {
    const result = await research.mutateAsync(project.id);
    setResearchData(result.research);
    setExpandedSection('research');
  }

  return (
    <div className="space-y-4">
      {/* Action buttons */}
      <div className="flex gap-2 flex-wrap">
        <button
          onClick={handleSummarize}
          disabled={summarize.isPending}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium transition-colors disabled:opacity-50"
        >
          {summarize.isPending ? (
            <>
              <span className="animate-spin inline-block w-4 h-4 border-2 border-white/30 border-t-white rounded-full" />
              Summarizing...
            </>
          ) : (
            <>AI Summary</>
          )}
        </button>
        <button
          onClick={handleResearch}
          disabled={research.isPending}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-sm font-medium transition-colors disabled:opacity-50"
        >
          {research.isPending ? (
            <>
              <span className="animate-spin inline-block w-4 h-4 border-2 border-white/30 border-t-white rounded-full" />
              Researching...
            </>
          ) : (
            <>Market Research</>
          )}
        </button>
      </div>

      {/* Error display */}
      {summarize.isError && (
        <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-3 text-sm text-red-400">
          {(summarize.error as Error).message}
        </div>
      )}
      {research.isError && (
        <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-3 text-sm text-red-400">
          {(research.error as Error).message}
        </div>
      )}

      {/* Summary results */}
      {summaryData && (
        <div className="space-y-3">
          {/* Short summary */}
          <div className="bg-gray-800/50 border border-gray-700/50 rounded-lg overflow-hidden">
            <button
              onClick={() => setExpandedSection(expandedSection === 'short' ? null : 'short')}
              className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-800/80 transition-colors"
            >
              <span className="text-sm font-medium text-violet-400">Quick Summary</span>
              <span className="text-gray-500 text-xs">{expandedSection === 'short' ? '▲' : '▼'}</span>
            </button>
            {expandedSection === 'short' && (
              <div className="px-4 pb-4 text-sm text-gray-300 leading-relaxed">
                {summaryData.short_summary}
              </div>
            )}
          </div>

          {/* Long summary */}
          <div className="bg-gray-800/50 border border-gray-700/50 rounded-lg overflow-hidden">
            <button
              onClick={() => setExpandedSection(expandedSection === 'long' ? null : 'long')}
              className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-800/80 transition-colors"
            >
              <span className="text-sm font-medium text-violet-400">Detailed Summary</span>
              <span className="text-gray-500 text-xs">{expandedSection === 'long' ? '▲' : '▼'}</span>
            </button>
            {expandedSection === 'long' && (
              <div className="px-4 pb-4">
                <MarkdownPreview content={summaryData.long_summary} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Research results */}
      {researchData && (
        <div className="bg-gray-800/50 border border-amber-700/30 rounded-lg overflow-hidden">
          <button
            onClick={() => setExpandedSection(expandedSection === 'research' ? null : 'research')}
            className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-800/80 transition-colors"
          >
            <span className="text-sm font-medium text-amber-400">Market Research & Analysis</span>
            <span className="text-gray-500 text-xs">{expandedSection === 'research' ? '▲' : '▼'}</span>
          </button>
          {expandedSection === 'research' && (
            <div className="px-4 pb-4">
              <MarkdownPreview content={researchData} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
