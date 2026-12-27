import { html } from '../html.js';
import { list } from '../parts.js';
import { copyable, isOpen, opener } from '../acts.js';
export const title = 'Tailscale';

const since = (at) => html`<time data-ago="${at}"></time>`;
const ends = (m) => (m.trouble === 'over' ? html`<span class="bad">Ended</span>` : m.ends && html`<time${m.trouble && html` class="bad"`} data-until="${m.ends}"></time>`);

// What a click shows. What is not known is left out.
const facts = (m) => [['IP', m.ip && copyable(m.ip)], ['System', m.system], ['Connection', m.way], ['Exit node', m.exit], ['Routes', m.routes?.map((r) => html`<span>${r}</span>`)], ['Login ends', ends(m)]].filter(([, value]) => value);

const row = (m) => html`<div class="row device${!m.online && ' away'}">${opener('tailscale', m.id, html`${m.name}${!m.online && html`<span class="unseen">, offline</span>`}`)}<span class="small dim">${m.trouble ? html`<span${m.online && html` class="bad"`}>${m.trouble === 'over' ? 'Login ended' : 'Login ends soon'}</span>` : m.online ? m.system : m.seen && since(m.seen)}</span></div>
  ${isOpen('tailscale', m.id) && html`<div class="row options"><dl class="info small">${facts(m).map(([name, value]) => html`<dt>${name}</dt><dd>${value}</dd>`)}</dl></div>`}`;

// One list, those that are online first. The others are grey, with how long they have been gone.
export const render = ({ machines }, { limit = 12 }) => html`<section class="place">${list(machines.map(row), limit, 'pairs')}</section>`;
