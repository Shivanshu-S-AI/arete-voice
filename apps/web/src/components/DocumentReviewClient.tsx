'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DOCUMENT_STATUS_DISPLAY,
  type CurriculumDraftPayload,
  type DraftTopic,
} from '@arete/shared';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  approveCurriculumDraft,
  fetchDocumentDetail,
  publishCurriculumDraft,
  rejectCurriculumDraft,
  retryDocumentIngestion,
  updateCurriculumDraft,
} from '@/lib/apiClient';

function clonePayload(p: CurriculumDraftPayload): CurriculumDraftPayload {
  return JSON.parse(JSON.stringify(p)) as CurriculumDraftPayload;
}

export function DocumentReviewClient({
  courseId,
  documentId,
}: {
  courseId: string;
  documentId: string;
}) {
  const queryClient = useQueryClient();
  const detailQuery = useQuery({
    queryKey: ['document-detail', documentId],
    queryFn: () => fetchDocumentDetail(documentId),
  });

  const detail = detailQuery.data;
  const draft = detail?.draft ?? null;

  const [draftOverride, setDraftOverride] = useState<CurriculumDraftPayload | null>(null);
  const [notesOverride, setNotesOverride] = useState<string | null>(null);
  const [highlightedPage, setHighlightedPage] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const editable = draftOverride ?? (draft ? clonePayload(draft.editedPayload ?? draft.structuredPayload) : null);
  const reviewNotes = notesOverride ?? draft?.reviewNotes ?? '';

  function jumpToSourcePage(pageNum: number) {
    setHighlightedPage(pageNum);
    const el = document.getElementById(`source-page-${pageNum}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function updateTopic(
    sIdx: number,
    cIdx: number,
    tIdx: number,
    updater: (topic: DraftTopic) => DraftTopic
  ) {
    const base = editable;
    if (!base) return;
    const next = clonePayload(base);
    const chap = next.subjects[sIdx]?.chapters[cIdx];
    if (!chap || !chap.topics[tIdx]) return;
    chap.topics[tIdx] = updater(chap.topics[tIdx]);
    setDraftOverride(next);
  }

  function addTopic(sIdx: number, cIdx: number) {
    if (!editable) return;
    const next = clonePayload(editable);
    const chap = next.subjects[sIdx]?.chapters[cIdx];
    if (!chap) return;
    chap.topics.push({
      tempId: `topic-${Date.now()}`,
      title: 'New Custom Topic',
      summary: 'Faculty-added topic summary.',
      estimatedMinutes: 15,
      sourcePages: chap.sourcePages.slice(0, 1),
      learningObjectives: [
        {
          tempId: `lo-${Date.now()}`,
          code: `LO-${chap.topics.length + 1}`,
          statement: 'Demonstrate conceptual understanding of this topic.',
          bloomLevel: 'Understand',
          keyConcepts: [],
          commonMisconceptions: [],
          sourcePages: chap.sourcePages.slice(0, 1),
        },
      ],
    });
    setDraftOverride(next);
  }

  function removeTopic(sIdx: number, cIdx: number, tIdx: number) {
    if (!editable) return;
    const next = clonePayload(editable);
    const chap = next.subjects[sIdx]?.chapters[cIdx];
    if (!chap) return;
    chap.topics.splice(tIdx, 1);
    setDraftOverride(next);
  }

  function moveTopic(sIdx: number, cIdx: number, tIdx: number, delta: -1 | 1) {
    if (!editable) return;
    const next = clonePayload(editable);
    const chap = next.subjects[sIdx]?.chapters[cIdx];
    if (!chap) return;
    const target = tIdx + delta;
    if (target < 0 || target >= chap.topics.length) return;
    const [item] = chap.topics.splice(tIdx, 1);
    if (item) chap.topics.splice(target, 0, item);
    setDraftOverride(next);
  }

  async function handleSaveEdits() {
    if (!draft || !editable) return;
    setSaving(true);
    setActionErr(null);
    setActionMsg(null);
    try {
      await updateCurriculumDraft(draft.id, {
        editedPayload: editable,
        reviewNotes: reviewNotes.trim() || null,
      });
      setActionMsg('Draft edits saved.');
      await queryClient.invalidateQueries({ queryKey: ['document-detail', documentId] });
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to save draft edits.');
    } finally {
      setSaving(false);
    }
  }

  async function handleApprove() {
    if (!draft || !editable) return;
    setSaving(true);
    setActionErr(null);
    setActionMsg(null);
    try {
      await updateCurriculumDraft(draft.id, {
        editedPayload: editable,
        reviewNotes: reviewNotes.trim() || null,
      });
      await approveCurriculumDraft(draft.id, reviewNotes.trim() || undefined);
      setActionMsg('Draft approved and ready for publishing.');
      await queryClient.invalidateQueries({ queryKey: ['document-detail', documentId] });
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to approve draft.');
    } finally {
      setSaving(false);
    }
  }

  async function handleReject() {
    if (!draft) return;
    setSaving(true);
    setActionErr(null);
    setActionMsg(null);
    try {
      await rejectCurriculumDraft(draft.id, reviewNotes.trim() || 'Returned for rework.');
      setActionMsg('Draft marked as rejected / needs rework.');
      await queryClient.invalidateQueries({ queryKey: ['document-detail', documentId] });
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to reject draft.');
    } finally {
      setSaving(false);
    }
  }

  async function handlePublish() {
    if (!draft || !editable) return;
    setSaving(true);
    setActionErr(null);
    setActionMsg(null);
    try {
      await updateCurriculumDraft(draft.id, {
        editedPayload: editable,
        reviewNotes: reviewNotes.trim() || null,
      });
      await publishCurriculumDraft(draft.id, reviewNotes.trim() || 'Published to students.');
      setActionMsg('Curriculum published! Course and approved topics are now live.');
      await queryClient.invalidateQueries({ queryKey: ['document-detail', documentId] });
      await queryClient.invalidateQueries({ queryKey: ['course-curriculum', courseId] });
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to publish curriculum.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRetry() {
    setSaving(true);
    setActionErr(null);
    try {
      await retryDocumentIngestion(documentId);
      setActionMsg('Document re-queued for extraction.');
      await queryClient.invalidateQueries({ queryKey: ['document-detail', documentId] });
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Retry failed.');
    } finally {
      setSaving(false);
    }
  }

  if (detailQuery.isLoading) {
    return (
      <Card className="p-6">
        <p className="text-sm text-[var(--color-body)]">Loading document extraction &amp; review draft...</p>
      </Card>
    );
  }

  if (detailQuery.isError || !detail) {
    return (
      <Card className="p-6">
        <p className="text-sm text-[var(--color-error-deep)]">
          {(detailQuery.error as Error)?.message ?? 'Unable to load document details.'}
        </p>
      </Card>
    );
  }

  const { document: doc, pages, reviewEvents } = detail;
  const displayStatus = DOCUMENT_STATUS_DISPLAY[doc.status] ?? doc.status;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href={`/dashboard/courses/${courseId}`}
          className="font-mono text-xs text-[var(--color-link)] hover:underline"
        >
          ← Back to Course Library
        </Link>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[24px] font-semibold leading-8 tracking-[-0.6px] text-[var(--color-ink)]">
                {doc.title}
              </h1>
              <StatusBadge
                label={displayStatus}
                tone={
                  doc.status === 'published' || doc.status === 'ready_for_review'
                    ? 'ok'
                    : doc.status === 'failed'
                    ? 'error'
                    : 'warn'
                }
              />
              {doc.ocrUsed ? <StatusBadge label="OCR Applied" tone="warn" /> : null}
            </div>
            <p className="mt-1 font-mono text-xs text-[var(--color-mute)]">
              {doc.originalFilename} · {pages.length} extracted unit(s)
              {draft ? ` · structurer: ${draft.aiProvider}/${draft.aiModel}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/proxy/documents/${doc.id}/file`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-hairline-soft)]"
            >
              Download Source File
            </a>
            <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => void handleRetry()}>
              Re-run Extraction
            </Button>
          </div>
        </div>
      </div>

      {doc.errorMessage ? (
        <div className="rounded-[6px] border border-[var(--color-error)]/30 bg-[var(--color-error-soft)] p-4 text-sm text-[var(--color-error-deep)]">
          <strong>Processing Error:</strong> {doc.errorMessage}
        </div>
      ) : null}

      {actionErr ? (
        <div role="alert" className="rounded-[6px] border border-[var(--color-error)]/30 bg-[var(--color-error-soft)] p-3 text-sm text-[var(--color-error-deep)]">
          {actionErr}
        </div>
      ) : null}

      {actionMsg ? (
        <div className="rounded-[6px] border border-[var(--color-link)]/30 bg-[var(--color-link-soft)] p-3 text-sm text-[var(--color-link-deep)]">
          {actionMsg}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Extracted Pages / Slides Viewer */}
        <Card className="p-6 lg:col-span-5">
          <p className="font-mono text-xs font-medium uppercase leading-4 text-[var(--color-mute)]">
            SOURCE PROVENANCE
          </p>
          <h2 className="mt-1 text-base font-semibold text-[var(--color-ink)]">
            Extracted Pages &amp; Slides ({pages.length})
          </h2>

          {pages.length === 0 ? (
            <p className="mt-4 text-xs text-[var(--color-mute)]">
              No extracted pages recorded for this document yet.
            </p>
          ) : (
            <div className="mt-4 max-h-[680px] space-y-3 overflow-y-auto pr-1">
              {pages.map((p) => {
                const isActive = highlightedPage === p.pageNumber;
                return (
                  <div
                    key={p.id}
                    id={`source-page-${p.pageNumber}`}
                    className={`rounded-[12px] border p-3 transition-colors ${
                      isActive
                        ? 'border-[var(--color-link)] bg-[var(--color-link-soft)]/60'
                        : 'border-[var(--color-hairline)] bg-[var(--color-canvas)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-[var(--color-ink)]">
                        {p.unitLabel} {p.pageNumber}
                      </span>
                      <StatusBadge
                        label={p.extractionMethod}
                        tone={p.extractionMethod === 'ocr' ? 'warn' : 'neutral'}
                      />
                    </div>
                    {p.heading ? (
                      <p className="mt-1 text-xs font-semibold text-[var(--color-ink)]">{p.heading}</p>
                    ) : null}
                    <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-[var(--color-body)]">
                      {p.extractedText}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Right: Curriculum Draft Review & Publishing Editor */}
        <Card className="p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono text-xs font-medium uppercase leading-4 text-[var(--color-mute)]">
                CURRICULUM REVIEW
              </p>
              <h2 className="mt-1 text-base font-semibold text-[var(--color-ink)]">
                Draft Structure &amp; Publishing
              </h2>
            </div>
            {draft ? (
              <div className="flex items-center gap-2">
                <StatusBadge
                  label={
                    draft.status === 'published'
                      ? 'Published'
                      : draft.status === 'approved'
                      ? 'Approved'
                      : 'Needs Review'
                  }
                  tone={
                    draft.status === 'published' || draft.status === 'approved'
                      ? 'ok'
                      : 'warn'
                  }
                />
              </div>
            ) : null}
          </div>

          {!draft || !editable ? (
            <p className="mt-4 text-sm text-[var(--color-body)]">
              No curriculum draft is available yet. Ensure document extraction completes without
              errors.
            </p>
          ) : (
            <div className="mt-5 space-y-5">
              {editable.subjects.map((subj, sIdx) => (
                <div
                  key={subj.tempId}
                  className="space-y-4 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4"
                >
                  <div>
                    <Label>Subject Title</Label>
                    <Input
                      value={subj.title}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!editable) return;
                        const next = clonePayload(editable);
                        if (next.subjects[sIdx]) next.subjects[sIdx].title = val;
                        setDraftOverride(next);
                      }}
                      className="mt-1"
                    />
                  </div>

                  {subj.chapters.map((chap, cIdx) => (
                    <div
                      key={chap.tempId}
                      className="space-y-3 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-4"
                    >
                      <div className="flex flex-wrap items-end justify-between gap-2">
                        <div className="flex-1">
                          <Label>Chapter Title</Label>
                          <Input
                            value={chap.title}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (!editable) return;
                              const next = clonePayload(editable);
                              const ch = next.subjects[sIdx]?.chapters[cIdx];
                              if (ch) ch.title = val;
                              setDraftOverride(next);
                            }}
                            className="mt-1"
                          />
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => addTopic(sIdx, cIdx)}
                        >
                          + Add Topic
                        </Button>
                      </div>

                      <div className="space-y-3">
                        {chap.topics.map((topic, tIdx) => (
                          <div
                            key={topic.tempId}
                            className="space-y-2 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono text-xs text-[var(--color-mute)]">
                                Topic {tIdx + 1}
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {topic.sourcePages.map((pg) => (
                                  <button
                                    key={pg}
                                    type="button"
                                    onClick={() => jumpToSourcePage(pg)}
                                    className="rounded-[6px] border border-[var(--color-link)]/30 bg-[var(--color-link-soft)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--color-link-deep)]"
                                  >
                                    Source p.{pg}
                                  </button>
                                ))}
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => moveTopic(sIdx, cIdx, tIdx, -1)}
                                  disabled={tIdx === 0}
                                >
                                  ↑
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => moveTopic(sIdx, cIdx, tIdx, 1)}
                                  disabled={tIdx === chap.topics.length - 1}
                                >
                                  ↓
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => removeTopic(sIdx, cIdx, tIdx)}
                                >
                                  Remove
                                </Button>
                              </div>
                            </div>

                            <Input
                              aria-label={`Topic ${tIdx + 1} title`}
                              value={topic.title}
                              onChange={(e) =>
                                updateTopic(sIdx, cIdx, tIdx, (cur) => ({
                                  ...cur,
                                  title: e.target.value,
                                }))
                              }
                            />
                            <Input
                              aria-label={`Topic ${tIdx + 1} summary`}
                              value={topic.summary ?? ''}
                              placeholder="Topic summary..."
                              onChange={(e) =>
                                updateTopic(sIdx, cIdx, tIdx, (cur) => ({
                                  ...cur,
                                  summary: e.target.value,
                                }))
                              }
                            />

                            {topic.learningObjectives.map((obj, oIdx) => (
                              <div
                                key={obj.tempId}
                                className="rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-2.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-mono text-[11px] text-[var(--color-mute)]">
                                    {obj.code ?? `LO-${oIdx + 1}`} · {obj.bloomLevel ?? 'Understand'}
                                  </span>
                                  <span className="font-mono text-[11px] text-[var(--color-mute)]">
                                    Pages: {obj.sourcePages.join(', ')}
                                  </span>
                                </div>
                                <Input
                                  aria-label={`Objective ${oIdx + 1}`}
                                  value={obj.statement}
                                  onChange={(e) =>
                                    updateTopic(sIdx, cIdx, tIdx, (cur) => {
                                      const nextObjs = [...cur.learningObjectives];
                                      if (nextObjs[oIdx]) {
                                        nextObjs[oIdx] = {
                                          ...nextObjs[oIdx],
                                          statement: e.target.value,
                                        };
                                      }
                                      return { ...cur, learningObjectives: nextObjs };
                                    })
                                  }
                                  className="mt-1.5"
                                />
                                {obj.commonMisconceptions.length > 0 ? (
                                  <p className="mt-1.5 text-[11px] text-[var(--color-mute)]">
                                    Suggested misconception: {obj.commonMisconceptions.join('; ')}
                                  </p>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ))}

              {editable.prerequisites.length > 0 ? (
                <div className="rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
                  <p className="font-mono text-xs font-medium uppercase text-[var(--color-mute)]">
                    DETECTED PREREQUISITES ({editable.prerequisites.length})
                  </p>
                  <ul className="mt-2 space-y-1 text-xs text-[var(--color-body)]">
                    {editable.prerequisites.map((pr, idx) => (
                      <li key={`${pr.topicTitle}-${idx}`}>
                        <strong>{pr.prerequisiteTopicTitle}</strong> → <strong>{pr.topicTitle}</strong>
                        {pr.rationale ? ` (${pr.rationale})` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div>
                <Label htmlFor="review-notes">Faculty Review Notes</Label>
                <Input
                  id="review-notes"
                  value={reviewNotes}
                  onChange={(e) => setNotesOverride(e.target.value)}
                  placeholder="Add review notes..."
                  className="mt-1"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--color-hairline)] pt-4">
                <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => void handleReject()}>
                  Reject / Rework
                </Button>
                <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => void handleSaveEdits()}>
                  Save Draft Edits
                </Button>
                <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => void handleApprove()}>
                  Approve
                </Button>
                <Button type="button" size="sm" disabled={saving} onClick={() => void handlePublish()}>
                  {saving ? 'Publishing...' : 'Publish to Students'}
                </Button>
              </div>

              {reviewEvents.length > 0 ? (
                <div className="border-t border-[var(--color-hairline)] pt-4">
                  <p className="font-mono text-xs uppercase text-[var(--color-mute)]">Review Audit History</p>
                  <ul className="mt-2 space-y-1 text-xs text-[var(--color-body)]">
                    {reviewEvents.map((ev) => (
                      <li key={ev.id} className="font-mono">
                        {ev.action} · {new Date(ev.createdAt).toLocaleString()}
                        {ev.notes ? ` — ${ev.notes}` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
