import test from 'node:test';
import assert from 'node:assert/strict';
import { Bank, chartLabel, decodeBgm, parseCharts, renderMix } from '../src/audio.ts';
import { collectDirectory } from '../src/directory.ts';
import { gfdmEffects } from '../src/effects.ts';
import { isPlaceholder, loose, members, read } from '../src/files.ts';
import { delayAt, GfdmVoiceEffect } from '../src/gfdm-effects.ts';
import { catalog, tracksFor } from '../src/library.ts';
import { languages, translate } from '../src/i18n.ts';
import { waveHeader } from '../src/wav.ts';
import { bank, bgm, input, packageFiles, sq3 } from './fixtures.ts';

test('BMP ADPCM keeps mono history and separate stereo history', () => {
  for (const [channels, expected] of [[1, [96, 256, 480, 768]], [2, [96, 160, 320, 448]]] as const) {
    const fixture = bgm(channels, 2);
    fixture.set([0x12, 0x34], 32);
    const pcm = decodeBgm(fixture);
    assert.deepEqual([...pcm.samples], expected);
    assert.equal(pcm.rate, 8000);
    const wav = waveHeader(pcm), view = new DataView(wav.buffer);
    assert.equal(new TextDecoder().decode(wav.slice(0, 4)), 'RIFF');
    assert.equal(view.getUint16(22, true), channels);
    assert.equal(view.getUint32(40, true), 8);
  }
  assert.throws(() => decodeBgm(new Uint8Array(32)), { message: 'invalidBgm' });
});

test('GFDM feedback preserves SQ3 note duration when a later note overlaps', async () => {
  const music = bgm();
  for (let i = 32; i < music.length; i += 2) { music[i] = 0x88; music[i + 1] = 0; }
  const backing = loose(input('backing.bin', music));
  const voice = bank();
  voice[112] = 32;
  const sample = loose(input('voice.va3', voice));
  const chart = loose(input('notes.sq3', sq3([{ part: 1, level: 4, ticks: [10], duration: 25 }])));
  const tracks = { items: [], banks: new Map([['g' as const, sample]]), charts: new Map([['g' as const, chart]]), backing: new Map() };
  const original = await renderMix(tracks, backing, [1], undefined, 'gfChorus', 0);
  const [hold] = parseCharts(await read(chart)).charts;
  const withLaterMutedPick = { ...hold, notes: [...hold.notes, { ...hold.notes[0], tick: 15, volume: 0 }] };
  const withEffect = await renderMix(tracks, backing, [1], withLaterMutedPick, 'gfChorus', 0);
  const end = (hold.notes[0].tick + hold.notes[0].duration) * 16;
  assert.deepEqual(withEffect.pcm.samples.slice(0, end), original.pcm.samples.slice(0, end));
});

test('GFDM feedback uses the selected taps and clears the history at each trigger', () => {
  for (const [effect, frame, expected] of [['gfDelay', 12000, 6000], ['gfShortReverb', 1248, 4200],
    ['gfLongReverb', 5760, 3400]] as const) {
    const voice = new GfdmVoiceEffect(effect, 48000);
    voice.beginNote(2, 250);
    for (let i = 0; i < frame; i++) {
      voice.process(i === 0 ? 10000 : 0, 0);
      voice.process(0, 1);
      voice.advance();
    }
    assert.equal(voice.process(0, 0), expected);
    assert.equal(voice.process(0, 1), 0);
    voice.beginNote(2, 250);
    assert.equal(voice.process(0, 0), 0);
  }
  assert.equal(delayAt(2, [{ tick: 300, division: 300, period: 800000 }]), 400);
  assert.equal(delayAt(0.5, [{ tick: 300, division: 300, period: 800000 }]), 250);
});

test('all five GFDM modes render distinct string audio and leave a drums-only render unchanged', async () => {
  const music = bgm();
  for (let i = 32; i < music.length; i += 2) { music[i] = 0x88; music[i + 1] = 0; }
  const voice = bank();
  voice[112] = 48;
  const sample = loose(input('voice.va3', voice)), backing = loose(input('backing.bin', music));
  const tracks = { items: [], banks: new Map([['g' as const, sample], ['d' as const, sample]]),
    charts: new Map([
      ['g' as const, loose(input('guitar.sq3', sq3([{ part: 2, level: 4, ticks: [5], duration: 80 }])))],
      ['d' as const, loose(input('drum.sq3', sq3([{ part: 0, level: 4, ticks: [5] }])))]
    ]), backing: new Map() };
  const strings = await renderMix(tracks, backing, [2], undefined, 'off', 100);
  const drums = await renderMix(tracks, backing, [0], undefined, 'off', 0);
  const output = new Set([Buffer.from(strings.pcm.samples.buffer).toString('base64')]);
  for (const effect of gfdmEffects) {
    const processed = await renderMix(tracks, backing, [2], undefined, effect, 100);
    assert.deepEqual(processed.stats, strings.stats);
    output.add(Buffer.from(processed.pcm.samples.buffer).toString('base64'));
    assert.deepEqual(await renderMix(tracks, backing, [0], undefined, effect, 0), drums);
  }
  assert.equal(output.size, gfdmEffects.length + 1);
});

test('directory indexes local IFS members and resolves the split chart before mixing', async () => {
  const files = packageFiles();
  const placeholder = new Uint8Array(1024);
  new DataView(placeholder.buffer).setBigUint64(0, 0x3249085723890457n);
  const stub = input('contents/data/ifs_pack/d000/m0088_seq.ifs', placeholder);
  assert.equal(await isPlaceholder(stub), true);
  const songs = await catalog([...files, stub], true);
  assert.deepEqual(songs.map(song => song.code), ['0042']);
  assert.equal(songs[0].title, '音色 & 소리');
  assert.deepEqual((await members(files[2])).map(asset => asset.name), ['g0042.sq3']);
  const tracks = await tracksFor(songs[0]);
  assert.equal(tracks.charts.get('g')?.file.name, 'm0042_seq-p0.ifs');
  assert.equal(tracks.banks.get('g')?.file.name, 'm0042_seq.ifs');
  const backing = tracks.backing.get('___k')!;
  const dry = await renderMix(tracks, backing, [0, 1, 2], undefined, 'off', 0);
  assert.deepEqual(dry.stats, { charts: [{ label: 'MAS-D', notes: 1 }, { label: 'MAS-G', notes: 3 },
    { label: 'EXT-B', notes: 1 }], hits: 5, missing: 0 });
  const wet = await renderMix(tracks, backing, [0, 1, 2], undefined, 'chorus', 100);
  assert.equal(wet.stats.wrong, 4);
  assert.notDeepEqual(wet.pcm.samples, dry.pcm.samples);
  const partial = await renderMix(tracks, backing, [0, 1, 2], undefined, 'off', 50);
  assert.deepEqual(await renderMix(tracks, backing, [0, 1, 2], undefined, 'off', 50), partial);
  for (const effect of ['delay', 'reverb', 'autoWah'] as const) {
    const processed = await renderMix(tracks, backing, [0, 1, 2], undefined, effect, 0);
    assert.notDeepEqual(processed.pcm.samples, dry.pcm.samples);
  }
});

test('single files expose samples or charts while malformed files get typed errors', async () => {
  const files = [input('tone.va3', bank()), input('g0042.sq3', sq3([{ part: 1, level: 4, ticks: [120] }]))];
  const songs = await catalog(files, false);
  const tracks = await tracksFor(songs[0]);
  assert.equal(chartLabel(parseCharts(await read(tracks.items[0].asset)).charts[0]), 'MAS-G');
  assert.equal(tracks.backing.size, 0);
  const tone = new Bank(await read((await tracksFor(songs[1])).items[0].asset));
  assert.equal(tone.find(0xfff0), tone.samples[0]);
  assert.equal(tone.decode(tone.samples[0]).samples.length, 4096);
  await assert.rejects(members(input('bad.ifs', new Uint8Array(20))), { message: 'invalidIfs' });
  await assert.rejects(catalog([], true), { message: 'noFiles' });
  assert.throws(() => parseCharts(new Uint8Array(32)), { message: 'invalidChart' });
});

test('directory authorization opens the game catalog without reading unrelated files', async () => {
  function directory(name: string, children: Record<string, FileSystemHandle>): FileSystemDirectoryHandle {
    return {
      name, kind: 'directory',
      async getDirectoryHandle(entry: string) {
        if (children[entry]?.kind === 'directory') return children[entry];
        throw new DOMException('Missing test directory', 'NotFoundError');
      },
      async *entries() { yield* Object.entries(children); }
    } as FileSystemDirectoryHandle;
  }
  const [bgm, seq, split, titles] = packageFiles();
  const reads: string[] = [];
  const handle = (file: typeof bgm) => ({
    kind: 'file', name: file.name,
    async getFile() { reads.push(file.name); return file.blob; }
  } as FileSystemFileHandle);
  const unrelated = handle(input('unrelated.bin', new Uint8Array(16)));
  const folders = directory('game', { contents: directory('contents', {
    data: directory('data', {
      ifs_pack: directory('ifs_pack', { d000: directory('d000', { [bgm.name]: handle(bgm),
        [seq.name]: handle(seq), [split.name]: handle(split), [unrelated.name]: unrelated }) }),
      product: directory('product', { xml: directory('xml', { [titles.name]: handle(titles) }) }),
      [unrelated.name]: unrelated
    })
  }) });
  const files = await collectDirectory(folders);
  const songs = await catalog(files, true);
  assert.equal(songs[0].title, '音色 & 소리');
  assert.deepEqual(reads.sort(), [bgm.name, seq.name, split.name, titles.name].sort());
});

test('all five localized choices are in the requested order', () => {
  assert.deepEqual(languages.map(([key]) => key), ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant']);
  assert.deepEqual(languages.map(([key]) => translate(key, 'play')), ['再生', 'Play', '재생', '播放', '播放']);
});
