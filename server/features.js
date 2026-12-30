// Which features are on: FEATURES in the settings, chosen in the installer. Without it all of them. The list itself is features.txt.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const FEATURES = readFileSync(join(import.meta.dirname, '../features.txt'), 'utf8').split(/\r?\n/).filter((line) => /^[a-z]/.test(line))
  .map((line) => { const [id, name, , types] = line.split('|'); return { id, name, types: types.split(' ').filter(Boolean) }; });

// "none" is a choice too: only the Feed page.
const chosen = (env) => { const names = (env.FEATURES ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean); return names.length ? names : null; };
export const isOn = (env, id) => {
  const names = chosen(env);
  return !names || names.includes(id) || (id === 'server' && names.includes('proxmox')); // Proxmox is shown in the Server box
};
export const unknown = (env) => (chosen(env) ?? []).filter((name) => name !== 'none' && !FEATURES.some((f) => f.id === name));
// The boxes that are switched off. Boxes that belong to no feature, such as the feeds, are always on.
export const typesOff = (env) => new Set(FEATURES.filter((f) => !isOn(env, f.id)).flatMap((f) => f.types));
