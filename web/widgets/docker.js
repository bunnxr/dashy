import { html } from '../html.js';
import { bytes, percent } from '../format.js';
import { dot, list } from '../parts.js';
export const title = 'Containers';

const state = (c) => (c.state !== 'running' || /unhealthy/.test(c.status) ? (c.state === 'exited' && /\(0\)/.test(c.status) ? 'off' : 'bad') : 'good');
const ORDER = { bad: 0, good: 1, off: 2 }; // what needs attention comes first

export const render = (data, { limit = 10 }) => data.hosts.map((host) => {
  const items = host.containers.map((c) => ({ ...c, is: state(c) })).sort((a, b) => ORDER[a.is] - ORDER[b.is] || a.name.localeCompare(b.name));
  const running = items.filter((c) => c.state === 'running').length;
  return html`<section><div class="row"><span class="strong">${host.name}</span><span class="small">${running} of ${items.length} running</span></div>
    ${list(items.map((c) => html`<span class="cut" data-tip="${c.image}">${dot(c.is, c.state)}${c.name}</span>${c.is === 'good' && c.mem != null ? html`<span class="small" data-tip="${c.status}">${c.cpu != null && percent(c.cpu)} <span class="dim">${bytes(c.mem)}</span></span>` : html`<span class="small dim cut">${c.status.replace(/ \((healthy|unhealthy)\)/, c.is === 'bad' ? ', $1' : '').replace(/^Up /, '')}</span>`}`), limit, 'pairs')}</section>`;
});
