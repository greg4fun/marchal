import { useState, useRef, useCallback, useEffect } from 'react';
import { View, Text, ScrollView, StyleSheet, Alert, ActivityIndicator, Pressable, TextInput } from 'react-native';
import { Audio } from 'expo-av';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/lib/api';
import { enqueue, getQueue } from '@/lib/sync';
import { colors, spacing, fontSize, fontWeight, radius } from '@/lib/theme';
import { haptic } from '@/lib/haptics';
import { Screen, Card, Button, Chip } from '@/components';

type CaptureMode = 'task' | 'note';
const AUTO_TRANSCRIBE_KEY = 'marshal_auto_transcribe';

function getDatePresets(): Array<{ label: string; value: string }> {
  const today = new Date();
  const fmt = (d: Date) => d.toISOString().split('T')[0];
  const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
  const daysUntilSun = (7 - today.getDay()) % 7 || 7;
  const thisSunday = new Date(today); thisSunday.setDate(thisSunday.getDate() + daysUntilSun);
  return [
    { label: 'Today', value: fmt(today) },
    { label: 'Tomorrow', value: fmt(tomorrow) },
    { label: 'Sunday', value: fmt(thisSunday) },
    { label: 'No date', value: '' },
  ];
}

export default function CaptureScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ autostart?: string }>();
  const [projects, setProjects] = useState<any[]>([]);
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [captureMode, setCaptureMode] = useState<CaptureMode>('task');
  const [textNote, setTextNote] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [autoTranscribe, setAutoTranscribe] = useState(true);
  const [transcribing, setTranscribing] = useState(false);
  const [lastTranscription, setLastTranscription] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const recordingRef = useRef<Audio.Recording | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autostartFiredRef = useRef(false);

  useFocusEffect(useCallback(() => {
    api.getToday().then(d => setProjects(d.projects || [])).catch(() => {});
    getQueue().then(q => setPendingCount(q.length));
    AsyncStorage.getItem(AUTO_TRANSCRIBE_KEY).then(v => {
      if (v !== null) setAutoTranscribe(v === 'true');
    });
  }, []));

  // Auto-start voice recording when launched via `marshal://capture?autostart=voice`
  // (Action Button shortcut, Samsung Edge Panel, etc.). Fires once per mount.
  useEffect(() => {
    if (params.autostart === 'voice' && !autostartFiredRef.current && !isRecording) {
      autostartFiredRef.current = true;
      startRecording();
    }
  }, [params.autostart]);

  async function handleSaveText() {
    if (!textNote.trim()) return;
    setSaving(true);
    const effectiveDate = dueDate || (captureMode === 'task' ? new Date().toISOString().split('T')[0] : undefined);
    try {
      if (captureMode === 'task' && selectedProject) {
        await enqueue({ type: 'task', projectId: selectedProject, data: { title: textNote.trim(), due_date: effectiveDate } });
      } else if (captureMode === 'note' && selectedProject) {
        await enqueue({ type: 'note', projectId: selectedProject, data: { content: textNote.trim(), note_type: 'text' } });
      } else {
        await enqueue({ type: 'inbox', data: { content: textNote.trim(), content_type: 'text', due_date: effectiveDate } });
      }
      haptic.success();
      setTextNote('');
      setDueDate('');
      setPendingCount(p => p + 1);
      router.back();
    } catch (err: any) {
      Alert.alert('Error', err.message);
    } finally {
      setSaving(false);
    }
  }

  async function startRecording() {
    try {
      haptic.press();
      await Audio.requestPermissionsAsync();
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const { recording } = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      recordingRef.current = recording;
      setIsRecording(true);
      setRecordingDuration(0);
      timerRef.current = setInterval(() => setRecordingDuration(d => d + 1), 1000);
    } catch {
      Alert.alert('Error', 'Could not start recording');
    }
  }

  async function stopRecording() {
    if (!recordingRef.current) return;
    haptic.tap();
    setIsRecording(false);
    if (timerRef.current) clearInterval(timerRef.current);
    await recordingRef.current.stopAndUnloadAsync();
    const uri = recordingRef.current.getURI();
    recordingRef.current = null;
    if (!uri) return;

    const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    const today = new Date().toISOString().split('T')[0];
    const audioKB = Math.round(base64.length / 1024);

    setTranscribing(true);
    setLastTranscription(null);

    try {
      const result = await api.captureVoiceInbox(base64, today, selectedProject || undefined);
      const text = result.transcription || '';
      if (text) setLastTranscription(text);
      haptic.success();
      setTranscribing(false);
      Alert.alert(
        text ? 'Transcribed' : 'Saved',
        text ? `${text.substring(0, 80)} (${audioKB}KB)` : `Voice memo saved (${audioKB}KB)`
      );
    } catch (err: any) {
      setTranscribing(false);
      Alert.alert('Voice error', `${err.message}\n${audioKB}KB audio`);
    }
  }

  async function handleTakePhoto() {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') { Alert.alert('Permission needed', 'Camera access is required to take photos'); return; }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.7, base64: true });
    if (!result.canceled && result.assets[0].base64) {
      const asset = result.assets[0];
      const fileName = `photo-${Date.now()}.jpg`;
      if (selectedProject) {
        await enqueue({ type: 'attachment', projectId: selectedProject, data: { file_name: fileName, mime_type: 'image/jpeg', data: asset.base64, source: 'mobile' } });
      } else {
        await enqueue({ type: 'inbox', data: { content: `[Photo: ${fileName}]`, content_type: 'text' } });
      }
      haptic.success();
      setPendingCount(p => p + 1);
      Alert.alert('Saved', 'Photo queued for sync');
    }
  }

  function toggleAutoTranscribe() {
    const next = !autoTranscribe;
    haptic.select();
    setAutoTranscribe(next);
    AsyncStorage.setItem(AUTO_TRANSCRIBE_KEY, String(next));
  }

  function formatDuration(s: number): string {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${sec.toString().padStart(2, '0')}`;
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={s.topRow}>
          <Text style={s.h1}>Capture</Text>
          <Pressable onPress={() => router.back()} hitSlop={12}>
            <Ionicons name="close" size={28} color={colors.textMuted} />
          </Pressable>
        </View>

        {/* Destination — where the voice note / task lands */}
        <Label text="Save to" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.pillRow}>
          <Chip
            label="📥 Inbox"
            color={colors.amber}
            selected={!selectedProject}
            onPress={() => setSelectedProject(null)}
          />
          {projects.map(p => (
            <Chip
              key={p.id}
              label={`${p.icon || '🚀'} ${p.name}`}
              color={colors.accent}
              selected={selectedProject === p.id}
              onPress={() => setSelectedProject(p.id)}
            />
          ))}
        </ScrollView>

        {/* ─── Voice hero: the primary way to capture ─── */}
        <View style={s.voiceHeaderHero}>
          <Text style={s.voiceHeroTitle}>Just start talking</Text>
          <Pressable onPress={toggleAutoTranscribe} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <View style={[s.toggle, autoTranscribe && s.toggleOn]}>
              <View style={[s.toggleKnob, autoTranscribe && s.toggleKnobOn]} />
            </View>
            <Text style={s.toggleLabel}>Auto-transcribe</Text>
          </Pressable>
        </View>

        <Pressable
          onPress={isRecording ? stopRecording : startRecording}
          disabled={transcribing}
          style={({ pressed }) => [
            s.recordCardHero,
            isRecording && s.recordCardActive,
            (pressed || transcribing) && { opacity: 0.9 },
          ]}
        >
          {transcribing ? (
            <>
              <ActivityIndicator size="large" color={colors.accent} />
              <Text style={s.recordText}>Transcribing…</Text>
            </>
          ) : (
            <>
              <View style={[s.micCircleHero, isRecording && { backgroundColor: colors.redSoft, borderColor: colors.red }]}>
                <Ionicons name={isRecording ? 'stop' : 'mic'} size={40} color={isRecording ? colors.red : colors.accentLight} />
              </View>
              <Text style={s.recordTextHero}>
                {isRecording ? `Recording · ${formatDuration(recordingDuration)}` : 'Tap to record'}
              </Text>
              <Text style={s.recordHint}>
                {isRecording ? 'Tap again to stop & transcribe' : `Saves to ${selectedProject ? projects.find(p => p.id === selectedProject)?.name || 'project' : 'Inbox'}`}
              </Text>
            </>
          )}
        </Pressable>

        {lastTranscription && (
          <Card variant="accent" style={{ marginTop: spacing.sm }}>
            <Text style={s.transcriptLabel}>Transcription</Text>
            <Text style={s.transcriptText}>{lastTranscription}</Text>
          </Card>
        )}

        {/* ─── Or type it ─── */}
        <View style={s.divider}>
          <View style={s.dividerLine} />
          <Text style={s.dividerText}>or type it</Text>
          <View style={s.dividerLine} />
        </View>

        {/* Mode toggle */}
        <View style={s.segmented}>
          {(['task', 'note'] as CaptureMode[]).map(m => (
            <Pressable
              key={m}
              onPress={() => { haptic.select(); setCaptureMode(m); }}
              style={[s.segmentTab, captureMode === m && s.segmentTabActive]}
            >
              <Text style={[s.segmentLabel, captureMode === m && s.segmentLabelActive]}>
                {m === 'task' ? 'Task' : 'Note'}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Text input */}
        <Card padded={false} style={{ paddingHorizontal: spacing.md, paddingVertical: spacing.sm, marginTop: spacing.sm }}>
          <TextInput
            value={textNote}
            onChangeText={setTextNote}
            placeholder={captureMode === 'task' ? 'What needs doing…' : 'Capture a thought…'}
            placeholderTextColor={colors.textMuted}
            style={s.textArea}
            multiline
            numberOfLines={captureMode === 'task' ? 2 : 4}
            textAlignVertical="top"
          />
        </Card>

        {/* Date presets for tasks */}
        {captureMode === 'task' && (
          <>
            <Label text="Due" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.pillRow}>
              {getDatePresets().map(preset => (
                <Chip
                  key={preset.label}
                  label={preset.label}
                  color={colors.blue}
                  selected={dueDate === preset.value}
                  onPress={() => setDueDate(preset.value)}
                />
              ))}
            </ScrollView>
          </>
        )}

        <View style={{ marginTop: spacing.md }}>
          <Button
            label={saving ? 'Saving…' : `Save ${captureMode}`}
            onPress={handleSaveText}
            loading={saving}
            disabled={!textNote.trim()}
            leftIcon={<Ionicons name="paper-plane" size={16} color="#fff" />}
            fullWidth
            size="lg"
            hapticOnPress="none"
          />
        </View>

        {/* Photo */}
        <Label text="Photo" />
        <Button
          label="Take photo"
          onPress={handleTakePhoto}
          variant="secondary"
          leftIcon={<Ionicons name="camera" size={18} color={colors.text} />}
          fullWidth
          size="lg"
        />

        {/* Sync status */}
        {pendingCount > 0 && (
          <View style={s.syncBadge}>
            <Ionicons name="cloud-upload-outline" size={14} color={colors.amber} />
            <Text style={s.syncText}>{pendingCount} item{pendingCount > 1 ? 's' : ''} pending sync</Text>
          </View>
        )}

        <View style={{ height: 60 }} />
      </ScrollView>
    </Screen>
  );
}

function Label({ text, inline }: { text: string; inline?: boolean }) {
  return <Text style={[s.label, inline && { flex: 1, marginBottom: 0, marginTop: 0 }]}>{text}</Text>;
}

const s = StyleSheet.create({
  content: { padding: spacing.md, paddingBottom: spacing.xxl },

  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
  h1: { color: colors.text, fontSize: fontSize.xxl, fontWeight: fontWeight.bold },

  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    padding: 3,
    marginBottom: spacing.md,
  },
  segmentTab: { flex: 1, paddingVertical: spacing.sm, borderRadius: radius.sm, alignItems: 'center' },
  segmentTabActive: { backgroundColor: colors.accent },
  segmentLabel: { color: colors.textMuted, fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  segmentLabelActive: { color: '#fff' },

  label: {
    color: colors.textSecondary,
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: spacing.xs + 2,
    marginTop: spacing.md,
  },

  pillRow: { gap: spacing.xs + 2, paddingVertical: spacing.xs },

  textArea: {
    color: colors.text,
    fontSize: fontSize.md,
    lineHeight: 22,
    minHeight: 80,
  },

  voiceHeader: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: spacing.md },
  toggle: {
    width: 32, height: 18, borderRadius: 9,
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.cardBorderStrong,
    padding: 1, justifyContent: 'center',
  },
  toggleOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  toggleKnob: { width: 14, height: 14, borderRadius: 7, backgroundColor: '#fff', alignSelf: 'flex-start' },
  toggleKnobOn: { alignSelf: 'flex-end' },
  toggleLabel: { fontSize: fontSize.xs, color: colors.textMuted },

  recordCard: {
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.xl,
    borderWidth: 2,
    borderColor: colors.cardBorder,
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  recordCardActive: { borderColor: colors.red, backgroundColor: colors.redSoft },
  micCircle: {
    width: 64, height: 64, borderRadius: 32,
    backgroundColor: colors.bgElevated, borderWidth: 2, borderColor: colors.cardBorderStrong,
    alignItems: 'center', justifyContent: 'center',
  },
  recordText: { color: colors.textSecondary, fontSize: fontSize.md },

  // Voice-first hero
  voiceHeaderHero: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.lg, marginBottom: spacing.sm },
  voiceHeroTitle: { color: colors.text, fontSize: fontSize.lg, fontWeight: fontWeight.semibold },
  recordCardHero: {
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.accentSoft,
    borderRadius: radius.xl,
    paddingVertical: spacing.xl + spacing.sm,
    paddingHorizontal: spacing.lg,
    borderWidth: 2,
    borderColor: colors.accent,
    gap: spacing.sm,
  },
  micCircleHero: {
    width: 84, height: 84, borderRadius: 42,
    backgroundColor: colors.bgElevated, borderWidth: 2, borderColor: colors.accent,
    alignItems: 'center', justifyContent: 'center',
  },
  recordTextHero: { color: colors.text, fontSize: fontSize.lg, fontWeight: fontWeight.semibold, marginTop: spacing.xs },
  recordHint: { color: colors.textSecondary, fontSize: fontSize.sm },

  divider: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.lg, marginBottom: spacing.sm },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.cardBorder },
  dividerText: { color: colors.textMuted, fontSize: fontSize.xs, textTransform: 'uppercase', letterSpacing: 0.6 },

  transcriptLabel: {
    color: colors.accentLight,
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: spacing.xs,
  },
  transcriptText: { color: colors.text, fontSize: fontSize.sm, lineHeight: 22 },

  syncBadge: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs,
    marginTop: spacing.lg, padding: spacing.sm,
    backgroundColor: colors.amberSoft, borderRadius: radius.md,
  },
  syncText: { color: colors.amber, fontSize: fontSize.xs },
});
