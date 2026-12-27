// Draws the page from the layout, then keeps it up to date.
import { html } from './html.js';
import { ago, tick } from './format.js';
import { widgets } from './widgets/index.js';
import { patch } from './patch.js';
import { moves } from './move.js';
import { point } from './chart.js';
import { names, press } from './acts.js';
import { openWindow, redrawWindow } from './window.js';
import './skull.js';

const layout = JSON.parse(document.getElementById('layout').textContent);
const $ = (id) => document.getElementById(id);
const SAVED = 'dashy:data';
const demo = new URLSearchParams(location.search).has('demo') ? '&demo' : '';
let range = localStorage.getItem('dashy:range') ?? 'day';
if (!layout.ranges.includes(range)) range = 'day';

// What was shown last time is shown again at once, before the network has answered.
let answers = {};
if (!demo) try { answers = JSON.parse(localStorage.getItem(SAVED)) ?? {}; } catch { /* nothing usable is saved */ }
const drawn = new Map(); // element -> the text it was drawn with
const open = new Set();  // lists that are showing everything
const CHOSEN = 'dashy:chosen';
let chosen = {};        // group or page -> which tab. Kept while the page loads itself again
try { chosen = JSON.parse(sessionStorage.getItem(CHOSEN)) ?? {}; } catch { /* nothing usable is saved */ }
sessionStorage.removeItem(CHOSEN);
let page;
let places = [];        // the widgets on this page: { el, widget }
const keyOf = (w) => (w.ranged ? `${w.key}@${range}` : w.key);

// A Material icon in its pill, outlined normally and filled when chosen. The server puts the ones config.js names in the layout.
const symbol = (path, name) => html`<svg class="${name}" viewBox="0 -960 960 960" width="24" height="24" aria-hidden="true"><path d="${path}"/></svg>`;
const pill = (icon) => layout.icons[icon] && html`<span class="pill">${symbol(layout.icons[icon][0], 'outline')}${symbol(layout.icons[icon][1], 'filled')}</span>`;

const nameOf = (w) => w.title ?? widgets[w.type].title;

const BACK = 'm274-450 227 227q9 9 9 21t-9 21q-9 9-21 9t-21-9L181-459q-5-5-7-10t-2-11q0-6 2-11t7-10l278-278q9-9 21-9t21 9q9 9 9 21t-9 21L274-510h496q13 0 21.5 8.5T800-480q0 13-8.5 21.5T770-450H274Z';
function box(widget, id) {
  if (widget.type === 'group') {
    const tab = chosen[id] ?? 0;
    return html`<section class="widget frame"><div class="head tabs" role="tablist">${widget.widgets.map((w, i) => html`<button role="tab" type="button" data-group="${id}" data-tab="${i}" aria-selected="${i === tab ? 'true' : 'false'}">${nameOf(w)}</button>`)}</div>
      ${widget.widgets.map((w, i) => html`<div class="body" data-id="${id}.${i}" role="tabpanel"${i === tab ? '' : html` hidden`}></div>`)}</section>`;
  }
  const { href, frameless, aside } = widgets[widget.type];
  const goes = widget.opens; // the whole box leads to a page of its own or opens a window; the name is a real link or button, for the keyboard
  return html`<section class="widget ${frameless?.(widget) ? 'open' : 'frame'}"${goes && html` data-opens="/${goes}"`}>${aside && html`<div class="head beside">`}<h2${aside ? '' : html` class="head"`}>${goes === 'window' ? html`<button type="button" data-window aria-haspopup="dialog">${nameOf(widget)}</button>` : goes ? html`<a data-go href="/${goes}">${nameOf(widget)}</a>` : href ? html`<a href="${href}" target="_blank" rel="noopener noreferrer">${nameOf(widget)}</a>` : nameOf(widget)}</h2>${aside && html`<span class="aside small"></span></div>`}
    <div class="body" data-id="${id}"></div></section>`;
}

function showPage() {
  const slug = location.pathname.replace(/^\/|\/$/g, '');
  page = layout.pages.find((p) => p.slug === slug) ?? layout.pages[0];
  document.title = page.slug ? `${page.name} · ${layout.title}` : layout.title;
  $('pages').innerHTML = html`${layout.pages.filter((p) => p.inside == null).map((p) => html`<a href="/${p.slug}"${p.slug === (page.inside ?? page.slug) ? html` aria-current="page"` : ''}>${pill(p.icon)}<span>${p.name}</span></a>`)}`;

  places = [];
  drawn.clear();
  const at = chosen[`page:${page.slug}`] ?? Math.max(0, page.columns.findIndex((c) => c.size === 'full'));
  const inner = page.inside != null;
  $('back').hidden = !inner;
  $('back').innerHTML = html`${inner && html`<a data-go href="/${page.inside}" aria-label="Back">${symbol(BACK, 'outline')}</a><h1>${page.name}</h1>`}`;
  document.body.classList.toggle('inner', inner); // on a phone: everything below each other, no bar with columns
  $('page').innerHTML = html`${page.columns.map((c, ci) => html`<div class="column ${c.size}" id="column-${ci}">${c.widgets.map((w, wi) => box(w, `${page.slug}.${ci}.${wi}`))}</div>`)}`;
  $('columns').innerHTML = html`${page.columns.map((c, i) => html`<button type="button" data-column="${i}" aria-controls="column-${i}">${pill(c.icon)}<span>${c.name}</span></button>`)}`;
  showColumn(at);

  for (const el of $('page').querySelectorAll('.body')) {
    const [ci, wi, gi] = el.dataset.id.slice(page.slug.length + 1).split('.').map(Number);
    const outer = page.columns[ci].widgets[wi];
    const widget = gi === undefined ? outer : outer.widgets[gi];
    places.push({ el, widget });
    draw(el, widget);
  }
  const ranged = places.some(({ widget }) => widget.ranged);
  $('ranges').hidden = !ranged;
  $('ranges').innerHTML = html`${ranged && layout.ranges.map((r) => html`<button type="button" data-range="${r}" aria-pressed="${String(r === range)}">${r}</button>`)}`;
  listen();
}

// On a phone one column shows at a time; on a wide screen this changes nothing.
function showColumn(i) {
  chosen[`page:${page.slug}`] = i;
  for (const [n, el] of [...$('page').children].entries()) el.classList.toggle('current', n === i);
  for (const [n, el] of [...$('columns').children].entries()) el.setAttribute('aria-pressed', n === i);
}

function draw(el, widget) {
  const { render, aside } = widgets[widget.type];
  const answer = widget.key ? answers[keyOf(widget)] : {};
  let out;
  if (!answer) out = html`<div class="wait" role="img" aria-label="Loading"><i></i><i></i><i></i></div>`;
  else if (answer.needs) out = html`<p class="setup">Not connected yet. Needs ${answer.needs}.</p>`;
  else if (widget.key && !answer.data) out = html`<p class="notice">${answer.error ?? 'Nothing here yet'}</p>`;
  else {
    try {
      out = html`${render(answer.data ?? null, widget)}
        ${answer.error && html`<p class="notice">${answer.error}. Showing what was there ${ago(answer.at)} ago</p>`}
        ${answer.data?.failed?.length > 0 && widget.type !== 'cloudflare' && html`<p class="notice" data-tip="${answer.data.failed.join('\n')}">${answer.data.failed.length} of the sources did not answer</p>`}
        ${answer.sample && html`<p class="setup">Sample data</p>`}`;
    } catch (error) {
      console.error(widget.type, error);
      out = html`<p class="notice">This widget could not be drawn</p>`;
    }
  }
  const side = aside && el.parentElement.querySelector('.aside');
  const said = side && answer?.data ? String(html`${aside(answer.data)}`) : '';
  if (side && drawn.get(side) !== said) { drawn.set(side, said); const now = side.cloneNode(); now.innerHTML = said; patch(side, now); }
  const text = String(out);
  if (drawn.get(el) === text) return; // nothing changed: leave the page alone
  drawn.set(el, text);
  const next = document.createElement(el.tagName);
  next.innerHTML = text;
  for (const [i, ul] of [...next.querySelectorAll('ul[data-more]:not([data-more=""])')].entries()) {
    const id = `${el.dataset.id}:${i}`;
    ul.insertAdjacentHTML('afterend', String(html`<button type="button" class="more" data-list="${id}"></button>`));
    setOpen(ul, ul.nextElementSibling, open.has(id));
  }
  tick(next);
  const slide = moves(el);
  const typing = el.contains(document.activeElement) && document.activeElement.matches('[data-draft]') && document.activeElement;
  const at = typing && [typing.selectionStart, typing.selectionEnd];
  patch(el, next); // only what is different, so bars move smoothly and nothing loses its place
  const field = typing && el.querySelector('[data-draft]');
  if (field && field !== document.activeElement) { field.focus({ preventScroll: true }); field.setSelectionRange(...at); } // a device above it came or went
  slide();
}

function setOpen(ul, button, yes) {
  ul.classList.toggle('all', yes);
  button.textContent = yes ? 'Show less' : `Show ${ul.dataset.more} more`;
  button.setAttribute('aria-expanded', yes);
}

// One open stream brings every widget's data now and again whenever it changes. It is closed while the page is hidden,
// and then the server stops asking for things only this page wanted.
// A connection can die without a word: the computer slept, the Wi-Fi changed. The server says something every 10 seconds, so silence means that.
const QUIET = 25e3;
const SLOW = 8e3; // for a connection that does not open
let stream;
let heard = 0; // when the server last said something
let failures = 0;
let again;
const keys = () => [...new Set(places.map(({ widget }) => keyOf(widget)).filter(Boolean))].join(',');

function listen() {
  stream?.close();
  clearTimeout(again);
  stream = null;
  heard = Date.now();
  if (document.hidden || !keys()) return;
  const mine = (stream = new EventSource(`/api/live?keys=${keys()}${demo}`));
  mine.onopen = () => { heard = Date.now(); failures = 0; $('status').textContent = ''; };
  mine.addEventListener('beat', () => { heard = Date.now(); });
  mine.addEventListener('edition', ({ data }) => {
    if (data === layout.edition) return;
    save();
    try { sessionStorage.setItem(CHOSEN, JSON.stringify(chosen)); } catch { /* not allowed */ }
    location.reload();
  });
  mine.onmessage = ({ data }) => {
    heard = Date.now();
    const { key, ...answer } = JSON.parse(data);
    if (demo) for (const d of answer.data?.devices ?? []) if (pretend.has(d.id)) pretendTo(d);
    answers[key] = answer;
    for (const { el, widget } of places) if (keyOf(widget) === key) { draw(el, widget); redrawWindow(widget.type, answer.data); }
    $('refresh').classList.remove('busy');
  };
  mine.onerror = async () => {
    if (mine !== stream) return;
    mine.close();
    again = setTimeout(listen, Math.min(5e3, 1000 * 2 ** failures++));
    const answer = await fetch('/api/live?keys=', { redirect: 'manual' }).catch(() => null);
    answer?.body?.cancel();
    if (mine !== stream) return;
    const loggedOut = answer && (answer.type === 'opaqueredirect' || answer.status === 403);
    $('status').innerHTML = loggedOut ? html`<a href="${location.href}">Logged out. Reload</a>` : 'Offline';
  };
}

setInterval(() => {
  if (!stream || document.hidden || Date.now() - heard < (stream.readyState === EventSource.OPEN ? QUIET : SLOW)) return;
  if (failures++) $('status').textContent = 'Offline'; // the first time it is usually back at once
  listen();
}, 1000);
addEventListener('online', listen);
addEventListener('pageshow', ({ persisted }) => { if (persisted) listen(); }); // back to a page the browser had put aside

function save() {
  if (!demo) try { localStorage.setItem(SAVED, JSON.stringify(answers)); } catch { /* full or not allowed */ }
}
addEventListener('pagehide', save);

function refresh() {
  $('refresh').classList.add('busy');
  setTimeout(() => $('refresh').classList.remove('busy'), 3000);
  fetch(`/api/refresh?keys=${keys()}`, { method: 'POST', headers: { 'X-Dashy': '1' } }).catch(() => {});
}

let today = new Date().getDate();
setInterval(() => {
  if (document.hidden) return;
  tick();
  if (new Date().getDate() !== today) { // the calendar
    today = new Date().getDate();
    for (const { el, widget } of places) if (!widget.key) draw(el, widget);
  }
}, 5000);
document.addEventListener('visibilitychange', () => { tick(); if (document.hidden) save(); listen(); });
addEventListener('popstate', showPage);
$('refresh').addEventListener('click', refresh);

const pretend = new Map(); // demo: device -> what was done to it
function pretendTo(d) {
  const { blocked = d.blocked, pin = d.pin, on, name = d.name } = pretend.get(d.id);
  Object.assign(d, { blocked, pin, name }, blocked ? { on: on ?? d.on, wifi: false, signal: null, speed: null } : { on: pin || d.on, wifi: true });
}

// Does something to a container, or to a device on the network. Returns what went wrong, or nothing.
async function send(box, action, name) {
  const device = ['block', 'allow', 'pin', 'unpin', 'alias'].includes(action);
  const [host, id] = [box.slice(0, box.lastIndexOf('/')), box.slice(box.lastIndexOf('/') + 1)];
  if (demo) { // only pretends
    await new Promise((done) => setTimeout(done, 1200));
    if (device) {
      const it = Object.values(answers).flatMap(({ data }) => data?.devices ?? []).find((d) => d.id === box);
      pretend.set(box, { ...pretend.get(box), ...(action === 'alias' ? { name: name || undefined } : action === 'pin' ? { pin: it?.on } : action === 'unpin' ? { pin: null } : { blocked: action === 'block', on: it?.on }) });
    }
    for (const { data } of Object.values(answers)) for (const d of data?.devices ?? []) if (device && d.id === box) pretendTo(d);
    for (const { data } of Object.values(answers)) for (const h of data?.hosts ?? []) for (const c of h.containers) {
      if (h.name === host && c.id === id) Object.assign(c, action === 'stop' ? { state: 'exited', status: 'Exited (137) 1 second ago', stoppedHere: true } : { state: 'running', status: 'Up 1 second', cpu: 0.01, mem: 2e8 });
    }
    return null;
  }
  try {
    const answer = await fetch(device ? `/api/network?${new URLSearchParams({ id: box, action, ...(name !== undefined && { name }) })}` : `/api/docker?${new URLSearchParams({ host, id, action })}`, { method: 'POST', headers: { 'X-Dashy': '1' } });
    if (!answer.ok) return (await answer.text()) || 'That did not work';
    await new Promise((done) => setTimeout(done, 600)); // its new state comes through the stream
    return null;
  } catch {
    return 'Dashy could not be reached';
  }
}
const redraw = () => { for (const { el, widget } of places) if (['docker', 'network', 'tailscale'].includes(widget.type)) draw(el, widget); };

// A click anywhere in a box that opens a page or a window, unless it was for something in it or to select text.
function opened(target) {
  const box = target.closest('[data-opens]');
  return box && !target.closest('a, button') && !String(getSelection()) ? box.querySelector('[data-go], [data-window]') : null;
}

names(redraw, send);
document.addEventListener('click', (event) => {
  const { target } = event;
  press(target, redraw, send);
  const inBox = opened(target);
  const more = target.closest('[data-window]') ?? target.closest('li')?.querySelector('[data-window]') ?? (inBox?.matches('[data-window]') && inBox);
  if (more) {
    const { widget } = places.find(({ el }) => more.closest('.widget').contains(el));
    openWindow(widget.type, more.dataset.window, widgets[widget.type], answers[keyOf(widget)]?.data);
    return;
  }
  const link = event.target.closest('#pages a, .logo, [data-go]') ?? inBox;
  if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    event.preventDefault();
    if (link.pathname !== location.pathname) history.pushState(null, '', link.pathname + location.search);
    scrollTo(0, 0);
    showPage();
    return;
  }
  const button = event.target.closest('button');
  if (button?.dataset.column) { showColumn(Number(button.dataset.column)); scrollTo(0, 0); }
  if (button?.dataset.range) {
    range = button.dataset.range;
    localStorage.setItem('dashy:range', range);
    showPage();
  }
  if (button?.dataset.list) {
    const id = button.dataset.list;
    open.has(id) ? open.delete(id) : open.add(id);
    setOpen(button.previousElementSibling, button, open.has(id));
  }
  if (button?.dataset.group) {
    const tab = Number(button.dataset.tab);
    chosen[button.dataset.group] = tab;
    for (const [i, b] of [...button.parentElement.children].entries()) b.setAttribute('aria-selected', i === tab);
    for (const [i, b] of [...button.closest('.widget').querySelectorAll('.body')].entries()) b.hidden = i !== tab;
  }
});

// One tooltip for everything with data-tip: on hover, on keyboard focus, and on tap.
const tip = $('tip');
function place(text, middle, top, bottom) {
  const over = document.querySelector('dialog[open]') ?? document.body; // a window covers all that is not in it
  if (tip.parentElement !== over) over.append(tip);
  tip.hidden = false;
  tip.textContent = text;
  const { offsetWidth: w, offsetHeight: h } = tip;
  tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, middle - w / 2))}px`;
  tip.style.top = `${top - h - 6 > 0 ? top - h - 6 : bottom + 6}px`;
}
function showTip(event) {
  const el = event.target.closest?.('[data-tip]');
  if (!el && line && event.target.closest?.('.plot, #window')?.contains(line)) return; // a tapped graph gets the focus too, and keeps its number
  tip.hidden = !el;
  if (!el) return;
  const at = el.getBoundingClientRect();
  place(el.dataset.tip, at.left + at.width / 2, at.top, at.bottom);
}
document.addEventListener('pointerover', showTip);
document.addEventListener('focusin', showTip);

// Graphs: a line at the point nearest the pointer, with its time and number. The arrow keys do the same.
let line;
let lit; // the bar that is pointed at, in a graph of bars
function mark(plot, find) {
  const found = plot && point(plot.dataset.chart, find);
  line?.remove();
  lit?.classList.remove('on');
  lit = found?.slot === undefined ? null : plot.children[found.slot];
  lit?.classList.add('on');
  line = null;
  if (!found) return;
  line = document.createElement('div');
  line.className = 'at';
  line.style.left = `${found.x * 100}%`;
  line.innerHTML = `<b style="top:${(1 - found.y) * 100}%"></b>`;
  plot.append(line);
  plot.dataset.on = found.i;
  const at = plot.getBoundingClientRect();
  place(found.text, at.left + found.x * at.width, at.top, at.bottom);
}
const pointed = (event) => {
  const plot = event.target.closest?.('.plot');
  if (!plot) { if (line) { mark(null); tip.hidden = true; } return; }
  const at = plot.getBoundingClientRect();
  mark(plot, { x: (event.clientX - at.left) / at.width });
};
document.addEventListener('pointermove', pointed);
document.addEventListener('pointerdown', pointed);
document.addEventListener('focusin', (event) => { if (event.target.matches('.plot:focus-visible')) mark(event.target, { x: 1 }); });
document.addEventListener('keydown', (event) => {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!step || !event.target.matches?.('.plot')) return;
  event.preventDefault();
  mark(event.target, { i: Number(event.target.dataset.on ?? 0) + step });
});
document.addEventListener('scroll', () => { tip.hidden = true; }, { passive: true, capture: true });

showPage();
