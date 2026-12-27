// New videos from YouTube channels: a channel id ("UC...") or "@handle". Shorts are left out.
// YOUTUBE_CHANNELS in the settings goes before the channels in config.js.
import { gather } from '../fetching.js';
import { blocks, tag } from '../feed.js';
export const every = 1800;

export const channelsOf = (env, { channels }) => {
  const own = [...new Set((env.YOUTUBE_CHANNELS ?? '').split(/[\s,]+/).filter(Boolean))];
  return own.length ? own : channels;
};
// The settings name other channels than these videos are from.
export const outdated = (data, env, widget) => String(data?.channels) !== String(channelsOf(env, widget));

async function channelId({ text, remember }, channel) {
  if (/^UC[\w-]{22}$/.test(channel)) return channel;
  if (!channel.startsWith('@')) throw new Error('not a channel ID');
  return remember(`youtube:${channel}`, async () => {
    const page = await text(`https://www.youtube.com/${encodeURI(channel)}`);
    const id = page.match(/"externalId":"(UC[\w-]{22})"/)?.[1] ?? page.match(/channel_id=(UC[\w-]{22})/)?.[1];
    if (!id) throw new Error('no such channel');
    return id;
  });
}

export async function load(tools, widget) {
  const channels = channelsOf(tools.env, widget);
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
  return { items: items.sort((a, b) => b.at - a.at).slice(0, 30), failed, channels };
}
