"""XGM2 song indexing and headless Mega Drive Z80 capture."""

import os
import re
import struct
import subprocess
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent


def timeline(packed, fm):
    d = bytearray()
    markers = {}
    i = 0
    while i < len(packed):
        markers[i] = len(d)
        lit, match = divmod(packed[i], 32)
        i += 1
        d += packed[i : i + lit]
        i += lit
        if match > 1:
            dist = 256 - packed[i]
            i += 1
            for _ in range(match):
                d.append(d[-dist])
    pos = frame = 0
    frames = {}
    while pos < len(d):
        frames[pos] = frame
        op = d[pos]
        a, b = divmod(op, 16)
        if op == (255 if fm else 15):
            target = int.from_bytes(d[pos + 1 : pos + 4], "little")
            # Final Fight uses an all-ones pointer for songs without a loop.
            return (-1 if target == 0xFFFFFF else frames[markers[target]]), frame + 1
        if a == 0:
            extended = b == (15 if fm else 14)
            frame += b + 1 + (d[pos + 1] if extended else 0)
            size = 2 if extended else 1
        elif fm:
            size = [
                0,
                2,
                31,
                3,
                1,
                1,
                1,
                1,
                3,
                2,
                2,
                2,
                2,
                2,
                3 + 2 * (b & 7),
                2 if b in (8, 9) else 1,
            ][a]
            frame += int(a in (8, 11, 13) or op == 240)
        else:
            size = 2 if a < 4 else 1
            frame += int(
                a == 3
                or (a == 1 and b % 2 == 1)
                or ((4 <= a < 8 or a >= 12) and b >= 8)
            )
        pos += size
    raise ValueError("no loop")


def chrono(rom, work):
    rows = []
    for p in range(0x7B95C, 0x7BA34, 8):
        song, zero, loc, short = struct.unpack_from(">BBIH", rom, p)
        assert zero == 0 and rom[loc : loc + 2] == b"\x10\x08"
        pcm, fm, psg = struct.unpack_from("<HHH", rom, loc + 2)
        end = loc + 256 * (1 + pcm + fm + psg)
        af = loc + 256 * (1 + pcm)
        ap = af + fm * 256
        f = timeline(rom[af:ap], True)
        g = timeline(rom[ap:end], False)

        (work / f"{song:03}.xgc").write_bytes(rom[loc:end])
        rows.append(
            {"id": song, "offset": loc, "short": short, "pcm": pcm, "fm": f, "psg": g}
        )

    return rows


def fight(rom):
    rows = []

    def table(addr):
        return [i for i in struct.unpack_from("<128H", rom, addr) if i != 65535]

    pcm, fm, psg = struct.unpack_from("<HHH", rom, 0x11B102)
    a = 0x11B500 + pcm * 256
    b = a + fm * 256
    c = b + psg * 256
    assert c == 0x16C200
    fa = [a + p * 256 for p in table(0x11B300)] + [b]
    pa = [b + p * 256 for p in table(0x11B400)] + [c]
    gd = [m.start() for m in re.finditer(b"Gd3 ", rom)]
    assert len(fa) == len(pa) == len(gd) + 1 == len(table(c)) + 1
    for i, g in enumerate(gd):
        size = struct.unpack_from("<I", rom, g + 8)[0]
        tags = rom[g + 12 : g + 12 + size].decode("utf-16-le").rstrip("\0").split("\0")
        tags += [""] * (11 - len(tags))
        assert len(tags) == 11
        f = timeline(rom[fa[i] : fa[i + 1]], True)
        p = timeline(rom[pa[i] : pa[i + 1]], False)

        rows.append(
            {
                "id": i + 1,
                "offset": fa[i],
                "psgaddr": pa[i],
                "fm": f,
                "psg": p,
                "short": int(f[0] < 0),
                "tags": tags,
            }
        )

    return rows


def u32(n):
    return struct.pack("<I", n)


def samples(cycles):
    return (cycles * 44100 + 1789772) // 3579545


def track(t, base):
    n = t["id"]
    assert t["fm"] == t["psg"]
    raw = (base / f"{n:03}.evt").read_bytes()
    loop, end = struct.unpack_from("<II", raw, len(raw) - 8)
    assert bool(loop) == (not t["short"])
    total = samples(end)
    buf = bytearray()
    dac = bytearray()
    now = 0

    def gap(delta, pcm):
        if pcm:
            step = min(15, delta)
            buf.append(128 + step)
            delta -= step
        while delta:
            if delta <= 16:
                buf.append(111 + delta)
                return
            span = min(delta, 65535)
            buf.extend((97, span & 255, span >> 8))
            delta -= span

    pending = False
    lp = None
    ym = psg = 0
    for cycle, e in struct.iter_unpack("<II", memoryview(raw)[:-8]):
        if loop and lp is None and cycle >= loop:
            gap(samples(loop) - now, pending)
            pending = False
            now = samples(loop)
            lp = len(buf)
            buf.append(224)
            buf.extend(u32(len(dac)))
        tick = samples(cycle)
        assert tick >= now
        gap(tick - now, pending)
        now = tick
        pending = False
        if e >> 8 == 0x522A:
            dac.append(e & 255)
            pending = True
        elif e >> 16 == 80:
            buf.extend((80, e & 255))
            psg += 1
        else:
            assert e >> 16 in (82, 83)
            buf.extend((e >> 16, e >> 8 & 255, e & 255))
            ym += 1
    gap(total - now, pending)
    buf.append(102)
    block = b"\x67\x66\x00" + u32(len(dac)) + dac + b"\xe0" + u32(0)
    header = bytearray(64)
    struct.pack_into("<4sIIIIII", header, 0, b"Vgm ", 0, 0x150, 3579545, 0, 0, total)
    if loop:
        assert lp is not None
        struct.pack_into(
            "<II", header, 28, 64 + len(block) + lp - 28, total - samples(loop)
        )
    struct.pack_into("<IHBBI", header, 36, 60, 9, 16, 0, 7670454)
    struct.pack_into("<I", header, 52, 12)
    return header + block + buf


def dump(kind, rom):
    """Build the logger in a fresh directory and run the supplied cartridge's driver."""
    with tempfile.TemporaryDirectory(prefix="vgmkit-") as d:
        work = Path(d)
        exe = work / ("logger.exe" if os.name == "nt" else "logger")
        subprocess.run(
            [
                os.environ.get("CC", "gcc"),
                "-O2",
                "-std=c99",
                str(HERE / (kind + "_log.c")),
                str(HERE / "z80/z80.c"),
                "-o",
                str(exe),
            ],
            check=True,
            cwd=d,
        )
        offset = 0x32CA0 if kind == "ct" else 0xB1F18
        (work / "driver.bin").write_bytes(rom[offset : offset + 8192])
        if kind == "ff":
            (work / "game.bin").write_bytes(rom)
            table = fight(rom)
        else:
            table = chrono(rom, work)
        for row in table:
            args = [row["id"], row["offset"], *row["fm"], row["short"]]
            if kind == "ff":
                args.extend([row["psgaddr"], "game.bin"])
            subprocess.run(
                [str(exe), *map(str, args)],
                check=True,
                cwd=d,
                timeout=180,
                stdout=subprocess.DEVNULL,
            )
            yield row["id"], track(row, work)
            (work / f"{row['id']:03}.evt").unlink()
