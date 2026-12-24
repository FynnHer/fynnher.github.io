// How far could they have got? The real streets around Landau, and the shortest way to every corner of them.
// OpenStreetMap data (ODbL), packed by tools/build-streets.py. Test: node assets/reach.js
export function heapWalk(start, first, next, cost, time) {                    // Dijkstra with a binary heap, seconds into `time`
  time.fill(Infinity); time[start] = 0; const heap = [start], key = [0];
  while (heap.length) {
    const n = heap[0], t = key[0], ln = heap.pop(), lk = key.pop();
    if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (key[c + 1] < key[c]) c++; if (key[c] >= lk) break; heap[i] = heap[c]; key[i] = key[c]; i = c; } heap[i] = ln; key[i] = lk; }
    if (t > time[n]) continue;
    for (let k = first[n]; k < first[n + 1]; k++) {
      const m = next[k], u = Math.fround(t + cost[k]); if (u >= time[m]) continue; time[m] = u;
      let i = heap.push(m) - 1; key.push(u); while (i) { const p = (i - 1) >> 1; if (key[p] <= u) break; heap[i] = heap[p]; key[i] = key[p]; i = p; } heap[i] = m; key[i] = u;
    }
  }
}
export function links(count, a, b, len) {                                      // every street, stored at both of its ends
  const first = new Uint32Array(count + 1), next = new Uint32Array(a.length * 2), cost = new Float32Array(a.length * 2);
  for (const s of [a, b]) for (const n of s) first[n + 1]++;
  for (let i = 0; i < count; i++) first[i + 1] += first[i];
  const at = first.slice(); a.forEach((n, i) => { const m = b[i]; next[at[n]] = m; cost[at[n]++] = len[i]; next[at[m]] = n; cost[at[m]++] = len[i]; });
  return { first, next, cost };
}

const PLACES = [['Landau', 49.1983, 8.1123, 1], ['Nußdorf', 49.2238, 8.1091], ['Dammheim', 49.2198, 8.1504], ['Bornheim', 49.2225, 8.1637], ['Queichheim', 49.196, 8.1359], ['Mörlheim', 49.1907, 8.1638], ['Offenbach', 49.196, 8.1928], ['Impflingen', 49.1622, 8.1148], ['Insheim', 49.1571, 8.1481], ['Mörzheim', 49.1674, 8.0754], ['Wollmesheim', 49.1795, 8.0788], ['Arzheim', 49.1934, 8.0679], ['Godramstein', 49.2117, 8.0789], ['Essingen', 49.2346, 8.1751], ['Walsheim', 49.2355, 8.1248], ['Knöringen', 49.2372, 8.1447], ['Siebeldingen', 49.2099, 8.0507], ['Böchingen', 49.2373, 8.0914]];
const PACE = 4.5 / 3.6, STEPS = 14, START = [49.1979, 8.1263];                 // metres per second; the pin starts at the railway station

async function streets() {
  const r = await fetch(new URL('apps/streets.bin', import.meta.url)); if (!r.ok) throw Error('streets');
  const raw = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), size = new DataView(raw).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, size))); let o = 4 + size;
  const read = n => { const u = new Uint8Array(raw, o, n * 2), v = new Int16Array(n); o += n * 2; let s = 0; for (let i = 0; i < n; i++) v[i] = s += u[i] | u[i + n] << 8; return v; };
  const x = read(h.nodes), y = read(h.nodes), a = read(h.edges), b = read(h.edges).map((d, i) => d + a[i]), ax = read(h.points), ay = read(h.points), kind = new Uint8Array(raw, o, h.edges), len = Float32Array.from(a, (n, i) => Math.hypot(x[n] - x[b[i]], y[n] - y[b[i]]));
  return { h, x, y, a, b, ax, ay, kind, len, ...links(h.nodes, a, b, len) };
}

export async function startReach(root, calm) {
  const $ = s => root.querySelector(s), canvas = $('canvas'), g = canvas.getContext('2d'), slider = $('input'), base = document.createElement('canvas'), m = await streets(), { h, x, y, a, b, kind, len } = m;
  const time = new Float32Array(h.nodes), world = (lat, lon) => [(lon - h.west) * h.kx, (h.north - lat) * h.ky]; let W, H, dpr, s, ox, oy, pin = 0, minutes = 0, asked = 0;
  const nearest = (px, py) => { let best = 0, d = Infinity; for (let i = 0; i < h.nodes; i++) { const e = (x[i] - px) ** 2 + (y[i] - py) ** 2; if (e < d) { d = e; best = i; } } return best; };
  const put = n => { pin = n; heapWalk(n, m.first, m.next, m.cost, time); };

  function map() {                                                              // everything that does not move
    const c = base.getContext('2d'), X = v => v * s + ox, Y = v => v * s + oy, look = ['#c9e2bb', '#dcdfe1', '#d3d8dd', '#e4eccb', '#9fd0ee'], line = { 5: ['#9fd0ee', 1.5], 6: ['#8b9197', 1.2], 7: ['#c2c8cd', 5] };
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = '#f0f3ed'; c.fillRect(0, 0, W, H); c.lineJoin = c.lineCap = 'round'; let o = 0;
    for (const [k, n] of h.areas) { c.beginPath(); for (let i = 0; i < n; i++) c.lineTo(X(m.ax[o + i]), Y(m.ay[o + i])); o += n; if (line[k]) { [c.strokeStyle, c.lineWidth] = line[k]; c.stroke(); } else { c.fillStyle = look[k]; c.fill(); } }
    for (const k of [0, 1, 2]) { c.beginPath(); for (let i = 0; i < a.length; i++) if (kind[i] === k) { c.moveTo(X(x[a[i]]), Y(y[a[i]])); c.lineTo(X(x[b[i]]), Y(y[b[i]])); } c.strokeStyle = ['#c3c9c4', '#b4bbc0', '#a2aab1'][k]; c.lineWidth = [.7, .9, 1.7][k]; c.stroke(); }
  }
  function size() {
    W = canvas.clientWidth; H = canvas.clientHeight; if (!W) return; dpr = Math.min(devicePixelRatio || 1, 2); const wide = W > 860, [px, py] = world(...START), cx = W * (wide ? .67 : .5), cy = H * .5;
    s = Math.max(cx / px, (W - cx) / (h.wide - px), cy / py, (H - cy) / (h.high - py), wide ? 0 : .056); ox = cx - px * s; oy = cy - py * s;
    for (const c of [canvas, base]) { c.width = W * dpr; c.height = H * dpr; } map(); draw();
  }
  function draw() {
    asked = 0; const T = minutes * 60 * PACE, X = i => x[i] * s + ox, Y = i => y[i] * s + oy; g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(base, 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.lineCap = g.lineJoin = 'round';
    const paths = Array.from({ length: STEPS }, () => new Path2D()), all = new Path2D(); let sum = 0;
    for (let i = 0; i < a.length; i++) {
      let p = a[i], q = b[i]; if (time[p] > time[q]) [p, q] = [q, p]; if (time[p] >= T) continue;
      const part = Math.min(1, (T - time[p]) / len[i]), x0 = X(p), y0 = Y(p), x1 = x0 + (X(q) - x0) * part, y1 = y0 + (Y(q) - y0) * part, path = paths[Math.min(STEPS - 1, time[p] / T * STEPS | 0)]; sum += len[i] * part;
      path.moveTo(x0, y0); path.lineTo(x1, y1); all.moveTo(x0, y0); all.lineTo(x1, y1);
    }
    g.strokeStyle = 'rgba(255, 90, 0, .15)'; g.lineWidth = 15; g.stroke(all);
    paths.forEach((p, i) => { const f = i / (STEPS - 1), c = f < .55 ? [200 + 55 * f / .55, 69 * f / .55, 50 * (1 - f / .55)] : [255, 69 + 96 * (f - .55) / .45, 0]; g.strokeStyle = `rgb(${c.map(Math.round)})`; g.lineWidth = 3 - 1.5 * f; g.stroke(p); });
    g.font = '500 13px Fira, sans-serif'; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = 'rgba(255, 255, 255, .85)'; g.fillStyle = '#191b1f';
    for (const [name, lat, lon, big] of PLACES) { const [u, v] = world(lat, lon); g.font = `500 ${big ? 19 : 13}px Fira, sans-serif`; g.strokeText(name, u * s + ox, v * s + oy); g.fillText(name, u * s + ox, v * s + oy); }
    const px = X(pin), py = Y(pin), r = T * s;
    g.setLineDash([9, 8]); g.lineWidth = 2.5; g.strokeStyle = '#191b1f'; g.beginPath(); g.arc(px, py, r, 0, 7); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#191b1f'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(px, py - 27, 14, Math.PI * .85, Math.PI * .15); g.quadraticCurveTo(px + 9, py - 14, px, py); g.quadraticCurveTo(px - 9, py - 14, px - 14 * Math.cos(Math.PI * .15), py - 27 + 14 * Math.sin(Math.PI * .15)); g.closePath(); g.stroke(); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(px, py - 27, 5, 0, 7); g.fill();
    $('.far').textContent = (T / 1000).toFixed(1) + ' km'; $('.sum').textContent = Math.round(sum / 1000) + ' km'; $('.ago').textContent = Math.round(minutes) + ' minutes ago';
  }
  const again = () => { asked ||= requestAnimationFrame(draw); };
  const set = v => { minutes = v; slider.value = v; again(); };
  let grown = false; slider.addEventListener('input', () => { grown = true; set(+slider.value); });
  const steer = e => { if (e.type === 'pointermove' && !e.buttons) return; grown = true; const r = canvas.getBoundingClientRect(); put(nearest((e.clientX - r.left - ox) / s, (e.clientY - r.top - oy) / s)); if (minutes < 5) minutes = +slider.value; again(); };
  canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') { canvas.setPointerCapture(e.pointerId); steer(e); } }); canvas.addEventListener('pointermove', steer); canvas.addEventListener('click', steer);      // a finger that only scrolls past moves nothing
  canvas.addEventListener('keydown', e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); grown = true; const from = pin; for (let k = 1; pin === from && k < 12; k++) put(nearest(x[from] + d[0] * 160 * k, y[from] + d[1] * 160 * k)); again(); });
  put(nearest(...world(...START))); const goal = +slider.value; if (calm) minutes = goal; size(); new ResizeObserver(size).observe(canvas); document.fonts.ready.then(again);
  if (!calm) new IntersectionObserver(([e], o) => { if (!e.isIntersecting) return; o.disconnect(); let t0; const grow = t => { t0 ??= t; const k = Math.min(1, (t - t0) / 3200); if (grown) { if (minutes < 5) set(goal); return; } set(goal * (1 - (1 - k) ** 2)); if (k < 1) requestAnimationFrame(grow); }; requestAnimationFrame(grow); }, { threshold: .35 }).observe(canvas);
  root.classList.add('live');
}

if (typeof process !== 'undefined' && process.argv?.[1]?.endsWith('reach.js')) {      // compare with the slow and obvious way
  const n = 60, a = [], b = [], len = []; let r = 7; const rnd = k => (r = r * 16807 % 2147483647) % k;
  for (let i = 1; i < n; i++) { a.push(rnd(i)); b.push(i); len.push(Math.fround(1 + rnd(500) / 7)); } for (let i = 0; i < 80; i++) { const p = rnd(n), q = rnd(n); if (p !== q) { a.push(p); b.push(q); len.push(Math.fround(1 + rnd(500) / 7)); } }
  const g = links(n, a, b, len), got = new Float32Array(n), want = new Float32Array(n).fill(Infinity); want[3] = 0;
  for (let k = 0; k < n; k++) for (let i = 0; i < a.length; i++) { want[b[i]] = Math.min(want[b[i]], want[a[i]] + len[i]); want[a[i]] = Math.min(want[a[i]], want[b[i]] + len[i]); }
  heapWalk(3, g.first, g.next, g.cost, got); if (got.some((t, i) => !(Math.abs(t - want[i]) < .01))) throw Error('shortest ways are wrong'); console.log('shortest ways ok');
}
