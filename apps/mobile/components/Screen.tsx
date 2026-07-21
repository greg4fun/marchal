import { ReactNode } from 'react';
import { View, StyleSheet, ViewStyle, StatusBar } from 'react-native';
import { SafeAreaView, Edge } from 'react-native-safe-area-context';
import { colors } from '@/lib/theme';

type Props = {
  children: ReactNode;
  style?: ViewStyle;
  // Which edges to apply safe-area padding on. Tab screens should skip `bottom`
  // because the tab bar already provides its own inset.
  edges?: Edge[];
  // Slightly lighter surface for modal-like screens.
  elevated?: boolean;
};

export function Screen({ children, style, edges = ['top', 'left', 'right'], elevated }: Props) {
  return (
    <SafeAreaView
      edges={edges}
      style={[s.root, elevated && { backgroundColor: colors.bgElevated }]}
    >
      <StatusBar barStyle="light-content" />
      <View style={[s.inner, style]}>{children}</View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  inner: {
    flex: 1,
  },
});
