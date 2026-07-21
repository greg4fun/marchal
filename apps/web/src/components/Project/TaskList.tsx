import { useState, useEffect, useRef, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTasks, useTasksWithChildren, useCreateTask, useUpdateTask, useDeleteTask, useVoiceToTask, useGenerateCommandPromptFromCode, useCommandPromptGenStatus, useAnalyseTasks, useSummarizeTask, useSummarizeAllTasks, useUpdateProject, useImplementTask } from '../../hooks/useProjects';
import { motion, AnimatePresence } from 'framer-motion';

const PRIORITY_COLORS: Record<string, string> = {
  critical: 'text-red-400',
  high: 'text-orange-400',
  medium: 'text-yellow-400',
  low: 'text-blue-400',
  someday: 'text-gray-500',
};

const PRIORITIES = ['critical', 'high', 'medium', 'low', 'someday'];

export function TaskList({ projectId, subProjects, autoAnalyse }: { projectId: string; subProjects?: any[]; autoAnalyse?: boolean }) {
  const isParent = subProjects && subProjects.length > 0;
  const { data: simpleTasks = [], isLoading: simpleLoading } = useTasks(projectId);
  const { data: parentData, isLoading: parentLoading } = useTasksWithChildren(projectId);

  const tasks = isParent ? (parentData?.tasks || []) : simpleTasks;
  const childTasks = isParent ? (parentData?.childTasks || []) : [];
  const childrenList = isParent ? (parentData?.children || []) : [];
  const isLoading = isParent ? parentLoading : simpleLoading;

  const createTask = useCreateTask();
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const voiceToTask = useVoiceToTask();
  const generatePromptFromCode = useGenerateCommandPromptFromCode();
  const { data: cmdGenStatus } = useCommandPromptGenStatus(projectId);
  const qc = useQueryClient();
  const analyseTasks = useAnalyseTasks();
  const summarizeAll = useSummarizeAllTasks();
  const summarizeTask = useSummarizeTask();
  const updateProject = useUpdateProject();
  const implementTask = useImplementTask();
  const [newTitle, setNewTitle] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showChildTasks, setShowChildTasks] = useState(true);
  const [analysisResult, setAnalysisResult] = useState<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const dragItem = useRef<number | null>(null);
  const dragOverItem = useRef<number | null>(null);

  const startRecording = useCallback(async () => {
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
        chunksRef.current = [];

        // Convert to base64
        const reader = new FileReader();
        reader.onloadend = async () => {
          const base64 = (reader.result as string).split(',')[1];
          setIsTranscribing(true);
          try {
            const result = await voiceToTask.mutateAsync({ projectId, audio_base64: base64 });
            // Handle deploy keyword detection
            if (result.action === 'deploy_confirm') {
              const confirmed = window.confirm(result.message);
              if (confirmed) {
                try {
                  const deployResult = await fetch(`/api/projects/${projectId}/deploy`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ confirmed: true }),
                  }).then(r => r.json());
                  alert(deployResult.message || 'Deployment queued!');
                } catch (err: any) {
                  alert('Deploy failed: ' + err.message);
                }
              }
            }
            // Auto-trigger workflow if flagged
            if (result.workflow_triggered) {
              try {
                await fetch(`/api/projects/${projectId}/workflow/process`, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
              } catch { /* silent */ }
            }
          } catch (err: any) {
            alert('Voice transcription failed: ' + err.message);
          } finally {
            setIsTranscribing(false);
          }
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorder.start();
      setIsRecording(true);
    } catch {
      alert('Microphone access denied');
    }
  }, [projectId, voiceToTask]);

  const stopRecording = useCallback(() => {
    mediaRecorderRef.current?.stop();
    setIsRecording(false);
  }, []);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await createTask.mutateAsync({ projectId, title: newTitle.trim() });
    setNewTitle('');
    // Auto-analyse after adding a task if the toggle is on and there are enough tasks
    if (autoAnalyse && todo.length >= 1) { // will be 2+ after the new task is added
      try { await analyseTasks.mutateAsync(projectId); } catch { /* silent */ }
    }
  }

  async function toggleDone(task: any) {
    const newStatus = task.status === 'done' ? 'todo' : 'done';
    await updateTask.mutateAsync({ id: task.id, status: newStatus });
  }

  async function handleDragEnd() {
    if (dragItem.current === null || dragOverItem.current === null) return;
    if (dragItem.current === dragOverItem.current) return;

    const todo = tasks.filter((t: any) => t.status !== 'done');
    const reordered = [...todo];
    const [removed] = reordered.splice(dragItem.current, 1);
    reordered.splice(dragOverItem.current, 0, removed);

    // Update sort_order for all reordered items
    for (let i = 0; i < reordered.length; i++) {
      if (reordered[i].sort_order !== i) {
        await updateTask.mutateAsync({ id: reordered[i].id, sort_order: i });
      }
    }

    dragItem.current = null;
    dragOverItem.current = null;
  }

  function toggleSelect(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function selectAllTodo() {
    const todoIds = tasks.filter((t: any) => t.status !== 'done').map((t: any) => t.id);
    setSelectedIds(new Set(todoIds));
  }

  const cmdGenInProgress = !!cmdGenStatus?.in_progress || generatePromptFromCode.isPending;

  // When the agent finishes a "from code" generation, the new prompt is imported
  // and the source tasks are marked done server-side — pull both in.
  const cmdGenWasInProgress = useRef(false);
  useEffect(() => {
    if (cmdGenWasInProgress.current && !cmdGenStatus?.in_progress) {
      qc.invalidateQueries({ queryKey: ['command-prompts', projectId] });
      qc.invalidateQueries({ queryKey: ['command-prompts-all'] });
      qc.invalidateQueries({ queryKey: ['tasks', projectId] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    }
    cmdGenWasInProgress.current = !!cmdGenStatus?.in_progress;
  }, [cmdGenStatus?.in_progress, projectId, qc]);

  async function handleGenerateFromCode(taskIds?: string[]) {
    const ids = taskIds || Array.from(selectedIds);
    if (ids.length === 0) return;
    if (!confirm(`Generate a code-aware prompt from ${ids.length} task(s)? The prompt-agent will read the repo — this takes a few minutes and the new prompt appears in the Command Centre when done.`)) return;
    try {
      await generatePromptFromCode.mutateAsync({ projectId, task_ids: ids });
      qc.invalidateQueries({ queryKey: ['command-prompt-gen-status', projectId] });
      if (!taskIds) setSelectedIds(new Set());
    } catch (err: any) {
      alert('Failed to start prompt generation: ' + err.message);
    }
  }

  async function handleAssignToChild(taskId: string, childProjectId: string) {
    await updateTask.mutateAsync({ id: taskId, project_id: childProjectId });
  }

  async function handleImplementNow(task: any) {
    if (!confirm(`Implement "${task.title}" now?\n\nThis creates a prompt from the task, executes it on the fleet agent, and deploys to Cloudflare when the run completes. The task and prompt are marked done automatically.`)) return;
    try {
      const result = await implementTask.mutateAsync({ projectId, taskId: task.id });
      if (result?.message) alert(result.message);
    } catch (err: any) {
      alert('Implement Now failed: ' + err.message);
    }
  }

  if (isLoading) return <div className="text-gray-500">Loading tasks...</div>;

  const todo = tasks.filter((t: any) => t.status !== 'done');
  const done = tasks.filter((t: any) => t.status === 'done');
  const childTodo = childTasks.filter((t: any) => t.status !== 'done');
  const childDone = childTasks.filter((t: any) => t.status === 'done');

  // Group child tasks by project
  const childTasksByProject = childTodo.reduce((acc: Record<string, any[]>, t: any) => {
    const key = t.project_id;
    if (!acc[key]) acc[key] = [];
    acc[key].push(t);
    return acc;
  }, {});

  return (
    <div className="space-y-4">
      {/* Selection toolbar — shows when tasks are selected */}
      {selectedIds.size > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={selectAllTodo}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-800 text-gray-400 hover:text-white hover:bg-gray-700 transition-colors"
          >
            Select All ({todo.length})
          </button>
          <button
            onClick={() => setSelectedIds(new Set())}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-800 text-gray-400 hover:text-white hover:bg-gray-700 transition-colors"
          >
            Clear Selection
          </button>
          <button
            onClick={() => handleGenerateFromCode()}
            disabled={cmdGenInProgress}
            title="Runs this project's prompt-agent in the repo to write a code-aware spec (takes a few minutes)"
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600/20 text-indigo-300 hover:bg-indigo-600/40 hover:text-indigo-200 border border-indigo-500/30 transition-colors disabled:opacity-50 flex items-center gap-1.5"
          >
            {cmdGenInProgress ? (
              <>
                <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                Agent writing prompt…
              </>
            ) : (
              <>⚡ Generate Prompt ({selectedIds.size})</>
            )}
          </button>
        </div>
      )}

      {/* Agent prompt-generation progress (persists after selection clears) */}
      {cmdGenInProgress && selectedIds.size === 0 && (
        <div className="text-xs text-indigo-300/80 flex items-center gap-2">
          <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
          Prompt-agent is reading the repo — the new prompt will appear in the Command Centre when it's done.
        </div>
      )}

      {/* Analyse & Prioritise button + auto toggle */}
      {todo.length >= 2 && (
        <div className="flex items-center gap-2">
          <button
            onClick={async () => {
              try {
                const result = await analyseTasks.mutateAsync(projectId);
                setAnalysisResult(result);
              } catch (err: any) {
                alert('Analysis failed: ' + err.message);
              }
            }}
            disabled={analyseTasks.isPending}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-purple-600/20 text-purple-300 hover:bg-purple-600/40 hover:text-purple-200 border border-purple-500/30 transition-colors disabled:opacity-50 flex items-center gap-1.5"
          >
            {analyseTasks.isPending ? (
              <>
                <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                Analysing...
              </>
            ) : (
              <>
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 4h13M3 8h9m-9 4h6m4 0l4-4m0 0l4 4m-4-4v12" />
                </svg>
                Analyse &amp; Prioritise
              </>
            )}
          </button>
          <button
            onClick={() => updateProject.mutate({ id: projectId, auto_analyse_tasks: autoAnalyse ? 0 : 1 })}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
              autoAnalyse ? 'bg-purple-600/20 text-purple-400 border border-purple-500/30' : 'bg-gray-800 text-gray-500 hover:text-gray-300'
            }`}
            title={autoAnalyse ? 'Auto-analysis runs when tasks are added' : 'Enable automatic analysis on new tasks'}
          >
            {autoAnalyse ? 'Auto-Analyse On' : 'Auto-Analyse Off'}
          </button>
          <button
            onClick={async () => {
              if (!confirm(`Summarize ${todo.length} active task(s)? AI will improve titles and descriptions using raw input as source.`)) return;
              try {
                const result = await summarizeAll.mutateAsync(projectId);
                alert(`Summarized ${result.processed} tasks`);
              } catch (err: any) {
                alert('Summarization failed: ' + err.message);
              }
            }}
            disabled={summarizeAll.isPending}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-cyan-600/20 text-cyan-300 hover:bg-cyan-600/40 border border-cyan-500/30 transition-colors disabled:opacity-50 flex items-center gap-1.5"
          >
            {summarizeAll.isPending ? (
              <>
                <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                Summarizing...
              </>
            ) : 'Summarize All'}
          </button>
        </div>
      )}

      {/* Analysis result */}
      {analysisResult && (
        <div className="bg-purple-500/10 border border-purple-500/20 rounded-lg p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-purple-300">Dependency Analysis</span>
            <button
              onClick={() => setAnalysisResult(null)}
              className="text-gray-500 hover:text-gray-300 text-xs"
            >
              Dismiss
            </button>
          </div>
          <p className="text-sm text-gray-300">{analysisResult.reasoning}</p>
          {analysisResult.dependency_notes?.length > 0 && (
            <div className="space-y-1 mt-2">
              {analysisResult.dependency_notes.map((note: any, i: number) => (
                <div key={i} className="text-xs text-gray-400 flex items-start gap-2">
                  <span className="text-purple-400 font-mono shrink-0">#{note.task_index + 1}</span>
                  <span>{note.note}</span>
                </div>
              ))}
            </div>
          )}
          <p className="text-[10px] text-gray-600 mt-1">Tasks have been reordered. The list above reflects the new dependency order.</p>
        </div>
      )}

      {/* Add task form */}
      <form onSubmit={handleAdd} className="flex gap-2">
        <input
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="Add a task..."
          className="flex-1 bg-gray-800 rounded-lg px-4 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <button
          type="submit"
          disabled={createTask.isPending}
          className="px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition-colors disabled:opacity-50"
        >
          Add
        </button>
        <button
          type="button"
          onClick={isRecording ? stopRecording : startRecording}
          disabled={isTranscribing}
          className={`px-3 py-2.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 flex-shrink-0 ${
            isRecording
              ? 'bg-red-600 hover:bg-red-500 text-white animate-pulse'
              : isTranscribing
              ? 'bg-gray-700 text-gray-400'
              : 'bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white'
          }`}
          title={isRecording ? 'Stop recording' : isTranscribing ? 'Transcribing...' : 'Voice task'}
        >
          {isTranscribing ? (
            <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
          ) : isRecording ? (
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <rect x="6" y="6" width="12" height="12" rx="2" />
            </svg>
          ) : (
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4M12 15a3 3 0 003-3V5a3 3 0 00-6 0v7a3 3 0 003 3z" />
            </svg>
          )}
        </button>
      </form>

      {/* Todo tasks (draggable) */}
      <div className="space-y-1">
        <AnimatePresence>
          {todo.map((task: any, index: number) => (
            <TaskItem
              key={task.id}
              task={task}
              index={index}
              onToggle={() => toggleDone(task)}
              onDelete={() => deleteTask.mutateAsync(task.id)}
              onUpdate={(data) => updateTask.mutateAsync({ id: task.id, ...data })}
              onDragStart={() => { dragItem.current = index; }}
              onDragEnter={() => { dragOverItem.current = index; }}
              onDragEnd={handleDragEnd}
              selected={selectedIds.has(task.id)}
              onSelect={() => toggleSelect(task.id)}
              editing={editingId === task.id}
              onStartEdit={() => setEditingId(task.id)}
              onStopEdit={() => setEditingId(null)}
              childProjects={isParent ? childrenList : undefined}
              onAssign={isParent ? handleAssignToChild : undefined}
              onGeneratePrompt={() => handleGenerateFromCode([task.id])}
              onImplement={() => handleImplementNow(task)}
              onSummarize={async () => {
                try {
                  // Save original input as raw_input before overwriting
                  const rawInput = task.title + (task.description ? '\n' + task.description : '');
                  const result = await summarizeTask.mutateAsync(task.id);
                  await updateTask.mutateAsync({ id: task.id, title: result.title, description: result.description, raw_input: task.raw_input || rawInput });
                } catch (err: any) { alert('Summarize failed: ' + err.message); }
              }}
            />
          ))}
        </AnimatePresence>
      </div>

      {/* Done tasks */}
      {done.length > 0 && (
        <div className="mt-6">
          <h4 className="text-xs text-gray-600 uppercase tracking-wider mb-2">
            Completed ({done.length})
          </h4>
          <div className="space-y-1">
            {done.map((task: any) => (
              <TaskItem
                key={task.id}
                task={task}
                onToggle={() => toggleDone(task)}
                onDelete={() => deleteTask.mutateAsync(task.id)}
                onUpdate={(data) => updateTask.mutateAsync({ id: task.id, ...data })}
                editing={editingId === task.id}
                onStartEdit={() => setEditingId(task.id)}
                onStopEdit={() => setEditingId(null)}
              />
            ))}
          </div>
        </div>
      )}

      {tasks.length === 0 && !isParent && (
        <p className="text-center text-gray-600 py-8">No tasks yet. Add one above.</p>
      )}

      {/* Children's tasks section */}
      {isParent && childTasks.length > 0 && (
        <div className="mt-8 border-t border-gray-800 pt-4">
          <button
            onClick={() => setShowChildTasks(!showChildTasks)}
            className="flex items-center gap-2 mb-3 text-sm text-gray-400 hover:text-white transition-colors"
          >
            <span className="text-xs">{showChildTasks ? '▼' : '▶'}</span>
            <span className="text-xs uppercase tracking-wider font-semibold">
              Sub-project Tasks ({childTodo.length} active, {childDone.length} done)
            </span>
          </button>

          {showChildTasks && (
            <div className="space-y-4">
              {childrenList.map((child: any) => {
                const cTasks = childTasksByProject[child.id];
                if (!cTasks || cTasks.length === 0) return null;
                return (
                  <div key={child.id} className="space-y-1">
                    <h4 className="text-xs text-gray-500 flex items-center gap-1.5 mb-1 px-1">
                      <span>{child.icon || '📁'}</span>
                      <span className="font-medium">{child.name}</span>
                      <span className="text-gray-600">({cTasks.length})</span>
                    </h4>
                    {cTasks.map((task: any) => (
                      <TaskItem
                        key={task.id}
                        task={task}
                        onToggle={() => toggleDone(task)}
                        onDelete={() => deleteTask.mutateAsync(task.id)}
                        onUpdate={(data) => updateTask.mutateAsync({ id: task.id, ...data })}
                        editing={editingId === task.id}
                        onStartEdit={() => setEditingId(task.id)}
                        onStopEdit={() => setEditingId(null)}
                        isChildTask
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {isParent && tasks.length === 0 && childTasks.length === 0 && (
        <p className="text-center text-gray-600 py-8">No tasks yet. Add one above.</p>
      )}
    </div>
  );
}

function TaskItem({
  task, index, onToggle, onDelete, onUpdate, onDragStart, onDragEnter, onDragEnd,
  selected, onSelect, editing, onStartEdit, onStopEdit,
  childProjects, onAssign, isChildTask, onGeneratePrompt, onSummarize, onImplement,
}: {
  task: any;
  index?: number;
  onToggle: () => void;
  onDelete: () => void;
  onUpdate?: (data: any) => Promise<any>;
  onDragStart?: () => void;
  onDragEnter?: () => void;
  onDragEnd?: () => void;
  selected?: boolean;
  onSelect?: () => void;
  editing?: boolean;
  onStartEdit?: () => void;
  onStopEdit?: () => void;
  childProjects?: any[];
  onAssign?: (taskId: string, childProjectId: string) => Promise<void>;
  isChildTask?: boolean;
  onGeneratePrompt?: () => void;
  onSummarize?: () => void;
  onImplement?: () => void;
}) {
  const [editTitle, setEditTitle] = useState(task.title);
  const [editPriority, setEditPriority] = useState(task.priority);
  const [editDescription, setEditDescription] = useState(task.description || '');
  const [editRawInput, setEditRawInput] = useState(task.raw_input || '');
  const [saving, setSaving] = useState(false);
  const [showAssign, setShowAssign] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [implementing, setImplementing] = useState(false);

  // Sync local state when task data changes (e.g. after AI summarization)
  useEffect(() => {
    if (!editing) {
      setEditTitle(task.title);
      setEditPriority(task.priority);
      setEditDescription(task.description || '');
      setEditRawInput(task.raw_input || '');
    }
  }, [task.title, task.description, task.priority, task.raw_input]);

  const isDone = task.status === 'done';
  const draggable = !isDone && onDragStart && !editing;

  async function handleSave() {
    if (!editTitle.trim()) return;
    setSaving(true);
    try {
      await onUpdate?.({
        title: editTitle.trim(),
        priority: editPriority,
        description: editDescription.trim() || null,
        raw_input: editRawInput.trim() || null,
      });
      onStopEdit?.();
    } finally {
      setSaving(false);
    }
  }

  function handleCancel() {
    setEditTitle(task.title);
    setEditPriority(task.priority);
    setEditDescription(task.description || '');
    setEditRawInput(task.raw_input || '');
    onStopEdit?.();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSave(); }
    if (e.key === 'Escape') handleCancel();
  }

  if (editing) {
    return (
      <motion.div
        layout
        className="p-3 rounded-lg bg-gray-900 border-2 border-indigo-500/50 space-y-2"
      >
        <input
          value={editTitle}
          onChange={(e) => setEditTitle(e.target.value)}
          onKeyDown={handleKeyDown}
          className="w-full bg-gray-800 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          autoFocus
        />
        <textarea
          value={editDescription}
          onChange={(e) => setEditDescription(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Description (optional)"
          className="w-full bg-gray-800 rounded-lg px-3 py-2 text-white text-sm placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
          rows={2}
        />
        <div className="bg-gray-800/50 rounded-lg px-3 py-2 border border-gray-700/50">
          <span className="text-[10px] uppercase tracking-wider text-gray-500">Raw input</span>
          <textarea
            value={editRawInput}
            onChange={(e) => setEditRawInput(e.target.value)}
            placeholder="Original task input (for AI summarization source)"
            className="w-full bg-transparent text-xs text-gray-400 mt-0.5 focus:outline-none resize-none placeholder-gray-600"
            rows={2}
          />
        </div>
        <div className="flex items-center gap-2">
          <select
            value={editPriority}
            onChange={(e) => setEditPriority(e.target.value)}
            className="bg-gray-800 text-sm text-gray-300 rounded-lg px-3 py-1.5 border border-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
          <div className="flex-1" />
          <button
            onClick={handleCancel}
            className="px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-white transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !editTitle.trim()}
            className="px-3 py-1.5 rounded-lg text-sm bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition-colors disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -20 }}
      draggable={!!draggable}
      onDragStart={onDragStart}
      onDragEnter={onDragEnter}
      onDragEnd={onDragEnd}
      onDragOver={(e) => e.preventDefault()}
      onDoubleClick={onStartEdit ? onStartEdit : undefined}
      className={`flex items-center gap-3 p-3 rounded-lg bg-gray-900 border group transition-colors ${
        selected ? 'border-emerald-500/50 bg-emerald-500/5' : isChildTask ? 'border-gray-800/50 bg-gray-900/50' : 'border-gray-800'
      } ${isDone ? 'opacity-50' : draggable ? 'cursor-grab active:cursor-grabbing' : ''}`}
    >
      {/* Drag handle */}
      {draggable && (
        <span className="text-gray-700 group-hover:text-gray-500 select-none" title="Drag to reorder">
          &#x2807;
        </span>
      )}

      {/* Selection checkbox (for prompt generation) — not shown on done tasks */}
      {!isDone && onSelect ? (
        <button
          onClick={(e) => { e.stopPropagation(); onSelect(); }}
          className={`w-5 h-5 rounded border-2 flex-shrink-0 flex items-center justify-center transition-colors ${
            selected
              ? 'bg-emerald-600 border-emerald-600 text-white'
              : 'border-gray-600 hover:border-emerald-500'
          }`}
          title="Select for prompt generation"
        >
          {selected && (
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          )}
        </button>
      ) : isDone ? (
        <button
          onClick={onToggle}
          className="w-5 h-5 rounded border-2 flex-shrink-0 flex items-center justify-center bg-indigo-600 border-indigo-600 text-white transition-colors"
          title="Mark as not done"
        >
          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </button>
      ) : null}

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className={`${isDone ? 'line-through text-gray-500' : 'text-white'}`}>
            {task.title}
          </span>
          {isChildTask && task.project_icon && (
            <span className="text-xs text-gray-600" title={task.project_name}>{task.project_icon}</span>
          )}
        </div>
        {task.description && (
          <p className="text-xs text-gray-500 mt-0.5 truncate">{task.description}</p>
        )}
        {task.raw_input && (
          <p className="text-xs text-gray-600 mt-0.5 truncate italic" title={task.raw_input}>📝 {task.raw_input}</p>
        )}
      </div>

      <span className={`text-xs ${PRIORITY_COLORS[task.priority] || 'text-gray-500'}`}>
        {task.priority}
      </span>

      {task.is_next_action === 1 && (
        <span className="text-xs bg-indigo-500/20 text-indigo-300 px-1.5 py-0.5 rounded">next</span>
      )}

      {task.status === 'in_progress' && (
        <span className="text-xs bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded animate-pulse" title="An agent is working on this task">
          ⚙ in progress
        </span>
      )}

      {/* Assign to child project */}
      {childProjects && childProjects.length > 0 && onAssign && !isDone && (
        <div className="relative">
          <button
            onClick={(e) => { e.stopPropagation(); setShowAssign(!showAssign); }}
            className="text-gray-500 hover:text-indigo-400 p-1.5 rounded-lg hover:bg-gray-800 transition-colors"
            title="Assign to sub-project"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 5l7 7-7 7M5 5l7 7-7 7" />
            </svg>
          </button>
          {showAssign && (
            <div className="absolute right-0 top-8 z-10 bg-gray-800 border border-gray-700 rounded-lg shadow-xl py-1 min-w-[180px]">
              <div className="px-3 py-1.5 text-[10px] text-gray-500 uppercase tracking-wider">Move to sub-project</div>
              {childProjects.map((child: any) => (
                <button
                  key={child.id}
                  onClick={async (e) => {
                    e.stopPropagation();
                    await onAssign(task.id, child.id);
                    setShowAssign(false);
                  }}
                  className="w-full text-left px-3 py-1.5 text-sm text-gray-300 hover:bg-gray-700 hover:text-white transition-colors flex items-center gap-2"
                >
                  <span>{child.icon || '📁'}</span>
                  <span>{child.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex items-center gap-1">
        {/* Implement now — full pipeline: task → prompt → execute → deploy */}
        {onImplement && !isDone && (
          <button
            onClick={async (e) => {
              e.stopPropagation();
              setImplementing(true);
              try { await onImplement(); } catch {}
              setImplementing(false);
            }}
            disabled={implementing || task.status === 'in_progress'}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-600/40 hover:text-emerald-200 transition-colors disabled:opacity-50 flex-shrink-0"
            title="Implement now: creates a prompt from this task, executes it, and deploys to Cloudflare when done"
          >
            {implementing || task.status === 'in_progress' ? (
              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
            ) : (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
            )}
            Implement now
          </button>
        )}
        {/* Mark complete button */}
        {!isDone && (
          <button
            onClick={(e) => { e.stopPropagation(); onToggle(); }}
            className="text-gray-500 hover:text-green-400 p-1.5 rounded-lg hover:bg-gray-800 transition-colors"
            title="Mark as complete"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </button>
        )}
        {/* Generate prompt from single task */}
        {onGeneratePrompt && !isDone && (
          <button
            onClick={(e) => { e.stopPropagation(); onGeneratePrompt(); }}
            className="text-gray-500 hover:text-emerald-400 p-1.5 rounded-lg hover:bg-gray-800 transition-colors"
            title="Generate prompt from this task (review before executing)"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
            </svg>
          </button>
        )}
        {/* Summarize task with AI */}
        {onSummarize && !isDone && (
          <button
            onClick={async (e) => {
              e.stopPropagation();
              setSummarizing(true);
              try { await onSummarize(); } catch {}
              setSummarizing(false);
            }}
            disabled={summarizing}
            className={`p-1.5 rounded-lg hover:bg-gray-800 transition-colors ${summarizing ? 'text-cyan-400 animate-pulse' : 'text-gray-500 hover:text-cyan-400'}`}
            title="Improve title & description with AI"
          >
            {summarizing ? (
              <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
            ) : (
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
              </svg>
            )}
          </button>
        )}
        <button
          onClick={onStartEdit}
          className="text-gray-500 hover:text-indigo-400 p-1.5 rounded-lg hover:bg-gray-800 transition-colors"
          title="Edit task"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
          </svg>
        </button>
        <button
          onClick={onDelete}
          className="text-gray-500 hover:text-red-400 p-1.5 rounded-lg hover:bg-gray-800 transition-colors"
          title="Delete task"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
    </motion.div>
  );
}
