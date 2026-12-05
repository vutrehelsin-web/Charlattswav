export interface SafeJsonResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
  code?: string;
}

export async function parseApiJsonResponse<T = Record<string, unknown>>(
  res: Response
): Promise<SafeJsonResult<T>> {
  const raw = await res.text();
  const trimmed = raw.trim();

  if (!trimmed) {
    return {
      ok: res.ok,
      status: res.status,
      data: null,
      error: res.ok
        ? undefined
        : `El servidor respondió sin contenido (HTTP ${res.status}).`,
    };
  }

  if (trimmed.startsWith('<')) {
    return {
      ok: false,
      status: res.status,
      data: null,
      code: 'HTML_RESPONSE',
      error:
        res.status === 413
          ? 'El archivo de audio supera el tamaño máximo permitido por el servidor o proxy.'
          : `El servidor o proxy de vista previa devolvió HTML (HTTP ${res.status}) en lugar de JSON. Recargá la vista previa o usá un .wav más liviano (5 a 15 s).`,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T & {
      error?: unknown;
      code?: unknown;
    };
    const errMsg =
      typeof parsed?.error === 'string'
        ? parsed.error
        : typeof (parsed?.error as { message?: unknown } | undefined)?.message === 'string'
          ? String((parsed.error as { message?: unknown }).message)
          : undefined;
    const code = typeof parsed?.code === 'string' ? parsed.code : undefined;

    return {
      ok: res.ok,
      status: res.status,
      data: parsed,
      error: res.ok ? undefined : errMsg || `Error HTTP ${res.status}.`,
      code,
    };
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      code: 'INVALID_JSON',
      error: `Respuesta inválida del servidor (HTTP ${res.status}): ${trimmed.slice(0, 140)}`,
    };
  }
}

export async function fetchApiJson<T = Record<string, unknown>>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<SafeJsonResult<T>> {
  const headers = new Headers(init?.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  try {
    const res = await fetch(input, { ...init, headers });
    return parseApiJsonResponse<T>(res);
  } catch (err) {
    const detail = err instanceof Error ? err.message : '';
    return {
      ok: false,
      status: 0,
      data: null,
      code: 'NETWORK_ERROR',
      error: `Error de conexión con el servidor (fetch)${detail ? `: ${detail}` : ''}. Verificá que el backend esté activo o probá con un .wav más liviano.`,
    };
  }
}
