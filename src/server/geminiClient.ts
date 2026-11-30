import { GoogleGenAI, Type } from '@google/genai';
import type {
  ArgentineRegion,
  CallCenterDepartment,
  DialogueLine,
  GeminiVoiceName,
} from '../types/voice.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw Object.assign(
      new Error(
        'Falta configurar GEMINI_API_KEY en el servidor (panel Settings > Secrets).'
      ),
      { statusCode: 500, code: 'MISSING_API_KEY' }
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('ECONNRESET') ||
        msg.includes('high demand');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = 600 * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

export function isGeminiQuotaError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.includes('RESOURCE_EXHAUSTED') || raw.includes('"code":429') || raw.includes(' 429 ');
}

export function mapGeminiError(err: unknown): { status: number; code: string; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const statusCode =
    typeof err === 'object' && err !== null && 'statusCode' in err
      ? Number((err as { statusCode?: unknown }).statusCode)
      : undefined;
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : undefined;

  if (code === 'MISSING_API_KEY') {
    return { status: 500, code, message: raw };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('403') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      code: 'API_KEY_ERROR',
      message:
        'La clave de API de Gemini no es válida o no tiene permisos. Verificala en el panel Settings > Secrets.',
    };
  }
  if (isGeminiQuotaError(err) || raw.includes('429')) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      message:
        'Se alcanzó el límite diario de cuota gratuita de Gemini TTS. Podés usar el motor ElevenLabs (Valeria / Barbie / Navy) o habilitar facturación en Settings > Secrets.',
    };
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return {
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      message:
        'El servicio de voz está experimentando alta demanda momentánea. Por favor reintentá en unos segundos.',
    };
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message: 'El modelo solicitado no está disponible en este momento.',
    };
  }
  return {
    status: statusCode && statusCode >= 400 ? statusCode : 500,
    code: 'GEMINI_ERROR',
    message: raw.startsWith('{')
      ? 'No se pudo completar la solicitud con el servicio de voz. Intentá nuevamente.'
      : raw || 'Error al procesar la solicitud con Gemini.',
  };
}

async function generateSingleWithModel(
  ai: GoogleGenAI,
  model: 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts',
  params: { text: string; style: string; voiceName: GeminiVoiceName }
): Promise<Buffer> {
  const response = await withRetry(() =>
    ai.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: params.text,
              speechMetadata: {
                style: params.style,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: params.voiceName,
            },
          },
        },
      },
    })
  );

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error(`El modelo ${model} no devolvió datos de audio.`);
  }
  return Buffer.from(base64Audio, 'base64');
}

export async function synthesizeSingleSpeech(params: {
  text: string;
  style: string;
  voiceName: GeminiVoiceName;
  preferLite?: boolean;
}): Promise<{ wavBuffer: Buffer; latencyMs: number; modelUsed: string }> {
  const ai = getAiClient();
  const startedAt = Date.now();

  const hasMarkers = /<(?:breath|laugh|gasp)>|\|(?:mhm|dale|yeah)\|/i.test(params.text);
  const primaryModel: 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts' =
    params.preferLite || !hasMarkers ? 'gemini-3.8-flash-lite-tts' : 'gemini-3.8-flash-tts';
  const fallbackModel: 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts' =
    primaryModel === 'gemini-3.8-flash-tts' ? 'gemini-3.8-flash-lite-tts' : 'gemini-3.8-flash-tts';

  try {
    const wavBuffer = await generateSingleWithModel(ai, primaryModel, params);
    return {
      wavBuffer,
      latencyMs: Date.now() - startedAt,
      modelUsed: primaryModel,
    };
  } catch (err) {
    if (isGeminiQuotaError(err)) {
      console.warn(
        `[Gemini TTS] Cuota alcanzada en ${primaryModel}; intentando respaldo con ${fallbackModel}.`
      );
      const wavBuffer = await generateSingleWithModel(ai, fallbackModel, params);
      return {
        wavBuffer,
        latencyMs: Date.now() - startedAt,
        modelUsed: fallbackModel,
      };
    }
    throw err;
  }
}

export async function synthesizeDialogueSpeech(params: {
  lines: DialogueLine[];
  agentStyle: string;
  agentVoiceName: GeminiVoiceName;
  clientVoiceName: GeminiVoiceName;
}): Promise<{ wavBuffer: Buffer; latencyMs: number }> {
  const ai = getAiClient();
  const startedAt = Date.now();

  const parts = params.lines
    .filter((l) => l.text.trim().length > 0)
    .map((line) => ({
      text: `${line.speaker}: ${line.text.trim()}`,
      speechMetadata: {
        speaker: line.speaker,
        style:
          line.speaker === 'Agente'
            ? params.agentStyle
            : 'Natural Argentine call-center customer, conversational everyday tone, authentic Rioplatense Spanish',
      },
    }));

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: 'gemini-3.8-flash-tts',
      contents: [
        {
          role: 'user',
          parts,
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          multiSpeakerVoiceConfig: {
            speakerVoiceConfigs: [
              {
                speaker: 'Agente',
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: params.agentVoiceName },
                },
              },
              {
                speaker: 'Cliente',
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: params.clientVoiceName },
                },
              },
            ],
          },
        },
      },
    })
  );

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('El modelo gemini-3.8-flash-tts no devolvió audio para la simulación dual.');
  }

  return {
    wavBuffer: Buffer.from(base64Audio, 'base64'),
    latencyMs: Date.now() - startedAt,
  };
}

export async function adaptScriptToRioplatense(params: {
  text: string;
  department: CallCenterDepartment;
  includeMarkers: boolean;
}): Promise<string> {
  const ai = getAiClient();

  const markerGuidance = params.includeMarkers
    ? 'Incluí de forma muy moderada y natural (1 a 3 como máximo en todo el texto) marcadores vocales compatibles con TTS como <breath> para pausas naturales o |mhm| / |dale| solo si encajan.'
    : 'No agregues etiquetas entre corchetes ni barras verticales, devolvé únicamente texto limpio listo para locución.';

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Reescribí el siguiente guion de call center para una agente mujer argentina del área "${params.department}".
Usá voseo rioplatense natural y profesional (evitando modismos excesivos o lunfardo vulgar, manteniendo cercanía, empatía y claridad telefónica).
${markerGuidance}
Devolvé exclusivamente el guion reescrito, sin comillas ni explicaciones.

Guion original:
${params.text}`,
      config: {
        systemInstruction:
          'Sos una directora de locución y experiencia de cliente (CX) en Buenos Aires, Argentina. Redactás guiones telefónicos naturales para voces femeninas argentinas.',
      },
    })
  );

  const adapted = response.text?.trim();
  if (!adapted) {
    throw new Error('No se pudo adaptar el guion con gemini-4-hydrogen.');
  }
  return adapted;
}

export interface CloneAnalysisResult {
  transcript: string;
  recommendedBaseVoice: 'Kore' | 'Zephyr';
  stylePrompt: string;
  traits: string[];
}

export async function analyzeCloneVoiceProfile(params: {
  name: string;
  department: CallCenterDepartment;
  region: ArgentineRegion;
  preferredBaseVoice?: GeminiVoiceName;
  styleDescription: string;
  audioBase64?: string;
  audioMimeType?: string;
}): Promise<CloneAnalysisResult> {
  const ai = getAiClient();
  let transcript = '';

  if (params.audioBase64 && params.audioMimeType) {
    const transcribeRes = await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: params.audioMimeType!,
                data: params.audioBase64!,
              },
            },
            {
              text: 'Transcribí literalmente este audio en español argentino sin agregar comentarios.',
            },
          ],
        },
      })
    );
    transcript = transcribeRes.text?.trim() ?? '';
  }

  const promptParts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [];

  if (params.audioBase64 && params.audioMimeType) {
    promptParts.push({
      inlineData: {
        mimeType: params.audioMimeType,
        data: params.audioBase64,
      },
    });
  }

  promptParts.push({
    text: `Analizá este perfil para clonar/diseñar una voz femenina argentina de prueba para call center.
Nombre del perfil: ${params.name}
Área: ${params.department}
Región objetivo: ${params.region}
Notas del usuario: ${params.styleDescription || 'Sin notas adicionales'}
Transcripción detectada: ${transcript || 'No disponible'}

Generá:
1. "recommendedBaseVoice": elegí "Kore" (timbre medio-cálido, ideal empatía/soporte) o "Zephyr" (timbre claro-brillante, ideal cobranzas/ventas/IVR). ${params.preferredBaseVoice === 'Kore' || params.preferredBaseVoice === 'Zephyr' ? `Preferencia indicada: ${params.preferredBaseVoice}.` : ''}
2. "stylePrompt": una descripción técnica concisa en inglés (máx 45 palabras) para el parámetro speechMetadata.style de gemini-3.8-flash-tts que capture el timbre, edad aparente, ritmo, articulación y acento argentino femenino.
3. "traits": exactamente 3 etiquetas cortas en español (2-3 palabras cada una, ej: "Timbre cálido", "Ritmo pausado", "Voseo porteño").`,
  });

  const analysisRes = await withRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: { parts: promptParts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recommendedBaseVoice: {
              type: Type.STRING,
              description: 'Either Kore or Zephyr',
            },
            stylePrompt: {
              type: Type.STRING,
              description: 'Concise English acoustic voice-design style prompt for TTS.',
            },
            traits: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Three short Spanish trait labels.',
            },
          },
          required: ['recommendedBaseVoice', 'stylePrompt', 'traits'],
        },
      },
    })
  );

  const parsed = JSON.parse((analysisRes.text ?? '{}').trim()) as {
    recommendedBaseVoice?: string;
    stylePrompt?: string;
    traits?: string[];
  };

  const baseVoice: 'Kore' | 'Zephyr' =
    parsed.recommendedBaseVoice === 'Zephyr' ? 'Zephyr' : 'Kore';

  return {
    transcript,
    recommendedBaseVoice: baseVoice,
    stylePrompt:
      parsed.stylePrompt?.trim() ||
      `Cloned female Argentine voice (${params.region}) for ${params.department}, clear telephone articulation and natural voseo.`,
    traits:
      Array.isArray(parsed.traits) && parsed.traits.length > 0
        ? parsed.traits.slice(0, 3)
        : ['Perfil clonado', 'Acento argentino', 'Uso QA'],
  };
}

export async function refineVoicePromptWithGemini(params: {
  voiceName: string;
  region: ArgentineRegion;
  department: CallCenterDepartment;
  intentionLabel: string;
  needPreset: string;
  goal: string;
  audienceProfile: string;
  speechRules: string[];
  extraNotes?: string;
}): Promise<{ promptDirective: string; suggestedScript: string }> {
  const ai = getAiClient();

  const res = await withRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Diseñá una configuración de prompt de locución para call center argentino con estos datos:
- Locutora/Perfil: ${params.voiceName}
- Región: ${params.region}
- Área: ${params.department}
- Intencionalidad de voz: ${params.intentionLabel}
- Escenario/Necesidad: ${params.needPreset}
- Objetivo de la llamada: ${params.goal || 'Atención clara y resolutiva'}
- Perfil del interlocutor: ${params.audienceProfile || 'Cliente general'}
- Reglas requeridas: ${params.speechRules.join(', ') || 'Voseo argentino natural'}
- Notas extra: ${params.extraNotes || 'Ninguna'}

Devolvé un JSON con:
1. "promptDirective": directiva técnica concisa en inglés (máx 65 palabras) lista para usar en speechMetadata.style / configurador de voz que capture intención, ritmo, tono argentino y reglas.
2. "suggestedScript": un guion corto de prueba en español argentino (2 a 3 oraciones con voseo natural) que refleje exactamente ese objetivo e intencionalidad.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            promptDirective: { type: Type.STRING },
            suggestedScript: { type: Type.STRING },
          },
          required: ['promptDirective', 'suggestedScript'],
        },
      },
    })
  );

  const parsed = JSON.parse((res.text ?? '{}').trim()) as {
    promptDirective?: string;
    suggestedScript?: string;
  };

  return {
    promptDirective:
      parsed.promptDirective?.trim() ||
      `Argentine call center female voice (${params.region}), ${params.intentionLabel} intention, clear articulation for ${params.department}.`,
    suggestedScript:
      parsed.suggestedScript?.trim() ||
      'Hola, gracias por comunicarte. Quedate tranquilo que ya mismo revisamos tu consulta para resolverlo juntos.',
  };
}

