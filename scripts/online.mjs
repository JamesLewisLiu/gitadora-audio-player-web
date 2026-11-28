import { createInterface } from 'node:readline/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { preview } from 'vite';
import { onlineFileName, onlineUrl, validOnlinePathSegment } from '../src/online-address.ts';

const endpoint = 'http://127.0.0.1:4173';
const host = new URL(endpoint).host;
const mount = '/_online/';

let address = process.argv[2];
if (address === undefined) {
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try { address = await input.question('Game folder or file URL: '); }
  finally { input.close(); }
}

let source, file;
try {
  source = onlineUrl(address.trim());
  file = onlineFileName(source);
  if (!file && !source.pathname.endsWith('/')) source.pathname += '/';
} catch {
  console.error('Enter a valid HTTP or HTTPS URL.');
  process.exit(1);
}

const route = mount + (file ? encodeURIComponent(file) : '');

function targetFor(path) {
  if (file) return path === route ? source : undefined;
  const pieces = path.slice(mount.length).split('/');
  const endsWithSlash = pieces.at(-1) === '';
  if (endsWithSlash) pieces.pop();
  const segments = pieces.map(part => decodeURIComponent(part));
  if (!segments.every(validOnlinePathSegment)) return;
  const target = new URL(source);
  if (segments.length) target.pathname += segments.map(encodeURIComponent).join('/') + (endsWithSlash ? '/' : '');
  return target;
}

async function forward(req, res, path) {
  const stop = new AbortController();
  res.on('close', () => stop.abort());
  try {
    const fetchSite = req.headers['sec-fetch-site'];
    if (req.method !== 'GET' || req.headers.host !== host || fetchSite && !['none', 'same-origin'].includes(fetchSite)) {
      res.writeHead(403).end();
      return;
    }
    let target;
    try { target = targetFor(path); } catch { /* Reject malformed encoding. */ }
    if (!target) { res.writeHead(404).end(); return; }
    const range = req.headers.range;
    if (range && !/^bytes=\d+-\d+$/.test(range)) { res.writeHead(416).end(); return; }
    const headers = { 'Accept-Encoding': 'identity', ...(range ? { Range: range } : { Accept: 'application/json' }) };
    // The browser supplies the per-read deadline and closes the loopback request on timeout.
    const remote = await fetch(target, { headers, redirect: 'error', signal: stop.signal });
    const json = !range && /^application\/json\b/i.test(remote.headers.get('Content-Type') ?? '');
    res.setHeader('Content-Type', json ? 'application/json; charset=utf-8' : 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    for (const key of ['Accept-Ranges', 'Content-Range']) {
      const value = remote.headers.get(key);
      if (value) res.setHeader(key, value);
    }
    res.statusCode = remote.status;
    if (remote.body) await pipeline(Readable.fromWeb(remote.body), res);
    else res.end();
  } catch {
    if (!res.headersSent && !res.destroyed) res.writeHead(502).end();
    else res.destroy();
  }
}

await preview({
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, cors: false },
  plugins: [{ name: 'local-online-source', configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      const path = req.url.split('?')[0];
      if (path.startsWith(mount)) void forward(req, res, path);
      else next();
    });
  } }]
});
console.log('Open ' + endpoint + '/?online=' + encodeURIComponent(route));
