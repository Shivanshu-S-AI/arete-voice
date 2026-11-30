'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus } from 'lucide-react';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  createCourse,
  createInstitution,
  createProgramme,
  fetchWorkspace,
} from '@/lib/apiClient';

export function InstitutionWorkspaceClient() {
  const queryClient = useQueryClient();
  const [selectedInstitutionId, setSelectedInstitutionId] = useState<string | undefined>();
  const [showCreateInst, setShowCreateInst] = useState(false);
  const [showCreateCourse, setShowCreateCourse] = useState(false);
  const [showCreateProg, setShowCreateProg] = useState(false);

  // Create institution state
  const [instName, setInstName] = useState('');
  const [instSlug, setInstSlug] = useState('');
  const [instCode, setInstCode] = useState('');
  const [instDomain, setInstDomain] = useState('');
  const [instSaving, setInstSaving] = useState(false);

  // Create programme state
  const [progCode, setProgCode] = useState('');
  const [progTitle, setProgTitle] = useState('');
  const [progLevel, setProgLevel] = useState('Undergraduate');
  const [progSaving, setProgSaving] = useState(false);

  // Create course state
  const [courseCode, setCourseCode] = useState('');
  const [courseTitle, setCourseTitle] = useState('');
  const [courseTerm, setCourseTerm] = useState('Fall 2026');
  const [courseDesc, setCourseDesc] = useState('');
  const [courseProgrammeId, setCourseProgrammeId] = useState('');
  const [courseSaving, setCourseSaving] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const workspaceQuery = useQuery({
    queryKey: ['workspace', selectedInstitutionId ?? 'default'],
    queryFn: () => fetchWorkspace(selectedInstitutionId),
  });

  const data = workspaceQuery.data;
  const activeInstitution = data?.activeInstitution ?? null;

  async function handleCreateInstitution(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    setActionSuccess(null);
    if (!instName.trim() || !instSlug.trim() || !instCode.trim()) {
      setActionError('Institution name, URL slug, and code are required.');
      return;
    }
    setInstSaving(true);
    try {
      const created = await createInstitution({
        name: instName.trim(),
        slug: instSlug.trim().toLowerCase(),
        code: instCode.trim().toUpperCase(),
        domain: instDomain.trim() || null,
      });
      setSelectedInstitutionId(created.id);
      setInstName('');
      setInstSlug('');
      setInstCode('');
      setInstDomain('');
      setShowCreateInst(false);
      setActionSuccess(`Institution "${created.name}" created.`);
      await queryClient.invalidateQueries({ queryKey: ['workspace'] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create institution.');
    } finally {
      setInstSaving(false);
    }
  }

  async function handleCreateProgramme(e: React.FormEvent) {
    e.preventDefault();
    if (!activeInstitution) return;
    setActionError(null);
    setActionSuccess(null);
    if (!progCode.trim() || !progTitle.trim()) {
      setActionError('Programme code and title are required.');
      return;
    }
    setProgSaving(true);
    try {
      const created = await createProgramme({
        institutionId: activeInstitution.id,
        code: progCode.trim().toUpperCase(),
        title: progTitle.trim(),
        degreeLevel: progLevel.trim() || undefined,
      });
      setProgCode('');
      setProgTitle('');
      setShowCreateProg(false);
      setActionSuccess(`Programme "${created.title}" added.`);
      await queryClient.invalidateQueries({ queryKey: ['workspace'] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create programme.');
    } finally {
      setProgSaving(false);
    }
  }

  async function handleCreateCourse(e: React.FormEvent) {
    e.preventDefault();
    if (!activeInstitution) return;
    setActionError(null);
    setActionSuccess(null);
    if (!courseCode.trim() || !courseTitle.trim()) {
      setActionError('Course code and title are required.');
      return;
    }
    setCourseSaving(true);
    try {
      const created = await createCourse({
        institutionId: activeInstitution.id,
        programmeId: courseProgrammeId || null,
        code: courseCode.trim().toUpperCase(),
        title: courseTitle.trim(),
        academicTerm: courseTerm.trim() || null,
        description: courseDesc.trim() || null,
      });
      setCourseCode('');
      setCourseTitle('');
      setCourseDesc('');
      setShowCreateCourse(false);
      setActionSuccess(`Course "${created.code} — ${created.title}" created.`);
      await queryClient.invalidateQueries({ queryKey: ['workspace'] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create course.');
    } finally {
      setCourseSaving(false);
    }
  }

  if (workspaceQuery.isLoading) {
    return (
      <Card className="p-6">
        <p className="text-sm text-[var(--color-body)]">Loading institutional workspace...</p>
      </Card>
    );
  }

  if (workspaceQuery.isError) {
    return (
      <Card className="p-6">
        <p className="text-sm text-[var(--color-error-deep)]">
          Failed to load workspace: {(workspaceQuery.error as Error).message}
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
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

      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 font-mono text-xs font-medium uppercase leading-4 text-[var(--color-mute)]">
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              SCHOOL
            </p>
            <h2 className="mt-1 text-[20px] font-semibold leading-7 tracking-[-0.4px] text-[var(--color-ink)]">
              {activeInstitution ? activeInstitution.name : 'No School Linked'}
            </h2>
            {activeInstitution ? (
              <p className="mt-1 font-mono text-xs text-[var(--color-mute)]">
                Code: {activeInstitution.code}
              </p>
            ) : (
              <p className="mt-1 text-sm text-[var(--color-body)]">
                Create a school to add courses and upload files.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(data?.institutions.length ?? 0) > 1 ? (
              <select
                aria-label="Select institution"
                value={activeInstitution?.id ?? ''}
                onChange={(e) => setSelectedInstitutionId(e.target.value)}
                className="h-8 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-2.5 text-sm text-[var(--color-ink)]"
              >
                {data?.institutions.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.name}
                  </option>
                ))}
              </select>
            ) : null}

            <Button
              type="button"
              variant={showCreateInst ? 'outline' : 'default'}
              size="sm"
              onClick={() => setShowCreateInst((v) => !v)}
            >
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              {showCreateInst ? 'Close' : 'Add School'}
            </Button>
          </div>
        </div>

        {showCreateInst ? (
          <form
            onSubmit={handleCreateInstitution}
            className="mt-6 grid gap-4 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4 sm:grid-cols-2"
          >
            <div>
              <Label htmlFor="inst-name">Institution Name</Label>
              <Input
                id="inst-name"
                value={instName}
                onChange={(e) => {
                  const val = e.target.value;
                  setInstName(val);
                  if (!instSlug) {
                    setInstSlug(
                      val
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/^-|-$/g, '')
                    );
                  }
                }}
                placeholder="Arete Institute of Technology"
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="inst-code">Institution Code</Label>
              <Input
                id="inst-code"
                value={instCode}
                onChange={(e) => setInstCode(e.target.value)}
                placeholder="ARETE01"
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="inst-slug">Short Web ID</Label>
              <Input
                id="inst-slug"
                value={instSlug}
                onChange={(e) => setInstSlug(e.target.value)}
                placeholder="arete-tech"
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="inst-domain">Domain (Optional)</Label>
              <Input
                id="inst-domain"
                value={instDomain}
                onChange={(e) => setInstDomain(e.target.value)}
                placeholder="arete.edu"
                className="mt-1"
              />
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <Button type="submit" size="sm" disabled={instSaving}>
                {instSaving ? 'Creating...' : 'Create Institution'}
              </Button>
            </div>
          </form>
        ) : null}
      </Card>

      {activeInstitution ? (
        <>
          <Card className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-xs font-medium uppercase leading-4 text-[var(--color-mute)]">
                  ACADEMIC PROGRAMMES
                </p>
                <h2 className="mt-1 text-base font-semibold tracking-[-0.2px] text-[var(--color-ink)]">
                  Programmes ({data?.programmes.length ?? 0})
                </h2>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowCreateProg((v) => !v)}
              >
                {showCreateProg ? 'Close' : 'Add Programme'}
              </Button>
            </div>

            {showCreateProg ? (
              <form
                onSubmit={handleCreateProgramme}
                className="mt-4 grid gap-3 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4 sm:grid-cols-3"
              >
                <div>
                  <Label htmlFor="prog-code">Code</Label>
                  <Input
                    id="prog-code"
                    value={progCode}
                    onChange={(e) => setProgCode(e.target.value)}
                    placeholder="BSCS"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="prog-title">Title</Label>
                  <Input
                    id="prog-title"
                    value={progTitle}
                    onChange={(e) => setProgTitle(e.target.value)}
                    placeholder="B.S. Computer Science"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="prog-level">Level</Label>
                  <Input
                    id="prog-level"
                    value={progLevel}
                    onChange={(e) => setProgLevel(e.target.value)}
                    placeholder="Undergraduate"
                    className="mt-1"
                  />
                </div>
                <div className="sm:col-span-3 flex justify-end">
                  <Button type="submit" size="sm" disabled={progSaving}>
                    {progSaving ? 'Saving...' : 'Save Programme'}
                  </Button>
                </div>
              </form>
            ) : null}

            {(data?.programmes.length ?? 0) > 0 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {data?.programmes.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 py-1.5 text-xs text-[var(--color-ink)]"
                  >
                    <span className="font-mono font-medium">{p.code}</span> · {p.title}
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xs text-[var(--color-mute)]">
                Optional: group courses under degree or certificate programmes.
              </p>
            )}
          </Card>

          <Card className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-xs font-medium uppercase leading-4 text-[var(--color-mute)]">
                  COURSES &amp; CURRICULUM
                </p>
                <h2 className="mt-1 text-[20px] font-semibold leading-7 tracking-[-0.4px] text-[var(--color-ink)]">
                  Courses ({data?.courses.length ?? 0})
                </h2>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => setShowCreateCourse((v) => !v)}
              >
                {showCreateCourse ? 'Close' : 'New Course'}
              </Button>
            </div>

            {showCreateCourse ? (
              <form
                onSubmit={handleCreateCourse}
                className="mt-4 grid gap-4 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4 sm:grid-cols-2"
              >
                <div>
                  <Label htmlFor="course-code">Course Code</Label>
                  <Input
                    id="course-code"
                    value={courseCode}
                    onChange={(e) => setCourseCode(e.target.value)}
                    placeholder="CS101"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="course-title">Course Title</Label>
                  <Input
                    id="course-title"
                    value={courseTitle}
                    onChange={(e) => setCourseTitle(e.target.value)}
                    placeholder="Algorithms & Data Structures"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="course-term">Academic Term</Label>
                  <Input
                    id="course-term"
                    value={courseTerm}
                    onChange={(e) => setCourseTerm(e.target.value)}
                    placeholder="Fall 2026"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="course-prog">Programme (Optional)</Label>
                  <select
                    id="course-prog"
                    value={courseProgrammeId}
                    onChange={(e) => setCourseProgrammeId(e.target.value)}
                    className="mt-1 h-9 w-full rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3 text-sm text-[var(--color-ink)]"
                  >
                    <option value="">Standalone Course</option>
                    {data?.programmes.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor="course-desc">Description</Label>
                  <Input
                    id="course-desc"
                    value={courseDesc}
                    onChange={(e) => setCourseDesc(e.target.value)}
                    placeholder="Core undergraduate course covering graphs, trees, and complexity."
                    className="mt-1"
                  />
                </div>
                <div className="sm:col-span-2 flex justify-end">
                  <Button type="submit" size="sm" disabled={courseSaving}>
                    {courseSaving ? 'Creating...' : 'Create Course'}
                  </Button>
                </div>
              </form>
            ) : null}

            {(data?.courses.length ?? 0) === 0 ? (
              <div className="mt-5 rounded-[12px] border border-dashed border-[var(--color-hairline)] bg-[var(--color-canvas)] p-6 text-center">
                <p className="text-sm font-medium text-[var(--color-ink)]">No courses created yet</p>
                <p className="mt-1 text-xs text-[var(--color-body)]">
                  Create your first course to upload syllabi, notes, slides, and review extracted
                  curriculum.
                </p>
              </div>
            ) : (
              <div className="mt-5 grid gap-4 md:grid-cols-2">
                {data?.courses.map((course) => (
                  <div
                    key={course.id}
                    className="flex flex-col justify-between rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-5"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-medium text-[var(--color-mute)]">
                          {course.code}
                          {course.academicTerm ? ` · ${course.academicTerm}` : ''}
                        </span>
                        <StatusBadge
                          label={course.status}
                          tone={course.status === 'published' ? 'ok' : 'neutral'}
                        />
                      </div>
                      <h3 className="mt-2 text-base font-semibold tracking-[-0.2px] text-[var(--color-ink)]">
                        {course.title}
                      </h3>
                      {course.description ? (
                        <p className="mt-1 text-sm leading-5 text-[var(--color-body)]">{course.description}</p>
                      ) : null}
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--color-hairline)] pt-3">
                      <Link
                        href={`/dashboard/analytics?courseId=${course.id}`}
                        className="inline-flex h-8 items-center justify-center rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-canvas)]"
                      >
                        Cohort Analytics
                      </Link>
                      <Link
                        href={`/dashboard/courses/${course.id}`}
                        className="inline-flex h-8 items-center justify-center rounded-[6px] bg-[var(--color-primary)] px-3 text-xs font-medium text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)]"
                      >
                        Manage Course &amp; Documents
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
