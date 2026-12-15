import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const profiles = pgTable('profiles', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull(),
  avatarUrl: text('avatar_url'),
  phone: text('phone'),
  bio: text('bio'),
  locale: text('locale').notNull().default('pt-MZ'),
  globalRole: text('global_role').notNull().default('user'), // 'superadmin' | 'user'
  teacherVerified: boolean('teacher_verified').notNull().default(false),
  darkMode: boolean('dark_mode').notNull().default(false),
  emailNotifications: boolean('email_notifications').notNull().default(true),
  isSuspended: boolean('is_suspended').notNull().default(false),
  suspensionReason: text('suspension_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const institutions = pgTable('institutions', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  type: text('type').notNull().default('secondary'), // primary | secondary | university | institute | training_center | tutoring_center | independent
  province: text('province').notNull().default('Maputo'),
  city: text('city').notNull().default('Maputo'),
  country: text('country').notNull().default('Moçambique'),
  description: text('description'),
  logoUrl: text('logo_url'),
  status: text('status').notNull().default('pending'), // pending | approved | suspended
  suspensionReason: text('suspension_reason'),
  plan: text('plan').notNull().default('free'), // free | premium | institutional | training | custom
  ownerId: integer('owner_id')
    .references(() => profiles.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const institutionSettings = pgTable('institution_settings', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull()
    .unique(),
  gradingScaleMax: integer('grading_scale_max').notNull().default(20), // Mozambican 0-20 scale by default
  passingGrade: doublePrecision('passing_grade').notNull().default(10),
  maxStorageMb: integer('max_storage_mb').notNull().default(2048),
  maxUsers: integer('max_users').notNull().default(500),
  maxClassrooms: integer('max_classrooms').notNull().default(50),
  allowPublicCourses: boolean('allow_public_courses').notNull().default(true),
  requireGuardianForMinors: boolean('require_guardian_for_minors').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const memberships = pgTable(
  'memberships',
  {
    id: serial('id').primaryKey(),
    profileId: integer('profile_id')
      .references(() => profiles.id)
      .notNull(),
    institutionId: integer('institution_id')
      .references(() => institutions.id)
      .notNull(),
    role: text('role').notNull().default('student'), // institution_admin | director | teacher | trainer | student | guardian
    status: text('status').notNull().default('pending'), // active | pending | suspended
    verifiedBy: integer('verified_by').references(() => profiles.id),
    verifiedAt: timestamp('verified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('memberships_profile_institution_idx').on(
      table.profileId,
      table.institutionId,
    ),
  ],
);

export const courses = pgTable('courses', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  code: text('code').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  level: text('level').notNull().default('Ensino Secundário'),
  durationHours: integer('duration_hours').notNull().default(60),
  instructorId: integer('instructor_id')
    .references(() => profiles.id)
    .notNull(),
  isPublic: boolean('is_public').notNull().default(true),
  isFreeCourse: boolean('is_free_course').notNull().default(false),
  status: text('status').notNull().default('active'), // draft | active | archived
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const classes = pgTable('classes', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  courseId: integer('course_id')
    .references(() => courses.id)
    .notNull(),
  name: text('name').notNull(),
  academicYear: text('academic_year').notNull().default('2026'),
  gradeLevel: text('grade_level').notNull().default('10.ª Classe'),
  shift: text('shift').notNull().default('Manhã'),
  capacity: integer('capacity').notNull().default(40),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const subjects = pgTable('subjects', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  courseId: integer('course_id')
    .references(() => courses.id)
    .notNull(),
  classId: integer('class_id').references(() => classes.id),
  teacherId: integer('teacher_id')
    .references(() => profiles.id)
    .notNull(),
  name: text('name').notNull(),
  code: text('code').notNull(),
  description: text('description'),
  isTechnology: boolean('is_technology').notNull().default(false),
  syllabusUnits: jsonb('syllabus_units').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const enrollments = pgTable(
  'enrollments',
  {
    id: serial('id').primaryKey(),
    institutionId: integer('institution_id')
      .references(() => institutions.id)
      .notNull(),
    studentId: integer('student_id')
      .references(() => profiles.id)
      .notNull(),
    classId: integer('class_id').references(() => classes.id),
    courseId: integer('course_id')
      .references(() => courses.id)
      .notNull(),
    status: text('status').notNull().default('active'), // active | completed | dropped
    enrolledAt: timestamp('enrolled_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('enrollments_student_course_idx').on(
      table.studentId,
      table.courseId,
    ),
  ],
);

export const classrooms = pgTable('classrooms', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id)
    .notNull(),
  classId: integer('class_id').references(() => classes.id),
  hostId: integer('host_id')
    .references(() => profiles.id)
    .notNull(),
  title: text('title').notNull(),
  description: text('description'),
  roomCode: text('room_code').notNull().unique(),
  scheduledDate: text('scheduled_date').notNull(),
  startTime: text('start_time').notNull(),
  durationMinutes: integer('duration_minutes').notNull().default(60),
  modality: text('modality').notNull().default('video'), // video | audio | presentation
  visibility: text('visibility').notNull().default('class'), // class | institution | public
  requiresApproval: boolean('requires_approval').notNull().default(false),
  status: text('status').notNull().default('scheduled'), // scheduled | live | ended
  isLocked: boolean('is_locked').notNull().default(false),
  recordingConsent: boolean('recording_consent').notNull().default(false),
  allowStudentDraw: boolean('allow_student_draw').notNull().default(false),
  slides: jsonb('slides')
    .$type<Array<{ id: string; title: string; content?: string; imageData?: string; mimeType?: string }>>()
    .notNull()
    .default([]),
  activeSlideIndex: integer('active_slide_index').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const classroomParticipants = pgTable(
  'classroom_participants',
  {
    id: serial('id').primaryKey(),
    classroomId: integer('classroom_id')
      .references(() => classrooms.id)
      .notNull(),
    profileId: integer('profile_id')
      .references(() => profiles.id)
      .notNull(),
    role: text('role').notNull().default('student'),
    status: text('status').notNull().default('admitted'), // waiting | admitted | removed | left
    isMuted: boolean('is_muted').notNull().default(false),
    handRaised: boolean('hand_raised').notNull().default(false),
    leaveCount: integer('leave_count').notNull().default(0),
    blockedForSession: boolean('blocked_for_session').notNull().default(false),
    presenceConfirmed: boolean('presence_confirmed').notNull().default(false),
    activeSeconds: integer('active_seconds').notNull().default(0),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
    leftAt: timestamp('left_at'),
  },
  (table) => [
    uniqueIndex('classroom_participant_idx').on(
      table.classroomId,
      table.profileId,
    ),
  ],
);

export const classroomPolls = pgTable('classroom_polls', {
  id: serial('id').primaryKey(),
  classroomId: integer('classroom_id')
    .references(() => classrooms.id)
    .notNull(),
  createdBy: integer('created_by')
    .references(() => profiles.id)
    .notNull(),
  question: text('question').notNull(),
  options: jsonb('options').$type<string[]>().notNull(),
  votes: jsonb('votes').$type<Record<string, number>>().notNull().default({}),
  isOpen: boolean('is_open').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const classroomWhiteboards = pgTable('classroom_whiteboards', {
  id: serial('id').primaryKey(),
  classroomId: integer('classroom_id')
    .references(() => classrooms.id)
    .notNull()
    .unique(),
  elements: jsonb('elements').$type<Array<Record<string, unknown>>>().notNull().default([]),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const lessons = pgTable('lessons', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id)
    .notNull(),
  unitTitle: text('unit_title').notNull().default('Unidade 1'),
  title: text('title').notNull(),
  summary: text('summary'),
  orderIndex: integer('order_index').notNull().default(1),
  scheduledAt: text('scheduled_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const documents = pgTable('documents', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  subjectId: integer('subject_id').references(() => subjects.id),
  classroomId: integer('classroom_id').references(() => classrooms.id),
  uploaderId: integer('uploader_id')
    .references(() => profiles.id)
    .notNull(),
  title: text('title').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  fileSize: integer('file_size').notNull().default(0),
  contentData: text('content_data'), // base64 or text content for integrated viewer (bounded)
  license: text('license').notNull().default('Uso Educativo Institucional'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const assignments = pgTable('assignments', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id)
    .notNull(),
  teacherId: integer('teacher_id')
    .references(() => profiles.id)
    .notNull(),
  title: text('title').notNull(),
  instructions: text('instructions').notNull(),
  dueDate: text('due_date').notNull(),
  maxScore: doublePrecision('max_score').notNull().default(20),
  isGroupWork: boolean('is_group_work').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const submissions = pgTable('submissions', {
  id: serial('id').primaryKey(),
  assignmentId: integer('assignment_id')
    .references(() => assignments.id)
    .notNull(),
  studentId: integer('student_id')
    .references(() => profiles.id)
    .notNull(),
  groupMembers: text('group_members'),
  contentText: text('content_text').notNull(),
  fileName: text('file_name'),
  fileData: text('file_data'),
  score: doublePrecision('score'),
  feedback: text('feedback'),
  status: text('status').notNull().default('submitted'), // submitted | graded | returned
  submittedAt: timestamp('submitted_at').defaultNow().notNull(),
  gradedAt: timestamp('graded_at'),
});

export const examinations = pgTable('examinations', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id)
    .notNull(),
  teacherId: integer('teacher_id')
    .references(() => profiles.id)
    .notNull(),
  title: text('title').notNull(),
  description: text('description'),
  durationMinutes: integer('duration_minutes').notNull().default(45),
  openAt: text('open_at').notNull(),
  closeAt: text('close_at').notNull(),
  maxAttempts: integer('max_attempts').notNull().default(1),
  totalPoints: doublePrecision('total_points').notNull().default(20),
  isPublished: boolean('is_published').notNull().default(true),
  resultsPublished: boolean('results_published').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const questions = pgTable('questions', {
  id: serial('id').primaryKey(),
  examinationId: integer('examination_id')
    .references(() => examinations.id)
    .notNull(),
  questionType: text('question_type').notNull().default('multiple_choice'), // multiple_choice | true_false | short_answer | essay | matching | fill_blank | ordering | file_response
  prompt: text('prompt').notNull(),
  options: jsonb('options').$type<string[]>().notNull().default([]),
  correctAnswer: text('correct_answer').notNull().default(''),
  points: doublePrecision('points').notNull().default(2),
  orderIndex: integer('order_index').notNull().default(1),
});

export const examAttempts = pgTable('exam_attempts', {
  id: serial('id').primaryKey(),
  examinationId: integer('examination_id')
    .references(() => examinations.id)
    .notNull(),
  studentId: integer('student_id')
    .references(() => profiles.id)
    .notNull(),
  answers: jsonb('answers').$type<Record<string, string>>().notNull().default({}),
  autoScore: doublePrecision('auto_score').notNull().default(0),
  manualScore: doublePrecision('manual_score').notNull().default(0),
  totalScore: doublePrecision('total_score').notNull().default(0),
  teacherNotes: text('teacher_notes'),
  status: text('status').notNull().default('submitted'), // in_progress | submitted | graded
  startedAt: timestamp('started_at').defaultNow().notNull(),
  submittedAt: timestamp('submitted_at').defaultNow(),
});

export const grades = pgTable('grades', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id)
    .notNull(),
  studentId: integer('student_id')
    .references(() => profiles.id)
    .notNull(),
  teacherId: integer('teacher_id')
    .references(() => profiles.id)
    .notNull(),
  title: text('title').notNull(),
  category: text('category').notNull().default('exam'), // exam | assignment | participation | project
  score: doublePrecision('score').notNull(),
  maxScore: doublePrecision('max_score').notNull().default(20),
  weight: doublePrecision('weight').notNull().default(1),
  notes: text('notes'),
  published: boolean('published').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const attendance = pgTable('attendance', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  subjectId: integer('subject_id')
    .references(() => subjects.id)
    .notNull(),
  classroomId: integer('classroom_id').references(() => classrooms.id),
  studentId: integer('student_id')
    .references(() => profiles.id)
    .notNull(),
  recordedBy: integer('recorded_by')
    .references(() => profiles.id)
    .notNull(),
  date: text('date').notNull(),
  status: text('status').notNull().default('present'), // present | absent | late | justified
  durationMinutes: integer('duration_minutes').notNull().default(60),
  justification: text('justification'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const conversations = pgTable('conversations', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  subjectId: integer('subject_id').references(() => subjects.id),
  title: text('title').notNull(),
  type: text('type').notNull().default('forum'), // private | group | forum | announcement
  createdBy: integer('created_by')
    .references(() => profiles.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const messages = pgTable('messages', {
  id: serial('id').primaryKey(),
  conversationId: integer('conversation_id').references(() => conversations.id),
  classroomId: integer('classroom_id').references(() => classrooms.id),
  senderId: integer('sender_id')
    .references(() => profiles.id)
    .notNull(),
  content: text('content').notNull(),
  attachmentName: text('attachment_name'),
  flaggedAbuse: boolean('flagged_abuse').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  profileId: integer('profile_id')
    .references(() => profiles.id)
    .notNull(),
  institutionId: integer('institution_id').references(() => institutions.id),
  type: text('type').notNull().default('system'),
  title: text('title').notNull(),
  body: text('body').notNull(),
  linkTarget: text('link_target'),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const certificates = pgTable('certificates', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  courseId: integer('course_id')
    .references(() => courses.id)
    .notNull(),
  studentId: integer('student_id')
    .references(() => profiles.id)
    .notNull(),
  issuedBy: integer('issued_by')
    .references(() => profiles.id)
    .notNull(),
  participantName: text('participant_name').notNull(),
  courseTitle: text('course_title').notNull(),
  workloadHours: integer('workload_hours').notNull().default(60),
  institutionName: text('institution_name').notNull(),
  validationCode: text('validation_code').notNull().unique(),
  templateStyle: text('template_style').notNull().default('classic_navy'),
  revoked: boolean('revoked').notNull().default(false),
  issuedAt: timestamp('issued_at').defaultNow().notNull(),
});

export const studentGuardians = pgTable('student_guardians', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id')
    .references(() => institutions.id)
    .notNull(),
  guardianId: integer('guardian_id')
    .references(() => profiles.id)
    .notNull(),
  studentId: integer('student_id')
    .references(() => profiles.id)
    .notNull(),
  relationship: text('relationship').notNull().default('Encarregado de Educação'),
  status: text('status').notNull().default('pending'), // pending | verified | rejected
  verifiedBy: integer('verified_by').references(() => profiles.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const libraryResources = pgTable('library_resources', {
  id: serial('id').primaryKey(),
  institutionId: integer('institution_id').references(() => institutions.id),
  subjectId: integer('subject_id').references(() => subjects.id),
  uploaderId: integer('uploader_id')
    .references(() => profiles.id)
    .notNull(),
  title: text('title').notNull(),
  author: text('author').notNull(),
  category: text('category').notNull().default('book'), // book | manual | article | magazine | document | video | presentation | study_material
  description: text('description').notNull(),
  license: text('license').notNull().default('Domínio Educativo / CC-BY'),
  fileName: text('file_name'),
  contentText: text('content_text'),
  isPublic: boolean('is_public').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const libraryFavorites = pgTable(
  'library_favorites',
  {
    id: serial('id').primaryKey(),
    profileId: integer('profile_id')
      .references(() => profiles.id)
      .notNull(),
    resourceId: integer('resource_id')
      .references(() => libraryResources.id)
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('library_favorite_idx').on(table.profileId, table.resourceId),
  ],
);

export const aiConversations = pgTable('ai_conversations', {
  id: serial('id').primaryKey(),
  profileId: integer('profile_id')
    .references(() => profiles.id)
    .notNull(),
  institutionId: integer('institution_id').references(() => institutions.id),
  mode: text('mode').notNull().default('student_tutor'), // student_tutor | teacher_planner
  subjectContext: text('subject_context').notNull().default('Geral'),
  educationLevel: text('education_level').notNull().default('Ensino Secundário'),
  title: text('title').notNull().default('Nova Sessão de Estudo'),
  messages: jsonb('messages')
    .$type<Array<{ role: 'user' | 'model'; text: string; createdAt: string }>>()
    .notNull()
    .default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorId: integer('actor_id').references(() => profiles.id),
  institutionId: integer('institution_id').references(() => institutions.id),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id'),
  details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const contactLeads = pgTable('contact_leads', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  institutionName: text('institution_name'),
  roleInterest: text('role_interest').notNull().default('Instituição'),
  message: text('message').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
