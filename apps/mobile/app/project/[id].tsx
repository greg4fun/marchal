import { useState, useCallback } from 'react';
import { View, Text, ScrollView, RefreshControl, TouchableOpacity, TextInput, StyleSheet, Alert } from 'react-native';
import { useLocalSearchParams, Stack } from 'expo-router';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Markdown from 'react-native-markdown-display';
import { api } from '@/lib/api';
import { enqueue } from '@/lib/sync';
import { colors, spacing, fontSize } from '@/lib/theme';
import { WorkflowFlow } from '@/components/WorkflowFlow';
import { useMode } from '@/lib/ModeContext';
import type { ProjectTab } from '@/lib/modes';

const PRIORITY_COLORS: Record<string, string> = {
  critical: colors.red,
  high: '#f97316',
  medium: colors.amber,
  low: '#3b82f6',
  someday: colors.textMuted,
};

const NOTES_CACHE_PREFIX = 'marshal_notes_';

const STATUS_BADGE_COLORS: Record<string, string> = {
  under_review: colors.amber,
  approved: '#22c55e',
  executing: '#3b82f6',
  completed: '#22c55e',
  failed: colors.red,
};

export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [tasks, setTasks] = useState<any[]>([]);
  const [notes, setNotes] = useState<any[]>([]);
  const [prompts, setPrompts] = useState<any[]>([]);
  const [machines, setMachines] = useState<any[]>([]);
  const [queueEntries, setQueueEntries] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [newTask, setNewTask] = useState('');
  const [projectName, setProjectName] = useState('');
  const [projectSlug, setProjectSlug] = useState('');
  const { isProjectTabVisible } = useMode();
  // Segments allowed by the active operator mode (web Mode Matrix projectTabs).
  const visibleSegments = (['tasks', 'notes', 'prompts'] as ProjectTab[]).filter(isProjectTabVisible);
  const [activeTab, setActiveTabRaw] = useState<'tasks' | 'notes' | 'prompts'>('tasks');
  const effectiveTab = visibleSegments.includes(activeTab) ? activeTab : (visibleSegments[0] ?? 'tasks');
  const setActiveTab = setActiveTabRaw;
  const [expandedNote, setExpandedNote] = useState<string | null>(null);
  const [expandedPrompt, setExpandedPrompt] = useState<string | null>(null);
  const [selectedMachine, setSelectedMachine] = useState<string | null>(null);
  const [queuing, setQueuing] = useState<string | null>(null);
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set());
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [generatingPrompt, setGeneratingPrompt] = useState(false);

  const loadData = useCallback(async () => {
    try {
      // Load tasks
      const taskResult = await api.getProjectTasks(id!);
      setTasks(taskResult);

      // Load notes and cache for offline
      try {
        const noteResult = await api.getProjectNotes(id!);
        setNotes(noteResult);
        // Cache notes for offline reading
        await AsyncStorage.setItem(NOTES_CACHE_PREFIX + id, JSON.stringify(noteResult));
      } catch {
        // Fall back to cached notes
        const cached = await AsyncStorage.getItem(NOTES_CACHE_PREFIX + id);
        if (cached) setNotes(JSON.parse(cached));
      }

      // Get project name and prompts
      const today = await api.getToday();
      const proj = today.projects.find((p: any) => p.id === id);
      if (proj) { setProjectName(proj.name); setProjectSlug(proj.slug || ''); }

      // Load prompts and machines
      try {
        const promptResult = await api.getProjectPrompts(id!);
        setPrompts(promptResult);
      } catch { /* prompts not available */ }
      try {
        const machineResult = await api.getMachines();
        setMachines(machineResult);
        // Default to first online machine
        const online = machineResult.filter((m: any) => m.status === 'online');
        if (online.length > 0 && !selectedMachine) setSelectedMachine(online[0].id);
      } catch { /* machines not available */ }
      try {
        const queueResult = await api.getExecutionQueue(id!);
        setQueueEntries(queueResult);
      } catch { /* queue not available */ }
    } catch {
      // Try loading cached notes even if everything fails
      const cached = await AsyncStorage.getItem(NOTES_CACHE_PREFIX + id);
      if (cached) setNotes(JSON.parse(cached));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  async function handleAddTask() {
    if (!newTask.trim()) return;
    const today = new Date().toISOString().split('T')[0];
    try {
      await api.createTask(id!, { title: newTask.trim(), due_date: today });
      setNewTask('');
      loadData();
    } catch {
      await enqueue({ type: 'task', projectId: id!, data: { title: newTask.trim(), due_date: today } });
      setNewTask('');
      Alert.alert('Queued', 'Task saved for sync when online');
    }
  }

  async function toggleTask(taskId: string, currentStatus: string) {
    try {
      await api.updateTask(taskId, { status: currentStatus === 'done' ? 'todo' : 'done' });
      loadData();
    } catch {}
  }

  return (
    <>
      <Stack.Screen options={{ title: projectName || 'Project' }} />
      <ScrollView
        style={s.container}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadData} tintColor={colors.accent} />}
      >
        {/* Tab switcher — segments filtered by the active operator mode */}
        {visibleSegments.length > 1 && (
          <View style={s.tabRow}>
            {visibleSegments.map((seg) => {
              const label = seg === 'tasks' ? `Tasks (${tasks.length})`
                : seg === 'notes' ? `Notes (${notes.length})`
                : `Prompts (${prompts.filter((p: any) => p.status !== 'completed' && p.status !== 'draft').length})`;
              return (
                <TouchableOpacity
                  key={seg}
                  style={[s.tab, effectiveTab === seg && s.tabActive]}
                  onPress={() => setActiveTab(seg)}
                >
                  <Text style={[s.tabText, effectiveTab === seg && s.tabTextActive]}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {effectiveTab === 'tasks' && (
          <>
            {/* Live workflow flow-map: task → prompt → execute → deploy */}
            <WorkflowFlow projectId={id!} tasks={tasks} prompts={prompts} queueEntries={queueEntries} />

            {/* Add task */}
            <View style={s.addRow}>
              <TextInput
                value={newTask}
                onChangeText={setNewTask}
                placeholder="Add a task..."
                placeholderTextColor={colors.textMuted}
                style={s.addInput}
                onSubmitEditing={handleAddTask}
                returnKeyType="done"
              />
              <TouchableOpacity style={s.addBtn} onPress={handleAddTask} disabled={!newTask.trim()}>
                <Ionicons name="add" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>

            {/* Generate prompt from selected tasks */}
            {selectedTaskIds.size > 0 && (
              <TouchableOpacity
                style={{ backgroundColor: colors.accent, borderRadius: 10, padding: 12, marginBottom: spacing.md, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8 }}
                disabled={generatingPrompt}
                onPress={async () => {
                  setGeneratingPrompt(true);
                  try {
                    const count = selectedTaskIds.size;
                    await api.generatePromptFromCode(id!, Array.from(selectedTaskIds));
                    Alert.alert('Prompt-Agent Started', `The prompt-agent is reading the repo to write a code-aware prompt from ${count} task(s). It takes a few minutes — the new prompt appears in the Command Centre when done.`);
                    setSelectedTaskIds(new Set());
                    loadData();
                  } catch (err: any) {
                    Alert.alert('Error', err.message);
                  }
                  setGeneratingPrompt(false);
                }}
              >
                {generatingPrompt ? (
                  <Text style={{ color: '#fff', fontWeight: '600', fontSize: fontSize.sm }}>Starting agent…</Text>
                ) : (
                  <Text style={{ color: '#fff', fontWeight: '600', fontSize: fontSize.sm }}>⚡ Generate Prompt ({selectedTaskIds.size} tasks)</Text>
                )}
              </TouchableOpacity>
            )}

            {/* Tasks */}
            {tasks.map((t: any) => {
              const isSelected = selectedTaskIds.has(t.id);
              const isExpanded = expandedTaskId === t.id;
              return (
                <View key={t.id}>
                  <View style={[s.taskCard, isSelected && { borderColor: colors.accent }]}>
                    {/* Selection checkbox */}
                    <TouchableOpacity
                      onPress={() => {
                        const next = new Set(selectedTaskIds);
                        if (isSelected) next.delete(t.id); else next.add(t.id);
                        setSelectedTaskIds(next);
                      }}
                    >
                      <View style={[s.checkbox, isSelected && { backgroundColor: colors.accent, borderColor: colors.accent }]}>
                        {isSelected && <Ionicons name="checkmark" size={14} color="#fff" />}
                      </View>
                    </TouchableOpacity>

                    {/* Task title — tap to expand */}
                    <TouchableOpacity
                      style={{ flex: 1 }}
                      onPress={() => setExpandedTaskId(isExpanded ? null : t.id)}
                    >
                      <Text style={[s.taskTitle, t.status === 'done' && s.taskDone]} numberOfLines={isExpanded ? undefined : 2}>
                        {t.title}
                      </Text>
                    </TouchableOpacity>

                    <Text style={[s.priority, { color: PRIORITY_COLORS[t.priority] || colors.textMuted }]}>{t.priority}</Text>
                  </View>

                  {/* Expanded: description + actions */}
                  {isExpanded && (
                    <View style={{ backgroundColor: colors.card, borderRadius: 10, padding: spacing.md, marginTop: -spacing.sm + 2, marginBottom: spacing.sm, borderWidth: 1, borderColor: colors.cardBorder, borderTopWidth: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
                      {t.description ? (
                        <Text style={{ fontSize: fontSize.sm, color: colors.textSecondary, marginBottom: spacing.sm }}>{t.description}</Text>
                      ) : (
                        <Text style={{ fontSize: fontSize.sm, color: colors.textMuted, fontStyle: 'italic', marginBottom: spacing.sm }}>No description</Text>
                      )}
                      {t.due_date && <Text style={{ fontSize: fontSize.xs, color: colors.textMuted, marginBottom: spacing.sm }}>Due: {t.due_date}</Text>}
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <TouchableOpacity
                          style={{ flex: 1, backgroundColor: t.status === 'done' ? colors.amber : '#166534', borderRadius: 8, padding: 8, alignItems: 'center' }}
                          onPress={() => toggleTask(t.id, t.status)}
                        >
                          <Text style={{ color: '#fff', fontWeight: '600', fontSize: fontSize.xs }}>
                            {t.status === 'done' ? 'Undo Done' : 'Mark Done'}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={{ flex: 1, backgroundColor: t.status === 'in_progress' ? colors.cyan : colors.card, borderRadius: 8, padding: 8, alignItems: 'center', borderWidth: 1, borderColor: colors.cardBorder }}
                          onPress={async () => {
                            try {
                              await api.updateTask(t.id, { status: t.status === 'in_progress' ? 'todo' : 'in_progress' });
                              loadData();
                            } catch {}
                          }}
                        >
                          <Text style={{ color: t.status === 'in_progress' ? '#fff' : colors.textSecondary, fontWeight: '600', fontSize: fontSize.xs }}>
                            {t.status === 'in_progress' ? 'In Progress' : 'Start'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>
              );
            })}
            {!loading && tasks.length === 0 && (
              <Text style={s.empty}>No tasks yet</Text>
            )}
          </>
        )}

        {effectiveTab === 'notes' && (
          <>
            {notes.map((n: any) => (
              <TouchableOpacity
                key={n.id}
                style={s.noteCard}
                onPress={() => setExpandedNote(expandedNote === n.id ? null : n.id)}
                activeOpacity={0.7}
              >
                <View style={s.noteHeader}>
                  <Text style={s.noteArrow}>{expandedNote === n.id ? '▼' : '▶'}</Text>
                  <Text style={s.noteTitle} numberOfLines={expandedNote === n.id ? undefined : 1}>
                    {n.content.split('\n')[0].replace(/^#+\s*/, '').substring(0, 100)}
                  </Text>
                  <Text style={s.noteDate}>{new Date(n.created_at).toLocaleDateString()}</Text>
                </View>
                {expandedNote === n.id && (
                  <View style={{ marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.cardBorder }}>
                    <Markdown style={mdStyles}>{n.content}</Markdown>
                  </View>
                )}
              </TouchableOpacity>
            ))}
            {!loading && notes.length === 0 && (
              <Text style={s.empty}>No notes yet</Text>
            )}
            {notes.length > 0 && (
              <Text style={s.offlineHint}>Notes are cached for offline reading</Text>
            )}
          </>
        )}

        {effectiveTab === 'prompts' && (
          <>
            {/* Machine selector */}
            {machines.filter((m: any) => m.status === 'online').length > 0 && (
              <View style={{ marginBottom: spacing.md }}>
                <Text style={{ fontSize: fontSize.xs, color: colors.textMuted, marginBottom: 6 }}>EXECUTION TARGET</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  {machines.filter((m: any) => m.status === 'online').map((m: any) => (
                    <TouchableOpacity
                      key={m.id}
                      style={[s.tab, { flex: 0, paddingHorizontal: 14, marginRight: 8 }, selectedMachine === m.id && s.tabActive]}
                      onPress={() => setSelectedMachine(m.id)}
                    >
                      <Text style={[s.tabText, selectedMachine === m.id && s.tabTextActive]}>
                        {m.display_name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}

            {/* Active queue entries */}
            {queueEntries.filter((e: any) => !['done', 'error'].includes(e.status)).length > 0 && (
              <View style={{ backgroundColor: '#3b82f6' + '15', borderRadius: 10, padding: spacing.md, marginBottom: spacing.md, borderWidth: 1, borderColor: '#3b82f6' + '30' }}>
                <Text style={{ fontSize: fontSize.xs, color: '#60a5fa', fontWeight: '600', marginBottom: 4 }}>QUEUE</Text>
                {queueEntries.filter((e: any) => !['done', 'error'].includes(e.status)).map((e: any) => (
                  <Text key={e.id} style={{ fontSize: fontSize.sm, color: colors.textSecondary }}>
                    {e.status}: {e.prompt_title || 'Prompt'}
                  </Text>
                ))}
              </View>
            )}

            {/* Prompt list */}
            {prompts.filter((p: any) => p.status !== 'draft').map((p: any) => {
              const isExpanded = expandedPrompt === p.id;
              const badgeColor = STATUS_BADGE_COLORS[p.status] || colors.textMuted;
              const isApproved = p.status === 'approved';
              const isUnderReview = p.status === 'under_review';
              const isCompleted = p.status === 'completed';

              return (
                <TouchableOpacity
                  key={p.id}
                  style={[s.noteCard, isCompleted && { opacity: 0.5 }]}
                  onPress={() => setExpandedPrompt(isExpanded ? null : p.id)}
                  activeOpacity={0.7}
                >
                  <View style={s.noteHeader}>
                    <Text style={s.noteArrow}>{isExpanded ? '▼' : '▶'}</Text>
                    <Text style={[s.noteTitle, isCompleted && { textDecorationLine: 'line-through' }]} numberOfLines={isExpanded ? undefined : 1}>
                      {p.title}
                    </Text>
                    <View style={{ backgroundColor: badgeColor + '20', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}>
                      <Text style={{ fontSize: fontSize.xs, color: badgeColor }}>{p.status.replace('_', ' ')}</Text>
                    </View>
                  </View>

                  {isExpanded && (
                    <View style={{ marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.cardBorder }}>
                      <Markdown style={mdStyles}>{p.prompt_md}</Markdown>

                      {/* Action buttons */}
                      <View style={{ gap: 8, marginTop: spacing.md }}>
                        {/* Under review: Approve manual + Approve auto */}
                        {isUnderReview && (
                          <View style={{ flexDirection: 'row', gap: 8 }}>
                            <TouchableOpacity
                              style={{ flex: 1, backgroundColor: '#22c55e', borderRadius: 8, padding: 10, alignItems: 'center' }}
                              onPress={async () => {
                                try {
                                  await api.updatePrompt(p.id, { status: 'approved', execution_mode: 'manual' });
                                  loadData();
                                } catch (err: any) { Alert.alert('Error', err.message); }
                              }}
                            >
                              <Text style={{ color: '#fff', fontWeight: '600', fontSize: fontSize.sm }}>Approve</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={{ flex: 1, backgroundColor: colors.cyan, borderRadius: 8, padding: 10, alignItems: 'center' }}
                              onPress={async () => {
                                try {
                                  await api.updatePrompt(p.id, { status: 'approved', execution_mode: 'auto' });
                                  loadData();
                                } catch (err: any) { Alert.alert('Error', err.message); }
                              }}
                            >
                              <Text style={{ color: '#fff', fontWeight: '600', fontSize: fontSize.sm }}>Auto-Run</Text>
                            </TouchableOpacity>
                          </View>
                        )}

                        {/* Approved: Execute on machine + mode toggle + unapprove */}
                        {isApproved && (
                          <View style={{ gap: 8 }}>
                            {/* Execute button with machine selection */}
                            {selectedMachine ? (
                              <TouchableOpacity
                                style={{ backgroundColor: '#3b82f6', borderRadius: 8, padding: 12, alignItems: 'center' }}
                                disabled={queuing === p.id}
                                onPress={async () => {
                                  setQueuing(p.id);
                                  try {
                                    await api.queueExecution({ project_id: id!, prompt_id: p.id, target_machine_id: selectedMachine });
                                    Alert.alert('Queued', `Queued on ${machines.find((m: any) => m.id === selectedMachine)?.display_name}`);
                                    loadData();
                                  } catch (err: any) { Alert.alert('Error', err.message); }
                                  setQueuing(null);
                                }}
                              >
                                <Text style={{ color: '#fff', fontWeight: '600', fontSize: fontSize.sm }}>
                                  {queuing === p.id ? 'Queuing...' : `Execute on ${machines.find((m: any) => m.id === selectedMachine)?.display_name || 'machine'}`}
                                </Text>
                              </TouchableOpacity>
                            ) : (
                              <Text style={{ fontSize: fontSize.xs, color: colors.textMuted, textAlign: 'center' }}>
                                Select a machine above to execute
                              </Text>
                            )}

                            <View style={{ flexDirection: 'row', gap: 8 }}>
                              {/* Toggle auto/manual */}
                              <TouchableOpacity
                                style={{ flex: 1, backgroundColor: p.execution_mode === 'auto' ? colors.cyan : colors.cyan + '40', borderRadius: 8, padding: 10, alignItems: 'center' }}
                                onPress={async () => {
                                  try {
                                    await api.updatePrompt(p.id, { execution_mode: p.execution_mode === 'auto' ? 'manual' : 'auto' });
                                    loadData();
                                  } catch (err: any) { Alert.alert('Error', err.message); }
                                }}
                              >
                                <Text style={{ color: '#fff', fontWeight: '600', fontSize: fontSize.xs }}>
                                  {p.execution_mode === 'auto' ? 'Auto-Run ON' : 'Auto-Run OFF'}
                                </Text>
                              </TouchableOpacity>

                              {/* Complete */}
                              <TouchableOpacity
                                style={{ flex: 1, backgroundColor: '#166534', borderRadius: 8, padding: 10, alignItems: 'center' }}
                                onPress={async () => {
                                  try {
                                    await api.updatePrompt(p.id, { status: 'completed' });
                                    loadData();
                                  } catch (err: any) { Alert.alert('Error', err.message); }
                                }}
                              >
                                <Text style={{ color: '#fff', fontWeight: '600', fontSize: fontSize.xs }}>Complete</Text>
                              </TouchableOpacity>

                              {/* Unapprove */}
                              <TouchableOpacity
                                style={{ flex: 1, backgroundColor: colors.amber, borderRadius: 8, padding: 10, alignItems: 'center' }}
                                onPress={async () => {
                                  try {
                                    await api.updatePrompt(p.id, { status: 'under_review' });
                                    loadData();
                                  } catch (err: any) { Alert.alert('Error', err.message); }
                                }}
                              >
                                <Text style={{ color: '#fff', fontWeight: '600', fontSize: fontSize.xs }}>Unapprove</Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                        )}

                        {/* Executing: show status */}
                        {p.status === 'executing' && (
                          <View style={{ backgroundColor: '#3b82f6' + '20', borderRadius: 8, padding: 10, alignItems: 'center' }}>
                            <Text style={{ color: '#60a5fa', fontWeight: '600', fontSize: fontSize.sm }}>Executing...</Text>
                          </View>
                        )}

                        {/* Failed: retry */}
                        {p.status === 'failed' && (
                          <TouchableOpacity
                            style={{ backgroundColor: colors.amber, borderRadius: 8, padding: 10, alignItems: 'center' }}
                            onPress={async () => {
                              try {
                                await api.updatePrompt(p.id, { status: 'under_review' });
                                loadData();
                              } catch (err: any) { Alert.alert('Error', err.message); }
                            }}
                          >
                            <Text style={{ color: '#fff', fontWeight: '600', fontSize: fontSize.sm }}>Retry</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}

            {!loading && prompts.filter((p: any) => p.status !== 'draft').length === 0 && (
              <Text style={s.empty}>No prompts yet — create them from the web Command Centre</Text>
            )}
          </>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
    </>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, padding: spacing.md },
  tabRow: { flexDirection: 'row', gap: 8, marginBottom: spacing.md },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 10, backgroundColor: colors.card, alignItems: 'center', borderWidth: 1, borderColor: colors.cardBorder },
  tabActive: { backgroundColor: colors.accent + '20', borderColor: colors.accent },
  tabText: { fontSize: fontSize.sm, color: colors.textMuted, fontWeight: '600' },
  tabTextActive: { color: colors.accentLight },
  addRow: { flexDirection: 'row', gap: 8, marginBottom: spacing.md },
  addInput: { flex: 1, backgroundColor: colors.card, borderRadius: 10, padding: spacing.md, color: colors.text, fontSize: fontSize.md, borderWidth: 1, borderColor: colors.cardBorder },
  addBtn: { backgroundColor: colors.accent, borderRadius: 10, width: 46, alignItems: 'center', justifyContent: 'center' },
  taskCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: 10, padding: spacing.md, marginBottom: spacing.sm, borderWidth: 1, borderColor: colors.cardBorder, gap: 12 },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.textMuted, alignItems: 'center' as const, justifyContent: 'center' as const },
  checkboxDone: { backgroundColor: colors.accent, borderColor: colors.accent },
  taskTitle: { flex: 1, fontSize: fontSize.md, color: colors.text },
  taskDone: { textDecorationLine: 'line-through', color: colors.textMuted },
  priority: { fontSize: fontSize.xs },
  noteCard: { backgroundColor: colors.card, borderRadius: 10, padding: spacing.md, marginBottom: spacing.sm, borderWidth: 1, borderColor: colors.cardBorder },
  noteHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  noteArrow: { fontSize: fontSize.xs, color: colors.textMuted },
  noteTitle: { flex: 1, fontSize: fontSize.md, color: colors.text },
  noteDate: { fontSize: fontSize.xs, color: colors.textMuted },
  noteContent: { marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.cardBorder, fontSize: fontSize.sm, color: colors.textSecondary, lineHeight: 22 },
  empty: { fontSize: fontSize.sm, color: colors.textMuted, textAlign: 'center', paddingVertical: spacing.xl },
  offlineHint: { fontSize: fontSize.xs, color: colors.textMuted, textAlign: 'center', marginTop: spacing.sm, fontStyle: 'italic' },
});

const mdStyles = {
  body: { color: colors.textSecondary, fontSize: fontSize.sm },
  heading1: { color: colors.text, fontSize: fontSize.xl, fontWeight: '700' as const, marginBottom: 8 },
  heading2: { color: colors.text, fontSize: fontSize.lg, fontWeight: '700' as const, marginBottom: 6 },
  heading3: { color: colors.text, fontSize: fontSize.md, fontWeight: '600' as const, marginBottom: 4 },
  paragraph: { color: colors.textSecondary, lineHeight: 22, marginBottom: 8 },
  strong: { color: colors.text, fontWeight: '700' as const },
  em: { fontStyle: 'italic' as const },
  code_inline: { backgroundColor: colors.card, color: colors.accentLight, paddingHorizontal: 4, borderRadius: 3, fontFamily: 'monospace' as any },
  code_block: { backgroundColor: colors.bg, color: colors.textSecondary, padding: 12, borderRadius: 8, fontFamily: 'monospace' as any, fontSize: fontSize.xs },
  fence: { backgroundColor: colors.bg, color: colors.textSecondary, padding: 12, borderRadius: 8, fontFamily: 'monospace' as any, fontSize: fontSize.xs },
  blockquote: { backgroundColor: colors.bg, borderLeftWidth: 3, borderLeftColor: colors.accent, paddingLeft: 12, paddingVertical: 4, marginVertical: 8 },
  bullet_list: { marginBottom: 8 },
  ordered_list: { marginBottom: 8 },
  list_item: { color: colors.textSecondary, marginBottom: 4 },
  link: { color: colors.accentLight },
  hr: { backgroundColor: colors.cardBorder, height: 1, marginVertical: 12 },
};
