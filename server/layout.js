// Reads the config: which data the server has to fetch, and what the page draws.
import { sources } from './widgets/index.js';
import { RANGES } from './history.js';

// Options that only change how a widget looks. Two widgets that differ only in these share one copy of the data.
const LOOKS = new Set(['type', 'title', 'limit', 'view', 'unit', 'opens']);

function hash(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export function keyOf(widget) {
  if (!sources[widget.type]) return null; // drawn by the browser alone (calendar, bookmarks)
  const own = Object.entries(widget).filter(([name]) => !LOOKS.has(name));
  return own.length ? `${widget.type}-${hash(JSON.stringify(own))}` : widget.type;
}

const flat = (widgets) => widgets.flatMap((w) => (w.type === 'group' ? flat(w.widgets) : [w]));

export function createLayout(config) {
  const byKey = new Map(config.pages.flatMap((p) => p.columns.flatMap((c) => flat(c.widgets))).map((w) => [keyOf(w), w]).filter(([key]) => key));
  const forPage = (w) => {
    if (w.type === 'group') return { type: 'group', widgets: w.widgets.map(forPage) };
    const key = keyOf(w);
    // The page gets no feed addresses, just what to draw.
    return key ? { type: w.type, title: w.title, limit: w.limit, view: w.view, unit: w.unit, opens: w.opens, key, ranged: sources[w.type].ranged } : w;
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
