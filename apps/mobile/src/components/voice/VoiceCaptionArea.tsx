import React, { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { DESIGN_TOKENS, type ThemeColors, type VoiceSourceReference } from '@arete/shared';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';

export function VoiceCaptionArea({
  text,
  muted = false,
  isPlaying,
  playbackCurrentTime,
  playbackDuration,
  ttsUnavailableNotice,
  canReplayAudio,
  canRetryTts,
  onReplayAudio,
  onRetryTts,
  citations,
  onOpenCitation,
  maxWidth = 460,
}: {
  text: string | null;
  muted?: boolean;
  isPlaying: boolean;
  playbackCurrentTime: number;
  playbackDuration: number;
  ttsUnavailableNotice?: string | null;
  canReplayAudio?: boolean;
  canRetryTts?: boolean;
  onReplayAudio?: () => void;
  onRetryTts?: () => void;
  citations?: VoiceSourceReference[];
  onOpenCitation?: (docId: string, page: number) => void;
  maxWidth?: number;
}) {
  const { colors, isDark } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [expanded, setExpanded] = useState(false);

  const trimmed = (text ?? '').trim();
  const words = useMemo(() => (trimmed ? trimmed.split(/\s+/) : []), [trimmed]);
  const isLong = words.length > 44 || trimmed.length > 260;

  // Synchronize subtle word progression with actual playback time without hiding text
  const spokenWordCount = useMemo(() => {
    if (!isPlaying || playbackDuration <= 0 || words.length === 0) {
      return words.length;
    }
    const ratio = Math.max(0, Math.min(1, playbackCurrentTime / playbackDuration));
    return Math.max(1, Math.min(words.length, Math.ceil(words.length * ratio)));
  }, [isPlaying, playbackCurrentTime, playbackDuration, words.length]);

  // Keep caption focused to recent ~5 lines unless expanded
  const displayedWords = useMemo(() => {
    if (expanded || !isLong) return words;
    if (isPlaying && spokenWordCount > 36) {
      const start = Math.max(0, spokenWordCount - 28);
      return words.slice(start, Math.min(words.length, start + 42));
    }
    return words.slice(0, 42);
  }, [expanded, isLong, words, isPlaying, spokenWordCount]);

  if (!trimmed && !ttsUnavailableNotice) {
    return null;
  }

  return (
    <View style={[styles.container, { maxWidth }]} accessibilityLiveRegion="polite">
      {trimmed ? (
        <View style={styles.captionWrap}>
          {isPlaying && playbackDuration > 0 && !expanded && !isLong ? (
            <Text style={styles.captionText} selectable>
              <Text style={styles.spokenWords}>{words.slice(0, spokenWordCount).join(' ')}</Text>
              {spokenWordCount < words.length ? (
                <Text style={styles.upcomingWords}>
                  {' '}
                  {words.slice(spokenWordCount).join(' ')}
                </Text>
              ) : null}
            </Text>
          ) : (
            <Text
              style={[
                styles.captionText,
                muted ? { color: isDark ? '#8E96A4' : colors.body, fontSize: 14, lineHeight: 21 } : styles.spokenWords,
              ]}
              selectable
            >
              {displayedWords.join(' ')}
              {!expanded && isLong ? '...' : ''}
            </Text>
          )}
        </View>
      ) : null}

      {/* Minimal contextual actions underneath caption only when relevant */}
      <View style={styles.metaRow}>
        {isLong ? (
          <Pressable
            onPress={() => setExpanded((v) => !v)}
            style={styles.metaChip}
            accessibilityRole="button"
            accessibilityLabel={expanded ? 'Show shorter caption' : 'Show full response'}
          >
            <Text style={styles.metaChipText}>{expanded ? 'Less' : 'Full reply'}</Text>
          </Pressable>
        ) : null}

        {!isPlaying && canReplayAudio && onReplayAudio ? (
          <Pressable
            onPress={onReplayAudio}
            style={styles.metaChip}
            accessibilityRole="button"
            accessibilityLabel="Listen to AI response again"
          >
            <Ionicons name="volume-medium-outline" size={13} color={colors.body} />
            <Text style={styles.metaChipText}>Listen</Text>
          </Pressable>
        ) : null}

        {canRetryTts && onRetryTts ? (
          <Pressable
            onPress={onRetryTts}
            style={styles.metaChip}
            accessibilityRole="button"
            accessibilityLabel="Retry generating speech"
          >
            <Ionicons name="refresh-outline" size={13} color={colors.body} />
            <Text style={styles.metaChipText}>Retry audio</Text>
          </Pressable>
        ) : null}

        {citations && citations.length > 0 && onOpenCitation
          ? citations.slice(0, 2).map((cit, idx) => (
              <Pressable
                key={`cap-cit-${idx}`}
                onPress={() => onOpenCitation(cit.documentId, cit.page)}
                style={styles.metaChip}
                accessibilityRole="button"
                accessibilityLabel={`Open source ${cit.documentTitle ?? 'material'} page ${cit.page}`}
              >
                <Ionicons name="book-outline" size={12} color={colors.link} />
                <Text style={[styles.metaChipText, { color: colors.link }]}>
                  {cit.documentTitle ?? 'Source'} p.{cit.page}
                </Text>
              </Pressable>
            ))
          : null}
      </View>

      {ttsUnavailableNotice ? (
        <Text style={styles.ttsNote}>{ttsUnavailableNotice}</Text>
      ) : null}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      width: '100%',
      maxWidth: 460,
      alignItems: 'center',
      paddingHorizontal: DESIGN_TOKENS.spacing.md,
      gap: 10,
    },
    captionWrap: {
      width: '100%',
      borderRadius: DESIGN_TOKENS.rounded.md,
      paddingVertical: 6,
      paddingHorizontal: 8,
    },
    captionText: {
      fontSize: 16,
      lineHeight: 24,
      textAlign: 'center',
    },
    spokenWords: {
      color: colors.ink,
      fontWeight: '400',
    },
    upcomingWords: {
      color: colors.body,
      fontWeight: '400',
    },
    metaRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      alignItems: 'center',
      gap: 8,
    },
    metaChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: DESIGN_TOKENS.rounded.full,
      borderWidth: 1,
      borderColor: colors.hairline,
      backgroundColor: colors.canvasElevated,
    },
    metaChipText: {
      fontSize: 12,
      fontWeight: '500',
      color: colors.body,
    },
    ttsNote: {
      fontSize: 12,
      color: colors.mute,
      textAlign: 'center',
    },
  });
