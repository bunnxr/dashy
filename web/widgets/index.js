// How each widget looks. Every file exports: title, render(data, options) => html, and href (optional, the title's link),
// aside(data) => html (optional, next to the title; not in a box with tabs).
// A widget without a file in server/widgets/ gets no data and is drawn once: render(null, options).
import * as bookmarks from './bookmarks.js';
import * as calendar from './calendar.js';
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

export const widgets = { bookmarks, calendar, claude, cloudflare, docker, graph, hackernews, lemmy, network, news, plex, server, tailscale, videos };
