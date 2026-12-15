import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  attendance,
  classroomParticipants,
  classrooms,
  notifications,
  profiles,
} from '../db/schema.ts';
import type { ClassroomAttendanceEntry } from '../types.ts';

export const TEN_MINUTES_SECONDS = 600;
export const MAX_STUDENT_EXITS = 3;

const TECH_SUBJECT_REGEX =
  /\b(tecnolog\w*|tic|ti|inform[aá]tic\w*|computa[cç][aã]o|programa[cç][aã]o|software|hardware|redes|rob[oó]tica|electr[oó]nic\w*|eletr[oó]nic\w*|sistemas|base de dados|intelig[eê]ncia artificial|desenvolvimento web|ciberseguran[cç]a|engenharia inform[aá]tica|ci[eê]ncia da computa[cç][aã]o|multim[eé]dia|telecomunica[cç][oõ]es|algoritm\w*|python|javascript|dados)\b/i;

export function isTechnologySubject(
  name: string,
  description?: string | null,
  explicitFlag?: boolean,
): boolean {
  if (explicitFlag === true) return true;
  return TECH_SUBJECT_REGEX.test(`${name} ${description || ''}`);
}

export async function finalizeClassroomAttendance(
  classroomId: number,
  activeElapsedByProfile?: Map<number, number>,
): Promise<{
  room: typeof classrooms.$inferSelect | null;
  attendanceReport: ClassroomAttendanceEntry[];
  hostNotification: typeof notifications.$inferSelect | null;
}> {
  const [room] = await db
    .update(classrooms)
    .set({ status: 'ended' })
    .where(eq(classrooms.id, classroomId))
    .returning();

  if (!room) {
    return { room: null, attendanceReport: [], hostNotification: null };
  }

  const participantRows = await db
    .select({
      participantId: classroomParticipants.id,
      profileId: classroomParticipants.profileId,
      fullName: profiles.fullName,
      email: profiles.email,
      role: classroomParticipants.role,
      status: classroomParticipants.status,
      leaveCount: classroomParticipants.leaveCount,
      blockedForSession: classroomParticipants.blockedForSession,
      presenceConfirmed: classroomParticipants.presenceConfirmed,
      activeSeconds: classroomParticipants.activeSeconds,
    })
    .from(classroomParticipants)
    .innerJoin(profiles, eq(classroomParticipants.profileId, profiles.id))
    .where(
      and(
        eq(classroomParticipants.classroomId, classroomId),
        eq(classroomParticipants.role, 'student'),
      ),
    );

  const today = new Date().toISOString().slice(0, 10);
  const report: ClassroomAttendanceEntry[] = [];

  for (const p of participantRows) {
    const extraSec = activeElapsedByProfile?.get(p.profileId) ?? 0;
    const totalSeconds = Math.max(0, p.activeSeconds + extraSec);
    const confirmed = p.presenceConfirmed || totalSeconds >= TEN_MINUTES_SECONDS;
    const finalStatus = confirmed && !p.blockedForSession ? 'present' : 'absent';
    const durationMinutes = Math.max(1, Math.round(totalSeconds / 60));

    await db
      .update(classroomParticipants)
      .set({
        activeSeconds: totalSeconds,
        presenceConfirmed: confirmed,
        leftAt: new Date(),
      })
      .where(eq(classroomParticipants.id, p.participantId));

    const justification = p.blockedForSession
      ? 'Expulso por ultrapassar o limite de 3 saídas'
      : confirmed
        ? 'Presença automática confirmada após 10 minutos em sala'
        : 'Permanência inferior a 10 minutos na sala';

    const existing = await db
      .select({ id: attendance.id })
      .from(attendance)
      .where(
        and(
          eq(attendance.classroomId, classroomId),
          eq(attendance.studentId, p.profileId),
        ),
      );

    if (existing.length > 0) {
      await db
        .update(attendance)
        .set({
          status: finalStatus,
          durationMinutes,
          justification,
          updatedAt: new Date(),
        })
        .where(eq(attendance.id, existing[0].id));
    } else {
      await db.insert(attendance).values({
        institutionId: room.institutionId,
        subjectId: room.subjectId,
        classroomId,
        studentId: p.profileId,
        recordedBy: room.hostId,
        date: today,
        status: finalStatus,
        durationMinutes,
        justification,
      });
    }

    report.push({
      studentId: p.profileId,
      fullName: p.fullName,
      email: p.email,
      status: finalStatus,
      presenceConfirmed: confirmed,
      activeSeconds: totalSeconds,
      durationMinutes,
      leaveCount: p.leaveCount,
      blockedForSession: p.blockedForSession,
    });
  }

  report.sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt'));

  const presentStudents = report.filter((r) => r.status === 'present');
  const absentStudents = report.filter((r) => r.status !== 'present');
  const summaryBody =
    report.length === 0
      ? `Aula "${room.title}" terminada sem participantes estudantes registados.`
      : `Aula "${room.title}" terminada. Presentes (${presentStudents.length}): ${
          presentStudents.map((s) => s.fullName).join(', ') || 'Nenhum'
        }. Ausentes (${absentStudents.length}): ${
          absentStudents.map((s) => s.fullName).join(', ') || 'Nenhum'
        }.`;

  const [hostNotification] = await db
    .insert(notifications)
    .values({
      profileId: room.hostId,
      institutionId: room.institutionId,
      type: 'attendance_report',
      title: `Lista de Presenças · ${room.title}`,
      body: summaryBody.slice(0, 950),
      linkTarget: 'relatorios',
    })
    .returning();

  return { room, attendanceReport: report, hostNotification };
}
