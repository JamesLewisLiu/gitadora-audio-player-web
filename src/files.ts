export const errorCodes = [
  'noFiles', 'noTracks', 'range', 'invalidIfs', 'invalidKbin', 'invalidBgm',
  'invalidBank', 'invalidChart', 'invalidAudio', 'noSamples', 'missingParts', 'readError', 'audioError',
  'onlineReadError', 'onlineListing', 'onlineRange'
] as const;
export type ErrorCode = typeof errorCodes[number];

export class PlayerError extends Error {
  constructor(readonly code: ErrorCode) { super(code); }
}

export type LocalFile = { name: string; path: string; blob: Blob };
export type OnlineFile = { name: string; path: string; url: string; size: number };
export type SourceFile = LocalFile | OnlineFile;
export type Asset = { file: SourceFile; name: string; offset: number; size: number };
const sizeOf = (file: SourceFile) => 'blob' in file ? file.blob.size : file.size;
export const loose = (file: SourceFile): Asset => ({ file, name: file.name, offset: 0, size: sizeOf(file) });
export const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export async function fetchOnline(url: string, headers: HeadersInit) {
  try {
    return await fetch(url, { headers, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(30_000) });
  } catch { throw new PlayerError('onlineReadError'); }
}

export async function fetchRange(url: string, start: number, length: number) {
  const end = start + length - 1;
  const response = await fetchOnline(url, { Range: `bytes=${start}-${end}` });
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(response.headers.get('Content-Range') ?? '');
  const total = match ? Number(match[3]) : 0;
  if (response.status !== 206 || !match || Number(match[1]) !== start || Number(match[2]) !== end ||
    !Number.isSafeInteger(total) || total <= end || !response.body) {
    await response.body?.cancel();
    throw new PlayerError(response.ok || response.status === 416 ? 'onlineRange' : 'onlineReadError');
  }
  return { body: response.body, total };
}

async function readOnlineChunk(file: OnlineFile, offset: number, bytes: Uint8Array) {
  const { body, total } = await fetchRange(file.url, offset, bytes.length);
  if (total !== file.size) { await body.cancel(); throw new PlayerError('onlineRange'); }
  const reader = body.getReader();
  let written = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length > bytes.length - written) throw new PlayerError('onlineRange');
      bytes.set(value, written);
      written += value.length;
    }
    if (written !== bytes.length) throw new PlayerError('onlineRange');
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error instanceof PlayerError ? error : new PlayerError('onlineReadError');
  } finally { reader.releaseLock(); }
}

async function readFile(file: SourceFile, offset: number, length: number): Promise<Uint8Array<ArrayBuffer>> {
  if ('blob' in file) return new Uint8Array(await file.blob.slice(offset, offset + length).arrayBuffer());
  const bytes = new Uint8Array(length);
  const chunkSize = 512 * 1024;
  let start = 0;
  while (start < length) {
    const pending: Promise<void>[] = [];
    while (start < length && pending.length < 4) {
      const chunk = bytes.subarray(start, start + chunkSize);
      const position = offset + start;
      pending.push(readOnlineChunk(file, position, chunk).catch(error => {
        if (!(error instanceof PlayerError) || error.code !== 'onlineReadError') throw error;
        return readOnlineChunk(file, position, chunk);
      }));
      start += chunk.length;
    }
    await Promise.all(pending);
  }
  return bytes;
}

export async function read(asset: Asset): Promise<Uint8Array<ArrayBuffer>> {
  if (asset.offset < 0 || asset.size < 0 || asset.size > 64 * 1024 * 1024 || asset.size > sizeOf(asset.file) - asset.offset)
    throw new PlayerError('range');
  const data = await readFile(asset.file, asset.offset, asset.size);
  if (data.length !== asset.size) throw new PlayerError('readError');
  return data;
}

export function view(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export function has(bytes: Uint8Array, offset: number, magic: string): boolean {
  if (offset < 0 || offset + magic.length > bytes.length) return false;
  for (let i = 0; i < magic.length; i++) if (bytes[offset + i] !== magic.charCodeAt(i)) return false;
  return true;
}

export async function isPlaceholder(file: SourceFile) {
  if (sizeOf(file) !== 1024) return false;
  const data = view(await readFile(file, 0, 8));
  return data.getBigUint64(0) === 0x3249085723890457n;
}

const alphabet = '0123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
const widths = [0, 0, 1, 1, 2, 2, 4, 4, 8, 8, 0, 0, 4, 4, 4, 8, 2, 2, 4, 4, 8, 8, 16, 16, 8, 16,
  3, 3, 6, 6, 12, 12, 24, 24, 12, 24, 4, 4, 8, 8, 16, 16, 32, 32, 16, 32, 0, 0, 16, 16, 16, 16, 1, 2, 3, 4, 16];
const encodings: Record<number, string> = { 0: 'shift_jis', 128: 'shift_jis', 32: 'ascii', 64: 'iso-8859-1',
  96: 'euc-jp', 160: 'utf-8' };
const align = (position: number) => (position + 3) & ~3;
type Entry = { name: string; type: number; array: boolean; offset: number; size: number };

export function walkKbin(bytes: Uint8Array, visit: (entry: Entry, depth: number, decoder: TextDecoder) => void) {
  const invalid = () => new PlayerError('invalidKbin');
  const data = view(bytes);
  if (bytes.length < 12 || bytes[0] !== 0xa0 || ![0x42, 0x45].includes(bytes[1]) ||
    (bytes[2] ^ bytes[3]) !== 255 || !encodings[bytes[2]]) throw invalid();
  const nodeEnd = data.getInt32(4) + 8;
  if (nodeEnd < 8 || nodeEnd > bytes.length - 4) throw invalid();
  let body = nodeEnd + 4;
  const bodyEnd = body + data.getInt32(nodeEnd);
  if (bodyEnd < body || bodyEnd > bytes.length) throw invalid();
  let node = 8, depth = 0, byteLane = body, wordLane = body;
  const compressed = bytes[1] === 0x42;
  const decoder = new TextDecoder(encodings[bytes[2]]);
  const nodeByte = () => {
    if (node >= nodeEnd) throw invalid();
    return bytes[node++];
  };
  function readName() {
    const count = nodeByte();
    if (!compressed) {
      const size = (count & ~64) + 1;
      if (node + size > nodeEnd) throw invalid();
      const name = decoder.decode(bytes.subarray(node, node + size));
      node += size;
      return name;
    }
    let bits = 0, value = 0, name = '';
    for (let i = 0; i < count; i++) {
      if (bits < 6) { value = (value << 8) | nodeByte(); bits += 8; }
      bits -= 6;
      name += alphabet[(value >> bits) & 63];
    }
    return name;
  }
  while (node < nodeEnd) {
    const raw = nodeByte(), type = raw & ~64, array = (raw & 64) !== 0;
    if (raw === 0) continue;
    if (type === 191) { if (depth !== 0) throw invalid(); return; }
    if (type === 190) { if (--depth < 0) throw invalid(); continue; }
    if (depth > 128) throw invalid();
    const name = readName();
    let offset = 0, size = 0;
    if (type !== 1) {
      if (array || type === 10 || type === 11 || type === 46) {
        if (body + 4 > bodyEnd) throw invalid();
        size = data.getInt32(body);
        offset = body + 4;
        if (size < 0 || size > bodyEnd - offset) throw invalid();
        body = align(offset + size);
      } else {
        size = widths[type];
        if (!size) throw invalid();
        if ((byteLane & 3) === 0) byteLane = body;
        if ((wordLane & 3) === 0) wordLane = body;
        if (size === 1) { offset = byteLane; byteLane++; }
        else if (size === 2) { offset = wordLane; wordLane += 2; }
        else { offset = body; body = align(body + size); }
        if (offset + size > bodyEnd) throw invalid();
        body = Math.max(body, align(Math.max(byteLane, wordLane)));
      }
    }
    if (type !== 46) visit({ name, type, array, offset, size }, depth++, decoder);
  }
  throw invalid();
}

export async function members(file: SourceFile): Promise<Asset[]> {
  const size = sizeOf(file);
  const header = await readFile(file, 0, Math.min(20, size));
  const head = view(header);
  if (header.length < 20 || head.getUint32(0) !== 0x6cad8f89 ||
    (header[4] ^ header[6]) !== 255 || (header[5] ^ header[7]) !== 255) throw new PlayerError('invalidIfs');
  const start = head.getUint16(4) > 1 ? 36 : 20;
  const payload = head.getInt32(16);
  if (payload <= start || payload > Math.min(16 * 1024 * 1024, size)) throw new PlayerError('range');
  const dir = await readFile(file, start, payload - start);
  const data = view(dir), stack: string[] = [], result: Asset[] = [];
  let pending: Asset | undefined, level = 0;
  function add(asset: Asset) {
    if (asset.offset < payload || asset.size < 0 || asset.size > size - asset.offset)
      throw new PlayerError('range');
    result.push(asset);
  }
  walkKbin(dir, (entry, depth) => {
    // A node with children describes a reference rather than a local archive member.
    if (pending && depth <= level) add(pending);
    pending = undefined;
    stack.length = depth;
    const name = entry.name.replaceAll('_E', '.').replaceAll('__', '_').replace(/^_(?=\d)/, '');
    stack.push(name);
    if (depth === 0 || ['_info_', '_super_'].includes(stack[1]) || entry.array ||
      (entry.type !== 20 && entry.type !== 30)) return;
    pending = { file, name: stack.slice(1).join('/'), offset: payload + data.getInt32(entry.offset),
      size: data.getInt32(entry.offset + 4) };
    level = depth;
  });
  if (pending) add(pending);
  return result;
}
