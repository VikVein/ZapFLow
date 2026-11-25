'use client';
import React, { useState, useEffect } from 'react';
import { createClient } from '@supabase/supabase-js';
import {
  HelpCircle,
  Plus,
  Trash2,
  ArrowRightCircle,
  Copy,
  Check,
  Sparkles
} from 'lucide-react';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://frindmknqnpodzrlngrv.supabase.co',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_CazPuRlKDkOm-2S3AY1Asw_6wYqYISS'
);

function slugifyKey(raw: string) {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export default function QuestionsManager({
  onSendToFlow
}: {
  onSendToFlow?: () => void;
}) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [label, setLabel] = useState('');
  const [fieldKey, setFieldKey] = useState('');
  const [keyEditedManually, setKeyEditedManually] = useState(false);
  const [defaultQuestion, setDefaultQuestion] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fetchQuestions = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('custom_field_definitions')
      .select('*')
      .order('created_at', { ascending: true });

    if (!error && data) {
      setItems(data);
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchQuestions();
  }, []);

  const handleLabelChange = (val: string) => {
    setLabel(val);
    if (!keyEditedManually) {
      setFieldKey(slugifyKey(val));
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = label.trim();
    const cleanKey = slugifyKey(fieldKey || label);

    if (!cleanLabel || !cleanKey) {
      alert('Preencha o nome da pergunta/campo.');
      return;
    }

    if (['primeiro_nome', 'telefone', 'ultima_resposta'].includes(cleanKey)) {
      alert(`A variável {${cleanKey}} já é reservada pelo sistema. Escolha outro nome.`);
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.from('custom_field_definitions').insert({
        label: cleanLabel,
        field_key: cleanKey,
        default_question: defaultQuestion.trim()
      });

      if (error) {
        if (error.code === '23505') {
          alert(`Já existe uma pergunta usando a variável {${cleanKey}}.`);
        } else {
          throw error;
        }
        return;
      }

      setLabel('');
      setFieldKey('');
      setKeyEditedManually(false);
      setDefaultQuestion('');
      await fetchQuestions();
    } catch (err: any) {
      alert('Erro ao salvar pergunta: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: any) => {
    if (!confirm(`Excluir a pergunta "${item.label}" ({${item.field_key}})?`)) return;
    await supabase.from('custom_field_definitions').delete().eq('id', item.id);
    await fetchQuestions();
  };

  const handleCopyVar = (key: string) => {
    navigator.clipboard?.writeText(`{${key}}`);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleUseInFlowBuilder = (item: any) => {
    localStorage.setItem(
      'zapflow_pending_question',
      JSON.stringify({
        fieldName: item.field_key,
        questionText: item.default_question || '',
        label: item.label
      })
    );

    if (onSendToFlow) {
      onSendToFlow();
    } else {
      alert(
        `Pergunta "{${item.field_key}}" preparada! Clique em "Construtor de Fluxos" no menu lateral para posicioná-la.`
      );
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_2px_12px_rgba(15,23,42,0.04)] p-6">
        <div className="flex items-center gap-3 mb-5">
          <span className="w-10 h-10 rounded-xl bg-cyan-50 text-cyan-600 border border-cyan-100 flex items-center justify-center">
            <HelpCircle size={20} />
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Banco de Perguntas & Campos Personalizados
            </h2>
            <p className="text-xs text-slate-500">
              Crie perguntas e variáveis como {'{consumo}'}, {'{cidade}'} ou {'{telhado}'} para reutilizar no Construtor de Fluxos.
            </p>
          </div>
        </div>

        <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end">
          <div className="md:col-span-4">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nome do Campo / Pergunta
            </label>
            <input
              type="text"
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-cyan-500"
              placeholder="Ex: Tipo de Telhado"
              value={label}
              onChange={(e) => handleLabelChange(e.target.value)}
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Variável gerada
            </label>
            <div className="relative flex items-center">
              <span className="absolute left-3 text-xs font-mono text-slate-400">{'{'}</span>
              <input
                type="text"
                className="w-full border border-slate-200 bg-slate-50 rounded-xl pl-5 pr-5 py-2 text-xs font-mono text-cyan-700 font-semibold focus:outline-none focus:border-cyan-500 focus:bg-white"
                placeholder="tipo_telhado"
                value={fieldKey}
                onChange={(e) => {
                  setKeyEditedManually(true);
                  setFieldKey(slugifyKey(e.target.value));
                }}
              />
              <span className="absolute right-3 text-xs font-mono text-slate-400">{'}'}</span>
            </div>
          </div>

          <div className="md:col-span-5">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Texto padrão da pergunta (opcional)
            </label>
            <input
              type="text"
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-cyan-500"
              placeholder="Ex: Qual o tipo de telhado do seu imóvel?"
              value={defaultQuestion}
              onChange={(e) => setDefaultQuestion(e.target.value)}
            />
          </div>

          <div className="md:col-span-12 flex justify-end pt-1">
            <button
              type="submit"
              disabled={saving}
              className="bg-cyan-600 hover:bg-cyan-700 text-white px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors"
            >
              <Plus size={15} /> {saving ? 'Salvando...' : 'Criar Pergunta'}
            </button>
          </div>
        </form>
      </div>

      {/* Lista de Perguntas Salvas */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_2px_12px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Sparkles size={14} className="text-cyan-600" /> Perguntas Salvas ({items.length})
          </h3>
          <span className="text-[11px] text-slate-400">
            Todas ficam disponíveis automaticamente nos blocos do Construtor de Fluxos
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Carregando perguntas...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            Nenhuma pergunta cadastrada ainda. Crie a primeira acima.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((item) => (
              <div
                key={item.id}
                className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-slate-800">{item.label}</span>
                    <button
                      type="button"
                      onClick={() => handleCopyVar(item.field_key)}
                      title="Copiar variável"
                      className="inline-flex items-center gap-1 text-[11px] font-mono bg-cyan-50 text-cyan-800 border border-cyan-200 px-2 py-0.5 rounded-md hover:bg-cyan-100 transition-colors"
                    >
                      {`{${item.field_key}}`}
                      {copiedKey === item.field_key ? (
                        <Check size={11} className="text-emerald-600" />
                      ) : (
                        <Copy size={11} className="opacity-60" />
                      )}
                    </button>
                  </div>
                  <p className="text-xs text-slate-500">
                    {item.default_question ? (
                      <>
                        <span className="font-medium text-slate-600">Pergunta:</span>{' '}
                        {item.default_question}
                      </>
                    ) : (
                      <span className="italic text-slate-400">Sem texto de pergunta padrão</span>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleUseInFlowBuilder(item)}
                    className="bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <ArrowRightCircle size={14} className="text-emerald-600" />
                    Mandar pro Fluxo
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(item)}
                    title="Excluir pergunta"
                    className="border border-slate-200 text-slate-400 hover:text-red-600 hover:bg-red-50 p-2 rounded-xl transition-colors"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}