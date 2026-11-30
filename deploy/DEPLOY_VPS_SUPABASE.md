# Guía de Despliegue: Supabase (MCP) + VPS + Cloudflared & Worker

Esta guía deja **VozSur Studio** conectado a tu proyecto de **Supabase** (PostgreSQL + Storage privado) y expuesto en tu dominio propio a través de **cloudflared** y un **Cloudflare Worker**.

---

## 1. Crear tablas y bucket en Supabase vía MCP

Si ya tenés configurado el servidor **Supabase MCP** en tu cliente (Cursor, Claude Desktop, VS Code, etc.), podés aplicar la migración `supabase/migrations/001_vozsur_schema.sql` ejecutando `apply_migration` con este prompt:

> Aplicá la migración del archivo `supabase/migrations/001_vozsur_schema.sql` en mi proyecto de Supabase usando `apply_migration` (nombre: `vozsur_initial_schema`). Verificá que se hayan creado las tablas `public.cloned_voices`, `public.generated_clips` y el bucket privado `vozsur-audio`.

Luego verificá desde Supabase (**Project Settings -> API**) tus credenciales:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (usala **únicamente** en el `.env` de tu VPS, nunca en el navegador).

---

## 2. Subir y levantar en tu VPS

En tu VPS (Ubuntu/Debian con Docker y Docker Compose instalados):

1. Cloná o copiá el proyecto en `/opt/vozsur-studio` y creá el archivo `.env`:
   ```bash
   cp .env.example .env
   nano .env
   ```
   Completá:
   ```env
   GEMINI_API_KEY="tu_clave_gemini"
   APP_URL="https://voz.tudominio.com"
   SUPABASE_URL="https://TU_PROJECT_REF.supabase.co"
   SUPABASE_SERVICE_ROLE_KEY="tu_service_role_key"
   SUPABASE_STORAGE_BUCKET="vozsur-audio"
   CLOUDFLARE_TUNNEL_TOKEN="tu_token_del_tunel_cloudflared"
   ```

2. Levantá la aplicación y el túnel `cloudflared` (sin abrir puertos públicos en el firewall de la VPS):
   ```bash
   docker compose up -d --build
   ```

3. Comprobá que el backend esté conectado a Supabase:
   ```bash
   curl http://127.0.0.1:3000/api/health
   # Debe responder: {"ok":true,...,"storageBackend":"supabase"}
   ```

*(Alternativa sin Docker: instalá Node 22, ejecutá `npm ci && npm run build` y levantá `NODE_ENV=production node server.ts` con `pm2` o `systemd`, junto a `deploy/cloudflared-config.yml` en `/etc/cloudflared/config.yml`.)*

---

## 3. Configurar el Túnel `cloudflared` y el Worker en Cloudflare

### A. Túnel `cloudflared` (en Cloudflare Zero Trust)
1. Entrá a **Cloudflare Zero Trust -> Networks -> Tunnels -> Create a tunnel**.
2. Copiá el **Token** en `CLOUDFLARE_TUNNEL_TOKEN` dentro del `.env` de la VPS.
3. En **Public Hostname**, apuntá un subdominio interno del túnel (por ejemplo `origin-voz.tudominio.com`) hacia `http://vozsur-app:3000` (o `http://127.0.0.1:3000` si usás `systemd`).

### B. Worker en Cloudflare (`deploy/cloudflare-worker.ts`)
El Worker se ubica delante del túnel para manejar CORS, caché de `.wav` en el edge y autenticación Bearer opcional para integraciones externas de call center (Asterisk/Twilio):

1. Editá `deploy/wrangler.toml` con tu dominio:
   - `ORIGIN_TUNNEL_URL = "https://origin-voz.tudominio.com"`
   - `ALLOWED_ORIGIN = "https://voz.tudominio.com"`
2. Desplegá el Worker desde la carpeta `deploy/`:
   ```bash
   cd deploy
   npx wrangler login
   npx wrangler deploy
   ```
3. *(Opcional)* Si querés proteger `/api/*` con token para tu central telefónica:
   ```bash
   npx wrangler secret put CALLCENTER_API_TOKEN
   ```
4. En **Cloudflare Dashboard -> Workers & Pages -> vozsur-edge-worker -> Settings -> Domains & Routes**, asigná la ruta `voz.tudominio.com/*`.
