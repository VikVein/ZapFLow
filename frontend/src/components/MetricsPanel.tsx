'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Bot,
  CheckCircle2,
  Clock,
  Filter,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Users,
  Zap
} from 'lucide-react';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key'
);

interface MetricsPanelProps {
  flows?: any[];
  leads?: any[];
  messages?: any[];
  logs?: any[];
  flowLogs?: any[];
  profiles?: any[];
  sectors?: any[];
  tags?: any[];
  company?: any;
  companyId?: string;
  onRefreshData?: () => Promise<void> | void;
}

export default function MetricsPanel({
  flows = [],
  leads = [],
  messages = [],
  logs,
  flowLogs,
  profiles = [],
  sectors = [],
  tags = [],
  company,
  companyId,
  onRefreshData
}: MetricsPanelProps) {
  const [fetchedLogs, setFetchedLogs] = useState<any[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedFlowId, setSelectedFlowId] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');

  const safeFlows = useMemo(() => (Array.isArray(flows) ? flows : []), [flows]);
  const safeLeads = useMemo(() => (Array.isArray(leads) ? leads : []), [leads]);
  const safeMessages = useMemo(() => (Array.isArray(messages) ? messages : []), [messages]);
  const safeProfiles = useMemo(() => (Array.isArray(profiles) ? profiles : []), [profiles]);
  const safeSectors = useMemo(() => (Array.isArray(sectors) ? sectors : []), [sectors]);
  const safeTags = useMemo(() => (Array.isArray(tags) ? tags : []), [tags]);

  const propLogs = useMemo(() => {
    if (Array.isArray(flowLogs)) return flowLogs;
    if (Array.isArray(logs)) return logs;
    return [];
  }, [flowLogs, logs]);

  const resolvedCompanyId = company?.id || companyId || safeFlows[0]?.company_id || safeLeads[0]?.company_id || '';

  const loadFlowLogs = async () => {
    if (!resolvedCompanyId) return;
    setLoadingLogs(true);
    try {
      const { data, error } = await supabase
        .from('flow_logs')
        .select('*')
        .eq('company_id', resolvedCompanyId)
        .order('created_at', { ascending: false })
        .limit(200);

      if (!error && Array.isArray(data)) {
        setFetchedLogs(data);
      }
    } catch {
      // mantém fallback sem quebrar a tela
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    if (propLogs.length === 0 && resolvedCompanyId) {
      loadFlowLogs();
    }
  }, [propLogs.length, resolvedCompanyId]);

  const safeLogs = propLogs.length > 0 ? propLogs : fetchedLogs;

  const getFlowLabel = (flowId: string) => {
    const found = safeFlows.find((f: any) => f?.id === flowId);
    return found?.name || 'Fluxo';
  };

  const getLeadLabel = (leadId: string) => {
    const found = safeLeads.find((l: any) => l?.id === leadId);
    if (!found) return 'Contato';
    return found.name || found.phone || 'Contato';
  };

  const renderStatusBadge = (status: string) => {
    const normalized = String(status || '').toLowerCase();

    if (normalized === 'completed') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Concluído
        </span>
      );
    }

    if (normalized === 'waiting_reply') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-400">
          <Clock className="h-3.5 w-3.5" />
          Aguardando Resposta
        </span>
      );
    }

    if (normalized === 'followup_sent') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-purple-500/30 bg-purple-500/10 px-2.5 py-0.5 text-xs font-medium text-purple-400">
          <Send className="h-3.5 w-3.5" />
          Follow-up Enviado
        </span>
      );
    }

    if (normalized === 'started') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-xs font-medium text-sky-400">
          <Zap className="h-3.5 w-3.5" />
          Iniciado
        </span>
      );
    }

    if (normalized === 'error' || normalized === 'failed') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-0.5 text-xs font-medium text-rose-400">
          <AlertCircle className="h-3.5 w-3.5" />
          Falha
        </span>
      );
    }

    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-slate-300">
        {status || 'Registrado'}
      </span>
    );
  };

  const renderTriggerSource = (source: string) => {
    const map: Record<string, string> = {
      welcome: 'Boas-vindas',
      keyword: 'Palavra-chave',
      broadcast: 'Disparo em Massa',
      chat_manual: 'Envio Manual no Chat',
      followup: 'Follow-up Automático',
      subflow: 'Subfluxo',
      reply: 'Resposta do Lead',
      auto: 'Automático'
    };
    return map[String(source || '').toLowerCase()] || source || 'Automático';
  };

  const individualLeads = useMemo(
    () => safeLeads.filter((l: any) => !String(l?.phone || '').endsWith('@g.us')),
    [safeLeads]
  );

  const activeBotLeadsCount = useMemo(
    () => individualLeads.filter((l: any) => !l?.bot_paused).length,
    [individualLeads]
  );

  const activeFlowsCount = useMemo(
    () => safeFlows.filter((f: any) => Boolean(f?.is_active)).length,
    [safeFlows]
  );

  const messageStats = useMemo(() => {
    let incoming = 0;
    let bot = 0;
    let human = 0;

    for (const m of safeMessages) {
      if (m?.sender_type === 'lead') incoming++;
      else if (m?.sender_type === 'bot') bot++;
      else if (m?.sender_type === 'user') human++;
    }

    return { total: safeMessages.length, incoming, bot, human };
  }, [safeMessages]);

  const completedLogsCount = useMemo(
    () => safeLogs.filter((l: any) => l?.status === 'completed').length,
    [safeLogs]
  );

  const filteredLogs = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();

    return safeLogs.filter((log: any) => {
      if (selectedFlowId !== 'all' && log?.flow_id !== selectedFlowId) {
        return false;
      }

      if (selectedStatus !== 'all' && log?.status !== selectedStatus) {
        return false;
      }

      if (!query) return true;

      const flowName = getFlowLabel(log?.flow_id).toLowerCase();
      const leadName = getLeadLabel(log?.lead_id).toLowerCase();
      const details = String(log?.details || '').toLowerCase();

      return flowName.includes(query) || leadName.includes(query) || details.includes(query);
    });
  }, [safeLogs, searchTerm, selectedFlowId, selectedStatus, safeFlows, safeLeads]);

  const flowBreakdown = useMemo(() => {
    return safeFlows.map((flow: any) => {
      const logsForFlow = safeLogs.filter((l: any) => l?.flow_id === flow?.id);
      const started = logsForFlow.filter((l: any) => l?.status === 'started').length;
      const completed = logsForFlow.filter((l: any) => l?.status === 'completed').length;
      const waiting = logsForFlow.filter((l: any) => l?.status === 'waiting_reply').length;

      return {
        id: flow?.id,
        name: flow?.name || 'Fluxo sem nome',
        isActive: Boolean(flow?.is_active),
        started,
        completed,
        waiting,
        totalEvents: logsForFlow.length
      };
    });
  }, [safeFlows, safeLogs]);

  const handleRefresh = async () => {
    await Promise.all([
      loadFlowLogs(),
      onRefreshData ? Promise.resolve(onRefreshData()) : Promise.resolve()
    ]);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 p-6 text-slate-100">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Cabeçalho */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-2.5 text-2xl font-bold text-white">
              <BarChart3 className="h-6 w-6 text-emerald-400" />
              Métricas e Logs de Automação
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Acompanhe o desempenho dos atendimentos, disparos e execuções dos fluxos em tempo real.
            </p>
          </div>

          <button
            onClick={handleRefresh}
            disabled={loadingLogs}
            className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-800 bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:border-emerald-500/40 hover:bg-slate-800 disabled:opacity-50 sm:self-auto"
          >
            <RefreshCw className={`h-4 w-4 text-emerald-400 ${loadingLogs ? 'animate-spin' : ''}`} />
            {loadingLogs ? 'Atualizando...' : 'Atualizar Dados'}
          </button>
        </div>

        {/* Cards de KPIs */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Contatos (Leads)
              </span>
              <div className="rounded-lg bg-emerald-500/10 p-2 text-emerald-400">
                <Users className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 text-3xl font-bold text-white">{individualLeads.length}</div>
            <p className="mt-1.5 text-xs text-slate-400">
              <span className="font-medium text-emerald-400">{activeBotLeadsCount}</span> com robô ativo
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Mensagens Trocadas
              </span>
              <div className="rounded-lg bg-sky-500/10 p-2 text-sky-400">
                <MessageSquare className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 text-3xl font-bold text-white">{messageStats.total}</div>
            <p className="mt-1.5 text-xs text-slate-400">
              {messageStats.incoming} recebidas · {messageStats.bot} robô · {messageStats.human} equipe
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Fluxos Ativos
              </span>
              <div className="rounded-lg bg-indigo-500/10 p-2 text-indigo-400">
                <Bot className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 text-3xl font-bold text-white">
              {activeFlowsCount}
              <span className="text-base font-normal text-slate-500"> / {safeFlows.length}</span>
            </div>
            <p className="mt-1.5 text-xs text-slate-400">
              {safeSectors.length} setor(es) · {safeTags.length} tag(s) · {safeProfiles.length} membro(s)
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Execuções de Fluxo
              </span>
              <div className="rounded-lg bg-amber-500/10 p-2 text-amber-400">
                <Activity className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 text-3xl font-bold text-white">{safeLogs.length}</div>
            <p className="mt-1.5 text-xs text-slate-400">
              <span className="font-medium text-emerald-400">{completedLogsCount}</span> finalizações registradas
            </p>
          </div>
        </div>

        {/* Desempenho por Fluxo */}
        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
          <h2 className="text-base font-semibold text-white">Resumo por Fluxo</h2>
          {flowBreakdown.length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">Nenhum fluxo cadastrado nesta empresa ainda.</p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {flowBreakdown.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-slate-100">{item.name}</span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        item.isActive
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {item.isActive ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
                    <span>Iniciados: {item.started}</span>
                    <span>Aguardando: {item.waiting}</span>
                    <span className="text-emerald-400">Concluídos: {item.completed}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Tabela de Logs de Execução */}
        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
            <h2 className="text-base font-semibold text-white">Histórico de Execuções (Logs)</h2>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar contato, fluxo ou detalhe..."
                  className="rounded-xl border border-slate-800 bg-slate-950 py-2 pl-9 pr-3 text-xs text-slate-200 placeholder-slate-500 focus:border-emerald-500/50 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs text-slate-300">
                <Filter className="h-3.5 w-3.5 text-slate-500" />
                <select
                  value={selectedFlowId}
                  onChange={(e) => setSelectedFlowId(e.target.value)}
                  className="bg-transparent text-slate-200 focus:outline-none"
                >
                  <option value="all" className="bg-slate-900">
                    Todos os fluxos
                  </option>
                  {safeFlows.map((f: any) => (
                    <option key={f.id} value={f.id} className="bg-slate-900">
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>

              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-emerald-500/50 focus:outline-none"
              >
                <option value="all" className="bg-slate-900">
                  Todos os status
                </option>
                <option value="started" className="bg-slate-900">
                  Iniciado
                </option>
                <option value="waiting_reply" className="bg-slate-900">
                  Aguardando Resposta
                </option>
                <option value="followup_sent" className="bg-slate-900">
                  Follow-up Enviado
                </option>
                <option value="completed" className="bg-slate-900">
                  Concluído
                </option>
              </select>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            {filteredLogs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 py-10 text-center text-sm text-slate-400">
                Nenhum registro encontrado para os filtros atuais.
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-800 text-xs uppercase tracking-wider text-slate-400">
                    <th className="px-3 py-3 font-medium">Data / Hora</th>
                    <th className="px-3 py-3 font-medium">Contato</th>
                    <th className="px-3 py-3 font-medium">Fluxo</th>
                    <th className="px-3 py-3 font-medium">Gatilho</th>
                    <th className="px-3 py-3 font-medium">Status</th>
                    <th className="px-3 py-3 font-medium">Detalhes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredLogs.slice(0, 100).map((log: any, index: number) => (
                    <tr key={log?.id || index} className="transition hover:bg-slate-950/60">
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-400">
                        {log?.created_at
                          ? new Date(log.created_at).toLocaleString('pt-BR', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit'
                            })
                          : '-'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-medium text-slate-200">
                        {getLeadLabel(log?.lead_id)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-slate-300">
                        {getFlowLabel(log?.flow_id)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-400">
                        {renderTriggerSource(log?.trigger_source)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        {renderStatusBadge(log?.status)}
                      </td>
                      <td className="max-w-xs truncate px-3 py-3 text-xs text-slate-400">
                        {log?.details || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}