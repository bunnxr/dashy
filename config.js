// What is on the dashboard: pages hold columns, columns hold widgets. Edit it and restart. A config.js next to settings.env, if there is one,
// is used instead of this file; updates never touch that one.
//
//   page     name, icon, slug (its address), columns. Icons: any name from fonts.google.com/icons, such as 'home'
//   column   name and icon (its tab on a phone), size ("small" or "full"), widgets
//   widget   type (a file in web/widgets/), title, limit (rows before "Show more"), and its own options
//   group    several widgets in one box with tabs: { type: 'group', widgets: [...] }
//   graph    { type: 'graph', title, series: ['node/*/cpu'], unit: 'percent', 'bytes', 'rate' or 'number' }. The * is any name.
//            Names: node/<name>/cpu memory in out, guest/<name>/cpu memory, container/<name>/cpu memory, storage/<name>,
//            claude/session claude/week, cloudflare/<meter>, plex/streams plex/bandwidth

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
        { name: 'Usage', icon: 'data_usage', size: 'full', widgets: [{ type: 'claude' }, { type: 'cloudflare' }] },
        { name: 'Machines', icon: 'memory', size: 'full', widgets: [{ type: 'server', limit: 12 }] },
        { name: 'Containers', icon: 'deployed_code', size: 'full', widgets: [{ type: 'plex' }, { type: 'docker', limit: 12 }] },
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
    {
      name: 'Graphs', icon: 'monitoring', slug: 'graphs',
      columns: [
        {
          name: 'Server', icon: 'dns', size: 'full',
          widgets: [
            { type: 'graph', title: 'CPU', series: ['node/*/cpu'], unit: 'percent' },
            { type: 'graph', title: 'Memory', series: ['node/*/memory'], unit: 'percent' },
            { type: 'graph', title: 'Network in', series: ['node/*/in'], unit: 'rate' },
            { type: 'graph', title: 'Network out', series: ['node/*/out'], unit: 'rate' },
          ],
        },
        {
          name: 'Guests', icon: 'memory', size: 'full',
          widgets: [
            { type: 'graph', title: 'CPU by guest', series: ['guest/*/cpu'], unit: 'percent' },
            { type: 'graph', title: 'Memory by guest', series: ['guest/*/memory'], unit: 'bytes' },
          ],
        },
        {
          name: 'Usage', icon: 'data_usage', size: 'full',
          widgets: [
            { type: 'graph', title: 'Claude', series: ['claude/*'], unit: 'percent' },
            { type: 'graph', title: 'Storage', series: ['storage/*'], unit: 'percent' },
            { type: 'graph', title: 'Plex streaming', series: ['plex/bandwidth'], unit: 'rate' },
          ],
        },
      ],
    },
  ],
};
