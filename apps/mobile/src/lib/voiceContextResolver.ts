import type {
  StudentCourseDetailResponse,
  StudentDashboardResponse,
  Topic,
  VoiceSession,
} from '@arete/shared';
import type { ActiveLearningContext } from '@/src/lib/stores/studyPrefsStore';

export type ContextResolutionStatus = 'resolved' | 'ambiguous' | 'no_courses';

export type ContextResolutionSource =
  | 'manual'
  | 'current_material'
  | 'active_session'
  | 'recent_material'
  | 'previous_session'
  | 'single_course_topic'
  | 'needs_clarification';

export interface ResolvedVoiceContext {
  status: ContextResolutionStatus;
  source: ContextResolutionSource;
  courseId: string | null;
  courseCode: string | null;
  courseTitle: string | null;
  topicId: string | null;
  topicTitle: string | null;
  documentTitle: string | null;
  activeSessionId: string | null;
  reasonLabel: string;
  clarificationPrompt: string | null;
}

function findVerifiedTopic(topics: Topic[], topicId: string | null | undefined): Topic | null {
  if (!topicId) return null;
  return topics.find((t) => t.id === topicId) ?? null;
}

/**
 * Resolves the student's active learning context strictly in priority order:
 * 1. Currently opened course, topic, or academic document
 * 2. Active learning session (active / paused)
 * 3. Recently accessed learning material (student activity / continueLearning)
 * 4. Relevant previous learning sessions (prior completed session)
 * 5. Spoken student intention when multiple topics exist with no active/recent anchor
 */
export function resolveAutomaticVoiceContext(params: {
  activeContext: ActiveLearningContext | null;
  dashboard: StudentDashboardResponse | undefined;
  sessions: VoiceSession[];
  courseDetailsById: Record<string, StudentCourseDetailResponse | undefined>;
}): ResolvedVoiceContext {
  const { activeContext, dashboard, sessions, courseDetailsById } = params;
  const enrolledCourses = dashboard?.enrolledCourses ?? [];

  if (enrolledCourses.length === 0) {
    return {
      status: 'no_courses',
      source: 'needs_clarification',
      courseId: null,
      courseCode: null,
      courseTitle: null,
      topicId: null,
      topicTitle: null,
      documentTitle: null,
      activeSessionId: null,
      reasonLabel: 'No enrolled courses',
      clarificationPrompt: 'Join a course using your enrolment code on Courses to begin.',
    };
  }

  const enrolledById = new Map(enrolledCourses.map((ec) => [ec.course.id, ec]));

  const matchingActiveSessionFor = (courseId: string, topicId?: string | null): string | null => {
    const match = sessions.find(
      (s) =>
        (s.status === 'active' || s.status === 'paused') &&
        s.courseId === courseId &&
        (!topicId || s.topicId === topicId)
    );
    return match?.id ?? null;
  };

  // Priority 1: Currently opened course, topic, or academic document (verified against enrolled courses)
  if (activeContext && enrolledById.has(activeContext.courseId)) {
    const ec = enrolledById.get(activeContext.courseId)!;
    const cDetail = courseDetailsById[ec.course.id];
    const topics = cDetail?.topics ?? [];

    const verifiedTopic = findVerifiedTopic(topics, activeContext.topicId);
    if (verifiedTopic) {
      return {
        status: 'resolved',
        source: activeContext.source === 'manual' ? 'manual' : 'current_material',
        courseId: ec.course.id,
        courseCode: ec.course.code,
        courseTitle: ec.course.title,
        topicId: verifiedTopic.id,
        topicTitle: verifiedTopic.title,
        documentTitle: activeContext.documentTitle ?? null,
        activeSessionId:
          activeContext.source === 'manual'
            ? null
            : matchingActiveSessionFor(ec.course.id, verifiedTopic.id),
        reasonLabel:
          activeContext.source === 'opened_document'
            ? 'Current document'
            : activeContext.source === 'manual'
            ? 'Selected topic'
            : 'Current topic',
        clarificationPrompt: null,
      };
    }

    // Student opened a course or general course doc without a specific topic pinned
    if (cDetail && topics.length === 1) {
      return {
        status: 'resolved',
        source: 'current_material',
        courseId: ec.course.id,
        courseCode: ec.course.code,
        courseTitle: ec.course.title,
        topicId: topics[0].id,
        topicTitle: topics[0].title,
        documentTitle: activeContext.documentTitle ?? null,
        activeSessionId: matchingActiveSessionFor(ec.course.id, topics[0].id),
        reasonLabel: activeContext.source === 'opened_document' ? 'Current material' : 'Current course',
        clarificationPrompt: null,
      };
    }

    // Check active/recent session within this opened course
    const courseActiveSession = matchingActiveSessionFor(ec.course.id);
    if (courseActiveSession) {
      const sess = sessions.find((s) => s.id === courseActiveSession)!;
      const sessTopic = findVerifiedTopic(topics, sess.topicId);
      if (sessTopic) {
        return {
          status: 'resolved',
          source: 'active_session',
          courseId: ec.course.id,
          courseCode: ec.course.code,
          courseTitle: ec.course.title,
          topicId: sessTopic.id,
          topicTitle: sessTopic.title,
          documentTitle: activeContext.documentTitle ?? null,
          activeSessionId: sess.id,
          reasonLabel: 'Active session in course',
          clarificationPrompt: null,
        };
      }
    }

    if (cDetail && topics.length > 1) {
      return {
        status: 'ambiguous',
        source: 'needs_clarification',
        courseId: ec.course.id,
        courseCode: ec.course.code,
        courseTitle: ec.course.title,
        topicId: null,
        topicTitle: null,
        documentTitle: activeContext.documentTitle ?? null,
        activeSessionId: null,
        reasonLabel: ec.course.code,
        clarificationPrompt: `Which topic in ${ec.course.code} would you like to practice?`,
      };
    }
  }

  // Priority 2: Active (or paused) learning session in an enrolled course
  const activeSession = sessions.find(
    (s) => (s.status === 'active' || s.status === 'paused') && enrolledById.has(s.courseId)
  );
  if (activeSession) {
    const ec = enrolledById.get(activeSession.courseId)!;
    const topics = courseDetailsById[ec.course.id]?.topics ?? [];
    const verifiedTopic = findVerifiedTopic(topics, activeSession.topicId);
    if (verifiedTopic || topics.length === 0) {
      return {
        status: 'resolved',
        source: 'active_session',
        courseId: ec.course.id,
        courseCode: ec.course.code,
        courseTitle: ec.course.title,
        topicId: activeSession.topicId,
        topicTitle: verifiedTopic?.title ?? ec.course.title,
        documentTitle: null,
        activeSessionId: activeSession.id,
        reasonLabel: activeSession.status === 'paused' ? 'Paused session' : 'Active session',
        clarificationPrompt: null,
      };
    }
  }

  // Priority 3: Recently accessed learning material (dashboard continueLearning / recentActivity)
  const recentCandidates = [
    ...(dashboard?.continueLearning ? [dashboard.continueLearning] : []),
    ...(dashboard?.recentActivity ?? []),
  ];
  for (const recent of recentCandidates) {
    const ec = enrolledById.get(recent.course.id);
    if (!ec) continue;
    const cDetail = courseDetailsById[ec.course.id];
    const verifiedTopic = cDetail ? findVerifiedTopic(cDetail.topics, recent.topic.id) : recent.topic;
    if (verifiedTopic) {
      return {
        status: 'resolved',
        source: 'recent_material',
        courseId: ec.course.id,
        courseCode: ec.course.code,
        courseTitle: ec.course.title,
        topicId: verifiedTopic.id,
        topicTitle: verifiedTopic.title,
        documentTitle: recent.lastDocument?.title ?? null,
        activeSessionId: null,
        reasonLabel: recent.lastDocument ? 'Recent material' : 'Recently studied',
        clarificationPrompt: null,
      };
    }
  }

  // Priority 4: Relevant previous completed session
  const priorSession = sessions.find((s) => enrolledById.has(s.courseId));
  if (priorSession) {
    const ec = enrolledById.get(priorSession.courseId)!;
    const topics = courseDetailsById[ec.course.id]?.topics ?? [];
    const verifiedTopic = findVerifiedTopic(topics, priorSession.topicId);
    if (verifiedTopic || topics.length === 0) {
      return {
        status: 'resolved',
        source: 'previous_session',
        courseId: ec.course.id,
        courseCode: ec.course.code,
        courseTitle: ec.course.title,
        topicId: priorSession.topicId,
        topicTitle: verifiedTopic?.title ?? ec.course.title,
        documentTitle: null,
        activeSessionId: null,
        reasonLabel: 'Last session',
        clarificationPrompt: null,
      };
    }
  }

  // Single-topic enrollment is unambiguous without guessing
  const allVerifiedTopics: Array<{ courseId: string; courseCode: string; courseTitle: string; topic: Topic }> = [];
  for (const ec of enrolledCourses) {
    const cDetail = courseDetailsById[ec.course.id];
    for (const topic of cDetail?.topics ?? []) {
      allVerifiedTopics.push({
        courseId: ec.course.id,
        courseCode: ec.course.code,
        courseTitle: ec.course.title,
        topic,
      });
    }
  }

  if (allVerifiedTopics.length === 1) {
    const only = allVerifiedTopics[0];
    return {
      status: 'resolved',
      source: 'single_course_topic',
      courseId: only.courseId,
      courseCode: only.courseCode,
      courseTitle: only.courseTitle,
      topicId: only.topic.id,
      topicTitle: only.topic.title,
      documentTitle: null,
      activeSessionId: null,
      reasonLabel: only.courseCode,
      clarificationPrompt: null,
    };
  }

  // Priority 5: Multiple topics exist with no current/active/recent signal -> let AI ask directly
  return {
    status: 'ambiguous',
    source: 'needs_clarification',
    courseId: null,
    courseCode: null,
    courseTitle: null,
    topicId: null,
    topicTitle: null,
    documentTitle: null,
    activeSessionId: null,
    reasonLabel: 'Choose by voice',
    clarificationPrompt: 'What course or topic would you like to practice today?',
  };
}
