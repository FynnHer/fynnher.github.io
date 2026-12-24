/* A small AArch64 machine, just enough of QEMU's `virt` board to run Craybond OS.
 *
 * Integer A64 instructions, EL0/EL1, exceptions, a real 4 KB-granule page walk with a TLB,
 * PL011 UART, GICv2 (EL1 physical timer = 30, UART = 33), fw_cfg with ramfb, an empty PCI bus
 * and one virtio-mmio slot that says it is a disk. No floating point, no SIMD, one core.
 *
 * Built to WebAssembly by build-kernel.sh; the same file compiles natively for the test.
 */
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef unsigned long long u64;
typedef signed char i8; typedef short i16; typedef int i32; typedef long long i64;
#ifdef __wasm__
#define API(n) __attribute__((export_name(#n)))
#else
#define API(n)
#endif

#define RAM_BASE 0x40000000ull
#define RAM_SIZE (64u << 20)
static u8 ram[RAM_SIZE] __attribute__((aligned(16)));

static u64 X[33], SP[2], PC, ELR, SPSR, VBAR, ESR, FAR_, TTBR0, TTBR1, TCR, MAIR, SCTLR, TPIDR[3];
static u32 N, Z, C, V, EL, SPSEL, DAIF, halted;      /* DAIF kept as PSTATE bits 9..6 */
static u64 icount;
static u64 cval; static u32 cctl; static u32 gic_on, gicc_on, gic_en[2], gic_active;  /* gic_active: id between IAR and EOI, 0 = none */
static u8 rx_buf[256]; static u32 rx_head, rx_tail, uart_imsc, uart_ris;           /* uart_ris: bit 4 RX, bit 6 RX timeout */
static u32 fw_sel, fw_off, fb[4];                    /* fb: address (offset in ram), w, h, stride */
static u8 uart_buf[1 << 16]; static u32 uart_len;
static u8 fwdir[4 + 64];

#define FREQ 62500000ull
/* The counter: a base plus work done since. Alone it pretends 125 MIPS, so test runs repeat exactly.
 * With set_clock the page ties it to real time, and wfi hands control back instead of skipping ahead. */
static u64 clk_base, clk_icount; static u32 clk_rate = 1 << 15, clk_wall, waiting;
#define TICKS (clk_base + ((icount - clk_icount) * clk_rate >> 16))

/* ---- memory ---- */
#define TLBN 1024
static u64 tlb_va[TLBN], tlb_pa[TLBN];
static u64 fetch_page;                               /* page the decoded-instruction pointer belongs to */
static void tlb_flush(void) { fetch_page = ~0ull; for (u32 i = 0; i < TLBN; i++) tlb_va[i] = ~0ull; }

static void exception(u32 off, u64 esr, u64 far, u64 ret);
static u32 aborted;

static u64 rd_ram(u64 pa) { return pa - RAM_BASE < RAM_SIZE - 8 ? *(u64 *)(ram + (pa - RAM_BASE)) : 0; }

static int walk(u64 va, u64 *pa) {
    if (!(SCTLR & 1)) { *pa = va & ~0xfffull; return 1; }
    u64 t = (va >> 55) & 1 ? TTBR1 : TTBR0; t &= 0xfffffffff000ull;
    for (int lvl = 0; lvl < 4; lvl++) {
        int sh = 39 - 9 * lvl;
        u64 d = rd_ram(t + ((va >> sh) & 511) * 8);
        if (!(d & 1)) return 0;
        if (lvl == 3 || !(d & 2)) {
            if (lvl == 0 || (lvl == 3 && !(d & 2))) return 0;
            u64 m = (1ull << sh) - 1;
            *pa = ((d & 0xfffffffff000ull & ~m) | (va & m)) & ~0xfffull; return 1;
        }
        t = d & 0xfffffffff000ull;
    }
    return 0;
}
static inline u64 xlate(u64 va, int fetch) {
    u64 p = va >> 12; u32 i = p & (TLBN - 1);
    if (__builtin_expect(tlb_va[i] == p, 1)) return tlb_pa[i] | (va & 0xfff);
    u64 pa;
    if (!walk(va, &pa)) {
        aborted = 1;
        u64 ec = fetch ? (EL ? 0x21 : 0x20) : (EL ? 0x25 : 0x24);
        exception(0, (ec << 26) | (1 << 25) | 4, va, PC);
        return 0;
    }
    tlb_va[i] = p; tlb_pa[i] = pa;
    return pa | (va & 0xfff);
}

static u32 bsw32(u32 v) { return __builtin_bswap32(v); }
static void fw_dma(u64 at) {
    u8 *a = ram + (at - RAM_BASE);
    if (at - RAM_BASE >= RAM_SIZE - 16) return;
    u32 ctl = bsw32(*(u32 *)a), len = bsw32(*(u32 *)(a + 4)); u64 dst = __builtin_bswap64(*(u64 *)(a + 8)) - RAM_BASE;
    if (ctl & 8) { fw_sel = ctl >> 16; fw_off = 0; }
    if (dst < RAM_SIZE && len <= RAM_SIZE - dst) {
        if (ctl & 2) for (u32 i = 0; i < len; i++, fw_off++)
            ram[dst + i] = fw_sel == 0x19 && fw_off < sizeof fwdir ? fwdir[fw_off] : 0;
        if ((ctl & 16) && fw_sel == 0x20 && len >= 28) {
            u32 *c = (u32 *)(ram + dst);
            u64 addr = __builtin_bswap64(*(u64 *)c) - RAM_BASE; u32 w = bsw32(c[4]), h = bsw32(c[5]), s = bsw32(c[6]);
            if (addr < RAM_SIZE && (u64)s * h <= RAM_SIZE - addr) { fb[0] = (u32)addr; fb[1] = w; fb[2] = h; fb[3] = s; }
        }
    }
    *(u32 *)a = 0;
}
static u32 gic_pending(void) {                                   /* highest priority first; 1023 = nothing */
    if (cctl == 1 && TICKS >= cval && gic_en[0] >> 30 & 1) return 30;
    if ((uart_ris & uart_imsc) && gic_en[1] >> 1 & 1) return 33;  /* SPI 1 */
    return 1023;
}
static u64 io_read(u64 pa) {
    if (pa >> 28 == 0x401) return ~0ull;                         /* PCI config space: nobody home */
    switch (pa) {
    case 0x09000000: {                                           /* UARTDR: pop */
        if (rx_head == rx_tail) return 0;
        u8 c = rx_buf[rx_tail++ & 255]; if (rx_head == rx_tail) uart_ris = 0; return c; }
    case 0x09000018: return 0x80 | (rx_head == rx_tail ? 0x10 : 0) | (rx_head - rx_tail == 256 ? 0x40 : 0); /* TXFE, RXFE, RXFF */
    case 0x09000038: return uart_imsc;
    case 0x0900003C: return uart_ris;
    case 0x09000040: return uart_ris & uart_imsc;
    case 0x09020000: return 0x554D4551;                          /* "QEMU" */
    case 0x08010000: return gicc_on;
    case 0x0801000C: { u32 id = gic_active ? 1023 : gic_pending(); if (id != 1023) gic_active = id; return id; }
    case 0x08000100: return gic_en[0];
    case 0x08000104: return gic_en[1];
    case 0x0a003e00: return 0x74726976;                          /* "virt" */
    case 0x0a003e08: return 2;                                   /* block device */
    }
    return 0;
}
static void io_write(u64 pa, u64 v) {
    switch (pa) {
    case 0x09000000: if (uart_len < sizeof uart_buf) uart_buf[uart_len++] = (u8)v; break;
    case 0x09020010: fw_dma(__builtin_bswap64(v)); break;
    case 0x08000000: gic_on = v & 1; break;
    case 0x08000100: gic_en[0] |= (u32)v; break;
    case 0x08000104: gic_en[1] |= (u32)v; break;
    case 0x08000180: gic_en[0] &= ~(u32)v; break;
    case 0x08000184: gic_en[1] &= ~(u32)v; break;
    case 0x08010010: if ((v & 0x3ff) == gic_active) gic_active = 0; break;   /* EOI */
    case 0x09000038: uart_imsc = (u32)v; break;
    case 0x09000044: uart_ris &= ~(u32)v; break;
    case 0x08010000: gicc_on = v & 1; break;
    }
}
static inline u64 load(u64 va, u32 sz) {                         /* sz: log2 bytes */
    u32 n = 1u << sz;
    if (__builtin_expect((va & 0xfff) + n > 4096, 0)) { u64 r = 0; for (u32 i = 0; i < n && !aborted; i++) { u64 p = xlate(va + i, 0); if (!aborted) r |= (u64)(p - RAM_BASE < RAM_SIZE ? ram[p - RAM_BASE] : 0) << (8 * i); } return r; }
    u64 pa = xlate(va, 0); if (__builtin_expect(aborted, 0)) return 0;
    u64 o = pa - RAM_BASE;
    if (__builtin_expect(o < RAM_SIZE, 1)) switch (sz) { case 0: return ram[o]; case 1: return *(u16 *)(ram + o); case 2: return *(u32 *)(ram + o); default: return *(u64 *)(ram + o); }
    u64 v = io_read(pa); return sz == 3 ? v : v & ((1ull << (8 * n)) - 1);
}
static inline void store(u64 va, u64 v, u32 sz) {
    u32 n = 1u << sz;
    if (__builtin_expect((va & 0xfff) + n > 4096, 0)) { for (u32 i = 0; i < n && !aborted; i++) { u64 p = xlate(va + i, 0); if (!aborted && p - RAM_BASE < RAM_SIZE) ram[p - RAM_BASE] = (u8)(v >> (8 * i)); } return; }
    u64 pa = xlate(va, 0); if (__builtin_expect(aborted, 0)) return;
    u64 o = pa - RAM_BASE;
    if (__builtin_expect(o < RAM_SIZE, 1)) switch (sz) { case 0: ram[o] = (u8)v; return; case 1: *(u16 *)(ram + o) = (u16)v; return; case 2: *(u32 *)(ram + o) = (u32)v; return; default: *(u64 *)(ram + o) = v; return; }
    io_write(pa, v);
}

/* ---- exceptions ---- */
/* X[31] is held at zero; X[32] is the current stack pointer, SP[] holds the banked ones. */
static void bank(u32 sel) { SP[SPSEL] = X[32]; SPSEL = sel; X[32] = SP[sel]; }
static u32 pstate(void) { return N << 31 | Z << 30 | C << 29 | V << 28 | DAIF | EL << 2 | (EL ? SPSEL : 0); }
static void set_pstate(u32 s) { N = s >> 31; Z = s >> 30 & 1; C = s >> 29 & 1; V = s >> 28 & 1; DAIF = s & 0x3c0; EL = s >> 2 & 1; bank(EL ? s & 1 : 0); }
static void exception(u32 kind, u64 esr, u64 far, u64 ret) {     /* kind: 0 sync, 0x80 irq */
    u32 base = EL ? (SPSEL ? 0x200 : 0) : 0x400;
    SPSR = pstate(); ELR = ret; if (!kind) { ESR = esr; FAR_ = far; }
    EL = 1; bank(1); DAIF = 0x3c0; PC = VBAR + base + kind;
}

/* ---- helpers ---- */
#define SPREG X[32]
#define RS(r) ((r) == 31 ? SPREG : X[r])                         /* 31 means SP */
#define RZ(r) (X[r])
#define WZ(r, v) do { u32 r_ = (r); if (r_ != 31) X[r_] = (v); } while (0)
#define WS(r, v) do { u32 r_ = (r); if (r_ == 31) SPREG = (v); else X[r_] = (v); } while (0)
static inline i64 sx(u64 v, u32 b) { return (i64)(v << (64 - b)) >> (64 - b); }
static inline u64 addc(u64 a, u64 b, u32 c, u32 sf, u32 s) {
    if (sf) { u64 r = a + b + c; if (s) { N = r >> 63; Z = r == 0; C = c ? r <= a : r < a; V = (~(a ^ b) & (a ^ r)) >> 63; } return r; }
    u32 x = (u32)a, y = (u32)b, r = x + y + c; if (s) { N = r >> 31; Z = r == 0; C = c ? r <= x : r < x; V = (~(x ^ y) & (x ^ r)) >> 31; } return r;
}
static inline u64 shift(u64 v, u32 t, u32 n, u32 sf) {
    if (sf) { n &= 63; switch (t) { case 0: return v << n; case 1: return v >> n; case 2: return (u64)((i64)v >> n); default: return n ? v >> n | v << (64 - n) : v; } }
    u32 w = (u32)v; n &= 31; switch (t) { case 0: return w << n; case 1: return w >> n; case 2: return (u32)((i32)w >> n); default: return n ? w >> n | w << (32 - n) : w; }
}
static inline int cond(u32 c) {
    int r; switch (c >> 1) { case 0: r = Z; break; case 1: r = C; break; case 2: r = N; break; case 3: r = V; break; case 4: r = C && !Z; break; case 5: r = N == V; break; case 6: r = N == V && !Z; break; default: return 1; }
    return c & 1 ? !r : r;
}
static u64 umulh(u64 a, u64 b) {                                 /* no 128-bit integers in wasm; volatile stops LLVM spotting the pattern and calling __multi3 */
    volatile u64 lo = (u64)(u32)a * (u32)b; u64 al = (u32)a, ah = a >> 32, bl = (u32)b, bh = b >> 32, m = ah * bl + (lo >> 32), m2 = al * bh + (u32)m;
    return ah * bh + (m >> 32) + (m2 >> 32);
}
static u64 ext(u64 v, u32 opt, u32 sh) {
    switch (opt) { case 0: v = (u8)v; break; case 1: v = (u16)v; break; case 2: v = (u32)v; break; case 4: v = (u64)(i64)(i8)v; break; case 5: v = (u64)(i64)(i16)v; break; case 6: v = (u64)(i64)(i32)v; break; }
    return v << sh;
}
static void bitmask(u32 nn, u32 immr, u32 imms, u64 *w, u64 *t) {
    int len = 31 - __builtin_clz((nn << 6 | (~imms & 63)) | 0); u32 e = 1u << len, l = e - 1, S = imms & l, R = immr & l, d = (S - R) & l;
    u64 wel = S == 63 ? ~0ull : (1ull << (S + 1)) - 1, tel = d == 63 ? ~0ull : (1ull << (d + 1)) - 1, em = e == 64 ? ~0ull : (1ull << e) - 1;
    if (R) wel = (wel >> R | wel << (e - R)) & em;
    for (u32 i = e; i < 64; i *= 2) { wel |= wel << i; tel |= tel << i; }
    *w = wel; *t = tel;
}
static u64 sys_read(u32 k) {
    switch (k) {
    case 0xda11: return DAIF; case 0xc210: return SPSEL; case 0xc212: return EL << 2; case 0xc200: return SPSR; case 0xc201: return ELR; case 0xc208: return SPSEL ? SP[0] : X[32];
    case 0xc080: return SCTLR; case 0xc100: return TTBR0; case 0xc101: return TTBR1; case 0xc102: return TCR; case 0xc290: return ESR; case 0xc300: return FAR_;
    case 0xc510: return MAIR; case 0xc600: return VBAR; case 0xdf00: return FREQ; case 0xdf01: return TICKS; case 0xdf11: return cctl | (TICKS >= cval) << 2; case 0xdf12: return cval;
    case 0xdf10: return (u32)(cval - TICKS); case 0xc005: return 0x80000000; case 0xc000: return 0x410fd083; case 0xda10: return (u64)(N << 31 | Z << 30 | C << 29 | V << 28);
    }
    return 0;
}
static void sys_write(u32 k, u64 v) {
    switch (k) {
    case 0xda11: DAIF = v & 0x3c0; break; case 0xc200: SPSR = v; break; case 0xc201: ELR = v; break; case 0xc208: if (SPSEL) SP[0] = v; else X[32] = v; break;
    case 0xc080: SCTLR = v; tlb_flush(); break; case 0xc100: TTBR0 = v; tlb_flush(); break; case 0xc101: TTBR1 = v; tlb_flush(); break; case 0xc102: TCR = v; tlb_flush(); break;
    case 0xc290: ESR = v; break; case 0xc300: FAR_ = v; break; case 0xc510: MAIR = v; break; case 0xc600: VBAR = v; break;
    case 0xdf10: cval = TICKS + (u64)(i64)(i32)v; break; case 0xdf11: cctl = v & 3; break; case 0xdf12: cval = v; break;
    case 0xda10: N = v >> 31 & 1; Z = v >> 30 & 1; C = v >> 29 & 1; V = v >> 28 & 1; break;
    }
}
static void undef(void) { exception(0, 0x02000000, 0, PC); aborted = 1; }

/* ---- decoded-instruction cache for the first 64 KB of the kernel image, dropped by `ic iallu` ---- */
#define TEXT 0x41000000ull
#define DECN 16384
typedef struct { u8 k, d, n, m; u32 aux; u64 imm; } Dec;
static Dec dec[DECN];
static void decoded_flush(void) { for (u32 i = 0; i < DECN; i++) dec[i].k = 0; }

/* ---- one instruction; PC is advanced by the caller unless changed ---- */
static inline void step(void) {
    u64 pa = xlate(PC, 1); if (__builtin_expect(aborted, 0)) return;
    if (__builtin_expect(pa - RAM_BASE >= RAM_SIZE, 0)) { undef(); return; }
    u32 op = *(u32 *)(ram + (pa - RAM_BASE)); u64 next = PC + 4;
    u32 rd = op & 31, rn = op >> 5 & 31, rm = op >> 16 & 31, sf = op >> 31;
#define MASK(v) (sf ? (u64)(v) : (u64)(u32)(v))
    switch (op >> 25 & 15) {
    case 8: case 9:                                              /* data processing, immediate */
        switch (op >> 23 & 7) {
        case 0: case 1: { u64 imm = (u64)(sx(op >> 5 & 0x7ffff, 19) << 2 | (op >> 29 & 3)); WZ(rd, sf ? (PC & ~0xfffull) + (imm << 12) : PC + imm); break; }
        case 2: case 3: { u64 imm = (u64)(op >> 10 & 0xfff) << (op >> 22 & 1 ? 12 : 0); u32 sub = op >> 30 & 1, s = op >> 29 & 1;
            u64 r = addc(RS(rn), sub ? ~imm : imm, sub, sf, s); if (s) WZ(rd, r); else WS(rd, r); break; }
        case 4: { u64 w, t; bitmask(op >> 22 & 1, op >> 16 & 63, op >> 10 & 63, &w, &t); u64 a = RZ(rn), r; u32 o = op >> 29 & 3;
            r = MASK(o == 0 || o == 3 ? a & w : o == 1 ? a | w : a ^ w); if (o == 3) { N = r >> (sf ? 63 : 31); Z = r == 0; C = V = 0; WZ(rd, r); } else WS(rd, r); break; }
        case 5: { u32 h = (op >> 21 & 3) * 16; u64 imm = (u64)(op >> 5 & 0xffff) << h; u32 o = op >> 29 & 3;
            WZ(rd, MASK(o == 0 ? ~imm : o == 2 ? imm : (X[rd] & ~(0xffffull << h)) | imm)); break; }
        case 6: { u32 R = op >> 16 & 63, S = op >> 10 & 63, o = op >> 29 & 3; u64 w, t, src = RZ(rn), dst = o == 1 ? X[rd] : 0; bitmask(op >> 22 & 1, R, S, &w, &t);
            u64 bot = (dst & ~w) | ((sf ? shift(src, 3, R, 1) : shift(src, 3, R, 0) | shift(src, 3, R, 0) << 32) & w);
            u64 top = o == 0 ? (src >> S & 1 ? ~0ull : 0) : dst; WZ(rd, MASK((top & ~t) | (bot & t))); break; }
        default: { u32 l = op >> 10 & 63; u64 hi = RZ(rn), lo = RZ(rm);  /* extr */
            WZ(rd, sf ? (l ? lo >> l | hi << (64 - l) : lo) : (u32)(((hi << 32 | (u32)lo)) >> l)); }
        }
        break;
    case 10: case 11:                                            /* branches, system */
        if ((op & 0x7c000000) == 0x14000000) { i64 o = sx(op & 0x3ffffff, 26) << 2; if (sf) X[30] = next; else if (!o && (DAIF & 0x80 || !(cctl & 1))) halted = 1; next = PC + (u64)o; }
        else if ((op & 0x7e000000) == 0x34000000) { u64 v = MASK(X[rd]); if ((v != 0) == (op >> 24 & 1)) next = PC + (u64)(sx(op >> 5 & 0x7ffff, 19) << 2); }
        else if ((op & 0x7e000000) == 0x36000000) { u32 b = (op >> 19 & 31) | sf << 5; if ((X[rd] >> b & 1) == (op >> 24 & 1)) next = PC + (u64)(sx(op >> 5 & 0x3fff, 14) << 2); }
        else if ((op & 0xff000010) == 0x54000000) { if (cond(op & 15)) next = PC + (u64)(sx(op >> 5 & 0x7ffff, 19) << 2); }
        else if ((op & 0xfe000000) == 0xd6000000) { u32 o = op >> 21 & 15; if (o == 4) { next = ELR; set_pstate((u32)SPSR); } else { u64 t = RZ(rn); if (o == 1) X[30] = next; next = t; } }
        else if ((op & 0xffe0001f) == 0xd4000001) { exception(0, 0x56000000 | (op >> 5 & 0xffff), 0, next); return; }
        else if ((op & 0xffc00000) == 0xd5000000) {
            u32 k = op >> 5 & 0x7fff, L = op >> 21 & 1;          /* op0:1 op1:3 CRn:4 CRm:4 op2:3 */
            if (op >> 20 & 1) { k |= 0x8000; if (L) WZ(rd, sys_read(k)); else sys_write(k, RZ(rd)); }
            else if ((op & 0xfff8f01f) == 0xd500401f) { u32 o = (op >> 13 & 0x38) | (op >> 5 & 7), m = (op >> 8 & 15) << 6; if (o == 0x1e) DAIF |= m; else if (o == 0x1f) DAIF &= ~m; else if (o == 5) bank(m >> 6 & 1); }
            else if ((op & 0xfff8f000) == 0xd5088000) tlb_flush();
            else if ((op & 0xfffff000) == 0xd5087000) decoded_flush();   /* ic ... */
            else if (op == 0xd503207f || op == 0xd503205f) { if (!(cctl & 1)) halted = 1; else if (!(uart_ris & uart_imsc) && TICKS < cval) { if (clk_wall) waiting = 1; else { clk_base = cval; clk_icount = icount; } } }
        }
        else { undef(); return; }
        break;
    case 4: case 6: case 12: case 14: {                          /* loads and stores */
        u32 sz = op >> 30;
        if ((op & 0x3a000000) == 0x28000000) {                   /* pairs */
            u32 L = op >> 22 & 1, m = op >> 23 & 3, s = sf ? 3 : 2, r2 = op >> 10 & 31; i64 o = sx(op >> 15 & 0x7f, 7) << s; u64 b = RS(rn), a = m == 1 ? b : b + (u64)o;
            if (L) { u64 p = load(a, s); if (aborted) return; u64 q = load(a + (1u << s), s); if (aborted) return; if (op >> 30 == 1) { p = (u64)(i64)(i32)p; q = (u64)(i64)(i32)q; } WZ(rd, p); WZ(r2, q); }
            else { store(a, X[rd], s); if (aborted) return; store(a + (1u << s), X[r2], s); if (aborted) return; }
            if (m & 1) WS(rn, b + (u64)o);
        } else if ((op & 0x3b000000) == 0x18000000) {            /* literal */
            u64 a = PC + (u64)(sx(op >> 5 & 0x7ffff, 19) << 2), v = load(a, sz == 1 ? 3 : 2); if (aborted) return; WZ(rd, sz == 2 ? (u64)(i64)(i32)v : v);
        } else if ((op & 0x3a000000) == 0x38000000) {
            u32 o = op >> 22 & 3; u64 b = RS(rn), a, wb = 0; int w = 0;
            if (op >> 24 & 1) a = b + ((u64)(op >> 10 & 0xfff) << sz);
            else if (op >> 21 & 1) { if ((op >> 10 & 3) != 2) { undef(); return; } a = b + ext(RZ(rm), op >> 13 & 7, op >> 12 & 1 ? sz : 0); }
            else { u64 i = (u64)sx(op >> 12 & 0x1ff, 9); u32 m = op >> 10 & 3; a = m == 1 ? b : b + i; if (m & 1) { w = 1; wb = b + i; } }
            if (o == 0) store(a, X[rd], sz);
            else if (!(sz == 3 && o == 2)) { u64 v = load(a, sz); if (aborted) return; if (o > 1) { v = (u64)sx(v, 8u << sz); if (o == 3) v = (u32)v; } WZ(rd, v); }
            if (aborted) return;
            if (w) WS(rn, wb);
        } else if ((op & 0x3f000000) == 0x08000000) {            /* exclusive / acquire-release: one core, so plain */
            u32 L = op >> 22 & 1; u64 a = RS(rn); if (L) { u64 v = load(a, sz); if (aborted) return; WZ(rd, v); } else { store(a, X[rd], sz); if (aborted) return; if (!(op >> 23 & 1)) WZ(rm, 0); }
        } else { undef(); return; }
        break; }
    case 5: case 13: {                                           /* data processing, register */
        u32 o24 = op >> 24 & 31;
        if (o24 == 10) { u64 b = shift(RZ(rm), op >> 22 & 3, op >> 10 & 63, sf), a = RZ(rn), r; if (op >> 21 & 1) b = ~b; u32 o = op >> 29 & 3;
            r = MASK(o == 0 || o == 3 ? a & b : o == 1 ? a | b : a ^ b); if (o == 3) { N = r >> (sf ? 63 : 31); Z = r == 0; C = V = 0; } WZ(rd, r); }
        else if (o24 == 11) { u32 sub = op >> 30 & 1, s = op >> 29 & 1; if (op >> 21 & 1) { u64 b = ext(RZ(rm), op >> 13 & 7, op >> 10 & 7), r = addc(RS(rn), sub ? ~b : b, sub, sf, s); if (s) WZ(rd, r); else WS(rd, r); }
            else { u64 b = shift(RZ(rm), op >> 22 & 3, op >> 10 & 63, sf); WZ(rd, addc(RZ(rn), sub ? ~b : b, sub, sf, s)); } }
        else if (o24 == 26) switch (op >> 21 & 7) {
            case 0: { u32 sub = op >> 30 & 1; u64 b = RZ(rm); WZ(rd, addc(RZ(rn), sub ? ~b : b, C, sf, op >> 29 & 1)); break; }
            case 2: { u32 sub = op >> 30 & 1; if (cond(op >> 12 & 15)) { u64 b = op >> 11 & 1 ? rm : RZ(rm); addc(RZ(rn), sub ? ~b : b, sub, sf, 1); } else { N = op >> 3 & 1; Z = op >> 2 & 1; C = op >> 1 & 1; V = op & 1; } break; }
            case 4: { u32 o = (op >> 30 & 1) << 1 | (op >> 10 & 1); u64 r; if (cond(op >> 12 & 15)) r = RZ(rn); else { r = RZ(rm); if (o & 2) r = ~r; if (o & 1) r++; } WZ(rd, MASK(r)); break; }
            case 6: { u64 a = MASK(RZ(rn)), b = MASK(RZ(rm)), r = 0; u32 o = op >> 10 & 63;
                if (op >> 30 & 1) { switch (o) {                 /* one source */
                    case 0: for (u32 i = 0; i < (sf ? 64u : 32u); i++) r |= (a >> i & 1) << ((sf ? 63 : 31) - i); break;
                    case 1: r = (a & 0xff00ff00ff00ffull) << 8 | (a >> 8 & 0xff00ff00ff00ffull); break;
                    case 2: r = sf ? (u64)bsw32((u32)(a >> 32)) << 32 | bsw32((u32)a) : bsw32((u32)a); break;
                    case 3: r = __builtin_bswap64(a); break;
                    case 4: r = a ? (u64)__builtin_clzll(a) - (sf ? 0 : 32) : sf ? 64 : 32; break;
                    case 5: { u64 q = sf ? a ^ (u64)((i64)a >> 63) : (u32)((u32)a ^ (u32)((i32)a >> 31)); r = (q ? (u64)__builtin_clzll(q) - (sf ? 0 : 32) : sf ? 64 : 32) - 1; break; }
                } } else switch (o) {
                    case 2: r = b ? a / b : 0; break;
                    case 3: r = !b ? 0 : sf ? (b == ~0ull ? 0 - a : (u64)((i64)a / (i64)b)) : ((u32)b == ~0u ? 0 - a : (u64)((i32)a / (i32)b)); break;
                    case 8: case 9: case 10: case 11: r = shift(a, o & 3, (u32)b, sf); break; }
                WZ(rd, MASK(r)); break; }
            default: undef(); return; }
        else if (o24 == 27) { u32 o = op >> 21 & 7, neg = op >> 15 & 1; u64 a = RZ(op >> 10 & 31), n = RZ(rn), m = RZ(rm), p;
            if (o == 2) p = umulh(n, m) - ((i64)n < 0 ? m : 0) - ((i64)m < 0 ? n : 0); else if (o == 6) p = umulh(n, m);
            else { p = o == 0 ? n * m : o == 1 ? (u64)((i64)(i32)n * (i64)(i32)m) : (u64)(u32)n * (u32)m; p = neg ? a - p : a + p; }
            WZ(rd, MASK(p)); }
        else { undef(); return; }
        break; }
    default: undef(); return;
    }
    PC = next;
}

/* ---- interface ---- */
API(ram_ptr) u8 *ram_ptr(void) { return ram; }
API(uart_ptr) u8 *uart_ptr(void) { return uart_buf; }
API(uart_take) u32 uart_take(void) { u32 n = uart_len; uart_len = 0; return n; }
API(uart_push) void uart_push(u32 byte) {                       /* a keystroke from the page; dropped when full */
    if (rx_head - rx_tail == 256) return;
    rx_buf[rx_head++ & 255] = (u8)byte; uart_ris |= 0x50;
    if (uart_ris & uart_imsc) halted = 0;                        /* wakes a wfi */
}
API(fb_ptr) u32 *fb_ptr(void) { return fb; }
API(regs_ptr) u64 *regs_ptr(void) { return X; }
API(get_pc) u32 get_pc(void) { return (u32)PC; }
API(get_sp) u32 get_sp(void) { return (u32)SPREG; }
API(get_count) double get_count(void) { return (double)icount; }
API(is_halted) u32 is_halted(void) { return halted; }
API(is_waiting) u32 is_waiting(void) { return waiting; }         /* run stopped at a wfi with nothing to do yet */
API(set_clock) void set_clock(double us, double mips) {          /* never goes backwards */
    u64 now = TICKS, t = (u64)(us * (FREQ / 1e6));
    clk_base = t > now ? t : now; clk_icount = icount; clk_rate = (u32)(65536 * (FREQ / 1e6) / mips); clk_wall = 1;
}
API(reset) void reset(u32 entry) {
    for (u32 i = 0; i < 32; i++) X[i] = 0;
    X[32] = SP[0] = SP[1] = 0; decoded_flush(); PC = entry; EL = SPSEL = 1; DAIF = 0x3c0; N = Z = C = V = 0; SCTLR = 0; halted = aborted = 0; icount = 0; cctl = 0; cval = 0; clk_base = clk_icount = clk_wall = waiting = 0; clk_rate = 1 << 15;
    gic_on = gicc_on = gic_en[0] = gic_en[1] = gic_active = 0; rx_head = rx_tail = uart_imsc = uart_ris = 0; uart_len = 0; fb[1] = 0; tlb_flush();
    static const char name[] = "etc/ramfb"; for (u32 i = 0; i < sizeof fwdir; i++) fwdir[i] = 0;
    fwdir[3] = 1; fwdir[7] = 28; fwdir[9] = 0x20; for (u32 i = 0; i < sizeof name; i++) fwdir[12 + i] = (u8)name[i];
}
enum { NEW, SLOW, LDR8, LDR4, LDR1, LDRSW, STR8, STR4, STR1, LDRX, STRX, ADDI, ADDIW, CMPI, CMPIW, ADDR, ADDRW, SUBR, SUBRW, CMPR, CMPRW, MOVR, MOVRW, MOVI, ORRI, ANDIW,
       B, BL, BCC, CBZ, CBNZ, CBZW, CBNZW, TBZ, TBNZ, RET, MADDW, MADD, UBFX, UBFXW, LSLX, LSLXW, NOP };

/* Pick a fast path for the instructions -O0 code is made of; everything else stays SLOW. */
static void decode(Dec *e, u32 op, u64 pc) {
    u32 rd = op & 31, rn = op >> 5 & 31, rm = op >> 16 & 31, sf = op >> 31, sn = rn == 31 ? 32 : rn, sd = rd == 31 ? 32 : rd, k = SLOW; u64 imm = 0;
    if ((op & 0x3b000000) == 0x39000000 || (op & 0x3b200c00) == 0x38000000) {
        u32 sz = op >> 30, o = op >> 22 & 3; imm = op >> 24 & 1 ? (u64)(op >> 10 & 0xfff) << sz : (u64)sx(op >> 12 & 0x1ff, 9); rn = sn;
        if (o < 2) k = sz == 3 ? (o ? LDR8 : STR8) : sz == 2 ? (o ? LDR4 : STR4) : sz == 0 ? (o ? LDR1 : STR1) : SLOW; else if (sz == 2 && o == 2) k = LDRSW;
    } else if ((op & 0x3f200c00) == 0x38200800 && (op >> 22 & 3) < 2 && (op >> 13 & 7) == 3) { k = op >> 22 & 1 ? LDRX : STRX; rn = sn; e->aux = op >> 30; imm = op >> 12 & 1 ? op >> 30 : 0; }
    else if ((op & 0x1f800000) == 0x11000000) { imm = (u64)(op >> 10 & 0xfff) << (op >> 22 & 1 ? 12 : 0); rn = sn;
        if (!(op >> 29 & 1)) { k = sf ? ADDI : ADDIW; rd = sd; if (op >> 30 & 1) imm = 0 - imm; } else if (op >> 30 & 1) k = sf ? CMPI : CMPIW; }
    else if ((op & 0x1fe0fc00) == 0x0b000000) { u32 o = op >> 29 & 3; k = o == 0 ? (sf ? ADDR : ADDRW) : o == 2 ? (sf ? SUBR : SUBRW) : o == 3 ? (sf ? CMPR : CMPRW) : SLOW; }
    else if ((op & 0x7fe0ffe0) == 0x2a0003e0) k = sf ? MOVR : MOVRW;
    else if ((op & 0x7f800000) == 0x52800000) { k = MOVI; imm = (u64)(op >> 5 & 0xffff) << (op >> 21 & 3) * 16; }
    else if ((op & 0x9f000000) == 0x90000000) { k = MOVI; imm = (pc & ~0xfffull) + ((u64)(sx(op >> 5 & 0x7ffff, 19) << 2 | (op >> 29 & 3)) << 12); }
    else if ((op & 0x9f000000) == 0x10000000) { k = MOVI; imm = pc + (u64)(sx(op >> 5 & 0x7ffff, 19) << 2 | (op >> 29 & 3)); }
    else if ((op & 0xff800000) == 0x12000000) { u64 t; bitmask(op >> 22 & 1, op >> 16 & 63, op >> 10 & 63, &imm, &t); k = ANDIW; rd = sd; }
    else if ((op & 0x7c000000) == 0x14000000) { imm = (u64)(sx(op & 0x3ffffff, 26) << 2); k = sf ? BL : imm ? B : SLOW; }
    else if ((op & 0xff000010) == 0x54000000) { k = BCC; e->aux = op & 15; imm = (u64)(sx(op >> 5 & 0x7ffff, 19) << 2); }
    else if ((op & 0x7e000000) == 0x34000000) { k = op >> 24 & 1 ? (sf ? CBNZ : CBNZW) : (sf ? CBZ : CBZW); imm = (u64)(sx(op >> 5 & 0x7ffff, 19) << 2); }
    else if ((op & 0x7e000000) == 0x36000000) { k = op >> 24 & 1 ? TBNZ : TBZ; e->aux = (op >> 19 & 31) | sf << 5; imm = (u64)(sx(op >> 5 & 0x3fff, 14) << 2); }
    else if ((op & 0xfffffc1f) == 0xd65f0000) k = RET;
    else if ((op & 0x7fe08000) == 0x1b000000) { k = sf ? MADD : MADDW; e->aux = op >> 10 & 31; }
    else if ((op & 0x7f800000) == 0x53000000) { u32 R = op >> 16 & 63, S = op >> 10 & 63; if (S >= R) { k = sf ? UBFX : UBFXW; e->aux = R; u32 w = S - R + 1; imm = w == 64 ? ~0ull : (1ull << w) - 1; } else if (S + 1 == R) { k = sf ? LSLX : LSLXW; e->aux = (sf ? 64 : 32) - R; } }
    else if (op == 0xd503201f) k = NOP;
    e->k = (u8)k; e->d = (u8)rd; e->n = (u8)rn; e->m = (u8)rm; e->imm = imm;
}

API(run) u32 run(u32 n) {
    u64 end = icount + n, base = 0; Dec *page = 0;
    fetch_page = ~0ull; waiting = 0;
    while (icount < end && !halted && !waiting) {
        if (!(DAIF & 0x80) && gic_on && gicc_on && !gic_active && gic_pending() != 1023) exception(0x80, 0, 0, PC);
        u64 stop = icount + 64 < end ? icount + 64 : end;       /* look for interrupts every 64 instructions */
        while (icount < stop && !halted && !waiting) {
            icount++;
            if (__builtin_expect(PC >> 12 != fetch_page, 0)) {
                u64 pa = xlate(PC, 1); if (aborted) { aborted = 0; continue; }
                if (pa - TEXT >= DECN * 4) { step(); aborted = 0; X[31] = 0; continue; }
                fetch_page = PC >> 12; base = PC & ~0xfffull; page = dec + (((pa & ~0xfffull) - TEXT) >> 2);
            }
            Dec *e = page + ((PC - base) >> 2); u64 a, b, r;
#define LD(sz, cv) r = load(X[e->n] + e->imm, sz); if (__builtin_expect(aborted, 0)) { aborted = 0; continue; } X[e->d] = cv; break
#define ST(sz) store(X[e->n] + e->imm, X[e->d], sz); if (__builtin_expect(aborted, 0)) { aborted = 0; continue; } break
#define JUMP(c) if (c) { PC += e->imm; continue; } break
            switch (e->k) {
            case NEW: decode(e, *(u32 *)(ram + (TEXT - RAM_BASE) + (u64)(e - dec) * 4), PC); icount--; continue;
            case LDR8: LD(3, r); case LDR4: LD(2, r); case LDR1: LD(0, r); case LDRSW: LD(2, (u64)(i64)(i32)r);
            case STR8: ST(3); case STR4: ST(2); case STR1: ST(0);
            case LDRX: r = load(X[e->n] + (X[e->m] << e->imm), e->aux); if (aborted) { aborted = 0; continue; } X[e->d] = r; break;
            case STRX: store(X[e->n] + (X[e->m] << e->imm), X[e->d], e->aux); if (aborted) { aborted = 0; continue; } break;
            case ADDI: X[e->d] = X[e->n] + e->imm; break; case ADDIW: X[e->d] = (u32)(X[e->n] + e->imm); break;
            case CMPI: a = X[e->n]; b = e->imm; goto cmp; case CMPR: a = X[e->n]; b = X[e->m];
            cmp: r = a - b; N = r >> 63; Z = r == 0; C = a >= b; V = ((a ^ b) & (a ^ r)) >> 63; X[e->d] = r; break;
            case CMPIW: a = (u32)X[e->n]; b = e->imm; goto cmpw; case CMPRW: a = (u32)X[e->n]; b = (u32)X[e->m];
            cmpw: r = (u32)(a - b); N = (u32)r >> 31; Z = r == 0; C = a >= b; V = (u32)((a ^ b) & (a ^ r)) >> 31; X[e->d] = r; break;
            case ADDR: X[e->d] = X[e->n] + X[e->m]; break; case ADDRW: X[e->d] = (u32)(X[e->n] + X[e->m]); break;
            case SUBR: X[e->d] = X[e->n] - X[e->m]; break; case SUBRW: X[e->d] = (u32)(X[e->n] - X[e->m]); break;
            case MOVR: X[e->d] = X[e->m]; break; case MOVRW: X[e->d] = (u32)X[e->m]; break; case MOVI: X[e->d] = e->imm; break;
            case ANDIW: X[e->d] = (u32)(X[e->n] & e->imm); break;
            case B: PC += e->imm; continue; case BL: X[30] = PC + 4; PC += e->imm; continue; case RET: PC = X[e->n]; continue;
            case BCC: JUMP(cond(e->aux)); case CBZ: JUMP(!X[e->d]); case CBNZ: JUMP(X[e->d]); case CBZW: JUMP(!(u32)X[e->d]); case CBNZW: JUMP((u32)X[e->d]);
            case TBZ: JUMP(!(X[e->d] >> e->aux & 1)); case TBNZ: JUMP(X[e->d] >> e->aux & 1);
            case MADD: X[e->d] = X[e->aux] + X[e->n] * X[e->m]; break; case MADDW: X[e->d] = (u32)(X[e->aux] + X[e->n] * X[e->m]); break;
            case UBFX: X[e->d] = X[e->n] >> e->aux & e->imm; break; case UBFXW: X[e->d] = (u32)X[e->n] >> e->aux & e->imm; break;
            case LSLX: X[e->d] = X[e->n] << e->aux; break; case LSLXW: X[e->d] = (u32)X[e->n] << e->aux; break;
            case NOP: break;
            default: step(); aborted = 0; X[31] = 0; continue;
            }
            X[31] = 0; PC += 4;
        }
    }
    return halted;
}
