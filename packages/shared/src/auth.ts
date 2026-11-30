export type UserRole = 'institution_admin' | 'faculty' | 'student';

export type MembershipStatus = 'active' | 'invited' | 'suspended';

export type LanguagePreference = 'en' | 'hi' | 'hi-en';

export type Permission =
  | 'institution:manage'
  | 'course:create'
  | 'course:update'
  | 'course:publish'
  | 'course:enroll_manage'
  | 'course:view_published'
  | 'curriculum:edit'
  | 'curriculum:publish'
  | 'document:upload_institutional'
  | 'document:upload_supplementary'
  | 'document:read_institutional'
  | 'voice_session:run'
  | 'mastery:read_self'
  | 'analytics:read_cohort'
  | 'analytics:read_student_identified';

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  institution_admin: [
    'institution:manage',
    'course:create',
    'course:update',
    'course:publish',
    'course:enroll_manage',
    'course:view_published',
    'curriculum:edit',
    'curriculum:publish',
    'document:upload_institutional',
    'document:read_institutional',
    'analytics:read_cohort',
  ],
  faculty: [
    'course:create',
    'course:update',
    'course:publish',
    'course:enroll_manage',
    'course:view_published',
    'curriculum:edit',
    'curriculum:publish',
    'document:upload_institutional',
    'document:read_institutional',
    'analytics:read_cohort',
  ],
  student: [
    'course:view_published',
    'document:upload_supplementary',
    'document:read_institutional',
    'voice_session:run',
    'mastery:read_self',
  ],
};

export function hasPermission(role: UserRole | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}

export interface AuthContext {
  userId: string;
  email: string;
  fullName: string | null;
  activeInstitutionId: string | null;
  role: UserRole | null;
  membershipStatus: MembershipStatus | null;
}
