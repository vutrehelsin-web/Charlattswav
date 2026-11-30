import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Play,
  Search,
  Trash2,
} from 'lucide-react';
import { BATCH_QA_PHRASES } from '../data/catalog';
import type {
  BatchQaItemResult,
  GeneratedClip,
  ProsodyOverrides,
  VoiceProfile,
} from '../types/voice';
import { formatDuration } from '../utils/voiceLogic';
import { fetchApiJson } from '../utils/safeFetch';
import { AudioPlayerBar } from './AudioPlayerBar';

interface QaBatchViewProps {
  voices: VoiceProfile[];
  selectedVoiceId: string;
  overrides: ProsodyOverrides;
  clips: GeneratedClip[];
  onBatchCompleted: () => void;
  onDeleteClip: (id: string) => void;
}

export function QaBatchView({
  voices,
  selectedVoiceId,
  overrides,
  clips,
  onBatchCompleted,
  onDeleteClip,
}: QaBatchViewProps) {
  const [qaVoiceId, setQaVoiceId] = useState(selectedVoiceId || voices[0]?.id || '');
  const [phrases, setPhrases] = useState(BATCH_QA_PHRASES.map((p) => ({ ...p })));
  const [isRunning, setIsRunning] = useState(false);
  const [batchResults, setBatchResults] = useState<BatchQaItemResult[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | 'single' | 'dialogue' | 'qa_batch'>('all');
  const [activeClip, setActiveClip] = useState<GeneratedClip | null>(null);
  const [deletingClipId, setDeletingClipId] = useState<string | null>(null);

  const activeVoiceId = voices.some((v) => v.id === qaVoiceId)
    ? qaVoiceId
    : voices[0]?.id ?? '';

  async function runBatchSuite() {
    setErrorMsg(null);
    setIsRunning(true);
    try {
      const result = await fetchApiJson<{
        results?: BatchQaItemResult[];
        error?: string;
      }>('/api/qa/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voiceId: activeVoiceId,
          phrases,
          overrides,
        }),
      });
      if (!result.ok || !result.data?.results) {
        throw new Error(result.error || 'Error al ejecutar la suite de pruebas.');
      }
      setBatchResults(result.data.results);
      onBatchCompleted();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo completar la suite QA.');
    } finally {
      setIsRunning(false);
    }
  }

  async function handleDeleteClip(id: string) {
    setDeletingClipId(id);
    try {
      const res = await fetch(`/api/clips/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        if (activeClip?.id === id) setActiveClip(null);
        onDeleteClip(id);
      }
    } finally {
      setDeletingClipId(null);
    }
  }

  const filteredClips = clips.filter((clip) => {
    const matchesMode = modeFilter === 'all' || clip.mode === modeFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      clip.title.toLowerCase().includes(q) ||
      clip.voiceName.toLowerCase().includes(q) ||
      clip.textPreview.toLowerCase().includes(q);
    return matchesMode && matchesSearch;
  });

  return (
    <div className="space-y-6">
      {/* Batch QA Test Runner */}
      <section
        aria-labelledby="batch-qa-heading"
        className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 id="batch-qa-heading" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Suite de Pruebas QA por Lote
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
              Validá apertura, lectura numérica de DNI, contención empática y cierre de llamada sobre
              cualquier voz argentina o clonada.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
            <select
              aria-label="Voz a evaluar en Suite QA"
              value={activeVoiceId}
              onChange={(e) => setQaVoiceId(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
            >
              {voices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.category === 'cloned_test' ? 'Clonada' : 'Base AR'})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={runBatchSuite}
              disabled={isRunning || !activeVoiceId}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {isRunning ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Evaluando 4 frases...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  <span>Ejecutar Suite QA</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {phrases.map((phrase, idx) => (
            <div
              key={phrase.id}
              className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/60 space-y-2"
            >
              <label
                htmlFor={`qa-phrase-${phrase.id}`}
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                {idx + 1}. {phrase.label}
              </label>
              <textarea
                id={`qa-phrase-${phrase.id}`}
                rows={3}
                value={phrase.text}
                onChange={(e) =>
                  setPhrases((prev) =>
                    prev.map((item) =>
                      item.id === phrase.id ? { ...item, text: e.target.value } : item
                    )
                  )
                }
                className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />
            </div>
          ))}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-800 dark:text-red-200"
          >
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600 dark:text-red-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        {batchResults.length > 0 && (
          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Resultados de la Evaluación
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {batchResults.map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 text-xs">
                      {item.status === 'ok' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Aprobado
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-red-700 dark:text-red-400">
                          <AlertCircle className="w-3.5 h-3.5" />
                          Error
                        </span>
                      )}
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                        ·
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {item.label}
                      </span>
                      {typeof item.durationSec === 'number' && (
                        <>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                            ·
                          </span>
                          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {formatDuration(item.durationSec)}
                          </span>
                        </>
                      )}
                      {typeof item.latencyMs === 'number' && (
                        <>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                            ·
                          </span>
                          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {item.latencyMs} ms
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                      {item.error ? item.error : item.text}
                    </p>
                  </div>

                  {item.audioUrl && (
                    <audio controls src={item.audioUrl} className="h-8 w-full sm:w-64 shrink-0" />
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Active Clip Player */}
      {activeClip && (
        <AudioPlayerBar
          src={activeClip.audioUrl}
          title={activeClip.title}
          subtitle={activeClip.voiceName}
          durationSec={activeClip.durationSec}
          latencyMs={activeClip.latencyMs}
          autoPlay
        />
      )}

      {/* Persistent History Table */}
      <section
        aria-labelledby="history-heading"
        className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
      >
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 id="history-heading" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Historial de Audios Generados
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {clips.length} clips almacenados en esta sesión y en disco
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por voz o texto..."
                aria-label="Buscar en historial de audios"
                className="w-full sm:w-56 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
              {[
                { id: 'all', label: 'Todos' },
                { id: 'single', label: 'IVR' },
                { id: 'dialogue', label: 'Dual' },
                { id: 'qa_batch', label: 'QA' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() =>
                    setModeFilter(tab.id as 'all' | 'single' | 'dialogue' | 'qa_batch')
                  }
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    modeFilter === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredClips.length === 0 ? (
          <div className="py-10 text-center space-y-1.5">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              No hay clips registrados para este filtro
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Generá un audio en el Estudio o ejecutá la Suite QA para ver el historial aquí.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-4">Clip</th>
                  <th className="py-2.5 px-3">Voz</th>
                  <th className="py-2.5 px-3">Tipo</th>
                  <th className="py-2.5 px-3 text-right">Duración</th>
                  <th className="py-2.5 px-3 text-right">Latencia</th>
                  <th className="py-2.5 pl-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filteredClips.map((clip) => (
                  <tr key={clip.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors">
                    <td className="py-2.5 pr-4 max-w-xs">
                      <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {clip.title}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 truncate">
                        {clip.textPreview}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {clip.voiceName}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {clip.mode === 'dialogue'
                        ? 'Llamada Dual'
                        : clip.mode === 'qa_batch'
                          ? 'Lote QA'
                          : 'Locución IVR'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatDuration(clip.durationSec)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {clip.latencyMs} ms
                    </td>
                    <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setActiveClip(clip)}
                          aria-label={`Reproducir ${clip.title}`}
                          className="p-1.5 rounded-md text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 transition-colors"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                        <a
                          href={clip.audioUrl}
                          download={`${clip.id}.${clip.audioUrl.endsWith('.mp3') ? 'mp3' : 'wav'}`}
                          aria-label={`Descargar ${clip.title}`}
                          className="p-1.5 rounded-md text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleDeleteClip(clip.id)}
                          disabled={deletingClipId === clip.id}
                          aria-label={`Eliminar ${clip.title}`}
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors"
                        >
                          {deletingClipId === clip.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
