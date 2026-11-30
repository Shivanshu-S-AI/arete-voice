import { create } from 'zustand';

export interface LocalUploadFailure {
  localId: string;
  courseId: string;
  topicId?: string | null;
  filename: string;
  uri: string;
  mimeType: string;
  sizeBytes?: number;
  webFile?: File;
  errorMessage: string;
}

export type ActiveContextSource =
  | 'opened_topic'
  | 'opened_document'
  | 'opened_course'
  | 'manual';

export interface ActiveLearningContext {
  source: ActiveContextSource;
  courseId: string;
  courseCode?: string | null;
  courseTitle?: string | null;
  topicId?: string | null;
  topicTitle?: string | null;
  documentId?: string | null;
  documentTitle?: string | null;
  updatedAt: number;
}

interface StudyPrefsState {
  selectedVoiceTopicId: string | null;
  setSelectedVoiceTopicId: (topicId: string | null) => void;
  activeLearningContext: ActiveLearningContext | null;
  setActiveLearningContext: (ctx: ActiveLearningContext | null) => void;
  failedUploads: LocalUploadFailure[];
  addFailedUpload: (item: LocalUploadFailure) => void;
  removeFailedUpload: (localId: string) => void;
  clearFailedUploads: () => void;
}

export const useStudyPrefsStore = create<StudyPrefsState>((set) => ({
  selectedVoiceTopicId: null,
  setSelectedVoiceTopicId: (topicId) => set({ selectedVoiceTopicId: topicId }),
  activeLearningContext: null,
  setActiveLearningContext: (ctx) =>
    set({
      activeLearningContext: ctx,
      selectedVoiceTopicId: ctx?.topicId ?? null,
    }),
  failedUploads: [],
  addFailedUpload: (item) =>
    set((state) => ({
      failedUploads: [
        item,
        ...state.failedUploads.filter((existing) => existing.localId !== item.localId),
      ],
    })),
  removeFailedUpload: (localId) =>
    set((state) => ({
      failedUploads: state.failedUploads.filter((existing) => existing.localId !== localId),
    })),
  clearFailedUploads: () => set({ failedUploads: [] }),
}));
