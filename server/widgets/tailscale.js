// The machines in the Tailscale network, as the Tailscale on this machine knows them. It answers over a socket file, without a key.
// Only reads. TAILSCALE_SOCKET is for a Tailscale that keeps that file somewhere else.
import { NeedsSetup } from '../fetching.js';
export const every = 10;
export const home = true;

const SOON = 7 * 86400e3; // a login that ends within this time is worth a warning
const SYSTEMS = { linux: 'Linux', windows: 'Windows', android: 'Android', freebsd: 'FreeBSD' }; // the others are written right
const time = (text) => { const at = Date.parse(text ?? ''); return at > 0 ? at : null; }; // "never" is the year 1

export async function load({ env, local }) {
  let status;
  try { // the name in the address is what Tailscale insists on
    status = await local('http://local-tailscaled.sock/localapi/v0/status', { socketPath: env.TAILSCALE_SOCKET || '/var/run/tailscale/tailscaled.sock' });
  } catch (error) {
    if (/ENOENT/.test(error.message)) throw new NeedsSetup('Tailscale on this machine');
    throw new Error(`Tailscale ${error.message}`);
  }
  if (status.BackendState !== 'Running') throw new Error(status.BackendState === 'NeedsLogin' ? 'Tailscale on this machine has to log in again' : 'Tailscale is off on this machine');
  return { machines: machinesOf(status) };
}

export function machinesOf({ Self: self, Peer: peers }, now = Date.now()) {
  // Not in the list: people this machine is only shared with, and the servers of Tailscale's VPN partner, which are hundreds.
  const others = Object.values(peers ?? {}).filter((p) => !p.ShareeNode && !/\.mullvad\.ts\.net\.?$/.test(p.DNSName ?? ''));
  return [self, ...others].filter(Boolean).map((p) => {
    const ends = time(p.KeyExpiry);
    return {
      id: p.ID, name: p.DNSName?.split('.')[0] || p.HostName, online: p === self || Boolean(p.Online), seen: p.Online ? null : time(p.LastSeen),
      ip: p.TailscaleIPs?.find((ip) => ip.includes('.')) ?? p.TailscaleIPs?.[0] ?? null, system: SYSTEMS[p.OS] ?? (p.OS || null),
      // Only known while this machine talks to it.
      way: p === self ? 'This machine' : !p.Active ? null : p.CurAddr ? 'Direct' : p.PeerRelay || p.Relay ? 'Relayed' : null,
      exit: p.ExitNode ? 'In use here' : p.ExitNodeOption ? 'Offered' : null,
      routes: p.PrimaryRoutes?.length ? p.PrimaryRoutes : null,
      ends, trouble: p.Expired || (ends && ends <= now) ? 'over' : ends && ends - now < SOON ? 'soon' : null,
    };
  }).sort((a, b) => b.online - a.online || a.name.localeCompare(b.name, 'en', { numeric: true }));
}
