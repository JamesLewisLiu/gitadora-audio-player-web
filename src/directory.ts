import type { LocalFile } from './files.ts';
import { audioExtension, pack } from './library.ts';

async function child(parent: FileSystemDirectoryHandle, name: string) {
  try {
    return await parent.getDirectoryHandle(name);
  } catch (error) {
    if (error instanceof DOMException && (error.name === 'NotFoundError' || error.name === 'TypeMismatchError')) return;
    throw error;
  }
}

export async function collectDirectory(root: FileSystemDirectoryHandle): Promise<LocalFile[]> {
  const entries: { path: string; handle: FileSystemFileHandle }[] = [];
  async function collect(directory: FileSystemDirectoryHandle, prefix: string, accept: (name: string) => boolean) {
    for await (const [name, handle] of directory.entries()) {
      if (handle.kind === 'directory') {
        await collect(handle as FileSystemDirectoryHandle, prefix + name + '/', accept);
      } else if (accept(name)) {
        entries.push({ path: prefix + name, handle: handle as FileSystemFileHandle });
      }
    }
  }

  if (root.name.toLowerCase() === 'ifs_pack') {
    await collect(root, 'ifs_pack/', name => pack.test(name));
  } else {
    let data = root;
    let packs = await child(data, 'ifs_pack');
    if (!packs) {
      const contents = await child(root, 'contents');
      const directData = await child(root, 'data');
      for (const candidate of [directData, contents && await child(contents, 'data')]) {
        if (!candidate) continue;
        packs = await child(candidate, 'ifs_pack');
        if (packs) { data = candidate; break; }
      }
    }
    if (packs) {
      await collect(packs, 'ifs_pack/', name => pack.test(name));
      const product = await child(data, 'product');
      const xml = product && await child(product, 'xml');
      if (xml) await collect(xml, 'product/xml/', name => /^(xml_data\.ifs|mdb_xg\.xml|mdb_gw_delta\.xml)$/i.test(name));
      const music = product && await child(product, 'music');
      for (const category of ['system', 'enjoy']) {
        const folder = music && await child(music, category);
        if (folder) await collect(folder, 'product/music/' + category + '/', name => audioExtension.test(name));
      }
    } else {
      await collect(root, '', name => audioExtension.test(name) || /\.ifs$/i.test(name));
    }
  }

  const files: LocalFile[] = [];
  for (let start = 0; start < entries.length; start += 32) {
    const batch = entries.slice(start, start + 32);
    files.push(...await Promise.all(batch.map(async ({ path, handle }) =>
      ({ name: handle.name, path, blob: await handle.getFile() }))));
  }
  return files;
}
