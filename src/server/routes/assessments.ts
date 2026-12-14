import { Router } from 'express';
import { eq, and, desc, sql } from 'drizzle-orm';
import crypto from 'crypto';
import QRCode from 'qrcode';
import { db } from '../../db/index.ts';
import {
  profiles,
  institutions,
  institutionSettings,
  memberships,
  courses,
  classes,
  subjects,
  enrollments,
  assignments,
  submissions,
  examinations,
  questions,
  examAttempts,
  grades,
  attendance,
  conversations,
  messages,
  notifications,
  certificates,
  studentGuardians,
  libraryResources,
  libraryFavorites,
  aiConversations,
  auditLogs,
  classrooms,
  classroomWhiteboards,
} from '../../db/schema.ts';
import {
  requireAuth,
  hasInstitutionPermission,
  type AuthRequest,
} from '../../middleware/auth.ts';
import { generateEducationalResponse } from '../../lib/gemini.ts';
import { pushNotificationToUser } from '../realtime.ts';

export const assessmentsRouter = Router();
assessmentsRouter.use(requireAuth);

const ABUSE_TERMS = ['idiota', 'estupido', 'estúpido', 'imbecil', 'ofensa_grave'];

// Assignments (Trabalhos)
assessmentsRouter.get('/assignments', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const institutionId = req.query.institutionId ? Number(req.query.institutionId) : null;
    const rows = institutionId
      ? await db
          .select({
            id: assignments.id,
            institutionId: assignments.institutionId,
            subjectId: assignments.subjectId,
            subjectName: subjects.name,
            teacherId: assignments.teacherId,
            teacherName: profiles.fullName,
            title: assignments.title,
            instructions: assignments.instructions,
            dueDate: assignments.dueDate,
            maxScore: assignments.maxScore,
            isGroupWork: assignments.isGroupWork,
            createdAt: assignments.createdAt,
          })
          .from(assignments)
          .innerJoin(subjects, eq(assignments.subjectId, subjects.id))
          .innerJoin(profiles, eq(assignments.teacherId, profiles.id))
          .where(eq(assignments.institutionId, institutionId))
          .orderBy(desc(assignments.createdAt))
      : await db
          .select({
            id: assignments.id,
            institutionId: assignments.institutionId,
            subjectId: assignments.subjectId,
            subjectName: subjects.name,
            teacherId: assignments.teacherId,
            teacherName: profiles.fullName,
            title: assignments.title,
            instructions: assignments.instructions,
            dueDate: assignments.dueDate,
            maxScore: assignments.maxScore,
            isGroupWork: assignments.isGroupWork,
            createdAt: assignments.createdAt,
          })
          .from(assignments)
          .innerJoin(subjects, eq(assignments.subjectId, subjects.id))
          .innerJoin(profiles, eq(assignments.teacherId, profiles.id))
          .orderBy(desc(assignments.createdAt))
          .limit(40);

    const mySubmissions = await db
      .select()
      .from(submissions)
      .where(eq(submissions.studentId, profile.id));

    res.json({ assignments: rows, mySubmissions });
  } catch (error) {
    console.error('Error loading assignments:', error);
    res.status(500).json({ error: 'Erro ao carregar trabalhos.' });
  }
});

assessmentsRouter.post('/assignments', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { institutionId, subjectId, title, instructions, dueDate, maxScore, isGroupWork } =
      req.body as Record<string, unknown>;
    const instId = Number(institutionId);
    const subId = Number(subjectId);

    const allowed = await hasInstitutionPermission(profile, instId, [
      'institution_admin',
      'director',
      'teacher',
      'trainer',
    ]);
    if (!allowed) {
      res.status(403).json({ error: 'Apenas docentes podem publicar trabalhos.' });
      return;
    }

    if (!Number.isInteger(subId) || typeof title !== 'string' || !title.trim()) {
      res.status(400).json({ error: 'Disciplina e título do trabalho são obrigatórios.' });
      return;
    }

    const [created] = await db
      .insert(assignments)
      .values({
        institutionId: instId,
        subjectId: subId,
        teacherId: profile.id,
        title: title.trim().slice(0, 140),
        instructions: (typeof instructions === 'string' && instructions.trim()) || 'Seguir o enunciado da aula.',
        dueDate: (typeof dueDate === 'string' && dueDate) || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        maxScore: typeof maxScore === 'number' && maxScore > 0 ? maxScore : 20,
        isGroupWork: Boolean(isGroupWork),
      })
      .returning();

    res.status(201).json({ assignment: created });
  } catch (error) {
    console.error('Error creating assignment:', error);
    res.status(500).json({ error: 'Erro ao publicar trabalho.' });
  }
});

assessmentsRouter.get('/assignments/:id/submissions', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const assignmentId = Number(req.params.id);
    const [asg] = await db.select().from(assignments).where(eq(assignments.id, assignmentId));
    if (!asg) {
      res.status(404).json({ error: 'Trabalho não encontrado.' });
      return;
    }

    const isStaff = await hasInstitutionPermission(profile, asg.institutionId, [
      'institution_admin',
      'director',
      'teacher',
      'trainer',
    ]);

    const rows = await db
      .select({
        id: submissions.id,
        assignmentId: submissions.assignmentId,
        studentId: submissions.studentId,
        studentName: profiles.fullName,
        groupMembers: submissions.groupMembers,
        contentText: submissions.contentText,
        fileName: submissions.fileName,
        score: submissions.score,
        feedback: submissions.feedback,
        status: submissions.status,
        submittedAt: submissions.submittedAt,
        gradedAt: submissions.gradedAt,
      })
      .from(submissions)
      .innerJoin(profiles, eq(submissions.studentId, profiles.id))
      .where(
        isStaff
          ? eq(submissions.assignmentId, assignmentId)
          : and(eq(submissions.assignmentId, assignmentId), eq(submissions.studentId, profile.id)),
      );

    res.json({ submissions: rows });
  } catch (error) {
    console.error('Error loading submissions:', error);
    res.status(500).json({ error: 'Erro ao carregar entregas.' });
  }
});

assessmentsRouter.post('/assignments/:id/submit', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const assignmentId = Number(req.params.id);
    const { contentText, groupMembers, fileName, fileData } = req.body as Record<string, unknown>;
    if (typeof contentText !== 'string' || !contentText.trim()) {
      res.status(400).json({ error: 'Introduza o conteúdo da sua entrega.' });
      return;
    }

    const [created] = await db
      .insert(submissions)
      .values({
        assignmentId,
        studentId: profile.id,
        groupMembers: typeof groupMembers === 'string' ? groupMembers.trim().slice(0, 240) : null,
        contentText: contentText.trim().slice(0, 8000),
        fileName: typeof fileName === 'string' ? fileName.trim().slice(0, 140) : null,
        fileData: typeof fileData === 'string' ? fileData.slice(0, 800000) : null,
        status: 'submitted',
      })
      .returning();

    res.status(201).json({ submission: created });
  } catch (error) {
    console.error('Error submitting assignment:', error);
    res.status(500).json({ error: 'Erro ao entregar trabalho.' });
  }
});

assessmentsRouter.patch('/submissions/:id/grade', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const submissionId = Number(req.params.id);
    const [sub] = await db.select().from(submissions).where(eq(submissions.id, submissionId));
    if (!sub) {
      res.status(404).json({ error: 'Entrega não encontrada.' });
      return;
    }
    const [asg] = await db.select().from(assignments).where(eq(assignments.id, sub.assignmentId));
    if (!asg) {
      res.status(404).json({ error: 'Trabalho associado não encontrado.' });
      return;
    }

    const allowed = await hasInstitutionPermission(profile, asg.institutionId, [
      'institution_admin',
      'director',
      'teacher',
      'trainer',
    ]);
    if (!allowed) {
      res.status(403).json({ error: 'Sem permissão para corrigir entregas.' });
      return;
    }

    const { score, feedback, status } = req.body as Record<string, unknown>;
    const numericScore = Number(score);
    if (Number.isNaN(numericScore) || numericScore < 0 || numericScore > asg.maxScore) {
      res.status(400).json({ error: `A nota deve situar-se entre 0 e ${asg.maxScore}.` });
      return;
    }

    const nextStatus = status === 'returned' ? 'returned' : 'graded';
    const [updated] = await db
      .update(submissions)
      .set({
        score: numericScore,
        feedback: typeof feedback === 'string' ? feedback.trim().slice(0, 1500) : null,
        status: nextStatus,
        gradedAt: new Date(),
      })
      .where(eq(submissions.id, submissionId))
      .returning();

    // Sync into grades ledger
    await db.insert(grades).values({
      institutionId: asg.institutionId,
      subjectId: asg.subjectId,
      studentId: sub.studentId,
      teacherId: profile.id,
      title: asg.title,
      category: 'assignment',
      score: numericScore,
      maxScore: asg.maxScore,
      weight: 1,
      notes: typeof feedback === 'string' ? feedback.trim().slice(0, 300) : null,
      published: true,
    });

    const [notif] = await db
      .insert(notifications)
      .values({
        profileId: sub.studentId,
        institutionId: asg.institutionId,
        type: 'grade',
        title: 'Trabalho corrigido',
        body: `A sua entrega em "${asg.title}" foi avaliada com ${numericScore}/${asg.maxScore}.`,
        linkTarget: 'assignments',
      })
      .returning();
    pushNotificationToUser(sub.studentId, notif);

    res.json({ submission: updated });
  } catch (error) {
    console.error('Error grading submission:', error);
    res.status(500).json({ error: 'Erro ao registar correcção.' });
  }
});

// Examinations (Avaliações Digitais)
assessmentsRouter.get('/exams', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const institutionId = req.query.institutionId ? Number(req.query.institutionId) : null;
    const examRows = institutionId
      ? await db
          .select({
            id: examinations.id,
            institutionId: examinations.institutionId,
            subjectId: examinations.subjectId,
            subjectName: subjects.name,
            teacherId: examinations.teacherId,
            teacherName: profiles.fullName,
            title: examinations.title,
            description: examinations.description,
            durationMinutes: examinations.durationMinutes,
            openAt: examinations.openAt,
            closeAt: examinations.closeAt,
            maxAttempts: examinations.maxAttempts,
            totalPoints: examinations.totalPoints,
            isPublished: examinations.isPublished,
            resultsPublished: examinations.resultsPublished,
          })
          .from(examinations)
          .innerJoin(subjects, eq(examinations.subjectId, subjects.id))
          .innerJoin(profiles, eq(examinations.teacherId, profiles.id))
          .where(eq(examinations.institutionId, institutionId))
          .orderBy(desc(examinations.createdAt))
      : await db
          .select({
            id: examinations.id,
            institutionId: examinations.institutionId,
            subjectId: examinations.subjectId,
            subjectName: subjects.name,
            teacherId: examinations.teacherId,
            teacherName: profiles.fullName,
            title: examinations.title,
            description: examinations.description,
            durationMinutes: examinations.durationMinutes,
            openAt: examinations.openAt,
            closeAt: examinations.closeAt,
            maxAttempts: examinations.maxAttempts,
            totalPoints: examinations.totalPoints,
            isPublished: examinations.isPublished,
            resultsPublished: examinations.resultsPublished,
          })
          .from(examinations)
          .innerJoin(subjects, eq(examinations.subjectId, subjects.id))
          .innerJoin(profiles, eq(examinations.teacherId, profiles.id))
          .orderBy(desc(examinations.createdAt))
          .limit(40);

    const attempts = await db
      .select()
      .from(examAttempts)
      .where(eq(examAttempts.studentId, profile.id));

    res.json({ exams: examRows, myAttempts: attempts });
  } catch (error) {
    console.error('Error loading exams:', error);
    res.status(500).json({ error: 'Erro ao carregar avaliações.' });
  }
});

assessmentsRouter.get('/exams/:id', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const examId = Number(req.params.id);
    const [exam] = await db.select().from(examinations).where(eq(examinations.id, examId));
    if (!exam) {
      res.status(404).json({ error: 'Avaliação não encontrada.' });
      return;
    }

    const isStaff = await hasInstitutionPermission(profile, exam.institutionId, [
      'institution_admin',
      'director',
      'teacher',
      'trainer',
    ]);

    const qRows = await db
      .select()
      .from(questions)
      .where(eq(questions.examinationId, examId))
      .orderBy(questions.orderIndex);

    // Strip answer key for students before results are published
    const safeQuestions = isStaff
      ? qRows
      : qRows.map((q) => ({ ...q, correctAnswer: exam.resultsPublished ? q.correctAnswer : '' }));

    const attempts = isStaff
      ? await db
          .select({
            id: examAttempts.id,
            examinationId: examAttempts.examinationId,
            studentId: examAttempts.studentId,
            studentName: profiles.fullName,
            answers: examAttempts.answers,
            autoScore: examAttempts.autoScore,
            manualScore: examAttempts.manualScore,
            totalScore: examAttempts.totalScore,
            teacherNotes: examAttempts.teacherNotes,
            status: examAttempts.status,
            submittedAt: examAttempts.submittedAt,
          })
          .from(examAttempts)
          .innerJoin(profiles, eq(examAttempts.studentId, profiles.id))
          .where(eq(examAttempts.examinationId, examId))
      : await db
          .select()
          .from(examAttempts)
          .where(and(eq(examAttempts.examinationId, examId), eq(examAttempts.studentId, profile.id)));

    res.json({ exam, questions: safeQuestions, attempts });
  } catch (error) {
    console.error('Error loading exam details:', error);
    res.status(500).json({ error: 'Erro ao carregar detalhes da avaliação.' });
  }
});

assessmentsRouter.post('/exams', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const {
      institutionId,
      subjectId,
      title,
      description,
      durationMinutes,
      openAt,
      closeAt,
      maxAttempts,
      questionList,
    } = req.body as Record<string, unknown>;

    const instId = Number(institutionId);
    const subId = Number(subjectId);
    const allowed = await hasInstitutionPermission(profile, instId, [
      'institution_admin',
      'director',
      'teacher',
      'trainer',
    ]);
    if (!allowed) {
      res.status(403).json({ error: 'Apenas docentes podem criar avaliações.' });
      return;
    }

    if (!Number.isInteger(subId) || typeof title !== 'string' || !title.trim()) {
      res.status(400).json({ error: 'Disciplina e título são obrigatórios.' });
      return;
    }

    const parsedQuestions = Array.isArray(questionList) ? questionList : [];
    const totalPoints =
      parsedQuestions.reduce((acc, q) => acc + (Number((q as Record<string, unknown>).points) || 2), 0) || 20;

    const [created] = await db
      .insert(examinations)
      .values({
        institutionId: instId,
        subjectId: subId,
        teacherId: profile.id,
        title: title.trim().slice(0, 140),
        description: typeof description === 'string' ? description.trim().slice(0, 1000) : null,
        durationMinutes: typeof durationMinutes === 'number' && durationMinutes > 0 ? durationMinutes : 45,
        openAt: (typeof openAt === 'string' && openAt) || new Date().toISOString().slice(0, 10),
        closeAt: (typeof closeAt === 'string' && closeAt) || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
        maxAttempts: typeof maxAttempts === 'number' && maxAttempts > 0 ? maxAttempts : 1,
        totalPoints,
        isPublished: true,
        resultsPublished: false,
      })
      .returning();

    for (let i = 0; i < parsedQuestions.length; i++) {
      const q = parsedQuestions[i] as Record<string, unknown>;
      await db.insert(questions).values({
        examinationId: created.id,
        questionType: String(q.questionType || 'multiple_choice'),
        prompt: String(q.prompt || '').trim(),
        options: Array.isArray(q.options) ? q.options.map(String) : [],
        correctAnswer: String(q.correctAnswer || '').trim(),
        points: Number(q.points) || 2,
        orderIndex: i + 1,
      });
    }

    res.status(201).json({ exam: created });
  } catch (error) {
    console.error('Error creating exam:', error);
    res.status(500).json({ error: 'Erro ao criar avaliação.' });
  }
});

assessmentsRouter.post('/exams/:id/attempt', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const examId = Number(req.params.id);
    const [exam] = await db.select().from(examinations).where(eq(examinations.id, examId));
    if (!exam) {
      res.status(404).json({ error: 'Avaliação não encontrada.' });
      return;
    }

    const existingAttempts = await db
      .select()
      .from(examAttempts)
      .where(and(eq(examAttempts.examinationId, examId), eq(examAttempts.studentId, profile.id)));

    if (existingAttempts.length >= exam.maxAttempts) {
      res.status(400).json({ error: 'Número máximo de tentativas atingido para esta avaliação.' });
      return;
    }

    const answers = ((req.body as Record<string, unknown>).answers || {}) as Record<string, string>;
    const qRows = await db.select().from(questions).where(eq(questions.examinationId, examId));

    let autoScore = 0;
    let needsManual = false;
    const objectiveTypes = ['multiple_choice', 'true_false', 'fill_blank', 'ordering', 'matching'];

    for (const q of qRows) {
      const given = (answers[String(q.id)] || '').trim().toLowerCase();
      const expected = q.correctAnswer.trim().toLowerCase();
      if (objectiveTypes.includes(q.questionType)) {
        if (expected && given === expected) {
          autoScore += q.points;
        }
      } else {
        needsManual = true;
      }
    }

    const [attempt] = await db
      .insert(examAttempts)
      .values({
        examinationId: examId,
        studentId: profile.id,
        answers,
        autoScore,
        manualScore: 0,
        totalScore: autoScore,
        status: needsManual ? 'submitted' : 'graded',
      })
      .returning();

    if (!needsManual) {
      await db.insert(grades).values({
        institutionId: exam.institutionId,
        subjectId: exam.subjectId,
        studentId: profile.id,
        teacherId: exam.teacherId,
        title: exam.title,
        category: 'exam',
        score: autoScore,
        maxScore: exam.totalPoints,
        weight: 1,
        published: exam.resultsPublished,
      });
    }

    res.status(201).json({ attempt });
  } catch (error) {
    console.error('Error submitting exam attempt:', error);
    res.status(500).json({ error: 'Erro ao submeter avaliação.' });
  }
});

assessmentsRouter.patch('/attempts/:id/grade', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const attemptId = Number(req.params.id);
    const [attempt] = await db.select().from(examAttempts).where(eq(examAttempts.id, attemptId));
    if (!attempt) {
      res.status(404).json({ error: 'Tentativa não encontrada.' });
      return;
    }
    const [exam] = await db.select().from(examinations).where(eq(examinations.id, attempt.examinationId));
    if (!exam) {
      res.status(404).json({ error: 'Avaliação não encontrada.' });
      return;
    }

    const allowed = await hasInstitutionPermission(profile, exam.institutionId, [
      'institution_admin',
      'director',
      'teacher',
      'trainer',
    ]);
    if (!allowed) {
      res.status(403).json({ error: 'Sem permissão para corrigir esta avaliação.' });
      return;
    }

    const { manualScore, teacherNotes, publishResults } = req.body as Record<string, unknown>;
    const manual = Number(manualScore) || 0;
    const total = Math.min(exam.totalPoints, attempt.autoScore + manual);

    const [updated] = await db
      .update(examAttempts)
      .set({
        manualScore: manual,
        totalScore: total,
        teacherNotes: typeof teacherNotes === 'string' ? teacherNotes.trim().slice(0, 1500) : null,
        status: 'graded',
      })
      .where(eq(examAttempts.id, attemptId))
      .returning();

    if (publishResults) {
      await db
        .update(examinations)
        .set({ resultsPublished: true })
        .where(eq(examinations.id, exam.id));
    }

    await db.insert(grades).values({
      institutionId: exam.institutionId,
      subjectId: exam.subjectId,
      studentId: attempt.studentId,
      teacherId: profile.id,
      title: exam.title,
      category: 'exam',
      score: total,
      maxScore: exam.totalPoints,
      weight: 1,
      notes: typeof teacherNotes === 'string' ? teacherNotes.trim().slice(0, 300) : null,
      published: true,
    });

    res.json({ attempt: updated });
  } catch (error) {
    console.error('Error grading attempt:', error);
    res.status(500).json({ error: 'Erro ao corrigir avaliação.' });
  }
});

// Grades & Pautas
assessmentsRouter.get('/grades', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const institutionId = req.query.institutionId ? Number(req.query.institutionId) : null;

    if (institutionId) {
      const isStaff = await hasInstitutionPermission(profile, institutionId, [
        'institution_admin',
        'director',
        'teacher',
        'trainer',
      ]);
      const rows = await db
        .select({
          id: grades.id,
          institutionId: grades.institutionId,
          subjectId: grades.subjectId,
          subjectName: subjects.name,
          studentId: grades.studentId,
          studentName: profiles.fullName,
          title: grades.title,
          category: grades.category,
          score: grades.score,
          maxScore: grades.maxScore,
          weight: grades.weight,
          notes: grades.notes,
          published: grades.published,
          createdAt: grades.createdAt,
        })
        .from(grades)
        .innerJoin(subjects, eq(grades.subjectId, subjects.id))
        .innerJoin(profiles, eq(grades.studentId, profiles.id))
        .where(
          isStaff
            ? eq(grades.institutionId, institutionId)
            : and(
                eq(grades.institutionId, institutionId),
                eq(grades.studentId, profile.id),
                eq(grades.published, true),
              ),
        )
        .orderBy(desc(grades.createdAt));

      res.json({ grades: rows });
      return;
    }

    const mine = await db
      .select({
        id: grades.id,
        institutionId: grades.institutionId,
        subjectId: grades.subjectId,
        subjectName: subjects.name,
        title: grades.title,
        category: grades.category,
        score: grades.score,
        maxScore: grades.maxScore,
        weight: grades.weight,
        notes: grades.notes,
        published: grades.published,
        createdAt: grades.createdAt,
      })
      .from(grades)
      .innerJoin(subjects, eq(grades.subjectId, subjects.id))
      .where(and(eq(grades.studentId, profile.id), eq(grades.published, true)))
      .orderBy(desc(grades.createdAt));

    res.json({ grades: mine });
  } catch (error) {
    console.error('Error loading grades:', error);
    res.status(500).json({ error: 'Erro ao carregar pautas e notas.' });
  }
});

assessmentsRouter.post('/grades', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { institutionId, subjectId, studentId, title, category, score, maxScore, weight, notes, published } =
      req.body as Record<string, unknown>;
    const instId = Number(institutionId);
    const subId = Number(subjectId);
    const stuId = Number(studentId);

    const allowed = await hasInstitutionPermission(profile, instId, [
      'institution_admin',
      'director',
      'teacher',
      'trainer',
    ]);
    if (!allowed) {
      res.status(403).json({ error: 'Apenas docentes podem lançar notas na pauta.' });
      return;
    }

    const numScore = Number(score);
    const numMax = Number(maxScore) || 20;
    if (!Number.isInteger(subId) || !Number.isInteger(stuId) || Number.isNaN(numScore)) {
      res.status(400).json({ error: 'Dados da nota inválidos.' });
      return;
    }

    const [created] = await db
      .insert(grades)
      .values({
        institutionId: instId,
        subjectId: subId,
        studentId: stuId,
        teacherId: profile.id,
        title: (typeof title === 'string' && title.trim()) || 'Avaliação Contínua',
        category: typeof category === 'string' ? category : 'exam',
        score: numScore,
        maxScore: numMax,
        weight: Number(weight) || 1,
        notes: typeof notes === 'string' ? notes.trim().slice(0, 300) : null,
        published: typeof published === 'boolean' ? published : true,
      })
      .returning();

    res.status(201).json({ grade: created });
  } catch (error) {
    console.error('Error creating grade:', error);
    res.status(500).json({ error: 'Erro ao lançar nota.' });
  }
});

// Attendance (Presenças)
assessmentsRouter.get('/attendance', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const institutionId = req.query.institutionId ? Number(req.query.institutionId) : null;

    if (institutionId) {
      const isStaff = await hasInstitutionPermission(profile, institutionId, [
        'institution_admin',
        'director',
        'teacher',
        'trainer',
      ]);
      const rows = await db
        .select({
          id: attendance.id,
          subjectId: attendance.subjectId,
          subjectName: subjects.name,
          studentId: attendance.studentId,
          studentName: profiles.fullName,
          date: attendance.date,
          status: attendance.status,
          durationMinutes: attendance.durationMinutes,
          justification: attendance.justification,
        })
        .from(attendance)
        .innerJoin(subjects, eq(attendance.subjectId, subjects.id))
        .innerJoin(profiles, eq(attendance.studentId, profiles.id))
        .where(
          isStaff
            ? eq(attendance.institutionId, institutionId)
            : and(eq(attendance.institutionId, institutionId), eq(attendance.studentId, profile.id)),
        )
        .orderBy(desc(attendance.updatedAt));
      res.json({ attendance: rows });
      return;
    }

    const mine = await db
      .select({
        id: attendance.id,
        subjectId: attendance.subjectId,
        subjectName: subjects.name,
        date: attendance.date,
        status: attendance.status,
        durationMinutes: attendance.durationMinutes,
        justification: attendance.justification,
      })
      .from(attendance)
      .innerJoin(subjects, eq(attendance.subjectId, subjects.id))
      .where(eq(attendance.studentId, profile.id))
      .orderBy(desc(attendance.updatedAt));

    res.json({ attendance: mine });
  } catch (error) {
    console.error('Error loading attendance:', error);
    res.status(500).json({ error: 'Erro ao carregar presenças.' });
  }
});

assessmentsRouter.post('/attendance', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { institutionId, subjectId, studentId, date, status, durationMinutes, justification } =
      req.body as Record<string, unknown>;
    const instId = Number(institutionId);
    const subId = Number(subjectId);
    const stuId = Number(studentId);

    const allowed = await hasInstitutionPermission(profile, instId, [
      'institution_admin',
      'director',
      'teacher',
      'trainer',
    ]);
    if (!allowed) {
      res.status(403).json({ error: 'Apenas docentes podem registar presenças.' });
      return;
    }

    const [created] = await db
      .insert(attendance)
      .values({
        institutionId: instId,
        subjectId: subId,
        studentId: stuId,
        recordedBy: profile.id,
        date: (typeof date === 'string' && date) || new Date().toISOString().slice(0, 10),
        status: ['present', 'absent', 'late', 'justified'].includes(String(status)) ? String(status) : 'present',
        durationMinutes: typeof durationMinutes === 'number' ? durationMinutes : 60,
        justification: typeof justification === 'string' ? justification.trim().slice(0, 400) : null,
      })
      .returning();

    res.status(201).json({ record: created });
  } catch (error) {
    console.error('Error recording attendance:', error);
    res.status(500).json({ error: 'Erro ao registar presença.' });
  }
});

// Digital Certificates
assessmentsRouter.get('/certificates', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const institutionId = req.query.institutionId ? Number(req.query.institutionId) : null;

    const rows = institutionId
      ? await db
          .select()
          .from(certificates)
          .where(eq(certificates.institutionId, institutionId))
          .orderBy(desc(certificates.issuedAt))
      : await db
          .select()
          .from(certificates)
          .where(eq(certificates.studentId, profile.id))
          .orderBy(desc(certificates.issuedAt));

    const enriched = await Promise.all(
      rows.map(async (c) => {
        const verifyUrl = `${process.env.APP_URL || ''}/?cert=${encodeURIComponent(c.validationCode)}`;
        const qrDataUrl = await QRCode.toDataURL(verifyUrl, { margin: 1, width: 140 });
        return { ...c, qrDataUrl };
      }),
    );

    res.json({ certificates: enriched });
  } catch (error) {
    console.error('Error loading certificates:', error);
    res.status(500).json({ error: 'Erro ao carregar certificados.' });
  }
});

assessmentsRouter.post('/certificates/issue', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { institutionId, courseId, studentId, workloadHours, templateStyle } =
      req.body as Record<string, unknown>;
    const instId = Number(institutionId);
    const cId = Number(courseId);
    const stuId = Number(studentId);

    const allowed = await hasInstitutionPermission(profile, instId, [
      'institution_admin',
      'director',
      'teacher',
      'trainer',
    ]);
    if (!allowed) {
      res.status(403).json({ error: 'Apenas entidades autorizadas podem emitir certificados.' });
      return;
    }

    const [inst] = await db.select().from(institutions).where(eq(institutions.id, instId));
    const [course] = await db.select().from(courses).where(eq(courses.id, cId));
    const [student] = await db.select().from(profiles).where(eq(profiles.id, stuId));

    if (!inst || !course || !student) {
      res.status(404).json({ error: 'Instituição, curso ou estudante não encontrado.' });
      return;
    }

    const validationCode = `SV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const [created] = await db
      .insert(certificates)
      .values({
        institutionId: instId,
        courseId: cId,
        studentId: stuId,
        issuedBy: profile.id,
        participantName: student.fullName,
        courseTitle: course.title,
        workloadHours: typeof workloadHours === 'number' && workloadHours > 0 ? workloadHours : course.durationHours,
        institutionName: inst.name,
        validationCode,
        templateStyle: typeof templateStyle === 'string' ? templateStyle : 'classic_navy',
      })
      .returning();

    const [notif] = await db
      .insert(notifications)
      .values({
        profileId: stuId,
        institutionId: instId,
        type: 'certificate',
        title: 'Certificado emitido',
        body: `O seu certificado do curso "${course.title}" (${validationCode}) já está disponível.`,
        linkTarget: 'certificates',
      })
      .returning();
    pushNotificationToUser(stuId, notif);

    res.status(201).json({ certificate: created });
  } catch (error) {
    console.error('Error issuing certificate:', error);
    res.status(500).json({ error: 'Erro ao emitir certificado.' });
  }
});

// Digital Library
assessmentsRouter.get('/library', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const resources = await db
      .select({
        id: libraryResources.id,
        institutionId: libraryResources.institutionId,
        title: libraryResources.title,
        author: libraryResources.author,
        category: libraryResources.category,
        description: libraryResources.description,
        license: libraryResources.license,
        fileName: libraryResources.fileName,
        contentText: libraryResources.contentText,
        isPublic: libraryResources.isPublic,
        createdAt: libraryResources.createdAt,
      })
      .from(libraryResources)
      .orderBy(desc(libraryResources.createdAt))
      .limit(80);

    const favs = await db
      .select({ resourceId: libraryFavorites.resourceId })
      .from(libraryFavorites)
      .where(eq(libraryFavorites.profileId, profile.id));

    res.json({
      resources,
      favoriteIds: favs.map((f) => f.resourceId),
    });
  } catch (error) {
    console.error('Error loading library:', error);
    res.status(500).json({ error: 'Erro ao carregar biblioteca digital.' });
  }
});

assessmentsRouter.post('/library', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { institutionId, title, author, category, description, license, fileName, contentText, isPublic } =
      req.body as Record<string, unknown>;

    const instId = typeof institutionId === 'number' ? institutionId : null;
    if (instId) {
      const allowed = await hasInstitutionPermission(profile, instId, [
        'institution_admin',
        'director',
        'teacher',
        'trainer',
      ]);
      if (!allowed) {
        res.status(403).json({ error: 'Sem permissão para publicar na biblioteca institucional.' });
        return;
      }
    } else if (!profile.teacherVerified && profile.globalRole !== 'superadmin') {
      res.status(403).json({ error: 'Apenas docentes verificados podem publicar recursos públicos.' });
      return;
    }

    if (typeof title !== 'string' || !title.trim() || typeof description !== 'string' || !description.trim()) {
      res.status(400).json({ error: 'Título e descrição do recurso são obrigatórios.' });
      return;
    }

    const [created] = await db
      .insert(libraryResources)
      .values({
        institutionId: instId,
        uploaderId: profile.id,
        title: title.trim().slice(0, 160),
        author: (typeof author === 'string' && author.trim()) || profile.fullName,
        category: typeof category === 'string' ? category : 'book',
        description: description.trim().slice(0, 1500),
        license: (typeof license === 'string' && license.trim()) || 'Licença Educativa Aberta',
        fileName: typeof fileName === 'string' ? fileName.trim().slice(0, 140) : null,
        contentText: typeof contentText === 'string' ? contentText.slice(0, 400000) : null,
        isPublic: typeof isPublic === 'boolean' ? isPublic : true,
      })
      .returning();

    res.status(201).json({ resource: created });
  } catch (error) {
    console.error('Error creating library resource:', error);
    res.status(500).json({ error: 'Erro ao publicar recurso.' });
  }
});

assessmentsRouter.post('/library/:id/favorite', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const resourceId = Number(req.params.id);
    const existing = await db
      .select()
      .from(libraryFavorites)
      .where(and(eq(libraryFavorites.profileId, profile.id), eq(libraryFavorites.resourceId, resourceId)));

    if (existing.length > 0) {
      await db
        .delete(libraryFavorites)
        .where(and(eq(libraryFavorites.profileId, profile.id), eq(libraryFavorites.resourceId, resourceId)));
      res.json({ favorited: false });
    } else {
      await db.insert(libraryFavorites).values({ profileId: profile.id, resourceId });
      res.json({ favorited: true });
    }
  } catch (error) {
    console.error('Error toggling favorite:', error);
    res.status(500).json({ error: 'Erro ao actualizar favoritos.' });
  }
});

// Communications (Mensagens & Fóruns)
assessmentsRouter.get('/conversations', async (req: AuthRequest, res) => {
  try {
    const institutionId = req.query.institutionId ? Number(req.query.institutionId) : null;
    const rows = institutionId
      ? await db
          .select({
            id: conversations.id,
            institutionId: conversations.institutionId,
            title: conversations.title,
            type: conversations.type,
            createdBy: conversations.createdBy,
            creatorName: profiles.fullName,
            createdAt: conversations.createdAt,
          })
          .from(conversations)
          .innerJoin(profiles, eq(conversations.createdBy, profiles.id))
          .where(eq(conversations.institutionId, institutionId))
          .orderBy(desc(conversations.createdAt))
      : await db
          .select({
            id: conversations.id,
            institutionId: conversations.institutionId,
            title: conversations.title,
            type: conversations.type,
            createdBy: conversations.createdBy,
            creatorName: profiles.fullName,
            createdAt: conversations.createdAt,
          })
          .from(conversations)
          .innerJoin(profiles, eq(conversations.createdBy, profiles.id))
          .orderBy(desc(conversations.createdAt))
          .limit(30);

    res.json({ conversations: rows });
  } catch (error) {
    console.error('Error loading conversations:', error);
    res.status(500).json({ error: 'Erro ao carregar conversas.' });
  }
});

assessmentsRouter.post('/conversations', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { institutionId, title, type } = req.body as Record<string, unknown>;
    const instId = Number(institutionId);
    if (!Number.isInteger(instId) || typeof title !== 'string' || !title.trim()) {
      res.status(400).json({ error: 'Instituição e assunto são obrigatórios.' });
      return;
    }

    const [created] = await db
      .insert(conversations)
      .values({
        institutionId: instId,
        title: title.trim().slice(0, 140),
        type: ['private', 'group', 'forum', 'announcement'].includes(String(type)) ? String(type) : 'forum',
        createdBy: profile.id,
      })
      .returning();

    res.status(201).json({ conversation: created });
  } catch (error) {
    console.error('Error creating conversation:', error);
    res.status(500).json({ error: 'Erro ao criar conversa.' });
  }
});

assessmentsRouter.get('/conversations/:id/messages', async (req: AuthRequest, res) => {
  try {
    const conversationId = Number(req.params.id);
    const rows = await db
      .select({
        id: messages.id,
        senderId: messages.senderId,
        senderName: profiles.fullName,
        content: messages.content,
        attachmentName: messages.attachmentName,
        flaggedAbuse: messages.flaggedAbuse,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .innerJoin(profiles, eq(messages.senderId, profiles.id))
      .where(eq(messages.conversationId, conversationId))
      .orderBy(messages.createdAt);

    res.json({ messages: rows });
  } catch (error) {
    console.error('Error loading messages:', error);
    res.status(500).json({ error: 'Erro ao carregar mensagens.' });
  }
});

assessmentsRouter.post('/conversations/:id/messages', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const conversationId = Number(req.params.id);
    const { content, attachmentName } = req.body as Record<string, unknown>;
    if (typeof content !== 'string' || !content.trim()) {
      res.status(400).json({ error: 'Escreva uma mensagem antes de enviar.' });
      return;
    }

    const lower = content.toLowerCase();
    const flaggedAbuse = ABUSE_TERMS.some((term) => lower.includes(term));

    const [created] = await db
      .insert(messages)
      .values({
        conversationId,
        senderId: profile.id,
        content: content.trim().slice(0, 3000),
        attachmentName: typeof attachmentName === 'string' ? attachmentName.trim().slice(0, 140) : null,
        flaggedAbuse,
      })
      .returning();

    res.status(201).json({ message: { ...created, senderName: profile.fullName } });
  } catch (error) {
    console.error('Error posting message:', error);
    res.status(500).json({ error: 'Erro ao enviar mensagem.' });
  }
});

// Notifications
assessmentsRouter.get('/notifications', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.profileId, profile.id))
      .orderBy(desc(notifications.createdAt))
      .limit(30);
    res.json({ notifications: rows });
  } catch (error) {
    console.error('Error loading notifications:', error);
    res.status(500).json({ error: 'Erro ao carregar notificações.' });
  }
});

assessmentsRouter.post('/notifications/read-all', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.profileId, profile.id));
    res.json({ success: true });
  } catch (error) {
    console.error('Error marking notifications read:', error);
    res.status(500).json({ error: 'Erro ao actualizar notificações.' });
  }
});

// Guardians (Encarregados de Educação)
assessmentsRouter.get('/guardians/overview', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const links = await db
      .select({
        id: studentGuardians.id,
        institutionId: studentGuardians.institutionId,
        studentId: studentGuardians.studentId,
        studentName: profiles.fullName,
        studentEmail: profiles.email,
        relationship: studentGuardians.relationship,
        status: studentGuardians.status,
      })
      .from(studentGuardians)
      .innerJoin(profiles, eq(studentGuardians.studentId, profiles.id))
      .where(eq(studentGuardians.guardianId, profile.id));

    const verifiedStudentIds = links.filter((l) => l.status === 'verified').map((l) => l.studentId);
    const childGrades = [];
    const childAttendance = [];

    for (const sid of verifiedStudentIds) {
      const gRows = await db
        .select({
          studentId: grades.studentId,
          subjectName: subjects.name,
          title: grades.title,
          score: grades.score,
          maxScore: grades.maxScore,
        })
        .from(grades)
        .innerJoin(subjects, eq(grades.subjectId, subjects.id))
        .where(and(eq(grades.studentId, sid), eq(grades.published, true)));
      childGrades.push(...gRows);

      const aRows = await db
        .select({
          studentId: attendance.studentId,
          subjectName: subjects.name,
          date: attendance.date,
          status: attendance.status,
        })
        .from(attendance)
        .innerJoin(subjects, eq(attendance.subjectId, subjects.id))
        .where(eq(attendance.studentId, sid));
      childAttendance.push(...aRows);
    }

    res.json({ links, grades: childGrades, attendance: childAttendance });
  } catch (error) {
    console.error('Error loading guardian overview:', error);
    res.status(500).json({ error: 'Erro ao carregar acompanhamento do educando.' });
  }
});

assessmentsRouter.post('/guardians/request', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { institutionId, studentEmail, relationship } = req.body as Record<string, string>;
    const instId = Number(institutionId);
    if (!Number.isInteger(instId) || !studentEmail?.trim()) {
      res.status(400).json({ error: 'Indique a instituição e o e-mail do estudante.' });
      return;
    }

    const [student] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, studentEmail.trim()));
    if (!student) {
      res.status(404).json({ error: 'Estudante não encontrado com esse endereço electrónico.' });
      return;
    }

    const [created] = await db
      .insert(studentGuardians)
      .values({
        institutionId: instId,
        guardianId: profile.id,
        studentId: student.id,
        relationship: relationship?.trim() || 'Encarregado de Educação',
        status: 'pending',
      })
      .returning();

    res.status(201).json({ link: created });
  } catch (error) {
    console.error('Error requesting guardian link:', error);
    res.status(500).json({ error: 'Erro ao solicitar associação de encarregado.' });
  }
});

// Educational AI Tutor
assessmentsRouter.get('/ai/conversations', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const rows = await db
      .select()
      .from(aiConversations)
      .where(eq(aiConversations.profileId, profile.id))
      .orderBy(desc(aiConversations.updatedAt))
      .limit(20);
    res.json({ conversations: rows });
  } catch (error) {
    console.error('Error loading AI conversations:', error);
    res.status(500).json({ error: 'Erro ao carregar sessões de tutoria IA.' });
  }
});

assessmentsRouter.post('/ai/chat', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { conversationId, mode, subjectContext, educationLevel, prompt, documentExcerpt, institutionId } =
      req.body as Record<string, unknown>;

    if (typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'Escreva a sua questão ou pedido pedagógico.' });
      return;
    }

    const tutorMode = mode === 'teacher_planner' ? 'teacher_planner' : 'student_tutor';
    const subject = (typeof subjectContext === 'string' && subjectContext.trim()) || 'Geral';
    const level = (typeof educationLevel === 'string' && educationLevel.trim()) || 'Ensino Secundário';

    let existingConv = null;
    if (typeof conversationId === 'number') {
      const [found] = await db
        .select()
        .from(aiConversations)
        .where(and(eq(aiConversations.id, conversationId), eq(aiConversations.profileId, profile.id)));
      existingConv = found ?? null;
    }

    const history = existingConv?.messages ?? [];
    const replyText = await generateEducationalResponse({
      mode: tutorMode,
      subjectContext: subject,
      educationLevel: level,
      history,
      prompt: prompt.trim().slice(0, 4000),
      documentExcerpt: typeof documentExcerpt === 'string' ? documentExcerpt : undefined,
    });

    const nowIso = new Date().toISOString();
    const updatedMessages = [
      ...history,
      { role: 'user' as const, text: prompt.trim().slice(0, 4000), createdAt: nowIso },
      { role: 'model' as const, text: replyText, createdAt: nowIso },
    ];

    if (existingConv) {
      const [updated] = await db
        .update(aiConversations)
        .set({ messages: updatedMessages, updatedAt: new Date() })
        .where(eq(aiConversations.id, existingConv.id))
        .returning();
      res.json({ conversation: updated, reply: replyText });
    } else {
      const [created] = await db
        .insert(aiConversations)
        .values({
          profileId: profile.id,
          institutionId: typeof institutionId === 'number' ? institutionId : null,
          mode: tutorMode,
          subjectContext: subject,
          educationLevel: level,
          title: prompt.trim().slice(0, 60),
          messages: updatedMessages,
        })
        .returning();
      res.status(201).json({ conversation: created, reply: replyText });
    }
  } catch (error) {
    console.error('AI tutor error:', error);
    const message = error instanceof Error ? error.message : 'Erro ao consultar o assistente educativo.';
    res.status(500).json({ error: message });
  }
});

// Analytics & Reports
assessmentsRouter.get('/analytics', async (req: AuthRequest, res) => {
  try {
    const institutionId = req.query.institutionId ? Number(req.query.institutionId) : null;

    const [studentsCnt] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(enrollments)
      .where(institutionId ? eq(enrollments.institutionId, institutionId) : sql`true`);
    const [coursesCnt] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(courses)
      .where(institutionId ? eq(courses.institutionId, institutionId) : sql`true`);
    const [roomsCnt] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(classrooms)
      .where(institutionId ? eq(classrooms.institutionId, institutionId) : sql`true`);
    const [subsCnt] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(submissions);
    const [libCnt] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(libraryResources);
    const [attPresent] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(attendance)
      .where(eq(attendance.status, 'present'));
    const [attTotal] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(attendance);
    const [avgGrade] = await db
      .select({ avg: sql<number>`coalesce(round(avg(score)::numeric, 2), 0)::float` })
      .from(grades)
      .where(institutionId ? eq(grades.institutionId, institutionId) : sql`true`);

    const attendanceRate =
      attTotal && attTotal.count > 0
        ? Math.round(((attPresent?.count ?? 0) / attTotal.count) * 100)
        : 0;

    res.json({
      metrics: {
        activeEnrollments: studentsCnt?.count ?? 0,
        coursesCount: coursesCnt?.count ?? 0,
        classroomsCount: roomsCnt?.count ?? 0,
        submissionsCount: subsCnt?.count ?? 0,
        libraryCount: libCnt?.count ?? 0,
        attendanceRate,
        averageGrade: avgGrade?.avg ?? 0,
      },
    });
  } catch (error) {
    console.error('Error loading analytics:', error);
    res.status(500).json({ error: 'Erro ao calcular indicadores analíticos.' });
  }
});

// Superadmin Control Center
assessmentsRouter.get('/superadmin/overview', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    if (profile.globalRole !== 'superadmin') {
      res.status(403).json({ error: 'Acesso reservado ao Superadministrador.' });
      return;
    }

    const allInstitutions = await db.select().from(institutions).orderBy(desc(institutions.createdAt));
    const allUsers = await db.select().from(profiles).orderBy(desc(profiles.createdAt));
    const logs = await db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        targetType: auditLogs.targetType,
        targetId: auditLogs.targetId,
        details: auditLogs.details,
        actorName: profiles.fullName,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(profiles, eq(auditLogs.actorId, profiles.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(50);

    const flaggedMessages = await db
      .select({
        id: messages.id,
        content: messages.content,
        senderName: profiles.fullName,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .innerJoin(profiles, eq(messages.senderId, profiles.id))
      .where(eq(messages.flaggedAbuse, true))
      .orderBy(desc(messages.createdAt));

    res.json({
      institutions: allInstitutions,
      users: allUsers,
      auditLogs: logs,
      flaggedMessages,
    });
  } catch (error) {
    console.error('Superadmin overview error:', error);
    res.status(500).json({ error: 'Erro ao carregar painel de superadministração.' });
  }
});

assessmentsRouter.patch('/superadmin/institutions/:id', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    if (profile.globalRole !== 'superadmin') {
      res.status(403).json({ error: 'Acesso reservado ao Superadministrador.' });
      return;
    }
    const instId = Number(req.params.id);
    const { status, plan, suspensionReason } = req.body as Record<string, string>;

    const updates: Record<string, unknown> = {};
    if (status && ['pending', 'approved', 'suspended'].includes(status)) updates.status = status;
    if (plan && ['free', 'premium', 'institutional', 'training', 'custom'].includes(plan)) updates.plan = plan;
    if (typeof suspensionReason === 'string') updates.suspensionReason = suspensionReason.trim().slice(0, 400);

    const [updated] = await db
      .update(institutions)
      .set(updates)
      .where(eq(institutions.id, instId))
      .returning();

    await db.insert(auditLogs).values({
      actorId: profile.id,
      institutionId: instId,
      action: 'SUPERADMIN_INSTITUTION_UPDATED',
      targetType: 'institution',
      targetId: String(instId),
      details: updates,
    });

    res.json({ institution: updated });
  } catch (error) {
    console.error('Error updating institution:', error);
    res.status(500).json({ error: 'Erro ao actualizar instituição.' });
  }
});

assessmentsRouter.patch('/superadmin/users/:id', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    if (profile.globalRole !== 'superadmin') {
      res.status(403).json({ error: 'Acesso reservado ao Superadministrador.' });
      return;
    }
    const userId = Number(req.params.id);
    const { teacherVerified, isSuspended, suspensionReason } = req.body as Record<string, unknown>;

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (typeof teacherVerified === 'boolean') updates.teacherVerified = teacherVerified;
    if (typeof isSuspended === 'boolean') updates.isSuspended = isSuspended;
    if (typeof suspensionReason === 'string') {
      updates.suspensionReason = suspensionReason.trim().slice(0, 400);
    }

    const [updated] = await db
      .update(profiles)
      .set(updates)
      .where(eq(profiles.id, userId))
      .returning();

    await db.insert(auditLogs).values({
      actorId: profile.id,
      action: 'SUPERADMIN_USER_UPDATED',
      targetType: 'profile',
      targetId: String(userId),
      details: updates,
    });

    res.json({ user: updated });
  } catch (error) {
    console.error('Error updating user:', error);
    res.status(500).json({ error: 'Erro ao actualizar utilizador.' });
  }
});

// Explicit Superadmin initializer for starter Mozambican academic environment
assessmentsRouter.post('/superadmin/initialize-catalog', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    if (profile.globalRole !== 'superadmin') {
      res.status(403).json({ error: 'Apenas o Superadministrador pode inicializar o catálogo base.' });
      return;
    }

    const existing = await db.select({ id: institutions.id }).from(institutions).limit(1);
    if (existing.length > 0) {
      res.json({ message: 'O catálogo institucional já se encontra inicializado.' });
      return;
    }

    const [inst] = await db
      .insert(institutions)
      .values({
        name: 'Instituto Politécnico Académico de Maputo',
        slug: 'ipam-maputo',
        type: 'institute',
        province: 'Maputo',
        city: 'Maputo',
        country: 'Moçambique',
        description: 'Instituição de referência para ensino secundário, técnico-profissional e preparação pré-universitária em Moçambique.',
        status: 'approved',
        plan: 'institutional',
        ownerId: profile.id,
      })
      .returning();

    await db.insert(institutionSettings).values({
      institutionId: inst.id,
      gradingScaleMax: 20,
      passingGrade: 10,
    });

    await db.insert(memberships).values({
      profileId: profile.id,
      institutionId: inst.id,
      role: 'institution_admin',
      status: 'active',
      verifiedBy: profile.id,
      verifiedAt: new Date(),
    });

    const [course] = await db
      .insert(courses)
      .values({
        institutionId: inst.id,
        code: 'MAT-12-MZ',
        title: 'Matemática Aplicada e Preparação Universitária',
        description: 'Programa estruturado segundo o currículo nacional moçambicano (11.ª e 12.ª classes): funções, cálculo diferencial, trigonometria e probabilidade.',
        level: 'Ensino Secundário (12.ª Classe)',
        durationHours: 90,
        instructorId: profile.id,
        isPublic: true,
        isFreeCourse: true,
      })
      .returning();

    const [cls] = await db
      .insert(classes)
      .values({
        institutionId: inst.id,
        courseId: course.id,
        name: 'Turma 12.ª A — Ciências',
        academicYear: '2026',
        gradeLevel: '12.ª Classe',
        shift: 'Manhã',
        capacity: 45,
      })
      .returning();

    const [sub] = await db
      .insert(subjects)
      .values({
        institutionId: inst.id,
        courseId: course.id,
        classId: cls.id,
        teacherId: profile.id,
        name: 'Análise Matemática e Funções',
        code: 'AMF-1201',
        description: 'Estudo de limites, continuidade, derivadas e aplicações práticas.',
        syllabusUnits: [
          'Unidade 1: Sucessões e Limites',
          'Unidade 2: Cálculo Diferencial',
          'Unidade 3: Trigonometria e Aplicações',
        ],
      })
      .returning();

    const [room] = await db
      .insert(classrooms)
      .values({
        institutionId: inst.id,
        subjectId: sub.id,
        classId: cls.id,
        hostId: profile.id,
        title: 'Aula Inaugural: Introdução ao Cálculo Diferencial',
        description: 'Sessão síncrona com quadro interactivo e resolução guiada de exercícios.',
        roomCode: 'SV-MZ26-01',
        scheduledDate: new Date().toISOString().slice(0, 10),
        startTime: '10:00',
        durationMinutes: 60,
        modality: 'video',
        visibility: 'public',
        status: 'scheduled',
      })
      .returning();

    await db.insert(classroomWhiteboards).values({ classroomId: room.id, elements: [] });

    await db.insert(libraryResources).values([
      {
        institutionId: inst.id,
        subjectId: sub.id,
        uploaderId: profile.id,
        title: 'Manual de Análise Matemática — Ensino Secundário Moçambique',
        author: 'Equipa Pedagógica SALA VIRTUAL',
        category: 'manual',
        description: 'Guia estruturado com demonstrações, exemplos resolvidos e exercícios propostos para a 12.ª classe.',
        license: 'CC-BY-NC 4.0',
        fileName: 'manual-analise-matematica-12.txt',
        contentText:
          'CAPÍTULO 1 — SUCESSÕES NUMÉRICAS E LIMITES\n\n1. Definição de Sucessão\nUma sucessão real é uma aplicação de N em R. No contexto das ciências exactas, o estudo da convergência permite modelar fenómenos físicos, económicos e demográficos.\n\n2. Limite de uma Sucessão\nDiz-se que u_n tende para L quando, para todo epsilon > 0, existe uma ordem N tal que |u_n - L| < epsilon para todo n > N.',
        isPublic: true,
      },
      {
        institutionId: inst.id,
        uploaderId: profile.id,
        title: 'Guia de Metodologias Activas para Ensino Digital em África Lusófona',
        author: 'Departamento de Inovação Educativa',
        category: 'article',
        description: 'Boas práticas para aulas síncronas e assíncronas com optimização de largura de banda.',
        license: 'Domínio Educativo Aberto',
        fileName: 'guia-ensino-digital.txt',
        contentText:
          'METODOLOGIAS ACTIVAS EM AMBIENTES VIRTUAIS\n\nA combinação de sessões síncronas curtas (45 minutos) com quadros interactivos, fichas formativas e acompanhamento por tutoria permite manter elevado envolvimento mesmo em ligações móveis de baixa largura de banda.',
        isPublic: true,
      },
    ]);

    await db.insert(auditLogs).values({
      actorId: profile.id,
      institutionId: inst.id,
      action: 'INITIAL_CATALOG_CREATED',
      targetType: 'institution',
      targetId: String(inst.id),
      details: { institutionName: inst.name },
    });

    res.status(201).json({ success: true, institution: inst, course, room });
  } catch (error) {
    console.error('Error initializing catalog:', error);
    res.status(500).json({ error: 'Erro ao inicializar catálogo base.' });
  }
});
