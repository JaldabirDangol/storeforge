"""Writes a 1600x1600 photo-like PNG (gradients and grain) to the given path."""
import random
import struct
import sys
import zlib

size = 1600
rng = random.Random(1)
grain = bytes(rng.randrange(24) for _ in range(size * 3 + 4096))
rows = bytearray()
for y in range(size):
    offset = rng.randrange(4096)
    row = bytearray(size * 3)
    for x in range(size):
        inside = (x - 800) ** 2 + (y - 800) ** 2 < 520**2
        base = (190, 110, 70) if inside else (225 - y // 20, 220 - x // 24, 205)
        for c in range(3):
            row[x * 3 + c] = min(255, base[c] + grain[offset + x * 3 + c])
    rows += b"\x00" + row


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


with open(sys.argv[1], "wb") as out:
    out.write(b"\x89PNG\r\n\x1a\n")
    out.write(chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)))
    out.write(chunk(b"IDAT", zlib.compress(bytes(rows), 6)))
    out.write(chunk(b"IEND", b""))
