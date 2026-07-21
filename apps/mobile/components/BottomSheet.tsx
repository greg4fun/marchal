import { ReactNode } from 'react';
import { Modal, View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, spacing, fontSize, fontWeight } from '@/lib/theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  // When true, content is rendered inside a ScrollView. Default true.
  scrollable?: boolean;
  // When true, sheet takes most of the screen instead of hugging content.
  large?: boolean;
};

export function BottomSheet({ visible, onClose, title, children, scrollable = true, large }: Props) {
  const body = scrollable ? (
    <ScrollView
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ paddingBottom: spacing.lg }}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  ) : (
    <View style={{ paddingBottom: spacing.lg }}>{children}</View>
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <Pressable style={s.backdrop} onPress={onClose} />
      <View style={[s.wrap, large && s.wrapLarge]} pointerEvents="box-none">
        <SafeAreaView edges={['bottom']} style={s.sheet}>
          <View style={s.handle} />
          {title ? (
            <View style={s.header}>
              <Text style={s.title}>{title}</Text>
              <Pressable onPress={onClose} hitSlop={12}>
                <Text style={s.close}>&#215;</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={s.content}>{body}</View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    inset: 0,
    backgroundColor: colors.overlay,
  },
  wrap: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  wrapLarge: {
    paddingTop: spacing.xxl * 2,
  },
  sheet: {
    backgroundColor: colors.bgElevated,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: 1,
    borderColor: colors.cardBorder,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.cardBorderStrong,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderColor: colors.cardBorder,
  },
  title: {
    color: colors.text,
    fontSize: fontSize.md,
    fontWeight: fontWeight.semibold,
  },
  close: {
    color: colors.textSecondary,
    fontSize: fontSize.xxl,
    lineHeight: fontSize.xxl,
    paddingHorizontal: spacing.sm,
  },
  content: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
});
