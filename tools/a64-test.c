/* Native check: boots the packed kernel and prints its serial output.
 * cc -O2 -o /tmp/a64 a64-test.c && /tmp/a64 ../assets/kernel/kernel.bin [million instructions] [screen.ppm] */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <assert.h>
#include "a64.c"
/* UART receive and its interrupt, driven through the register model; no kernel involved. */
static void uart_selftest(void) {
    reset(0x41000000);
    assert(io_read(0x09000018) & 0x10);                          /* RXFE */
    uart_push('x'); uart_push('y');
    assert(!(io_read(0x09000018) & 0x10) && io_read(0x0900003C) == 0x50 && io_read(0x09000040) == 0);
    assert(io_read(0x09000000) == 'x' && io_read(0x09000000) == 'y');
    assert((io_read(0x09000018) & 0x10) && io_read(0x0900003C) == 0);
    /* delivery: spin at the entry with IRQs open, expect the current-EL IRQ vector and id 33 */
    *(u32 *)(ram + 0x1000000) = *(u32 *)(ram + 0x200280) = 0x14000000; /* b . */
    VBAR = 0x40200000; DAIF = 0;
    io_write(0x08000000, 1); io_write(0x08010000, 1); io_write(0x08000104, 2); io_write(0x09000038, 0x10);
    run(64); assert(PC == 0x41000000);
    uart_push('z'); run(64); assert(PC == 0x40200280);
    assert(io_read(0x0801000C) == 33 && io_read(0x0801000C) == 1023);
    assert(io_read(0x09000000) == 'z');
    io_write(0x08010010, 33); assert(io_read(0x0801000C) == 1023);
    memset(ram + 0x1000000, 0, 4); memset(ram + 0x200280, 0, 4);
}
int main(int c, char **v) {
    uart_selftest();
    FILE *f = fopen(v[1], "rb"); assert(f); reset(0x41000000);
    u32 h[2]; while (fread(h, 4, 2, f) == 2) assert(fread(ram + (h[0] - RAM_BASE), 1, h[1], f) == h[1]);
    u64 lim = (c > 2 ? strtoull(v[2], 0, 10) : 200) * 1000000;
    static char log[1 << 22]; u32 n = 0;
    while (icount < lim && !halted) { run(1000000); u32 k = uart_take(); fwrite(uart_buf, 1, k, stdout); if (n + k < sizeof log) memcpy(log + n, uart_buf, k), n += k; }
    /* a kernel with a prompt has to answer */
    if (strstr(log, "\n> ")) {
        const char *q = "echo still alive\rkill 2\rps\r"; for (; *q; q++) uart_push((u8)*q);
        run(100000000); u32 k = uart_take(); fwrite(uart_buf, 1, k, stdout); if (n + k < sizeof log) memcpy(log + n, uart_buf, k);
        assert(strstr(log, "\nstill alive\n") && strstr(log, "Stopped "));
    }
    printf("\n-- %.0fM instructions, halted=%u pc=%llx fb=%ux%u\n", icount / 1e6, halted, PC, fb[1], fb[2]);
    if (c > 3 && fb[1]) { FILE *o = fopen(v[3], "wb"); fprintf(o, "P6 %u %u 255\n", fb[1], fb[2]); for (u32 i = 0; i < fb[1] * fb[2]; i++) { u32 p = ((u32 *)(ram + fb[0]))[i]; u8 b[3] = {p >> 16, p >> 8, p}; fwrite(b, 1, 3, o); } fclose(o); }
    assert(strstr(log, "Kernel initialized successfully!"));
    assert(!strstr(log, "EXCEPTION"));                            /* a fault on the way there */
}
