import crypto from 'node:crypto';
import { DELIVERY_CALL_SCENARIOS } from '../data/deliveryScenarios.ts';
import type { DeliveryOrderContext } from '../types/voice.ts';

export type RefundScope = 'full' | 'partial' | 'duplicate_charge';

export interface OperationalOrderState extends DeliveryOrderContext {
  scenarioId: string;
  couponsApplied: Array<{
    couponCode: string;
    amountArs: number;
    reason: string;
    createdAt: string;
  }>;
  refundsIssued: Array<{
    refundId: string;
    scope: RefundScope;
    amountArs: number;
    paymentMethod: string;
    reason: string;
    createdAt: string;
  }>;
  courierNotes: Array<{
    notificationId: string;
    updatedAddress?: string;
    deliveryNote: string;
    cashChangeFor?: number;
    createdAt: string;
  }>;
  priorityReleased: boolean;
}

const ordersMap = new Map<string, OperationalOrderState>();

function initOrdersStore(): void {
  if (ordersMap.size > 0) return;
  for (const sc of DELIVERY_CALL_SCENARIOS) {
    ordersMap.set(sc.order.orderCode.toUpperCase(), {
      ...sc.order,
      scenarioId: sc.id,
      couponsApplied: [],
      refundsIssued: [],
      courierNotes: [],
      priorityReleased: false,
    });
  }
}

export function resetDeliveryOrdersForTest(): void {
  ordersMap.clear();
  initOrdersStore();
}

export function normalizeOrderCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toUpperCase().replace(/^#/, '');
  if (!cleaned) return '';
  if (/^\d{4}$/.test(cleaned)) {
    return `DLV-${cleaned}`;
  }
  return cleaned.slice(0, 24);
}

export function findOperationalOrder(rawOrderCode: unknown): OperationalOrderState | null {
  initOrdersStore();
  const code = normalizeOrderCode(rawOrderCode);
  if (!code) return null;
  return ordersMap.get(code) ?? null;
}

export function listAvailableOrderCodes(): string[] {
  initOrdersStore();
  return Array.from(ordersMap.keys());
}

export function formatOrderForTool(order: OperationalOrderState) {
  return {
    order_code: order.orderCode,
    scenario_id: order.scenarioId,
    customer_name: order.customerName,
    merchant_name: order.merchantName,
    items_summary: order.itemsSummary,
    delivery_address: order.deliveryAddress,
    courier_name: order.courierName,
    order_total_ars: order.orderTotalArs,
    payment_method: order.paymentMethod,
    status_label: order.statusLabel,
    delay_minutes: order.delayMinutes,
    priority_released: order.priorityReleased,
    coupons_applied: order.couponsApplied,
    refunds_issued: order.refundsIssued,
    courier_notes: order.courierNotes,
  };
}

export function applyCouponToOrder(params: {
  orderCode: unknown;
  amountArs?: unknown;
  reason?: unknown;
}):
  | { ok: true; status: number; data: Record<string, unknown> }
  | { ok: false; status: number; error: string } {
  const order = findOperationalOrder(params.orderCode);
  if (!order) {
    return {
      ok: false,
      status: 404,
      error: `Orden no encontrada. Códigos disponibles de prueba: ${listAvailableOrderCodes().join(', ')}.`,
    };
  }

  const parsedAmount = Number(params.amountArs);
  const amountArs =
    Number.isFinite(parsedAmount) && parsedAmount >= 100 && parsedAmount <= 50000
      ? Math.round(parsedAmount)
      : 4500;
  const reason =
    typeof params.reason === 'string' && params.reason.trim()
      ? params.reason.trim().slice(0, 240)
      : 'Compensación por demora operativa';

  const couponCode = `CUP-${order.orderCode}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
  order.couponsApplied.push({
    couponCode,
    amountArs,
    reason,
    createdAt: new Date().toISOString(),
  });

  return {
    ok: true,
    status: 200,
    data: {
      ok: true,
      order_code: order.orderCode,
      customer_name: order.customerName,
      coupon_code: couponCode,
      amount_ars: amountArs,
      reason,
      message: `Cupón ${couponCode} por $${amountArs.toLocaleString('es-AR')} acreditado en la cuenta de ${order.customerName}.`,
    },
  };
}

export function issueRefundForOrder(params: {
  orderCode: unknown;
  scope?: unknown;
  amountArs?: unknown;
  reason?: unknown;
}):
  | { ok: true; status: number; data: Record<string, unknown> }
  | { ok: false; status: number; error: string } {
  const order = findOperationalOrder(params.orderCode);
  if (!order) {
    return {
      ok: false,
      status: 404,
      error: `Orden no encontrada. Códigos disponibles de prueba: ${listAvailableOrderCodes().join(', ')}.`,
    };
  }

  const rawScope = typeof params.scope === 'string' ? params.scope.trim().toLowerCase() : '';
  const scope: RefundScope =
    rawScope === 'full' || rawScope === 'partial' || rawScope === 'duplicate_charge'
      ? rawScope
      : order.scenarioId === 'producto_faltante'
        ? 'partial'
        : order.scenarioId === 'pago_rechazado'
          ? 'duplicate_charge'
          : 'full';

  const parsedAmount = Number(params.amountArs);
  const amountArs =
    Number.isFinite(parsedAmount) && parsedAmount >= 100 && parsedAmount <= order.orderTotalArs
      ? Math.round(parsedAmount)
      : scope === 'partial'
        ? Math.round(order.orderTotalArs * 0.35)
        : order.orderTotalArs;

  const reason =
    typeof params.reason === 'string' && params.reason.trim()
      ? params.reason.trim().slice(0, 240)
      : scope === 'duplicate_charge'
        ? 'Reversa automática por débito duplicado'
        : scope === 'partial'
          ? 'Reintegro parcial por ítems faltantes'
          : 'Cancelación y reintegro total';

  const refundId = `REF-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  order.refundsIssued.push({
    refundId,
    scope,
    amountArs,
    paymentMethod: order.paymentMethod,
    reason,
    createdAt: new Date().toISOString(),
  });

  if (scope === 'full') {
    order.statusLabel = 'Cancelado · Reintegro emitido';
  }

  return {
    ok: true,
    status: 200,
    data: {
      ok: true,
      refund_id: refundId,
      order_code: order.orderCode,
      scope,
      amount_ars: amountArs,
      payment_method: order.paymentMethod,
      status: 'processed',
      message: `Reintegro ${refundId} (${scope}) por $${amountArs.toLocaleString('es-AR')} procesado hacia ${order.paymentMethod}.`,
    },
  };
}

export function notifyCourierForOrder(params: {
  orderCode: unknown;
  updatedAddress?: unknown;
  deliveryNote?: unknown;
  cashChangeFor?: unknown;
}):
  | { ok: true; status: number; data: Record<string, unknown> }
  | { ok: false; status: number; error: string } {
  const order = findOperationalOrder(params.orderCode);
  if (!order) {
    return {
      ok: false,
      status: 404,
      error: `Orden no encontrada. Códigos disponibles de prueba: ${listAvailableOrderCodes().join(', ')}.`,
    };
  }

  const updatedAddress =
    typeof params.updatedAddress === 'string' && params.updatedAddress.trim()
      ? params.updatedAddress.trim().slice(0, 180)
      : undefined;
  const deliveryNote =
    typeof params.deliveryNote === 'string' && params.deliveryNote.trim()
      ? params.deliveryNote.trim().slice(0, 300)
      : '';

  if (!updatedAddress && !deliveryNote) {
    return {
      ok: false,
      status: 400,
      error: 'Indicá updated_address o delivery_note para enviar el aviso al repartidor.',
    };
  }

  const parsedChange = Number(params.cashChangeFor);
  const cashChangeFor =
    Number.isFinite(parsedChange) && parsedChange > 0 && parsedChange <= 500000
      ? Math.round(parsedChange)
      : undefined;

  if (updatedAddress) {
    order.deliveryAddress = updatedAddress;
  }

  const notificationId = `MSG-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  order.courierNotes.push({
    notificationId,
    updatedAddress,
    deliveryNote: deliveryNote || 'Actualización de domicilio en ruta',
    cashChangeFor,
    createdAt: new Date().toISOString(),
  });

  return {
    ok: true,
    status: 200,
    data: {
      ok: true,
      notification_id: notificationId,
      order_code: order.orderCode,
      courier_name: order.courierName,
      delivery_address: order.deliveryAddress,
      delivery_note: deliveryNote || 'Actualización de domicilio en ruta',
      cash_change_for: cashChangeFor ?? null,
      extra_fee_ars: 0,
      message: `Aviso ${notificationId} enviado por chat prioritario a ${order.courierName}.`,
    },
  };
}

export function releaseOrderWithPriority(params: {
  orderCode: unknown;
  reason?: unknown;
}):
  | { ok: true; status: number; data: Record<string, unknown> }
  | { ok: false; status: number; error: string } {
  const order = findOperationalOrder(params.orderCode);
  if (!order) {
    return {
      ok: false,
      status: 404,
      error: `Orden no encontrada. Códigos disponibles de prueba: ${listAvailableOrderCodes().join(', ')}.`,
    };
  }

  const reason =
    typeof params.reason === 'string' && params.reason.trim()
      ? params.reason.trim().slice(0, 240)
      : 'Liberación prioritaria tras validación en llamada';

  order.priorityReleased = true;
  order.statusLabel = 'Liberado con prioridad urgente en cocina';
  const dispatchId = `PRI-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

  return {
    ok: true,
    status: 200,
    data: {
      ok: true,
      dispatch_id: dispatchId,
      order_code: order.orderCode,
      merchant_name: order.merchantName,
      status_label: order.statusLabel,
      priority: 'urgent',
      reason,
      message: `Orden ${order.orderCode} liberada con prioridad urgente hacia ${order.merchantName} (${dispatchId}).`,
    },
  };
}
