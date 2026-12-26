import { html } from '../html.js';
import { bytes, percent, span } from '../format.js';
import { chart } from '../chart.js';
import { dot, list, meter } from '../parts.js';
export const title = 'Server';

export const render = (data, { limit = 8, key }) => html`${data.nodes.map((n) => (n.online ? html`<section>
    <div class="row"><span class="strong">${dot('good', 'online')}${n.name}</span><span class="small">Up ${span(n.uptime * 1000)}</span></div>
    <div class="two">${meter('CPU', n.cpu, html`<span>${n.cores} threads</span>`)}${meter('Memory', n.mem / n.maxmem, html`<span>${bytes(n.mem)} of ${bytes(n.maxmem)}</span>`)}</div>
    ${data.day.filter((d) => d.label === n.name && d.points.length > 1).map((d) => chart(`${key}:${n.name}`, { ...d, label: 'CPU, last 24 hours' }, { range: 'day', unit: 'percent', small: true }))}</section>`
  : html`<div class="row"><span class="strong">${dot('bad', 'offline')}${n.name}</span><span class="bad">Offline</span></div>`))}
  ${data.storage.length > 0 && html`<div class="two">${data.storage.map((s) => meter(s.name, s.used / s.total, html`<span>${bytes(s.used, 1000)} of ${bytes(s.total, 1000)}</span>`))}</div>`}
  ${data.guests.length > 0 && html`<div class="row"><h3>Guests</h3><span class="small">${data.guests.filter((g) => g.running).length} of ${data.guests.length} running</span></div>
  ${list(data.guests.map((g) => html`<span class="cut" data-tip="${g.type === 'lxc' ? 'Container' : 'Virtual machine'} ${g.id}">${dot(g.running ? 'good' : 'off', g.running ? 'running' : 'stopped')}${g.name}</span>${g.running ? html`<span class="small"><span data-tip="CPU">${percent(g.cpu)}</span> <span class="dim" data-tip="Memory, of ${bytes(g.maxmem)}">${bytes(g.mem)}</span></span>` : html`<span class="small dim">Stopped</span>`}`), limit, 'pairs')}`}`;
