"""Read FM streams from the 720 KiB player disk or the Lilly v1.2 cartridge."""

import struct

from cho import emitwait


def files(a):
    fat = a[512:2048]
    out = {}
    for i in range(0xE00, 0x1C00, 32):
        if a[i] == 0 or a[i] >= 128:
            continue
        name = a[i : i + 8].decode().strip() + "." + a[i + 8 : i + 11].decode().strip()
        first, size = struct.unpack_from("<HI", a, i + 26)
        if not size:
            continue
        b = bytearray()
        while 2 <= first < 720 and len(b) < size:
            pos = 0x1C00 + (first - 2) * 1024
            b += a[pos : pos + 1024]
            j = first * 3 // 2
            first = ((fat[j] + 256 * fat[j + 1]) >> (4 if first % 2 else 0)) & 4095
        assert len(b) >= size, name
        out[name] = bytes(b[:size])
    return out


def dump(a, lagrange):
    if lagrange:
        disk = files(a)
        for i in range(1, 32):
            yield i, lag(disk[f"LAG{i:03}.BIN"][7:])
    else:
        for i in range(20):
            yield i, lilly(a, i)


def lag(a):
    p = 1 + a[0]
    lp = None
    fs = []
    t = b""
    while p < len(a):
        c = a[p]
        p += 1
        if c == 0xFF:
            break
        if c == 0xFC:
            lp = (len(fs), len(t))
        elif c >= 0xF0:
            fs += [t] + [b""] * (c & 15)
            t = b""
        else:
            for k in range(1 + (c >> 6)):
                t += bytes((81, (c + k) & 63, a[p]))
                p += 1
    assert p == len(a) and not t
    return encode(fs, lp, 735)


def lilly(a, i):
    r = a[0xA4B6 + i * 12 : 0xA4C2 + i * 12]
    ptr = lambda j: r[j] * 16384 + int.from_bytes(r[j + 1 : j + 3], "little") - 0x4000
    p = ptr(0)
    loop = ptr(3)
    fs = []
    lp = None
    t = b""
    while p < len(a):
        if p == loop:
            assert not t
            lp = len(fs)
        c, n = a[p : p + 2]
        p += 2
        if c == 0x39 and not t:
            p += 2 * (n & 127)
        elif c == 0x3A:
            assert n == 0x3A
            fs.append(t)
            break
        elif c == 0x3B:
            fs += [t] + [b""] * ((n or 256) - 1)
            t = b""
        else:
            assert c < 0x39
            t += bytes((81, c, n))
    assert (lp is None) == (loop < 0)
    return encode(fs, (lp, 0) if lp is not None else None, 882)


def encode(frames, loop, unit):
    v = bytearray(128)
    v[:4] = b"Vgm "
    total = len(frames) * unit + (11025 if unit == 882 and loop is None else 0)
    for pos, value in [
        (8, 0x151),
        (16, 3579545),
        (24, total),
        (36, 44100 // unit),
        (52, 76),
    ]:
        struct.pack_into("<I", v, pos, value)
    now = 0
    for k, frame in enumerate(frames):
        boundary = loop is not None and k == loop[0]
        if not frame and not boundary:
            continue
        v += emitwait(k * unit - now)
        now = k * unit
        if boundary:
            v += frame[: loop[1]]
            struct.pack_into("<II", v, 28, len(v) - 28, total - now)
            frame = frame[loop[1] :]
        v += frame
    v += emitwait(total - now)
    v.append(102)
    return v
