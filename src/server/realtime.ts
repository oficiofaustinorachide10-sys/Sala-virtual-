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
} from '../db/schema.ts';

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
}

const clientsBySocket = new Map<WebSocket, ConnectedClient>();
const userSockets = new Map<number, Set<WebSocket>>();
const roomSockets = new Map<number, Set<WebSocket>>();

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

function getRoomParticipantsPayload(roomId: number) {
  const sockets = roomSockets.get(roomId);
  if (!sockets) return [];
  const list: Array<{
    profileId: number;
    fullName: string;
    avatarUrl: string | null;
    role: string;
    isMuted: boolean;
    cameraOn: boolean;
    handRaised: boolean;
  }> = [];
  const seen = new Set<number>();
  for (const ws of sockets) {
    const client = clientsBySocket.get(ws);
    if (client && !seen.has(client.profileId)) {
      seen.add(client.profileId);
      list.push({
        profileId: client.profileId,
        fullName: client.fullName,
        avatarUrl: client.avatarUrl,
        role: client.role,
        isMuted: client.isMuted,
        cameraOn: client.cameraOn,
        handRaised: client.handRaised,
      });
    }
  }
  return list;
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

          // Leave previous room if any
          if (client.roomId && client.roomId !== roomId) {
            const prevSet = roomSockets.get(client.roomId);
            prevSet?.delete(ws);
            broadcastToRoom(client.roomId, {
              type: 'room:participants',
              participants: getRoomParticipantsPayload(client.roomId),
            });
          }

          const role = isHost ? 'teacher' : 'student';
          client.roomId = roomId;
          client.role = role;

          await db
            .insert(classroomParticipants)
            .values({
              classroomId: roomId,
              profileId: client.profileId,
              role,
              status: room.requiresApproval && !isHost ? 'waiting' : 'admitted',
            })
            .onConflictDoUpdate({
              target: [classroomParticipants.classroomId, classroomParticipants.profileId],
              set: { status: room.requiresApproval && !isHost ? 'waiting' : 'admitted', leftAt: null },
            });

          // Automatically mark attendance when a student joins a live or scheduled classroom
          if (!isHost) {
            const today = new Date().toISOString().slice(0, 10);
            const existingAtt = await db
              .select({ id: attendance.id })
              .from(attendance)
              .where(
                and(
                  eq(attendance.classroomId, roomId),
                  eq(attendance.studentId, client.profileId),
                ),
              );
            if (existingAtt.length === 0) {
              await db.insert(attendance).values({
                institutionId: room.institutionId,
                subjectId: room.subjectId,
                classroomId: roomId,
                studentId: client.profileId,
                recordedBy: room.hostId,
                date: today,
                status: 'present',
                durationMinutes: room.durationMinutes,
              });
            }
          }

          if (!roomSockets.has(roomId)) roomSockets.set(roomId, new Set());
          roomSockets.get(roomId)!.add(ws);

          const [wb] = await db
            .select()
            .from(classroomWhiteboards)
            .where(eq(classroomWhiteboards.classroomId, roomId));

          ws.send(
            JSON.stringify({
              type: 'room:joined',
              room,
              whiteboardElements: wb?.elements ?? [],
              participants: getRoomParticipantsPayload(roomId),
            }),
          );

          broadcastToRoom(
            roomId,
            {
              type: 'room:participants',
              participants: getRoomParticipantsPayload(roomId),
            },
            ws,
          );
          return;
        }

        if (msg.type === 'room:leave') {
          if (client.roomId) {
            const leftRoom = client.roomId;
            roomSockets.get(leftRoom)?.delete(ws);
            client.roomId = null;
            await db
              .update(classroomParticipants)
              .set({ status: 'left', leftAt: new Date() })
              .where(
                and(
                  eq(classroomParticipants.classroomId, leftRoom),
                  eq(classroomParticipants.profileId, client.profileId),
                ),
              );
            broadcastToRoom(leftRoom, {
              type: 'room:participants',
              participants: getRoomParticipantsPayload(leftRoom),
            });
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
            participants: getRoomParticipantsPayload(roomId),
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
            const sockets = roomSockets.get(roomId);
            if (sockets) {
              for (const peerWs of sockets) {
                const peer = clientsBySocket.get(peerWs);
                if (peer && peer.profileId === targetId) {
                  peer.isMuted = action === 'mute';
                  peerWs.send(JSON.stringify({ type: 'room:force-mute', isMuted: peer.isMuted }));
                }
              }
            }
            broadcastToRoom(roomId, {
              type: 'room:participants',
              participants: getRoomParticipantsPayload(roomId),
            });
          } else if (action === 'remove') {
            const sockets = roomSockets.get(roomId);
            if (sockets) {
              for (const peerWs of sockets) {
                const peer = clientsBySocket.get(peerWs);
                if (peer && peer.profileId === targetId) {
                  peerWs.send(JSON.stringify({ type: 'room:removed' }));
                  sockets.delete(peerWs);
                  peer.roomId = null;
                }
              }
            }
            await db
              .update(classroomParticipants)
              .set({ status: 'removed', leftAt: new Date() })
              .where(
                and(
                  eq(classroomParticipants.classroomId, roomId),
                  eq(classroomParticipants.profileId, targetId),
                ),
              );
            broadcastToRoom(roomId, {
              type: 'room:participants',
              participants: getRoomParticipantsPayload(roomId),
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
            await db.update(classrooms).set({ status: 'ended' }).where(eq(classrooms.id, roomId));
            broadcastToRoom(roomId, { type: 'room:state-changed', status: 'ended' });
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
          roomSockets.get(leftRoom)?.delete(ws);
          broadcastToRoom(leftRoom, {
            type: 'room:participants',
            participants: getRoomParticipantsPayload(leftRoom),
          });
        }
        clientsBySocket.delete(ws);
      }
    });
  });

  return wss;
}
