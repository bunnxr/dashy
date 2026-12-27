import { html } from '../html.js';
import { meter } from '../parts.js';
import { chart } from '../chart.js';
import { percent, until } from '../format.js';
export const title = 'Claude';
export const href = 'https://claude.ai/settings/usage';

const DAY = 86400e3;
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

// Where it ends if it goes on like this. Too early in the window that says nothing yet.
export function pace({ used, resets, length }, now) {
  const gone = 1 - (resets - now) / length;
  if (used >= 100) return { out: now };
  if (!used || gone < 0.1) return null;
  const end = used / gone;
  return end <= 100 ? { end } : { out: Math.round((now + ((100 - used) / used) * gone * length) / 60e3) * 60e3 };
}

// The thin line on each bar is how much of the time has passed: a bar that is past it is being used up too fast.
function limits({ windows, days }) {
  const now = Date.now();
  return windows.map((w) => {
    const { name, used, resets, length } = w;
    const over = resets && resets < now; // it has started again since the last look
    const live = resets && !over;
    const passed = live ? 1 - (resets - now) / length : null;
    const ahead = live && pace(w, now);
    const label = name.replace(/^Current /, '').replace(/^./, (c) => c.toUpperCase()).replace(' (all models)', '');
    const right = used >= 100 && live ? html`<span class="bad">Used up</span>` : ahead?.out ? html`<span class="bad">Runs out ${until(ahead.out)}</span>`
      : ahead ? html`<span>Heading for ${Math.round(ahead.end)}%</span>` : passed != null && html`<span>${Math.round(passed * 100)}% of time gone</span>`;
    const bar = meter(label, over ? 0 : used / 100, html`<span>${over ? 'Started again' : resets ? html`Resets ${length > DAY && `${weekday.format(resets)}, `}${until(resets)}` : ''}</span>${right}`, { mark: passed });
    if (label !== 'Week' || !live) return bar;
    const today = days?.at(-1)?.used;
    const left = (resets - now) / DAY;
    return html`<div>${bar}<div class="row small dim"><span>${today != null && `Today ${percent(today)}`}</span><span>${left > 1 ? `${Math.floor((100 - used) / left)}% a day left` : `${100 - used}% left`}</span></div></div>`;
  });
}

const line = (name, points, window, range) => (points?.length > 1 && window?.resets
  ? html`${chart(`claude:${name}`, { label: 'Dashed: an even pace', points }, { range, unit: 'percent', top: 1, pace: true, window: [(window.resets - window.length) / 1000, window.resets / 1000] })}`
  : html`<p class="dim">Nothing is running now</p>`);

function daily(days) {
  const most = Math.max(0.01, ...days.map((d) => d.used ?? 0));
  return html`<div class="daily" role="img" aria-label="Part of the week's limit used each day">${days.map((d, i) => html`<div${i === days.length - 1 ? html` class="now"` : ''}><b class="small strong">${d.used == null ? '–' : percent(d.used)}</b><span>${d.used != null && html`<i style="height:${((d.used / most) * 100).toFixed(1)}%"></i>`}</span><p class="small dim">${weekday.format(d.at)}</p></div>`)}</div>`;
}

export const render = (data) => html`${limits(data)}`;

// The window: how the session and the week went so far, and what each day took.
export function details(data) {
  const find = (word) => data.windows.find((w) => new RegExp(`^Current ${word}( \\(all models\\))?$`).test(w.name));
  return html`<h2 id="window-name">Claude</h2>
    <section><h3>This session</h3>${line('session', data.session, find('session'), 'hour')}</section>
    <section><h3>This week</h3>${line('week', data.week, find('week'), 'week')}</section>
    <section><h3>Part of the week used each day</h3>${daily(data.days ?? [])}</section>`;
}
