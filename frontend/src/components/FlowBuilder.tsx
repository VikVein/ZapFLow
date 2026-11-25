'use client';
import React, { useState, useEffect, useCallback, useMemo, useRef, createContext, useContext } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  Handle,
  Position,
  MarkerType,
  Connection,
  Edge
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { createClient } from '@supabase/supabase-js';
import {
  Play,
  MessageSquare,
  Image as ImageIcon,
  Mic,
  Video,
  FileText,
  Upload,
  Square,
  Loader2,
  Clock,
  Tag,
  UserCheck,
  GitBranch,
  Workflow,
  Trash2,
  Save,
  Plus,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  HelpCircle,
  Split,
  CalendarClock,
  ArrowLeft,
  Pencil,
  Search,
  Layers
} from 'lucide-react';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://frindmknqnpodzrlngrv.supabase.co',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_CazPuRlKDkOm-2S3AY1Asw_6wYqYISS'
);

const BACKEND_URL = 'http://localhost:4000';

interface FieldDef {
  field_key: string;
  label: string;
  default_question?: string;
}

const FALLBACK_FIELDS: FieldDef[] = [
  { field_key: 'nome', label: 'Nome do Cliente', default_question: 'Qual é o seu nome completo?' },
  { field_key: 'consumo', label: 'Consumo / Valor', default_question: 'Qual o valor médio da sua conta de luz hoje?' },
  { field_key: 'cidade', label: 'Cidade', default_question: 'De qual cidade você está falando?' },
  { field_key: 'empresa', label: 'Empresa', default_question: 'Qual o nome da sua empresa?' },
  { field_key: 'interesse', label: 'Interesse / Produto', default_question: 'Qual solução você procura hoje?' },
  { field_key: 'email', label: 'E-mail', default_question: 'Qual o seu melhor e-mail?' }
];

const WEEKDAYS = [
  { id: 1, label: 'Seg' },
  { id: 2, label: 'Ter' },
  { id: 3, label: 'Qua' },
  { id: 4, label: 'Qui' },
  { id: 5, label: 'Sex' },
  { id: 6, label: 'Sáb' },
  { id: 0, label: 'Dom' }
];

const FlowVarsContext = createContext<string[]>(['nome', 'primeiro_nome', 'ultima_resposta']);
const FlowFieldsContext = createContext<FieldDef[]>(FALLBACK_FIELDS);

function encodeWavBlob(chunks: Float32Array[], sampleRate: number): Blob {
  let totalLength = 0;
  for (const c of chunks) totalLength += c.length;

  const buffer = new ArrayBuffer(44 + totalLength * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + totalLength * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, totalLength * 2, true);

  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      const s = Math.max(-1, Math.min(1, chunk[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function StartNode({ id, data }: any) {
  return (
    <div className="bg-white border border-emerald-200 rounded-2xl shadow-[0_8px_24px_-4px_rgba(5,150,105,0.14)] w-64 overflow-hidden">
      <div className="bg-gradient-to-r from-emerald-600 to-teal-600 text-white px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold">
        <span className="flex items-center gap-2 font-display">
          <span className="w-5 h-5 rounded-md bg-white/20 flex items-center justify-center">
            <Play size={11} fill="currentColor" />
          </span>
          INÍCIO DO FLUXO
        </span>
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="text-emerald-100 hover:text-white p-1 rounded-md hover:bg-white/10"
        >
          <Trash2 size={13} />
        </button>
      </div>
      <div className="p-3.5 text-[11.5px] leading-relaxed text-slate-600 bg-emerald-50/30">
        Gatilho principal. Ligue a saída à direita para ativar o fluxo.
      </div>
      <Handle
        type="source"
        position={Position.Right}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-emerald-600 !border-2 !border-white"
      />
    </div>
  );
}

function MessageNode({ id, data }: any) {
  const vars = useContext(FlowVarsContext);
  const insertVar = (v: string) => {
    const current = data.text || '';
    const spacer = current && !current.endsWith(' ') ? ' ' : '';
    data.onChange?.(id, { text: `${current}${spacer}{${v}}` });
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-[0_8px_24px_-4px_rgba(15,23,42,0.08)] w-76 overflow-hidden hover:border-blue-300">
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-blue-600 !border-2 !border-white"
      />
      <div className="bg-slate-50 border-b border-slate-100 px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-800">
        <span className="flex items-center gap-2 font-display">
          <span className="w-6 h-6 rounded-lg bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center">
            <MessageSquare size={13} />
          </span>
          Mensagem de Texto
        </span>
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="text-slate-400 hover:text-red-500 p-1 rounded-md hover:bg-red-50"
        >
          <Trash2 size={13} />
        </button>
      </div>
      <div className="p-3.5 space-y-2">
        <textarea
          rows={3}
          className="nodrag w-full border border-slate-200 bg-slate-50/50 focus:bg-white rounded-xl p-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 resize-none"
          placeholder="Olá {nome}, tudo bem?"
          value={data.text || ''}
          onChange={(e) => data.onChange?.(id, { text: e.target.value })}
        />
        <div className="flex flex-wrap items-center gap-1">
          {vars.map((v: string) => (
            <button
              key={v}
              type="button"
              onClick={() => insertVar(v)}
              className="nodrag text-[10px] font-mono-tech bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-blue-700 px-1.5 py-0.5 rounded border border-slate-200/80 transition-colors"
            >
              +{`{${v}}`}
            </button>
          ))}
        </div>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-blue-600 !border-2 !border-white"
      />
    </div>
  );
}

function QuestionNode({ id, data }: any) {
  const savedFields = useContext(FlowFieldsContext);
  const fieldName = data.fieldName !== undefined ? data.fieldName : savedFields[0]?.field_key || 'consumo';
  const isNone = fieldName === '__none__';
  const matchedPreset = !isNone ? savedFields.find((f) => f.field_key === fieldName) : null;
  const selectValue = isNone ? '__none__' : matchedPreset ? fieldName : '__custom__';
  const timeoutMinutes = Number(data.timeoutMinutes || 0);

  return (
    <div className="bg-white border-2 border-cyan-200 rounded-2xl shadow-[0_8px_24px_-4px_rgba(8,145,178,0.14)] w-80 overflow-hidden">
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-cyan-600 !border-2 !border-white"
      />
      <div className="bg-cyan-50/90 border-b border-cyan-100 px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-cyan-950">
        <span className="flex items-center gap-2 font-display">
          <span className="w-6 h-6 rounded-lg bg-cyan-600 text-white flex items-center justify-center">
            <HelpCircle size={13} />
          </span>
          Pergunta (Aguarda Resposta)
        </span>
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="text-cyan-700/60 hover:text-red-500 p-1 rounded-md hover:bg-white/60"
        >
          <Trash2 size={13} />
        </button>
      </div>
      <div className="p-3.5 space-y-2.5 text-xs">
        <div>
          <label className="block text-[10.5px] font-semibold text-slate-500 mb-1">
            Texto da pergunta enviada ao cliente:
          </label>
          <textarea
            rows={3}
            className="nodrag w-full border border-slate-200 bg-slate-50/50 focus:bg-white rounded-xl p-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-cyan-500 resize-none"
            placeholder="Ex: Qual o valor médio da sua conta de luz hoje?"
            value={data.questionText || ''}
            onChange={(e) => data.onChange?.(id, { questionText: e.target.value })}
          />
        </div>

        <div className="bg-cyan-50/50 border border-cyan-100 rounded-xl p-2.5 space-y-1.5">
          <label className="block text-[10.5px] font-semibold text-cyan-900">
            Salvar resposta no campo:
          </label>
          <select
            className="nodrag w-full border border-slate-200 rounded-lg px-2 py-1.5 text-xs bg-white text-slate-700"
            value={selectValue}
            onChange={(e) => {
              const val = e.target.value;
              if (val === '__none__') {
                data.onChange?.(id, { fieldName: '__none__' });
              } else if (val === '__custom__') {
                data.onChange?.(id, {
                  fieldName: matchedPreset || isNone ? 'campo_personalizado' : fieldName
                });
              } else {
                const chosen = savedFields.find((f) => f.field_key === val);
                const currentText = String(data.questionText || '').trim();
                const isOtherDefault = savedFields.some(
                  (f) => f.default_question && f.default_question.trim() === currentText
                );
                const nextUpdate: any = { fieldName: val };
                if (chosen?.default_question && (!currentText || isOtherDefault)) {
                  nextUpdate.questionText = chosen.default_question;
                }
                data.onChange?.(id, nextUpdate);
              }
            }}
          >
            <option value="__none__">Não salvar resposta em campo</option>
            {savedFields.map((f) => (
              <option key={f.field_key} value={f.field_key}>
                {f.label} ({`{${f.field_key}}`})
              </option>
            ))}
            <option value="__custom__">Outro campo rápido...</option>
          </select>

          {!isNone ? (
            <input
              className="nodrag w-full border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-mono-tech bg-white text-slate-700"
              placeholder="nome_do_campo"
              value={fieldName}
              onChange={(e) =>
                data.onChange?.(id, {
                  fieldName: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_')
                })
              }
            />
          ) : (
            <p className="text-[10.5px] text-slate-500 leading-snug pt-0.5">
              A resposta do cliente destrava o próximo bloco sem salvar variável na ficha.
            </p>
          )}
        </div>

        <div className="bg-amber-50/70 border border-amber-200/80 rounded-xl p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-semibold text-amber-900">
              Follow-up sem resposta (min):
            </span>
            <input
              type="number"
              min={0}
              max={1440}
              className="nodrag w-16 border border-amber-200 bg-white rounded-lg px-2 py-0.5 text-center font-mono-tech text-[11px] font-semibold text-amber-950"
              value={timeoutMinutes}
              onChange={(e) => data.onChange?.(id, { timeoutMinutes: Number(e.target.value) })}
            />
          </div>

          <div className="space-y-1.5 pt-0.5">
            <div className="relative flex items-center justify-between bg-cyan-50 border border-cyan-200 rounded-lg px-2.5 py-1.5 pr-5 text-[10.5px] font-bold text-cyan-900">
              <span>↳ Respondeu</span>
              <Handle
                type="source"
                id="default"
                position={Position.Right}
                isConnectable={true}
                className="!w-3.5 !h-3.5 !bg-cyan-600 !border-2 !border-white"
              />
            </div>

            <div className="relative flex items-center justify-between bg-amber-100/70 border border-amber-300 rounded-lg px-2.5 py-1.5 pr-5 text-[10.5px] font-bold text-amber-900">
              <span>⏰ Sem resposta {timeoutMinutes > 0 ? `(${timeoutMinutes}m)` : ''}</span>
              <Handle
                type="source"
                id="timeout"
                position={Position.Right}
                isConnectable={true}
                className="!w-3.5 !h-3.5 !bg-amber-600 !border-2 !border-white"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function BusinessHoursNode({ id, data }: any) {
  const days: number[] = Array.isArray(data.days) ? data.days : [1, 2, 3, 4, 5];
  const startTime = data.startTime || '08:00';
  const endTime = data.endTime || '18:00';

  const toggleDay = (dayId: number) => {
    const exists = days.includes(dayId);
    const next = exists ? days.filter((d) => d !== dayId) : [...days, dayId];
    data.onChange?.(id, { days: next.length > 0 ? next : [1, 2, 3, 4, 5] });
  };

  return (
    <div className="bg-white border-2 border-sky-200 rounded-2xl shadow-[0_8px_24px_-4px_rgba(2,132,199,0.14)] w-80 overflow-hidden">
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-sky-600 !border-2 !border-white"
      />
      <div className="bg-sky-50/90 border-b border-sky-100 px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-sky-950">
        <span className="flex items-center gap-2 font-display">
          <span className="w-6 h-6 rounded-lg bg-sky-600 text-white flex items-center justify-center">
            <CalendarClock size={13} />
          </span>
          Horário Comercial
        </span>
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="text-sky-700/60 hover:text-red-500 p-1 rounded-md hover:bg-white/60"
        >
          <Trash2 size={13} />
        </button>
      </div>

      <div className="p-3.5 space-y-2.5 text-xs">
        <div>
          <label className="block text-[10.5px] font-semibold text-slate-500 mb-1.5">
            Dias de atendimento:
          </label>
          <div className="flex flex-wrap gap-1">
            {WEEKDAYS.map((d) => {
              const active = days.includes(d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => toggleDay(d.id)}
                  className={`nodrag px-2 py-1 rounded-lg text-[10.5px] font-semibold border transition-colors ${
                    active
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[10.5px] font-semibold text-slate-500 mb-1">
              Abre às:
            </label>
            <input
              type="time"
              className="nodrag w-full border border-slate-200 rounded-xl px-2.5 py-1.5 font-mono-tech text-xs bg-slate-50/50"
              value={startTime}
              onChange={(e) => data.onChange?.(id, { startTime: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-[10.5px] font-semibold text-slate-500 mb-1">
              Fecha às:
            </label>
            <input
              type="time"
              className="nodrag w-full border border-slate-200 rounded-xl px-2.5 py-1.5 font-mono-tech text-xs bg-slate-50/50"
              value={endTime}
              onChange={(e) => data.onChange?.(id, { endTime: e.target.value })}
            />
          </div>
        </div>

        <div className="pt-1 space-y-1.5">
          <div className="relative flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 pr-5 text-[11px] font-bold text-emerald-800">
            <span>✓ Dentro do Horário</span>
            <Handle
              type="source"
              id="open"
              position={Position.Right}
              isConnectable={true}
              className="!w-3.5 !h-3.5 !bg-emerald-600 !border-2 !border-white"
            />
          </div>
          <div className="relative flex items-center justify-between bg-slate-100 border border-slate-300 rounded-xl px-3 py-2 pr-5 text-[11px] font-bold text-slate-700">
            <span>☾ Fora do Horário</span>
            <Handle
              type="source"
              id="closed"
              position={Position.Right}
              isConnectable={true}
              className="!w-3.5 !h-3.5 !bg-slate-600 !border-2 !border-white"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function ConditionNode({ id, data }: any) {
  const tagsList = data.availableTags || [];
  const vars = useContext(FlowVarsContext);
  const conditionType = data.conditionType || 'field';

  const allConditionFields = Array.from(new Set(['ultima_resposta', 'nome', ...vars]));

  return (
    <div className="bg-white border-2 border-violet-200 rounded-2xl shadow-[0_8px_24px_-4px_rgba(124,58,237,0.14)] w-80 overflow-hidden">
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-violet-600 !border-2 !border-white"
      />
      <div className="bg-violet-50/90 border-b border-violet-100 px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-violet-950">
        <span className="flex items-center gap-2 font-display">
          <span className="w-6 h-6 rounded-lg bg-violet-600 text-white flex items-center justify-center">
            <Split size={13} />
          </span>
          Condição (Se / Senão)
        </span>
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="text-violet-700/60 hover:text-red-500 p-1 rounded-md hover:bg-white/60"
        >
          <Trash2 size={13} />
        </button>
      </div>

      <div className="p-3.5 space-y-2.5 text-xs">
        <select
          className="nodrag w-full border border-slate-200 rounded-xl px-2.5 py-1.5 bg-slate-50/60 text-slate-700 font-medium"
          value={conditionType}
          onChange={(e) => data.onChange?.(id, { conditionType: e.target.value })}
        >
          <option value="field">Verificar Campo / Resposta</option>
          <option value="tag">Verificar se possui Tag</option>
        </select>

        {conditionType === 'tag' ? (
          <select
            className="nodrag w-full border border-slate-200 rounded-xl px-2.5 py-1.5 bg-white text-slate-700"
            value={data.tagId || ''}
            onChange={(e) => data.onChange?.(id, { tagId: e.target.value })}
          >
            <option value="">Selecione a tag...</option>
            {tagsList.map((t: any) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        ) : (
          <div className="space-y-2">
            <select
              className="nodrag w-full border border-slate-200 rounded-xl px-2.5 py-1.5 bg-white text-slate-700 font-mono-tech text-[11px]"
              value={data.fieldName || 'ultima_resposta'}
              onChange={(e) => data.onChange?.(id, { fieldName: e.target.value })}
            >
              {allConditionFields.map((v: string) => (
                <option key={v} value={v}>
                  Campo: {`{${v}}`}
                </option>
              ))}
            </select>

            <select
              className="nodrag w-full border border-slate-200 rounded-xl px-2.5 py-1.5 bg-white text-slate-700"
              value={data.operator || 'equals'}
              onChange={(e) => data.onChange?.(id, { operator: e.target.value })}
            >
              <option value="equals">É igual a</option>
              <option value="not_equals">É diferente de</option>
              <option value="contains">Contém o texto</option>
              <option value="starts_with">Começa com</option>
              <option value="greater_than">É maior que (número)</option>
              <option value="less_than">É menor que (número)</option>
              <option value="is_not_empty">Foi preenchido</option>
              <option value="is_empty">Está vazio</option>
            </select>

            {data.operator !== 'is_empty' && data.operator !== 'is_not_empty' && (
              <input
                className="nodrag w-full border border-slate-200 rounded-xl px-2.5 py-1.5 bg-slate-50/50 focus:bg-white focus:outline-none focus:border-violet-500"
                placeholder="Valor esperado (ex: 1, Sim, 500)..."
                value={data.value || ''}
                onChange={(e) => data.onChange?.(id, { value: e.target.value })}
              />
            )}
          </div>
        )}

        <div className="pt-1 space-y-1.5">
          <div className="relative flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 pr-5 text-[11px] font-bold text-emerald-800">
            <span>✓ SIM (Verdadeiro)</span>
            <Handle
              type="source"
              id="true"
              position={Position.Right}
              isConnectable={true}
              className="!w-3.5 !h-3.5 !bg-emerald-600 !border-2 !border-white"
            />
          </div>
          <div className="relative flex items-center justify-between bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 pr-5 text-[11px] font-bold text-rose-800">
            <span>✕ NÃO (Falso)</span>
            <Handle
              type="source"
              id="false"
              position={Position.Right}
              isConnectable={true}
              className="!w-3.5 !h-3.5 !bg-rose-600 !border-2 !border-white"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function MediaNode({ id, data }: any) {
  const vars = useContext(FlowVarsContext);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const wavSessionRef = useRef<{
    stream: MediaStream;
    audioCtx: AudioContext;
    processor: ScriptProcessorNode;
    source: MediaStreamAudioSourceNode;
    chunks: Float32Array[];
    sampleRate: number;
  } | null>(null);

  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const mediaType = data.mediaType || 'image';

  useEffect(() => {
    if (!recording) {
      setRecordSeconds(0);
      return;
    }
    const timer = setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [recording]);

  const uploadBlobOrFile = async (blob: Blob, fileName: string, mimeType: string) => {
    setUploading(true);
    try {
      const base64Data: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Erro ao ler arquivo no navegador.'));
        reader.readAsDataURL(blob);
      });

      const res = await fetch(`${BACKEND_URL}/upload-media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64Data, fileName, mimeType })
      });

      const result = await res.json();
      if (!res.ok) {
        throw new Error(result.error || 'Erro ao enviar mídia.');
      }

      data.onChange?.(id, {
        mediaUrl: result.url,
        fileName: fileName || result.fileName,
        mimeType: mimeType || result.mimeType
      });
    } catch (err: any) {
      alert(err.message || 'Erro ao anexar arquivo.');
    } finally {
      setUploading(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadBlobOrFile(file, file.name, file.type);
    e.target.value = '';
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx = new AudioCtx({ sampleRate: 16000 });
      await audioCtx.resume();

      const source = audioCtx.createMediaStreamSource(stream);
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      const chunks: Float32Array[] = [];

      processor.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(input));
      };

      source.connect(processor);
      processor.connect(audioCtx.destination);

      wavSessionRef.current = {
        stream,
        audioCtx,
        processor,
        source,
        chunks,
        sampleRate: audioCtx.sampleRate
      };
      setRecording(true);
    } catch {
      alert('Não foi possível acessar o microfone. Verifique a permissão do navegador.');
    }
  };

  const stopRecording = async () => {
    const session = wavSessionRef.current;
    if (!session || !recording) return;
    wavSessionRef.current = null;
    setRecording(false);

    try {
      session.processor.disconnect();
      session.source.disconnect();
      session.stream.getTracks().forEach((t) => t.stop());
      await session.audioCtx.close();

      const wavBlob = encodeWavBlob(session.chunks, session.sampleRate);
      if (wavBlob.size <= 44) {
        alert('Nenhum som foi captado pelo microfone. Verifique o dispositivo de entrada do Windows.');
        return;
      }

      await uploadBlobOrFile(wavBlob, `audio_voz_${Date.now()}.wav`, 'audio/wav');
    } catch (err: any) {
      alert(err.message || 'Erro ao finalizar gravação de áudio.');
    }
  };

  const insertCaptionVar = (v: string) => {
    const current = data.caption || '';
    const spacer = current && !current.endsWith(' ') ? ' ' : '';
    data.onChange?.(id, { caption: `${current}${spacer}{${v}}` });
  };

  const acceptMap: Record<string, string> = {
    image: 'image/*',
    audio: 'audio/*,.ogg,.mp3,.wav,.m4a',
    video: 'video/*',
    document: '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv'
  };

  const headerConfig: Record<string, { label: string; icon: any; badgeClass: string }> = {
    image: {
      label: 'Enviar Foto / Imagem',
      icon: ImageIcon,
      badgeClass: 'bg-indigo-50 text-indigo-600 border-indigo-100'
    },
    audio: {
      label: 'Enviar Áudio (Voz)',
      icon: Mic,
      badgeClass: 'bg-rose-50 text-rose-600 border-rose-100'
    },
    video: {
      label: 'Enviar Vídeo',
      icon: Video,
      badgeClass: 'bg-amber-50 text-amber-600 border-amber-100'
    },
    document: {
      label: 'Enviar Documento / PDF',
      icon: FileText,
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-100'
    }
  };

  const cfg = headerConfig[mediaType] || headerConfig.image;
  const HeaderIcon = cfg.icon;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-[0_8px_24px_-4px_rgba(15,23,42,0.08)] w-80 overflow-hidden">
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-indigo-600 !border-2 !border-white"
      />
      <div className="bg-slate-50 border-b border-slate-100 px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-800">
        <span className="flex items-center gap-2 font-display">
          <span className={`w-6 h-6 rounded-lg border flex items-center justify-center ${cfg.badgeClass}`}>
            <HeaderIcon size={13} />
          </span>
          {cfg.label}
        </span>
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="text-slate-400 hover:text-red-500 p-1 rounded-md hover:bg-red-50"
        >
          <Trash2 size={13} />
        </button>
      </div>

      <div className="p-3.5 space-y-2.5 text-xs">
        <select
          className="nodrag w-full border border-slate-200 rounded-xl px-2.5 py-1.5 bg-slate-50/70 text-slate-700 font-medium"
          value={mediaType}
          onChange={(e) =>
            data.onChange?.(id, {
              mediaType: e.target.value,
              mediaUrl: '',
              fileName: '',
              mimeType: ''
            })
          }
        >
          <option value="image">Foto / Imagem (JPG, PNG, WEBP)</option>
          <option value="audio">Áudio Gravado na Hora (Voz / MP3 / WAV)</option>
          <option value="video">Vídeo (MP4)</option>
          <option value="document">Documento (PDF, Word, Excel)</option>
        </select>

        <input
          ref={fileInputRef}
          type="file"
          accept={acceptMap[mediaType] || '*/*'}
          onChange={handleFileSelected}
          className="hidden"
        />

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={uploading || recording}
            onClick={() => fileInputRef.current?.click()}
            className="nodrag flex-1 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white py-2 px-3 rounded-xl font-semibold flex items-center justify-center gap-1.5 transition-colors"
          >
            {uploading ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
            {uploading ? 'Enviando...' : 'Escolher Arquivo'}
          </button>

          {mediaType === 'audio' && (
            <button
              type="button"
              disabled={uploading}
              onClick={recording ? stopRecording : startRecording}
              className={`nodrag py-2 px-3 rounded-xl font-semibold flex items-center justify-center gap-1.5 border transition-colors ${
                recording
                  ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
                  : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
              }`}
            >
              {recording ? <Square size={12} fill="currentColor" /> : <Mic size={13} />}
              {recording ? `Parar (${recordSeconds}s)` : 'Gravar'}
            </button>
          )}
        </div>

        {data.mediaUrl && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-2 space-y-1.5">
            {mediaType === 'image' && (
              <img
                src={data.mediaUrl}
                alt="Prévia"
                className="w-full h-28 object-cover rounded-lg border border-slate-200"
              />
            )}

            {mediaType === 'audio' && (
              <div className="space-y-1">
                <audio controls preload="metadata" src={data.mediaUrl} className="nodrag w-full h-8" />
                <div className="text-[10px] text-emerald-700 font-medium">
                  ✓ Áudio pronto para envio como mensagem de voz
                </div>
              </div>
            )}

            {mediaType === 'video' && (
              <video
                controls
                src={data.mediaUrl}
                className="nodrag w-full h-28 rounded-lg bg-black object-contain"
              />
            )}

            {mediaType === 'document' && (
              <div className="space-y-1">
                <label className="block text-[10px] font-semibold text-slate-500">
                  Nome do arquivo exibido ao cliente:
                </label>
                <input
                  className="nodrag w-full border border-slate-200 bg-white rounded-lg px-2 py-1 text-[11px] font-mono-tech text-slate-800"
                  placeholder="Proposta_Comercial.pdf"
                  value={data.fileName || ''}
                  onChange={(e) => data.onChange?.(id, { fileName: e.target.value })}
                />
              </div>
            )}
          </div>
        )}

        <input
          className="nodrag w-full border border-slate-200 rounded-xl px-2.5 py-1.5 bg-slate-50/50 text-[11px] text-slate-600"
          placeholder="Ou cole uma URL pública (https://...)"
          value={data.mediaUrl || ''}
          onChange={(e) => data.onChange?.(id, { mediaUrl: e.target.value })}
        />

        {mediaType !== 'audio' && (
          <div className="space-y-1.5">
            <textarea
              rows={2}
              className="nodrag w-full border border-slate-200 rounded-xl p-2 bg-slate-50/50 focus:bg-white focus:outline-none focus:border-indigo-500 resize-none text-xs"
              placeholder="Legenda opcional (aceita variáveis)..."
              value={data.caption || ''}
              onChange={(e) => data.onChange?.(id, { caption: e.target.value })}
            />
            <div className="flex flex-wrap items-center gap-1">
              {vars.slice(0, 5).map((v: string) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => insertCaptionVar(v)}
                  className="nodrag text-[10px] font-mono-tech bg-slate-100 hover:bg-indigo-50 text-slate-600 hover:text-indigo-700 px-1.5 py-0.5 rounded border border-slate-200/80"
                >
                  +{`{${v}}`}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-indigo-600 !border-2 !border-white"
      />
    </div>
  );
}

function DelayNode({ id, data }: any) {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-[0_8px_24px_-4px_rgba(15,23,42,0.08)] w-60 overflow-hidden">
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-amber-500 !border-2 !border-white"
      />
      <div className="bg-slate-50 border-b border-slate-100 px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-800">
        <span className="flex items-center gap-2 font-display">
          <span className="w-6 h-6 rounded-lg bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center">
            <Clock size={13} />
          </span>
          Aguardar (Delay)
        </span>
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="text-slate-400 hover:text-red-500 p-1 rounded-md hover:bg-red-50"
        >
          <Trash2 size={13} />
        </button>
      </div>
      <div className="p-3.5 flex items-center justify-between gap-2 text-xs text-slate-600">
        <span>Pausar por</span>
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            min={1}
            max={60}
            className="nodrag w-16 border border-slate-200 rounded-lg px-2 py-1 text-center font-mono-tech font-semibold"
            value={data.seconds ?? 5}
            onChange={(e) => data.onChange?.(id, { seconds: Number(e.target.value) })}
          />
          <span className="text-slate-400">seg</span>
        </div>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-amber-500 !border-2 !border-white"
      />
    </div>
  );
}

function TagNode({ id, data }: any) {
  const tagsList = data.availableTags || [];
  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-[0_8px_24px_-4px_rgba(15,23,42,0.08)] w-64 overflow-hidden">
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-pink-600 !border-2 !border-white"
      />
      <div className="bg-slate-50 border-b border-slate-100 px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-800">
        <span className="flex items-center gap-2 font-display">
          <span className="w-6 h-6 rounded-lg bg-pink-50 text-pink-600 border border-pink-100 flex items-center justify-center">
            <Tag size={13} />
          </span>
          Aplicar Tag
        </span>
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="text-slate-400 hover:text-red-500 p-1 rounded-md hover:bg-red-50"
        >
          <Trash2 size={13} />
        </button>
      </div>
      <div className="p-3.5 text-xs">
        <select
          className="nodrag w-full border border-slate-200 rounded-xl px-2.5 py-2 bg-slate-50/50 text-slate-700"
          value={data.tagId || ''}
          onChange={(e) => data.onChange?.(id, { tagId: e.target.value })}
        >
          <option value="">Selecione uma tag...</option>
          {tagsList.map((t: any) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-pink-600 !border-2 !border-white"
      />
    </div>
  );
}

function AssignNode({ id, data }: any) {
  const sectorsList = data.availableSectors || [];
  const usersList = data.availableUsers || [];
  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-[0_8px_24px_-4px_rgba(15,23,42,0.08)] w-64 overflow-hidden">
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-teal-600 !border-2 !border-white"
      />
      <div className="bg-slate-50 border-b border-slate-100 px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-800">
        <span className="flex items-center gap-2 font-display">
          <span className="w-6 h-6 rounded-lg bg-teal-50 text-teal-600 border border-teal-100 flex items-center justify-center">
            <UserCheck size={13} />
          </span>
          Transferir / Setor
        </span>
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="text-slate-400 hover:text-red-500 p-1 rounded-md hover:bg-red-50"
        >
          <Trash2 size={13} />
        </button>
      </div>
      <div className="p-3.5 space-y-2 text-xs">
        <select
          className="nodrag w-full border border-slate-200 rounded-xl px-2.5 py-2 bg-slate-50/50 text-slate-700"
          value={data.sectorId || ''}
          onChange={(e) => data.onChange?.(id, { sectorId: e.target.value })}
        >
          <option value="">Manter setor atual...</option>
          {sectorsList.map((s: any) => (
            <option key={s.id} value={s.id}>
              Setor: {s.name}
            </option>
          ))}
        </select>
        <select
          className="nodrag w-full border border-slate-200 rounded-xl px-2.5 py-2 bg-slate-50/50 text-slate-700"
          value={data.userId || ''}
          onChange={(e) => data.onChange?.(id, { userId: e.target.value })}
        >
          <option value="">Sem atendente específico</option>
          {usersList.map((u: any) => (
            <option key={u.id} value={u.id}>
              Atendente: {u.full_name}
            </option>
          ))}
        </select>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-teal-600 !border-2 !border-white"
      />
    </div>
  );
}

function SplitNode({ id, data }: any) {
  const branches = data.branches || [
    { id: 'branch-a', label: 'Caminho A', weight: 50 },
    { id: 'branch-b', label: 'Caminho B', weight: 50 }
  ];

  const updateBranchWeight = (idx: number, weight: number) => {
    const next = branches.map((b: any, i: number) => (i === idx ? { ...b, weight } : b));
    data.onChange?.(id, { branches: next });
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-[0_8px_24px_-4px_rgba(15,23,42,0.08)] w-64 overflow-hidden">
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-orange-500 !border-2 !border-white"
      />
      <div className="bg-slate-50 border-b border-slate-100 px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-800">
        <span className="flex items-center gap-2 font-display">
          <span className="w-6 h-6 rounded-lg bg-orange-50 text-orange-600 border border-orange-100 flex items-center justify-center">
            <GitBranch size={13} />
          </span>
          Divisão Teste A/B
        </span>
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="text-slate-400 hover:text-red-500 p-1 rounded-md hover:bg-red-50"
        >
          <Trash2 size={13} />
        </button>
      </div>
      <div className="p-3.5 space-y-2 text-xs">
        {branches.map((b: any, idx: number) => (
          <div
            key={b.id}
            className="relative flex items-center justify-between bg-slate-50 p-2 rounded-xl border border-slate-200/80 pr-4"
          >
            <span className="font-medium text-slate-700">{b.label}</span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={0}
                max={100}
                className="nodrag w-12 border border-slate-200 bg-white rounded-md px-1 py-0.5 text-center font-mono-tech font-semibold"
                value={b.weight}
                onChange={(e) => updateBranchWeight(idx, Number(e.target.value))}
              />
              <span className="text-slate-400">%</span>
            </div>
            <Handle
              type="source"
              id={b.id}
              position={Position.Right}
              isConnectable={true}
              className="!w-3 !h-3 !bg-orange-500 !border-2 !border-white"
            />
          </div>
        ))}
      </div>
    </div>
  );
}

function SubflowNode({ id, data }: any) {
  const flowsList = data.availableFlows || [];
  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-[0_8px_24px_-4px_rgba(15,23,42,0.08)] w-64 overflow-hidden">
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-purple-600 !border-2 !border-white"
      />
      <div className="bg-slate-50 border-b border-slate-100 px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-800">
        <span className="flex items-center gap-2 font-display">
          <span className="w-6 h-6 rounded-lg bg-purple-50 text-purple-600 border border-purple-100 flex items-center justify-center">
            <Workflow size={13} />
          </span>
          Chamar Subfluxo
        </span>
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="text-slate-400 hover:text-red-500 p-1 rounded-md hover:bg-red-50"
        >
          <Trash2 size={13} />
        </button>
      </div>
      <div className="p-3.5 text-xs">
        <select
          className="nodrag w-full border border-slate-200 rounded-xl px-2.5 py-2 bg-slate-50/50 text-slate-700"
          value={data.targetFlowId || ''}
          onChange={(e) => data.onChange?.(id, { targetFlowId: e.target.value })}
        >
          <option value="">Selecione o fluxo...</option>
          {flowsList.map((f: any) => (
            <option key={f.id} value={f.id}>
              {f.name || 'Fluxo sem nome'}
            </option>
          ))}
        </select>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        isConnectable={true}
        className="!w-3.5 !h-3.5 !bg-purple-600 !border-2 !border-white"
      />
    </div>
  );
}

const nodeTypes: any = {
  start: StartNode,
  trigger: StartNode,
  message: MessageNode,
  question: QuestionNode,
  business_hours: BusinessHoursNode,
  condition: ConditionNode,
  media: MediaNode,
  delay: DelayNode,
  tag: TagNode,
  assign: AssignNode,
  weighted_split: SplitNode,
  subflow: SubflowNode
};

export default function FlowBuilder() {
  const [viewMode, setViewMode] = useState<'list' | 'editor'>('list');
  const [listSearch, setListSearch] = useState('');
  const [loadingList, setLoadingList] = useState(true);

  const [flows, setFlows] = useState<any[]>([]);
  const [selectedFlowId, setSelectedFlowId] = useState<string>('');
  const [flowName, setFlowName] = useState<string>('Novo Fluxo');
  const [triggerType, setTriggerType] = useState<'manual' | 'keyword' | 'welcome'>('manual');
  const [matchMode, setMatchMode] = useState<'contains' | 'exact' | 'starts_with' | 'any'>('contains');
  const [triggerKeyword, setTriggerKeyword] = useState<string>('');
  const [isActive, setIsActive] = useState<boolean>(true);
  const [isSubflow, setIsSubflow] = useState<boolean>(false);

  const [tags, setTags] = useState<any[]>([]);
  const [sectors, setSectors] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [savedFields, setSavedFields] = useState<FieldDef[]>(FALLBACK_FIELDS);

  const [nodes, setNodes, onNodesChange] = useNodesState<any>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<any>([]);
  const [saving, setSaving] = useState(false);

  const questionFieldsKey = nodes
    .filter((n: any) => n.type === 'question' && n.data?.fieldName && n.data.fieldName !== '__none__')
    .map((n: any) => n.data.fieldName)
    .join('|');

  const savedFieldsKey = savedFields.map((f) => f.field_key).join('|');

  const availableVars = useMemo(() => {
    const base = new Set<string>(['nome', 'primeiro_nome', 'ultima_resposta']);
    if (savedFieldsKey) {
      savedFieldsKey.split('|').forEach((f) => {
        if (f && f !== '__none__') base.add(f);
      });
    }
    if (questionFieldsKey) {
      questionFieldsKey.split('|').forEach((f) => {
        if (f && f !== '__none__') base.add(f);
      });
    }
    return Array.from(base);
  }, [savedFieldsKey, questionFieldsKey]);

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      setNodes((nds: any[]) => nds.filter((n) => n.id !== nodeId));
      setEdges((eds: any[]) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId));
    },
    [setNodes, setEdges]
  );

  const handleUpdateNodeData = useCallback(
    (nodeId: string, partialData: any) => {
      setNodes((nds: any[]) =>
        nds.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, ...partialData } } : n))
      );
    },
    [setNodes]
  );

  const applyPendingQuestionIfAny = useCallback(
    (baseNodes: any[], tagsData: any[], sectorsData: any[], usersData: any[], flowsData: any[]) => {
      const rawPending =
        typeof window !== 'undefined' ? localStorage.getItem('zapflow_pending_question') : null;
      if (!rawPending) return baseNodes;

      localStorage.removeItem('zapflow_pending_question');
      try {
        const pending = JSON.parse(rawPending);
        const newNode = {
          id: `question-${Date.now()}`,
          type: 'question',
          position: { x: 260, y: 180 },
          data: {
            questionText: pending.questionText || '',
            fieldName: pending.fieldName || 'consumo',
            timeoutMinutes: 0,
            onDelete: handleDeleteNode,
            onChange: handleUpdateNodeData,
            availableTags: tagsData,
            availableSectors: sectorsData,
            availableUsers: usersData,
            availableFlows: flowsData
          }
        };
        return [...baseNodes, newNode];
      } catch {
        return baseNodes;
      }
    },
    [handleDeleteNode, handleUpdateNodeData]
  );

  const hydrateNodes = useCallback(
    (rawNodes: any[], tagsData: any[], sectorsData: any[], usersData: any[], flowsData: any[]) => {
      return (rawNodes || []).map((n) => {
        const normalizedType = n.type === 'trigger' ? 'start' : n.type;
        const normalizedData =
          normalizedType === 'question'
            ? {
                ...n.data,
                fieldName: n.data?.fieldName !== undefined ? n.data.fieldName : 'consumo',
                timeoutMinutes: Number(n.data?.timeoutMinutes || 0)
              }
            : normalizedType === 'business_hours'
            ? {
                ...n.data,
                days: Array.isArray(n.data?.days) && n.data.days.length > 0 ? n.data.days : [1, 2, 3, 4, 5],
                startTime: n.data?.startTime || '08:00',
                endTime: n.data?.endTime || '18:00'
              }
            : { ...n.data };

        return {
          ...n,
          type: normalizedType,
          data: {
            ...normalizedData,
            onDelete: handleDeleteNode,
            onChange: handleUpdateNodeData,
            availableTags: tagsData,
            availableSectors: sectorsData,
            availableUsers: usersData,
            availableFlows: flowsData
          }
        };
      });
    },
    [handleDeleteNode, handleUpdateNodeData]
  );

  const loadFlowIntoCanvas = useCallback(
    (flow: any, tagsData: any[], sectorsData: any[], usersData: any[], flowsData: any[]) => {
      setSelectedFlowId(flow.id);
      setFlowName(flow.name || 'Fluxo sem nome');

      const hasAutoPrefix =
        typeof flow.trigger_keyword === 'string' && flow.trigger_keyword.startsWith('auto:');

      if (flow.trigger_type === 'welcome') {
        setTriggerType('welcome');
        setTriggerKeyword('');
      } else if (flow.trigger_type === 'keyword' || hasAutoPrefix) {
        setTriggerType('keyword');
        setTriggerKeyword(hasAutoPrefix ? flow.trigger_keyword.slice(5) : flow.trigger_keyword || '');
      } else {
        setTriggerType('manual');
        setTriggerKeyword('');
      }

      setMatchMode(flow.match_mode || 'contains');
      setIsActive(Boolean(flow.is_active));
      setIsSubflow(Boolean(flow.is_subflow));

      const parsedNodes = Array.isArray(flow.nodes)
        ? flow.nodes
        : typeof flow.nodes === 'string'
        ? JSON.parse(flow.nodes)
        : [];
      const parsedEdges = Array.isArray(flow.edges)
        ? flow.edges
        : typeof flow.edges === 'string'
        ? JSON.parse(flow.edges)
        : [];

      const hydrated = hydrateNodes(parsedNodes, tagsData, sectorsData, usersData, flowsData);
      setNodes(applyPendingQuestionIfAny(hydrated, tagsData, sectorsData, usersData, flowsData));
      setEdges(parsedEdges);
      setViewMode('editor');
    },
    [hydrateNodes, applyPendingQuestionIfAny, setNodes, setEdges]
  );

  const fetchAllResources = useCallback(async () => {
    setLoadingList(true);
    try {
      const [fRes, tRes, sRes, uRes, cfRes] = await Promise.all([
        supabase.from('flows').select('*').order('created_at', { ascending: false }),
        supabase.from('tags').select('*').order('name'),
        supabase.from('sectors').select('*').order('name'),
        supabase.from('profiles').select('id, full_name'),
        supabase
          .from('custom_field_definitions')
          .select('field_key, label, default_question')
          .order('created_at', { ascending: true })
      ]);

      const fData = fRes.data || [];
      const tData = tRes.data || [];
      const sData = sRes.data || [];
      const uData = uRes.data || [];
      const cfData =
        !cfRes.error && cfRes.data && cfRes.data.length > 0 ? cfRes.data : FALLBACK_FIELDS;

      setFlows(fData);
      setTags(tData);
      setSectors(sData);
      setUsers(uData);
      setSavedFields(cfData);

      const hasPendingQuestion =
        typeof window !== 'undefined' && Boolean(localStorage.getItem('zapflow_pending_question'));
      if (hasPendingQuestion) {
        if (fData.length > 0) {
          loadFlowIntoCanvas(fData[0], tData, sData, uData, fData);
        } else {
          const startId = `start-${Date.now()}`;
          const initial = hydrateNodes(
            [{ id: startId, type: 'start', position: { x: 80, y: 160 }, data: { label: 'INÍCIO' } }],
            tData,
            sData,
            uData,
            fData
          );
          setNodes(applyPendingQuestionIfAny(initial, tData, sData, uData, fData));
          setEdges([]);
          setViewMode('editor');
        }
      }
    } finally {
      setLoadingList(false);
    }
  }, [loadFlowIntoCanvas, hydrateNodes, applyPendingQuestionIfAny, setNodes, setEdges]);

  useEffect(() => {
    fetchAllResources();
  }, []);

  const onConnect = useCallback(
    (params: Connection) => {
      if (!params.source || !params.target || params.source === params.target) return;
      const strokeColor =
        params.sourceHandle === 'true' || params.sourceHandle === 'open'
          ? '#059669'
          : params.sourceHandle === 'false'
          ? '#e11d48'
          : params.sourceHandle === 'timeout'
          ? '#d97706'
          : '#4f46e5';

      setEdges((eds: any[]) =>
        addEdge(
          {
            ...params,
            id: `edge-${params.source}-${params.sourceHandle || 'out'}-${params.target}-${Date.now()}`,
            animated: true,
            style: { strokeWidth: 2, stroke: strokeColor },
            markerEnd: { type: MarkerType.ArrowClosed, color: strokeColor }
          },
          eds
        )
      );
    },
    [setEdges]
  );

  const onEdgeClick = useCallback(
    (_: React.MouseEvent, edge: Edge) => {
      if (confirm('Remover esta linha de ligação?')) {
        setEdges((eds: any[]) => eds.filter((e) => e.id !== edge.id));
      }
    },
    [setEdges]
  );

  const addNode = (type: string, customInitData: any = {}) => {
    if (type === 'start') {
      const alreadyHasStart = nodes.some((n: any) => n.type === 'start' || n.type === 'trigger');
      if (alreadyHasStart) {
        alert('Este fluxo já possui um bloco INÍCIO.');
        return;
      }
    }

    const firstField = savedFields[0];
    const id = `${type}-${Date.now()}`;
    const offset = (nodes.length % 6) * 35;
    const defaultData: any =
      type === 'start'
        ? { label: 'INÍCIO' }
        : type === 'message'
        ? { text: '' }
        : type === 'question'
        ? {
            questionText: firstField?.default_question || '',
            fieldName: firstField?.field_key || 'consumo',
            timeoutMinutes: 0
          }
        : type === 'business_hours'
        ? {
            days: [1, 2, 3, 4, 5],
            startTime: '08:00',
            endTime: '18:00'
          }
        : type === 'condition'
        ? {
            conditionType: 'field',
            fieldName: 'ultima_resposta',
            operator: 'equals',
            value: ''
          }
        : type === 'media'
        ? { mediaType: customInitData.mediaType || 'image', mediaUrl: '', caption: '', fileName: '', mimeType: '' }
        : type === 'delay'
        ? { seconds: 5 }
        : type === 'weighted_split'
        ? {
            branches: [
              { id: `b1-${Date.now()}`, label: 'Caminho A', weight: 50 },
              { id: `b2-${Date.now() + 1}`, label: 'Caminho B', weight: 50 }
            ]
          }
        : {};

    const newNode = {
      id,
      type,
      position: { x: 140 + offset, y: 120 + offset },
      data: {
        ...defaultData,
        ...customInitData,
        onDelete: handleDeleteNode,
        onChange: handleUpdateNodeData,
        availableTags: tags,
        availableSectors: sectors,
        availableUsers: users,
        availableFlows: flows
      }
    };

    setNodes((nds: any[]) => [...nds, newNode]);
  };

  const handleCreateNewFlow = () => {
    setSelectedFlowId('');
    setFlowName('Novo Fluxo');
    setTriggerType('manual');
    setMatchMode('contains');
    setTriggerKeyword('');
    setIsActive(true);
    setIsSubflow(false);
    const startId = `start-${Date.now()}`;
    setNodes(
      hydrateNodes(
        [{ id: startId, type: 'start', position: { x: 80, y: 160 }, data: { label: 'INÍCIO' } }],
        tags,
        sectors,
        users,
        flows
      )
    );
    setEdges([]);
    setViewMode('editor');
  };

  const handleSaveFlow = async () => {
    if (!flowName.trim()) {
      alert('Dê um nome para este fluxo.');
      return;
    }

    setSaving(true);
    try {
      const cleanNodes = nodes.map(({ id, type, position, data }: any) => {
        const {
          onDelete,
          onChange,
          availableTags,
          availableSectors,
          availableUsers,
          availableFlows,
          availableVars: _ignoreVars,
          ...restData
        } = data || {};
        const normalizedType = type === 'trigger' ? 'start' : type;
        if (normalizedType === 'question' && restData.fieldName === undefined) {
          restData.fieldName = 'consumo';
        }
        return {
          id,
          type: normalizedType,
          position,
          data: restData
        };
      });

      const cleanKw = triggerKeyword.trim();
      const payload = {
        name: flowName.trim(),
        trigger_type: triggerType,
        match_mode: matchMode,
        trigger_keyword:
          triggerType === 'keyword' && (matchMode === 'any' || cleanKw)
            ? `auto:${cleanKw}`
            : null,
        is_active: isActive,
        is_subflow: isSubflow,
        nodes: cleanNodes,
        edges
      };

      if (selectedFlowId) {
        const { error } = await supabase.from('flows').update(payload).eq('id', selectedFlowId);
        if (error) throw error;
      } else {
        const { data: created, error } = await supabase
          .from('flows')
          .insert(payload)
          .select()
          .single();
        if (error) throw error;
        setSelectedFlowId(created.id);
      }

      await fetchAllResources();
      alert('Fluxo salvo com sucesso!');
    } catch (err: any) {
      alert('Erro ao salvar fluxo: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteFlowById = async (idToDelete: string, nameToDelete: string) => {
    if (!idToDelete) return;
    if (!confirm(`Excluir permanentemente o fluxo "${nameToDelete}"?`)) return;
    await supabase.from('flows').delete().eq('id', idToDelete);
    if (selectedFlowId === idToDelete) {
      setSelectedFlowId('');
      setViewMode('list');
    }
    await fetchAllResources();
  };

  const handleToggleFlowActive = async (flow: any) => {
    await supabase.from('flows').update({ is_active: !flow.is_active }).eq('id', flow.id);
    await fetchAllResources();
  };

  // ================= VISÃO 1: LISTA DE FLUXOS =================
  if (viewMode === 'list') {
    const filteredFlows = flows.filter((f) =>
      String(f.name || '')
        .toLowerCase()
        .includes(listSearch.trim().toLowerCase())
    );

    const getTriggerLabel = (flow: any) => {
      if (flow.is_subflow) {
        return { text: 'Subfluxo', badge: 'bg-purple-50 text-purple-700 border-purple-200' };
      }
      if (flow.trigger_type === 'welcome') {
        return { text: 'Boas-vindas (1º contato)', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
      }
      const hasAuto = typeof flow.trigger_keyword === 'string' && flow.trigger_keyword.startsWith('auto:');
      if (flow.trigger_type === 'keyword' || hasAuto) {
        const kw = hasAuto ? flow.trigger_keyword.slice(5) : flow.trigger_keyword || '';
        return {
          text: flow.match_mode === 'any' ? 'Qualquer mensagem' : `Palavra-chave: ${kw}`,
          badge: 'bg-indigo-50 text-indigo-700 border-indigo-200'
        };
      }
      return { text: 'Disparo Manual / Chat', badge: 'bg-slate-100 text-slate-600 border-slate-200' };
    };

    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_2px_12px_rgba(15,23,42,0.04)] flex flex-col h-[calc(100vh-3rem)] overflow-hidden">
        {/* Cabeçalho da Lista de Fluxos */}
        <div className="px-6 py-5 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center">
              <Workflow size={20} />
            </span>
            <div>
              <h2 className="font-display font-bold text-slate-900 text-lg">
                Meus Fluxos de Automação
              </h2>
              <p className="text-xs text-slate-500">
                Gerencie, edite ou crie novos fluxos visuais de mensagens, áudios, mídias e perguntas.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                className="bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 w-56"
                placeholder="Buscar fluxo pelo nome..."
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
              />
            </div>

            <button
              type="button"
              onClick={handleCreateNewFlow}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 shadow-sm transition-colors"
            >
              <Plus size={15} /> Criar Novo Fluxo
            </button>
          </div>
        </div>

        {/* Lista de Fluxos Criados */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-50/50">
          {loadingList ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-400 gap-2">
              <Loader2 size={16} className="animate-spin" /> Carregando fluxos salvos...
            </div>
          ) : filteredFlows.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <Sparkles size={22} />
              </div>
              <h3 className="font-display font-bold text-slate-900 text-sm">
                {listSearch ? 'Nenhum fluxo encontrado' : 'Você ainda não criou nenhum fluxo'}
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Crie fluxos visuais com mensagens, áudios, fotos, documentos e perguntas automáticas para seus clientes.
              </p>
              <button
                type="button"
                onClick={handleCreateNewFlow}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
              >
                <Plus size={14} /> Criar Primeiro Fluxo
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredFlows.map((flow) => {
                const triggerInfo = getTriggerLabel(flow);
                const parsedNodes = Array.isArray(flow.nodes)
                  ? flow.nodes
                  : typeof flow.nodes === 'string'
                  ? JSON.parse(flow.nodes)
                  : [];

                return (
                  <div
                    key={flow.id}
                    className="bg-white border border-slate-200/90 hover:border-indigo-300 rounded-2xl p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)] flex flex-col justify-between gap-4 transition-all"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display font-bold text-slate-900 text-sm leading-snug">
                          {flow.name}
                        </h3>

                        <button
                          type="button"
                          onClick={() => handleToggleFlowActive(flow)}
                          className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border transition-colors shrink-0 ${
                            flow.is_active
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                          }`}
                          title="Clique para ativar ou desativar"
                        >
                          {flow.is_active ? '● Ativo' : '○ Inativo'}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border ${triggerInfo.badge}`}
                        >
                          {triggerInfo.text}
                        </span>
                        <span className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200/80 px-2.5 py-1 rounded-lg flex items-center gap-1">
                          <Layers size={11} /> {parsedNodes.length} bloco(s)
                        </span>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => loadFlowIntoCanvas(flow, tags, sectors, users, flows)}
                        className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Pencil size={13} /> Editar Fluxo
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteFlowById(flow.id, flow.name)}
                        className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:text-red-600 hover:bg-red-50 hover:border-red-200 transition-colors"
                        title="Excluir fluxo"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ================= VISÃO 2: EDITOR VISUAL DO FLUXO =================
  const hasStartNode = nodes.some((n: any) => n.type === 'start' || n.type === 'trigger');
  const startNode = nodes.find((n: any) => n.type === 'start' || n.type === 'trigger');
  const isStartConnected = startNode ? edges.some((e: any) => e.source === startNode.id) : false;

  return (
    <FlowFieldsContext.Provider value={savedFields}>
      <FlowVarsContext.Provider value={availableVars}>
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_2px_12px_rgba(15,23,42,0.04)] flex flex-col h-[calc(100vh-3rem)] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200/80 bg-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  fetchAllResources();
                  setViewMode('list');
                }}
                className="border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5"
              >
                <ArrowLeft size={14} /> Voltar para Fluxos
              </button>

              <input
                className="border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-900 w-44 focus:outline-none focus:border-indigo-500"
                value={flowName}
                onChange={(e) => setFlowName(e.target.value)}
                placeholder="Nome do Fluxo"
              />

              <select
                className="border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50"
                value={triggerType}
                onChange={(e) => setTriggerType(e.target.value as any)}
              >
                <option value="manual">Disparo Manual / Chat</option>
                <option value="keyword">Palavra-chave</option>
                <option value="welcome">Boas-vindas (1º contato)</option>
              </select>

              {triggerType === 'keyword' && (
                <>
                  <select
                    className="border border-slate-200 rounded-xl px-2 py-1.5 text-xs text-slate-700 bg-white"
                    value={matchMode}
                    onChange={(e) => setMatchMode(e.target.value as any)}
                  >
                    <option value="contains">Contém</option>
                    <option value="exact">Exata</option>
                    <option value="starts_with">Começa com</option>
                    <option value="any">Qualquer msg</option>
                  </select>

                  {matchMode !== 'any' && (
                    <input
                      className="border border-indigo-200 bg-indigo-50/40 rounded-xl px-3 py-1.5 text-xs w-40 focus:outline-none focus:border-indigo-500"
                      value={triggerKeyword}
                      onChange={(e) => setTriggerKeyword(e.target.value)}
                      placeholder="solar, orçamento, valor..."
                    />
                  )}
                </>
              )}

              <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200/70">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                Ativo
              </label>

              <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200/70">
                <input
                  type="checkbox"
                  checked={isSubflow}
                  onChange={(e) => setIsSubflow(e.target.checked)}
                />
                Subfluxo
              </label>
            </div>

            <div className="flex items-center gap-2">
              {selectedFlowId && (
                <button
                  type="button"
                  onClick={() => handleDeleteFlowById(selectedFlowId, flowName)}
                  className="border border-slate-200 text-slate-500 hover:text-red-600 hover:bg-red-50 p-2 rounded-xl text-xs"
                  title="Excluir este fluxo"
                >
                  <Trash2 size={14} />
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveFlow}
                disabled={saving}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm"
              >
                <Save size={14} /> {saving ? 'Salvando...' : 'Salvar Fluxo'}
              </button>
            </div>
          </div>

          <div className="px-4 py-2.5 border-b border-slate-200/80 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => addNode('start')}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5"
              >
                <Play size={11} fill="currentColor" /> INÍCIO
              </button>
              <button
                type="button"
                onClick={() => addNode('message')}
                className="bg-white hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200 px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1.5"
              >
                <MessageSquare size={12} className="text-blue-600" /> Texto
              </button>
              <button
                type="button"
                onClick={() => addNode('media', { mediaType: 'image' })}
                className="bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1.5"
              >
                <ImageIcon size={12} className="text-indigo-600" /> Foto
              </button>
              <button
                type="button"
                onClick={() => addNode('media', { mediaType: 'audio' })}
                className="bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-700 border border-slate-200 px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1.5"
              >
                <Mic size={12} className="text-rose-600" /> Áudio
              </button>
              <button
                type="button"
                onClick={() => addNode('media', { mediaType: 'video' })}
                className="bg-white hover:bg-amber-50 text-slate-700 hover:text-amber-700 border border-slate-200 px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1.5"
              >
                <Video size={12} className="text-amber-600" /> Vídeo
              </button>
              <button
                type="button"
                onClick={() => addNode('media', { mediaType: 'document' })}
                className="bg-white hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 border border-slate-200 px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1.5"
              >
                <FileText size={12} className="text-emerald-600" /> Documento
              </button>
              <button
                type="button"
                onClick={() => addNode('question')}
                className="bg-cyan-50 hover:bg-cyan-100 text-cyan-800 border border-cyan-200 px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5"
              >
                <HelpCircle size={12} className="text-cyan-600" /> Pergunta
              </button>
              <button
                type="button"
                onClick={() => addNode('business_hours')}
                className="bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5"
              >
                <CalendarClock size={12} className="text-sky-600" /> Horário
              </button>
              <button
                type="button"
                onClick={() => addNode('condition')}
                className="bg-violet-50 hover:bg-violet-100 text-violet-800 border border-violet-200 px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5"
              >
                <Split size={12} className="text-violet-600" /> Condição
              </button>
              <button
                type="button"
                onClick={() => addNode('delay')}
                className="bg-white hover:bg-amber-50 text-slate-700 border border-slate-200 px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1.5"
              >
                <Clock size={12} className="text-amber-600" /> Espera
              </button>
              <button
                type="button"
                onClick={() => addNode('tag')}
                className="bg-white hover:bg-pink-50 text-slate-700 border border-slate-200 px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1.5"
              >
                <Tag size={12} className="text-pink-600" /> Tag
              </button>
              <button
                type="button"
                onClick={() => addNode('assign')}
                className="bg-white hover:bg-teal-50 text-slate-700 border border-slate-200 px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1.5"
              >
                <UserCheck size={12} className="text-teal-600" /> Transferir
              </button>
              <button
                type="button"
                onClick={() => addNode('weighted_split')}
                className="bg-white hover:bg-orange-50 text-slate-700 border border-slate-200 px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1.5"
              >
                <GitBranch size={12} className="text-orange-600" /> Divisão (%)
              </button>
              <button
                type="button"
                onClick={() => addNode('subflow')}
                className="bg-white hover:bg-purple-50 text-slate-700 border border-slate-200 px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1.5"
              >
                <Workflow size={12} className="text-purple-600" /> Subfluxo
              </button>
            </div>

            <div className="flex items-center gap-1.5 text-[11px]">
              {hasStartNode && isStartConnected ? (
                <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 size={13} /> Pronto para disparo
                </span>
              ) : (
                <span className="text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1 rounded-full flex items-center gap-1.5 font-semibold">
                  <AlertCircle size={13} /> Ligue o bloco INÍCIO
                </span>
              )}
            </div>
          </div>

          <div className="flex-1 relative bg-[#F8FAFC]">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onEdgeClick={onEdgeClick}
              nodeTypes={nodeTypes}
              fitView
            >
              <Background gap={20} size={1.2} color="#CBD5E1" />
              <Controls />
              <MiniMap zoomable pannable nodeColor="#CBD5E1" maskColor="rgba(248, 250, 252, 0.7)" />
            </ReactFlow>
          </div>
        </div>
      </FlowVarsContext.Provider>
    </FlowFieldsContext.Provider>
  );
}