"""R37 ten-part sequencer, including the two option-screen arrangements."""

import collections
import struct


def samples(t, dt):
    # R37 increments its sequencer accumulator by 593 units on each VBlank.
    num = t * dt * 44100 * 3420 * 262
    den = 53693175 * 593
    return (num + den // 2) // den


def emitwait(n):
    b = bytearray()
    while n:
        if n <= 16:
            b.append(111 + n)
            break
        if n in (735, 882):
            b.append(98 if n == 735 else 99)
            break
        b += struct.pack("<BH", 97, min(65535, n))
        n -= min(65535, n)
    return b


def encode(n, tempo, h, l, frames):
    v = bytearray(64)
    v[:4] = b"Vgm "

    def put(p, x):
        struct.pack_into("<I", v, p, x)

    put(8, 0x150)
    put(12, 3579545)
    put(36, 60)
    put(40, 0x00100009)
    put(44, 7670454)
    put(52, 12)
    # Power-on and per-song key-off/mute, excluding driver timer/interrupt traffic.
    v += bytes.fromhex("522b00")
    for r in (0, 1, 2, 4, 5, 6):
        v += bytes((82, 40, r))
    for b in (159, 191, 223, 255):
        v += bytes((80, b))
    looping = n != 11
    if not looping:
        assert l == 1 and frames[-1] == b"\xff\x00"
    pos = port = 0
    for k, f in enumerate(frames):
        port, t = commands(f, port)
        if not t and k != h:
            continue
        now = samples(k, tempo)
        v += emitwait(now - pos)
        pos = now
        if k == h and looping:
            put(28, len(v) - 28)
        v += t
    total = samples(len(frames), tempo)
    loop = total - samples(h, tempo) if looping else 0
    v += emitwait(total - pos)
    v.append(102)
    put(24, total)
    put(32, loop)
    put(20, len(v) - 20)
    return v


def commands(f, port):
    buf = bytearray()
    for r, v in zip(f[::2], f[1::2]):
        if r in (252, 253):
            port = r - 252
        elif r == 249:
            buf.extend((0x50, v))
        elif r == 255:
            pass
        else:
            assert r < 248
            buf.extend((0x52 + port, r, v))
    return port, bytes(buf)


def dump(a, arr):
    un = lambda fmt, p: struct.unpack_from(">" + fmt, a, p)
    ids = a[0x7FC:0x808]

    def tracks(i):
        p, _s = un("IH", 0x488D4 + i * 8)
        r = un("21I", p)
        for j in range(10):
            seq = []
            lp = None
            ptr, back = r[2 * j : 2 * j + 2]
            while True:
                if ptr == back:
                    lp = len(seq)
                off, n = un("HH", p + ptr)
                if not n:
                    break
                ptr += 4
                q = p + r[20] + off * 2
                e = q + n
                while q < e:
                    k, d = un("BB", q)
                    q += 2
                    seq.append((d or 65536, a[q : q + 2 * k]))
                    q += 2 * k
                assert q == e
            assert lp is not None
            yield seq, sum(d for d, _ in seq[:lp]), sum(d for d, _ in seq[lp:])

    def engine(num, arr, extra=0):
        i = ids[num]
        _p, tempo = un("IH", 0x488D4 + 8 * i)
        parts = list(tracks(i))
        assert len({(u, v) for _, u, v in parts}) == 1
        _, head, loop = parts[0]
        frames = [bytearray() for k in range(head + (1 + extra) * loop)]
        if arr:
            frames[0] += b"\x22\x09"
        events = collections.defaultdict(list)
        algo = [0] * 6
        for j, (seq, u, v) in enumerate(parts):
            k = 0
            for d, x in seq:
                if x:
                    events[k].append((j, x))
                k += d
            assert k == head + loop
        bank = 0
        for k, f in enumerate(frames):
            ix = k if k < head + loop else head + (k - head) % loop
            for j, x in events[ix]:
                if j < 6 and j // 3 != bank:
                    bank = j // 3
                    f.extend((252 + bank, 0))
                if not arr:
                    f.extend(x)
                    continue
                for r, v in zip(x[::2], x[1::2]):
                    if r == 0xF9:
                        if v & 0x90 == 0x90 and 2 <= v & 15 < 13:
                            v -= 1
                    elif j < 6:
                        if 0xB0 <= r < 0xB3:
                            algo[j] = v & 7
                        elif 0xB3 <= r < 0xB7:
                            if j == 4:
                                if not v & 0x30:
                                    v |= 0x10
                            elif j not in (2, 5) and v & 7 == 0:
                                v |= 1
                        elif 0x40 <= r < 0x50:
                            tl = v & 127
                            if a[0x153A + 4 * algo[j] + (r - 64) // 4]:
                                if tl < 0x58:
                                    v = max(4, tl - 2)
                            elif algo[j] >= 4 and tl < 0x54:
                                v = max(8, tl - 2)
                        elif (0x34 <= r < 0x38 or 0x3C <= r < 0x40) and not v & 0x70:
                            v |= 0x10 if r < 0x38 else 0x50
                    f.extend((r, v))
            f.extend((255, 0))
        return tempo, head, loop, frames

    for n in range(12):
        dt, head, loop, frames = engine(n, arr, 1)
        port = 0
        decoded = []
        for f in frames:
            port, cmd = commands(f, port)
            decoded.append(cmd)
        # A one-time setup write at the loop boundary belongs in the intro.
        start = head + int(decoded[head] != decoded[head + loop])
        if decoded[start : head + loop] != decoded[start + loop : head + 2 * loop]:
            raise ValueError("unstable loop")
        yield n, encode(n, dt, start, loop, frames[: start + loop])
