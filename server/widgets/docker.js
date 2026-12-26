// Docker containers, from the API of one or more Docker hosts. Only reads.
//   DOCKER_HOSTS=docker=unix:///var/run/docker.sock, nas=http://100.64.0.5:2375
import { gather, NeedsSetup } from '../fetching.js';
export const every = 5;
export const always = 30;
export const home = true;

const before = new Map(); // container id -> its CPU counters last time

export const hostsOf = (text) => text.split(',').map((part) => part.trim()).filter(Boolean).map((part) => {
  const [, name, url] = part.match(/^([\w .-]+)=(unix:\/\/\/.+|(?:https?|tcp):\/\/.+)$/) ?? [];
  if (!name) throw new Error(`DOCKER_HOSTS: "${part}" should look like name=http://address:2375`);
  return { name, url: url.replace(/^tcp:/, 'http:').replace(/\/+$/, '') };
});

export async function load({ env, local }) {
  if (!env.DOCKER_HOSTS) throw new NeedsSetup('DOCKER_HOSTS');
  const { items, failed } = await gather(hostsOf(env.DOCKER_HOSTS), (h) => h.name, async ({ name, url }) => {
    const ask = (path) => (url.startsWith('unix:') ? local(`http://localhost${path}`, { socketPath: url.slice(7) }) : local(url + path));
    const list = await ask('/containers/json?all=1');
    const containers = await Promise.all(list.map(async (c) => ({
      name: c.Names?.[0]?.slice(1) ?? c.Id.slice(0, 12), image: c.Image, state: c.State, status: c.Status,
      ...(c.State === 'running' ? await ask(`/containers/${c.Id}/stats?stream=false&one-shot=true`).then((s) => use(c.Id, s), () => null) : null),
    })));
    return [{ name, containers }];
  });
  return { hosts: items, failed };
}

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
