// Headlines from any RSS or Atom feed.
import { gather, webLink } from '../fetching.js';
import { readFeed } from '../feed.js';
export const every = 900;

export async function load({ text }, { feeds }) {
  const { items, failed } = await gather(feeds, (f) => f.name, async ({ name, url }) =>
    readFeed(await text(url), 20).map((item) => ({ ...item, url: webLink(item.url), from: name })));
  return { items: items.filter((i) => i.title && i.url).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, 50), failed };
}
