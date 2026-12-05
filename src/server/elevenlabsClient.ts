import type {
  ElevenLabsAccountVoice,
  ElevenLabsModelId,
  ElevenLabsVoiceSettings,
} from '../types/voice.ts';
import { isValidElevenLabsVoiceId } from '../utils/voiceLogic.ts';

const ELEVENLABS_BASE_URL = 'https://api.elevenlabs.io/v1';

const ALLOWED_MODELS: ReadonlySet<string> = new Set([
  'eleven_multilingual_v2',
  'eleven_flash_v2_5',
  'eleven_turbo_v2_5',
]);

export function getConfiguredElevenLabsApiKey(): string | null {
  const key = (process.env.ELEVENLABS_API_KEY || process.env.elevenlabs_api_key)?.trim();
  if (!key) return null;
  if (key === 'MY_ELEVENLABS_API_KEY' || key.includes('YOUR_ELEVENLABS')) return null;
  if (key.length < 12) return null;
  return key;
}

export function isElevenLabsConfigured(): boolean {
  return Boolean(getConfiguredElevenLabsApiKey());
}

function getElevenLabsApiKey(): string {
  const key = getConfiguredElevenLabsApiKey();
  if (!key) {
    throw Object.assign(
      new Error(
        'Falta configurar ELEVENLABS_API_KEY en el servidor (.env o variables de entorno en Render/VPS).'
      ),
      { statusCode: 500, code: 'MISSING_ELEVENLABS_KEY' }
    );
  }
  return key;
}

function clampUnit(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(1, Math.max(0, Math.round(num * 100) / 100));
}

export function normalizeElevenLabsSettings(raw: unknown): ElevenLabsVoiceSettings {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    stability: clampUnit(obj.stability, 0.58),
    similarityBoost: clampUnit(obj.similarityBoost, 0.78),
    style: clampUnit(obj.style, 0.35),
    useSpeakerBoost: typeof obj.useSpeakerBoost === 'boolean' ? obj.useSpeakerBoost : true,
  };
}

export function normalizeElevenLabsModel(raw: unknown): ElevenLabsModelId {
  return typeof raw === 'string' && ALLOWED_MODELS.has(raw)
    ? (raw as ElevenLabsModelId)
    : 'eleven_multilingual_v2';
}

export async function synthesizeElevenLabsSpeech(params: {
  text: string;
  voiceId: string;
  modelId: ElevenLabsModelId;
  settings: ElevenLabsVoiceSettings;
}): Promise<{ mp3Buffer: Buffer; latencyMs: number }> {
  const apiKey = getElevenLabsApiKey();
  const cleanVoiceId = params.voiceId.trim();
  if (!isValidElevenLabsVoiceId(cleanVoiceId)) {
    throw Object.assign(new Error('El Voice ID de ElevenLabs no es válido.'), {
      statusCode: 400,
      code: 'INVALID_VOICE_ID',
    });
  }

  const startedAt = Date.now();
  const url = `${ELEVENLABS_BASE_URL}/text-to-speech/${encodeURIComponent(cleanVoiceId)}?output_format=mp3_44100_128`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text: params.text.trim(),
      model_id: params.modelId,
      voice_settings: {
        stability: params.settings.stability,
        similarity_boost: params.settings.similarityBoost,
        style: params.settings.style,
        use_speaker_boost: params.settings.useSpeakerBoost,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    if (res.status === 401 || res.status === 403) {
      throw Object.assign(
        new Error('La clave ELEVENLABS_API_KEY es inválida o no tiene permisos.'),
        { statusCode: 403, code: 'ELEVENLABS_AUTH_ERROR' }
      );
    }
    if (res.status === 404) {
      throw Object.assign(
        new Error(`No se encontró el Voice ID "${cleanVoiceId}" en tu cuenta de ElevenLabs.`),
        { statusCode: 404, code: 'ELEVENLABS_VOICE_NOT_FOUND' }
      );
    }
    if (res.status === 429) {
      throw Object.assign(
        new Error('Se alcanzó el límite de cuota o concurrencia de ElevenLabs.'),
        { statusCode: 429, code: 'ELEVENLABS_QUOTA' }
      );
    }
    throw Object.assign(
      new Error(`Error de ElevenLabs (${res.status}): ${errText.slice(0, 180) || 'fallo en síntesis.'}`),
      { statusCode: res.status >= 400 ? res.status : 502, code: 'ELEVENLABS_ERROR' }
    );
  }

  const arrayBuffer = await res.arrayBuffer();
  return {
    mp3Buffer: Buffer.from(arrayBuffer),
    latencyMs: Date.now() - startedAt,
  };
}

export async function listElevenLabsAccountVoices(): Promise<ElevenLabsAccountVoice[]> {
  const apiKey = getElevenLabsApiKey();
  const res = await fetch(`${ELEVENLABS_BASE_URL}/voices`, {
    method: 'GET',
    headers: {
      'xi-api-key': apiKey,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    throw Object.assign(
      new Error('No se pudo obtener el catálogo de voces desde ElevenLabs.'),
      { statusCode: res.status >= 400 ? res.status : 502, code: 'ELEVENLABS_LIST_ERROR' }
    );
  }

  const data = (await res.json()) as {
    voices?: Array<{
      voice_id?: string;
      name?: string;
      category?: string;
      labels?: Record<string, string>;
      preview_url?: string;
    }>;
  };

  return (data.voices ?? [])
    .filter((v): v is { voice_id: string; name: string; category?: string; labels?: Record<string, string>; preview_url?: string } =>
      Boolean(v.voice_id && v.name)
    )
    .slice(0, 60)
    .map((v) => ({
      voiceId: v.voice_id,
      name: v.name,
      category: v.category ?? 'custom',
      accent: v.labels?.accent,
      language: v.labels?.language,
      previewUrl: v.preview_url,
    }));
}

export const DEFAULT_ELEVENLABS_AGENT_ID = 'agent_3701m91zqcmde6w90mdfx47r22x3';

export function normalizeElevenLabsAgentId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^agent_[a-zA-Z0-9_-]{6,80}$/.test(trimmed)) return null;
  return trimmed;
}

export async function getConvaiSignedUrl(agentId: string): Promise<{
  ok: true;
  agentId: string;
  signedUrl: string | null;
  fallbackToPublicAgent: boolean;
  reason?: string;
}> {
  const cleanAgentId = normalizeElevenLabsAgentId(agentId);
  if (!cleanAgentId) {
    throw Object.assign(
      new Error('El Agent ID de ElevenLabs no es válido (debe empezar con "agent_").'),
      { statusCode: 400, code: 'INVALID_AGENT_ID' }
    );
  }

  const apiKey = getConfiguredElevenLabsApiKey();
  if (!apiKey) {
    return {
      ok: true,
      agentId: cleanAgentId,
      signedUrl: null,
      fallbackToPublicAgent: true,
      reason: 'missing_api_key',
    };
  }

  const url = `${ELEVENLABS_BASE_URL}/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(cleanAgentId)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      'xi-api-key': apiKey,
      Accept: 'application/json',
    },
  });

  if (res.status === 401 || res.status === 403) {
    return {
      ok: true,
      agentId: cleanAgentId,
      signedUrl: null,
      fallbackToPublicAgent: true,
      reason: 'missing_convai_permission',
    };
  }

  if (res.status === 404) {
    throw Object.assign(
      new Error(`No se encontró el agente "${cleanAgentId}" en ElevenLabs.`),
      { statusCode: 404, code: 'ELEVENLABS_AGENT_NOT_FOUND' }
    );
  }

  if (!res.ok) {
    return {
      ok: true,
      agentId: cleanAgentId,
      signedUrl: null,
      fallbackToPublicAgent: true,
      reason: `http_${res.status}`,
    };
  }

  const data = (await res.json()) as { signed_url?: string };
  const signedUrl = typeof data.signed_url === 'string' && data.signed_url.trim()
    ? data.signed_url.trim()
    : null;

  return {
    ok: true,
    agentId: cleanAgentId,
    signedUrl,
    fallbackToPublicAgent: !signedUrl,
  };
}

