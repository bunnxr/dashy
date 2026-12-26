// Pieces that several widgets use.
import { html } from './html.js';
import { percent } from './format.js';

// A bar. Turns red near the end; the number next to it says the same, so colour is never the only sign.
// `plain`: being full is not a problem. `mark` (0 to 1) draws a thin line, for "this is how far through the time you are".
export const bar = (part, { mark, label, plain } = {}) => {
  const width = Math.min(100, Math.max(part > 0 ? 1 : 0, part * 100));
  return html`<div class="bar${part >= 0.85 && !plain ? ' high' : ''}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(part * 100)}" aria-label="${label}"><i style="width:${width.toFixed(1)}%"></i>${mark != null && html`<b style="left:${(Math.min(1, Math.max(0, mark)) * 100).toFixed(0)}%"></b>`}</div>`;
};

export const meter = (name, part, detail, options) => html`<div class="meter">
  <div class="row"><span class="cut">${name}</span><span class="strong${part >= 0.85 && !options?.plain ? ' bad' : ''}">${percent(part)}</span></div>
  ${bar(part, { label: name, ...options })}
  ${detail && html`<div class="row small dim">${detail}</div>`}</div>`;

// Rows past `limit` hide behind a "Show more" button (main.js keeps it open across updates).
export const list = (items, limit = 10, name = 'list') => html`<ul class="${name}" data-more="${items.length > limit ? items.length - limit : ''}">${items.map((item, i) => html`<li${i >= limit ? html` class="extra"` : ''}>${item}</li>`)}</ul>`;

export const outside = (url, text, name = '') => (url ? html`<a class="${name}" href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>` : html`<span class="${name}">${text}</span>`);
export const dot = (state, label) => html`<i class="dot ${state}" role="img" aria-label="${label}"></i>`;
