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
} from 'lucide-react';
import { auth, authFetch } from '../lib/firebase.ts';
import type { Classroom, Profile, Subject } from '../types.ts';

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
  const [sideTab, setSideTab] = useState<'chat' | 'participants' | 'polls' | 'docs'>('chat');
  const [stageMode, setStageMode] = useState<'video' | 'whiteboard' | 'document'>('video');
  const [participants, setParticipants] = useState<LiveParticipant[]>([]);
  const [chatMessages, setChatMessages] = useState<
    Array<{ id: number; senderId: number; senderName: string; content: string; createdAt: string }>
  >([]);
  const [chatInput, setChatInput] = useState('');
  const [polls, setPolls] = useState<ClassroomPoll[]>([]);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptionsInput, setPollOptionsInput] = useState('Sim\nNão');
  const [docs, setDocs] = useState<ClassroomDoc[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<ClassroomDoc | null>(null);

  // Media & WebRTC
  const [micOn, setMicOn] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [screenOn, setScreenOn] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [recordingActive, setRecordingActive] = useState(false);
  const [remoteStreams, setRemoteStreams] = useState<Record<number, MediaStream>>({});

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const peersRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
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
      cleanupLiveSession();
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

  async function enterRoom(roomId: number) {
    cleanupLiveSession();
    const res = await authFetch(`/api/classrooms/${roomId}`);
    const data = await res.json();
    if (!res.ok) {
      setStatusNote(data.error || 'Erro ao abrir sala.');
      return;
    }

    setActiveRoom(data.classroom);
    setChatMessages(data.messages ?? []);
    setPolls(data.polls ?? []);
    setDocs(data.documents ?? []);
    setWbElements(data.whiteboardElements ?? []);
    if (data.documents?.length) setSelectedDoc(data.documents[0]);

    // Connect WebSocket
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
      } else if (msg.type === 'room:participants') {
        const list = (msg.participants ?? []) as LiveParticipant[];
        setParticipants(list);
        // Initiate WebRTC offers to newly joined peers when we have local stream
        if (localStreamRef.current) {
          for (const p of list) {
            if (p.profileId !== profile.id && !peersRef.current.has(p.profileId)) {
              createPeerOffer(p.profileId);
            }
          }
        }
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
      } else if (msg.type === 'room:state-changed') {
        setActiveRoom((prev) => (prev ? { ...prev, ...msg } : prev));
      } else if (msg.type === 'room:removed') {
        setStatusNote('Foi removido da sala pelo docente responsável.');
        cleanupLiveSession();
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
      if (!localStreamRef.current) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: kind === 'cam' || camOn,
        });
        localStreamRef.current = stream;
        if (localVideoRef.current) localVideoRef.current.srcObject = stream;
        setMicOn(true);
        setCamOn(stream.getVideoTracks().length > 0);
        for (const p of participants) {
          if (p.profileId !== profile.id) createPeerOffer(p.profileId);
        }
      } else {
        if (kind === 'mic') {
          const next = !micOn;
          localStreamRef.current.getAudioTracks().forEach((t) => (t.enabled = next));
          setMicOn(next);
        } else {
          const next = !camOn;
          if (next && localStreamRef.current.getVideoTracks().length === 0) {
            const vidStream = await navigator.mediaDevices.getUserMedia({ video: true });
            const vidTrack = vidStream.getVideoTracks()[0];
            localStreamRef.current.addTrack(vidTrack);
            peersRef.current.forEach((pc) => pc.addTrack(vidTrack, localStreamRef.current!));
          }
          localStreamRef.current.getVideoTracks().forEach((t) => (t.enabled = next));
          setCamOn(next);
        }
      }
      wsRef.current?.send(
        JSON.stringify({
          type: 'room:media-state',
          isMuted: kind === 'mic' ? micOn : !micOn,
          cameraOn: kind === 'cam' ? !camOn : camOn,
          handRaised,
        }),
      );
    } catch {
      setStatusNote('Permita o acesso ao microfone/câmara no navegador para activar áudio ou vídeo.');
    }
  }

  async function toggleScreenShare() {
    try {
      if (!screenOn) {
        const display = await navigator.mediaDevices.getDisplayMedia({ video: true });
        if (localVideoRef.current) localVideoRef.current.srcObject = display;
        const screenTrack = display.getVideoTracks()[0];
        peersRef.current.forEach((pc) => {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (sender) sender.replaceTrack(screenTrack);
          else pc.addTrack(screenTrack, display);
        });
        screenTrack.onended = () => setScreenOn(false);
        setScreenOn(true);
      } else {
        if (localVideoRef.current && localStreamRef.current) {
          localVideoRef.current.srcObject = localStreamRef.current;
        }
        setScreenOn(false);
      }
    } catch {
      setStatusNote('Partilha de ecrã cancelada ou não suportada.');
    }
  }

  function toggleRecording() {
    if (!activeRoom) return;
    if (!recordingActive) {
      if (!localStreamRef.current) {
        setStatusNote('Active o microfone ou câmara antes de gravar a sessão.');
        return;
      }
      recordedChunksRef.current = [];
      const recorder = new MediaRecorder(localStreamRef.current);
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `aula-${activeRoom.roomCode}.webm`;
        a.click();
        URL.revokeObjectURL(url);
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setRecordingActive(true);
    } else {
      mediaRecorderRef.current?.stop();
      setRecordingActive(false);
    }
  }

  function cleanupLiveSession() {
    wsRef.current?.send(JSON.stringify({ type: 'room:leave' }));
    wsRef.current?.close();
    wsRef.current = null;
    peersRef.current.forEach((pc) => pc.close());
    peersRef.current.clear();
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    setRemoteStreams({});
    setMicOn(false);
    setCamOn(false);
    setScreenOn(false);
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
        setDocs((prev) => [...prev, data.document]);
        setSelectedDoc(data.document);
        setStageMode('document');
      }
    };
    reader.readAsDataURL(file);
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

  // Room Lobby when not inside a live classroom
  if (!activeRoom) {
    return (
      <div className="space-y-6">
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
              className="px-4 py-2 bg-[#102D50] hover:bg-[#1769AA] text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              Entrar por Código
            </button>
          </form>

          {isStaff && activeInstitutionId && subjects.length > 0 && (
            <button
              type="button"
              onClick={() => setShowCreate(!showCreate)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#1769AA] hover:bg-[#102D50] text-white text-sm font-semibold rounded-lg cursor-pointer shrink-0"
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
                    {s.name}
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
                <option value="presentation">Modalidade: Apresentação</option>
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
            <div className="flex items-center justify-between">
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
            rooms.map((rm) => (
              <div
                key={rm.id}
                className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-1.5">
                  <p className="text-xs text-slate-500">
                    {rm.subjectName} · {rm.scheduledDate} às {rm.startTime} · {rm.modality}
                  </p>
                  <h3 className="font-display text-lg font-bold text-[#102D50] dark:text-white">{rm.title}</h3>
                  <p className="text-xs text-slate-500">
                    Docente: {rm.hostName} · Código:{' '}
                    <span className="font-mono font-bold text-[#1769AA] dark:text-[#45B9E8]">{rm.roomCode}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => enterRoom(rm.id)}
                  className="w-full py-2 bg-[#102D50] hover:bg-[#1769AA] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  Entrar na Sala Virtual
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  const isHost = activeRoom.hostId === profile.id || profile.globalRole === 'superadmin';

  // Active Live Classroom Workspace
  return (
    <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl overflow-hidden">
      {/* Classroom Header */}
      <div className="px-5 py-3.5 bg-[#102D50] text-white flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[#45B9E8]">
            {activeRoom.subjectName} · Código {activeRoom.roomCode}
            {activeRoom.isLocked ? ' · Sala Bloqueada' : ''}
          </p>
          <h2 className="font-display text-base font-bold">{activeRoom.title}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setStageMode('video')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
              stageMode === 'video' ? 'bg-[#1769AA] text-white' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            Videoconferência
          </button>
          <button
            type="button"
            onClick={() => setStageMode('whiteboard')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
              stageMode === 'whiteboard' ? 'bg-[#1769AA] text-white' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>Quadro Digital</span>
          </button>
          <button
            type="button"
            onClick={() => setStageMode('document')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
              stageMode === 'document' ? 'bg-[#1769AA] text-white' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Documentos</span>
          </button>
          <button
            type="button"
            onClick={() => {
              cleanupLiveSession();
              setActiveRoom(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            <span>Sair da Aula</span>
          </button>
        </div>
      </div>

      {/* Main Stage + Side Panel */}
      <div className="grid lg:grid-cols-12 min-h-[540px]">
        {/* Stage */}
        <div className="lg:col-span-8 p-4 bg-[#0B1626] flex flex-col justify-between gap-4">
          {stageMode === 'video' && (
            <div className="grid sm:grid-cols-2 gap-4 flex-1">
              <div className="relative rounded-lg overflow-hidden bg-[#122238] border border-[#1E3554] flex items-center justify-center min-h-[240px]">
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                />
                {!camOn && !screenOn && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-300 text-xs gap-2">
                    <div className="w-14 h-14 rounded-full bg-[#1769AA] flex items-center justify-center text-white font-bold text-lg">
                      {profile.fullName.charAt(0)}
                    </div>
                    <span>{profile.fullName} (Você)</span>
                  </div>
                )}
              </div>

              {Object.entries(remoteStreams).map(([peerId, stream]) => {
                const peerInfo = participants.find((p) => p.profileId === Number(peerId));
                return (
                  <RemoteVideoTile
                    key={peerId}
                    stream={stream}
                    label={peerInfo?.fullName || `Participante #${peerId}`}
                  />
                );
              })}

              {Object.keys(remoteStreams).length === 0 && (
                <div className="rounded-lg bg-[#122238] border border-[#1E3554] flex flex-col items-center justify-center p-6 text-center text-slate-300 text-xs space-y-2 min-h-[240px]">
                  <Users className="w-7 h-7 text-[#45B9E8]" />
                  <p className="font-semibold text-white">Ligação em Tempo Real Activa</p>
                  <p>
                    Partilhe o código <span className="font-mono text-[#45B9E8]">{activeRoom.roomCode}</span> com a turma para iniciarem áudio, vídeo, quadro digital e chat síncrono.
                  </p>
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
                    Ficheiro pronto para descarga: <strong>{selectedDoc.fileName}</strong> ({selectedDoc.mimeType}).
                  </div>
                )
              ) : (
                <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
                  Nenhum documento apresentado. O docente pode carregar PDF, imagens ou apresentações acima.
                </div>
              )}
            </div>
          )}

          {/* Media & Host Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1E3554]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => toggleMedia('mic')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                  micOn ? 'bg-[#1769AA] text-white' : 'bg-[#122238] text-slate-200 border border-[#1E3554]'
                }`}
              >
                {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                <span>{micOn ? 'Microfone Activo' : 'Activar Microfone'}</span>
              </button>
              <button
                type="button"
                onClick={() => toggleMedia('cam')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                  camOn ? 'bg-[#1769AA] text-white' : 'bg-[#122238] text-slate-200 border border-[#1E3554]'
                }`}
              >
                {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                <span>{camOn ? 'Câmara Activa' : 'Activar Câmara'}</span>
              </button>
              <button
                type="button"
                onClick={toggleScreenShare}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                  screenOn ? 'bg-[#45B9E8] text-[#102D50]' : 'bg-[#122238] text-slate-200 border border-[#1E3554]'
                }`}
              >
                <MonitorUp className="w-4 h-4" />
                <span>Partilhar Ecrã</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !handRaised;
                  setHandRaised(next);
                  wsRef.current?.send(
                    JSON.stringify({ type: 'room:media-state', isMuted: !micOn, cameraOn: camOn, handRaised: next }),
                  );
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                  handRaised ? 'bg-amber-500 text-[#102D50]' : 'bg-[#122238] text-slate-200 border border-[#1E3554]'
                }`}
              >
                <Hand className="w-4 h-4" />
                <span>Levantar a Mão</span>
              </button>
            </div>

            {isHost && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => wsRef.current?.send(JSON.stringify({ type: 'room:host-control', action: 'toggle-lock' }))}
                  className="inline-flex items-center gap-1 px-3 py-2 bg-[#122238] text-slate-200 border border-[#1E3554] text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {activeRoom.isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  <span>{activeRoom.isLocked ? 'Desbloquear Sala' : 'Bloquear Sala'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    wsRef.current?.send(JSON.stringify({ type: 'room:host-control', action: 'toggle-student-draw' }))
                  }
                  className="px-3 py-2 bg-[#122238] text-slate-200 border border-[#1E3554] text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {activeRoom.allowStudentDraw ? 'Quadro: Colaborativo' : 'Autorizar Alunos no Quadro'}
                </button>
                <button
                  type="button"
                  onClick={toggleRecording}
                  className={`px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                    recordingActive ? 'bg-rose-700 text-white' : 'bg-[#122238] text-slate-200 border border-[#1E3554]'
                  }`}
                >
                  {recordingActive ? 'Parar e Guardar Gravação' : 'Gravar Aula (com Consentimento)'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Side Panel */}
        <div className="lg:col-span-4 border-l border-slate-200 dark:border-[#1E3554] flex flex-col">
          <div className="grid grid-cols-4 border-b border-slate-200 dark:border-[#1E3554] text-xs font-semibold">
            {[
              { id: 'chat', label: 'Chat', icon: MessageSquare },
              { id: 'participants', label: `Pessoas (${participants.length})`, icon: Users },
              { id: 'polls', label: 'Sondagens', icon: BarChart2 },
              { id: 'docs', label: 'Ficheiros', icon: FileText },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSideTab(t.id as typeof sideTab)}
                className={`py-3 px-2 text-center border-b-2 transition-colors cursor-pointer ${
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
            <div className="flex-1 flex flex-col justify-between p-4 h-[460px]">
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
            <div className="p-4 space-y-2 overflow-y-auto max-h-[460px]">
              {participants.map((p) => (
                <div
                  key={p.profileId}
                  className="p-2.5 rounded-lg border border-slate-200 dark:border-[#1E3554] flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#102D50] dark:text-white">
                      {p.fullName} {p.handRaised ? '(Mão levantada)' : ''}
                    </p>
                    <p className="text-slate-500">
                      {p.role} · {p.isMuted ? 'Silenciado' : 'Áudio pronto'}
                    </p>
                  </div>
                  {isHost && p.profileId !== profile.id && (
                    <div className="flex gap-1">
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
                        {p.isMuted ? 'Activar Som' : 'Silenciar'}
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
                        Remover
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {sideTab === 'polls' && (
            <div className="p-4 space-y-4 overflow-y-auto max-h-[460px]">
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
            <div className="p-4 space-y-2 overflow-y-auto max-h-[460px]">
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
                    }}
                    className="w-full text-left p-2.5 rounded-lg border border-slate-200 dark:border-[#1E3554] hover:border-[#1769AA] text-xs cursor-pointer"
                  >
                    <p className="font-semibold text-[#102D50] dark:text-white">{d.title}</p>
                    <p className="text-slate-500">{d.fileName}</p>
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

const RemoteVideoTile: React.FC<{ stream: MediaStream; label: string }> = ({ stream, label }) => {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return (
    <div className="relative rounded-lg overflow-hidden bg-[#122238] border border-[#1E3554] min-h-[240px]">
      <video ref={ref} autoPlay playsInline className="w-full h-full object-cover" />
      <span className="absolute bottom-2 left-2 px-2 py-0.5 bg-black/65 text-white text-xs rounded">
        {label}
      </span>
    </div>
  );
};
