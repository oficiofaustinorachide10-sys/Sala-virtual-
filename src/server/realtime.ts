import type { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { eq, and } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateProfile, hasInstitutionPermission } from '../middleware/auth.ts';
import { db } from '../db/index.ts';
import {
  classrooms,
  classroomParticipants,
  classroomWhiteboards,
  messages,
  attendance,
  profiles,
} from '../db/schema.ts';
import {
  TEN_MINUTES_SECONDS,
  MAX_STUDENT_EXITS,
  finalizeClassroomAttendance,
} from './classroomHelpers.ts';

interface ConnectedClient {
  ws: WebSocket;
  profileId: number;
  fullName: string;
  avatarUrl: string | null;
  roomId: number | null;
  role: string;
  isMuted: boolean;
  cameraOn: boolean;
  handRaised: boolean;
  leaveCount: number;
  presenceConfirmed: boolean;
  activeSeconds: number;
}

const clientsBySocket = new Map<WebSocket, ConnectedClient>();
const userSockets = new Map<number, Set<WebSocket>>();
const roomSockets = new Map<number, Set<WebSocket>>();
const presenceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const activeJoinedAtMs = new Map<string, number>();

function sessionKey(roomId: number, profileId: number): string {
  return `${roomId}:${profileId}`;
}

function clearStudentTimer(roomId: number, profileId: number) {
  const key = sessionKey(roomId, profileId);
  const existing = presenceTimers.get(key);
  if (existing) {
    clearTimeout(existing);
    presenceTimers.delete(key);
  }
}

export function pushNotificationToUser(profileId: number, payload: Record<string, unknown>) {
  const sockets = userSockets.get(profileId);
  if (!sockets) return;
  const serialized = JSON.stringify({ type: 'notification:new', payload });
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

export function broadcastToRoom(roomId: number, data: Record<string, unknown>, excludeWs?: WebSocket) {
  const sockets = roomSockets.get(roomId);
  if (!sockets) return;
  const serialized = JSON.stringify(data);
  for (const ws of sockets) {
    if (ws !== excludeWs && ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

async function getRoomParticipantsPayload(roomId: number) {
  const sockets = roomSockets.get(roomId);
  const dbRows = await db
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
    .where(eq(classroomParticipants.classroomId, roomId));

  const dbMap = new Map(dbRows.map((r) => [r.profileId, r]));
  const list: Array<{
    profileId: number;
    fullName: string;
    avatarUrl: string | null;
    role: string;
    isMuted: boolean;
    cameraOn: boolean;
    handRaised: boolean;
    leaveCount: number;
    presenceConfirmed: boolean;
    blockedForSession: boolean;
    online: boolean;
  }> = [];
  const seen = new Set<number>();

  if (sockets) {
    for (const ws of sockets) {
      const client = clientsBySocket.get(ws);
      if (client && !seen.has(client.profileId)) {
        seen.add(client.profileId);
        const dbRow = dbMap.get(client.profileId);
        list.push({
          profileId: client.profileId,
          fullName: client.fullName,
          avatarUrl: client.avatarUrl,
          role: client.role,
          isMuted: client.isMuted,
          cameraOn: client.cameraOn,
          handRaised: client.handRaised,
          leaveCount: dbRow?.leaveCount ?? client.leaveCount,
          presenceConfirmed: dbRow?.presenceConfirmed ?? client.presenceConfirmed,
          blockedForSession: dbRow?.blockedForSession ?? false,
          online: true,
        });
      }
    }
  }

  for (const r of dbRows) {
    if (!seen.has(r.profileId)) {
      list.push({
        profileId: r.profileId,
        fullName: r.fullName,
        avatarUrl: null,
        role: r.role,
        isMuted: r.isMuted,
        cameraOn: false,
        handRaised: false,
        leaveCount: r.leaveCount,
        presenceConfirmed: r.presenceConfirmed,
        blockedForSession: r.blockedForSession,
        online: false,
      });
    }
  }

  return list;
}

function scheduleStudentPresenceTimer(roomId: number, room: typeof classrooms.$inferSelect, profileId: number, priorActiveSeconds: number) {
  clearStudentTimer(roomId, profileId);
  const remainingSec = Math.max(0, TEN_MINUTES_SECONDS - priorActiveSeconds);
  const key = sessionKey(roomId, profileId);

  const timer = setTimeout(async () => {
    presenceTimers.delete(key);
    try {
      // Ensure student is still connected in this room
      const sockets = roomSockets.get(roomId);
      let stillPresent = false;
      if (sockets) {
        for (const ws of sockets) {
          const c = clientsBySocket.get(ws);
          if (c && c.profileId === profileId) {
            stillPresent = true;
            c.presenceConfirmed = true;
            c.activeSeconds = Math.max(c.activeSeconds, TEN_MINUTES_SECONDS);
            break;
          }
        }
      }
      if (!stillPresent) return;

      const joinedAt = activeJoinedAtMs.get(key);
      const elapsedSinceJoin = joinedAt ? Math.floor((Date.now() - joinedAt) / 1000) : remainingSec;
      const totalSeconds = Math.max(TEN_MINUTES_SECONDS, priorActiveSeconds + elapsedSinceJoin);

      await db
        .update(classroomParticipants)
        .set({
          presenceConfirmed: true,
          activeSeconds: totalSeconds,
        })
        .where(
          and(
            eq(classroomParticipants.classroomId, roomId),
            eq(classroomParticipants.profileId, profileId),
          ),
        );

      const today = new Date().toISOString().slice(0, 10);
      const existingAtt = await db
        .select({ id: attendance.id })
        .from(attendance)
        .where(
          and(
            eq(attendance.classroomId, roomId),
            eq(attendance.studentId, profileId),
          ),
        );

      const durationMinutes = Math.max(10, Math.round(totalSeconds / 60));
      if (existingAtt.length === 0) {
        await db.insert(attendance).values({
          institutionId: room.institutionId,
          subjectId: room.subjectId,
          classroomId: roomId,
          studentId: profileId,
          recordedBy: room.hostId,
          date: today,
          status: 'present',
          durationMinutes,
          justification: 'Presença automática confirmada após 10 minutos em sala',
        });
      } else {
        await db
          .update(attendance)
          .set({
            status: 'present',
            durationMinutes,
            justification: 'Presença automática confirmada após 10 minutos em sala',
            updatedAt: new Date(),
          })
          .where(eq(attendance.id, existingAtt[0].id));
      }

      broadcastToRoom(roomId, {
        type: 'room:presence-confirmed',
        profileId,
        participants: await getRoomParticipantsPayload(roomId),
      });
    } catch (error) {
      console.error('Error confirming 10-minute student presence:', error);
    }
  }, remainingSec * 1000);

  presenceTimers.set(key, timer);
}

async function handleClientDeparture(client: ConnectedClient, leftRoomId: number, notifySocketIfOpen: boolean) {
  roomSockets.get(leftRoomId)?.delete(client.ws);

  if (client.role === 'teacher') {
    // Professor disconnection resilience: keep classroom alive and notify students
    broadcastToRoom(leftRoomId, {
      type: 'room:host-status',
      hostConnected: false,
      message: 'O docente perdeu a ligação temporariamente. A sala permanece activa até ao seu regresso.',
      participants: await getRoomParticipantsPayload(leftRoomId),
    });
    return;
  }

  // Student exit tracking
  const key = sessionKey(leftRoomId, client.profileId);
  clearStudentTimer(leftRoomId, client.profileId);
  const joinedMs = activeJoinedAtMs.get(key);
  activeJoinedAtMs.delete(key);
  const elapsedSec = joinedMs ? Math.max(0, Math.floor((Date.now() - joinedMs) / 1000)) : 0;

  // Check if classroom is still active (if already ended, do not penalize student as an exit)
  const [room] = await db.select().from(classrooms).where(eq(classrooms.id, leftRoomId));
  if (!room || room.status === 'ended') {
    broadcastToRoom(leftRoomId, {
      type: 'room:participants',
      participants: await getRoomParticipantsPayload(leftRoomId),
    });
    return;
  }

  const [existing] = await db
    .select()
    .from(classroomParticipants)
    .where(
      and(
        eq(classroomParticipants.classroomId, leftRoomId),
        eq(classroomParticipants.profileId, client.profileId),
      ),
    );

  if (existing) {
    const newActiveSeconds = existing.activeSeconds + elapsedSec;
    const confirmed = existing.presenceConfirmed || newActiveSeconds >= TEN_MINUTES_SECONDS;
    const nextLeaveCount = existing.leaveCount + 1;
    const shouldBlock = existing.blockedForSession || nextLeaveCount > MAX_STUDENT_EXITS;

    await db
      .update(classroomParticipants)
      .set({
        status: shouldBlock ? 'removed' : 'left',
        leftAt: new Date(),
        activeSeconds: newActiveSeconds,
        presenceConfirmed: confirmed,
        leaveCount: nextLeaveCount,
        blockedForSession: shouldBlock,
      })
      .where(eq(classroomParticipants.id, existing.id));

    if (notifySocketIfOpen && client.ws.readyState === WebSocket.OPEN) {
      if (shouldBlock) {
        client.ws.send(
          JSON.stringify({
            type: 'room:blocked',
            leaveCount: nextLeaveCount,
            message:
              'Ultrapassou o limite de 3 saídas nesta aula. Foi expulso e bloqueado desta sala até à próxima aula.',
          }),
        );
      } else if (nextLeaveCount === MAX_STUDENT_EXITS) {
        client.ws.send(
          JSON.stringify({
            type: 'room:exit-warning',
            leaveCount: nextLeaveCount,
            message:
              'Atenção: atingiu 3 saídas (3/3). Na próxima saída será expulso e bloqueado desta aula.',
          }),
        );
      } else {
        client.ws.send(
          JSON.stringify({
            type: 'room:exit-warning',
            leaveCount: nextLeaveCount,
            message: `Saída registada (${nextLeaveCount}/3 permitidas nesta aula).`,
          }),
        );
      }
    }
  }

  broadcastToRoom(leftRoomId, {
    type: 'room:participants',
    participants: await getRoomParticipantsPayload(leftRoomId),
  });
}

export async function finalizeRoomFromRealtime(roomId: number) {
  const activeElapsedByProfile = new Map<number, number>();
  const sockets = roomSockets.get(roomId);
  const now = Date.now();

  if (sockets) {
    for (const ws of sockets) {
      const c = clientsBySocket.get(ws);
      if (c && c.role === 'student') {
        const key = sessionKey(roomId, c.profileId);
        clearStudentTimer(roomId, c.profileId);
        const joinedMs = activeJoinedAtMs.get(key);
        activeJoinedAtMs.delete(key);
        if (joinedMs) {
          activeElapsedByProfile.set(c.profileId, Math.max(0, Math.floor((now - joinedMs) / 1000)));
        }
      }
    }
  }

  const result = await finalizeClassroomAttendance(roomId, activeElapsedByProfile);
  if (result.hostNotification && result.room) {
    pushNotificationToUser(result.room.hostId, result.hostNotification);
  }
  broadcastToRoom(roomId, {
    type: 'room:ended',
    status: 'ended',
    attendanceReport: result.attendanceReport,
  });
  return result;
}

export function setupRealtimeServer(httpServer: HttpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type: string; [key: string]: unknown };

        if (msg.type === 'auth') {
          const token = typeof msg.token === 'string' ? msg.token : '';
          if (!token) {
            ws.send(JSON.stringify({ type: 'error', message: 'Token em falta.' }));
            return;
          }
          const decoded = await adminAuth.verifyIdToken(token);
          const profile = await getOrCreateProfile(decoded);
          if (profile.isSuspended) {
            ws.close(4003, 'Conta suspensa');
            return;
          }

          const client: ConnectedClient = {
            ws,
            profileId: profile.id,
            fullName: profile.fullName,
            avatarUrl: profile.avatarUrl,
            roomId: null,
            role: 'student',
            isMuted: false,
            cameraOn: false,
            handRaised: false,
            leaveCount: 0,
            presenceConfirmed: false,
            activeSeconds: 0,
          };
          clientsBySocket.set(ws, client);
          if (!userSockets.has(profile.id)) userSockets.set(profile.id, new Set());
          userSockets.get(profile.id)!.add(ws);

          ws.send(JSON.stringify({ type: 'auth:ok', profileId: profile.id }));
          return;
        }

        const client = clientsBySocket.get(ws);
        if (!client) {
          ws.send(JSON.stringify({ type: 'error', message: 'Autenticação necessária.' }));
          return;
        }

        if (msg.type === 'room:join') {
          const roomId = Number(msg.roomId);
          if (!Number.isInteger(roomId) || roomId <= 0) return;

          const [room] = await db.select().from(classrooms).where(eq(classrooms.id, roomId));
          if (!room) {
            ws.send(JSON.stringify({ type: 'error', message: 'Sala não encontrada.' }));
            return;
          }

          const isHost = room.hostId === client.profileId;
          if (room.isLocked && !isHost) {
            ws.send(JSON.stringify({ type: 'room:locked', message: 'A entrada nesta sala foi bloqueada pelo professor.' }));
            return;
          }

          if (room.status === 'ended' && !isHost) {
            ws.send(JSON.stringify({ type: 'room:ended', status: 'ended', message: 'Esta aula já foi terminada pelo professor.' }));
            return;
          }

          // Check existing participant record for block / prior presence
          const [existingParticipant] = await db
            .select()
            .from(classroomParticipants)
            .where(
              and(
                eq(classroomParticipants.classroomId, roomId),
                eq(classroomParticipants.profileId, client.profileId),
              ),
            );

          if (!isHost && existingParticipant?.blockedForSession) {
            ws.send(
              JSON.stringify({
                type: 'room:blocked',
                leaveCount: existingParticipant.leaveCount,
                message:
                  'Acesso bloqueado nesta aula por excesso de saídas (mais de 3 saídas). Poderá participar na próxima aula.',
              }),
            );
            return;
          }

          // Leave previous room cleanly if switching rooms
          if (client.roomId && client.roomId !== roomId) {
            const prevRoomId = client.roomId;
            client.roomId = null;
            await handleClientDeparture(client, prevRoomId, false);
          }

          const role = isHost ? 'teacher' : 'student';
          client.roomId = roomId;
          client.role = role;
          client.isMuted = existingParticipant?.isMuted ?? false;
          client.leaveCount = existingParticipant?.leaveCount ?? 0;
          client.presenceConfirmed = existingParticipant?.presenceConfirmed ?? false;
          client.activeSeconds = existingParticipant?.activeSeconds ?? 0;

          // If host joins/reconnects and room was scheduled, promote to live so it stays active across brief drops
          let activeRoomState = room;
          if (isHost && room.status === 'scheduled') {
            const [liveRoom] = await db
              .update(classrooms)
              .set({ status: 'live' })
              .where(eq(classrooms.id, roomId))
              .returning();
            if (liveRoom) activeRoomState = liveRoom;
          }

          await db
            .insert(classroomParticipants)
            .values({
              classroomId: roomId,
              profileId: client.profileId,
              role,
              status: activeRoomState.requiresApproval && !isHost ? 'waiting' : 'admitted',
              isMuted: client.isMuted,
            })
            .onConflictDoUpdate({
              target: [classroomParticipants.classroomId, classroomParticipants.profileId],
              set: {
                status: activeRoomState.requiresApproval && !isHost ? 'waiting' : 'admitted',
                leftAt: null,
              },
            });

          if (!roomSockets.has(roomId)) roomSockets.set(roomId, new Set());
          roomSockets.get(roomId)!.add(ws);

          // For students: do NOT mark attendance immediately — start 10-minute presence verification timer
          if (!isHost) {
            const key = sessionKey(roomId, client.profileId);
            activeJoinedAtMs.set(key, Date.now());
            if (!client.presenceConfirmed) {
              scheduleStudentPresenceTimer(roomId, activeRoomState, client.profileId, client.activeSeconds);
            }
          }

          const [wb] = await db
            .select()
            .from(classroomWhiteboards)
            .where(eq(classroomWhiteboards.classroomId, roomId));

          const participantsPayload = await getRoomParticipantsPayload(roomId);

          ws.send(
            JSON.stringify({
              type: 'room:joined',
              room: activeRoomState,
              whiteboardElements: wb?.elements ?? [],
              slides: activeRoomState.slides ?? [],
              activeSlideIndex: activeRoomState.activeSlideIndex ?? 0,
              participants: participantsPayload,
              myState: {
                leaveCount: client.leaveCount,
                presenceConfirmed: client.presenceConfirmed,
                activeSeconds: client.activeSeconds,
                isMuted: client.isMuted,
              },
            }),
          );

          if (client.isMuted && !isHost) {
            ws.send(JSON.stringify({ type: 'room:force-mute', isMuted: true }));
          }

          if (isHost) {
            broadcastToRoom(
              roomId,
              {
                type: 'room:host-status',
                hostConnected: true,
                status: activeRoomState.status,
                message: 'Docente ligado na sala.',
                participants: participantsPayload,
              },
              ws,
            );
          } else {
            broadcastToRoom(
              roomId,
              {
                type: 'room:participants',
                participants: participantsPayload,
              },
              ws,
            );
          }
          return;
        }

        if (msg.type === 'room:leave') {
          if (client.roomId) {
            const leftRoom = client.roomId;
            client.roomId = null;
            await handleClientDeparture(client, leftRoom, true);
          }
          return;
        }

        if (!client.roomId) return;
        const roomId = client.roomId;

        if (msg.type === 'room:media-state') {
          if (typeof msg.isMuted === 'boolean') client.isMuted = msg.isMuted;
          if (typeof msg.cameraOn === 'boolean') client.cameraOn = msg.cameraOn;
          if (typeof msg.handRaised === 'boolean') client.handRaised = msg.handRaised;

          await db
            .update(classroomParticipants)
            .set({ isMuted: client.isMuted, handRaised: client.handRaised })
            .where(
              and(
                eq(classroomParticipants.classroomId, roomId),
                eq(classroomParticipants.profileId, client.profileId),
              ),
            );

          broadcastToRoom(roomId, {
            type: 'room:participants',
            participants: await getRoomParticipantsPayload(roomId),
          });
          return;
        }

        // WebRTC signaling relay to target user in the same room
        if (
          msg.type === 'webrtc:offer' ||
          msg.type === 'webrtc:answer' ||
          msg.type === 'webrtc:ice-candidate'
        ) {
          const targetProfileId = Number(msg.targetProfileId);
          const sockets = roomSockets.get(roomId);
          if (!sockets) return;
          for (const peerWs of sockets) {
            const peer = clientsBySocket.get(peerWs);
            if (peer && peer.profileId === targetProfileId && peerWs.readyState === WebSocket.OPEN) {
              peerWs.send(
                JSON.stringify({
                  type: msg.type,
                  fromProfileId: client.profileId,
                  fromName: client.fullName,
                  payload: msg.payload,
                }),
              );
            }
          }
          return;
        }

        if (msg.type === 'room:chat') {
          const content = typeof msg.content === 'string' ? msg.content.trim() : '';
          if (!content || content.length > 2000) return;

          const [saved] = await db
            .insert(messages)
            .values({
              classroomId: roomId,
              senderId: client.profileId,
              content,
            })
            .returning();

          broadcastToRoom(roomId, {
            type: 'room:chat',
            message: {
              ...saved,
              senderName: client.fullName,
              senderRole: client.role,
            },
          });
          return;
        }

        if (msg.type === 'classroom:slide-sync') {
          const [room] = await db.select().from(classrooms).where(eq(classrooms.id, roomId));
          if (!room || room.hostId !== client.profileId) return;

          const activeSlideIndex = Number.isInteger(Number(msg.activeSlideIndex))
            ? Math.max(0, Number(msg.activeSlideIndex))
            : room.activeSlideIndex;
          const slides = Array.isArray(msg.slides)
            ? (msg.slides as Array<{ id: string; title: string; content?: string; imageData?: string; mimeType?: string }>)
            : room.slides;

          await db
            .update(classrooms)
            .set({ activeSlideIndex, slides })
            .where(eq(classrooms.id, roomId));

          broadcastToRoom(
            roomId,
            { type: 'classroom:slide-sync', activeSlideIndex, slides },
            ws,
          );
          return;
        }

        if (msg.type === 'classroom:doc-sync') {
          const [room] = await db.select().from(classrooms).where(eq(classrooms.id, roomId));
          if (!room || room.hostId !== client.profileId) return;
          const documentId = Number(msg.documentId);
          if (!Number.isInteger(documentId)) return;
          broadcastToRoom(roomId, { type: 'classroom:doc-sync', documentId }, ws);
          return;
        }

        if (msg.type === 'whiteboard:update') {
          const [room] = await db.select().from(classrooms).where(eq(classrooms.id, roomId));
          if (!room) return;
          if (room.hostId !== client.profileId && !room.allowStudentDraw) {
            ws.send(JSON.stringify({ type: 'error', message: 'O professor ainda não autorizou desenho colaborativo.' }));
            return;
          }
          const elements = Array.isArray(msg.elements) ? (msg.elements as Array<Record<string, unknown>>) : [];
          await db
            .insert(classroomWhiteboards)
            .values({ classroomId: roomId, elements, updatedAt: new Date() })
            .onConflictDoUpdate({
              target: classroomWhiteboards.classroomId,
              set: { elements, updatedAt: new Date() },
            });

          broadcastToRoom(
            roomId,
            { type: 'whiteboard:sync', elements, byProfileId: client.profileId },
            ws,
          );
          return;
        }

        if (msg.type === 'room:host-control') {
          const [room] = await db.select().from(classrooms).where(eq(classrooms.id, roomId));
          if (!room) return;
          const isAuthorized =
            room.hostId === client.profileId ||
            (await hasInstitutionPermission(
              {
                id: client.profileId,
                uid: '',
                email: '',
                fullName: client.fullName,
                avatarUrl: client.avatarUrl,
                phone: null,
                bio: null,
                locale: 'pt-MZ',
                globalRole: 'user',
                teacherVerified: true,
                darkMode: false,
                emailNotifications: true,
                isSuspended: false,
                suspensionReason: null,
              },
              room.institutionId,
              ['institution_admin', 'director', 'teacher', 'trainer'],
            ));
          if (!isAuthorized) return;

          const action = typeof msg.action === 'string' ? msg.action : '';
          const targetId = Number(msg.targetProfileId);

          if (action === 'mute' || action === 'unmute') {
            const nextMuted = action === 'mute';
            const sockets = roomSockets.get(roomId);
            if (sockets) {
              for (const peerWs of sockets) {
                const peer = clientsBySocket.get(peerWs);
                if (peer && peer.profileId === targetId) {
                  peer.isMuted = nextMuted;
                  peerWs.send(JSON.stringify({ type: 'room:force-mute', isMuted: nextMuted }));
                }
              }
            }
            await db
              .update(classroomParticipants)
              .set({ isMuted: nextMuted })
              .where(
                and(
                  eq(classroomParticipants.classroomId, roomId),
                  eq(classroomParticipants.profileId, targetId),
                ),
              );
            broadcastToRoom(roomId, {
              type: 'room:participants',
              participants: await getRoomParticipantsPayload(roomId),
            });
          } else if (action === 'mute-all') {
            const sockets = roomSockets.get(roomId);
            if (sockets) {
              for (const peerWs of sockets) {
                const peer = clientsBySocket.get(peerWs);
                if (peer && peer.profileId !== room.hostId && peer.role === 'student') {
                  peer.isMuted = true;
                  peerWs.send(JSON.stringify({ type: 'room:force-mute', isMuted: true }));
                }
              }
            }
            await db
              .update(classroomParticipants)
              .set({ isMuted: true })
              .where(
                and(
                  eq(classroomParticipants.classroomId, roomId),
                  eq(classroomParticipants.role, 'student'),
                ),
              );
            broadcastToRoom(roomId, {
              type: 'room:participants',
              participants: await getRoomParticipantsPayload(roomId),
            });
          } else if (action === 'remove') {
            const sockets = roomSockets.get(roomId);
            if (sockets) {
              for (const peerWs of sockets) {
                const peer = clientsBySocket.get(peerWs);
                if (peer && peer.profileId === targetId) {
                  clearStudentTimer(roomId, targetId);
                  activeJoinedAtMs.delete(sessionKey(roomId, targetId));
                  peerWs.send(JSON.stringify({ type: 'room:removed' }));
                  sockets.delete(peerWs);
                  peer.roomId = null;
                }
              }
            }
            await db
              .update(classroomParticipants)
              .set({ status: 'removed', blockedForSession: true, leftAt: new Date() })
              .where(
                and(
                  eq(classroomParticipants.classroomId, roomId),
                  eq(classroomParticipants.profileId, targetId),
                ),
              );
            broadcastToRoom(roomId, {
              type: 'room:participants',
              participants: await getRoomParticipantsPayload(roomId),
            });
          } else if (action === 'toggle-lock') {
            const nextLock = !room.isLocked;
            await db.update(classrooms).set({ isLocked: nextLock }).where(eq(classrooms.id, roomId));
            broadcastToRoom(roomId, { type: 'room:state-changed', isLocked: nextLock });
          } else if (action === 'toggle-student-draw') {
            const nextDraw = !room.allowStudentDraw;
            await db.update(classrooms).set({ allowStudentDraw: nextDraw }).where(eq(classrooms.id, roomId));
            broadcastToRoom(roomId, { type: 'room:state-changed', allowStudentDraw: nextDraw });
          } else if (action === 'end-class') {
            await finalizeRoomFromRealtime(roomId);
          }
          return;
        }
      } catch (error) {
        console.error('WebSocket message handling error:', error);
      }
    });

    ws.on('close', () => {
      const client = clientsBySocket.get(ws);
      if (client) {
        userSockets.get(client.profileId)?.delete(ws);
        if (client.roomId) {
          const leftRoom = client.roomId;
          client.roomId = null;
          void handleClientDeparture(client, leftRoom, false);
        }
        clientsBySocket.delete(ws);
      }
    });
  });

  return wss;
}
