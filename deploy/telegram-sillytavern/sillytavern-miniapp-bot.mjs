// Bot de Telegram sin dependencias externas (Node.js 20+) para lanzar SillyTavern como Mini App.
// Uso:
//   TELEGRAM_BOT_TOKEN="123456:ABC..." \
//   SILLYTAVERN_URL="https://st.tudominio.com" \
//   ALLOWED_TELEGRAM_USER_IDS="123456789" \
//   node deploy/telegram-sillytavern/sillytavern-miniapp-bot.mjs

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
const SILLYTAVERN_URL = process.env.SILLYTAVERN_URL?.trim() || '';
const MENU_BUTTON_TEXT = (process.env.MENU_BUTTON_TEXT?.trim() || 'Abrir SillyTavern').slice(0, 32);
const ALLOWED_USER_IDS = new Set(
  (process.env.ALLOWED_TELEGRAM_USER_IDS || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
);

if (!BOT_TOKEN) {
  console.error('[Telegram Bot] Falta TELEGRAM_BOT_TOKEN en las variables de entorno.');
  process.exit(1);
}

let parsedUrl;
try {
  parsedUrl = new URL(SILLYTAVERN_URL);
} catch {
  parsedUrl = null;
}

if (!parsedUrl || parsedUrl.protocol !== 'https:') {
  console.error(
    '[Telegram Bot] SILLYTAVERN_URL debe ser una URL HTTPS válida (ej: https://st.tudominio.com).'
  );
  process.exit(1);
}

const API_BASE = `https://api.telegram.org/bot${BOT_TOKEN}`;

async function tgCall(method, payload) {
  const res = await fetch(`${API_BASE}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });
  const data = await res.json();
  if (!data.ok) {
    throw new Error(`Telegram ${method} error ${data.error_code}: ${data.description}`);
  }
  return data.result;
}

function isAllowed(userId) {
  if (ALLOWED_USER_IDS.size === 0) return true;
  return ALLOWED_USER_IDS.has(String(userId));
}

async function handleUpdate(update) {
  const msg = update.message;
  if (!msg || !msg.chat || !msg.from) return;

  const chatId = msg.chat.id;
  const userId = msg.from.id;
  const text = (msg.text || '').trim();

  if (text.startsWith('/id')) {
    await tgCall('sendMessage', {
      chat_id: chatId,
      text: `Tu Telegram User ID es: ${userId}`,
    });
    return;
  }

  if (!isAllowed(userId)) {
    await tgCall('sendMessage', {
      chat_id: chatId,
      text: `Acceso no autorizado. Tu User ID (${userId}) no está habilitado para abrir esta instancia de SillyTavern.`,
    });
    return;
  }

  if (text.startsWith('/start') || text.startsWith('/st') || text.startsWith('/app')) {
    await tgCall('sendMessage', {
      chat_id: chatId,
      text: 'Tocá el botón de abajo para abrir tu SillyTavern en modo Mini App:',
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: MENU_BUTTON_TEXT,
              web_app: { url: parsedUrl.toString() },
            },
          ],
        ],
      },
    });
  }
}

async function main() {
  const me = await tgCall('getMe');
  console.log(`[Telegram Bot] Conectado como @${me.username} (ID ${me.id})`);

  await tgCall('setChatMenuButton', {
    menu_button: {
      type: 'web_app',
      text: MENU_BUTTON_TEXT,
      web_app: { url: parsedUrl.toString() },
    },
  });
  console.log(`[Telegram Bot] Botón de menú Mini App configurado -> ${parsedUrl.toString()}`);

  if (ALLOWED_USER_IDS.size === 0) {
    console.warn(
      '[Telegram Bot] ATENCIÓN: ALLOWED_TELEGRAM_USER_IDS está vacío; cualquiera que encuentre el bot verá el botón.'
    );
  }

  let offset = 0;
  while (true) {
    try {
      const updates = await tgCall('getUpdates', {
        offset,
        timeout: 25,
        allowed_updates: ['message'],
      });
      for (const update of updates) {
        offset = update.update_id + 1;
        await handleUpdate(update);
      }
    } catch (err) {
      console.error('[Telegram Bot] Error en polling:', err instanceof Error ? err.message : err);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

main().catch((err) => {
  console.error('[Telegram Bot] Fallo fatal:', err);
  process.exit(1);
});
