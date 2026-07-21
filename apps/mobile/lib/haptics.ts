import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

// Thin wrapper. Silently no-ops on web / when haptics are unavailable so
// callers never have to guard.
function safe(fn: () => Promise<void> | void) {
  if (Platform.OS === 'web') return;
  try { fn(); } catch {}
}

export const haptic = {
  // Light feedback for routine taps (toggle, select, open)
  tap: () => safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  // Medium thump for meaningful actions (move, save, submit)
  press: () => safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  // Selection click (segmented control, picker step)
  select: () => safe(() => Haptics.selectionAsync()),
  // Positive completion
  success: () => safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  // Warning
  warning: () => safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  // Error
  error: () => safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
