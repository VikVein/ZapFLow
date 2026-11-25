'use client';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Search,
  RefreshCw,
  Send,
  Paperclip,
  Image as ImageIcon,
  Video,
  FileText,
  Mic,
  Square,
  X,
  Play,
  Pause,
  Pencil,
  Check,
  Bot,
  Loader2,
  Download,
  Workflow,
  Volume2,
  VolumeX,
  Users,
  Bell,
  BellOff
} from 'lucide-react';

interface ChatPanelProps {
  leads: any[];
  selectedLeadId: string;
  setSelectedLeadId: (id: string) => void;
  messages: any[];
  sectors: any[];
  profiles: any[];
  currentUserId: string;
  tags: any[];
  leadTags: any[];
  onRefreshData: () => Promise<void>;
  onRefreshMessages: (leadId: string) => Promise<void>;
  supabase: any;
  backendUrl: string;
}

interface LatestMsgInfo {
  id?: string;
  lead_id: string;
  content: string;
  media_type: string;
  sender_type: string;
  created_at: string;
}

const LAST_READ_STORAGE_KEY = 'zapflow_chat_last_read_v1';
const SOUND_PREF_STORAGE_KEY = 'zapflow_chat_sound_enabled_v1';
const MUTED_LEADS_STORAGE_KEY = 'zapflow_chat_muted_leads_v1';

function isGroupLead(lead: any) {
  return (
    String(lead?.phone || '').endsWith('@g.us') ||
    Boolean(lead?.custom_fields?.is_group)
  );
}

function getLeadMutedFlag(lead: any, localMutedMap: Record<string, boolean>) {
  if (!lead) return false;
  if (typeof localMutedMap[lead.id] === 'boolean') {
    return localMutedMap[lead.id];
  }
  return Boolean(lead?.custom_fields?.muted);
}

function parseGroupSenderPrefix(rawContent: string) {
  const text = String(rawContent || '');
  const match = text.match(/^\[([^\]]+)\]:\s*([\s\S]*)$/);
  if (!match) {
    return { senderName: '', body: text };
  }
  return { senderName: match[1].trim(), body: match[2] };
}

function getInitials(name: string) {
  const clean = String(name || 'C').trim();
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatMessagePreview(msg?: LatestMsgInfo) {
  if (!msg) return '';
  const { senderName, body } = parseGroupSenderPrefix(msg.content || '');
  const prefix = senderName ? `${senderName}: ` : '';
  const content = body.trim();

  if (msg.media_type === 'audio') return `${prefix}🎤 Áudio`;
  if (msg.media_type === 'image') {
    return content && content !== '[Imagem]' && content !== '[Imagem enviada]'
      ? `${prefix}📷 ${content}`
      : `${prefix}📷 Foto`;
  }
  if (msg.media_type === 'video') {
    return content && content !== '[Vídeo]' && content !== '[Vídeo enviado]'
      ? `${prefix}🎥 ${content}`
      : `${prefix}🎥 Vídeo`;
  }
  if (msg.media_type === 'document') {
    const clean = content.replace(/^📄\s*/, '');
    return `${prefix}📄 ${clean || 'Documento'}`;
  }
  return `${prefix}${content}`;
}

function formatShortTime(isoDate?: string) {
  if (!isoDate) return '';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  if (isToday) {
    return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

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

function IncomingMediaBubble({
  msg,
  backendUrl,
  supabase,
  isGroupIncoming
}: {
  msg: any;
  backendUrl: string;
  supabase: any;
  isGroupIncoming?: boolean;
}) {
  const [resolvedSrc, setResolvedSrc] = useState<string>('');
  const [loadingMedia, setLoadingMedia] = useState<boolean>(false);
  const [mediaError, setMediaError] = useState<boolean>(false);
  const [retryCount, setRetryCount] = useState<number>(0);

  const parsedContent = isGroupIncoming
    ? parseGroupSenderPrefix(msg.content || '')
    : { senderName: '', body: String(msg.content || '') };

  const displayBody = parsedContent.body;
  const senderLabel = parsedContent.senderName;

  const rawUrl = String(msg.media_url || '').trim();
  const isHttpUrl = rawUrl.startsWith('http://') || rawUrl.startsWith('https://');
  const isDocument =
    msg.media_type === 'document' ||
    (Boolean(rawUrl) && displayBody.startsWith('📄 '));

  useEffect(() => {
    if (isHttpUrl) {
      setResolvedSrc(rawUrl);
      setMediaError(false);
      return;
    }
    if (!rawUrl || !rawUrl.startsWith('{')) return;

    let cancelled = false;
    let createdObjectUrl = '';
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    (async () => {
      setLoadingMedia(true);
      setMediaError(false);
      try {
        const messageKey = JSON.parse(rawUrl);
        let token = typeof window !== 'undefined' ? (window as any).__zapflowToken || '' : '';
        if (!token && supabase?.auth) {
          const { data: sess } = await supabase.auth.getSession();
          token = sess?.session?.access_token || '';
        }

        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;

        const res = await fetch(`${backendUrl}/media-base64`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ messageKey }),
          signal: controller.signal
        });
        const data = await res.json();
        if (!res.ok || !data?.base64) {
          throw new Error(data?.error || 'Falha ao carregar mídia');
        }
        if (!cancelled) {
          const defaultMime =
            msg.media_type === 'image'
              ? 'image/jpeg'
              : msg.media_type === 'video'
              ? 'video/mp4'
              : msg.media_type === 'audio'
              ? 'audio/ogg'
              : 'application/pdf';
          const returnedMime = String(data.mimetype || '').trim();
          const mime =
            !returnedMime || returnedMime === 'application/octet-stream'
              ? defaultMime
              : returnedMime;
          const cleanB64 = String(data.base64).replace(/^data:[^;]+;base64,/, '');
          const byteChars = atob(cleanB64);
          const byteNumbers = new Array(byteChars.length);
          for (let i = 0; i < byteChars.length; i++) {
            byteNumbers[i] = byteChars.charCodeAt(i);
          }
          const blob = new Blob([new Uint8Array(byteNumbers)], { type: mime });
          createdObjectUrl = URL.createObjectURL(blob);
          setResolvedSrc(createdObjectUrl);
        }
      } catch {
        if (!cancelled) setMediaError(true);
      } finally {
        clearTimeout(timeoutId);
        if (!cancelled) setLoadingMedia(false);
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
      controller.abort();
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [rawUrl, isHttpUrl, backendUrl, supabase, msg.media_type, retryCount]);

  const senderHeader = senderLabel ? (
    <div className="text-[11px] font-bold text-indigo-600 mb-1">{senderLabel}</div>
  ) : null;

  if (msg.media_type === 'audio') {
    return (
      <div>
        {senderHeader}
        {loadingMedia ? (
          <div className="text-[11px] opacity-75 py-1 flex items-center gap-1.5">
            <Loader2 size={12} className="animate-spin" /> Carregando áudio...
          </div>
        ) : resolvedSrc ? (
          <audio controls preload="metadata" src={resolvedSrc} className="max-w-[240px] h-8" />
        ) : (
          <div className="flex items-center gap-2 text-xs">
            <span>{displayBody || '[Áudio]'}</span>
            {mediaError && rawUrl.startsWith('{') && (
              <button
                type="button"
                onClick={() => setRetryCount((c) => c + 1)}
                className="text-[10px] underline font-semibold opacity-80 hover:opacity-100"
              >
                Tentar novamente
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  if (msg.media_type === 'image') {
    return (
      <div className="space-y-1.5">
        {senderHeader}
        {resolvedSrc ? (
          <img
            src={resolvedSrc}
            alt="Imagem"
            className="max-w-[260px] max-h-60 rounded-xl object-cover border border-black/10"
          />
        ) : (
          <div className="text-[11px] opacity-75 flex items-center gap-2">
            <span>{loadingMedia ? 'Carregando foto...' : '[Imagem]'}</span>
            {mediaError && rawUrl.startsWith('{') && (
              <button
                type="button"
                onClick={() => setRetryCount((c) => c + 1)}
                className="text-[10px] underline font-semibold"
              >
                Tentar novamente
              </button>
            )}
          </div>
        )}
        {displayBody && displayBody !== '[Imagem]' && displayBody !== '[Imagem enviada]' && (
          <p className="text-xs whitespace-pre-wrap">{displayBody}</p>
        )}
      </div>
    );
  }

  if (msg.media_type === 'video') {
    return (
      <div className="space-y-1.5">
        {senderHeader}
        {resolvedSrc ? (
          <video
            controls
            src={resolvedSrc}
            className="max-w-[260px] max-h-60 rounded-xl bg-black"
          />
        ) : (
          <div className="text-[11px] opacity-75">[Vídeo]</div>
        )}
        {displayBody && displayBody !== '[Vídeo]' && displayBody !== '[Vídeo enviado]' && (
          <p className="text-xs whitespace-pre-wrap">{displayBody}</p>
        )}
      </div>
    );
  }

  if (isDocument) {
    const cleanDocTitle = String(displayBody || 'Documento').replace(/^📄\s*/, '');
    return (
      <div className="space-y-1">
        {senderHeader}
        <div className="flex items-center gap-2.5 bg-black/10 rounded-xl px-3 py-2 text-xs font-medium">
          <FileText size={16} className="shrink-0" />
          <span className="truncate max-w-[190px]">{cleanDocTitle}</span>
          {loadingMedia ? (
            <Loader2 size={14} className="animate-spin shrink-0 opacity-75" />
          ) : (
            resolvedSrc && (
              <a
                href={resolvedSrc}
                download={cleanDocTitle.split(' — ')[0] || 'documento.pdf'}
                target="_blank"
                rel="noreferrer"
                className="p-1.5 rounded-lg bg-white/20 hover:bg-white/30 shrink-0"
                title="Baixar documento"
              >
                <Download size={14} />
              </a>
            )
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      {senderHeader}
      <p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words">{displayBody}</p>
    </div>
  );
}

export default function ChatPanel({
  leads,
  selectedLeadId,
  setSelectedLeadId,
  messages,
  sectors,
  profiles,
  currentUserId,
  tags,
  leadTags,
  onRefreshData,
  onRefreshMessages,
  supabase,
  backendUrl
}: ChatPanelProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [botFilter, setBotFilter] = useState<'all' | 'active' | 'paused' | 'muted'>('all');
  const [textInput, setTextInput] = useState('');
  const [sending, setSending] = useState(false);
  const [syncingChats, setSyncingChats] = useState(false);

  const [latestMsgByLead, setLatestMsgByLead] = useState<Record<string, LatestMsgInfo>>({});
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [mutedLeadsMap, setMutedLeadsMap] = useState<Record<string, boolean>>({});
  const [togglingMuteId, setTogglingMuteId] = useState<string>('');

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');

  const [flowModalOpen, setFlowModalOpen] = useState(false);
  const [availableFlows, setAvailableFlows] = useState<any[]>([]);
  const [flowSearch, setFlowSearch] = useState('');
  const [loadingFlows, setLoadingFlows] = useState(false);
  const [sendingFlowId, setSendingFlowId] = useState<string>('');

  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<{
    mediaType: 'image' | 'video' | 'document';
    mediaUrl: string;
    fileName: string;
    mimeType: string;
    caption: string;
  } | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);

  const [recordingAudio, setRecordingAudio] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const selectedAttachTypeRef = useRef<'image' | 'video' | 'document'>('image');
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const selectedLeadIdRef = useRef<string>(selectedLeadId);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const mutedLeadsRef = useRef<Record<string, boolean>>(mutedLeadsMap);
  const leadsRef = useRef<any[]>(leads);
  const seenMessageIdsRef = useRef<Set<string>>(new Set());
  const initialSyncDoneRef = useRef<boolean>(false);
  const initialGroupSyncRef = useRef<boolean>(false);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const wavSessionRef = useRef<{
    stream: MediaStream;
    audioCtx: AudioContext;
    processor: ScriptProcessorNode;
    source: MediaStreamAudioSourceNode;
    chunks: Float32Array[];
    sampleRate: number;
  } | null>(null);

  // Sempre obtém o token JWT válido da sessão atual do Supabase
  const getAuthHeaders = useCallback(
    async (extraHeaders: Record<string, string> = {}) => {
      let token = '';
      try {
        if (supabase?.auth) {
          const { data } = await supabase.auth.getSession();
          token = data?.session?.access_token || '';
        }
      } catch {
        // ignora
      }
      if (!token && typeof window !== 'undefined') {
        token = (window as any).__zapflowToken || '';
      }
      if (token && typeof window !== 'undefined') {
        (window as any).__zapflowToken = token;
      }
      return {
        ...extraHeaders,
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      };
    },
    [supabase]
  );

  useEffect(() => {
    selectedLeadIdRef.current = selectedLeadId;
  }, [selectedLeadId]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    mutedLeadsRef.current = mutedLeadsMap;
  }, [mutedLeadsMap]);

  useEffect(() => {
    leadsRef.current = leads;
    setMutedLeadsMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const l of leads) {
        if (typeof l?.custom_fields?.muted === 'boolean' && next[l.id] !== l.custom_fields.muted) {
          next[l.id] = l.custom_fields.muted;
          changed = true;
        }
      }
      if (changed && typeof window !== 'undefined') {
        localStorage.setItem(MUTED_LEADS_STORAGE_KEY, JSON.stringify(next));
      }
      return changed ? next : prev;
    });
  }, [leads]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const savedPref = localStorage.getItem(SOUND_PREF_STORAGE_KEY);
    if (savedPref === 'false') {
      setSoundEnabled(false);
    }

    try {
      const savedMuted = localStorage.getItem(MUTED_LEADS_STORAGE_KEY);
      if (savedMuted) {
        const parsedMuted = JSON.parse(savedMuted);
        if (parsedMuted && typeof parsedMuted === 'object') {
          setMutedLeadsMap(parsedMuted);
        }
      }
    } catch {
      // ignora
    }

    const unlockAudio = () => {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioCtx();
        }
        if (audioCtxRef.current.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => null);
        }
      } catch {
        // ignora
      }
    };

    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('keydown', unlockAudio);
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  const playNotificationSound = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => null);
      }

      const now = ctx.currentTime;

      const playTone = (freq: number, startOffset: number, duration: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + startOffset);

        gain.gain.setValueAtTime(0.0001, now + startOffset);
        gain.gain.exponentialRampToValueAtTime(0.18, now + startOffset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + duration + 0.02);
      };

      playTone(659.25, 0, 0.14);
      playTone(987.77, 0.11, 0.22);
    } catch {
      // ignora
    }
  }, []);

  const toggleNotificationSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem(SOUND_PREF_STORAGE_KEY, String(next));
    }
    if (next) {
      playNotificationSound();
    }
  };

  const getLastReadMap = useCallback((): Record<string, string> => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = localStorage.getItem(LAST_READ_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }, []);

  const markLeadAsRead = useCallback(
    (leadId: string, timestamp?: string) => {
      if (!leadId) return;
      setUnreadCounts((prev) => {
        if (!prev[leadId]) return prev;
        return { ...prev, [leadId]: 0 };
      });
      if (typeof window !== 'undefined') {
        const map = getLastReadMap();
        map[leadId] = timestamp || new Date().toISOString();
        localStorage.setItem(LAST_READ_STORAGE_KEY, JSON.stringify(map));
      }
    },
    [getLastReadMap]
  );

  const handleToggleLeadMute = async (lead: any, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!lead || togglingMuteId === lead.id) return;

    const currentMuted = getLeadMutedFlag(lead, mutedLeadsMap);
    const nextMuted = !currentMuted;

    setTogglingMuteId(lead.id);
    setMutedLeadsMap((prev) => {
      const next = { ...prev, [lead.id]: nextMuted };
      if (typeof window !== 'undefined') {
        localStorage.setItem(MUTED_LEADS_STORAGE_KEY, JSON.stringify(next));
      }
      return next;
    });

    if (nextMuted) {
      markLeadAsRead(lead.id);
    }

    try {
      const existingCustom =
        lead.custom_fields && typeof lead.custom_fields === 'object' ? lead.custom_fields : {};
      await supabase
        .from('leads')
        .update({
          custom_fields: {
            ...existingCustom,
            muted: nextMuted
          }
        })
        .eq('id', lead.id);
      await onRefreshData();
    } catch {
      // mantém estado local mesmo se falhar rede
    } finally {
      setTogglingMuteId('');
    }
  };

  const processNewMessages = useCallback(
    async (incomingBatch: LatestMsgInfo[]) => {
      if (!Array.isArray(incomingBatch) || incomingBatch.length === 0) return;

      const unseen = incomingBatch.filter((m) => m.id && !seenMessageIdsRef.current.has(m.id));
      if (unseen.length === 0) return;

      unseen.forEach((m) => {
        if (m.id) seenMessageIdsRef.current.add(m.id);
      });

      const chronological = [...unseen].sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      );

      setLatestMsgByLead((prev) => {
        const next = { ...prev };
        for (const msg of chronological) {
          const current = next[msg.lead_id];
          if (
            !current ||
            new Date(msg.created_at).getTime() >= new Date(current.created_at).getTime()
          ) {
            next[msg.lead_id] = msg;
          }
        }
        return next;
      });

      const incomingFromClients = chronological.filter((m) => m.sender_type === 'lead');

      if (incomingFromClients.length > 0) {
        const activeChatId = selectedLeadIdRef.current;
        const unreadIncrements: Record<string, number> = {};
        let refreshActiveChat = false;
        let hasUnmutedIncoming = false;

        for (const msg of incomingFromClients) {
          const leadObj = leadsRef.current.find((l) => l.id === msg.lead_id);
          const isLeadMuted = getLeadMutedFlag(leadObj, mutedLeadsRef.current);

          if (!isLeadMuted) {
            hasUnmutedIncoming = true;
          }

          if (msg.lead_id === activeChatId || isLeadMuted) {
            if (msg.lead_id === activeChatId) {
              refreshActiveChat = true;
            }
            markLeadAsRead(msg.lead_id, msg.created_at);
          } else {
            unreadIncrements[msg.lead_id] = (unreadIncrements[msg.lead_id] || 0) + 1;
          }
        }

        if (soundEnabledRef.current && hasUnmutedIncoming) {
          playNotificationSound();
        }

        if (Object.keys(unreadIncrements).length > 0) {
          setUnreadCounts((prev) => {
            const next = { ...prev };
            for (const [lid, count] of Object.entries(unreadIncrements)) {
              next[lid] = (next[lid] || 0) + count;
            }
            return next;
          });
        }

        await onRefreshData();
        if (refreshActiveChat && activeChatId) {
          await onRefreshMessages(activeChatId);
        }
      }
    },
    [playNotificationSound, markLeadAsRead, onRefreshData, onRefreshMessages]
  );

  useEffect(() => {
    if (initialGroupSyncRef.current) return;
    initialGroupSyncRef.current = true;
    (async () => {
      const headers = await getAuthHeaders();
      if (!headers.Authorization) return;
      await fetch(`${backendUrl}/sync-groups`, { method: 'POST', headers }).catch(() => null);
      await onRefreshData();
    })();
  }, [backendUrl, getAuthHeaders, onRefreshData]);

  useEffect(() => {
    let active = true;

    (async () => {
      const { data } = await supabase
        .from('messages')
        .select('id, lead_id, content, media_type, sender_type, created_at')
        .order('created_at', { ascending: false })
        .limit(500);

      if (!active || !data) return;

      const latestMap: Record<string, LatestMsgInfo> = {};
      const lastReadMap = getLastReadMap();
      let updatedReadMap = false;
      const initialUnread: Record<string, number> = {};

      for (const msg of data as LatestMsgInfo[]) {
        if (msg.id) seenMessageIdsRef.current.add(msg.id);
        if (!latestMap[msg.lead_id]) {
          latestMap[msg.lead_id] = msg;
        }

        const leadObj = leadsRef.current.find((l) => l.id === msg.lead_id);
        const isLeadMuted = getLeadMutedFlag(leadObj, mutedLeadsRef.current);

        if (msg.sender_type === 'lead' && !isLeadMuted) {
          const lastRead = lastReadMap[msg.lead_id];
          if (!lastRead) {
            lastReadMap[msg.lead_id] = new Date().toISOString();
            updatedReadMap = true;
          } else if (new Date(msg.created_at).getTime() > new Date(lastRead).getTime()) {
            initialUnread[msg.lead_id] = (initialUnread[msg.lead_id] || 0) + 1;
          }
        }
      }

      if (updatedReadMap && typeof window !== 'undefined') {
        localStorage.setItem(LAST_READ_STORAGE_KEY, JSON.stringify(lastReadMap));
      }

      if (selectedLeadIdRef.current) {
        initialUnread[selectedLeadIdRef.current] = 0;
      }

      setLatestMsgByLead(latestMap);
      setUnreadCounts(initialUnread);
      initialSyncDoneRef.current = true;
    })();

    const channel = supabase
      .channel('zapflow-chat-incoming-messages')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload: any) => {
          if (!initialSyncDoneRef.current || !payload?.new) return;
          processNewMessages([payload.new as LatestMsgInfo]);
        }
      )
      .subscribe();

    const pollInterval = setInterval(async () => {
      if (!initialSyncDoneRef.current) return;
      const { data } = await supabase
        .from('messages')
        .select('id, lead_id, content, media_type, sender_type, created_at')
        .order('created_at', { ascending: false })
        .limit(30);

      if (data && data.length > 0) {
        processNewMessages(data as LatestMsgInfo[]);
      }
    }, 3000);

    return () => {
      active = false;
      clearInterval(pollInterval);
      supabase.removeChannel(channel);
    };
  }, [supabase, getLastReadMap, processNewMessages]);

  useEffect(() => {
    setEditingName(false);
    setPendingAttachment(null);
    setAttachMenuOpen(false);
    setFlowModalOpen(false);
    if (selectedLeadId) {
      markLeadAsRead(selectedLeadId);
    }
  }, [selectedLeadId, markLeadAsRead]);

  useEffect(() => {
    if (!selectedLeadId || messages.length === 0) return;
    const lastMsg = messages[messages.length - 1];
    if (!lastMsg) return;
    if (lastMsg.id) seenMessageIdsRef.current.add(lastMsg.id);
    setLatestMsgByLead((prev) => ({
      ...prev,
      [selectedLeadId]: {
        id: lastMsg.id,
        lead_id: selectedLeadId,
        content: lastMsg.content,
        media_type: lastMsg.media_type,
        sender_type: lastMsg.sender_type,
        created_at: lastMsg.created_at
      }
    }));
  }, [messages, selectedLeadId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedLeadId]);

  useEffect(() => {
    if (!recordingAudio) {
      setRecordSeconds(0);
      return;
    }
    const timer = setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [recordingAudio]);

  const selectedLead = leads.find((l) => l.id === selectedLeadId) || null;
  const selectedIsGroup = selectedLead ? isGroupLead(selectedLead) : false;
  const selectedIsMuted = selectedLead ? getLeadMutedFlag(selectedLead, mutedLeadsMap) : false;

  const handleManualRefreshChats = async () => {
    setSyncingChats(true);
    try {
      const headers = await getAuthHeaders();
      await fetch(`${backendUrl}/sync-groups`, { method: 'POST', headers }).catch(() => null);
      await onRefreshData();
    } finally {
      setSyncingChats(false);
    }
  };

  const openSendFlowModal = async () => {
    setFlowModalOpen(true);
    setFlowSearch('');
    setLoadingFlows(true);
    try {
      const { data } = await supabase
        .from('flows')
        .select('*')
        .eq('is_subflow', false)
        .order('created_at', { ascending: false });
      setAvailableFlows(data || []);
    } finally {
      setLoadingFlows(false);
    }
  };

  const handleTriggerFlowInChat = async (flow: any) => {
    if (!selectedLead || sendingFlowId) return;
    setSendingFlowId(flow.id);
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`${backendUrl}/send-flow-to-lead`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          flowId: flow.id,
          leadId: selectedLead.id
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao disparar fluxo.');
      }
      setFlowModalOpen(false);
      setLatestMsgByLead((prev) => ({
        ...prev,
        [selectedLead.id]: {
          lead_id: selectedLead.id,
          content: `Fluxo "${flow.name}" enviado`,
          media_type: 'text',
          sender_type: 'bot',
          created_at: new Date().toISOString()
        }
      }));
      await onRefreshMessages(selectedLead.id);
      await onRefreshData();
    } catch (err: any) {
      alert(err.message || 'Erro ao enviar fluxo para este contato.');
    } finally {
      setSendingFlowId('');
    }
  };

  const filteredLeads = leads
    .filter((lead) => {
      const isMuted = getLeadMutedFlag(lead, mutedLeadsMap);
      if (botFilter === 'active' && lead.bot_paused) return false;
      if (botFilter === 'paused' && !lead.bot_paused) return false;
      if (botFilter === 'muted' && !isMuted) return false;
      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        String(lead.name || '').toLowerCase().includes(q) ||
        String(lead.phone || '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const aMuted = getLeadMutedFlag(a, mutedLeadsMap);
      const bMuted = getLeadMutedFlag(b, mutedLeadsMap);
      const aUnread = aMuted ? 0 : unreadCounts[a.id] || 0;
      const bUnread = bMuted ? 0 : unreadCounts[b.id] || 0;

      if (aUnread > 0 && bUnread === 0) return -1;
      if (bUnread > 0 && aUnread === 0) return 1;

      const aTime = new Date(
        latestMsgByLead[a.id]?.created_at || a.last_message_at || a.created_at || 0
      ).getTime();
      const bTime = new Date(
        latestMsgByLead[b.id]?.created_at || b.last_message_at || b.created_at || 0
      ).getTime();
      return bTime - aTime;
    });

  const totalUnreadAllChats = leads.reduce((acc, lead) => {
    if (getLeadMutedFlag(lead, mutedLeadsMap)) return acc;
    return acc + (unreadCounts[lead.id] || 0);
  }, 0);

  const selectedLeadTagIds = leadTags
    .filter((lt) => lt.lead_id === selectedLeadId)
    .map((lt) => lt.tag_id);

  const handleSaveLeadName = async () => {
    if (!selectedLead || !nameDraft.trim()) {
      setEditingName(false);
      return;
    }
    await supabase.from('leads').update({ name: nameDraft.trim() }).eq('id', selectedLead.id);
    setEditingName(false);
    await onRefreshData();
  };

  const handleToggleBotPaused = async () => {
    if (!selectedLead) return;
    await supabase
      .from('leads')
      .update({
        bot_paused: !selectedLead.bot_paused,
        flow_state: null
      })
      .eq('id', selectedLead.id);
    await onRefreshData();
  };

  const handleAddTagToLead = async (tagId: string) => {
    if (!selectedLead || !tagId) return;
    await supabase.from('lead_tags').upsert({
      lead_id: selectedLead.id,
      tag_id: tagId
    });
    await onRefreshData();
  };

  const handleRemoveTagFromLead = async (tagId: string) => {
    if (!selectedLead) return;
    await supabase
      .from('lead_tags')
      .delete()
      .eq('lead_id', selectedLead.id)
      .eq('tag_id', tagId);
    await onRefreshData();
  };

  const handleTransferLead = async (value: string) => {
    if (!selectedLead || !value) return;
    if (value.startsWith('sector:')) {
      const sectorId = value.slice(7);
      await supabase.from('leads').update({ sector_id: sectorId }).eq('id', selectedLead.id);
    } else if (value.startsWith('user:')) {
      const userId = value.slice(5);
      await supabase.from('leads').update({ assigned_to: userId }).eq('id', selectedLead.id);
    }
    await onRefreshData();
  };

  const openFilePicker = (type: 'image' | 'video' | 'document') => {
    selectedAttachTypeRef.current = type;
    setAttachMenuOpen(false);
    if (!fileInputRef.current) return;
    fileInputRef.current.accept =
      type === 'image'
        ? 'image/*'
        : type === 'video'
        ? 'video/*'
        : '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv';
    fileInputRef.current.click();
  };

  const handleChatFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const mediaType = selectedAttachTypeRef.current;
    e.target.value = '';

    setUploadingFile(true);
    try {
      const base64Data: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Erro ao ler arquivo.'));
        reader.readAsDataURL(file);
      });

      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`${backendUrl}/upload-media`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          base64Data,
          fileName: file.name,
          mimeType: file.type
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro no upload do arquivo.');

      setPendingAttachment({
        mediaType,
        mediaUrl: data.url,
        fileName: file.name,
        mimeType: file.type,
        caption: textInput
      });
      setTextInput('');
    } catch (err: any) {
      alert(err.message || 'Falha ao anexar arquivo.');
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSendPendingAttachment = async () => {
    if (!selectedLead || !pendingAttachment || sending) return;
    setSending(true);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`${backendUrl}/send-manual`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          leadId: selectedLead.id,
          phone: selectedLead.phone,
          userId: currentUserId || null,
          content: pendingAttachment.caption.trim(),
          mediaType: pendingAttachment.mediaType,
          mediaUrl: pendingAttachment.mediaUrl,
          fileName: pendingAttachment.fileName,
          mimeType: pendingAttachment.mimeType
        }),
        signal: controller.signal
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao enviar mídia.');

      setLatestMsgByLead((prev) => ({
        ...prev,
        [selectedLead.id]: {
          lead_id: selectedLead.id,
          content: pendingAttachment.caption.trim() || pendingAttachment.fileName,
          media_type: pendingAttachment.mediaType,
          sender_type: 'user',
          created_at: new Date().toISOString()
        }
      }));
      setPendingAttachment(null);
      await onRefreshMessages(selectedLead.id);
      await onRefreshData();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        alert('Tempo esgotado ao enviar arquivo. Verifique o terminal do backend.');
      } else {
        alert(err.message || 'Erro ao enviar arquivo pelo WhatsApp.');
      }
    } finally {
      clearTimeout(timeoutId);
      setSending(false);
    }
  };

  const startChatAudioRecording = async () => {
    if (!selectedLead || recordingAudio || uploadingFile) return;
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
      setRecordingAudio(true);
    } catch {
      alert('Permita o acesso ao microfone no navegador para gravar áudios.');
    }
  };

  const cancelChatAudioRecording = async () => {
    const session = wavSessionRef.current;
    wavSessionRef.current = null;
    setRecordingAudio(false);
    if (session) {
      session.processor.disconnect();
      session.source.disconnect();
      session.stream.getTracks().forEach((t) => t.stop());
      await session.audioCtx.close().catch(() => null);
    }
  };

  const stopAndSendChatAudio = async () => {
    const session = wavSessionRef.current;
    if (!session || !selectedLead) return;
    wavSessionRef.current = null;
    setRecordingAudio(false);
    setSending(true);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    try {
      session.processor.disconnect();
      session.source.disconnect();
      session.stream.getTracks().forEach((t) => t.stop());
      await session.audioCtx.close();

      const wavBlob = encodeWavBlob(session.chunks, session.sampleRate);
      if (wavBlob.size <= 44) {
        alert('Nenhum áudio foi captado pelo microfone.');
        return;
      }

      const base64Data: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Erro ao ler gravação.'));
        reader.readAsDataURL(wavBlob);
      });

      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const uploadRes = await fetch(`${backendUrl}/upload-media`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          base64Data,
          fileName: `chat_voz_${Date.now()}.wav`,
          mimeType: 'audio/wav'
        }),
        signal: controller.signal
      });
      const uploadData = await uploadRes.json();
      if (!uploadRes.ok) throw new Error(uploadData.error || 'Falha ao subir áudio.');

      const sendRes = await fetch(`${backendUrl}/send-manual`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          leadId: selectedLead.id,
          phone: selectedLead.phone,
          userId: currentUserId || null,
          content: '',
          mediaType: 'audio',
          mediaUrl: uploadData.url,
          fileName: uploadData.fileName,
          mimeType: 'audio/wav'
        }),
        signal: controller.signal
      });
      const sendData = await sendRes.json();
      if (!sendRes.ok) throw new Error(sendData.error || 'Falha ao enviar áudio no WhatsApp.');

      setLatestMsgByLead((prev) => ({
        ...prev,
        [selectedLead.id]: {
          lead_id: selectedLead.id,
          content: '[Áudio enviado]',
          media_type: 'audio',
          sender_type: 'user',
          created_at: new Date().toISOString()
        }
      }));
      await onRefreshMessages(selectedLead.id);
      await onRefreshData();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        alert('Tempo esgotado ao enviar áudio. Verifique o backend e a Evolution API.');
      } else {
        alert(err.message || 'Erro ao enviar áudio.');
      }
    } finally {
      clearTimeout(timeoutId);
      setSending(false);
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLead || !textInput.trim() || sending) return;
    const msgText = textInput.trim();
    setTextInput('');
    setSending(true);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`${backendUrl}/send-manual`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          leadId: selectedLead.id,
          phone: selectedLead.phone,
          userId: currentUserId || null,
          content: msgText,
          mediaType: 'text'
        }),
        signal: controller.signal
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao enviar mensagem.');

      setLatestMsgByLead((prev) => ({
        ...prev,
        [selectedLead.id]: {
          lead_id: selectedLead.id,
          content: msgText,
          media_type: 'text',
          sender_type: 'user',
          created_at: new Date().toISOString()
        }
      }));
      await onRefreshMessages(selectedLead.id);
      await onRefreshData();
    } catch (err: any) {
      setTextInput(msgText);
      if (err?.name === 'AbortError') {
        alert(
          `Tempo esgotado ao conectar com ${backendUrl}/send-manual. Verifique se o backend (node server.js) está ativo na porta 4000.`
        );
      } else if (err?.message === 'Failed to fetch') {
        alert(
          `Não foi possível acessar o servidor backend em ${backendUrl}. Confirme se o terminal com node server.js está rodando.`
        );
      } else {
        alert(err.message || 'Erro ao enviar mensagem.');
      }
    } finally {
      clearTimeout(timeoutId);
      setSending(false);
    }
  };

  const filteredModalFlows = availableFlows.filter((f) =>
    String(f.name || '')
      .toLowerCase()
      .includes(flowSearch.trim().toLowerCase())
  );

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_2px_12px_rgba(15,23,42,0.04)] flex h-[calc(100vh-3rem)] overflow-hidden relative">
      {/* Coluna Esquerda: Lista de Conversas */}
      <div className="w-80 border-r border-slate-200/80 flex flex-col bg-white shrink-0">
        <div className="p-4 border-b border-slate-100 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="font-display font-bold text-slate-900 text-base">Conversas</h2>
              <span className="text-xs font-mono-tech text-slate-400">({leads.length})</span>
              {totalUnreadAllChats > 0 && (
                <span className="text-[10px] font-bold bg-emerald-600 text-white px-2 py-0.5 rounded-full">
                  {totalUnreadAllChats} nova{totalUnreadAllChats > 1 ? 's' : ''}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={toggleNotificationSound}
                className={`p-1.5 rounded-lg transition-colors ${
                  soundEnabled
                    ? 'text-emerald-600 bg-emerald-50 hover:bg-emerald-100'
                    : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                }`}
                title={
                  soundEnabled
                    ? 'Som geral ativado (clique para silenciar tudo)'
                    : 'Som geral silenciado (clique para ativar)'
                }
              >
                {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              </button>
              <button
                type="button"
                onClick={handleManualRefreshChats}
                disabled={syncingChats}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                title="Atualizar conversas e grupos"
              >
                <RefreshCw size={14} className={syncingChats ? 'animate-spin text-emerald-600' : ''} />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              className="w-full bg-slate-50 border border-slate-200/80 rounded-xl pl-8 pr-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
              placeholder="Buscar nome, grupo ou telefone..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setBotFilter('all')}
              className={`px-2.5 py-1 rounded-full transition-colors ${
                botFilter === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => setBotFilter('active')}
              className={`px-2.5 py-1 rounded-full transition-colors ${
                botFilter === 'active'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Robô Ativo
            </button>
            <button
              type="button"
              onClick={() => setBotFilter('paused')}
              className={`px-2.5 py-1 rounded-full transition-colors ${
                botFilter === 'paused'
                  ? 'bg-amber-500 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Pausados
            </button>
            <button
              type="button"
              onClick={() => setBotFilter('muted')}
              className={`px-2.5 py-1 rounded-full transition-colors inline-flex items-center gap-1 ${
                botFilter === 'muted'
                  ? 'bg-slate-700 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <BellOff size={10} /> Silenciados
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {filteredLeads.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              Nenhuma conversa encontrada.
            </div>
          ) : (
            filteredLeads.map((lead) => {
              const isSelected = lead.id === selectedLeadId;
              const isGroup = isGroupLead(lead);
              const isMuted = getLeadMutedFlag(lead, mutedLeadsMap);
              const sectorObj = sectors.find((s) => s.id === lead.sector_id);
              const assignedObj = profiles.find((p) => p.id === lead.assigned_to);
              const lastMsg = latestMsgByLead[lead.id];
              const unread = isMuted ? 0 : unreadCounts[lead.id] || 0;
              const previewText =
                formatMessagePreview(lastMsg) || (isGroup ? 'Grupo do WhatsApp' : lead.phone);
              const timeLabel = formatShortTime(lastMsg?.created_at || lead.created_at);

              return (
                <div
                  key={lead.id}
                  onClick={() => {
                    markLeadAsRead(lead.id);
                    setSelectedLeadId(lead.id);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      markLeadAsRead(lead.id);
                      setSelectedLeadId(lead.id);
                    }
                  }}
                  className={`w-full text-left p-3.5 flex items-start gap-3 transition-colors border-l-3 cursor-pointer group ${
                    isSelected
                      ? 'bg-emerald-50/70 border-l-emerald-500'
                      : unread > 0
                      ? 'bg-emerald-50/30 hover:bg-slate-50 border-l-emerald-400'
                      : 'hover:bg-slate-50 border-l-transparent'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center font-display font-bold text-xs shrink-0 ${
                      isGroup
                        ? 'bg-sky-100 text-sky-700 border border-sky-200'
                        : isSelected
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-indigo-50 text-indigo-700 border border-indigo-100'
                    }`}
                  >
                    {isGroup ? <Users size={16} /> : getInitials(lead.name || lead.phone)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`text-xs truncate ${
                          unread > 0
                            ? 'font-bold text-slate-950'
                            : 'font-semibold text-slate-900'
                        }`}
                      >
                        {lead.name || (isGroup ? 'Grupo WhatsApp' : lead.phone)}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {isMuted && (
                          <span title="Notificações silenciadas">
                            <BellOff size={11} className="text-slate-400" />
                          </span>
                        )}
                        {timeLabel && (
                          <span
                            className={`text-[10px] font-mono-tech ${
                              unread > 0 ? 'font-bold text-emerald-600' : 'text-slate-400'
                            }`}
                          >
                            {timeLabel}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <span
                        className={`text-[11px] truncate ${
                          unread > 0 ? 'font-semibold text-slate-800' : 'text-slate-500'
                        }`}
                      >
                        {previewText}
                      </span>
                      {unread > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                          {unread}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between mt-2">
                      {isGroup ? (
                        <span className="text-[10px] font-semibold bg-sky-50 text-sky-700 border border-sky-200/70 px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                          <Users size={10} /> Grupo
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md">
                          {sectorObj?.name || 'Vendas'}
                        </span>
                      )}

                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] text-slate-400 truncate max-w-[90px]">
                          {assignedObj?.full_name || 'Sem dono'}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleToggleLeadMute(lead, e)}
                          className={`p-1 rounded-md transition-opacity ${
                            isMuted
                              ? 'text-slate-600 bg-slate-200/70 opacity-100'
                              : 'text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 opacity-0 group-hover:opacity-100'
                          }`}
                          title={
                            isMuted
                              ? 'Ativar notificações desta conversa'
                              : 'Silenciar notificações desta conversa'
                          }
                        >
                          {isMuted ? <BellOff size={11} /> : <Bell size={11} />}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Coluna Direita: Área da Conversa */}
      <div className="flex-1 flex flex-col bg-[#F8FAFC] min-w-0">
        {!selectedLead ? (
          <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
            Selecione uma conversa ao lado para iniciar o atendimento.
          </div>
        ) : (
          <>
            {/* Cabeçalho do Contato ou Grupo */}
            <div className="bg-white border-b border-slate-200/80 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center font-display font-bold text-xs shrink-0 ${
                    selectedIsGroup
                      ? 'bg-sky-100 text-sky-700 border border-sky-200'
                      : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                  }`}
                >
                  {selectedIsGroup ? (
                    <Users size={17} />
                  ) : (
                    getInitials(selectedLead.name || selectedLead.phone)
                  )}
                </div>
                <div className="min-w-0">
                  {editingName ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        className="border border-emerald-400 rounded-lg px-2 py-0.5 text-xs font-semibold text-slate-900 focus:outline-none"
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleSaveLeadName()}
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={handleSaveLeadName}
                        className="p-1 rounded-md bg-emerald-600 text-white"
                      >
                        <Check size={12} />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <h3 className="font-display font-bold text-slate-900 text-sm truncate">
                        {selectedLead.name ||
                          (selectedIsGroup ? 'Grupo WhatsApp' : selectedLead.phone)}
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          setNameDraft(selectedLead.name || '');
                          setEditingName(true);
                        }}
                        className="text-slate-400 hover:text-slate-700 p-0.5"
                      >
                        <Pencil size={12} />
                      </button>
                    </div>
                  )}
                  <div className="text-[11px] font-mono-tech text-slate-400">
                    {selectedIsGroup ? 'Grupo do WhatsApp' : selectedLead.phone}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {selectedLeadTagIds.map((tid) => {
                    const t = tags.find((item) => item.id === tid);
                    if (!t) return null;
                    return (
                      <span
                        key={tid}
                        className="inline-flex items-center gap-1 text-[10.5px] font-semibold px-2 py-0.5 rounded-full text-white"
                        style={{ backgroundColor: t.color || '#10b981' }}
                      >
                        {t.name}
                        <button
                          type="button"
                          onClick={() => handleRemoveTagFromLead(tid)}
                          className="hover:opacity-75"
                        >
                          <X size={10} />
                        </button>
                      </span>
                    );
                  })}
                </div>

                <select
                  className="border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs text-slate-700 bg-white"
                  value=""
                  onChange={(e) => handleAddTagToLead(e.target.value)}
                >
                  <option value="">+ Tag</option>
                  {tags
                    .filter((t) => !selectedLeadTagIds.includes(t.id))
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                </select>

                <select
                  className="border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs text-slate-700 bg-white"
                  value=""
                  onChange={(e) => handleTransferLead(e.target.value)}
                >
                  <option value="">Transferir para...</option>
                  {sectors.map((s) => (
                    <option key={s.id} value={`sector:${s.id}`}>
                      Setor: {s.name}
                    </option>
                  ))}
                  {profiles.map((p) => (
                    <option key={p.id} value={`user:${p.id}`}>
                      Atendente: {p.full_name}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={togglingMuteId === selectedLead.id}
                  onClick={() => handleToggleLeadMute(selectedLead)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
                    selectedIsMuted
                      ? 'bg-slate-800 text-white border-slate-800 hover:bg-slate-700'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                  title={
                    selectedIsMuted
                      ? 'Notificações silenciadas para esta conversa (clique para reativar)'
                      : 'Silenciar som e notificações desta conversa'
                  }
                >
                  {selectedIsMuted ? (
                    <>
                      <BellOff size={13} /> Silenciado
                    </>
                  ) : (
                    <>
                      <Bell size={13} /> Silenciar
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={openSendFlowModal}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors"
                >
                  <Workflow size={13} /> Enviar Fluxo
                </button>

                {!selectedIsGroup && (
                  <button
                    type="button"
                    onClick={handleToggleBotPaused}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
                      selectedLead.bot_paused
                        ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                    }`}
                  >
                    {selectedLead.bot_paused ? (
                      <>
                        <Play size={12} fill="currentColor" /> Retomar Robô
                      </>
                    ) : (
                      <>
                        <Pause size={12} /> Pausar Robô
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Histórico de Mensagens */}
            <div
              className="flex-1 overflow-y-auto p-5 space-y-3"
              style={{
                backgroundImage: 'radial-gradient(#CBD5E1 1px, transparent 1px)',
                backgroundSize: '18px 18px'
              }}
            >
              {messages.map((msg) => {
                const isIncoming = msg.sender_type === 'lead';
                const isBot = msg.sender_type === 'bot';
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isIncoming ? 'justify-start' : 'justify-end'}`}
                  >
                    <div
                      className={`max-w-[75%] rounded-2xl px-4 py-2.5 shadow-xs ${
                        isIncoming
                          ? 'bg-white text-slate-800 border border-slate-200/80 rounded-tl-sm'
                          : isBot
                          ? 'bg-indigo-600 text-white rounded-tr-sm'
                          : 'bg-emerald-600 text-white rounded-tr-sm'
                      }`}
                    >
                      {isBot && (
                        <div className="flex items-center gap-1 text-[10px] font-semibold text-indigo-200 mb-1">
                          <Bot size={11} /> Automação / Fluxo
                        </div>
                      )}

                      <IncomingMediaBubble
                        msg={msg}
                        backendUrl={backendUrl}
                        supabase={supabase}
                        isGroupIncoming={selectedIsGroup && isIncoming}
                      />

                      <div
                        className={`text-[10px] font-mono-tech mt-1 text-right ${
                          isIncoming
                            ? 'text-slate-400'
                            : isBot
                            ? 'text-indigo-200'
                            : 'text-emerald-100'
                        }`}
                      >
                        {new Date(msg.created_at).toLocaleTimeString('pt-BR', {
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {/* Pré-visualização de Anexo (Foto, Vídeo ou Documento) antes de enviar */}
            {pendingAttachment && (
              <div className="bg-slate-900 text-white px-5 py-3.5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {pendingAttachment.mediaType === 'image' && (
                    <img
                      src={pendingAttachment.mediaUrl}
                      alt="Prévia"
                      className="w-14 h-14 rounded-xl object-cover border border-slate-700"
                    />
                  )}
                  {pendingAttachment.mediaType === 'video' && (
                    <video
                      src={pendingAttachment.mediaUrl}
                      className="w-20 h-14 rounded-xl object-cover bg-black border border-slate-700"
                    />
                  )}
                  {pendingAttachment.mediaType === 'document' && (
                    <div className="w-12 h-12 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center justify-center shrink-0">
                      <FileText size={20} />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate max-w-xs">
                      {pendingAttachment.fileName}
                    </div>
                    <input
                      className="mt-1.5 w-64 sm:w-80 bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                      placeholder="Adicione uma legenda opcional..."
                      value={pendingAttachment.caption}
                      onChange={(e) =>
                        setPendingAttachment({ ...pendingAttachment, caption: e.target.value })
                      }
                      onKeyDown={(e) => e.key === 'Enter' && handleSendPendingAttachment()}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingAttachment(null)}
                    className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={handleSendPendingAttachment}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-slate-950 flex items-center gap-1.5"
                  >
                    {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                    Enviar Arquivo
                  </button>
                </div>
              </div>
            )}

            {/* Barra Inferior Estilo WhatsApp */}
            <div className="bg-white border-t border-slate-200/80 px-4 py-3 relative">
              <input
                ref={fileInputRef}
                type="file"
                onChange={handleChatFileChosen}
                className="hidden"
              />

              {attachMenuOpen && (
                <div className="absolute bottom-16 left-4 bg-white border border-slate-200 rounded-2xl shadow-xl p-2 w-48 space-y-1 z-20">
                  <button
                    type="button"
                    onClick={() => openFilePicker('image')}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    <ImageIcon size={15} className="text-indigo-600" /> Foto / Imagem
                  </button>
                  <button
                    type="button"
                    onClick={() => openFilePicker('video')}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-amber-50 hover:text-amber-700"
                  >
                    <Video size={15} className="text-amber-600" /> Vídeo (MP4)
                  </button>
                  <button
                    type="button"
                    onClick={() => openFilePicker('document')}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-700"
                  >
                    <FileText size={15} className="text-emerald-600" /> Documento (PDF)
                  </button>
                </div>
              )}

              {recordingAudio ? (
                <div className="flex items-center justify-between gap-3 bg-rose-50 border border-rose-200 rounded-xl px-4 py-2">
                  <div className="flex items-center gap-2.5 text-rose-700 text-xs font-bold">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-ping" />
                    Gravando áudio de voz... {recordSeconds}s
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={cancelChatAudioRecording}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-white"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={stopAndSendChatAudio}
                      className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5"
                    >
                      <Square size={11} fill="currentColor" /> Enviar Áudio
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSendText} className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingFile || sending}
                    onClick={() => setAttachMenuOpen(!attachMenuOpen)}
                    className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 transition-colors"
                    title="Anexar foto, vídeo ou documento"
                  >
                    {uploadingFile ? (
                      <Loader2 size={16} className="animate-spin text-emerald-600" />
                    ) : (
                      <Paperclip size={16} />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={uploadingFile || sending}
                    onClick={openSendFlowModal}
                    className="p-2.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 transition-colors"
                    title="Enviar fluxo salvo para esta conversa"
                  >
                    <Workflow size={16} />
                  </button>

                  <input
                    className="flex-1 bg-slate-50 border border-slate-200/90 rounded-xl px-4 py-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500"
                    placeholder={
                      selectedIsGroup
                        ? 'Escreva uma mensagem para enviar no grupo...'
                        : 'Escreva uma mensagem para enviar pelo WhatsApp...'
                    }
                    value={textInput}
                    onChange={(e) => setTextInput(e.target.value)}
                  />

                  {textInput.trim() ? (
                    <button
                      type="submit"
                      disabled={sending}
                      className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <Send size={14} /> Enviar
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={sending || uploadingFile}
                      onClick={startChatAudioRecording}
                      className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white p-2.5 rounded-xl transition-colors"
                      title="Gravar áudio de voz"
                    >
                      <Mic size={16} />
                    </button>
                  )}
                </form>
              )}
            </div>
          </>
        )}
      </div>

      {/* Modal de Seleção de Fluxo no Chat */}
      {flowModalOpen && selectedLead && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <Workflow size={16} />
                </span>
                <div>
                  <h3 className="font-display font-bold text-slate-900 text-sm">
                    Enviar Fluxo no Chat
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Para:{' '}
                    <strong className="text-slate-700">
                      {selectedLead.name || selectedLead.phone}
                    </strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFlowModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                  placeholder="Buscar fluxo salvo..."
                  value={flowSearch}
                  onChange={(e) => setFlowSearch(e.target.value)}
                  autoFocus
                />
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200/80 rounded-xl">
                {loadingFlows ? (
                  <div className="p-6 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                    <Loader2 size={14} className="animate-spin" /> Carregando fluxos...
                  </div>
                ) : filteredModalFlows.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    Nenhum fluxo encontrado.
                  </div>
                ) : (
                  filteredModalFlows.map((flow) => {
                    const nodeCount = Array.isArray(flow.nodes) ? flow.nodes.length : 0;
                    const isSendingThis = sendingFlowId === flow.id;
                    return (
                      <div
                        key={flow.id}
                        className="p-3 flex items-center justify-between gap-3 hover:bg-slate-50/80"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-xs text-slate-900 truncate">
                            {flow.name}
                          </div>
                          <div className="flex items-center gap-2 mt-1">
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                                flow.is_active
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {flow.is_active ? 'Ativo' : 'Pausado'}
                            </span>
                            <span className="text-[10.5px] text-slate-400">
                              {nodeCount} bloco(s)
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={Boolean(sendingFlowId)}
                          onClick={() => handleTriggerFlowInChat(flow)}
                          className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors"
                        >
                          {isSendingThis ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Send size={12} />
                          )}
                          {isSendingThis ? 'Enviando...' : 'Enviar'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}