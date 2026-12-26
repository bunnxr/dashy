export const every = 600;

export async function load({ json }) {
  const { hits } = await json('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30');
  return {
    posts: hits.map((hit) => {
      const comments = `https://news.ycombinator.com/item?id=${hit.objectID}`;
      return { title: hit.title, url: comments, link: hit.url, points: hit.points, comments: hit.num_comments, at: hit.created_at_i * 1000 };
    }).sort((a, b) => rank(b) - rank(a)),
  };
}

// Hacker News' own published formula, close to the order on its front page.
const rank = ({ points, at }) => (points - 1) / ((Date.now() - at) / 3600e3 + 2) ** 1.8;
