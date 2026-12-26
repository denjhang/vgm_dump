"""VGM release tools: extract supported builds and verify complete packaged sets."""

import argparse
import gzip
import hashlib
import io
import json
import struct
import sys
import zipfile
from pathlib import Path

catalog = json.loads(Path(__file__).with_name("catalog.json").read_text("utf8"))
revisions = {
    "lag": "b95c9fbaa2932c40e120ee35020897fd02528187a4a3bfe966e9e333e1776c0b",
    "lilly": "8a0bcad0f800f2fd309b4b68230abcd187f4842623b62238bb759d2253656e92",
    "cho": "61e12dd940b25a90c4fd06533358b8de5408696fda6de3eac467f4dc32a035f9",
    "ct": "94f52e9cfc55af7394a042827abc5e9a13c0567bef186ca1db71464d54d33a12",
    "ff": "ef41cbc56139aa2484d371872b68a30f30f009ce1c23cd03e0ff80f8478fa929",
    "ffs": "e7b53995690c55dbb1fbe95349a0dce5fe3ed6106d5610d1cd394f93dda43fea",
    "gga3": "9fdfba84bbd953e0126c4eb2fb7947c3bb70d536dc1722f38cb339993a4b16c0",
}


def sha(b):
    return hashlib.sha256(b).hexdigest()


def require(test, msg):
    if not test:
        raise ValueError(msg)


def read_input(key, path):
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as z:
            valid = [
                i
                for i in z.infolist()
                if (
                    i.filename.split("/")[-1] == "testrom.bin"
                    if key == "ct"
                    else i.filename.lower().endswith(
                        {"ffs": ".gg", "gga3": ".sms"}.get(key, ".rom")
                    )
                )
            ]
            require(
                len(valid) == 1 and valid[0].file_size <= 32 * 1024**2,
                "Expected one matching image in ZIP",
            )
            b = z.read(valid[0])
    else:
        require(path.stat().st_size <= 32 * 1024**2, "Image too large")
        b = path.read_bytes()
    require(
        sha(b) == revisions[key],
        f"Unsupported {key} revision. Expected SHA-256 {revisions[key]}, got {sha(b)}",
    )
    return b


def tag(data, fields):
    require(len(fields) == 11 and not any("\0" in x for x in fields), "Invalid GD3")
    b = bytearray(data)
    struct.pack_into("<I", b, 20, len(b) - 20)
    payload = ("\0".join(fields) + "\0").encode("utf-16le")
    b += b"Gd3 " + struct.pack("<II", 0x100, len(payload)) + payload
    struct.pack_into("<I", b, 4, len(b) - 4)
    return bytes(b)


def decode(raw):
    # The expansion bound also applies to VGZ inside ZIP.
    if raw.startswith(b"\x1f\x8b"):
        with gzip.GzipFile(fileobj=io.BytesIO(raw)) as f:
            raw = f.read(32 * 1024**2 + 1)
    require(
        64 <= len(raw) <= 32 * 1024**2 and raw[:4] == b"Vgm ", "Bad VGM header or size"
    )

    def u(p):
        return struct.unpack_from("<I", raw, p)[0]

    end = 20 + u(20)
    require(
        u(4) == len(raw) - 4
        and 64 <= end <= len(raw) - 12
        and raw[end : end + 4] == b"Gd3 ",
        "Bad file or GD3 offset",
    )
    require(end + 12 + u(end + 8) == len(raw), "Bad GD3 length")
    h = raw[end + 12 :].decode("utf-16le").split("\0")
    require(len(h) == 12 and not h[-1], "Bad GD3 field count")
    return raw, h[:-1]


def write_track(b, track):
    result = tag(b, track["gd3"])
    require(sha(result) == track["sha256"], "Capture differs: " + track["filename"])
    return result


def extract(kind, path, out):
    key = kind.split("-")[0]
    rom = read_input(key, path)
    require(not out.exists(), "Choose a new output directory")
    if key in ("ffs", "gga3"):
        import gamegear

        it = gamegear.dump(key, rom, catalog[key]["tracks"])
    elif key in ("ct", "ff"):
        import xgm

        it = xgm.dump(key, rom)
    elif key == "cho":
        import cho

        it = cho.dump(rom, kind == "cho-arranged")
    else:
        import msx

        it = msx.dump(rom, key == "lag")
    songs = catalog[kind]["tracks"]
    byid = {t["id"]: t for t in songs}
    files = {}
    for i, b in it:
        tr = byid[i]
        files[tr["filename"]] = gzip.compress(write_track(b, tr), 9, mtime=0)
    require(len(files) == len(songs), "Missing tracks")
    out.mkdir(parents=True)
    for name, b in files.items():
        (out / name).write_bytes(b)
    playlist = "".join(t["filename"] + "\r\n" for t in songs)
    (out / (catalog[kind]["folder"] + ".m3u")).write_bytes(playlist.encode("ascii"))
    print(f"{kind}: {len(songs)} verified VGZ files in {out}")


def verify(z):
    names = z.namelist()
    require(
        len(names) == len(set(names))
        and all("/" not in n and "\\" not in n and n.isascii() for n in names),
        "Invalid ZIP names",
    )
    require(sum(x.file_size for x in z.infolist()) < 64 * 1024**2, "ZIP too large")

    def single(ext):
        hits = [n for n in names if n.lower().endswith(ext)]
        require(len(hits) == 1, "Expected one " + ext)
        return z.read(hits[0])

    has_png = any(n.lower().endswith(".png") for n in names)
    if has_png:
        require(single(".png").startswith(b"\x89PNG\r\n\x1a\n"), "Bad PNG")
    single(".txt").decode("ascii")
    playlist = single(".m3u").decode("ascii").splitlines()
    require(
        sorted(n for n in names if n.endswith(".vgz")) == playlist
        and len(names) == len(playlist) + 2 + has_png,
        "Unexpected files or playlist order",
    )
    candidates = [
        v for v in catalog.values()
        if v.get("screenshot", True) == has_png
        and [t["filename"] for t in v["tracks"]] == playlist
        and all(
            name in names and sha(z.read(name)) == digest
            for name, digest in v.get("extras", {}).items()
        )
    ]
    for n, name in enumerate(playlist):
        b, h = decode(z.read(name))
        dig = sha(b)
        candidates = [
            v
            for v in candidates
            if v["tracks"][n]["sha256"] == dig and v["tracks"][n]["gd3"] == h
        ]
        require(candidates, "Unexpected order, title or content: " + name)
    require(len(candidates) == 1, "Unrecognized package")
    return candidates[0]["folder"], len(playlist)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(required=True, dest="action")
    e = sub.add_parser("extract", help="Export a supported local game image")
    e.add_argument(
        "kind", choices=["lag", "lilly", "cho-original", "cho-arranged", "ct", "ff", "ffs", "gga3"]
    )
    e.add_argument("image", type=Path)
    e.add_argument("output", type=Path)
    v = sub.add_parser("verify", help="Check release packages against the catalog")
    v.add_argument("archives", type=Path, nargs="+")
    p = sub.add_parser("pack", help="Repack a verified release folder")
    p.add_argument("folder", type=Path)
    p.add_argument("output", type=Path)
    i = sub.add_parser("inspect", help="Print GD3 and sample counts as JSON")
    i.add_argument("file", type=Path)
    args = parser.parse_args()
    if args.action == "extract":
        require(__debug__, "Run Python without -O")
        extract(args.kind, args.image, args.output)
    elif args.action == "verify":
        for path in args.archives:
            with zipfile.ZipFile(path) as z:
                print(*verify(z))
    elif args.action == "pack":
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for path in sorted(args.folder.iterdir()):
                require(path.is_file() and not path.is_symlink(), "Unexpected path")
                z.write(path, path.name)
        with zipfile.ZipFile(buf) as z:
            print(*verify(z))
        with args.output.open("xb") as f:
            f.write(buf.getvalue())
    else:
        b, fields = decode(args.file.read_bytes())
        names = [
            "title",
            "title_local",
            "game",
            "game_local",
            "system",
            "system_local",
            "artist",
            "artist_local",
            "date",
            "creator",
            "notes",
        ]
        print(
            json.dumps(
                dict(zip(names, fields))
                | {
                    "samples": struct.unpack_from("<I", b, 24)[0],
                    "loop_samples": struct.unpack_from("<I", b, 32)[0],
                },
                indent=2,
            )
        )


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, zipfile.BadZipFile, KeyError, struct.error) as exc:
        sys.exit(f"vgmkit: {exc}")
