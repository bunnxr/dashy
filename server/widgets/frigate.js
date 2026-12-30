// What Frigate's cameras see now: http://address:5000 needs no login. Only two small questions, never a picture or the video.
import { webLink } from '../fetching.js';
export const every = 3;
export const home = true;

const LONGEST = 600e3; // what is there longer is a parked car, not news
const AGAIN = 30e3;    // how long the answer about the last one is used, when nothing is in view
let last = { at: 0, url: null, seen: null };

export async function load({ env, local, need }) {
  need('FRIGATE_URL');
  if (!webLink(env.FRIGATE_URL)) throw new Error('FRIGATE_URL should look like http://192.168.1.20:5000');
  const url = env.FRIGATE_URL.trim().replace(/\/+$/, '');
  const ask = (query) => local(`${url}/api/events?include_thumbnails=0&${query}`).catch((error) => {
    throw new Error([401, 403].includes(error.status) ? 'Frigate wants a login at this address. Its port 5000 needs none' : `Frigate ${error.message}`);
  });
  const now = seenOf(await ask('in_progress=1&limit=50'), Date.now());
  if (now.length) { last = { at: 0 }; return { now, last: null }; } // asked anew once it is gone
  if (last.url !== url || Date.now() - last.at > AGAIN) last = { at: Date.now(), url, seen: seenOf(await ask('in_progress=0&limit=1'))[0] ?? null };
  return { now, last: last.seen };
}

// The same kind of thing at one camera is one line: { label, name (who it is, if Frigate knows), camera, count, since }.
export function seenOf(events, now) {
  const groups = new Map();
  for (const e of [...events].sort((a, b) => a.start_time - b.start_time)) {
    const since = Math.round(e.start_time * 1000);
    if (e.false_positive || (now && now - since > LONGEST)) continue;
    const name = [e.sub_label].flat()[0] || null; // some versions add how sure it is
    const key = JSON.stringify([e.label, name, e.camera]);
    const same = groups.get(key);
    if (same) same.count++; else groups.set(key, { label: e.label, name, camera: e.camera, count: 1, since });
  }
  return [...groups.values()].reverse(); // newest first
}
