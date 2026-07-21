import { useState } from 'react';
import { useNotes, useCreateNote, useUpdateNote, useDeleteNote, useConvertNoteToTask } from '../../hooks/useProjects';
import { api, scanner, defaultTerminalUrl } from '../../lib/api';
import { MarkdownPreview } from '../Shared/MarkdownPreview';
import { motion } from 'framer-motion';

const TYPE_ICONS: Record<string, string> = {
  text: '📝',
  voice: '🎤',
  photo: '📷',
  link: '🔗',
  ai_insight: '🤖',
};

function getDatePresets(): Array<{ label: string; value: string }> {
  const today = new Date();
  const fmt = (d: Date) => d.toISOString().split('T')[0];
  const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
  return [
    { label: 'Today', value: fmt(today) },
    { label: 'Tomorrow', value: fmt(tomorrow) },
    { label: 'No date', value: '' },
  ];
}

export function NotesFeed({ projectId, localDirectory }: { projectId: string; localDirectory?: string | null }) {
  const { data: notes = [], isLoading } = useNotes(projectId);
  const createNote = useCreateNote();
  const updateNote = useUpdateNote();
  const deleteNote = useDeleteNote();
  const convertToTask = useConvertNoteToTask();
  const [content, setContent] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [convertDate, setConvertDate] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportResult, setExportResult] = useState<string | null>(null);

  async function handleExportNotes() {
    if (!localDirectory) return;
    setExporting(true);
    setExportResult(null);
    try {
      // 1. Get formatted notes from API
      const exportData = await api.exportNotes(projectId);
      if (!exportData.notes?.length) {
        setExportResult('No notes to export');
        setExporting(false);
        return;
      }
      // 2. Write to local filesystem via terminal server
      const terminalUrl = await (async () => {
        try {
          const settings = await fetch('/api/settings').then(r => r.json());
          const url = settings.find((s: any) => s.key === 'terminal_url')?.value || defaultTerminalUrl();
          return url.replace(/^wss:\/\//, 'https://').replace(/^ws:\/\//, 'http://');
        } catch { return 'https://localhost:3000'; }
      })();
      const writeResult = await fetch(`${terminalUrl}/export-notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ directory: localDirectory, notes: exportData.notes }),
      }).then(r => r.json());
      if (writeResult.success) {
        setExportResult(`Exported ${writeResult.written} notes to ${writeResult.directory} (${writeResult.skipped} unchanged)`);
      } else {
        setExportResult(`Error: ${writeResult.error}`);
      }
    } catch (err: any) {
      setExportResult(`Export failed: ${err.message}`);
    }
    setExporting(false);
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!content.trim()) return;
    await createNote.mutateAsync({ projectId, content: content.trim() });
    setContent('');
  }

  async function handleDelete(noteId: string) {
    if (!confirm('Delete this note?')) return;
    await deleteNote.mutateAsync(noteId);
  }

  function startEditing(note: any) {
    setEditingId(note.id);
    setEditContent(note.content);
    setExpandedId(note.id);
  }

  async function saveEdit(noteId: string) {
    if (!editContent.trim()) return;
    await updateNote.mutateAsync({ id: noteId, content: editContent.trim() });
    setEditingId(null);
  }

  function downloadMarkdown(note: any) {
    const title = note.content.split('\n')[0].replace(/^#+\s*/, '').substring(0, 50).replace(/[^a-zA-Z0-9-_ ]/g, '');
    const blob = new Blob([note.content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title || 'note'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadPdf(note: any) {
    const title = note.content.split('\n')[0].replace(/^#+\s*/, '').substring(0, 50).replace(/[^a-zA-Z0-9-_ ]/g, '');
    const win = window.open('', '_blank');
    if (!win) return;
    // Escape HTML to prevent XSS in the generated page
    const escaped = note.content
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    win.document.write(`<!DOCTYPE html><html><head><title>${title || 'Note'}</title>
      <style>body{font-family:system-ui,sans-serif;max-width:700px;margin:40px auto;padding:0 20px;line-height:1.6;white-space:pre-wrap;}</style>
      </head><body>${escaped}</body></html>`);
    win.document.close();
    win.print();
  }

  async function handleConvert(noteId: string) {
    await convertToTask.mutateAsync({ noteId, due_date: convertDate || undefined });
    setConvertingId(null);
    setConvertDate('');
  }

  if (isLoading) return <div className="text-gray-500">Loading notes...</div>;

  return (
    <div className="space-y-4">
      {/* Add note */}
      <form onSubmit={handleAdd} className="space-y-2">
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Write a note (markdown supported)..."
          className="w-full bg-gray-800 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y font-mono text-sm"
          rows={4}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              handleAdd(e);
            }
          }}
        />
        <div className="flex justify-between items-center">
          <span className="text-xs text-gray-600">Cmd+Enter to save</span>
          <button
            type="submit"
            disabled={createNote.isPending || !content.trim()}
            className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors disabled:opacity-50"
          >
            Add Note
          </button>
        </div>
      </form>

      {/* Export button */}
      {localDirectory && notes.length > 0 && (
        <div className="flex items-center gap-3 mb-3">
          <button
            onClick={handleExportNotes}
            disabled={exporting}
            className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-indigo-400 transition-colors disabled:opacity-50"
          >
            {exporting ? (
              <>
                <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                Exporting...
              </>
            ) : (
              <>
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                Export to local directory
              </>
            )}
          </button>
          {exportResult && (
            <span className={`text-xs ${exportResult.startsWith('Error') || exportResult.startsWith('Export failed') ? 'text-red-400' : 'text-green-400'}`}>
              {exportResult}
            </span>
          )}
        </div>
      )}

      {/* Notes list */}
      {notes.map((note: any) => (
        <motion.div
          key={note.id}
          initial={{ opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-gray-900 border border-gray-800 rounded-lg overflow-hidden"
        >
          <div
            className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-gray-800/50 transition-colors"
            onClick={() => setExpandedId(expandedId === note.id ? null : note.id)}
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span className="text-gray-500 text-sm">{expandedId === note.id ? '▼' : '▶'}</span>
              <span className="text-xs">{TYPE_ICONS[note.note_type] || '📝'}</span>
              <span className="text-sm text-gray-300 truncate">{note.content.split('\n')[0].replace(/^#+\s*/, '').substring(0, 80)}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
              <span className="text-xs text-gray-600">
                {new Date(note.created_at).toLocaleDateString()}
              </span>
              {(note.note_type === 'text' || !note.note_type) && (
                <>
                  <button
                    onClick={() => editingId === note.id ? setEditingId(null) : startEditing(note)}
                    className="text-xs text-gray-500 hover:text-amber-400 transition-colors"
                    title="Edit note"
                  >
                    Edit
                  </button>
                  <div className="relative group/dl">
                    <button
                      className="text-xs text-gray-500 hover:text-green-400 transition-colors"
                      title="Download note"
                    >
                      ↓
                    </button>
                    <div className="absolute right-0 top-full mt-1 bg-gray-800 border border-gray-700 rounded-lg shadow-xl z-10 hidden group-hover/dl:block min-w-[120px]">
                      <button
                        onClick={() => downloadMarkdown(note)}
                        className="block w-full text-left px-3 py-1.5 text-xs text-gray-300 hover:bg-gray-700 rounded-t-lg"
                      >
                        Markdown (.md)
                      </button>
                      <button
                        onClick={() => downloadPdf(note)}
                        className="block w-full text-left px-3 py-1.5 text-xs text-gray-300 hover:bg-gray-700 rounded-b-lg"
                      >
                        PDF (print)
                      </button>
                    </div>
                  </div>
                </>
              )}
              <button
                onClick={() => { setConvertingId(convertingId === note.id ? null : note.id); setConvertDate(''); }}
                className="text-xs text-indigo-400/60 hover:text-indigo-400 transition-colors"
                title="Convert to task"
              >
                → Task
              </button>
              <button
                onClick={() => handleDelete(note.id)}
                className="text-gray-600 hover:text-red-400 transition-colors"
                title="Delete note"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
          {expandedId === note.id && (
            <div className="px-4 pb-4 border-t border-gray-800/50">
              {editingId === note.id ? (
                <div className="pt-3 space-y-2">
                  <textarea
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        e.preventDefault();
                        saveEdit(note.id);
                      }
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    className="w-full bg-gray-800 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y font-mono text-sm"
                    rows={8}
                    autoFocus
                  />
                  <div className="flex justify-between items-center">
                    <span className="text-xs text-gray-600">Cmd+Enter to save, Esc to cancel</span>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1.5 rounded-lg text-gray-400 hover:text-white text-xs transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => saveEdit(note.id)}
                        disabled={updateNote.isPending || !editContent.trim()}
                        className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors disabled:opacity-50"
                      >
                        {updateNote.isPending ? 'Saving...' : 'Save'}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="prose-sm pt-3">
                  <MarkdownPreview content={note.content} />
                </div>
              )}
            </div>
          )}

          {/* Convert to task panel */}
          {convertingId === note.id && (
            <div className="mt-3 pt-3 border-t border-gray-800 space-y-2">
              <div className="text-xs text-gray-500">Set due date (optional):</div>
              <div className="flex items-center gap-2 flex-wrap">
                {getDatePresets().map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setConvertDate(preset.value)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors ${
                      convertDate === preset.value
                        ? 'bg-indigo-600 text-white'
                        : 'bg-gray-800 text-gray-400 hover:text-white hover:bg-gray-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
                <input
                  type="date"
                  value={convertDate}
                  onChange={(e) => setConvertDate(e.target.value)}
                  className="bg-gray-800 rounded px-2 py-1 text-[11px] text-gray-300 border border-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleConvert(note.id)}
                  disabled={convertToTask.isPending}
                  className="px-3 py-1 rounded text-xs bg-indigo-600 hover:bg-indigo-500 text-white transition-colors disabled:opacity-50"
                >
                  {convertToTask.isPending ? 'Converting...' : 'Convert to Task'}
                </button>
                <button
                  onClick={() => setConvertingId(null)}
                  className="px-3 py-1 rounded text-xs text-gray-400 hover:text-white transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </motion.div>
      ))}

      {notes.length === 0 && (
        <p className="text-center text-gray-600 py-8">No notes yet. Add one above.</p>
      )}
    </div>
  );
}
