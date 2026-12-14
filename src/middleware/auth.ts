import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq, and } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { profiles, memberships, institutions } from '../db/schema.ts';

const SUPERADMIN_EMAIL = 'oficiofaustino78@gmail.com';

export interface ProfileRecord {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  phone: string | null;
  bio: string | null;
  locale: string;
  globalRole: string;
  teacherVerified: boolean;
  darkMode: boolean;
  emailNotifications: boolean;
  isSuspended: boolean;
  suspensionReason: string | null;
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  profile?: ProfileRecord;
}

export async function getOrCreateProfile(decoded: DecodedIdToken): Promise<ProfileRecord> {
  const email = (decoded.email ?? '').toLowerCase();
  const isOwnerSuperadmin = email === SUPERADMIN_EMAIL;
  const fallbackName =
    decoded.name || (email ? email.split('@')[0] : 'Utilizador Sala Virtual');

  try {
    const [profile] = await db
      .insert(profiles)
      .values({
        uid: decoded.uid,
        email: decoded.email ?? '',
        fullName: fallbackName,
        avatarUrl: decoded.picture ?? null,
        globalRole: isOwnerSuperadmin ? 'superadmin' : 'user',
        teacherVerified: isOwnerSuperadmin,
      })
      .onConflictDoUpdate({
        target: profiles.uid,
        set: {
          email: decoded.email ?? '',
          ...(isOwnerSuperadmin ? { globalRole: 'superadmin', teacherVerified: true } : {}),
          updatedAt: new Date(),
        },
      })
      .returning();

    return profile;
  } catch (error) {
    console.error('Database profile upsert failed:', error);
    throw new Error('Falha ao sincronizar o perfil na base de dados.', { cause: error });
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sessão não autenticada.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Token de autenticação em falta.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const profile = await getOrCreateProfile(decoded);

    if (profile.isSuspended) {
      res.status(403).json({
        error: `Conta suspensa: ${profile.suspensionReason || 'Contacte a administração da SALA VIRTUAL.'}`,
      });
      return;
    }

    req.user = decoded;
    req.profile = profile;
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Sessão inválida ou expirada.' });
  }
};

export async function getUserInstitutionRole(
  profileId: number,
  institutionId: number,
): Promise<string | null> {
  const [row] = await db
    .select({ role: memberships.role, status: memberships.status })
    .from(memberships)
    .where(
      and(
        eq(memberships.profileId, profileId),
        eq(memberships.institutionId, institutionId),
      ),
    );
  if (!row || row.status !== 'active') {
    return null;
  }
  return row.role;
}

export async function hasInstitutionPermission(
  profile: ProfileRecord,
  institutionId: number,
  allowedRoles: string[],
): Promise<boolean> {
  if (profile.globalRole === 'superadmin') return true;
  const [inst] = await db
    .select({ ownerId: institutions.ownerId })
    .from(institutions)
    .where(eq(institutions.id, institutionId));
  if (inst && inst.ownerId === profile.id && allowedRoles.includes('institution_admin')) {
    return true;
  }
  const role = await getUserInstitutionRole(profile.id, institutionId);
  if (!role) return false;
  return allowedRoles.includes(role);
}
