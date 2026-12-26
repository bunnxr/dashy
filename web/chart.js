// One line over time. Used by the graph widget and by others that want a small one.
import { html } from './html.js';
import { bytes, count, percent } from './format.js';

const SPAN = { hour: 3600, day: 86400, week: 7 * 86400, month: 30 * 86400, year: 365 * 86400 };
const UNIT = { percent, bytes, rate: (n) => `${bytes(n, 1000)}/s`, number: (n) => count(Math.round(n * 10) / 10) };
const time = (options) => { const f = new Intl.DateTimeFormat(undefined, options); return (t) => f.format(t * 1000); };
const clock = time({ hour: '2-digit', minute: '2-digit' });
const day = time({ day: 'numeric', month: 'short' });
const both = time({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const month = time({ month: 'short', year: 'numeric' });
const AXIS = { hour: clock, day: clock, week: day, month: day, year: month };
const POINT = { hour: clock, day: both, week: both, month: both, year: day };

const shown = new Map(); // id -> what is drawn there, for point()

// The top of the scale: a round number just above the highest point.
export function roof(most, unit) {
  if (unit === 'percent') return [0.05, 0.1, 0.25, 0.5, 1].find((n) => most <= n) ?? most;
  const base = unit === 'bytes' ? 1024 : 1000;
  let size = 1;
  while (most >= size * base) size *= base;
  return ([1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((n) => most <= n * size) ?? base) * size;
}

// Averages over fixed pieces of time, SLOTS in the whole range and the last one still going on. Pieces without numbers are null.
const SLOTS = 48;
export function calm(points, span) {
  const size = span / SLOTS, last = Math.floor(points.at(-1)[0] / size);
  const slots = Array.from({ length: SLOTS }, () => []);
  for (const p of points) slots[Math.floor(p[0] / size) - last + SLOTS - 1]?.push(p);
  return slots.map((s, i) => s.length > 0 && { t: (last - SLOTS + 1 + i) * size, a: s.reduce((sum, p) => sum + p[1], 0) / s.length, m: Math.max(...s.map((p) => p[2])) } || null);
}

// `window` ([from, to] in seconds) shows exactly that time, also what is still to come; `pace` draws a line from its start to the full top.
export function chart(id, { label, points }, { range, unit = 'number', top, small, axis = true, window: fixed, pace }) {
  const now = Math.floor(Date.now() / 1000);
  // The points sit on fixed times, so the picture only changes when there is a new one.
  const end = fixed?.[1] ?? (points.at(-1)[0] > now - SPAN[range] * 0.05 ? points.at(-1)[0] : now);
  const from = fixed?.[0] ?? end - SPAN[range];
  const most = Math.max(...points.map((p) => p[1]));
  const peak = Math.max(...points.map((p) => p[2]));
  const high = top ?? roof(most, unit);
  const seen = points.filter(([t]) => t >= from).map(([t, a, m]) => ({ t, a, m, x: (t - from) / (end - from), y: Math.min(1, a / (high || 1)) }));
  shown.set(id, { seen, unit, range });

  // A gap in the numbers is a gap in the line.
  const steps = seen.slice(1).map((p, i) => p.t - seen[i].t).sort((a, b) => a - b);
  const usual = steps[Math.floor(steps.length / 2)] ?? 0;
  const parts = [];
  for (const [i, p] of seen.entries()) i && p.t - seen[i - 1].t <= usual * 4 ? parts.at(-1).push(p) : parts.push([p]);
  const say = UNIT[unit];
  const at = ({ x, y }) => `${(x * 1000).toFixed(1)} ${(100 - y * 100).toFixed(1)}`;
  const line = parts.map((part) => `M${part.map(at).join('L')}${part.length === 1 ? 'h.1' : ''}`).join('');
  const area = parts.map((part) => `M${(part[0].x * 1000).toFixed(1)} 100L${part.map(at).join('L')}L${(part.at(-1).x * 1000).toFixed(1)} 100Z`).join('');

  const last = seen.at(-1).a;
  return html`<figure class="chart"><figcaption class="row small"><span class="cut">${label}</span><span class="dim">Now <span class="strong">${say(last)}</span>${!fixed && `, peak ${say(peak)}`}</span></figcaption>
    <div class="plot${small ? ' small' : ''}" data-chart="${id}" tabindex="0" role="img" aria-label="${label || 'Graph'}: now ${say(last)}, at most ${say(peak)}"><svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">${pace && html`<path class="pace" d="M0 100L1000 0"/>`}<path class="area" d="${area}"/><path class="line" d="${line}"/></svg><span class="top">${say(high)}</span></div>
    ${axis && html`<div class="row small dim axis"><span>${AXIS[range](from)}</span><span>${AXIS[range]((from + end) / 2)}</span><span>${AXIS[range](end)}</span></div>`}</figure>`;
}

// The same as slim bars, without a frame or a scale: for a glance.
export function strip(id, { label, points }, { range, unit = 'number' }) {
  const slots = calm(points, SPAN[range]);
  const seen = slots.flatMap((s, i) => (s ? [{ ...s, x: (i + 0.5) / SLOTS, y: 1, slot: i }] : []));
  shown.set(id, { seen, unit, range });
  const high = roof(Math.max(...seen.map((s) => s.a)), unit) || 1;
  const say = UNIT[unit], peak = say(Math.max(...seen.map((s) => s.m)));
  const start = seen.at(-1).t - SPAN[range] * (1 - 1 / SLOTS);
  return html`<figure class="chart"><figcaption class="row small dim"><span class="cut">${label}</span><span>Peak <span class="strong">${peak}</span></span></figcaption>
    <div class="plot strip" data-chart="${id}" tabindex="0" role="img" aria-label="${label}: now ${say(seen.at(-1).a)}, at most ${peak}">${slots.map((s) => html`<i${s ? html` style="height:${Math.min(100, (s.a / high) * 100).toFixed(1)}%"` : html` class="none"`}></i>`)}</div>
    <div class="row small axis"><span>${AXIS[range](start)}</span><span>${AXIS[range](start + SPAN[range] / 2)}</span><span>Now</span></div></figure>`;
}

// The point nearest to x (0 to 1), or point number i.
export function point(id, { x, i }) {
  const { seen, unit, range } = shown.get(id) ?? {};
  if (!seen?.length) return null;
  i = i === undefined ? seen.reduce((best, p, n) => (Math.abs(p.x - x) < Math.abs(seen[best].x - x) ? n : best), 0) : Math.max(0, Math.min(seen.length - 1, i));
  const p = seen[i];
  const say = UNIT[unit];
  return { i, slot: p.slot, x: p.x, y: p.y, text: `${POINT[range](p.t)}\n${say(p.a)}${say(p.m) !== say(p.a) ? `, at most ${say(p.m)}` : ''}` };
}
