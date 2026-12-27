// The devices on the network with their access point, address and speed, from UniFi. Can block one and allow it again, pin it to an access point, and give it another name (its alias in UniFi).
//   UNIFI_URL=https://192.168.1.50:11443   UNIFI_API_KEY=...   (UniFi's Network app, Integrations)
//   UNIFI_WIFI=name   only what is on this Wi-Fi, more than one with commas
//   INTERNET_SPEED=100   the internet plan in Mbps. A device that uses nearly all of it is highlighted
// Access points that only act like UniFi, such as OpenWrt ones, tell it less. So anything may be missing here.
import { HOME } from '../access.js';
import { webLink } from '../fetching.js';
export const every = 5; // a device that moves to another access point shows soon, and UniFi hardly notices
export const home = true;

const counted = new Map(); // device -> its last totals, for the speed when UniFi does not give one
let points = { at: 0, names: new Map(), wifi: [] }; // access points and switches: address -> name, and the names of those that are online

// Bytes a second to and from a device. UniFi counts from the access point: what that sends is the device's download.
function speed(c, now) {
  const get = (key) => c[`${c.is_wired ? 'wired-' : ''}${key}`] ?? c[key];
  const given = [get('tx_bytes-r'), get('rx_bytes-r')], total = [get('tx_bytes'), get('rx_bytes')];
  const id = c.mac, last = counted.get(id);
  let measured = null;
  if (total.every(Number.isFinite)) {
    const seconds = last ? (now - last.at) / 1000 : Infinity;
    const same = last && total.every((n, i) => n === last.total[i]);
    if (same && seconds < 60) measured = last.speed; // access points report every so often, so no change yet says nothing
    else {
      measured = seconds > 0 && seconds < 120 && total.every((n, i) => n >= last.total[i]) ? total.map((n, i) => (n - last.total[i]) / seconds) : null;
      counted.set(id, { total, at: now, speed: measured });
    }
  }
  const best = given.some((n) => n > 0) || !measured ? given : measured;
  return best.some(Number.isFinite) ? { down: Math.round(best[0] || 0), up: Math.round(best[1] || 0) } : null;
}

function ask({ env, local }, path, body, method = 'POST') {
  if (!webLink(env.UNIFI_URL)) throw new Error('UNIFI_URL should start with https://');
  const url = new URL(env.UNIFI_URL);
  return local(`${url.origin}/proxy/network/api/s/${encodeURIComponent(env.UNIFI_SITE?.trim() || 'default')}/${path}`, {
    headers: { 'X-API-KEY': env.UNIFI_API_KEY.trim(), Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }) },
    rejectUnauthorized: !HOME.test(url.hostname), // UniFi makes its own certificate, which nothing trusts by itself
    ...(body && { method, body: JSON.stringify(body) }),
  }).then(({ data }) => (Array.isArray(data) ? data : []), (error) => {
    throw [401, 403].includes(error.status) ? new Error(`UniFi did not ${body ? 'allow this with' : 'accept'} UNIFI_API_KEY`) : new Error(`UniFi ${error.message}`);
  });
}

export async function load(tools) {
  tools.need('UNIFI_URL', 'UNIFI_API_KEY');
  const found = onWifi(await ask(tools, 'stat/sta'), tools.env.UNIFI_WIFI).map(withAlias);
  const now = Date.now(), age = now - points.at;
  // Between two access points a device can be gone for a moment. It stays where it was until it shows up again.
  for (const c of found) seen.set(mac(c.mac), { c, at: now });
  for (const [id, { at }] of seen) if (now - at > 8e3) seen.delete(id);
  const clients = [...seen.values()].map(({ c }) => c);
  // Without these two the list is still useful, so then what was known stays.
  await Promise.all([
    age >= 30e3 && (points.at = now, ask(tools, 'stat/device')
      .then((all) => { points.names = new Map(all.map((d) => [mac(d.mac), d.name || d.model || null])); points.wifi = [...new Set(all.filter((d) => d.type === 'uap' && (d.state === undefined || d.state === 1)).map((d) => d.name || d.model).filter(Boolean))]; }, () => {})),
    now - blocked.at >= 60e3 && /* everything it ever saw, so a long answer */ (blocked.at = now, ask(tools, 'rest/user').then((all) => {
      if (blocked.at !== now) return; // something was changed since
      ids = new Map(all.filter((c) => c.mac && c._id).map((c) => [mac(c.mac), c._id]));
      pins = new Map(all.filter((c) => c.mac && c.fixed_ap_enabled && c.fixed_ap_mac).map((c) => [mac(c.mac), mac(c.fixed_ap_mac)]));
      blocked.all = new Map(all.filter((c) => c.blocked && c.mac).map((c) => [mac(c.mac), { ...withAlias(c), ap_mac: places.get(mac(c.mac))?.at || c.ap_mac, since: blocked.all.get(mac(c.mac))?.since ?? now }]));
    }, () => {})),
  ]);
  const devices = readDevices(clients, { names: points.names, blocked: blocked.all, pins });
  listed = new Map(devices.map((d) => [d.id, d]));
  for (const c of clients) places.set(mac(c.mac), { at: !c.is_wired && mac(c.ap_mac), id: c.user_id });
  return { points: points.wifi, devices, controls: mayAct(tools.env), full: (parseFloat(tools.env.INTERNET_SPEED) > 0 ? parseFloat(tools.env.INTERNET_SPEED) : 100) * 1e6 / 8 };
}

// ---- Block and allow, pin and unpin, alias ----

let blocked = { at: 0, all: new Map() }; // UniFi leaves these out of what is connected, and without them nothing could be allowed again
let pins = new Map();  // device -> the access point it is locked to
let ids = new Map();   // device -> what UniFi calls it
const places = new Map(); // device -> the access point it is on now
let listed = new Map();
const seen = new Map(); // device -> what UniFi last said about it, and when
const aliases = new Map(); // device -> the name just given here. UniFi may say the old one for a moment
const withAlias = (c) => { const given = aliases.get(mac(c.mac)); return given && Date.now() - given.at < 15e3 ? { ...c, name: given.name } : c; };
const LONGEST = 64;
export const mayAct = (env) => !/^(off|0|no|false)$/i.test(env.UNIFI_CONTROL?.trim() ?? '');

// Returns what went wrong, or null. Only for a device that is in the list, so a page cannot ask for more.
export async function act(tools, { id, action, name = '' }) {
  if (!mayAct(tools.env)) return 'Switched off in the settings';
  const device = listed.get(id);
  if (!device || !['block', 'allow', 'pin', 'unpin', 'alias'].includes(action)) return 'Unknown device or action';
  try {
    if (action !== 'block' && action !== 'allow') {
      const { at, id: known = ids.get(id) } = places.get(id) ?? {};
      if (!/^[\w-]+$/.test(known ?? '')) return 'UniFi does not know this device yet';
      if (action === 'alias') {
        const given = name.replace(/[\s\p{C}]+/gu, ' ').trim(); // empty takes the alias away, and then the device's own name shows
        if (given.length > LONGEST) return 'That name is too long';
        await ask(tools, `rest/user/${known}`, { name: given }, 'PUT');
        console.log(`UniFi: alias ${id}`);
        aliases.set(id, { name: given, at: Date.now() });
        if (seen.has(id)) seen.get(id).c = withAlias(seen.get(id).c);
        if (blocked.all.has(id)) blocked.all.set(id, withAlias(blocked.all.get(id)));
        return null;
      }
      if (action === 'pin' && !at) return 'Only for devices on Wi-Fi';
      await ask(tools, `rest/user/${known}`, action === 'pin' ? { fixed_ap_enabled: true, fixed_ap_mac: at } : { fixed_ap_enabled: false }, 'PUT');
      console.log(`UniFi: ${action} ${id}`);
      pins = new Map(pins);
      if (action === 'pin') pins.set(id, at); else pins.delete(id);
      blocked.at = Date.now();
      return null;
    }
    await ask(tools, 'cmd/stamgr', { cmd: action === 'block' ? 'block-sta' : 'unblock-sta', mac: id });
    console.log(`UniFi: ${action} ${id}`);
    const all = new Map(blocked.all);
    seen.delete(id);
    if (action === 'block') all.set(id, { mac: id, name: device.named ? device.name : undefined, oui: device.oui, last_ip: device.ip, ap_mac: places.get(id)?.at, since: Date.now() }); else all.delete(id);
    blocked = { at: Date.now(), all }; // an answer that is still on its way is older than this
    return null;
  } catch (error) {
    console.log(`UniFi: ${action} ${id}: ${error.message}`);
    return error.message;
  }
}

const mac = (text) => (text ? String(text).toLowerCase() : null);
const pointOf = (c) => mac((c.is_wired ? c.sw_mac : c.ap_mac) || c.last_uplink_mac);

// Blocked devices are not on any Wi-Fi, so those are always listed.
export function onWifi(clients, names = '') {
  const wanted = names.split(',').map((n) => n.trim().toLowerCase()).filter(Boolean);
  return wanted.length ? clients.filter((c) => !c.is_wired && wanted.includes(c.essid?.toLowerCase())) : clients;
}

// By name and not by speed, so rows do not jump around. Those without a name come last.
export function readDevices(clients, { names = new Map(), blocked = new Map(), pins = new Map(), now = Date.now() } = {}) {
  const here = new Set(clients.map((c) => mac(c.mac)));
  return [...clients, ...[...blocked.values()].filter((c) => !here.has(mac(c.mac)))].map((c) => {
    const id = mac(c.mac), own = c.name || c.hostname, stop = blocked.get(id);
    return {
      id, name: own || (c.oui ? `${c.oui} device` : 'Unknown device'), named: Boolean(own), oui: c.oui, ip: c.ip || c.last_ip || null,
      // Access points that only act like UniFi may not listen. One that is still there after a while was not really blocked.
      ...(stop && { blocked: true, still: here.has(id) && now - stop.since > 90e3 }),
      // A blocked one stays with the access point it was last on, if that is known.
      on: here.has(id) ? names.get(pointOf(c)) || c.last_uplink_name || (c.is_wired ? 'Cable' : pointOf(c) && `AP ${pointOf(c).slice(-5)}`) : names.get(pointOf(c)) || null,
      wifi: here.has(id) && !c.is_wired && Boolean(c.ap_mac),
      pin: pins.has(id) ? names.get(pins.get(id)) || `AP ${pins.get(id).slice(-5)}` : null,
      speed: here.has(id) ? speed(c, now) : null,
      signal: here.has(id) && !c.is_wired && c.signal < 0 ? c.signal : null,
    };
  }).sort((a, b) => b.named - a.named || a.name.localeCompare(b.name, 'en', { numeric: true }) || String(a.id).localeCompare(String(b.id)));
}
