import { html } from '../html.js';
import { bits } from '../format.js';
import { list } from '../parts.js';
import { choices, copyable, isOpen, naming, opener } from '../acts.js';
export const title = 'Network';

// Speed right now: one number for both ways, its unit smaller. From 1 Mbps it is bright, so who is busy stands out. Nothing when UniFi does not tell.
const total = (d) => (d.speed && !d.blocked ? d.speed.down + d.speed.up : 0);
const amount = (n, full) => { const [number, unit] = bits(n).split(' '); return html`<span class="amount${n * 8 >= 1e6 ? ' busy' : ''}${full ? ' full' : ''}">${number} <small>${unit}</small></span>`; };
const isFull = (d, full) => Math.max(d.speed.down, d.speed.up) >= full * 0.8; // one way is enough: a plan has its speed for each
const state = (d, full) => (d.still ? html`<span class="small bad">Blocked, still connected</span>` : d.blocked ? html`<span class="small dim">Blocked</span>`
  : d.speed && (total(d) * 8 < 1e3 ? html`<span class="small dim">Idle</span>` : amount(total(d), isFull(d, full))));
const ways = (s) => html`<span class="small ways"><span><span class="dim" role="img" aria-label="Down">↓</span> ${bits(s.down)}</span><span><span class="dim" role="img" aria-label="Up">↑</span> ${bits(s.up)}</span></span>`;

// Wi-Fi strength as five dots like on iOS 7, dark where it does not reach. Red when it is weak.
function strength(signal) {
  if (signal == null) return html`<span class="signal"></span>`; // keeps the others in line
  const level = signal > -55 ? 5 : signal > -62 ? 4 : signal > -69 ? 3 : signal > -76 ? 2 : 1;
  return html`<span class="signal${level === 1 ? ' weak' : ''}" role="img" aria-label="Signal ${level} of 5">${[1, 2, 3, 4, 5].map((i) => html`<i${i <= level && html` class="on"`}></i>`)}</span>`;
}

// Locked to an access point. Red when it is on another one: access points that only act like UniFi may not listen.
const PIN = 'M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z';
const pin = (d) => d.pin && html`<svg class="pin${d.on && d.on !== d.pin ? ' bad' : ''}" viewBox="0 0 24 24" role="img" aria-label="Pinned to ${d.pin}"><path d="${PIN}"/></svg>`;

const row = (d, group, { controls, full }) => html`<div class="row device" data-move="${d.id}" data-in="${group}">${opener('network', d.id, html`${d.name}${pin(d)}`)}<span class="end">${state(d, full)}${strength(d.signal)}</span></div>
  ${isOpen('network', d.id) && html`<div class="row options">${(controls && naming(d.id, d.name)) || html`<span class="small">${d.ip ? copyable(d.ip) : html`<span class="dim">No IP known</span>`}</span>${d.speed && !d.blocked && ways(d.speed)}${controls && choices(d.id, [(d.pin || d.wifi) && !d.blocked && (d.pin ? 'unpin' : 'pin'), 'alias', d.blocked ? 'allow' : 'block'].filter(Boolean), d.name)}`}</div>`}`;

// One group for each access point that is online, in order of name and also when nothing is on it, so nothing jumps when a
// device comes or goes. Then what is on a cable. A blocked device whose access point is offline or not known goes in the last group.
export function render({ points = [], devices, controls, full = Infinity }, { limit = 12 }) {
  const used = devices.filter((d) => d.on && !d.blocked).map((d) => d.on);
  const groups = [...new Set([...points, ...used])].sort((a, b) => (a === 'Cable') - (b === 'Cable') || a.localeCompare(b, 'en', { numeric: true }));
  if (!devices.length && !groups.length) return html`<p class="small dim">No devices connected</p>`;
  if (!groups.length) groups.push('Devices');
  return groups.map((title) => {
    const own = devices.filter((d) => (groups.includes(d.on) ? d.on : groups.at(-1)) === title);
    return html`<section class="place"><div class="row small" data-move="${title}" data-in="${title}"><h3>${title}</h3><span class="dim">${own.filter((d) => !d.blocked).length}</span></div>${list(own.map((d) => row(d, title, { controls, full })), limit, 'pairs')}</section>`;
  });
}
