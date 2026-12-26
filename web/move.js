// A row that goes to another group is lifted, glides over and is put down, while the rest makes room: a device that moves to
// another access point. Call it before the page changes, and what it returns after.
// Everything that can move is data-move="its id" with data-in="its group". A heading is data-move and data-in with its own name.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const GLIDE = 'cubic-bezier(0.32, 0.9, 0.3, 1.04)'; // goes a hair too far and comes back
const ROOM = 'cubic-bezier(0.3, 0, 0.1, 1)';
const LIFT = 160; // ms

const all = (el) => [...el.querySelectorAll('[data-move]')].map((is) => ({ is, id: is.dataset.move, group: is.dataset.in, box: is.closest('li') ?? is }));
const places = (items) => new Map(items.map((it) => { const { top, height } = it.box.getBoundingClientRect(); return [it.id, { ...it, top, height }]; }));

function carry(box, from) {
  const travel = 520 + Math.min(380, Math.abs(from));
  const total = LIFT + travel + 260;
  const up = { background: 'var(--high)', borderRadius: '8px', boxShadow: '0 0 0 7px var(--high), 0 10px 26px 6px rgb(0 0 0 / 0.35)' };
  const down = { background: 'transparent', borderRadius: '8px', boxShadow: '0 0 0 7px transparent, 0 10px 26px 6px transparent' };
  const over = { position: 'relative', zIndex: 2 };
  box.animate([
    { ...over, ...down, transform: `translateY(${from}px) scale(1)`, easing: 'ease-out' },
    { ...over, ...up, transform: `translateY(${from}px) scale(1.015)`, offset: LIFT / total, easing: GLIDE },
    { ...over, ...up, transform: 'translateY(0) scale(1.015)', offset: (LIFT + travel) / total, easing: 'ease-in-out' },
    { ...over, ...down, transform: 'translateY(0) scale(1)' },
  ], total);
  return LIFT + travel;
}

export function moves(el) {
  const before = places(all(el));
  if (!before.size || calm.matches) return () => {};
  return () => {
    const items = all(el);
    if (items.length === before.size && items.every(({ id, group }) => before.get(id)?.group === group)) return; // only numbers changed, or options opened
    // Rows are reused for other devices, so what was still moving starts again from where it was seen.
    for (const { box } of items) for (const a of box.getAnimations()) if (!(a instanceof CSSTransition)) a.cancel();
    const after = places(items);
    for (const [id, { box, group, top, height }] of after) {
      const old = before.get(id);
      if (!height) continue; // behind "Show more", or on a hidden tab
      if (!old?.height) box.animate({ opacity: [0, 1], transform: ['translateY(-6px)', 'none'] }, { duration: 450, delay: LIFT, easing: 'ease-out', fill: 'backwards' });
      else if (old.group !== group) {
        const there = carry(box, old.top - top);
        after.get(group)?.is.firstElementChild.animate([{}, { color: 'var(--on)', offset: 0.35 }, {}], { duration: 1100, delay: there - 350, easing: 'ease-in-out' });
      } else if (Math.abs(old.top - top) > 0.5) box.animate({ transform: [`translateY(${old.top - top}px)`, 'none'] }, { duration: 560, delay: LIFT, easing: ROOM, fill: 'backwards' });
    }
  };
}
