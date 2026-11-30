import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileAudio2,
  Loader2,
  Mic,
  Play,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CHATTERBOX_CONTEXT_SCENARIOS,
  CHATTERBOX_EMOTIONS,
  CHATTERBOX_MOODS,
  CHATTERBOX_PERSONALITY_ARCHETYPES,
} from '../data/catalog';
import type {
  ArgentineRegion,
  CallCenterDepartment,
  ChatterboxEmotionId,
  ChatterboxLanguage,
  ChatterboxMoodId,
  ContextScenarioId,
  PersonalityArchetypeId,
  VoiceProfile,
} from '../types/voice';
import {
  computeChatterboxSettingsFromProfile,
  deriveProfileNameFromWavFilename,
  isWavAudioFile,
  validateWavOnlyCloneInput,
} from '../utils/voiceLogic';
import { fetchApiJson } from '../utils/safeFetch';
import { prepareWavForCloning } from '../utils/wavHelper';
import { VoiceAvatar } from './VoiceAvatar';

interface CloningLabViewProps {
  voices: VoiceProfile[];
  chatterboxConfigured: boolean;
  chatterboxBackend: 'self_hosted' | 'replicate' | 'unconfigured';
  onVoiceCreated: (voice: VoiceProfile) => void;
  onVoiceDeleted: (id: string) => void;
  onTestInStudio: (voiceId: string) => void;
}

type CloneLabMode = 'wav_only' | 'full';

const DEPARTMENTS: CallCenterDepartment[] = [
  'Atención al Cliente',
  'Cobranzas',
  'Ventas Consultivas',
  'Mesa de Ayuda Técnica',
  'Retención y Fidelización',
];

const REGIONS: ArgentineRegion[] = [
  'Buenos Aires (Rioplatense)',
  'Córdoba',
  'Rosario',
  'Mendoza',
  'Posadas (Misiones)',
];

function findLabel<T extends { id: string; label: string }>(list: T[], id?: string): string | null {
  if (!id) return null;
  return list.find((item) => item.id === id)?.label ?? null;
}

export function CloningLabView({
  voices,
  chatterboxConfigured,
  chatterboxBackend,
  onVoiceCreated,
  onVoiceDeleted,
  onTestInStudio,
}: CloningLabViewProps) {
  const [labMode, setLabMode] = useState<CloneLabMode>('wav_only');
  const [name, setName] = useState('');
  const [wavProfileName, setWavProfileName] = useState('');
  const [department, setDepartment] = useState<CallCenterDepartment>('Atención al Cliente');
  const [region, setRegion] = useState<ArgentineRegion>('Buenos Aires (Rioplatense)');

  const [personalityArchetype, setPersonalityArchetype] =
    useState<PersonalityArchetypeId>('empatica_contenedora');
  const [personalityNotes, setPersonalityNotes] = useState('');
  const [contextScenario, setContextScenario] = useState<ContextScenarioId>('atencion_reclamos');
  const [contextNotes, setContextNotes] = useState('');
  const [emotion, setEmotion] = useState<ChatterboxEmotionId>('empatica');
  const [mood, setMood] = useState<ChatterboxMoodId>('equilibrado');
  const [language, setLanguage] = useState<ChatterboxLanguage>('es');

  const computedDefaults = computeChatterboxSettingsFromProfile({
    personalityArchetype,
    contextScenario,
    emotion,
    mood,
    language,
  });
  const [exaggeration, setExaggeration] = useState<number>(computedDefaults.exaggeration);
  const [cfgWeight, setCfgWeight] = useState<number>(computedDefaults.cfgWeight);
  const [temperature, setTemperature] = useState<number>(computedDefaults.temperature);

  const [sampleBase64, setSampleBase64] = useState<string | null>(null);
  const [sampleMimeType, setSampleMimeType] = useState<string | null>(null);
  const [sampleName, setSampleName] = useState<string | null>(null);
  const [sampleSizeBytes, setSampleSizeBytes] = useState<number>(0);
  const [samplePreviewUrl, setSamplePreviewUrl] = useState<string | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const clonedVoices = voices.filter((v) => v.category === 'cloned_test');

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (samplePreviewUrl) URL.revokeObjectURL(samplePreviewUrl);
    };
  }, [samplePreviewUrl]);

  function syncChatterboxSliders(next: {
    personalityArchetype?: PersonalityArchetypeId;
    contextScenario?: ContextScenarioId;
    emotion?: ChatterboxEmotionId;
    mood?: ChatterboxMoodId;
    language?: ChatterboxLanguage;
  }) {
    const updated = computeChatterboxSettingsFromProfile({
      personalityArchetype: next.personalityArchetype ?? personalityArchetype,
      contextScenario: next.contextScenario ?? contextScenario,
      emotion: next.emotion ?? emotion,
      mood: next.mood ?? mood,
      language: next.language ?? language,
    });
    setExaggeration(updated.exaggeration);
    setCfgWeight(updated.cfgWeight);
    setTemperature(updated.temperature);
  }

  function clearSample() {
    if (samplePreviewUrl) URL.revokeObjectURL(samplePreviewUrl);
    setSampleBase64(null);
    setSampleMimeType(null);
    setSampleName(null);
    setSampleSizeBytes(0);
    setSamplePreviewUrl(null);
  }

  function handleModeSwitch(nextMode: CloneLabMode) {
    if (nextMode === labMode) return;
    setLabMode(nextMode);
    setErrorMsg(null);
    setSuccessMsg(null);
    if (
      nextMode === 'wav_only' &&
      sampleName &&
      !isWavAudioFile(sampleName, sampleMimeType ?? undefined)
    ) {
      clearSample();
    }
  }

  async function handleFileSelected(file: File | undefined, strictWav = false) {
    if (!file) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (strictWav && !isWavAudioFile(file.name, file.type)) {
      setErrorMsg('Solo se admiten archivos .wav en el modo "Solo Audio .WAV".');
      return;
    }

    const isWav = isWavAudioFile(file.name, file.type);
    const maxBytes = isWav ? 30 * 1024 * 1024 : 7.5 * 1024 * 1024;
    if (file.size > maxBytes) {
      setErrorMsg(
        isWav
          ? 'El archivo .wav supera los 30 MB permitidos.'
          : 'El archivo supera los 7.5 MB permitidos.'
      );
      return;
    }

    if (isWav) {
      try {
        const prepared = await prepareWavForCloning(file);
        if (samplePreviewUrl) URL.revokeObjectURL(samplePreviewUrl);
        setSampleBase64(prepared.base64);
        setSampleMimeType('audio/wav');
        setSampleName(file.name);
        setSampleSizeBytes(prepared.sizeBytes);
        setSamplePreviewUrl(URL.createObjectURL(prepared.previewBlob));
        if (strictWav) {
          setWavProfileName(deriveProfileNameFromWavFilename(file.name));
        } else if (!name.trim()) {
          setName(deriveProfileNameFromWavFilename(file.name));
        }
        return;
      } catch {
        setErrorMsg(
          'No se pudo procesar el archivo .wav seleccionado. Verificá que sea un audio PCM/WAV válido.'
        );
        return;
      }
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      if (samplePreviewUrl) URL.revokeObjectURL(samplePreviewUrl);
      setSampleBase64(base64);
      setSampleMimeType(file.type || 'audio/wav');
      setSampleName(file.name);
      setSampleSizeBytes(file.size);
      setSamplePreviewUrl(URL.createObjectURL(file));
      if (!name.trim()) {
        setName(deriveProfileNameFromWavFilename(file.name));
      }
    };
    reader.readAsDataURL(file);
  }

  async function startRecording() {
    setErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Tu navegador no soporta grabación de micrófono en este contexto.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          const resStr = typeof reader.result === 'string' ? reader.result : '';
          const idx = resStr.indexOf(',');
          const b64 = idx >= 0 ? resStr.slice(idx + 1) : resStr;
          if (samplePreviewUrl) URL.revokeObjectURL(samplePreviewUrl);
          setSampleBase64(b64);
          setSampleMimeType(blob.type.split(';')[0] || 'audio/webm');
          setSampleName(`grabacion-mic-${recordingSeconds}s.webm`);
          setSampleSizeBytes(blob.size);
          setSamplePreviewUrl(URL.createObjectURL(blob));
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setErrorMsg(
        'No se pudo acceder al micrófono. Verificá los permisos o subí un archivo de audio.'
      );
    }
  }

  function stopRecording() {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  }

  async function handleCreateWavOnlyProfile(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const validation = validateWavOnlyCloneInput({
      name: wavProfileName,
      filename: sampleName ?? undefined,
      mimeType: sampleMimeType ?? undefined,
      hasAudioSample: Boolean(sampleBase64),
    });

    if (!validation.valid) {
      setErrorMsg(validation.error ?? 'Seleccioná un archivo audio.wav válido.');
      return;
    }

    const resolvedName =
      wavProfileName.trim() || deriveProfileNameFromWavFilename(sampleName || 'audio.wav');

    setIsSubmitting(true);
    try {
      const result = await fetchApiJson<{ voice?: VoiceProfile; error?: string }>(
        '/api/voices/clone',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            wavOnly: true,
            cloningEngine: 'chatterbox',
            name: resolvedName,
            department,
            region,
            personalityArchetype,
            personalityNotes,
            contextScenario,
            contextNotes,
            emotion,
            mood,
            chatterboxSettings: {
              exaggeration,
              cfgWeight,
              temperature,
              language,
            },
            sampleFilename: sampleName ?? 'audio.wav',
            sampleBase64,
            sampleMimeType: 'audio/wav',
          }),
        }
      );
      if (!result.ok || !result.data?.voice) {
        throw new Error(
          result.error || 'No se pudo generar el perfil Chatterbox desde audio.wav.'
        );
      }

      onVoiceCreated(result.data.voice);
      setSuccessMsg(`Perfil Chatterbox "${result.data.voice.name}" creado y listo para pruebas.`);
      setWavProfileName('');
      clearSample();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al procesar el archivo .wav.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCreateClone(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!name.trim() || name.trim().length < 2) {
      setErrorMsg('Ingresá un nombre de al menos 2 caracteres para el perfil Chatterbox.');
      return;
    }
    if (!sampleBase64) {
      setErrorMsg('Subí o grabá una muestra de audio de referencia (ideal .wav de 5 a 15 s).');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await fetchApiJson<{ voice?: VoiceProfile; error?: string }>(
        '/api/voices/clone',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cloningEngine: 'chatterbox',
            name: name.trim(),
            department,
            region,
            personalityArchetype,
            personalityNotes,
            contextScenario,
            contextNotes,
            emotion,
            mood,
            chatterboxSettings: {
              exaggeration,
              cfgWeight,
              temperature,
              language,
            },
            sampleFilename: sampleName ?? 'muestra.wav',
            sampleBase64,
            sampleMimeType: sampleMimeType ?? 'audio/wav',
          }),
        }
      );
      if (!result.ok || !result.data?.voice) {
        throw new Error(result.error || 'No se pudo crear el perfil de clonación Chatterbox.');
      }

      onVoiceCreated(result.data.voice);
      setSuccessMsg(
        `Perfil Chatterbox "${result.data.voice.name}" creado con personalidad, contexto y emoción.`
      );
      setName('');
      setPersonalityNotes('');
      setContextNotes('');
      clearSample();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al crear el perfil Chatterbox.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDelete(voice: VoiceProfile) {
    setDeletingId(voice.id);
    setErrorMsg(null);
    try {
      const result = await fetchApiJson<{ error?: string }>(
        `/api/voices/${encodeURIComponent(voice.id)}`,
        {
          method: 'DELETE',
        }
      );
      if (!result.ok) {
        throw new Error(result.error || 'No se pudo eliminar la voz.');
      }
      onVoiceDeleted(voice.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al eliminar la voz.');
    } finally {
      setDeletingId(null);
    }
  }

  const activePersonality = CHATTERBOX_PERSONALITY_ARCHETYPES.find(
    (p) => p.id === personalityArchetype
  );
  const activeContext = CHATTERBOX_CONTEXT_SCENARIOS.find((c) => c.id === contextScenario);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left 7 cols: Chatterbox Zero-Shot Voice Lab */}
      <section
        aria-labelledby="clone-form-heading"
        className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-5"
      >
        <div className="border-b border-slate-100 dark:border-slate-800 pb-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
            <div>
              <h2
                id="clone-form-heading"
                className="text-lg font-semibold text-slate-900 dark:text-slate-100"
              >
                Laboratorio de Clonación Chatterbox (Pruebas)
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                Clonación zero-shot con <span className="font-medium">Chatterbox</span> desde muestra{' '}
                <span className="font-mono">.wav</span>, configurando personalidad, contexto, emociones y
                estado de ánimo sin depender de cuota externa al registrar el perfil.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Modo de creación de perfil"
              className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            >
              <button
                type="button"
                role="tab"
                aria-selected={labMode === 'wav_only'}
                onClick={() => handleModeSwitch('wav_only')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  labMode === 'wav_only'
                    ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Solo Audio .WAV
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={labMode === 'full'}
                onClick={() => handleModeSwitch('full')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  labMode === 'full'
                    ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Perfil, Emoción y Contexto
              </button>
            </div>

            <span className="text-xs text-slate-500 dark:text-slate-400">
              Síntesis Chatterbox:{' '}
              {chatterboxConfigured
                ? chatterboxBackend === 'self_hosted'
                  ? 'Servidor propio conectado'
                  : 'Replicate conectado'
                : 'Configurar CHATTERBOX_API_URL o REPLICATE_API_TOKEN en Render'}
            </span>
          </div>
        </div>

        {labMode === 'wav_only' ? (
          <form onSubmit={handleCreateWavOnlyProfile} className="space-y-4">
            <label
              htmlFor="wav-only-file-input"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleFileSelected(e.dataTransfer.files?.[0], true);
              }}
              className="flex flex-col items-center justify-center gap-2.5 p-7 rounded-xl border-2 border-dashed border-blue-200 dark:border-blue-800/80 bg-blue-50/50 dark:bg-blue-950/20 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-center cursor-pointer transition-colors"
            >
              <div className="w-11 h-11 rounded-full bg-blue-100 dark:bg-blue-900/60 flex items-center justify-center text-blue-700 dark:text-blue-300">
                <FileAudio2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {sampleName ? `Archivo cargado: ${sampleName}` : 'Seleccionar archivo audio.wav'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Hacé clic o arrastrá un archivo <span className="font-mono">.wav</span> limpio de 5 a 15 s
                  (hasta 30 MB, optimización automática a 24 kHz)
                </p>
              </div>
              <input
                id="wav-only-file-input"
                type="file"
                accept=".wav,audio/wav,audio/wave,audio/x-wav"
                className="sr-only"
                onChange={(e) => {
                  handleFileSelected(e.target.files?.[0], true);
                  e.target.value = '';
                }}
              />
            </label>

            {samplePreviewUrl && (
              <div className="space-y-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {sampleName}
                    </p>
                    <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      WAV · {(sampleSizeBytes / 1024).toFixed(1)} KB
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      clearSample();
                      setWavProfileName('');
                    }}
                    className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-700 dark:hover:text-red-400 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 self-start sm:self-center shrink-0"
                  >
                    Quitar .wav
                  </button>
                </div>

                <audio controls src={samplePreviewUrl} className="w-full h-8" />

                <div>
                  <label
                    htmlFor="wav-profile-name"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Nombre del perfil generado (opcional, auto-completado)
                  </label>
                  <input
                    id="wav-profile-name"
                    type="text"
                    value={wavProfileName}
                    onChange={(e) => setWavProfileName(e.target.value)}
                    placeholder="Ej: Valeria Prueba (WAV)"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {/* Quick Emotion / Mood / Personality / Context selector inside WAV-only too */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label
                  htmlFor="wav-emotion"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Emoción Inicial
                </label>
                <select
                  id="wav-emotion"
                  value={emotion}
                  onChange={(e) => {
                    const next = e.target.value as ChatterboxEmotionId;
                    setEmotion(next);
                    syncChatterboxSliders({ emotion: next });
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                >
                  {CHATTERBOX_EMOTIONS.map((em) => (
                    <option key={em.id} value={em.id}>
                      {em.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="wav-mood"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Estado de Ánimo
                </label>
                <select
                  id="wav-mood"
                  value={mood}
                  onChange={(e) => {
                    const next = e.target.value as ChatterboxMoodId;
                    setMood(next);
                    syncChatterboxSliders({ mood: next });
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                >
                  {CHATTERBOX_MOODS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="wav-personality"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Personalidad Base
                </label>
                <select
                  id="wav-personality"
                  value={personalityArchetype}
                  onChange={(e) => {
                    const next = e.target.value as PersonalityArchetypeId;
                    setPersonalityArchetype(next);
                    syncChatterboxSliders({ personalityArchetype: next });
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                >
                  {CHATTERBOX_PERSONALITY_ARCHETYPES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="wav-context"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Contexto de Uso
                </label>
                <select
                  id="wav-context"
                  value={contextScenario}
                  onChange={(e) => {
                    const next = e.target.value as ContextScenarioId;
                    setContextScenario(next);
                    syncChatterboxSliders({ contextScenario: next });
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                >
                  {CHATTERBOX_CONTEXT_SCENARIOS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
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

            {successMsg && (
              <div
                role="status"
                className="flex items-start gap-2.5 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-900 dark:text-emerald-200"
              >
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>{successMsg}</span>
              </div>
            )}

            <div className="pt-1 flex justify-end">
              <button
                type="submit"
                disabled={isSubmitting || !sampleBase64}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 transition-colors whitespace-nowrap shrink-0"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Guardando perfil Chatterbox...</span>
                  </>
                ) : (
                  <span>Crear Perfil desde audio.wav</span>
                )}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleCreateClone} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="clone-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Nombre del Perfil Chatterbox
                </label>
                <input
                  id="clone-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej: Valeria Demo · Proyecto"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="clone-dept"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Área o Rol
                </label>
                <select
                  id="clone-dept"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value as CallCenterDepartment)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                >
                  {DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="clone-region"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Variante Regional
                </label>
                <select
                  id="clone-region"
                  value={region}
                  onChange={(e) => setRegion(e.target.value as ArgentineRegion)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                >
                  {REGIONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="clone-lang"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Idioma Objetivo (Chatterbox Multilingual)
                </label>
                <select
                  id="clone-lang"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as ChatterboxLanguage)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                >
                  <option value="es">Español (es)</option>
                  <option value="en">Inglés (en)</option>
                  <option value="pt">Portugués (pt)</option>
                </select>
              </div>
            </div>

            {/* Personality & Context */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Personalidad, Contexto, Emoción y Estado de Ánimo
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="clone-personality"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Personalidad del Perfil
                  </label>
                  <select
                    id="clone-personality"
                    value={personalityArchetype}
                    onChange={(e) => {
                      const next = e.target.value as PersonalityArchetypeId;
                      setPersonalityArchetype(next);
                      syncChatterboxSliders({ personalityArchetype: next });
                    }}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                  >
                    {CHATTERBOX_PERSONALITY_ARCHETYPES.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  {activePersonality && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {activePersonality.description}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="clone-context"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Contexto de Escenario
                  </label>
                  <select
                    id="clone-context"
                    value={contextScenario}
                    onChange={(e) => {
                      const next = e.target.value as ContextScenarioId;
                      setContextScenario(next);
                      syncChatterboxSliders({ contextScenario: next });
                    }}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                  >
                    {CHATTERBOX_CONTEXT_SCENARIOS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  {activeContext && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {activeContext.description}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="clone-emotion"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Emoción Dominante
                  </label>
                  <select
                    id="clone-emotion"
                    value={emotion}
                    onChange={(e) => {
                      const next = e.target.value as ChatterboxEmotionId;
                      setEmotion(next);
                      syncChatterboxSliders({ emotion: next });
                    }}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                  >
                    {CHATTERBOX_EMOTIONS.map((em) => (
                      <option key={em.id} value={em.id}>
                        {em.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="clone-mood"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Estado de Ánimo
                  </label>
                  <select
                    id="clone-mood"
                    value={mood}
                    onChange={(e) => {
                      const next = e.target.value as ChatterboxMoodId;
                      setMood(next);
                      syncChatterboxSliders({ mood: next });
                    }}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
                  >
                    {CHATTERBOX_MOODS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Calibrated Chatterbox parameters */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">Exaggeration</span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {exaggeration.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={2.0}
                    step={0.05}
                    value={exaggeration}
                    onChange={(e) => setExaggeration(Number(e.target.value))}
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">CFG / Ritmo</span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {cfgWeight.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.0}
                    max={1.0}
                    step={0.05}
                    value={cfgWeight}
                    onChange={(e) => setCfgWeight(Number(e.target.value))}
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-slate-700 dark:text-slate-300">Temperature</span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {temperature.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1.5}
                    step={0.05}
                    value={temperature}
                    onChange={(e) => setTemperature(Number(e.target.value))}
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="clone-personality-notes"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Rasgos de Personalidad (Opcional)
                  </label>
                  <textarea
                    id="clone-personality-notes"
                    rows={2}
                    value={personalityNotes}
                    onChange={(e) => setPersonalityNotes(e.target.value)}
                    placeholder="Ej: Segura, cálida, evita sonar apurada..."
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="clone-context-notes"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Contexto Situacional (Opcional)
                  </label>
                  <textarea
                    id="clone-context-notes"
                    rows={2}
                    value={contextNotes}
                    onChange={(e) => setContextNotes(e.target.value)}
                    placeholder="Ej: Demo para aprobación del proyecto principal..."
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Audio Upload or Microphone Capture */}
            <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Muestra de Audio de Referencia (Requerida para clonación Chatterbox)
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700/80 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer transition-colors">
                  <Upload className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  <span>Subir audio (.wav, .mp3, .webm)</span>
                  <input
                    type="file"
                    accept="audio/*"
                    className="sr-only"
                    onChange={(e) => handleFileSelected(e.target.files?.[0], false)}
                  />
                </label>

                {!isRecording ? (
                  <button
                    type="button"
                    onClick={startRecording}
                    className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    <Mic className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>Grabar muestra con micrófono</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 text-sm font-medium text-red-700 dark:text-red-300 transition-colors"
                  >
                    <Square className="w-4 h-4 fill-current" />
                    <span className="font-mono tabular-nums">
                      Detener grabación ({recordingSeconds} s)
                    </span>
                  </button>
                )}
              </div>

              {samplePreviewUrl && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                      {sampleName}
                    </p>
                    <audio controls src={samplePreviewUrl} className="w-full mt-2 h-8" />
                  </div>
                  <button
                    type="button"
                    onClick={clearSample}
                    className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-700 dark:hover:text-red-400 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 self-start sm:self-center shrink-0"
                  >
                    Quitar muestra
                  </button>
                </div>
              )}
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

            {successMsg && (
              <div
                role="status"
                className="flex items-start gap-2.5 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-900 dark:text-emerald-200"
              >
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>{successMsg}</span>
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 transition-colors whitespace-nowrap shrink-0"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Creando perfil Chatterbox...</span>
                  </>
                ) : (
                  <span>Crear Perfil Chatterbox de Prueba</span>
                )}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Right 5 cols: Cloned Test Voices Catalog */}
      <section
        aria-labelledby="cloned-list-heading"
        className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
      >
        <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between gap-2">
          <div>
            <h2
              id="cloned-list-heading"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Voces Clonadas para Pruebas
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Perfiles activos en entorno de prueba personal
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
            {clonedVoices.length} perfiles
          </span>
        </div>

        {clonedVoices.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Todavía no creaste voces clonadas
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Seleccioná un archivo .wav en el panel izquierdo para crear tu primer perfil Chatterbox.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {clonedVoices.map((voice) => {
              const emotionLabel = findLabel(CHATTERBOX_EMOTIONS, voice.emotion);
              const moodLabel = findLabel(CHATTERBOX_MOODS, voice.mood);
              const personalityLabel = findLabel(
                CHATTERBOX_PERSONALITY_ARCHETYPES,
                voice.personalityArchetype
              );
              const contextLabel = findLabel(CHATTERBOX_CONTEXT_SCENARIOS, voice.contextScenario);

              return (
                <article key={voice.id} className="py-4 first:pt-1 last:pb-1 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <VoiceAvatar name={voice.name} isCloned size="sm" />
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {voice.name}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {voice.cloningEngine === 'chatterbox' ? 'Chatterbox' : voice.baseVoice} ·{' '}
                          {voice.department} · {voice.region}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDelete(voice)}
                      disabled={deletingId === voice.id}
                      aria-label={`Eliminar ${voice.name}`}
                      className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-md transition-colors shrink-0"
                    >
                      {deletingId === voice.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  {(emotionLabel || moodLabel || personalityLabel || contextLabel) && (
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {[personalityLabel, contextLabel, emotionLabel, moodLabel]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}

                  {(voice.personalityNotes || voice.contextNotes) && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {[voice.personalityNotes, voice.contextNotes].filter(Boolean).join(' — ')}
                    </p>
                  )}

                  {voice.chatterboxSettings && (
                    <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      lang:{voice.chatterboxSettings.language} · exag:{voice.chatterboxSettings.exaggeration.toFixed(2)} · cfg:{voice.chatterboxSettings.cfgWeight.toFixed(2)} · temp:{voice.chatterboxSettings.temperature.toFixed(2)}
                    </p>
                  )}

                  {voice.sampleAudioUrl && (
                    <audio controls src={voice.sampleAudioUrl} className="w-full h-8" />
                  )}

                  <div className="pt-1 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onTestInStudio(voice.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Probar con Chatterbox en Estudio</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
