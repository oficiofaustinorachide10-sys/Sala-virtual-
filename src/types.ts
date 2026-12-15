export interface Profile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  phone: string | null;
  bio: string | null;
  locale: string;
  globalRole: 'superadmin' | 'user' | string;
  teacherVerified: boolean;
  darkMode: boolean;
  emailNotifications: boolean;
  isSuspended: boolean;
}

export interface Membership {
  id: number;
  institutionId: number;
  role: 'institution_admin' | 'director' | 'teacher' | 'trainer' | 'student' | 'guardian' | string;
  status: 'active' | 'pending' | 'suspended' | string;
  institutionName: string;
  institutionType: string;
  institutionStatus: string;
  institutionPlan: string;
  province: string;
  city: string;
}

export interface Institution {
  id: number;
  name: string;
  slug: string;
  type: string;
  province: string;
  city: string;
  country: string;
  description: string | null;
  status: string;
  plan: string;
  ownerId?: number;
}

export interface Course {
  id: number;
  institutionId: number;
  institutionName?: string;
  code: string;
  title: string;
  description: string;
  level: string;
  durationHours: number;
  instructorId: number;
  instructorName?: string;
  isPublic: boolean;
  isFreeCourse: boolean;
  status: string;
}

export interface ClassGroup {
  id: number;
  institutionId: number;
  courseId: number;
  courseTitle?: string;
  name: string;
  academicYear: string;
  gradeLevel: string;
  shift: string;
  capacity: number;
}

export interface Subject {
  id: number;
  institutionId: number;
  courseId: number;
  courseTitle?: string;
  classId: number | null;
  teacherId: number;
  teacherName?: string;
  name: string;
  code: string;
  description: string | null;
  isTechnology?: boolean;
  syllabusUnits: string[];
}

export interface ClassroomSlide {
  id: string;
  title: string;
  content?: string;
  imageData?: string;
  mimeType?: string;
}

export interface ClassroomAttendanceEntry {
  studentId: number;
  fullName: string;
  email?: string;
  status: 'present' | 'absent' | string;
  presenceConfirmed: boolean;
  activeSeconds: number;
  durationMinutes: number;
  leaveCount: number;
  blockedForSession: boolean;
}

export interface Classroom {
  id: number;
  institutionId: number;
  subjectId: number;
  subjectName?: string;
  subjectIsTechnology?: boolean;
  classId: number | null;
  hostId: number;
  hostName?: string;
  title: string;
  description: string | null;
  roomCode: string;
  scheduledDate: string;
  startTime: string;
  durationMinutes: number;
  modality: 'video' | 'audio' | 'presentation' | string;
  visibility: string;
  requiresApproval: boolean;
  status: 'scheduled' | 'live' | 'ended' | string;
  isLocked: boolean;
  recordingConsent: boolean;
  allowStudentDraw: boolean;
  slides?: ClassroomSlide[];
  activeSlideIndex?: number;
}

export interface Assignment {
  id: number;
  institutionId: number;
  subjectId: number;
  subjectName?: string;
  teacherId: number;
  teacherName?: string;
  title: string;
  instructions: string;
  dueDate: string;
  maxScore: number;
  isGroupWork: boolean;
}

export interface Submission {
  id: number;
  assignmentId: number;
  studentId: number;
  studentName?: string;
  groupMembers: string | null;
  contentText: string;
  fileName: string | null;
  score: number | null;
  feedback: string | null;
  status: string;
  submittedAt: string;
}

export interface Examination {
  id: number;
  institutionId: number;
  subjectId: number;
  subjectName?: string;
  teacherId: number;
  teacherName?: string;
  title: string;
  description: string | null;
  durationMinutes: number;
  openAt: string;
  closeAt: string;
  maxAttempts: number;
  totalPoints: number;
  isPublished: boolean;
  resultsPublished: boolean;
}

export interface GradeRecord {
  id: number;
  institutionId: number;
  subjectId: number;
  subjectName?: string;
  studentId: number;
  studentName?: string;
  title: string;
  category: string;
  score: number;
  maxScore: number;
  weight: number;
  notes: string | null;
  published: boolean;
  createdAt: string;
}

export interface AttendanceRecord {
  id: number;
  subjectId: number;
  subjectName?: string;
  studentId?: number;
  studentName?: string;
  date: string;
  status: 'present' | 'absent' | 'late' | 'justified' | string;
  durationMinutes: number;
  justification: string | null;
}

export interface CertificateRecord {
  id: number;
  institutionId: number;
  courseId: number;
  studentId: number;
  participantName: string;
  courseTitle: string;
  workloadHours: number;
  institutionName: string;
  validationCode: string;
  templateStyle: string;
  revoked: boolean;
  issuedAt: string;
  qrDataUrl?: string;
}

export interface LibraryResource {
  id: number;
  institutionId: number | null;
  title: string;
  author: string;
  category: string;
  description: string;
  license: string;
  fileName: string | null;
  contentText: string | null;
  isPublic: boolean;
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  body: string;
  linkTarget: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface AiConversation {
  id: number;
  mode: 'student_tutor' | 'teacher_planner' | string;
  subjectContext: string;
  educationLevel: string;
  title: string;
  messages: Array<{ role: 'user' | 'model'; text: string; createdAt: string }>;
  updatedAt: string;
}

export type NavSection =
  | 'inicio'
  | 'salas'
  | 'cursos'
  | 'disciplinas'
  | 'turmas'
  | 'biblioteca'
  | 'avaliacoes'
  | 'trabalhos'
  | 'calendario'
  | 'mensagens'
  | 'ia'
  | 'relatorios'
  | 'certificados'
  | 'encarregados'
  | 'instituicao'
  | 'superadmin'
  | 'definicoes'
  | 'ajuda';
