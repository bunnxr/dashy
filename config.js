// What is on the dashboard: pages hold columns, columns hold widgets. A config.js next to settings.env, if there is one,
// is used instead of this file; updates never touch that one.
//
//   page     name, icon, slug (its address), columns. Icons: any name from fonts.google.com/icons, such as 'home'
//   column   name and icon (its tab on a phone), size ("small" or "full"), widgets
//   widget   type (a file in web/widgets/), title, limit (rows before "Show more"), and its own options.
//            opens: 'slug' makes the whole box a link to that page, and opens: 'window' (claude) opens a small window; view picks a part of cloudflare (main, limits, workers)
//            and server (main, storage, guests)
//   inside   'slug' of another page: this page is not in the menu, and has an arrow back to that one
//   group    several widgets in one box with tabs: { type: 'group', widgets: [...] }
//   graph    { type: 'graph', title, series: ['node/*/cpu'], unit: 'percent', 'bytes', 'rate' or 'number' }. The * is any name.
//            Names: node/<name>/cpu memory swap in out, guest/<name>/cpu memory, container/<name>/cpu memory, storage/<name>,
//            claude/session claude/week, cloudflare/<meter>

const CHANNELS = ['@LinusTechTips', '@JeffGeerling', '@Fireship', '@Level1Techs', '@TechnoTim', '@LearnLinuxTV'];

const TECH = [
  { name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index' },
  { name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml' },
  { name: 'Phoronix', url: 'https://www.phoronix.com/rss.php' },
  { name: 'selfh.st', url: 'https://selfh.st/rss/' },
  { name: 'Cloudflare', url: 'https://blog.cloudflare.com/rss/' },
];
const WORLD = [{ name: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' }];

export default {
  title: 'Dashy',
  pages: [
    // Metrics only. Things to read go on the Feed page.
    {
      name: 'Home', icon: 'home', slug: '',
      columns: [
        { name: 'Server', icon: 'memory', size: 'full', widgets: [{ type: 'server', view: 'main', opens: 'server' }, { type: 'plex' }] },
        { name: 'Network', icon: 'lan', size: 'full', widgets: [{ type: 'group', widgets: [{ type: 'network' }, { type: 'tailscale' }] }, { type: 'docker', limit: 12 }] },
        { name: 'Usage', icon: 'data_usage', size: 'full', widgets: [{ type: 'claude', opens: 'window' }, { type: 'cloudflare', view: 'main', opens: 'cloudflare' }] },
      ],
    },
    {
      name: 'Cloudflare', slug: 'cloudflare', inside: '',
      columns: [
        { name: 'Requests', size: 'full', widgets: [{ type: 'cloudflare', view: 'main', title: 'Requests' }] },
        { name: 'Limits', size: 'full', widgets: [{ type: 'cloudflare', view: 'limits', title: 'Storage and databases' }] },
        { name: 'Workers', size: 'full', widgets: [{ type: 'cloudflare', view: 'workers', title: 'Workers today', limit: 20 }] },
      ],
    },
    {
      name: 'Server', slug: 'server', inside: '',
      columns: [
        { name: 'Machine', size: 'full', widgets: [{ type: 'server', view: 'main', title: 'Machine' }] },
        { name: 'Storage', size: 'full', widgets: [{ type: 'server', view: 'storage', title: 'Storage' }] },
        { name: 'Guests', size: 'full', widgets: [{ type: 'server', view: 'guests', title: 'Guests', limit: 20 }] },
      ],
    },
    {
      name: 'Feed', icon: 'dynamic_feed', slug: 'feed',
      columns: [
        {
          name: 'Links', icon: 'bookmarks', size: 'small',
          widgets: [
            { type: 'calendar' },
            {
              type: 'bookmarks',
              groups: [
                { name: 'Mine', links: [
                  ['Notes', 'https://note.bunnxr.com'], ['Files', 'https://files.bunnxr.com'],
                  ['Links', 'https://links.bunnxr.com'], ['Tether', 'https://tether.bunnxr.com'],
                ] },
                { name: 'Reddit', links: [
                  ['r/selfhosted', 'https://www.reddit.com/r/selfhosted/'], ['r/homelab', 'https://www.reddit.com/r/homelab/'],
                  ['r/Proxmox', 'https://www.reddit.com/r/Proxmox/'], ['r/PleX', 'https://www.reddit.com/r/PleX/'],
                ] },
              ],
            },
          ],
        },
        {
          name: 'Videos', icon: 'smart_display', size: 'full',
          widgets: [
            { type: 'videos', channels: CHANNELS, limit: 12 },
            {
              type: 'group',
              widgets: [
                { type: 'hackernews', limit: 8 },
                { type: 'lemmy', title: 'Self-hosted', communities: ['selfhosted@lemmy.world', 'homelab@lemmy.ml'], limit: 8 },
                { type: 'lemmy', title: 'Technology', communities: ['technology@lemmy.world'], limit: 8 },
              ],
            },
          ],
        },
        {
          name: 'News', icon: 'newspaper', size: 'full',
          widgets: [
            {
              type: 'group',
              widgets: [
                { type: 'news', title: 'Tech', feeds: TECH, limit: 16 },
                { type: 'news', title: 'World', feeds: WORLD, limit: 16 },
              ],
            },
          ],
        },
      ],
    },
  ],
};
