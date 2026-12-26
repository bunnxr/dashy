// A small RSS and Atom reader. Good enough for real feeds, and far quicker than a full XML parser.
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };

export function decode(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, code) => {
    if (code[0] !== '#') return NAMED[code.toLowerCase()] ?? whole;
    const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
}

const cdata = (text) => {
  const inside = text.match(/<!\[CDATA\[([\s\S]*?)\]\]>/);
  return inside ? inside[1] : decode(text);
};

export function tag(block, name) {
  const found = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return found ? cdata(found[1]).trim() : '';
}

export function attribute(block, name, attr) {
  const found = block.match(new RegExp(`<${name}\\s[^>]*?${attr}\\s*=\\s*["']([^"']*)["']`));
  return found ? decode(found[1]) : '';
}

const plain = (text) => decode(text.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();

export function blocks(xml, limit = 30) {
  const found = [];
  const pattern = /<(item|entry)(?:\s[^>]*)?>[\s\S]*?<\/\1>/g;
  for (let m; found.length < limit && (m = pattern.exec(xml));) found.push(m[0]);
  return found;
}

export function readFeed(xml, limit) {
  return blocks(xml, limit).map((block) => {
    const alternate = block.match(/<link\s[^>]*rel=["']alternate["'][^>]*>/)?.[0] ?? block;
    return {
      title: plain(tag(block, 'title')),
      url: tag(block, 'link') || attribute(alternate, 'link', 'href'),
      at: Date.parse(tag(block, 'pubDate') || tag(block, 'published') || tag(block, 'dc:date') || tag(block, 'updated')) || null,
    };
  });
}
