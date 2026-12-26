// Posts from Lemmy communities (the open alternative to subreddits; Reddit closed its feeds in November 2026).
import { gather, webLink } from '../fetching.js';
export const every = 900;

export async function load({ json }, { communities }) {
  const { items, failed } = await gather(communities, (c) => c, async (community) => {
    const [name, instance] = community.split('@');
    const query = new URLSearchParams({ community_name: name, sort: 'Hot', limit: 20 });
    const { posts } = await json(`https://${instance}/api/v3/post/list?${query}`);
    return posts
      .filter(({ post }) => !post.featured_community && !post.featured_local && !post.nsfw)
      .map(({ post, counts }, i) => ({
        order: i,
        title: post.name, url: webLink(post.ap_id), link: webLink(post.url), from: communities.length > 1 ? name : undefined,
        points: counts.score, comments: counts.comments, at: Date.parse(post.published),
      }));
  });
  // Take turns between the communities, so a busy one does not push out a quiet one.
  return { posts: items.sort((a, b) => a.order - b.order).slice(0, 30), failed };
}
