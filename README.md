# VozSur Studio

Plataforma de generación de voces femeninas argentinas (Buenos Aires, Córdoba, Rosario, Mendoza y Posadas/Misiones), clonación de perfiles de prueba, suite de QA en lote e integración REST/SIP para call centers.

---

## Despliegue en Render (Docker)

El repositorio incluye un `Dockerfile` listo para desplegar como **Web Service** en Render sin configuración adicional de build commands.

### 1. Crear el servicio en Render

1. En **Render Dashboard**, seleccioná **New + -> Web Service** y conectá tu repositorio de GitHub.
2. Configurá los parámetros:
   - **Language / Runtime**: `Docker` (detecta automáticamente `/Dockerfile`).
   - **Health Check Path**: `/api/health`
3. No hace falta configurar *Build Command* ni *Start Command* (Render usa los definidos en `Dockerfile`).

### 2. Cargar variables de entorno

En la pestaña **Environment -> Add from .env**, mantené tus variables actuales y sumá las nuevas de Chatterbox / SillyTavern en un único bloque:

```env
NODE_ENV="production"
GEMINI_API_KEY="TU_GEMINI_API_KEY"
APP_URL="https://tu-servicio.onrender.com"
SUPABASE_URL="https://TU_PROJECT_REF.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="TU_SUPABASE_SERVICE_ROLE_KEY"
SUPABASE_STORAGE_BUCKET="vozsur-audio"
ELEVENLABS_API_KEY="TU_ELEVENLABS_API_KEY"
VOZSUR_API_TOKEN=""
REPLICATE_API_TOKEN=""
CHATTERBOX_API_URL=""
CHATTERBOX_API_TOKEN=""
```

Notas importantes para Render:
- **No definas `PORT` manualmente**: Render asigna el puerto de forma dinámica y `server.ts` lo toma automáticamente de `process.env.PORT`.
- **ElevenLabs opcional**: Si agregás `ELEVENLABS_API_KEY`, podrás sintetizar MP3 y sincronizar voces de tu cuenta desde los 3 presets en **Prompts & ElevenLabs**.
- **Clonación con Chatterbox (elegí una opción)**:
  - **Opción A (serverless vía Replicate)**: cargá `REPLICATE_API_TOKEN` para clonar archivos `.wav` sin levantar un servidor Python GPU aparte.
  - **Opción B (microservicio propio `deploy/chatterbox/`)**: desplegá `deploy/chatterbox/Dockerfile` en un host con GPU y cargá `CHATTERBOX_API_URL` (y opcionalmente `CHATTERBOX_API_TOKEN`).
- **SillyTavern / API externa**: si definís `VOZSUR_API_TOKEN`, `/v1/audio/speech` exigirá `Authorization: Bearer <token>`.
- **Persistencia con Supabase**: En Render el sistema de archivos local del contenedor es efímero entre reinicios o nuevos deploys. Con `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` configuradas, todas las voces clonadas, muestras de audio y clips `.wav` se guardan en Supabase Postgres y Storage privado. Si las omitís, la app funciona en modo local temporal (`storageBackend: "local"`).
- **Facturación de Gemini**: Para uso continuo en producción o pruebas en lote, vinculá tu `GEMINI_API_KEY` al plan **Paid Tier** (pago por uso) desde Google AI Studio -> API Keys -> *Set up billing*.

### 3. Preparar la base de datos en Supabase

Antes de usar almacenamiento persistente en producción, aplicá las migraciones en tu proyecto de Supabase (pegando el SQL en el **SQL Editor** de Supabase):

1. `supabase/migrations/001_vozsur_schema.sql`:
   - Crea las tablas `public.cloned_voices` y `public.generated_clips`.
   - Habilita **Row Level Security (RLS)** sin políticas públicas (solo opera el backend usando `SUPABASE_SERVICE_ROLE_KEY`).
   - Crea el bucket privado `vozsur-audio` y las voces clonadas iniciales de prueba.
2. `supabase/migrations/002_chatterbox_profiles.sql`:
   - Agrega la columna `profile_config jsonb` en `public.cloned_voices` para guardar personalidad, contexto, emoción, estado de ánimo y parámetros de Chatterbox.

### 4. Verificar el deploy

Una vez finalizado el build en Render, consultá:

```bash
curl https://tu-servicio.onrender.com/api/health
```

Debe responder:
```json
{
  "ok": true,
  "modelTts": "gemini-3.8-flash-tts",
  "modelText": "gemini-4-hydrogen",
  "storageBackend": "supabase",
  "elevenlabsConfigured": true,
  "chatterboxConfigured": true,
  "chatterboxBackend": "replicate"
}
```

---

## Desarrollo Local

Requiere **Node.js 22+**:

```bash
npm install --legacy-peer-deps
cp .env.example .env
# Editá .env con tu GEMINI_API_KEY
npm run dev
```

La aplicación queda disponible en `http://localhost:3000`.

---

## Despliegue alternativo en VPS + Cloudflared + Worker

Si preferís alojarlo en tu propio VPS detrás de un túnel de Cloudflare y un Cloudflare Worker de borde, revisá la guía detallada en `deploy/DEPLOY_VPS_SUPABASE.md`.
