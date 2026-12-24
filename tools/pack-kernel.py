#!/usr/bin/env python3
"""Pack kernel.elf for the browser: [u32 addr, u32 len, bytes]* with a device tree in front,
plus the function symbols as JSON. Usage: pack-kernel.py kernel.elf out.bin out.json"""
import json, struct, sys

def dtb():
    strings, struct_ = b"", b""
    def prop(name, val):
        nonlocal strings
        n = name.encode() + b"\0"
        if n not in strings: strings += n
        return struct.pack(">3I", 3, len(val), strings.index(n)) + val + b"\0" * (-len(val) % 4)
    def node(name, *body):
        n = name.encode() + b"\0"
        return struct.pack(">I", 1) + n + b"\0" * (-len(n) % 4) + b"".join(body) + struct.pack(">I", 2)
    # memory comes first: Craybond's dtb_scan does not skip the payload of properties it is not looking for
    struct_ = node("",
        prop("#address-cells", struct.pack(">I", 2)), prop("#size-cells", struct.pack(">I", 2)),
        prop("compatible", b"linux,dummy-virt\0"),
        node("memory@40000000", prop("reg", struct.pack(">2Q", 0x40000000, 64 << 20)), prop("device_type", b"memory\0")),
        node("virtio_mmio@a003e00", prop("reg", struct.pack(">2Q", 0x0A003E00, 0x200)),
             prop("interrupts", struct.pack(">3I", 0, 47, 1)), prop("compatible", b"virtio,mmio\0")),
    ) + struct.pack(">I", 9)
    off = 40 + 16
    total = off + len(struct_) + len(strings)
    return struct.pack(">10I", 0xD00DFEED, total, off, off + len(struct_), 40, 17, 16, 0, len(strings), len(struct_)) + bytes(16) + struct_ + strings

elf = open(sys.argv[1], "rb").read()
assert struct.unpack_from("<Q", elf, 0x18)[0] == 0x41000000, "_start is not at 0x41000000, where the page starts the CPU"
shoff, shent, shnum = struct.unpack_from("<Q", elf, 0x28)[0], *struct.unpack_from("<2H", elf, 0x3A)
secs = [struct.unpack_from("<2I4Q2I2Q", elf, shoff + i * shent) for i in range(shnum)]
out = b""
def add(addr, data):
    global out
    data += b"\0" * (-len(data) % 4)
    out += struct.pack("<2I", addr, len(data)) + data
add(0x40000000, dtb())
syms = {}
code = [(a, a + n) for _, _, f, a, _, n, *_ in secs if f & 4]   # executable sections
for _, typ, flags, addr, off, size, link, _, _, ent in secs:
    data = elf[off:off + size]
    if typ != 8 and flags & 2 and size and any(data): add(addr, data)
    if typ == 2:
        names = secs[link][4]
        for i in range(0, size, ent):
            n, info, _, _, val, _ = struct.unpack_from("<I2BH2Q", data, i)
            name = elf[names + n:elf.index(b"\0", names + n)].decode()
            if info & 15 in (0, 2) and name and name[0] != "$" and any(a <= val < b for a, b in code): syms[val] = name
open(sys.argv[2], "wb").write(out)
json.dump(sorted(([k - 0x41000000, v] for k, v in syms.items())), open(sys.argv[3], "w"), separators=(",", ":"))
print(len(out), "bytes,", len(syms), "symbols")
