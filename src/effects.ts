export const modernEffects = ['off', 'chorus', 'delay', 'reverb', 'autoWah'] as const;
export const gfdmEffects = ['gfChorus', 'gfDelay', 'gfShortReverb', 'gfLongReverb', 'gfBoost'] as const;
export type GfdmEffect = typeof gfdmEffects[number];
export type Effect = typeof modernEffects[number] | GfdmEffect;
export const isGfdmEffect = (effect: Effect): effect is GfdmEffect => effect.startsWith('gf');
export const effectNames: Record<Effect, string> = {
  off: 'Off', chorus: 'Chorus', delay: 'Delay', reverb: 'Reverb', autoWah: 'Auto Wah',
  gfChorus: 'CHORUS', gfDelay: 'DELAY', gfShortReverb: 'REVERB 1',
  gfLongReverb: 'REVERB 2', gfBoost: 'GAIN UP'
};
export type Tempo = { tick: number; division: number; period: number };
const nativeRate = 48000;
const f = Math.fround;
const gain = (level: number) => f(f(level / 127) ** 2);
const dry = [1, gain(108), gain(106), gain(106), gain(76)];
const wet = [0, gain(90), gain(110), gain(110), gain(100)];
const tapBytes = [41400, 56472, 60392, 76384, 25480, 50952, 63752, 70872];
const weights = [0.2799, 0.1042, 0.2813, 0.4012, 0.0707, -0.2748, 0.1060, 0.4311].map(f);
const wahFrequencies = [1999, 1988, 1954, 1899, 1824, 1733, 1630, 1517, 1400, 1283, 1171, 1067, 976, 901, 846, 811,
  800, 811, 845, 900, 974, 1065, 1168, 1281, 1400, 1516, 1629, 1733, 1824, 1898, 1954, 1988];

class WahFilter {
  b0 = 0; b1 = 0; a1 = 0; a2 = 0;
  x1 = 0; x2 = 0; y1 = 0; y2 = 0;

  configure(frequency: number, rate: number) {
    const warped = f(Math.tan(f(f(frequency * f(3.14)) / rate)) / 6.28000020980835);
    const p = f(f(warped * f(39.438404)) * warped), q = f(f(warped * f(6.28)) / 3);
    const norm = f(f(q + 1) + p);
    this.b0 = f(p / norm);
    this.b1 = f(f(2 * p) / norm);
    this.a1 = f(f(f(2 * p) - 2) / norm);
    this.a2 = f(f(f(1 - q) + p) / norm);
  }

  process(input: number) {
    let output = f(f(f(f(this.b0 * input) + f(this.b1 * this.x1)) + f(this.b0 * this.x2)) - f(this.a1 * this.y1));
    output = f(output - f(this.a2 * this.y2));
    if (Math.abs(output) < 1) output = 0;
    this.x2 = this.x1; this.x1 = input;
    this.y2 = this.y1; this.y1 = output;
    return output;
  }
}

export function applyEffect(mix: Float32Array, guitar: Float32Array, effect: Exclude<Effect, 'off' | GfdmEffect>, rate: number, tempos: Tempo[]) {
  const scale = (frame: number) => Math.trunc(frame * rate / nativeRate);
  const length = effect === 'chorus' ? 786432 : effect === 'delay' ? 393216 : 768000;
  const ringFrames = effect === 'autoWah' ? 0 : scale(length / 8);
  const history = new Float32Array(ringFrames * 2);
  const reverb = tapBytes.map(bytes => scale(bytes / 8));
  const first = new WahFilter(), second = new WahFilter();
  const feedback = gain(effect === 'chorus' ? 80 : effect === 'delay' ? 50 : 75);
  const level = gain(effect === 'chorus' ? 110 : effect === 'delay' ? 90 : 120);
  const dryGain = dry[modernEffects.indexOf(effect)], wetGain = wet[modernEffects.indexOf(effect)];
  let ring = 0, echoTap = 0, phase = 0, phaseStep = effect === 'chorus' ? 1.5 / rate : 0, countdown = 0;
  const points = tempos.map(tempo => ({ frame: Math.floor(tempo.tick * rate / tempo.division),
    bpm: 60000000 / tempo.period })).sort((a, b) => a.frame - b.frame);
  function setTempo(bpm: number) {
    let beats = bpm / 60;
    if (effect === 'delay') {
      while (beats < 1) beats *= 2;
      const bytes = (Math.trunc(Math.trunc(beats * nativeRate) / 3) * 4) & ~15;
      echoTap = Math.max(1, scale(bytes / 8) % ringFrames);
    } else if (effect === 'autoWah') {
      while (beats > 4.2) beats *= 0.5;
      while (beats < 1.4) beats *= 2;
      phaseStep = (4 / 3) * beats / rate;
      countdown = 0;
    }
  }
  const triangle = () => {
    const step = Math.trunc(phase * 1024);
    return Math.min(step, 1024 - step) / 512;
  };
  const advance = () => { phase += phaseStep; if (phase >= 1) phase--; };
  const tap = (delay: number, channel: number) => history[((ring - delay + ringFrames) % ringFrames) * 2 + channel];
  setTempo(120);
  for (let frame = 0, index = 0; frame < guitar.length / 2; frame++) {
    while (index < points.length && points[index].frame === frame) setTempo(points[index++].bpm);
    const p = frame * 2, left = guitar[p], right = guitar[p + 1];
    let leftWet = 0, rightWet = 0;
    if (effect === 'autoWah') {
      if (countdown-- === 0) {
        const frequency = Math.min(1800, wahFrequencies[Math.trunc(triangle() * 31)]);
        first.configure(frequency, rate);
        second.configure(frequency, rate);
        countdown = Math.max(0, scale(64) - 1);
      }
      leftWet = first.process(left);
      rightWet = second.process(right);
      advance();
    } else {
      if (effect === 'reverb') {
        for (let i = 3; i >= 0; i--) {
          leftWet = f(leftWet + f(weights[i] * tap(reverb[i], 0)));
          rightWet = f(rightWet + f(weights[i + 4] * tap(reverb[i + 4], 1)));
        }
      } else {
        let delay = echoTap;
        if (effect === 'chorus') {
          delay = scale(20 + ((Math.trunc(triangle() * 30) * 4) & ~15) / 8);
          advance();
        }
        leftWet = tap(delay, 0);
        rightWet = tap(delay, 1);
      }
      history[ring * 2] = left + f(leftWet * feedback);
      history[ring * 2 + 1] = right + f(rightWet * feedback);
      if (++ring === ringFrames) ring = 0;
    }
    mix[p] += f(f(dryGain * left) + f(wetGain * f(leftWet * level)));
    mix[p + 1] += f(f(dryGain * right) + f(wetGain * f(rightWet * level)));
  }
}
