import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { decodeBgm, renderMix } from '../src/audio.ts';
import { loose, read } from '../src/files.ts';
import { catalog, tracksFor } from '../src/library.ts';
import { collectOnline } from '../src/online.ts';
import { bgm, input, packageFiles } from './fixtures.ts';

test('online catalog reads only the IFS ranges needed for the selected mix', async t => {
  const placeholder = new Uint8Array(1024);
  new DataView(placeholder.buffer).setBigUint64(0, 0x3249085723890457n);
  const large = new Uint8Array(1_100_003).map((_, i) => i % 251);
  const fixtures = [...packageFiles(), input('contents/data/ifs_pack/d000/m0088_seq.ifs', placeholder),
    input('contents/modules/unrelated.bin', new Uint8Array(32)), input('preview.bin', bgm()), input('large.bin', large)];
  const files = new Map(await Promise.all(fixtures.map(async file =>
    ['/game/' + file.path, Buffer.from(await file.blob.arrayBuffer())] as const)));
  const requested: { path: string; range?: string }[] = [];
  const server = createServer((req, res) => {
    const path = req.url!;
    const range = req.headers.range;
    requested.push({ path, range });
    const file = files.get(path);
    if (file && range) {
      const match = /^bytes=(\d+)-(\d+)$/.exec(range)!;
      const start = Number(match[1]), end = Number(match[2]);
      if (start > end || end >= file.length) { res.writeHead(416).end(); return; }
      res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${file.length}` }).end(file.subarray(start, end + 1));
    } else if (path === '/ignored.bin') {
      res.writeHead(200).end('full response');
    } else if (path.endsWith('/') && req.headers.accept === 'application/json') {
      const entries = new Map();
      for (const [name, payload] of files) {
        if (!name.startsWith(path)) continue;
        const [component, ...rest] = name.slice(path.length).split('/');
        const is_dir = rest.length > 0;
        entries.set(component, { name: component + (is_dir ? '/' : ''), is_dir, size: payload.length });
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify([...entries.values()]));
    } else res.writeHead(404).end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;

  const songs = await catalog(...await collectOnline(origin + '/game'));
  assert.deepEqual(songs.map(({ code, title }) => [code, title]), [['0042', '音色 & 소리']]);
  assert(!requested.some(({ path }) => path.includes('/modules/') || /m0042_.*\.ifs$/.test(path)));
  assert(requested.some(({ path, range }) => path.endsWith('m0088_seq.ifs') && range === 'bytes=0-7'));
  const tracks = await tracksFor(songs[0]);
  const remote = await renderMix(tracks, tracks.backing.get('___k')!, [0, 1, 2], undefined, 'off', 0);
  const [localSong] = await catalog(packageFiles(), true);
  const local = await tracksFor(localSong);
  assert.deepEqual(remote, await renderMix(local, local.backing.get('___k')!, [0, 1, 2], undefined, 'off', 0));
  assert(requested.filter(({ path }) => path.endsWith('.ifs')).every(({ range }) => range && !range.endsWith('-')));

  const [single] = await catalog(...await collectOnline(origin + '/game/preview.bin'));
  assert.deepEqual(decodeBgm(await read((await tracksFor(single)).items[0].asset)), decodeBgm(bgm()));
  const [[largeFile]] = await collectOnline(origin + '/game/large.bin');
  assert.deepEqual(await read(loose(largeFile)), large);
  assert.deepEqual(requested.filter(item => item.path.endsWith('/large.bin') && item.range !== 'bytes=0-0')
    .map(item => item.range).sort(), ['bytes=0-524287', 'bytes=1048576-1100002', 'bytes=524288-1048575']);
  await assert.rejects(collectOnline(origin + '/ignored.bin'), { message: 'onlineRange' });
});
