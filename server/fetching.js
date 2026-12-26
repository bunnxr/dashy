import http from 'node:http';
import https from 'node:https';

// What every widget's load() gets to work with.
export class NeedsSetup extends Error {}

const AGENT = 'dashy/2.0 (personal dashboard)';

export function tools(env, history) {
  async function get(url, { timeout = 10e3, headers, ...rest } = {}) {
    let response;
    const site = new URL(url).hostname;
    try {
      response = await fetch(url, { ...rest, headers: { 'User-Agent': AGENT, ...headers }, signal: AbortSignal.timeout(timeout) });
    } catch (error) {
      throw new Error(error.name === 'TimeoutError' ? `${site} did not answer in time` : `Could not reach ${site}`);
    }
    if (!response.ok) {
      response.body?.cancel();
      throw Object.assign(new Error(`${site} answered with error ${response.status}`), { status: response.status });
    }
    return response;
  }
  return {
    env,
    graph: history.graph,
    fill: history.fill,
    remember: history.remember,
    get,
    local,
    text: async (url, options) => (await get(url, options)).text(),
    json: async (url, options) => (await get(url, options)).json(),
    need(...names) {
      const missing = names.filter((name) => !env[name]);
      if (missing.length) throw new NeedsSetup(missing.join(' and '));
    },
  };
}

// JSON from something on the home network: over a socket file, or with a certificate nobody signed. fetch() can do neither.
function local(url, { body, ...options } = {}) {
  return new Promise((resolve, reject) => {
    const request = (url.startsWith('http:') ? http : https).request(url, { timeout: 8000, ...options }, (response) => {
      let text = '';
      response.setEncoding('utf8').on('data', (part) => (text += part)).on('error', reject).on('end', () => {
        if (response.statusCode !== 200) return reject(Object.assign(new Error(`answered with error ${response.statusCode}`), { status: response.statusCode }));
        try { resolve(JSON.parse(text)); } catch { reject(new Error('sent something that is not JSON')); }
      });
    });
    request.on('timeout', () => request.destroy(new Error('did not answer in time')));
    request.on('error', (error) => reject(error.code ? new Error(`could not be reached (${error.code})`) : error));
    request.end(body);
  });
}

// Runs one job per source. The ones that fail are named in `failed`; it is only an error if all of them do.
export async function gather(list, name, job) {
  const results = await Promise.allSettled(list.map(job));
  const failed = results.flatMap((r, i) => (r.status === 'rejected' ? [`${name(list[i])}: ${r.reason.message}`] : []));
  if (list.length && failed.length === list.length) throw new Error(failed[0]);
  return { items: results.flatMap((r) => r.value ?? []), failed };
}

// Only web links ever reach the page.
export const webLink = (url) => (/^https?:\/\//i.test(url ?? '') ? url : null);
