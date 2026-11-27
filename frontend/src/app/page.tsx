'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createClient, Session, SupabaseClient } from '@supabase/supabase-js';
import {
  MessageSquare,
  Workflow,
  Send,
  Tag,
  HelpCircle,
  BarChart3,
  Users,
  QrCode,
  LogOut,
  Building2,
  KeyRound,
  Copy,
  Check,
  ShieldCheck,
  UserPlus,
  Loader2,
  ArrowRight,
  Sparkles,
  Lock,
  Mail,
  User
} from 'lucide-react';

import ChatPanel from '@/components/ChatPanel';
import FlowBuilder from '@/components/FlowBuilder';
import QuestionsManager from '@/components/QuestionsManager';
import MetricsPanel from '@/components/MetricsPanel';
import AdminPanels from '@/components/AdminPanels';
import ThemeToggle from '../components/ThemeToggle';
import NewLeadModal from '../components/NewLeadModal';

const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';
const supabase: SupabaseClient = createClient(supabaseUrl, supabaseAnonKey);

const backendUrl = String(
  process.env.NEXT_PUBLIC_BACKEND_URL || 'http://127.0.0.1:4000'
)
  .replace('://localhost', '://127.0.0.1')
  .replace(/\/$/, '');

export interface RolePermissions {
  view_all_chats: boolean;
  manage_flows: boolean;
  send_broadcast: boolean;
  manage_tags: boolean;
  manage_members: boolean;
  manage_whatsapp: boolean;
  view_metrics: boolean;
}

const DEFAULT_PERMISSIONS: RolePermissions = {
  view_all_chats: false,
  manage_flows: false,
  send_broadcast: false,
  manage_tags: true,
  manage_members: false,
  manage_whatsapp: false,
  view_metrics: false
};

const FULL_PERMISSIONS: RolePermissions = {
  view_all_chats: true,
  manage_flows: true,
  send_broadcast: true,
  manage_tags: true,
  manage_members: true,
  manage_whatsapp: true,
  view_metrics: true
};

type MainTab =
  | 'chat'
  | 'flows'
  | 'broadcast'
  | 'tags'
  | 'questions'
  | 'metrics'
  | 'admin'
  | 'whatsapp';

const ChatPanelComponent = ChatPanel as React.ComponentType<any>;
const FlowBuilderComponent = FlowBuilder as React.ComponentType<any>;
const QuestionsManagerComponent = QuestionsManager as React.ComponentType<any>;
const MetricsPanelComponent = MetricsPanel as React.ComponentType<any>;
const AdminPanelsComponent = AdminPanels as React.ComponentType<any>;

export default function ZapFlowApp() {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [fullNameInput, setFullNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');

  const [profile, setProfile] = useState<any>(null);
  const [company, setCompany] = useState<any>(null);
  const [role, setRole] = useState<any>(null);
  const [isOwner, setIsOwner] = useState<boolean>(false);
  const [permissions, setPermissions] = useState<RolePermissions>(DEFAULT_PERMISSIONS);

  const [onboardingTab, setOnboardingTab] = useState<'choose' | 'create' | 'join'>('choose');
  const [newCompanyName, setNewCompanyName] = useState('');
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [onboardingLoading, setOnboardingLoading] = useState(false);
  const [onboardingError, setOnboardingError] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);

  const [activeTab, setActiveTab] = useState<MainTab>('chat');
  const [whatsappConnected, setWhatsappConnected] = useState<boolean>(false);
  const [leads, setLeads] = useState<any[]>([]);
  const [selectedLeadId, setSelectedLeadId] = useState<string>('');
  const [messages, setMessages] = useState<any[]>([]);
  const [sectors, setSectors] = useState<any[]>([]);
  const [profiles, setProfiles] = useState<any[]>([]);
  const [tags, setTags] = useState<any[]>([]);
  const [leadTags, setLeadTags] = useState<any[]>([]);
  const [hierarchyFilterUserId, setHierarchyFilterUserId] = useState<string>('all');

  const selectedLeadIdRef = useRef<string>('');
  useEffect(() => {
    selectedLeadIdRef.current = selectedLeadId;
  }, [selectedLeadId]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activeTab === 'chat' && selectedLeadIdRef.current) {
        const hasOpenModal = document.querySelector('.fixed.inset-0');
        if (!hasOpenModal) {
          setSelectedLeadId('');
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab]);

  const accessToken = session?.access_token || '';

  useEffect(() => {
    if (typeof window !== 'undefined') {
      (window as any).__zapflowToken = accessToken;
    }
  }, [accessToken]);

  const copyInviteCode = (code: string) => {
    if (!code || typeof navigator === 'undefined') return;
    navigator.clipboard.writeText(code).catch(() => null);
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 2500);
  };

  const loadAuthContext = useCallback(async (currentSession: Session | null) => {
    if (!currentSession?.access_token) {
      setProfile(null);
      setCompany(null);
      setRole(null);
      setIsOwner(false);
      setPermissions(DEFAULT_PERMISSIONS);
      setAuthLoading(false);
      return;
    }

    try {
      const res = await fetch(`${backendUrl}/auth/me`, {
        headers: {
          Authorization: `Bearer ${currentSession.access_token}`
        }
      });

      if (res.status === 401) {
        await supabase.auth.signOut();
        setSession(null);
        setAuthLoading(false);
        return;
      }

      const data = await res.json();
      if (res.ok) {
        setProfile(data.profile || null);
        setCompany(data.company || null);
        setRole(data.role || null);
        setIsOwner(Boolean(data.isOwner));
        setPermissions({ ...DEFAULT_PERMISSIONS, ...(data.permissions || {}) });
      }
    } catch (err) {
      console.error('Erro ao carregar perfil/empresa:', err);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      loadAuthContext(data.session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (!mounted) return;
      setSession(newSession);
      loadAuthContext(newSession);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadAuthContext]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');
    setAuthSubmitting(true);

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: emailInput.trim().toLowerCase(),
        password: passwordInput
      });

      if (error) {
        throw new Error(
          error.message.includes('Invalid login')
            ? 'E-mail ou senha incorretos.'
            : error.message
        );
      }

      setSession(data.session);
      await loadAuthContext(data.session);
    } catch (err: any) {
      setAuthError(err.message || 'Falha ao entrar na conta.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');
    setAuthSubmitting(true);

    try {
      const res = await fetch(`${backendUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullNameInput.trim(),
          email: emailInput.trim().toLowerCase(),
          password: passwordInput
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao criar conta.');
      }

      const { data: loginData, error: loginErr } = await supabase.auth.signInWithPassword({
        email: emailInput.trim().toLowerCase(),
        password: passwordInput
      });

      if (loginErr) {
        setAuthMode('login');
        setAuthSuccess('Conta criada! Agora entre com seu e-mail e senha.');
        return;
      }

      setSession(loginData.session);
      await loadAuthContext(loginData.session);
    } catch (err: any) {
      setAuthError(err.message || 'Não foi possível criar a conta.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleCreateCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCompanyName.trim() || !accessToken) return;
    setOnboardingError('');
    setOnboardingLoading(true);

    try {
      const res = await fetch(`${backendUrl}/company/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ companyName: newCompanyName.trim() })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao criar empresa.');
      }

      setCompany(data.company);
      setRole(data.role || { name: 'Sócio', slug: 'socio', color: '#10b981' });
      setIsOwner(true);
      setPermissions({ ...FULL_PERMISSIONS, ...(data.permissions || {}) });
      setActiveTab('chat');
      await loadAuthContext(session);
    } catch (err: any) {
      setOnboardingError(err.message || 'Falha ao criar empresa.');
    } finally {
      setOnboardingLoading(false);
    }
  };

  const handleJoinCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCodeInput.trim() || !accessToken) return;
    setOnboardingError('');
    setOnboardingLoading(true);

    try {
      const res = await fetch(`${backendUrl}/company/join`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ inviteCode: inviteCodeInput.trim().toUpperCase() })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Código de convite inválido.');
      }

      setCompany(data.company);
      setRole(data.role || { name: 'Vendedor', slug: 'vendedor', color: '#0ea5e9' });
      setIsOwner(false);
      setPermissions({ ...DEFAULT_PERMISSIONS, ...(data.permissions || {}) });
      setActiveTab('chat');
      await loadAuthContext(session);
    } catch (err: any) {
      setOnboardingError(err.message || 'Não foi possível entrar na empresa.');
    } finally {
      setOnboardingLoading(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setSession(null);
    setCompany(null);
    setProfile(null);
    setRole(null);
    setLeads([]);
    setMessages([]);
    setSelectedLeadId('');
    setOnboardingTab('choose');
  };

  const loadCoreData = useCallback(async () => {
    if (!company?.id) return;

    const [leadsRes, sectorsRes, profilesRes, tagsRes, leadTagsRes] = await Promise.all([
      supabase
        .from('leads')
        .select('*')
        .eq('company_id', company.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('sectors')
        .select('*')
        .eq('company_id', company.id)
        .order('created_at', { ascending: true }),
      supabase
        .from('profiles')
        .select('*')
        .eq('company_id', company.id)
        .order('created_at', { ascending: true }),
      supabase
        .from('tags')
        .select('*')
        .eq('company_id', company.id)
        .order('name', { ascending: true }),
      supabase.from('lead_tags').select('*')
    ]);

    const companyLeads = leadsRes.data || [];
    const companyLeadIds = new Set(companyLeads.map((l: any) => l.id));

    setLeads(companyLeads);
    setSectors(sectorsRes.data || []);
    setProfiles(profilesRes.data || []);
    setTags(tagsRes.data || []);
    setLeadTags(
      (leadTagsRes.data || []).filter((lt: any) => companyLeadIds.has(lt.lead_id))
    );
  }, [company?.id]);

  const loadMessagesForLead = useCallback(
    async (leadId: string) => {
      if (!leadId || !company?.id) {
        setMessages([]);
        return;
      }

      const { data } = await supabase
        .from('messages')
        .select('*')
        .eq('company_id', company.id)
        .eq('lead_id', leadId)
        .order('created_at', { ascending: true });

      setMessages(data || []);
    },
    [company?.id]
  );

  const checkWhatsappStatus = useCallback(async () => {
    if (!company?.id || !accessToken) return;
    try {
      const res = await fetch(`${backendUrl}/qrcode`, {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const data = await res.json();
      setWhatsappConnected(Boolean(data?.connected));
    } catch {
      setWhatsappConnected(false);
    }
  }, [company?.id, accessToken]);

  useEffect(() => {
    if (!company?.id) return;
    loadCoreData();
    checkWhatsappStatus();

    const interval = setInterval(() => {
      loadCoreData();
    }, 5000);

    const waInterval = setInterval(() => {
      checkWhatsappStatus();
    }, 15000);

    return () => {
      clearInterval(interval);
      clearInterval(waInterval);
    };
  }, [company?.id, loadCoreData, checkWhatsappStatus]);

  useEffect(() => {
    if (company?.id) {
      loadMessagesForLead(selectedLeadId);
    }
  }, [selectedLeadId, company?.id, loadMessagesForLead]);

  const canViewAllChats = isOwner || permissions.view_all_chats;
  const visibleLeads = leads.filter((lead) => {
    if (!canViewAllChats) {
      return lead.assigned_to === profile?.id || !lead.assigned_to;
    }
    if (hierarchyFilterUserId !== 'all') {
      return lead.assigned_to === hierarchyFilterUserId;
    }
    return true;
  });

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#0B1120] flex flex-col items-center justify-center text-white gap-3">
        <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
          <Loader2 size={24} className="animate-spin" />
        </div>
        <p className="text-sm text-slate-300 font-medium">Carregando ZapFlow...</p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen bg-[#0B1120] flex items-center justify-center p-4 relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_rgba(16,185,129,0.14),_transparent_45%)] pointer-events-none" />

        <div className="w-full max-w-md bg-slate-900/90 border border-slate-800 rounded-3xl shadow-2xl p-8 relative z-10">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500 text-slate-950 font-black text-xl flex items-center justify-center shadow-lg shadow-emerald-500/20">
              Z
            </div>
            <div>
              <h1 className="text-white font-bold text-xl tracking-tight">ZapFlow</h1>
              <p className="text-xs text-slate-400">
                Plataforma Multiempresas de Atendimento &amp; Automação
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-2xl border border-slate-800 mb-6">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError('');
                setAuthSuccess('');
              }}
              className={`py-2.5 rounded-xl text-xs font-bold transition-all ${
                authMode === 'login'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('register');
                setAuthError('');
                setAuthSuccess('');
              }}
              className={`py-2.5 rounded-xl text-xs font-bold transition-all ${
                authMode === 'register'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Criar Conta
            </button>
          </div>

          {authError && (
            <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
              {authError}
            </div>
          )}

          {authSuccess && (
            <div className="mb-4 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs">
              {authSuccess}
            </div>
          )}

          <form
            onSubmit={authMode === 'login' ? handleLoginSubmit : handleRegisterSubmit}
            className="space-y-4"
          >
            {authMode === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Seu Nome Completo
                </label>
                <div className="relative">
                  <User
                    size={15}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500"
                  />
                  <input
                    type="text"
                    required
                    value={fullNameInput}
                    onChange={(e) => setFullNameInput(e.target.value)}
                    placeholder="Ex: Victor Henrique"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-3 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                E-mail
              </label>
              <div className="relative">
                <Mail
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500"
                />
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="seuemail@empresa.com"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-3 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Senha
              </label>
              <div className="relative">
                <Lock
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-3 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold py-3 rounded-xl text-sm flex items-center justify-center gap-2 transition-colors mt-2"
            >
              {authSubmitting ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <>
                  {authMode === 'login' ? 'Entrar no Sistema' : 'Criar Minha Conta'}
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!company) {
    return (
      <div className="min-h-screen bg-[#0B1120] flex items-center justify-center p-4 relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(16,185,129,0.12),_transparent_50%)] pointer-events-none" />

        <div className="w-full max-w-2xl bg-slate-900/95 border border-slate-800 rounded-3xl shadow-2xl p-8 relative z-10">
          <div className="flex items-center justify-between gap-4 pb-6 border-b border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500 text-slate-950 font-black text-lg flex items-center justify-center">
                Z
              </div>
              <div>
                <h1 className="text-white font-bold text-lg">
                  Olá, {profile?.full_name || session.user.email}!
                </h1>
                <p className="text-xs text-slate-400">
                  Escolha como deseja começar no ZapFlow
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1.5"
            >
              <LogOut size={14} /> Sair
            </button>
          </div>

          {onboardingError && (
            <div className="mt-5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
              {onboardingError}
            </div>
          )}

          {onboardingTab === 'choose' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6">
              <button
                type="button"
                onClick={() => {
                  setOnboardingTab('create');
                  setOnboardingError('');
                }}
                className="text-left p-6 rounded-2xl bg-slate-950 border border-slate-800 hover:border-emerald-500/70 transition-all group"
              >
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center justify-center mb-4 group-hover:scale-105 transition-transform">
                  <Building2 size={22} />
                </div>
                <div className="flex items-center gap-2">
                  <h2 className="text-white font-bold text-base">Criar Empresa</h2>
                  <span className="text-[10px] font-bold bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full">
                    Cargo: Sócio
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                  Cadastre sua empresa agora, receba automaticamente o cargo de{' '}
                  <strong>Sócio</strong> e gere um <strong>código de convite único</strong> para
                  sua equipe.
                </p>
                <div className="mt-4 text-xs font-bold text-emerald-400 flex items-center gap-1">
                  Criar minha empresa <ArrowRight size={14} />
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOnboardingTab('join');
                  setOnboardingError('');
                }}
                className="text-left p-6 rounded-2xl bg-slate-950 border border-slate-800 hover:border-sky-500/70 transition-all group"
              >
                <div className="w-12 h-12 rounded-2xl bg-sky-500/15 text-sky-400 border border-sky-500/30 flex items-center justify-center mb-4 group-hover:scale-105 transition-transform">
                  <KeyRound size={22} />
                </div>
                <div className="flex items-center gap-2">
                  <h2 className="text-white font-bold text-base">Já tenho empresa</h2>
                  <span className="text-[10px] font-bold bg-sky-500/20 text-sky-300 px-2 py-0.5 rounded-full">
                    Cargo: Vendedor
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                  Insira o <strong>código de convite</strong> enviado pelo sócio da sua empresa para
                  entrar na equipe como <strong>Vendedor</strong>.
                </p>
                <div className="mt-4 text-xs font-bold text-sky-400 flex items-center gap-1">
                  Inserir código de convite <ArrowRight size={14} />
                </div>
              </button>
            </div>
          )}

          {onboardingTab === 'create' && (
            <form onSubmit={handleCreateCompany} className="mt-6 space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-start gap-3">
                <ShieldCheck size={20} className="text-emerald-400 shrink-0 mt-0.5" />
                <div className="text-xs text-emerald-200 leading-relaxed">
                  Ao criar a empresa, você entra direto no painel como <strong>Sócio</strong> e
                  recebe um código exclusivo para convidar vendedores.
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Nome da Empresa
                </label>
                <input
                  type="text"
                  required
                  value={newCompanyName}
                  onChange={(e) => setNewCompanyName(e.target.value)}
                  placeholder="Ex: Souza Energia Solar"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                  autoFocus
                />
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setOnboardingTab('choose')}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  disabled={onboardingLoading}
                  className="flex-1 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold py-3 rounded-xl text-sm flex items-center justify-center gap-2"
                >
                  {onboardingLoading ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <>
                      <Sparkles size={16} /> Criar Empresa e Acessar Painel
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {onboardingTab === 'join' && (
            <form onSubmit={handleJoinCompany} className="mt-6 space-y-4">
              <div className="p-4 rounded-2xl bg-sky-500/10 border border-sky-500/20 flex items-start gap-3">
                <UserPlus size={20} className="text-sky-400 shrink-0 mt-0.5" />
                <div className="text-xs text-sky-200 leading-relaxed">
                  Digite o código de convite fornecido pelo sócio (ex: <strong>ZAP-9A4K2B</strong>).
                  Você entrará inicialmente como <strong>Vendedor</strong>, e o sócio poderá
                  ajustar seu cargo a qualquer momento.
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Código de Convite da Empresa
                </label>
                <input
                  type="text"
                  required
                  value={inviteCodeInput}
                  onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                  placeholder="Ex: ZAP-XXXXXX"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm font-mono uppercase tracking-widest text-white placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
                  autoFocus
                />
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setOnboardingTab('choose')}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  disabled={onboardingLoading}
                  className="flex-1 bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-bold py-3 rounded-xl text-sm flex items-center justify-center gap-2"
                >
                  {onboardingLoading ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <>
                      Entrar na Empresa <ArrowRight size={16} />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  const navItems: {
    id: MainTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
    visible: boolean;
  }[] = [
    {
      id: 'chat',
      label: 'Atendimento / Chat',
      icon: <MessageSquare size={16} />,
      badge: visibleLeads.length,
      visible: true
    },
    {
      id: 'flows',
      label: 'Fluxos',
      icon: <Workflow size={16} />,
      visible: isOwner || permissions.manage_flows
    },
    {
      id: 'broadcast',
      label: 'Enviar Fluxos',
      icon: <Send size={16} />,
      visible: isOwner || permissions.send_broadcast
    },
    {
      id: 'tags',
      label: 'Minhas Tags',
      icon: <Tag size={16} />,
      visible: isOwner || permissions.manage_tags
    },
    {
      id: 'questions',
      label: 'Minhas Perguntas',
      icon: <HelpCircle size={16} />,
      visible: isOwner || permissions.manage_flows
    },
    {
      id: 'metrics',
      label: 'Métricas e Logs',
      icon: <BarChart3 size={16} />,
      visible: isOwner || permissions.view_metrics
    },
    {
      id: 'admin',
      label: 'Equipe, Cargos e Setores',
      icon: <Users size={16} />,
      visible: true
    },
    {
      id: 'whatsapp',
      label: 'Conectar WhatsApp',
      icon: <QrCode size={16} />,
      visible: isOwner || permissions.manage_whatsapp
    }
  ];

  return (
    <div className="h-screen overflow-hidden bg-[#F1F5F9] flex text-slate-900">
      <aside className="w-64 bg-[#0B1120] text-slate-300 flex flex-col justify-between shrink-0 select-none overflow-y-auto">
        <div className="p-4 space-y-5">
          <div className="flex items-center gap-3 px-1">
            <div className="w-9 h-9 rounded-xl bg-emerald-500 text-slate-950 font-black text-base flex items-center justify-center shrink-0">
              Z
            </div>
            <div className="min-w-0">
              <div className="text-white font-bold text-sm leading-tight truncate">
                {company.name}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] mt-0.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    whatsappConnected ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                <span className={whatsappConnected ? 'text-emerald-400' : 'text-amber-300'}>
                  {whatsappConnected ? 'WhatsApp Online' : 'WhatsApp Offline'}
                </span>
              </div>
            </div>
          </div>

          {(isOwner || permissions.manage_members) && company.invite_code && (
            <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                  Convite da Equipe
                </div>
                <div className="font-mono text-xs font-bold text-emerald-400 truncate">
                  {company.invite_code}
                </div>
              </div>
              <button
                type="button"
                onClick={() => copyInviteCode(company.invite_code)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 shrink-0"
                title="Copiar código de convite"
              >
                {copiedInvite ? (
                  <Check size={13} className="text-emerald-400" />
                ) : (
                  <Copy size={13} />
                )}
              </button>
            </div>
          )}

          <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-2.5 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-200">Adicionar Contato</span>
            <NewLeadModal
              onLeadCreated={async (newLead) => {
                await loadCoreData();
                if (newLead?.id) {
                  setSelectedLeadId(newLead.id);
                  setActiveTab('chat');
                }
              }}
            />
          </div>

          <nav className="space-y-1">
            {navItems
              .filter((item) => item.visible)
              .map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                      isActive
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      {item.icon}
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.badge === 'number' && (
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          isActive
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-800/80 space-y-3">
          <ThemeToggle />

          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Visão Atual (Hierarquia)
            </div>
            {canViewAllChats ? (
              <select
                value={hierarchyFilterUserId}
                onChange={(e) => setHierarchyFilterUserId(e.target.value)}
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
              >
                <option value="all">Toda a Empresa ({leads.length})</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name || p.email} ({p.role_name || 'Membro'})
                  </option>
                ))}
              </select>
            ) : (
              <div className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 truncate">
                Meus Atendimentos
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">
                {profile?.full_name || session.user.email}
              </div>
              <span
                className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full mt-0.5 text-white"
                style={{
                  backgroundColor: role?.color || (isOwner ? '#10b981' : '#0ea5e9')
                }}
              >
                {role?.name || profile?.role_name || (isOwner ? 'Sócio' : 'Vendedor')}
              </span>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="p-2 rounded-xl bg-slate-900 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 border border-slate-800 transition-colors shrink-0"
              title="Sair da conta"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      <main
        className={`flex-1 min-w-0 ${
          activeTab === 'chat' ? 'p-3 overflow-hidden' : 'p-6 overflow-y-auto'
        }`}
      >
        {activeTab === 'chat' && (
          <ChatPanelComponent
            leads={visibleLeads}
            selectedLeadId={selectedLeadId}
            setSelectedLeadId={setSelectedLeadId}
            messages={messages}
            sectors={sectors}
            profiles={profiles}
            currentUserId={profile?.id || session.user.id}
            tags={tags}
            leadTags={leadTags}
            onRefreshData={loadCoreData}
            onRefreshMessages={loadMessagesForLead}
            supabase={supabase}
            backendUrl={backendUrl}
          />
        )}

        {activeTab === 'flows' && (
          <FlowBuilderComponent
            supabase={supabase}
            backendUrl={backendUrl}
            companyId={company.id}
            accessToken={accessToken}
            tags={tags}
            sectors={sectors}
            profiles={profiles}
            onRefreshData={loadCoreData}
          />
        )}

        {activeTab === 'questions' && (
          <QuestionsManagerComponent
            supabase={supabase}
            companyId={company.id}
            leads={leads}
            onRefreshData={loadCoreData}
          />
        )}

        {activeTab === 'metrics' && (
          <MetricsPanelComponent
            supabase={supabase}
            companyId={company.id}
            leads={leads}
            profiles={profiles}
            sectors={sectors}
          />
        )}

        {(activeTab === 'broadcast' ||
          activeTab === 'tags' ||
          activeTab === 'admin' ||
          activeTab === 'whatsapp') && (
          <AdminPanelsComponent
            activeTab={activeTab}
            supabase={supabase}
            backendUrl={backendUrl}
            accessToken={accessToken}
            company={company}
            currentUser={profile}
            currentRole={role}
            isOwner={isOwner}
            permissions={permissions}
            leads={leads}
            tags={tags}
            leadTags={leadTags}
            sectors={sectors}
            profiles={profiles}
            whatsappConnected={whatsappConnected}
            onRefreshWhatsapp={checkWhatsappStatus}
            onRefreshAuth={() => loadAuthContext(session)}
            onRefreshData={loadCoreData}
          />
        )}
      </main>
    </div>
  );
}