import { has, PlayerError, read, view } from './files.ts';
import type { Asset } from './files.ts';
import { applyEffect, isGfdmEffect } from './effects.ts';
import type { Effect, Tempo } from './effects.ts';
import { boostGain, delayAt, GfdmVoiceEffect } from './gfdm-effects.ts';
import { bankKey } from './library.ts';
import type { BankKey, Part, Tracks } from './library.ts';

export type Pcm = { samples: Int16Array<ArrayBuffer>; rate: number; channels: number };
export type MixStats = { charts: { label: string; notes: number }[]; hits: number; missing: number; wrong?: number };
type Note = { tick: number; id: number; duration: number; volume: number };
export type Chart = { index: number; part: Part; difficulty: number; division: number; notes: Note[] };
export const chartLabel = (chart: Chart) =>
  (['NOV', 'BSC', 'ADV', 'EXT', 'MAS'][chart.difficulty] ?? chart.difficulty) + '-' + 'DGB'[chart.part];
const roundEven = (x: number) => {
  const floor = Math.floor(x);
  return x - floor === 0.5 ? floor + (floor & 1) : Math.round(x);
};
const maxSamples = 48_000_000;
const validFormat = (rate: number, channels: number) =>
  rate >= 8000 && rate <= 192000 && (channels === 1 || channels === 2);
const steps = [256, 272, 304, 336, 368, 400, 448, 496, 544, 592, 656, 720, 800, 880, 960, 1056, 1168, 1280, 1408,
  1552, 1712, 1888, 2080, 2288, 2512, 2768, 3040, 3344, 3680, 4048, 4464, 4912, 5392, 5936, 6528, 7184,
  7904, 8704, 9568, 10528, 11584, 12736, 14016, 15408, 16960, 18656, 20512, 22576, 24832];
const adjustments = [-1, -1, -1, -1, 2, 4, 6, 8];
const delta = steps.flatMap(step => Array.from({ length: 16 }, (_, nibble) =>
  ((step >> 3) + ((nibble & 1) ? step >> 2 : 0) + ((nibble & 2) ? step >> 1 : 0) + ((nibble & 4) ? step : 0)) *
  ((nibble & 8) ? -1 : 1)));
const index = steps.flatMap((_, step) => adjustments.map(change => Math.max(0, Math.min(48, step + change))));

export function decodeAdpcm(bytes: Uint8Array, offset: number, size: number, rate: number, channels: number): Pcm {
  if (offset < 0 || size <= 0 || size > bytes.length - offset || !validFormat(rate, channels))
    throw new PlayerError('invalidAudio');
  if (size * 2 > maxSamples) throw new PlayerError('range');
  const samples = new Int16Array(size * 2), mono = channels === 1;
  let left = 0, right = 0, leftStep = 0, rightStep = 0;
  for (let i = 0; i < size; i++) {
    const packed = bytes[offset + i], high = packed >> 4, low = packed & 15;
    left = Math.max(-32767, Math.min(32767, left + delta[leftStep * 16 + high]));
    leftStep = index[leftStep * 8 + (high & 7)];
    samples[i * 2] = left;
    if (mono) {
      left = Math.max(-32767, Math.min(32767, left + delta[leftStep * 16 + low]));
      leftStep = index[leftStep * 8 + (low & 7)];
      samples[i * 2 + 1] = left;
    } else {
      right = Math.max(-32767, Math.min(32767, right + delta[rightStep * 16 + low]));
      rightStep = index[rightStep * 8 + (low & 7)];
      samples[i * 2 + 1] = right;
    }
  }
  return { samples, rate, channels };
}

export function decodeBgm(bytes: Uint8Array): Pcm {
  const data = view(bytes);
  if (bytes.length < 32 || !has(bytes, 0, 'BMP') || data.getUint16(18, true) !== 16)
    throw new PlayerError('invalidBgm');
  return decodeAdpcm(bytes, 32, data.getInt32(4), data.getInt32(20), data.getUint16(16, true));
}

type Sample = { id: number; name: string; offset: number; size: number; rate: number; channels: number; volume: number; pan: number };
const sjis = new TextDecoder('shift_jis');
export class Bank {
  readonly samples: Sample[] = [];
  private readonly byId = new Map<number, Sample>();

  constructor(private readonly bytes: Uint8Array) {
    const data = view(bytes);
    if (bytes.length < 84 || !has(bytes, 0, 'VA3W') || !(has(bytes, 64, 'GDXH') || has(bytes, 64, 'GDXG')))
      throw new PlayerError('invalidBank');
    const count = data.getInt32(8, true), table = data.getInt32(20, true), payload = data.getInt32(24, true);
    if (count < 1 || table < 84 || table + 64 * count > payload || payload > bytes.length)
      throw new PlayerError('invalidBank');
    for (let i = 0; i < count; i++) {
      const p = table + i * 64, offset = payload + data.getInt32(p, true);
      let size = data.getInt32(p + 4, true);
      if (i === count - 1 && offset >= payload && offset < bytes.length &&
        offset + size > bytes.length && offset + size <= bytes.length + 16) size = bytes.length - offset;
      const rate = data.getInt32(p + 12, true), channels = data.getUint16(p + 8, true);
      if (offset < payload || size <= 0 || size > bytes.length - offset || data.getUint16(p + 10, true) !== 16
        || !validFormat(rate, channels)) continue;
      const id = data.getUint16(p + 26, true), nameBytes = bytes.subarray(p + 32, p + 64);
      const end = nameBytes.indexOf(0), name = sjis.decode(end < 0 ? nameBytes : nameBytes.subarray(0, end)).trim();
      const sample = { id, name, offset, size, rate, channels, volume: Math.min(127, bytes[p + 24]), pan: Math.min(127, bytes[p + 25]) };
      this.samples.push(sample);
      if (!this.byId.has(id)) this.byId.set(id, sample);
    }
  }

  find(id: number): Sample | undefined {
    return this.byId.get(id) ?? (id >= 0xfff0 && id <= 0xfff2 && this.bytes.length >= 86 && has(this.bytes, 64, 'GDXG')
      ? this.byId.get(view(this.bytes).getUint16(80 + (id - 0xfff0) * 2, true)) : undefined);
  }

  decode(sample: Sample) {
    return decodeAdpcm(this.bytes, sample.offset, sample.size, sample.rate, sample.channels);
  }
}

export function parseCharts(bytes: Uint8Array): { charts: Chart[]; tempos: Tempo[] } {
  if (bytes.length < 32 || !has(bytes, 0, 'SEQP')) throw new PlayerError('invalidChart');
  const data = view(bytes);
  let p = data.getInt32(16, true);
  const count = data.getUint32(24, true), charts: Chart[] = [], tempos: Tempo[] = [];
  if (p < 32 || p > bytes.length || count > Math.trunc((bytes.length - p) / 48)) throw new PlayerError('invalidChart');
  for (let i = 0; i < count; i++) {
    if (p > bytes.length - 8) throw new PlayerError('invalidChart');
    const length = data.getInt32(p, true), offset = data.getInt32(p + 4, true) || 16, start = p + offset;
    if (offset < 16 || length - 32 < offset || length > bytes.length - p || !has(bytes, start, 'SQ3T'))
      throw new PlayerError('invalidChart');
    const header = data.getInt32(start + 12, true), events = data.getInt32(start + 16, true),
      division = data.getUint16(start + 24, true), stride = data.getInt32(start + 28, true);
    if (header < 32 || stride < 56 || events < 0 || events > Math.floor((length - offset - header) / stride))
      throw new PlayerError('invalidChart');
    const part = bytes[start + 23], kind = bytes[start + 21], difficulty = bytes[start + 22];
    if (kind === 0 && part <= 2 && division) {
      const notes: Note[] = [];
      for (let j = 0, pos = start + header; j < events; j++, pos += stride) {
        if (bytes[pos + 4] === 0x10) notes.push({ tick: data.getUint32(pos, true), id: data.getUint32(pos + 32, true),
          duration: data.getUint32(pos + 36, true), volume: bytes[pos + 45] });
      }
      if (notes.length) charts.push({ index: i, part: part as Part, difficulty, division, notes });
    } else if (kind === 1 && division) {
      for (let j = 0, pos = start + header; j < events; j++, pos += stride) {
        if (data.getUint32(pos + 4, true) !== 1) continue;
        const period = data.getUint32(pos + 52, true);
        if (period >= 1000) tempos.push({ tick: data.getUint32(pos, true), division, period });
      }
    }
    p += length;
  }
  return { charts, tempos };
}

// Preserve the seeded subtractive sequence used for missed picks by the desktop player.
function pickRoll(seed: number) {
  const max = 2147483647, table = new Int32Array(56);
  let previous = 161803398 - Math.abs(seed), next = 1;
  table[55] = previous;
  for (let i = 1; i < 55; i++) {
    const slot = (21 * i) % 55;
    table[slot] = next;
    next = previous - next;
    if (next < 0) next += max;
    previous = table[slot];
  }
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 1; i < 56; i++) {
      let value = table[i] - table[1 + (i + 30) % 55];
      if (value < 0) value += max;
      table[i] = value;
    }
  }
  let first = 0, second = 21;
  return () => {
    if (++first >= 56) first = 1;
    if (++second >= 56) second = 1;
    let value = table[first] - table[second];
    if (value === max) value--;
    if (value < 0) value += max;
    table[first] = value;
    return Math.floor(value / max * 100);
  };
}

function resample(pcm: Pcm, rate: number, speed: number): Float32Array {
  if (pcm.rate === rate && speed === 1) return Float32Array.from(pcm.samples);
  const length = pcm.samples.length / pcm.channels, ratio = pcm.rate * speed / rate;
  const frames = roundEven(length * rate / (pcm.rate * speed));
  if (frames * pcm.channels > maxSamples) throw new PlayerError('range');
  const output = new Float32Array(frames * pcm.channels);
  for (let i = 0; i < frames; i++) {
    const position = i * ratio;
    const from = Math.min(length - 1, Math.trunc(position)), to = Math.min(length - 1, from + 1);
    for (let channel = 0; channel < pcm.channels; channel++) {
      const a = pcm.samples[from * pcm.channels + channel], b = pcm.samples[to * pcm.channels + channel];
      output[i * pcm.channels + channel] = a + (b - a) * (position - from);
    }
  }
  return output;
}

function mixGfdmVoice(bus: Float32Array, destination: number, frames: number, count: number, source: Float32Array,
  channels: number, left: number, right: number, voice: GfdmVoiceEffect, dryFade: number, tailFade: number) {
  const rightChannel = channels - 1;
  for (let i = 0; i < frames; i++, destination += 2) {
    const release = i < count ? (dryFade ? Math.min(1, (count - i) / dryFade) : 1) : 0;
    const offset = i * channels;
    const l = voice.process(release ? source[offset] * release : 0, 0);
    const r = rightChannel ? voice.process(release ? source[offset + rightChannel] * release : 0, rightChannel) : l;
    voice.advance();
    const tailRelease = tailFade ? Math.min(1, (frames - i) / tailFade) : 1;
    bus[destination] += Math.fround(l * left * tailRelease);
    bus[destination + 1] += Math.fround(r * right * tailRelease);
  }
}

export async function renderMix(tracks: Tracks, backing: Asset, parts: Part[], selected: Chart | undefined,
  effect: Effect, wrong: number): Promise<{ pcm: Pcm; stats: MixStats }> {
  const { samples, rate, channels } = decodeBgm(await read(backing)), frames = samples.length / channels;
  if (frames * 2 > maxSamples) throw new PlayerError('range');
  const mix = new Float32Array(frames * 2);
  for (let i = 0; i < frames; i++) {
    mix[2 * i] = samples[i * channels]; mix[2 * i + 1] = samples[i * channels + channels - 1];
  }
  const banks = new Map<BankKey, Bank>(), charts = new Map<BankKey, ReturnType<typeof parseCharts>>();
  const guitarParts = parts.some(part => part !== 0);
  const modern = isGfdmEffect(effect) ? 'off' : effect;
  const guitar = modern !== 'off' && guitarParts ? new Float32Array(mix.length) : undefined;
  const cache = new Map<Sample, { normal?: Float32Array; wrong?: Float32Array }>();
  let cacheBytes = 0, defaults: Bank | undefined;
  const stats: MixStats = { charts: [], hits: 0, missing: 0 };
  let misses = 0;
  for (const part of parts) {
    const key = bankKey(part);
    if (!banks.has(key)) {
      const bank = tracks.banks.get(key), chart = tracks.charts.get(key);
      if (!bank || !chart) throw new PlayerError('missingParts');
      banks.set(key, new Bank(await read(bank)));
      charts.set(key, parseCharts(await read(chart)));
    }
    const chart = selected?.part === part ? selected :
      charts.get(key)!.charts.filter(item => item.part === part).sort((a, b) => b.difficulty - a.difficulty)[0];
    if (!chart) throw new PlayerError('missingParts');
    stats.charts.push({ label: chartLabel(chart), notes: chart.notes.length });
    const bank = banks.get(key)!, bus = part !== 0 && guitar ? guitar : mix;
    const roll = part !== 0 && wrong > 0 ? pickRoll(chart.notes.length * 397 ^ part * 31 ^ chart.difficulty) : undefined;
    const voice = part !== 0 && isGfdmEffect(effect) && effect !== 'gfBoost' ? new GfdmVoiceEffect(effect, rate) : undefined;
    const fade = Math.max(1, Math.floor(rate / 1000));
    const tempos = voice && effect === 'gfDelay' ? [...charts.get(key)!.tempos].sort((a, b) => a.tick / a.division - b.tick / b.division) : [];
    const notes = voice ? [...chart.notes].sort((a, b) => a.tick - b.tick) : chart.notes;
    for (const [index, note] of notes.entries()) {
      const frame = Math.floor(note.tick * rate / chart.division);
      if (frame >= frames) continue;
      let owner = bank, sample = owner.find(note.id);
      if (!sample && part === 0 && tracks.drumDefaults) {
        owner = defaults ??= new Bank(await read(tracks.drumDefaults));
        sample = owner.find(note.id);
      }
      if (!sample) { stats.missing++; continue; }
      const mispick = !!roll && roll() < wrong, variant = mispick ? 'wrong' : 'normal';
      const decoded = cache.get(sample) ?? {};
      let source = decoded[variant];
      if (!source) {
        source = resample(owner.decode(sample), rate, mispick ? 2 ** (-100 / 1200) : 1);
        if (cacheBytes + source.byteLength > 64 * 1024 * 1024) { cache.clear(); cacheBytes = 0; }
        if (source.byteLength <= 64 * 1024 * 1024) {
          const current = cache.get(sample) ?? {};
          current[variant] = source;
          cache.set(sample, current);
          cacheBytes += source.byteLength;
        }
      }
      const natural = source.length / sample.channels;
      let count = Math.min(natural, frames - frame);
      if (part !== 0 && note.duration) count = Math.min(count, mispick
        ? Math.floor(Math.floor(1000 * note.duration / chart.division) * rate / 1000)
        : Math.floor(note.duration * rate / chart.division));
      let gain = sample.volume * Math.min(note.volume, 127) / (127 * 127);
      if (part !== 0 && effect === 'gfBoost') gain = boostGain(gain);
      const left = Math.fround(gain * Math.min(1, (127 - sample.pan) / 63));
      const right = Math.fround(gain * Math.min(1, sample.pan / 64));
      if (voice) {
        if (count && gain) {
          const tail = voice.beginNote(sample.channels, effect === 'gfDelay' ? delayAt(note.tick / chart.division, tempos) : 0);
          const next = notes[index + 1];
          const retrigger = next ? Math.floor(next.tick * rate / chart.division) - frame : Infinity;
          // Preserve the SQ3 note duration and cut only the feedback tail on a new trigger.
          const voiceFrames = Math.max(count, Math.min(frames - frame, retrigger, count + tail));
          mixGfdmVoice(bus, frame * 2, voiceFrames, count, source, sample.channels, left, right, voice,
            count < natural ? fade : 0, voiceFrames > count && voiceFrames === retrigger ? fade : 0);
        }
      } else {
        for (let i = 0, destination = frame * 2; i < count; i++, destination += 2) {
          bus[destination] += Math.fround(source[i * sample.channels] * left);
          bus[destination + 1] += Math.fround(source[i * sample.channels + sample.channels - 1] * right);
        }
      }
      stats.hits++;
      if (mispick) misses++;
    }
  }
  if (!stats.hits) throw new PlayerError('noSamples');
  if (wrong > 0 && guitarParts) stats.wrong = misses;
  if (guitar && modern !== 'off') applyEffect(mix, guitar, modern, rate, charts.get('g')?.tempos ?? []);
  let peak = 32767;
  for (const sample of mix) peak = Math.max(peak, Math.abs(sample));
  const normalize = Math.fround(32767 / peak), output = new Int16Array(mix.length);
  for (let i = 0; i < mix.length; i++) output[i] = roundEven(Math.fround(mix[i] * normalize));
  return { pcm: { samples: output, rate, channels: 2 }, stats };
}
