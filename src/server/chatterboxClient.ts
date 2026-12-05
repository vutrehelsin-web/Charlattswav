import crypto from 'node:crypto';
import type { ChatterboxSettings } from '../types/voice.ts';

export type ChatterboxBackend = 'self_hosted' | 'replicate' | 'unconfigured';
export type SelfHostedFlavor = 'chatterbox_tts_server' | 'vozsur_microservice';

export interface ChatterboxStatus {
  configured: boolean;
  backend: ChatterboxBackend;
  selfHostedConfigured: boolean;
  replicateConfigured: boolean;
}

const detectedFlavorCache = new Map<string, SelfHostedFlavor>();

export function getChatterboxUrl(): string | null {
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

export function buildDeterministicReferenceFilename(
  audioBuffer: Buffer,
  mimeType = 'audio/wav'
): string {
  const hash = crypto.createHash('sha256').update(audioBuffer).digest('hex').slice(0, 12);
  const ext = mimeType.toLowerCase().includes('mp3') || mimeType.toLowerCase().includes('mpeg')
    ? 'mp3'
    : 'wav';
  return `vozsur-${hash}.${ext}`;
}

export function buildChatterboxServerTtsPayload(params: {
  text: string;
  referenceFilename?: string;
  predefinedVoiceId?: string;
  settings: ChatterboxSettings;
}): Record<string, unknown> {
  const useClone = Boolean(params.referenceFilename);
  return {
    text: params.text,
    voice_mode: useClone ? 'clone' : 'predefined',
    ...(useClone
      ? { reference_audio_filename: params.referenceFilename }
      : { predefined_voice_id: params.predefinedVoiceId || 'Gianna.wav' }),
    output_format: 'wav',
    split_text: true,
    chunk_size: 120,
    exaggeration: params.settings.exaggeration,
    cfg_weight: params.settings.cfgWeight,
    temperature: params.settings.temperature,
    language: params.settings.language,
    stream: false,
    ...(params.settings.seed !== undefined && params.settings.seed > 0
      ? { seed: params.settings.seed }
      : {}),
  };
}

export function validateAudioResponseBuffer(buf: Buffer, contentType: string | null): void {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('text/html') || buf.subarray(0, 15).toString('ascii').toLowerCase().includes('<!doctype')) {
    throw Object.assign(
      new Error(
        'El servidor Chatterbox o su túnel devolvió una página HTML en lugar de audio (posible corte por tiempo límite en CPU o túnel caído).'
      ),
      { statusCode: 504, code: 'CHATTERBOX_HTML_RESPONSE' }
    );
  }
  if (buf.byteLength < 64) {
    throw Object.assign(new Error('El servidor Chatterbox devolvió un archivo de audio vacío.'), {
      statusCode: 502,
    });
  }
  const header = buf.subarray(0, 4).toString('ascii');
  if (ct.includes('audio/wav') && header !== 'RIFF') {
    throw Object.assign(new Error('El servidor Chatterbox no devolvió un audio WAV válido.'), {
      statusCode: 502,
    });
  }
}

function buildSelfHostedHeaders(includeJsonContentType: boolean): Record<string, string> {
  const token = process.env.CHATTERBOX_API_TOKEN?.trim();
  const headers: Record<string, string> = {};
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

function buildUnreachableSelfHostedError(err: unknown): Error & { statusCode: number; code: string } {
  const causeMsg =
    err instanceof Error && typeof (err as { cause?: { code?: unknown } }).cause?.code === 'string'
      ? ` (${String((err as { cause?: { code?: unknown } }).cause?.code)})`
      : '';
  return Object.assign(
    new Error(
      `No se pudo conectar al servidor Chatterbox (CHATTERBOX_API_URL)${causeMsg}. El túnel de tu PC/Colab está apagado o la URL venció. Si querés usar Replicate, borrá CHATTERBOX_API_URL en Render y dejá solo REPLICATE_API_TOKEN.`
    ),
    { statusCode: 502, code: 'CHATTERBOX_UNREACHABLE' }
  );
}

async function detectSelfHostedFlavor(baseUrl: string): Promise<SelfHostedFlavor> {
  const cached = detectedFlavorCache.get(baseUrl);
  if (cached) return cached;

  try {
    const res = await fetch(`${baseUrl}/api/model-info`, {
      method: 'GET',
      headers: buildSelfHostedHeaders(false),
      signal: AbortSignal.timeout(8_000),
    });

    if (res.ok) {
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (data && ('loaded' in data || 'supports_multilingual' in data || 'class_name' in data)) {
        detectedFlavorCache.set(baseUrl, 'chatterbox_tts_server');
        return 'chatterbox_tts_server';
      }
    }

    if (res.status === 404) {
      detectedFlavorCache.set(baseUrl, 'vozsur_microservice');
      return 'vozsur_microservice';
    }

    if (res.status === 524 || res.status === 502 || res.status === 503) {
      throw Object.assign(
        new Error(
          `El túnel o servidor Chatterbox respondió HTTP ${res.status}. Verificá que tu PC/Colab esté encendido, el túnel activo y sin tareas colgadas.`
        ),
        { statusCode: 504, code: 'CHATTERBOX_TUNNEL_UNAVAILABLE' }
      );
    }
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw Object.assign(
        new Error(
          'El servidor Chatterbox no respondió a tiempo (/api/model-info). Si está procesando otra locución en CPU, esperá a que termine o reinicialo.'
        ),
        { statusCode: 504, code: 'CHATTERBOX_TIMEOUT' }
      );
    }
    if (typeof err === 'object' && err !== null && 'statusCode' in err) {
      throw err;
    }
    throw buildUnreachableSelfHostedError(err);
  }

  return 'vozsur_microservice';
}

async function ensureReferenceUploadedOnChatterboxServer(params: {
  baseUrl: string;
  audioBuffer: Buffer;
  mimeType?: string;
}): Promise<string> {
  const filename = buildDeterministicReferenceFilename(params.audioBuffer, params.mimeType);
  const authHeaders = buildSelfHostedHeaders(false);

  const listRes = await fetch(`${params.baseUrl}/get_reference_files`, {
    method: 'GET',
    headers: authHeaders,
    signal: AbortSignal.timeout(10_000),
  });
  if (listRes.ok) {
    const existing = (await listRes.json().catch(() => [])) as unknown;
    if (Array.isArray(existing) && existing.includes(filename)) {
      return filename;
    }
  }

  const form = new FormData();
  const mime = params.mimeType || 'audio/wav';
  const blob = new Blob([new Uint8Array(params.audioBuffer)], { type: mime });
  form.append('files', blob, filename);

  const uploadRes = await fetch(`${params.baseUrl}/upload_reference`, {
    method: 'POST',
    headers: authHeaders,
    body: form,
    signal: AbortSignal.timeout(20_000),
  });

  if (!uploadRes.ok) {
    const detail = await uploadRes.text().catch(() => '');
    throw Object.assign(
      new Error(
        `No se pudo subir el audio de referencia al servidor Chatterbox (HTTP ${uploadRes.status}${detail ? `: ${detail.slice(0, 140)}` : ''}).`
      ),
      { statusCode: uploadRes.status >= 400 && uploadRes.status < 600 ? uploadRes.status : 502 }
    );
  }

  return filename;
}

async function synthesizeViaChatterboxTtsServer(params: {
  baseUrl: string;
  text: string;
  referenceAudioBuffer?: Buffer;
  referenceMimeType?: string;
  settings: ChatterboxSettings;
}): Promise<Buffer> {
  let referenceFilename: string | undefined;
  if (params.referenceAudioBuffer) {
    referenceFilename = await ensureReferenceUploadedOnChatterboxServer({
      baseUrl: params.baseUrl,
      audioBuffer: params.referenceAudioBuffer,
      mimeType: params.referenceMimeType,
    });
  }

  const payload = buildChatterboxServerTtsPayload({
    text: params.text,
    referenceFilename,
    settings: params.settings,
  });

  let res: Response;
  try {
    res = await fetch(`${params.baseUrl}/tts`, {
      method: 'POST',
      headers: buildSelfHostedHeaders(true),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(115_000),
    });
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw Object.assign(
        new Error(
          'Chatterbox superó el tiempo límite (115 s). En CPU a través de Cloudflare Tunnel, el modelo Multilingual suele exceder el timeout de 100 s; usá GPU CUDA o frases bien cortas.'
        ),
        { statusCode: 504, code: 'CHATTERBOX_TIMEOUT' }
      );
    }
    throw buildUnreachableSelfHostedError(err);
  }

  if (res.status === 524) {
    throw Object.assign(
      new Error(
        'Cloudflare Tunnel cortó la respuesta con error 524 (más de 100 segundos generando el audio en tu PC). Si Chatterbox está corriendo en CPU, la generación demora demasiado para el túnel web.'
      ),
      { statusCode: 504, code: 'CHATTERBOX_CLOUDFLARE_524' }
    );
  }

  if (!res.ok) {
    const ct = res.headers.get('content-type') || '';
    const errText = ct.includes('text/html') ? '' : await res.text().catch(() => '');
    throw Object.assign(
      new Error(
        `El servidor Chatterbox devolvió HTTP ${res.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`
      ),
      { statusCode: res.status >= 400 && res.status < 600 ? res.status : 502 }
    );
  }

  const buf = Buffer.from(await res.arrayBuffer());
  validateAudioResponseBuffer(buf, res.headers.get('content-type'));
  return buf;
}

async function synthesizeViaSelfHosted(params: {
  baseUrl: string;
  text: string;
  referenceAudioBuffer?: Buffer;
  referenceMimeType?: string;
  voiceName: string;
  settings: ChatterboxSettings;
}): Promise<Buffer> {
  const flavor = await detectSelfHostedFlavor(params.baseUrl);
  if (flavor === 'chatterbox_tts_server') {
    return synthesizeViaChatterboxTtsServer(params);
  }

  const headers = buildSelfHostedHeaders(true);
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

  let res: Response;
  try {
    res = await fetch(`${params.baseUrl}/speech`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(120_000),
    });

    if (res.status === 404) {
      const checkServer = await fetch(`${params.baseUrl}/api/model-info`, {
        method: 'GET',
        headers: buildSelfHostedHeaders(false),
        signal: AbortSignal.timeout(6_000),
      }).catch(() => null);
      if (checkServer?.ok) {
        detectedFlavorCache.set(params.baseUrl, 'chatterbox_tts_server');
        return synthesizeViaChatterboxTtsServer(params);
      }

      res = await fetch(`${params.baseUrl}/v1/audio/speech`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(120_000),
      });
    }
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw Object.assign(
        new Error('Chatterbox superó el tiempo límite (120 s) al generar el audio.'),
        { statusCode: 504, code: 'CHATTERBOX_TIMEOUT' }
      );
    }
    if (typeof err === 'object' && err !== null && 'statusCode' in err) {
      throw err;
    }
    throw buildUnreachableSelfHostedError(err);
  }

  if (res.status === 524) {
    throw Object.assign(
      new Error(
        'Cloudflare Tunnel cortó la respuesta con error 524 (>100 s). Si Chatterbox corre en CPU en tu PC, tarda demasiado para responder por túnel.'
      ),
      { statusCode: 504, code: 'CHATTERBOX_CLOUDFLARE_524' }
    );
  }

  if (!res.ok) {
    const ct = res.headers.get('content-type') || '';
    const errText = ct.includes('text/html') ? '' : await res.text().catch(() => '');
    throw Object.assign(
      new Error(
        `El servicio Chatterbox devolvió HTTP ${res.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`
      ),
      { statusCode: res.status >= 400 && res.status < 600 ? res.status : 502 }
    );
  }

  const arr = await res.arrayBuffer();
  const buf = Buffer.from(arr);
  validateAudioResponseBuffer(buf, res.headers.get('content-type'));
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
