import { html } from '../html.js';
export const title = 'Calendar';

export function render() {
  const now = new Date();
  const first = (new Date(now.getFullYear(), now.getMonth(), 1).getDay() + 6) % 7; // weeks start on Monday
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const name = (options) => new Intl.DateTimeFormat('en', options).format(now);
  return html`<div class="row"><span class="strong big">${name({ weekday: 'long' })}, ${now.getDate()}</span><span>${name({ month: 'short', year: 'numeric' })}</span></div>
    <div class="days">${['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => html`<span class="dim">${d}</span>`)}${Array.from({ length: first }, () => html`<span></span>`)}${Array.from({ length: days }, (_, i) => (i + 1 === now.getDate() ? html`<b aria-current="date">${i + 1}</b>` : html`<span>${i + 1}</span>`))}</div>`;
}
