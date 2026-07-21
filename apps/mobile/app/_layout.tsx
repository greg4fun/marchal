import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { startSyncListener } from '@/lib/sync';
import { colors } from '@/lib/theme';
import { ModeProvider } from '@/lib/ModeContext';

export default function RootLayout() {
  useEffect(() => {
    startSyncListener();
  }, []);

  return (
    <ModeProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: '600' },
          contentStyle: { backgroundColor: colors.bg },
          animation: 'none',
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="login" options={{ headerShown: false, presentation: 'fullScreenModal' }} />
        <Stack.Screen name="capture" options={{ headerShown: false, presentation: 'fullScreenModal' }} />
        <Stack.Screen name="call" options={{ headerShown: false, presentation: 'fullScreenModal' }} />
        <Stack.Screen name="project/[id]" options={{ title: 'Project' }} />
      </Stack>
    </ModeProvider>
  );
}
