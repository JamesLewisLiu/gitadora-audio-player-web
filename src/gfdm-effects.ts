import type { GfdmEffect, Tempo } from './effects.ts';

const f = Math.fround;
const clip = (sample: number) => Math.max(-32768, Math.min(32767, sample));

export function boostGain(gain: number) {
  const level = f(f(gain) * 127);
  const boosted = level < 30 ? f(f(1.70) * level) : level < 60
    ? f(51 + f(f(1.55) * (level - 30))) : f(97 + f(f(1.40) * (level - 60)));
  return f(Math.min(127, boosted) / 127);
}

export function delayAt(time: number, tempos: Tempo[]) {
  for (let i = tempos.length - 1; i >= 0; i--) {
    const tempo = tempos[i];
    if (tempo.tick / tempo.division <= time) return tempo.period > 2000000 ? 250 : Math.min(999, Math.floor(tempo.period / 2000));
  }
  return 250;
}

// The GFDM feedback history belongs to a single note. Tap sizes originate at 48 kHz.
export class GfdmVoiceEffect {
  private readonly taps: number[];
  private readonly levels: number[];
  private history = new Int16Array(0);
  private frames = 0;
  private position = 0;
  private channels = 0;
  private delay = 0;
  private chorusDepth = 0;
  private phase = 0;
  private phaseStep = 0;

  constructor(private readonly effect: Exclude<GfdmEffect, 'gfBoost'>, private readonly rate: number) {
    const short = effect === 'gfShortReverb', long = effect === 'gfLongReverb';
    const taps = short ? [2880, 2112, 1536, 1248] : long ? [23040, 17280, 11520, 5760] : [];
    this.taps = taps.map(tap => Math.floor(tap * rate / 48000));
    this.levels = short ? [42, 45, 40, 42] : [22, 26, 24, 34];
  }

  beginNote(channels: number, delayMilliseconds: number) {
    this.channels = channels;
    this.position = this.phase = 0;
    let tail: number;
    if (this.effect === 'gfChorus') {
      this.delay = Math.floor(this.rate / 100);
      const maximum = Math.floor(this.rate * 25 / 1000);
      this.chorusDepth = maximum - this.delay;
      this.phaseStep = Math.floor(f(0.01152) / 10 * 16777216 * 48000 / this.rate);
      this.frames = 4 * maximum;
      tail = 2 * this.frames;
    } else if (this.effect === 'gfDelay') {
      this.delay = Math.max(1, Math.floor(this.rate * delayMilliseconds / 1000));
      this.frames = 2 * this.delay;
      tail = 6 * this.delay;
    } else {
      this.frames = 4 * this.taps[0];
      tail = 3 * this.taps[0];
    }
    const count = this.frames * channels;
    if (this.history.length < count) this.history = new Int16Array(count);
    else this.history.fill(0, 0, count);
    return tail;
  }

  private read(offset: number, channel: number) {
    const frame = (this.position - offset + this.frames) % this.frames;
    return this.history[frame * this.channels + channel];
  }

  process(input: number, channel: number) {
    const dry = Math.trunc(input);
    let output = dry, feedback = dry;
    if (this.taps.length) {
      for (let i = 0; i < this.taps.length; i++) {
        const tap = Math.trunc(this.read(this.taps[i], channel) * this.levels[i] / 100);
        feedback = clip(dry + tap);
        output = clip(output + tap);
      }
    } else {
      let offset = this.delay, gain = 60;
      if (this.effect === 'gfChorus') {
        const cycle = this.phase / 4294967296;
        const triangle = cycle < 0.25 ? 4 * cycle : cycle < 0.75 ? 2 - 4 * cycle : 4 * cycle - 4;
        offset += Math.trunc(triangle * this.chorusDepth);
        gain = 50;
      }
      output = feedback = clip(dry + Math.trunc(this.read(offset, channel) * gain / 100));
    }
    this.history[this.position * this.channels + channel] = feedback;
    return output;
  }

  advance() {
    if (++this.position === this.frames) this.position = 0;
    this.phase = (this.phase + this.phaseStep) >>> 0;
  }
}
