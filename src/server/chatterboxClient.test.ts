import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildChatterboxServerTtsPayload,
  buildDeterministicReferenceFilename,
  validateAudioResponseBuffer,
} from './chatterboxClient.ts';

test('buildDeterministicReferenceFilename generates stable .wav/.mp3 filenames from content', () => {
  const buf = Buffer.from('RIFFtest-audio-sample');
  const wavName1 = buildDeterministicReferenceFilename(buf, 'audio/wav');
  const wavName2 = buildDeterministicReferenceFilename(buf, 'audio/wave');
  const mp3Name = buildDeterministicReferenceFilename(buf, 'audio/mpeg');

  assert.match(wavName1, /^vozsur-[a-f0-9]{12}\.wav$/);
  assert.equal(wavName1, wavName2);
  assert.match(mp3Name, /^vozsur-[a-f0-9]{12}\.mp3$/);
});

test('buildChatterboxServerTtsPayload builds clone and predefined payloads for Chatterbox TTS Server', () => {
  const clonePayload = buildChatterboxServerTtsPayload({
    text: 'Hola, te confirmo tu pedido.',
    referenceFilename: 'vozsur-123456abcdef.wav',
    settings: {
      exaggeration: 0.65,
      cfgWeight: 0.45,
      temperature: 0.72,
      language: 'es',
      seed: 42,
    },
  });

  assert.equal(clonePayload.voice_mode, 'clone');
  assert.equal(clonePayload.reference_audio_filename, 'vozsur-123456abcdef.wav');
  assert.equal(clonePayload.language, 'es');
  assert.equal(clonePayload.output_format, 'wav');
  assert.equal(clonePayload.seed, 42);
  assert.equal(clonePayload.stream, false);

  const predefinedPayload = buildChatterboxServerTtsPayload({
    text: 'Prueba base.',
    settings: {
      exaggeration: 0.5,
      cfgWeight: 0.5,
      temperature: 0.7,
      language: 'es',
    },
  });

  assert.equal(predefinedPayload.voice_mode, 'predefined');
  assert.equal(predefinedPayload.predefined_voice_id, 'Gianna.wav');
  assert.equal('seed' in predefinedPayload, false);
});

test('validateAudioResponseBuffer rejects HTML tunnel errors and accepts valid WAV buffers', () => {
  assert.throws(
    () =>
      validateAudioResponseBuffer(
        Buffer.from('<!DOCTYPE html><html><title>524: A timeout occurred</title></html>'),
        'text/html; charset=UTF-8'
      ),
    /HTML en lugar de audio/
  );

  const fakeWav = Buffer.concat([Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt '), Buffer.alloc(64)]);
  assert.doesNotThrow(() => validateAudioResponseBuffer(fakeWav, 'audio/wav'));
});
