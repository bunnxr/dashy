import { html } from '../html.js';
import { outside } from '../parts.js';
export const title = 'Bookmarks';
export const render = (_, { groups }) => groups.map(({ name, links }) => html`<div class="links"><h3>${name}</h3><ul>${links.map(([text, url]) => html`<li>${outside(url, text)}</li>`)}</ul></div>`);
