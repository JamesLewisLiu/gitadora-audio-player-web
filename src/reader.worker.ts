import { Bank, chartLabel, decodeBgm, parseCharts, renderMix } from './audio.ts';
import type { Pcm } from './audio.ts';
import { collectDirectory } from './directory.ts';
import { PlayerError, read } from './files.ts';
import type { Asset } from './files.ts';
import { canMix, catalog, chartMix, tracksFor } from './library.ts';
import type { Song, Tracks } from './library.ts';
import { collectOnline } from './online.ts';
import type { Command, Query, Reply, Results } from './protocol.ts';

const scope = self as unknown as DedicatedWorkerGlobalScope;
let songs = new Map<string, Song>();
let selected: { song: string; data: Promise<Tracks> } | undefined;
let sampleBank: { asset: Asset; bank: Bank } | undefined;
let sheet: { asset: Asset; charts: ReturnType<typeof parseCharts>['charts'] } | undefined;

function getTracks(song: string) {
  if (selected?.song === song) return selected.data;
  const item = songs.get(song);
  if (!item) throw new PlayerError('noTracks');
  sampleBank = undefined;
  sheet = undefined;
  const data = tracksFor(item);
  selected = { song, data };
  data.catch(() => { if (selected?.data === data) selected = undefined; });
  return data;
}

async function getBank(asset: Asset) {
  if (sampleBank?.asset === asset) return sampleBank.bank;
  const bank = new Bank(await read(asset));
  sampleBank = { asset, bank };
  return bank;
}

async function getCharts(asset: Asset) {
  if (sheet?.asset === asset) return sheet.charts;
  const { charts } = parseCharts(await read(asset));
  sheet = { asset, charts };
  return charts;
}

function peaks(pcm: Pcm) {
  const width = 1200, frames = pcm.samples.length / pcm.channels;
  const points = new Float32Array(width * 2);
  for (let x = 0; x < width; x++) {
    let min = 0, max = 0;
    for (let i = Math.floor(x * frames / width) * pcm.channels, end = Math.floor((x + 1) * frames / width) * pcm.channels;
      i < end; i++) {
      const sample = pcm.samples[i];
      if (sample < min) min = sample;
      if (sample > max) max = sample;
    }
    points[x * 2] = min / 32768;
    points[x * 2 + 1] = max / 32768;
  }
  return points;
}

async function handle(command: Command): Promise<Results[keyof Results]> {
  if (command.name === 'open') {
    const list = 'url' in command ? await catalog(...await collectOnline(command.url))
      : 'handle' in command ? await catalog(await collectDirectory(command.handle), true)
      : await catalog(command.files, command.directory);
    songs = new Map(list.map(song => [song.key, song]));
    selected = sampleBank = sheet = undefined;
    return list.map(({ key, code, title, category }) => ({ key, code, title, category }));
  }
  const tracks = await getTracks(command.song);
  if (command.name === 'tracks') {
    return tracks.items.map(({ key, title, kind, asset, parts }) => ({
      key, title, kind, location: asset.name === asset.file.name ? asset.name : asset.file.name + ' › ' + asset.name,
      guitar: parts?.some(part => part !== 0) ?? false
    }));
  }
  const track = tracks.items[command.track];
  if (!track) throw new PlayerError('noTracks');
  if (command.name === 'options') {
    if (track.kind === 'va3') {
      return (await getBank(track.asset)).samples.map((sample, key) => ({ key, playable: true, guitar: false,
        label: sample.id.toString(16).toUpperCase().padStart(4, '0') + (sample.name ? '  ' + sample.name : '') }));
    }
    if (track.kind === 'sq3') {
      return (await getCharts(track.asset)).map(chart => {
        const [mode, parts] = chartMix[chart.part];
        return { key: chart.index, label: chartLabel(chart), notes: chart.notes.length, guitar: chart.part !== 0,
          playable: canMix(tracks, mode, parts) };
      });
    }
    return [];
  }
  if (track.parts) {
    const result = await renderMix(tracks, track.asset, track.parts, undefined, command.effect, command.wrong);
    return { ...result, peaks: peaks(result.pcm) };
  }
  if (track.kind === 'sq3') {
    const chart = (await getCharts(track.asset)).find(item => item.index === command.option);
    if (!chart) throw new PlayerError('invalidChart');
    const [mode, parts] = chartMix[chart.part];
    const asset = tracks.backing.get(mode);
    if (!asset || !canMix(tracks, mode, parts)) throw new PlayerError('missingParts');
    const result = await renderMix(tracks, asset, parts, chart, command.effect, command.wrong);
    return { ...result, peaks: peaks(result.pcm) };
  }
  let pcm: Pcm;
  if (track.kind === 'va3') {
    const bank = await getBank(track.asset), sample = bank.samples[command.option ?? -1];
    if (!sample) throw new PlayerError('noSamples');
    pcm = bank.decode(sample);
  } else {
    pcm = decodeBgm(await read(track.asset));
  }
  return { pcm, peaks: peaks(pcm) };
}

scope.onmessage = async ({ data: { id, command } }: MessageEvent<Query>) => {
  try {
    const result = await handle(command);
    const transfer = 'pcm' in result ? [result.pcm.samples.buffer, result.peaks.buffer] : [];
    scope.postMessage({ id, result } satisfies Reply, transfer);
  } catch (error) {
    scope.postMessage({ id, error: error instanceof PlayerError ? error.code : 'readError' } satisfies Reply);
  }
};
