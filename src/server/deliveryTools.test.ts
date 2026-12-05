import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCouponToOrder,
  findOperationalOrder,
  issueRefundForOrder,
  normalizeOrderCode,
  notifyCourierForOrder,
  releaseOrderWithPriority,
  resetDeliveryOrdersForTest,
} from './deliveryTools.ts';

test('normalizeOrderCode and findOperationalOrder resolve seeded delivery orders', () => {
  resetDeliveryOrdersForTest();
  assert.equal(normalizeOrderCode('#dlv-4829'), 'DLV-4829');
  assert.equal(normalizeOrderCode('4829'), 'DLV-4829');

  const order = findOperationalOrder('DLV-4829');
  assert.ok(order);
  assert.equal(order.customerName, 'Martín Herrera');
  assert.equal(findOperationalOrder('DLV-0000'), null);
});

test('applyCouponToOrder, issueRefundForOrder, notifyCourierForOrder, and releaseOrderWithPriority mutate order state cleanly', () => {
  resetDeliveryOrdersForTest();

  const coupon = applyCouponToOrder({ orderCode: 'DLV-4829', amountArs: 4500, reason: 'Demora' });
  assert.equal(coupon.ok, true);
  if (coupon.ok) {
    assert.equal(coupon.data.amount_ars, 4500);
    assert.match(String(coupon.data.coupon_code), /^CUP-DLV-4829-/);
  }

  const refund = issueRefundForOrder({ orderCode: 'DLV-5104', scope: 'partial', amountArs: 5200 });
  assert.equal(refund.ok, true);
  if (refund.ok) {
    assert.equal(refund.data.scope, 'partial');
    assert.equal(refund.data.amount_ars, 5200);
  }

  const courier = notifyCourierForOrder({
    orderCode: 'DLV-6390',
    updatedAddress: 'Córdoba 1240 (Rosario)',
    deliveryNote: 'Planta baja reja negra',
    cashChangeFor: 40000,
  });
  assert.equal(courier.ok, true);
  assert.equal(findOperationalOrder('DLV-6390')?.deliveryAddress, 'Córdoba 1240 (Rosario)');

  const priority = releaseOrderWithPriority({
    orderCode: 'DLV-7742',
    reason: 'Doble débito revisado',
  });
  assert.equal(priority.ok, true);
  assert.equal(findOperationalOrder('DLV-7742')?.priorityReleased, true);
});
