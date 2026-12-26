import { html } from '../html.js';
import { bytes, count, exact, until } from '../format.js';
import { list, meter } from '../parts.js';
export const title = 'Cloudflare';
export const href = 'https://dash.cloudflare.com/?to=/:account/workers-and-pages';

const hour = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const PER = { day: 'today', month: 'this month', total: 'stored' };

export function render(data, { view }) {
  const show = (m) => (m.per === 'total' ? (n) => bytes(n, 1000) : count);
  const all = data.meters.map((m) => meter(m.name, m.used / m.limit, html`<span>${show(m)(m.used)} of ${show(m)(m.limit)} ${PER[m.per]}</span>`));
  // Short: the main one and whatever is closest to its limit.
  const close = view === 'short' ? data.meters.map((m, i) => [i, m.used / m.limit]).slice(1).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([i]) => i).sort((a, b) => a - b) : null;
  const top = Math.max(1, ...(data.hours ?? []).map((h) => h.n));
  return html`${all[0]}
    ${data.hours && html`<figure class="hours" aria-label="Worker requests by hour, today"><div>${Array.from({ length: 24 }, (_, i) => {
      const h = data.hours[i];
      return h ? html`<span tabindex="0" data-tip="${hour.format(h.at)}: ${exact(h.n)} requests"><i style="height:${((h.n / top) * 100).toFixed(1)}%"></i></span>` : html`<span></span>`;
    })}</div><figcaption class="row small dim"><span>Requests by hour</span><span>Resets ${until(data.resets)}</span></figcaption></figure>`}
    ${close ? close.map((i) => all[i]) : html`<div class="two roomy">${all.slice(1)}</div>`}
    ${data.workers.length > 0 && html`<h3>Workers today</h3>${list(data.workers.map((w) => html`<span class="cut">${w.name}</span><span>${w.errors > 0 && html`<span class="bad">${count(w.errors)} errors</span> `}<span class="strong">${count(w.requests)}</span></span>`), close ? 4 : 12, 'pairs')}`}
    ${data.failed.length > 0 && html`<p class="notice" data-tip="${data.failed.join('\n')}">${data.failed.length} of the numbers could not be read</p>`}`;
}
