// Runs the kernel. Its own thread, so millions of instructions do not get in the way of scrolling.
const RAM = 0x40000000, ENTRY = 0x41000000;
let m, syms, running = true, halted = false, timer, tail = '';
const early = [];                                      // typed before the machine was ready
let clock = 0, last = 0, busy = 0, lastBusy = 0, lastCount = 0, mips = 200, shownAt = 0;

async function start() {
  const get = async n => { const r = await fetch(new URL('kernel/' + n, self.location)); if (!r.ok) throw Error(n); return r; };
  const [wasm, image, meta] = await Promise.all([get('a64.wasm').then(r => r.arrayBuffer()), get('kernel.bin').then(r => r.arrayBuffer()), get('kernel.json').then(r => r.json())]);
  m = (await WebAssembly.instantiate(wasm, {})).instance.exports; syms = meta.symbols;
  m.reset(ENTRY);
  const mem = new Uint8Array(m.memory.buffer), v = new DataView(image), base = m.ram_ptr();
  for (let o = 0; o < image.byteLength;) { const at = v.getUint32(o, true), n = v.getUint32(o + 4, true); mem.set(new Uint8Array(image, o + 8, n), base + at - RAM); o += 8 + n; }
  early.forEach(b => m.uart_push(b));
  last = performance.now(); loop();
}
function name(pc) { let i = 0, j = syms.length; const a = pc - ENTRY; while (i < j) { const k = i + j >> 1; syms[k][0] <= a ? i = k + 1 : j = k; } return i ? syms[i - 1][1] : '?'; }

// The machine's clock follows real time while it runs. When every process sleeps, so does this thread.
function tick() { const t = performance.now(); clock += Math.min(t - last, 100); last = t; m.set_clock(clock * 1000, mips); return t; }

function loop() {
  clearTimeout(timer);
  if (!running || halted) return;
  const from = tick(); let t = from, fn = 0;
  do { m.run(200000); if (!m.is_waiting()) fn = m.get_pc(); t = tick(); } while (t < from + 12 && !m.is_waiting() && !m.is_halted());
  busy += t - from;
  const n = m.uart_take(), text = n ? new TextDecoder().decode(new Uint8Array(m.memory.buffer, m.uart_ptr(), n)) : '';
  tail = (tail + text).slice(-400);
  halted = !!m.is_halted() || tail.includes('System Halted');
  if (t - shownAt > 30 || halted) { shownAt = t; show(text, fn); } else if (text) postMessage({ text });
  timer = setTimeout(loop, m.is_waiting() ? 2 : 0);
}

function show(text, pc) {
  const [at, w, h] = new Uint32Array(m.memory.buffer, m.fb_ptr(), 3), count = m.get_count(), out = { text, count, halted }, pass = [];
  if (pc) out.fn = name(pc);
  if (busy - lastBusy > 200) { mips = Math.max(20, (count - lastCount) / (busy - lastBusy) / 1000); lastBusy = busy; lastCount = count; }
  out.mips = mips;
  if (w) {
    const src = new Uint32Array(m.memory.buffer, m.ram_ptr() + at, w * h), px = new Uint32Array(w * h);
    for (let i = 0; i < px.length; i++) { const p = src[i]; px[i] = 0xff000000 | (p & 255) << 16 | p & 0xff00 | p >> 16 & 255; }   // XRGB to canvas order
    out.frame = px.buffer; out.w = w; out.h = h; pass.push(px.buffer);
  }
  postMessage(out, pass);
}

onmessage = ({ data }) => {
  if (Array.isArray(data)) { if (!m) { early.push(...data); return; } data.forEach(b => m.uart_push(b)); loop(); return; }
  const go = data === 'run';
  if (go && !running) { running = true; last = performance.now(); if (m) loop(); } else if (!go) running = false;
};
start();
