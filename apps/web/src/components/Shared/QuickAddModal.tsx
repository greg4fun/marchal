import { useState, useEffect, useRef } from 'react';
import { useCreateProject, useCreateNote, useCreateTask, useDashboard, useCaptureInbox, useCaptureInboxVoice, useUpdateProject } from '../../hooks/useProjects';
import { api, defaultTerminalUrl } from '../../lib/api';
import { motion, AnimatePresence } from 'framer-motion';

type Mode = 'task' | 'note' | 'capture' | 'project';

const PROJECT_ICONS = ['🚀', '💡', '🔥', '⚡', '🎯', '🛠️', '📱', '🌐', '🤖', '📊', '🎨', '🔬', '💰', '🏗️', '🧪', '📡', '🎮', '🧠', '💎', '🌟'];

function getDatePresets(): Array<{ label: string; value: string }> {
  const today = new Date();
  const fmt = (d: Date) => d.toISOString().split('T')[0];
  const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
  const daysUntilSun = (7 - today.getDay()) % 7 || 7;
  const thisSunday = new Date(today); thisSunday.setDate(thisSunday.getDate() + daysUntilSun);
  const nextSunday = new Date(thisSunday); nextSunday.setDate(nextSunday.getDate() + 7);
  return [
    { label: 'Today', value: fmt(today) },
    { label: 'Tomorrow', value: fmt(tomorrow) },
    { label: 'This Sunday', value: fmt(thisSunday) },
    { label: 'Next Sunday', value: fmt(nextSunday) },
  ];
}

export function QuickAddModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>('task');
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('🚀');
  const [content, setContent] = useState('');
  const [projectId, setProjectId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  // Keyboard-first (spec §10): Escape closes from anywhere in the modal.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const { data: dashboard } = useDashboard();
  const createProject = useCreateProject();
  const updateProject = useUpdateProject();
  const createNote = useCreateNote();
  const createTask = useCreateTask();
  const captureInbox = useCaptureInbox();
  const captureVoice = useCaptureInboxVoice();
  const [setupGit, setSetupGit] = useState(true);
  const [settingUp, setSettingUp] = useState(false);
  const [setupResult, setSetupResult] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName('');
      setContent('');
      setDueDate('');
      setProjectId('');
      setTimeout(() => {
        if (mode === 'project') inputRef.current?.focus();
        else textRef.current?.focus();
      }, 100);
    }
    // Intentionally only depends on `open`: typed name/content must survive mode switches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function slugify(text: string) {
    return text.toLowerCase().replace(/[^\w\s-]/g, '').replace(/[\s_]+/g, '-').replace(/^-+|-+$/g, '').substring(0, 60);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (mode === 'project') {
        const slug = slugify(name);
        const project = await createProject.mutateAsync({ name, slug, icon });

        // Auto git setup if enabled
        if (setupGit && project?.id) {
          setSettingUp(true);
          setSetupResult(null);
          try {
            // Get terminal server URL
            const settings = await fetch('/api/settings').then(r => r.json()).catch(() => []);
            const termUrl = (settings.find?.((s: any) => s.key === 'terminal_url')?.value || defaultTerminalUrl()).replace(/^wss:\/\//, 'https://').replace(/^ws:\/\//, 'http://');
            // Get fleet machines for SSH key distribution
            const machines = await api.getMachinesList().catch(() => []);
            // Get projects root from settings
            const rootSetting = settings.find?.((s: any) => s.key === 'projects_root');
            const projectsRoot = rootSetting?.value || undefined;

            const result = await fetch(`${termUrl}/setup-project`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ slug, projectsRoot, machines }),
            }).then(r => r.json());

            if (result.projectDir) {
              // Update project with local_directory
              await updateProject.mutateAsync({ id: project.id, local_directory: result.projectDir });
            }
            setSetupResult(result.success ? `Git repo ready: ${result.steps?.length || 0} steps` : `Setup had errors: ${result.errors?.join(', ')}`);
          } catch (err: any) {
            setSetupResult(`Git setup failed: ${err.message}`);
          }
          setSettingUp(false);
        }
      } else if (mode === 'note') {
        await createNote.mutateAsync({ projectId, content });
      } else if (mode === 'capture') {
        // Send to inbox with due_date if set
        await captureInbox.mutateAsync({ content, due_date: dueDate || undefined });
      } else {
        if (projectId) {
          await createTask.mutateAsync({ projectId, title: content, due_date: dueDate || undefined });
        } else {
          // No project selected — send to inbox with due_date
          await captureInbox.mutateAsync({ content, due_date: dueDate || undefined });
        }
      }
      onClose();
    } catch (err: any) {
      alert(err.message);
    }
  }

  if (!open) return null;

  const isPending = createProject.isPending || createNote.isPending || createTask.isPending || captureInbox.isPending;
  const datePresets = getDatePresets();

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-start justify-center pt-[20vh]" onClick={onClose}>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm"
        />
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: -10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: -10 }}
          className="relative bg-gray-900 rounded-xl border border-gray-700 shadow-2xl w-full max-w-lg p-0 overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex border-b border-gray-800">
            {(['task', 'note', 'capture', 'project'] as Mode[]).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`flex-1 px-4 py-3 text-sm font-medium capitalize transition-colors ${
                  mode === m ? 'text-white bg-gray-800' : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                {m === 'task' ? 'Add Task' : m === 'capture' ? 'Quick Capture' : m === 'project' ? 'New Project' : 'Add Note'}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="p-4 space-y-4">
            {mode === 'capture' ? (
              <div className="space-y-3">
                <textarea
                  ref={textRef}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Capture any idea, thought, or reminder..."
                  className="w-full bg-gray-800 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                  rows={3}
                />
                <div className="flex items-center gap-2 text-xs text-gray-500">
                  <span>or</span>
                </div>
                <CaptureVoiceRecorder onSaved={onClose} />
              </div>
            ) : mode === 'project' ? (
              <>
                <div className="flex gap-3 items-center">
                  <div className="relative group">
                    <button
                      type="button"
                      className="w-12 h-12 rounded-lg bg-gray-800 flex items-center justify-center text-2xl hover:bg-gray-700 transition-colors"
                      onClick={() => {
                        const idx = PROJECT_ICONS.indexOf(icon);
                        setIcon(PROJECT_ICONS[(idx + 1) % PROJECT_ICONS.length]);
                      }}
                    >
                      {icon}
                    </button>
                  </div>
                  <input
                    ref={inputRef}
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Project name..."
                    className="flex-1 bg-gray-800 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-lg"
                    required
                  />
                </div>
                {name && (
                  <p className="text-xs text-gray-500 px-1">
                    Slug: {slugify(name)}
                  </p>
                )}
                <label className="flex items-center gap-2 px-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={setupGit}
                    onChange={(e) => setSetupGit(e.target.checked)}
                    className="rounded border-gray-600 bg-gray-800 text-indigo-500 focus:ring-indigo-500"
                  />
                  <span className="text-xs text-gray-400">Set up git repo + remote (Studio bare repo)</span>
                </label>
                {settingUp && (
                  <div className="flex items-center gap-2 px-1 text-xs text-indigo-400">
                    <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Setting up git repository...
                  </div>
                )}
                {setupResult && (
                  <p className={`text-xs px-1 ${setupResult.includes('failed') || setupResult.includes('errors') ? 'text-amber-400' : 'text-green-400'}`}>
                    {setupResult}
                  </p>
                )}
              </>
            ) : (
              <>
                <select
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  className="w-full bg-gray-800 rounded-lg px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">📥 Inbox (no project)</option>
                  {dashboard?.projects?.map((p: any) => (
                    <option key={p.id} value={p.id}>{p.icon} {p.name}</option>
                  ))}
                </select>
                <textarea
                  ref={textRef}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder={mode === 'note' ? 'Write a note...' : 'Task title...'}
                  className="w-full bg-gray-800 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                  rows={mode === 'note' ? 3 : 1}
                  required
                />
                {mode === 'task' && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      {datePresets.map((preset) => (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() => setDueDate(dueDate === preset.value ? '' : preset.value)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                            dueDate === preset.value
                              ? 'bg-indigo-600 text-white'
                              : 'bg-gray-800 text-gray-400 hover:text-white hover:bg-gray-700'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                      <input
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="bg-gray-800 rounded-lg px-3 py-1.5 text-xs text-gray-300 focus:outline-none focus:ring-1 focus:ring-indigo-500 border border-gray-700"
                      />
                    </div>
                    {dueDate && (
                      <p className="text-xs text-gray-500">Due: {new Date(dueDate + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</p>
                    )}
                  </div>
                )}
              </>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
              >
                Cancel
              </button>
              {mode !== 'capture' || content ? (
                <button
                  type="submit"
                  disabled={isPending || (mode === 'capture' && !content)}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition-colors disabled:opacity-50"
                >
                  {isPending ? 'Saving...' : mode === 'capture' ? 'Capture Text' : 'Save'}
                </button>
              ) : null}
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

function CaptureVoiceRecorder({ onSaved }: { onSaved: () => void }) {
  const [recording, setRecording] = useState(false);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number>(0);
  const captureVoice = useCaptureInboxVoice();

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const base64 = await blobToBase64(blob);
        await captureVoice.mutateAsync(base64);
        onSaved();
      };

      mediaRecorder.start(1000);
      setRecording(true);
      setDuration(0);
      timerRef.current = window.setInterval(() => setDuration(d => d + 1), 1000);
    } catch {
      setError('Microphone access denied.');
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && recording) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      clearInterval(timerRef.current);
    }
  }

  const mins = Math.floor(duration / 60);
  const secs = duration % 60;

  return (
    <div className="bg-gray-800/50 border border-gray-700 rounded-lg p-3">
      {error && <p className="text-xs text-red-400 mb-2">{error}</p>}
      <div className="flex items-center gap-3">
        {!recording ? (
          <button
            type="button"
            onClick={startRecording}
            disabled={captureVoice.isPending}
            className="w-10 h-10 rounded-full bg-red-600 hover:bg-red-500 flex items-center justify-center transition-colors flex-shrink-0 disabled:opacity-50"
          >
            <div className="w-3 h-3 rounded-full bg-white" />
          </button>
        ) : (
          <button
            type="button"
            onClick={stopRecording}
            className="w-10 h-10 rounded-full bg-red-600 hover:bg-red-500 flex items-center justify-center transition-colors animate-pulse flex-shrink-0"
          >
            <div className="w-3 h-3 rounded-sm bg-white" />
          </button>
        )}
        <div className="flex-1">
          <p className="text-sm text-gray-300">
            {captureVoice.isPending ? 'Saving voice memo...' : recording ? 'Recording...' : 'Record a voice memo'}
          </p>
          {(recording || duration > 0) && (
            <p className="text-xs text-gray-500 font-mono">
              {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
            </p>
          )}
        </div>
        {recording && (
          <div className="flex gap-0.5 items-end h-5">
            {[...Array(5)].map((_, i) => (
              <div
                key={i}
                className="w-1 bg-red-500 rounded-full animate-pulse"
                style={{ height: `${6 + Math.random() * 14}px`, animationDelay: `${i * 0.1}s` }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(',')[1]);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
