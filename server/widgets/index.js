// Every widget that needs data. Each file exports:
//   every    seconds between asks while a page shows it
//   load     async (tools, options, range) => data for web/widgets/<type>.js
//   always   optional: seconds between asks when nobody looks. Needed for anything that has a graph. Or (env) => seconds or null
//   record   optional: (data) => { 'name/of/series': number }, kept for the graphs
//   home     true: it is on the home network, so it is asked again soon after a failure and never stored
//   outdated optional: (data, env, options) => true when the settings now ask for something else
//   ranged   true: it depends on the hour/day/week/... chosen at the top of the page
import * as claude from './claude.js';
import * as cloudflare from './cloudflare.js';
import * as docker from './docker.js';
import * as graph from './graph.js';
import * as hackernews from './hackernews.js';
import * as lemmy from './lemmy.js';
import * as network from './network.js';
import * as news from './news.js';
import * as plex from './plex.js';
import * as server from './server.js';
import * as tailscale from './tailscale.js';
import * as videos from './videos.js';

export const sources = { claude, cloudflare, docker, graph, hackernews, lemmy, network, news, plex, server, tailscale, videos };
