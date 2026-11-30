'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { UploadCloud } from 'lucide-react';
import {
  DOCUMENT_STATUS_DISPLAY,
  type DocumentStatus,
} from '@arete/shared';
import { StatusBadge } from '@/components/StatusBadge';
import { CourseAnalyticsPanel } from '@/components/CourseAnalyticsPanel';
import { CourseRosterCard } from '@/components/CourseRosterCard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  createChapter,
  createSubject,
  createTopic,
  fetchCourseCurriculum,
  retryDocumentIngestion,
  uploadDocumentWithProgress,
} from '@/lib/apiClient';

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.pptx', '.txt', '.md']);
const MAX_BYTES = 50 * 1024 * 1024;

interface UploadQueueItem {
  localId: string;
  file: File;
  progress: number;
  status: 'validating' | 'uploading' | 'queued' | 'duplicate' | 'cancelled' | 'error';
  message: string | null;
  documentId?: string;
  abort?: () => void;
}

function statusTone(status: DocumentStatus): 'neutral' | 'ok' | 'warn' | 'error' {
  if (status === 'published') return 'ok';
  if (status === 'ready_for_review') return 'ok';
  if (status === 'failed') return 'error';
  if (status === 'uploaded' || status === 'queued') return 'neutral';
  return 'warn';
}

export function CourseWorkspaceClient({ courseId }: { courseId: string }) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<'curriculum' | 'analytics'>('curriculum');

  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [dragOver, setDragOver] = useState(false);

  // Manual curriculum creation forms
  const [showAddSubject, setShowAddSubject] = useState(false);
  const [subjTitle, setSubjTitle] = useState('');
  const [subjDesc, setSubjDesc] = useState('');

  const [showAddChapter, setShowAddChapter] = useState(false);
  const [chapSubjId, setChapSubjId] = useState('');
  const [chapTitle, setChapTitle] = useState('');

  const [showAddTopic, setShowAddTopic] = useState(false);
  const [topicSubjId, setTopicSubjId] = useState('');
  const [topicChapId, setTopicChapId] = useState('');
  const [topicTitle, setTopicTitle] = useState('');
  const [topicSummary, setTopicSummary] = useState('');

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const curriculumQuery = useQuery({
    queryKey: ['course-curriculum', courseId],
    queryFn: () => fetchCourseCurriculum(courseId),
  });

  const snapshot = curriculumQuery.data;

  // Poll automatically while any document is in flight
  const hasActiveJobs = Boolean(
    snapshot?.documents.some((d) =>
      ['uploaded', 'queued', 'extracting', 'ocr_processing', 'structuring'].includes(d.status)
    )
  );

  useEffect(() => {
    if (!hasActiveJobs) return;
    const timer = setInterval(() => {
      void queryClient.invalidateQueries({ queryKey: ['course-curriculum', courseId] });
    }, 1500);
    return () => clearInterval(timer);
  }, [hasActiveJobs, courseId, queryClient]);

  function validateClientFile(file: File): string | null {
    const extIdx = file.name.lastIndexOf('.');
    const ext = extIdx >= 0 ? file.name.slice(extIdx).toLowerCase() : '';
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return `Unsupported file type '${ext || 'unknown'}'. Allowed: PDF, DOCX, PPTX, TXT, MD.`;
    }
    if (file.size <= 0) {
      return 'File is empty (0 bytes).';
    }
    if (file.size > MAX_BYTES) {
      return `File exceeds 50 MB limit (${Math.round(file.size / (1024 * 1024))} MB).`;
    }
    return null;
  }

  async function startSingleUpload(item: UploadQueueItem, batchId: string) {
    const validationError = validateClientFile(item.file);
    if (validationError) {
      setUploadQueue((prev) =>
        prev.map((q) =>
          q.localId === item.localId ? { ...q, status: 'error', message: validationError } : q
        )
      );
      return;
    }

    setUploadQueue((prev) =>
      prev.map((q) =>
        q.localId === item.localId ? { ...q, status: 'uploading', progress: 0, message: null } : q
      )
    );

    try {
      const result = await uploadDocumentWithProgress(
        { file: item.file, courseId, batchId },
        {
          onProgress: (pct) => {
            setUploadQueue((prev) =>
              prev.map((q) => (q.localId === item.localId ? { ...q, progress: pct } : q))
            );
          },
          onRegisterAbort: (abortFn) => {
            setUploadQueue((prev) =>
              prev.map((q) => (q.localId === item.localId ? { ...q, abort: abortFn } : q))
            );
          },
        }
      );

      if (result.duplicateOfDocumentId) {
        setUploadQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? {
                  ...q,
                  progress: 100,
                  status: 'duplicate',
                  documentId: result.duplicateOfDocumentId ?? undefined,
                  message: 'Duplicate file detected (identical SHA-256 already uploaded in course).',
                }
              : q
          )
        );
      } else {
        setUploadQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? {
                  ...q,
                  progress: 100,
                  status: 'queued',
                  documentId: result.document.id,
                  message: 'Uploaded & queued for background extraction.',
                }
              : q
          )
        );
      }
      await queryClient.invalidateQueries({ queryKey: ['course-curriculum', courseId] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      setUploadQueue((prev) =>
        prev.map((q) =>
          q.localId === item.localId
            ? {
                ...q,
                status: msg.includes('cancelled') ? 'cancelled' : 'error',
                message: msg,
              }
            : q
        )
      );
    }
  }

  function enqueueFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (!list.length) return;
    const batchId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
          });
    const newItems: UploadQueueItem[] = list.map((file, idx) => ({
      localId: `${Date.now()}-${idx}-${file.name}`,
      file,
      progress: 0,
      status: 'validating',
      message: null,
    }));

    setUploadQueue((prev) => [...newItems, ...prev]);
    for (const item of newItems) {
      void startSingleUpload(item, batchId);
    }
  }

  async function handleRetryProcessing(documentId: string) {
    setActionError(null);
    setActionSuccess(null);
    try {
      await retryDocumentIngestion(documentId);
      setActionSuccess('Re-queued document for background extraction.');
      await queryClient.invalidateQueries({ queryKey: ['course-curriculum', courseId] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to retry ingestion.');
    }
  }

  async function handleAddSubject(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    if (!subjTitle.trim()) {
      setActionError('Subject title is required.');
      return;
    }
    try {
      await createSubject({
        courseId,
        title: subjTitle.trim(),
        description: subjDesc.trim() || null,
        sortOrder: snapshot?.subjects.length ?? 0,
      });
      setSubjTitle('');
      setSubjDesc('');
      setShowAddSubject(false);
      await queryClient.invalidateQueries({ queryKey: ['course-curriculum', courseId] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create subject.');
    }
  }

  async function handleAddChapter(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    const targetSubj = chapSubjId || snapshot?.subjects[0]?.id;
    if (!targetSubj || !chapTitle.trim()) {
      setActionError('Select a subject and enter a chapter title.');
      return;
    }
    try {
      await createChapter({
        courseId,
        subjectId: targetSubj,
        title: chapTitle.trim(),
        sortOrder: snapshot?.chapters.length ?? 0,
      });
      setChapTitle('');
      setShowAddChapter(false);
      await queryClient.invalidateQueries({ queryKey: ['course-curriculum', courseId] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create chapter.');
    }
  }

  async function handleAddTopic(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    const targetSubj = topicSubjId || snapshot?.subjects[0]?.id;
    if (!targetSubj || !topicTitle.trim()) {
      setActionError('Select a subject and enter a topic title.');
      return;
    }
    try {
      await createTopic({
        courseId,
        subjectId: targetSubj,
        chapterId: topicChapId || undefined,
        title: topicTitle.trim(),
        summary: topicSummary.trim() || undefined,
      });
      setTopicTitle('');
      setTopicSummary('');
      setShowAddTopic(false);
      await queryClient.invalidateQueries({ queryKey: ['course-curriculum', courseId] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create topic.');
    }
  }

  if (curriculumQuery.isLoading) {
    return (
      <Card className="p-6">
        <p className="text-sm text-[var(--color-body)]">Loading course workspace...</p>
      </Card>
    );
  }

  if (curriculumQuery.isError || !snapshot) {
    return (
      <Card className="p-6">
        <p className="text-sm text-[var(--color-error-deep)]">
          {(curriculumQuery.error as Error)?.message ?? 'Course could not be loaded.'}
        </p>
        <Link
          href="/dashboard"
          className="mt-4 inline-flex h-8 items-center rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3 text-xs font-medium text-[var(--color-ink)]"
        >
          Back to Dashboard
        </Link>
      </Card>
    );
  }

  const { course, subjects, chapters, topics, learningObjectives, documents, drafts } = snapshot;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/dashboard" className="font-mono text-xs text-[var(--color-link)] hover:underline">
            ← Back to Institutions &amp; Courses
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-[28px] font-semibold leading-9 tracking-[-0.8px] text-[var(--color-ink)]">
              {course.code} — {course.title}
            </h1>
            <StatusBadge
              label={course.status}
              tone={course.status === 'published' ? 'ok' : 'neutral'}
            />
          </div>
          {course.description ? (
            <p className="mt-1 text-sm text-[var(--color-body)]">{course.description}</p>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setWorkspaceTab('curriculum')}
            className={`h-8 rounded-[6px] px-3 text-xs font-medium transition-colors ${
              workspaceTab === 'curriculum'
                ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                : 'border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] text-[var(--color-body)] hover:text-[var(--color-ink)]'
            }`}
          >
            Curriculum &amp; Documents
          </button>
          <button
            type="button"
            onClick={() => setWorkspaceTab('analytics')}
            className={`h-8 rounded-[6px] px-3 text-xs font-medium transition-colors ${
              workspaceTab === 'analytics'
                ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                : 'border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] text-[var(--color-body)] hover:text-[var(--color-ink)]'
            }`}
          >
            Cohort Analytics
          </button>
        </div>
      </div>

      {workspaceTab === 'analytics' ? (
        <CourseAnalyticsPanel courseId={courseId} />
      ) : (
        <>

      {actionError ? (
        <div
          role="alert"
          className="rounded-[6px] border border-[var(--color-error)]/30 bg-[var(--color-error-soft)] px-4 py-3 text-sm text-[var(--color-error-deep)]"
        >
          {actionError}
        </div>
      ) : null}

      {actionSuccess ? (
        <div className="rounded-[6px] border border-[var(--color-link)]/30 bg-[var(--color-link-soft)] px-4 py-3 text-sm text-[var(--color-link-deep)]">
          {actionSuccess}
        </div>
      ) : null}

      {/* 1. Bulk Academic Document Upload */}
      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-xs font-medium uppercase leading-4 text-[var(--color-mute)]">
              COURSE FILES
            </p>
            <h2 className="mt-1 text-[20px] font-semibold leading-7 tracking-[-0.4px] text-[var(--color-ink)]">
              Add Course Files
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[var(--color-mute)]">
              <span className="rounded border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-1.5 py-0.5">PDF</span>
              <span className="rounded border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-1.5 py-0.5">DOCX</span>
              <span className="rounded border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-1.5 py-0.5">PPTX</span>
              <span className="rounded border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-1.5 py-0.5">TXT / MD</span>
              <span>· Max 50 MB</span>
            </div>
          </div>
          <div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.pptx,.txt,.md"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) {
                  enqueueFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <Button type="button" size="sm" onClick={() => fileInputRef.current?.click()}>
              <UploadCloud className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Choose Files
            </Button>
          </div>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files) {
              enqueueFiles(e.dataTransfer.files);
            }
          }}
          className={`mt-4 flex flex-col items-center rounded-[12px] border border-dashed p-6 text-center transition-colors ${
            dragOver
              ? 'border-[var(--color-link)] bg-[var(--color-link-soft)]/70'
              : 'border-[var(--color-hairline)] bg-[var(--color-canvas)]'
          }`}
        >
          <UploadCloud className="h-7 w-7 text-[var(--color-mute)]" aria-hidden="true" />
          <p className="mt-2 text-sm font-medium text-[var(--color-ink)]">
            Drop course files here
          </p>
          <p className="mt-0.5 text-xs text-[var(--color-mute)]">
            Duplicate files are skipped automatically.
          </p>
        </div>

        {uploadQueue.length > 0 ? (
          <div className="mt-4 space-y-2">
            {uploadQueue.map((item) => (
              <div
                key={item.localId}
                className="rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-sm font-medium text-[var(--color-ink)]">{item.file.name}</span>
                    <span className="ml-2 font-mono text-xs text-[var(--color-mute)]">
                      {Math.max(1, Math.round(item.file.size / 1024))} KB
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge
                      label={item.status}
                      tone={
                        item.status === 'error' || item.status === 'cancelled'
                          ? 'error'
                          : item.status === 'duplicate'
                          ? 'warn'
                          : item.status === 'queued'
                          ? 'ok'
                          : 'neutral'
                      }
                    />
                    {item.status === 'uploading' && item.abort ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => item.abort?.()}
                      >
                        Cancel
                      </Button>
                    ) : null}
                    {(item.status === 'error' || item.status === 'cancelled') && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void startSingleUpload(item, `retry-${Date.now()}`)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                </div>
                {item.status === 'uploading' ? (
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-hairline-soft)]">
                    <div
                      className="h-full bg-[var(--color-primary)] transition-all"
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                ) : null}
                {item.message ? (
                  <p className="mt-1.5 text-xs text-[var(--color-body)]">{item.message}</p>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </Card>

      {/* 2. Academic Document Library */}
      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-xs font-medium uppercase leading-4 text-[var(--color-mute)]">
              COURSE LIBRARY
            </p>
            <h2 className="mt-1 text-[20px] font-semibold leading-7 tracking-[-0.4px] text-[var(--color-ink)]">
              Uploaded Documents ({documents.length})
            </h2>
          </div>
          {hasActiveJobs ? <StatusBadge label="Background Processing Active" tone="warn" /> : null}
        </div>

        {documents.length === 0 ? (
          <div className="mt-4 rounded-[12px] border border-dashed border-[var(--color-hairline)] bg-[var(--color-canvas)] p-6 text-center">
            <p className="text-sm font-medium text-[var(--color-ink)]">No documents uploaded yet</p>
            <p className="mt-1 text-xs text-[var(--color-body)]">
              Upload a PDF, DOCX, or PPTX above to extract source pages and generate a curriculum
              draft.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {documents.map((doc) => {
              const displayLabel = DOCUMENT_STATUS_DISPLAY[doc.status] ?? doc.status;
              const matchingDraft = drafts.find((d) => d.documentId === doc.id);
              return (
                <div
                  key={doc.id}
                  className="rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-[var(--color-ink)]">{doc.title}</h3>
                        <StatusBadge label={displayLabel} tone={statusTone(doc.status)} />
                        {doc.ocrUsed ? <StatusBadge label="OCR Used" tone="warn" /> : null}
                        {matchingDraft?.isFallback ? (
                          <StatusBadge label="Dev Structurer" tone="neutral" />
                        ) : null}
                      </div>
                      <p className="mt-1 font-mono text-xs text-[var(--color-mute)]">
                        {doc.originalFilename} · {Math.max(1, Math.round(doc.fileSizeBytes / 1024))} KB
                        {doc.pageCount ? ` · ${doc.pageCount} unit(s)` : ''}
                        {['extracting', 'ocr_processing', 'structuring'].includes(doc.status)
                          ? ` · stage: ${doc.status}`
                          : ''}
                      </p>
                      {doc.errorMessage ? (
                        <p className="mt-2 rounded-[6px] border border-[var(--color-error)]/30 bg-[var(--color-error-soft)] px-3 py-2 text-xs text-[var(--color-error-deep)]">
                          {doc.errorMessage}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`/api/proxy/documents/${doc.id}/file`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-8 items-center justify-center rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-2.5 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-hairline-soft)]"
                      >
                        Download Source
                      </a>
                      {doc.status === 'failed' ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleRetryProcessing(doc.id)}
                        >
                          Retry Processing
                        </Button>
                      ) : null}
                      <Link
                        href={`/dashboard/courses/${courseId}/documents/${doc.id}`}
                        className="inline-flex h-8 items-center justify-center rounded-[6px] bg-[var(--color-primary)] px-3 text-xs font-medium text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)]"
                      >
                        {matchingDraft ? 'Review & Publish Draft' : 'Inspect Document'}
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* 3. Course Curriculum Hierarchy */}
      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-xs font-medium uppercase leading-4 text-[var(--color-mute)]">
              CURRICULUM STRUCTURE
            </p>
            <h2 className="mt-1 text-[20px] font-semibold leading-7 tracking-[-0.4px] text-[var(--color-ink)]">
              Subjects, Chapters, Topics &amp; Objectives
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowAddSubject((v) => !v)}
            >
              Add Subject
            </Button>
            {subjects.length > 0 ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowAddChapter((v) => !v)}
                >
                  Add Chapter
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowAddTopic((v) => !v)}
                >
                  Add Topic
                </Button>
              </>
            ) : null}
          </div>
        </div>

        {showAddSubject ? (
          <form
            onSubmit={handleAddSubject}
            className="mt-4 grid gap-3 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4 sm:grid-cols-2"
          >
            <div>
              <Label htmlFor="subj-title">Subject Title</Label>
              <Input
                id="subj-title"
                value={subjTitle}
                onChange={(e) => setSubjTitle(e.target.value)}
                placeholder="Graph Algorithms"
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="subj-desc">Description (Optional)</Label>
              <Input
                id="subj-desc"
                value={subjDesc}
                onChange={(e) => setSubjDesc(e.target.value)}
                placeholder="Core traversal and shortest-path structures"
                className="mt-1"
              />
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <Button type="submit" size="sm">
                Save Subject
              </Button>
            </div>
          </form>
        ) : null}

        {showAddChapter ? (
          <form
            onSubmit={handleAddChapter}
            className="mt-4 grid gap-3 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4 sm:grid-cols-2"
          >
            <div>
              <Label htmlFor="chap-subj">Subject</Label>
              <select
                id="chap-subj"
                value={chapSubjId || subjects[0]?.id || ''}
                onChange={(e) => setChapSubjId(e.target.value)}
                className="mt-1 h-9 w-full rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3 text-sm"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="chap-title">Chapter Title</Label>
              <Input
                id="chap-title"
                value={chapTitle}
                onChange={(e) => setChapTitle(e.target.value)}
                placeholder="Chapter 1: Representations & Search"
                className="mt-1"
              />
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <Button type="submit" size="sm">
                Save Chapter
              </Button>
            </div>
          </form>
        ) : null}

        {showAddTopic ? (
          <form
            onSubmit={handleAddTopic}
            className="mt-4 grid gap-3 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4 sm:grid-cols-3"
          >
            <div>
              <Label htmlFor="topic-subj">Subject</Label>
              <select
                id="topic-subj"
                value={topicSubjId || subjects[0]?.id || ''}
                onChange={(e) => setTopicSubjId(e.target.value)}
                className="mt-1 h-9 w-full rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3 text-sm"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="topic-chap">Chapter (Optional)</Label>
              <select
                id="topic-chap"
                value={topicChapId}
                onChange={(e) => setTopicChapId(e.target.value)}
                className="mt-1 h-9 w-full rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3 text-sm"
              >
                <option value="">No Chapter</option>
                {chapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="topic-title">Topic Title</Label>
              <Input
                id="topic-title"
                value={topicTitle}
                onChange={(e) => setTopicTitle(e.target.value)}
                placeholder="Breadth-First Search"
                className="mt-1"
              />
            </div>
            <div className="sm:col-span-3">
              <Label htmlFor="topic-summary">Summary</Label>
              <Input
                id="topic-summary"
                value={topicSummary}
                onChange={(e) => setTopicSummary(e.target.value)}
                placeholder="Level-order graph traversal using a FIFO queue."
                className="mt-1"
              />
            </div>
            <div className="sm:col-span-3 flex justify-end">
              <Button type="submit" size="sm">
                Save Topic
              </Button>
            </div>
          </form>
        ) : null}

        {subjects.length === 0 ? (
          <div className="mt-4 rounded-[12px] border border-dashed border-[var(--color-hairline)] bg-[var(--color-canvas)] p-6 text-center">
            <p className="text-sm font-medium text-[var(--color-ink)]">No published or draft subjects yet</p>
            <p className="mt-1 text-xs text-[var(--color-body)]">
              Add a subject manually or upload a document and publish its reviewed curriculum draft.
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {subjects.map((subj) => {
              const subjChapters = chapters.filter((c) => c.subjectId === subj.id);
              const subjTopics = topics.filter((t) => t.subjectId === subj.id);
              return (
                <div
                  key={subj.id}
                  className="rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-[var(--color-ink)]">{subj.title}</h3>
                    <StatusBadge
                      label={subj.reviewStatus}
                      tone={subj.reviewStatus === 'published' ? 'ok' : 'neutral'}
                    />
                  </div>
                  {subj.description ? (
                    <p className="mt-1 text-xs text-[var(--color-body)]">{subj.description}</p>
                  ) : null}

                  <div className="mt-3 space-y-3">
                    {subjChapters.map((chap) => {
                      const chapTopics = subjTopics.filter((t) => t.chapterId === chap.id);
                      return (
                        <div
                          key={chap.id}
                          className="rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-[var(--color-ink)]">{chap.title}</span>
                            <StatusBadge
                              label={chap.reviewStatus}
                              tone={chap.reviewStatus === 'published' ? 'ok' : 'neutral'}
                            />
                          </div>
                          <div className="mt-2 space-y-2">
                            {chapTopics.map((t) => {
                              const tObjs = learningObjectives.filter((o) => o.topicId === t.id);
                              return (
                                <div
                                  key={t.id}
                                  className="rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-2.5"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-sm font-medium text-[var(--color-ink)]">
                                      {t.title}
                                    </span>
                                    <span className="font-mono text-xs text-[var(--color-mute)]">
                                      {t.sourcePages?.length
                                        ? `Pages: ${t.sourcePages.join(', ')}`
                                        : t.reviewStatus}
                                    </span>
                                  </div>
                                  {t.summary ? (
                                    <p className="mt-1 text-xs text-[var(--color-body)]">{t.summary}</p>
                                  ) : null}
                                  {tObjs.length > 0 ? (
                                    <ul className="mt-2 space-y-1">
                                      {tObjs.map((o) => (
                                        <li key={o.id} className="text-xs text-[var(--color-body)]">
                                          • <span className="font-mono">{o.code ?? 'LO'}</span>:{' '}
                                          {o.statement}
                                        </li>
                                      ))}
                                    </ul>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}

                    {/* Topics without chapter */}
                    {subjTopics
                      .filter((t) => !t.chapterId)
                      .map((t) => (
                        <div
                          key={t.id}
                          className="rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-2.5"
                        >
                          <span className="text-sm font-medium text-[var(--color-ink)]">{t.title}</span>
                        </div>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <CourseRosterCard courseId={courseId} courseStatus={course.status} />
        </>
      )}
    </div>
  );
}
