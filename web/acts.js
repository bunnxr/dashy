// Rows that open when they are clicked, and the buttons in them: start, stop and restart a container, block or pin a device.
// Stopping, restarting and blocking ask once more: the button turns into the question, and only a second press does it.
import { html } from './html.js';

const WORDS = {
  start: ['Start', 'Starting…'], stop: ['Stop', 'Stopping…'], restart: ['Restart', 'Restarting…'],
  block: ['Block', 'Blocking…'], allow: ['Allow', 'Allowing…'], pin: ['Pin', 'Pinning…'], unpin: ['Unpin', 'Unpinning…'],
};
const SAFE = ['start', 'allow', 'pin', 'unpin']; // these do not ask
const ASKS = 4000;    // how long the question stays
const DOUBLE = 350;   // a double click is not an answer
const states = new Map(); // what the buttons are for -> { asking, busy or failed, at }
const open = new Map();   // box on the page -> the row in it that is open

// The name of a row that opens. `list` is the box it is in: one row is open in each.
export const isOpen = (list, id) => open.get(list) === id;
export const opener = (list, id, text) => html`<button type="button" class="cut" data-list-of="${list}" data-row="${id}" aria-expanded="${String(isOpen(list, id))}">${text}</button>`;

// Text that is copied when it is clicked, and says so for a moment.
let copied = null;
export const copyable = (text) => html`<button type="button" class="copy${copied === text && ' done'}" data-copy="${text}" aria-label="Copy ${text}"><span>${text}</span>${copied === text && html`<b role="status">Copied</b>`}</button>`;

async function copy(text, redraw) {
  try {
    await navigator.clipboard.writeText(text);
  } catch { // browsers allow that on https only, and at home Dashy is http
    const box = document.createElement('textarea');
    box.value = text;
    box.readOnly = true; // no keyboard on a phone
    box.style.cssText = 'position:fixed;top:0;opacity:0';
    document.body.append(box);
    box.select();
    const done = document.execCommand('copy');
    box.remove();
    if (!done) return;
  }
  copied = text;
  redraw();
  setTimeout(() => { if (copied === text) { copied = null; redraw(); } }, 1200);
}

// Buttons with a word in them. `box` says what they are for.
export function choices(box, actions, name) {
  const { asking, busy, failed } = states.get(box) ?? {};
  if (busy) return html`<span class="small dim" role="status">${WORDS[busy][1]}</span>`;
  if (failed) return html`<span class="small bad cut" role="alert" data-tip="${failed}">${failed}</span>`;
  return html`<span class="choices">${actions.map((a) => html`<button type="button" class="choice" data-act="${a}" data-box="${box}" aria-label="${asking === a ? 'Really ' : ''}${WORDS[a][0]} ${name}">${WORDS[a][0]}${asking === a && '?'}</button>`)}</span>`;
}

function set(box, state, redraw, time) {
  if (state) states.set(box, state); else states.delete(box);
  redraw();
  if (time) setTimeout(() => { if (states.get(box) === state) set(box, null, redraw); }, time);
}

// Any click on the page. `send(box, action)` does it and returns what went wrong, or nothing.
export function press(target, redraw, send) {
  const button = target.closest('[data-act]');
  const box = button?.dataset.box;
  for (const [other, { asking }] of states) if (asking && other !== box) set(other, null, redraw); // clicked elsewhere: no
  if (button) {
    const { act } = button.dataset;
    const { asking, at } = states.get(box) ?? {};
    if (!SAFE.includes(act) && asking !== act) return set(box, { asking: act, at: Date.now() }, redraw, ASKS);
    if (asking && Date.now() - at < DOUBLE) return;
    const now = { busy: act };
    set(box, now, redraw);
    send(box, act).then((failed) => { if (states.get(box) === now) set(box, failed ? { failed } : null, redraw, failed && 6000); });
    return;
  }
  const text = target.closest('[data-copy]')?.dataset.copy;
  if (text) return void copy(text, redraw);
  // A click anywhere on a row opens it and closes the other one; what is inside it stays free to click and select.
  const row = !target.closest('.options') && target.closest('li')?.querySelector('[data-row]')?.dataset;
  if (!row) return;
  if (isOpen(row.listOf, row.row)) open.delete(row.listOf); else open.set(row.listOf, row.row);
  redraw();
}
