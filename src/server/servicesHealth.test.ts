import assert from 'node:assert/strict';
import test from 'node:test';
import { extractSafeElevenLabsError } from './servicesHealth.ts';

test('extractSafeElevenLabsError parses structured ElevenLabs JSON errors without leaking headers', () => {
  const missingPerm = extractSafeElevenLabsError(
    401,
    JSON.stringify({
      detail: {
        status: 'missing_permissions',
        message: 'This API key does not have permission voices_read',
      },
    })
  );
  assert.equal(missingPerm.errorStatus, 'missing_permissions');
  assert.match(missingPerm.detail, /voices_read/);

  const invalidKey = extractSafeElevenLabsError(
    401,
    JSON.stringify({
      detail: {
        status: 'invalid_api_key',
        message: 'Invalid API key',
      },
    })
  );
  assert.equal(invalidKey.errorStatus, 'invalid_api_key');
  assert.equal(invalidKey.detail, 'Invalid API key');

  const nonJson = extractSafeElevenLabsError(502, 'Bad Gateway');
  assert.equal(nonJson.detail, 'HTTP 502 desde ElevenLabs.');
});
