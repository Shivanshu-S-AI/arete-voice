import React, { useEffect, useState } from 'react';
import { Image, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { DESIGN_TOKENS, type ThemeColors } from '@arete/shared';
import { useTheme, useThemedStyles } from '@/src/lib/themeContext';
import { ShellScreen } from '@/src/components/ShellScreen';
import { StatusPill } from '@/src/components/StatusPill';
import {
  ActionButton,
  DocumentStatusPill,
  HairlineCard,
  LoadingCard,
  StateNoticeCard,
  formatBytes,
} from '@/src/components/ui';
import {
  fetchDocumentAccess,
  recordStudentTopicActivity,
  resolveAndroidSafeAccessUrl,
} from '@/src/lib/api';
import { useStudyPrefsStore } from '@/src/lib/stores/studyPrefsStore';

export default function MaterialViewerScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { documentId, page } = useLocalSearchParams<{ documentId: string; page?: string }>();
  const initialPage = Number.parseInt(page ?? '1', 10) || 1;
  const [selectedPageNumber, setSelectedPageNumber] = useState(initialPage);
  const [openError, setOpenError] = useState<string | null>(null);
  const setActiveLearningContext = useStudyPrefsStore((s) => s.setActiveLearningContext);

  const accessQuery = useQuery({
    queryKey: ['document-access', documentId],
    queryFn: () => fetchDocumentAccess(String(documentId)),
    enabled: Boolean(documentId),
  });

  const data = accessQuery.data;
  const pages = data?.pages ?? [];
  const doc = data?.document;

  useEffect(() => {
    if (!doc?.id || !doc.courseId) return;
    setActiveLearningContext({
      source: 'opened_document',
      courseId: doc.courseId,
      topicId: doc.topicId ?? null,
      documentId: doc.id,
      documentTitle: doc.title,
      updatedAt: Date.now(),
    });
    if (doc.topicId) {
      void recordStudentTopicActivity({
        courseId: doc.courseId,
        topicId: doc.topicId,
        documentId: doc.id,
      });
    }
  }, [doc?.id, doc?.courseId, doc?.topicId, doc?.title, setActiveLearningContext]);

  useEffect(() => {
    if (pages.length > 0 && !pages.some((p) => p.pageNumber === selectedPageNumber)) {
      setSelectedPageNumber(pages[0].pageNumber);
    }
  }, [pages, selectedPageNumber]);

  const activePage = pages.find((p) => p.pageNumber === selectedPageNumber) ?? pages[0] ?? null;
  const resolvedUrl = data?.accessUrl ? resolveAndroidSafeAccessUrl(data.accessUrl) : null;
  const isImage = Boolean(doc?.mimeType.startsWith('image/'));
  const hasSignedExternalUrl = Boolean(data?.expiresInSeconds && resolvedUrl?.startsWith('http'));

  async function handleOpenOriginalFile() {
    setOpenError(null);
    if (!resolvedUrl) return;
    if (!hasSignedExternalUrl) {
      setOpenError(
        'Read the extracted pages below.'
      );
      return;
    }
    try {
      if (Platform.OS === 'web') {
        await Linking.openURL(resolvedUrl);
      } else {
        await WebBrowser.openBrowserAsync(resolvedUrl);
      }
    } catch (err) {
      setOpenError(err instanceof Error ? err.message : 'Unable to open document viewer.');
    }
  }

  return (
    <ShellScreen
      eyebrow={
        doc?.scope === 'student_supplementary'
          ? 'PERSONAL SUPPLEMENTARY MATERIAL'
          : 'INSTITUTIONAL ACADEMIC MATERIAL'
      }
      title={doc?.title ?? 'Material Viewer'}
      subtitle={
        doc
          ? `${doc.originalFilename} · ${formatBytes(doc.fileSizeBytes)}`
          : 'Authenticated academic document access.'
      }
      refreshing={accessQuery.isRefetching}
      onRefresh={() => void accessQuery.refetch()}
    >
      {accessQuery.isLoading ? <LoadingCard label="Verifying permissions and loading material..." /> : null}

      {accessQuery.isError ? (
        <StateNoticeCard
          title="Cannot Access Material"
          tone="error"
          message={(accessQuery.error as Error).message}
          actionLabel="Retry"
          onAction={() => void accessQuery.refetch()}
        />
      ) : null}

      {doc ? (
        <>
          <HairlineCard>
            <View style={styles.rowBetween}>
              <StatusPill
                label={
                  doc.scope === 'student_supplementary'
                    ? 'Private Personal Upload'
                    : 'Published Course Material'
                }
                tone={doc.scope === 'student_supplementary' ? 'neutral' : 'ok'}
              />
              <DocumentStatusPill status={doc.status} scope={doc.scope} />
            </View>
            <Text style={styles.meta}>
              {doc.mimeType.includes('pdf')
                ? 'PDF'
                : doc.mimeType.includes('wordprocessingml')
                ? 'Word Doc'
                : doc.mimeType.includes('presentationml')
                ? 'Slides'
                : doc.mimeType.startsWith('image/')
                ? 'Image'
                : 'Text Note'}
              {doc.pageCount ? ` · ${doc.pageCount} page${doc.pageCount === 1 ? '' : 's'}` : ''}
              {doc.ocrUsed ? ' · Scanned' : ''}
            </Text>

            {openError ? (
              <StateNoticeCard title="Notice" message={openError} tone="warn" />
            ) : null}

            <ActionButton
              label={
                hasSignedExternalUrl
                  ? 'Open Original File'
                  : 'Private File'
              }
              onPress={() => void handleOpenOriginalFile()}
            />
          </HairlineCard>

          {isImage && hasSignedExternalUrl && resolvedUrl ? (
            <HairlineCard>
              <Text style={styles.cardTitle}>Image Preview</Text>
              <Image
                source={{ uri: resolvedUrl }}
                style={styles.previewImage}
                resizeMode="contain"
              />
            </HairlineCard>
          ) : null}

          <HairlineCard>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Document Pages</Text>
              <StatusPill label={`${pages.length} page${pages.length === 1 ? '' : 's'}`} tone="neutral" />
            </View>

            {pages.length === 0 ? (
              <StateNoticeCard
                title={doc.status === 'failed' ? 'Extraction Failed' : 'No Extracted Pages Yet'}
                tone={doc.status === 'failed' ? 'error' : 'neutral'}
                message={
                  doc.errorMessage ??
                  'This material does not have extracted text pages yet. Check processing status or open the original file.'
                }
              />
            ) : (
              <>
                <View style={styles.pageTabs}>
                  {pages.map((p) => {
                    const active = activePage?.id === p.id;
                    return (
                      <Pressable
                        key={p.id}
                        onPress={() => setSelectedPageNumber(p.pageNumber)}
                        style={[styles.pageChip, active && styles.pageChipActive]}
                      >
                        <Text style={[styles.pageChipText, active && styles.pageChipTextActive]}>
                          {p.unitLabel} {p.pageNumber}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {activePage ? (
                  <View style={styles.readerBox}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.mono}>
                        {activePage.unitLabel} {activePage.pageNumber}
                        {activePage.heading ? ` · ${activePage.heading}` : ''}
                      </Text>
                      <StatusPill
                        label={activePage.extractionMethod === 'ocr' ? 'Scanned' : 'Text'}
                        tone={activePage.extractionMethod === 'ocr' ? 'warn' : 'ok'}
                      />
                    </View>
                    <Text selectable style={styles.readerText}>
                      {activePage.extractedText || 'No extracted text on this unit.'}
                    </Text>
                  </View>
                ) : null}
              </>
            )}
          </HairlineCard>
        </>
      ) : null}
    </ShellScreen>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: DESIGN_TOKENS.spacing.xs,
    flexWrap: 'wrap',
  },
  cardTitle: {
    fontSize: DESIGN_TOKENS.typography.headingMd.fontSize,
    fontWeight: DESIGN_TOKENS.typography.headingMd.fontWeight,
    letterSpacing: DESIGN_TOKENS.typography.headingMd.letterSpacing,
    color: colors.ink,
  },
  meta: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: colors.mute,
  },
  mono: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: colors.ink,
    flexShrink: 1,
  },
  previewImage: {
    width: '100%',
    height: 260,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
  },
  pageTabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: DESIGN_TOKENS.spacing.xs,
  },
  pageChip: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  pageChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  pageChipText: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: colors.ink,
  },
  pageChipTextActive: {
    color: colors.onPrimary,
  },
  readerBox: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    padding: DESIGN_TOKENS.spacing.md,
    gap: DESIGN_TOKENS.spacing.xs,
  },
  readerText: {
    fontSize: DESIGN_TOKENS.typography.bodyMd.fontSize,
    lineHeight: 22,
    color: colors.ink,
  },
});
