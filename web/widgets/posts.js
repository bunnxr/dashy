// A list of posts with points and comments, for Hacker News and Lemmy.
import { html } from '../html.js';
import { ago, count } from '../format.js';
import { list, outside } from '../parts.js';

const site = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return null; } };
export const posts = (data, { limit }) => html`${list(data.posts.map((p) => html`${outside(p.url, p.title, 'title')}
  <p class="facts small"><span>${ago(p.at)}</span><span>${count(p.points)} points</span><span>${count(p.comments)} comments</span>${p.from && html`<span>${p.from}</span>`}${p.link && html`<span class="cut">${outside(p.link, site(p.link))}</span>`}</p>`), limit, 'feed')}`;
