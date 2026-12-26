import { html } from '../html.js';
import { percent, span } from '../format.js';
import { bar } from '../parts.js';
export const title = 'Plex';
export const href = 'https://app.plex.tv/';

const watching = ({ id, sessions }) => (sessions.length ? sessions.map((s) => html`<div class="watching">
  ${s.art ? html`<img src="/api/plex/art?server=${encodeURIComponent(id)}&path=${encodeURIComponent(s.art)}" alt="" width="60" height="90" loading="lazy">` : html`<div class="poster" aria-hidden="true">${s.title[0]}</div>`}
  <div><p class="strong cut">${s.title}</p>${s.detail && html`<p class="cut">${s.detail}</p>`}
  <p class="small cut"><span class="who">${s.user}</span> on ${s.player}${s.away && ', away'}</p>
  ${s.length > 0 && bar(s.at / s.length, { plain: true, label: `${percent(s.at / s.length)} watched` })}
  <p class="facts small dim"><span>${s.paused ? 'Paused' : `${span(s.length - s.at)} left`}</span><span class="cut">${s.how}${s.quality && ` ${s.quality}`}</span></p></div></div>`)
  : html`<p>Nobody is watching</p>`);

// With one server its name says nothing new.
export const render = ({ servers, failed }) => html`${servers.length > 1 ? servers.map((s) => html`<section><h3 class="cut">${s.name}</h3>${watching(s)}</section>`) : watching(servers[0])}
  ${failed.map((text) => html`<p class="notice">${text}</p>`)}`;
