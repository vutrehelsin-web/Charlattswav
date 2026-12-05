import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  RotateCcw,
  Send,
  Volume2,
  Wrench,
} from 'lucide-react';
import { ConversationProvider, useConversation } from '@elevenlabs/react';
import { DELIVERY_CALL_SCENARIOS } from '../data/deliveryScenarios';
import type { DeliveryScenario, DeliveryScenarioId } from '../types/voice';
import { formatCallTimer } from '../utils/deliveryCallLogic';
import { fetchApiJson } from '../utils/safeFetch';

export const DEFAULT_ELEVENLABS_AGENT_ID = 'agent_3701m91zqcmde6w90mdfx47r22x3';
const AGENT_ID_STORAGE_KEY = 'vozsur-elevenlabs-agent-id';

type LiveConnectionMode = 'webrtc' | 'websocket';

interface LiveLogEntry {
  id: string;
  kind: 'agent' | 'user' | 'tool';
  text: string;
  timestampSec: number;
  toolName?: string;
  toolStatus?: 'running' | 'ok' | 'error';
}

interface LiveElevenLabsAgentPanelProps {
  scenario: DeliveryScenario;
  onSelectScenario: (id: DeliveryScenarioId) => void;
}

function loadSavedAgentId(): string {
  if (typeof window === 'undefined') return DEFAULT_ELEVENLABS_AGENT_ID;
  try {
    const saved = window.localStorage.getItem(AGENT_ID_STORAGE_KEY)?.trim();
    if (saved && /^agent_[a-zA-Z0-9_-]{6,80}$/.test(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage restriction
  }
  return DEFAULT_ELEVENLABS_AGENT_ID;
}

function buildDynamicVariables(scenario: DeliveryScenario): Record<string, string | number> {
  return {
    order_code: scenario.order.orderCode,
    commerce_name: scenario.order.merchantName,
    merchant_name: scenario.order.merchantName,
    customer_name: scenario.order.customerName,
    items_summary: scenario.order.itemsSummary,
    delivery_address: scenario.order.deliveryAddress,
    courier_name: scenario.order.courierName,
    order_total_ars: scenario.order.orderTotalArs,
    payment_method: scenario.order.paymentMethod,
    status_label: scenario.order.statusLabel,
    delay_minutes: scenario.order.delayMinutes,
  };
}

function mapMicErrorToSpanish(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Permiso de micrófono denegado. Habilitalo en el candado del navegador (Safari/Chrome) y volvé a intentar.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No se detectó ningún micrófono disponible en este dispositivo.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Otra aplicación está usando el micrófono en este momento. Cerrala e intentá de nuevo.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'No se pudo acceder al micrófono del dispositivo.';
}

function LiveElevenLabsAgentInner({
  scenario,
  onSelectScenario,
}: LiveElevenLabsAgentPanelProps) {
  const [agentId, setAgentId] = useState<string>(() => loadSavedAgentId());
  const [connectionMode, setConnectionMode] = useState<LiveConnectionMode>('webrtc');
  const [volume, setVolumeState] = useState<number>(0.9);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [isPreparingMic, setIsPreparingMic] = useState<boolean>(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState<string>('');
  const [entries, setEntries] = useState<LiveLogEntry[]>([]);
  const [showAgentSettings, setShowAgentSettings] = useState<boolean>(false);

  const elapsedRef = useRef<number>(0);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const statusRef = useRef<string>('disconnected');
  const prevScenarioIdRef = useRef<DeliveryScenarioId>(scenario.id);

  elapsedRef.current = elapsedSeconds;

  const conversation = useConversation({
    volume,
    onConnect: () => {
      setLiveError(null);
      setIsPreparingMic(false);
    },
    onDisconnect: (details) => {
      setIsPreparingMic(false);
      if (details.reason === 'error') {
        setLiveError(
          details.message ||
            'La llamada con el agente de ElevenLabs se desconectó por un error de red.'
        );
      }
    },
    onError: (message) => {
      setIsPreparingMic(false);
      setLiveError(
        message || 'Ocurrió un error al conectar con el agente de ElevenLabs.'
      );
    },
    onMessage: (payload) => {
      const cleanText = payload.message?.trim();
      if (!cleanText) return;
      const kind: LiveLogEntry['kind'] = payload.role === 'user' ? 'user' : 'agent';
      setEntries((prev) => [
        ...prev,
        {
          id: `msg-${payload.event_id}-${Date.now()}-${prev.length}`,
          kind,
          text: cleanText,
          timestampSec: elapsedRef.current,
        },
      ]);
    },
    onAgentToolRequest: (toolReq) => {
      setEntries((prev) => [
        ...prev,
        {
          id: `tool-req-${toolReq.tool_call_id}-${toolReq.event_id}`,
          kind: 'tool',
          toolName: toolReq.tool_name,
          toolStatus: 'running',
          text: `Consultando herramienta ${toolReq.tool_name}...`,
          timestampSec: elapsedRef.current,
        },
      ]);
    },
    onAgentToolResponse: (toolRes) => {
      setEntries((prev) => {
        const idx = [...prev]
          .reverse()
          .findIndex(
            (item) =>
              item.kind === 'tool' &&
              item.toolName === toolRes.tool_name &&
              item.toolStatus === 'running'
          );
        if (idx === -1) {
          return [
            ...prev,
            {
              id: `tool-res-${toolRes.tool_call_id}-${toolRes.event_id}`,
              kind: 'tool',
              toolName: toolRes.tool_name,
              toolStatus: toolRes.is_error ? 'error' : 'ok',
              text: toolRes.is_error
                ? `Error en ${toolRes.tool_name}`
                : `${toolRes.tool_name} ejecutada correctamente`,
              timestampSec: elapsedRef.current,
            },
          ];
        }
        const targetIndex = prev.length - 1 - idx;
        return prev.map((item, i) =>
          i === targetIndex
            ? {
                ...item,
                toolStatus: toolRes.is_error ? 'error' : 'ok',
                text: toolRes.is_error
                  ? `Error al ejecutar ${toolRes.tool_name}`
                  : `${toolRes.tool_name} completada`,
              }
            : item
        );
      });
    },
  });

  const {
    status,
    mode,
    isSpeaking,
    isMuted,
    setMuted,
    startSession,
    endSession,
    sendUserMessage,
    sendContextualUpdate,
    setVolume,
  } = conversation;

  statusRef.current = status;

  useEffect(() => {
    try {
      if (/^agent_[a-zA-Z0-9_-]{6,80}$/.test(agentId.trim())) {
        window.localStorage.setItem(AGENT_ID_STORAGE_KEY, agentId.trim());
      }
    } catch {
      // Ignore storage error
    }
  }, [agentId]);

  useEffect(() => {
    if (status !== 'connected') return;
    const timerId = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [status]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [entries.length]);

  useEffect(() => {
    if (prevScenarioIdRef.current !== scenario.id) {
      prevScenarioIdRef.current = scenario.id;
      if (status === 'connected') {
        sendContextualUpdate(
          `El usuario seleccionó el caso ${scenario.order.orderCode} (${scenario.order.merchantName}, cliente ${scenario.order.customerName}, estado: ${scenario.order.statusLabel}, dirección: ${scenario.order.deliveryAddress}, total $${scenario.order.orderTotalArs} ARS).`
        );
      }
    }
  }, [scenario, sendContextualUpdate, status]);

  useEffect(() => {
    return () => {
      if (statusRef.current === 'connected' || statusRef.current === 'connecting') {
        try {
          endSession();
        } catch {
          // Ignore unmount cleanup error
        }
      }
    };
  }, [endSession]);

  const isConnected = status === 'connected';
  const isConnecting = status === 'connecting' || isPreparingMic;

  const statusMeta = useMemo(() => {
    if (isPreparingMic || status === 'connecting') {
      return {
        label: 'Conectando micrófono y sala...',
        colorClass: 'text-amber-700 dark:text-amber-300',
      };
    }
    if (status === 'connected') {
      return {
        label: isSpeaking
          ? 'En vivo · Operadora hablando'
          : isMuted
            ? 'En vivo · Micrófono silenciado'
            : 'En vivo · Escuchando tu voz',
        colorClass: 'text-emerald-700 dark:text-emerald-300',
      };
    }
    if (status === 'error') {
      return {
        label: 'Error de conexión con el agente',
        colorClass: 'text-red-700 dark:text-red-300',
      };
    }
    return {
      label: 'Listo para llamar por micrófono',
      colorClass: 'text-slate-600 dark:text-slate-400',
    };
  }, [isMuted, isPreparingMic, isSpeaking, status]);

  async function handleStartLiveCall() {
    const cleanAgentId = agentId.trim();
    if (!/^agent_[a-zA-Z0-9_-]{6,80}$/.test(cleanAgentId)) {
      setLiveError('El Agent ID debe comenzar con "agent_" (ej: agent_3701...).');
      return;
    }

    setLiveError(null);
    setElapsedSeconds(0);
    setEntries([]);
    setIsPreparingMic(true);

    try {
      if (typeof window !== 'undefined' && !window.isSecureContext) {
        throw new Error(
          'El micrófono en el celular requiere HTTPS (ej: https://tts-delivery.onrender.com/).'
        );
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          'Este navegador no habilitó acceso al micrófono. Probá desde Chrome o Safari actualizado por HTTPS.'
        );
      }

      const previewStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      previewStream.getTracks().forEach((track) => track.stop());

      const dynamicVariables = buildDynamicVariables(scenario);

      if (connectionMode === 'websocket') {
        const signedRes = await fetchApiJson<{
          ok?: boolean;
          signedUrl?: string | null;
          fallbackToPublicAgent?: boolean;
          error?: string;
        }>(`/api/elevenlabs/convai/signed-url?agentId=${encodeURIComponent(cleanAgentId)}`);

        if (signedRes.ok && signedRes.data?.signedUrl) {
          startSession({
            signedUrl: signedRes.data.signedUrl,
            connectionType: 'websocket',
            dynamicVariables,
          });
          setIsPreparingMic(false);
          return;
        }
      }

      startSession({
        agentId: cleanAgentId,
        connectionType: connectionMode,
        dynamicVariables,
      });
      setIsPreparingMic(false);
    } catch (err) {
      setIsPreparingMic(false);
      setLiveError(mapMicErrorToSpanish(err));
    }
  }

  function handleEndLiveCall() {
    setIsPreparingMic(false);
    try {
      endSession();
    } catch {
      // Ignore disconnect error
    }
  }

  function handleSendTextPrompt(rawText: string) {
    const clean = rawText.trim();
    if (!clean || !isConnected) return;
    setLiveError(null);
    try {
      sendUserMessage(clean);
      setEntries((prev) => [
        ...prev,
        {
          id: `user-text-${Date.now()}-${prev.length}`,
          kind: 'user',
          text: clean,
          timestampSec: elapsedRef.current,
        },
      ]);
      if (rawText === textDraft) {
        setTextDraft('');
      }
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'No se pudo enviar el mensaje al agente.');
    }
  }

  function handleVolumeChange(nextVal: number) {
    setVolumeState(nextVal);
    if (isConnected) {
      try {
        setVolume({ volume: nextVal });
      } catch {
        // Ignore if not yet active
      }
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left 4 cols: Mobile-ready Softphone & Order Scenario */}
      <div className="lg:col-span-4 space-y-5">
        <section
          aria-labelledby="live-softphone-heading"
          className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="min-w-0">
              <h3
                id="live-softphone-heading"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Llamada en Vivo · ElevenLabs
              </h3>
              <p className={`text-xs font-medium mt-0.5 flex items-center gap-1.5 ${statusMeta.colorClass}`}>
                {isConnected && (
                  <span
                    className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                      isSpeaking ? 'bg-emerald-500 animate-pulse' : 'bg-emerald-500'
                    }`}
                    aria-hidden="true"
                  />
                )}
                <span className="truncate">{statusMeta.label}</span>
              </p>
            </div>
            <span className="font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
              {formatCallTimer(elapsedSeconds)}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col gap-2.5">
            {!isConnected && !isConnecting ? (
              <button
                type="button"
                onClick={() => void handleStartLiveCall()}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 transition-all whitespace-nowrap shrink-0"
              >
                <PhoneCall className="w-4 h-4" />
                <span>Llamar al Agente</span>
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 w-full">
                <button
                  type="button"
                  disabled={!isConnected}
                  onClick={() => setMuted(!isMuted)}
                  className={`min-h-[48px] inline-flex items-center justify-center gap-2 px-3 py-3 text-xs sm:text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                    isMuted
                      ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span>{isMuted ? 'Activar Mic' : 'Silenciar'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleEndLiveCall}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 px-3 py-3 text-xs sm:text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl transition-colors whitespace-nowrap shrink-0"
                >
                  {isConnecting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <PhoneOff className="w-4 h-4" />
                  )}
                  <span>{isConnecting ? 'Cancelar' : 'Cortar'}</span>
                </button>
              </div>
            )}
          </div>

          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <label htmlFor="live-agent-volume" className="inline-flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5" />
                <span>Volumen del agente</span>
              </label>
              <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                {Math.round(volume * 100)}%
              </span>
            </div>
            <input
              id="live-agent-volume"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400 truncate">
                Agente: <span className="font-mono text-slate-800 dark:text-slate-200">{agentId}</span>
              </span>
              <button
                type="button"
                onClick={() => setShowAgentSettings((prev) => !prev)}
                className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                {showAgentSettings ? 'Ocultar ajuste' : 'Configurar ID'}
              </button>
            </div>

            {showAgentSettings && (
              <div className="space-y-3 pt-1">
                <div>
                  <label
                    htmlFor="elevenlabs-agent-id-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Agent ID de ElevenLabs
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="elevenlabs-agent-id-input"
                      type="text"
                      value={agentId}
                      disabled={isConnected || isConnecting}
                      onChange={(e) => setAgentId(e.target.value)}
                      placeholder={DEFAULT_ELEVENLABS_AGENT_ID}
                      className="flex-1 min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 disabled:opacity-50 focus:border-blue-600 focus:outline-none"
                    />
                    {agentId !== DEFAULT_ELEVENLABS_AGENT_ID && (
                      <button
                        type="button"
                        disabled={isConnected || isConnecting}
                        onClick={() => setAgentId(DEFAULT_ELEVENLABS_AGENT_ID)}
                        aria-label="Restaurar Agent ID predeterminado"
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Transporte de audio
                  </span>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                    {(
                      [
                        { id: 'webrtc', label: 'WebRTC (Celular)' },
                        { id: 'websocket', label: 'WebSocket' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isConnected || isConnecting}
                        onClick={() => setConnectionMode(opt.id)}
                        className={`min-h-[38px] px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                          connectionMode === opt.id
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Active Delivery Scenario Card (shared context for dynamicVariables) */}
        <section
          aria-labelledby="live-delivery-case-heading"
          className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4"
        >
          <div className="space-y-2">
            <label
              id="live-delivery-case-heading"
              htmlFor="live-delivery-scenario-select"
              className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Pedido de Prueba para el Agente
            </label>
            <select
              id="live-delivery-scenario-select"
              value={scenario.id}
              onChange={(e) => onSelectScenario(e.target.value as DeliveryScenarioId)}
              className="w-full min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
            >
              {DELIVERY_CALL_SCENARIOS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title} (#{item.order.orderCode})
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {scenario.categoryLabel} · Se envía al agente al iniciar la llamada.
            </p>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Código</span>
              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                #{scenario.order.orderCode}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Comercio</span>
              <span className="font-medium text-slate-900 dark:text-slate-100 text-right">
                {scenario.order.merchantName}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Cliente</span>
              <span className="font-medium text-slate-900 dark:text-slate-100 text-right">
                {scenario.order.customerName}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Estado</span>
              <span className="font-medium text-amber-700 dark:text-amber-300 text-right">
                {scenario.order.statusLabel}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Total</span>
              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                ${scenario.order.orderTotalArs.toLocaleString('es-AR')}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Right 8 cols: Real-time Transcript, Tool Calls & Mobile Text Fallback */}
      <div className="lg:col-span-8 space-y-5">
        <section
          aria-labelledby="live-transcript-heading"
          className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h3
                id="live-transcript-heading"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Transcripción en Tiempo Real · VozSur Delivery
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isConnected
                  ? mode === 'speaking'
                    ? 'El agente está respondiendo por audio.'
                    : 'Hablá natural por el micrófono para probar las tools del pedido.'
                  : `Conexión ${connectionMode.toUpperCase()} · Orden #${scenario.order.orderCode}`}
              </p>
            </div>

            {isConnected && (
              <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                {isSpeaking ? 'Operadora hablando' : 'Tu turno para hablar'}
              </span>
            )}
          </div>

          {liveError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600 dark:text-red-400" />
              <span>{liveError}</span>
            </div>
          )}

          <div className="space-y-3 min-h-[240px] max-h-[420px] overflow-y-auto pr-1">
            {entries.length === 0 ? (
              <div className="py-10 px-4 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl space-y-2">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {isConnecting
                    ? 'Conectando llamada con ElevenLabs...'
                    : isConnected
                      ? 'Llamada conectada · Ya podés hablar por tu micrófono'
                      : 'Llamá por micrófono desde tu celular o compu'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Tocá <span className="font-semibold">Llamar al Agente</span>, aceptá el
                  micrófono y mencioná la orden{' '}
                  <span className="font-mono font-semibold">{scenario.order.orderCode}</span> para
                  probar las herramientas reales de Render.
                </p>
              </div>
            ) : (
              entries.map((entry) => {
                if (entry.kind === 'tool') {
                  return (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {entry.toolStatus === 'running' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 shrink-0" />
                        ) : entry.toolStatus === 'error' ? (
                          <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        )}
                        <Wrench className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="text-slate-700 dark:text-slate-300 truncate">
                          {entry.text}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-slate-400 shrink-0">
                        {formatCallTimer(entry.timestampSec)}
                      </span>
                    </div>
                  );
                }

                const isAgent = entry.kind === 'agent';
                return (
                  <div
                    key={entry.id}
                    className={`p-3.5 rounded-xl border space-y-1.5 ${
                      isAgent
                        ? 'bg-blue-50/40 dark:bg-blue-950/30 border-blue-200/80 dark:border-blue-900/70'
                        : 'bg-slate-50 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          isAgent
                            ? 'text-blue-800 dark:text-blue-300'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {isAgent ? 'Operadora (ElevenLabs)' : `Vos (${scenario.order.customerName})`}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {formatCallTimer(entry.timestampSec)}
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed text-slate-900 dark:text-slate-100">
                      {entry.text}
                    </p>
                  </div>
                );
              })
            )}
            <div ref={logEndRef} />
          </div>

          {/* 1-tap quick prompts & text input fallback for mobile */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Frases rápidas o mensaje escrito durante la llamada
            </span>

            <div className="flex flex-wrap gap-2">
              {scenario.customerPrompts.map((prompt) => (
                <button
                  key={prompt.id}
                  type="button"
                  disabled={!isConnected}
                  onClick={() => handleSendTextPrompt(prompt.text)}
                  className="min-h-[40px] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 rounded-lg transition-colors text-left"
                >
                  {prompt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={textDraft}
                disabled={!isConnected}
                onChange={(e) => setTextDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendTextPrompt(textDraft);
                  }
                }}
                placeholder={
                  isConnected
                    ? 'Escribí si preferís probar por texto en medio de la llamada...'
                    : 'Tocá "Llamar al Agente" para hablar o escribir'
                }
                aria-label="Enviar mensaje escrito al agente"
                className="flex-1 min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:opacity-50 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="button"
                disabled={!isConnected || !textDraft.trim()}
                onClick={() => handleSendTextPrompt(textDraft)}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Enviar</span>
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export function LiveElevenLabsAgentPanel(props: LiveElevenLabsAgentPanelProps) {
  return (
    <ConversationProvider>
      <LiveElevenLabsAgentInner {...props} />
    </ConversationProvider>
  );
}
