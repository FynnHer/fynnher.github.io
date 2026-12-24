#!/bin/bash
# Rebuild the kernel and the browser machine, boot-test them, and put them in assets/kernel/.
#   tools/build-kernel.sh [path-to-craybond-os]     (default: ../craybond-os next to this repo)
# The kernel repo is only read. Nothing in assets/kernel/ changes unless the boot test passes.
set -euo pipefail

tools=$(cd "$(dirname "$0")" && pwd)
root=$(dirname "$tools")
src=${1:-$root/../craybond-os}
die() { echo "build-kernel: $*" >&2; exit 1; }

[ -f "$src/kernel/linker.ld" ] || die "no Craybond checkout at $src (pass the path as the first argument)"
src=$(cd "$src" && pwd)

llvm=${LLVM_BIN:-/opt/homebrew/opt/llvm/bin}
CC=$llvm/clang
[ -x "$CC" ] || CC=$(command -v clang) || die "clang not found: brew install llvm"
"$CC" -print-targets | grep -q wasm32 || die "$CC cannot target wasm32 (Apple clang?): brew install llvm, or set LLVM_BIN"
for t in ld.lld wasm-ld; do command -v $t >/dev/null || die "$t not found: brew install lld"; done
for t in python3 git cc; do command -v $t >/dev/null || die "$t not found: xcode-select --install (python3: brew install python)"; done

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp -R "$src/kernel" "$src/shared" "$src/user" "$tmp/"
mkdir -p "$tmp/obj/shared"

# clang needs 64-bit operands here (GCC lets the int shift pass). Only patched while the old code is there.
mmu=$tmp/kernel/mmu.c
if grep -qE '\(0 << 5[34]\)|\(\(level == 1\) << 54\)' "$mmu"; then
    sed -E 's/\(0 << (5[34])\)/(0ULL << \1)/g; s/\(\(level == 1\) << 54\)/((uint64_t)(level == 1) << 54)/g' "$mmu" >"$mmu.fixed"
    mv "$mmu.fixed" "$mmu"
    echo "note: patched the int shifts by 53/54 in the temporary copy of kernel/mmu.c (fix it in the kernel)"
fi

# Same flags as the kernel Makefile (including its -O level), plus what clang and the machine need: no FP/SIMD.
opt=$(sed -n 's/^CFLAGS *=.* \(-O[0-3sz]\) .*/\1/p' "$src/kernel/Makefile")
flags="--target=aarch64-none-elf -mcpu=cortex-a72 ${opt:--O0} -nostdlib -ffreestanding -mgeneral-regs-only
       -fno-stack-protector -fno-exceptions -fno-asynchronous-unwind-tables -w"
for d in shared kernel; do
    other=kernel; [ $d = kernel ] && other=shared
    (cd "$tmp/$d" && find . -name '*.c' -o -name '*.cpp' -o -name '*.S' -o -name '*.s' | sort) >"$tmp/list"
    while read -r f; do
        name=${f#./}; name=${name//[\/.]/_}.o
        if [ $d = shared ]; then out=$tmp/obj/shared/$name; else out=$tmp/obj/kernel_$name; fi
        rtti=; case $f in *.cpp) rtti=-fno-rtti ;; esac
        # shellcheck disable=SC2086
        (cd "$tmp/$d" && "$CC" $flags $rtti -I. -I../$other -I../user -c "$f" -o "$out") </dev/null ||
            die "compile failed: $d/${f#./}"
    done <"$tmp/list"
done

# boot.o goes first so _start lands at 0x41000000; the globs need a leading * because of the obj/ paths.
mv "$tmp/obj/kernel_boot_s.o" "$tmp/obj/boot.o" 2>/dev/null || die "expected kernel/boot.s"
sed 's#boot\.o(\.text)#*boot.o(.text)#; s#EXCLUDE_FILE(shared/#EXCLUDE_FILE(*shared/#' "$tmp/kernel/linker.ld" >"$tmp/linker.ld"
objs=("$tmp"/obj/kernel_*.o)
ls "$tmp"/obj/shared/*.o >/dev/null 2>&1 && objs+=("$tmp"/obj/shared/*.o)
ld.lld -T "$tmp/linker.ld" -o "$tmp/kernel.elf" "$tmp/obj/boot.o" "${objs[@]}" || die "link failed"

python3 -I "$tools/pack-kernel.py" "$tmp/kernel.elf" "$tmp/kernel.bin" "$tmp/syms.json" >/dev/null

"$CC" --target=wasm32 -O3 -flto -nostdlib -ffreestanding -w -mbulk-memory \
    -Wl,--no-entry -Wl,--strip-all -Wl,-z,stack-size=16384 -o "$tmp/a64.wasm" "$tools/a64.c"

echo "boot test..."
cc -O2 -w -o "$tmp/a64-test" "$tools/a64-test.c"
"$tmp/a64-test" "$tmp/kernel.bin" 1000 >"$tmp/boot.log" 2>&1 || {
    tail -n 20 "$tmp/boot.log" >&2
    die "boot test failed, assets/kernel/ left as it was"
}

python3 -I - "$src" "$tmp/syms.json" "$tmp/kernel.json" <<'PY'
import json, subprocess, sys
src, syms, out = sys.argv[1:]
def git(*a): return subprocess.check_output(("git", "-C", src) + a, text=True).strip()
log = git("log", "--reverse", "--date=format:%m-%d %H:%M", "--pretty=%cd%x09%s")
json.dump({"commit": git("rev-parse", "--short", "HEAD"), "date": git("log", "-1", "--date=short", "--pretty=%cd"),
           "commits": int(git("rev-list", "--count", "HEAD")), "symbols": json.load(open(syms)),
           "log": [line.split("\t", 1) for line in log.split("\n")]},
          open(out, "w"), separators=(",", ":"), ensure_ascii=False)
PY

dest=$root/assets/kernel
mkdir -p "$dest"
cp "$tmp/kernel.bin" "$tmp/a64.wasm" "$tmp/kernel.json" "$dest/"

[ -z "$(git -C "$src" status --porcelain -- kernel shared user)" ] ||
    echo "note: the build includes uncommitted changes; kernel.json names the last commit"
echo "kernel $(git -C "$src" log -1 --date=short --pretty='%h (%cd)'), built with ${opt:--O0}, written to assets/kernel/:"
(cd "$dest" && wc -c kernel.bin a64.wasm kernel.json)
