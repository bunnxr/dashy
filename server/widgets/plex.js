// Who is watching what on the Plex server.
import { webLink } from '../fetching.js';
export const every = 5;
export const always = 30;
export const home = true;

const RESOURCES = 'https://plex.tv/api/v2/resources?includeHttps=1&includeRelay=1';
const headers = (token) => ({ Accept: 'application/json', 'X-Plex-Token': token, 'X-Plex-Client-Identifier': 'dashy', 'X-Plex-Product': 'Dashy' });
let server; // { name, address, token }, found once and kept until it stops answering

// Ask plex.tv where the server is, then use the first address that answers: at home, then outside, then Plex's slow relay.
async function find({ env, json }) {
  if (env.PLEX_URL) return { address: webLink(env.PLEX_URL), token: env.PLEX_TOKEN };
  const devices = await json(RESOURCES, { headers: headers(env.PLEX_TOKEN) });
  const device = devices.find((d) => d.owned && d.provides?.split(',').includes('server') && d.accessToken);
  if (!device) throw new Error('PLEX_TOKEN does not belong to the owner of a Plex server. Only the owner can see who is watching.');
  const all = (device.connections ?? []).filter((c) => c.uri?.startsWith('https:'));
  for (const group of [all.filter((c) => c.local), all.filter((c) => !c.local && !c.relay), all.filter((c) => c.relay)]) {
    try {
      return await Promise.any(group.map(async ({ uri }) => {
        await json(`${uri}/identity`, { headers: headers(device.accessToken), timeout: 3000 });
        return { name: device.name, address: uri, token: device.accessToken };
      }));
    } catch {
      // none of these answered: try the next group
    }
  }
  throw new Error(`Could not reach ${device.name}. If it is on, set PLEX_URL.`);
}

async function ask(tools, path, options) {
  const kept = server;
  server ??= await find(tools);
  try {
    return await tools.get(new URL(path, server.address), { ...options, headers: headers(server.token), timeout: 8000 });
  } catch (error) {
    server = undefined;
    if (error.status === 401) throw new Error('Plex did not accept PLEX_TOKEN. It may be wrong or expired.');
    if (kept) return ask(tools, path, options); // it may have moved: look for it again, once
    throw error;
  }
}

export async function load(tools) {
  tools.need('PLEX_TOKEN');
  const { MediaContainer } = await (await ask(tools, '/status/sessions')).json();
  return {
    server: server?.name,
    sessions: (MediaContainer.Metadata ?? []).map((item) => {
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
    }),
  };
}

export const record = ({ sessions }) => ({ 'plex/streams': sessions.length, 'plex/bandwidth': sessions.reduce((n, s) => n + (s.mbps ?? 0), 0) * 125e3 }); // bytes per second

const ART = /^\/library\/metadata\/\d+\/thumb\/\d+$/;

// Posters go through here so the Plex token never reaches the browser.
export async function art(tools, path) {
  if (!tools.env.PLEX_TOKEN || !ART.test(path)) return null;
  try {
    const picture = await ask(tools, `/photo/:/transcode?${new URLSearchParams({ width: 120, height: 180, minSize: 1, url: path })}`);
    const type = picture.headers.get('Content-Type') ?? '';
    if (!/^image\/(jpeg|png|webp)/.test(type)) return null;
    return { type, body: Buffer.from(await picture.arrayBuffer()) };
  } catch {
    return null;
  }
}
