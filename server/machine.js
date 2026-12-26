// The computer Dashy runs on: its own numbers, straight from Linux. Reading them costs next to nothing.
import { existsSync } from 'node:fs';
import { readFile, readdir, statfs } from 'node:fs/promises';
import os from 'node:os';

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
      const kib = (what) => Number(memory.match(new RegExp(`^${what}: +(\\d+)`, 'm'))[1]) * 1024;
      return {
        name: name.trim().split('.')[0], online: true, cores: os.cpus().length, uptime: os.uptime(),
        cpu: now.all > old.all ? Math.max(0, 1 - (now.idle - old.idle) / (now.all - old.all)) : 0,
        mem: kib('MemTotal') - kib('MemAvailable'), maxmem: kib('MemTotal'),
        in: rate(old.in, now.in), out: rate(old.out, now.out),
      };
    },
    async disks() {
      const { bsize, blocks, bfree } = await statfs(root || '/');
      return [{ name: 'Disk', used: (blocks - bfree) * bsize, total: blocks * bsize }];
    },
  };
}
