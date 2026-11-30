import { Link, Stack } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { DESIGN_TOKENS, type ThemeColors } from '@arete/shared';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';

export default function NotFoundScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <>
      <Stack.Screen options={{ title: 'Not Found' }} />
      <View style={styles.container}>
        <Text style={styles.title}>This screen does not exist.</Text>
        <Link href="/(tabs)" style={styles.link}>
          <Text style={styles.linkText}>Return to Courses Shell</Text>
        </Link>
      </View>
    </>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: DESIGN_TOKENS.spacing.lg,
    backgroundColor: colors.canvas,
  },
  title: {
    fontSize: DESIGN_TOKENS.typography.headingMd.fontSize,
    fontWeight: DESIGN_TOKENS.typography.headingMd.fontWeight,
    letterSpacing: DESIGN_TOKENS.typography.headingMd.letterSpacing,
    color: colors.ink,
  },
  link: {
    marginTop: DESIGN_TOKENS.spacing.md,
    paddingVertical: DESIGN_TOKENS.spacing.sm,
  },
  linkText: {
    fontSize: DESIGN_TOKENS.typography.bodyMd.fontSize,
    color: colors.link,
  },
});
