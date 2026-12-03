import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Tabs } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { DesktopNavSidebar } from '@/src/components/DesktopNavSidebar';
import { DesktopNavProvider, useResponsiveLayout } from '@/src/lib/responsive';
import { useTheme } from '@/src/lib/themeContext';

export default function TabLayout() {
  const { colors, isDark } = useTheme();
  const { isDesktop } = useResponsiveLayout();

  return (
    <DesktopNavProvider hasSidebar={isDesktop}>
      <View style={[styles.shell, isDesktop && styles.shellDesktop]}>
        {isDesktop ? <DesktopNavSidebar /> : null}

        <View style={styles.contentPane}>
          <Tabs
            screenOptions={{
              tabBarActiveTintColor: isDark ? '#F3F4F6' : colors.ink,
              tabBarInactiveTintColor: isDark ? '#6B7280' : colors.mute,
              tabBarStyle: isDesktop
                ? { display: 'none' }
                : {
                    backgroundColor: isDark ? '#0B0D11' : colors.canvas,
                    borderTopColor: isDark ? 'rgba(255,255,255,0.08)' : colors.hairline,
                  },
              headerShown: false,
            }}
          >
            <Tabs.Screen
              name="index"
              options={{
                title: 'Courses',
                tabBarIcon: ({ color }) => (
                  <SymbolView
                    name={{ ios: 'book.closed', android: 'menu_book', web: 'menu_book' }}
                    tintColor={color}
                    size={22}
                  />
                ),
              }}
            />
            <Tabs.Screen
              name="voice"
              options={{
                title: 'Voice',
                tabBarIcon: ({ color }) => (
                  <SymbolView
                    name={{ ios: 'mic', android: 'mic', web: 'mic' }}
                    tintColor={color}
                    size={22}
                  />
                ),
              }}
            />
            <Tabs.Screen
              name="progress"
              options={{
                title: 'Progress',
                tabBarIcon: ({ color }) => (
                  <SymbolView
                    name={{ ios: 'chart.bar', android: 'analytics', web: 'analytics' }}
                    tintColor={color}
                    size={22}
                  />
                ),
              }}
            />
            <Tabs.Screen
              name="profile"
              options={{
                title: 'Profile',
                tabBarIcon: ({ color }) => (
                  <SymbolView
                    name={{ ios: 'person.circle', android: 'person', web: 'person' }}
                    tintColor={color}
                    size={22}
                  />
                ),
              }}
            />
          </Tabs>
        </View>
      </View>
    </DesktopNavProvider>
  );
}

const styles = StyleSheet.create({
  shell: {
    flex: 1,
    flexDirection: 'column',
  },
  shellDesktop: {
    flexDirection: 'row',
  },
  contentPane: {
    flex: 1,
    minWidth: 0,
  },
});
