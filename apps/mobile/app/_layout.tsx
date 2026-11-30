import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { View } from 'react-native';
import 'react-native-reanimated';

import { AuthProvider } from '@/src/lib/authContext';
import { queryClient } from '@/src/lib/queryClient';
import { ThemeProvider, useTheme } from '@/src/lib/themeContext';

export { ErrorBoundary } from 'expo-router';

export const unstable_settings = {
  anchor: '(tabs)',
};

SplashScreen.preventAutoHideAsync();

function ThemedStack() {
  const { colors } = useTheme();

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.canvas },
        headerBackground: () => (
          <View
            style={{
              flex: 1,
              backgroundColor: colors.canvas,
              borderBottomWidth: 1,
              borderBottomColor: colors.hairline,
            }}
          />
        ),
        headerTintColor: colors.ink,
        headerTitleStyle: { color: colors.ink },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.canvas },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen
        name="(auth)/sign-in"
        options={{ title: 'Account Access', presentation: 'modal' }}
      />
      <Stack.Screen
        name="(auth)/onboarding"
        options={{ title: 'Student Onboarding', presentation: 'modal' }}
      />
      <Stack.Screen name="courses/[courseId]/index" options={{ title: 'Course Syllabus' }} />
      <Stack.Screen
        name="courses/[courseId]/topics/[topicId]"
        options={{ title: 'Topic Study Guide' }}
      />
      <Stack.Screen
        name="courses/[courseId]/supplementary"
        options={{ title: 'Supplementary Notes' }}
      />
      <Stack.Screen name="materials/[documentId]" options={{ title: 'Material Viewer' }} />
      <Stack.Screen name="voice/[sessionId]" options={{ headerShown: false }} />
      <Stack.Screen
        name="objectives/[objectiveId]"
        options={{ title: 'Objective Insight' }}
      />
    </Stack>
  );
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <ThemedStack />
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
