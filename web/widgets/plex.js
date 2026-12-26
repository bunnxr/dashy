import { html } from '../html.js';
export const title = 'Plex';
export const href = 'https://app.plex.tv/';

export const render = ({ people }) => html`<ul class="people">${people.map((p) => html`<li>
  ${p.photo ? html`<img src="/api/plex/photo?user=${encodeURIComponent(p.id)}" alt="" width="40" height="40">` : html`<span class="photo" aria-hidden="true">${p.name[0].toUpperCase()}</span>`}
  <div><p class="small cut">${p.name}</p>${p.error ? html`<p class="notice">${p.error}</p>` : p.title ? html`<p class="strong cut">${p.title}</p>` : html`<p class="dim">Not watching</p>`}</div></li>`)}</ul>`;
