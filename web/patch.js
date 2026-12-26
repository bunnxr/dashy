// Makes the element `a` look like `b`, changing only what is different.
export function patch(a, b) {
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) return a.replaceWith(b);
  if (a.nodeType !== 1) { if (a.data !== b.data) a.data = b.data; return; }
  if (!a.classList.contains('body')) { // the widget's own box belongs to the page
    for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
    for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  }
  const [before, after] = [[...a.childNodes], [...b.childNodes]];
  after.forEach((node, i) => (before[i] ? patch(before[i], node) : a.append(node)));
  for (const node of before.slice(after.length)) node.remove();
}
