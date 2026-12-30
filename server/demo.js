// Made-up numbers for /?demo, to see full widgets before anything is connected. The page marks every box that shows them.
// Feeds are never made up.
import { RANGES } from './history.js';
const H = 3600e3;
const GiB = 2 ** 30;

const make = {
  claude: (now) => ({ windows: [
    { name: 'Current session', used: 42, resets: now + 2.4 * H, length: 5 * H },
    { name: 'Current week (all models)', used: 86, resets: now + 60 * H, length: 168 * H },
  ],
  session: climb(now, 2.6 * H, 5 * 60e3, 0.42), week: climb(now, 108 * H, H / 2, 0.86),
  days: [0.11, 0.04, 0.19, 0.23, 0.08, 0.27, 0.09].map((used, i) => ({ at: new Date(now).setHours(0, 0, 0, 0) - (6 - i) * 24 * H, used })) }),
  cloudflare: (now) => {
    const start = new Date(now).setUTCHours(0, 0, 0, 0);
    return {
      resets: start + 24 * H, failed: [],
      meters: [
        { name: 'Worker requests', used: 23418, limit: 1e5, per: 'day' }, { name: 'DO requests', used: 9120, limit: 1e5, per: 'day' },
        { name: 'DO rows read', used: 41200, limit: 5e6, per: 'day' }, { name: 'DO rows written', used: 2210, limit: 1e5, per: 'day' }, { name: 'KV reads', used: 5120, limit: 1e5, per: 'day' },
        { name: 'KV writes', used: 912, limit: 1000, per: 'day' }, { name: 'KV lists', used: 38, limit: 1000, per: 'day' }, { name: 'R2 writes', used: 2500, limit: 1e6, per: 'month' }, { name: 'R2 reads', used: 48210, limit: 1e7, per: 'month' },
        { name: 'R2 storage', used: 6.2e9, limit: 1e10, per: 'total' },
      ],
      hours: Array.from({ length: 18 }, (_, i) => ({ at: start + i * H, n: Math.round(900 + 800 * Math.sin(i / 3) + (i * 379) % 500) })),
      workers: [['portfolio', 11200, 0], ['edgebin', 7300, 4], ['r2-files', 3100, 0], ['shortener', 1210, 0], ['mcp', 608, 12]].map(([name, requests, errors]) => ({ name, requests, errors })),
    };
  },
  server: (now) => ({
    nodes: [{ name: 'pve', online: true, cpu: 0.18 + Math.random() * 0.1, cores: 12, mem: 21.4 * GiB, maxmem: 32 * GiB, swap: 1.2 * GiB, maxswap: 8 * GiB, uptime: 1.9e6, in: 2.4e6, out: 6.1e5 }],
    guests: [['docker', 'lxc', 0.14, 6.1, 8], ['plex', 'lxc', 0.31, 2.2, 4], ['adguard', 'lxc', 0.01, 0.2, 0.5], ['nas', 'lxc', 0.02, 0.9, 2], ['homeassistant', 'qemu', 0.05, 2.9, 4], ['windows', 'qemu', 0, 0, 8], ['test', 'lxc', 0, 0, 1]]
      .map(([name, type, cpu, mem, max], i) => ({ id: 100 + i, name, type, running: i < 5, cpu, mem: mem * GiB, maxmem: max * GiB, uptime: 4e5 })),
    storage: [{ name: 'local-lvm', used: 210 * GiB, total: 350 * GiB }, { name: 'media', used: 7.1e12, total: 8e12 }],
    day: [{ name: 'node/pve/cpu', label: 'pve', points: wave(now, 'day', 0.18, 0.12) }],
  }),
  docker: () => ({ controls: true, hosts: [{ name: 'docker', address: '100.64.0.2', containers: [
    ['immich', 'running', 'Up 3 days (healthy)'], ['sonarr', 'running', 'Up 3 days'], ['radarr', 'running', 'Up 3 days'], ['seerr', 'running', 'Up 12 hours'],
    ['prowlarr', 'running', 'Up 3 days (unhealthy)'], ['nginx', 'running', 'Up 3 days'], ['backup', 'exited', 'Exited (1) 2 hours ago'],
  ].map(([name, state, status], i) => ({ id: `demo${i}`, name, state, status, image: `${name}:latest`, networks: [{ name: 'apps', ip: state === 'running' ? `172.18.0.${i + 2}` : null }],
    ports: { immich: [{ outside: '2283', inside: '2283' }], sonarr: [{ outside: '8989', inside: '8989' }], radarr: [{ outside: '7878', inside: '7878' }], seerr: [{ outside: '5055', inside: '5055' }], nginx: [{ outside: '80', inside: '80' }, { outside: '443', inside: '443' }, { outside: '127.0.0.1:8181', inside: '81' }], prowlarr: [{ outside: null, inside: '9696' }] }[name] ?? [], ...(state === 'running' && { cpu: 0.002 * i * i, mem: (180 + i * 97) * 2 ** 20 }) })) },
    { name: 'nas', address: '100.64.0.3', containers: ['nginx', 'syncthing'].map((name, i) => ({ id: `nas${i}`, name, state: 'running', status: 'Up 9 days', image: `${name}:latest`, networks: [], ports: i ? [{ outside: '8384', inside: '8384' }] : [], cpu: 0.004, mem: (90 + i * 60) * 2 ** 20 })) }] }),
  // One of them walks to the other access point every half minute. The access point upstairs is offline, so it is not there.
  network: (now) => ({ controls: true, full: 5e6, points: ['Downstairs', 'Main'], devices: [
    ['iPad', Math.floor(now / 30e3) % 2, -52, 310e3, 9e3], ['Laptop', 1, -64, 1.4e6, 88e3], ['Living room TV', 1, -57, 2.9e6, 42e3], ['Pixel 9', 0, -71, 81e3, 12e3],
    ['Printer', 1, null], ['PlayStation', 1, -49, 5.2e6, 640e3], ['Thermostat', 0, -66, 40, 20], ['Espressif device', 0, -82, 0, 0],
  ].map(([name, at, signal = null, down, up], i) => ({ id: `02:00:00:00:00:0${i}`, name, on: ['Downstairs', 'Main'][at], ip: `192.168.1.${40 + i}`, blocked: name === 'Printer', wifi: name !== 'Printer', pin: name === 'Thermostat' ? 'Downstairs' : null, signal,
    speed: name === 'Printer' ? null : { down: down * (1 + 0.2 * Math.sin(now / 9e3 + i)), up } })) }),
  tailscale: (now) => ({ machines: [
    ['dashy', 'Linux', { way: 'This machine', exit: 'Offered', routes: ['192.168.1.0/24'] }], ['docker', 'Linux', { way: 'Direct' }], ['laptop', 'Windows', { way: 'Direct', ends: 5 }], ['nas', 'Linux', {}], ['pixel-9', 'Android', { way: 'Relayed', ends: 141 }], ['ipad', 'iOS', { seen: 3 / 24 }], ['old-laptop', 'Linux', { seen: 62, ends: -20 }],
  ].map(([name, system, { seen = null, ends = null, ...more }], i) => ({ id: `n${i}`, name, system, ip: `100.64.0.${i + 1}`, online: seen == null, seen: seen && now - seen * 86400e3, ends: ends && now + (ends + 0.1) * 86400e3, trouble: ends == null || ends > 7 ? null : ends < 0 ? 'over' : 'soon', ...more })) }),
  // One minute something is in view, the next nothing is.
  frigate: (now) => { const minute = Math.floor(now / 60e3) * 60e3; const car = { label: 'car', name: null, camera: 'driveway', count: 1, since: minute - 200e3 }; return minute / 60e3 % 2 ? { now: [], last: car } : { now: [{ label: 'person', name: null, camera: 'front_door', count: 2, since: minute }, car, { label: 'dog', name: null, camera: 'garden', count: 1, since: minute - 400e3 }], last: null }; },
  // One minute somebody is watching, the next nobody is.
  plex: (now) => ({ people: Math.floor(now / 60e3) % 2 ? [{ id: '1', name: 'bunnxr', title: null }] : [{ id: '1', name: 'bunnxr', title: 'Severance', detail: 'S2 E4 · Woe’s Hollow', cover: poster('<circle cx="20" cy="26" r="9" fill="#8a8a8a"/><path d="M0 60V44l20-9 20 9v16z" fill="#5c5c5c"/>'), stream: [['Player', 'Living room TV · Plex for Apple TV · tvOS'], ['Stream', 'Direct play'], ['Quality', 'Original · 18.4 Mbps'], ['Video', 'HEVC 4k Dolby Vision'], ['Audio', 'EAC3 5.1 Atmos · English'], ['File', 'MKV'], ['Connection', 'At home · 192.168.1.42'], ['Bandwidth', '26.1 Mbps']], position: 1.2e6, length: 3e6 }, { id: '2', name: 'sanji', title: 'Dune: Part Two', cover: poster('<circle cx="28" cy="15" r="6" fill="#a6a6a6"/><path d="M0 60V40q12-12 22-3t18-4v27z" fill="#666"/>'), stream: [['Player', 'Pixel 9 · Plex for Android'], ['Stream', 'Transcode · 4.2× speed'], ['Quality', '8 Mbps 1080p · 7.6 Mbps'], ['Video', 'HEVC 4k HDR10 → H264 1080p · GPU'], ['Audio', 'TrueHD 7.1 Atmos → AAC Stereo · English'], ['Subtitles', 'English · SRT · Burned in'], ['File', 'MKV → MPEGTS'], ['Connection', 'Remote · 203.0.113.7'], ['Bandwidth', '9.8 Mbps']], paused: true, position: 6.6e6, length: 9.96e6 }, { id: '3', name: 'bunnxo', title: null }] }),
};

// A made-up cover.
function poster(shapes) {
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 60"><path fill="#3a3a3a" d="M0 0h40v60H0z"/>${shapes}</svg>`)}`;
}

// A line that only goes up, with pauses.
function climb(now, since, step, to) {
  const n = Math.floor(since / step);
  const steps = Array.from({ length: n }, (_, i) => Math.max(0, Math.sin(i / 7) + 0.3));
  const all = steps.reduce((a, b) => a + b);
  let sum = 0;
  return [[(now - since) / 1000, 0, 0], ...steps.map((s, i) => { sum += s; const v = (sum / all) * to; return [(now - since + (i + 1) * step) / 1000, v, v]; })];
}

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
