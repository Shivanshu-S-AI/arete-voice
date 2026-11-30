'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  createCourseEnrollmentCode,
  enrollStudentByEmail,
  fetchCourseRoster,
  revokeCourseEnrollmentCode,
} from '@/lib/apiClient';

interface CourseRosterCardProps {
  courseId: string;
  courseStatus: 'draft' | 'published' | 'archived';
}

export function CourseRosterCard({ courseId, courseStatus }: CourseRosterCardProps) {
  const queryClient = useQueryClient();
  const [customCode, setCustomCode] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const rosterQuery = useQuery({
    queryKey: ['course-roster', courseId],
    queryFn: () => fetchCourseRoster(courseId),
  });

  async function handleGenerateCode(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setBusy(true);
    try {
      const parsedMax = maxUses.trim() ? Number.parseInt(maxUses.trim(), 10) : null;
      const created = await createCourseEnrollmentCode({
        courseId,
        code: customCode.trim() ? customCode.trim().toUpperCase() : null,
        maxUses: Number.isFinite(parsedMax) && parsedMax ? parsedMax : null,
      });
      setCustomCode('');
      setMaxUses('');
      setNotice({ tone: 'ok', text: `Issued enrolment code ${created.code}.` });
      await queryClient.invalidateQueries({ queryKey: ['course-roster', courseId] });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to create enrolment code.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(codeId: string) {
    setNotice(null);
    try {
      const revoked = await revokeCourseEnrollmentCode(courseId, codeId);
      setNotice({ tone: 'ok', text: `Revoked code ${revoked.code}.` });
      await queryClient.invalidateQueries({ queryKey: ['course-roster', courseId] });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to revoke code.',
      });
    }
  }

  async function handleEnrollEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!studentEmail.trim()) return;
    setNotice(null);
    setBusy(true);
    try {
      await enrollStudentByEmail(courseId, studentEmail.trim());
      setNotice({ tone: 'ok', text: `Enrolled ${studentEmail.trim()}.` });
      setStudentEmail('');
      await queryClient.invalidateQueries({ queryKey: ['course-roster', courseId] });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to enroll student.',
      });
    } finally {
      setBusy(false);
    }
  }

  const codes = rosterQuery.data?.codes ?? [];
  const enrollments = rosterQuery.data?.enrollments ?? [];

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-mono text-xs font-medium uppercase leading-4 text-[var(--color-mute)]">
            STUDENT ACCESS &amp; ROSTER
          </p>
          <h2 className="mt-1 text-[20px] font-semibold leading-7 tracking-[-0.4px] text-[var(--color-ink)]">
            Enrolment Codes &amp; Student Roster ({enrollments.length})
          </h2>
          <p className="mt-1 text-xs text-[var(--color-body)]">
            Issue course enrolment codes for the mobile app or add registered students directly.
            {courseStatus !== 'published'
              ? ' Codes redeem once the course is published.'
              : ''}
          </p>
        </div>
        <StatusBadge
          label={courseStatus === 'published' ? 'Open to Enrolled Students' : 'Course Draft'}
          tone={courseStatus === 'published' ? 'ok' : 'warn'}
        />
      </div>

      {notice ? (
        <div
          className={`mt-4 rounded-[6px] border px-3 py-2 text-xs ${
            notice.tone === 'ok'
              ? 'border-[var(--color-link)]/30 bg-[var(--color-link-soft)] text-[var(--color-link-deep)]'
              : 'border-[var(--color-error)] bg-[var(--color-error-soft)] text-[var(--color-error-deep)]'
          }`}
        >
          {notice.text}
        </div>
      ) : null}

      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <form
            onSubmit={handleGenerateCode}
            className="grid gap-3 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4 sm:grid-cols-3"
          >
            <div>
              <Label htmlFor="enrol-custom-code">Custom Code (Optional)</Label>
              <Input
                id="enrol-custom-code"
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value)}
                placeholder="Auto e.g. BIO1-9F2A"
              />
            </div>
            <div>
              <Label htmlFor="enrol-max-uses">Max Uses</Label>
              <Input
                id="enrol-max-uses"
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder="Unlimited"
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={busy} className="w-full">
                Issue Code
              </Button>
            </div>
          </form>

          <div className="space-y-2">
            {codes.length === 0 ? (
              <p className="rounded-[12px] border border-dashed border-[var(--color-hairline)] p-4 text-xs text-[var(--color-mute)]">
                No enrolment codes issued for this course yet.
              </p>
            ) : (
              codes.map((c) => (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3 py-2.5"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-[var(--color-ink)]">
                        {c.code}
                      </span>
                      <StatusBadge
                        label={c.isActive ? 'Active' : 'Revoked'}
                        tone={c.isActive ? 'ok' : 'neutral'}
                      />
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--color-mute)]">
                      Used {c.useCount}
                      {c.maxUses ? ` / ${c.maxUses}` : ' times'}
                    </p>
                  </div>
                  {c.isActive ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleRevoke(c.id)}
                    >
                      Revoke
                    </Button>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="space-y-4">
          <form
            onSubmit={handleEnrollEmail}
            className="flex flex-wrap items-end gap-3 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4"
          >
            <div className="min-w-[200px] flex-1">
              <Label htmlFor="enroll-student-email">Enroll Registered Student by Email</Label>
              <Input
                id="enroll-student-email"
                type="email"
                value={studentEmail}
                onChange={(e) => setStudentEmail(e.target.value)}
                placeholder="student@institution.edu"
              />
            </div>
            <Button type="submit" variant="outline" disabled={busy}>
              Enroll Student
            </Button>
          </form>

          <div className="space-y-2">
            {enrollments.length === 0 ? (
              <p className="rounded-[12px] border border-dashed border-[var(--color-hairline)] p-4 text-xs text-[var(--color-mute)]">
                No active student enrolments yet.
              </p>
            ) : (
              enrollments.map((item) => (
                <div
                  key={item.enrollment.id}
                  className="flex items-center justify-between rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[var(--color-ink)]">
                      {item.student?.fullName || item.student?.email || item.enrollment.studentId}
                    </p>
                    <p className="truncate font-mono text-xs text-[var(--color-mute)]">
                      {item.student?.email ?? item.enrollment.studentId}
                    </p>
                  </div>
                  <StatusBadge label={item.enrollment.status} tone="ok" />
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
