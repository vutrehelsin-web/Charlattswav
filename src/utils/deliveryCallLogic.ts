import type {
  CallChecklistItem,
  CallTurn,
  DeliveryOrderContext,
  DeliveryScenario,
} from '../types/voice.ts';

export function formatCallTimer(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function generateOperatorCallReply(params: {
  scenario: DeliveryScenario;
  customerText: string;
  turnCount: number;
  operatorName?: string;
}): string {
  const text = params.customerText.toLowerCase();
  const order: DeliveryOrderContext = params.scenario.order;
  const firstName = order.customerName.split(' ')[0];

  if (/(cancel|devolv|reembols|plata|no quiero|basta)/.test(text)) {
    if (params.scenario.id === 'pedido_demorado') {
      return `Te entiendo perfectamente, ${firstName}. Acabo de comunicarme con ${order.merchantName}: tu pedido ${order.orderCode} ya está empaquetado y ${order.courierName} lo retira ahora mismo. Para compensar la demora de ${order.delayMinutes} minutos te aplico un cupón de $4.500 en tu cuenta, o si preferís lo cancelamos con reintegro total inmediato. ¿Qué preferís hacer?`;
    }
    if (params.scenario.id === 'producto_faltante') {
      return `Tenés toda la razón en reclamarlo, ${firstName}. Ya dejé cargado el reclamo en el pedido ${order.orderCode}. Puedo acreditarte ahora mismo el reintegro parcial al medio de pago (${order.paymentMethod}) más un bono adicional de envío gratis, o coordinar el reenvío prioritario desde ${order.merchantName}. ¿Cómo preferís resolverlo?`;
    }
    return `Entendido, ${firstName}. Ya mismo dejo procesado el reclamo sobre la orden ${order.orderCode} para asegurar el reintegro correspondiente en ${order.paymentMethod} sin costo de penalidad. Te envío el comprobante en cuanto confirmemos.`;
  }

  if (/(falt|sin la|sin el|no vino|equivoc|frio|fría|roto|derram|mal estado)/.test(text)) {
    return `Mil disculpas por el inconveniente con ${order.merchantName}, ${firstName}. Ya registré el faltante en la orden ${order.orderCode}. Podemos emitir la devolución instantánea del monto de esos ítems a ${order.paymentMethod} o enviar un repartidor de refuerzo en menos de 20 minutos. ¿Cuál opción te queda mejor?`;
  }

  if (/(direcci|domicilio|cuadras|desviar|cambiar|timbre|puerta|portero|bajo|piso|reja|vuelto|cambio)/.test(text)) {
    return `Perfecto, ${firstName}, ya actualicé la nota operativa del pedido ${order.orderCode} y le acabo de pasar el aviso directo a ${order.courierName} por chat prioritario. Va sin recargo adicional dentro de la zona y le confirmé tu indicación exacta para la entrega en mano.`;
  }

  if (/(duplic|pago|tarjeta|mercado|cobr|saldo|comprobante|reversa|pendiente)/.test(text)) {
    return `Quedate tranquila, ${firstName}. Ya verifiqué el cobro de $${order.orderTotalArs.toLocaleString('es-AR')} en la orden ${order.orderCode}: el segundo intento quedó en retención automática y ya solicité la reversa inmediata. Además acabo de liberar el pedido hacia ${order.merchantName} con prioridad urgente para que salga cuanto antes.`;
  }

  if (/(demor|tard|esper|minuto|cuanto|cuánto|hora|apure|llega|sale|aguante)/.test(text)) {
    return `Comprendo tu molestia por la espera, ${firstName}. Estoy viendo en tiempo real la orden ${order.orderCode} hacia ${order.deliveryAddress}: ${order.courierName} ya tiene asignado el retiro y el tiempo estimado actualizado hasta tu puerta es de entre 8 y 12 minutos. Dejo prioridad máxima en el seguimiento para avisarte apenas llegue.`;
  }

  if (/(gracias|dale|bueno|perfecto|listo|genial|ok|joya|tranquil|recib)/.test(text)) {
    return `Excelente, ${firstName}. Queda todo confirmado en la orden ${order.orderCode}. Cualquier otra novedad podés responder desde la app o volver a llamarnos. Gracias por elegirnos y que disfrutes tu pedido.`;
  }

  return `Gracias por confirmarme eso, ${firstName}. Ya dejé asentada tu indicación en el pedido ${order.orderCode} de ${order.merchantName} (${order.statusLabel}) y sigo monitoreando la entrega con ${order.courierName} para asegurarnos de que se resuelva bien.`;
}

export function evaluateCallChecklist(params: {
  turns: CallTurn[];
  orderCode: string;
}): CallChecklistItem[] {
  const opTurns = params.turns.filter((t) => t.speaker === 'Operadora');
  const fullOpText = opTurns.map((t) => t.text.toLowerCase()).join(' ');
  const clientTurns = params.turns.filter((t) => t.speaker === 'Cliente');

  const hasGreeting =
    opTurns.length > 0 && /(hola|buen|gracias por comunicarte|soporte|atención)/.test(fullOpText);
  const hasOrderRef =
    fullOpText.includes(params.orderCode.toLowerCase()) || /(pedido|orden)/.test(fullOpText);
  const hasEmpathy =
    /(entiendo|comprendo|disculp|razón|tranquil|molestia|inconveniente)/.test(fullOpText);
  const hasConcreteAction =
    opTurns.length >= 2 &&
    /(cupón|reintegro|devolu|actualicé|repartidor|prioridad|reversa|confirm|acredit)/.test(
      fullOpText
    );
  const hasAudioAndClosure =
    opTurns.some((t) => Boolean(t.audioUrl)) &&
    (clientTurns.length >= 2 || /(gracias|cualquier otra novedad|confirmado)/.test(fullOpText));

  return [
    {
      id: 'saludo',
      label: 'Saludo e identificación de Soporte',
      passed: hasGreeting,
      hint: 'Apertura cordial identificando el canal de soporte delivery.',
    },
    {
      id: 'pedido',
      label: `Validación de orden (${params.orderCode})`,
      passed: hasOrderRef,
      hint: 'Menciona explícitamente el código de pedido y comercio.',
    },
    {
      id: 'contencion',
      label: 'Contención empática ante reclamo',
      passed: hasEmpathy,
      hint: 'Valida la molestia del cliente antes de pasar a la acción.',
    },
    {
      id: 'resolucion',
      label: 'Propuesta de resolución operativa',
      passed: hasConcreteAction,
      hint: 'Ofrece solución concreta (cupón, reintegro, desvío o prioridad).',
    },
    {
      id: 'audio_cierre',
      label: 'Síntesis vocal y fluidez de turnos',
      passed: hasAudioAndClosure,
      hint: 'Al menos un turno sintetizado en audio real y avance de llamada.',
    },
  ];
}

export function buildCallReportPayload(params: {
  scenario: DeliveryScenario;
  turns: CallTurn[];
  elapsedSeconds: number;
  engine: string;
  voiceLabel: string;
  evaluatorRating: number;
  evaluatorNotes: string;
  exportedAt?: string;
}) {
  const opTurns = params.turns.filter((t) => t.speaker === 'Operadora');
  const latencies = opTurns
    .map((t) => t.latencyMs)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const avgLatencyMs =
    latencies.length > 0
      ? Math.round(latencies.reduce((sum, n) => sum + n, 0) / latencies.length)
      : 0;

  return {
    schemaVersion: '1.0',
    module: 'delivery_call_qa',
    exportedAt: params.exportedAt ?? new Date().toISOString(),
    scenario: {
      id: params.scenario.id,
      title: params.scenario.title,
      order: params.scenario.order,
    },
    operatorVoice: {
      engine: params.engine,
      label: params.voiceLabel,
    },
    metrics: {
      durationSec: params.elapsedSeconds,
      formattedDuration: formatCallTimer(params.elapsedSeconds),
      totalTurns: params.turns.length,
      operatorTurns: opTurns.length,
      avgTtsLatencyMs: avgLatencyMs,
    },
    checklist: evaluateCallChecklist({
      turns: params.turns,
      orderCode: params.scenario.order.orderCode,
    }),
    evaluator: {
      rating: params.evaluatorRating,
      notes: params.evaluatorNotes.trim(),
    },
    transcript: params.turns.map((t) => ({
      speaker: t.speaker,
      text: t.text,
      timestamp: formatCallTimer(t.timestampSec),
      latencyMs: t.latencyMs,
      durationSec: t.durationSec,
    })),
  };
}
