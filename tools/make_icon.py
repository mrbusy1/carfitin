"""Generate assets/icon.ico (violet gradient + ruler mark) with no external deps."""
import math
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "icon.ico")
SIZE = 256


def clamp(v, a=0.0, b=1.0):
    return max(a, min(b, v))


def sd_round_box(x, y, hx, hy, r):
    qx = abs(x) - hx + r
    qy = abs(y) - hy + r
    return math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - r


def sd_segment(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    wx, wy = px - ax, py - ay
    t = clamp((wx * vx + wy * vy) / (vx * vx + vy * vy))
    return math.hypot(px - (ax + t * vx), py - (ay + t * vy))


def stroke(d, width):
    return clamp(0.5 - (abs(d) - width * 0.5))


def render():
    px = bytearray()
    for j in range(SIZE):
        for i in range(SIZE):
            x = (i + 0.5) - SIZE / 2
            y = (j + 0.5) - SIZE / 2
            # Background: rounded square, diagonal violet -> magenta gradient
            bg = sd_round_box(x, y, 116, 116, 54)
            a_bg = clamp(0.5 - bg)
            t = clamp((x + y + 232) / 464)
            r = int(86 + (194 - 86) * t)
            g = int(82 + (59 - 82) * t)
            b = int(230 + (208 - 230) * t)
            # soft glow
            glow = clamp(1 - math.hypot(x + 40, y + 40) / 190) * 0.16
            r, g, b = [min(255, int(c + 255 * glow)) for c in (r, g, b)]

            # Ruler body outline (white)
            body = stroke(sd_round_box(x, y, 40, 66, 20), 5.5)
            # Two curved car lines
            c1 = min(sd_segment(x, y, -26, -22, 0, -28), sd_segment(x, y, 0, -28, 26, -22))
            c2 = min(sd_segment(x, y, -26, 24, 0, 18), sd_segment(x, y, 0, 18, 26, 24))
            curve = max(stroke(c1, 4.0), stroke(c2, 4.0))
            # Measuring rails left and right
            left = max(
                stroke(sd_segment(x, y, -74, -68, -74, 68), 4.0),
                stroke(sd_segment(x, y, -82, -68, -66, -68), 3.4),
                stroke(sd_segment(x, y, -82, 68, -66, 68), 3.4),
            )
            right = max(
                stroke(sd_segment(x, y, 74, -68, 74, 68), 4.0),
                stroke(sd_segment(x, y, 66, -68, 82, -68), 3.4),
                stroke(sd_segment(x, y, 66, 68, 82, 68), 3.4),
            )
            mark = max(body, curve, left, right)
            alpha = a_bg
            rr = int(r * (1 - mark) + 255 * mark)
            gg = int(g * (1 - mark) + 255 * mark)
            bb = int(b * (1 - mark) + 255 * mark)
            px += bytes((rr, gg, bb, int(alpha * 255)))
    return bytes(px)


def png_chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


def make_png(raw):
    # RGBA scanlines with filter byte 0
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
    # ICO with one 256x256 PNG image
    header = struct.pack("<HHH", 0, 1, 1)
    entry = struct.pack("<BBBBHHII", SIZE % 256, SIZE % 256, 0, 0, 1, 32, len(png), 22)
    with open(OUT, "wb") as f:
        f.write(header + entry + png)
    print("wrote", OUT, os.path.getsize(OUT), "bytes")
