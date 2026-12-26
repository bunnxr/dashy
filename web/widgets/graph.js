// Several lines become several small graphs on the same scale, so they can be compared.
import { html } from '../html.js';
import { chart, roof } from '../chart.js';
export const title = 'Graph';

export function render({ range, lines }, { key, unit = 'number' }) {
  if (!lines.length) return html`<p class="setup">No numbers yet. They appear here from the moment their source is connected.</p>`;
  const top = roof(Math.max(...lines.flatMap((l) => l.points.map((p) => p[1]))), unit);
  const many = lines.length > 1;
  return lines.map((l, i) => chart(`${key}:${l.name}`, l, { range, unit, top, small: many, axis: i === lines.length - 1 }));
}
