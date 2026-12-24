// What I work with, as a graph: a scribbled circle for every project, a line to everything that is in it.
const root = document.querySelector('.graph'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches, touch = matchMedia('(hover: none)').matches;
const css = getComputedStyle(document.documentElement), rnd = (s => () => (s = Math.imul(s ^ s >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0, (s >>> 0) / 4294967296))(7);
const canvas = document.createElement('canvas'), g = canvas.getContext('2d'), say = root.previousElementSibling, hint = 'Circles are projects, words are what is in them. ' + (touch ? 'Tap one.' : 'Pick one, or move it around.'); root.prepend(canvas); root.classList.add('live');
const WIDE = { deck: [.12, .22], omni: [.36, .40], app: [.09, .68], fly: [.24, .86], uni: [.87, .20], os: [.89, .64], radius: [.21, .52], viewer: [.40, .84], mcp: [.69, .10], net: [.71, .36], bot: [.54, .16], colour: [.55, .40], book: [.37, .11], escape: [.60, .85], cape: [.74, .60], c: [.76, .86], go: [.92, .90], school: [.53, .64] };
const TALL = { deck: [.30, .055], omni: [.66, .15], app: [.20, .20], book: [.80, .055], colour: [.26, .29], bot: [.72, .27], net: [.80, .35], mcp: [.24, .385], uni: [.62, .46], school: [.20, .52], radius: [.78, .575], fly: [.28, .63], viewer: [.74, .66], escape: [.26, .735], cape: [.76, .755], os: [.36, .845], c: [.80, .875], go: [.28, .955] };
const hubs = [...root.querySelectorAll('button')].map(el => ({ el, id: el.dataset.id, hub: true, color: css.getPropertyValue(el.dataset.c).trim(), text: el.dataset.say })), words = [...root.querySelectorAll('li[data-in]')].map(el => ({ el, in: el.dataset.in.split(' ') }));
const all = [...hubs, ...words], links = words.flatMap(w => w.in.map(id => ({ w, h: hubs.find(h => h.id === id), bend: rnd() - .5 })));
for (const h of hubs) h.many = links.filter(l => l.h === h).length;
let W, H, dpr, on = false, frame = 0, picked = null, near = null, held = null, last = 0;

function scribble(h) {                                                             // one long line, back and forth, like a child fills in a circle
  const c = h.art = document.createElement('canvas'), s = c.width = c.height = Math.ceil((h.r * 2 + 16) * dpr), k = c.getContext('2d'), R = h.r * dpr, tilt = -.6 + rnd() * .5;
  k.translate(s / 2, s / 2); k.rotate(tilt); k.strokeStyle = h.color; k.lineCap = k.lineJoin = 'round';
  for (const [w, gap, a] of [[7, 5.2, .95], [4, 6.5, .8]]) { k.globalAlpha = a; k.lineWidth = w * dpr; k.beginPath(); let side = 1; for (let y = -R; y <= R; y += gap * dpr) { const x = Math.sqrt(Math.max(0, R * R - y * y)) * (.95 + rnd() * .08); k.lineTo(side * x, y + (rnd() - .5) * 4 * dpr); side = -side; } k.stroke(); k.rotate(.12); }
  k.globalAlpha = 1; k.lineWidth = 3 * dpr; k.beginPath(); for (let a = 0; a < 6.7; a += .2) { const r = R * (.985 + rnd() * .03); k.lineTo(Math.cos(a) * r, Math.sin(a) * r); } k.stroke();
}
function measure() {
  dpr = Math.min(devicePixelRatio || 1, 2); W = root.clientWidth; H = root.clientHeight; canvas.width = W * dpr; canvas.height = H * dpr;
  const wide = W > 960, spots = wide ? WIDE : TALL;
  for (const h of hubs) { h.r = wide ? (26 + Math.sqrt(h.many) * 15) * Math.min(1.05, .25 + W / 1920) : 26 + Math.sqrt(h.many) * 8; h.home = [spots[h.id][0] * W, spots[h.id][1] * H]; h.el.style.width = h.el.style.height = h.r * 2 + 'px'; h.w = h.h = h.r * 2; scribble(h); if (h.x === undefined) [h.x, h.y] = h.home; }
  for (const w of words) { w.w = w.el.offsetWidth; w.h = w.el.offsetHeight; }
  for (const h of hubs) {                                                          // shared words start in between, the others go around the circle, beginning on the far side
    const own = links.filter(l => l.h === h && l.w.in.length === 1).map(l => l.w), both = links.filter(l => l.h === h && l.w.in.length > 1).map(l => { const o = hubs.find(x => x !== h && l.w.in.includes(x.id)); return [o.home[0] - h.home[0], o.home[1] - h.home[1]]; });
    const to = Math.atan2(both.reduce((a, b) => a + b[1], 0), both.reduce((a, b) => a + b[0], 0)), room = both.length ? Math.min(1.3, both.length * .32) : 0;
    own.forEach((w, i) => { if (w.x !== undefined) return; const a = to + room + (i + .5) / own.length * (6.283 - 2 * room); w.x = h.x + Math.cos(a) * h.r * .5; w.y = h.y + Math.sin(a) * h.r * .5; });
  }
  for (const w of words) if (w.x === undefined) { const l = links.filter(l => l.w === w).map(l => l.h); w.x = l.reduce((a, h) => a + h.x, 0) / l.length; w.y = l.reduce((a, h) => a + h.y, 0) / l.length + (words.indexOf(w) % 5 - 2) * 14; }
  for (const n of all) { n.vx ??= 0; n.vy ??= 0; }
}
function tick(now) {
  const wide = W > 960, long = wide ? 62 * Math.min(1, W / 1440) : 26;
  for (const h of hubs) { h.vx += (h.home[0] - h.x) * .012; h.vy += (h.home[1] - h.y) * .012; }
  for (const { w, h } of links) { const dx = h.x - w.x, dy = h.y - w.y, d = Math.hypot(dx, dy) || 1, f = (d - h.r - long - w.w * .35 * Math.abs(dx / d)) / d * .03 / Math.sqrt(w.in.length); w.vx += dx * f; w.vy += dy * f; if (h !== held) { h.vx -= dx * f * .06; h.vy -= dy * f * .06; } }
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j]; let dx = b.x - a.x, dy = b.y - a.y; const d = Math.hypot(dx, dy) || 1;
    if (a.hub && b.hub) { const push = a.r + b.r + 30 - d; if (push > 0) { dx *= push / d * .04; dy *= push / d * .04; a.vx -= dx; a.vy -= dy; b.vx += dx; b.vy += dy; } continue; }
    if (a.hub) {                                                                   // no word lies on a circle
      const px = Math.max(Math.abs(dx) - b.w / 2, 0), py = Math.max(Math.abs(dy) - b.h / 2, 0), push = a.r + 14 - Math.hypot(px, py); if (push > 0) { b.vx += dx / d * push * .10; b.vy += dy / d * push * .10; } continue;
    }
    const f = Math.min(.4, 260 / (d * d)); a.vx -= dx / d * f; a.vy -= dy / d * f; b.vx += dx / d * f; b.vy += dy / d * f;
  }
  all.forEach((n, i) => {
    if (!calm) { n.vx += Math.sin(now * .0006 + i * 2.1) * .009; n.vy += Math.cos(now * .0005 + i * 1.7) * .009; }
    if (n === held) { n.vx = n.vy = 0; return; }
    n.vx *= .82; n.vy *= .82; n.x += n.vx; n.y += n.vy; n.x = Math.min(W - n.w / 2 - 6, Math.max(n.w / 2 + 6, n.x)); n.y = Math.min(H - n.h / 2 - 6, Math.max(n.h / 2 + 6, n.y));
  });
}
function part() {                                                                  // no word lies on another word or on a circle
  for (let k = 0; k < 4; k++) for (let i = 0; i < all.length; i++) for (let j = Math.max(i + 1, hubs.length); j < all.length; j++) {
    const a = all[i], b = all[j], dx = b.x - a.x, dy = b.y - a.y; let mx = 0, my = 0;
    if (a.hub) { const px = Math.max(Math.abs(dx) - b.w / 2, 0), py = Math.max(Math.abs(dy) - b.h / 2, 0), push = a.r + 8 - Math.hypot(px, py), d = Math.hypot(dx, dy) || 1; if (push > 0) { mx = dx / d * push * .5; my = dy / d * push * .5; } }
    else { const ox = (a.w + b.w) / 2 + 6 - Math.abs(dx), oy = (a.h + b.h) / 2 + 3 - Math.abs(dy); if (ox > 0 && oy > 0) { if (oy < ox) my = oy * .25 * (dy < 0 ? -1 : 1); else mx = ox * .25 * (dx < 0 ? -1 : 1); if (a !== held) { a.x -= mx; a.y -= my; } } }
    if (b !== held) { b.x += mx; b.y += my; }
  }
  for (const n of words) { n.x = Math.min(W - n.w / 2 - 6, Math.max(n.w / 2 + 6, n.x)); n.y = Math.min(H - n.h / 2 - 6, Math.max(n.h / 2 + 6, n.y)); }
}
function draw() {
  const now = near || picked, lit = n => !now || n === now || (now.hub ? n.in?.includes(now.id) : now.in.includes(n.id));
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); g.lineCap = 'round';
  for (const { w, h, bend } of links) {
    const dx = w.x - h.x, dy = w.y - h.y, d = Math.hypot(dx, dy) || 1, mx = (w.x + h.x) / 2 - dy * bend * .3, my = (w.y + h.y) / 2 + dx * bend * .3, strong = !now || now === h || now === w; g.strokeStyle = h.color; g.globalAlpha = strong ? 1 : .13;
    g.lineWidth = now && strong ? 5 : 3.2; g.beginPath(); g.moveTo(h.x, h.y); g.quadraticCurveTo(mx, my, w.x, w.y); g.stroke();
  }
  for (const h of hubs) { g.globalAlpha = lit(h) ? 1 : .22; g.drawImage(h.art, h.x - h.r - 8, h.y - h.r - 8, h.r * 2 + 16, h.r * 2 + 16); }
  for (const n of all) { n.el.style.transform = `translate(${n.x - n.w / 2}px, ${n.y - n.h / 2}px)`; n.el.classList.toggle('off', !lit(n)); }
  const t = now?.hub ? now.text : hint; if (say.textContent !== t) say.textContent = t;
}
function loop(now) { frame = 0; if (!on) return; const steps = Math.min(3, Math.max(1, Math.round((now - last) / 16.7))); last = now; for (let i = 0; i < steps; i++) { tick(now); part(); } draw(); frame = requestAnimationFrame(loop); }
const settle = () => { for (let i = 0; i < 700; i++) { tick(0); part(); } for (const n of all) n.vx = n.vy = 0; draw(); };
const nodeOf = e => all.find(n => n.el === e.target.closest('button, li'));

root.addEventListener('click', e => { const n = nodeOf(e); if (moved) return; picked = n && n !== picked ? n : null; for (const h of hubs) h.el.setAttribute('aria-pressed', h === picked); if (calm) draw(); });
root.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) { near = nodeOf(e); if (calm) draw(); } }); root.addEventListener('focusout', () => { near = null; if (calm) draw(); });
let moved = false, grab = [0, 0];
if (!touch) {
  root.addEventListener('pointerover', e => { if (!held) { near = nodeOf(e) || null; if (calm) draw(); } }); root.addEventListener('pointerleave', () => { near = null; if (calm) draw(); });
  root.addEventListener('pointerdown', e => { const n = nodeOf(e); moved = false; if (!n || calm) return; const b = root.getBoundingClientRect(); held = near = n; grab = [e.clientX - b.left - n.x, e.clientY - b.top - n.y, e.clientX, e.clientY]; });
  addEventListener('pointermove', e => { if (!held) return; if (Math.hypot(e.clientX - grab[2], e.clientY - grab[3]) > 5) moved = true; const b = root.getBoundingClientRect(); held.x = Math.min(W, Math.max(0, e.clientX - b.left - grab[0])); held.y = Math.min(H, Math.max(0, e.clientY - b.top - grab[1])); });
  addEventListener('pointerup', () => { held = null; });
}
document.fonts.ready.then(() => {
  measure(); if (calm) settle(); else draw();
  let was = W; new ResizeObserver(() => { if (root.clientWidth === was) return; was = root.clientWidth; measure(); if (calm) settle(); }).observe(root);
  if (!calm) new IntersectionObserver(([e]) => { on = e.isIntersecting; if (on && !frame) { last = performance.now(); frame = requestAnimationFrame(loop); } }, { rootMargin: '50% 0px' }).observe(root);
});
