import React, { useEffect, useState } from 'react';
import {
  Video,
  BookOpen,
  Award,
  Sparkles,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Sun,
  Moon,
  ArrowRight,
  ShieldCheck,
  Search,
} from 'lucide-react';
import { SalaVirtualLogo } from './Logo.tsx';

interface PublicCatalog {
  institutions: Array<{
    id: number;
    name: string;
    type: string;
    province: string;
    city: string;
    description: string | null;
  }>;
  courses: Array<{
    id: number;
    title: string;
    code: string;
    description: string;
    level: string;
    durationHours: number;
    isFreeCourse: boolean;
    institutionName: string;
    instructorName: string;
  }>;
  stats: {
    institutions: number;
    courses: number;
    classrooms: number;
    users: number;
  };
}

interface PublicLandingProps {
  onSignIn: () => Promise<void>;
  signingIn: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  initialCertCode?: string;
}

const INSTITUTION_TYPE_LABELS: Record<string, string> = {
  primary: 'Escola Primária',
  secondary: 'Escola Secundária',
  university: 'Universidade',
  institute: 'Instituto Superior',
  training_center: 'Centro de Formação Profissional',
  tutoring_center: 'Centro de Explicação',
  independent: 'Docente Independente',
};

const FAQ_ITEMS = [
  {
    q: 'Como funciona o acesso multi-institucional na SALA VIRTUAL?',
    a: 'Cada escola, universidade, instituto ou centro de formação opera no seu próprio espaço isolado, mantendo turmas, pautas, utilizadores e documentos independentes. Um mesmo utilizador pode exercer papéis distintos em diferentes instituições.',
  },
  {
    q: 'Qualquer pessoa pode criar salas de aulas ou publicar cursos?',
    a: 'Não. A atribuição de funções docentes e administrativas depende de verificação institucional ou aprovação pela equipa de gestão, garantindo segurança académica e protecção de menores.',
  },
  {
    q: 'Como funcionam as aulas ao vivo em ligações de Internet mais lentas?',
    a: 'As salas suportam modalidades de vídeo, apenas áudio ou apresentação de documentos com quadro interactivo leve, permitindo participação fluida mesmo com largura de banda reduzida.',
  },
  {
    q: 'Como posso verificar a autenticidade de um certificado emitido na plataforma?',
    a: 'Cada certificado inclui um código único de validação e um QR Code verificável publicamente nesta página ou através da ligação directa de autenticação.',
  },
];

export const PublicLanding: React.FC<PublicLandingProps> = ({
  onSignIn,
  signingIn,
  darkMode,
  onToggleDarkMode,
  initialCertCode = '',
}) => {
  const [catalog, setCatalog] = useState<PublicCatalog | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [activeDemoTab, setActiveDemoTab] = useState<'sala' | 'quadro' | 'avaliacoes' | 'ia'>('sala');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Certificate validator
  const [certCode, setCertCode] = useState(initialCertCode);
  const [certResult, setCertResult] = useState<{
    valid?: boolean;
    error?: string;
    certificate?: {
      participantName: string;
      courseTitle: string;
      workloadHours: number;
      institutionName: string;
      validationCode: string;
      issuedAt: string;
      qrDataUrl: string;
    };
  } | null>(null);
  const [checkingCert, setCheckingCert] = useState(false);

  // Contact form
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactInst, setContactInst] = useState('');
  const [contactRole, setContactRole] = useState('Instituição de Ensino');
  const [contactMsg, setContactMsg] = useState('');
  const [contactStatus, setContactStatus] = useState<{ ok?: boolean; text?: string } | null>(null);
  const [sendingContact, setSendingContact] = useState(false);

  useEffect(() => {
    fetch('/api/public/catalog')
      .then((r) => r.json())
      .then((data) => setCatalog(data))
      .catch(() => setCatalog(null))
      .finally(() => setLoadingCatalog(false));
  }, []);

  useEffect(() => {
    if (initialCertCode) {
      handleValidateCert(initialCertCode);
    }
  }, [initialCertCode]);

  async function handleValidateCert(codeToVerify: string) {
    const clean = codeToVerify.trim().toUpperCase();
    if (!clean) return;
    setCheckingCert(true);
    setCertResult(null);
    try {
      const res = await fetch(`/api/public/certificates/validate/${encodeURIComponent(clean)}`);
      const data = await res.json();
      setCertResult(data);
    } catch {
      setCertResult({ valid: false, error: 'Falha ao consultar o registo de certificados.' });
    } finally {
      setCheckingCert(false);
    }
  }

  async function handleContactSubmit(e: React.FormEvent) {
    e.preventDefault();
    setContactStatus(null);
    setSendingContact(true);
    try {
      const res = await fetch('/api/public/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: contactName,
          email: contactEmail,
          institutionName: contactInst,
          roleInterest: contactRole,
          message: contactMsg,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setContactStatus({ ok: false, text: data.error || 'Erro ao enviar mensagem.' });
      } else {
        setContactStatus({
          ok: true,
          text: 'Mensagem registada com sucesso. A nossa equipa responderá brevemente.',
        });
        setContactName('');
        setContactEmail('');
        setContactInst('');
        setContactMsg('');
      }
    } catch {
      setContactStatus({ ok: false, text: 'Não foi possível contactar o servidor.' });
    } finally {
      setSendingContact(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F3F6FA] text-[#263445] dark:bg-[#0B1626] dark:text-[#E6EEF8]">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0F1E33]/95 backdrop-blur border-b border-slate-200 dark:border-[#1E3554]">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a href="#topo" className="whitespace-nowrap shrink-0">
            <SalaVirtualLogo />
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#263445] dark:text-slate-200">
            <a href="#funcionalidades" className="hover:text-[#1769AA] dark:hover:text-[#45B9E8] transition-colors whitespace-nowrap shrink-0">
              Funcionalidades
            </a>
            <a href="#demonstracao" className="hover:text-[#1769AA] dark:hover:text-[#45B9E8] transition-colors whitespace-nowrap shrink-0">
              Sala Digital
            </a>
            <a href="#cursos" className="hover:text-[#1769AA] dark:hover:text-[#45B9E8] transition-colors whitespace-nowrap shrink-0">
              Cursos
            </a>
            <a href="#instituicoes" className="hover:text-[#1769AA] dark:hover:text-[#45B9E8] transition-colors whitespace-nowrap shrink-0">
              Instituições
            </a>
            <a href="#contactos" className="hover:text-[#1769AA] dark:hover:text-[#45B9E8] transition-colors whitespace-nowrap shrink-0">
              Contactos
            </a>
          </nav>

          <button
            type="button"
            onClick={onSignIn}
            disabled={signingIn}
            className="px-4 py-2 bg-[#1769AA] hover:bg-[#102D50] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
          >
            {signingIn ? 'A autenticar...' : 'Iniciar Sessão'}
          </button>
        </div>
      </header>

      {/* Hero Section */}
      <section id="topo" className="bg-white dark:bg-[#0F1E33] border-b border-slate-200 dark:border-[#1E3554]">
        <div className="max-w-7xl mx-auto px-6 py-14 lg:py-20">
          <div className="grid lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <p className="text-sm font-medium text-[#1769AA] dark:text-[#45B9E8]">
                  SALA VIRTUAL · Ecossistema Educativo Digital
                </p>
                <h1 className="font-display text-[clamp(2.25rem,4vw,3.5rem)] font-bold leading-[1.1] tracking-tight text-[#102D50] dark:text-white [text-wrap:balance]">
                  O conhecimento não tem distância.
                </h1>
                <p className="text-base lg:text-lg text-[#263445]/85 dark:text-slate-300 leading-relaxed max-w-xl">
                  Plataforma integrada de ensino, aprendizagem síncrona e gestão académica para escolas, universidades, centros de formação profissional, docentes independentes e estudantes.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={signingIn}
                  className="inline-flex items-center gap-2 px-5 py-3 bg-[#102D50] hover:bg-[#1769AA] dark:bg-[#1769AA] dark:hover:bg-[#45B9E8] dark:hover:text-[#102D50] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Criar Conta ou Entrar</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#cursos"
                  className="inline-flex items-center gap-2 px-5 py-3 border border-slate-300 dark:border-[#1E3554] hover:border-[#1769AA] text-[#102D50] dark:text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Explorar Cursos
                </a>
                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  aria-label={darkMode ? 'Mudar para modo claro' : 'Mudar para modo escuro'}
                  className="inline-flex items-center gap-2 px-3.5 py-3 border border-slate-200 dark:border-[#1E3554] rounded-lg text-sm font-medium text-[#263445] dark:text-slate-200 hover:bg-[#F3F6FA] dark:hover:bg-[#152842] transition-colors cursor-pointer"
                >
                  {darkMode ? <Sun className="w-4 h-4 text-[#45B9E8]" /> : <Moon className="w-4 h-4 text-[#1769AA]" />}
                  <span>{darkMode ? 'Modo Claro' : 'Modo Escuro'}</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[300px] rounded-xl overflow-hidden border border-slate-200 dark:border-[#1E3554] bg-[#102D50]">
                <img
                  src="/src/assets/images/hero_sala_virtual_1797249202989.jpg"
                  alt="Estudantes e docente em sessão colaborativa na SALA VIRTUAL"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* 4-column real platform metrics strip below Hero split */}
          <div className="mt-12 pt-8 border-t border-slate-200 dark:border-[#1E3554] grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Instituições Registadas</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-[#102D50] dark:text-white tabular-nums">
                {loadingCatalog ? '—' : catalog?.stats.institutions ?? 0}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Cursos Activos</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-[#102D50] dark:text-white tabular-nums">
                {loadingCatalog ? '—' : catalog?.stats.courses ?? 0}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Salas Virtuais Criadas</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-[#102D50] dark:text-white tabular-nums">
                {loadingCatalog ? '—' : catalog?.stats.classrooms ?? 0}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Utilizadores Verificados</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-[#102D50] dark:text-white tabular-nums">
                {loadingCatalog ? '—' : catalog?.stats.users ?? 0}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Demonstration of Virtual Classrooms */}
      <section id="demonstracao" className="max-w-7xl mx-auto px-6 py-16">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-[#1769AA] dark:text-[#45B9E8]">
              Demonstração do Ambiente Síncrono
            </p>
            <h2 className="mt-2 font-display text-2xl lg:text-3xl font-bold text-[#102D50] dark:text-white [text-wrap:balance]">
              Uma sala de aula digital concebida para rigor pedagógico
            </h2>
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-lg">
            {[
              { id: 'sala', label: 'Videoconferência' },
              { id: 'quadro', label: 'Quadro Digital' },
              { id: 'avaliacoes', label: 'Avaliações' },
              { id: 'ia', label: 'Tutor IA' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveDemoTab(tab.id as typeof activeDemoTab)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeDemoTab === tab.id
                    ? 'bg-[#102D50] text-white dark:bg-[#1769AA]'
                    : 'text-[#263445] dark:text-slate-300 hover:bg-[#F3F6FA] dark:hover:bg-[#1A2F4A]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid lg:grid-cols-12 gap-8 items-stretch bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 lg:p-8">
          <div className="lg:col-span-7 rounded-lg overflow-hidden border border-slate-200 dark:border-[#1E3554]">
            <img
              src="/src/assets/images/classroom_virtual_preview_1797249203747.jpg"
              alt="Docente a apresentar aula interactiva na SALA VIRTUAL"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover min-h-[280px]"
            />
          </div>
          <div className="lg:col-span-5 flex flex-col justify-between space-y-6">
            {activeDemoTab === 'sala' && (
              <div className="space-y-4">
                <h3 className="font-display text-xl font-bold text-[#102D50] dark:text-white">
                  Comunicação audiovisual com controlo docente
                </h3>
                <p className="text-sm text-[#263445]/85 dark:text-slate-300 leading-relaxed">
                  Áudio e vídeo em tempo real via WebRTC, partilha de ecrã, entrada por ligação ou código único, sala de espera por aprovação e registo automático de presenças.
                </p>
                <ul className="space-y-2.5 text-sm">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#1769AA] dark:text-[#45B9E8] shrink-0 mt-0.5" />
                    <span>Silenciamento selectivo, pedido de palavra e bloqueio da sala</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#1769AA] dark:text-[#45B9E8] shrink-0 mt-0.5" />
                    <span>Modalidades adaptáveis: vídeo, apenas áudio ou apresentação</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#1769AA] dark:text-[#45B9E8] shrink-0 mt-0.5" />
                    <span>Sondagens ao vivo e partilha integrada de documentos</span>
                  </li>
                </ul>
              </div>
            )}
            {activeDemoTab === 'quadro' && (
              <div className="space-y-4">
                <h3 className="font-display text-xl font-bold text-[#102D50] dark:text-white">
                  Quadro interactivo sincronizado em tempo real
                </h3>
                <p className="text-sm text-[#263445]/85 dark:text-slate-300 leading-relaxed">
                  Escreva, desenhe diagramas geométricos, destaque conceitos e insira equações matemáticas com colaboração autorizada dos estudantes e exportação imediata.
                </p>
                <ul className="space-y-2.5 text-sm">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#1769AA] dark:text-[#45B9E8] shrink-0 mt-0.5" />
                    <span>Ferramentas de desenho livre, formas, texto e marcador</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#1769AA] dark:text-[#45B9E8] shrink-0 mt-0.5" />
                    <span>Histórico persistente guardado na base de dados da turma</span>
                  </li>
                </ul>
              </div>
            )}
            {activeDemoTab === 'avaliacoes' && (
              <div className="space-y-4">
                <h3 className="font-display text-xl font-bold text-[#102D50] dark:text-white">
                  Testes digitais, trabalhos e pautas configuráveis
                </h3>
                <p className="text-sm text-[#263445]/85 dark:text-slate-300 leading-relaxed">
                  Oito formatos de pergunta com correcção automática para questões objectivas, revisão manual para desenvolvimento e cálculo ponderado nas pautas (escala 0–20 ou personalizada).
                </p>
              </div>
            )}
            {activeDemoTab === 'ia' && (
              <div className="space-y-4">
                <h3 className="font-display text-xl font-bold text-[#102D50] dark:text-white">
                  Tutor educativo e assistente pedagógico responsável
                </h3>
                <p className="text-sm text-[#263445]/85 dark:text-slate-300 leading-relaxed">
                  Apoia estudantes com explicações passo a passo adequadas ao nível de ensino e auxilia docentes a estruturar planos de aula, fichas e exercícios — sempre com revisão humana.
                </p>
              </div>
            )}

            <div className="pt-4 border-t border-slate-200 dark:border-[#1E3554]">
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-2 text-sm font-semibold text-[#1769AA] dark:text-[#45B9E8] hover:underline cursor-pointer"
              >
                <span>Aceder a uma sala virtual agora</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities & Benefits */}
      <section id="funcionalidades" className="bg-white dark:bg-[#0F1E33] border-y border-slate-200 dark:border-[#1E3554] py-16">
        <div className="max-w-7xl mx-auto px-6 space-y-12">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-[#1769AA] dark:text-[#45B9E8]">Arquitectura Educativa</p>
            <h2 className="mt-2 font-display text-2xl lg:text-3xl font-bold text-[#102D50] dark:text-white">
              Tudo o que a sua instituição e os seus estudantes precisam num único ambiente
            </h2>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10">
            {[
              {
                num: '01.',
                title: 'Isolamento Multi-Institucional',
                desc: 'Escolas, universidades, centros de formação e docentes independentes gerem os seus cursos, turmas, pautas e configurações com separação estrita de dados.',
              },
              {
                num: '02.',
                title: 'Hierarquia Académica Completa',
                desc: 'Organização natural de Instituição para Curso, Classe, Turma, Disciplina, Unidade Temática e Aula com inscrições e registo de presenças.',
              },
              {
                num: '03.',
                title: 'Avaliações e Trabalhos',
                desc: 'Testes temporizados, entregas individuais ou em grupo, comentários pedagógicos e publicação controlada de pautas escolares.',
              },
              {
                num: '04.',
                title: 'Biblioteca Digital Organizada',
                desc: 'Manuais, livros, artigos científicos e apresentações indexados por disciplina, com favoritos e respeito pelas licenças educativas.',
              },
              {
                num: '05.',
                title: 'Encarregados de Educação',
                desc: 'Acompanhamento verificado de presenças, resultados e comunicados escolares para protecção e sucesso dos estudantes menores.',
              },
              {
                num: '06.',
                title: 'Certificados com QR Code',
                desc: 'Emissão exclusiva por entidades autorizadas com código alfanumérico único e verificação pública instantânea de autenticidade.',
              },
            ].map((item) => (
              <div key={item.num} className="space-y-2 border-t border-slate-200 dark:border-[#1E3554] pt-5">
                <span className="font-mono text-xs font-semibold text-[#1769AA] dark:text-[#45B9E8]">{item.num}</span>
                <h3 className="font-display text-lg font-bold text-[#102D50] dark:text-white">{item.title}</h3>
                <p className="text-sm text-[#263445]/85 dark:text-slate-300 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>

          {/* Teachers vs Students + AI */}
          <div className="grid lg:grid-cols-3 gap-6 pt-4">
            <div className="bg-[#F3F6FA] dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-3">
              <Video className="w-5 h-5 text-[#1769AA] dark:text-[#45B9E8]" />
              <h3 className="font-display text-lg font-bold text-[#102D50] dark:text-white">Para Professores e Formadores</h3>
              <p className="text-sm text-[#263445]/85 dark:text-slate-300 leading-relaxed">
                Agende aulas, controle a sala virtual, corrija trabalhos, lance pautas, registe presenças e prepare planos de aula com apoio pedagógico de IA.
              </p>
            </div>
            <div className="bg-[#F3F6FA] dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-3">
              <BookOpen className="w-5 h-5 text-[#1769AA] dark:text-[#45B9E8]" />
              <h3 className="font-display text-lg font-bold text-[#102D50] dark:text-white">Para Estudantes</h3>
              <p className="text-sm text-[#263445]/85 dark:text-slate-300 leading-relaxed">
                Acompanhe horários, assista às aulas em directo, consulte a biblioteca, realize avaliações digitais, tire dúvidas com o Tutor IA e receba certificados.
              </p>
            </div>
            <div className="bg-[#102D50] text-white rounded-xl p-6 space-y-3">
              <Sparkles className="w-5 h-5 text-[#45B9E8]" />
              <h3 className="font-display text-lg font-bold">Assistente de IA Educativa</h3>
              <p className="text-sm text-slate-200 leading-relaxed">
                Resumos a partir de documentos autorizados, explicações passo a passo, geração de fichas de trabalho e rigor bibliográfico sem invenção de factos.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Public Courses & Participating Institutions */}
      <section id="cursos" className="max-w-7xl mx-auto px-6 py-16 space-y-14">
        <div>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
            <div>
              <p className="text-xs font-semibold text-[#1769AA] dark:text-[#45B9E8]">Oferta Formativa</p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#102D50] dark:text-white">
                Cursos Disponíveis
              </h2>
            </div>
            <button
              type="button"
              onClick={onSignIn}
              className="text-sm font-semibold text-[#1769AA] dark:text-[#45B9E8] hover:underline self-start sm:self-auto cursor-pointer"
            >
              Ver todos após iniciar sessão
            </button>
          </div>

          {!catalog || catalog.courses.length === 0 ? (
            <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-8 text-center space-y-3">
              <p className="text-sm text-[#263445]/80 dark:text-slate-300">
                Ainda não existem cursos públicos publicados no catálogo. Entre na plataforma para registar uma instituição ou publicar o primeiro curso.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className="px-4 py-2 bg-[#1769AA] text-white text-sm font-semibold rounded-lg hover:bg-[#102D50] transition-colors cursor-pointer"
              >
                Publicar Primeiro Curso
              </button>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {catalog.courses.map((course) => (
                <article
                  key={course.id}
                  className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-2">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                      <span>{course.level}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{course.durationHours}h</span>
                      <span aria-hidden="true">·</span>
                      <span>{course.isFreeCourse ? 'Acesso Livre' : 'Institucional'}</span>
                    </div>
                    <h3 className="font-display text-lg font-bold text-[#102D50] dark:text-white">
                      {course.title}
                    </h3>
                    <p className="text-sm text-[#263445]/80 dark:text-slate-300 line-clamp-3">
                      {course.description}
                    </p>
                  </div>
                  <div className="pt-4 border-t border-slate-100 dark:border-[#1E3554] flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {course.institutionName}
                    </span>
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="text-xs font-semibold text-[#1769AA] dark:text-[#45B9E8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Inscrever-se
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        {/* Institutions */}
        <div id="instituicoes">
          <div className="mb-6">
            <p className="text-xs font-semibold text-[#1769AA] dark:text-[#45B9E8]">Rede Académica</p>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#102D50] dark:text-white">
              Instituições Participantes
            </h2>
          </div>

          {!catalog || catalog.institutions.length === 0 ? (
            <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-8 text-center">
              <p className="text-sm text-[#263445]/80 dark:text-slate-300">
                As escolas, universidades e centros de formação aprovados na SALA VIRTUAL surgirão aqui automaticamente.
              </p>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {catalog.institutions.map((inst) => (
                <div
                  key={inst.id}
                  className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-2"
                >
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {INSTITUTION_TYPE_LABELS[inst.type] || inst.type} · {inst.city}, {inst.province}
                  </p>
                  <h3 className="font-display text-lg font-bold text-[#102D50] dark:text-white">
                    {inst.name}
                  </h3>
                  {inst.description && (
                    <p className="text-sm text-[#263445]/80 dark:text-slate-300 line-clamp-2">
                      {inst.description}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Certificate Verifier */}
        <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 lg:p-8 grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-6 space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#1769AA] dark:text-[#45B9E8]">
              <Award className="w-4 h-4" />
              <span>Verificação Pública de Certificados</span>
            </div>
            <h3 className="font-display text-xl font-bold text-[#102D50] dark:text-white">
              Confirmar autenticidade de certificado emitido
            </h3>
            <p className="text-sm text-[#263445]/80 dark:text-slate-300">
              Introduza o código de validação presente no documento ou lido através do QR Code.
            </p>
          </div>
          <div className="lg:col-span-6 space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleValidateCert(certCode);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={certCode}
                onChange={(e) => setCertCode(e.target.value)}
                placeholder="Ex.: SV-8A4F12C0"
                aria-label="Código de validação do certificado"
                className="flex-1 px-3.5 py-2.5 text-sm font-mono bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg focus:outline-none focus:border-[#1769AA]"
              />
              <button
                type="submit"
                disabled={checkingCert}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#102D50] hover:bg-[#1769AA] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Search className="w-4 h-4" />
                <span>{checkingCert ? 'A verificar...' : 'Validar'}</span>
              </button>
            </form>

            {certResult && (
              <div className="p-4 rounded-lg border border-slate-200 dark:border-[#1E3554] bg-[#F3F6FA] dark:bg-[#0B1626] text-sm">
                {certResult.valid && certResult.certificate ? (
                  <div className="flex items-center gap-4">
                    <img
                      src={certResult.certificate.qrDataUrl}
                      alt="QR Code de validação"
                      className="w-16 h-16 rounded border border-slate-200 bg-white p-1 shrink-0"
                    />
                    <div className="space-y-0.5">
                      <p className="font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4" />
                        Certificado Autêntico ({certResult.certificate.validationCode})
                      </p>
                      <p className="text-[#102D50] dark:text-white font-medium">
                        {certResult.certificate.participantName} — {certResult.certificate.courseTitle}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {certResult.certificate.institutionName} · {certResult.certificate.workloadHours}h
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-rose-700 dark:text-rose-400 font-medium">
                    {certResult.error || 'Certificado inválido ou revogado.'}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* FAQ & Contact */}
      <section id="contactos" className="bg-white dark:bg-[#0F1E33] border-t border-slate-200 dark:border-[#1E3554] py-16">
        <div className="max-w-7xl mx-auto px-6 grid lg:grid-cols-12 gap-12">
          <div className="lg:col-span-6 space-y-6">
            <div>
              <p className="text-xs font-semibold text-[#1769AA] dark:text-[#45B9E8]">Perguntas Frequentes</p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#102D50] dark:text-white">
                Dúvidas comuns sobre a SALA VIRTUAL
              </h2>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-[#1E3554] border-y border-slate-200 dark:border-[#1E3554]">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q} className="py-4">
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="w-full flex items-center justify-between gap-4 text-left font-semibold text-sm text-[#102D50] dark:text-white cursor-pointer"
                    >
                      <span>{item.q}</span>
                      {isOpen ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
                    </button>
                    {isOpen && (
                      <p className="mt-2.5 text-sm text-[#263445]/85 dark:text-slate-300 leading-relaxed">
                        {item.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-6">
            <form
              onSubmit={handleContactSubmit}
              className="bg-[#F3F6FA] dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 lg:p-8 space-y-4"
            >
              <div>
                <h3 className="font-display text-xl font-bold text-[#102D50] dark:text-white">
                  Contactos e Suporte Institucional
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
                  Solicite implementação para a sua escola, universidade ou centro de formação.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Nome completo</label>
                  <input
                    type="text"
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Correio electrónico</label>
                  <input
                    type="email"
                    required
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Instituição (opcional)</label>
                  <input
                    type="text"
                    value={contactInst}
                    onChange={(e) => setContactInst(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Perfil de interesse</label>
                  <select
                    value={contactRole}
                    onChange={(e) => setContactRole(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                  >
                    <option>Instituição de Ensino</option>
                    <option>Centro de Formação</option>
                    <option>Professor / Formador Independente</option>
                    <option>Suporte Técnico</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Mensagem</label>
                <textarea
                  rows={3}
                  required
                  value={contactMsg}
                  onChange={(e) => setContactMsg(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
              </div>

              {contactStatus && (
                <p
                  className={`text-sm font-medium ${
                    contactStatus.ok
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {contactStatus.text}
                </p>
              )}

              <button
                type="submit"
                disabled={sendingContact}
                className="w-full py-2.5 bg-[#1769AA] hover:bg-[#102D50] text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                {sendingContact ? 'A enviar...' : 'Enviar Mensagem'}
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* Quiet Institutional Footer */}
      <footer className="bg-[#102D50] text-slate-300 py-10 px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="space-y-1">
            <p className="font-display font-bold text-white">SALA VIRTUAL</p>
            <p className="text-xs text-slate-300">O conhecimento não tem distância · Maputo, Moçambique</p>
          </div>
          <div className="flex flex-wrap gap-6 text-xs">
            <a href="#funcionalidades" className="hover:text-white">Funcionalidades</a>
            <a href="#cursos" className="hover:text-white">Cursos</a>
            <a href="#instituicoes" className="hover:text-white">Instituições</a>
            <a href="#contactos" className="hover:text-white">Suporte</a>
          </div>
          <p className="text-xs text-slate-400">© 2026 SALA VIRTUAL. Todos os direitos reservados.</p>
        </div>
      </footer>
    </div>
  );
};
