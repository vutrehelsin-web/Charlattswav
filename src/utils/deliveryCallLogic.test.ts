import test from 'node:test';
import assert from 'node:assert/strict';
import { DELIVERY_CALL_SCENARIOS } from '../data/deliveryScenarios';
import {
  buildCallReportPayload,
  evaluateCallChecklist,
  formatCallTimer,
  generateOperatorCallReply,
} from './deliveryCallLogic';

test('formatCallTimer formats seconds into mm:ss cleanly', () => {
  assert.equal(formatCallTimer(0), '00:00');
  assert.equal(formatCallTimer(65), '01:05');
  assert.equal(formatCallTimer(605), '10:05');
});

test('generateOperatorCallReply tailors Argentine delivery responses to customer intents', () => {
  const delayed = DELIVERY_CALL_SCENARIOS[0];
  const cancelReply = generateOperatorCallReply({
    scenario: delayed,
    customerText: 'Hace 50 minutos que espero, si no sale ya prefiero cancelar y que me devuelvan la plata.',
    turnCount: 2,
  });
  assert.match(cancelReply, /DLV-4829/);
  assert.match(cancelReply, /cupón|reintegro/);

  const missing = DELIVERY_CALL_SCENARIOS[1];
  const missingReply = generateOperatorCallReply({
    scenario: missing,
    customerText: 'Me faltaron los aros de cebolla y las dos botellas de agua.',
    turnCount: 2,
  });
  assert.match(missingReply, /DLV-5104/);
  assert.match(missingReply, /devolución|reenvío/);

  const addr = DELIVERY_CALL_SCENARIOS[2];
  const addrReply = generateOperatorCallReply({
    scenario: addr,
    customerText: 'Cambiemos la dirección a Córdoba 1240 por favor.',
    turnCount: 2,
  });
  assert.match(addrReply, /Matías F/);
  assert.match(addrReply, /DLV-6390/);
});

test('evaluateCallChecklist and buildCallReportPayload score production calls accurately', () => {
  const scenario = DELIVERY_CALL_SCENARIOS[0];
  const turns = [
    {
      id: 't1',
      speaker: 'Operadora' as const,
      text: scenario.operatorOpening,
      timestampSec: 1,
      audioUrl: '/api/clips/c1.wav',
      latencyMs: 650,
      durationSec: 4.5,
    },
    {
      id: 't2',
      speaker: 'Cliente' as const,
      text: 'Hace 50 minutos que pedí y necesito cancelar.',
      timestampSec: 8,
    },
    {
      id: 't3',
      speaker: 'Operadora' as const,
      text: 'Te entiendo perfectamente, Martín. Ya te aplico un cupón de $4.500 en DLV-4829 y el repartidor sale ahora.',
      timestampSec: 14,
      audioUrl: '/api/clips/c2.wav',
      latencyMs: 850,
      durationSec: 5.2,
    },
  ];

  const checklist = evaluateCallChecklist({
    turns,
    orderCode: scenario.order.orderCode,
  });
  assert.equal(checklist.length, 5);
  assert.equal(checklist.every((item) => item.passed), true);

  const report = buildCallReportPayload({
    scenario,
    turns,
    elapsedSeconds: 42,
    engine: 'chatterbox',
    voiceLabel: 'Valeria Clone',
    evaluatorRating: 5,
    evaluatorNotes: 'Excelente tono empático para producción.',
    exportedAt: '2026-11-30T00:00:00.000Z',
  });
  assert.equal(report.metrics.formattedDuration, '00:42');
  assert.equal(report.metrics.avgTtsLatencyMs, 750);
  assert.equal(report.evaluator.rating, 5);
});
