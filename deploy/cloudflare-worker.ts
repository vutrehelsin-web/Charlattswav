export interface Env {
  ORIGIN_TUNNEL_URL: string;
  ALLOWED_ORIGIN?: string;
  CALLCENTER_API_TOKEN?: string;
}

function buildCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin');
  const incomingOrigin = new URL(request.url).origin;
  const allowed = env.ALLOWED_ORIGIN?.trim();

  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };

  if (origin && ((allowed && origin === allowed) || (!allowed && origin === incomingOrigin))) {
    headers['Access-Control-Allow-Origin'] = origin;
  }

  return headers;
}

function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const len = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < len; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const corsHeaders = buildCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const incomingUrl = new URL(request.url);

    // Protección opcional con Bearer token solo para endpoints API externos si configuraste CALLCENTER_API_TOKEN
    if (
      env.CALLCENTER_API_TOKEN &&
      incomingUrl.pathname.startsWith('/api/') &&
      !incomingUrl.pathname.startsWith('/api/clips/') &&
      !incomingUrl.pathname.startsWith('/api/samples/') &&
      incomingUrl.pathname !== '/api/health'
    ) {
      const authHeader = request.headers.get('Authorization') ?? '';
      const expected = `Bearer ${env.CALLCENTER_API_TOKEN}`;
      if (!timingSafeEqual(authHeader, expected)) {
        return new Response(
          JSON.stringify({ error: 'Token de autorización inválido o faltante.' }),
          {
            status: 401,
            headers: {
              'Content-Type': 'application/json',
              ...corsHeaders,
            },
          }
        );
      }
    }

    const targetUrl = new URL(
      incomingUrl.pathname + incomingUrl.search,
      env.ORIGIN_TUNNEL_URL
    );

    const forwardHeaders = new Headers(request.headers);
    forwardHeaders.set('X-Forwarded-Host', incomingUrl.host);
    forwardHeaders.set('X-Forwarded-Proto', 'https');
    forwardHeaders.delete('host');

    const upstreamRes = await fetch(targetUrl.toString(), {
      method: request.method,
      headers: forwardHeaders,
      body:
        request.method === 'GET' || request.method === 'HEAD'
          ? undefined
          : request.body,
      redirect: 'manual',
    });

    const responseHeaders = new Headers(upstreamRes.headers);
    for (const [k, v] of Object.entries(corsHeaders)) {
      responseHeaders.set(k, v);
    }

    // Cachear clips WAV generados en el edge para llamadas repetidas de IVR
    if (incomingUrl.pathname.startsWith('/api/clips/') && upstreamRes.ok) {
      responseHeaders.set('Cache-Control', 'public, max-age=86400');
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: responseHeaders,
    });
  },
};
