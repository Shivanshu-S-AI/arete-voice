import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useAuth } from '@/src/lib/authContext';
import { useResponsiveLayout } from '@/src/lib/responsive';
import { useStudentSurface } from '@/src/lib/studentSurface';

type NavDestination = {
  key: 'courses' | 'voice' | 'progress' | 'profile';
  label: string;
  href: '/(tabs)' | '/(tabs)/voice' | '/(tabs)/progress' | '/(tabs)/profile';
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  toneKey: 'info' | 'danger' | 'success' | 'neutral';
};

const NAV_ITEMS: NavDestination[] = [
  {
    key: 'courses',
    label: 'Courses',
    href: '/(tabs)',
    icon: 'book-outline',
    activeIcon: 'book',
    toneKey: 'info',
  },
  {
    key: 'voice',
    label: 'Voice',
    href: '/(tabs)/voice',
    icon: 'mic-outline',
    activeIcon: 'mic',
    toneKey: 'danger',
  },
  {
    key: 'progress',
    label: 'Progress',
    href: '/(tabs)/progress',
    icon: 'bar-chart-outline',
    activeIcon: 'bar-chart',
    toneKey: 'success',
  },
  {
    key: 'profile',
    label: 'Profile',
    href: '/(tabs)/profile',
    icon: 'person-outline',
    activeIcon: 'person',
    toneKey: 'info',
  },
];

function resolveActiveKey(pathname: string): NavDestination['key'] {
  const normalized = pathname.replace(/^\/student/, '').replace(/\/+$/, '') || '/';
  if (normalized === '/voice' || normalized.startsWith('/voice/')) return 'voice';
  if (normalized === '/progress' || normalized.startsWith('/progress/')) return 'progress';
  if (normalized === '/profile' || normalized.startsWith('/profile/')) return 'profile';
  return 'courses';
}

function getInitials(name: string | null | undefined, email: string | null | undefined): string {
  const clean = (name ?? '').trim();
  if (clean) {
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return clean.slice(0, 2).toUpperCase();
  }
  return (email ?? 'ST').slice(0, 2).toUpperCase();
}

export function DesktopNavSidebar() {
  const surface = useStudentSurface();
  const { sidebarWidth } = useResponsiveLayout();
  const { actor } = useAuth();
  const pathname = usePathname();
  const activeKey = resolveActiveKey(pathname);

  const initials = getInitials(actor?.fullName, actor?.email);

  return (
    <View
      accessibilityRole={Platform.OS === 'web' ? ('navigation' as never) : undefined}
      accessibilityLabel="Main navigation"
      style={[
        styles.sidebar,
        {
          width: sidebarWidth,
          backgroundColor: surface.headerBg,
          borderRightColor: surface.subtleBorder,
        },
      ]}
    >
      {/* Brand mark header matching StudentTopBar height (54px) */}
      <View style={[styles.brandHeader, { borderBottomColor: surface.subtleBorder }]}>
        <Pressable
          onPress={() => router.replace('/(tabs)')}
          accessibilityRole="button"
          accessibilityLabel="Arete Home"
          style={({ pressed }) => [
            styles.brandRow,
            surface.pointerCursor,
            pressed && styles.pressedFade,
          ]}
        >
          <View
            style={[
              styles.brandBadge,
              { backgroundColor: surface.isDark ? '#FFFFFF' : '#171717' },
            ]}
          >
            <Ionicons
              name="school"
              size={14}
              color={surface.isDark ? '#0B0D11' : '#FFFFFF'}
            />
          </View>
          <View style={styles.brandTextCol}>
            <Text style={[styles.brandName, { color: surface.headingInk }]}>Arete</Text>
          </View>
        </Pressable>
      </View>

      {/* Primary navigation — exact 4 existing destinations */}
      <View style={styles.navList}>
        <Text
          style={[
            styles.navSectionLabel,
            { color: surface.monoMute, fontFamily: surface.monoFont },
          ]}
        >
          WORKSPACE
        </Text>
        {NAV_ITEMS.map((item) => {
          const active = activeKey === item.key;
          const tone = surface.tones[item.toneKey];

          return (
            <Pressable
              key={item.key}
              onPress={() => {
                if (!active) {
                  router.replace(item.href);
                }
              }}
              accessibilityRole="tab"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: active }}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                styles.navItem,
                active
                  ? {
                      backgroundColor: surface.isDark
                        ? 'rgba(255,255,255,0.07)'
                        : 'rgba(23,23,23,0.06)',
                      borderColor: surface.subtleBorder,
                    }
                  : hovered
                  ? {
                      backgroundColor: surface.isDark
                        ? 'rgba(255,255,255,0.04)'
                        : 'rgba(23,23,23,0.03)',
                      borderColor: 'transparent',
                    }
                  : {
                      backgroundColor: 'transparent',
                      borderColor: 'transparent',
                    },
                surface.pointerCursor,
                pressed && styles.pressedFade,
              ]}
            >
              <View
                style={[
                  styles.navIconWrap,
                  active
                    ? {
                        backgroundColor: tone.bg,
                        borderColor: tone.border,
                      }
                    : {
                        backgroundColor: 'transparent',
                        borderColor: 'transparent',
                      },
                ]}
              >
                <Ionicons
                  name={active ? item.activeIcon : item.icon}
                  size={16}
                  color={active ? tone.text : surface.mutedInk}
                />
              </View>
              <Text
                numberOfLines={1}
                style={[
                  styles.navLabel,
                  {
                    color: active ? surface.headingInk : surface.mutedInk,
                    fontWeight: active ? '600' : '500',
                  },
                ]}
              >
                {item.label}
              </Text>
              {active ? (
                <View style={[styles.activeDot, { backgroundColor: tone.text }]} />
              ) : null}
            </Pressable>
          );
        })}
      </View>

      {/* Bottom student account shortcut linking to existing Profile destination */}
      {actor ? (
        <View style={[styles.footer, { borderTopColor: surface.hairlineSep }]}>
          <Pressable
            onPress={() => router.replace('/(tabs)/profile')}
            accessibilityRole="button"
            accessibilityLabel={`Open profile for ${actor.fullName || actor.email}`}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.accountTile,
              {
                backgroundColor: hovered
                  ? surface.itemBg
                  : activeKey === 'profile'
                  ? surface.itemBg
                  : 'transparent',
                borderColor: activeKey === 'profile' ? surface.subtleBorder : 'transparent',
              },
              surface.pointerCursor,
              pressed && styles.pressedFade,
            ]}
          >
            <View
              style={[
                styles.avatarCircle,
                {
                  backgroundColor: surface.tones.info.bg,
                  borderColor: surface.tones.info.border,
                },
              ]}
            >
              <Text style={[styles.avatarText, { color: surface.tones.info.text }]}>
                {initials}
              </Text>
            </View>
            <View style={styles.accountTextCol}>
              <Text
                numberOfLines={1}
                style={[styles.accountName, { color: surface.headingInk }]}
              >
                {actor.fullName || 'Student'}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.accountEmail, { color: surface.monoMute }]}
              >
                {actor.email}
              </Text>
            </View>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sidebar: {
    height: '100%',
    borderRightWidth: 1,
    justifyContent: 'space-between',
    flexShrink: 0,
  },
  brandHeader: {
    height: 54,
    paddingHorizontal: 18,
    borderBottomWidth: 1,
    justifyContent: 'center',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandBadge: {
    width: 28,
    height: 28,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTextCol: {
    flex: 1,
    minWidth: 0,
  },
  brandName: {
    fontSize: 15.5,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  navList: {
    flex: 1,
    paddingHorizontal: 12,
    paddingTop: 18,
    gap: 4,
  },
  navSectionLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.9,
    paddingHorizontal: 10,
    paddingBottom: 6,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  navIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navLabel: {
    fontSize: 14,
    flex: 1,
    letterSpacing: -0.15,
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 9999,
    marginRight: 4,
  },
  footer: {
    padding: 12,
    borderTopWidth: 1,
  },
  accountTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  avatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarText: {
    fontSize: 12,
    fontWeight: '700',
  },
  accountTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  accountName: {
    fontSize: 13,
    fontWeight: '600',
  },
  accountEmail: {
    fontSize: 11.5,
  },
  pressedFade: {
    opacity: 0.78,
  },
});
