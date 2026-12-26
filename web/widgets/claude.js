import { html } from '../html.js';
import { meter } from '../parts.js';
import { until } from '../format.js';
export const title = 'Claude';
export const href = 'https://claude.ai/settings/usage';

// The thin line on each bar is how much of the time has passed: a bar that is past it is being used up too fast.
export function render(data) {
  const now = Date.now();
  return html`${data.windows.map(({ name, used, resets, length }) => {
    const over = resets && resets < now; // it has started again since the last look
    const passed = resets && !over ? 1 - (resets - now) / length : null;
    const label = name.replace(/^Current /, '').replace(/^./, (c) => c.toUpperCase()).replace(' (all models)', '');
    return meter(label, over ? 0 : used / 100, html`<span>${over ? 'Started again' : resets ? html`Resets ${until(resets)}` : ''}</span>${passed != null && html`<span>${Math.round(passed * 100)}% of time gone</span>`}`, { mark: passed });
  })}`;
}
