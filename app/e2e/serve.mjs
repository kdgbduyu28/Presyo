// Serves the built web app (dist/) with the test prices (data.mjs), on this machine only.
// Like the real host, any other unknown path gets index.html with status 200, missing data included.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DATA } from './data.mjs';

const ROOT = fileURLToPath(new URL('../dist', import.meta.url));
const PORT = Number(process.env.PORT ?? 4173);

const TYPES = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
};

if (!existsSync(join(ROOT, 'index.html'))) {
  console.error('dist/ is missing. Run `npm run build:web` first.');
  process.exit(1);
}

createServer((req, res) => {
  let path = '/';
  try {
    path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    // A malformed address gets the app, like any other unknown path.
  }
  const isData = path.startsWith('/data/');
  const data = isData ? DATA.get(path.slice('/data/'.length)) : undefined;
  if (data) {
    res.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' }).end(data);
    return;
  }
  let file = normalize(join(ROOT, path));
  // A build made after the ingest has real prices in dist/data: never use those here.
  if (isData || !file.startsWith(ROOT + sep) || !existsSync(file) || !statSync(file).isFile()) file = join(ROOT, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log(`Presyo on http://127.0.0.1:${PORT}`));
