import { html } from '../html.js';
import { ago } from '../format.js';
import { list, outside } from '../parts.js';
export const title = 'News';
export const render = (data, { limit }) => list(data.items.map((item) => html`${outside(item.url, item.title, 'title')}
  <p class="facts small"><span>${ago(item.at)}</span><span>${item.from}</span></p>`), limit, 'feed');
