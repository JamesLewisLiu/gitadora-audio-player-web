export const errorCodes = [
  'noFiles', 'noTracks', 'range', 'invalidIfs', 'invalidKbin', 'invalidBgm',
  'invalidBank', 'invalidChart', 'invalidAudio', 'noSamples', 'missingParts', 'readError', 'audioError'
] as const;
export type ErrorCode = typeof errorCodes[number];

export class PlayerError extends Error {
  constructor(readonly code: ErrorCode) { super(code); }
}

export type LocalFile = { name: string; path: string; blob: Blob };
export type Asset = { file: LocalFile; name: string; offset: number; size: number };
export const loose = (file: LocalFile): Asset => ({ file, name: file.name, offset: 0, size: file.blob.size });
export const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export async function read(asset: Asset): Promise<Uint8Array<ArrayBuffer>> {
  const { blob } = asset.file;
  if (asset.offset < 0 || asset.size < 0 || asset.size > 64 * 1024 * 1024 || asset.size > blob.size - asset.offset)
    throw new PlayerError('range');
  const data = new Uint8Array(await blob.slice(asset.offset, asset.offset + asset.size).arrayBuffer());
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

export async function isPlaceholder(file: LocalFile) {
  if (file.blob.size !== 1024) return false;
  const data = view(new Uint8Array(await file.blob.slice(0, 8).arrayBuffer()));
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

export async function members(file: LocalFile): Promise<Asset[]> {
  const header = new Uint8Array(await file.blob.slice(0, 20).arrayBuffer());
  const head = view(header);
  if (header.length < 20 || head.getUint32(0) !== 0x6cad8f89 ||
    (header[4] ^ header[6]) !== 255 || (header[5] ^ header[7]) !== 255) throw new PlayerError('invalidIfs');
  const start = head.getUint16(4) > 1 ? 36 : 20;
  const payload = head.getInt32(16);
  if (payload <= start || payload > Math.min(16 * 1024 * 1024, file.blob.size)) throw new PlayerError('range');
  const dir = new Uint8Array(await file.blob.slice(start, payload).arrayBuffer());
  const data = view(dir), stack: string[] = [], result: Asset[] = [];
  let pending: Asset | undefined, level = 0;
  function add(asset: Asset) {
    if (asset.offset < payload || asset.size < 0 || asset.size > file.blob.size - asset.offset)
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
