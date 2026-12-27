// Docker containers, from the API of one or more Docker hosts, and starting, stopping and restarting them. Nothing else is ever sent.
//   DOCKER_HOSTS=docker=unix:///var/run/docker.sock, nas=http://100.64.0.5:2375
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import { gather, NeedsSetup } from '../fetching.js';
export const every = 5;
export const always = 30;
export const home = true;

const STATS = 15e3;       // how often each running container is asked what it uses. The list itself is one light question
const usage = new Map();  // container id -> { at, now: { cpu, mem } }
const before = new Map(); // container id -> its CPU counters last time

export const hostsOf = (text) => text.split(',').map((part) => part.trim()).filter(Boolean).map((part) => {
  const [, name, url] = part.match(/^([\w .-]+)=(unix:\/\/\/.+|(?:https?|tcp):\/\/.+)$/) ?? [];
  if (!name) throw new Error(`DOCKER_HOSTS: "${part}" should look like name=http://address:2375`);
  return { name, url: url.replace(/^tcp:/, 'http:').replace(/\/+$/, '') };
});

// Where the ports of a host are reached: the address Dashy itself uses, or this machine's own in Tailscale.
export function addressOf(url, cards = os.networkInterfaces()) {
  if (!url.startsWith('unix:')) return new URL(url).hostname;
  return Object.values(cards).flat().find(({ family, address }) => family === 'IPv4' && /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(address))?.address ?? null;
}

export async function load({ env, local }) {
  if (!env.DOCKER_HOSTS) throw new NeedsSetup('DOCKER_HOSTS');
  const ids = [];
  const { items, failed } = await gather(hostsOf(env.DOCKER_HOSTS), (h) => h.name, async ({ name, url }) => {
    const ask = (path) => (url.startsWith('unix:') ? local(`http://localhost${path}`, { socketPath: url.slice(7) }) : local(url + path));
    const list = await ask('/containers/json?all=1');
    ids.push(...list.filter((c) => c.State === 'running').map((c) => c.Id));
    const containers = await Promise.all(list.map(async (c) => ({
      id: c.Id.slice(0, 12), name: c.Names?.[0]?.slice(1) ?? c.Id.slice(0, 12), stoppedHere: stopped.has(c.Id.slice(0, 12)), image: c.Image, state: c.State, status: c.Status,
      ports: portsOf(c.Ports), networks: Object.entries(c.NetworkSettings?.Networks ?? {}).map(([name, n]) => ({ name, ip: n?.IPAddress || null })),
      ...(c.State === 'running' ? await usageOf(c.Id, ask) : null),
    })));
    return [{ name, address: addressOf(url), containers }];
  });
  if (!failed.length) { // forget what is gone
    const here = new Set(ids);
    for (const all of [usage, before]) for (const id of all.keys()) if (!here.has(id)) all.delete(id);
  }
  return { hosts: items, failed, controls: mayAct(env) };
}

async function usageOf(id, ask) {
  const known = usage.get(id);
  if (known?.now?.cpu != null && Date.now() - known.at < STATS) return known.now;
  const at = Date.now();
  const now = await ask(`/containers/${id}/stats?stream=false&one-shot=true`).then((s) => use(id, s), () => null);
  usage.set(id, { at, now });
  return now;
}

// Docker lists a port once for IPv4 and once for IPv6, and a range port by port. Here each is said once: "8080 → 80", "6881–6889/udp".
// A port that is not open to the outside has no arrow: { inside: '80', outside: null }.
export function portsOf(ports) {
  const own = new Map();
  for (const { IP: ip = '', PrivatePort: inside, PublicPort: outside = null, Type: type } of ports ?? []) {
    const at = outside && !['', '0.0.0.0', '::'].includes(ip) ? ip : ''; // only reachable on this address
    own.set([at, outside, inside, type].join(), { at, outside, inside, type, more: 0 });
  }
  const runs = [];
  for (const p of [...own.values()].sort((a, b) => !a.outside - !b.outside || a.type.localeCompare(b.type) || a.at.localeCompare(b.at) || a.outside - b.outside || a.inside - b.inside)) {
    const last = runs.at(-1);
    const next = last && last.type === p.type && last.at === p.at && p.inside === last.inside + last.more + 1 && (p.outside ? p.outside === last.outside + last.more + 1 : !last.outside);
    if (next) last.more++; else runs.push(p);
  }
  const text = (from, more) => (more ? `${from}–${from + more}` : String(from));
  return runs.map(({ at, outside, inside, type, more }) => ({
    outside: outside && (at ? `${at.includes(':') ? `[${at}]` : at}:` : '') + text(outside, more), inside: text(inside, more) + (type === 'tcp' ? '' : `/${type}`),
  }));
}

// ---- Start, stop, restart ----

const ACTIONS = ['start', 'stop', 'restart'];
const stopped = new Set(); // stopped from here, so that is no trouble
const busy = new Set();
export const mayAct = (env) => !/^(off|0|no|false)$/i.test(env.DOCKER_CONTROL?.trim() ?? '');

// Returns what went wrong, or null. The host has to be one of DOCKER_HOSTS and the action one of three, so a page cannot ask for more.
export async function act({ env }, { host, id, action }) {
  if (!mayAct(env)) return 'Switched off in the settings';
  const place = hostsOf(env.DOCKER_HOSTS ?? '').find((h) => h.name === host);
  if (!place || !ACTIONS.includes(action) || !/^[a-f0-9]{12,64}$/.test(id)) return 'Unknown container or action';
  if (busy.has(id)) return 'Already busy with it';
  busy.add(id);
  try {
    const status = await post(place.url, `/containers/${id}/${action}`);
    console.log(`Docker: ${action} ${id} on ${host}: ${status}`);
    if (status === 403 || status === 401) return 'Docker does not allow this here';
    if (status === 404) return 'That container is gone';
    if (status !== 204 && status !== 304) return `Docker answered with error ${status}`; // 304: it already was
    if (action === 'stop') stopped.add(id); else stopped.delete(id);
    return null;
  } catch (error) {
    console.log(`Docker: ${action} ${id} on ${host}: ${error.message}`);
    return error.message;
  } finally {
    busy.delete(id);
  }
}

// Stopping waits until the container is really off, which its owner may have given a minute or more.
const post = (url, path) => new Promise((resolve, reject) => {
  const socket = url.startsWith('unix:');
  const request = (url.startsWith('https:') ? https : http).request(socket ? `http://localhost${path}` : url + path,
    { method: 'POST', timeout: 90e3, ...(socket && { socketPath: url.slice(7) }) }, (response) => { response.resume(); resolve(response.statusCode); });
  request.on('timeout', () => request.destroy(new Error('Docker did not answer in time')));
  request.on('error', (error) => reject(error.code ? new Error(`Docker could not be reached (${error.code})`) : error));
  request.end();
});

// Docker counts CPU time since the start; the use is how much was added since last time, as a part of the whole machine.
export function use(id, { cpu_stats: cpu, memory_stats: memory = {} }) {
  const old = before.get(id);
  const now = { mine: cpu?.cpu_usage?.total_usage, all: cpu?.system_cpu_usage };
  before.set(id, now);
  const cache = memory.stats?.inactive_file ?? memory.stats?.total_inactive_file ?? 0;
  return {
    cpu: old && now.all > old.all && now.mine >= old.mine ? (now.mine - old.mine) / (now.all - old.all) : null,
    mem: memory.usage ? memory.usage - cache : null,
  };
}

export const record = ({ hosts }) => Object.fromEntries(hosts.flatMap((h) => h.containers.flatMap((c) => [
  [`container/${c.name}/cpu`, c.cpu], [`container/${c.name}/memory`, c.mem],
]).filter(([, v]) => v != null)));
