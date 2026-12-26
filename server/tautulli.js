// What an account is playing, from the Tautulli of whoever owns the Plex server (TAUTULLI_URL). Its API key shows everybody and is
// the owner's, so Dashy signs in the way a guest does on the website: with the account's own Plex token. The owner has to allow
// guest access, in the settings and for each user. Tautulli then hides the names of others, and Dashy skips what is not the account's.
import { HOME } from './access.js';
import { webLink } from './fetching.js';

const AGAIN = 180e3; // after a refusal. Tautulli locks an address out after 10 wrong tries in 5 minutes
const KEEP = 20e3;   // one missed answer does not change the page
const REPORT = 20e3; // players tell the server where they are every 10 seconds; in between the clock is used
const visits = new Map(); // Tautulli and token -> { cookies, user, refused, last, place }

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

async function ask({ get }, visit, address) {
  const response = await get(`${address}/get_activity`, { redirect: 'manual', headers: { Cookie: cookiesOf(visit), 'X-Requested-With': 'XMLHttpRequest' } });
  const { sessions } = (await response.json().catch(() => null)) ?? {};
  if (!Array.isArray(sessions)) throw new Error('Tautulli gets no answer from Plex');
  const mine = sessions.filter((s) => String(s.user_id) === visit.user);
  const now = mine.find((s) => s.state !== 'paused') ?? mine[0];
  if (!now) return (visit.place = null);
  const paused = now.state === 'paused';
  const offset = Number(now.view_offset) || 0;
  const length = Number(now.duration) || 0;
  const key = `${now.session_key} ${now.rating_key} ${offset} ${paused}`;
  if (visit.place?.key !== key) visit.place = { key, at: Date.now() };
  const gone = paused || now.state === 'buffering' ? 0 : Math.min(Date.now() - visit.place.at, REPORT);
  const number = (n) => (now.media_type === 'episode' && n !== '' && n != null ? n : null);
  return {
    // named like Plex does
    item: { title: plain(now.title), grandparentTitle: plain(now.grandparent_title), parentIndex: number(now.parent_media_index), index: number(now.media_index) },
    paused, position: length ? Math.min(length, offset + gone) : offset, length,
  };
}

// { item, paused, position, length }, or null if this account plays nothing. An error says what is wrong with Tautulli.
export async function playing(tools, token) {
  const address = addressOf(tools.env.TAUTULLI_URL);
  const id = `${address} ${token}`;
  if (!visits.has(id)) visits.set(id, { cookies: new Map() });
  const visit = visits.get(id);
  if (visit.refused && Date.now() - visit.refused.at < AGAIN) throw visit.refused.error;
  try {
    if (!visit.user) await signIn(tools, visit, address, token);
    let now;
    try {
      now = await ask(tools, visit, address);
    } catch (error) {
      if (error.status !== 401 && !(error.status >= 300 && error.status < 400)) throw error;
      visit.user = null; // the sign-in is over: once more
      await signIn(tools, visit, address, token);
      now = await ask(tools, visit, address);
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
