// Every widget that needs data: each other file in this folder, unless its feature is off (server/features.js). Each file exports:
//   every    seconds between asks while a page shows it
//   load     async (tools, options, range) => data for web/widgets/<type>.js
//   always   optional: seconds between asks when nobody looks. Needed for anything that has a graph. Or (env) => seconds or null
//   record   optional: (data) => { 'name/of/series': number }, kept for the graphs
//   home     true: it is on the home network, so it is asked again soon after a failure and never stored
//   outdated optional: (data, env, options) => true when the settings now ask for something else
//   ranged   true: it depends on the hour/day/week/... chosen at the top of the page
//   act      optional: does something to a container or a device
// How it looks is in web/widgets/<type>.js, which exports: title, render(data, options) => html, and optionally href (the title's link),
// aside(data) => html (next to the title; not in a box with tabs) and details(data, id) => html (the small window).
import { readdirSync } from 'node:fs';
import { FEATURES, isOn, typesOff } from '../features.js';

export const sources = {};

export async function loadSources(env) {
  const off = typesOff(env);
  const here = readdirSync(import.meta.dirname).filter((file) => file.endsWith('.js') && file !== 'index.js').map((file) => file.slice(0, -3));
  await Promise.all(here.filter((type) => !off.has(type)).map(async (type) => { sources[type] = await import(`./${type}.js`); }));
  // The installer leaves out the files of what was not chosen.
  for (const f of env.FEATURES?.trim() ? FEATURES : []) if (isOn(env, f.id) && !f.types.every((type) => sources[type])) console.log(`${f.name} is not installed. Run the installer again to add it`);
}
