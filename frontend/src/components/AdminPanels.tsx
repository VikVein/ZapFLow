'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Shield,
  KeyRound,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  Plus,
  Send,
  Tag,
  QrCode,
  Wifi,
  WifiOff,
  Loader2,
  Building2,
  UserMinus,
  Edit3,
  Save,
  X,
  FolderPlus,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import type { RolePermissions } from '@/app/page';

interface AdminPanelsProps {
  activeTab: 'broadcast' | 'tags' | 'admin' | 'whatsapp';
  supabase: any;
  backendUrl: string;
  accessToken: string;
  company: any;
  currentUser: any;
  currentRole: any;
  isOwner: boolean;
  permissions: RolePermissions;
  leads: any[];
  tags: any[];
  leadTags: any[];
  sectors: any[];
  profiles: any[];
  whatsappConnected: boolean;
  onRefreshWhatsapp: () => void;
  onRefreshAuth: () => void;
  onRefreshData: () => void;
}

const PERMISSION_LABELS: { key: keyof RolePermissions; label: string; description: string }[] = [
  {
    key: 'view_all_chats',
    label: 'Ver todas as conversas',
    description: 'Permite visualizar chats de toda a empresa (se desmarcado, vê apenas os seus).'
  },
  {
    key: 'manage_flows',
    label: 'Criar e editar fluxos',
    description: 'Acesso ao construtor de automações e perguntas.'
  },
  {
    key: 'send_broadcast',
    label: 'Disparar fluxos em massa',
    description: 'Permite enviar campanhas na aba Enviar Fluxos.'
  },
  {
    key: 'manage_tags',
    label: 'Gerenciar tags',
    description: 'Criar e excluir etiquetas de classificação.'
  },
  {
    key: 'manage_members',
    label: 'Gerenciar equipe e cargos',
    description: 'Copiar/regenerar convite, mudar cargos, editar permissões e remover membros.'
  },
  {
    key: 'manage_whatsapp',
    label: 'Conectar / desconectar WhatsApp',
    description: 'Gerar QR Code e desconectar o número da empresa.'
  },
  {
    key: 'view_metrics',
    label: 'Ver métricas e logs',
    description: 'Acesso aos relatórios de desempenho e histórico de disparos.'
  }
];

const COLOR_PRESETS = ['#10b981', '#0ea5e9', '#6366f1', '#f59e0b', '#ec4899', '#8b5cf6', '#ef4444'];

export default function AdminPanels({
  activeTab,
  supabase,
  backendUrl,
  accessToken,
  company,
  currentUser,
  isOwner,
  permissions,
  leads,
  tags,
  sectors,
  whatsappConnected,
  onRefreshWhatsapp,
  onRefreshAuth,
  onRefreshData
}: AdminPanelsProps) {
  const canManageTeam = isOwner || permissions.manage_members;

  // ================= ESTADO: EQUIPE, CARGOS E SETORES =================
  const [teamMembers, setTeamMembers] = useState<any[]>([]);
  const [companyRoles, setCompanyRoles] = useState<any[]>([]);
  const [inviteCode, setInviteCode] = useState<string>(company?.invite_code || '');
  const [copiedCode, setCopiedCode] = useState(false);
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamFeedback, setTeamFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Novo Cargo / Edição de Cargo
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [roleFormName, setRoleFormName] = useState('');
  const [roleFormColor, setRoleFormColor] = useState('#6366f1');
  const [roleFormPerms, setRoleFormPerms] = useState<RolePermissions>({
    view_all_chats: false,
    manage_flows: false,
    send_broadcast: false,
    manage_tags: true,
    manage_members: false,
    manage_whatsapp: false,
    view_metrics: false
  });
  const [savingRole, setSavingRole] = useState(false);

  // Setores
  const [newSectorName, setNewSectorName] = useState('');
  const [savingSector, setSavingSector] = useState(false);

  // ================= ESTADO: TAGS =================
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState('#10b981');
  const [savingTag, setSavingTag] = useState(false);

  // ================= ESTADO: DISPAROS E GRUPOS =================
  const [flowsList, setFlowsList] = useState<any[]>([]);
  const [groupsList, setGroupsList] = useState<any[]>([]);
  const [selectedFlowId, setSelectedFlowId] = useState('');
  const [targetType, setTargetType] = useState<'all' | 'tag' | 'group'>('all');
  const [selectedTargetTagId, setSelectedTargetTagId] = useState('');
  const [selectedTargetGroupId, setSelectedTargetGroupId] = useState('');
  const [delaySeconds, setDelaySeconds] = useState(5);
  const [broadcasting, setBroadcasting] = useState(false);
  const [broadcastMsg, setBroadcastMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [newGroupName, setNewGroupName] = useState('');
  const [selectedGroupForMembers, setSelectedGroupForMembers] = useState('');
  const [groupMemberLeadIds, setGroupMemberLeadIds] = useState<string[]>([]);

  // ================= ESTADO: WHATSAPP =================
  const [qrBase64, setQrBase64] = useState<string | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrError, setQrError] = useState('');
  const [syncingGroups, setSyncingGroups] = useState(false);

  useEffect(() => {
    if (company?.invite_code) setInviteCode(company.invite_code);
  }, [company?.invite_code]);

  // Carregar Equipe e Cargos
  const loadTeamAndRoles = useCallback(async () => {
    if (!accessToken || !company?.id) return;
    setTeamLoading(true);
    try {
      const res = await fetch(`${backendUrl}/company/team`, {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const data = await res.json();
      if (res.ok) {
        setTeamMembers(data.members || []);
        setCompanyRoles(data.roles || []);
        if (data.company?.invite_code) {
          setInviteCode(data.company.invite_code);
        }
      }
    } catch {
      // ignora falha transitória
    } finally {
      setTeamLoading(false);
    }
  }, [accessToken, backendUrl, company?.id]);

  // Carregar Fluxos e Grupos da empresa
  const loadBroadcastAssets = useCallback(async () => {
    if (!company?.id) return;
    const [{ data: flows }, { data: groups }] = await Promise.all([
      supabase
        .from('flows')
        .select('*')
        .eq('company_id', company.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('contact_groups')
        .select('*')
        .eq('company_id', company.id)
        .order('created_at', { ascending: false })
    ]);
    setFlowsList(flows || []);
    setGroupsList(groups || []);
  }, [supabase, company?.id]);

  useEffect(() => {
    if (activeTab === 'admin') {
      loadTeamAndRoles();
    } else if (activeTab === 'broadcast') {
      loadBroadcastAssets();
    } else if (activeTab === 'whatsapp' && !whatsappConnected) {
      fetchQrCode();
    }
  }, [activeTab, loadTeamAndRoles, loadBroadcastAssets, whatsappConnected]);

  // Carregar membros de um grupo de contatos selecionado
  useEffect(() => {
    if (!selectedGroupForMembers) {
      setGroupMemberLeadIds([]);
      return;
    }
    supabase
      .from('contact_group_members')
      .select('lead_id')
      .eq('group_id', selectedGroupForMembers)
      .then(({ data }: any) => {
        setGroupMemberLeadIds((data || []).map((m: any) => m.lead_id));
      });
  }, [selectedGroupForMembers, supabase]);

  const handleCopyInvite = () => {
    if (!inviteCode) return;
    navigator.clipboard.writeText(inviteCode).catch(() => null);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2500);
  };

  const handleRegenerateInvite = async () => {
    if (!confirm('Gerar um novo código invalidará o código anterior para novos cadastros. Continuar?')) return;
    try {
      const res = await fetch(`${backendUrl}/company/regenerate-invite`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setInviteCode(data.invite_code);
      onRefreshAuth();
      setTeamFeedback({ type: 'ok', text: `Novo código gerado: ${data.invite_code}` });
    } catch (err: any) {
      setTeamFeedback({ type: 'err', text: err.message });
    }
  };

  const handleChangeMemberRole = async (memberId: string, roleId: string) => {
    setTeamFeedback(null);
    try {
      const res = await fetch(`${backendUrl}/company/members/${memberId}/role`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ roleId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await loadTeamAndRoles();
      onRefreshData();
      onRefreshAuth();
      setTeamFeedback({ type: 'ok', text: 'Cargo do membro atualizado com sucesso!' });
    } catch (err: any) {
      setTeamFeedback({ type: 'err', text: err.message });
    }
  };

  const handleRemoveMember = async (member: any) => {
    if (!confirm(`Remover "${member.full_name || member.email}" da empresa?`)) return;
    setTeamFeedback(null);
    try {
      const res = await fetch(`${backendUrl}/company/members/${member.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await loadTeamAndRoles();
      onRefreshData();
      setTeamFeedback({ type: 'ok', text: 'Membro removido da empresa.' });
    } catch (err: any) {
      setTeamFeedback({ type: 'err', text: err.message });
    }
  };

  const startEditRole = (role: any) => {
    setEditingRoleId(role.id);
    setRoleFormName(role.name);
    setRoleFormColor(role.color || '#6366f1');
    setRoleFormPerms({
      view_all_chats: Boolean(role.permissions?.view_all_chats),
      manage_flows: Boolean(role.permissions?.manage_flows),
      send_broadcast: Boolean(role.permissions?.send_broadcast),
      manage_tags: Boolean(role.permissions?.manage_tags),
      manage_members: Boolean(role.permissions?.manage_members),
      manage_whatsapp: Boolean(role.permissions?.manage_whatsapp),
      view_metrics: Boolean(role.permissions?.view_metrics)
    });
  };

  const resetRoleForm = () => {
    setEditingRoleId(null);
    setRoleFormName('');
    setRoleFormColor('#6366f1');
    setRoleFormPerms({
      view_all_chats: false,
      manage_flows: false,
      send_broadcast: false,
      manage_tags: true,
      manage_members: false,
      manage_whatsapp: false,
      view_metrics: false
    });
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleFormName.trim()) return;
    setSavingRole(true);
    setTeamFeedback(null);

    try {
      const url = editingRoleId
        ? `${backendUrl}/company/roles/${editingRoleId}`
        : `${backendUrl}/company/roles`;
      const method = editingRoleId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({
          name: roleFormName.trim(),
          color: roleFormColor,
          permissions: roleFormPerms
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      resetRoleForm();
      await loadTeamAndRoles();
      onRefreshAuth();
      setTeamFeedback({
        type: 'ok',
        text: editingRoleId ? 'Cargo atualizado!' : 'Novo cargo criado!'
      });
    } catch (err: any) {
      setTeamFeedback({ type: 'err', text: err.message });
    } finally {
      setSavingRole(false);
    }
  };

  const handleDeleteRole = async (role: any) => {
    if (!confirm(`Excluir o cargo "${role.name}"? Os membros nele voltarão para Vendedor.`)) return;
    try {
      const res = await fetch(`${backendUrl}/company/roles/${role.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await loadTeamAndRoles();
      setTeamFeedback({ type: 'ok', text: 'Cargo excluído.' });
    } catch (err: any) {
      setTeamFeedback({ type: 'err', text: err.message });
    }
  };

  // Setores
  const handleCreateSector = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSectorName.trim() || !company?.id) return;
    setSavingSector(true);
    await supabase.from('sectors').insert({
      name: newSectorName.trim(),
      company_id: company.id
    });
    setNewSectorName('');
    setSavingSector(false);
    onRefreshData();
  };

  const handleDeleteSector = async (sectorId: string) => {
    if (!confirm('Excluir este setor?')) return;
    await supabase.from('sectors').delete().eq('id', sectorId).eq('company_id', company.id);
    onRefreshData();
  };

  // ================= ABA 1: EQUIPE, CARGOS E SETORES =================
  if (activeTab === 'admin') {
    return (
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Cabeçalho + Convite */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Building2 size={20} className="text-emerald-600" />
              <h1 className="text-lg font-bold text-slate-900">
                Equipe, Cargos e Setores — {company?.name}
              </h1>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Convide vendedores com o código da empresa, altere cargos, configure permissões e gerencie setores.
            </p>
          </div>

          {canManageTeam && (
            <div className="flex items-center gap-2 bg-slate-900 text-white px-4 py-2.5 rounded-2xl">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                  Código de Convite
                </div>
                <div className="font-mono font-bold text-sm text-emerald-400 tracking-widest">
                  {inviteCode}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyInvite}
                className="ml-2 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1"
              >
                {copiedCode ? <Check size={14} /> : <Copy size={14} />}
                {copiedCode ? 'Copiado' : 'Copiar'}
              </button>
              <button
                type="button"
                onClick={handleRegenerateInvite}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
                title="Gerar novo código de convite"
              >
                <RefreshCw size={14} />
              </button>
            </div>
          )}
        </div>

        {teamFeedback && (
          <div
            className={`p-3.5 rounded-xl text-xs font-medium flex items-center gap-2 ${
              teamFeedback.type === 'ok'
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border border-rose-200 text-rose-800'
            }`}
          >
            {teamFeedback.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            {teamFeedback.text}
          </div>
        )}

        {/* Membros da Empresa */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <Users size={16} className="text-emerald-600" />
              Membros da Empresa ({teamMembers.length})
            </h2>
            {teamLoading && <Loader2 size={15} className="animate-spin text-slate-400" />}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-bold uppercase text-slate-400">
                  <th className="py-2.5 px-3">Nome</th>
                  <th className="py-2.5 px-3">E-mail</th>
                  <th className="py-2.5 px-3">Cargo Atual</th>
                  {canManageTeam && <th className="py-2.5 px-3 text-right">Ações</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {teamMembers.map((member) => {
                  const memberRole = companyRoles.find((r) => r.id === member.role_id);
                  const isFounder = member.id === company?.owner_id;
                  const isSelf = member.id === currentUser?.id;

                  return (
                    <tr key={member.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-3 font-semibold text-slate-800">
                        {member.full_name || 'Sem nome'}
                        {isSelf && (
                          <span className="ml-2 text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">
                            Você
                          </span>
                        )}
                        {isFounder && (
                          <span className="ml-1.5 text-[10px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-bold">
                            Fundador
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-500">{member.email || '—'}</td>
                      <td className="py-3 px-3">
                        {canManageTeam && !isFounder ? (
                          <select
                            value={member.role_id || ''}
                            onChange={(e) => handleChangeMemberRole(member.id, e.target.value)}
                            className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-emerald-500"
                          >
                            {companyRoles.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span
                            className="inline-block px-2.5 py-1 rounded-full text-[11px] font-bold text-white"
                            style={{ backgroundColor: memberRole?.color || '#10b981' }}
                          >
                            {memberRole?.name || member.role_name || 'Sócio'}
                          </span>
                        )}
                      </td>
                      {canManageTeam && (
                        <td className="py-3 px-3 text-right">
                          {!isFounder && !isSelf ? (
                            <button
                              type="button"
                              onClick={() => handleRemoveMember(member)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 font-semibold transition-colors"
                              title="Remover membro da empresa"
                            >
                              <UserMinus size={13} /> Remover
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Cargos & Permissões + Setores */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Lista de Cargos */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Shield size={16} className="text-indigo-600" />
                Cargos e Permissões
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {companyRoles.map((role) => (
                <div
                  key={role.id}
                  className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3 bg-slate-50/50"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="px-2.5 py-0.5 rounded-full text-xs font-bold text-white"
                        style={{ backgroundColor: role.color || '#6366f1' }}
                      >
                        {role.name}
                      </span>
                      {canManageTeam && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEditRole(role)}
                            className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600"
                            title="Editar cargo e permissões"
                          >
                            <Edit3 size={13} />
                          </button>
                          {!role.is_system && (
                            <button
                              type="button"
                              onClick={() => handleDeleteRole(role)}
                              className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-600"
                              title="Excluir cargo"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1">
                      {PERMISSION_LABELS.filter((p) => role.permissions?.[p.key]).map((p) => (
                        <span
                          key={p.key}
                          className="text-[10px] bg-white border border-slate-200 text-slate-600 px-2 py-0.5 rounded-md"
                        >
                          {p.label}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Formulário Criar / Editar Cargo */}
            {canManageTeam && (
              <form
                onSubmit={handleSaveRole}
                className="border-t border-slate-200 pt-5 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    {editingRoleId ? `Editando Cargo: ${roleFormName}` : 'Criar Novo Cargo'}
                  </h3>
                  {editingRoleId && (
                    <button
                      type="button"
                      onClick={resetRoleForm}
                      className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1"
                    >
                      <X size={13} /> Cancelar edição
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    required
                    value={roleFormName}
                    onChange={(e) => setRoleFormName(e.target.value)}
                    placeholder="Nome do cargo (ex: Supervisor, Pós-Venda)"
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-emerald-500"
                  />
                  <div className="flex items-center gap-1.5">
                    {COLOR_PRESETS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setRoleFormColor(c)}
                        className={`w-6 h-6 rounded-full border-2 ${
                          roleFormColor === c ? 'border-slate-900 scale-110' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {PERMISSION_LABELS.map((perm) => (
                    <label
                      key={perm.key}
                      className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(roleFormPerms[perm.key])}
                        onChange={(e) =>
                          setRoleFormPerms((prev) => ({
                            ...prev,
                            [perm.key]: e.target.checked
                          }))
                        }
                        className="mt-0.5 accent-emerald-600"
                      />
                      <div>
                        <div className="text-xs font-semibold text-slate-800">{perm.label}</div>
                        <div className="text-[10.5px] text-slate-500 leading-tight">
                          {perm.description}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={savingRole}
                  className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Save size={14} />
                  {editingRoleId ? 'Salvar Alterações do Cargo' : 'Criar Cargo'}
                </button>
              </form>
            )}
          </div>

          {/* Setores da Empresa */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <h2 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <KeyRound size={16} className="text-amber-600" />
              Setores de Atendimento
            </h2>

            {canManageTeam && (
              <form onSubmit={handleCreateSector} className="flex gap-2">
                <input
                  type="text"
                  value={newSectorName}
                  onChange={(e) => setNewSectorName(e.target.value)}
                  placeholder="Novo setor (ex: Suporte)"
                  className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  disabled={savingSector}
                  className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold"
                >
                  <Plus size={15} />
                </button>
              </form>
            )}

            <div className="space-y-2">
              {sectors.map((sec) => (
                <div
                  key={sec.id}
                  className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                >
                  <span className="font-semibold text-slate-800">{sec.name}</span>
                  {canManageTeam && sectors.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteSector(sec.id)}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ================= ABA 2: TAGS DA EMPRESA =================
  if (activeTab === 'tags') {
    const handleCreateTag = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!newTagName.trim() || !company?.id) return;
      setSavingTag(true);
      await supabase.from('tags').insert({
        name: newTagName.trim(),
        color: newTagColor,
        company_id: company.id
      });
      setNewTagName('');
      setSavingTag(false);
      onRefreshData();
    };

    const handleDeleteTag = async (tagId: string) => {
      if (!confirm('Excluir esta tag?')) return;
      await supabase.from('lead_tags').delete().eq('tag_id', tagId);
      await supabase.from('tags').delete().eq('id', tagId).eq('company_id', company.id);
      onRefreshData();
    };

    return (
      <div className="max-w-3xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-6">
        <div>
          <h1 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Tag size={18} className="text-emerald-600" />
            Tags de Classificação — {company?.name}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Organize clientes por etapa de venda, interesse ou status do atendimento.
          </p>
        </div>

        <form onSubmit={handleCreateTag} className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            required
            value={newTagName}
            onChange={(e) => setNewTagName(e.target.value)}
            placeholder="Nome da tag (ex: Orçamento Enviado)"
            className="flex-1 min-w-[200px] bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:border-emerald-500"
          />
          <div className="flex items-center gap-1.5">
            {COLOR_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setNewTagColor(c)}
                className={`w-6 h-6 rounded-full border-2 ${
                  newTagColor === c ? 'border-slate-900 scale-110' : 'border-transparent'
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          <button
            type="submit"
            disabled={savingTag}
            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5"
          >
            <Plus size={15} /> Criar Tag
          </button>
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {tags.map((tag) => (
            <div
              key={tag.id}
              className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70"
            >
              <span className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: tag.color || '#10b981' }}
                />
                {tag.name}
              </span>
              <button
                type="button"
                onClick={() => handleDeleteTag(tag.id)}
                className="text-slate-400 hover:text-rose-600"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {tags.length === 0 && (
            <p className="text-xs text-slate-400 col-span-full">Nenhuma tag criada ainda.</p>
          )}
        </div>
      </div>
    );
  }

  // ================= ABA 3: ENVIAR FLUXOS EM MASSA =================
  if (activeTab === 'broadcast') {
    const handleSendBroadcast = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!selectedFlowId) return;
      setBroadcasting(true);
      setBroadcastMsg(null);

      try {
        const res = await fetch(`${backendUrl}/broadcast-flow`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`
          },
          body: JSON.stringify({
            flowId: selectedFlowId,
            targetType,
            tagId: selectedTargetTagId,
            groupId: selectedTargetGroupId,
            delaySeconds
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao disparar fluxo.');
        setBroadcastMsg({
          type: 'ok',
          text: `Disparo iniciado para ${data.total} contato(s)!`
        });
      } catch (err: any) {
        setBroadcastMsg({ type: 'err', text: err.message });
      } finally {
        setBroadcasting(false);
      }
    };

    const handleCreateGroup = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!newGroupName.trim() || !company?.id) return;
      await supabase.from('contact_groups').insert({
        name: newGroupName.trim(),
        company_id: company.id
      });
      setNewGroupName('');
      loadBroadcastAssets();
    };

    const toggleLeadInGroup = async (leadId: string) => {
      if (!selectedGroupForMembers) return;
      if (groupMemberLeadIds.includes(leadId)) {
        await supabase
          .from('contact_group_members')
          .delete()
          .eq('group_id', selectedGroupForMembers)
          .eq('lead_id', leadId);
        setGroupMemberLeadIds((prev) => prev.filter((id) => id !== leadId));
      } else {
        await supabase.from('contact_group_members').insert({
          group_id: selectedGroupForMembers,
          lead_id: leadId
        });
        setGroupMemberLeadIds((prev) => [...prev, leadId]);
      }
    };

    const individualLeads = leads.filter((l) => !String(l.phone || '').endsWith('@g.us'));

    return (
      <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <h1 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Send size={18} className="text-emerald-600" />
            Disparar Fluxo em Massa
          </h1>

          {broadcastMsg && (
            <div
              className={`p-3 rounded-xl text-xs font-medium ${
                broadcastMsg.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border border-rose-200'
              }`}
            >
              {broadcastMsg.text}
            </div>
          )}

          <form onSubmit={handleSendBroadcast} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Escolha o Fluxo
              </label>
              <select
                required
                value={selectedFlowId}
                onChange={(e) => setSelectedFlowId(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs"
              >
                <option value="">Selecione um fluxo...</option>
                {flowsList.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Público-alvo
              </label>
              <select
                value={targetType}
                onChange={(e) => setTargetType(e.target.value as any)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs"
              >
                <option value="all">Todos os clientes da empresa ({individualLeads.length})</option>
                <option value="tag">Clientes com uma Tag específica</option>
                <option value="group">Lista / Grupo de Contatos</option>
              </select>
            </div>

            {targetType === 'tag' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Tag</label>
                <select
                  required
                  value={selectedTargetTagId}
                  onChange={(e) => setSelectedTargetTagId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs"
                >
                  <option value="">Selecione a tag...</option>
                  {tags.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {targetType === 'group' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Lista</label>
                <select
                  required
                  value={selectedTargetGroupId}
                  onChange={(e) => setSelectedTargetGroupId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs"
                >
                  <option value="">Selecione a lista...</option>
                  {groupsList.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Intervalo entre envios (segundos)
              </label>
              <input
                type="number"
                min={1}
                max={120}
                value={delaySeconds}
                onChange={(e) => setDelaySeconds(Number(e.target.value))}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={broadcasting}
              className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-2"
            >
              {broadcasting ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
              Iniciar Disparo
            </button>
          </form>
        </div>

        {/* Listas de Contatos */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <FolderPlus size={18} className="text-indigo-600" />
            Listas de Transmissão
          </h2>

          <form onSubmit={handleCreateGroup} className="flex gap-2">
            <input
              type="text"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="Nome da nova lista..."
              className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
            >
              Criar
            </button>
          </form>

          <select
            value={selectedGroupForMembers}
            onChange={(e) => setSelectedGroupForMembers(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs"
          >
            <option value="">Selecione uma lista para editar contatos...</option>
            {groupsList.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          {selectedGroupForMembers && (
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {individualLeads.map((lead) => {
                const checked = groupMemberLeadIds.includes(lead.id);
                return (
                  <label
                    key={lead.id}
                    className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                  >
                    <span className="font-medium text-slate-800">
                      {lead.name || lead.phone}
                    </span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleLeadInGroup(lead.id)}
                      className="accent-emerald-600"
                    />
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ================= ABA 4: CONECTAR WHATSAPP DA EMPRESA =================
  async function fetchQrCode() {
    if (!accessToken) return;
    setQrLoading(true);
    setQrError('');
    try {
      const res = await fetch(`${backendUrl}/qrcode`, {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const data = await res.json();
      if (data.connected) {
        setQrBase64(null);
        onRefreshWhatsapp();
      } else if (data.base64) {
        setQrBase64(data.base64);
      } else {
        setQrError(data.error || 'Não foi possível gerar o QR Code agora.');
      }
    } catch (err: any) {
      setQrError(err.message || 'Erro de conexão com o servidor.');
    } finally {
      setQrLoading(false);
    }
  }

  const handleDisconnectWhatsapp = async () => {
    if (!confirm('Desconectar o WhatsApp desta empresa? As conversas atuais serão limpas.')) return;
    setQrLoading(true);
    try {
      await fetch(`${backendUrl}/disconnect`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      setQrBase64(null);
      onRefreshWhatsapp();
      onRefreshData();
    } finally {
      setQrLoading(false);
    }
  };

  const handleSyncGroups = async () => {
    setSyncingGroups(true);
    try {
      await fetch(`${backendUrl}/sync-groups`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      onRefreshData();
    } finally {
      setSyncingGroups(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto bg-white rounded-2xl border border-slate-200 p-8 shadow-xs text-center space-y-5">
      <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
        <QrCode size={28} />
      </div>

      <div>
        <h1 className="text-lg font-bold text-slate-900">
          WhatsApp da Empresa — {company?.name}
        </h1>
        <p className="text-xs text-slate-500 mt-1">
          Cada empresa possui sua própria conexão isolada (Instância: <code>{company?.instance_name}</code>).
        </p>
      </div>

      {whatsappConnected ? (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-center gap-2 text-sm font-bold">
            <Wifi size={18} /> WhatsApp Conectado e Ativo
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleSyncGroups}
              disabled={syncingGroups}
              className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-2"
            >
              <RefreshCw size={14} className={syncingGroups ? 'animate-spin' : ''} />
              Sincronizar Grupos Não Silenciados
            </button>

            <button
              type="button"
              onClick={handleDisconnectWhatsapp}
              disabled={qrLoading}
              className="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center gap-2"
            >
              <WifiOff size={14} /> Desconectar WhatsApp
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {qrError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              {qrError}
            </div>
          )}

          {qrBase64 ? (
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 inline-block">
              <img src={qrBase64} alt="QR Code WhatsApp" className="w-60 h-60 mx-auto" />
            </div>
          ) : (
            <div className="py-10 text-xs text-slate-400">
              {qrLoading ? 'Gerando QR Code...' : 'Clique abaixo para gerar o QR Code'}
            </div>
          )}

          <div>
            <button
              type="button"
              onClick={fetchQrCode}
              disabled={qrLoading}
              className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-2"
            >
              {qrLoading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              Atualizar QR Code
            </button>
          </div>
        </div>
      )}
    </div>
  );
}