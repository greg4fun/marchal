export const colors = {
  // Surfaces
  bg: '#030712',
  bgElevated: '#0b1220',
  card: '#111827',
  cardHover: '#1a2332',
  cardBorder: '#1f2937',
  cardBorderStrong: '#374151',
  overlay: 'rgba(0,0,0,0.6)',

  // Text
  text: '#f9fafb',
  textSecondary: '#9ca3af',
  textMuted: '#6b7280',
  textDim: '#4b5563',

  // Accent
  accent: '#6366f1',
  accentLight: '#818cf8',
  accentSoft: 'rgba(99,102,241,0.15)',

  // Semantic
  green: '#22c55e',
  greenSoft: 'rgba(34,197,94,0.15)',
  red: '#ef4444',
  redSoft: 'rgba(239,68,68,0.15)',
  amber: '#f59e0b',
  amberSoft: 'rgba(245,158,11,0.15)',
  cyan: '#06b6d4',
  purple: '#a855f7',
  orange: '#f97316',
  blue: '#3b82f6',
};

export const priorityColor: Record<string, string> = {
  critical: colors.red,
  high: colors.orange,
  medium: colors.amber,
  low: colors.blue,
  someday: colors.textMuted,
};

export const statusColor: Record<string, string> = {
  todo: colors.textMuted,
  in_progress: colors.cyan,
  done: colors.green,
  blocked: colors.red,
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
};

export const fontSize = {
  xs: 11,
  sm: 13,
  md: 15,
  lg: 18,
  xl: 22,
  xxl: 28,
  xxxl: 34,
};

export const fontWeight = {
  regular: '400' as const,
  medium: '500' as const,
  semibold: '600' as const,
  bold: '700' as const,
};

export const radius = {
  xs: 4,
  sm: 6,
  md: 10,
  lg: 14,
  xl: 20,
  pill: 999,
};

export const shadow = {
  // iOS shadow + Android elevation packaged together
  sm: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.25,
    shadowRadius: 2,
    elevation: 2,
  },
  md: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  lg: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 16,
    elevation: 12,
  },
};

export const hitSlop = { top: 8, bottom: 8, left: 8, right: 8 };
export const minTouchTarget = 44;
