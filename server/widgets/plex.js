// Who is watching what, on the Plex servers of one or more accounts. Every setting that ends in _PLEX_API is an account.
//   BUNNXR_PLEX_API=token   and, only if its server is not found by itself, BUNNXR_PLEX_URL=http://192.168.1.10:32400
import { gather, NeedsSetup, webLink } from '../fetching.js';
export const every = 5;
export const always = 30;
export const home = true;

const RESOURCES = 'https://plex.tv/api/v2/resources?includeHttps=1&includeRelay=1';
const headers = (token) => ({ Accept: 'application/json', 'X-Plex-Token': token, 'X-Plex-Client-Identifier': 'dashy', 'X-Plex-Product': 'Dashy' });
const AGAIN = 60e3;      // how long to leave plex.tv alone after something was not found
const found = new Map(); // token -> { at, servers: [{ id, name, address, token }], failed: [text] }
const known = new Map(); // server id -> server, for the posters

// PLEX_TOKEN and PLEX_API are accounts without a name of their own.
export function accountsOf(env) {
  const all = Object.entries(env).flatMap(([setting, token]) => {
    const match = setting.match(/^(?:(.+)_)?PLEX_(?:API|TOKEN|API_TOKEN|API_KEY)$/i);
    if (!token?.trim() || !match) return [];
    const [, name] = match;
    const address = `${name ? `${name}_` : ''}PLEX_URL`.toLowerCase();
    return [{ name: name ?? 'Plex', setting, token: token.trim(), url: Object.entries(env).find(([key]) => key.toLowerCase() === address)?.[1] }];
  });
  return all.filter((a, i) => all.findIndex((b) => b.token === a.token) === i);
}

const explain = (error, setting) => (error.status === 401 ? new Error(`Plex did not accept ${setting}. It may be wrong or expired`) : error);

// Ask plex.tv which servers the account owns, then use the first address of each that answers: at home, then outside, then Plex's slow relay.
async function find({ get, json }, { name, setting, token, url }) {
  if (url) {
    const address = webLink(url);
    if (!address) throw new Error(`The address for ${setting} should start with http://`);
    const id = await get(new URL('/identity', address), { headers: headers(token), timeout: 3000 }).then((r) => r.json()).then((r) => r.MediaContainer.machineIdentifier, () => null);
    return { servers: [{ id: id ?? address, name, address, token }], failed: [] };
  }
  const devices = await json(RESOURCES, { headers: headers(token) });
  const mine = devices.filter((d) => d.owned && d.provides?.split(',').includes('server') && d.accessToken);
  if (!mine.length) throw new Error(`${setting} is an account without a Plex server of its own. Only a server's owner can see who is watching`);
  const { items, failed } = await gather(mine, (d) => d.name, async (device) => {
    const all = (device.connections ?? []).filter((c) => c.uri?.startsWith('https:'));
    for (const group of [all.filter((c) => c.local), all.filter((c) => !c.local && !c.relay), all.filter((c) => c.relay)]) {
      try {
        return [await Promise.any(group.map(async ({ uri }) => {
          await json(`${uri}/identity`, { headers: headers(device.accessToken), timeout: 3000 });
          return { id: device.clientIdentifier, name: device.name, address: uri, token: device.accessToken };
        }))];
      } catch {
        // none of these answered: try the next group
      }
    }
    throw new Error('could not be reached');
  });
  return { servers: items, failed };
}

const ask = (tools, server, path) => tools.get(new URL(path, server.address), { headers: headers(server.token), timeout: 8000 });

async function look(tools, account) {
  let state = found.get(account.token);
  const kept = Boolean(state?.servers.length);
  if (!state || (state.failed.length && Date.now() - state.at > AGAIN)) {
    state = { at: Date.now(), ...(await find(tools, account).catch((error) => ({ servers: [], failed: [explain(error, account.setting).message] }))) };
    found.set(account.token, state);
    for (const server of state.servers) known.set(server.id, server);
  }
  const results = await Promise.allSettled(state.servers.map(async (server) => {
    const { MediaContainer } = await (await ask(tools, server, '/status/sessions')).json();
    return { id: server.id, name: server.name, sessions: (MediaContainer.Metadata ?? []).map((item) => readSession(item)) };
  }));
  const broken = results.flatMap((r, i) => (r.status === 'rejected' ? [`${state.servers[i].name}: ${explain(r.reason, account.setting).message}`] : []));
  if (broken.length) {
    found.delete(account.token);
    if (kept) return look(tools, account); // it may have moved: search again, once
  }
  return { servers: results.flatMap((r) => r.value ?? []), failed: [...state.failed, ...broken] };
}

export async function load(tools) {
  const accounts = accountsOf(tools.env);
  if (!accounts.length) throw new NeedsSetup('a Plex token in a setting that ends in _PLEX_API, such as MYNAME_PLEX_API');
  const answers = await Promise.all(accounts.map((account) => look(tools, account)));
  const servers = answers.flatMap((a) => a.servers);
  const failed = answers.flatMap((a) => a.failed);
  if (!servers.length) throw new Error(failed.join('. '));
  return { servers: servers.filter((s, i) => servers.findIndex((other) => other.id === s.id) === i), failed }; // two accounts can lead to one server
}

function readSession(item) {
  const video = item.Media?.[0];
  const decision = item.TranscodeSession?.videoDecision ?? item.TranscodeSession?.audioDecision;
  const episode = item.type === 'episode';
  return {
    user: item.User?.title ?? 'Someone',
    title: item.grandparentTitle ?? item.title,
    detail: episode ? `S${item.parentIndex} E${item.index} · ${item.title}` : item.type === 'track' ? item.title : String(item.year ?? ''),
    art: [item.grandparentThumb, item.parentThumb, item.thumb].find((path) => ART.test(path ?? '')),
    paused: item.Player?.state === 'paused',
    player: item.Player?.title || item.Player?.product,
    away: item.Session?.location === 'wan',
    how: decision === 'transcode' ? 'Transcoding' : decision === 'copy' ? 'Direct stream' : 'Direct play',
    quality: video?.videoResolution && (/^\d+$/.test(video.videoResolution) ? `${video.videoResolution}p` : video.videoResolution.toUpperCase()),
    mbps: item.Session?.bandwidth ? item.Session.bandwidth / 1000 : null,
    at: item.viewOffset ?? 0, length: item.duration ?? 0,
  };
}

export const record = ({ servers }) => {
  const sessions = servers.flatMap((s) => s.sessions);
  return { 'plex/streams': sessions.length, 'plex/bandwidth': sessions.reduce((n, s) => n + (s.mbps ?? 0), 0) * 125e3 }; // bytes per second
};

const ART = /^\/library\/metadata\/\d+\/thumb\/\d+$/;

// Posters go through here so a Plex token never reaches the browser.
export async function art(tools, id, path) {
  if (!ART.test(path)) return null;
  try {
    if (!known.has(id)) await load(tools); // just started
    if (!known.has(id)) return null;
    const picture = await ask(tools, known.get(id), `/photo/:/transcode?${new URLSearchParams({ width: 120, height: 180, minSize: 1, url: path })}`);
    const type = picture.headers.get('Content-Type') ?? '';
    if (!/^image\/(jpeg|png|webp)/.test(type)) return null;
    return { type, body: Buffer.from(await picture.arrayBuffer()) };
  } catch {
    return null;
  }
}
