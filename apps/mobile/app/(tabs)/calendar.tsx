import { useState, useEffect, useRef } from 'react';
import { View, Text, ScrollView, StyleSheet, Alert, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Audio } from 'expo-av';
import * as FileSystem from 'expo-file-system';
import { api } from '@/lib/api';
import { colors, spacing, fontSize, fontWeight, radius } from '@/lib/theme';
import { haptic } from '@/lib/haptics';
import { Screen, Card, Button, Input, IconButton } from '@/components';

// Calendar will be imported dynamically to avoid crash if not installed
let Calendar: any = null;
try { Calendar = require('expo-calendar'); } catch {}

interface CalendarEvent {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  calendarId: string;
}

interface ParsedAlarm {
  title: string;
  date: string;
  time: string;
  datetime: Date;
  conflicts: CalendarEvent[];
}

export default function CalendarScreen() {
  const [hasPermission, setHasPermission] = useState(false);
  const [calendars, setCalendars] = useState<any[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [voiceInput, setVoiceInput] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [parsedAlarm, setParsedAlarm] = useState<ParsedAlarm | null>(null);
  const [parsing, setParsing] = useState(false);
  const [creating, setCreating] = useState(false);
  const recordingRef = useRef<Audio.Recording | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => { requestPermissions(); }, []);

  async function requestPermissions() {
    if (!Calendar) { setLoading(false); return; }
    try {
      const { status } = await Calendar.requestCalendarPermissionsAsync();
      setHasPermission(status === 'granted');
      if (status === 'granted') await loadCalendars();
    } catch {}
    setLoading(false);
  }

  async function loadCalendars() {
    if (!Calendar) return;
    try {
      const cals = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
      setCalendars(cals);
      const start = new Date();
      const end = new Date();
      end.setDate(end.getDate() + 7);
      const allEvents: CalendarEvent[] = [];
      for (const cal of cals) {
        try {
          const evts = await Calendar.getEventsAsync([cal.id], start, end);
          allEvents.push(...evts.map((e: any) => ({
            id: e.id, title: e.title, startDate: e.startDate, endDate: e.endDate, calendarId: cal.id,
          })));
        } catch {}
      }
      allEvents.sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());
      setEvents(allEvents);
    } catch (err: any) {
      Alert.alert('Error', 'Could not load calendars: ' + err.message);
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

    if (uri) {
      setTranscribing(true);
      try {
        const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
        const result = await api.transcribeAudio(base64);
        setVoiceInput(result.transcription || '');
      } catch (err: any) {
        Alert.alert('Transcription failed', err.message);
      } finally {
        setTranscribing(false);
      }
    }
  }

  async function parseAlarmInput() {
    if (!voiceInput.trim()) return;
    setParsing(true);
    setParsedAlarm(null);
    try {
      const parsed = parseNaturalDate(voiceInput.trim());
      if (!parsed) {
        Alert.alert('Could not parse', 'Try something like "Tomorrow at 3pm" or "March 28 at 9:00"');
        setParsing(false);
        return;
      }
      const conflicts = events.filter(e => {
        const eStart = new Date(e.startDate).getTime();
        const eEnd = new Date(e.endDate).getTime();
        const alarmTime = parsed.datetime.getTime();
        return alarmTime >= eStart && alarmTime <= eEnd;
      });
      haptic.success();
      setParsedAlarm({
        title: voiceInput.trim(),
        date: parsed.datetime.toLocaleDateString(),
        time: parsed.datetime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        datetime: parsed.datetime,
        conflicts,
      });
    } catch (err: any) {
      Alert.alert('Error', err.message);
    }
    setParsing(false);
  }

  async function createAlarm() {
    if (!parsedAlarm || !Calendar) return;
    setCreating(true);
    try {
      const defaultCal = calendars.find(c => c.isPrimary) || calendars.find(c => c.allowsModifications) || calendars[0];
      if (!defaultCal) { Alert.alert('Error', 'No writable calendar found'); setCreating(false); return; }
      const endDate = new Date(parsedAlarm.datetime);
      endDate.setMinutes(endDate.getMinutes() + 30);
      await Calendar.createEventAsync(defaultCal.id, {
        title: parsedAlarm.title,
        startDate: parsedAlarm.datetime,
        endDate,
        alarms: [{ relativeOffset: 0 }],
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      haptic.success();
      Alert.alert('Alarm created', `${parsedAlarm.title}\n${parsedAlarm.date} at ${parsedAlarm.time}`);
      setParsedAlarm(null);
      setVoiceInput('');
      await loadCalendars();
    } catch (err: any) {
      Alert.alert('Error', 'Could not create event: ' + err.message);
    }
    setCreating(false);
  }

  function formatDuration(s: number): string {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${sec.toString().padStart(2, '0')}`;
  }

  if (loading) {
    return (
      <Screen><View style={s.centerBox}><ActivityIndicator size="large" color={colors.accent} /></View></Screen>
    );
  }

  if (!Calendar) {
    return (
      <Screen>
        <View style={s.centerBox}>
          <Ionicons name="calendar-outline" size={48} color={colors.textMuted} />
          <Text style={s.emptyTitle}>Calendar unavailable</Text>
          <Text style={s.emptyHint}>Run: npx expo install expo-calendar</Text>
        </View>
      </Screen>
    );
  }

  if (!hasPermission) {
    return (
      <Screen>
        <View style={s.centerBox}>
          <Ionicons name="lock-closed-outline" size={48} color={colors.textMuted} />
          <Text style={s.emptyTitle}>Calendar access required</Text>
          <Button label="Grant access" onPress={requestPermissions} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={s.header}>
          <Text style={s.h1}>Calendar</Text>
          <Text style={s.subtitle}>Natural-language alarms · {events.length} upcoming</Text>
        </View>

        <SectionLabel text="Set alarm" />
        <Card>
          <Input
            value={voiceInput}
            onChangeText={setVoiceInput}
            placeholder='e.g. "Tomorrow at 3pm", "March 28 at 9:00"'
            onSubmitEditing={parseAlarmInput}
            returnKeyType="go"
          />
          <View style={s.alarmActions}>
            <Button
              label={parsing ? 'Parsing…' : 'Parse & preview'}
              onPress={parseAlarmInput}
              loading={parsing}
              disabled={!voiceInput.trim()}
              leftIcon={<Ionicons name="sparkles" size={16} color="#fff" />}
              fullWidth
              style={{ flex: 1 }}
            />
            <IconButton
              onPress={isRecording ? stopRecording : startRecording}
              size={44}
              variant="outline"
              disabled={transcribing}
              accessibilityLabel={isRecording ? 'Stop recording' : 'Start voice input'}
              style={isRecording ? { borderColor: colors.red, backgroundColor: colors.redSoft } : undefined}
            >
              {transcribing ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <Ionicons name={isRecording ? 'stop' : 'mic'} size={20} color={isRecording ? colors.red : colors.text} />
              )}
            </IconButton>
          </View>
          {isRecording ? (
            <Text style={s.recordingTime}>Recording &middot; {formatDuration(recordingDuration)}</Text>
          ) : null}
        </Card>

        {parsedAlarm && (
          <Card variant="accent" style={{ marginTop: spacing.md }}>
            <Text style={s.previewTitle}>{parsedAlarm.title}</Text>
            <Text style={s.previewDate}>{parsedAlarm.date} at {parsedAlarm.time}</Text>
            {parsedAlarm.conflicts.length > 0 && (
              <View style={s.conflictBox}>
                <Ionicons name="warning-outline" size={14} color={colors.amber} />
                <Text style={s.conflictText} numberOfLines={3}>
                  Conflicts with: {parsedAlarm.conflicts.map(c => c.title).join(', ')}
                </Text>
              </View>
            )}
            <View style={s.previewActions}>
              <Button
                label={creating ? 'Creating…' : 'Confirm alarm'}
                onPress={createAlarm}
                loading={creating}
                leftIcon={<Ionicons name="alarm-outline" size={16} color="#fff" />}
                style={{ flex: 1 }}
              />
              <Button label="Cancel" variant="secondary" onPress={() => setParsedAlarm(null)} />
            </View>
          </Card>
        )}

        <SectionLabel text={`Upcoming · next 7 days`} />
        {events.length === 0 ? (
          <Card><Text style={s.emptyHint}>Nothing on the calendar in the next week.</Text></Card>
        ) : (
          <View style={{ gap: spacing.sm }}>
            {events.slice(0, 20).map(e => {
              const start = new Date(e.startDate);
              const today = new Date();
              const isToday = start.toDateString() === today.toDateString();
              const isTomorrow = start.toDateString() === new Date(today.getTime() + 86400000).toDateString();
              const dayLabel = isToday ? 'Today' : isTomorrow ? 'Tomorrow' : start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
              const cal = calendars.find(c => c.id === e.calendarId);
              return (
                <Card key={e.id} accentBorderColor={cal?.color || colors.accent}>
                  <Text style={s.eventTitle} numberOfLines={1}>{e.title}</Text>
                  <Text style={s.eventTime}>
                    {dayLabel} &middot; {start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </Card>
              );
            })}
          </View>
        )}

        <SectionLabel text={`Calendars · ${calendars.length}`} />
        <Card>
          <View style={{ gap: spacing.sm }}>
            {calendars.map(c => (
              <View key={c.id} style={s.calRow}>
                <View style={[s.calDot, { backgroundColor: c.color || colors.accent }]} />
                <Text style={s.calName} numberOfLines={1}>{c.title}</Text>
                <Text style={s.calSource}>{c.source?.name || c.type}</Text>
              </View>
            ))}
          </View>
        </Card>

        <View style={{ height: 140 }} />
      </ScrollView>
    </Screen>
  );
}

function SectionLabel({ text }: { text: string }) {
  return <Text style={s.sectionLabel}>{text}</Text>;
}

function parseNaturalDate(input: string): { datetime: Date } | null {
  const now = new Date();
  const lower = input.toLowerCase();

  let hours = -1, minutes = 0;
  const timeMatch = lower.match(/(\d{1,2}):(\d{2})\s*(am|pm)?/i) || lower.match(/(\d{1,2})\s*(am|pm)/i);
  if (timeMatch) {
    hours = parseInt(timeMatch[1]);
    minutes = timeMatch[2] && timeMatch[2].length === 2 && !isNaN(parseInt(timeMatch[2])) ? parseInt(timeMatch[2]) : 0;
    const ampm = (timeMatch[3] || timeMatch[2] || '').toLowerCase();
    if (ampm === 'pm' && hours < 12) hours += 12;
    if (ampm === 'am' && hours === 12) hours = 0;
  }
  if (hours === -1) return null;

  let date = new Date(now);

  if (lower.includes('today')) {
    // today
  } else if (lower.includes('tomorrow')) {
    date.setDate(date.getDate() + 1);
  } else if (lower.match(/next\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/i)) {
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const match = lower.match(/next\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/i)!;
    const targetDay = days.indexOf(match[1].toLowerCase());
    const currentDay = date.getDay();
    let diff = targetDay - currentDay;
    if (diff <= 0) diff += 7;
    date.setDate(date.getDate() + diff);
  } else if (lower.match(/(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/i)) {
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const match = lower.match(/(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/i)!;
    const targetDay = days.indexOf(match[1].toLowerCase());
    const currentDay = date.getDay();
    let diff = targetDay - currentDay;
    if (diff <= 0) diff += 7;
    date.setDate(date.getDate() + diff);
  } else {
    const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    const monthMatch = lower.match(/(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+(\d{1,2})/i);
    if (monthMatch) {
      const monthStr = monthMatch[1].toLowerCase();
      const month = monthNames.findIndex(m => m.startsWith(monthStr));
      const day = parseInt(monthMatch[2]);
      if (month >= 0) {
        date.setMonth(month, day);
        if (date < now) date.setFullYear(date.getFullYear() + 1);
      }
    }
    const slashMatch = lower.match(/(\d{1,2})\/(\d{1,2})/);
    if (slashMatch) {
      date.setMonth(parseInt(slashMatch[1]) - 1, parseInt(slashMatch[2]));
      if (date < now) date.setFullYear(date.getFullYear() + 1);
    }
  }

  date.setHours(hours, minutes, 0, 0);
  return { datetime: date };
}

const s = StyleSheet.create({
  content: { padding: spacing.md, paddingBottom: spacing.xxl },
  centerBox: {
    flex: 1, justifyContent: 'center', alignItems: 'center',
    gap: spacing.md, padding: spacing.lg,
  },

  header: { marginBottom: spacing.md },
  h1: { color: colors.text, fontSize: fontSize.xxl, fontWeight: fontWeight.bold },
  subtitle: { color: colors.textMuted, fontSize: fontSize.sm, marginTop: 2 },

  sectionLabel: {
    color: colors.textSecondary,
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },

  emptyTitle: { color: colors.text, fontSize: fontSize.md, fontWeight: fontWeight.semibold, textAlign: 'center' },
  emptyHint: { color: colors.textMuted, fontSize: fontSize.sm, textAlign: 'center' },

  alarmActions: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center', marginTop: spacing.sm },
  recordingTime: { color: colors.red, fontSize: fontSize.xs, marginTop: spacing.sm, fontVariant: ['tabular-nums'] },

  previewTitle: { color: colors.text, fontSize: fontSize.lg, fontWeight: fontWeight.semibold },
  previewDate: { color: colors.accentLight, fontSize: fontSize.md, marginTop: 4 },
  previewActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },

  conflictBox: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2,
    marginTop: spacing.sm, backgroundColor: colors.amberSoft,
    borderRadius: radius.md, padding: spacing.sm,
  },
  conflictText: { color: colors.amber, fontSize: fontSize.xs, flex: 1 },

  eventTitle: { color: colors.text, fontSize: fontSize.md, fontWeight: fontWeight.medium },
  eventTime: { color: colors.textMuted, fontSize: fontSize.xs, marginTop: 2 },

  calRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  calDot: { width: 10, height: 10, borderRadius: 5 },
  calName: { color: colors.text, fontSize: fontSize.sm, flex: 1 },
  calSource: { color: colors.textMuted, fontSize: fontSize.xs },
});
