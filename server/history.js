// The numbers behind the graphs, in one SQLite file. Three tables: every 10 seconds for 2 days, every minute for 35 days,
// every 15 minutes for 400 days. The finer ones are averaged into the coarser ones, so the file stops growing by itself.
import { DatabaseSync } from 'node:sqlite';

const DAY = 86400;
const TIERS = [{ name: 'p10', step: 10, keep: 2 * DAY }, { name: 'p60', step: 60, keep: 35 * DAY }, { name: 'p900', step: 900, keep: 400 * DAY }];
// How far back each graph goes, and how much time one point stands for.
export const RANGES = {
  hour: { span: 3600, step: 20, from: 'p10' }, day: { span: DAY, step: 300, from: 'p60' }, week: { span: 7 * DAY, step: 1800, from: 'p60' },
  month: { span: 30 * DAY, step: 7200, from: 'p60' }, year: { span: 365 * DAY, step: DAY, from: 'p900' },
};

export function openHistory(path) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS series (id INTEGER PRIMARY KEY, name TEXT UNIQUE);
    CREATE TABLE IF NOT EXISTS kept (name TEXT PRIMARY KEY, at INTEGER, body TEXT);
    ${TIERS.map(({ name }) => `CREATE TABLE IF NOT EXISTS ${name} (s INTEGER, t INTEGER, a REAL, m REAL, PRIMARY KEY (s, t)) WITHOUT ROWID;`).join('\n')}`);

  const ids = new Map(db.prepare('SELECT id, name FROM series').all().map(({ id, name }) => [name, id]));
  const last = new Map();
  const addSeries = db.prepare('INSERT INTO series (name) VALUES (?)');
  const addPoint = db.prepare('INSERT OR REPLACE INTO p10 VALUES (?, ?, ?, ?)');
  const setKept = db.prepare('INSERT OR REPLACE INTO kept VALUES (?, ?, ?)');
  const getKept = db.prepare('SELECT at, body FROM kept WHERE name = ?');
  const together = (work) => { db.exec('BEGIN'); try { work(); db.exec('COMMIT'); } catch (error) { db.exec('ROLLBACK'); throw error; } };

  // { 'node/pve/cpu': 0.2, ... } At most one point per 10 seconds is kept.
  function add(values, now = Date.now()) {
    const t = Math.floor(now / 1e4) * 10;
    const fresh = Object.entries(values).filter(([name, v]) => Number.isFinite(v) && last.get(name) !== t);
    if (!fresh.length) return;
    together(() => {
      for (const [name, v] of fresh) {
        if (!ids.has(name)) ids.set(name, Number(addSeries.run(name).lastInsertRowid));
        addPoint.run(ids.get(name), t, v, v);
        last.set(name, t);
      }
    });
  }

  // What another program measured before Dashy was there: { hour: [[time, value], ...], day: [...], ... }.
  // Only the time before our own first point is filled, each range in the table its graph reads.
  const oldest = db.prepare(`SELECT min(t) AS t FROM (${TIERS.map(({ name }) => `SELECT min(t) AS t FROM ${name} WHERE s = ?1`).join(' UNION ALL ')})`);
  const addOld = Object.fromEntries(TIERS.map(({ name }) => [name, db.prepare(`INSERT OR IGNORE INTO ${name} VALUES (?, ?, ?, ?)`)]));
  function fill(name, past, now = Date.now()) {
    const seconds = Math.floor(now / 1000);
    together(() => {
      if (!ids.has(name)) ids.set(name, Number(addSeries.run(name).lastInsertRowid));
      const id = ids.get(name);
      const until = oldest.get(id).t ?? seconds;
      for (const [range, { span, step, from }] of Object.entries(RANGES)) {
        const points = (past[range] ?? []).filter(([, v]) => Number.isFinite(v)).sort((a, b) => a[0] - b[0]);
        const apart = Math.min(...points.slice(1).map(([t], i) => t - points[i][0]).filter((d) => d > 0));
        const boxes = new Map();
        for (const [t, v] of points) {
          const last = Math.floor(t / step);
          const first = apart > step && Number.isFinite(apart) ? Math.floor((t - apart) / step) + 1 : last; // one point may stand for a longer time
          for (let b = first; b <= last; b++) boxes.set(b * step, [...(boxes.get(b * step) ?? []), v]);
        }
        for (const [t, all] of boxes) if (t < until && t >= seconds - span) addOld[from].run(id, t, all.reduce((a, b) => a + b, 0) / all.length, Math.max(...all));
      }
    });
  }

  const steps = TIERS.slice(1).map(({ name, step }, i) => ({
    step,
    newest: db.prepare(`SELECT max(t) AS t FROM ${name} WHERE s = ?`),
    average: db.prepare(`INSERT OR REPLACE INTO ${name} SELECT s, t / ${step} * ${step} AS b, avg(a), max(m) FROM ${TIERS[i].name} WHERE s = ? AND t >= ? AND t < ? GROUP BY b`),
  }));
  function tidy(now = Date.now()) {
    const seconds = Math.floor(now / 1000);
    together(() => {
      for (const { step, newest, average } of steps) {
        const end = Math.floor(seconds / step) * step;
        for (const id of ids.values()) average.run(id, (newest.get(id).t ?? -step) + step, end);
      }
    });
  }
  function prune(now = Date.now()) {
    const seconds = Math.floor(now / 1000);
    together(() => { for (const { name, keep } of TIERS) for (const id of ids.values()) db.prepare(`DELETE FROM ${name} WHERE s = ? AND t < ?`).run(id, seconds - keep); });
  }
  const timers = [setInterval(tidy, 60e3), setInterval(prune, 3600e3)];
  for (const timer of timers) timer.unref();
  tidy(); prune();

  const reads = Object.fromEntries(Object.entries(RANGES).map(([range, { step, from }]) =>
    [range, db.prepare(`SELECT t / ${step} * ${step} AS b, avg(a) AS a, max(m) AS m FROM ${from} WHERE s = ? AND t >= ? GROUP BY b ORDER BY b`)]));
  const short = (n) => Number(n.toPrecision(4));

  return {
    add, fill, tidy, prune,
    // patterns such as 'node/*/cpu' -> [{ name, label (what the * stood for), points: [[time, average, highest], ...] }]
    graph(patterns, range, now = Date.now()) {
      const since = Math.floor(now / 1000) - RANGES[range].span;
      return patterns.flatMap((pattern) => {
        const match = new RegExp(`^${pattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('(.+)')}$`);
        return [...ids].flatMap(([name, id]) => {
          const found = name.match(match);
          if (!found) return [];
          const points = reads[range].all(id, since).map(({ b, a, m }) => [b, short(a), short(m)]);
          return points.length ? [{ name, label: found.slice(1).join(' '), points }] : [];
        }).sort((x, y) => x.label.localeCompare(y.label, 'en', { numeric: true }));
      });
    },
    // Small things to remember across restarts.
    keep: (name, at, value) => { setKept.run(name, at, JSON.stringify(value)); },
    kept: (prefix) => db.prepare('SELECT name, at, body FROM kept WHERE substr(name, 1, ?) = ?').all(prefix.length, prefix).map(({ name, at, body }) => [name.slice(prefix.length), { at, data: JSON.parse(body) }]),
    // For things that never change, such as a YouTube handle's channel id.
    async remember(name, find) {
      const row = getKept.get(`r:${name}`);
      if (row) return JSON.parse(row.body);
      const value = await find();
      setKept.run(`r:${name}`, Date.now(), JSON.stringify(value));
      return value;
    },
    close: () => { for (const timer of timers) clearInterval(timer); db.close(); },
  };
}
