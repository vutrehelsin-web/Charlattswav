# Abrir SillyTavern como Mini App de Telegram

Telegram exige que toda Mini App cargue por **HTTPS** válido. Esta carpeta incluye los archivos listos para conectar tu SillyTavern local o en VPS con Telegram y con las voces de VozSur (`https://tts-delivery.onrender.com/v1/audio/speech`).

## Archivos incluidos

1. **`sillytavern-miniapp-bot.mjs`**: Bot en Node.js (sin instalar paquetes extra) que configura el botón de menú de Mini App y responde `/start` con el botón para abrir SillyTavern dentro de Telegram.
2. **`miniapp-launcher.html`**: Página HTML puente opcional con el SDK oficial de Telegram (`expand()`, pantalla completa y bloqueo de cierre accidental al deslizar). Podés editar `DEFAULT_SILLYTAVERN_URL` adentro o pasar `?url=https://...` si la alojás en Cloudflare Pages / GitHub Pages / Vercel.
3. **`config.telegram.yaml`**: Ajustes recomendados para `config.yaml` de SillyTavern (`whitelistMode: false`, `hostWhitelist.enabled: false`, `basicAuthMode: true` + `enableUserAccounts: true`) para que el WebView de Telegram en Android/iOS no sea bloqueado.
4. **`docker-compose.sillytavern-telegram.yml`**: Stack opcional todo en uno (SillyTavern + túnel HTTPS rápido `cloudflared` + bot de Telegram).

---

## Paso a paso rápido (si ya tenés SillyTavern andando en tu PC o VPS)

### 1. Exponer SillyTavern por HTTPS
Si SillyTavern corre en `http://127.0.0.1:8000`:
- Con **Cloudflare Tunnel** (gratis, sin abrir puertos del router):
  ```bash
  cloudflared tunnel --url http://127.0.0.1:8000
  ```
  *(Para una URL fija que no cambie al reiniciar, creá un Named Tunnel en Cloudflare Zero Trust apuntando a `http://127.0.0.1:8000`).*
- En el `config.yaml` de tu SillyTavern, aplicá los valores de `config.telegram.yaml` (y dejá `basicAuthMode: true` o `enableUserAccounts: true` para que nadie entre sin contraseña).

### 2. Crear tu Bot en Telegram (`@BotFather`)
1. Abrí `@BotFather` en Telegram y ejecutá `/newbot`.
2. Guardá el `TELEGRAM_BOT_TOKEN` que te entrega.
3. *(Opción directa sin correr el script)*: En `@BotFather`, ejecutá `/setmenubutton`, elegí tu bot y pegá tu URL HTTPS de SillyTavern (o la de `miniapp-launcher.html`).

### 3. Levantar el bot launcher (recomendado para restringir por tu User ID)
```bash
TELEGRAM_BOT_TOKEN="TU_TOKEN_DE_BOTFATHER" \
SILLYTAVERN_URL="https://tu-subdominio.trycloudflare.com" \
ALLOWED_TELEGRAM_USER_IDS="TU_USER_ID" \
node deploy/telegram-sillytavern/sillytavern-miniapp-bot.mjs
```
- Tip: Si todavía no sabés tu ID numérico de Telegram, iniciá el bot sin `ALLOWED_TELEGRAM_USER_IDS`, mandale `/id`, copiá el número y reiniciá el bot con `ALLOWED_TELEGRAM_USER_IDS="ese_numero"`.

### 4. Conectar las voces de VozSur dentro de SillyTavern
En SillyTavern → **Extensions → TTS**:
- **TTS Provider**: `OpenAI` (compatible)
- **Endpoint**: `https://tts-delivery.onrender.com/v1/audio/speech`
- **Voice**: `cami`, `valeria`, `barbie`, `navy` o `melisa`
- **API Key**: el valor de `VOZSUR_API_TOKEN` si lo configuraste en Render (o cualquier texto si no pusiste token).
