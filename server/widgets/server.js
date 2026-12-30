// The computer Dashy runs on, read from Linux itself (server/machine.js), so it is complete on any Linux. Proxmox only adds what Linux
// cannot tell: guests, its own storage, other nodes and the time before Dashy. Only reads.
import { isOn } from '../features.js';
import { createMachine } from '../machine.js';
export const every = 2;
export const always = 10;
export const home = true;

let machine;
let line = { at: 0 };    // the graph of the last day
let slow = { at: 0 };    // guests and storage: Proxmox itself renews these every 10 seconds or so
const network = new Map(); // node -> { at, in, out }
let past;                // Proxmox's own history is being copied, or was

export async function load(tools) {
  const { env, need, graph } = tools;
  if (process.platform === 'linux' || env.TEST_ROOT) machine ??= createMachine(env.TEST_ROOT);
  const own = await machine?.read();
  const day = () => (Date.now() - line.at < 30e3 ? line.points : (line = { at: Date.now(), points: graph(['node/*/cpu'], 'day') }).points); // one point is 5 minutes
  if (own && (!env.PROXMOX_URL || !isOn(env, 'proxmox'))) return { nodes: [own], guests: [], storage: await machine.disks(), day: day() };

  need('PROXMOX_URL', 'PROXMOX_TOKEN');
  const ask = asker(tools);
  if (Date.now() - slow.at > 9500) slow = { at: Date.now(), ...readResources(await ask('/cluster/resources')) };
  past ??= copyPast(ask, slow, tools).catch((error) => {
    console.error('Could not copy the history from Proxmox, trying again in 10 minutes:', error.message);
    setTimeout(() => { past = null; }, 600e3).unref();
  });
  const nodes = await Promise.all(slow.nodes.map(async (node) => {
    if (node.name === own?.name) return own; // newer than what Proxmox says, and no work for it
    if (!node.online) return node;
    const [now, net] = await Promise.all([
      ask(`/nodes/${node.name}/status`).then(readStatus, () => null), // newer than the list, but not needed
      traffic(node.name, ask).catch(() => null),
    ]);
    return { ...node, ...now, ...net };
  }));
  return { nodes, guests: slow.guests, storage: slow.storage, day: day() };
}

const asker = ({ env, local }) => async (path) => (await local(`${env.PROXMOX_URL.replace(/\/+$/, '')}/api2/json${path}`, {
  headers: { Authorization: `PVEAPIToken=${env.PROXMOX_TOKEN}` },
  rejectUnauthorized: env.PROXMOX_SELF_SIGNED !== '1', // Proxmox makes its own certificate, which nothing trusts by itself
}).catch((error) => {
  throw new Error(error.status === 401 ? 'Proxmox did not accept PROXMOX_TOKEN' : `Proxmox ${error.message}`);
})).data;

export const readStatus = ({ cpu, memory, swap, uptime, cpuinfo }) => ({ cpu, mem: memory.used, maxmem: memory.total, swap: swap?.used ?? 0, maxswap: swap?.total ?? 0, uptime, cores: cpuinfo.cpus });

// Bytes per second. Proxmox works this out once a minute.
async function traffic(name, ask) {
  const known = network.get(name);
  if (known && Date.now() - known.at < 60e3) return { in: known.in, out: known.out };
  const last = (await ask(`/nodes/${name}/rrddata?timeframe=hour&cf=AVERAGE`)).filter((r) => r.netin != null).pop();
  network.set(name, { at: Date.now(), in: last?.netin, out: last?.netout });
  return { in: last?.netin, out: last?.netout };
}

// Proxmox keeps up to a year of history. It is copied once, so the graphs are full from the first day.
const copyPast = (ask, { nodes, guests, storage }, { remember, fill }) => remember('proxmox-past', async () => {
  const things = [
    ...nodes.map((n) => [`/nodes/${n.name}`, {
      [`node/${n.name}/cpu`]: (r) => r.cpu, [`node/${n.name}/memory`]: (r) => r.memused / r.memtotal,
      [`node/${n.name}/in`]: (r) => r.netin, [`node/${n.name}/out`]: (r) => r.netout,
    }]),
    ...guests.map((g) => [`/nodes/${g.node}/${g.type}/${g.id}`, { [`guest/${g.name}/cpu`]: (r) => r.cpu, [`guest/${g.name}/memory`]: (r) => r.mem }]),
    ...storage.map((s) => [`/nodes/${s.node}/storage/${encodeURIComponent(s.name)}`, { [`storage/${s.name}`]: (r) => r.used / r.total }]),
  ];
  let failed = 0;
  for (const [path, series] of things) {
    const rows = {};
    try {
      for (const range of ['hour', 'day', 'week', 'month', 'year']) rows[range] = await ask(`${path}/rrddata?timeframe=${range}&cf=AVERAGE`);
    } catch (error) { // such as a node that is off
      failed++;
      console.error(`No history from Proxmox for ${path}:`, error.message);
      continue;
    }
    for (const [name, value] of Object.entries(series)) {
      fill(name, Object.fromEntries(Object.entries(rows).map(([range, list]) => [range, list.map((r) => [r.time, value(r)])])));
    }
  }
  if (things.length && failed === things.length) throw new Error('nothing could be read');
  return true;
});

export function readResources(rows) {
  if (!rows.some((r) => r.type === 'node')) throw new Error('shows nothing to this token: give it the PVEAuditor role on /');
  const seen = new Set();
  return {
    nodes: rows.filter((r) => r.type === 'node').map((r) => ({
      name: r.node, online: r.status === 'online', cpu: r.cpu, cores: r.maxcpu, mem: r.mem, maxmem: r.maxmem, uptime: r.uptime,
    })),
    guests: rows.filter((r) => (r.type === 'lxc' || r.type === 'qemu') && !r.template)
      .map((r) => ({ id: r.vmid, node: r.node, name: r.name, type: r.type, running: r.status === 'running', cpu: r.cpu, mem: r.mem, maxmem: r.maxmem, uptime: r.uptime }))
      .sort((a, b) => b.running - a.running || a.id - b.id),
    storage: rows.filter((r) => r.type === 'storage' && r.maxdisk && !(r.shared && seen.has(r.storage)) && seen.add(r.storage))
      .map((r) => ({ name: r.storage, node: r.node, used: r.disk, total: r.maxdisk })),
  };
}

export const record = ({ nodes, guests, storage }) => Object.fromEntries([
  ...nodes.filter((n) => n.online).flatMap((n) => [[`node/${n.name}/cpu`, n.cpu], [`node/${n.name}/memory`, n.mem / n.maxmem], ...(n.maxswap ? [[`node/${n.name}/swap`, n.swap / n.maxswap]] : []), [`node/${n.name}/in`, n.in], [`node/${n.name}/out`, n.out]]),
  ...guests.filter((g) => g.running).flatMap((g) => [[`guest/${g.name}/cpu`, g.cpu], [`guest/${g.name}/memory`, g.mem]]),
  ...storage.map((s) => [`storage/${s.name}`, s.used / s.total]),
]);
