'use client';

import React, { useState, useEffect } from 'react';
import { createClient } from '@supabase/supabase-js';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  Loader2,
  Phone,
  Send,
  Tag as TagIcon,
  Upload,
  User,
  UserPlus,
  X,
  Download,
  CheckCircle2
} from 'lucide-react';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key'
);

interface ParsedContact {
  name: string;
  phone: string;
}

interface NewLeadModalProps {
  onLeadCreated?: (lead: any) => Promise<void> | void;
  onBatchImported?: () => Promise<void> | void;
}

function normalizeHeader(key: string) {
  return String(key || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function extractContactsFromRows(rows: Record<string, any>[]): ParsedContact[] {
  const results: ParsedContact[] = [];

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const entries = Object.entries(row);

    let foundName = '';
    let foundPhone = '';

    for (const [rawKey, rawVal] of entries) {
      const k = normalizeHeader(rawKey);
      const valStr = String(rawVal ?? '').trim();
      if (!valStr) continue;

      if (
        !foundName &&
        (k.includes('nome') || k.includes('cliente') || k.includes('lead') || k === 'name')
      ) {
        foundName = valStr;
      }

      if (
        !foundPhone &&
        (k.includes('telefone') ||
          k.includes('celular') ||
          k.includes('whatsapp') ||
          k.includes('fone') ||
          k.includes('contato') ||
          k.includes('numero') ||
          k.includes('phone'))
      ) {
        foundPhone = valStr;
      }
    }

    // Fallback caso a planilha não tenha cabeçalhos reconhecíveis (usa 1ª coluna como nome e 2ª como telefone)
    if (!foundName && !foundPhone && entries.length >= 2) {
      foundName = String(entries[0]?.[1] ?? '').trim();
      foundPhone = String(entries[1]?.[1] ?? '').trim();
    } else if (!foundPhone && entries.length === 1) {
      foundPhone = String(entries[0]?.[1] ?? '').trim();
    }

    const digits = foundPhone.replace(/\D/g, '');
    if (digits.length >= 10) {
      results.push({
        name: foundName || digits,
        phone: foundPhone
      });
    }
  }

  return results;
}

export default function NewLeadModal({ onLeadCreated, onBatchImported }: NewLeadModalProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'single' | 'import'>('single');

  // Cadastro individual
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [initialMessage, setInitialMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Importação em massa (Excel / CSV)
  const [fileName, setFileName] = useState('');
  const [parsedContacts, setParsedContacts] = useState<ParsedContact[]>([]);
  const [availableTags, setAvailableTags] = useState<any[]>([]);
  const [selectedTagId, setSelectedTagId] = useState('');
  const [verifyWhatsapp, setVerifyWhatsapp] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<any>(null);

  useEffect(() => {
    if (!open || mode !== 'import') return;

    (async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData?.session?.access_token;
        if (!token) return;

        const backendUrl = (
          process.env.NEXT_PUBLIC_BACKEND_URL || 'http://127.0.0.1:4000'
        ).replace(/\/$/, '');

        const meRes = await fetch(`${backendUrl}/auth/me`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const meData = await meRes.json();
        const companyId = meData?.company?.id;
        if (!companyId) return;

        const { data: tagsData } = await supabase
          .from('tags')
          .select('id, name, color')
          .eq('company_id', companyId)
          .order('name', { ascending: true });

        setAvailableTags(tagsData || []);
      } catch {
        // ignora erro ao buscar tags
      }
    })();
  }, [open, mode]);

  const handleClose = () => {
    if (loading || importing) return;
    setOpen(false);
    setError('');
    setImportSummary(null);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError('');
    setImportSummary(null);
    setFileName(file.name);

    try {
      const lowerName = file.name.toLowerCase();
      let rows: Record<string, any>[] = [];

      if (lowerName.endsWith('.csv')) {
        const text = await file.text();
        const parsed = Papa.parse<Record<string, any>>(text, {
          header: true,
          skipEmptyLines: true
        });
        rows = parsed.data || [];
      } else {
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[firstSheetName];
        rows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' });
      }

      const contacts = extractContactsFromRows(rows);
      if (contacts.length === 0) {
        setParsedContacts([]);
        setError(
          'Nenhum contato válido encontrado. Certifique-se de ter colunas de Nome e Telefone com DDD.'
        );
        return;
      }

      setParsedContacts(contacts);
    } catch (err: any) {
      setError(`Erro ao ler planilha: ${err.message || 'formato inválido'}`);
    }
  };

  const handleDownloadTemplate = () => {
    const sampleData = [
      { Nome: 'João da Silva', Telefone: '35 99165-8098' },
      { Nome: 'Maria Oliveira', Telefone: '35 99812-3456' }
    ];
    const ws = XLSX.utils.json_to_sheet(sampleData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Contatos');
    XLSX.writeFile(wb, 'modelo_contatos_relayflow.xlsx');
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (importing || parsedContacts.length === 0) return;

    setError('');
    setImportSummary(null);
    setImporting(true);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) {
        throw new Error('Sessão expirada. Faça login novamente.');
      }

      const backendUrl = (
        process.env.NEXT_PUBLIC_BACKEND_URL || 'http://127.0.0.1:4000'
      ).replace(/\/$/, '');

      const res = await fetch(`${backendUrl}/leads/import`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          contacts: parsedContacts,
          tagId: selectedTagId || null,
          verifyWhatsapp
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Falha ao importar contatos.');
      }

      setImportSummary(data);
      setParsedContacts([]);
      setFileName('');

      if (onBatchImported) {
        await onBatchImported();
      }
    } catch (err: any) {
      setError(err.message || 'Erro ao importar planilha.');
    } finally {
      setImporting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    setError('');
    setLoading(true);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;

      if (!token) {
        throw new Error('Sessão expirada. Faça login novamente.');
      }

      const backendUrl = (
        process.env.NEXT_PUBLIC_BACKEND_URL || 'http://127.0.0.1:4000'
      ).replace(/\/$/, '');

      const res = await fetch(`${backendUrl}/leads/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          initialMessage: initialMessage.trim()
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Não foi possível adicionar o contato.');
      }

      setName('');
      setPhone('');
      setInitialMessage('');
      setOpen(false);

      if (onLeadCreated && data?.lead) {
        await onLeadCreated(data.lead);
      }
    } catch (err: any) {
      setError(err.message || 'Erro ao adicionar contato.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            setMode('import');
            setError('');
            setImportSummary(null);
            setOpen(true);
          }}
          title="Importar lista de clientes via Excel (.xlsx) ou CSV"
          className="inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2 py-1.5 text-[11px] font-semibold text-slate-200 transition"
        >
          <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
          <span>Lista</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setMode('single');
            setError('');
            setOpen(true);
          }}
          title="Adicionar novo número e iniciar conversa"
          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500"
        >
          <UserPlus className="h-3.5 w-3.5" />
          <span>Novo</span>
        </button>
      </div>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
                  {mode === 'single' ? (
                    <UserPlus className="h-5 w-5" />
                  ) : (
                    <FileSpreadsheet className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    {mode === 'single' ? 'Novo Contato / Lead' : 'Importar Lista de Clientes'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {mode === 'single'
                      ? 'Valida o WhatsApp e adiciona direto na sua lista'
                      : 'Envie uma planilha Excel (.xlsx, .xls) ou CSV com Nome e Telefone'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('single');
                  setError('');
                  setImportSummary(null);
                }}
                className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                  mode === 'single'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Contato Individual
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('import');
                  setError('');
                }}
                className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                  mode === 'import'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Excel / CSV em Massa
              </button>
            </div>

            {mode === 'single' ? (
              <form onSubmit={handleSubmit} className="mt-4 space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Nome do Cliente / Lead
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ex: João da Silva"
                      className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Telefone com DDD *
                  </label>
                  <div className="relative">
                    <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Ex: 35 99165-8098"
                      className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Primeira mensagem (opcional — abre o chat no celular na hora)
                  </label>
                  <textarea
                    rows={3}
                    value={initialMessage}
                    onChange={(e) => setInitialMessage(e.target.value)}
                    placeholder="Ex: Olá {primeiro_nome}, tudo bem? Aqui é da Souza Energia Solar!"
                    className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                {error && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-500">
                    {error}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={handleClose}
                    disabled={loading}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={loading || !phone.trim()}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Verificando...
                      </>
                    ) : (
                      <>
                        <Send className="h-3.5 w-3.5" />
                        {initialMessage.trim()
                          ? 'Salvar e Iniciar no WhatsApp'
                          : 'Salvar Contato'}
                      </>
                    )}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleImportSubmit} className="mt-4 space-y-4">
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                  <span className="text-xs text-slate-600">
                    Colunas esperadas: <strong>Nome</strong> e <strong>Telefone</strong>
                  </span>
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:text-emerald-500"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Baixar modelo .xlsx
                  </button>
                </div>

                <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-5 text-center transition hover:border-emerald-500 hover:bg-emerald-50/30">
                  <Upload className="mb-2 h-6 w-6 text-emerald-600" />
                  <span className="text-xs font-semibold text-slate-800">
                    {fileName || 'Clique para selecionar sua planilha (.xlsx, .xls ou .csv)'}
                  </span>
                  <span className="mt-1 text-[11px] text-slate-500">
                    {parsedContacts.length > 0
                      ? `${parsedContacts.length} contato(s) pronto(s) para salvar`
                      : 'Suporta planilhas do Excel e arquivos CSV'}
                  </span>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>

                {parsedContacts.length > 0 && (
                  <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 text-slate-600 sticky top-0">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Nome</th>
                          <th className="px-3 py-2 font-semibold">Telefone</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {parsedContacts.slice(0, 20).map((c, idx) => (
                          <tr key={`${c.phone}-${idx}`}>
                            <td className="px-3 py-1.5 text-slate-800 truncate max-w-[180px]">
                              {c.name}
                            </td>
                            <td className="px-3 py-1.5 font-mono text-slate-600">{c.phone}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {parsedContacts.length > 20 && (
                      <div className="bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500">
                        Exibindo os 20 primeiros de {parsedContacts.length} contatos...
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    <TagIcon className="h-3.5 w-3.5 text-slate-400" />
                    Aplicar Tag automaticamente (opcional — facilita disparar fluxo depois)
                  </label>
                  <select
                    value={selectedTagId}
                    onChange={(e) => setSelectedTagId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="">Sem tag automática</option>
                    {availableTags.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={verifyWhatsapp}
                    onChange={(e) => setVerifyWhatsapp(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>
                    Validar cada número no WhatsApp antes de salvar (mais lento para listas grandes)
                  </span>
                </label>

                {error && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-500">
                    {error}
                  </div>
                )}

                {importSummary && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-800 space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" />
                      Importação concluída!
                    </div>
                    <p>
                      Novos salvos: <strong>{importSummary.imported || 0}</strong> • Já
                      existentes atualizados: <strong>{importSummary.updated || 0}</strong> •
                      Ignorados: <strong>{importSummary.skipped || 0}</strong>
                    </p>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={handleClose}
                    disabled={importing}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-50"
                  >
                    Fechar
                  </button>
                  <button
                    type="submit"
                    disabled={importing || parsedContacts.length === 0}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {importing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Importando...
                      </>
                    ) : (
                      <>
                        <Upload className="h-3.5 w-3.5" />
                        Importar {parsedContacts.length > 0 ? `(${parsedContacts.length})` : ''}
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}