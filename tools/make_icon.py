"""Generate assets/icon.ico for Carfitin with no external deps.

Mark: a caliper "C" (measuring jaw) wrapped around a car silhouette, on the
violet -> magenta gradient the app already uses. The same shape is mirrored as
the #i-mark symbol in index.html.
"""
import math
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "icon.ico")
SIZE = 256
CX = CY = SIZE / 2


def clamp(v, a=0.0, b=1.0):
    return max(a, min(b, v))


def sd_round_box(x, y, hx, hy, r):
    qx = abs(x) - hx + r
    qy = abs(y) - hy + r
    return math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - r


def fill(d):
    return clamp(0.5 - d)


def ring(x, y, cx, cy, radius, width):
    return abs(math.hypot(x - cx, y - cy) - radius) - width * 0.5


def render():
    px = bytearray()
    for j in range(SIZE):
        for i in range(SIZE):
            x = (i + 0.5) - CX
            y = (j + 0.5) - CY

            # Background: rounded square, diagonal violet -> magenta gradient
            bg = sd_round_box(x, y, 116, 116, 54)
            a_bg = fill(bg)
            t = clamp((x + y + 232) / 464)
            r = int(86 + (194 - 86) * t)
            g = int(82 + (59 - 82) * t)
            b = int(230 + (208 - 230) * t)
            glow = clamp(1 - math.hypot(x + 40, y + 40) / 190) * 0.16
            r, g, b = [min(255, int(c + 255 * glow)) for c in (r, g, b)]

            # Caliper "C": ring with an opening on the right
            c_ring = ring(x, y, 0, 0, 74, 22)
            ang = abs(math.degrees(math.atan2(y, x)))
            gap = ang < 46
            c_mask = fill(c_ring) * (0.0 if gap else 1.0)

            # Car: solid side silhouette (body + roof + two wheels) so it stays
            # readable down to 16 px - holes and windows turn to mush at that size.
            body = sd_round_box(x, y, 46, 14, 8)
            roof = sd_round_box(x, y + 16, 26, 12, 8)
            wheels = min(math.hypot(x + 29, y - 18), math.hypot(x - 29, y - 18)) - 10

            car = max(fill(body), fill(roof), fill(wheels))

            mark = max(c_mask, car)
            alpha = max(a_bg, mark)
            rr = int(r * (1 - mark) + 255 * mark)
            gg = int(g * (1 - mark) + 255 * mark)
            bb = int(b * (1 - mark) + 255 * mark)
            px += bytes((rr, gg, bb, int(alpha * 255)))
    return bytes(px)


def png_chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


def make_png(raw):
    scan = bytearray()
    stride = SIZE * 4
    for j in range(SIZE):
        scan.append(0)
        scan += raw[j * stride:(j + 1) * stride]
    ihdr = struct.pack(">IIBBBBB", SIZE, SIZE, 8, 6, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr) +
            png_chunk(b"IDAT", zlib.compress(bytes(scan), 9)) + png_chunk(b"IEND", b""))


if __name__ == "__main__":
    png = make_png(render())
    header = struct.pack("<HHH", 0, 1, 1)
    entry = struct.pack("<BBBBHHII", SIZE % 256, SIZE % 256, 0, 0, 1, 32, len(png), 22)
    with open(OUT, "wb") as f:
        f.write(header + entry + png)
    print("wrote", OUT, os.path.getsize(OUT), "bytes")
