import type { ChatterboxSettings } from '../types/voice.ts';

export type ChatterboxBackend = 'self_hosted' | 'replicate' | 'unconfigured';

export interface ChatterboxStatus {
  configured: boolean;
  backend: ChatterboxBackend;
  selfHostedConfigured: boolean;
  replicateConfigured: boolean;
}

function getChatterboxUrl(): string | null {
  const raw = process.env.CHATTERBOX_API_URL?.trim();
  if (!raw || raw.includes('YOUR_CHATTERBOX')) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return raw.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function getReplicateToken(): string | null {
  const raw = process.env.REPLICATE_API_TOKEN?.trim();
  if (!raw || raw === 'MY_REPLICATE_API_TOKEN' || raw.includes('YOUR_REPLICATE')) return null;
  return raw;
}

export function getChatterboxStatus(): ChatterboxStatus {
  const selfHostedConfigured = Boolean(getChatterboxUrl());
  const replicateConfigured = Boolean(getReplicateToken());
  const backend: ChatterboxBackend = selfHostedConfigured
    ? 'self_hosted'
    : replicateConfigured
      ? 'replicate'
      : 'unconfigured';

  return {
    configured: selfHostedConfigured || replicateConfigured,
    backend,
    selfHostedConfigured,
    replicateConfigured,
  };
}

export function isChatterboxConfigured(): boolean {
  return getChatterboxStatus().configured;
}

async function synthesizeViaSelfHosted(params: {
  baseUrl: string;
  text: string;
  referenceAudioBuffer?: Buffer;
  referenceMimeType?: string;
  voiceName: string;
  settings: ChatterboxSettings;
}): Promise<Buffer> {
  const token = process.env.CHATTERBOX_API_TOKEN?.trim();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const payload = {
    text: params.text,
    input: params.text,
    voice: params.voiceName,
    language: params.settings.language,
    exaggeration: params.settings.exaggeration,
    cfg_weight: params.settings.cfgWeight,
    cfg: params.settings.cfgWeight,
    temperature: params.settings.temperature,
    ...(params.settings.seed !== undefined ? { seed: params.settings.seed } : {}),
    ...(params.referenceAudioBuffer
      ? {
          audio_prompt_base64: params.referenceAudioBuffer.toString('base64'),
          audio_mime_type: params.referenceMimeType || 'audio/wav',
        }
      : {}),
  };

  let res = await fetch(`${params.baseUrl}/speech`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(120_000),
  });

  if (res.status === 404) {
    res = await fetch(`${params.baseUrl}/v1/audio/speech`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(120_000),
    });
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw Object.assign(
      new Error(
        `El servicio Chatterbox devolvió HTTP ${res.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`
      ),
      { statusCode: res.status >= 400 && res.status < 600 ? res.status : 502 }
    );
  }

  const arr = await res.arrayBuffer();
  const buf = Buffer.from(arr);
  if (buf.byteLength < 64) {
    throw new Error('El servidor Chatterbox devolvió un archivo de audio vacío.');
  }
  return buf;
}

async function synthesizeViaReplicate(params: {
  token: string;
  text: string;
  referenceAudioBuffer?: Buffer;
  referenceMimeType?: string;
  settings: ChatterboxSettings;
}): Promise<Buffer> {
  const input: Record<string, unknown> = {
    prompt: params.text,
    language: params.settings.language,
    exaggeration: params.settings.exaggeration,
    cfg_weight: params.settings.cfgWeight,
    temperature: params.settings.temperature,
    seed: params.settings.seed ?? 0,
  };

  if (params.referenceAudioBuffer) {
    const mime = params.referenceMimeType || 'audio/wav';
    input.reference_audio = `data:${mime};base64,${params.referenceAudioBuffer.toString('base64')}`;
  }

  const createRes = await fetch(
    'https://api.replicate.com/v1/models/resemble-ai/chatterbox-multilingual/predictions',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.token}`,
        'Content-Type': 'application/json',
        Prefer: 'wait=60',
      },
      body: JSON.stringify({ input }),
      signal: AbortSignal.timeout(90_000),
    }
  );

  const prediction = (await createRes.json().catch(() => ({}))) as {
    id?: string;
    status?: string;
    output?: unknown;
    error?: unknown;
    detail?: unknown;
    urls?: { get?: string };
  };

  if (!createRes.ok) {
    const detail =
      typeof prediction.detail === 'string'
        ? prediction.detail
        : typeof prediction.error === 'string'
          ? prediction.error
          : `HTTP ${createRes.status}`;
    throw Object.assign(new Error(`Replicate Chatterbox error: ${detail}`), {
      statusCode: createRes.status >= 400 ? createRes.status : 502,
    });
  }

  let current = prediction;
  const pollUrl = current.urls?.get;
  let attempts = 0;

  while (
    (current.status === 'starting' || current.status === 'processing') &&
    pollUrl &&
    attempts < 30
  ) {
    attempts += 1;
    await new Promise((r) => setTimeout(r, 1500));
    const pollRes = await fetch(pollUrl, {
      headers: { Authorization: `Bearer ${params.token}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (!pollRes.ok) break;
    current = (await pollRes.json()) as typeof current;
  }

  if (current.status === 'failed' || current.status === 'canceled') {
    throw Object.assign(
      new Error(
        `Chatterbox en Replicate falló: ${typeof current.error === 'string' ? current.error : current.status}`
      ),
      { statusCode: 502 }
    );
  }

  const outputUrl =
    typeof current.output === 'string'
      ? current.output
      : Array.isArray(current.output) && typeof current.output[0] === 'string'
        ? current.output[0]
        : null;

  if (!outputUrl || !outputUrl.startsWith('https://')) {
    throw Object.assign(
      new Error('Chatterbox en Replicate no devolvió una URL de audio válida.'),
      { statusCode: 502 }
    );
  }

  const audioRes = await fetch(outputUrl, { signal: AbortSignal.timeout(60_000) });
  if (!audioRes.ok) {
    throw new Error(`No se pudo descargar el audio generado por Chatterbox (${audioRes.status}).`);
  }
  const arr = await audioRes.arrayBuffer();
  return Buffer.from(arr);
}

export async function synthesizeChatterboxSpeech(params: {
  text: string;
  referenceAudioBuffer?: Buffer;
  referenceMimeType?: string;
  voiceName: string;
  settings: ChatterboxSettings;
}): Promise<{ wavBuffer: Buffer; latencyMs: number; modelUsed: string; backend: ChatterboxBackend }> {
  const startedAt = Date.now();
  const baseUrl = getChatterboxUrl();
  const replicateToken = getReplicateToken();

  if (baseUrl) {
    const wavBuffer = await synthesizeViaSelfHosted({
      baseUrl,
      text: params.text,
      referenceAudioBuffer: params.referenceAudioBuffer,
      referenceMimeType: params.referenceMimeType,
      voiceName: params.voiceName,
      settings: params.settings,
    });
    return {
      wavBuffer,
      latencyMs: Date.now() - startedAt,
      modelUsed: `chatterbox-${params.settings.language}`,
      backend: 'self_hosted',
    };
  }

  if (replicateToken) {
    const wavBuffer = await synthesizeViaReplicate({
      token: replicateToken,
      text: params.text,
      referenceAudioBuffer: params.referenceAudioBuffer,
      referenceMimeType: params.referenceMimeType,
      settings: params.settings,
    });
    return {
      wavBuffer,
      latencyMs: Date.now() - startedAt,
      modelUsed: 'chatterbox-multilingual-replicate',
      backend: 'replicate',
    };
  }

  throw Object.assign(
    new Error(
      'Falta configurar el servidor Chatterbox (CHATTERBOX_API_URL en Render/Docker o REPLICATE_API_TOKEN en Secrets) para sintetizar con esta voz clonada.'
    ),
    { statusCode: 503, code: 'CHATTERBOX_NOT_CONFIGURED' }
  );
}
