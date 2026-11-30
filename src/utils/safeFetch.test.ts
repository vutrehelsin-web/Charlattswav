import test from 'node:test';
import assert from 'node:assert/strict';
import { parseApiJsonResponse } from './safeFetch';
import { encodePcm16MonoWav } from './wavHelper';

test('parseApiJsonResponse handles HTML responses without throwing JSON syntax error', async () => {
  const htmlRes = new Response('<!doctype html><html><body>Not found</body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html' },
  });
  const parsed = await parseApiJsonResponse(htmlRes);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.code, 'HTML_RESPONSE');
  assert.match(parsed.error ?? '', /HTML/);

  const tooLargeRes = new Response('<!DOCTYPE html><html><pre>PayloadTooLargeError</pre></html>', {
    status: 413,
    headers: { 'Content-Type': 'text/html' },
  });
  const parsed413 = await parseApiJsonResponse(tooLargeRes);
  assert.equal(parsed413.ok, false);
  assert.equal(parsed413.status, 413);
  assert.match(parsed413.error ?? '', /tamaño máximo/);

  const jsonRes = new Response(JSON.stringify({ voice: { id: 'clone-1' } }), {
    status: 201,
    headers: { 'Content-Type': 'application/json' },
  });
  const parsedOk = await parseApiJsonResponse<{ voice: { id: string } }>(jsonRes);
  assert.equal(parsedOk.ok, true);
  assert.equal(parsedOk.data?.voice.id, 'clone-1');
});

test('encodePcm16MonoWav produces a valid RIFF/WAVE 16-bit mono header', () => {
  const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
  const buf = encodePcm16MonoWav(samples, 24000);
  const bytes = new Uint8Array(buf);
  assert.equal(buf.byteLength, 44 + samples.length * 2);
  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...bytes.slice(8, 12)), 'WAVE');
  assert.equal(String.fromCharCode(...bytes.slice(36, 40)), 'data');
});
