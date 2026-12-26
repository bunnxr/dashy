// html`...` escapes everything put into it, unless it is html already. Never build markup any other way.
class Html { constructor(text) { this.text = text; } toString() { return this.text; } }
const CODES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const show = (v) => v == null || v === false || v === true ? ''
  : Array.isArray(v) ? v.map(show).join('')
  : v instanceof Html ? v.text
  : String(v).replace(/[&<>"']/g, (c) => CODES[c]);
export const html = (parts, ...values) => new Html(parts.reduce((out, part, i) => out + show(values[i - 1]) + part));
