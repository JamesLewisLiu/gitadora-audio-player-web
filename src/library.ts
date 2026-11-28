import { SaxesParser } from 'saxes';
import { basename, isPlaceholder, loose, members, PlayerError, read, view, walkKbin } from './files.ts';
import type { Asset, SourceFile } from './files.ts';

export type Part = 0 | 1 | 2;
export type BankKey = 'd' | 'g';
export type Mode = '___k' | '__bk' | 'd__k' | 'd_bk' | '_gbk';
export type TrackKind = 'mix' | 'bin' | 'va3' | 'sq3';
export type Song = {
  key: string;
  code?: string;
  title: string;
  category?: 'system' | 'enjoy';
  files: SourceFile[];
  drumDefaults?: Asset;
};
export type Track = { key: number; title: string; kind: TrackKind; asset: Asset; parts?: Part[] };
export type Tracks = {
  items: Track[];
  banks: Map<BankKey, Asset>;
  charts: Map<BankKey, Asset>;
  backing: Map<Mode, Asset>;
  drumDefaults?: Asset;
};
export const pack = /^m(\d{1,9})_(bgm|seq|seq-p0)\.ifs$/i;
const looseSong = /^(?:[gd](\d{1,9})\.sq3|spu(\d{1,9})[gd]\.va3|bgm(\d{1,9})[a-z_]+\.bin|i(\d{1,9})(?:gf|dm)\.bin)$/i;
export const audioExtension = /\.(bin|va3|sq3)$/i;
const pathOrder = (a: string, b: string) => a.toLowerCase().localeCompare(b.toLowerCase(), 'en');
const split = (file: SourceFile) => /_seq-p0\.ifs$/i.test(file.name);
export const bankKey = (part: Part): BankKey => part === 0 ? 'd' : 'g';

function titlesFrom(bytes: Uint8Array): Map<number, string> {
  const titles = new Map<number, string>();
  if (bytes[0] === 0xa0) {
    let id = -1, title = '', record = false;
    const data = view(bytes);
    walkKbin(bytes, (entry, depth, decoder) => {
      if (depth === 1) { record = entry.name === 'mdb_data'; id = -1; title = ''; }
      if (depth !== 2 || !record || entry.array) return;
      if (entry.name === 'music_id' && entry.size === 4) id = data.getInt32(entry.offset);
      if (entry.name === 'title_name' && entry.type === 11)
        title = decoder.decode(bytes.subarray(entry.offset, entry.offset + entry.size)).replace(/\0+$/, '').trim();
      if (id >= 0 && title) titles.set(id, title);
    });
    return titles;
  }
  const declaration = new TextDecoder().decode(bytes.subarray(0, 256)).match(/encoding\s*=\s*["']([^"']+)["']/i);
  const text = new TextDecoder(declaration?.[1] ?? 'utf-8').decode(bytes);
  const parser = new SaxesParser();
  let record = 0, depth = 0, field = '', id = '', title = '';
  parser.on('opentag', tag => {
    depth++;
    if (tag.name === 'mdb_data') { record = depth; id = ''; title = ''; }
    if (record && depth === record + 1) field = tag.name;
  });
  const append = (value: string) => {
    if (field === 'music_id') id += value;
    if (field === 'title_name') title += value;
  };
  parser.on('text', append);
  parser.on('cdata', append);
  parser.on('closetag', () => {
    if (record && depth === record + 1) field = '';
    if (record && depth === record) {
      if (/^\d+$/.test(id.trim()) && title.trim()) titles.set(Number(id), title.trim());
      record = 0;
    }
    depth--;
  });
  parser.write(text).close();
  return titles;
}

async function readTitles(files: Map<string, SourceFile>, root: string): Promise<Map<number, string>> {
  const titles = new Map<number, string>();
  const folder = root + 'product/xml/';
  const archive = files.get(folder + 'xml_data.ifs');
  for (const file of [archive, files.get(folder + 'mdb_xg.xml'), files.get(folder + 'mdb_gw_delta.xml')]) {
    if (!file) continue;
    try {
      const asset = file === archive
        ? (await members(file)).find(item => basename(item.name).toLowerCase() === 'mdb_xg.xml')
        : loose(file);
      if (asset) for (const [id, title] of titlesFrom(await read(asset))) titles.set(id, title);
    } catch {
      // The catalog can still be used by song number when optional metadata is unreadable.
    }
  }
  return titles;
}

export async function catalog(input: SourceFile[], directory: boolean): Promise<Song[]> {
  const files = new Map(input.map(file => [file.path.toLowerCase(), file]));
  const ifsPrefix = /^(.*?)(?:ifs_pack\/)/i;
  const root = directory ? [...files.keys()].find(key => ifsPrefix.test(key))?.match(ifsPrefix)?.[1] : undefined;
  const defaults = root !== undefined ? files.get(root + 'product/music/system/dmxg_dflt.va3')
    : input.find(file => file.name.toLowerCase() === 'dmxg_dflt.va3');
  const candidates = [...files.entries()].filter(([path, file]) => root !== undefined
    ? path.startsWith(root + 'ifs_pack/') && pack.test(file.name)
    : pack.test(file.name) || audioExtension.test(file.name) || /\.ifs$/i.test(file.name));
  const [titles, included] = await Promise.all([
    root !== undefined ? readTitles(files, root) : new Map<number, string>(),
    filterPlaceholders(candidates.map(([, file]) => file))
  ]);
  const groups = new Map<string, Song>();
  for (const file of included) {
    const match = pack.exec(file.name) ?? looseSong.exec(file.name);
    const id = match?.slice(1).find(group => group !== undefined);
    const code = id === undefined ? undefined : String(Number(id)).padStart(4, '0');
    const key = code ?? file.path.toLowerCase();
    let group = groups.get(key);
    if (!group) {
      group = { key, code, title: code ? titles.get(Number(code)) ?? 'm' + code : file.name, files: [],
        drumDefaults: defaults && loose(defaults) };
      groups.set(key, group);
    }
    group.files.push(file);
  }
  const songs = [...groups.values()].sort((a, b) => a.code && b.code ? Number(a.code) - Number(b.code)
    : a.code ? -1 : b.code ? 1 : pathOrder(a.title, b.title));
  if (root !== undefined) {
    for (const category of ['system', 'enjoy'] as const) {
      const assets = [...files.entries()].filter(([path, file]) =>
        path.startsWith(root + 'product/music/' + category + '/') && audioExtension.test(file.name)).map(([, file]) => file);
      if (assets.length) songs.push({ key: category, category, title: '', files: assets });
    }
  }
  if (!songs.length) throw new PlayerError('noFiles');
  return songs;
}

async function filterPlaceholders(files: SourceFile[]): Promise<SourceFile[]> {
  const result: SourceFile[] = [];
  for (let offset = 0; offset < files.length; offset += 32) {
    const batch = files.slice(offset, offset + 32);
    const excluded = await Promise.all(batch.map(file => /\.ifs$/i.test(file.name) && isPlaceholder(file)));
    result.push(...batch.filter((_, index) => !excluded[index]));
  }
  return result;
}

export async function tracksFor(song: Song): Promise<Tracks> {
  const sources = [...song.files].sort((a, b) => Number(split(a)) - Number(split(b)) || pathOrder(a.path, b.path));
  const assets = new Map<string, Asset>();
  for (const file of sources) {
    for (const asset of /\.ifs$/i.test(file.name) ? await members(file) : [loose(file)]) {
      if (!audioExtension.test(asset.name)) continue;
      const key = (song.code ? basename(asset.name) : asset.name).toLowerCase();
      if (!split(file) || key.endsWith('.sq3') || !assets.has(key)) assets.set(key, asset);
    }
  }
  const tracks: Tracks = { items: [], banks: new Map(), charts: new Map(), backing: new Map(), drumDefaults: song.drumDefaults };
  if (song.code) {
    for (const key of ['g', 'd'] as const) {
      const chart = assets.get(key + song.code + '.sq3'), bank = assets.get('spu' + song.code + key + '.va3');
      if (chart) tracks.charts.set(key, chart);
      if (bank) tracks.banks.set(key, bank);
    }
    for (const mode of ['___k', '__bk', 'd__k', 'd_bk', '_gbk'] as const) {
      const prefix = 'bgm' + song.code + mode;
      const asset = assets.get(prefix + '_xg.bin') ?? assets.get(prefix + '.bin');
      if (asset) tracks.backing.set(mode, asset);
    }
    const mixes: [string, Mode, Part[]][] = [['ensemble', '___k', [0, 1, 2]], ['guitar', 'd_bk', [1]],
      ['drums', '_gbk', [0]], ['guitarBass', 'd__k', [1, 2]]];
    for (const [title, mode, parts] of mixes) {
      const backing = tracks.backing.get(mode);
      if (backing && canMix(tracks, mode, parts)) tracks.items.push({ key: tracks.items.length, title, kind: 'mix', parts, asset: backing });
    }
  }
  for (const asset of [...assets.values()].sort((a, b) => pathOrder(a.name, b.name))) {
    const kind = audioExtension.exec(asset.name)![1].toLowerCase() as TrackKind;
    tracks.items.push({ key: tracks.items.length, title: asset.name, kind, asset });
  }
  return tracks;
}

export const canMix = (tracks: Tracks, mode: Mode, parts: Part[]) =>
  tracks.backing.has(mode) && parts.every(part => tracks.banks.has(bankKey(part)) && tracks.charts.has(bankKey(part)));
export const chartMix: readonly [Mode, Part[]][] = [['_gbk', [0]], ['d_bk', [1]], ['d__k', [1, 2]]];
