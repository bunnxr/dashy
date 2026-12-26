import { html } from '../html.js';
import { percent, span } from '../format.js';
import { bar } from '../parts.js';
export const title = 'Plex';
export const href = 'https://app.plex.tv/';

const watched = (p) => html`<p class="strong cut">${p.title}</p>${p.detail && html`<p class="small cut">${p.detail}</p>`}
  ${p.length > 0 && bar(p.position / p.length, { plain: true, label: `${percent(p.position / p.length)} watched` })}
  <p class="row small dim"><span>${p.paused ? 'Paused' : 'Playing'}</span>${p.length > 0 && html`<span>${span(p.length - p.position)} left</span>`}</p>`;

export const render = ({ people }) => html`<ul class="people">${people.map((p) => html`<li>
  ${p.photo ? html`<img src="/api/plex/photo?user=${encodeURIComponent(p.id)}" alt="" width="40" height="40">` : html`<span class="photo" aria-hidden="true">${p.name[0].toUpperCase()}</span>`}
  <div><p class="small cut">${p.name}</p>${p.error ? html`<p class="notice">${p.error}</p>` : p.title ? watched(p) : html`<p class="dim">Not watching</p>`}${p.note && html`<p class="small dim">${p.note}</p>`}</div></li>`)}</ul>`;
