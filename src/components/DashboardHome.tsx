import React, { useEffect, useState } from 'react';
import {
  Video,
  BookOpen,
  ClipboardCheck,
  Award,
  Users,
  Building2,
  ShieldAlert,
  CheckCircle2,
  Sparkles,
  Plus,
  Calendar as CalendarIcon,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  Profile,
  Membership,
  Institution,
  Course,
  Classroom,
  Assignment,
  GradeRecord,
  NavSection,
} from '../types.ts';

interface DashboardHomeProps {
  profile: Profile;
  memberships: Membership[];
  activeInstitutionId: number | null;
  activeRole: string;
  onNavigate: (section: NavSection) => void;
  onRefreshSession: () => Promise<void>;
  onSelectInstitution: (instId: number) => void;
}

export const DashboardHome: React.FC<DashboardHomeProps> = ({
  profile,
  memberships,
  activeInstitutionId,
  activeRole,
  onNavigate,
  onRefreshSession,
  onSelectInstitution,
}) => {
  const [courses, setCourses] = useState<Course[]>([]);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [grades, setGrades] = useState<GradeRecord[]>([]);
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [analytics, setAnalytics] = useState<{
    activeEnrollments: number;
    coursesCount: number;
    classroomsCount: number;
    submissionsCount: number;
    attendanceRate: number;
    averageGrade: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  // Create institution / join institution state
  const [showCreateInst, setShowCreateInst] = useState(false);
  const [instName, setInstName] = useState('');
  const [instType, setInstType] = useState('secondary');
  const [instProvince, setInstProvince] = useState('Maputo');
  const [instCity, setInstCity] = useState('Maputo');
  const [instDesc, setInstDesc] = useState('');
  const [joinRole, setJoinRole] = useState('student');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Superadmin data
  const [superData, setSuperData] = useState<{
    institutions: Institution[];
    users: Profile[];
    auditLogs: Array<{ id: number; action: string; targetType: string; actorName: string | null; createdAt: string }>;
    flaggedMessages: Array<{ id: number; content: string; senderName: string; createdAt: string }>;
  } | null>(null);

  useEffect(() => {
    loadDashboardData();
  }, [activeInstitutionId, profile.id]);

  async function loadDashboardData() {
    setLoading(true);
    try {
      const qs = activeInstitutionId ? `?institutionId=${activeInstitutionId}` : '';
      const [cRes, rRes, aRes, gRes, iRes, anRes] = await Promise.all([
        authFetch(`/api/courses${qs}`),
        authFetch(`/api/classrooms${qs}`),
        authFetch(`/api/assignments${qs}`),
        authFetch(`/api/grades${qs}`),
        authFetch('/api/institutions'),
        authFetch(`/api/analytics${qs}`),
      ]);

      const [cData, rData, aData, gData, iData, anData] = await Promise.all([
        cRes.json(),
        rRes.json(),
        aRes.json(),
        gRes.json(),
        iRes.json(),
        anRes.json(),
      ]);

      setCourses(cData.courses ?? []);
      setClassrooms(rData.classrooms ?? []);
      setAssignments(aData.assignments ?? []);
      setGrades(gData.grades ?? []);
      setInstitutions(iData.institutions ?? []);
      setAnalytics(anData.metrics ?? null);

      if (profile.globalRole === 'superadmin') {
        const sRes = await authFetch('/api/superadmin/overview');
        if (sRes.ok) {
          setSuperData(await sRes.json());
        }
      }
    } catch {
      // handled silently by state
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateInstitution(e: React.FormEvent) {
    e.preventDefault();
    setStatusMessage(null);
    try {
      const res = await authFetch('/api/institutions', {
        method: 'POST',
        body: JSON.stringify({
          name: instName,
          type: instType,
          province: instProvince,
          city: instCity,
          description: instDesc,
          requestedRole: instType === 'independent' ? 'teacher' : 'institution_admin',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMessage(data.error || 'Erro ao criar instituição.');
        return;
      }
      setInstName('');
      setInstDesc('');
      setShowCreateInst(false);
      await onRefreshSession();
      onSelectInstitution(data.institution.id);
      await loadDashboardData();
      setStatusMessage('Espaço institucional criado e associado à sua conta.');
    } catch {
      setStatusMessage('Erro de ligação ao criar instituição.');
    }
  }

  async function handleJoinInstitution(instId: number) {
    setStatusMessage(null);
    try {
      const res = await authFetch(`/api/institutions/${instId}/join`, {
        method: 'POST',
        body: JSON.stringify({ role: joinRole }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMessage(data.error || 'Erro ao aderir à instituição.');
        return;
      }
      await onRefreshSession();
      onSelectInstitution(instId);
      setStatusMessage(
        data.membership?.status === 'pending'
          ? 'Pedido enviado. Aguarda verificação da direcção institucional.'
          : 'Inscrição activada com sucesso.',
      );
    } catch {
      setStatusMessage('Não foi possível concluir a adesão.');
    }
  }

  async function handleInitializeCatalog() {
    setStatusMessage(null);
    const res = await authFetch('/api/superadmin/initialize-catalog', { method: 'POST' });
    const data = await res.json();
    setStatusMessage(data.message || 'Catálogo académico base criado em Moçambique.');
    await onRefreshSession();
    await loadDashboardData();
  }

  async function handleSuperInstitutionStatus(id: number, status: string) {
    await authFetch(`/api/superadmin/institutions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadDashboardData();
    await onRefreshSession();
  }

  async function handleSuperVerifyTeacher(userId: number, teacherVerified: boolean) {
    await authFetch(`/api/superadmin/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ teacherVerified }),
    });
    await loadDashboardData();
  }

  const isTeacherOrAdmin = ['superadmin', 'institution_admin', 'director', 'teacher', 'trainer'].includes(
    activeRole,
  );
  const averageGrade = grades.length
    ? (grades.reduce((acc, g) => acc + g.score, 0) / grades.length).toFixed(1)
    : '—';

  return (
    <div className="space-y-8">
      {/* Welcome Banner */}
      <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <img
            src={profile.avatarUrl || '/src/assets/images/avatar_educator_pro_1797249202648.jpg'}
            alt={profile.fullName}
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded-full object-cover border border-slate-200 dark:border-[#1E3554] shrink-0"
          />
          <div>
            <p className="text-xs font-medium text-[#1769AA] dark:text-[#45B9E8]">
              Bem-vindo(a) à SALA VIRTUAL
            </p>
            <h1 className="font-display text-xl lg:text-2xl font-bold text-[#102D50] dark:text-white">
              {profile.fullName}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Perfil activo: <span className="font-semibold text-[#263445] dark:text-slate-200">{activeRole}</span>
              {' · '}
              {profile.email}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('salas')}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#1769AA] hover:bg-[#102D50] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Video className="w-4 h-4" />
            <span>{isTeacherOrAdmin ? 'Gerir Salas Virtuais' : 'Entrar numa Sala'}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('ia')}
            className="inline-flex items-center gap-2 px-4 py-2 border border-slate-300 dark:border-[#1E3554] hover:border-[#1769AA] text-[#102D50] dark:text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-[#1769AA] dark:text-[#45B9E8]" />
            <span>{isTeacherOrAdmin ? 'Assistente Pedagógico IA' : 'Tutor de IA'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreateInst(!showCreateInst)}
            className="inline-flex items-center gap-2 px-4 py-2 border border-slate-300 dark:border-[#1E3554] hover:border-[#1769AA] text-[#102D50] dark:text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nova Instituição / Espaço</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="bg-white dark:bg-[#122238] border border-[#1769AA] rounded-lg px-4 py-3 text-sm text-[#102D50] dark:text-white flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#1769AA] dark:text-[#45B9E8] shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Create Institution Form */}
      {showCreateInst && (
        <form
          onSubmit={handleCreateInstitution}
          className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white">
              Registar Instituição ou Espaço de Formador Independente
            </h2>
            <button
              type="button"
              onClick={() => setShowCreateInst(false)}
              className="text-xs text-slate-500 hover:underline cursor-pointer"
            >
              Fechar
            </button>
          </div>
          <div className="grid md:grid-cols-4 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium mb-1">Nome da instituição / espaço</label>
              <input
                type="text"
                required
                value={instName}
                onChange={(e) => setInstName(e.target.value)}
                placeholder="Ex.: Escola Secundária da Polana"
                className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Tipologia</label>
              <select
                value={instType}
                onChange={(e) => setInstType(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              >
                <option value="primary">Escola Primária</option>
                <option value="secondary">Escola Secundária</option>
                <option value="university">Universidade</option>
                <option value="institute">Instituto Superior</option>
                <option value="training_center">Centro de Formação Profissional</option>
                <option value="tutoring_center">Centro de Explicação</option>
                <option value="independent">Professor / Formador Independente</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Província / Cidade</label>
              <input
                type="text"
                value={instProvince}
                onChange={(e) => {
                  setInstProvince(e.target.value);
                  setInstCity(e.target.value);
                }}
                className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Descrição institucional</label>
            <textarea
              rows={2}
              value={instDesc}
              onChange={(e) => setInstDesc(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 bg-[#102D50] hover:bg-[#1769AA] text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
          >
            Criar Espaço Institucional
          </button>
        </form>
      )}

      {/* Onboarding if user has no active institution */}
      {memberships.length === 0 && (
        <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white">
                Associe-se a uma instituição ou crie o seu espaço
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
                Seleccione o seu perfil de pedido e escolha uma instituição disponível ou crie uma nova acima.
              </p>
            </div>
            {profile.globalRole === 'superadmin' && institutions.length === 0 && (
              <button
                type="button"
                onClick={handleInitializeCatalog}
                className="px-4 py-2 bg-[#1769AA] hover:bg-[#102D50] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Inicializar Catálogo Base (Moçambique)
              </button>
            )}
          </div>

          {institutions.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <label className="text-xs font-medium">Perfil a solicitar:</label>
                <select
                  value={joinRole}
                  onChange={(e) => setJoinRole(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                >
                  <option value="student">Estudante</option>
                  <option value="teacher">Professor (sujeito a verificação)</option>
                  <option value="trainer">Formador (sujeito a verificação)</option>
                  <option value="guardian">Encarregado de Educação</option>
                </select>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                {institutions.map((inst) => (
                  <div
                    key={inst.id}
                    className="p-4 rounded-lg border border-slate-200 dark:border-[#1E3554] flex items-center justify-between gap-4"
                  >
                    <div>
                      <p className="font-semibold text-sm text-[#102D50] dark:text-white">{inst.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {inst.city}, {inst.province}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleJoinInstitution(inst.id)}
                      className="px-3 py-1.5 bg-[#102D50] hover:bg-[#1769AA] text-white text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Aderir
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Key Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
            <span>Cursos Disponíveis</span>
            <BookOpen className="w-4 h-4 text-[#1769AA] dark:text-[#45B9E8]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[#102D50] dark:text-white tabular-nums">
            {loading ? '—' : courses.length}
          </p>
        </div>

        <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
            <span>Salas Virtuais</span>
            <Video className="w-4 h-4 text-[#1769AA] dark:text-[#45B9E8]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[#102D50] dark:text-white tabular-nums">
            {loading ? '—' : classrooms.length}
          </p>
        </div>

        <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
            <span>Trabalhos Activos</span>
            <ClipboardCheck className="w-4 h-4 text-[#1769AA] dark:text-[#45B9E8]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[#102D50] dark:text-white tabular-nums">
            {loading ? '—' : assignments.length}
          </p>
        </div>

        <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
            <span>{isTeacherOrAdmin ? 'Média Global' : 'Sua Média'}</span>
            <Award className="w-4 h-4 text-[#1769AA] dark:text-[#45B9E8]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[#102D50] dark:text-white tabular-nums">
            {loading ? '—' : isTeacherOrAdmin ? analytics?.averageGrade ?? '—' : averageGrade}
          </p>
        </div>
      </div>

      {/* Role-Specific Grid: Upcoming Classrooms + Recent Grades / Assignments */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white">
              Próximas Aulas e Salas Virtuais
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('salas')}
              className="text-xs font-semibold text-[#1769AA] dark:text-[#45B9E8] hover:underline cursor-pointer"
            >
              Ver todas
            </button>
          </div>

          {classrooms.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Nenhuma sala virtual agendada neste momento.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1E3554]">
              {classrooms.slice(0, 5).map((room) => (
                <div key={room.id} className="py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {room.subjectName} · {room.scheduledDate} às {room.startTime} · Código{' '}
                      <span className="font-mono font-semibold text-[#1769AA] dark:text-[#45B9E8]">
                        {room.roomCode}
                      </span>
                    </p>
                    <p className="font-semibold text-sm text-[#102D50] dark:text-white truncate">
                      {room.title}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('salas')}
                    className="px-3 py-1.5 bg-[#102D50] hover:bg-[#1769AA] text-white text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Abrir Sala
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white">
              {isTeacherOrAdmin ? 'Acções Rápidas Docentes' : 'Últimas Notas e Trabalhos'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('calendario')}
              className="text-xs font-semibold text-[#1769AA] dark:text-[#45B9E8] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <CalendarIcon className="w-3.5 h-3.5" />
              <span>Calendário</span>
            </button>
          </div>

          {isTeacherOrAdmin ? (
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'Criar Curso', section: 'cursos' as NavSection },
                { label: 'Disciplinas', section: 'disciplinas' as NavSection },
                { label: 'Nova Avaliação', section: 'avaliacoes' as NavSection },
                { label: 'Publicar Trabalho', section: 'trabalhos' as NavSection },
                { label: 'Emitir Certificado', section: 'certificados' as NavSection },
                { label: 'Pautas e Relatórios', section: 'relatorios' as NavSection },
              ].map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  onClick={() => onNavigate(btn.section)}
                  className="p-3 text-left border border-slate-200 dark:border-[#1E3554] hover:border-[#1769AA] rounded-lg text-xs font-semibold text-[#102D50] dark:text-white transition-colors cursor-pointer"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          ) : grades.length === 0 && assignments.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Sem avaliações ou trabalhos registados até ao momento.
            </p>
          ) : (
            <div className="space-y-3">
              {grades.slice(0, 4).map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-[#1E3554]"
                >
                  <div>
                    <p className="text-sm font-medium text-[#102D50] dark:text-white">{g.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{g.subjectName}</p>
                  </div>
                  <span className="font-mono text-sm font-bold text-[#1769AA] dark:text-[#45B9E8] tabular-nums">
                    {g.score}/{g.maxScore}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Superadmin Central Control Panel */}
      {profile.globalRole === 'superadmin' && superData && (
        <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-[#1E3554] pb-4">
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="w-5 h-5 text-[#1769AA] dark:text-[#45B9E8]" />
              <div>
                <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white">
                  Painel Central do Superadministrador
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Aprovação de instituições, verificação docente, moderação e auditoria global
                </p>
              </div>
            </div>
            {superData.institutions.length === 0 && (
              <button
                type="button"
                onClick={handleInitializeCatalog}
                className="px-4 py-2 bg-[#102D50] hover:bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Inicializar Catálogo Base (Moçambique)
              </button>
            )}
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-[#102D50] dark:text-white flex items-center gap-2">
                <Building2 className="w-4 h-4" />
                <span>Instituições ({superData.institutions.length})</span>
              </h3>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {superData.institutions.map((inst) => (
                  <div
                    key={inst.id}
                    className="p-3 rounded-lg border border-slate-200 dark:border-[#1E3554] flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#102D50] dark:text-white">{inst.name}</p>
                      <p className="text-slate-500">
                        {inst.city} · Estado: <span className="font-semibold">{inst.status}</span> · Plano {inst.plan}
                      </p>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      {inst.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => handleSuperInstitutionStatus(inst.id, 'approved')}
                          className="px-2.5 py-1 bg-emerald-700 text-white rounded font-semibold cursor-pointer"
                        >
                          Aprovar
                        </button>
                      )}
                      {inst.status !== 'suspended' && (
                        <button
                          type="button"
                          onClick={() => handleSuperInstitutionStatus(inst.id, 'suspended')}
                          className="px-2.5 py-1 border border-rose-300 text-rose-700 dark:text-rose-400 rounded font-semibold cursor-pointer"
                        >
                          Suspender
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-bold text-[#102D50] dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4" />
                <span>Utilizadores e Verificação Docente ({superData.users.length})</span>
              </h3>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {superData.users.map((u) => (
                  <div
                    key={u.id}
                    className="p-3 rounded-lg border border-slate-200 dark:border-[#1E3554] flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#102D50] dark:text-white truncate">{u.fullName}</p>
                      <p className="text-slate-500 truncate">
                        {u.email} · Docente: {u.teacherVerified ? 'Verificado' : 'Não verificado'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSuperVerifyTeacher(u.id, !u.teacherVerified)}
                      className="px-2.5 py-1 border border-slate-300 dark:border-[#1E3554] rounded font-semibold shrink-0 cursor-pointer"
                    >
                      {u.teacherVerified ? 'Revogar Docente' : 'Verificar Docente'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-[#1E3554]">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Registos de Auditoria Recentes
            </h3>
            <div className="max-h-40 overflow-y-auto text-xs space-y-1 font-mono">
              {superData.auditLogs.map((log) => (
                <div key={log.id} className="text-slate-600 dark:text-slate-300">
                  {new Date(log.createdAt).toLocaleString('pt-PT')} · {log.actorName || 'Sistema'} · {log.action} ({log.targetType})
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
