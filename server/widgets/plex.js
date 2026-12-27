// What each Plex account is watching right now. Every setting that ends in _PLEX_API is an account:
//   BUNNXR_PLEX_API=token   and, only if its server is not found by itself, BUNNXR_PLEX_URL=http://192.168.1.10:32400
// The server may be somebody else's. Plex tells only a server's owner what is being played, but every account may see
// how far it is in what it watches: when that moves, it is being watched. That is slow and a guess. Better, in this order:
//   TAUTULLI_URL   the owner's Tautulli, where the accounts may look as guests: exact, within seconds (server/tautulli.js)
//   PLEX_WEBHOOK   the server says at once when an account plays, pauses and stops. Needs Plex Pass
import { createHash } from 'node:crypto';
import { NeedsSetup, webLink } from '../fetching.js';
import { picture, playing } from '../tautulli.js';
export const every = 3;
// Guessing needs to have looked before, so also when no page is open. Tautulli knows at once, so then it is left alone.
let guessing = false;
export const always = (env) => (env.TAUTULLI_URL && !guessing ? null : 30);
export const home = true;

const PLEX = 'https://plex.tv/api/v2';
export const headers = (token) => ({ Accept: 'application/json', 'X-Plex-Token': token, 'X-Plex-Client-Identifier': 'dashy', 'X-Plex-Product': 'Dashy' });
const AGAIN = 60e3;       // how long to leave plex.tv alone before looking for servers again
const MOVING = 90e3;      // watching: it moved this recently
const found = new Map();  // token -> { at, me: { id, name, photo }, servers, error }
const GUESS = 10e3;       // how often a Plex server is asked. It is often somebody else's
const SEARCH = 30e3;      // and how often its whole library is searched for what was played last
const STILL = 25e3;       // paused: it has not moved for this long. Players report every 10 seconds
const places = new Map(); // account, server and title -> { offset, since, seen, moved }

// PLEX_TOKEN and PLEX_API are accounts without a name of their own.
export function accountsOf(env) {
  const all = Object.entries(env).flatMap(([setting, token]) => {
    const match = setting.match(/^(?:(.+)_)?PLEX_(?:API|TOKEN|API_TOKEN|API_KEY)$/i);
    if (!token?.trim() || !match) return [];
    const name = match[1];
    const address = `${name ? `${name}_` : ''}PLEX_URL`.toLowerCase();
    return [{ name, setting, token: token.trim(), url: Object.entries(env).find(([key]) => key.toLowerCase() === address)?.[1] }];
  });
  return all.filter((a, i) => all.findIndex((b) => b.token === a.token) === i);
}

const askPlex = ({ json }, { setting, token }, path) => json(PLEX + path, { headers: headers(token) }).catch((error) => {
  throw error.status === 401 ? new Error(`Plex did not accept ${setting}`) : error;
});

async function whoIs(tools, account) {
  const user = await askPlex(tools, account, '/user');
  return { id: String(user.id), name: user.friendlyName || user.title || user.username, photo: user.thumb, names: [user.username, user.title, user.friendlyName, user.email].filter(Boolean).map((n) => n.toLowerCase()) };
}

// Who the account is, and the servers it may use: its own and the ones shared with it.
export async function find(tools, account) {
  const { setting, token, url } = account;
  const me = await whoIs(tools, account);
  if (url) {
    if (!webLink(url)) return { me, servers: [], error: `The address for ${setting} should start with http://` };
    return { me, servers: [{ id: url, owned: false, address: url, token }] };
  }
  const devices = (await askPlex(tools, account, '/resources?includeHttps=1&includeRelay=1')).filter((d) => d.provides?.split(',').includes('server') && d.accessToken);
  const servers = (await Promise.all(devices.map((device) => connect(tools.json, device)))).filter(Boolean);
  return { me, servers, error: servers.length ? null : devices.length ? 'The Plex server could not be reached' : 'No Plex server is shared with this account' };
}

// The first address that answers: at home, then outside, then Plex's slow relay.
async function connect(json, { clientIdentifier: id, owned, publicAddressMatches, accessToken: token, connections = [] }) {
  const all = connections.filter((c) => c.uri?.startsWith('https:'));
  const near = owned || publicAddressMatches; // the home addresses of somebody else's house lead nowhere from here
  for (const group of [all.filter((c) => c.local && near), all.filter((c) => !c.local && !c.relay), all.filter((c) => c.relay)]) {
    try {
      return await Promise.any(group.map(async ({ uri }) => {
        await json(`${uri}/identity`, { headers: headers(token), timeout: 4000 });
        return { id, owned, address: uri, token };
      }));
    } catch {
      // none of these answered: try the next group
    }
  }
  return null;
}

// The show with its season, number and episode title; a film has only a title.
export function nameOf({ grandparentTitle: show, parentIndex: season, index: number, title }) {
  if (!show) return { title, detail: null };
  const place = [season != null && `S${season}`, number != null && `E${number}`].filter(Boolean).join(' ');
  return { title: show, detail: [place, title].filter(Boolean).join(' · ') };
}

// The episode and the film this account played last. Continue Watching leaves out what has only just been started.
export const NEWEST = [4, 1].map((type) => `/library/all?type=${type}&sort=lastViewedAt:desc&X-Plex-Container-Start=0&X-Plex-Container-Size=1`);

const progress = (item) => ({ position: item.viewOffset ?? 0, length: item.duration ?? 0 });

// ---- Covers ----

const covers = new Map(); // id -> how to get the picture. The page only knows the id, so it cannot ask for anything else

// The address of a title's cover on the page: the show's, or the film's own. Null when it has none.
function coverOf({ grandparentThumb, thumb }, from, get) {
  const path = grandparentThumb || thumb;
  if (!/^\/library\/(metadata|collections|parts)\/[\w/-]+$/.test(path ?? '')) return null;
  const id = createHash('sha256').update(`${from} ${path}`).digest('hex').slice(0, 16);
  covers.delete(id); // the newest last
  covers.set(id, (tools) => get(tools, path));
  if (covers.size > 50) covers.delete(covers.keys().next().value);
  return `/api/plex/cover?id=${id}`;
}

// Small, or as it is when the server does not make small ones for this account.
const fromServer = (server, item) => coverOf(item, server.id, async ({ get }, path) => {
  const ask = (at) => get(new URL(at, server.address), { headers: { ...headers(server.token), Accept: 'image/*' }, timeout: 8000 });
  return ask(`/photo/:/transcode?${new URLSearchParams({ width: 160, height: 240, minSize: 1, upscale: 1, url: path })}`).catch(() => ask(path));
});

// { title, detail, cover, paused, position, length, at } of what this account watches on this server, or null.
async function watching(tools, server, me) {
  const items = async (path) => (await tools.json(new URL(path, server.address), { headers: headers(server.token), timeout: 8000 })).MediaContainer?.Metadata ?? [];
  if (!server.closed) {
    try {
      const mine = (await items('/status/sessions')).find(({ User }) => String(User?.id) === me.id || (server.owned && String(User?.id) === '1'));
      return mine ? { ...nameOf(mine), ...progress(mine), cover: fromServer(server, mine), paused: mine.Player?.state === 'paused', at: Date.now() } : null;
    } catch (error) {
      if (![401, 403, 404].includes(error.status)) throw error;
      server.closed = true; // not the owner: from now on only the progress
    }
  }
  const now = Date.now();
  let newest = null;
  const list = await items('/hubs/continueWatching/items');
  // These search the whole library, so not every time.
  if (now - (server.newestAt ?? 0) >= SEARCH) {
    server.newestAt = now;
    server.newest = (await Promise.all(NEWEST.map((path) => items(path).catch(() => [])))).flat();
  }
  const listed = new Set(list.map((item) => item.ratingKey));
  for (const item of [...list, ...server.newest.filter((other) => !listed.has(other.ratingKey))]) {
    const key = `${me.id} ${server.id} ${item.ratingKey}`;
    const old = places.get(key);
    const offset = item.viewOffset ?? 0;
    // Only a change since a moment ago says "now". After a long pause between two looks it could have been any time.
    const moved = old && offset !== old.offset && now - old.seen < MOVING ? now : old?.moved ?? 0;
    const since = old && offset === old.offset ? old.since : now; // how long it has been at this point
    places.set(key, { offset, since, seen: now, moved });
    const at = Math.max(moved, offset ? (item.lastViewedAt ?? 0) * 1000 : 0);
    if (now - at < MOVING && at > (newest?.at ?? 0)) newest = { ...nameOf(item), ...progress(item), cover: fromServer(server, item), paused: now - since > STILL, at };
  }
  return newest;
}

// ---- Webhooks ----

const told = new Map(); // account id -> what the last webhook said: { title, ..., paused, at } or null after a stop
const FORGET = 3 * 3600e3; // a pause this long is a stop that never arrived

const avatar = (url) => url?.match(/users\/([^/?]+)/)?.[1];
const same = (me, account) => String(account.id) === me.id || (avatar(me.photo) && avatar(me.photo) === avatar(account.thumb)) || (account.title && me.names.includes(account.title.toLowerCase()));

// One message from Plex. Returns whether it changed anything.
export async function hear({ json }, { event, Account: account, Server: from, Metadata: item }) {
  if (!account || !item || !/^media\.(play|pause|resume|stop|scrobble)$/.test(event)) return false;
  const state = [...found.values()].find(({ me }) => me && same(me, account));
  if (!state) { console.log(`Plex webhook: ${event} from an account without a token here`); return false; }
  console.log(`Plex webhook: ${event} from ${state.me.name}`);
  if (event === 'media.stop') { told.set(state.me.id, null); return true; }
  const now = { ...nameOf(item), ...progress(item), paused: event === 'media.pause', at: Date.now() };
  const before = told.get(state.me.id);
  if (before?.key === item.ratingKey) { // what this message leaves out is known from the last one
    now.length ||= before.length;
    if (item.viewOffset == null) now.position = current(before).position;
  }
  told.set(state.me.id, Object.assign(now, { key: item.ratingKey }));
  const server = state.servers?.find((s) => s.id === from?.uuid);
  if (server) now.cover = fromServer(server, item);
  if (server && (!now.length || (item.viewOffset == null && !before))) {
    const whole = await json(new URL(`/library/metadata/${encodeURIComponent(item.ratingKey)}`, server.address), { headers: headers(server.token), timeout: 5000 }).then((r) => r.MediaContainer?.Metadata?.[0], () => null);
    now.length ||= whole?.duration ?? 0;
    if (item.viewOffset == null && !before) now.position = whole?.viewOffset ?? 0;
  }
  return true;
}

// While it plays, the position moves with the clock.
function current({ key, at, ...now }) {
  const gone = Date.now() - at;
  if (now.paused) return gone > FORGET ? null : now;
  if (gone > (now.length ? now.length - now.position + 120e3 : FORGET)) return null; // it is over, and the stop never arrived
  return { ...now, position: now.length ? Math.min(now.length, now.position + gone) : now.position };
}

// The last word on what is wrong with Tautulli, so the log says it once and not every 3 seconds.
const notes = new Map();
function note(account, text) {
  if (text && notes.get(account.token) !== text) console.log(`${account.setting}: ${text}`);
  notes.set(account.token, text);
}

const cardOf = (account, me) => ({ id: me?.id, name: account.name ?? me?.name ?? 'Plex' });

// From Tautulli. Then only the name comes from Plex, and no server is looked for.
async function lookThere(tools, account) {
  const known = found.get(account.token);
  const [now] = await Promise.all([
    playing(tools, account.token, accountsOf(tools.env).map((a) => a.token)), // asks every 10 or 20 seconds at most
    known?.me || Date.now() - (known?.at ?? 0) < AGAIN || whoIs(tools, account).then((me) => ({ me }), () => ({ error: 'Plex did not answer' })).then((who) => found.set(account.token, { at: Date.now(), ...who })),
  ]);
  const { item, ...rest } = now ?? {};
  return { ...cardOf(account, found.get(account.token)?.me), title: null, ...(item && { ...nameOf(item), cover: coverOf(item, 'tautulli', (t, path) => picture(t, account.token, path)) }), ...rest, error: null };
}

async function look(tools, account) {
  if (!tools.env.TAUTULLI_URL) return guess(tools, account);
  try {
    const card = await lookThere(tools, account);
    note(account, null);
    return card;
  } catch (error) {
    note(account, error.message);
    return { ...(await guess(tools, account)), note: error.message };
  }
}

async function guess(tools, account) {
  let state = found.get(account.token);
  if (!state?.servers || (state.error && Date.now() - state.at > AGAIN)) {
    state = { at: Date.now(), ...(await find(tools, account).catch((error) => ({ me: state?.me, servers: [], error: error.message }))) };
    found.set(account.token, state);
  }
  const { me, servers } = state;
  const card = cardOf(account, me);
  if (told.has(me?.id)) return { ...card, title: null, ...(told.get(me.id) && current(told.get(me.id))), error: null };
  if (state.results && Date.now() - state.asked < GUESS) return { ...card, ...state.results };
  state.asked = Date.now();
  const results = await Promise.allSettled(servers.map((server) => watching(tools, server, me)));
  if (servers.length) state.error = results.every((r) => r.status === 'rejected') ? 'The Plex server did not answer' : null;
  const [now] = results.flatMap((r) => r.value ?? []).sort((a, b) => b.at - a.at);
  const { at, ...watched } = now ?? { title: null };
  state.results = { ...watched, error: state.error };
  return { ...card, ...state.results };
}

export async function load(tools) {
  const accounts = accountsOf(tools.env);
  if (!accounts.length) throw new NeedsSetup('a Plex token in a setting that ends in _PLEX_API, such as MYNAME_PLEX_API');
  const people = await Promise.all(accounts.map((account) => look(tools, account)));
  guessing = people.some((p) => p.note);
  return { people };
}

const pictures = new Map(); // id -> the picture, so the server makes it once and not for each phone and computer

// The picture of a cover. It goes through here, so the browser never talks to Plex and never sees a token.
export async function cover(tools, id) {
  try {
    if (pictures.has(id)) return pictures.get(id);
    if (!covers.has(id)) await load(tools); // just started
    const answer = await covers.get(id)?.(tools);
    const type = answer?.headers.get('Content-Type') ?? '';
    if (!/^image\/(jpeg|png|webp|gif)/.test(type)) { answer?.body?.cancel(); return null; }
    const picture = { type, body: Buffer.from(await answer.arrayBuffer()) };
    if (picture.body.length < 300e3) pictures.set(id, picture);
    if (pictures.size > 20) pictures.delete(pictures.keys().next().value);
    return picture;
  } catch {
    return null;
  }
}
