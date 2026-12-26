import { html } from '../html.js';
import { bytes, percent } from '../format.js';
import { dot, list } from '../parts.js';
import { choices, isOpen, opener } from '../acts.js';
export const title = 'Containers';

const state = (c) => (c.state !== 'running' || /unhealthy/.test(c.status) ? (c.state === 'exited' && (c.stoppedHere || /\(0\)/.test(c.status)) ? 'off' : 'bad') : 'good');
const ORDER = { bad: 0, good: 1, off: 2 }; // what needs attention comes first

const health = (status) => status.replace(/ \((healthy|unhealthy)\)/, ', $1').replace(/ \(health: starting\)/, ', starting');

// What a click shows: how to reach it, what it runs, and the buttons.
const port = (p) => html`<span>${p.outside && html`${p.outside} <span class="dim" role="img" aria-label="to">→</span> `}${p.inside}</span>`;
const ports = (c) => (c.ports?.length ? c.ports.map(port) : c.networks?.some((n) => n.name === 'host') ? 'All of the host' : c.state === 'running' && 'None');
const facts = (c) => [['Ports', ports(c)], ['Image', c.image], ['Network', c.networks?.map((n) => html`<span>${n.name}${n.ip && html` <span class="dim">${n.ip}</span>`}</span>`)], ['Status', health(c.status)]].filter(([, value]) => value && value.length);
const more = (c, box, controls) => html`<div class="row options"><dl class="info small">${facts(c).map(([name, value]) => html`<dt>${name}</dt><dd>${value}</dd>`)}</dl>
  ${controls && choices(box, ['running', 'restarting', 'paused'].includes(c.state) ? ['restart', 'stop'] : ['start'], c.name)}</div>`;

const row = (c, box, controls) => html`<div class="row device">${opener('docker', box, html`${dot(c.is, c.state)}${c.name}`)}${c.is === 'good' && c.mem != null
  ? html`<span class="small">${c.cpu != null && percent(c.cpu)} <span class="dim">${bytes(c.mem)}</span></span>`
  : html`<span class="small dim cut">${(c.is === 'bad' ? health(c.status) : c.status.replace(/ \(.*healthy\)/, '')).replace(/^Up /, '')}</span>`}</div>
  ${isOpen('docker', box) && more(c, box, controls)}`;

export const render = (data, { limit = 10 }) => data.hosts.map((host) => {
  const items = host.containers.map((c) => ({ ...c, is: state(c) })).sort((a, b) => ORDER[a.is] - ORDER[b.is] || a.name.localeCompare(b.name));
  const running = items.filter((c) => c.state === 'running').length;
  return html`<section><div class="row"><span class="strong">${host.name}</span><span class="small">${running} of ${items.length} running</span></div>
    ${list(items.map((c) => row(c, `${host.name}/${c.id}`, data.controls)), limit, 'pairs')}</section>`;
});
