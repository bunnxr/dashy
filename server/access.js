// Who may open the dashboard: anyone on the home network, and from outside only with a valid Cloudflare Access login.
let certs = { at: 0, keys: [] };

// This computer, or a private address (home network, or Tailscale's 100.64-127).
export const HOME = /^(localhost|127\.0\.0\.1|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2}|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])(\.\d+){2})$/;
// Names that cannot exist on the internet: one word, or .local. A real name is refused, because a website could point its
// own name at this computer and read the dashboard through a visitor's browser. HOME_NAMES adds more.
const PLAIN = /^[a-z0-9-]+(\.local)?$/i;

export function isHome({ headers, socket }, env = {}) {
  // A tunnel connects from this computer itself, but Cloudflare marks everything that comes through it.
  if (Object.keys(headers).some((name) => name.startsWith('cf-') || name === 'cdn-loop')) return false;
  const from = socket.remoteAddress?.replace(/^::ffff:/, '') ?? '';
  if (from !== '::1' && !HOME.test(from)) return false;
  const host = (headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
  return HOME.test(host) || PLAIN.test(host) || (env.HOME_NAMES ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean).includes(host);
}

async function findKey(team, kid) {
  const known = certs.keys.find((k) => k.kid === kid);
  if (known && Date.now() - certs.at < 3600e3) return known;
  if (Date.now() - certs.at < 10e3) return known; // do not ask again for every made-up key
  const response = await fetch(`https://${team}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) return known;
  certs = { at: Date.now(), keys: (await response.json()).keys ?? [] };
  return certs.keys.find((k) => k.kid === kid);
}

export async function hasLogin(token, env) {
  const team = env.ACCESS_TEAM_DOMAIN?.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!team || !env.ACCESS_AUD) return false;
  try {
    const [head, body, signature] = (token ?? '').split('.');
    if (!signature) return false;
    const read = (part) => JSON.parse(Buffer.from(part, 'base64url'));
    const { alg, kid } = read(head);
    const claims = read(body);
    if (alg !== 'RS256' || claims.iss !== `https://${team}` || ![claims.aud].flat().includes(env.ACCESS_AUD)) return false;
    if (typeof claims.exp !== 'number' || claims.exp * 1000 < Date.now()) return false;
    const jwk = await findKey(team, kid);
    if (!jwk) return false;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, Buffer.from(signature, 'base64url'), Buffer.from(`${head}.${body}`));
  } catch {
    return false;
  }
}

export const isAllowed = async (request, env) => isHome(request, env) || hasLogin(request.headers['cf-access-jwt-assertion'], env);
