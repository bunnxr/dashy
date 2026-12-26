import { html } from './html.js';

const short = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const full = new Intl.NumberFormat('en');
export const count = (n) => (n < 1000 ? full.format(n) : short.format(n).toLowerCase());
export const exact = (n) => full.format(n);
export const percent = (part) => `${part > 0 && part < 0.01 ? '<1' : Math.round(part * 100)}%`;

// Memory counts in 1024s, disks and R2 in 1000s, the way Proxmox and Cloudflare show them.
export function bytes(n, base = 1024) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0;
  while (n >= base && i < units.length - 1) { n /= base; i++; }
  return `${n < 10 && i > 1 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
}

// Network speed, given in bytes a second and shown in bits, like internet plans are.
export function bits(n) {
  n *= 8;
  if (n < 1e3) return '0';
  if (n < 1e6) return `${Math.round(n / 1e3)} kbps`;
  return n < 1e9 ? `${n < 1e7 ? (n / 1e6).toFixed(1) : Math.round(n / 1e6)} Mbps` : `${(n / 1e9).toFixed(1)} Gbps`;
}

export function span(ms) {
  const minutes = Math.max(0, Math.floor(ms / 60e3));
  if (minutes < 1) return 'under 1m';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`;
}
function since(ms) {
  const minutes = Math.floor(ms / 60e3);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 43200) return `${Math.floor(minutes / 1440)}d`;
  if (minutes < 525600) return `${Math.floor(minutes / 43200)}mo`;
  return `${Math.floor(minutes / 525600)}y`;
}

// Times are left as marks and filled in by tick(), so a widget is only redrawn when its data really changed.
const when = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const ago = (at) => at && html`<time data-ago="${at}" data-tip="${when.format(at)}"></time>`;
export const until = (at) => at && html`<time data-until="${at}" data-tip="${when.format(at)}"></time>`;
export function tick(root = document) {
  const now = Date.now();
  for (const el of root.querySelectorAll('time')) {
    const text = el.dataset.ago ? since(now - el.dataset.ago) : el.dataset.until > now ? `in ${span(el.dataset.until - now)}` : 'any moment';
    if (el.textContent !== text) el.textContent = text;
  }
}
