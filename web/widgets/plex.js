import { html } from '../html.js';
import { span } from '../format.js';
export const title = 'Plex';
export const href = 'https://app.plex.tv/';

// The cover, then the title, the episode, and who is watching with the time left. What does not fit is cut.
const cover = (p) => (p.cover ? html`<img src="${p.cover}" alt="" width="40" height="60">` : html`<span class="cover" aria-hidden="true">${p.title[0].toUpperCase()}</span>`);
const left = (p) => p.length > 0 && `${span(p.length - p.position)} left`;
const idOf = (p) => String(p.id ?? p.name);
const who = (p) => [p.name, p.paused && 'Paused', left(p) || (!p.paused && 'Playing')].filter(Boolean).join(' · ');
const watching = (p) => html`<li>${cover(p)}<div>${p.stream ? html`<button type="button" class="strong cut" data-window="${idOf(p)}" aria-haspopup="dialog">${p.title}</button>` : html`<p class="strong cut">${p.title}</p>`}${p.detail && html`<p class="small cut">${p.detail}</p>`}
  <p class="small dim cut">${who(p)}</p></div></li>`;

// The window with everything Tautulli says about the stream. Nothing when it is over.
export function details({ people }, id) {
  const p = people.find((other) => idOf(other) === id);
  return p?.title && p.stream && html`<div class="playing">${cover(p)}<div><h2 id="window-name">${p.title}</h2>${p.detail && html`<p class="small">${p.detail}</p>`}<p class="small dim">${who(p)}</p></div></div>
    <dl class="info small">${p.stream.map(([name, text]) => html`<dt>${name}</dt><dd>${text}</dd>`)}</dl>`;
}

// Nobody is watching: the Plex icon alone at one end of a bench, seen from behind and slumped to one side. Flat shapes only.
const ALONE = html`<svg class="alone" viewBox="0 0 200 92" aria-hidden="true">
  <g transform="rotate(-11 66 62)"><rect x="44" y="12" width="46" height="52" rx="12" fill="#a6a6a6"/><path d="M58.5 20h8l7.5 10.5l-7.5 10.5h-8l7.5 -10.5z" fill="var(--card)"/></g>
  <path d="M34 44v44M166 44v44" stroke="#3f3f3f" stroke-width="6" stroke-linecap="round"/>
  <g fill="#575757"><rect x="16" y="48" width="168" height="7" rx="3.5"/><rect x="16" y="59" width="168" height="7" rx="3.5"/><rect x="10" y="71" width="180" height="6" rx="3"/></g></svg>`;

export function render({ people }) {
  const busy = people.filter((p) => p.title && !p.error);
  // The same trouble with several accounts is said once.
  const troubles = new Map();
  for (const p of people) for (const text of new Set([p.error, p.note])) if (text) troubles.set(text, [...(troubles.get(text) ?? []), p.name]);
  const quiet = !busy.length && people.some((p) => !p.error); // when nothing could be asked, nobody knows
  return html`${quiet && html`<div class="quiet">${ALONE}<p class="small dim">Nobody is watching me</p></div>`}${(busy.length > 0 || troubles.size > 0) && html`<ul class="people">${busy.map(watching)}
    ${[...troubles].map(([text, names]) => html`<li><p class="small dim">${names.join(', ')}: ${text}</p></li>`)}</ul>`}`;
}
