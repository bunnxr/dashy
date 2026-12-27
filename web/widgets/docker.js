import { html } from '../html.js';
import { bytes, percent } from '../format.js';
import { dot, list } from '../parts.js';
import { choices, copyable, filter, isOpen, onlyOf, opener } from '../acts.js';
export const title = 'Containers';

const state = (c) => (c.state !== 'running' || /unhealthy/.test(c.status) ? (c.state === 'exited' && (c.stoppedHere || /\(0\)/.test(c.status)) ? 'off' : 'bad') : 'good');
const ORDER = { bad: 0, good: 1, off: 2 }; // what needs attention comes first

const health = (status) => status.replace(/ \((healthy|unhealthy)\)/, ', $1').replace(/ \(health: starting\)/, ', starting');

// What a click shows: how to reach it, what it runs, and the buttons.
// A click on a port copies where it is reached: the host's address and the port. Not for a range, or one that only the host itself can reach.
const target = (outside, address) => (/^\d+$/.test(outside ?? '') ? address && `${address}:${outside}` : /^(?!127\.|\[::1\]).+:\d+$/.test(outside ?? '') ? outside : null);
const port = (p, address) => {
  const text = html`${p.outside && html`${p.outside} <span class="dim" role="img" aria-label="to">→</span> `}${p.inside}`;
  const to = target(p.outside, address);
  return to ? copyable(to, text) : html`<span>${text}</span>`;
};
const ports = (c, address) => (c.ports?.length ? c.ports.map((p) => port(p, address)) : c.networks?.some((n) => n.name === 'host') ? 'All of the host' : c.state === 'running' && 'None');
const facts = (c, { address, several }) => [several && ['Host', c.host.name], ['Ports', ports(c, address)], ['Image', c.image], ['Network', c.networks?.map((n) => html`<span>${n.name}${n.ip && html` <span class="dim">${n.ip}</span>`}</span>`)], ['Status', health(c.status)]].filter((fact) => fact && fact[1]?.length);
const more = (c, { box, controls, ...where }) => html`<div class="row options"><dl class="info small">${facts(c, where).map(([name, value]) => html`<dt>${name}</dt><dd>${value}</dd>`)}</dl>
  ${controls && choices(box, ['running', 'restarting', 'paused'].includes(c.state) ? ['restart', 'stop'] : ['start'], c.name)}</div>`;

const row = (c, at) => html`<div class="row device">${opener('docker', at.box, html`${dot(c.is, c.state)}${c.name}${at.twice && html` <span class="small dim">${c.host.name}</span>`}`)}${c.is === 'good' && c.mem != null
  ? html`<span class="small">${c.cpu != null && percent(c.cpu)} <span class="dim">${bytes(c.mem)}</span></span>`
  : html`<span class="small dim cut">${(c.is === 'bad' ? health(c.status) : c.status.replace(/ \(.*healthy\)/, '')).replace(/^Up /, '')}</span>`}</div>
  ${isOpen('docker', at.box) && more(c, at)}`;

// Next to the box's name: each Docker host with how many of its containers run. One that does not answer is red.
// With more than one, a click on a host lists only its containers.
const chosen = (hosts) => hosts.length > 1 && hosts.find((h) => h.name === onlyOf('docker')); // none when that host is gone
export const aside = ({ hosts, failed = [] }) => [
  ...hosts.map((host) => {
    const { name, containers } = host, one = chosen(hosts);
    const on = containers.filter((c) => c.state === 'running').length;
    const text = html`${name} <span class="dim" role="img" aria-label="${on} of ${containers.length} running">${on}/${containers.length}</span>`;
    return html`<span class="host${one ? (one === host ? ' chosen' : ' other') : ''}">${hosts.length > 1 ? filter('docker', name, text) : text}</span>`;
  }),
  ...failed.map((text) => html`<span class="host bad">${text.split(': ')[0]} offline</span>`),
];

// The containers of all hosts in one list. The host is named when a container is open, and in the row when two have the same name.
export const render = ({ hosts, controls }, { limit = 10 }) => {
  const one = chosen(hosts);
  const all = (one ? [one] : hosts).flatMap((host) => host.containers.map((c) => ({ ...c, host, is: state(c) })))
    .sort((a, b) => ORDER[a.is] - ORDER[b.is] || a.name.localeCompare(b.name) || a.host.name.localeCompare(b.host.name));
  if (!all.length) return html`<p class="small dim">No containers</p>`;
  const twice = (c) => all.some((other) => other !== c && other.name === c.name);
  return list(all.map((c) => row(c, { box: `${c.host.name}/${c.id}`, controls, address: c.host.address, several: hosts.length > 1, twice: twice(c) })), limit, 'pairs');
};
