'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Building2,
  Check,
  ChevronsUpDown,
  KeyRound,
  Loader2,
  Plus,
  Sparkles,
  X
} from 'lucide-react';

interface CompanySwitcherProps {
  currentCompany: any;
  whatsappConnected: boolean;
  accessToken: string;
  backendUrl: string;
  onCompanyChanged: () => Promise<void> | void;
}

export default function CompanySwitcher({
  currentCompany,
  whatsappConnected,
  accessToken,
  backendUrl,
  onCompanyChanged
}: CompanySwitcherProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [companies, setCompanies] = useState<any[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [switchingId, setSwitchingId] = useState<string>('');

  const [modalMode, setModalMode] = useState<'create' | 'join' | null>(null);
  const [companyNameInput, setCompanyNameInput] = useState('');
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const containerRef = useRef<HTMLDivElement | null>(null);

  const fetchMyCompanies = useCallback(async () => {
    if (!accessToken) return;
    setLoadingList(true);
    try {
      const res = await fetch(`${backendUrl}/companies/my`, {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.companies)) {
        setCompanies(data.companies);
      }
    } catch {
      // ignora falha silenciosa
    } finally {
      setLoadingList(false);
    }
  }, [accessToken, backendUrl]);

  useEffect(() => {
    fetchMyCompanies();
  }, [fetchMyCompanies, currentCompany?.id]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSwitch = async (targetCompanyId: string) => {
    if (!targetCompanyId || targetCompanyId === currentCompany?.id || switchingId) {
      setMenuOpen(false);
      return;
    }

    setSwitchingId(targetCompanyId);
    try {
      const res = await fetch(`${backendUrl}/company/switch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ companyId: targetCompanyId })
      });

      if (res.ok) {
        setMenuOpen(false);
        await onCompanyChanged();
      }
    } finally {
      setSwitchingId('');
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyNameInput.trim() || submitting) return;
    setError('');
    setSubmitting(true);

    try {
      const res = await fetch(`${backendUrl}/company/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ companyName: companyNameInput.trim() })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao criar empresa.');

      setCompanyNameInput('');
      setModalMode(null);
      await onCompanyChanged();
      await fetchMyCompanies();
    } catch (err: any) {
      setError(err.message || 'Falha ao criar empresa.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCodeInput.trim() || submitting) return;
    setError('');
    setSubmitting(true);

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
      if (!res.ok) throw new Error(data.error || 'Código de convite inválido.');

      setInviteCodeInput('');
      setModalMode(null);
      await onCompanyChanged();
      await fetchMyCompanies();
    } catch (err: any) {
      setError(err.message || 'Não foi possível entrar na empresa.');
    } finally {
      setSubmitting(false);
    }
  };

  const displayList =
    companies.length > 0
      ? companies
      : currentCompany
      ? [{ ...currentCompany, role_name: 'Atual' }]
      : [];

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !menuOpen;
          setMenuOpen(next);
          if (next) fetchMyCompanies();
        }}
        title="Trocar ou adicionar empresa"
        className="w-full flex items-center justify-between gap-2 rounded-xl border border-transparent hover:border-slate-800 hover:bg-slate-900/90 p-1.5 transition-all text-left"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-500 text-slate-950 font-black text-base flex items-center justify-center shrink-0">
            {(currentCompany?.name || 'Z').charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="text-white font-bold text-sm leading-tight truncate">
              {currentCompany?.name}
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

        <ChevronsUpDown className="h-4 w-4 text-slate-400 shrink-0" />
      </button>

      {menuOpen && (
        <div className="absolute left-0 right-0 top-full mt-2 z-40 rounded-2xl border border-slate-800 bg-[#0f172a] p-2 shadow-2xl">
          <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between">
            <span>Minhas Empresas</span>
            {loadingList && <Loader2 className="h-3 w-3 animate-spin text-emerald-400" />}
          </div>

          <div className="max-h-48 overflow-y-auto space-y-1 my-1">
            {displayList.map((item) => {
              const isCurrent = item.id === currentCompany?.id;
              const isSwitching = switchingId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={Boolean(switchingId)}
                  onClick={() => handleSwitch(item.id)}
                  className={`w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition ${
                    isCurrent
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'text-slate-200 hover:bg-slate-800/80 border border-transparent'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{item.name}</div>
                    <div className="text-[10px] text-slate-400 truncate">{item.role_name}</div>
                  </div>
                  {isSwitching ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400 shrink-0" />
                  ) : isCurrent ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="border-t border-slate-800 pt-1.5 mt-1.5 space-y-1">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setError('');
                setModalMode('create');
              }}
              className="w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-emerald-400 hover:bg-emerald-500/10 transition"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Criar Nova Empresa</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setError('');
                setModalMode('join');
              }}
              className="w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-sky-400 hover:bg-sky-500/10 transition"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Entrar com Código</span>
            </button>
          </div>
        </div>
      )}

      {modalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0f172a] p-6 text-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div className="flex items-center gap-2.5">
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                    modalMode === 'create'
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : 'bg-sky-500/15 text-sky-400'
                  }`}
                >
                  {modalMode === 'create' ? (
                    <Building2 className="h-5 w-5" />
                  ) : (
                    <KeyRound className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">
                    {modalMode === 'create' ? 'Criar Nova Empresa' : 'Entrar em Outra Empresa'}
                  </h2>
                  <p className="text-xs text-slate-400">
                    {modalMode === 'create'
                      ? 'Cada empresa tem seu próprio WhatsApp, fluxos e equipe'
                      : 'Informe o código de convite fornecido pelo sócio'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={() => setModalMode(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {error && (
              <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                {error}
              </div>
            )}

            {modalMode === 'create' ? (
              <form onSubmit={handleCreateSubmit} className="mt-5 space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                    Nome da Nova Empresa
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={companyNameInput}
                    onChange={(e) => setCompanyNameInput(e.target.value)}
                    placeholder="Ex: Minas LED"
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-white placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setModalMode(null)}
                    className="rounded-xl bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-300 hover:bg-slate-700"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !companyNameInput.trim()}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        Criar e Acessar
                      </>
                    )}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleJoinSubmit} className="mt-5 space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                    Código de Convite
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={inviteCodeInput}
                    onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                    placeholder="Ex: ZAP-XXXXXX"
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm font-mono uppercase tracking-widest text-white placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setModalMode(null)}
                    className="rounded-xl bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-300 hover:bg-slate-700"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !inviteCodeInput.trim()}
                    className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <span>Entrar na Empresa</span>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}