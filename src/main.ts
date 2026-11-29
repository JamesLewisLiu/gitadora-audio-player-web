import './style.css';
import { waveBlob } from './wav.ts';
import { effectNames, gfdmEffects, modernEffects } from './effects.ts';
import type { Effect } from './effects.ts';
import { isLanguage, languages, translate } from './i18n.ts';
import type { Language, MessageKey } from './i18n.ts';
import { onlineFileName, onlineUrl } from './online-address.ts';
import type { Command, OpenCommand, Reply, Results, SongSummary, TrackOption, TrackSummary } from './protocol.ts';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const language = byId<HTMLSelectElement>('language'), effect = byId<HTMLSelectElement>('effect');
const search = byId<HTMLInputElement>('search'), mispick = byId<HTMLInputElement>('mispick');
const volume = byId<HTMLInputElement>('volume'), seek = byId<HTMLInputElement>('seek');
const songList = byId('song-list'), trackList = byId('track-list'), canvas = byId<HTMLCanvasElement>('waveform');
const variant = byId<HTMLSelectElement>('variant'), variantRow = byId('variant-row');
const play = byId<HTMLButtonElement>('play'), stop = byId<HTMLButtonElement>('stop'), save = byId<HTMLButtonElement>('export');
const pickerWindow = window as Window & {
  showDirectoryPicker?: (options: { mode: 'read' }) => Promise<FileSystemDirectoryHandle>;
};
const readOnlyPicker = window.isSecureContext && pickerWindow.showDirectoryPicker?.bind(window);

function initialLanguage(): Language {
  try {
    const saved = localStorage.getItem('locale');
    if (isLanguage(saved)) return saved;
  } catch { /* Local storage can be unavailable in private windows. */ }
  return 'ja';
}
let locale = initialLanguage();
const t = (key: MessageKey, value?: number) => translate(locale, key, value);
let songs: SongSummary[] = [], tracks: TrackSummary[] = [], options: TrackOption[] = [];
let song: SongSummary | undefined, track: TrackSummary | undefined, revision = 0;
let loading: 'scanning' | 'loadingTracks' | 'loadingOptions' | undefined;
let status: MessageKey | undefined, busy = false;
let onlineSource = false;

type Rendered = Results['render'] & { effect: Effect; wrong: number };
let current: Rendered | undefined, buffered: AudioBuffer | undefined;
let context: AudioContext | undefined, gain: GainNode | undefined, source: AudioBufferSourceNode | undefined;
let playing = false, paused = false, offset = 0, started = 0, seeking = false, animation = 0;

let worker: Worker | undefined, nextId = 0;
type Pending = { ok: (result: Results[keyof Results]) => void; fail: (reason: MessageKey) => void };
const pending = new Map<number, Pending>();
function resetWorker() {
  worker?.terminate();
  for (const item of pending.values()) item.fail('readError');
  pending.clear();
  worker = new Worker(new URL('./reader.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    const item = pending.get(data.id);
    if (!item) return;
    pending.delete(data.id);
    if ('error' in data) item.fail(data.error);
    else item.ok(data.result);
  };
  worker.onerror = () => {
    for (const item of pending.values()) item.fail('readError');
    pending.clear();
  };
}
function query<C extends Command>(command: C): Promise<Results[C['name']]> {
  return new Promise((resolve, reject) => {
    if (!worker) { reject('readError'); return; }
    const id = ++nextId;
    pending.set(id, { ok: result => resolve(result as Results[C['name']]), fail: reject });
    worker.postMessage({ id, command });
  });
}

const songName = (item: SongSummary) => item.category ? t(item.category) : item.title;
const trackName = (item: TrackSummary) => item.kind === 'mix' ? t(item.title as MessageKey) : item.title;
const chosen = () => options.find(item => String(item.key) === variant.value);
function canPlay() {
  return !loading && !!track && (track.kind === 'bin' || track.kind === 'mix' || !!chosen()?.playable);
}
function hasGuitar() {
  return canPlay() && (!!track?.guitar || !!chosen()?.guitar);
}
function updateButtons() {
  play.textContent = t(playing ? 'pause' : paused ? 'resume' : 'play');
  play.disabled = save.disabled = busy || !canPlay();
  effect.disabled = byId<HTMLFieldSetElement>('mispick-controls').disabled = busy || !hasGuitar();
  stop.disabled = !playing && !paused && offset === 0;
  seek.disabled = !current;
}
function updateStatus() {
  if (status) { byId('status').textContent = t(status); return; }
  if (current) {
    const { pcm, stats } = current;
    const parts = [new Intl.NumberFormat(locale).format(pcm.rate) + ' Hz', t(pcm.channels === 1 ? 'mono' : 'stereo')];
    if (current.effect !== 'off') parts.push(effectNames[current.effect]);
    if (stats) {
      parts.push(...stats.charts.map(chart => chart.label + ' · ' + t('notes', chart.notes)),
        t('hits', stats.hits), t('missing', stats.missing));
      if (stats.wrong !== undefined) parts.push(t('wrong', stats.wrong));
    } else if (track) parts.push(track.location);
    byId('status').textContent = parts.join(' · ');
    return;
  }
  byId('status').textContent = track ? track.location : '';
}

function button(content: string, className: string) {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = className;
  node.textContent = content;
  return node;
}
function span(text: string, className: string) {
  const node = document.createElement('span');
  node.className = className; node.textContent = text;
  return node;
}
function songLabel(item: SongSummary) {
  const label = span(songName(item), item.category ? 'label' : 'label song-title');
  if (!item.category) label.lang = 'ja';
  return label;
}
function markSelection(container: HTMLElement, key: string) {
  for (const item of container.querySelectorAll<HTMLButtonElement>('[data-key]')) {
    if (item.dataset.key === key) item.setAttribute('aria-current', 'true');
    else item.removeAttribute('aria-current');
  }
}
function drawSongs() {
  const term = search.value.trim().normalize('NFKC').toLowerCase();
  const visible = songs.filter(item => ((item.code ?? '') + ' ' + songName(item)).normalize('NFKC').toLowerCase().includes(term));
  const fragment = document.createDocumentFragment();
  for (const item of visible) {
    const entry = button('', 'entry');
    entry.dataset.key = item.key;
    if (item.code) entry.append(span(item.code, 'song-code'));
    entry.append(songLabel(item));
    fragment.append(entry);
  }
  if (songs.length && !visible.length) fragment.append(span(t('emptySearch'), 'empty-list'));
  songList.replaceChildren(fragment);
  markSelection(songList, song?.key ?? '');
  byId('song-count').textContent = t('songCount', visible.filter(item => item.code).length);
}
function drawTracks() {
  const fragment = document.createDocumentFragment();
  for (const item of tracks) {
    const entry = button('', 'entry');
    entry.dataset.key = String(item.key);
    const content = document.createElement('span'), location = document.createElement('small');
    location.textContent = item.location;
    content.append(span(trackName(item), 'label'), location);
    entry.append(span(item.kind === 'mix' ? t('render') : item.kind.toUpperCase(), 'kind'), content);
    fragment.append(entry);
  }
  trackList.replaceChildren(fragment);
  markSelection(trackList, String(track?.key));
}
function drawVariant() {
  const value = variant.value;
  variant.replaceChildren(...options.map(item => new Option(item.label +
    (item.notes === undefined ? '' : ' · ' + t('notes', item.notes)), String(item.key))));
  if (options.some(item => String(item.key) === value)) variant.value = value;
  variantRow.hidden = !options.length;
  byId('variant-label').textContent = t(track?.kind === 'va3' ? 'sample' : 'chart');
}
function updateHeading() {
  const heading = byId('heading');
  if (song) heading.replaceChildren(song.code ? song.code + '  ' : '', songLabel(song));
  else heading.textContent = t(loading === 'scanning' ? 'scanning' : songs.length ? 'selectSong' : 'landing');
  byId('track-count').textContent = song ? t('trackCount', tracks.length) : songs.length ? '' : t('landingDetail');
}
function applyLanguage() {
  document.documentElement.lang = locale;
  document.title = t('title');
  for (const item of document.querySelectorAll<HTMLElement>('[data-t]')) item.textContent = t(item.dataset.t as MessageKey);
  for (const item of document.querySelectorAll<HTMLElement>('[data-aria]')) item.setAttribute('aria-label', t(item.dataset.aria as MessageKey));
  for (const item of document.querySelectorAll<HTMLElement>('[data-tip]')) item.title = t(item.dataset.tip as MessageKey);
  search.placeholder = t('search');
  updateSourceNote();
  for (const container of document.querySelectorAll<HTMLElement>('[data-slider]')) {
    for (const tick of container.querySelectorAll('button')) {
      tick.setAttribute('aria-label', t(container.dataset.slider as MessageKey) + ' ' + tick.textContent + '%');
    }
  }
  drawSongs(); drawTracks(); drawVariant(); updateHeading(); updateButtons(); updateStatus();
}

function updateSourceNote() {
  byId('local-note').textContent = t(onlineSource ? 'onlineNote' : readOnlyPicker ? 'local' : 'localFallback');
}

function displayTime(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}
const duration = () => current ? current.pcm.samples.length / current.pcm.channels / current.pcm.rate : 0;
const position = () => Math.min(duration(), playing && context ? offset + context.currentTime - started : offset);
function updateTime() {
  if (!seeking) seek.value = String(position());
  byId('elapsed').textContent = displayTime(seeking ? Number(seek.value) : position());
  byId('duration').textContent = displayTime(duration());
  if (playing) animation = requestAnimationFrame(updateTime);
}
function drawWaveform() {
  const width = Math.max(1, Math.floor(canvas.clientWidth * devicePixelRatio));
  const height = Math.max(1, Math.floor(canvas.clientHeight * devicePixelRatio));
  canvas.width = width; canvas.height = height;
  const brush = canvas.getContext('2d');
  if (!brush) return;
  const center = height / 2;
  brush.strokeStyle = '#283746';
  brush.beginPath(); brush.moveTo(0, center); brush.lineTo(width, center); brush.stroke();
  if (!current) return;
  brush.strokeStyle = '#81e5c4';
  brush.beginPath();
  const count = Math.min(current.peaks.length / 2, Math.max(1, Math.floor(canvas.clientWidth / 2)));
  for (let x = 0; x < count; x++) {
    const end = Math.floor((x + 1) * current.peaks.length / 2 / count) * 2;
    let low = 0, high = 0;
    for (let p = Math.floor(x * current.peaks.length / 2 / count) * 2; p < end; p += 2) {
      low = Math.min(low, current.peaks[p]);
      high = Math.max(high, current.peaks[p + 1]);
    }
    const column = (x + .5) * width / count;
    brush.moveTo(column, center - high * (center - 2)); brush.lineTo(column, center - low * (center - 2));
  }
  brush.stroke();
}
function stopSource() {
  cancelAnimationFrame(animation);
  if (!source) return;
  source.onended = null;
  source.stop();
  source.disconnect();
  source = undefined;
}
function resetAudio() {
  stopSource();
  current = buffered = undefined;
  playing = paused = seeking = false;
  offset = 0;
  seek.max = '1';
  updateTime(); drawWaveform();
}
function startAt(point: number) {
  if (!current || !context || !gain || point >= duration()) return;
  const time = Math.max(0, point);
  stopSource();
  if (!buffered) {
    const { pcm } = current;
    buffered = context.createBuffer(pcm.channels, pcm.samples.length / pcm.channels, pcm.rate);
    for (let channel = 0; channel < pcm.channels; channel++) {
      const samples = buffered.getChannelData(channel);
      for (let i = 0; i < samples.length; i++) samples[i] = pcm.samples[i * pcm.channels + channel] / 32768;
    }
  }
  const node = context.createBufferSource();
  node.buffer = buffered;
  node.connect(gain);
  node.onended = () => {
    if (node !== source) return;
    node.disconnect();
    source = undefined; playing = paused = false; offset = 0;
    cancelAnimationFrame(animation); updateTime(); updateButtons();
  };
  node.start(0, time);
  source = node; started = context.currentTime; offset = time;
  paused = false; playing = true; updateTime(); updateButtons();
}

async function openSource(command: OpenCommand) {
  const id = ++revision;
  resetWorker(); resetAudio();
  song = track = undefined;
  songs = []; tracks = []; options = []; busy = false;
  onlineSource = 'url' in command;
  updateSourceNote();
  search.value = ''; search.disabled = true;
  loading = status = 'scanning';
  drawSongs(); drawTracks(); drawVariant(); updateHeading(); updateButtons(); updateStatus();
  try {
    const result = await query(command);
    if (id !== revision) return;
    songs = result; search.disabled = false;
    loading = status = undefined;
    drawSongs();
    await selectSong(result[0]);
  } catch (error) {
    if (id !== revision) return;
    loading = undefined; status = error as MessageKey;
    updateHeading(); updateStatus();
  }
}

async function selectSong(item: SongSummary) {
  const id = ++revision;
  resetAudio(); song = item; track = undefined; tracks = []; options = []; busy = false;
  loading = status = 'loadingTracks';
  markSelection(songList, item.key);
  drawTracks(); drawVariant(); updateHeading(); updateButtons(); updateStatus();
  try {
    const result = await query({ name: 'tracks', song: item.key });
    if (id !== revision) return;
    tracks = result; loading = status = undefined;
    drawTracks(); updateHeading();
    if (tracks.length) await selectTrack(tracks[0]);
    else { status = 'noTracks'; updateStatus(); }
  } catch (error) {
    if (id !== revision) return;
    loading = undefined; status = error as MessageKey; updateButtons(); updateStatus();
  }
}

async function selectTrack(item: TrackSummary) {
  if (!song) return;
  const id = ++revision;
  resetAudio(); track = item; options = []; status = loading = undefined; busy = false;
  markSelection(trackList, String(item.key));
  drawVariant();
  if (item.kind !== 'va3' && item.kind !== 'sq3') { updateButtons(); updateStatus(); return; }
  loading = status = 'loadingOptions'; updateButtons(); updateStatus();
  try {
    const result = await query({ name: 'options', song: song.key, track: item.key });
    if (id !== revision) return;
    options = result; drawVariant();
    status = options.length ? (chosen()?.playable ? undefined : 'missingParts') : 'noSamples';
  } catch (error) {
    if (id !== revision) return;
    status = error as MessageKey;
  }
  if (id === revision) { loading = undefined; updateButtons(); updateStatus(); }
}

async function prepare(): Promise<Rendered | undefined> {
  if (busy || !canPlay() || !song || !track) return;
  const selectedEffect = hasGuitar() ? effect.value as Effect : 'off', wrong = hasGuitar() ? Number(mispick.value) : 0;
  if (current?.effect === selectedEffect && current.wrong === wrong) return current;
  const id = revision;
  busy = true; status = 'processing'; updateButtons(); updateStatus();
  try {
    const response = await query({ name: 'render', song: song.key, track: track.key, option: chosen()?.key, effect: selectedEffect, wrong });
    if (id !== revision) return;
    const time = position(), restart = playing;
    stopSource(); playing = false;
    current = { ...response, effect: selectedEffect, wrong };
    buffered = undefined; status = undefined;
    seek.max = String(duration()); offset = Math.min(time, duration());
    if (restart) startAt(offset);
    else updateTime();
    drawWaveform();
    return current;
  } catch (error) {
    if (id === revision) status = typeof error === 'string' ? error as MessageKey : 'audioError';
  } finally {
    if (id === revision) { busy = false; updateButtons(); updateStatus(); }
  }
}

async function togglePlay() {
  if (playing) {
    offset = position(); stopSource(); playing = false; paused = true; updateTime(); updateButtons();
    return;
  }
  if (!canPlay() || busy) return;
  if (typeof AudioContext !== 'function') { status = 'unsupportedPlayback'; updateStatus(); return; }
  const id = revision;
  try {
    if (!context) {
      context = new AudioContext();
      gain = context.createGain();
      gain.gain.value = Number(volume.value) / 100;
      gain.connect(context.destination);
    }
    if (context.state !== 'running') await context.resume();
    if (id !== revision) return;
    if (await prepare() && id === revision) startAt(offset >= duration() ? 0 : offset);
  } catch {
    if (id === revision) { status = 'audioError'; updateStatus(); }
  }
}

async function exportWave() {
  if (!track) return;
  const name = (track.kind === 'mix' ? trackName(track) : track.title.replace(/\.[^.]+$/, '')) +
    (chosen() ? '-' + chosen()!.label.trim().replace(/\s+/g, '-') : '');
  const id = revision, ready = await prepare();
  if (!ready || id !== revision) return;
  const { pcm } = ready, suffix = (ready.effect !== 'off' ? '-' + ready.effect : '') + (ready.wrong ? '-mispick' + ready.wrong : '');
  const url = URL.createObjectURL(waveBlob(pcm));
  const link = document.createElement('a');
  link.href = url;
  link.download = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_') + suffix + '.wav';
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  status = 'exported'; updateStatus();
}

function chooseInput(input: HTMLInputElement, directory: boolean) {
  input.addEventListener('change', () => {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (files.length) void openSource({ name: 'open', directory,
      files: files.map(file => ({ name: file.name, path: file.webkitRelativePath || file.name, blob: file })) });
  });
}
const fileInput = byId<HTMLInputElement>('files'), folderInput = byId<HTMLInputElement>('folder');
const folderButton = byId<HTMLButtonElement>('open-folder');
const onlineDialog = byId<HTMLDialogElement>('online-dialog');
const onlineInput = byId<HTMLInputElement>('online-url');
const onlineError = byId('online-error');
function showOnlineDialog() {
  onlineError.hidden = true;
  onlineDialog.showModal();
}
byId('open-online').addEventListener('click', showOnlineDialog);
byId('cancel-online').addEventListener('click', () => onlineDialog.close());
onlineInput.addEventListener('input', () => { onlineError.hidden = true; });
byId('online-form').addEventListener('submit', event => {
  event.preventDefault();
  let address: URL | undefined;
  try {
    const input = onlineUrl(onlineInput.value.trim());
    onlineFileName(input);
    address = input;
  } catch { /* Show the translated error below. */ }
  const reason = !address ? 'invalidOnlineUrl' :
    address.protocol === 'http:' && address.origin !== location.origin ? 'onlineHttp' : undefined;
  if (!address || reason) {
    onlineError.textContent = t(reason ?? 'invalidOnlineUrl');
    onlineError.hidden = false;
    onlineInput.focus();
    return;
  }
  onlineDialog.close();
  void openSource({ name: 'open', url: address.href });
});
chooseInput(fileInput, false);
chooseInput(folderInput, true);
byId('open-files').addEventListener('click', () => fileInput.click());
folderButton.hidden = !readOnlyPicker && !('webkitdirectory' in folderInput);
folderButton.addEventListener('click', async () => {
  if (!readOnlyPicker) { folderInput.click(); return; }
  try {
    const handle = await readOnlyPicker({ mode: 'read' });
    await openSource({ name: 'open', handle });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    status = 'readError'; updateStatus();
  }
});
effect.append(new Option(effectNames.off, 'off'));
for (const [label, presets] of [['GITADORA', modernEffects.slice(1)], ['GFDM', gfdmEffects]] as const) {
  const group = document.createElement('optgroup');
  group.label = label;
  group.append(...presets.map(key => new Option(effectNames[key], key)));
  effect.append(group);
}
language.replaceChildren(...languages.map(([id, label]) => new Option(label, id)));
language.value = locale;
language.addEventListener('change', () => {
  if (!isLanguage(language.value)) return;
  locale = language.value;
  try { localStorage.setItem('locale', locale); } catch { /* Applying the selection still works. */ }
  applyLanguage();
});
const localOnlinePath = new URLSearchParams(location.search).get('online');
if (location.hostname === '127.0.0.1' && localOnlinePath?.startsWith('/_online/')) {
  onlineInput.value = new URL(localOnlinePath, location.origin).href;
  showOnlineDialog();
}
songList.addEventListener('click', event => {
  const key = (event.target as HTMLElement).closest('button')?.dataset.key;
  const match = songs.find(item => item.key === key);
  if (match && match !== song) void selectSong(match);
});
trackList.addEventListener('click', event => {
  const key = (event.target as HTMLElement).closest('button')?.dataset.key;
  const match = tracks.find(item => String(item.key) === key);
  if (match && match !== track) void selectTrack(match);
});
search.addEventListener('input', drawSongs);
variant.addEventListener('change', () => {
  revision++; busy = false; resetAudio();
  status = chosen()?.playable ? undefined : 'missingParts';
  updateButtons(); updateStatus();
});
play.addEventListener('click', () => void togglePlay());
stop.addEventListener('click', () => {
  stopSource(); playing = paused = false; offset = 0; status = undefined;
  updateTime(); updateButtons(); updateStatus();
});
save.addEventListener('click', () => void exportWave());
seek.addEventListener('input', () => {
  seeking = true; byId('elapsed').textContent = displayTime(Number(seek.value));
});
seek.addEventListener('change', () => {
  const point = Number(seek.value), restart = playing && point < duration();
  seeking = false; stopSource(); playing = false; offset = point;
  if (restart) startAt(point); else { updateTime(); updateButtons(); }
});
volume.addEventListener('input', () => {
  if (gain && context) gain.gain.setValueAtTime(Number(volume.value) / 100, context.currentTime);
});
function rerender() { if (current && hasGuitar()) void prepare(); }
effect.addEventListener('change', rerender);
mispick.addEventListener('change', rerender);
for (const slider of [mispick, volume]) {
  const output = byId(slider.id + '-value');
  slider.addEventListener('input', () => { output.textContent = slider.value + '%'; });
  const ticks = document.querySelector<HTMLElement>('[data-slider="' + slider.id + '"]')!;
  for (const value of [0, 25, 50, 75, 100]) {
    const tick = button(String(value), 'tick');
    tick.style.left = value + '%';
    tick.addEventListener('click', () => {
      slider.value = String(value);
      slider.dispatchEvent(new Event('input'));
      slider.dispatchEvent(new Event('change'));
    });
    ticks.append(tick);
  }
}
new ResizeObserver(drawWaveform).observe(canvas);
applyLanguage();
