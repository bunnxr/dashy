import { html } from '../html.js';
import { bytes, percent, span } from '../format.js';
import { strip } from '../chart.js';
import { dot, list, meter } from '../parts.js';
export const title = 'Server';

// view: 'main', 'storage' or 'guests' shows only that part.
const machines = (data, key) => data.nodes.map((n) => (n.online ? html`<section>
    <div class="row"><span class="strong">${dot('good', 'online')}${n.name}</span><span class="small">Up ${span(n.uptime * 1000)}</span></div>
    <div class="${n.maxswap ? 'three' : 'two'}">${meter('CPU', n.cpu, html`<span>${n.cores} threads</span>`)}${meter('Memory', n.mem / n.maxmem, html`<span>${bytes(n.mem)} of ${bytes(n.maxmem)}</span>`)}${n.maxswap > 0 && meter('Swap', n.swap / n.maxswap, html`<span>${bytes(n.swap)} of ${bytes(n.maxswap)}</span>`, { plain: true })}</div>
    ${data.day.filter((d) => d.label === n.name && d.points.length > 1).map((d) => strip(`${key}:${n.name}`, { ...d, label: 'CPU, last 24 hours' }, { range: 'day', unit: 'percent' }))}</section>`
  : html`<div class="row"><span class="strong">${dot('bad', 'offline')}${n.name}</span><span class="bad">Offline</span></div>`));

const storage = (data) => html`<div class="two">${data.storage.map((s) => meter(s.name, s.used / s.total, html`<span>${bytes(s.used, 1000)} of ${bytes(s.total, 1000)}</span>`))}</div>`;

const guests = (data, limit, named) => html`<div class="row">${named && html`<h3>Guests</h3>`}<span class="small${named ? '' : ' dim'}">${data.guests.filter((g) => g.running).length} of ${data.guests.length} running</span></div>
  ${list(data.guests.map((g) => html`<span class="cut" data-tip="${g.type === 'lxc' ? 'Container' : 'Virtual machine'} ${g.id}">${dot(g.running ? 'good' : 'off', g.running ? 'running' : 'stopped')}${g.name}</span>${g.running ? html`<span class="small"><span data-tip="CPU">${percent(g.cpu)}</span> <span class="dim" data-tip="Memory, of ${bytes(g.maxmem)}">${bytes(g.mem)}</span></span>` : html`<span class="small dim">Stopped</span>`}`), limit, 'pairs')}`;

export function render(data, { limit = 8, key, view }) {
  const part = (name, some) => (!view && some) || view === name;
  const none = html`<p class="dim">None. This needs the connection to Proxmox</p>`;
  return html`${part('main', true) && machines(data, key)}
    ${part('storage', data.storage.length) && (data.storage.length ? storage(data) : none)}
    ${part('guests', data.guests.length) && (data.guests.length ? guests(data, limit, !view) : none)}`;
}
