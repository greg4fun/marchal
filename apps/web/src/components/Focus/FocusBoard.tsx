import { useState, useRef } from 'react';
import { useFocusBoard, useCreateFocusArea, useUpdateFocusArea, useDeleteFocusArea, useSetTaskFocusArea, useSetInboxFocusArea, useCompleteInboxItem, useUpdateTask, useCreateTask, useDashboard, useCaptureInbox, useFocusToday, useSaveFocusToday } from '../../hooks/useProjects';
import { useActiveTask } from '../../hooks/useActiveTask';
import { triggerCelebration } from './CelebrationBurst';

const PRIORITY_COLORS: Record<string, string> = {
  critical: 'border-l-red-500',
  high: 'border-l-orange-500',
  medium: 'border-l-yellow-500',
  low: 'border-l-blue-500',
  someday: 'border-l-gray-600',
};

const PRIORITY_TEXT: Record<string, string> = {
  critical: 'text-red-400',
  high: 'text-orange-400',
  medium: 'text-yellow-400',
  low: 'text-blue-400',
  someday: 'text-gray-500',
};

// A task dragged to Backlog gets parked far in the future so the "overdue ⇒ Today"
// rule never pulls it back; a task dragged to Today is dated today so it stays in
// Today even after the daily_focus list auto-clears the next day.
const FAR_FUTURE = '2099-12-31';
const TODAY_STR = new Date().toISOString().split('T')[0];

type Section = 'today' | 'backlog';
type MoveOpts = { area?: { id: string | null }; status?: Section };

export function FocusBoard() {
  const { data, isLoading } = useFocusBoard();
  const { data: focusToday } = useFocusToday();
  const createArea = useCreateFocusArea();
  const updateArea = useUpdateFocusArea();
  const deleteArea = useDeleteFocusArea();
  const setTaskFocusArea = useSetTaskFocusArea();
  const setInboxFocusArea = useSetInboxFocusArea();
  const updateTask = useUpdateTask();
  const createTask = useCreateTask();
  const captureInbox = useCaptureInbox();
  const completeInbox = useCompleteInboxItem();
  const saveFocusToday = useSaveFocusToday();
  const { data: dashboard } = useDashboard();
  const { active, start: startActiveTask, clear: clearActiveTask } = useActiveTask();

  function handleMarkComplete(item: any, rect?: DOMRect) {
    const isInbox = item._type === 'inbox';
    const willComplete = isInbox || item.status !== 'done';
    if (isInbox) {
      completeInbox.mutate(item.id);
    } else {
      updateTask.mutate({ id: item.id, status: item.status === 'done' ? 'todo' : 'done' });
    }
    if (willComplete && rect) {
      triggerCelebration(rect.left + rect.width / 2, rect.top + rect.height / 2);
    }
    if (willComplete && active?.id === item.id) {
      clearActiveTask();
    }
  }

  function handleStartTask(item: any, area: any) {
    if (item._type === 'inbox') return;
    startActiveTask({
      id: item.id,
      title: item.title,
      projectName: item.project_name,
      projectIcon: item.project_icon,
      areaId: area?.id || null,
      areaName: area?.name,
      areaColor: area?.color,
      priority: item.priority,
    });
  }

  const [newAreaName, setNewAreaName] = useState('');
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);
  const [editAreaName, setEditAreaName] = useState('');
  const [editAreaProject, setEditAreaProject] = useState<string>('');
  const [addingTaskInArea, setAddingTaskInArea] = useState<string | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskProject, setNewTaskProject] = useState('');
  const [search, setSearch] = useState('');
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);

  async function handleSaveTaskEdit(taskId: string, patch: { title?: string; priority?: string; due_date?: string | null; project_id?: string }) {
    await updateTask.mutateAsync({ id: taskId, ...patch });
    setEditingTaskId(null);
  }
  const dragItem = useRef<{ id: string; fromArea: string | null; fromStatus: Section; type: 'task' | 'inbox' } | null>(null);

  if (isLoading) return <div className="text-gray-500 text-center py-16">Loading focus board...</div>;

  const areas = data?.areas || [];
  const allTasks = data?.tasks || [];
  const inboxItems = (data?.inboxItems || []).map((item: any) => ({
    ...item,
    _type: 'inbox' as const,
    title: item.content,
    priority: 'medium',
    status: 'todo',
  }));
  const projects = dashboard?.projects || [];
  const inboxProjectId: string | undefined = projects.find((p: any) => p.slug === 'inbox')?.id;

  // The daily_focus task-id list is the authoritative "Today" set; a task is also
  // "Today" if it is due today or overdue (so past tasks resurface every morning).
  let focusTodayIds: string[] = [];
  try { focusTodayIds = JSON.parse(focusToday?.task_ids || '[]'); } catch { focusTodayIds = []; }
  const focusTodaySet = new Set(focusTodayIds);

  function itemIsToday(item: any): boolean {
    if (item._type === 'inbox') return false; // inbox items live in Backlog only
    if (focusTodaySet.has(item.id)) return true;
    if (item.due_date && item.due_date <= TODAY_STR) return true;
    return false;
  }

  // Merge tasks and inbox items
  const allItems = [...allTasks, ...inboxItems];

  // Filter
  const filteredItems = search.trim()
    ? allItems.filter((t: any) => (t.title || t.content || '').toLowerCase().includes(search.toLowerCase()))
    : allItems;

  // Group by focus area
  const itemsByArea = new Map<string | null, any[]>();
  itemsByArea.set(null, []);
  for (const area of areas) itemsByArea.set(area.id, []);
  for (const item of filteredItems) {
    const key = item.focus_area_id || null;
    if (!itemsByArea.has(key)) itemsByArea.get(null)!.push(item);
    else itemsByArea.get(key)!.push(item);
  }

  function splitItems(items: any[]) {
    const today: any[] = [];
    const backlog: any[] = [];
    for (const item of items) (itemIsToday(item) ? today : backlog).push(item);
    return { today, backlog };
  }

  function handleDragStart(itemId: string, fromAreaId: string | null, type: 'task' | 'inbox', fromStatus: Section) {
    dragItem.current = { id: itemId, fromArea: fromAreaId, type, fromStatus };
  }

  // Apply the Today/Backlog status to a real task by parking/un-parking its due
  // date and adding/removing it from the daily_focus list.
  function applyTaskStatus(taskId: string, status: Section) {
    if (status === 'today') {
      updateTask.mutate({ id: taskId, due_date: TODAY_STR });
      if (!focusTodayIds.includes(taskId)) saveFocusToday.mutate([...focusTodayIds, taskId]);
    } else {
      updateTask.mutate({ id: taskId, due_date: FAR_FUTURE });
      if (focusTodayIds.includes(taskId)) saveFocusToday.mutate(focusTodayIds.filter(id => id !== taskId));
    }
  }

  function moveItem(itemId: string, type: 'task' | 'inbox', opts: MoveOpts) {
    if (opts.area) {
      const toAreaId = opts.area.id;
      if (type === 'inbox') {
        setInboxFocusArea.mutate({ itemId, focusAreaId: toAreaId });
      } else {
        setTaskFocusArea.mutate({ taskId: itemId, focusAreaId: toAreaId });
        // If the destination area has a default project, the task inherits it.
        const targetArea = toAreaId ? areas.find((a: any) => a.id === toAreaId) : null;
        if (targetArea?.project_id) updateTask.mutate({ id: itemId, project_id: targetArea.project_id });
      }
    }
    if (opts.status && type === 'task') {
      applyTaskStatus(itemId, opts.status);
    }
  }

  // toStatus null ⇒ the drop target doesn't care about Today/Backlog (the Unassigned row).
  function handleDrop(toAreaId: string | null, toStatus: Section | null) {
    const d = dragItem.current;
    dragItem.current = null;
    if (!d) return;
    const effStatus: Section | null = d.type === 'inbox' ? null : toStatus; // inbox can't be Today
    const areaChanged = d.fromArea !== toAreaId;
    const statusChanged = effStatus !== null && d.fromStatus !== effStatus;
    if (!areaChanged && !statusChanged) return;
    moveItem(d.id, d.type, {
      area: areaChanged ? { id: toAreaId } : undefined,
      status: statusChanged ? effStatus! : undefined,
    });
  }

  async function handleCreateArea(e: React.FormEvent) {
    e.preventDefault();
    if (!newAreaName.trim()) return;
    await createArea.mutateAsync({ name: newAreaName.trim() });
    setNewAreaName('');
  }

  async function handleAddTask(areaId: string | null) {
    if (!newTaskTitle.trim()) return;
    // Resolve target project: explicit user pick → area's default project → Inbox project.
    const area = areaId ? areas.find((a: any) => a.id === areaId) : null;
    const targetProject = newTaskProject || area?.project_id || inboxProjectId || '';
    if (targetProject) {
      const result = await createTask.mutateAsync({ projectId: targetProject, title: newTaskTitle.trim(), priority: 'medium' });
      if (areaId && result?.id) {
        await setTaskFocusArea.mutateAsync({ taskId: result.id, focusAreaId: areaId });
      }
    } else {
      // No Inbox project yet (pre-migration 0040) — fall back to legacy inbox capture.
      await captureInbox.mutateAsync({ content: newTaskTitle.trim(), focus_area_id: areaId });
    }
    setNewTaskTitle('');
    setAddingTaskInArea(null);
  }

  // Quick-add from a double-click on a section. When the section is Today we must
  // create a real task (dated today + on the focus list) — an inbox item can never
  // be Today, so a Today quick-add would otherwise silently land in Backlog.
  async function handleQuickAdd(areaId: string | null, content: string, section: Section) {
    const area = areaId ? areas.find((a: any) => a.id === areaId) : null;
    const targetProject = area?.project_id || inboxProjectId || '';
    if (section === 'today' && targetProject) {
      const result = await createTask.mutateAsync({ projectId: targetProject, title: content, priority: 'medium', due_date: TODAY_STR });
      if (result?.id) {
        if (areaId) await setTaskFocusArea.mutateAsync({ taskId: result.id, focusAreaId: areaId });
        if (!focusTodayIds.includes(result.id)) saveFocusToday.mutate([...focusTodayIds, result.id]);
      }
      return;
    }
    await captureInbox.mutateAsync({ content, focus_area_id: areaId });
  }

  const totalItems = allTasks.length + inboxItems.length;
  const unassignedItems = itemsByArea.get(null) || [];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white">Focus Board</h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
            {areas.length} area{areas.length !== 1 ? 's' : ''} &middot; {totalItems} item{totalItems !== 1 ? 's' : ''}
            {inboxItems.length > 0 && <span className="text-amber-500"> ({inboxItems.length} inbox)</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative w-full sm:w-auto">
            <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Filter tasks..."
              className="bg-gray-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 border border-gray-700 w-full sm:w-48"
            />
          </div>
        </div>
      </div>

      {/* Add focus area form */}
      <form onSubmit={handleCreateArea} className="flex items-center gap-2">
        <input
          value={newAreaName}
          onChange={e => setNewAreaName(e.target.value)}
          placeholder="New focus area..."
          className="bg-gray-800 rounded-lg px-3 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 border border-gray-700 flex-1 sm:max-w-xs"
        />
        <button
          type="submit"
          disabled={createArea.isPending || !newAreaName.trim()}
          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white transition-colors disabled:opacity-50 whitespace-nowrap"
        >
          + Add Area
        </button>
      </form>

      {/* Kanban board — horizontal columns on desktop, stacked on mobile */}
      <div className="flex flex-col md:flex-row gap-3 md:gap-4 md:overflow-x-auto pb-1 md:min-h-[60vh]">
        {areas.map((area: any) => {
          const split = splitItems(itemsByArea.get(area.id) || []);
          return (
            <KanbanColumn
              key={area.id}
              area={area}
              todayItems={split.today}
              backlogItems={split.backlog}
              projects={projects}
              areas={areas}
              onDragStart={handleDragStart}
              onDrop={(status) => handleDrop(area.id, status)}
              onMoveItem={moveItem}
              onEditArea={(updates) => updateArea.mutate({ id: area.id, ...updates })}
              onDeleteArea={() => { if (confirm(`Delete "${area.name}"? Items will be unassigned.`)) deleteArea.mutate(area.id); }}
              editingAreaId={editingAreaId}
              setEditingAreaId={setEditingAreaId}
              editAreaName={editAreaName}
              setEditAreaName={setEditAreaName}
              editAreaProject={editAreaProject}
              setEditAreaProject={setEditAreaProject}
              addingTask={addingTaskInArea === area.id}
              onStartAddTask={() => { setAddingTaskInArea(area.id); setNewTaskTitle(''); setNewTaskProject(''); }}
              newTaskTitle={newTaskTitle}
              setNewTaskTitle={setNewTaskTitle}
              newTaskProject={newTaskProject}
              setNewTaskProject={setNewTaskProject}
              onAddTask={() => handleAddTask(area.id)}
              onCancelAddTask={() => setAddingTaskInArea(null)}
              onToggleTask={handleMarkComplete}
              activeTaskId={active?.id}
              onStartTask={(item: any) => handleStartTask(item, area)}
              onQuickAdd={(content, section) => handleQuickAdd(area.id, content, section)}
              editingTaskId={editingTaskId}
              setEditingTaskId={setEditingTaskId}
              onSaveTaskEdit={handleSaveTaskEdit}
            />
          );
        })}
      </div>

      {/* Unassigned — full-width row at the bottom; drag pills up onto an area */}
      <UnassignedRow
        items={unassignedItems}
        itemIsToday={itemIsToday}
        areas={areas}
        onDragStart={handleDragStart}
        onDrop={() => handleDrop(null, null)}
        onMoveItem={moveItem}
        onToggleTask={handleMarkComplete}
        activeTaskId={active?.id}
      />
    </div>
  );
}

function KanbanColumn({ area, todayItems, backlogItems, projects, areas, onDragStart, onDrop, onMoveItem, onEditArea, onDeleteArea, editingAreaId, setEditingAreaId, editAreaName, setEditAreaName, editAreaProject, setEditAreaProject, addingTask, onStartAddTask, newTaskTitle, setNewTaskTitle, newTaskProject, setNewTaskProject, onAddTask, onCancelAddTask, onToggleTask, onQuickAdd, activeTaskId, onStartTask, editingTaskId, setEditingTaskId, onSaveTaskEdit }: {
  area: any;
  todayItems: any[];
  backlogItems: any[];
  projects: any[];
  areas: any[];
  onDragStart: (itemId: string, fromAreaId: string | null, type: 'task' | 'inbox', fromStatus: Section) => void;
  onDrop: (status: Section) => void;
  onMoveItem: (itemId: string, type: 'task' | 'inbox', opts: MoveOpts) => void;
  onEditArea?: (updates: { name?: string; project_id?: string | null }) => void;
  onDeleteArea?: () => void;
  editingAreaId?: string | null;
  setEditingAreaId?: (id: string | null) => void;
  editAreaName?: string;
  setEditAreaName?: (name: string) => void;
  editAreaProject?: string;
  setEditAreaProject?: (id: string) => void;
  addingTask: boolean;
  onStartAddTask: () => void;
  newTaskTitle: string;
  setNewTaskTitle: (v: string) => void;
  newTaskProject: string;
  setNewTaskProject: (v: string) => void;
  onAddTask: () => void;
  onCancelAddTask: () => void;
  onToggleTask: (task: any, rect?: DOMRect) => void;
  onQuickAdd: (content: string, section: Section) => Promise<void>;
  activeTaskId?: string | null;
  onStartTask?: (item: any) => void;
  editingTaskId?: string | null;
  setEditingTaskId?: (id: string | null) => void;
  onSaveTaskEdit?: (id: string, patch: { title?: string; priority?: string; due_date?: string | null; project_id?: string }) => Promise<void>;
}) {
  const isEditing = editingAreaId === area.id;
  const [quickAddSection, setQuickAddSection] = useState<Section | null>(null);
  const [quickText, setQuickText] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const [moveMenuForItemId, setMoveMenuForItemId] = useState<string | null>(null);

  function renderItem(item: any, section: Section) {
    const isInbox = item._type === 'inbox';
    const displayTitle = isInbox ? item.content : item.title;
    const showingMoveMenu = moveMenuForItemId === `${isInbox ? 'inbox' : 'task'}-${item.id}`;
    const isActive = !isInbox && activeTaskId === item.id;
    const isInboxTask = !isInbox && item.project_slug === 'inbox';
    const canEdit = !isInbox && item.status !== 'done';
    const isEditingThis = canEdit && editingTaskId === item.id;
    return (
      <div
        key={`${isInbox ? 'inbox' : 'task'}-${item.id}`}
        draggable
        onDragStart={() => onDragStart(item.id, area.id, isInbox ? 'inbox' : 'task', section)}
        className={`bg-gray-900 border-l-2 border rounded p-2 md:p-2.5 cursor-grab active:cursor-grabbing transition-colors ${
          isActive
            ? 'border-indigo-500/70 ring-1 ring-indigo-500/40'
            : 'border-gray-800 hover:border-gray-700'
        } ${
          isInbox ? 'border-l-amber-500' : (PRIORITY_COLORS[item.priority] || 'border-l-gray-600')
        }`}
      >
        <div className="flex items-start gap-2">
          {item.status === 'done' ? (
            <svg className="w-5 h-5 md:w-4 md:h-4 text-green-500 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          ) : (
            <button
              onClick={(e) => {
                e.stopPropagation();
                const card = (e.currentTarget as HTMLElement).closest('[draggable]') as HTMLElement | null;
                const rect = card?.getBoundingClientRect();
                if (card) {
                  card.classList.add('animate-done-bounce');
                  setTimeout(() => card.classList.remove('animate-done-bounce'), 500);
                }
                onToggleTask(item, rect || undefined);
              }}
              className={`w-5 h-5 md:w-4 md:h-4 rounded-full border-2 flex-shrink-0 mt-0.5 transition-colors hover:border-green-500 hover:bg-green-500/20 ${
                isInbox ? 'border-amber-500/60' : 'border-gray-600'
              }`}
              title={isInbox ? 'Complete (converts to task)' : 'Mark as complete'}
            />
          )}
          <div className="flex-1 min-w-0">
            <p
              className={`text-xs md:text-xs leading-snug md:leading-tight ${item.status === 'done' ? 'text-gray-500 line-through' : 'text-gray-200'}`}
              title={displayTitle}
            >
              <span className="md:hidden">{displayTitle}</span>
              <span className="hidden md:inline truncate">{displayTitle.length > 60 ? displayTitle.substring(0, 57) + '...' : displayTitle}</span>
            </p>
            <div className="flex items-center gap-1.5 mt-1">
              {isInbox ? (
                <span className="text-[9px] text-amber-500 font-medium">inbox</span>
              ) : (
                <>
                  {item.project_icon && (
                    <span className="text-[10px]" title={item.project_name}>{item.project_icon}</span>
                  )}
                  <span className={`text-[9px] ${PRIORITY_TEXT[item.priority] || 'text-gray-500'}`}>{item.priority}</span>
                </>
              )}
              {item.due_date && item.due_date !== FAR_FUTURE && <span className="text-[9px] text-gray-600 font-mono">{item.due_date}</span>}
            </div>
          </div>
          {!isInbox && item.status !== 'done' && !isActive && onStartTask && (
            <button
              onClick={(e) => { e.stopPropagation(); onStartTask(item); }}
              className="text-gray-500 hover:text-indigo-400 p-1 -m-1 flex-shrink-0"
              title="Start focusing on this task"
            >
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
            </button>
          )}
          {isActive && (
            <span
              className="text-[9px] uppercase tracking-wide text-indigo-300 font-semibold px-1.5 py-0.5 rounded bg-indigo-500/20 border border-indigo-500/40 flex-shrink-0"
              title="This is your current focus"
            >
              Now
            </span>
          )}
          {canEdit && setEditingTaskId && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setEditingTaskId(isEditingThis ? null : item.id);
              }}
              className={`p-1 -m-1 flex-shrink-0 transition-colors ${isEditingThis ? 'text-indigo-400' : 'text-gray-500 hover:text-indigo-400'}`}
              title={isEditingThis ? 'Close editor' : 'Edit task'}
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
            </button>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setMoveMenuForItemId(showingMoveMenu ? null : `${isInbox ? 'inbox' : 'task'}-${item.id}`);
            }}
            className="md:hidden text-gray-500 hover:text-gray-300 p-1 -m-1 flex-shrink-0"
            title="Move"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 9l4-4 4 4m0 6l-4 4-4-4" />
            </svg>
          </button>
        </div>
        {isEditingThis && onSaveTaskEdit && setEditingTaskId && (
          <TaskEditForm
            task={item}
            projects={projects}
            allowProjectChange={isInboxTask}
            onSave={(patch) => onSaveTaskEdit(item.id, patch)}
            onCancel={() => setEditingTaskId(null)}
          />
        )}
        {showingMoveMenu && (
          <div className="md:hidden mt-2 pt-2 border-t border-gray-800 space-y-1">
            {!isInbox && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveItem(item.id, 'task', { status: section === 'today' ? 'backlog' : 'today' });
                  setMoveMenuForItemId(null);
                }}
                className="w-full text-left px-2 py-1.5 rounded text-xs text-indigo-300 hover:bg-gray-800 font-medium"
              >
                {section === 'today' ? '↓ Move to Backlog' : '↑ Move to Today'}
              </button>
            )}
            <div className="text-[9px] uppercase tracking-wide text-gray-500 px-1 pt-1">Move to area</div>
            {areas.filter((a: any) => a.id !== area.id).map((a: any) => (
              <button
                key={a.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveItem(item.id, isInbox ? 'inbox' : 'task', { area: { id: a.id } });
                  setMoveMenuForItemId(null);
                }}
                className="w-full text-left px-2 py-1.5 rounded text-xs text-gray-300 hover:bg-gray-800 flex items-center gap-2"
              >
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: a.color || '#6366f1' }} />
                {a.name}
              </button>
            ))}
            <button
              onClick={(e) => {
                e.stopPropagation();
                onMoveItem(item.id, isInbox ? 'inbox' : 'task', { area: { id: null } });
                setMoveMenuForItemId(null);
              }}
              className="w-full text-left px-2 py-1.5 rounded text-xs text-gray-500 hover:bg-gray-800"
            >
              Unassign
            </button>
          </div>
        )}
      </div>
    );
  }

  function sectionBody(section: Section, items: any[]) {
    const isToday = section === 'today';
    return (
      <div className="flex-1 min-h-0 flex flex-col">
        <div className={`px-3 pt-2 pb-1 flex items-center gap-1.5 text-[10px] uppercase tracking-wide font-semibold ${isToday ? 'text-indigo-300/90' : 'text-gray-500'}`}>
          {isToday ? (
            <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20"><path d="M10 2a1 1 0 01.92.61l1.7 4.02 4.35.37a1 1 0 01.57 1.75l-3.3 2.86.99 4.25a1 1 0 01-1.49 1.08L10 16.1l-3.74 2.27a1 1 0 01-1.49-1.08l.98-4.25-3.3-2.86a1 1 0 01.58-1.75l4.34-.37 1.7-4.02A1 1 0 0110 2z" /></svg>
          ) : (
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" /></svg>
          )}
          <span>{isToday ? 'Today' : 'Backlog'}</span>
          <span className="text-gray-600">{items.length}</span>
        </div>
        <div
          className={`flex-1 min-h-[4rem] md:overflow-y-auto px-2 pb-2 space-y-1.5 ${isToday ? 'bg-indigo-500/[0.04]' : ''}`}
          onDragOver={e => e.preventDefault()}
          onDrop={() => onDrop(section)}
          onDoubleClick={(e) => {
            if ((e.target as HTMLElement).closest('[draggable]')) return;
            setQuickAddSection(section);
            setQuickText('');
          }}
        >
          {items.map((item: any) => renderItem(item, section))}

          {quickAddSection === section && (
            <div className="bg-gray-800 rounded p-2 border border-amber-500/30">
              <input
                value={quickText}
                onChange={e => setQuickText(e.target.value)}
                placeholder="Quick capture..."
                className="w-full bg-transparent text-xs text-white placeholder-gray-500 focus:outline-none"
                autoFocus
                onKeyDown={async (e) => {
                  if (e.key === 'Enter' && quickText.trim()) {
                    await onQuickAdd(quickText.trim(), section);
                    setQuickText('');
                    setQuickAddSection(null);
                  }
                  if (e.key === 'Escape') { setQuickAddSection(null); setQuickText(''); }
                }}
                onBlur={() => { setQuickAddSection(null); setQuickText(''); }}
              />
            </div>
          )}

          {items.length === 0 && quickAddSection !== section && (
            <div className="text-center py-4 text-gray-600 text-[10px]">
              {isToday ? 'Drop tasks here for today' : 'Double-click to quick add'}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full md:w-72 md:flex-shrink-0 bg-gray-900/50 border border-gray-800 rounded-lg flex flex-col">
      {/* Column header */}
      <div className="px-3 py-2.5 border-b border-gray-800 flex items-center gap-2">
        <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: area.color || '#6366f1' }} />
        {isEditing ? (
          <div className="flex-1 flex flex-col gap-1">
            <input
              value={editAreaName}
              onChange={e => setEditAreaName?.(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  const name = editAreaName?.trim();
                  const updates: { name?: string; project_id?: string | null } = {};
                  if (name && name !== area.name) updates.name = name;
                  if ((editAreaProject || null) !== (area.project_id || null)) updates.project_id = editAreaProject || null;
                  if (Object.keys(updates).length) onEditArea?.(updates);
                  setEditingAreaId?.(null);
                }
                if (e.key === 'Escape') setEditingAreaId?.(null);
              }}
              className="bg-gray-800 rounded px-2 py-0.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
              autoFocus
            />
            <select
              value={editAreaProject || ''}
              onChange={e => setEditAreaProject?.(e.target.value)}
              className="bg-gray-800 rounded px-1.5 py-0.5 text-[10px] text-gray-300 border border-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              title="New tasks added here will default to this project"
            >
              <option value="">No project (defaults to Inbox)</option>
              {projects.map((p: any) => (
                <option key={p.id} value={p.id}>{p.icon} {p.name}</option>
              ))}
            </select>
            <div className="flex gap-1">
              <button
                onClick={() => {
                  const name = editAreaName?.trim();
                  const updates: { name?: string; project_id?: string | null } = {};
                  if (name && name !== area.name) updates.name = name;
                  if ((editAreaProject || null) !== (area.project_id || null)) updates.project_id = editAreaProject || null;
                  if (Object.keys(updates).length) onEditArea?.(updates);
                  setEditingAreaId?.(null);
                }}
                className="px-1.5 py-0.5 rounded text-[10px] bg-indigo-600 text-white hover:bg-indigo-500"
              >
                Save
              </button>
              <button
                onClick={() => setEditingAreaId?.(null)}
                className="px-1.5 py-0.5 rounded text-[10px] text-gray-400 hover:text-white"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <span
            className="flex-1 text-sm font-medium text-white truncate cursor-pointer flex items-center gap-1"
            onClick={() => setCollapsed(c => !c)}
            onDoubleClick={() => { setEditingAreaId?.(area.id); setEditAreaName?.(area.name); setEditAreaProject?.(area.project_id || ''); }}
          >
            <span className="truncate">{area.name}</span>
            {area.project_icon && (
              <span
                className="text-[10px] flex-shrink-0"
                title={`Tasks added here go to ${area.project_name}`}
              >
                {area.project_icon}
              </span>
            )}
          </span>
        )}
        <span className="text-[10px] text-gray-500">{todayItems.length + backlogItems.length}</span>
        <button
          onClick={(e) => { e.stopPropagation(); setCollapsed(false); onStartAddTask(); }}
          className="md:hidden text-gray-400 hover:text-indigo-400 transition-colors p-1 -m-0.5"
          title="Add task"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
        </button>
        <button
          onClick={() => setCollapsed(c => !c)}
          className="md:hidden text-gray-500 hover:text-gray-300 transition-colors p-0.5"
          title={collapsed ? 'Expand' : 'Collapse'}
        >
          <svg className={`w-3.5 h-3.5 transition-transform ${collapsed ? '-rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>
        <button
          onClick={onDeleteArea}
          className="text-gray-600 hover:text-red-400 transition-colors p-0.5"
          title="Delete area"
        >
          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Today / Backlog split */}
      <div className={`${collapsed ? 'hidden md:flex' : 'flex'} flex-col flex-1 min-h-0`}>
        {sectionBody('today', todayItems)}
        <div className="border-t border-gray-800" />
        {sectionBody('backlog', backlogItems)}
      </div>

      {/* Add task form */}
      <div className={`${collapsed ? 'hidden md:block' : 'block'} px-2 pb-2 pt-1 border-t border-gray-800/50`}>
        {addingTask ? (
          <div className="space-y-1.5">
            <input
              value={newTaskTitle}
              onChange={e => setNewTaskTitle(e.target.value)}
              placeholder="Task title..."
              className="w-full bg-gray-800 rounded px-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              autoFocus
              onKeyDown={e => { if (e.key === 'Enter') onAddTask(); if (e.key === 'Escape') onCancelAddTask(); }}
            />
            <select
              value={newTaskProject}
              onChange={e => setNewTaskProject(e.target.value)}
              className="w-full bg-gray-800 rounded px-2.5 py-1 text-[10px] text-gray-300 border border-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="">
                {area.project_id && area.project_name
                  ? `Default: ${area.project_icon || ''} ${area.project_name}`
                  : 'Default: 📥 Inbox'}
              </option>
              {projects.map((p: any) => (
                <option key={p.id} value={p.id}>{p.icon} {p.name}</option>
              ))}
            </select>
            <div className="flex gap-1">
              <button onClick={onAddTask} className="px-2 py-1 rounded text-[10px] bg-indigo-600 text-white hover:bg-indigo-500">Add</button>
              <button onClick={onCancelAddTask} className="px-2 py-1 rounded text-[10px] text-gray-400 hover:text-white">Cancel</button>
            </div>
          </div>
        ) : (
          <button
            onClick={onStartAddTask}
            className="w-full text-left px-2 py-1.5 text-[10px] text-gray-500 hover:text-gray-300 transition-colors rounded hover:bg-gray-800/50"
          >
            + Add task to Backlog
          </button>
        )}
      </div>
    </div>
  );
}

function UnassignedRow({ items, itemIsToday, areas, onDragStart, onDrop, onMoveItem, onToggleTask, activeTaskId }: {
  items: any[];
  itemIsToday: (item: any) => boolean;
  areas: any[];
  onDragStart: (itemId: string, fromAreaId: string | null, type: 'task' | 'inbox', fromStatus: Section) => void;
  onDrop: () => void;
  onMoveItem: (itemId: string, type: 'task' | 'inbox', opts: MoveOpts) => void;
  onToggleTask: (task: any, rect?: DOMRect) => void;
  activeTaskId?: string | null;
}) {
  return (
    <div
      className="bg-gray-900/50 border border-gray-800 rounded-lg"
      onDragOver={e => e.preventDefault()}
      onDrop={onDrop}
    >
      <div className="px-3 py-2 border-b border-gray-800 flex items-center gap-2">
        <div className="w-2 h-2 rounded-full flex-shrink-0 bg-gray-600" />
        <span className="text-sm font-medium text-white">Unassigned</span>
        <span className="text-[10px] text-gray-500">{items.length}</span>
        <span className="text-[10px] text-gray-600 ml-auto hidden md:inline">Drag a pill onto an area above to assign it</span>
      </div>
      <div className="p-2 flex flex-wrap gap-1.5 min-h-[3.25rem]">
        {items.map((item: any) => (
          <UnassignedPill
            key={`${item._type === 'inbox' ? 'inbox' : 'task'}-${item.id}`}
            item={item}
            status={itemIsToday(item) ? 'today' : 'backlog'}
            areas={areas}
            onDragStart={onDragStart}
            onMoveItem={onMoveItem}
            onToggleTask={onToggleTask}
            activeTaskId={activeTaskId}
          />
        ))}
        {items.length === 0 && (
          <div className="text-gray-600 text-[11px] px-2 py-2">No unassigned tasks — everything is in an area.</div>
        )}
      </div>
    </div>
  );
}

function UnassignedPill({ item, status, areas, onDragStart, onMoveItem, onToggleTask, activeTaskId }: {
  item: any;
  status: Section;
  areas: any[];
  onDragStart: (itemId: string, fromAreaId: string | null, type: 'task' | 'inbox', fromStatus: Section) => void;
  onMoveItem: (itemId: string, type: 'task' | 'inbox', opts: MoveOpts) => void;
  onToggleTask: (task: any, rect?: DOMRect) => void;
  activeTaskId?: string | null;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const isInbox = item._type === 'inbox';
  const type = isInbox ? 'inbox' : 'task';
  const displayTitle = isInbox ? item.content : item.title;
  const isActive = !isInbox && activeTaskId === item.id;

  return (
    <div className="relative">
      <div
        draggable
        onDragStart={() => onDragStart(item.id, null, type, status)}
        className={`inline-flex items-center gap-1.5 bg-gray-900 border rounded-full pl-1.5 pr-1 py-1 cursor-grab active:cursor-grabbing transition-colors border-l-2 ${
          isActive ? 'border-indigo-500/70' : 'border-gray-800 hover:border-gray-700'
        } ${isInbox ? 'border-l-amber-500' : (PRIORITY_COLORS[item.priority] || 'border-l-gray-600')}`}
      >
        <button
          onClick={(e) => {
            e.stopPropagation();
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            onToggleTask(item, rect);
          }}
          className={`w-4 h-4 rounded-full border-2 flex-shrink-0 transition-colors hover:border-green-500 hover:bg-green-500/20 ${
            isInbox ? 'border-amber-500/60' : 'border-gray-600'
          }`}
          title={isInbox ? 'Complete (converts to task)' : 'Mark as complete'}
        />
        <span className="text-[11px] text-gray-200 max-w-[10rem] sm:max-w-[14rem] truncate" title={displayTitle}>{displayTitle}</span>
        {!isInbox && item.project_icon && <span className="text-[10px]" title={item.project_name}>{item.project_icon}</span>}
        {isInbox && <span className="text-[9px] text-amber-500 font-medium">inbox</span>}
        <button
          onClick={(e) => { e.stopPropagation(); setMenuOpen(o => !o); }}
          className="text-gray-500 hover:text-indigo-400 p-0.5 flex-shrink-0"
          title="Assign to area"
        >
          <svg className={`w-3.5 h-3.5 transition-transform ${menuOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>
      </div>
      {menuOpen && (
        <div className="absolute z-20 mt-1 left-0 min-w-[10rem] bg-gray-900 border border-gray-700 rounded-lg shadow-xl p-1 space-y-0.5">
          <div className="text-[9px] uppercase tracking-wide text-gray-500 px-2 py-1">Assign to area</div>
          {areas.length === 0 && <div className="text-[10px] text-gray-600 px-2 py-1">No areas yet</div>}
          {areas.map((a: any) => (
            <button
              key={a.id}
              onClick={(e) => {
                e.stopPropagation();
                onMoveItem(item.id, type, { area: { id: a.id } });
                setMenuOpen(false);
              }}
              className="w-full text-left px-2 py-1.5 rounded text-xs text-gray-300 hover:bg-gray-800 flex items-center gap-2"
            >
              <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: a.color || '#6366f1' }} />
              {a.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function TaskEditForm({ task, projects, allowProjectChange, onSave, onCancel }: {
  task: any;
  projects: any[];
  allowProjectChange: boolean;
  onSave: (patch: { title?: string; priority?: string; due_date?: string | null; project_id?: string }) => Promise<void>;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState<string>(task.title ?? '');
  const [priority, setPriority] = useState<string>(task.priority ?? 'medium');
  const [dueDate, setDueDate] = useState<string>(task.due_date ?? '');
  const [projectId, setProjectId] = useState<string>(task.project_id ?? '');
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    if (!title.trim()) return;
    const patch: { title?: string; priority?: string; due_date?: string | null; project_id?: string } = {};
    if (title.trim() !== task.title) patch.title = title.trim();
    if (priority !== task.priority) patch.priority = priority;
    if ((dueDate || null) !== (task.due_date || null)) patch.due_date = dueDate || null;
    if (allowProjectChange && projectId && projectId !== task.project_id) patch.project_id = projectId;
    if (Object.keys(patch).length === 0) { onCancel(); return; }
    setSaving(true);
    try { await onSave(patch); } finally { setSaving(false); }
  }

  return (
    <div
      className="mt-2 pt-2 border-t border-gray-800 space-y-1.5"
      onClick={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      draggable
      onDragStart={e => { e.preventDefault(); e.stopPropagation(); }}
    >
      <input
        value={title}
        onChange={e => setTitle(e.target.value)}
        placeholder="Task title"
        className="w-full bg-gray-800 rounded px-2 py-1 text-xs text-white focus:outline-none focus:ring-1 focus:ring-indigo-500 border border-gray-700"
        onKeyDown={e => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') onCancel(); }}
        autoFocus
      />
      <div className="flex gap-1.5">
        <select
          value={priority}
          onChange={e => setPriority(e.target.value)}
          className="flex-1 bg-gray-800 rounded px-2 py-1 text-[10px] text-gray-300 border border-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        >
          <option value="critical">critical</option>
          <option value="high">high</option>
          <option value="medium">medium</option>
          <option value="low">low</option>
          <option value="someday">someday</option>
        </select>
        <input
          type="date"
          value={dueDate}
          onChange={e => setDueDate(e.target.value)}
          className="flex-1 bg-gray-800 rounded px-2 py-1 text-[10px] text-gray-300 border border-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
      </div>
      {allowProjectChange ? (
        <select
          value={projectId}
          onChange={e => setProjectId(e.target.value)}
          className="w-full bg-gray-800 rounded px-2 py-1 text-[10px] text-gray-300 border border-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          title="Reassign this inbox task to a project"
        >
          {projects.map((p: any) => (
            <option key={p.id} value={p.id}>{p.icon} {p.name}</option>
          ))}
        </select>
      ) : (
        <div className="text-[9px] text-gray-600 px-1">Project change available only for inbox tasks</div>
      )}
      <div className="flex gap-1">
        <button
          onClick={handleSave}
          disabled={saving || !title.trim()}
          className="px-2 py-1 rounded text-[10px] bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button
          onClick={onCancel}
          disabled={saving}
          className="px-2 py-1 rounded text-[10px] text-gray-400 hover:text-white"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
