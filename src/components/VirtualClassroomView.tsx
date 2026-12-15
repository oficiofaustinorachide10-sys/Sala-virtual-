import React, { useEffect, useRef, useState } from 'react';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  MonitorUp,
  Hand,
  MessageSquare,
  PenTool,
  FileText,
  Users,
  Lock,
  Unlock,
  PhoneOff,
  Send,
  Download,
  Undo2,
  Trash2,
  BarChart2,
  Plus,
  Circle,
  Square,
  Highlighter,
  Type as TypeIcon,
  Presentation,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  VolumeX,
  StopCircle,
  Disc,
  Printer,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { auth, authFetch } from '../lib/firebase.ts';
import type {
  Classroom,
  ClassroomAttendanceEntry,
  ClassroomSlide,
  Profile,
  Subject,
} from '../types.ts';

interface WhiteboardElement {
  id: string;
  tool: 'pen' | 'highlighter' | 'rect' | 'circle' | 'text';
  color: string;
  width: number;
  points?: Array<{ x: number; y: number }>;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  text?: string;
}

interface LiveParticipant {
  profileId: number;
  fullName: string;
  role: string;
  isMuted: boolean;
  cameraOn: boolean;
  handRaised: boolean;
  leaveCount?: number;
  presenceConfirmed?: boolean;
  blockedForSession?: boolean;
  online?: boolean;
}

interface ClassroomPoll {
  id: number;
  question: string;
  options: string[];
  votes: Record<string, number>;
  isOpen: boolean;
}

interface ClassroomDoc {
  id: number;
  title: string;
  fileName: string;
  mimeType: string;
  contentData: string | null;
}

interface VirtualClassroomViewProps {
  profile: Profile;
  activeInstitutionId: number | null;
  activeRole: string;
  initialRoomCode?: string;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export const VirtualClassroomView: React.FC<VirtualClassroomViewProps> = ({
  profile,
  activeInstitutionId,
  activeRole,
  initialRoomCode = '',
}) => {
  const isStaff = ['superadmin', 'institution_admin', 'director', 'teacher', 'trainer'].includes(activeRole);

  const [rooms, setRooms] = useState<Classroom[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [joinCode, setJoinCode] = useState(initialRoomCode);
  const [activeRoom, setActiveRoom] = useState<Classroom | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  // Create room form
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSubId, setNewSubId] = useState<number>(0);
  const [newDate, setNewDate] = useState(new Date().toISOString().slice(0, 10));
  const [newTime, setNewTime] = useState('09:00');
  const [newDuration, setNewDuration] = useState(60);
  const [newModality, setNewModality] = useState('video');
  const [newVisibility, setNewVisibility] = useState('institution');
  const [newRequiresApproval, setNewRequiresApproval] = useState(false);

  // Live room state
  const [sideTab, setSideTab] = useState<'chat' | 'participants' | 'attendance' | 'polls' | 'docs'>('chat');
  const [stageMode, setStageMode] = useState<'video' | 'slideshow' | 'document' | 'whiteboard'>('video');
  const [participants, setParticipants] = useState<LiveParticipant[]>([]);
  const [hostConnected, setHostConnected] = useState(true);
  const [chatMessages, setChatMessages] = useState<
    Array<{ id: number; senderId: number; senderName: string; content: string; createdAt: string }>
  >([]);
  const [chatInput, setChatInput] = useState('');
  const [polls, setPolls] = useState<ClassroomPoll[]>([]);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptionsInput, setPollOptionsInput] = useState('Sim\nNão');
  const [docs, setDocs] = useState<ClassroomDoc[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<ClassroomDoc | null>(null);

  // Slideshow state
  const [slides, setSlides] = useState<ClassroomSlide[]>([]);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [showSlideEditor, setShowSlideEditor] = useState(false);
  const [draftSlideTitle, setDraftSlideTitle] = useState('');
  const [draftSlideContent, setDraftSlideContent] = useState('');

  // Attendance & session policy state
  const [myLeaveCount, setMyLeaveCount] = useState(0);
  const [myPresenceConfirmed, setMyPresenceConfirmed] = useState(false);
  const [myElapsedWaitSec, setMyElapsedWaitSec] = useState(0);
  const [attendanceModalReport, setAttendanceModalReport] = useState<{
    roomTitle: string;
    subjectName: string;
    roomCode: string;
    entries: ClassroomAttendanceEntry[];
  } | null>(null);
  const [endingClass, setEndingClass] = useState(false);

  // Media & WebRTC
  const [micOn, setMicOn] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [screenOn, setScreenOn] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [screenRecordingActive, setScreenRecordingActive] = useState(false);
  const [remoteStreams, setRemoteStreams] = useState<Record<number, MediaStream>>({});

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const intentionalCloseRef = useRef(false);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peersRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  const screenRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  // Whiteboard
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [wbElements, setWbElements] = useState<WhiteboardElement[]>([]);
  const [wbTool, setWbTool] = useState<'pen' | 'highlighter' | 'rect' | 'circle' | 'text'>('pen');
  const [wbColor, setWbColor] = useState('#102D50');
  const drawingRef = useRef(false);
  const currentElemRef = useRef<WhiteboardElement | null>(null);

  useEffect(() => {
    loadRooms();
    return () => {
      intentionalCloseRef.current = true;
      cleanupLiveSession(false);
    };
  }, [activeInstitutionId]);

  useEffect(() => {
    if (initialRoomCode) {
      handleJoinByCode(initialRoomCode);
    }
  }, [initialRoomCode]);

  useEffect(() => {
    redrawWhiteboard();
  }, [wbElements, stageMode]);

  // Student 10-minute client countdown indicator (server enforces the authoritative 10-min mark)
  useEffect(() => {
    if (!activeRoom || activeRoom.hostId === profile.id || myPresenceConfirmed) return;
    const interval = setInterval(() => {
      setMyElapsedWaitSec((prev) => Math.min(600, prev + 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [activeRoom, profile.id, myPresenceConfirmed]);

  async function loadRooms() {
    try {
      const qs = activeInstitutionId ? `?institutionId=${activeInstitutionId}` : '';
      const [rRes, sRes] = await Promise.all([
        authFetch(`/api/classrooms${qs}`),
        authFetch(`/api/subjects${qs}`),
      ]);
      const [rData, sData] = await Promise.all([rRes.json(), sRes.json()]);
      setRooms(rData.classrooms ?? []);
      setSubjects(sData.subjects ?? []);
      if (sData.subjects?.length) setNewSubId((prev) => prev || sData.subjects[0].id);
    } catch {
      // ignore
    }
  }

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    if (!activeInstitutionId) {
      setStatusNote('Seleccione uma instituição activa antes de criar uma sala.');
      return;
    }
    const res = await authFetch('/api/classrooms', {
      method: 'POST',
      body: JSON.stringify({
        institutionId: activeInstitutionId,
        subjectId: newSubId,
        title: newTitle,
        scheduledDate: newDate,
        startTime: newTime,
        durationMinutes: Number(newDuration),
        modality: newModality,
        visibility: newVisibility,
        requiresApproval: newRequiresApproval,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusNote(data.error || 'Erro ao criar sala virtual.');
      return;
    }
    setNewTitle('');
    setShowCreate(false);
    setStatusNote(`Sala criada com código ${data.classroom.roomCode}.`);
    await loadRooms();
  }

  async function handleJoinByCode(codeToJoin: string) {
    const clean = codeToJoin.trim().toUpperCase();
    if (!clean) return;
    const res = await authFetch('/api/classrooms/join-by-code', {
      method: 'POST',
      body: JSON.stringify({ roomCode: clean }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusNote(data.error || 'Não foi possível entrar na sala.');
      return;
    }
    await enterRoom(data.classroom.id);
  }

  async function connectWebSocket(roomId: number) {
    const user = auth.currentUser;
    if (!user) return;
    const token = await user.getIdToken();
    const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${wsProto}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token }));
    };

    ws.onmessage = async (event) => {
      const msg = JSON.parse(event.data as string);
      if (msg.type === 'auth:ok') {
        ws.send(JSON.stringify({ type: 'room:join', roomId }));
      } else if (msg.type === 'room:joined') {
        setParticipants(msg.participants ?? []);
        if (Array.isArray(msg.whiteboardElements)) setWbElements(msg.whiteboardElements);
        if (Array.isArray(msg.slides)) setSlides(msg.slides);
        if (typeof msg.activeSlideIndex === 'number') setActiveSlideIndex(msg.activeSlideIndex);
        if (msg.myState) {
          setMyLeaveCount(Number(msg.myState.leaveCount ?? 0));
          setMyPresenceConfirmed(Boolean(msg.myState.presenceConfirmed));
          setMyElapsedWaitSec(Number(msg.myState.activeSeconds ?? 0));
          if (msg.myState.isMuted) setMicOn(false);
        }
        const hostOnline = (msg.participants ?? []).some(
          (p: LiveParticipant) => p.role === 'teacher' && p.online !== false,
        );
        setHostConnected(hostOnline);
      } else if (msg.type === 'room:participants') {
        const list = (msg.participants ?? []) as LiveParticipant[];
        setParticipants(list);
        const me = list.find((p) => p.profileId === profile.id);
        if (me) {
          if (typeof me.leaveCount === 'number') setMyLeaveCount(me.leaveCount);
          if (typeof me.presenceConfirmed === 'boolean') setMyPresenceConfirmed(me.presenceConfirmed);
        }
        if (localStreamRef.current) {
          for (const p of list) {
            if (p.profileId !== profile.id && p.online !== false && !peersRef.current.has(p.profileId)) {
              createPeerOffer(p.profileId);
            }
          }
        }
      } else if (msg.type === 'room:host-status') {
        setHostConnected(Boolean(msg.hostConnected));
        if (Array.isArray(msg.participants)) setParticipants(msg.participants);
        if (msg.message) setStatusNote(String(msg.message));
      } else if (msg.type === 'room:presence-confirmed') {
        if (Array.isArray(msg.participants)) setParticipants(msg.participants);
        if (msg.profileId === profile.id) {
          setMyPresenceConfirmed(true);
          setMyElapsedWaitSec(600);
          setStatusNote('Presença automática confirmada após 10 minutos de permanência em sala.');
        }
      } else if (msg.type === 'room:exit-warning') {
        setStatusNote(String(msg.message));
      } else if (msg.type === 'room:blocked') {
        intentionalCloseRef.current = true;
        setStatusNote(String(msg.message || 'Acesso bloqueado nesta aula por excesso de saídas.'));
        cleanupLiveSession(false);
        setActiveRoom(null);
        await loadRooms();
      } else if (msg.type === 'room:locked') {
        intentionalCloseRef.current = true;
        setStatusNote(String(msg.message || 'A sala encontra-se bloqueada pelo docente.'));
        cleanupLiveSession(false);
        setActiveRoom(null);
      } else if (msg.type === 'room:ended') {
        intentionalCloseRef.current = true;
        const reportEntries = Array.isArray(msg.attendanceReport)
          ? (msg.attendanceReport as ClassroomAttendanceEntry[])
          : [];
        setActiveRoom((prev) => {
          if (prev && (prev.hostId === profile.id || profile.globalRole === 'superadmin')) {
            setAttendanceModalReport({
              roomTitle: prev.title,
              subjectName: prev.subjectName || 'Disciplina',
              roomCode: prev.roomCode,
              entries: reportEntries,
            });
          } else if (prev) {
            setStatusNote(`A aula "${prev.title}" foi terminada pelo professor e a lista de presenças foi registada.`);
          }
          return null;
        });
        cleanupLiveSession(false);
        await loadRooms();
      } else if (msg.type === 'classroom:slide-sync') {
        if (Array.isArray(msg.slides)) setSlides(msg.slides);
        if (typeof msg.activeSlideIndex === 'number') setActiveSlideIndex(msg.activeSlideIndex);
        setStageMode('slideshow');
      } else if (msg.type === 'classroom:doc-added' && msg.document) {
        const added = msg.document as ClassroomDoc;
        setDocs((prev) => (prev.some((d) => d.id === added.id) ? prev : [...prev, added]));
        setSelectedDoc(added);
        setStageMode('document');
      } else if (msg.type === 'classroom:doc-sync' && msg.documentId) {
        setDocs((prev) => {
          const found = prev.find((d) => d.id === Number(msg.documentId));
          if (found) setSelectedDoc(found);
          return prev;
        });
        setStageMode('document');
      } else if (msg.type === 'room:chat') {
        setChatMessages((prev) =>
          prev.some((m) => m.id === msg.message.id) ? prev : [...prev, msg.message],
        );
      } else if (msg.type === 'whiteboard:sync') {
        setWbElements(msg.elements ?? []);
      } else if (msg.type === 'room:force-mute') {
        setMicOn(!msg.isMuted);
        if (localStreamRef.current) {
          localStreamRef.current.getAudioTracks().forEach((t) => {
            t.enabled = !msg.isMuted;
          });
        }
        if (msg.isMuted) {
          setStatusNote('O docente desligou o seu microfone.');
        }
      } else if (msg.type === 'room:state-changed') {
        setActiveRoom((prev) => (prev ? { ...prev, ...msg } : prev));
      } else if (msg.type === 'room:removed') {
        intentionalCloseRef.current = true;
        setStatusNote('Foi removido e bloqueado desta aula pelo docente responsável.');
        cleanupLiveSession(false);
        setActiveRoom(null);
      } else if (msg.type === 'webrtc:offer') {
        await handleReceiveOffer(msg.fromProfileId, msg.payload);
      } else if (msg.type === 'webrtc:answer') {
        const pc = peersRef.current.get(msg.fromProfileId);
        if (pc) await pc.setRemoteDescription(new RTCSessionDescription(msg.payload));
      } else if (msg.type === 'webrtc:ice-candidate') {
        const pc = peersRef.current.get(msg.fromProfileId);
        if (pc && msg.payload) await pc.addIceCandidate(new RTCIceCandidate(msg.payload));
      }
    };

    ws.onclose = () => {
      if (!intentionalCloseRef.current) {
        if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = setTimeout(() => {
          if (!intentionalCloseRef.current) {
            connectWebSocket(roomId);
          }
        }, 3000);
      }
    };
  }

  async function enterRoom(roomId: number) {
    intentionalCloseRef.current = true;
    cleanupLiveSession(false);
    const res = await authFetch(`/api/classrooms/${roomId}`);
    const data = await res.json();
    if (!res.ok) {
      setStatusNote(data.error || 'Erro ao abrir sala.');
      return;
    }

    intentionalCloseRef.current = false;
    setStatusNote(null);
    setActiveRoom(data.classroom);
    setChatMessages(data.messages ?? []);
    setPolls(data.polls ?? []);
    setDocs(data.documents ?? []);
    setWbElements(data.whiteboardElements ?? []);
    setSlides(data.classroom.slides ?? []);
    setActiveSlideIndex(data.classroom.activeSlideIndex ?? 0);
    if (data.documents?.length) setSelectedDoc(data.documents[0]);
    if (data.classroom.modality === 'presentation' && (data.classroom.slides?.length ?? 0) > 0) {
      setStageMode('slideshow');
    } else {
      setStageMode('video');
    }

    await connectWebSocket(roomId);
  }

  async function openEndedAttendanceReport(room: Classroom) {
    const res = await authFetch(`/api/classrooms/${room.id}/attendance-report`);
    const data = await res.json();
    if (!res.ok) {
      setStatusNote(data.error || 'Erro ao carregar lista de presenças.');
      return;
    }
    setAttendanceModalReport({
      roomTitle: room.title,
      subjectName: room.subjectName || 'Disciplina',
      roomCode: room.roomCode,
      entries: data.attendanceReport ?? [],
    });
  }

  function createPeerConnection(targetProfileId: number) {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    peersRef.current.set(targetProfileId, pc);

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });
    }

    pc.onicecandidate = (e) => {
      if (e.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'webrtc:ice-candidate',
            targetProfileId,
            payload: e.candidate,
          }),
        );
      }
    };

    pc.ontrack = (e) => {
      const [stream] = e.streams;
      if (stream) {
        setRemoteStreams((prev) => ({ ...prev, [targetProfileId]: stream }));
      }
    };

    return pc;
  }

  async function createPeerOffer(targetProfileId: number) {
    const pc = createPeerConnection(targetProfileId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    wsRef.current?.send(
      JSON.stringify({ type: 'webrtc:offer', targetProfileId, payload: offer }),
    );
  }

  async function handleReceiveOffer(fromProfileId: number, offer: RTCSessionDescriptionInit) {
    const pc = peersRef.current.get(fromProfileId) ?? createPeerConnection(fromProfileId);
    await pc.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    wsRef.current?.send(
      JSON.stringify({ type: 'webrtc:answer', targetProfileId: fromProfileId, payload: answer }),
    );
  }

  async function toggleMedia(kind: 'mic' | 'cam') {
    try {
      let nextMic = micOn;
      let nextCam = camOn;

      if (!localStreamRef.current) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: kind === 'cam' || camOn,
        });
        localStreamRef.current = stream;
        if (localVideoRef.current) localVideoRef.current.srcObject = stream;
        nextMic = true;
        nextCam = stream.getVideoTracks().length > 0;
        setMicOn(nextMic);
        setCamOn(nextCam);
        for (const p of participants) {
          if (p.profileId !== profile.id && p.online !== false) createPeerOffer(p.profileId);
        }
      } else {
        if (kind === 'mic') {
          nextMic = !micOn;
          localStreamRef.current.getAudioTracks().forEach((t) => (t.enabled = nextMic));
          setMicOn(nextMic);
        } else {
          nextCam = !camOn;
          if (nextCam && localStreamRef.current.getVideoTracks().length === 0) {
            const vidStream = await navigator.mediaDevices.getUserMedia({ video: true });
            const vidTrack = vidStream.getVideoTracks()[0];
            localStreamRef.current.addTrack(vidTrack);
            peersRef.current.forEach((pc) => pc.addTrack(vidTrack, localStreamRef.current!));
          }
          localStreamRef.current.getVideoTracks().forEach((t) => (t.enabled = nextCam));
          setCamOn(nextCam);
        }
      }

      wsRef.current?.send(
        JSON.stringify({
          type: 'room:media-state',
          isMuted: !nextMic,
          cameraOn: nextCam,
          handRaised,
        }),
      );
    } catch {
      setStatusNote('Permita o acesso ao microfone/câmara no navegador para activar áudio ou vídeo.');
    }
  }

  async function toggleScreenShare() {
    if (!activeRoom?.subjectIsTechnology) {
      setStatusNote('A partilha de ecrã só é permitida em disciplinas da área de Tecnologia.');
      return;
    }
    try {
      if (!screenOn) {
        const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        screenStreamRef.current = display;
        if (localVideoRef.current) localVideoRef.current.srcObject = display;
        const screenTrack = display.getVideoTracks()[0];
        peersRef.current.forEach((pc) => {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (sender) sender.replaceTrack(screenTrack);
          else pc.addTrack(screenTrack, display);
        });
        screenTrack.onended = () => {
          setScreenOn(false);
          if (localVideoRef.current && localStreamRef.current) {
            localVideoRef.current.srcObject = localStreamRef.current;
          }
        };
        setScreenOn(true);
        setStageMode('video');
      } else {
        screenStreamRef.current?.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
        if (localVideoRef.current && localStreamRef.current) {
          localVideoRef.current.srcObject = localStreamRef.current;
          const camTrack = localStreamRef.current.getVideoTracks()[0];
          if (camTrack) {
            peersRef.current.forEach((pc) => {
              const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
              if (sender) sender.replaceTrack(camTrack);
            });
          }
        }
        setScreenOn(false);
      }
    } catch {
      setStatusNote('Partilha de ecrã cancelada ou não suportada pelo navegador.');
    }
  }

  async function toggleScreenRecording() {
    if (!activeRoom) return;
    if (!activeRoom.subjectIsTechnology) {
      setStatusNote('A gravação de ecrã do dispositivo só é permitida em disciplinas tecnológicas.');
      return;
    }
    if (!screenRecordingActive) {
      try {
        const displayStream =
          screenStreamRef.current ??
          (await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }));
        screenStreamRef.current = displayStream;
        recordedChunksRef.current = [];
        const recorder = new MediaRecorder(displayStream);
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) recordedChunksRef.current.push(e.data);
        };
        recorder.onstop = () => {
          const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `gravacao-ecra-${activeRoom.roomCode}.webm`;
          a.click();
          URL.revokeObjectURL(url);
          setScreenRecordingActive(false);
        };
        displayStream.getVideoTracks()[0].onended = () => {
          if (recorder.state !== 'inactive') recorder.stop();
        };
        recorder.start();
        screenRecorderRef.current = recorder;
        setScreenRecordingActive(true);
        setStatusNote('Gravação de ecrã do dispositivo em curso.');
      } catch {
        setStatusNote('Autorize a captura de ecrã para iniciar a gravação da demonstração.');
      }
    } else {
      screenRecorderRef.current?.stop();
      setScreenRecordingActive(false);
    }
  }

  function cleanupLiveSession(notifyLeave = true) {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (notifyLeave && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'room:leave' }));
    }
    wsRef.current?.close();
    wsRef.current = null;
    peersRef.current.forEach((pc) => pc.close());
    peersRef.current.clear();
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    if (screenRecorderRef.current && screenRecorderRef.current.state !== 'inactive') {
      screenRecorderRef.current.stop();
    }
    setRemoteStreams({});
    setMicOn(false);
    setCamOn(false);
    setScreenOn(false);
    setScreenRecordingActive(false);
  }

  async function handleEndClass() {
    if (!activeRoom || endingClass) return;
    setEndingClass(true);
    try {
      const res = await authFetch(`/api/classrooms/${activeRoom.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'ended' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusNote(data.error || 'Erro ao terminar aula.');
        return;
      }
      intentionalCloseRef.current = true;
      setAttendanceModalReport({
        roomTitle: activeRoom.title,
        subjectName: activeRoom.subjectName || 'Disciplina',
        roomCode: activeRoom.roomCode,
        entries: data.attendanceReport ?? [],
      });
      cleanupLiveSession(false);
      setActiveRoom(null);
      await loadRooms();
    } finally {
      setEndingClass(false);
    }
  }

  async function saveAndSyncSlides(nextSlides: ClassroomSlide[], nextIndex: number) {
    if (!activeRoom) return;
    setSlides(nextSlides);
    setActiveSlideIndex(nextIndex);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'classroom:slide-sync',
          slides: nextSlides,
          activeSlideIndex: nextIndex,
        }),
      );
    }
    await authFetch(`/api/classrooms/${activeRoom.id}/slides`, {
      method: 'POST',
      body: JSON.stringify({ slides: nextSlides, activeSlideIndex: nextIndex }),
    });
  }

  async function handleAddTextSlide(e: React.FormEvent) {
    e.preventDefault();
    if (!draftSlideTitle.trim()) return;
    const newSlide: ClassroomSlide = {
      id: `slide-${Date.now()}`,
      title: draftSlideTitle.trim(),
      content: draftSlideContent.trim(),
    };
    const nextSlides = [...slides, newSlide];
    const nextIndex = nextSlides.length - 1;
    setDraftSlideTitle('');
    setDraftSlideContent('');
    setShowSlideEditor(false);
    setStageMode('slideshow');
    await saveAndSyncSlides(nextSlides, nextIndex);
  }

  function handleUploadSlideImages(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    Promise.all(
      files.map(
        (file, idx) =>
          new Promise<ClassroomSlide>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              resolve({
                id: `slide-img-${Date.now()}-${idx}`,
                title: file.name.replace(/\.[^.]+$/, ''),
                imageData: String(reader.result || ''),
                mimeType: file.type,
              });
            };
            reader.readAsDataURL(file);
          }),
      ),
    ).then(async (uploaded) => {
      const nextSlides = [...slides, ...uploaded];
      const nextIndex = slides.length;
      setStageMode('slideshow');
      await saveAndSyncSlides(nextSlides, nextIndex);
    });
  }

  function sendChatMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!chatInput.trim() || wsRef.current?.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'room:chat', content: chatInput.trim() }));
    setChatInput('');
  }

  async function handleCreatePoll(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRoom || !pollQuestion.trim()) return;
    const opts = pollOptionsInput
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await authFetch(`/api/classrooms/${activeRoom.id}/polls`, {
      method: 'POST',
      body: JSON.stringify({ question: pollQuestion, options: opts }),
    });
    const data = await res.json();
    if (res.ok) {
      setPolls((prev) => [data.poll, ...prev]);
      setPollQuestion('');
    }
  }

  async function handleVotePoll(pollId: number, optionIndex: number) {
    if (!activeRoom) return;
    const res = await authFetch(`/api/classrooms/${activeRoom.id}/polls/${pollId}/vote`, {
      method: 'POST',
      body: JSON.stringify({ optionIndex }),
    });
    const data = await res.json();
    if (res.ok) {
      setPolls((prev) => prev.map((p) => (p.id === pollId ? data.poll : p)));
    }
  }

  async function handleUploadClassroomDoc(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !activeRoom) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const contentData = String(reader.result || '');
      const res = await authFetch('/api/documents', {
        method: 'POST',
        body: JSON.stringify({
          institutionId: activeRoom.institutionId,
          subjectId: activeRoom.subjectId,
          classroomId: activeRoom.id,
          title: file.name,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          fileSize: file.size,
          contentData,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setDocs((prev) => (prev.some((d) => d.id === data.document.id) ? prev : [...prev, data.document]));
        setSelectedDoc(data.document);
        setStageMode('document');
      }
    };
    reader.readAsDataURL(file);
  }

  function exportAttendanceCsv() {
    if (!attendanceModalReport) return;
    const header = 'Nome Completo,Estado,Permanência (min),Saídas,Bloqueado\n';
    const rows = attendanceModalReport.entries
      .map((e) => {
        const statusLabel = e.status === 'present' ? 'Presente' : 'Ausente';
        const blockedLabel = e.blockedForSession ? 'Sim' : 'Não';
        return `"${e.fullName.replace(/"/g, '""')}",${statusLabel},${e.durationMinutes},${e.leaveCount},${blockedLabel}`;
      })
      .join('\n');
    const blob = new Blob([`\uFEFF${header}${rows}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `presencas-${attendanceModalReport.roomCode}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Whiteboard drawing helpers
  function redrawWhiteboard() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (const el of wbElements) {
      ctx.strokeStyle = el.color;
      ctx.fillStyle = el.color;
      ctx.lineWidth = el.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = el.tool === 'highlighter' ? 0.32 : 1;

      if ((el.tool === 'pen' || el.tool === 'highlighter') && el.points && el.points.length > 0) {
        ctx.beginPath();
        ctx.moveTo(el.points[0].x, el.points[0].y);
        for (let i = 1; i < el.points.length; i++) {
          ctx.lineTo(el.points[i].x, el.points[i].y);
        }
        ctx.stroke();
      } else if (el.tool === 'rect' && el.x !== undefined && el.y !== undefined) {
        ctx.strokeRect(el.x, el.y, el.w || 0, el.h || 0);
      } else if (el.tool === 'circle' && el.x !== undefined && el.y !== undefined) {
        const r = Math.hypot(el.w || 0, el.h || 0);
        ctx.beginPath();
        ctx.arc(el.x, el.y, r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (el.tool === 'text' && el.x !== undefined && el.y !== undefined && el.text) {
        ctx.font = '600 18px "JetBrains Mono", monospace';
        ctx.fillText(el.text, el.x, el.y);
      }
      ctx.globalAlpha = 1;
    }
  }

  function syncWhiteboard(nextElements: WhiteboardElement[]) {
    setWbElements(nextElements);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'whiteboard:update', elements: nextElements }));
    }
  }

  function getCanvasCoords(e: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function handleCanvasDown(e: React.MouseEvent<HTMLCanvasElement>) {
    if (!activeRoom) return;
    if (activeRoom.hostId !== profile.id && !activeRoom.allowStudentDraw) {
      setStatusNote('Aguarde autorização do docente para escrever no quadro.');
      return;
    }
    const pt = getCanvasCoords(e);
    if (wbTool === 'text') {
      const equation = window.prompt('Escreva o texto ou equação matemática:');
      if (equation) {
        const next: WhiteboardElement[] = [
          ...wbElements,
          { id: String(Date.now()), tool: 'text', color: wbColor, width: 2, x: pt.x, y: pt.y, text: equation },
        ];
        syncWhiteboard(next);
      }
      return;
    }
    drawingRef.current = true;
    currentElemRef.current = {
      id: String(Date.now()),
      tool: wbTool,
      color: wbColor,
      width: wbTool === 'highlighter' ? 14 : 3,
      points: wbTool === 'pen' || wbTool === 'highlighter' ? [pt] : undefined,
      x: pt.x,
      y: pt.y,
      w: 0,
      h: 0,
    };
  }

  function handleCanvasMove(e: React.MouseEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || !currentElemRef.current) return;
    const pt = getCanvasCoords(e);
    const cur = currentElemRef.current;
    if (cur.tool === 'pen' || cur.tool === 'highlighter') {
      cur.points = [...(cur.points || []), pt];
    } else {
      cur.w = pt.x - (cur.x || 0);
      cur.h = pt.y - (cur.y || 0);
    }
    setWbElements((prev) => [...prev.filter((el) => el.id !== cur.id), { ...cur }]);
  }

  function handleCanvasUp() {
    if (!drawingRef.current || !currentElemRef.current) return;
    drawingRef.current = false;
    const finalEl = { ...currentElemRef.current };
    currentElemRef.current = null;
    syncWhiteboard([...wbElements.filter((el) => el.id !== finalEl.id), finalEl]);
  }

  function exportWhiteboardPng() {
    if (!canvasRef.current) return;
    const url = canvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `quadro-${activeRoom?.roomCode || 'aula'}.png`;
    a.click();
  }

  // Final Attendance Dispatch Report Modal
  const attendanceModal = attendanceModalReport && (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl max-w-2xl w-full p-6 space-y-5 shadow-xl max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-[#1E3554] pb-4">
          <div>
            <p className="text-xs text-[#1769AA] dark:text-[#45B9E8] font-semibold">
              Lista Completa de Presenças Enviada
            </p>
            <h3 className="font-display text-lg font-bold text-[#102D50] dark:text-white">
              {attendanceModalReport.roomTitle}
            </h3>
            <p className="text-xs text-slate-500">
              {attendanceModalReport.subjectName} · Código {attendanceModalReport.roomCode} · Critério: ≥ 10 minutos em sala
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAttendanceModalReport(null)}
            className="px-3 py-1.5 text-xs font-semibold border border-slate-300 dark:border-[#1E3554] rounded-lg cursor-pointer"
          >
            Fechar
          </button>
        </div>

        <div className="overflow-y-auto flex-1 border border-slate-200 dark:border-[#1E3554] rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F3F6FA] dark:bg-[#0B1626] text-slate-500 border-b border-slate-200 dark:border-[#1E3554]">
              <tr>
                <th className="px-3 py-2.5">Nome do Estudante (Conta)</th>
                <th className="px-3 py-2.5">Permanência</th>
                <th className="px-3 py-2.5">Saídas</th>
                <th className="px-3 py-2.5 text-right">Presença</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1E3554]">
              {attendanceModalReport.entries.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-6 text-center text-slate-500">
                    Nenhum estudante entrou nesta aula.
                  </td>
                </tr>
              ) : (
                attendanceModalReport.entries.map((entry) => (
                  <tr key={entry.studentId}>
                    <td className="px-3 py-2.5 font-semibold text-[#102D50] dark:text-white">
                      {entry.fullName}
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">
                      {entry.durationMinutes} min
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">
                      {entry.leaveCount}/3 {entry.blockedForSession ? '(Bloqueado)' : ''}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold">
                      {entry.status === 'present' ? (
                        <span className="text-emerald-700 dark:text-emerald-400">Presente</span>
                      ) : (
                        <span className="text-rose-700 dark:text-rose-400">Ausente</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <p className="text-xs text-slate-500">
            Total Presentes: {attendanceModalReport.entries.filter((e) => e.status === 'present').length} · Ausentes:{' '}
            {attendanceModalReport.entries.filter((e) => e.status !== 'present').length}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 dark:border-[#1E3554] text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir</span>
            </button>
            <button
              type="button"
              onClick={exportAttendanceCsv}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar CSV</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  // Room Lobby when not inside a live classroom
  if (!activeRoom) {
    return (
      <div className="space-y-6">
        {attendanceModal}
        {statusNote && (
          <div className="bg-white dark:bg-[#122238] border border-[#1769AA] rounded-lg px-4 py-3 text-sm text-[#102D50] dark:text-white">
            {statusNote}
          </div>
        )}

        <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleJoinByCode(joinCode);
            }}
            className="flex flex-wrap items-center gap-2 flex-1"
          >
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="Código da sala (Ex.: SV-MZ26-01)"
              className="px-3.5 py-2 text-sm font-mono bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg min-w-[240px]"
            />
            <button
              type="submit"
              className="px-4 py-2 bg-[#102D50] hover:bg-[#1769AA] text-white text-sm font-semibold rounded-lg cursor-pointer whitespace-nowrap"
            >
              Entrar por Código
            </button>
          </form>

          {isStaff && activeInstitutionId && subjects.length > 0 && (
            <button
              type="button"
              onClick={() => setShowCreate(!showCreate)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#1769AA] hover:bg-[#102D50] text-white text-sm font-semibold rounded-lg cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Criar Sala Virtual</span>
            </button>
          )}
        </div>

        {showCreate && isStaff && (
          <form
            onSubmit={handleCreateRoom}
            className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white">
              Agendar ou Iniciar Sala Virtual
            </h2>
            <div className="grid md:grid-cols-3 gap-4">
              <select
                value={newSubId}
                onChange={(e) => setNewSubId(Number(e.target.value))}
                className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.isTechnology ? '(Tecnologia · Ecrã Activo)' : '(Slides e Docs)'}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Nome da aula"
                className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg md:col-span-2"
              />
            </div>
            <div className="grid sm:grid-cols-4 gap-4">
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              />
              <input
                type="time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              />
              <select
                value={newModality}
                onChange={(e) => setNewModality(e.target.value)}
                className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              >
                <option value="video">Modalidade: Vídeo</option>
                <option value="audio">Modalidade: Áudio</option>
                <option value="presentation">Modalidade: Slideshow</option>
              </select>
              <select
                value={newVisibility}
                onChange={(e) => setNewVisibility(e.target.value)}
                className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              >
                <option value="institution">Visibilidade: Instituição</option>
                <option value="class">Visibilidade: Turma</option>
                <option value="public">Visibilidade: Pública</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={newRequiresApproval}
                  onChange={(e) => setNewRequiresApproval(e.target.checked)}
                />
                <span>Exigir aprovação de entrada na sala</span>
              </label>
              <button
                type="submit"
                className="px-5 py-2 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Gerar Sala e Código
              </button>
            </div>
          </form>
        )}

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {rooms.length === 0 ? (
            <div className="col-span-full bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-8 text-center text-sm text-slate-500">
              Sem salas virtuais agendadas. Professores verificados podem criar salas acima.
            </div>
          ) : (
            rooms.map((rm) => {
              const roomIsHost = rm.hostId === profile.id || profile.globalRole === 'superadmin';
              const statusText =
                rm.status === 'live' ? 'Em Directo' : rm.status === 'ended' ? 'Terminada' : 'Agendada';
              return (
                <div
                  key={rm.id}
                  className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-1.5">
                    <p className="text-xs text-slate-500">
                      {rm.subjectName} · {rm.scheduledDate} às {rm.startTime} · {statusText}
                    </p>
                    <h3 className="font-display text-lg font-bold text-[#102D50] dark:text-white">{rm.title}</h3>
                    <p className="text-xs text-slate-500">
                      Docente: {rm.hostName} · Código:{' '}
                      <span className="font-mono font-bold text-[#1769AA] dark:text-[#45B9E8]">{rm.roomCode}</span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {rm.subjectIsTechnology
                        ? 'Disciplina Tecnológica: Slides, Docs, Partilha e Gravação de Ecrã'
                        : 'Apresentação de Slides e Documentos'}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {rm.status !== 'ended' || roomIsHost ? (
                      <button
                        type="button"
                        onClick={() => enterRoom(rm.id)}
                        className="flex-1 py-2 bg-[#102D50] hover:bg-[#1769AA] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        {rm.status === 'ended' ? 'Reabrir Sala' : 'Entrar na Sala Virtual'}
                      </button>
                    ) : (
                      <span className="flex-1 py-2 text-center text-xs text-slate-500 border border-slate-200 dark:border-[#1E3554] rounded-lg">
                        Aula Terminada
                      </span>
                    )}
                    {rm.status === 'ended' && (roomIsHost || isStaff) && (
                      <button
                        type="button"
                        onClick={() => openEndedAttendanceReport(rm)}
                        className="px-3 py-2 border border-[#1769AA] text-[#1769AA] dark:text-[#45B9E8] text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        Ver Presenças
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }

  const isHost = activeRoom.hostId === profile.id || profile.globalRole === 'superadmin';
  const allowScreenTech = Boolean(activeRoom.subjectIsTechnology);
  const currentSlide = slides[activeSlideIndex] ?? null;
  const studentParticipants = participants.filter((p) => p.profileId !== activeRoom.hostId);
  const professorRemoteStream = remoteStreams[activeRoom.hostId];
  const remainingMinutes = Math.max(0, Math.ceil((600 - myElapsedWaitSec) / 60));

  // Active Live Classroom Workspace
  return (
    <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl overflow-hidden">
      {attendanceModal}

      {/* Classroom Header */}
      <div className="px-5 py-3.5 bg-[#102D50] text-white flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[#45B9E8]">
            {activeRoom.subjectName} · Código {activeRoom.roomCode} · Docente: {activeRoom.hostName}
            {activeRoom.isLocked ? ' · Sala Bloqueada' : ''}
          </p>
          <h2 className="font-display text-base font-bold">{activeRoom.title}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setStageMode('video')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
              stageMode === 'video' ? 'bg-[#1769AA] text-white' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>Palco do Docente</span>
          </button>
          <button
            type="button"
            onClick={() => setStageMode('slideshow')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
              stageMode === 'slideshow' ? 'bg-[#1769AA] text-white' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            <Presentation className="w-3.5 h-3.5" />
            <span>Slideshow ({slides.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setStageMode('document')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
              stageMode === 'document' ? 'bg-[#1769AA] text-white' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Documentos</span>
          </button>
          <button
            type="button"
            onClick={() => setStageMode('whiteboard')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
              stageMode === 'whiteboard' ? 'bg-[#1769AA] text-white' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>Quadro</span>
          </button>

          {isHost && (
            <button
              type="button"
              disabled={endingClass}
              onClick={handleEndClass}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
            >
              <StopCircle className="w-3.5 h-3.5" />
              <span>{endingClass ? 'A enviar presenças...' : 'Terminar Aula'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              intentionalCloseRef.current = true;
              cleanupLiveSession(true);
              setActiveRoom(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/15 hover:bg-white/25 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            <span>{isHost ? 'Sair Temporariamente' : 'Sair da Aula'}</span>
          </button>
        </div>
      </div>

      {/* Resilience / Student Attendance & Policy Notice Strip */}
      {(statusNote || !hostConnected || !isHost) && (
        <div className="px-5 py-2.5 bg-[#F3F6FA] dark:bg-[#0B1626] border-b border-slate-200 dark:border-[#1E3554] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[#102D50] dark:text-slate-200">
            {!hostConnected ? (
              <>
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  O docente perdeu a ligação temporariamente. A sala permanece activa até ao seu regresso.
                </span>
              </>
            ) : statusNote ? (
              <span>{statusNote}</span>
            ) : (
              <span>
                Centro de atenções: Prof. {activeRoom.hostName}
              </span>
            )}
          </div>

          {!isHost && (
            <div className="flex items-center gap-4 text-slate-600 dark:text-slate-300 font-medium">
              {myPresenceConfirmed ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Presença Confirmada
                </span>
              ) : (
                <span>
                  Verificação de presença: faltam ~{remainingMinutes} min (10 min obrigatórios)
                </span>
              )}
              <span className="font-mono">
                Saídas registadas: {myLeaveCount}/3
              </span>
            </div>
          )}
        </div>
      )}

      {/* Main Stage + Side Panel */}
      <div className="grid lg:grid-cols-12 min-h-[580px]">
        {/* Stage */}
        <div className="lg:col-span-8 p-4 bg-[#0B1626] flex flex-col justify-between gap-4">
          {stageMode === 'video' && (
            <div className="flex-1 flex flex-col gap-3">
              {/* Professor Focal Spotlight */}
              <div className="relative rounded-xl overflow-hidden bg-[#122238] border-2 border-[#1769AA] flex items-center justify-center min-h-[340px]">
                {isHost ? (
                  <>
                    <video
                      ref={localVideoRef}
                      autoPlay
                      muted
                      playsInline
                      className="w-full h-full max-h-[420px] object-contain"
                    />
                    {!camOn && !screenOn && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-200 text-xs gap-2.5 p-6 text-center">
                        <div className="w-20 h-20 rounded-full bg-[#1769AA] flex items-center justify-center text-white font-bold text-2xl">
                          {profile.fullName.charAt(0)}
                        </div>
                        <p className="font-display text-base font-bold text-white">
                          Prof. {profile.fullName} · Palco Principal
                        </p>
                        <p className="text-slate-400 max-w-md">
                          Active a câmara, inicie um Slideshow, apresente Documentos
                          {allowScreenTech ? ' ou partilhe/grave o ecrã do dispositivo' : ''}.
                        </p>
                      </div>
                    )}
                    <div className="absolute bottom-3 left-3 px-2.5 py-1 bg-black/70 text-white text-xs rounded">
                      Prof. {profile.fullName} (Docente Anfitrião)
                    </div>
                  </>
                ) : (
                  <>
                    {professorRemoteStream ? (
                      <RemoteVideoTile
                        stream={professorRemoteStream}
                        label={`Prof. ${activeRoom.hostName || 'Docente'} · Palco Principal`}
                        spotlight
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center text-slate-200 text-xs gap-2.5 p-6 text-center">
                        <div className="w-20 h-20 rounded-full bg-[#1769AA] flex items-center justify-center text-white font-bold text-2xl">
                          {(activeRoom.hostName || 'P').charAt(0)}
                        </div>
                        <p className="font-display text-base font-bold text-white">
                          Prof. {activeRoom.hostName}
                        </p>
                        <p className="text-slate-400">
                          {hostConnected
                            ? 'O docente está em sala. Utilize as abas acima para acompanhar os Slides, Documentos ou Quadro.'
                            : 'A aguardar o regresso do docente... A sala continua activa.'}
                        </p>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Compact Secondary Participants Strip (Students) */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                {!isHost && (
                  <div className="relative rounded-lg overflow-hidden bg-[#122238] border border-[#1E3554] h-28 flex items-center justify-center">
                    <video
                      ref={localVideoRef}
                      autoPlay
                      muted
                      playsInline
                      className="w-full h-full object-cover"
                    />
                    {!camOn && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-300 text-[11px] gap-1">
                        <div className="w-9 h-9 rounded-full bg-[#1769AA] flex items-center justify-center text-white font-bold">
                          {profile.fullName.charAt(0)}
                        </div>
                        <span className="truncate max-w-[90%]">{profile.fullName} (Você)</span>
                      </div>
                    )}
                  </div>
                )}

                {studentParticipants.map((student) => {
                  const stream = remoteStreams[student.profileId];
                  return (
                    <div
                      key={student.profileId}
                      className="relative rounded-lg overflow-hidden bg-[#122238] border border-[#1E3554] h-28 flex flex-col items-center justify-center text-slate-300 text-[11px] p-2"
                    >
                      {stream ? (
                        <RemoteVideoTile stream={stream} label={student.fullName} />
                      ) : (
                        <>
                          <div className="w-9 h-9 rounded-full bg-slate-700 flex items-center justify-center text-white font-bold mb-1">
                            {student.fullName.charAt(0)}
                          </div>
                          <span className="truncate max-w-full text-white font-medium">{student.fullName}</span>
                          <span className="text-[10px] text-slate-400">
                            {student.isMuted ? 'Mic desligado' : 'Áudio pronto'}
                            {student.handRaised ? ' · Mão levantada' : ''}
                          </span>
                        </>
                      )}
                      {isHost && (
                        <button
                          type="button"
                          onClick={() =>
                            wsRef.current?.send(
                              JSON.stringify({
                                type: 'room:host-control',
                                action: student.isMuted ? 'unmute' : 'mute',
                                targetProfileId: student.profileId,
                              }),
                            )
                          }
                          title={student.isMuted ? 'Activar som do aluno' : 'Desligar microfone do aluno'}
                          className="absolute top-1.5 right-1.5 p-1 bg-black/70 hover:bg-black text-white rounded cursor-pointer"
                        >
                          {student.isMuted ? <MicOff className="w-3 h-3 text-rose-400" /> : <Mic className="w-3 h-3" />}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {stageMode === 'slideshow' && (
            <div className="flex-1 bg-white dark:bg-[#122238] rounded-xl p-5 flex flex-col justify-between gap-4 border border-[#1E3554]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#1E3554] pb-3">
                <div>
                  <p className="text-xs text-[#1769AA] dark:text-[#45B9E8] font-semibold">
                    Apresentação do Docente · Diapositivo {slides.length > 0 ? activeSlideIndex + 1 : 0} de {slides.length}
                  </p>
                  <h3 className="font-display text-base font-bold text-[#102D50] dark:text-white">
                    {currentSlide ? currentSlide.title : 'Sem diapositivos carregados'}
                  </h3>
                </div>
                {isHost && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSlideEditor(!showSlideEditor)}
                      className="px-3 py-1.5 bg-[#102D50] text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      + Novo Slide de Texto
                    </button>
                    <label className="px-3 py-1.5 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer">
                      Carregar Imagens de Slides
                      <input
                        type="file"
                        multiple
                        accept="image/*"
                        onChange={handleUploadSlideImages}
                        className="hidden"
                      />
                    </label>
                  </div>
                )}
              </div>

              {showSlideEditor && isHost && (
                <form
                  onSubmit={handleAddTextSlide}
                  className="bg-[#F3F6FA] dark:bg-[#0B1626] p-4 rounded-lg border border-slate-200 dark:border-[#1E3554] space-y-2.5"
                >
                  <input
                    type="text"
                    required
                    value={draftSlideTitle}
                    onChange={(e) => setDraftSlideTitle(e.target.value)}
                    placeholder="Título do diapositivo (Ex.: Introdução aos Algoritmos)"
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#122238] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                  />
                  <textarea
                    rows={3}
                    value={draftSlideContent}
                    onChange={(e) => setDraftSlideContent(e.target.value)}
                    placeholder="Conteúdo ou pontos-chave do diapositivo..."
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#122238] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSlideEditor(false)}
                      className="px-3 py-1.5 text-xs border border-slate-300 dark:border-[#1E3554] rounded-lg cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-1.5 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      Adicionar e Apresentar
                    </button>
                  </div>
                </form>
              )}

              {/* Active Slide Canvas */}
              <div className="flex-1 bg-[#F3F6FA] dark:bg-[#0B1626] rounded-xl border border-slate-200 dark:border-[#1E3554] p-6 flex flex-col justify-center items-center min-h-[280px]">
                {currentSlide ? (
                  currentSlide.imageData ? (
                    <img
                      src={currentSlide.imageData}
                      alt={currentSlide.title}
                      className="max-h-[340px] object-contain mx-auto rounded"
                    />
                  ) : (
                    <div className="w-full max-w-2xl space-y-4 text-left">
                      <h4 className="font-display text-2xl font-bold text-[#102D50] dark:text-white">
                        {currentSlide.title}
                      </h4>
                      <div className="text-sm text-[#263445] dark:text-slate-200 whitespace-pre-line leading-relaxed">
                        {currentSlide.content || 'Diapositivo de apresentação.'}
                      </div>
                    </div>
                  )
                ) : (
                  <p className="text-sm text-slate-500 text-center">
                    {isHost
                      ? 'Adicione diapositivos de texto ou carregue imagens acima para iniciar o Slideshow sincronizado com a turma.'
                      : 'A aguardar que o docente inicie a apresentação de slides.'}
                  </p>
                )}
              </div>

              {/* Slide Navigation Controls */}
              {slides.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-[#1E3554]">
                  <div className="flex items-center gap-1.5 overflow-x-auto max-w-full">
                    {slides.map((s, idx) => (
                      <button
                        key={s.id}
                        type="button"
                        disabled={!isHost}
                        onClick={() => isHost && saveAndSyncSlides(slides, idx)}
                        className={`px-2.5 py-1 text-xs rounded cursor-pointer whitespace-nowrap ${
                          idx === activeSlideIndex
                            ? 'bg-[#1769AA] text-white font-semibold'
                            : 'bg-[#F3F6FA] dark:bg-[#0B1626] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {idx + 1}. {s.title.slice(0, 18)}
                      </button>
                    ))}
                  </div>
                  {isHost && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={activeSlideIndex <= 0}
                        onClick={() => saveAndSyncSlides(slides, Math.max(0, activeSlideIndex - 1))}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-slate-300 dark:border-[#1E3554] rounded-lg disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>Anterior</span>
                      </button>
                      <button
                        type="button"
                        disabled={activeSlideIndex >= slides.length - 1}
                        onClick={() =>
                          saveAndSyncSlides(slides, Math.min(slides.length - 1, activeSlideIndex + 1))
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#1769AA] text-white rounded-lg disabled:opacity-40 cursor-pointer"
                      >
                        <span>Seguinte</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {stageMode === 'whiteboard' && (
            <div className="flex-1 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#122238] p-2.5 rounded-lg border border-[#1E3554] text-white text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: 'pen', icon: PenTool, label: 'Caneta' },
                    { id: 'highlighter', icon: Highlighter, label: 'Destacar' },
                    { id: 'rect', icon: Square, label: 'Rectângulo' },
                    { id: 'circle', icon: Circle, label: 'Círculo' },
                    { id: 'text', icon: TypeIcon, label: 'Equação/Texto' },
                  ].map((t) => {
                    const Icon = t.icon;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setWbTool(t.id as typeof wbTool)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded cursor-pointer ${
                          wbTool === t.id ? 'bg-[#1769AA]' : 'hover:bg-white/10'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{t.label}</span>
                      </button>
                    );
                  })}
                  <input
                    type="color"
                    value={wbColor}
                    onChange={(e) => setWbColor(e.target.value)}
                    aria-label="Cor do traço"
                    className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => syncWhiteboard(wbElements.slice(0, -1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white/10 hover:bg-white/20 rounded cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    <span>Desfazer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => syncWhiteboard([])}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white/10 hover:bg-white/20 rounded cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Limpar</span>
                  </button>
                  <button
                    type="button"
                    onClick={exportWhiteboardPng}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#1769AA] rounded cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Exportar PNG</span>
                  </button>
                </div>
              </div>
              <canvas
                ref={canvasRef}
                width={960}
                height={520}
                onMouseDown={handleCanvasDown}
                onMouseMove={handleCanvasMove}
                onMouseUp={handleCanvasUp}
                onMouseLeave={handleCanvasUp}
                className="w-full flex-1 rounded-lg bg-white cursor-crosshair border border-[#1E3554]"
              />
            </div>
          )}

          {stageMode === 'document' && (
            <div className="flex-1 bg-white dark:bg-[#122238] rounded-lg p-4 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#1E3554] pb-3">
                <p className="text-sm font-bold text-[#102D50] dark:text-white">
                  {selectedDoc ? selectedDoc.title : 'Visualizador Integrado de Documentos'}
                </p>
                <div className="flex items-center gap-2">
                  {isHost && (
                    <label className="px-3 py-1.5 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer">
                      Carregar Documento
                      <input
                        type="file"
                        accept=".pdf,.txt,.png,.jpg,.jpeg,.doc,.docx,.ppt,.pptx,.xls,.xlsx"
                        onChange={handleUploadClassroomDoc}
                        className="hidden"
                      />
                    </label>
                  )}
                  {selectedDoc?.contentData && (
                    <a
                      href={selectedDoc.contentData}
                      download={selectedDoc.fileName}
                      className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 dark:border-[#1E3554] text-xs font-semibold rounded-lg"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Descarregar</span>
                    </a>
                  )}
                </div>
              </div>
              {selectedDoc?.contentData ? (
                selectedDoc.mimeType.startsWith('image/') ? (
                  <img
                    src={selectedDoc.contentData}
                    alt={selectedDoc.title}
                    className="max-h-[420px] object-contain mx-auto"
                  />
                ) : selectedDoc.mimeType === 'application/pdf' ? (
                  <iframe
                    src={selectedDoc.contentData}
                    title={selectedDoc.title}
                    className="w-full h-[420px] rounded border border-slate-200"
                  />
                ) : (
                  <div className="p-4 text-sm text-slate-600 dark:text-slate-300">
                    Ficheiro pronto para descarga e apresentação: <strong>{selectedDoc.fileName}</strong> ({selectedDoc.mimeType}).
                  </div>
                )
              ) : (
                <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
                  Nenhum documento apresentado. O docente pode carregar PDF, imagens ou outros documentos acima.
                </div>
              )}
            </div>
          )}

          {/* Media & Host Controls Bar */}
          <div className="space-y-2 pt-2 border-t border-[#1E3554]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleMedia('mic')}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
                    micOn ? 'bg-[#1769AA] text-white' : 'bg-[#122238] text-slate-200 border border-[#1E3554]'
                  }`}
                >
                  {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                  <span>{micOn ? 'Microfone Activo' : 'Activar Microfone'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleMedia('cam')}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
                    camOn ? 'bg-[#1769AA] text-white' : 'bg-[#122238] text-slate-200 border border-[#1E3554]'
                  }`}
                >
                  {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                  <span>{camOn ? 'Câmara Activa' : 'Activar Câmara'}</span>
                </button>

                {isHost && allowScreenTech && (
                  <>
                    <button
                      type="button"
                      onClick={toggleScreenShare}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
                        screenOn ? 'bg-[#45B9E8] text-[#102D50]' : 'bg-[#122238] text-slate-200 border border-[#1E3554]'
                      }`}
                    >
                      <MonitorUp className="w-4 h-4" />
                      <span>{screenOn ? 'Parar Ecrã' : 'Partilhar Ecrã'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={toggleScreenRecording}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
                        screenRecordingActive
                          ? 'bg-rose-700 text-white'
                          : 'bg-[#122238] text-slate-200 border border-[#1E3554]'
                      }`}
                    >
                      <Disc className="w-4 h-4" />
                      <span>{screenRecordingActive ? 'Parar Gravação de Ecrã' : 'Gravar Ecrã'}</span>
                    </button>
                  </>
                )}

                {!isHost && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = !handRaised;
                      setHandRaised(next);
                      wsRef.current?.send(
                        JSON.stringify({ type: 'room:media-state', isMuted: !micOn, cameraOn: camOn, handRaised: next }),
                      );
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
                      handRaised ? 'bg-amber-500 text-[#102D50]' : 'bg-[#122238] text-slate-200 border border-[#1E3554]'
                    }`}
                  >
                    <Hand className="w-4 h-4" />
                    <span>Levantar a Mão</span>
                  </button>
                )}
              </div>

              {isHost && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      wsRef.current?.send(JSON.stringify({ type: 'room:host-control', action: 'mute-all' }))
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#122238] hover:bg-[#1A2F4A] text-slate-200 border border-[#1E3554] text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <VolumeX className="w-3.5 h-3.5" />
                    <span>Silenciar Todos</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      wsRef.current?.send(JSON.stringify({ type: 'room:host-control', action: 'toggle-lock' }))
                    }
                    className="inline-flex items-center gap-1 px-3 py-2 bg-[#122238] text-slate-200 border border-[#1E3554] text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    {activeRoom.isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                    <span>{activeRoom.isLocked ? 'Desbloquear Sala' : 'Bloquear Sala'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      wsRef.current?.send(
                        JSON.stringify({ type: 'room:host-control', action: 'toggle-student-draw' }),
                      )
                    }
                    className="px-3 py-2 bg-[#122238] text-slate-200 border border-[#1E3554] text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    {activeRoom.allowStudentDraw ? 'Quadro: Colaborativo' : 'Autorizar Quadro'}
                  </button>
                </div>
              )}
            </div>

            {isHost && !allowScreenTech && (
              <p className="text-[11px] text-slate-400">
                Disciplina fora da área tecnológica: partilha e gravação de ecrã desactivadas (utilize Slideshow e Documentos acima).
              </p>
            )}
          </div>
        </div>

        {/* Right Side Panel */}
        <div className="lg:col-span-4 border-l border-slate-200 dark:border-[#1E3554] flex flex-col">
          <div className="flex overflow-x-auto border-b border-slate-200 dark:border-[#1E3554] text-xs font-semibold">
            {[
              { id: 'chat', label: 'Chat', icon: MessageSquare },
              { id: 'participants', label: `Pessoas (${participants.length})`, icon: Users },
              { id: 'attendance', label: 'Presenças', icon: ClipboardCheck },
              { id: 'polls', label: 'Sondagens', icon: BarChart2 },
              { id: 'docs', label: 'Ficheiros', icon: FileText },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSideTab(t.id as typeof sideTab)}
                className={`flex-1 py-3 px-2 text-center border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  sideTab === t.id
                    ? 'border-[#1769AA] text-[#1769AA] dark:text-[#45B9E8]'
                    : 'border-transparent text-slate-500'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {sideTab === 'chat' && (
            <div className="flex-1 flex flex-col justify-between p-4 h-[490px]">
              <div className="space-y-2.5 overflow-y-auto pr-1 flex-1">
                {chatMessages.map((m) => (
                  <div key={m.id} className="text-xs space-y-0.5">
                    <p className="font-semibold text-[#102D50] dark:text-[#45B9E8]">{m.senderName}</p>
                    <p className="text-[#263445] dark:text-slate-200 bg-[#F3F6FA] dark:bg-[#0B1626] p-2 rounded-lg">
                      {m.content}
                    </p>
                  </div>
                ))}
              </div>
              <form onSubmit={sendChatMessage} className="flex gap-2 pt-3 border-t border-slate-200 dark:border-[#1E3554]">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Enviar mensagem na sala..."
                  className="flex-1 px-3 py-2 text-xs bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
                <button
                  type="submit"
                  aria-label="Enviar"
                  className="p-2 bg-[#1769AA] text-white rounded-lg cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}

          {sideTab === 'participants' && (
            <div className="p-4 space-y-2.5 overflow-y-auto max-h-[490px]">
              {isHost && (
                <button
                  type="button"
                  onClick={() =>
                    wsRef.current?.send(JSON.stringify({ type: 'room:host-control', action: 'mute-all' }))
                  }
                  className="w-full py-2 px-3 bg-[#102D50] hover:bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Desligar Microfone de Todos os Alunos
                </button>
              )}

              {participants.map((p) => (
                <div
                  key={p.profileId}
                  className="p-2.5 rounded-lg border border-slate-200 dark:border-[#1E3554] flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#102D50] dark:text-white truncate">
                      {p.fullName} {p.handRaised ? '(Mão levantada)' : ''}
                    </p>
                    <p className="text-slate-500">
                      {p.role === 'teacher' ? 'Docente' : 'Estudante'} ·{' '}
                      {p.online === false ? 'Desligado' : p.isMuted ? 'Microfone desligado' : 'Áudio pronto'}
                    </p>
                  </div>
                  {isHost && p.profileId !== profile.id && (
                    <div className="flex gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          wsRef.current?.send(
                            JSON.stringify({
                              type: 'room:host-control',
                              action: p.isMuted ? 'unmute' : 'mute',
                              targetProfileId: p.profileId,
                            }),
                          )
                        }
                        className="px-2 py-1 border border-slate-300 dark:border-[#1E3554] rounded cursor-pointer"
                      >
                        {p.isMuted ? 'Activar Som' : 'Desligar Mic'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          wsRef.current?.send(
                            JSON.stringify({
                              type: 'room:host-control',
                              action: 'remove',
                              targetProfileId: p.profileId,
                            }),
                          )
                        }
                        className="px-2 py-1 text-rose-700 border border-rose-300 rounded cursor-pointer"
                      >
                        Expulsar
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {sideTab === 'attendance' && (
            <div className="p-4 space-y-3 overflow-y-auto max-h-[490px]">
              <div className="text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1E3554] pb-2.5 space-y-1">
                <p className="font-semibold text-[#102D50] dark:text-white">
                  Registo Automático de Presenças
                </p>
                <p>
                  A presença só é confirmada após 10 minutos de permanência. Máximo de 3 saídas; à 4.ª saída o aluno é bloqueado nesta aula.
                </p>
              </div>

              {studentParticipants.length === 0 ? (
                <p className="text-xs text-slate-500">Ainda sem estudantes ligados nesta sessão.</p>
              ) : (
                studentParticipants.map((s) => (
                  <div
                    key={s.profileId}
                    className="p-2.5 rounded-lg border border-slate-200 dark:border-[#1E3554] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#102D50] dark:text-white">{s.fullName}</span>
                      <span
                        className={
                          s.blockedForSession
                            ? 'text-rose-700 dark:text-rose-400 font-semibold'
                            : s.presenceConfirmed
                              ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                              : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {s.blockedForSession
                          ? 'Bloqueado'
                          : s.presenceConfirmed
                            ? 'Presente (≥ 10 min)'
                            : 'A aguardar 10 min'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Saídas: {s.leaveCount ?? 0}/3 · Estado: {s.online === false ? 'Fora da sala' : 'Em sala'}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}

          {sideTab === 'polls' && (
            <div className="p-4 space-y-4 overflow-y-auto max-h-[490px]">
              {isHost && (
                <form onSubmit={handleCreatePoll} className="space-y-2 pb-3 border-b border-slate-200 dark:border-[#1E3554]">
                  <input
                    type="text"
                    value={pollQuestion}
                    onChange={(e) => setPollQuestion(e.target.value)}
                    placeholder="Pergunta da sondagem..."
                    className="w-full px-2.5 py-1.5 text-xs bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded"
                  />
                  <textarea
                    rows={2}
                    value={pollOptionsInput}
                    onChange={(e) => setPollOptionsInput(e.target.value)}
                    placeholder="Uma opção por linha"
                    className="w-full px-2.5 py-1.5 text-xs bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded"
                  />
                  <button type="submit" className="w-full py-1.5 bg-[#1769AA] text-white text-xs font-semibold rounded cursor-pointer">
                    Lançar Sondagem
                  </button>
                </form>
              )}
              {polls.map((poll) => {
                const totalVotes = Object.keys(poll.votes || {}).length;
                return (
                  <div key={poll.id} className="p-3 rounded-lg border border-slate-200 dark:border-[#1E3554] space-y-2 text-xs">
                    <p className="font-bold text-[#102D50] dark:text-white">{poll.question}</p>
                    {poll.options.map((opt, idx) => {
                      const count = Object.values(poll.votes || {}).filter((v) => v === idx).length;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => handleVotePoll(poll.id, idx)}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded bg-[#F3F6FA] dark:bg-[#0B1626] hover:border-[#1769AA] border border-transparent cursor-pointer"
                        >
                          <span>{opt}</span>
                          <span className="font-mono tabular-nums">{count}</span>
                        </button>
                      );
                    })}
                    <p className="text-[11px] text-slate-500">Total de votos: {totalVotes}</p>
                  </div>
                );
              })}
            </div>
          )}

          {sideTab === 'docs' && (
            <div className="p-4 space-y-2 overflow-y-auto max-h-[490px]">
              {docs.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhum documento partilhado nesta sala.</p>
              ) : (
                docs.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setSelectedDoc(d);
                      setStageMode('document');
                      if (isHost && wsRef.current?.readyState === WebSocket.OPEN) {
                        wsRef.current.send(JSON.stringify({ type: 'classroom:doc-sync', documentId: d.id }));
                      }
                    }}
                    className="w-full text-left p-2.5 rounded-lg border border-slate-200 dark:border-[#1E3554] hover:border-[#1769AA] text-xs cursor-pointer"
                  >
                    <p className="font-semibold text-[#102D50] dark:text-white">{d.title}</p>
                    <p className="text-slate-500">
                      {d.fileName} {isHost ? '· Clique para apresentar' : ''}
                    </p>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const RemoteVideoTile: React.FC<{ stream: MediaStream; label: string; spotlight?: boolean }> = ({
  stream,
  label,
  spotlight = false,
}) => {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return (
    <div
      className={
        spotlight
          ? 'relative w-full h-full min-h-[340px]'
          : 'relative w-full h-full overflow-hidden rounded-lg bg-[#122238]'
      }
    >
      <video
        ref={ref}
        autoPlay
        playsInline
        className={spotlight ? 'w-full h-full max-h-[420px] object-contain' : 'w-full h-full object-cover'}
      />
      <span className="absolute bottom-2 left-2 px-2 py-0.5 bg-black/70 text-white text-[11px] rounded">
        {label}
      </span>
    </div>
  );
};
