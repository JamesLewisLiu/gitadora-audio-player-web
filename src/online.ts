import { basename, fetchOnline, fetchRange, PlayerError } from './files.ts';
import type { OnlineFile } from './files.ts';
import { audioExtension, pack } from './library.ts';
import { onlineFileExtension, onlineFileName, onlineUrl, validOnlinePathSegment } from './online-address.ts';

type OnlineEntry = { name: string; size: number; directory: boolean };
type OnlineDirectory = { url: URL; entries: OnlineEntry[] };

async function list(url: URL): Promise<OnlineDirectory> {
  const response = await fetchOnline(url.href, { Accept: 'application/json' });
  if (!response.ok || !/^application\/json\b/i.test(response.headers.get('Content-Type') ?? '')) {
    await response.body?.cancel();
    throw new PlayerError(response.ok ? 'onlineListing' : 'onlineReadError');
  }
  let listing: unknown;
  try { listing = await response.json(); } catch { throw new PlayerError('onlineListing'); }
  if (!Array.isArray(listing)) throw new PlayerError('onlineListing');
  const entries: OnlineEntry[] = [];
  for (const item of listing) {
    if (typeof item?.name !== 'string' || typeof item.is_dir !== 'boolean' || item.is_symlink === true) continue;
    const name = item.is_dir ? item.name.replace(/\/$/, '') : item.name;
    if (!validOnlinePathSegment(name) || (!item.is_dir && (!Number.isSafeInteger(item.size) || item.size < 0))) continue;
    entries.push({ name, directory: item.is_dir, size: item.size });
  }
  return { url, entries };
}

function childUrl(directory: OnlineDirectory, entry: OnlineEntry) {
  return new URL('./' + encodeURIComponent(entry.name) + (entry.directory ? '/' : ''), directory.url);
}

function child(directory: OnlineDirectory, name: string) {
  const entry = directory.entries.find(item => item.directory && item.name.toLowerCase() === name);
  if (entry) return list(childUrl(directory, entry));
}

function addFiles(files: OnlineFile[], directory: OnlineDirectory, prefix: string, accept: (name: string) => boolean) {
  for (const entry of directory.entries) {
    if (!entry.directory && accept(entry.name)) {
      files.push({ name: entry.name, path: prefix + entry.name, size: entry.size, url: childUrl(directory, entry).href });
    }
  }
}

export async function collectOnline(address: string): Promise<[OnlineFile[], boolean]> {
  const url = onlineUrl(address);
  const name = onlineFileName(url);
  if (name) {
    const { total, body } = await fetchRange(url.href, 0, 1);
    await body.cancel();
    return [[{ name, path: name, size: total, url: url.href }], false];
  }

  if (!url.pathname.endsWith('/')) url.pathname += '/';
  const root = await list(url), files: OnlineFile[] = [];
  let data = root;
  let archives = basename(url.pathname.slice(0, -1)).toLowerCase() === 'ifs_pack' ? root : await child(data, 'ifs_pack');
  if (!archives) {
    const direct = await child(root, 'data');
    const contents = direct ? undefined : await child(root, 'contents');
    const nested = direct ?? (contents && await child(contents, 'data'));
    if (nested) {
      data = nested;
      archives = await child(data, 'ifs_pack');
    }
  }
  if (!archives) {
    addFiles(files, root, '', name => onlineFileExtension.test(name));
    return [files, false];
  }

  const queue: { url: URL; prefix: string }[] = [];
  function scan(directory: OnlineDirectory, prefix: string) {
    addFiles(files, directory, prefix, name => pack.test(name));
    for (const entry of directory.entries) {
      if (entry.directory) queue.push({ url: childUrl(directory, entry), prefix: prefix + entry.name + '/' });
    }
  }
  scan(archives, 'ifs_pack/');
  for (let index = 0; index < queue.length;) {
    const batch = queue.slice(index, index + 12);
    const directories = await Promise.all(batch.map(({ url: child }) => list(child)));
    directories.forEach((directory, entry) => scan(directory, batch[entry].prefix));
    index += batch.length;
  }

  if (archives !== root) {
    const product = await child(data, 'product');
    if (product) {
      const [xml, music] = await Promise.all([child(product, 'xml'), child(product, 'music')]);
      if (xml) addFiles(files, xml, 'product/xml/', name => /^(xml_data\.ifs|mdb_xg\.xml|mdb_gw_delta\.xml)$/i.test(name));
      if (music) await Promise.all(['system', 'enjoy'].map(async category => {
        const folder = await child(music, category);
        if (folder) addFiles(files, folder, 'product/music/' + category + '/', name => audioExtension.test(name));
      }));
    }
  }
  return [files, true];
}
