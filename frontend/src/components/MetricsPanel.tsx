'use client';
import React, { useState, useEffect, useCallback } from 'react';
import {
  BarChart3,
  Users,
  Workflow,
  PauseCircle,
  CheckCircle2,
  Clock,
  RefreshCw,
  Activity,
  Tag
} from 'lucide-react';

interface MetricsPanelProps {
  supabase: any;
  leads: any[];
  flows: any[];
  tags: any[];
  leadTags: any[];
}

export default function MetricsPanel({
  supabase,
  leads,
  flows,
  tags,
  leadTags
}: MetricsPanelProps) {
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await supabase
        .from('flow_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(60);
      setLogs(data || []);
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const activeFlowsCount = flows.filter((f) => f.is_active && !f.is_subflow).length;
  const pausedLeadsCount = leads.filter((l) => l.bot_paused).length;
  const waitingReplyCount = leads.filter((l) => Boolean(l.flow_state?.waitingNodeId)).length;
  const completedLogsCount = logs.filter((l) => l.status === 'completed').length;

  const getLeadLabel = (leadId: string) => {
    const found = leads.find((l) => l.id === leadId);
    if (!found) return 'Contato removido';
    return found.name && found.name !== found.phone ? `${found.name} (${found.phone})` : found.phone;
  };

  const getFlowLabel = (flowId: string) => {
    const found = flows.find((f) => f.id === flowId);
    return found?.name || 'Fluxo';
  };

  const renderStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 size={11} /> Concluído
          </span>
        );
      case 'waiting_reply':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-cyan-50 text-cyan-700 border border-cyan-200">
            <Clock size={11} /> Aguardando Resposta
          </span>
        );
      case 'followup_sent':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
            <Clock size={11} /> Follow-up Enviado
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
            <Activity size={11} /> Iniciado
          </span>
        );
    }
  };

  const tagRanking = tags
    .map((t) => ({
      ...t,
      count: leadTags.filter((lt) => lt.tag_id === t.id).length
    }))
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  return (
    <div className="space-y-5 h-[calc(100vh-3rem)] overflow-y-auto pr-1">
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-[0_2px_12px_rgba(15,23,42,0.04)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center">
            <BarChart3 size={20} />
          </div>
          <div>
            <h1 className="font-display font-bold text-slate-900 text-lg leading-tight">
              Métricas e Histórico de Execuções
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Acompanhe o desempenho dos fluxos, respostas pendentes e atendimentos assumidos pela equipe.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadLogs}
          disabled={loading}
          className="bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Atualizar Dados
        </button>
      </div>

      {/* Cards de Indicadores */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Total de Contatos</span>
            <Users size={16} className="text-blue-600" />
          </div>
          <div className="mt-2 font-display font-extrabold text-2xl text-slate-900">
            {leads.length}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {waitingReplyCount} aguardando resposta no fluxo
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Fluxos Ativos</span>
            <Workflow size={16} className="text-emerald-600" />
          </div>
          <div className="mt-2 font-display font-extrabold text-2xl text-slate-900">
            {activeFlowsCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            De {flows.length} fluxo(s) cadastrado(s)
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Fluxos Concluídos</span>
            <CheckCircle2 size={16} className="text-indigo-600" />
          </div>
          <div className="mt-2 font-display font-extrabold text-2xl text-slate-900">
            {completedLogsCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Baseado nas últimas {logs.length} execuções
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Em Atendimento Humano</span>
            <PauseCircle size={16} className="text-amber-600" />
          </div>
          <div className="mt-2 font-display font-extrabold text-2xl text-slate-900">
            {pausedLeadsCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Robô pausado automaticamente após resposta humana
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Tabela de Histórico de Execuções */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
          <h2 className="font-display font-bold text-slate-900 text-sm mb-3">
            Últimas Execuções de Fluxos
          </h2>

          {logs.length === 0 ? (
            <div className="text-center py-10 text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
              Nenhuma execução registrada ainda. Dispare ou acione um fluxo para ver o histórico aqui.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-2.5 pr-3">Contato</th>
                    <th className="py-2.5 px-3">Fluxo</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Detalhes</th>
                    <th className="py-2.5 pl-3 text-right">Horário</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {logs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pr-3 font-medium text-slate-800 whitespace-nowrap">
                        {getLeadLabel(log.lead_id)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                        {getFlowLabel(log.flow_id)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {renderStatusBadge(log.status)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 max-w-xs truncate">
                        {log.details || '-'}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono-tech text-[11px] text-slate-400 whitespace-nowrap">
                        {new Date(log.created_at).toLocaleTimeString('pt-BR', {
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Ranking de Tags / Respostas Capturadas */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
          <h2 className="font-display font-bold text-slate-900 text-sm mb-3 flex items-center gap-2">
            <Tag size={15} className="text-pink-600" />
            Tags Mais Aplicadas
          </h2>

          {tagRanking.length === 0 ? (
            <div className="text-center py-10 text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
              Nenhuma tag aplicada aos contatos ainda.
            </div>
          ) : (
            <div className="space-y-3">
              {tagRanking.map((t) => {
                const pct = leads.length > 0 ? Math.round((t.count / leads.length) * 100) : 0;
                return (
                  <div key={t.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700 truncate">{t.name}</span>
                      <span className="font-mono-tech text-[11px] text-slate-500">
                        {t.count} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.max(pct, 6)}%`,
                          backgroundColor: t.color || '#10b981'
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}