// Made-up numbers for /?demo, to see full widgets before anything is connected. The page marks every box that shows them.
// Feeds are never made up.
import { RANGES } from './history.js';
const H = 3600e3;
const GiB = 2 ** 30;

const make = {
  claude: (now) => ({ windows: [
    { name: 'Current session', used: 42, resets: now + 2.4 * H, length: 5 * H },
    { name: 'Current week (all models)', used: 86, resets: now + 60 * H, length: 168 * H },
  ] }),
  cloudflare: (now) => {
    const start = new Date(now).setUTCHours(0, 0, 0, 0);
    return {
      resets: start + 24 * H, failed: [],
      meters: [
        { name: 'Worker requests', used: 23418, limit: 1e5, per: 'day' }, { name: 'DO requests', used: 9120, limit: 1e5, per: 'day' },
        { name: 'DO rows written', used: 2210, limit: 1e5, per: 'day' }, { name: 'KV reads', used: 5120, limit: 1e5, per: 'day' },
        { name: 'KV writes', used: 912, limit: 1000, per: 'day' }, { name: 'R2 reads', used: 48210, limit: 1e7, per: 'month' },
        { name: 'R2 storage', used: 6.2e9, limit: 1e10, per: 'total' },
      ],
      hours: Array.from({ length: 18 }, (_, i) => ({ at: start + i * H, n: Math.round(900 + 800 * Math.sin(i / 3) + (i * 379) % 500) })),
      workers: [['portfolio', 11200, 0], ['edgebin', 7300, 4], ['r2-files', 3100, 0], ['shortener', 1210, 0], ['mcp', 608, 12]].map(([name, requests, errors]) => ({ name, requests, errors })),
    };
  },
  server: (now) => ({
    nodes: [{ name: 'pve', online: true, cpu: 0.18 + Math.random() * 0.1, cores: 12, mem: 21.4 * GiB, maxmem: 32 * GiB, uptime: 1.9e6, in: 2.4e6, out: 6.1e5 }],
    guests: [['docker', 'lxc', 0.14, 6.1, 8], ['plex', 'lxc', 0.31, 2.2, 4], ['adguard', 'lxc', 0.01, 0.2, 0.5], ['nas', 'lxc', 0.02, 0.9, 2], ['homeassistant', 'qemu', 0.05, 2.9, 4], ['windows', 'qemu', 0, 0, 8], ['test', 'lxc', 0, 0, 1]]
      .map(([name, type, cpu, mem, max], i) => ({ id: 100 + i, name, type, running: i < 5, cpu, mem: mem * GiB, maxmem: max * GiB, uptime: 4e5 })),
    storage: [{ name: 'local-lvm', used: 210 * GiB, total: 350 * GiB }, { name: 'media', used: 7.1e12, total: 8e12 }],
    day: [{ name: 'node/pve/cpu', label: 'pve', points: wave(now, 'day', 0.18, 0.12) }],
  }),
  docker: () => ({ hosts: [{ name: 'docker', containers: [
    ['immich', 'running', 'Up 3 days (healthy)'], ['sonarr', 'running', 'Up 3 days'], ['radarr', 'running', 'Up 3 days'], ['seerr', 'running', 'Up 12 hours'],
    ['prowlarr', 'running', 'Up 3 days (unhealthy)'], ['nginx', 'running', 'Up 3 days'], ['backup', 'exited', 'Exited (1) 2 hours ago'],
  ].map(([name, state, status], i) => ({ name, state, status, image: `${name}:latest`, ...(state === 'running' && { cpu: 0.002 * i * i, mem: (180 + i * 97) * 2 ** 20 }) })) }] }),
  plex: () => ({ failed: [], servers: [{ id: 'a', name: 'Home', sessions: [
    { user: 'Charlie', title: 'Severance', detail: 'S2 E4 · Woe’s Hollow', player: 'Living room TV', how: 'Direct play', quality: '4K', mbps: 38.2, at: 1.2e6, length: 3e6 },
    { user: 'Sanji', title: 'Dune: Part Two', detail: '2024', player: 'Pixel', paused: true, away: true, how: 'Transcoding', quality: '1080p', mbps: 8, at: 6.6e6, length: 9.9e6 },
  ] }, { id: 'b', name: 'Attic', sessions: [] }] }),
};

function wave(now, range, middle, swing, seed = 1) {
  const { span, step } = RANGES[range];
  const end = Math.floor(now / 1000 / step) * step;
  return Array.from({ length: Math.floor(span / step) }, (_, i) => {
    const a = Math.max(0, middle + swing * Math.sin(i / 23 + seed) + swing * 0.4 * Math.sin(i / 5 + seed * 7) + (((i * 37 + seed * 11) % 13) / 13 - 0.5) * swing * 0.5);
    return [end - span + (i + 1) * step, a, a * 1.3];
  });
}
// How big the numbers of each kind of graph are: [middle, swing]
const SIZES = { cpu: [0.2, 0.12], memory: [0.55, 0.06], in: [2.2e6, 1.5e6], out: [7e5, 5e5], bandwidth: [2e6, 1.8e6] };
const NAMES = { node: ['pve'], guest: ['docker', 'plex', 'adguard', 'nas'], container: ['immich', 'sonarr', 'nginx'], storage: ['local-lvm', 'media'], claude: ['session', 'week'] };

function graph(now, { series, unit }, range) {
  return { range, lines: series.flatMap((pattern, p) => (NAMES[pattern.split('/')[0]] ?? ['']).map((label, i) => {
    let [middle, swing] = SIZES[pattern.split('/').pop()] ?? [0.4 + i * 0.3, 0.08];
    if (unit === 'bytes') [middle, swing] = [(1 + i) * GiB, 0.2 * GiB];
    const points = wave(now, range, middle, swing, i + p + 1).map(([t, a, m]) => (unit === 'percent' ? [t, Math.min(1, a), Math.min(1, m)] : [t, a, m]));
    return { name: pattern.replace('*', label), label, points };
  })) };
}

export const demo = (widget, range) => (widget.type === 'graph' ? graph(Date.now(), widget, range) : make[widget.type]?.(Date.now()));
