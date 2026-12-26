// Material Symbols by name. The ones config.js uses are in web/icons; any other is fetched once and kept in data/icons.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FROM = 'https://cdn.jsdelivr.net/npm/@material-symbols/svg-400@0.51.0/rounded';

export async function findIcons(names, shipped, fetched) {
  const one = async (file) => {
    for (const folder of [shipped, fetched]) if (existsSync(join(folder, file))) return readFileSync(join(folder, file), 'utf8');
    const response = await fetch(`${FROM}/${file}`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`no such icon (${response.status})`);
    const text = await response.text();
    mkdirSync(fetched, { recursive: true });
    writeFileSync(join(fetched, file), text);
    return text;
  };
  const found = await Promise.all(names.filter((name) => /^[a-z0-9_]+$/.test(name)).map(async (name) => {
    try {
      const pair = await Promise.all([one(`${name}.svg`), one(`${name}-fill.svg`)]);
      return [name, pair.map((svg) => svg.match(/ d="([^"]+)"/)[1])]; // outlined, filled
    } catch (error) {
      console.error(`Icon ${name}: ${error.message}`); // the page shows the name without it
      return null;
    }
  }));
  return Object.fromEntries(found.filter(Boolean));
}
