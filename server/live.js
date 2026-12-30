// Asks every source for its numbers, remembers the last answer, and pushes changes to the open pages.
// A source is asked every `every` seconds while a page shows it. With `always` it is also asked when nobody looks, for the graphs.
import { sources } from './widgets/index.js';
import { NeedsSetup } from './fetching.js';
import { demo } from './demo.js';

const MOVES = ['network', 'plex', 'frigate']; // sample data that is sent again and again, because it moves

const RETRY = 60; // seconds before asking a failed outside source again. Sources at home are asked again after 10.

export function createLive({ layout, tools, history }) {
  const entries = new Map();  // key -> { at, tried, data, error, needs }
  const lines = new Map();    // key -> what was last sent, to send only changes
  const running = new Set();
  const watchers = new Map(); // an open page -> the keys it shows

  const kindOf = (key) => sources[layout.find(key).widget.type];
  const isOld = (key, data) => kindOf(key).outdated?.(data, tools.env, layout.find(key).widget);
  for (const [key, { at, data }] of history.kept('c:')) if (layout.find(key)) entries.set(key, { at, tried: isOld(key, data) ? 0 : at, data });

  const everyOf = (key) => { const { every } = kindOf(key); return typeof every === 'function' ? every(layout.find(key).range) : every; };
  const line = (key, entry) => `data: ${JSON.stringify({ key, ...entry, tried: undefined })}\n\n`;

  async function load(key) {
    if (running.has(key)) return;
    running.add(key);
    const { widget, range } = layout.find(key);
    const source = kindOf(key);
    const tried = Date.now();
    let entry;
    try {
      const data = await source.load(tools, widget, range);
      entry = { at: Date.now(), tried, data };
      if (source.record) history.add(source.record(data));
      if (!source.home) history.keep(`c:${key}`, entry.at, data); // so a restart does not ask every website again
    } catch (error) {
      if (error instanceof NeedsSetup) entry = { tried, needs: error.message };
      else {
        const old = entries.get(key); // keep showing what we had, and say what went wrong
        entry = { at: old?.at, tried, data: old?.data, error: error.message };
      }
    }
    running.delete(key);
    entries.set(key, entry);
    const { data, error, needs } = entry;
    const said = JSON.stringify([data, error, needs]);
    if (lines.get(key) === said) return;
    lines.set(key, said);
    for (const [response, keys] of watchers) if (keys.has(key)) send(response, line(key, entry));
  }

  function send(response, text) {
    if (response.writableLength > 4e6) return response.destroy(); // a page that stopped reading: it will come back
    response.write(text);
  }

  function due(key, watched) {
    const entry = entries.get(key);
    const { always, home } = kindOf(key);
    let wait = watched ? everyOf(key) : typeof always === 'function' ? always(tools.env) : always;
    if (!wait) return false;
    if (entry?.error) wait = Math.max(wait, home ? 10 : RETRY);
    if (entry?.needs) wait = 60;
    return !entry || Date.now() - entry.tried >= wait * 1000 - 50;
  }

  function look() {
    const watched = new Set([...watchers.values()].flatMap((keys) => [...keys]));
    for (const key of new Set([...layout.keys, ...watched])) if (due(key, watched.has(key))) load(key);
  }

  return {
    start() {
      look();
      setInterval(look, 1000);
      setInterval(() => { for (const response of watchers.keys()) response.write('event: beat\ndata:\n\n'); }, 10e3); // a page that misses these connects again (QUIET in web/main.js), and Cloudflare keeps it open
    },
    watch(response, asked, sample) {
      const keys = new Set(asked.filter((key) => layout.find(key)));
      response.write('retry: 3000\n\n');
      for (const key of keys) {
        const { widget, range } = layout.find(key);
        const made = sample && demo(widget, range);
        if (made) {
          keys.delete(key);
          const say = (data) => send(response, line(key, { at: Date.now(), data, sample: true }));
          say(made);
          if (MOVES.includes(widget.type)) { const timer = setInterval(() => say(demo(widget, range)), 2500); response.on('close', () => clearInterval(timer)); }
        }
        else if (entries.has(key)) send(response, line(key, entries.get(key)));
      }
      watchers.set(response, keys);
      response.on('error', () => {});
      response.on('close', () => watchers.delete(response));
      look();
    },
    // The settings changed: what is at home, not connected, broken or made with other settings is asked again now.
    again() {
      for (const [key, entry] of entries) if (kindOf(key).home || entry.needs || entry.error || isOld(key, entry.data)) entry.tried = 0;
      look();
    },
    // Something happened at this kind of source: ask it now.
    soon(type) {
      for (const key of layout.keys) {
        if (layout.find(key).widget.type !== type) continue;
        if (running.has(key)) setTimeout(() => this.soon(type), 200);
        else load(key);
      }
    },
    refresh(asked) {
      for (const key of new Set(asked)) if (layout.find(key) && Date.now() - (entries.get(key)?.tried ?? 0) > 5000) load(key);
    },
  };
}
