import React, { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Home,
  Video,
  BookOpen,
  Layers,
  Users,
  BookMarked,
  ClipboardCheck,
  FileText,
  Calendar,
  MessageSquare,
  Sparkles,
  BarChart3,
  Award,
  ShieldCheck,
  Building2,
  Settings,
  HelpCircle,
  Bell,
  LogOut,
  Sun,
  Moon,
  Menu,
  X,
} from 'lucide-react';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase.ts';
import { SalaVirtualLogo } from './components/Logo.tsx';
import { PublicLanding } from './components/PublicLanding.tsx';
import { DashboardHome } from './components/DashboardHome.tsx';
import { VirtualClassroomView } from './components/VirtualClassroomView.tsx';
import { AcademicModules } from './components/AcademicModules.tsx';
import { EcosystemModules } from './components/EcosystemModules.tsx';
import type { Membership, NavSection, NotificationItem, Profile } from './types.ts';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseSignedIn, setFirebaseSignedIn] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [activeInstitutionId, setActiveInstitutionId] = useState<number | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [showNotifPanel, setShowNotifPanel] = useState(false);

  const [section, setSection] = useState<NavSection>('inicio');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sv_theme') === 'dark';
    } catch {
      return false;
    }
  });

  const urlParams = new URLSearchParams(window.location.search);
  const initialCertCode = urlParams.get('cert') || '';
  const initialRoomCode = urlParams.get('room') || '';

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('sv_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseSignedIn(Boolean(user));
      if (user) {
        await refreshSession();
        if (initialRoomCode) setSection('salas');
      } else {
        setProfile(null);
        setMemberships([]);
        setActiveInstitutionId(null);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Connect global WebSocket for real-time notifications when signed in
  useEffect(() => {
    if (!profile) return;
    let ws: WebSocket | null = null;
    let closed = false;

    (async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token || closed) return;
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${proto}//${window.location.host}/ws`);
        ws.onopen = () => ws?.send(JSON.stringify({ type: 'auth', token }));
        ws.onmessage = (e) => {
          const msg = JSON.parse(e.data as string);
          if (msg.type === 'notification:new') {
            setUnreadCount((c) => c + 1);
            setNotifications((prev) => [msg.payload, ...prev]);
          }
        };
      } catch {
        // ignore
      }
    })();

    return () => {
      closed = true;
      ws?.close();
    };
  }, [profile?.id]);

  async function refreshSession() {
    try {
      const res = await authFetch('/api/me');
      if (!res.ok) {
        const err = await res.json();
        setAuthError(err.error || 'Erro ao carregar sessão.');
        return;
      }
      const data = await res.json();
      setProfile(data.profile);
      setMemberships(data.memberships ?? []);
      setUnreadCount(data.unreadCount ?? 0);
      if (data.memberships?.length && !activeInstitutionId) {
        setActiveInstitutionId(data.memberships[0].institutionId);
      }
    } catch {
      setAuthError('Falha ao sincronizar sessão com o servidor.');
    }
  }

  async function handleSignIn() {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch {
      setAuthError('Autenticação cancelada ou bloqueada pelo navegador.');
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    await logOut();
    setProfile(null);
    setMemberships([]);
    setSection('inicio');
  }

  async function openNotifications() {
    const next = !showNotifPanel;
    setShowNotifPanel(next);
    if (next) {
      const res = await authFetch('/api/notifications');
      const data = await res.json();
      setNotifications(data.notifications ?? []);
      if (unreadCount > 0) {
        await authFetch('/api/notifications/read-all', { method: 'POST' });
        setUnreadCount(0);
      }
    }
  }

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F6FA] dark:bg-[#0B1626] text-sm font-medium">
        A inicializar SALA VIRTUAL...
      </div>
    );
  }

  if (!firebaseSignedIn || !profile) {
    return (
      <>
        {authError && (
          <div className="bg-rose-700 text-white text-xs text-center py-2 px-4">{authError}</div>
        )}
        <PublicLanding
          onSignIn={handleSignIn}
          signingIn={signingIn}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          initialCertCode={initialCertCode}
        />
      </>
    );
  }

  const activeMembership = memberships.find((m) => m.institutionId === activeInstitutionId);
  const activeRole =
    profile.globalRole === 'superadmin'
      ? 'superadmin'
      : activeMembership?.status === 'active'
        ? activeMembership.role
        : 'student';

  const isStaff = ['superadmin', 'institution_admin', 'director', 'teacher', 'trainer'].includes(activeRole);
  const isInstAdmin = ['superadmin', 'institution_admin', 'director'].includes(activeRole);
  const isGuardian = activeRole === 'guardian' || profile.globalRole === 'superadmin';

  const navItems: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }>; visible: boolean }> = [
    { id: 'inicio', label: 'Início', icon: Home, visible: true },
    { id: 'salas', label: 'Minhas salas', icon: Video, visible: true },
    { id: 'cursos', label: 'Cursos', icon: BookOpen, visible: true },
    { id: 'disciplinas', label: 'Disciplinas', icon: Layers, visible: true },
    { id: 'turmas', label: 'Turmas', icon: Users, visible: true },
    { id: 'biblioteca', label: 'Biblioteca', icon: BookMarked, visible: true },
    { id: 'avaliacoes', label: 'Avaliações', icon: ClipboardCheck, visible: true },
    { id: 'trabalhos', label: 'Trabalhos', icon: FileText, visible: true },
    { id: 'calendario', label: 'Calendário', icon: Calendar, visible: true },
    { id: 'mensagens', label: 'Mensagens', icon: MessageSquare, visible: true },
    { id: 'ia', label: 'Inteligência artificial', icon: Sparkles, visible: true },
    { id: 'relatorios', label: 'Relatórios', icon: BarChart3, visible: isStaff },
    { id: 'certificados', label: 'Certificados', icon: Award, visible: true },
    { id: 'encarregados', label: 'Encarregados', icon: ShieldCheck, visible: isGuardian || !isStaff },
    { id: 'instituicao', label: 'Gestão institucional', icon: Building2, visible: isInstAdmin },
    { id: 'definicoes', label: 'Definições', icon: Settings, visible: true },
    { id: 'ajuda', label: 'Ajuda', icon: HelpCircle, visible: true },
  ];

  const visibleNav = navItems.filter((item) => item.visible);
  const currentTitle = visibleNav.find((n) => n.id === section)?.label || 'SALA VIRTUAL';

  return (
    <div className="min-h-screen flex bg-[#F3F6FA] text-[#263445] dark:bg-[#0B1626] dark:text-[#E6EEF8]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-white dark:bg-[#0F1E33] border-r border-slate-200 dark:border-[#1E3554] shrink-0">
        <div className="h-16 px-5 flex items-center border-b border-slate-200 dark:border-[#1E3554]">
          <SalaVirtualLogo />
        </div>

        {memberships.length > 0 && (
          <div className="p-4 border-b border-slate-200 dark:border-[#1E3554]">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Instituição activa
            </label>
            <select
              value={activeInstitutionId ?? ''}
              onChange={(e) => setActiveInstitutionId(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 text-xs font-medium bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
            >
              {memberships.map((m) => (
                <option key={m.institutionId} value={m.institutionId}>
                  {m.institutionName} ({m.role})
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm rounded-lg transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#102D50] text-white dark:bg-[#1769AA] font-semibold'
                    : 'text-[#263445] dark:text-slate-300 hover:bg-[#F3F6FA] dark:hover:bg-[#152842]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-[#1E3554]">
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center gap-3 px-3 py-2 text-sm text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Terminar Sessão</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 bg-white dark:bg-[#0F1E33] h-full p-4 flex flex-col justify-between border-r border-slate-200 dark:border-[#1E3554] overflow-y-auto">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <SalaVirtualLogo />
                <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Fechar menu">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="space-y-1">
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSection(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg ${
                        section === item.id
                          ? 'bg-[#102D50] text-white font-semibold'
                          : 'text-[#263445] dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="flex items-center gap-2 px-3 py-2 text-sm text-rose-700 dark:text-rose-400"
            >
              <LogOut className="w-4 h-4" />
              <span>Terminar Sessão</span>
            </button>
          </div>
          <div className="flex-1 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white dark:bg-[#0F1E33] border-b border-slate-200 dark:border-[#1E3554] px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir navegação"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-[#1E3554]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="font-display text-lg font-bold text-[#102D50] dark:text-white truncate">
              {currentTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 relative">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Alternar tema"
              className="p-2 rounded-lg border border-slate-200 dark:border-[#1E3554] hover:bg-[#F3F6FA] dark:hover:bg-[#152842] cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4 text-[#45B9E8]" /> : <Moon className="w-4 h-4 text-[#1769AA]" />}
            </button>

            <button
              type="button"
              onClick={openNotifications}
              aria-label="Notificações"
              className="relative p-2 rounded-lg border border-slate-200 dark:border-[#1E3554] hover:bg-[#F3F6FA] dark:hover:bg-[#152842] cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="ml-1 font-mono text-[10px] font-bold text-[#1769AA] dark:text-[#45B9E8]">
                  {unreadCount}
                </span>
              )}
            </button>

            {showNotifPanel && (
              <div className="absolute right-0 top-12 w-80 bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl shadow-lg p-4 z-40 space-y-2 max-h-80 overflow-y-auto">
                <p className="text-xs font-bold text-[#102D50] dark:text-white">Notificações</p>
                {notifications.length === 0 ? (
                  <p className="text-xs text-slate-500">Sem notificações recentes.</p>
                ) : (
                  notifications.map((n) => (
                    <div key={n.id} className="text-xs border-b border-slate-100 dark:border-[#1E3554] pb-2">
                      <p className="font-semibold">{n.title}</p>
                      <p className="text-slate-500">{n.body}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto">
          {section === 'inicio' && (
            <DashboardHome
              profile={profile}
              memberships={memberships}
              activeInstitutionId={activeInstitutionId}
              activeRole={activeRole}
              onNavigate={setSection}
              onRefreshSession={refreshSession}
              onSelectInstitution={setActiveInstitutionId}
            />
          )}

          {section === 'salas' && (
            <VirtualClassroomView
              profile={profile}
              activeInstitutionId={activeInstitutionId}
              activeRole={activeRole}
              initialRoomCode={initialRoomCode}
            />
          )}

          {(section === 'cursos' ||
            section === 'disciplinas' ||
            section === 'turmas' ||
            section === 'avaliacoes' ||
            section === 'trabalhos' ||
            section === 'calendario') && (
            <AcademicModules
              section={section}
              profile={profile}
              activeInstitutionId={activeInstitutionId}
              activeRole={activeRole}
            />
          )}

          {(section === 'biblioteca' ||
            section === 'mensagens' ||
            section === 'ia' ||
            section === 'relatorios' ||
            section === 'certificados' ||
            section === 'encarregados' ||
            section === 'instituicao' ||
            section === 'definicoes' ||
            section === 'ajuda') && (
            <EcosystemModules
              section={section}
              profile={profile}
              activeInstitutionId={activeInstitutionId}
              activeRole={activeRole}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
              onRefreshSession={refreshSession}
            />
          )}
        </main>
      </div>
    </div>
  );
}
