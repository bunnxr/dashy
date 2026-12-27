// What an account is playing, from the Tautulli of whoever owns the Plex server (TAUTULLI_URL). Its API key shows everybody and is
// the owner's, so Dashy signs in the way a guest does on the website: with the account's own Plex token. The owner has to allow
// guest access, in the settings and for each user. Tautulli then hides the names of others, and Dashy skips what is not the account's.
import { HOME } from './access.js';
import { webLink } from './fetching.js';

const AGAIN = 180e3; // after a refusal. Tautulli locks an address out after 10 wrong tries in 5 minutes
const KEEP = 45e3;   // one missed answer does not change the page
const REPORT = 20e3; // players tell the server where they are every 10 seconds; in between the clock is used
const PLAYING = 10e3; // how often Tautulli is asked while an account watches something. It asks Plex each time, so not more than needed
const QUIET = 20e3;  // and when none does
const SHARE = 20;    // it is left alone for 20 times as long as its answer took, so a busy one is asked less: at most 5% of its time
const LONGEST = 60e3;
const DOWN = 300e3;  // when it does not answer, the wait doubles each time, up to this
const visits = new Map(); // Tautulli and token -> { cookies, user, refused, last, place, others: what runs and is not its own }
const houses = new Map(); // Tautulli -> { address, at, took, fails, asking, running, answers: token -> { now } or { error } }

// The address without what the browser adds to it. A Plex token is only sent where nobody on the way can read it.
export function addressOf(text) {
  if (!webLink(text)) throw new Error('TAUTULLI_URL should start with https:// or http://');
  const url = new URL(text.trim());
  const near = HOME.test(url.hostname) || /^[a-z0-9-]+(\.local)?$|\.ts\.net$/i.test(url.hostname);
  if (url.protocol === 'http:' && !near) throw new Error('TAUTULLI_URL has to be https, or a Tailscale address: your Plex tokens go there');
  return url.origin + url.pathname.replace(/\/(home|auth\/log(in|out))?\/*$/, '');
}

const cookiesOf = (visit) => [...visit.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
function keepCookies(visit, response) {
  for (const cookie of response.headers.getSetCookie()) {
    const [, name, value] = cookie.match(/^([^=;]+)=([^;]*)/) ?? [];
    if (name) visit.cookies.set(name.trim(), value);
  }
}

async function signIn({ get }, visit, address, token) {
  visit.cookies = new Map();
  const page = await get(`${address}/auth/login`);
  if (new URL(page.url).origin !== new URL(address).origin) {
    page.body?.cancel();
    throw new Error(`TAUTULLI_URL leads to ${new URL(page.url).origin}. Use that address if it is right`);
  }
  keepCookies(visit, page);
  const code = (await page.text()).match(/name="csrf-token" content="([^"]*)"/)?.[1]; // older versions have none
  try {
    const response = await get(`${address}/auth/signin`, {
      method: 'POST', redirect: 'manual', timeout: 20e3, // Tautulli asks plex.tv first
      headers: { Cookie: cookiesOf(visit), 'X-Requested-With': 'XMLHttpRequest', ...(code && { 'X-CSRF-Token': code }) },
      body: new URLSearchParams({ token, remember_me: '1', 'X-Plex-Product': 'Dashy', 'X-Plex-Client-Identifier': 'dashy' }),
    });
    keepCookies(visit, response);
    const { token: pass } = await response.json();
    visit.user = String(JSON.parse(Buffer.from(pass.split('.')[1], 'base64url')).user_id);
  } catch (error) {
    if (error.status === 401) throw Object.assign(new Error('Tautulli does not let this account in. Its owner has to allow guest access, for this user too'), { refused: true });
    if (error.status === 429) throw Object.assign(new Error('Tautulli had too many wrong sign-ins. Trying again in a few minutes'), { refused: true });
    throw error.status ? error : new Error('TAUTULLI_URL does not answer like Tautulli');
  }
}

const plain = (text) => String(text ?? '').replaceAll('&lt;', '<').replaceAll('&gt;', '>');

// ---- What Tautulli knows about the stream, as lines for the page: [name, text] ----

const HOW = { 'direct play': 'Direct play', copy: 'Direct stream', transcode: 'Transcode', burn: 'Burned in' };
const CODECS = { truehd: 'TrueHD', dca: 'DTS', 'dca-ma': 'DTS-HD MA', vorbis: 'Vorbis', opus: 'Opus' };
const codec = (name) => (name ? CODECS[name] ?? String(name).toUpperCase() : '');
const words = (...all) => all.filter(Boolean).join(' ');
const parts = (...all) => all.filter(Boolean).join(' · ');
const yes = (value) => Number(value) === 1;
const speed = (kbps) => (!(Number(kbps) > 0) ? '' : kbps >= 1000 ? `${(kbps / 1000).toFixed(1)} Mbps` : `${kbps} kbps`);
// What it was, and what it is turned into when that is something else.
const change = (how, from, to) => (how === 'transcode' && to && from !== to ? `${from} → ${to}` : to || from);

export function streamOf(s) {
  const range = (r) => (r && r !== 'SDR' ? r : '');
  const gpu = (on) => on && 'GPU';
  const layout = (text) => String(text ?? '').split('(')[0].replace(/^[a-z]/, (c) => c.toUpperCase());
  const video = s.stream_video_decision && change(s.stream_video_decision,
    words(codec(s.video_codec), s.video_full_resolution, range(s.video_dynamic_range)), words(codec(s.stream_video_codec), s.stream_video_full_resolution, range(s.stream_video_dynamic_range)));
  const audio = s.stream_audio_decision && change(s.stream_audio_decision,
    words(codec(s.audio_codec), layout(s.audio_channel_layout), yes(s.audio_atmos) && 'Atmos'), words(codec(s.stream_audio_codec), layout(s.stream_audio_channel_layout), yes(s.stream_audio_atmos) && 'Atmos'));
  const converts = s.transcode_decision === 'transcode';
  return [
    ['Player', parts(s.player, s.product !== s.player && s.product, s.platform !== s.product && s.platform)],
    ['Stream', parts(HOW[s.transcode_decision], converts && (yes(s.transcode_throttled) ? 'far enough ahead' : Number(s.transcode_speed) > 0 && `${s.transcode_speed}× speed`))],
    ['Quality', parts(s.quality_profile !== 'Unknown' && s.quality_profile, speed(s.stream_bitrate))],
    ['Video', parts(video, s.stream_video_decision === 'transcode' && gpu(yes(s.transcode_hw_decoding) || yes(s.transcode_hw_encoding)))],
    ['Audio', parts(audio, s.audio_language)],
    ['Subtitles', yes(s.subtitles) && parts(s.subtitle_language || 'Unknown', codec(s.stream_subtitle_codec || s.subtitle_codec), s.stream_subtitle_decision === 'burn' && HOW.burn)],
    ['File', change(s.stream_container_decision, codec(s.container), codec(s.stream_container))],
    ['Connection', parts({ lan: 'At home', wan: 'Remote', cellular: 'Mobile data' }[s.location] ?? s.location, yes(s.relayed) && 'Plex relay', s.secure != null && s.secure !== '' && !yes(s.secure) && 'Not encrypted', s.ip_address !== 'N/A' && s.ip_address)],
    ['Bandwidth', speed(s.bandwidth)],
  ].filter(([, text]) => text).map(([name, text]) => [name, plain(text)]);
}

const keyOf = (s) => `${s.session_key} ${s.session_id}`; // Plex counts from 1 again after a restart, so not the number alone

async function ask({ get }, house, visit) {
  const start = Date.now();
  const response = await get(`${house.address}/get_activity`, { redirect: 'manual', headers: { Cookie: cookiesOf(visit), 'X-Requested-With': 'XMLHttpRequest' } });
  const { sessions } = (await response.json().catch(() => null)) ?? {};
  house.took = Math.max(house.took, Date.now() - start);
  if (!Array.isArray(sessions)) throw new Error('Tautulli gets no answer from Plex');
  const mine = sessions.filter((s) => String(s.user_id) === visit.user);
  house.running = sessions.map(keyOf);
  visit.others = new Set(sessions.filter((s) => !mine.includes(s)).map(keyOf));
  const now = mine.find((s) => s.state !== 'paused') ?? mine[0];
  if (!now) return (visit.place = null);
  const paused = now.state === 'paused';
  const offset = Number(now.view_offset) || 0;
  const key = `${now.session_key} ${now.rating_key} ${offset} ${paused}`;
  if (visit.place?.key !== key) visit.place = { key, at: Date.now() };
  const number = (n) => (now.media_type === 'episode' && n !== '' && n != null ? n : null);
  return {
    // named like Plex does
    item: { title: plain(now.title), grandparentTitle: plain(now.grandparent_title), parentIndex: number(now.parent_media_index), index: number(now.media_index), thumb: now.thumb, grandparentThumb: now.grandparent_thumb },
    stream: streamOf(now), paused, offset, length: Number(now.duration) || 0, still: paused || now.state === 'buffering', at: visit.place.at,
  };
}

// A cover from the Plex server, which Tautulli hands on to guests too. Only after `playing`, which signs in.
export function picture({ env, get }, token, path) {
  const address = addressOf(env.TAUTULLI_URL);
  const visit = visits.get(`${address} ${token}`);
  if (!visit?.user) throw new Error('Not signed in');
  return get(`${address}/pms_image_proxy?${new URLSearchParams({ img: path, width: 160, height: 240, img_format: 'jpg' })}`, { redirect: 'manual', headers: { Cookie: cookiesOf(visit) } });
}

// What one account plays, asked for as itself.
async function askAs(tools, house, visit, token) {
  const { address } = house;
  if (visit.refused && Date.now() - visit.refused.at < AGAIN) throw visit.refused.error;
  try {
    if (!visit.user) await signIn(tools, visit, address, token);
    let now;
    try {
      now = await ask(tools, house, visit);
    } catch (error) {
      if (error.status !== 401 && !(error.status >= 300 && error.status < 400)) throw error;
      visit.user = null; // the sign-in is over: once more
      await signIn(tools, visit, address, token);
      now = await ask(tools, house, visit);
    }
    visit.refused = null;
    visit.last = { at: Date.now(), now };
    return now;
  } catch (error) {
    if (error.refused) visit.refused = { at: Date.now(), error };
    else if (visit.last && Date.now() - visit.last.at < KEEP) return visit.last.now;
    throw error;
  }
}

// One round for all accounts, with as few questions as can be: every answer lists all that is running, with the names of others
// hidden. So who is watching asks, and for the rest that same answer will do, unless something runs that they have not seen yet.
async function round(tools, house, tokens) {
  house.at = Date.now();
  house.running = null;
  house.took = 0;
  const answers = new Map();
  const visitOf = (token) => visits.get(`${house.address} ${token}`) ?? visits.set(`${house.address} ${token}`, { cookies: new Map() }).get(`${house.address} ${token}`);
  const run = (token) => askAs(tools, house, visitOf(token), token).then((now) => answers.set(token, { now }), (error) => answers.set(token, { error }));
  const first = tokens.filter((token) => !visitOf(token).user || visitOf(token).last?.now);
  await Promise.all(first.map(run));
  for (const token of tokens.filter((other) => !first.includes(other))) {
    const visit = visitOf(token);
    if (house.running?.every((key) => visit.others?.has(key))) {
      visit.last = { at: Date.now(), now: null };
      answers.set(token, { now: null });
    } else await run(token);
  }
  house.answers = answers;
  house.fails = house.running || !tokens.length ? 0 : house.fails + 1;
}

export function waitOf({ answers, took, fails }) {
  if (fails) return Math.min(DOWN, QUIET * 2 ** (fails - 1));
  return Math.max([...answers.values()].some(({ now }) => now) ? PLAYING : QUIET, Math.min(LONGEST, took * SHARE));
}

// { item, stream, paused, position, length }, or null if this account plays nothing. An error says what is wrong with Tautulli.
// `tokens` are all the accounts, which are asked for together.
export async function playing(tools, token, tokens = [token]) {
  const address = addressOf(tools.env.TAUTULLI_URL);
  if (!houses.has(address)) houses.set(address, { address, at: 0, took: 0, fails: 0, answers: new Map() });
  const house = houses.get(address);
  const wait = waitOf(house);
  if (Date.now() - house.at >= wait || !house.answers.has(token)) house.asking ??= round(tools, house, tokens).finally(() => { house.asking = null; });
  await house.asking;
  const { now, error } = house.answers.get(token) ?? {};
  if (error) throw error;
  if (!now) return null;
  const { offset, still, at, ...rest } = now;
  const position = offset + (still ? 0 : Math.min(Date.now() - at, REPORT + wait));
  return { ...rest, position: rest.length ? Math.min(rest.length, position) : offset };
}
