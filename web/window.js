// A small window over the page with more about one thing in a widget. The widget draws it: details(data, id) => html, or nothing when it is over.
import { patch } from './patch.js';

const el = document.getElementById('window');
const body = el.querySelector('.inside');
let shown = null; // the type of its widget
let text = '';
let details = () => null;

// Draws it again with new data, and closes it when what it was about is gone.
export function redrawWindow(type, data) {
  if (shown !== type || !data) return;
  const out = details(data);
  if (!out) return el.close();
  if (String(out) === text) return;
  text = String(out);
  const next = document.createElement('div');
  next.innerHTML = text;
  patch(body, next);
}

export function openWindow(type, id, widget, data) {
  details = (now) => widget.details(now, id);
  shown = type;
  text = '';
  redrawWindow(type, data);
  if (text && !el.open) el.showModal();
}

el.addEventListener('close', () => { shown = null; });
el.addEventListener('click', ({ target }) => { if (target === el || target.closest('[data-close]')) el.close(); }); // next to it, or on the cross
