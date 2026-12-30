// The server. Settings come from settings.env in the data folder, what is on the pages from config.js (or a config.js in that folder).
//   GET  /, /feed, ...             the page
//   GET  /a/<version>/...          its scripts, styles and font (kept by the browser until they change)
//   GET  /api/live?keys=a,b        an open stream: each widget's data now, and again whenever it changes
//   POST /api/refresh?keys=a,b     ask the sources again now
//   POST /api/docker?host=&id=&action=   start, stop or restart a container. This and the next are all that change something elsewhere
//   POST /api/network?id=&action=        block, allow, pin or unpin a device, or give it an alias (&name=), in UniFi
//   POST /plex/<PLEX_WEBHOOK>      Plex says that somebody plays, pauses or stops. The only thing that needs no login from outside
//   GET  /api/plex/cover?id=       the cover of what is being watched
import { createHash, timingSafeEqual } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, watchFile } from 'node:fs';
import http from 'node:http';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { isAllowed } from './access.js';
import { openHistory } from './history.js';
import { findIcons } from './icons.js';
import { createLayout } from './layout.js';
import { createLive } from './live.js';
import { announce, localName } from './local-name.js';
import { tools as makeTools } from './fetching.js';
import { typesOff, unknown } from './features.js';
import { loadSources, sources } from './widgets/index.js';

const ROOT = join(import.meta.dirname, '..');
const DATA = process.env.DASHY_DATA || join(ROOT, 'data');
mkdirSync(DATA, { recursive: true });
const settings = join(DATA, 'settings.env');
if (!existsSync(settings)) copyFileSync(join(ROOT, 'settings.example.env'), settings);
const env = { ...process.env };
// Every widget reads from this one object, so new settings work as soon as they are in it.
function readSettings() {
  const now = parseEnv(readFileSync(settings, 'utf8'));
  for (const name of Object.keys(env)) if (!(name in process.env) && !(name in now)) delete env[name];
  for (const [name, value] of Object.entries(now)) if (!(name in process.env)) env[name] = value;
}
readSettings();
if (unknown(env).length) console.log(`FEATURES names something that does not exist: ${unknown(env).join(', ')}`);
await loadSources(env);

const own = join(DATA, 'config.js');
const { default: config } = await import(pathToFileURL(existsSync(own) ? own : join(ROOT, 'config.js')));
const layout = createLayout(config, env);
const history = openHistory(join(DATA, 'dashy.db'));
const tools = makeTools(env, history);
const live = createLive({ layout, tools, history });

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const SAFE = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://i.ytimg.com data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
};

// Everything in web/ is read once. Its address holds a version made from the contents, so it never has to be checked again.
const files = new Map(readdirSync(join(ROOT, 'web'), { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && TYPES[extname(f.name)])
  .map((f) => join(f.parentPath, f.name))
  .map((path) => [path.slice(join(ROOT, 'web').length + 1).replaceAll('\\', '/'), readFileSync(path)]));
// Only the widgets that are on. web/widgets/index.js lists them, and is made here.
const off = typesOff(env);
for (const name of [...files.keys()]) if (off.has(name.match(/^widgets\/(\w+)\.js$/)?.[1])) files.delete(name);
const drawers = [...files.keys()].flatMap((name) => name.match(/^widgets\/(\w+)\.js$/)?.[1] ?? []).filter((type) => sources[type]);
files.set('widgets/index.js', Buffer.from(`${drawers.map((type) => `import * as ${type} from './${type}.js';\n`).join('')}export const widgets = { ${drawers.join(', ')} };\n`));
const version = [...files].reduce((h, [name, body]) => h.update(name).update(body), createHash('sha256')).digest('hex').slice(0, 10);
const base = `/a/${version}`;
const values = {
  title: config.title, base,
  preload: [...files.keys()].filter((f) => f.endsWith('.js')).map((f) => `<link rel="modulepreload" href="${base}/${f}">`).join(''),
};
const drawn = { ...layout.forBrowser(), icons: await findIcons(layout.icons, join(ROOT, 'web/icons'), join(DATA, 'icons')) };
// An open page that hears another edition than its own loads itself again: after an update, or a change of config.js.
const edition = createHash('sha256').update(version).update(JSON.stringify(drawn)).digest('hex').slice(0, 10);
values.layout = JSON.stringify({ ...drawn, edition }).replace(/</g, '\\u003c');
const page = readFileSync(join(ROOT, 'web/index.html'), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, name) => values[name]);

const digest = (text) => createHash('sha256').update(text).digest();
const isHook = (request, pathname) => request.method === 'POST' && sources.plex && env.PLEX_WEBHOOK?.length >= 16 && pathname.startsWith('/plex/')
  && timingSafeEqual(digest(pathname.slice(6)), digest(env.PLEX_WEBHOOK));

// Plex sends a form: the message, and sometimes a picture that is not used.
async function readHook(request) {
  const parts = [];
  let size = 0;
  for await (const part of request) {
    if ((size += part.length) > 5e6) throw new Error('too big');
    parts.push(part);
  }
  const form = await new Response(Buffer.concat(parts), { headers: { 'Content-Type': request.headers['content-type'] ?? '' } }).formData();
  return JSON.parse(form.get('payload'));
}

async function handle(request, response) {
  const answer = (status, body, headers) => response.writeHead(status, { 'Cache-Control': 'no-store', ...SAFE, ...headers }).end(body);
  try {
    const { pathname, searchParams } = new URL(request.url, 'http://x');
    if (isHook(request, pathname)) {
      const message = await readHook(request).catch(() => null);
      if (!message) return answer(400, 'Not from Plex');
      answer(200, 'Thanks');
      if (await sources.plex.hear(tools, message)) live.soon('plex');
      return;
    }
    if (!(await isAllowed(request, env))) return answer(403, 'Not logged in');
    if (pathname === '/api/refresh' && request.method === 'POST') {
      // Another website cannot send this header without asking first, and is never allowed to.
      if (!request.headers['x-dashy']) return answer(403, 'Not from the page');
      live.refresh((searchParams.get('keys') ?? '').split(','));
      return answer(204);
    }
    if ((pathname === '/api/docker' || pathname === '/api/network') && request.method === 'POST') {
      if (!request.headers['x-dashy']) return answer(403, 'Not from the page');
      const { act } = sources[pathname.slice(5)] ?? {};
      if (!act) return answer(404, 'Not found');
      const failed = await act(tools, Object.fromEntries(searchParams));
      live.soon(pathname.slice(5));
      return failed ? answer(409, failed) : answer(204);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return answer(405, 'GET only');
    if (pathname === '/api/live') {
      response.writeHead(200, { ...SAFE, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      response.write(`event: edition\ndata: ${edition}\n\n`);
      return live.watch(response, (searchParams.get('keys') ?? '').split(','), searchParams.has('demo'));
    }
    if (pathname === '/api/plex/cover' && sources.plex) {
      const picture = await sources.plex.cover(tools, searchParams.get('id') ?? '');
      return picture ? answer(200, picture.body, { 'Content-Type': picture.type, 'Cache-Control': 'private, max-age=86400' }) : answer(404, 'No picture');
    }
    if (pathname.startsWith('/api/')) return answer(404, 'Not found');
    const file = pathname.startsWith(`${base}/`) ? pathname.slice(base.length + 1) : `static${pathname}`;
    if (files.has(file)) {
      return answer(200, files.get(file), { 'Content-Type': TYPES[extname(file)], 'Cache-Control': file.startsWith('static/') && !pathname.startsWith(base) ? 'private, max-age=3600' : 'private, max-age=31536000, immutable' });
    }
    if (pathname.includes('.') || pathname.startsWith('/a/')) return answer(404, 'Not found');
    return answer(200, page, { 'Content-Type': 'text/html; charset=utf-8' });
  } catch (error) {
    console.error(request.url, error);
    if (!response.headersSent) answer(500, 'Something went wrong. See the log.');
  }
}

const server = http.createServer(handle);
const port = Number(env.PORT) || 8790;
server.on('error', (error) => { console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use` : error); process.exit(1); });
server.listen(port, env.HOST || '0.0.0.0', () => { console.log(`Dashy is on http://localhost:${port}  (settings: ${settings})`); live.start(); });

// http://dashy.local, without a number behind it: that is port 80. If something else has that port, the name works with the number.
const name = localName(env);
if (name) {
  announce(name, env.HOST);
  if (port !== 80) {
    http.createServer(handle)
      .on('error', (error) => console.log(`Port 80 cannot be used (${error.code}), so it is http://${name}:${port}`))
      .listen(80, env.HOST || '0.0.0.0', () => console.log(`Dashy is on http://${name}`));
  }
}

// Saving settings.env or config.js is enough. Most settings work at once; the rest needs a new start, which systemd gives.
const place = () => `${env.HOST} ${env.PORT} ${env.LOCAL_NAME} ${env.FEATURES}`;
function startAgain(why) {
  if (!process.env.INVOCATION_ID) return console.log(`${why}: start Dashy again to use it`); // not started by systemd
  console.log(`${why}: starting again`);
  history.close();
  process.exit(0);
}
const onSave = (path, use) => watchFile(path, { interval: 2000 }, async (now, before) => {
  if (!now.mtimeMs && !before.mtimeMs) return; // still not there
  try { await use(Boolean(now.mtimeMs)); } catch (error) { console.error(`${path} has a mistake, so the old one stays in use:`, error.message); }
});
onSave(settings, (there) => {
  if (!there) return; // an editor may be in the middle of saving
  const old = place();
  readSettings();
  if (place() !== old) return startAgain('Another port, address, name or choice of features');
  console.log('New settings are in use');
  live.again();
});
onSave(own, async (there) => {
  if (there) createLayout((await import(`${pathToFileURL(own)}?${Date.now()}`)).default, env); // only to see whether it works
  startAgain('Another config.js');
});

process.on('unhandledRejection', (error) => console.error('Unexpected:', error));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { history.close(); process.exit(0); });
