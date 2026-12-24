// fynn-lasse.de: three scenes to scroll through, one ARM computer, and a few lists.
import './graph.js';
import { startPlan } from './plan.js';
import { startReach } from './reach.js';
import { startScenes, LAKE, clamp, mix, smooth, step } from './scenes.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const calm = matchMedia('(prefers-reduced-motion: reduce)'), phone = matchMedia('(max-width: 860px)'), WAX = getComputedStyle(document.documentElement).getPropertyValue('--wax').trim();
const file = async (n, t) => { const r = await fetch(new URL(n, import.meta.url)); if (!r.ok) throw Error(n); return r[t](); };

/* ---------- the scenes ---------- */
const sheet = $('.sheet'), view = $('.view'), stage = $('.stage'), canvas = $('#scene'), field = $('#field'), PHOTOS = LAKE.grid[0] * LAKE.grid[1];
let vw, vh, wide, scenes, at = {}, mouse = [0, 0], soft = [0, 0], last = 0, asked = false;

const top = e => e.getBoundingClientRect().top + scrollY;
function layout() {
  vw = document.documentElement.clientWidth; vh = view.clientHeight; wide = vw > 860;
  scenes.size(vw, vh, Math.min(devicePixelRatio || 1, 2));
  at = { scan: top($('.scan')), lake: top($('.lake')), end: sheet.offsetTop + sheet.offsetHeight, game: top($('.game')) };
  name();
}
/* The name is a picture that stands behind the trees on the hill. The heading in the page has the same words. */
function name() {
  const c = document.createElement('canvas'), g = c.getContext('2d'), lines = ['Fynn-Lasse', 'Herrmann'], font = 'Name, sans-serif';
  g.font = `100px ${font}`; g.letterSpacing = '-1.5px'; const w = Math.max(...lines.map(l => g.measureText(l).width)), size = 100 * 2000 / w; c.width = 2048; c.height = Math.ceil(size * 2.01);
  g.font = `${size}px ${font}`; g.letterSpacing = `${-size * .015}px`; g.fillStyle = WAX; lines.forEach((l, i) => g.fillText(l, 8, size * (.80 + i * .95)));
  const width = Math.min(vw * (wide ? .60 : .90), vh * (wide ? 1.05 : .9)), high = width * c.height / c.width, x = wide ? 28 : 18, y = wide ? Math.max(70, vh * .497 - width * .3476) : vh * .17;       // wide: the feet of the letters stand just behind the ridge
  scenes.setName(c, [x / vw * 2 - 1, 1 - (y + high) / vh * 2, (x + width) / vw * 2 - 1, 1 - y / vh * 2]);
}

/* ---------- the hill at night: a drone, a few deer and one person ---------- */
const search = { x: 0, z: 0, vx: 0, vz: 0, tx: 0, tz: 0, r: 4.2, on: 1, yaw: 0, lamp: 0, turn: 0, pitch: 0, roll: 0, found: 0, since: 0, moved: false, hold: 0 };
let person, cam;
const patrol = x => (wide ? 0 : -14) + 9 * Math.sin(x * .07 + .6);                       // on phones it stays above the text
function hide() {
  // Somewhere on the screen, on open ground, not under the text and not where the drone patrols by itself
  const c = scenes.nightCamera([0, 0]), free = (x, z, r) => { for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (scenes.high(x + a, z + b) > .7) return false; for (let d = 2; d < 10; d++) if (scenes.high(x, z + d) > d * .8) return false; return true; };     // and no tree in front
  const seen = (x, z) => { const p = [x, scenes.ground(x, z), z, 1], o = [0, 1, 3].map(r => [0, 1, 2, 3].reduce((s, k) => s + c.vp[k * 4 + r] * p[k], 0)), sx = o[0] / o[2], sy = o[1] / o[2]; return Math.abs(sx) < .86 && sy < .74 && sy > -.80 && !(wide ? sx < -.2 && sy < .1 : sy < -.1); };
  const find = (r, ok) => { for (let i = 0; i < 6000; i++) { const x = (Math.random() - .5) * 90, z = (Math.random() - .5) * 90; if (Math.hypot(x, z) < 44 && Math.hypot(x, z) > 9 && free(x, z, r) && seen(x, z) && ok(x, z)) return [x, z]; } return [14, -14]; };
  const [x, z] = find(1, (x, z) => Math.abs(z - patrol(x)) > 7); person = { x, z };
  const deer = []; for (let i = 0; i < 5; i++) { const [a, b] = find(1, (a, b) => Math.hypot(a - x, b - z) > 9 && deer.every(d => Math.hypot(d[0] - a, d[2] - b) > 4)); deer.push([a, scenes.ground(a, b), b, 1.05, Math.random() * 6.28, 0]); }
  scenes.people([x, scenes.ground(x, z), z, 1.5, Math.random() * 1.6 - .8, 0], deer); scenes.mark(0, 0, 0, 0);
  Object.assign(search, { found: 0, free: false, hold: 0, lamp: 0, moved: false });
}
function fly(dt, now) {
  const s = search;
  if (s.found) { s.lamp = Math.min(1, s.lamp + dt * .6); if (!s.free) { const a = Math.max(0, now - s.found - 1) * .7, r = Math.min(1.1, a); s.tx = person.x + Math.cos(a) * r; s.tz = person.z + Math.sin(a) * r; } }      // stay with them, or go wherever you like
  else if (!s.moved) { const t = now * .11, x = Math.sin(t) * Math.min(15, 17 * vw / vh) + (wide ? 2 : 0); s.tx = x; s.tz = patrol(x); }                 // nobody is steering: follow the path
  const k = calm.matches ? 1 : 1 - Math.exp(-dt * 4), ox = s.vx, oz = s.vz; let dx = (s.tx - s.x) * k, dz = (s.tz - s.z) * k; const d = Math.hypot(dx, dz), most = calm.matches ? 1e9 : 42 * dt; if (d > most) { dx *= most / d; dz *= most / d; }
  s.x += dx; s.z += dz; s.vx = dx / Math.max(dt, .001); s.vz = dz / Math.max(dt, .001);
  const ease = 1 - Math.exp(-dt * 6); s.pitch = mix(s.pitch, clamp(s.vz * .022, -.42, .42), ease); s.roll = mix(s.roll, clamp(-s.vx * .022, -.42, .42), ease); s.turn = mix(s.turn, clamp(s.vx * .02, -.6, .6), ease * .5); s.yaw = s.turn * .5; if (!s.found && s.moved) scenes.mark(s.x, s.z, s.yaw, s.r);
  if (!s.found && s.moved) {
    s.hold = Math.abs(person.x - s.x) < s.r * 1.4 && Math.abs(person.z - s.z) < s.r * .95 ? s.hold + dt : 0;                 // in the picture
    if (s.hold > .7) { s.found = now; const t = Math.max(1, Math.round((performance.now() - s.since) / 1000)); $('#clue').textContent = `Found, after ${t} second${t === 1 ? '' : 's'}. A bit cold, otherwise fine.`; $('#how').textContent = t < 8 ? 'You are faster than we are.' : 'The other warm spots were deer. They were not lost.'; $('#again').hidden = false; }
  }
}
function steer(e) {
  if (!cam || e.target.closest?.('.say')) return;
  const [x, z] = scenes.pick(cam, e.clientX / vw * 2 - 1, 1 - (e.clientY - stage.getBoundingClientRect().top) / vh * 2);
  go(x, z);
}
function go(x, z) { if (search.found) { if (performance.now() / 1000 - search.found < 1.6) return; search.free = true; } if (!search.moved) { search.moved = true; search.since = performance.now(); } search.tx = clamp(x, -48, 48); search.tz = clamp(z, -40, 34); }

/* ---------- the loop ---------- */
const intro = $('.intro'), words = [$('.scan .say'), $('.lake .say')], fade = (e, o) => { e.style.opacity = o = clamp(o); e.style.visibility = o ? '' : 'hidden'; };
function frame(ms) {
  requestAnimationFrame(frame);
  const y = scrollY, h = innerHeight, play = y + h > at.game; if (document.hidden || (y > at.end && !play) || y > at.game + vh) return;
  const dt = Math.min(.05, (ms - last) / 1000), now = calm.matches ? 2 : ms / 1000; last = ms;
  for (const i of [0, 1]) soft[i] += (mouse[i] - soft[i]) * (calm.matches ? 0 : 1 - Math.exp(-dt * 3));
  if (!asked && y > 40) { asked = true; scenes.loadLake().catch(console.error); }
  const host = play ? stage : view; if (canvas.parentNode !== host) host.append(canvas);          // one canvas for both places
  if (play) { canvas.style.opacity = 1; fly(dt, now + 1e-6); cam = scenes.nightCamera(soft, person, smooth((search.lamp - .3) / .7) * .8 * (1 - step(6, 22, Math.hypot(search.x - person.x, search.z - person.z)))); return scenes.night(cam, search, now); }
  const a = (y - at.scan) / (at.lake - at.scan - h), b = (y - at.lake) / (at.end - at.lake - h);     // 0..1 while a text stands still
  fade(intro, 1 - y / (vh * .3)); fade(words[0], Math.min(1 + a * 5, (1.03 - a) * 16)); fade(words[1], Math.min(1 + b * 3, 1));
  if (calm.matches) {                                                                                 // less motion: three pictures that fade into each other
    const p = at.scan - h * .15, q = at.lake, o = y < p ? 1 - step(.45, .95, y / p) : y < q ? Math.min(step(0, .5, (y - p) / h), 1 - step(-.55, -.1, (y - q) / h)) : step(0, .4, (y - q) / h); canvas.style.opacity = o;
    return y < p ? scenes.morning(0, [0, 0], now, wide, 1) : y < q ? scenes.chapel(.97, 0, [0, 0], now) : scenes.lake(PHOTOS + 14, 1, now, [0, 0]);
  }
  if (y < at.scan - h * .15) scenes.morning(clamp(y / (at.scan - h * .15)), soft, now, wide, clamp((now - began) / 3));
  else if (y < at.lake + h * .1) scenes.chapel(clamp((y - at.scan + h * .15) / (at.lake - at.scan - h * .85)), clamp((y - at.lake + h) / (h * 1.1)), soft, now);
  else scenes.lake(clamp((y - at.lake - h * .1) / (at.end - at.lake - h * 1.25)) * (PHOTOS + 14), step(.75, 1.15, b), now, soft);
}
let began = 0;

async function start() {
  await document.fonts.load('100px Name');
  scenes = await startScenes(canvas);
  layout(); hide(); began = calm.matches ? -9 : performance.now() / 1000; document.documentElement.classList.add('ready');
  addEventListener('pointermove', e => { mouse = [e.clientX / vw * 2 - 1, e.clientY / vh * 2 - 1]; });
  field.addEventListener('pointermove', steer); field.addEventListener('pointerdown', steer);
  let leave = false; field.addEventListener('focus', () => leave = false);
  field.addEventListener('keydown', e => { if (e.key === 'Escape') leave = true; const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d || leave || e.target !== field) return; e.preventDefault(); go((search.moved ? search.tx : search.x) + d[0] * 3, (search.moved ? search.tz : search.z) + d[1] * 3); });
  const first = $('#clue').textContent, how = $('#how').textContent; $('#again').addEventListener('click', () => { hide(); search.moved = true; search.since = performance.now(); $('#clue').textContent = first; $('#how').textContent = how; $('#again').hidden = true; field.focus({ preventScroll: true }); });
  requestAnimationFrame(frame);
}

/* ---------- the menu ---------- */
const menu = $('.menu'), links = $$('a:not(.name)', menu), parts = links.map(a => $(a.hash));
function where() {
  const y = innerHeight * .4, end = innerHeight + scrollY > document.documentElement.scrollHeight - 80, i = end ? parts.length - 1 : parts.findLastIndex(p => p.getBoundingClientRect().top <= y); menu.classList.toggle('slim', scrollY > innerHeight * .55);
  links.forEach((a, k) => k === i ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
}
addEventListener('scroll', where, { passive: true }); where();

/* ---------- OmniFlight: everything a drone knows has its own lane, and every lane ends in the program ---------- */
const omni = $('.omni'), lanes = $$('.lanes li', omni), offs = lanes.map(li => $('input', li)), map = $('.map', omni), seen = $('.ends video', omni);
const spot = e => { const o = omni.getBoundingClientRect(), b = e.getBoundingClientRect(); return { l: b.left - o.left, r: b.right - o.left, t: b.top - o.top, b: b.bottom - o.top }; };
function wires() {
  const svg = $('.wires', omni) || omni.insertBefore(document.createElementNS('http://www.w3.org/2000/svg', 'svg'), omni.firstChild), slim = phone.matches, drone = spot($('header img', omni)), top = spot(map).t, ends = $$('.ends > figure', omni).map(spot), n = lanes.length;
  svg.setAttribute('class', 'wires'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = lanes.map((li, i) => {
    const b = spot(li), h = spot($('h3', li)), x0 = drone.l + (drone.r - drone.l) * (.5 + (i - (n - 1) / 2) * .05), y0 = drone.t + (drone.b - drone.t) * .68, back = li.matches('.back'), end = slim || i < 2 ? top : ends[i - 2].t + 20; let d, stop = '';
    if (slim) { const x = b.l + 9 + i * 14, y = (h.t + h.b) / 2, from = spot(lanes[0]).t - 14; d = `M${x0} ${y0} C${x0} ${from} ${x} ${y0 + 20} ${x} ${from} V${end}`; stop = `<circle class="stop" cx="${x}" cy="${y}" r="10"/>`; }       // like the plan of an underground: one line each, and a station where its text stands
    else { const x = b.l + 3, turn = b.t - 26, low = spot($('header', omni)).b, from = Math.max(y0, low - 90); d = `M${x0} ${y0} V${from} C${x0} ${turn} ${x} ${low + 20} ${x} ${turn} V${end}`; }                 // below the text
    const [gap, time] = [[34, 1.1], [150, 3.4], [17, .32], [210, 3.6]][i];
    return `<g class="${offs[i].checked ? '' : 'cut'}" style="--c:${getComputedStyle(li).getPropertyValue('--c')}"><path class="line" d="${d}"/><path class="dots" d="${d}" style="--gap:${back ? -gap : gap};--time:${time}s;stroke-dasharray:0 ${gap}"/>${stop}</g>`;
  }).join('');
}
const order = $('.order span', omni), look = i => omni.dataset.lane = i;
lanes.forEach((li, i) => {
  li.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') look(i); }); li.addEventListener('pointerleave', () => delete omni.dataset.lane);
  offs[i].addEventListener('change', () => { const on = offs[i].checked; $('span', li).textContent = on ? 'On' : 'Off'; $$('.wires g', omni)[i].classList.toggle('cut', !on); omni.classList.toggle('no' + i, !on); play(); order.textContent = (on ? ['The positions are back.', 'The pilot can see your markers again.', 'The picture is back.', 'Photos come in again.'] : ['No positions: the map stands still. The video does not notice.', 'Nothing reaches the pilot now. Everything else carries on.', 'No picture from the drone. The map does not notice.', 'New photos stay on the drone until this is back on.'])[i]; });
});

/* A marker goes up the green lane to the drone, and the photo of that place comes back on the pink one. */
let sending = false; const wait = ms => new Promise(r => setTimeout(r, calm.matches ? 0 : ms));
async function travel(i, from, to) {                                             // a circle that follows a lane for real
  const path = $$('.wires .line', omni)[i], end = spot(map).t, dot = document.createElement('i'); dot.className = 'pulse'; dot.style.setProperty('--c', getComputedStyle(lanes[i]).getPropertyValue('--c')); omni.append(dot);
  let len = 0; const full = path.getTotalLength(), pts = []; for (; len <= full; len += 12) { const p = path.getPointAtLength(len); if (p.y > end) break; pts.push([p.x, p.y]); }
  const way = to ? [...pts, to] : [from, ...pts.reverse()], sum = [0]; for (let k = 1; k < way.length; k++) sum.push(sum[k - 1] + Math.hypot(way[k][0] - way[k - 1][0], way[k][1] - way[k - 1][1]));
  const all = sum.at(-1), ms = calm.matches ? 1 : clamp(all / 1.5, 900, 1500); let k = 1;
  await new Promise(done => { const t0 = performance.now(), go = t => { const f = clamp((t - t0) / ms), at = all * f * f * (3 - 2 * f); while (k < way.length - 1 && sum[k] < at) k++; const q = clamp((at - sum[k - 1]) / (sum[k] - sum[k - 1] || 1)); dot.style.transform = `translate(${mix(way[k - 1][0], way[k][0], q)}px, ${mix(way[k - 1][1], way[k][1], q)}px)`; f < 1 ? requestAnimationFrame(go) : done(); }; requestAnimationFrame(go); });
  dot.remove();
}
async function mark(u, v) {
  if (sending) return; sending = true; const pin = document.createElement('i'), video = $('video', map), old = $$('.pin', map); if (old.length > 2) old[0].remove();
  pin.className = 'pin'; pin.style.cssText = `left:${u * 100}%;top:${v * 100}%`; map.append(pin); const m = spot(map), at = [m.l + (m.r - m.l) * u, m.t + (m.b - m.t) * v], end = t => { order.textContent = t; sending = false; };
  if (!offs[1].checked) return end('Your marker stays here. The green lane is switched off, so the pilot never sees it.');
  order.textContent = 'Your marker is on its way up the green lane.'; await travel(1, at);
  pin.classList.add('there'); order.textContent = 'The pilot sees it on the remote control, and takes a photo.'; const d = $('header img', omni); d.classList.add('nod'); await wait(1300); d.classList.remove('nod');
  if (!offs[3].checked) return end('The photo is taken, but the pink lane is off. It stays on the drone for now.');
  await travel(3, null, at); const c = document.createElement('canvas'), w = video.videoWidth || video.width, h = video.videoHeight || video.height, s = w * (phone.matches ? .3 : .11), t = s * .72; c.width = 320; c.height = 230;
  if (video.videoWidth) c.getContext('2d').drawImage(video, clamp(u * w - s / 2, 0, w - s), clamp(v * h - t / 2, 0, h - t), s, t, 0, 0, 320, 230); c.className = u > .5 ? 'left' : ''; if (v < .3) c.classList.add('low'); pin.append(c); end('There is your photo, exactly where you asked for it.');
}
map.addEventListener('click', e => { const r = map.getBoundingClientRect(); mark(clamp((e.clientX - r.left) / r.width, .04, .96), clamp((e.clientY - r.top) / r.height, .06, .97)); });
$('.mark', omni).addEventListener('click', () => mark(.3 + Math.random() * .3, .35 + Math.random() * .35));

/* ---------- the apps, playing while you look at them ---------- */
const clips = $$('video[data-src]'), players = [];
function source() { for (const v of clips) { const n = 'assets/apps/' + v.dataset.src + (phone.matches && !('same' in v.dataset) ? '-s' : ''); if (v.getAttribute('src') === n + '.mp4') continue; v.poster = n + '.webp'; v.src = n + '.mp4'; } play(); }       // also when the window changes from wide to narrow
function play() { for (const p of players) p(); }
for (const film of $$('.film')) {
  const mine = $$('video', film), b = $('.pause', film), pair = film.matches('.pair'), near = new Set(); let stopped = calm.matches;
  const set = () => { b.textContent = stopped ? 'Play' : 'Pause'; film.classList.toggle('playing', near.size > 0 && !stopped); for (const v of mine) { const on = !stopped && (pair ? near.size : near.has(v)) && !(v === seen && !offs[2].checked) && !(v.parentNode === map && !offs[0].checked); if (on === !v.paused) continue; if (on) { if (pair && v !== mine[0]) v.currentTime = mine[0].currentTime; v.play().catch(() => {}); } else v.pause(); } };
  b.addEventListener('click', () => { stopped = !stopped; set(); }); players.push(set);
  if (pair) mine[0].addEventListener('seeked', () => { if (mine[0].currentTime < .1) for (const v of mine.slice(1)) v.currentTime = 0; });      // back in step at every turn
  const eye = new IntersectionObserver(l => { for (const e of l) near[e.isIntersecting ? 'add' : 'delete'](e.target); set(); }, { rootMargin: pair ? '-15% 0px' : '10% 0px' }); for (const v of film === omni ? [...mine, $('.lanes', omni), $('header', omni)] : mine) eye.observe(v);
}
source(); phone.addEventListener('change', source);

startPlan($('.plan'), calm.matches);
new IntersectionObserver(([e], o) => { if (e.isIntersecting) { o.disconnect(); startReach($('.walk'), calm.matches).catch(console.error); } }, { rootMargin: '80% 0px' }).observe($('.walk'));

/* ---------- projects on a true time axis ---------- */
function tracks() {
  const rows = $$('#tracks li'), t0 = Date.UTC(2024, 9, 1), t1 = Date.UTC(2027, 0, 1), day = 864e5;
  for (const li of rows) {
    let b = $('.bar', li); if (!b) { b = document.createElement('div'); b.className = 'bar'; b.setAttribute('aria-hidden', 'true'); b.innerHTML = '<i></i><span></span>'; li.append(b); }
    const a = Date.parse(li.dataset.from), z = Date.parse(li.dataset.to) + day, days = Math.round((z - a) / day);
    b.style.setProperty('--a', (a - t0) / (t1 - t0)); b.style.setProperty('--w', (z - a) / (t1 - t0));
    $('span', b).textContent = days < 14 ? days + (days > 1 ? ' days' : ' day') : days < 80 ? Math.round(days / 7) + ' weeks' : Math.round(days / 30.4) + ' months';
    b.classList.toggle('flip', (z - t0) / (t1 - t0) > .8);
  }
}
tracks();

/* ---------- the computer ---------- */
const screen = $('#screen'), sg = screen.getContext('2d'), raw = document.createElement('canvas'), power = $('#power'), uart = $('#uart');
let machine, booted = false, serial = '', count = 0;
function boot() {
  machine?.terminate(); serial = uart.textContent = ''; count = 0; booted = true; power.hidden = true;
  $('#wait').textContent = 'Click the screen and type, or press one of these.';
  machine = new Worker(new URL('machine.js', import.meta.url));
  machine.onerror = () => { power.hidden = false; $('#wait').textContent = 'Your browser refused to start the machine. The kernel is still in the repository.'; };
  machine.onmessage = ({ data: d }) => {
    if (d.frame) {                                    // doubled first and then scaled by the browser, so every letter keeps its shape at any size
      raw.width = d.w; raw.height = d.h; raw.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(d.frame), d.w, d.h), 0, 0);
      sg.imageSmoothingEnabled = false; sg.drawImage(raw, 0, 0, screen.width, screen.height);
    }
    if (d.text) { serial += d.text; const end = uart.scrollTop + uart.clientHeight > uart.scrollHeight - 20; uart.textContent = serial; if (end) uart.scrollTop = uart.scrollHeight; }
    if (d.count) {
      $('#count').textContent = Math.round(d.count / 1e6).toLocaleString('en') + ' million'; $('#fn').textContent = d.fn ?? 'waiting for the timer';
      $('#speed').textContent = d.halted ? 'stopped' : Math.round(d.mips) + ' million per second';
    }
    if (d.halted) { power.textContent = 'Boot it again'; power.hidden = false; $('#wait').textContent = 'That is what my crash screen looks like. Boot it again and carry on.'; }
  };
  new IntersectionObserver(([e]) => machine.postMessage(e.isIntersecting ? 'run' : 'pause')).observe(screen);
}
power.addEventListener('click', boot);
const send = s => { if (!booted || !power.hidden) boot(); machine.postMessage([...new TextEncoder().encode(s)]); };
const CODES = { Enter: '\r', Backspace: '\x7f', ArrowUp: '\x1b[A', ArrowDown: '\x1b[B', ArrowRight: '\x1b[C', ArrowLeft: '\x1b[D' };
let leave = false;                                    // Escape lets go of the keyboard, so Tab can move on
screen.addEventListener('keydown', e => {
  if (e.key === 'Escape') { leave = true; return; }
  if (e.metaKey || e.ctrlKey || e.altKey || !booted || leave) return;
  const s = CODES[e.key] ?? (e.key.length === 1 ? e.key : ''); if (s) { e.preventDefault(); send(s); }
});
screen.addEventListener('focus', () => leave = false);
screen.addEventListener('click', () => leave = false);
$('#keys').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.key) return send(CODES[b.dataset.key] ?? b.dataset.key);
  const k = b.dataset.type; send((k === 'snake' ? '' : 'q\x7f') + k + '\r');   // q ends a running game, the backspace removes it if there was none
  if (matchMedia('(hover: hover)').matches) screen.focus({ preventScroll: true });
});

file('kernel/kernel.json', 'json').then(k => $('#all').replaceChildren(...k.log.map(([t, m]) => { const li = document.createElement('li'), b = document.createElement('time'), c = document.createElement('span'); b.textContent = t; c.textContent = m; li.append(b, c); return li; }))).catch(() => {});

new ResizeObserver(() => { if (at.end) layout(); tracks(); wires(); where(); }).observe(document.body); new ResizeObserver(wires).observe($('header div', omni));
start().catch(e => { console.error(e); document.documentElement.classList.add('flat'); });
