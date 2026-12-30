// Reads the config: which data the server has to fetch, and what the page draws.
import { sources } from './widgets/index.js';
import { isOn } from './features.js';
import { RANGES } from './history.js';

// Options that only change how a widget looks. Two widgets that differ only in these share one copy of the data.
const LOOKS = new Set(['type', 'title', 'limit', 'view', 'unit', 'opens', 'needs']);

function hash(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export function keyOf(widget) {
  const own = Object.entries(widget).filter(([name]) => !LOOKS.has(name));
  return own.length ? `${widget.type}-${hash(JSON.stringify(own))}` : widget.type;
}

const flat = (widgets) => widgets.flatMap((w) => (w.type === 'group' ? flat(w.widgets) : [w]));

// Without what is switched off. A box with tabs that has one left is a plain box; columns and pages that end up empty go.
function without(config, env) {
  const keep = (w) => {
    if (w.type !== 'group') return sources[w.type] && (!w.needs || isOn(env, w.needs)) ? [w] : [];
    const widgets = w.widgets.flatMap(keep);
    return widgets.length > 1 ? [{ ...w, widgets }] : widgets;
  };
  const filled = (list, name) => list.map((x) => [x, { ...x, [name]: name === 'widgets' ? x.widgets.flatMap(keep) : filled(x.columns, 'widgets') }]).filter(([old, now]) => now[name].length || !old[name].length).map(([, now]) => now);
  return { ...config, pages: filled(config.pages, 'columns') };
}

export function createLayout(whole, env = {}) {
  const config = without(whole, env);
  const byKey = new Map(config.pages.flatMap((p) => p.columns.flatMap((c) => flat(c.widgets))).map((w) => [keyOf(w), w]));
  const forPage = (w) => {
    if (w.type === 'group') return { type: 'group', widgets: w.widgets.map(forPage) };
    const key = keyOf(w);
    // The page gets no feed addresses, just what to draw.
    return { type: w.type, title: w.title, limit: w.limit, view: w.view, unit: w.unit, opens: w.opens, key, ranged: sources[w.type].ranged };
  };
  return {
    keys: [...byKey].filter(([, w]) => !sources[w.type].ranged).map(([key]) => key),
    icons: [...new Set(config.pages.flatMap((p) => [p.icon, ...p.columns.map((c) => c.icon)]).filter(Boolean))],
    // A graph's key ends in how far back it goes: "graph-abc@day".
    find(key) {
      const [name, range] = key.split('@');
      const widget = byKey.get(name);
      if (!widget) return null;
      return sources[widget.type].ranged ? (Object.hasOwn(RANGES, range ?? '') ? { widget, range } : null) : range === undefined ? { widget } : null;
    },
    forBrowser: () => ({
      title: config.title, ranges: Object.keys(RANGES),
      pages: config.pages.map((p) => ({ ...p, columns: p.columns.map((c) => ({ ...c, widgets: c.widgets.map(forPage) })) })),
    }),
  };
}
