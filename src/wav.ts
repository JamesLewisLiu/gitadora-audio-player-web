import type { Pcm } from './audio.ts';

export function waveHeader(pcm: Pcm): Uint8Array<ArrayBuffer> {
  const header = new Uint8Array(44), data = new DataView(header.buffer), text = new TextEncoder();
  header.set(text.encode('RIFF'), 0); header.set(text.encode('WAVEfmt '), 8); header.set(text.encode('data'), 36);
  data.setUint32(4, pcm.samples.byteLength + 36, true);
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, pcm.channels, true);
  data.setUint32(24, pcm.rate, true);
  data.setUint32(28, pcm.rate * pcm.channels * 2, true);
  data.setUint16(32, pcm.channels * 2, true);
  data.setUint16(34, 16, true);
  data.setUint32(40, pcm.samples.byteLength, true);
  return header;
}

export function waveBlob(pcm: Pcm): Blob {
  return new Blob([waveHeader(pcm), pcm.samples], { type: 'audio/wav' });
}
