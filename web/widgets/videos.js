import { html } from '../html.js';
import { ago } from '../format.js';
import { list, outside } from '../parts.js';
export const title = 'Videos';
export const frameless = ({ view }) => view !== 'list';

const picture = (v) => html`<img src="${v.image}" alt="" width="320" height="180" loading="lazy" decoding="async">`;
const facts = (v) => html`<p class="facts small"><span>${ago(v.at)}</span><span class="cut">${outside(v.fromUrl, v.from)}</span></p>`;
export function render(data, { view, limit = 12 }) {
  if (view === 'list') return list(data.items.map((v) => html`<div class="clip">${picture(v)}<div>${outside(v.url, v.title, 'title')}${facts(v)}</div></div>`), limit, 'feed');
  return html`<ul class="videos" tabindex="0" aria-label="New videos">${data.items.slice(0, limit).map((v) => html`<li class="card">${picture(v)}<div>${outside(v.url, v.title, 'title')}${facts(v)}</div></li>`)}</ul>`;
}
