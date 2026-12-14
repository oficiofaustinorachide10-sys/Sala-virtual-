import { Router } from 'express';
import { eq, desc, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import { db } from '../../db/index.ts';
import {
  institutions,
  courses,
  profiles,
  classrooms,
  certificates,
  libraryResources,
  contactLeads,
} from '../../db/schema.ts';

export const publicRouter = Router();

publicRouter.get('/catalog', async (_req, res) => {
  try {
    const approvedInstitutions = await db
      .select({
        id: institutions.id,
        name: institutions.name,
        slug: institutions.slug,
        type: institutions.type,
        province: institutions.province,
        city: institutions.city,
        description: institutions.description,
        plan: institutions.plan,
      })
      .from(institutions)
      .where(eq(institutions.status, 'approved'))
      .orderBy(desc(institutions.createdAt))
      .limit(24);

    const publicCourses = await db
      .select({
        id: courses.id,
        title: courses.title,
        code: courses.code,
        description: courses.description,
        level: courses.level,
        durationHours: courses.durationHours,
        isFreeCourse: courses.isFreeCourse,
        institutionName: institutions.name,
        instructorName: profiles.fullName,
      })
      .from(courses)
      .innerJoin(institutions, eq(courses.institutionId, institutions.id))
      .innerJoin(profiles, eq(courses.instructorId, profiles.id))
      .where(eq(courses.isPublic, true))
      .orderBy(desc(courses.createdAt))
      .limit(24);

    const publicLibrary = await db
      .select({
        id: libraryResources.id,
        title: libraryResources.title,
        author: libraryResources.author,
        category: libraryResources.category,
        description: libraryResources.description,
        license: libraryResources.license,
      })
      .from(libraryResources)
      .where(eq(libraryResources.isPublic, true))
      .orderBy(desc(libraryResources.createdAt))
      .limit(12);

    const [instCount] = await db.select({ count: sql<number>`count(*)::int` }).from(institutions);
    const [courseCount] = await db.select({ count: sql<number>`count(*)::int` }).from(courses);
    const [roomCount] = await db.select({ count: sql<number>`count(*)::int` }).from(classrooms);
    const [userCount] = await db.select({ count: sql<number>`count(*)::int` }).from(profiles);

    res.json({
      institutions: approvedInstitutions,
      courses: publicCourses,
      library: publicLibrary,
      stats: {
        institutions: instCount?.count ?? 0,
        courses: courseCount?.count ?? 0,
        classrooms: roomCount?.count ?? 0,
        users: userCount?.count ?? 0,
      },
    });
  } catch (error) {
    console.error('Failed to fetch public catalog:', error);
    res.status(500).json({ error: 'Não foi possível carregar o catálogo público.' });
  }
});

publicRouter.get('/certificates/validate/:code', async (req, res) => {
  try {
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!code || code.length < 6) {
      res.status(400).json({ error: 'Código de validação inválido.' });
      return;
    }

    const [cert] = await db
      .select()
      .from(certificates)
      .where(eq(certificates.validationCode, code));

    if (!cert) {
      res.status(404).json({ valid: false, error: 'Certificado não encontrado.' });
      return;
    }

    const verifyUrl = `${process.env.APP_URL || ''}/?cert=${encodeURIComponent(cert.validationCode)}`;
    const qrDataUrl = await QRCode.toDataURL(verifyUrl, { margin: 1, width: 160 });

    res.json({
      valid: !cert.revoked,
      certificate: {
        participantName: cert.participantName,
        courseTitle: cert.courseTitle,
        workloadHours: cert.workloadHours,
        institutionName: cert.institutionName,
        validationCode: cert.validationCode,
        issuedAt: cert.issuedAt,
        revoked: cert.revoked,
        qrDataUrl,
      },
    });
  } catch (error) {
    console.error('Certificate validation error:', error);
    res.status(500).json({ error: 'Erro ao validar certificado.' });
  }
});

publicRouter.post('/contact', async (req, res) => {
  try {
    const { name, email, institutionName, roleInterest, message } = req.body as Record<string, string>;
    if (!name?.trim() || !email?.trim() || !message?.trim()) {
      res.status(400).json({ error: 'Preencha o nome, correio electrónico e mensagem.' });
      return;
    }
    if (!email.includes('@')) {
      res.status(400).json({ error: 'Endereço de correio electrónico inválido.' });
      return;
    }

    const [lead] = await db
      .insert(contactLeads)
      .values({
        name: name.trim().slice(0, 120),
        email: email.trim().slice(0, 160),
        institutionName: institutionName?.trim().slice(0, 160) || null,
        roleInterest: roleInterest?.trim().slice(0, 60) || 'Instituição',
        message: message.trim().slice(0, 2000),
      })
      .returning();

    res.status(201).json({ success: true, leadId: lead.id });
  } catch (error) {
    console.error('Contact submission error:', error);
    res.status(500).json({ error: 'Erro ao enviar contacto.' });
  }
});
