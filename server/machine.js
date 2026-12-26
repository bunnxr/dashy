// The computer Dashy runs on: its own numbers, straight from Linux. Reading them costs next to nothing.
import { existsSync } from 'node:fs';
import { readFile, readdir, statfs } from 'node:fs/promises';
import os from 'node:os';

const SKIP = /^\/((boot|efi|snap|proc|sys|dev)(\/|$)|run\/(?!media\/))/; // the system's own small parts

// `root` is only something else in the tests.
export function createMachine(root = '') {
  const read = (path) => readFile(root + path, 'utf8');
  const before = {}; // the counters of last time

  // The kernel counts since the start. How much was added since last time is what is happening now.
  async function counters() {
    const [stat, net, cards] = await Promise.all([read('/proc/stat'), read('/proc/net/dev'), networkCards()]);
    const ticks = stat.match(/^cpu +(.+)$/m)[1].split(' ').slice(0, 8).map(Number); // user nice system idle iowait irq softirq steal
    const all = ticks.reduce((a, b) => a + b, 0);
    const now = { at: performance.now(), all, idle: ticks[3] + ticks[4], in: 0, out: 0 };
    for (const [, name, rest] of net.matchAll(/^\s*(\S+):(.+)$/gm)) {
      if (!cards.includes(name)) continue;
      const numbers = rest.trim().split(/\s+/).map(Number);
      now.in += numbers[0];
      now.out += numbers[8];
    }
    return now;
  }

  // Real network cards only. Bridges and guests would count the same traffic again. A container has none: then the way out.
  async function networkCards() {
    const names = await readdir(`${root}/sys/class/net`);
    const real = names.filter((name) => existsSync(`${root}/sys/class/net/${name}/device`));
    if (real.length) return real;
    return (await read('/proc/net/route')).split('\n').map((line) => line.split('\t')).filter((row) => row[1] === '00000000').map((row) => row[0]);
  }

  return {
    async read() {
      if (!before.last) { before.last = await counters(); await new Promise((done) => setTimeout(done, 250)); }
      const [now, memory, name] = await Promise.all([counters(), read('/proc/meminfo'), read('/proc/sys/kernel/hostname')]);
      const old = before.last;
      before.last = now;
      const seconds = (now.at - old.at) / 1000;
      const rate = (a, b) => (b >= a && seconds > 0 ? (b - a) / seconds : null);
      const kib = (what) => Number(memory.match(new RegExp(`^${what}: +(\\d+)`, 'm'))?.[1] ?? 0) * 1024;
      return {
        name: name.trim().split('.')[0], online: true, cores: os.cpus().length, uptime: os.uptime(),
        cpu: now.all > old.all ? Math.max(0, 1 - (now.idle - old.idle) / (now.all - old.all)) : 0,
        mem: kib('MemTotal') - kib('MemAvailable'), maxmem: kib('MemTotal'),
        swap: kib('SwapTotal') - kib('SwapFree'), maxswap: kib('SwapTotal'),
        in: rate(old.in, now.in), out: rate(old.out, now.out),
      };
    },
    // Every disk of its own that is in use, the system's first. Not what is on the network: that can keep Dashy waiting for ever.
    async disks() {
      const lines = (await read('/proc/mounts').catch(() => '')).split('\n').map((line) => line.split(' '));
      const system = lines.findLast(([, path]) => path === '/');
      const mounts = lines.filter(([device, path, type]) =>
        path !== '/' && (type === 'zfs' || (/^\/dev\/(?!loop|sr\d)/.test(device) && !SKIP.test(path))))
        .map(([device, path, type]) => ({ device, path: path.replace(/\\(\d{3})/g, (_, code) => String.fromCharCode(parseInt(code, 8))), type }))
        .sort((a, b) => a.path.length - b.path.length);
      const seen = new Set();
      const disks = new Map(); // device, or the pool of ZFS -> { name, used, free }
      for (const { device, path, type } of [{ device: system?.[0] ?? '/', path: '/', type: system?.[2] }, ...mounts]) {
        if (seen.has(device)) continue; // the same disk in a second place
        const pool = type === 'zfs' && device.split('/')[0];
        const known = disks.get(pool || device);
        const size = await statfs((root + path) || '/').catch(() => null);
        if (!size?.blocks) continue;
        seen.add(device);
        const used = (size.blocks - size.bfree) * size.bsize;
        if (known) known.used += used; // the parts of a pool share what is free
        else disks.set(pool || device, { name: path === '/' ? 'Disk' : pool || path.split('/').pop(), path, used, free: size.bfree * size.bsize });
      }
      const all = [...disks.values()];
      return all.map(({ name, path, used, free }) => ({ name: all.filter((d) => d.name === name).length > 1 && path !== '/' ? path : name, used, total: used + free }));
    },
  };
}
