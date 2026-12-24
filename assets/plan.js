// Who is coming on Saturday? The idea of HelferDeck as one board: people walk to their shifts, and what stays empty is the gap.
const FROM = 8, TO = 22, GROUPS = [['Seestadt', '--wax', 10], ['Bergdorf', '--blue', 7], ['Youth group', '--pink', 6]];
const SHIFTS = [                                                                // name, from, to, places, of these still empty, row
  ['Setup', 8, 12, 4, 0, 1], ['Clearing up', 18, 22, 4, 0, 1], ['First aid', 10, 16, 2, 0, 2], ['First aid', 16, 22, 2, 1, 2],
  ['Water rescue', 10, 16, 3, 0, 3], ['Water rescue', 16, 22, 3, 1, 3], ['Grill', 11, 17, 4, 1, 4], ['Stage', 17, 22, 4, 0, 4]];
const clock = h => `${h}:00`, make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

export function startPlan(root, calm) {
  const say = root.querySelector('.state'), ask = root.querySelector('.ask'), groups = make('div', 'groups'), board = make('div', 'board'), people = [], places = []; let you, busy = false, open, timers = [];
  const later = (f, ms) => timers.push(setTimeout(f, calm ? 0 : ms));
  const homes = [...GROUPS, ['You', '--ink', 1]].map(([name, colour, n], i) => { const g = make('div', 'group' + (i === 3 ? ' me' : '')), yard = make('span', 'yard'); yard.style.setProperty('--n', n); g.style.setProperty('--c', `var(${colour})`); g.append(yard, make('b', '', name)); groups.append(g); return { yard, colour, n, me: i === 3 }; });
  for (let h = FROM; h <= TO; h += 2) { const t = make('span', 'hour', clock(h)); t.style.left = (h - FROM) / (TO - FROM) * 100 + '%'; board.append(t); }
  const shifts = SHIFTS.map(([name, a, b, n, gap, row]) => {
    const bar = make('div', 'shift'), seats = make('span', 'seats'), s = { name, a, b, bar, seats: [] }; bar.style.cssText = `left:${(a - FROM) / (TO - FROM) * 100}%;width:${(b - a) / (TO - FROM) * 100}%;grid-row:${row};--row:${row}`;
    for (let i = 0; i < n; i++) { const free = i >= n - gap, e = make(free ? 'button' : 'i', 'seat'); if (free) { e.type = 'button'; e.disabled = true; e.setAttribute('aria-label', `Take the free place: ${name}, ${clock(a)} to ${clock(b)}`); } const p = { e, free, shift: s }; s.seats.push(p); places.push(p); seats.append(e); }
    const title = make('b', '', name); title.append(make('small', '', `${clock(a)} to ${clock(b)}`)); bar.append(title, seats); board.append(bar); return s;
  });
  root.querySelector('.day').append(groups, board);
  for (const h of homes) for (let i = 0; i < h.n; i++) { const e = make('i', 'dot' + (h.me ? ' you' : '')); e.style.setProperty('--c', `var(${h.colour})`); e.setAttribute('aria-hidden', 'true'); root.querySelector('.day').append(e); const p = { e, home: h, i, seat: null }; if (h.me) you = p; else people.push(p); }
  const mixed = people.map((p, i) => [(i * 7) % people.length, p]).sort((a, b) => a[0] - b[0]).map(([, p]) => p);            // so that the groups mix

  const spot = p => { const o = root.querySelector('.day').getBoundingClientRect(), r = (p.seat ? p.seat.e : p.home.yard).getBoundingClientRect(); if (p.seat) return [r.left - o.left + r.width / 2, r.top - o.top + r.height / 2]; const size = p.e.offsetWidth, per = Math.max(1, Math.round(r.width / (size * 1.12))), rows = Math.ceil(p.home.n / per); return [r.left - o.left + size * (.5 + (p.i % per) * 1.12), r.top - o.top + r.height / 2 + ((p.i / per | 0) - (rows - 1) / 2) * size * 1.12]; };
  const place = p => { const [x, y] = spot(p); p.e.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`; };
  const all = () => { root.classList.add('still'); [...people, you].forEach(place); board.offsetWidth; root.classList.remove('still'); };
  const count = () => { open = places.filter(p => !p.by).length; for (const s of shifts) s.bar.classList.toggle('full', s.seats.every(p => p.by && !p.asked)); };
  const go = (p, seat) => { if (p.seat) p.seat.by = null; p.seat = seat; if (seat) seat.by = p; place(p); };
  const free = on => { for (const p of places) if (p.free) p.e.disabled = !on || !!p.by; };
  const text = t => { say.textContent = t; }, words = ['Everybody is covered.', 'One place is still empty.', 'Two places are still empty.', 'Three places are still empty.'];

  function fill() {
    const taken = places.filter(p => !p.free); text('Saturday, and everybody is looking for their place.');
    mixed.forEach((p, i) => later(() => go(p, taken[i]), 120 + i * 95)); taken.forEach((s, i) => later(count, 700 + i * 95));
    later(() => { count(); text(words[open] + ' Take one.'); free(true); root.classList.add('ready'); }, 1000 + mixed.length * 95);
  }
  board.addEventListener('click', e => {
    const seat = places.find(p => p.e === e.target); if (!seat || seat.by || busy) return; busy = true; free(false); root.classList.remove('ready');
    seat.asked = true; go(you, seat); you.e.classList.add('asking'); count(); text(`You applied for ${seat.shift.name.toLowerCase()}. Whoever plans the day gets a message.`);
    later(() => { seat.asked = false; you.e.classList.remove('asking'); count(); text(`Accepted. See you on Saturday at ${clock(seat.shift.a)}. ${words[open]}`); ask.hidden = false; ask.textContent = 'Open the day to the next village'; if (seat.e.matches(':focus') || document.activeElement === document.body) ask.focus({ preventScroll: true }); }, 2100);
  });
  ask.addEventListener('click', () => {
    ask.hidden = true;
    if (!open) { timers.forEach(clearTimeout); timers = []; busy = false; for (const p of people.splice(GROUPS.reduce((n, g) => n + g[2], 0))) { p.seat.by = null; p.e.remove(); } for (const p of [...people, you]) go(p, null); homes[4].box.remove(); homes.pop(); count(); all(); return later(fill, 500); }
    const g = make('div', 'group'), yard = make('span', 'yard'); yard.style.setProperty('--n', 2); g.style.setProperty('--c', '#fff'); g.append(yard, make('b', '', 'Talheim')); groups.append(g); const home = { yard, n: 2, box: g }; homes.push(home); text('Talheim can see the day now, and has two people left.');
    const extra = [0, 1].map(i => { const e = make('i', 'dot'); e.style.setProperty('--c', '#fff'); e.setAttribute('aria-hidden', 'true'); const p = { e, home, i, seat: null }; root.querySelector('.day').append(e); people.push(p); return p; }); all();
    places.filter(p => !p.by).forEach((s, i) => later(() => { go(extra[i], s); later(count, 600); }, 1100 + i * 450));
    later(() => { text('Everybody is covered, and nobody had to ring around on Friday night.'); ask.textContent = 'Start again'; ask.hidden = false; }, 2500);
  });
  count(); all(); new ResizeObserver(all).observe(root); document.fonts.ready.then(all);
  new IntersectionObserver(([e], o) => { if (e.isIntersecting) { o.disconnect(); fill(); } }, { threshold: .45 }).observe(board);
  root.classList.add('live');
}
