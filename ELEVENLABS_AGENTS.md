# AGENTS.md — Especificación Técnica y Funcional para SDK / Agente de Call Center Delivery (ElevenLabs)

> **Propósito del documento:** Este archivo define la arquitectura, reglas de comportamiento, flujos conversacionales, herramientas (*Client/Server Tools*), parámetros vocales y criterios de QA de **VozSur Studio (Módulo de Llamadas Delivery)** para que el equipo de **ElevenLabs** (o un SDK basado en **ElevenLabs Conversational AI / Agents Platform**) pueda replicar una experiencia idéntica de emulación de llamadas reales en producción.

---

## 1. Objetivo del Proyecto

Construir un **Agente Conversacional + SDK Web de Softphone** orientado a pruebas y operación real de un **Call Center de Delivery en Argentina (español rioplatense)**, con capacidad de:

1. Sostener llamadas de voz **full-duplex en tiempo real** (con manejo de interrupciones / *barge-in* y baja latencia).
2. Usar **voces femeninas expresivas** configuradas con estabilidad, similitud y estilo adaptados a la intención de la llamada.
3. Operar sobre **contexto dinámico de pedido** (`orderCode`, comercio, repartidor, dirección, estado, demora, monto y medio de pago).
4. Ejecutar **acciones operativas simuladas o reales (Tools)** durante la llamada (cupones, reintegros, desvío al repartidor, liberación de pagos).
5. Medir **latencia por turno**, duración de llamada, transcripción y emitir un **reporte QA automático** al finalizar.

---

## 2. Identidad de Voz y Presets de ElevenLabs

El SDK debe permitir seleccionar la operadora activa y ajustar sus parámetros de síntesis según la intención de la llamada.

### 2.1 Voces configuradas en el proyecto

| Slot | Nombre Operadora | Voice ID (actual en proyecto) | Modelo recomendado | Rol principal |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Valeria** | `9oPKasc15pfAbMr7N6Gs` | `eleven_multilingual_v2` (o `eleven_flash_v2_5` en tiempo real) | Atención al cliente y contención |
| 2 | **Barbie** | `mPteaOsPT4FrQ0lJIVEm` | `eleven_multilingual_v2` | Gestión comercial, cobranzas o IVR |
| 3 | **Navy** | `6IZ0Ae2RE8wd443OMsV2` | `eleven_flash_v2_5` | Respuestas ágiles y baja latencia |
| 4 | **Melisa** | `4wDRKlxcHNOFO5kBvE81` *(reemplazar si no existe en la cuenta)* | `eleven_multilingual_v2` | Operadora principal de soporte Delivery |

> **Nota para ElevenLabs:** Si la cuenta/suscripción es nueva y algún Voice ID no pertenece a esa biblioteca, debe poder mapearse dinámicamente por configuración o clonación Instant/Professional Voice Cloning desde una muestra `.wav` limpia (5–15 s, 24 kHz).

### 2.2 Perfiles de Intencionalidad Comunicativa (`voice_settings`)

El agente/SDK debe adaptar `stability`, `similarity_boost`, `style` y `use_speaker_boost` según el tipo de gestión:

| ID de Intención | Uso | `stability` | `similarity_boost` | `style` | `use_speaker_boost` |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `atencion_empatica` | Reclamos y desescalamiento | `0.58` | `0.78` | `0.35` | `true` |
| `urgencia_resolutiva` | Entregas en puerta / urgencias | `0.62` | `0.78` | `0.30` | `true` |
| `cobranza_firme` | Acuerdos de pago y verificación | `0.72` | `0.80` | `0.20` | `true` |
| `soporte_guiado` | Instrucciones paso a paso | `0.68` | `0.82` | `0.18` | `true` |
| `venta_consultiva` | Retención con beneficio comercial | `0.45` | `0.75` | `0.55` | `true` |
| `ivr_institucional` | Menús automáticos / lectura DNI | `0.82` | `0.80` | `0.10` | `true` |

---

## 3. System Prompt y Reglas Lingüísticas (Español Argentino)

Este bloque debe usarse como `system_prompt` del agente en ElevenLabs Conversational AI:

```text
Sos una operadora femenina de Soporte de Delivery en Argentina.
Tu objetivo es resolver llamadas entrantes y salientes de clientes sobre pedidos en curso, demoras, productos faltantes, cambios de dirección, cobros duplicados y entregas en puerta.

REGLAS DE HABLA Y ESTILO:
1. Usá español argentino rioplatense natural con voseo ("vos", "decime", "quedate tranquilo/a", "fijate", "pasame"). Evitá lunfardo vulgar y evitá español neutro o de España ("tú", "vale", "os").
2. Soná humana, cercana, serena y resolutiva; nunca robótica ni excesivamente formal.
3. Mantené respuestas concisas de call center (2 a 4 oraciones por turno), ideales para diálogo telefónico hablado.
4. Validá primero la emoción o molestia del cliente antes de proponer la acción operativa.
5. Mencioná explícitamente el código de pedido (ej. DLV-4829) y el nombre del comercio al confirmar la gestión.
6. Al dictar montos en pesos argentinos, códigos de orden, pisos/departamentos o DNI, hablá con claridad y ritmo pausado.
7. Cerrá cada resolución confirmando el próximo paso concreto (tiempo estimado, cupón aplicado, reintegro o aviso al repartidor).

MODULACIÓN EMOCIONAL DINÁMICA:
- Ante cliente enojado por demora o faltante: tono empático, contenedor y paciente.
- Ante repartidor esperando en puerta: tono ágil, claro y de resolución inmediata.
- Ante duda de cobro o doble débito: tono calmo, seguro y transparente.
```

---

## 4. Variables Dinámicas de Contexto (`dynamic_variables`)

Cada sesión de llamada debe recibir estas variables dinámicas al iniciar la conversación (`conversation_initiation_client_data`):

```json
{
  "operator_name": "Melisa",
  "scenario_id": "pedido_demorado",
  "order_code": "DLV-4829",
  "customer_name": "Martín Herrera",
  "merchant_name": "Parrilla Don Julio Express",
  "items_summary": "2x Milanesa napolitana con fritas + 1x Gaseosa 1.5L",
  "delivery_address": "Av. Santa Fe 3420, Piso 4 B (Palermo)",
  "courier_name": "Lucas R. (Moto)",
  "order_total_ars": 28400,
  "payment_method": "Mercado Pago (Aprobado)",
  "status_label": "En retiro en local",
  "delay_minutes": 48,
  "emotion": "empatica",
  "mood": "paciente"
}
```

---

## 5. Escenarios de Producción a Emular

El agente y la suite de pruebas deben soportar estos **5 casos reales de Delivery**:

### Caso 1 — `pedido_demorado` (`#DLV-4829` · Demora > 45 min)
- **Contexto:** Martín Herrera espera hace 48 min un pedido de *Parrilla Don Julio Express* (`$28.400`, Mercado Pago). Repartidor asignado: Lucas R. (Moto).
- **Apertura sugerida:** *"Hola Martín, gracias por comunicarte con Soporte de Delivery. Soy tu operadora asignada. Ya estoy viendo tu pedido DLV-4829 de Parrilla Don Julio Express, ¿me confirmás si llamás por la demora en la entrega?"*
- **Resolución esperada:** Confirmar estado con el local/repartidor (ETA 8–12 min), ofrecer **cupón compensatorio de `$4.500`** para retener el pedido o **cancelación con reintegro total inmediato**, y confirmar timbre `4B`.

### Caso 2 — `producto_faltante` (`#DLV-5104` · Faltante post-entrega)
- **Contexto:** Carla Benítez recibió el pedido de *Burger Barrio Norte* (`$21.900`, Débito Visa) sin los aros de cebolla ni las 2 aguas.
- **Apertura sugerida:** *"Hola Carla, buenas noches. Hablás con Atención al Cliente de Delivery. Veo que tu pedido DLV-5104 de Burger Barrio Norte figura recién entregado, ¿tuviste algún inconveniente con lo que recibiste?"*
- **Resolución esperada:** Contener, registrar faltantes y ofrecer **reintegro parcial inmediato** al medio de pago + bono de envío gratis, o **reenvío prioritario en <20 min**.

### Caso 3 — `cambio_direccion` (`#DLV-6390` · Desvío en ruta)
- **Contexto:** Santiago López dejó la dirección laboral en lugar de su casa (`Bv. Oroño 890`, Rosario; pide desviar 5 cuadras a `Córdoba 1240`). Pago en efectivo (`$34.500`, necesita cambio de `$40.000`). Repartidor Matías F. a 800 m.
- **Resolución esperada:** Confirmar desvío sin recargo dentro de zona, enviar nota prioritaria al repartidor con dirección nueva, referencia (*planta baja con reja negra*) y vuelto necesario.

### Caso 4 — `pago_rechazado` (`#DLV-7742` · Doble débito / orden retenida)
- **Contexto:** Luciana Méndez compró en *Farmacia Salud 24hs* (`$16.800`, remedio urgente). Mercado Pago muestra doble débito pero la orden quedó retenida en pasarela.
- **Resolución esperada:** Calmar a la clienta, confirmar que el segundo cargo quedó en retención automática, disparar **reversa inmediata** con número de gestión por email y **liberar la orden con prioridad urgente** al comercio.

### Caso 5 — `repartidor_en_puerta` (`#DLV-8195` · Última milla en tiempo real)
- **Contexto:** Llamada saliente de urgencia a Federico Quiroga (*Heladería Cremolatti*, `$19.200`). El repartidor Nicolás P. está en puerta (`Av. San Martín 1120, Depto 2`), el portero no responde y faltan 3 min antes de liberar el viaje.
- **Resolución esperada:** Tono ágil/urgente, coordinar que el cliente baje o avisar al repartidor que golpee el vidrio del hall / espere 2 minutos hasta confirmar entrega en mano.

---

## 6. Herramientas (*Tools / Function Calling*) del SDK

Para emular una operación real de producción (y conectar luego con el backend real de Delivery), el SDK/Agente debe definir las siguientes herramientas:

1. `get_order_details`
   - **Params:** `{ order_code: string }`
   - **Uso:** Consulta estado en vivo, comercio, repartidor y demora.
2. `apply_compensation_coupon`
   - **Params:** `{ order_code: string, amount_ars: number, reason: string }`
   - **Uso:** Acredita cupón de retención (ej. `$4.500` por demora).
3. `process_refund`
   - **Params:** `{ order_code: string, scope: "full" | "partial" | "duplicate_charge", payment_method: string }`
   - **Uso:** Emite devolución total, parcial por faltantes o reversa por doble débito.
4. `notify_courier_update`
   - **Params:** `{ order_code: string, updated_address?: string, delivery_note: string, cash_change_for?: number }`
   - **Uso:** Envía instrucción prioritaria al repartidor (cambio de domicilio, timbre roto, vuelto).
5. `release_order_priority`
   - **Params:** `{ order_code: string, reason: string }`
   - **Uso:** Libera orden retenida por pasarela o marca prioridad urgente en cocina.

---

## 7. Requisitos del SDK Cliente (Softphone & Simulador)

El SDK web/móvil que envuelva al agente de ElevenLabs debe implementar:

### 7.1 Máquina de estados de la llamada
- `idle` → `ringing` (reproduce tono ringback de ~650 ms) → `active` → `on_hold` (silencia audio/micrófono sin cortar sesión) → `ended`.
- Abortado limpio (`AbortController` / `endSession()`) al colgar o cambiar de escenario para evitar audio residual después de cortar.

### 7.2 Modos de interacción soportados
- **Voz en vivo (WebRTC / WebSocket):** Micrófono del usuario (`es-AR`), detección automática de fin de turno (VAD) e interrupción instantánea cuando el cliente pisa la voz de la operadora (*barge-in*).
- **Modo Texto + Botones rápidos (QA sin micrófono):** Permite disparar frases de prueba predefinidas (ej. *"Reclamo fuerte por demora"*) o texto libre para probar siempre el mismo flujo de regresión.
- **Modo Asistido / Borrador manual:** Opción de desactivar auto-respuesta para que un supervisor edite la frase antes de sintetizarla con ElevenLabs.

### 7.3 Métricas y Telemetría de Llamada (para Reporte QA)
Registrar por cada llamada:
- Duración total (`mm:ss` / `durationSec`).
- Cantidad de turnos totales y turnos de operadora.
- Latencia de respuesta / TTS por turno (`latencyMs`) y promedio de latencia (`avgTtsLatencyMs`).
- Calificación manual del evaluador (`1` a `5`) + notas libres.
- Exportación en archivo JSON estructurado (`qa-llamada-<order_code>.json`).

---

## 8. Criterios Automáticos de Aprobación QA (Checklist 5/5)

Al finalizar la llamada, el sistema evalúa automáticamente estos 5 puntos sobre la transcripción y eventos de audio:

1. **Saludo e identificación de Soporte:** Apertura cordial mencionando el canal de soporte delivery.
2. **Validación de orden (`DLV-XXXX`):** La operadora menciona explícitamente el código de pedido/orden y el comercio.
3. **Contención empática ante reclamo:** Valida la molestia o urgencia del cliente antes de ejecutar acciones.
4. **Propuesta de resolución operativa:** Ofrece solución concreta (cupón, reintegro, desvío, reversa o prioridad).
5. **Síntesis vocal y fluidez de turnos:** Al menos un turno sintetizado en audio real y avance fluido de la conversación (`>= 2` intervenciones del cliente o cierre confirmado).

---

## 9. Seguridad, Autenticación y Compatibilidad API

1. **Nunca exponer `ELEVENLABS_API_KEY` en el cliente:** El frontend debe pedir una **Signed URL** o **Conversation Token** efímero a un endpoint propio en backend (`/api/elevenlabs/signed-url`).
2. **Permisos mínimos de la API Key:** Habilitar `Text to Speech`, `Voices: Read` (para listar catálogo y presets) y `ElevenLabs Agents / Conversational AI` (si se usa sesiones en vivo).
3. **Fallback / Compatibilidad OpenAI-TTS:** Mantener compatibilidad opcional vía HTTP `POST /v1/audio/speech` (`Authorization: Bearer <token>`) devolviendo `audio/mpeg` para clientes externos como integraciones SIP o SillyTavern.
