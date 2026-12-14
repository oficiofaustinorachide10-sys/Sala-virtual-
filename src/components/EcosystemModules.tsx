import React, { useEffect, useState } from 'react';
import {
  BookMarked,
  Heart,
  Search,
  Sparkles,
  Send,
  MessageCircle,
  BarChart3,
  Award,
  Users,
  Settings,
  HelpCircle,
  Download,
  CheckCircle2,
  Printer,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  Profile,
  LibraryResource,
  AiConversation,
  CertificateRecord,
  Course,
} from '../types.ts';

interface EcosystemModulesProps {
  section:
    | 'biblioteca'
    | 'mensagens'
    | 'ia'
    | 'relatorios'
    | 'certificados'
    | 'encarregados'
    | 'instituicao'
    | 'definicoes'
    | 'ajuda';
  profile: Profile;
  activeInstitutionId: number | null;
  activeRole: string;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onRefreshSession: () => Promise<void>;
}

const LIBRARY_CATEGORIES: Record<string, string> = {
  book: 'Livro',
  manual: 'Manual Escolar',
  article: 'Artigo Científico',
  magazine: 'Revista',
  document: 'Documento',
  video: 'Vídeo Educativo',
  presentation: 'Apresentação',
  study_material: 'Material de Estudo',
};

export const EcosystemModules: React.FC<EcosystemModulesProps> = ({
  section,
  profile,
  activeInstitutionId,
  activeRole,
  darkMode,
  onToggleDarkMode,
  onRefreshSession,
}) => {
  const isStaff = ['superadmin', 'institution_admin', 'director', 'teacher', 'trainer'].includes(activeRole);
  const isAdmin = ['superadmin', 'institution_admin', 'director'].includes(activeRole);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Library state
  const [resources, setResources] = useState<LibraryResource[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<number[]>([]);
  const [libSearch, setLibSearch] = useState('');
  const [libCategory, setLibCategory] = useState('all');
  const [readingResource, setReadingResource] = useState<LibraryResource | null>(null);
  const [libTitle, setLibTitle] = useState('');
  const [libAuthor, setLibAuthor] = useState(profile.fullName);
  const [libCat, setLibCat] = useState('manual');
  const [libDesc, setLibDesc] = useState('');
  const [libText, setLibText] = useState('');

  // Messaging state
  const [conversations, setConversations] = useState<
    Array<{ id: number; title: string; type: string; creatorName: string; createdAt: string }>
  >([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [convMessages, setConvMessages] = useState<
    Array<{ id: number; senderName: string; content: string; flaggedAbuse: boolean; createdAt: string }>
  >([]);
  const [newConvTitle, setNewConvTitle] = useState('');
  const [newConvType, setNewConvType] = useState('forum');
  const [msgInput, setMsgInput] = useState('');

  // AI Tutor state
  const [aiConvs, setAiConvs] = useState<AiConversation[]>([]);
  const [activeAiConv, setActiveAiConv] = useState<AiConversation | null>(null);
  const [aiMode, setAiMode] = useState<'student_tutor' | 'teacher_planner'>(
    isStaff ? 'teacher_planner' : 'student_tutor',
  );
  const [aiSubject, setAiSubject] = useState('Matemática');
  const [aiLevel, setAiLevel] = useState('Ensino Secundário (10.ª - 12.ª)');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiExcerpt, setAiExcerpt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  // Analytics & Certificates
  const [analytics, setAnalytics] = useState<Record<string, number> | null>(null);
  const [certificates, setCertificates] = useState<CertificateRecord[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [instMembers, setInstMembers] = useState<
    Array<{ id: number; profileId: number; fullName: string; email: string; role: string; status: string }>
  >([]);
  const [certCourseId, setCertCourseId] = useState<number>(0);
  const [certStudentId, setCertStudentId] = useState<number>(0);

  // Guardians
  const [guardianData, setGuardianData] = useState<{
    links: Array<{ id: number; studentName: string; studentEmail: string; relationship: string; status: string }>;
    grades: Array<{ subjectName: string; title: string; score: number; maxScore: number }>;
    attendance: Array<{ subjectName: string; date: string; status: string }>;
  } | null>(null);
  const [guardianStudentEmail, setGuardianStudentEmail] = useState('');
  const [guardianRelation, setGuardianRelation] = useState('Pai / Mãe');

  // Institution Settings & Profile Settings
  const [gradingMax, setGradingMax] = useState(20);
  const [passingGrade, setPassingGrade] = useState(10);
  const [editName, setEditName] = useState(profile.fullName);
  const [editPhone, setEditPhone] = useState(profile.phone || '');
  const [editBio, setEditBio] = useState(profile.bio || '');
  const [editAvatar, setEditAvatar] = useState(profile.avatarUrl || '');
  const [editEmailNotif, setEditEmailNotif] = useState(profile.emailNotifications);

  useEffect(() => {
    setStatusMsg(null);
    if (section === 'biblioteca') loadLibrary();
    if (section === 'mensagens') loadConversations();
    if (section === 'ia') loadAiConvs();
    if (section === 'relatorios') loadAnalytics();
    if (section === 'certificados') loadCertificates();
    if (section === 'encarregados') loadGuardians();
    if (section === 'instituicao') loadInstitutionAdmin();
  }, [section, activeInstitutionId]);

  async function loadLibrary() {
    const res = await authFetch('/api/library');
    const data = await res.json();
    setResources(data.resources ?? []);
    setFavoriteIds(data.favoriteIds ?? []);
  }

  async function handlePublishResource(e: React.FormEvent) {
    e.preventDefault();
    const res = await authFetch('/api/library', {
      method: 'POST',
      body: JSON.stringify({
        institutionId: activeInstitutionId,
        title: libTitle,
        author: libAuthor,
        category: libCat,
        description: libDesc,
        contentText: libText,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg(data.error || 'Erro ao publicar recurso.');
      return;
    }
    setLibTitle('');
    setLibDesc('');
    setLibText('');
    setStatusMsg('Recurso adicionado à Biblioteca Digital.');
    await loadLibrary();
  }

  async function toggleFavorite(id: number) {
    const res = await authFetch(`/api/library/${id}/favorite`, { method: 'POST' });
    const data = await res.json();
    if (data.favorited) setFavoriteIds((prev) => [...prev, id]);
    else setFavoriteIds((prev) => prev.filter((x) => x !== id));
  }

  async function loadConversations() {
    const qs = activeInstitutionId ? `?institutionId=${activeInstitutionId}` : '';
    const res = await authFetch(`/api/conversations${qs}`);
    const data = await res.json();
    const list = data.conversations ?? [];
    setConversations(list);
    if (list.length > 0 && !activeConvId) {
      openConversation(list[0].id);
    }
  }

  async function openConversation(id: number) {
    setActiveConvId(id);
    const res = await authFetch(`/api/conversations/${id}/messages`);
    const data = await res.json();
    setConvMessages(data.messages ?? []);
  }

  async function handleCreateConversation(e: React.FormEvent) {
    e.preventDefault();
    if (!activeInstitutionId) {
      setStatusMsg('Seleccione uma instituição para criar um canal de comunicação.');
      return;
    }
    const res = await authFetch('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ institutionId: activeInstitutionId, title: newConvTitle, type: newConvType }),
    });
    const data = await res.json();
    if (res.ok) {
      setNewConvTitle('');
      await loadConversations();
      openConversation(data.conversation.id);
    }
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConvId || !msgInput.trim()) return;
    const res = await authFetch(`/api/conversations/${activeConvId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content: msgInput }),
    });
    if (res.ok) {
      setMsgInput('');
      await openConversation(activeConvId);
    }
  }

  async function loadAiConvs() {
    const res = await authFetch('/api/ai/conversations');
    const data = await res.json();
    setAiConvs(data.conversations ?? []);
  }

  async function handleSendAiPrompt(e: React.FormEvent) {
    e.preventDefault();
    if (!aiPrompt.trim() || aiLoading) return;
    setAiLoading(true);
    setStatusMsg(null);
    try {
      const res = await authFetch('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: activeAiConv?.id,
          institutionId: activeInstitutionId,
          mode: aiMode,
          subjectContext: aiSubject,
          educationLevel: aiLevel,
          prompt: aiPrompt,
          documentExcerpt: aiExcerpt || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg(data.error || 'Erro ao consultar o tutor de IA.');
      } else {
        setActiveAiConv(data.conversation);
        setAiPrompt('');
        await loadAiConvs();
      }
    } finally {
      setAiLoading(false);
    }
  }

  async function loadAnalytics() {
    const qs = activeInstitutionId ? `?institutionId=${activeInstitutionId}` : '';
    const res = await authFetch(`/api/analytics${qs}`);
    const data = await res.json();
    setAnalytics(data.metrics ?? null);
  }

  async function loadCertificates() {
    const qs = activeInstitutionId ? `?institutionId=${activeInstitutionId}` : '';
    const [cRes, crRes] = await Promise.all([
      authFetch(`/api/certificates${qs}`),
      authFetch(`/api/courses${qs}`),
    ]);
    const [cData, crData] = await Promise.all([cRes.json(), crRes.json()]);
    setCertificates(cData.certificates ?? []);
    setCourses(crData.courses ?? []);
    if (crData.courses?.length) setCertCourseId((prev) => prev || crData.courses[0].id);

    if (activeInstitutionId && isStaff) {
      const mRes = await authFetch(`/api/institutions/${activeInstitutionId}/members`);
      if (mRes.ok) {
        const mData = await mRes.json();
        setInstMembers(mData.members ?? []);
        if (mData.members?.length) setCertStudentId((prev) => prev || mData.members[0].profileId);
      }
    }
  }

  async function handleIssueCertificate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeInstitutionId) return;
    const res = await authFetch('/api/certificates/issue', {
      method: 'POST',
      body: JSON.stringify({
        institutionId: activeInstitutionId,
        courseId: certCourseId,
        studentId: certStudentId,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg(data.error || 'Erro ao emitir certificado.');
      return;
    }
    setStatusMsg(`Certificado emitido com código ${data.certificate.validationCode}.`);
    await loadCertificates();
  }

  async function loadGuardians() {
    const res = await authFetch('/api/guardians/overview');
    if (res.ok) setGuardianData(await res.json());
  }

  async function handleRequestGuardianLink(e: React.FormEvent) {
    e.preventDefault();
    if (!activeInstitutionId) {
      setStatusMsg('Seleccione a instituição do educando.');
      return;
    }
    const res = await authFetch('/api/guardians/request', {
      method: 'POST',
      body: JSON.stringify({
        institutionId: activeInstitutionId,
        studentEmail: guardianStudentEmail,
        relationship: guardianRelation,
      }),
    });
    const data = await res.json();
    setStatusMsg(
      res.ok
        ? 'Pedido de associação enviado para verificação institucional.'
        : data.error || 'Erro ao enviar pedido.',
    );
    await loadGuardians();
  }

  async function loadInstitutionAdmin() {
    if (!activeInstitutionId) return;
    const [mRes, sRes] = await Promise.all([
      authFetch(`/api/institutions/${activeInstitutionId}/members`),
      authFetch(`/api/institutions/${activeInstitutionId}/settings`),
    ]);
    if (mRes.ok) {
      const mD = await mRes.json();
      setInstMembers(mD.members ?? []);
    }
    if (sRes.ok) {
      const sD = await sRes.json();
      if (sD.settings) {
        setGradingMax(sD.settings.gradingScaleMax);
        setPassingGrade(sD.settings.passingGrade);
      }
    }
  }

  async function handleMemberAction(membershipId: number, role: string, status: string) {
    if (!activeInstitutionId) return;
    await authFetch(`/api/institutions/${activeInstitutionId}/members/${membershipId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role, status }),
    });
    setStatusMsg('Permissão do membro actualizada.');
    await loadInstitutionAdmin();
  }

  async function handleSaveInstSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!activeInstitutionId) return;
    const res = await authFetch(`/api/institutions/${activeInstitutionId}/settings`, {
      method: 'PATCH',
      body: JSON.stringify({ gradingScaleMax: gradingMax, passingGrade }),
    });
    if (res.ok) setStatusMsg('Configurações institucionais guardadas.');
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    const res = await authFetch('/api/me/profile', {
      method: 'PATCH',
      body: JSON.stringify({
        fullName: editName,
        phone: editPhone,
        bio: editBio,
        avatarUrl: editAvatar,
        emailNotifications: editEmailNotif,
        darkMode,
      }),
    });
    if (res.ok) {
      setStatusMsg('Perfil actualizado com sucesso.');
      await onRefreshSession();
    }
  }

  function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setEditAvatar(String(reader.result || ''));
    reader.readAsDataURL(file);
  }

  return (
    <div className="space-y-6">
      {statusMsg && (
        <div className="bg-white dark:bg-[#122238] border border-[#1769AA] rounded-lg px-4 py-3 text-sm text-[#102D50] dark:text-white flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#1769AA] dark:text-[#45B9E8]" />
            {statusMsg}
          </span>
          <button type="button" onClick={() => setStatusMsg(null)} className="text-xs text-slate-500 cursor-pointer">
            Fechar
          </button>
        </div>
      )}

      {/* DIGITAL LIBRARY */}
      {section === 'biblioteca' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 grid lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-8 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1769AA] dark:text-[#45B9E8]">
                <BookMarked className="w-4 h-4" />
                <span>Biblioteca Digital Académica</span>
              </div>
              <h2 className="font-display text-2xl font-bold text-[#102D50] dark:text-white">
                Manuais, livros, artigos científicos e materiais de estudo
              </h2>
              <div className="flex flex-wrap gap-3 pt-1">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={libSearch}
                    onChange={(e) => setLibSearch(e.target.value)}
                    placeholder="Pesquisar título ou autor..."
                    className="w-full pl-9 pr-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                  />
                </div>
                <select
                  value={libCategory}
                  onChange={(e) => setLibCategory(e.target.value)}
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                >
                  <option value="all">Todas as categorias</option>
                  {Object.entries(LIBRARY_CATEGORIES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="lg:col-span-4 h-40 rounded-lg overflow-hidden border border-slate-200 dark:border-[#1E3554]">
              <img
                src="/src/assets/images/library_textbook_cover_1797249201058.jpg"
                alt="Acervo bibliográfico da SALA VIRTUAL"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          {isStaff && (
            <form
              onSubmit={handlePublishResource}
              className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4"
            >
              <h3 className="font-display text-base font-bold text-[#102D50] dark:text-white">
                Publicar Recurso Autorizado
              </h3>
              <div className="grid md:grid-cols-3 gap-4">
                <input
                  type="text"
                  required
                  value={libTitle}
                  onChange={(e) => setLibTitle(e.target.value)}
                  placeholder="Título da obra ou manual"
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
                <input
                  type="text"
                  value={libAuthor}
                  onChange={(e) => setLibAuthor(e.target.value)}
                  placeholder="Autor"
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
                <select
                  value={libCat}
                  onChange={(e) => setLibCat(e.target.value)}
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                >
                  {Object.entries(LIBRARY_CATEGORIES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                required
                value={libDesc}
                onChange={(e) => setLibDesc(e.target.value)}
                placeholder="Resumo e enquadramento disciplinar..."
                className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              />
              <textarea
                rows={3}
                value={libText}
                onChange={(e) => setLibText(e.target.value)}
                placeholder="Conteúdo textual ou notas de estudo para leitura integrada (opcional)..."
                className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              />
              <button
                type="submit"
                className="px-4 py-2 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Adicionar à Biblioteca
              </button>
            </form>
          )}

          {readingResource && (
            <div className="bg-white dark:bg-[#122238] border border-[#1769AA] rounded-xl p-6 space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500">
                    {LIBRARY_CATEGORIES[readingResource.category] || readingResource.category} · {readingResource.author} · {readingResource.license}
                  </p>
                  <h3 className="font-display text-xl font-bold text-[#102D50] dark:text-white">
                    {readingResource.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setReadingResource(null)}
                  className="text-xs font-semibold text-slate-500 hover:underline cursor-pointer"
                >
                  Fechar Leitor
                </button>
              </div>
              <div className="p-4 rounded-lg bg-[#F3F6FA] dark:bg-[#0B1626] text-sm whitespace-pre-wrap leading-relaxed">
                {readingResource.contentText || readingResource.description}
              </div>
            </div>
          )}

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {resources
              .filter(
                (r) =>
                  (libCategory === 'all' || r.category === libCategory) &&
                  (!libSearch.trim() ||
                    r.title.toLowerCase().includes(libSearch.toLowerCase()) ||
                    r.author.toLowerCase().includes(libSearch.toLowerCase())),
              )
              .map((r) => {
                const isFav = favoriteIds.includes(r.id);
                return (
                  <div
                    key={r.id}
                    className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-2">
                      <p className="text-xs text-slate-500">
                        {LIBRARY_CATEGORIES[r.category] || r.category} · {r.license}
                      </p>
                      <h3 className="font-display text-base font-bold text-[#102D50] dark:text-white">{r.title}</h3>
                      <p className="text-xs text-slate-500">Autor: {r.author}</p>
                      <p className="text-sm text-[#263445]/80 dark:text-slate-300 line-clamp-3">{r.description}</p>
                    </div>
                    <div className="pt-3 border-t border-slate-100 dark:border-[#1E3554] flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => toggleFavorite(r.id)}
                        className={`inline-flex items-center gap-1 text-xs font-semibold cursor-pointer ${
                          isFav ? 'text-rose-600' : 'text-slate-500'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                        <span>{isFav ? 'Favorito' : 'Guardar'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setReadingResource(r)}
                        className="text-xs font-semibold text-[#1769AA] dark:text-[#45B9E8] hover:underline cursor-pointer"
                      >
                        Abrir Leitura
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* COMMUNICATIONS */}
      {section === 'mensagens' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-5 space-y-4">
            <h2 className="font-display text-base font-bold text-[#102D50] dark:text-white flex items-center gap-2">
              <MessageCircle className="w-4 h-4 text-[#1769AA]" />
              <span>Canais e Fóruns</span>
            </h2>
            {activeInstitutionId && (
              <form onSubmit={handleCreateConversation} className="space-y-2 pb-3 border-b border-slate-200 dark:border-[#1E3554]">
                <input
                  type="text"
                  required
                  value={newConvTitle}
                  onChange={(e) => setNewConvTitle(e.target.value)}
                  placeholder="Novo tópico ou aviso..."
                  className="w-full px-3 py-2 text-xs bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
                <div className="flex gap-2">
                  <select
                    value={newConvType}
                    onChange={(e) => setNewConvType(e.target.value)}
                    className="flex-1 px-2 py-1.5 text-xs bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                  >
                    <option value="forum">Fórum da Disciplina</option>
                    <option value="group">Grupo de Turma</option>
                    <option value="private">Mensagem Privada</option>
                    <option value="announcement">Aviso Institucional</option>
                  </select>
                  <button type="submit" className="px-3 py-1.5 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer">
                    Criar
                  </button>
                </div>
              </form>
            )}
            <div className="space-y-1.5">
              {conversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => openConversation(c.id)}
                  className={`w-full text-left p-3 rounded-lg border text-xs cursor-pointer ${
                    activeConvId === c.id
                      ? 'border-[#1769AA] bg-[#F3F6FA] dark:bg-[#0B1626]'
                      : 'border-transparent hover:bg-[#F3F6FA]/60 dark:hover:bg-[#0B1626]/60'
                  }`}
                >
                  <p className="font-semibold text-[#102D50] dark:text-white">{c.title}</p>
                  <p className="text-slate-500">
                    {c.type} · {c.creatorName}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-8 bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-5 flex flex-col justify-between min-h-[460px]">
            <div className="space-y-3 overflow-y-auto max-h-[380px] pr-1">
              {convMessages.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-12">
                  Seleccione ou crie uma conversa para comunicar com professores e colegas.
                </p>
              ) : (
                convMessages.map((m) => (
                  <div key={m.id} className="p-3 rounded-lg bg-[#F3F6FA] dark:bg-[#0B1626] space-y-1 text-sm">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-semibold text-[#102D50] dark:text-[#45B9E8]">{m.senderName}</span>
                      <span>{new Date(m.createdAt).toLocaleString('pt-PT')}</span>
                    </div>
                    <p className="text-[#263445] dark:text-slate-200">{m.content}</p>
                  </div>
                ))
              )}
            </div>
            {activeConvId && (
              <form onSubmit={handleSendMessage} className="flex gap-2 pt-3 border-t border-slate-200 dark:border-[#1E3554]">
                <input
                  type="text"
                  value={msgInput}
                  onChange={(e) => setMsgInput(e.target.value)}
                  placeholder="Escreva a sua mensagem (sujeita a regras de protecção escolar)..."
                  className="flex-1 px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>Enviar</span>
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* EDUCATIONAL AI TUTOR */}
      {section === 'ia' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#102D50] dark:text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#1769AA] dark:text-[#45B9E8]" />
                <span>Tutor Educativo IA</span>
              </h2>
              <button
                type="button"
                onClick={() => setActiveAiConv(null)}
                className="text-xs font-semibold text-[#1769AA] dark:text-[#45B9E8] hover:underline cursor-pointer"
              >
                Nova Sessão
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Modo de actuação</label>
                <select
                  value={aiMode}
                  onChange={(e) => setAiMode(e.target.value as typeof aiMode)}
                  className="w-full px-3 py-2 bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                >
                  <option value="student_tutor">Estudante: Tutor e Explicação Passo a Passo</option>
                  {isStaff && (
                    <option value="teacher_planner">Professor: Planos de Aula, Testes e Fichas</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Disciplina</label>
                <input
                  type="text"
                  value={aiSubject}
                  onChange={(e) => setAiSubject(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Nível de ensino</label>
                <select
                  value={aiLevel}
                  onChange={(e) => setAiLevel(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                >
                  <option>Ensino Primário (1.ª - 7.ª)</option>
                  <option>Ensino Secundário (8.ª - 10.ª)</option>
                  <option>Ensino Secundário (10.ª - 12.ª)</option>
                  <option>Ensino Técnico-Profissional</option>
                  <option>Ensino Superior</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Texto ou documento de apoio (opcional)</label>
                <textarea
                  rows={3}
                  value={aiExcerpt}
                  onChange={(e) => setAiExcerpt(e.target.value)}
                  placeholder="Cole um excerto para resumir ou interpretar..."
                  className="w-full px-3 py-2 bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-[#1E3554] space-y-1.5">
              <p className="text-xs font-semibold text-slate-500">Sessões Guardadas</p>
              {aiConvs.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveAiConv(c)}
                  className="w-full text-left p-2 rounded border border-slate-200 dark:border-[#1E3554] text-xs truncate hover:border-[#1769AA] cursor-pointer"
                >
                  {c.title}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-8 bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 flex flex-col justify-between min-h-[520px]">
            <div className="space-y-4 overflow-y-auto max-h-[420px] pr-1">
              {!activeAiConv || activeAiConv.messages.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <Sparkles className="w-8 h-8 text-[#1769AA] dark:text-[#45B9E8] mx-auto" />
                  <p className="font-display font-bold text-[#102D50] dark:text-white">
                    {aiMode === 'teacher_planner'
                      ? 'Assistente Pedagógico para Docentes'
                      : 'Tutor Educativo da SALA VIRTUAL'}
                  </p>
                  <p className="text-sm text-slate-500 max-w-md mx-auto">
                    {aiMode === 'teacher_planner'
                      ? 'Peça planos de aula, objectivos de aprendizagem, fichas de trabalho ou propostas de testes para rever antes da aula.'
                      : 'Coloque dúvidas sobre a matéria, peça exemplos resolvidos passo a passo ou resumos de textos autorizados.'}
                  </p>
                </div>
              ) : (
                activeAiConv.messages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`p-4 rounded-xl text-sm whitespace-pre-wrap leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-[#102D50] text-white ml-8'
                        : 'bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-200 dark:border-[#1E3554] mr-8'
                    }`}
                  >
                    {m.text}
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleSendAiPrompt} className="flex gap-2 pt-4 border-t border-slate-200 dark:border-[#1E3554]">
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder={
                  aiMode === 'teacher_planner'
                    ? 'Ex.: Prepara um plano de aula de 45 min sobre derivadas para a 12.ª classe...'
                    : 'Ex.: Explica passo a passo como calcular o limite de uma sucessão...'
                }
                className="flex-1 px-3.5 py-2.5 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              />
              <button
                type="submit"
                disabled={aiLoading}
                className="px-5 py-2.5 bg-[#1769AA] hover:bg-[#102D50] text-white text-sm font-semibold rounded-lg disabled:opacity-60 cursor-pointer"
              >
                {aiLoading ? 'A gerar...' : 'Enviar'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ANALYTICS & REPORTS */}
      {section === 'relatorios' && (
        <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[#1769AA] dark:text-[#45B9E8]" />
              <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white">
                Inteligência Analítica e Relatórios
              </h2>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-[#1E3554] text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir / PDF</span>
            </button>
          </div>

          {analytics && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Matrículas Activas', val: analytics.activeEnrollments },
                  { label: 'Cursos Disponíveis', val: analytics.coursesCount },
                  { label: 'Salas Virtuais', val: analytics.classroomsCount },
                  { label: 'Taxa de Presença (%)', val: `${analytics.attendanceRate}%` },
                  { label: 'Trabalhos Entregues', val: analytics.submissionsCount },
                  { label: 'Acervo da Biblioteca', val: analytics.libraryCount },
                  { label: 'Média Académica (0–20)', val: analytics.averageGrade },
                ].map((kpi) => (
                  <div key={kpi.label} className="p-4 rounded-lg border border-slate-200 dark:border-[#1E3554]">
                    <p className="text-xs text-slate-500">{kpi.label}</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-[#102D50] dark:text-white tabular-nums">
                      {kpi.val}
                    </p>
                  </div>
                ))}
              </div>

              {/* Clean SVG Bar Chart */}
              <div className="p-4 rounded-lg border border-slate-200 dark:border-[#1E3554] space-y-3">
                <p className="text-xs font-semibold text-slate-500">Distribuição Quantitativa da Actividade</p>
                <div className="space-y-2.5">
                  {[
                    { name: 'Matrículas', value: analytics.activeEnrollments },
                    { name: 'Cursos', value: analytics.coursesCount },
                    { name: 'Salas Virtuais', value: analytics.classroomsCount },
                    { name: 'Entregas', value: analytics.submissionsCount },
                    { name: 'Biblioteca', value: analytics.libraryCount },
                  ].map((item) => {
                    const max = Math.max(
                      1,
                      analytics.activeEnrollments,
                      analytics.coursesCount,
                      analytics.classroomsCount,
                      analytics.submissionsCount,
                      analytics.libraryCount,
                    );
                    const pct = Math.round((item.value / max) * 100);
                    return (
                      <div key={item.name} className="grid grid-cols-12 items-center gap-3 text-xs">
                        <span className="col-span-3 font-medium">{item.name}</span>
                        <div className="col-span-8 h-3 bg-[#F3F6FA] dark:bg-[#0B1626] rounded overflow-hidden">
                          <div className="h-full bg-[#1769AA] dark:bg-[#45B9E8]" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="col-span-1 text-right font-mono tabular-nums">{item.value}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* DIGITAL CERTIFICATES */}
      {section === 'certificados' && (
        <div className="space-y-6">
          {isStaff && activeInstitutionId && courses.length > 0 && instMembers.length > 0 && (
            <form
              onSubmit={handleIssueCertificate}
              className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white flex items-center gap-2">
                <Award className="w-4 h-4 text-[#1769AA]" />
                <span>Emitir Certificado Digital Verificável</span>
              </h2>
              <div className="grid md:grid-cols-3 gap-4">
                <select
                  value={certCourseId}
                  onChange={(e) => setCertCourseId(Number(e.target.value))}
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
                <select
                  value={certStudentId}
                  onChange={(e) => setCertStudentId(Number(e.target.value))}
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                >
                  {instMembers.map((m) => (
                    <option key={m.profileId} value={m.profileId}>
                      {m.fullName} ({m.role})
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Emitir com Código e QR Code
                </button>
              </div>
            </form>
          )}

          <div className="grid md:grid-cols-2 gap-6">
            {certificates.length === 0 ? (
              <div className="col-span-full bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-8 text-center text-sm text-slate-500">
                Nenhum certificado emitido até ao momento.
              </div>
            ) : (
              certificates.map((cert) => (
                <div
                  key={cert.id}
                  className="bg-white dark:bg-[#122238] border-2 border-[#102D50] dark:border-[#1E3554] rounded-xl p-6 space-y-4"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-[#1769AA] dark:text-[#45B9E8]">
                        {cert.institutionName}
                      </p>
                      <h3 className="font-display text-lg font-bold text-[#102D50] dark:text-white mt-1">
                        Certificado de Conclusão
                      </h3>
                    </div>
                    {cert.qrDataUrl && (
                      <img
                        src={cert.qrDataUrl}
                        alt="QR Code"
                        className="w-20 h-20 rounded border border-slate-200 bg-white p-1"
                      />
                    )}
                  </div>
                  <p className="text-sm leading-relaxed">
                    Certifica-se que <strong>{cert.participantName}</strong> concluiu com aproveitamento o curso{' '}
                    <strong>{cert.courseTitle}</strong>, com carga horária de{' '}
                    <span className="font-mono">{cert.workloadHours}h</span>.
                  </p>
                  <div className="pt-3 border-t border-slate-200 dark:border-[#1E3554] flex items-center justify-between text-xs text-slate-500">
                    <span className="font-mono font-bold text-[#102D50] dark:text-white">
                      Código: {cert.validationCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1 text-[#1769AA] dark:text-[#45B9E8] font-semibold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Imprimir</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* GUARDIANS */}
      {section === 'encarregados' && (
        <div className="space-y-6">
          <form
            onSubmit={handleRequestGuardianLink}
            className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white">
              Acompanhamento de Encarregados de Educação
            </h2>
            <p className="text-sm text-slate-500">
              A consulta de notas e presenças de estudantes menores requer associação verificada pela instituição.
            </p>
            <div className="grid md:grid-cols-3 gap-4">
              <input
                type="email"
                required
                value={guardianStudentEmail}
                onChange={(e) => setGuardianStudentEmail(e.target.value)}
                placeholder="Correio electrónico do educando"
                className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              />
              <input
                type="text"
                value={guardianRelation}
                onChange={(e) => setGuardianRelation(e.target.value)}
                placeholder="Parentesco (Ex.: Mãe, Tutor)"
                className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              />
              <button
                type="submit"
                className="px-4 py-2 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Solicitar Associação
              </button>
            </div>
          </form>

          {guardianData && (
            <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4">
              <h3 className="font-display text-base font-bold text-[#102D50] dark:text-white">
                Educandos Associados
              </h3>
              {guardianData.links.length === 0 ? (
                <p className="text-sm text-slate-500">Nenhuma associação registada.</p>
              ) : (
                guardianData.links.map((l) => (
                  <div key={l.id} className="p-3 rounded-lg border border-slate-200 dark:border-[#1E3554] text-sm flex justify-between">
                    <span>
                      {l.studentName} ({l.relationship})
                    </span>
                    <span className="font-mono text-xs">{l.status}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* INSTITUTION MANAGEMENT */}
      {section === 'instituicao' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white flex items-center gap-2">
              <Users className="w-5 h-5 text-[#1769AA]" />
              <span>Gestão de Membros e Permissões</span>
            </h2>
            {!activeInstitutionId ? (
              <p className="text-sm text-slate-500">Seleccione uma instituição primeiro.</p>
            ) : (
              <div className="space-y-2">
                {instMembers.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-lg border border-slate-200 dark:border-[#1E3554] flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#102D50] dark:text-white">{m.fullName}</p>
                      <p className="text-slate-500">
                        {m.email} · Função: <strong>{m.role}</strong> · Estado: <strong>{m.status}</strong>
                      </p>
                    </div>
                    {isAdmin && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleMemberAction(m.id, m.role, 'active')}
                          className="px-2.5 py-1 bg-emerald-700 text-white rounded font-semibold cursor-pointer"
                        >
                          Activar / Verificar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMemberAction(m.id, 'teacher', 'active')}
                          className="px-2.5 py-1 border border-slate-300 dark:border-[#1E3554] rounded font-semibold cursor-pointer"
                        >
                          Tornar Professor
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {isAdmin && activeInstitutionId && (
            <form
              onSubmit={handleSaveInstSettings}
              className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4"
            >
              <h3 className="font-display text-base font-bold text-[#102D50] dark:text-white">
                Escala de Classificação Institucional
              </h3>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Nota máxima da escala</label>
                  <input
                    type="number"
                    min={5}
                    max={100}
                    value={gradingMax}
                    onChange={(e) => setGradingMax(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Nota mínima de aprovação</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={passingGrade}
                    onChange={(e) => setPassingGrade(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="px-4 py-2 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Guardar Escala
              </button>
            </form>
          )}
        </div>
      )}

      {/* SETTINGS */}
      {section === 'definicoes' && (
        <form
          onSubmit={handleSaveProfile}
          className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-5 max-w-2xl"
        >
          <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white flex items-center gap-2">
            <Settings className="w-5 h-5 text-[#1769AA]" />
            <span>Perfil e Preferências</span>
          </h2>

          <div className="flex items-center gap-4">
            <img
              src={editAvatar || '/src/assets/images/avatar_educator_pro_1797249202648.jpg'}
              alt={editName}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-full object-cover border border-slate-200"
            />
            <label className="px-3 py-2 border border-slate-300 dark:border-[#1E3554] rounded-lg text-xs font-semibold cursor-pointer">
              Carregar Fotografia de Perfil
              <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
            </label>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Nome completo</label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Telefone (Moçambique / Internacional)</label>
              <input
                type="text"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="+258 84 ..."
                className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Biografia académica</label>
            <textarea
              rows={3}
              value={editBio}
              onChange={(e) => setEditBio(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
            />
          </div>

          <div className="flex flex-wrap gap-6 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editEmailNotif}
                onChange={(e) => setEditEmailNotif(e.target.checked)}
              />
              <span>Receber notificações por correio electrónico</span>
            </label>
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="font-semibold text-[#1769AA] dark:text-[#45B9E8] hover:underline cursor-pointer"
            >
              Alternar Tema ({darkMode ? 'Modo Escuro Activo' : 'Modo Claro Activo'})
            </button>
          </div>

          <button
            type="submit"
            className="px-5 py-2.5 bg-[#1769AA] text-white text-sm font-semibold rounded-lg cursor-pointer"
          >
            Guardar Alterações
          </button>
        </form>
      )}

      {/* HELP */}
      {section === 'ajuda' && (
        <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4 max-w-3xl">
          <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-[#1769AA]" />
            <span>Centro de Ajuda e Documentação SALA VIRTUAL</span>
          </h2>
          <div className="space-y-3 text-sm text-[#263445]/85 dark:text-slate-300 leading-relaxed">
            <p>
              <strong>1. Salas Virtuais:</strong> Docentes verificados criam salas na secção <em>Minhas Salas</em>. O código gerado (ex.: SV-MZ26-01) permite a entrada imediata de estudantes com registo automático de presenças.
            </p>
            <p>
              <strong>2. Avaliações e Pautas:</strong> Os testes suportam oito formatos de questões com correcção automática para itens objectivos e publicação controlada de pautas segundo a escala institucional (0–20 valores por defeito).
            </p>
            <p>
              <strong>3. Certificados Digitais:</strong> Emitidos por entidades autorizadas e verificáveis publicamente na página inicial mediante código único ou leitura de QR Code.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
