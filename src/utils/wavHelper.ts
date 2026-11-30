const TARGET_CLONE_SAMPLE_RATE = 24000;
const MAX_DIRECT_WAV_BYTES = 2.5 * 1024 * 1024;
const MAX_CLONE_DURATION_SEC = 20;

export function encodePcm16MonoWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numSamples = samples.length;
  const dataByteLength = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export async function prepareWavForCloning(file: File): Promise<{
  base64: string;
  sizeBytes: number;
  optimized: boolean;
  previewBlob: Blob;
}> {
  const rawBuffer = await file.arrayBuffer();

  if (rawBuffer.byteLength <= MAX_DIRECT_WAV_BYTES) {
    return {
      base64: arrayBufferToBase64(rawBuffer),
      sizeBytes: rawBuffer.byteLength,
      optimized: false,
      previewBlob: file,
    };
  }

  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  if (!AudioCtx || typeof OfflineAudioContext === 'undefined') {
    return {
      base64: arrayBufferToBase64(rawBuffer),
      sizeBytes: rawBuffer.byteLength,
      optimized: false,
      previewBlob: file,
    };
  }

  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(rawBuffer.slice(0));
    const cappedDuration = Math.min(decoded.duration, MAX_CLONE_DURATION_SEC);
    const frameCount = Math.max(1, Math.floor(cappedDuration * TARGET_CLONE_SAMPLE_RATE));
    const offline = new OfflineAudioContext(1, frameCount, TARGET_CLONE_SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0, 0, cappedDuration);
    const rendered = await offline.startRendering();
    const wavBuffer = encodePcm16MonoWav(rendered.getChannelData(0), TARGET_CLONE_SAMPLE_RATE);
    const previewBlob = new Blob([wavBuffer], { type: 'audio/wav' });
    return {
      base64: arrayBufferToBase64(wavBuffer),
      sizeBytes: wavBuffer.byteLength,
      optimized: true,
      previewBlob,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}
