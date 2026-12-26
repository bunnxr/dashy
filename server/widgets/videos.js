// New videos from YouTube channels: "@handle" or a channel id ("UC..."). Shorts are left out.
import { gather } from '../fetching.js';
import { blocks, tag } from '../feed.js';
export const every = 1800;

const channelId = ({ text, remember }, channel) =>
  /^UC[\w-]{22}$/.test(channel) ? channel : remember(`youtube:${channel}`, async () => {
    const page = await text(`https://www.youtube.com/${encodeURI(channel)}`);
    const id = page.match(/"externalId":"(UC[\w-]{22})"/)?.[1] ?? page.match(/channel_id=(UC[\w-]{22})/)?.[1];
    if (!id) throw new Error('no such channel');
    return id;
  });

export async function load(tools, { channels }) {
  const { items, failed } = await gather(channels, (c) => c, async (channel) => {
    const id = await channelId(tools, channel);
    // "UULF" + the rest of the id is YouTube's own playlist of a channel's normal videos, without Shorts.
    const xml = await tools.text(`https://www.youtube.com/feeds/videos.xml?playlist_id=UULF${id.slice(2)}`);
    return blocks(xml, 15).map((entry) => {
      const video = tag(entry, 'yt:videoId');
      return {
        title: tag(entry, 'title'), url: `https://www.youtube.com/watch?v=${video}`,
        image: `https://i.ytimg.com/vi/${video}/mqdefault.jpg`,
        from: tag(entry, 'name'), fromUrl: `https://www.youtube.com/channel/${id}`,
        at: Date.parse(tag(entry, 'published')),
      };
    });
  });
  return { items: items.sort((a, b) => b.at - a.at).slice(0, 30), failed };
}
