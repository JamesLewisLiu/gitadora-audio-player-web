// All fixture bytes are generated from synthetic values.
import type { LocalFile } from '../src/files.ts';

const utf8 = new TextEncoder();
const put = (data: Uint8Array, offset: number, text: string) => data.set(utf8.encode(text), offset);
export const input = (path: string, bytes: Uint8Array<ArrayBuffer>): LocalFile =>
  ({ name: path.split('/').at(-1)!, path, blob: new Blob([bytes]) });

export function bgm(channels = 2, size = 12000) {
  const bytes = new Uint8Array(32 + size), data = new DataView(bytes.buffer);
  put(bytes, 0, 'BMP');
  data.setUint32(4, size);
  data.setUint16(16, channels, true);
  data.setUint16(18, 16, true);
  data.setUint32(20, 8000);
  bytes.fill(0x80, 32);
  return bytes;
}

export function bank(marker = 'GDXG', id = 7) {
  const bytes = new Uint8Array(152 + 2048), data = new DataView(bytes.buffer);
  put(bytes, 0, 'VA3W');
  put(bytes, 64, marker);
  data.setUint32(8, 1, true);
  data.setUint32(20, 88, true);
  data.setUint32(24, 152, true);
  data.setUint16(80, id, true);
  data.setUint32(92, 2048, true);
  data.setUint16(96, 1, true);
  data.setUint16(98, 16, true);
  data.setUint32(100, 8000, true);
  bytes[112] = 127;
  bytes[113] = 64;
  data.setUint16(114, id, true);
  put(bytes, 120, 'Synthetic voice');
  for (let i = 152; i < bytes.length; i++) bytes[i] = i % 32 < 16 ? 0x11 : 0x99;
  return bytes;
}

type ChartData = { part: number; level: number; ticks: number[]; id?: number; duration?: number };
export function sq3(entries: ChartData[]) {
  const length = entries.reduce((sum, item) => sum + 48 + 64 * item.ticks.length, 32);
  const bytes = new Uint8Array(length), data = new DataView(bytes.buffer);
  put(bytes, 0, 'SEQP');
  data.setUint32(16, 32, true);
  data.setUint32(24, entries.length, true);
  let offset = 32;
  for (const item of entries) {
    const start = offset + 16, size = 48 + 64 * item.ticks.length;
    data.setUint32(offset, size, true);
    put(bytes, start, 'SQ3T');
    data.setUint32(start + 12, 32, true);
    data.setUint32(start + 16, item.ticks.length, true);
    bytes[start + 22] = item.level;
    bytes[start + 23] = item.part;
    data.setUint16(start + 24, 1000, true);
    data.setUint32(start + 28, 64, true);
    for (const [index, tick] of item.ticks.entries()) {
      const p = start + 32 + index * 64;
      data.setUint32(p, tick, true);
      bytes[p + 4] = 0x10;
      data.setUint32(p + 32, item.id ?? 7, true);
      data.setUint32(p + 36, item.duration ?? 50, true);
      bytes[p + 45] = 127;
    }
    offset += size;
  }
  return bytes;
}

type Member = { name: string; bytes: Uint8Array; linked?: boolean };
export function ifs(entries: Member[]) {
  const nodes: number[] = [], values: number[] = [];
  function node(type: number, name: string) {
    nodes.push(type, name.length - 1);
    nodes.push(...utf8.encode(name));
  }
  function integer(value: number) {
    values.push((value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255);
  }
  node(1, 'imgfs');
  let offset = 0;
  for (const member of entries) {
    node(20, member.name.replaceAll('_', '__').replaceAll('.', '_E'));
    integer(offset);
    integer(member.bytes.length);
    if (member.linked) { node(1, '_i'); nodes.push(190); }
    else offset += member.bytes.length;
    nodes.push(190);
  }
  nodes.push(190, 191);
  // KBin uncompressed node descriptors are padded to a 32-bit boundary.
  while (nodes.length % 4) nodes.push(0);
  const directory = 20 + 8 + nodes.length + 4 + values.length;
  const result = new Uint8Array(directory + offset), view = new DataView(result.buffer);
  view.setUint32(0, 0x6cad8f89);
  view.setUint16(4, 1);
  view.setUint16(6, 0xfffe);
  view.setUint32(16, directory);
  result.set([0xa0, 0x45, 0xa0, 0x5f], 20);
  view.setUint32(24, nodes.length);
  result.set(nodes, 28);
  view.setUint32(28 + nodes.length, values.length);
  result.set(values, 32 + nodes.length);
  offset = directory;
  for (const member of entries) {
    if (member.linked) continue;
    result.set(member.bytes, offset);
    offset += member.bytes.length;
  }
  return result;
}

export function packageFiles() {
  const score = sq3([{ part: 1, level: 4, ticks: [90, 150, 320] }, { part: 2, level: 3, ticks: [280] }]);
  const drums = sq3([{ part: 0, level: 4, ticks: [125], id: 0xfff0 }]);
  const videoGame = 'contents/data/';
  return [
    input(videoGame + 'ifs_pack/d000/m0042_bgm.ifs', ifs(['___k', 'd_bk', 'd__k', '_gbk'].map(mode =>
      ({ name: 'bgm0042' + mode + '.bin', bytes: bgm() })))),
    input(videoGame + 'ifs_pack/d000/m0042_seq.ifs', ifs([
      { name: 'g0042.sq3', bytes: sq3([{ part: 1, level: 0, ticks: [50] }]) },
      { name: 'd0042.sq3', bytes: drums }, { name: 'spu0042g.va3', bytes: bank('GDXH') },
      { name: 'spu0042d.va3', bytes: bank() }
    ])),
    input(videoGame + 'ifs_pack/d000/m0042_seq-p0.ifs', ifs([
      { name: 'g0042.sq3', bytes: score }, { name: 'spu0042g.va3', bytes: new Uint8Array(30000), linked: true }
    ])),
    input(videoGame + 'product/xml/mdb_xg.xml', utf8.encode('<mdb><mdb_data><music_id>42</music_id><title_name>音色 &amp; 소리</title_name></mdb_data></mdb>'))
  ];
}
