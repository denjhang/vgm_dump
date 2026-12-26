"""Capture the PSG and stereo ports of supported Game Gear arrangements."""

import os
import struct
import subprocess
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent


def dump(key, rom, tracks):
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder)
        exe = work / ("gg_log.exe" if os.name == "nt" else "gg_log")
        subprocess.run(
            [
                os.environ.get("CC", "gcc"), "-std=c99", "-O2",
                str(HERE / "gg_log.c"), str(HERE / "z80/z80.c"), "-o", str(exe),
            ],
            check=True,
        )
        (work / "image").write_bytes(rom)
        for track in tracks:
            frames, intro = track["frames"], track["loop_frame"]
            offset = subprocess.check_output(
                [str(exe), key, str(track["id"]), str(frames), str(intro)],
                cwd=work, timeout=45,
            )
            header = bytearray(64)
            header[:4] = b"Vgm "
            struct.pack_into("<II", header, 8, 0x150, 3579545)
            struct.pack_into("<I", header, 24, frames * 735)
            if intro >= 0:
                struct.pack_into("<II", header, 28, int(offset) + 36, (frames - intro) * 735)
            struct.pack_into("<IHB", header, 36, 60, 9, 16)
            struct.pack_into("<I", header, 52, 12)
            yield track["id"], header + (work / "commands").read_bytes()
