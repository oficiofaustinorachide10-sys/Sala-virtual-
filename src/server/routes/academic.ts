import { Router } from 'express';
import { eq, and, desc, inArray } from 'drizzle-orm';
import crypto from 'crypto';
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
  lessons,
  documents,
  classrooms,
  classroomParticipants,
  classroomPolls,
  classroomWhiteboards,
  messages,
  attendance,
  notifications,
  auditLogs,
} from '../../db/schema.ts';
import {
  requireAuth,
  hasInstitutionPermission,
  type AuthRequest,
} from '../../middleware/auth.ts';
import {
  broadcastToRoom,
  finalizeRoomFromRealtime,
  pushNotificationToUser,
} from '../realtime.ts';
import { isTechnologySubject } from '../classroomHelpers.ts';

export const academicRouter = Router();
academicRouter.use(requireAuth);

function makeSlug(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  const suffix = crypto.randomBytes(2).toString('hex');
  return `${base || 'instituicao'}-${suffix}`;
}

function makeRoomCode(): string {
  const part1 = crypto.randomBytes(2).toString('hex').toUpperCase();
  const part2 = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `SV-${part1}-${part2}`;
}

academicRouter.get('/me', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const userMemberships = await db
      .select({
        id: memberships.id,
        institutionId: memberships.institutionId,
        role: memberships.role,
        status: memberships.status,
        institutionName: institutions.name,
        institutionType: institutions.type,
        institutionStatus: institutions.status,
        institutionPlan: institutions.plan,
        province: institutions.province,
        city: institutions.city,
      })
      .from(memberships)
      .innerJoin(institutions, eq(memberships.institutionId, institutions.id))
      .where(eq(memberships.profileId, profile.id));

    const unreadNotifications = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.profileId, profile.id), eq(notifications.isRead, false)));

    res.json({
      profile,
      memberships: userMemberships,
      unreadCount: unreadNotifications.length,
    });
  } catch (error) {
    console.error('Error loading user session:', error);
    res.status(500).json({ error: 'Erro ao carregar dados do utilizador.' });
  }
});

academicRouter.patch('/me/profile', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { fullName, phone, bio, avatarUrl, darkMode, emailNotifications, locale } =
      req.body as Record<string, unknown>;

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (typeof fullName === 'string' && fullName.trim().length >= 2) {
      updates.fullName = fullName.trim().slice(0, 120);
    }
    if (typeof phone === 'string') updates.phone = phone.trim().slice(0, 40);
    if (typeof bio === 'string') updates.bio = bio.trim().slice(0, 600);
    if (typeof locale === 'string' && ['pt-MZ', 'pt-PT', 'en'].includes(locale)) {
      updates.locale = locale;
    }
    if (typeof darkMode === 'boolean') updates.darkMode = darkMode;
    if (typeof emailNotifications === 'boolean') {
      updates.emailNotifications = emailNotifications;
    }
    if (typeof avatarUrl === 'string' && avatarUrl.length <= 450000) {
      if (avatarUrl.startsWith('data:image/') || avatarUrl.startsWith('/src/assets/')) {
        updates.avatarUrl = avatarUrl;
      }
    }

    const [updated] = await db
      .update(profiles)
      .set(updates)
      .where(eq(profiles.id, profile.id))
      .returning();

    res.json({ profile: updated });
  } catch (error) {
    console.error('Error updating profile:', error);
    res.status(500).json({ error: 'Erro ao actualizar perfil.' });
  }
});

// Institutions
academicRouter.get('/institutions', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    if (profile.globalRole === 'superadmin') {
      const all = await db.select().from(institutions).orderBy(desc(institutions.createdAt));
      res.json({ institutions: all });
      return;
    }

    const memberRows = await db
      .select({ institutionId: memberships.institutionId })
      .from(memberships)
      .where(eq(memberships.profileId, profile.id));
    const memberIds = memberRows.map((m) => m.institutionId);

    const allApproved = await db
      .select()
      .from(institutions)
      .where(eq(institutions.status, 'approved'))
      .orderBy(desc(institutions.createdAt));

    const ownOrMember = memberIds.length
      ? await db.select().from(institutions).where(inArray(institutions.id, memberIds))
      : [];

    const map = new Map<number, typeof allApproved[number]>();
    for (const i of [...ownOrMember, ...allApproved]) {
      map.set(i.id, i);
    }
    res.json({ institutions: Array.from(map.values()) });
  } catch (error) {
    console.error('Error fetching institutions:', error);
    res.status(500).json({ error: 'Erro ao carregar instituições.' });
  }
});

academicRouter.post('/institutions', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { name, type, province, city, country, description, requestedRole } =
      req.body as Record<string, string>;

    if (!name?.trim() || name.trim().length < 3) {
      res.status(400).json({ error: 'O nome da instituição deve ter pelo menos 3 caracteres.' });
      return;
    }

    const validTypes = [
      'primary',
      'secondary',
      'university',
      'institute',
      'training_center',
      'tutoring_center',
      'independent',
    ];
    const instType = validTypes.includes(type) ? type : 'secondary';
    const isSuper = profile.globalRole === 'superadmin';
    const initialStatus = isSuper || instType === 'independent' ? 'approved' : 'pending';

    const [created] = await db
      .insert(institutions)
      .values({
        name: name.trim().slice(0, 140),
        slug: makeSlug(name),
        type: instType,
        province: province?.trim().slice(0, 80) || 'Maputo',
        city: city?.trim().slice(0, 80) || 'Maputo',
        country: country?.trim().slice(0, 80) || 'Moçambique',
        description: description?.trim().slice(0, 1000) || null,
        status: initialStatus,
        plan: 'free',
        ownerId: profile.id,
      })
      .returning();

    await db.insert(institutionSettings).values({
      institutionId: created.id,
      gradingScaleMax: 20,
      passingGrade: 10,
    });

    const role = instType === 'independent' && requestedRole === 'teacher'
      ? 'teacher'
      : 'institution_admin';

    await db.insert(memberships).values({
      profileId: profile.id,
      institutionId: created.id,
      role,
      status: 'active',
      verifiedBy: isSuper ? profile.id : null,
      verifiedAt: isSuper ? new Date() : null,
    });

    await db.insert(auditLogs).values({
      actorId: profile.id,
      institutionId: created.id,
      action: 'INSTITUTION_CREATED',
      targetType: 'institution',
      targetId: String(created.id),
      details: { name: created.name, type: created.type, status: created.status },
    });

    res.status(201).json({ institution: created });
  } catch (error) {
    console.error('Error creating institution:', error);
    res.status(500).json({ error: 'Erro ao criar instituição.' });
  }
});

academicRouter.post('/institutions/:id/join', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const institutionId = Number(req.params.id);
    if (!Number.isInteger(institutionId) || institutionId <= 0) {
      res.status(400).json({ error: 'Instituição inválida.' });
      return;
    }

    const [inst] = await db
      .select()
      .from(institutions)
      .where(eq(institutions.id, institutionId));
    if (!inst || inst.status === 'suspended') {
      res.status(404).json({ error: 'Instituição indisponível.' });
      return;
    }

    const requestedRole = String((req.body as Record<string, unknown>).role || 'student');
    const allowedRoles = ['student', 'guardian', 'teacher', 'trainer', 'director', 'institution_admin'];
    const role = allowedRoles.includes(requestedRole) ? requestedRole : 'student';

    // Only students can join active directly when institution allows public registration;
    // teachers, trainers, directors, guardians, and admins always require verification!
    const requiresVerification = role !== 'student';
    const status = requiresVerification ? 'pending' : 'active';

    const [membership] = await db
      .insert(memberships)
      .values({
        profileId: profile.id,
        institutionId,
        role,
        status,
      })
      .onConflictDoUpdate({
        target: [memberships.profileId, memberships.institutionId],
        set: { role, status },
      })
      .returning();

    // Notify institution owner
    if (inst.ownerId !== profile.id) {
      const [notif] = await db
        .insert(notifications)
        .values({
          profileId: inst.ownerId,
          institutionId,
          type: 'membership',
          title: 'Novo pedido de adesão',
          body: `${profile.fullName} solicitou acesso como ${role} em ${inst.name}.`,
          linkTarget: 'institution_members',
        })
        .returning();
      pushNotificationToUser(inst.ownerId, notif);
    }

    res.status(201).json({ membership });
  } catch (error) {
    console.error('Error joining institution:', error);
    res.status(500).json({ error: 'Erro ao solicitar adesão.' });
  }
});

academicRouter.get('/institutions/:id/members', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const institutionId = Number(req.params.id);
    const allowed = await hasInstitutionPermission(profile, institutionId, [
      'institution_admin',
      'director',
      'teacher',
      'trainer',
    ]);
    if (!allowed) {
      res.status(403).json({ error: 'Sem permissão para consultar membros desta instituição.' });
      return;
    }

    const rows = await db
      .select({
        id: memberships.id,
        profileId: profiles.id,
        fullName: profiles.fullName,
        email: profiles.email,
        avatarUrl: profiles.avatarUrl,
        teacherVerified: profiles.teacherVerified,
        role: memberships.role,
        status: memberships.status,
        createdAt: memberships.createdAt,
      })
      .from(memberships)
      .innerJoin(profiles, eq(memberships.profileId, profiles.id))
      .where(eq(memberships.institutionId, institutionId))
      .orderBy(desc(memberships.createdAt));

    res.json({ members: rows });
  } catch (error) {
    console.error('Error listing members:', error);
    res.status(500).json({ error: 'Erro ao carregar membros.' });
  }
});

academicRouter.patch('/institutions/:id/members/:membershipId', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const institutionId = Number(req.params.id);
    const membershipId = Number(req.params.membershipId);
    const allowed = await hasInstitutionPermission(profile, institutionId, [
      'institution_admin',
      'director',
    ]);
    if (!allowed) {
      res.status(403).json({ error: 'Apenas administradores ou directores podem alterar permissões.' });
      return;
    }

    const { role, status } = req.body as Record<string, string>;
    const updates: Record<string, unknown> = { verifiedBy: profile.id, verifiedAt: new Date() };
    if (role && ['institution_admin', 'director', 'teacher', 'trainer', 'student', 'guardian'].includes(role)) {
      updates.role = role;
    }
    if (status && ['active', 'pending', 'suspended'].includes(status)) {
      updates.status = status;
    }

    const [updated] = await db
      .update(memberships)
      .set(updates)
      .where(and(eq(memberships.id, membershipId), eq(memberships.institutionId, institutionId)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Membro não encontrado.' });
      return;
    }

    if (
      updated.status === 'active' &&
      ['teacher', 'trainer', 'director', 'institution_admin'].includes(updated.role)
    ) {
      await db
        .update(profiles)
        .set({ teacherVerified: true })
        .where(eq(profiles.id, updated.profileId));
    }

    await db.insert(auditLogs).values({
      actorId: profile.id,
      institutionId,
      action: 'MEMBERSHIP_UPDATED',
      targetType: 'membership',
      targetId: String(membershipId),
      details: { role: updated.role, status: updated.status },
    });

    res.json({ membership: updated });
  } catch (error) {
    console.error('Error updating membership:', error);
    res.status(500).json({ error: 'Erro ao actualizar membro.' });
  }
});

academicRouter.get('/institutions/:id/settings', async (req: AuthRequest, res) => {
  try {
    const institutionId = Number(req.params.id);
    const [settings] = await db
      .select()
      .from(institutionSettings)
      .where(eq(institutionSettings.institutionId, institutionId));
    res.json({ settings });
  } catch (error) {
    console.error('Error reading settings:', error);
    res.status(500).json({ error: 'Erro ao carregar configurações.' });
  }
});

academicRouter.patch('/institutions/:id/settings', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const institutionId = Number(req.params.id);
    const allowed = await hasInstitutionPermission(profile, institutionId, [
      'institution_admin',
      'director',
    ]);
    if (!allowed) {
      res.status(403).json({ error: 'Sem permissão para alterar configurações.' });
      return;
    }

    const { gradingScaleMax, passingGrade, allowPublicCourses, requireGuardianForMinors } =
      req.body as Record<string, unknown>;

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (typeof gradingScaleMax === 'number' && gradingScaleMax >= 5 && gradingScaleMax <= 100) {
      updates.gradingScaleMax = gradingScaleMax;
    }
    if (typeof passingGrade === 'number' && passingGrade >= 1 && passingGrade <= 100) {
      updates.passingGrade = passingGrade;
    }
    if (typeof allowPublicCourses === 'boolean') updates.allowPublicCourses = allowPublicCourses;
    if (typeof requireGuardianForMinors === 'boolean') {
      updates.requireGuardianForMinors = requireGuardianForMinors;
    }

    const [updated] = await db
      .update(institutionSettings)
      .set(updates)
      .where(eq(institutionSettings.institutionId, institutionId))
      .returning();

    res.json({ settings: updated });
  } catch (error) {
    console.error('Error updating settings:', error);
    res.status(500).json({ error: 'Erro ao guardar configurações.' });
  }
});

// Courses
academicRouter.get('/courses', async (req: AuthRequest, res) => {
  try {
    const institutionId = req.query.institutionId ? Number(req.query.institutionId) : null;
    const baseQuery = db
      .select({
        id: courses.id,
        institutionId: courses.institutionId,
        institutionName: institutions.name,
        code: courses.code,
        title: courses.title,
        description: courses.description,
        level: courses.level,
        durationHours: courses.durationHours,
        instructorId: courses.instructorId,
        instructorName: profiles.fullName,
        isPublic: courses.isPublic,
        isFreeCourse: courses.isFreeCourse,
        status: courses.status,
        createdAt: courses.createdAt,
      })
      .from(courses)
      .innerJoin(institutions, eq(courses.institutionId, institutions.id))
      .innerJoin(profiles, eq(courses.instructorId, profiles.id));

    const rows = institutionId
      ? await baseQuery.where(eq(courses.institutionId, institutionId)).orderBy(desc(courses.createdAt))
      : await baseQuery.orderBy(desc(courses.createdAt)).limit(50);

    res.json({ courses: rows });
  } catch (error) {
    console.error('Error fetching courses:', error);
    res.status(500).json({ error: 'Erro ao carregar cursos.' });
  }
});

academicRouter.post('/courses', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { institutionId, code, title, description, level, durationHours, isPublic, isFreeCourse } =
      req.body as Record<string, unknown>;

    const instId = Number(institutionId);
    if (!Number.isInteger(instId) || instId <= 0) {
      res.status(400).json({ error: 'Seleccione uma instituição válida.' });
      return;
    }

    const allowed = await hasInstitutionPermission(profile, instId, [
      'institution_admin',
      'director',
      'teacher',
      'trainer',
    ]);
    if (!allowed) {
      res.status(403).json({ error: 'Apenas docentes verificados ou gestores podem criar cursos.' });
      return;
    }

    if (typeof title !== 'string' || !title.trim() || typeof description !== 'string' || !description.trim()) {
      res.status(400).json({ error: 'Título e descrição do curso são obrigatórios.' });
      return;
    }

    const [created] = await db
      .insert(courses)
      .values({
        institutionId: instId,
        code: (typeof code === 'string' && code.trim()) || `CUR-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        title: title.trim().slice(0, 140),
        description: description.trim().slice(0, 2000),
        level: (typeof level === 'string' && level.trim()) || 'Ensino Secundário',
        durationHours: typeof durationHours === 'number' && durationHours > 0 ? durationHours : 60,
        instructorId: profile.id,
        isPublic: typeof isPublic === 'boolean' ? isPublic : true,
        isFreeCourse: typeof isFreeCourse === 'boolean' ? isFreeCourse : false,
      })
      .returning();

    res.status(201).json({ course: created });
  } catch (error) {
    console.error('Error creating course:', error);
    res.status(500).json({ error: 'Erro ao criar curso.' });
  }
});

// Classes (Turmas)
academicRouter.get('/classes', async (req: AuthRequest, res) => {
  try {
    const institutionId = req.query.institutionId ? Number(req.query.institutionId) : null;
    const query = db
      .select({
        id: classes.id,
        institutionId: classes.institutionId,
        courseId: classes.courseId,
        courseTitle: courses.title,
        name: classes.name,
        academicYear: classes.academicYear,
        gradeLevel: classes.gradeLevel,
        shift: classes.shift,
        capacity: classes.capacity,
      })
      .from(classes)
      .innerJoin(courses, eq(classes.courseId, courses.id));

    const rows = institutionId
      ? await query.where(eq(classes.institutionId, institutionId)).orderBy(desc(classes.createdAt))
      : await query.orderBy(desc(classes.createdAt)).limit(50);

    res.json({ classes: rows });
  } catch (error) {
    console.error('Error fetching classes:', error);
    res.status(500).json({ error: 'Erro ao carregar turmas.' });
  }
});

academicRouter.post('/classes', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { institutionId, courseId, name, academicYear, gradeLevel, shift, capacity } =
      req.body as Record<string, unknown>;
    const instId = Number(institutionId);
    const cId = Number(courseId);

    const allowed = await hasInstitutionPermission(profile, instId, [
      'institution_admin',
      'director',
      'teacher',
      'trainer',
    ]);
    if (!allowed) {
      res.status(403).json({ error: 'Sem permissão para criar turmas nesta instituição.' });
      return;
    }

    if (!Number.isInteger(cId) || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Curso e nome da turma são obrigatórios.' });
      return;
    }

    const [created] = await db
      .insert(classes)
      .values({
        institutionId: instId,
        courseId: cId,
        name: name.trim().slice(0, 100),
        academicYear: (typeof academicYear === 'string' && academicYear.trim()) || '2026',
        gradeLevel: (typeof gradeLevel === 'string' && gradeLevel.trim()) || '10.ª Classe',
        shift: (typeof shift === 'string' && shift.trim()) || 'Manhã',
        capacity: typeof capacity === 'number' && capacity > 0 ? capacity : 40,
      })
      .returning();

    res.status(201).json({ classItem: created });
  } catch (error) {
    console.error('Error creating class:', error);
    res.status(500).json({ error: 'Erro ao criar turma.' });
  }
});

// Subjects (Disciplinas)
academicRouter.get('/subjects', async (req: AuthRequest, res) => {
  try {
    const institutionId = req.query.institutionId ? Number(req.query.institutionId) : null;
    const query = db
      .select({
        id: subjects.id,
        institutionId: subjects.institutionId,
        courseId: subjects.courseId,
        courseTitle: courses.title,
        classId: subjects.classId,
        teacherId: subjects.teacherId,
        teacherName: profiles.fullName,
        name: subjects.name,
        code: subjects.code,
        description: subjects.description,
        isTechnology: subjects.isTechnology,
        syllabusUnits: subjects.syllabusUnits,
      })
      .from(subjects)
      .innerJoin(courses, eq(subjects.courseId, courses.id))
      .innerJoin(profiles, eq(subjects.teacherId, profiles.id));

    const rows = institutionId
      ? await query.where(eq(subjects.institutionId, institutionId)).orderBy(desc(subjects.createdAt))
      : await query.orderBy(desc(subjects.createdAt)).limit(60);

    res.json({
      subjects: rows.map((r) => ({
        ...r,
        isTechnology: isTechnologySubject(r.name, r.description, r.isTechnology),
      })),
    });
  } catch (error) {
    console.error('Error fetching subjects:', error);
    res.status(500).json({ error: 'Erro ao carregar disciplinas.' });
  }
});

academicRouter.post('/subjects', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { institutionId, courseId, classId, name, code, description, syllabusUnits, isTechnology } =
      req.body as Record<string, unknown>;
    const instId = Number(institutionId);
    const cId = Number(courseId);

    const allowed = await hasInstitutionPermission(profile, instId, [
      'institution_admin',
      'director',
      'teacher',
      'trainer',
    ]);
    if (!allowed) {
      res.status(403).json({ error: 'Sem permissão para criar disciplinas.' });
      return;
    }

    if (!Number.isInteger(cId) || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Curso e nome da disciplina são obrigatórios.' });
      return;
    }

    const units = Array.isArray(syllabusUnits)
      ? syllabusUnits.filter((u): u is string => typeof u === 'string').slice(0, 25)
      : ['Unidade 1: Introdução e Fundamentos'];

    const descText = typeof description === 'string' ? description.trim().slice(0, 1000) : null;
    const resolvedTech =
      typeof isTechnology === 'boolean'
        ? isTechnology
        : isTechnologySubject(name.trim(), descText, false);

    const [created] = await db
      .insert(subjects)
      .values({
        institutionId: instId,
        courseId: cId,
        classId: typeof classId === 'number' ? classId : null,
        teacherId: profile.id,
        name: name.trim().slice(0, 120),
        code: (typeof code === 'string' && code.trim()) || `DISC-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        description: descText,
        isTechnology: resolvedTech,
        syllabusUnits: units,
      })
      .returning();

    res.status(201).json({ subject: created });
  } catch (error) {
    console.error('Error creating subject:', error);
    res.status(500).json({ error: 'Erro ao criar disciplina.' });
  }
});

// Enrollments
academicRouter.get('/enrollments', async (req: AuthRequest, res) => {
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
          id: enrollments.id,
          courseId: enrollments.courseId,
          courseTitle: courses.title,
          classId: enrollments.classId,
          studentId: enrollments.studentId,
          studentName: profiles.fullName,
          studentEmail: profiles.email,
          status: enrollments.status,
          enrolledAt: enrollments.enrolledAt,
        })
        .from(enrollments)
        .innerJoin(courses, eq(enrollments.courseId, courses.id))
        .innerJoin(profiles, eq(enrollments.studentId, profiles.id))
        .where(
          isStaff
            ? eq(enrollments.institutionId, institutionId)
            : and(eq(enrollments.institutionId, institutionId), eq(enrollments.studentId, profile.id)),
        );
      res.json({ enrollments: rows });
      return;
    }

    const mine = await db
      .select({
        id: enrollments.id,
        institutionId: enrollments.institutionId,
        courseId: enrollments.courseId,
        courseTitle: courses.title,
        classId: enrollments.classId,
        status: enrollments.status,
        enrolledAt: enrollments.enrolledAt,
      })
      .from(enrollments)
      .innerJoin(courses, eq(enrollments.courseId, courses.id))
      .where(eq(enrollments.studentId, profile.id));

    res.json({ enrollments: mine });
  } catch (error) {
    console.error('Error fetching enrollments:', error);
    res.status(500).json({ error: 'Erro ao carregar matrículas.' });
  }
});

academicRouter.post('/enrollments', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { courseId, classId } = req.body as Record<string, unknown>;
    const cId = Number(courseId);
    if (!Number.isInteger(cId) || cId <= 0) {
      res.status(400).json({ error: 'Curso inválido.' });
      return;
    }

    const [course] = await db.select().from(courses).where(eq(courses.id, cId));
    if (!course) {
      res.status(404).json({ error: 'Curso não encontrado.' });
      return;
    }

    // Ensure student membership exists in the institution
    await db
      .insert(memberships)
      .values({
        profileId: profile.id,
        institutionId: course.institutionId,
        role: 'student',
        status: 'active',
      })
      .onConflictDoNothing();

    const [enrollment] = await db
      .insert(enrollments)
      .values({
        institutionId: course.institutionId,
        studentId: profile.id,
        courseId: cId,
        classId: typeof classId === 'number' ? classId : null,
        status: 'active',
      })
      .onConflictDoUpdate({
        target: [enrollments.studentId, enrollments.courseId],
        set: { status: 'active' },
      })
      .returning();

    res.status(201).json({ enrollment });
  } catch (error) {
    console.error('Error enrolling:', error);
    res.status(500).json({ error: 'Erro ao efectuar inscrição.' });
  }
});

// Lessons & Documents
academicRouter.get('/lessons', async (req: AuthRequest, res) => {
  try {
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
    const rows = subjectId
      ? await db.select().from(lessons).where(eq(lessons.subjectId, subjectId))
      : await db.select().from(lessons).orderBy(desc(lessons.createdAt)).limit(50);
    res.json({ lessons: rows });
  } catch (error) {
    console.error('Error fetching lessons:', error);
    res.status(500).json({ error: 'Erro ao carregar aulas.' });
  }
});

academicRouter.post('/lessons', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { institutionId, subjectId, unitTitle, title, summary, scheduledAt } =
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
      res.status(403).json({ error: 'Sem permissão para publicar aulas.' });
      return;
    }

    if (!Number.isInteger(subId) || typeof title !== 'string' || !title.trim()) {
      res.status(400).json({ error: 'Disciplina e título da aula são obrigatórios.' });
      return;
    }

    const [created] = await db
      .insert(lessons)
      .values({
        institutionId: instId,
        subjectId: subId,
        unitTitle: (typeof unitTitle === 'string' && unitTitle.trim()) || 'Unidade 1',
        title: title.trim().slice(0, 140),
        summary: typeof summary === 'string' ? summary.trim().slice(0, 1500) : null,
        scheduledAt: typeof scheduledAt === 'string' ? scheduledAt.trim() : null,
      })
      .returning();

    res.status(201).json({ lesson: created });
  } catch (error) {
    console.error('Error creating lesson:', error);
    res.status(500).json({ error: 'Erro ao criar aula.' });
  }
});

academicRouter.get('/documents', async (req: AuthRequest, res) => {
  try {
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
    const classroomId = req.query.classroomId ? Number(req.query.classroomId) : null;

    let rows;
    if (classroomId) {
      rows = await db.select().from(documents).where(eq(documents.classroomId, classroomId));
    } else if (subjectId) {
      rows = await db.select().from(documents).where(eq(documents.subjectId, subjectId));
    } else {
      rows = await db.select().from(documents).orderBy(desc(documents.createdAt)).limit(50);
    }
    res.json({ documents: rows });
  } catch (error) {
    console.error('Error listing documents:', error);
    res.status(500).json({ error: 'Erro ao listar documentos.' });
  }
});

academicRouter.post('/documents', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const { institutionId, subjectId, classroomId, title, fileName, mimeType, fileSize, contentData, license } =
      req.body as Record<string, unknown>;
    const instId = Number(institutionId);
    const allowed = await hasInstitutionPermission(profile, instId, [
      'institution_admin',
      'director',
      'teacher',
      'trainer',
    ]);
    if (!allowed) {
      res.status(403).json({ error: 'Apenas docentes autorizados podem carregar documentos.' });
      return;
    }

    if (typeof title !== 'string' || !title.trim() || typeof fileName !== 'string' || !fileName.trim()) {
      res.status(400).json({ error: 'Título e ficheiro são obrigatórios.' });
      return;
    }

    const boundedData = typeof contentData === 'string' ? contentData.slice(0, 1500000) : null;

    const [doc] = await db
      .insert(documents)
      .values({
        institutionId: instId,
        subjectId: typeof subjectId === 'number' ? subjectId : null,
        classroomId: typeof classroomId === 'number' ? classroomId : null,
        uploaderId: profile.id,
        title: title.trim().slice(0, 140),
        fileName: fileName.trim().slice(0, 140),
        mimeType: (typeof mimeType === 'string' && mimeType.trim()) || 'application/pdf',
        fileSize: typeof fileSize === 'number' ? fileSize : 0,
        contentData: boundedData,
        license: (typeof license === 'string' && license.trim()) || 'Uso Educativo Institucional',
      })
      .returning();

    if (typeof classroomId === 'number') {
      broadcastToRoom(classroomId, {
        type: 'classroom:doc-added',
        document: doc,
      });
    }

    res.status(201).json({ document: doc });
  } catch (error) {
    console.error('Error uploading document:', error);
    res.status(500).json({ error: 'Erro ao carregar documento.' });
  }
});

// Virtual Classrooms
academicRouter.get('/classrooms', async (req: AuthRequest, res) => {
  try {
    const institutionId = req.query.institutionId ? Number(req.query.institutionId) : null;
    const baseQuery = db
      .select({
        id: classrooms.id,
        institutionId: classrooms.institutionId,
        subjectId: classrooms.subjectId,
        subjectName: subjects.name,
        subjectDescription: subjects.description,
        subjectIsTechnology: subjects.isTechnology,
        classId: classrooms.classId,
        hostId: classrooms.hostId,
        hostName: profiles.fullName,
        title: classrooms.title,
        description: classrooms.description,
        roomCode: classrooms.roomCode,
        scheduledDate: classrooms.scheduledDate,
        startTime: classrooms.startTime,
        durationMinutes: classrooms.durationMinutes,
        modality: classrooms.modality,
        visibility: classrooms.visibility,
        requiresApproval: classrooms.requiresApproval,
        status: classrooms.status,
        isLocked: classrooms.isLocked,
        recordingConsent: classrooms.recordingConsent,
        allowStudentDraw: classrooms.allowStudentDraw,
        slides: classrooms.slides,
        activeSlideIndex: classrooms.activeSlideIndex,
        createdAt: classrooms.createdAt,
      })
      .from(classrooms)
      .innerJoin(subjects, eq(classrooms.subjectId, subjects.id))
      .innerJoin(profiles, eq(classrooms.hostId, profiles.id));

    const rows = institutionId
      ? await baseQuery.where(eq(classrooms.institutionId, institutionId)).orderBy(desc(classrooms.createdAt))
      : await baseQuery.orderBy(desc(classrooms.createdAt)).limit(50);

    res.json({
      classrooms: rows.map((r) => ({
        ...r,
        subjectIsTechnology: isTechnologySubject(r.subjectName, r.subjectDescription, r.subjectIsTechnology),
      })),
    });
  } catch (error) {
    console.error('Error listing classrooms:', error);
    res.status(500).json({ error: 'Erro ao carregar salas virtuais.' });
  }
});

academicRouter.post('/classrooms', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const {
      institutionId,
      subjectId,
      classId,
      title,
      description,
      scheduledDate,
      startTime,
      durationMinutes,
      modality,
      visibility,
      requiresApproval,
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
      res.status(403).json({ error: 'Apenas professores verificados e gestores podem criar salas virtuais.' });
      return;
    }

    if (!Number.isInteger(subId) || typeof title !== 'string' || !title.trim()) {
      res.status(400).json({ error: 'Disciplina e título da aula são obrigatórios.' });
      return;
    }

    const roomCode = makeRoomCode();
    const [created] = await db
      .insert(classrooms)
      .values({
        institutionId: instId,
        subjectId: subId,
        classId: typeof classId === 'number' ? classId : null,
        hostId: profile.id,
        title: title.trim().slice(0, 140),
        description: typeof description === 'string' ? description.trim().slice(0, 1000) : null,
        roomCode,
        scheduledDate: (typeof scheduledDate === 'string' && scheduledDate) || new Date().toISOString().slice(0, 10),
        startTime: (typeof startTime === 'string' && startTime) || '09:00',
        durationMinutes: typeof durationMinutes === 'number' && durationMinutes > 0 ? durationMinutes : 60,
        modality: ['video', 'audio', 'presentation'].includes(String(modality)) ? String(modality) : 'video',
        visibility: ['class', 'institution', 'public'].includes(String(visibility)) ? String(visibility) : 'institution',
        requiresApproval: Boolean(requiresApproval),
        status: 'scheduled',
        slides: [],
        activeSlideIndex: 0,
      })
      .returning();

    await db.insert(classroomWhiteboards).values({
      classroomId: created.id,
      elements: [],
    });

    res.status(201).json({ classroom: created });
  } catch (error) {
    console.error('Error creating classroom:', error);
    res.status(500).json({ error: 'Erro ao criar sala virtual.' });
  }
});

academicRouter.post('/classrooms/join-by-code', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const roomCode = String((req.body as Record<string, unknown>).roomCode || '')
      .trim()
      .toUpperCase();

    if (!roomCode) {
      res.status(400).json({ error: 'Introduza o código da sala.' });
      return;
    }

    const [room] = await db.select().from(classrooms).where(eq(classrooms.roomCode, roomCode));
    if (!room) {
      res.status(404).json({ error: 'Sala não encontrada com esse código.' });
      return;
    }

    if (room.visibility !== 'public' && room.hostId !== profile.id && profile.globalRole !== 'superadmin') {
      const isMember = await hasInstitutionPermission(profile, room.institutionId, [
        'institution_admin',
        'director',
        'teacher',
        'trainer',
        'student',
      ]);
      if (!isMember) {
        res.status(403).json({ error: 'Esta sala é restrita aos membros da instituição.' });
        return;
      }
    }

    if (room.isLocked && room.hostId !== profile.id) {
      res.status(403).json({ error: 'Esta sala encontra-se bloqueada pelo docente.' });
      return;
    }

    if (room.status === 'ended' && room.hostId !== profile.id && profile.globalRole !== 'superadmin') {
      res.status(403).json({ error: 'Esta aula já foi terminada pelo professor.' });
      return;
    }

    if (room.hostId !== profile.id && profile.globalRole !== 'superadmin') {
      const [participant] = await db
        .select()
        .from(classroomParticipants)
        .where(
          and(
            eq(classroomParticipants.classroomId, room.id),
            eq(classroomParticipants.profileId, profile.id),
          ),
        );
      if (participant?.blockedForSession) {
        res.status(403).json({
          error:
            'Acesso bloqueado nesta aula por excesso de saídas (mais de 3 saídas). Poderá participar na próxima aula.',
        });
        return;
      }
    }

    res.json({ classroom: room });
  } catch (error) {
    console.error('Error joining room by code:', error);
    res.status(500).json({ error: 'Erro ao aceder à sala.' });
  }
});

academicRouter.get('/classrooms/:id', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const classroomId = Number(req.params.id);
    const [room] = await db
      .select({
        id: classrooms.id,
        institutionId: classrooms.institutionId,
        subjectId: classrooms.subjectId,
        subjectName: subjects.name,
        subjectDescription: subjects.description,
        subjectIsTechnology: subjects.isTechnology,
        hostId: classrooms.hostId,
        hostName: profiles.fullName,
        title: classrooms.title,
        description: classrooms.description,
        roomCode: classrooms.roomCode,
        scheduledDate: classrooms.scheduledDate,
        startTime: classrooms.startTime,
        durationMinutes: classrooms.durationMinutes,
        modality: classrooms.modality,
        visibility: classrooms.visibility,
        requiresApproval: classrooms.requiresApproval,
        status: classrooms.status,
        isLocked: classrooms.isLocked,
        recordingConsent: classrooms.recordingConsent,
        allowStudentDraw: classrooms.allowStudentDraw,
        slides: classrooms.slides,
        activeSlideIndex: classrooms.activeSlideIndex,
      })
      .from(classrooms)
      .innerJoin(subjects, eq(classrooms.subjectId, subjects.id))
      .innerJoin(profiles, eq(classrooms.hostId, profiles.id))
      .where(eq(classrooms.id, classroomId));

    if (!room) {
      res.status(404).json({ error: 'Sala virtual não encontrada.' });
      return;
    }

    if (room.hostId !== profile.id && profile.globalRole !== 'superadmin') {
      const [myParticipant] = await db
        .select()
        .from(classroomParticipants)
        .where(
          and(
            eq(classroomParticipants.classroomId, classroomId),
            eq(classroomParticipants.profileId, profile.id),
          ),
        );
      if (myParticipant?.blockedForSession) {
        res.status(403).json({
          error:
            'Foi expulso e bloqueado desta aula por ultrapassar 3 saídas. Poderá participar na próxima aula.',
        });
        return;
      }
      if (room.status === 'ended') {
        res.status(403).json({ error: 'Esta aula já foi terminada pelo professor.' });
        return;
      }
    }

    const chatRows = await db
      .select({
        id: messages.id,
        senderId: messages.senderId,
        senderName: profiles.fullName,
        content: messages.content,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .innerJoin(profiles, eq(messages.senderId, profiles.id))
      .where(eq(messages.classroomId, classroomId))
      .orderBy(messages.createdAt);

    const polls = await db
      .select()
      .from(classroomPolls)
      .where(eq(classroomPolls.classroomId, classroomId))
      .orderBy(desc(classroomPolls.createdAt));

    const docs = await db
      .select()
      .from(documents)
      .where(eq(documents.classroomId, classroomId));

    const [wb] = await db
      .select()
      .from(classroomWhiteboards)
      .where(eq(classroomWhiteboards.classroomId, classroomId));

    const participants = await db
      .select({
        profileId: classroomParticipants.profileId,
        fullName: profiles.fullName,
        role: classroomParticipants.role,
        status: classroomParticipants.status,
        isMuted: classroomParticipants.isMuted,
        handRaised: classroomParticipants.handRaised,
        leaveCount: classroomParticipants.leaveCount,
        blockedForSession: classroomParticipants.blockedForSession,
        presenceConfirmed: classroomParticipants.presenceConfirmed,
        activeSeconds: classroomParticipants.activeSeconds,
      })
      .from(classroomParticipants)
      .innerJoin(profiles, eq(classroomParticipants.profileId, profiles.id))
      .where(eq(classroomParticipants.classroomId, classroomId));

    const attendanceRows =
      room.status === 'ended'
        ? participants
            .filter((p) => p.role === 'student')
            .map((p) => ({
              studentId: p.profileId,
              fullName: p.fullName,
              status: p.presenceConfirmed && !p.blockedForSession ? 'present' : 'absent',
              presenceConfirmed: p.presenceConfirmed,
              activeSeconds: p.activeSeconds,
              durationMinutes: Math.max(1, Math.round(p.activeSeconds / 60)),
              leaveCount: p.leaveCount,
              blockedForSession: p.blockedForSession,
            }))
        : [];

    res.json({
      classroom: {
        ...room,
        subjectIsTechnology: isTechnologySubject(
          room.subjectName,
          room.subjectDescription,
          room.subjectIsTechnology,
        ),
      },
      messages: chatRows,
      polls,
      documents: docs,
      whiteboardElements: wb?.elements ?? [],
      participants,
      attendanceReport: attendanceRows,
    });
  } catch (error) {
    console.error('Error loading classroom detail:', error);
    res.status(500).json({ error: 'Erro ao carregar dados da sala.' });
  }
});

academicRouter.post('/classrooms/:id/slides', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const classroomId = Number(req.params.id);
    const [room] = await db.select().from(classrooms).where(eq(classrooms.id, classroomId));
    if (!room) {
      res.status(404).json({ error: 'Sala não encontrada.' });
      return;
    }

    const allowed =
      room.hostId === profile.id ||
      (await hasInstitutionPermission(profile, room.institutionId, ['institution_admin', 'director']));
    if (!allowed) {
      res.status(403).json({ error: 'Apenas o docente responsável pode gerir os slides da aula.' });
      return;
    }

    const { slides, activeSlideIndex } = req.body as {
      slides?: Array<{ id: string; title: string; content?: string; imageData?: string; mimeType?: string }>;
      activeSlideIndex?: number;
    };

    const sanitizedSlides = Array.isArray(slides)
      ? slides.slice(0, 40).map((s, idx) => ({
          id: String(s.id || `slide-${idx + 1}`),
          title: String(s.title || `Diapositivo ${idx + 1}`).slice(0, 140),
          content: typeof s.content === 'string' ? s.content.slice(0, 4000) : undefined,
          imageData: typeof s.imageData === 'string' ? s.imageData.slice(0, 1500000) : undefined,
          mimeType: typeof s.mimeType === 'string' ? s.mimeType : undefined,
        }))
      : room.slides;

    const nextIdx =
      typeof activeSlideIndex === 'number' && Number.isInteger(activeSlideIndex)
        ? Math.max(0, Math.min(activeSlideIndex, Math.max(0, sanitizedSlides.length - 1)))
        : room.activeSlideIndex;

    const [updated] = await db
      .update(classrooms)
      .set({ slides: sanitizedSlides, activeSlideIndex: nextIdx })
      .where(eq(classrooms.id, classroomId))
      .returning();

    broadcastToRoom(classroomId, {
      type: 'classroom:slide-sync',
      slides: updated.slides,
      activeSlideIndex: updated.activeSlideIndex,
    });

    res.json({ slides: updated.slides, activeSlideIndex: updated.activeSlideIndex });
  } catch (error) {
    console.error('Error saving classroom slides:', error);
    res.status(500).json({ error: 'Erro ao guardar apresentação de slides.' });
  }
});

academicRouter.get('/classrooms/:id/attendance-report', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const classroomId = Number(req.params.id);
    const [room] = await db.select().from(classrooms).where(eq(classrooms.id, classroomId));
    if (!room) {
      res.status(404).json({ error: 'Sala não encontrada.' });
      return;
    }

    const allowed =
      room.hostId === profile.id ||
      (await hasInstitutionPermission(profile, room.institutionId, ['institution_admin', 'director', 'teacher', 'trainer']));
    if (!allowed) {
      res.status(403).json({ error: 'Sem permissão para consultar a lista de presenças.' });
      return;
    }

    const rows = await db
      .select({
        studentId: classroomParticipants.profileId,
        fullName: profiles.fullName,
        email: profiles.email,
        role: classroomParticipants.role,
        presenceConfirmed: classroomParticipants.presenceConfirmed,
        activeSeconds: classroomParticipants.activeSeconds,
        leaveCount: classroomParticipants.leaveCount,
        blockedForSession: classroomParticipants.blockedForSession,
      })
      .from(classroomParticipants)
      .innerJoin(profiles, eq(classroomParticipants.profileId, profiles.id))
      .where(
        and(
          eq(classroomParticipants.classroomId, classroomId),
          eq(classroomParticipants.role, 'student'),
        ),
      );

    const attendanceReport = rows
      .map((p) => ({
        studentId: p.studentId,
        fullName: p.fullName,
        email: p.email,
        status: p.presenceConfirmed && !p.blockedForSession ? 'present' : 'absent',
        presenceConfirmed: p.presenceConfirmed,
        activeSeconds: p.activeSeconds,
        durationMinutes: Math.max(1, Math.round(p.activeSeconds / 60)),
        leaveCount: p.leaveCount,
        blockedForSession: p.blockedForSession,
      }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt'));

    res.json({ room, attendanceReport });
  } catch (error) {
    console.error('Error loading attendance report:', error);
    res.status(500).json({ error: 'Erro ao obter lista de presenças.' });
  }
});

academicRouter.patch('/classrooms/:id/status', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const classroomId = Number(req.params.id);
    const [room] = await db.select().from(classrooms).where(eq(classrooms.id, classroomId));
    if (!room) {
      res.status(404).json({ error: 'Sala não encontrada.' });
      return;
    }

    const allowed =
      room.hostId === profile.id ||
      (await hasInstitutionPermission(profile, room.institutionId, ['institution_admin', 'director']));
    if (!allowed) {
      res.status(403).json({ error: 'Apenas o docente responsável pode alterar o estado da sala.' });
      return;
    }

    const { status, isLocked, recordingConsent, allowStudentDraw } = req.body as Record<string, unknown>;
    if (status === 'ended') {
      const finalized = await finalizeRoomFromRealtime(classroomId);
      res.json({ classroom: finalized.room, attendanceReport: finalized.attendanceReport });
      return;
    }

    const updates: Record<string, unknown> = {};
    if (typeof status === 'string' && ['scheduled', 'live'].includes(status)) {
      updates.status = status;
    }
    if (typeof isLocked === 'boolean') updates.isLocked = isLocked;
    if (typeof recordingConsent === 'boolean') updates.recordingConsent = recordingConsent;
    if (typeof allowStudentDraw === 'boolean') updates.allowStudentDraw = allowStudentDraw;

    const [updated] = await db
      .update(classrooms)
      .set(updates)
      .where(eq(classrooms.id, classroomId))
      .returning();

    res.json({ classroom: updated });
  } catch (error) {
    console.error('Error updating classroom status:', error);
    res.status(500).json({ error: 'Erro ao actualizar sala.' });
  }
});

academicRouter.post('/classrooms/:id/polls', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const classroomId = Number(req.params.id);
    const [room] = await db.select().from(classrooms).where(eq(classrooms.id, classroomId));
    if (!room || (room.hostId !== profile.id && profile.globalRole !== 'superadmin')) {
      res.status(403).json({ error: 'Apenas o docente anfitrião pode criar sondagens.' });
      return;
    }

    const { question, options } = req.body as { question: string; options: string[] };
    if (!question?.trim() || !Array.isArray(options) || options.length < 2) {
      res.status(400).json({ error: 'Indique a pergunta e pelo menos duas opções.' });
      return;
    }

    const [poll] = await db
      .insert(classroomPolls)
      .values({
        classroomId,
        createdBy: profile.id,
        question: question.trim().slice(0, 240),
        options: options.map((o) => String(o).trim().slice(0, 120)).slice(0, 6),
        votes: {},
      })
      .returning();

    res.status(201).json({ poll });
  } catch (error) {
    console.error('Error creating poll:', error);
    res.status(500).json({ error: 'Erro ao criar sondagem.' });
  }
});

academicRouter.post('/classrooms/:id/polls/:pollId/vote', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const pollId = Number(req.params.pollId);
    const optionIndex = Number((req.body as Record<string, unknown>).optionIndex);
    const [poll] = await db.select().from(classroomPolls).where(eq(classroomPolls.id, pollId));
    if (!poll || !poll.isOpen) {
      res.status(404).json({ error: 'Sondagem encerrada ou inexistente.' });
      return;
    }
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= poll.options.length) {
      res.status(400).json({ error: 'Opção inválida.' });
      return;
    }

    const nextVotes = { ...poll.votes, [String(profile.id)]: optionIndex };
    const [updated] = await db
      .update(classroomPolls)
      .set({ votes: nextVotes })
      .where(eq(classroomPolls.id, pollId))
      .returning();

    res.json({ poll: updated });
  } catch (error) {
    console.error('Error voting in poll:', error);
    res.status(500).json({ error: 'Erro ao registar voto.' });
  }
});
