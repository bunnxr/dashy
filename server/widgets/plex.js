// What each Plex account is watching right now. Every setting that ends in _PLEX_API is an account:
//   BUNNXR_PLEX_API=token   and, only if its server is not found by itself, BUNNXR_PLEX_URL=http://192.168.1.10:32400
// The server may be somebody else's. Plex tells only a server's owner what is being played, but every account may see
// how far it is in what it watches: when that moves, it is being watched.
import { NeedsSetup, webLink } from '../fetching.js';
export const every = 10;
export const home = true;

const PLEX = 'https://plex.tv/api/v2';
const headers = (token) => ({ Accept: 'application/json', 'X-Plex-Token': token, 'X-Plex-Client-Identifier': 'dashy', 'X-Plex-Product': 'Dashy' });
const AGAIN = 60e3;       // how long to leave plex.tv alone before looking for servers again
const MOVING = 90e3;      // watching: it moved this recently
const found = new Map();  // token -> { at, me: { id, name, photo }, servers, error }
const places = new Map(); // account, server and title -> { offset, seen, moved }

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

// Who the account is, and the servers it may use: its own and the ones shared with it.
async function find({ json }, { setting, token, url }) {
  const ask = (path) => json(PLEX + path, { headers: headers(token) }).catch((error) => {
    throw error.status === 401 ? new Error(`Plex did not accept ${setting}`) : error;
  });
  const user = await ask('/user');
  const me = { id: String(user.id), name: user.friendlyName || user.title || user.username, photo: user.thumb };
  if (url) {
    if (!webLink(url)) return { me, servers: [], error: `The address for ${setting} should start with http://` };
    return { me, servers: [{ id: url, owned: false, address: url, token }] };
  }
  const devices = (await ask('/resources?includeHttps=1&includeRelay=1')).filter((d) => d.provides?.split(',').includes('server') && d.accessToken);
  const servers = (await Promise.all(devices.map((device) => connect(json, device)))).filter(Boolean);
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

const titleOf = (item) => item.grandparentTitle ?? item.title; // the show, not the episode

// { title, at } of what this account watches on this server, or null.
async function watching(tools, server, me) {
  const items = async (path) => (await tools.json(new URL(path, server.address), { headers: headers(server.token), timeout: 8000 })).MediaContainer?.Metadata ?? [];
  if (!server.closed) {
    try {
      const mine = (await items('/status/sessions')).find(({ User }) => String(User?.id) === me.id || (server.owned && String(User?.id) === '1'));
      return mine ? { title: titleOf(mine), at: Date.now() } : null;
    } catch (error) {
      if (![401, 403, 404].includes(error.status)) throw error;
      server.closed = true; // not the owner: from now on only the progress
    }
  }
  const now = Date.now();
  let newest = null;
  for (const item of await items('/hubs/continueWatching/items')) {
    const key = `${me.id} ${server.id} ${item.ratingKey}`;
    const old = places.get(key);
    const offset = item.viewOffset ?? 0;
    // Only a change since a moment ago says "now". After a long pause between two looks it could have been any time.
    const moved = old && offset !== old.offset && now - old.seen < MOVING ? now : old?.moved ?? 0;
    places.set(key, { offset, seen: now, moved });
    const at = Math.max(moved, offset ? (item.lastViewedAt ?? 0) * 1000 : 0);
    if (now - at < MOVING && at > (newest?.at ?? 0)) newest = { title: titleOf(item), at };
  }
  return newest;
}

async function look(tools, account) {
  let state = found.get(account.token);
  if (!state || (state.error && Date.now() - state.at > AGAIN)) {
    state = { at: Date.now(), ...(await find(tools, account).catch((error) => ({ me: state?.me, servers: [], error: error.message }))) };
    found.set(account.token, state);
  }
  const { me, servers } = state;
  const results = await Promise.allSettled(servers.map((server) => watching(tools, server, me)));
  if (servers.length) state.error = results.every((r) => r.status === 'rejected') ? 'The Plex server did not answer' : null;
  const [now] = results.flatMap((r) => r.value ?? []).sort((a, b) => b.at - a.at);
  return { id: me?.id, name: account.name ?? me?.name ?? 'Plex', photo: Boolean(me?.photo), title: now?.title ?? null, error: state.error };
}

export async function load(tools) {
  const accounts = accountsOf(tools.env);
  if (!accounts.length) throw new NeedsSetup('a Plex token in a setting that ends in _PLEX_API, such as MYNAME_PLEX_API');
  return { people: await Promise.all(accounts.map((account) => look(tools, account))) };
}

// The account's picture. It goes through here, so the browser never talks to Plex.
export async function photo(tools, id) {
  const who = () => [...found.values()].find((state) => state.me?.id === id)?.me;
  try {
    if (!who()) await load(tools); // just started
    const url = who()?.photo;
    if (!/^https:\/\/([a-z0-9-]+\.)*plex\.tv\//.test(url ?? '')) return null;
    const picture = await tools.get(url);
    const type = picture.headers.get('Content-Type') ?? '';
    if (!/^image\/(jpeg|png|webp|gif)/.test(type)) return null;
    return { type, body: Buffer.from(await picture.arrayBuffer()) };
  } catch {
    return null;
  }
}
