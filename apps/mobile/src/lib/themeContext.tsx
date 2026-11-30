import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, Platform, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  getThemeColors,
  LIGHT_COLORS,
  type ThemeColors,
  type ThemeScheme,
} from '@arete/shared';

const STORAGE_KEY = 'arete-theme';

interface ThemeContextValue {
  theme: ThemeScheme;
  isDark: boolean;
  colors: ThemeColors;
  setTheme: (next: ThemeScheme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  isDark: false,
  colors: LIGHT_COLORS,
  setTheme: () => {},
  toggleTheme: () => {},
});

function syncWebDocumentTheme(scheme: ThemeScheme, colors: ThemeColors) {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', scheme === 'dark');
  document.documentElement.style.colorScheme = scheme;
  document.body.style.backgroundColor = colors.canvas;
  document.body.style.color = colors.ink;
}

function readInitialScheme(): ThemeScheme {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
      if (window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    } catch {
      // Ignore storage access restrictions
    }
    return 'light';
  }
  return Appearance.getColorScheme() === 'dark' ? 'dark' : 'light';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeScheme>(() => readInitialScheme());
  const colors = useMemo(() => getThemeColors(theme), [theme]);

  useEffect(() => {
    syncWebDocumentTheme(theme, colors);
  }, [theme, colors]);

  function setTheme(next: ThemeScheme) {
    setThemeState(next);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Ignore storage write errors
      }
    }
  }

  function toggleTheme() {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      isDark: theme === 'dark',
      colors,
      setTheme,
      toggleTheme,
    }),
    [theme, colors]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

export function useThemedStyles<T>(factory: (colors: ThemeColors) => T): T {
  const { colors } = useTheme();
  return useMemo(() => factory(colors), [factory, colors]);
}

export function ThemeToggleButton() {
  const { isDark, colors, toggleTheme } = useTheme();
  return (
    <Pressable
      onPress={toggleTheme}
      accessibilityRole="button"
      accessibilityLabel={isDark ? 'Switch to light mode' : 'Switch to night mode'}
      style={[
        toggleStyles.button,
        {
          borderColor: colors.hairline,
          backgroundColor: colors.canvasElevated,
        },
      ]}
    >
      <Ionicons
        name={isDark ? 'sunny-outline' : 'moon-outline'}
        size={15}
        color={colors.ink}
      />
    </Pressable>
  );
}

const toggleStyles = StyleSheet.create({
  button: {
    width: 30,
    height: 30,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
