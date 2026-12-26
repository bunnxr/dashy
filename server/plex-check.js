// How fast can Dashy see what a Plex account is watching? Play something on that account, then run on the server:
//   cd ~/dashy/app && $(sed -n 's/^ExecStart=\([^ ]*\).*/\1/p' /etc/systemd/system/dashy.service) server/plex-check.js
// It takes 45 seconds and shows, for every way to ask, what the server answers. It prints no tokens and no addresses.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { accountsOf, find, headers, nameOf, NEWEST } from './widgets/plex.js';

const settings = join(process.env.DASHY_DATA || join(import.meta.dirname, '../..'), 'settings.env');
const json = async (url, options) => {
  const r = await fetch(url, { headers: options.headers, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw Object.assign(new Error(`error ${r.status}`), { status: r.status });
  return r.json();
};
const WAYS = {
  sessions: '/status/sessions',
  continue: '/hubs/continueWatching/items',
  episodes: NEWEST[0],
  films: NEWEST[1],
};
const start = Date.now();
const say = (...text) => console.log(`${String(Math.round((Date.now() - start) / 1000)).padStart(3)}s `, ...text);

async function check(account) {
  const { me, servers, error } = await find({ json }, account).catch((e) => ({ servers: [], error: e.message }));
  if (me) say(account.setting, 'belongs to the Plex profile', me.name);
  if (error) say(account.setting, error);
  await Promise.all(servers.map(async (server, n) => {
    const who = `${account.setting} server ${n + 1}${server.owned ? ' (own)' : ''}`;
    const last = {};
    const events = async () => {
      const r = await fetch(new URL('/:/eventsource/notifications?filters=playing', server.address), { headers: { ...headers(server.token), Accept: 'text/event-stream' }, signal: AbortSignal.timeout(45e3) });
      say(who, 'events: answered', r.status);
      if (r.ok) for await (const part of r.body.pipeThrough(new TextDecoderStream())) if (/playing/.test(part)) say(who, 'events: playing', part.match(/"state":"(\w+)"/)?.[1] ?? '');
    };
    events().catch((e) => { if (e.name !== 'TimeoutError') say(who, 'events:', e.message); });
    while (Date.now() - start < 45e3) {
      await Promise.all(Object.entries(WAYS).map(async ([way, path]) => {
        let text;
        try {
          const list = (await json(new URL(path, server.address), { headers: headers(server.token) })).MediaContainer?.Metadata ?? [];
          const item = list.sort((a, b) => (b.lastViewedAt ?? 0) - (a.lastViewedAt ?? 0))[0];
          const { title, detail } = item ? nameOf(item) : { title: 'nothing' };
          text = `${title}${detail ? `, ${detail}` : ''} | position ${Math.round((item?.viewOffset ?? 0) / 1000)}s | last seen ${item?.lastViewedAt ? new Date(item.lastViewedAt * 1000).toLocaleTimeString('en-GB') : '-'}`;
        } catch (e) { text = e.message; }
        if (last[way] !== text) say(who, `${way}:`, (last[way] = text));
      }));
      await new Promise((done) => setTimeout(done, 2000));
    }
  }));
}
const accounts = accountsOf(parseEnv(readFileSync(settings, 'utf8')));
console.log(`${accounts.length} Plex accounts, now ${new Date().toLocaleTimeString('en-GB')}`);
await Promise.all(accounts.map(check));
process.exit();
