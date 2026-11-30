import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { DESIGN_TOKENS, type DocumentRecord, type ThemeColors } from '@arete/shared';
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
  deleteSupplementaryDocument,
  fetchStudentSupplementaryDocuments,
  retryDocumentIngestion,
  uploadSupplementaryDocumentWithProgress,
} from '@/src/lib/api';
import {
  type LocalUploadFailure,
  useStudyPrefsStore,
} from '@/src/lib/stores/studyPrefsStore';

interface SelectedLocalFile {
  name: string;
  uri: string;
  mimeType: string;
  sizeBytes?: number;
  webFile?: File;
}

export default function CourseSupplementaryScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { courseId, topicId } = useLocalSearchParams<{ courseId: string; topicId?: string }>();
  const queryClient = useQueryClient();
  const { failedUploads, addFailedUpload, removeFailedUpload } = useStudyPrefsStore();

  const [selected, setSelected] = useState<SelectedLocalFile | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const docsQuery = useQuery({
    queryKey: ['student-supplementary', courseId],
    queryFn: () => fetchStudentSupplementaryDocuments(String(courseId)),
    enabled: Boolean(courseId),
  });

  const docs = docsQuery.data ?? [];
  const hasActiveJobs = docs.some((d) =>
    ['uploaded', 'queued', 'extracting', 'ocr_processing', 'structuring'].includes(d.status)
  );

  useEffect(() => {
    if (!hasActiveJobs) return;
    const timer = setInterval(() => {
      void queryClient.invalidateQueries({ queryKey: ['student-supplementary', courseId] });
    }, 1800);
    return () => clearInterval(timer);
  }, [hasActiveJobs, courseId, queryClient]);

  async function handlePickDocument() {
    setFeedback(null);
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'text/plain', 'text/markdown', 'image/png', 'image/jpeg'],
      copyToCacheDirectory: true,
    });
    if (!result.canceled && result.assets[0]) {
      const a = result.assets[0];
      setSelected({
        name: a.name,
        uri: a.uri,
        mimeType: a.mimeType ?? 'application/octet-stream',
        sizeBytes: a.size,
        webFile: (a as unknown as { file?: File }).file,
      });
    }
  }

  async function handlePickImage() {
    setFeedback(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setFeedback({
        tone: 'error',
        text: 'Media library permission is required to select note images.',
      });
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.9,
    });
    if (!result.canceled && result.assets[0]) {
      const a = result.assets[0];
      const name = a.fileName || `note-${Date.now()}.jpg`;
      setSelected({
        name,
        uri: a.uri,
        mimeType: a.mimeType ?? 'image/jpeg',
        sizeBytes: a.fileSize,
        webFile: (a as unknown as { file?: File }).file,
      });
    }
  }

  async function runUpload(file: SelectedLocalFile, existingFailureId?: string) {
    if (!courseId) return;
    setFeedback(null);
    setUploading(true);
    setUploadProgress(0);

    try {
      const res = await uploadSupplementaryDocumentWithProgress(
        {
          courseId: String(courseId),
          topicId: topicId ? String(topicId) : null,
          uri: file.uri,
          name: file.name,
          mimeType: file.mimeType,
          webFile: file.webFile,
        },
        (pct) => setUploadProgress(pct)
      );
      if (existingFailureId) {
        removeFailedUpload(existingFailureId);
      }
      setSelected(null);
      setFeedback({
        tone: 'ok',
        text: res.duplicateOfDocumentId
          ? `Already uploaded in your personal library (${res.document.originalFilename}).`
          : `Uploaded ${res.document.originalFilename} to private student storage.`,
      });
      await queryClient.invalidateQueries({ queryKey: ['student-supplementary', courseId] });
      await queryClient.invalidateQueries({ queryKey: ['student-dashboard'] });
      await queryClient.invalidateQueries({ queryKey: ['student-course', courseId] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      setFeedback({ tone: 'error', text: msg });
      addFailedUpload({
        localId: existingFailureId ?? `${Date.now()}-${file.name}`,
        courseId: String(courseId),
        topicId: topicId ? String(topicId) : null,
        filename: file.name,
        uri: file.uri,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        webFile: file.webFile,
        errorMessage: msg,
      });
    } finally {
      setUploading(false);
    }
  }

  async function handleRetryFailedUpload(item: LocalUploadFailure) {
    await runUpload(
      {
        name: item.filename,
        uri: item.uri,
        mimeType: item.mimeType,
        sizeBytes: item.sizeBytes,
        webFile: item.webFile,
      },
      item.localId
    );
  }

  async function handleRetryProcessing(doc: DocumentRecord) {
    setFeedback(null);
    try {
      await retryDocumentIngestion(doc.id);
      setFeedback({ tone: 'ok', text: `Re-queued ${doc.originalFilename} for extraction.` });
      await queryClient.invalidateQueries({ queryKey: ['student-supplementary', courseId] });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to retry processing.',
      });
    }
  }

  async function handleDelete(doc: DocumentRecord) {
    setFeedback(null);
    setDeletingId(doc.id);
    try {
      await deleteSupplementaryDocument(doc.id);
      setFeedback({ tone: 'ok', text: `Removed ${doc.originalFilename}.` });
      await queryClient.invalidateQueries({ queryKey: ['student-supplementary', courseId] });
      await queryClient.invalidateQueries({ queryKey: ['student-dashboard'] });
      await queryClient.invalidateQueries({ queryKey: ['student-course', courseId] });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to remove upload.',
      });
    } finally {
      setDeletingId(null);
    }
  }

  const courseFailures = failedUploads.filter((f) => f.courseId === String(courseId));

  return (
    <ShellScreen
      eyebrow="PRIVATE NOTES"
      title="My Study Notes"
      subtitle="Private files stay in your account only."
      refreshing={docsQuery.isRefetching}
      onRefresh={() => void docsQuery.refetch()}
    >
      {feedback ? (
        <StateNoticeCard
          title={feedback.tone === 'ok' ? 'Saved' : 'Upload Notice'}
          message={feedback.text}
          tone={feedback.tone === 'error' ? 'error' : 'neutral'}
        />
      ) : null}

      <HairlineCard>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Add File or Photo</Text>
          <StatusPill label="Max 25 MB" icon="lock-closed-outline" tone="neutral" />
        </View>
        <Text style={styles.bodyText}>
          PDF, TXT, MD, PNG, or JPEG. Photos scan into text automatically.
        </Text>

        <View style={styles.pickerRow}>
          <View style={styles.flex1}>
            <ActionButton
              label="File / PDF"
              icon="document-text-outline"
              variant="secondary"
              onPress={() => void handlePickDocument()}
              disabled={uploading}
            />
          </View>
          <View style={styles.flex1}>
            <ActionButton
              label="Photo Note"
              icon="camera-outline"
              variant="secondary"
              onPress={() => void handlePickImage()}
              disabled={uploading}
            />
          </View>
        </View>

        {selected ? (
          <View style={styles.selectedBox}>
            <Text style={styles.docTitle}>{selected.name}</Text>
            <Text style={styles.meta}>
              {selected.mimeType}
              {selected.sizeBytes ? ` · ${formatBytes(selected.sizeBytes)}` : ''}
            </Text>
            {uploading ? (
              <View style={styles.progressWrap}>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${uploadProgress}%` }]} />
                </View>
                <Text style={styles.meta}>Uploading {uploadProgress}%</Text>
              </View>
            ) : null}
            <ActionButton
              label="Upload to Private Library"
              onPress={() => void runUpload(selected)}
              loading={uploading}
            />
          </View>
        ) : null}
      </HairlineCard>

      {courseFailures.length > 0 ? (
        <HairlineCard>
          <Text style={styles.cardTitle}>Failed Uploads ({courseFailures.length})</Text>
          {courseFailures.map((fail) => (
            <View key={fail.localId} style={styles.failBox}>
              <Text style={styles.docTitle}>{fail.filename}</Text>
              <Text style={styles.errorText}>{fail.errorMessage}</Text>
              <ActionButton
                label="Retry Upload"
                variant="secondary"
                onPress={() => void handleRetryFailedUpload(fail)}
              />
            </View>
          ))}
        </HairlineCard>
      ) : null}

      <HairlineCard>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Personal Document Library ({docs.length})</Text>
          <StatusPill label="Private" tone="neutral" />
        </View>

        {docsQuery.isLoading ? <LoadingCard label="Loading your supplementary uploads..." /> : null}
        {docsQuery.isError ? (
          <StateNoticeCard
            title="Unable to Load Library"
            tone="error"
            message={(docsQuery.error as Error).message}
            actionLabel="Retry"
            onAction={() => void docsQuery.refetch()}
          />
        ) : null}

        {!docsQuery.isLoading && docs.length === 0 ? (
          <Text style={styles.bodyText}>
            No supplementary notes uploaded for this course yet.
          </Text>
        ) : (
          docs.map((doc) => (
            <View key={doc.id} style={styles.docCard}>
              <View style={styles.rowBetween}>
                <Text style={styles.docTitle}>{doc.title}</Text>
                <DocumentStatusPill status={doc.status} scope={doc.scope} />
              </View>
              <Text style={styles.meta}>
                {doc.originalFilename} · {formatBytes(doc.fileSizeBytes)}
                {doc.ocrUsed ? ' · OCR' : ''}
              </Text>
              {doc.errorMessage ? (
                <Text style={styles.errorText}>{doc.errorMessage}</Text>
              ) : null}
              <View style={styles.actionsRow}>
                <Pressable
                  onPress={() => router.push(`/materials/${doc.id}`)}
                  style={styles.smallBtn}
                >
                  <Text style={styles.smallBtnText}>Open Viewer</Text>
                </Pressable>
                {doc.status === 'failed' ? (
                  <Pressable
                    onPress={() => void handleRetryProcessing(doc)}
                    style={styles.smallBtn}
                  >
                    <Text style={styles.smallBtnText}>Retry Extraction</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  disabled={deletingId === doc.id}
                  onPress={() => void handleDelete(doc)}
                  style={styles.smallDangerBtn}
                >
                  <Text style={styles.smallDangerText}>
                    {deletingId === doc.id ? 'Removing...' : 'Remove'}
                  </Text>
                </Pressable>
              </View>
            </View>
          ))
        )}
      </HairlineCard>
    </ShellScreen>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  flex1: {
    flex: 1,
  },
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
  bodyText: {
    fontSize: DESIGN_TOKENS.typography.bodyMd.fontSize,
    color: colors.body,
    lineHeight: DESIGN_TOKENS.typography.bodyMd.lineHeight,
  },
  meta: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: colors.mute,
  },
  pickerRow: {
    flexDirection: 'row',
    gap: DESIGN_TOKENS.spacing.xs,
  },
  selectedBox: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    padding: DESIGN_TOKENS.spacing.sm,
    gap: DESIGN_TOKENS.spacing.xs,
  },
  progressWrap: {
    gap: 4,
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: colors.hairline,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.link,
  },
  failBox: {
    borderWidth: 1,
    borderColor: colors.error,
    backgroundColor: colors.errorSoft,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    padding: DESIGN_TOKENS.spacing.sm,
    gap: 6,
  },
  docCard: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    backgroundColor: colors.canvas,
    padding: DESIGN_TOKENS.spacing.sm,
    gap: 5,
  },
  docTitle: {
    fontSize: DESIGN_TOKENS.typography.labelSm.fontSize,
    fontWeight: '600',
    color: colors.ink,
    flexShrink: 1,
  },
  errorText: {
    fontSize: 12,
    color: colors.errorDeep,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: DESIGN_TOKENS.spacing.xs,
    marginTop: 4,
  },
  smallBtn: {
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.canvasElevated,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  smallBtnText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.ink,
  },
  smallDangerBtn: {
    borderWidth: 1,
    borderColor: colors.error,
    backgroundColor: colors.errorSoft,
    borderRadius: DESIGN_TOKENS.rounded.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  smallDangerText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.errorDeep,
  },
});
