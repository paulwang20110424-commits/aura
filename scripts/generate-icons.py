#!/usr/bin/env python3
"""
Generate AURA desktop application and tray icons using only the Python stdlib.

Outputs:
  - src-tauri/icons/icon.png        (1024x1024 RGBA)
  - src-tauri/icons/128x128@2x.png  (256x256 RGBA)
  - src-tauri/icons/128x128.png     (128x128 RGBA)
  - src-tauri/icons/32x32.png       (32x32 RGBA)
  - src-tauri/icons/tray-icon.png   (44x44 RGBA monochrome white template icon)
  - src-tauri/icons/icon.ico        (Windows multi-size ICO: 16, 32, 48, 256)
  - src-tauri/icons/icon.icns       (macOS ICNS: ic07, ic08, ic09, ic10)
  - public/aura-icon.png            (128x128 RGBA copy for UI branding)
"""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "src-tauri" / "icons"
PUBLIC_DIR = ROOT / "public"


def clamp01(v: float) -> float:
    return 0.0 if v <= 0.0 else (1.0 if v >= 1.0 else v)


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = clamp01((x - edge0) / (edge1 - edge0))
    return t * t * (3.0 - 2.0 * t)


def mix(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def encode_png_rgba(width: int, height: int, pixels: bytes) -> bytes:
    """Encode raw RGBA rows (width * height * 4 bytes) into a valid PNG."""
    stride = width * 4
    raw = bytearray()
    for y in range(height):
        raw.append(0)  # Filter type 0 (None)
        raw.extend(pixels[y * stride : (y + 1) * stride])
    compressed = zlib.compress(bytes(raw), level=9)
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + png_chunk(b"IHDR", ihdr)
        + png_chunk(b"IDAT", compressed)
        + png_chunk(b"IEND", b"")
    )


def squircle_sdf(px: float, py: float, half: float, power: float = 4.6) -> float:
    """Approximate Apple-style continuous-corner superellipse SDF."""
    ax = abs(px) / half
    ay = abs(py) / half
    val = (ax**power + ay**power) ** (1.0 / power)
    return (val - 1.0) * half


def render_app_icon(size: int) -> bytes:
    """Render the AURA luminous glass orb inside a dark obsidian squircle."""
    buf = bytearray(size * size * 4)
    aa = 1.6 / size
    sq_half = 0.435  # subtle macOS icon grid padding

    for y in range(size):
        ny = (y + 0.5) / size - 0.5
        for x in range(size):
            nx = (x + 0.5) / size - 0.5
            idx = (y * size + x) * 4

            # Rounded obsidian squircle mask
            d_sq = squircle_sdf(nx, ny, sq_half, 4.5)
            mask = 1.0 - smoothstep(-aa, aa, d_sq)
            if mask <= 0.001:
                continue

            # Subtle vertical ambient gradient for the obsidian tile
            bg_grad = clamp01(0.5 - ny * 0.9)
            r = mix(10.0, 24.0, bg_grad)
            g = mix(12.0, 28.0, bg_grad)
            b = mix(20.0, 42.0, bg_grad)

            # Soft ambient aurora halo behind orb
            dist = math.hypot(nx, ny)
            halo = math.exp(-((dist / 0.34) ** 2))
            r += halo * 38.0
            g += halo * 66.0
            b += halo * 120.0

            # Outer subtle specular ring
            ring_d = abs(dist - 0.295)
            ring = math.exp(-((ring_d / 0.012) ** 2)) * 0.42
            r += ring * 130.0
            g += ring * 195.0
            b += ring * 255.0

            # Inner luminous glass orb
            orb_r = 0.235
            orb_mask = 1.0 - smoothstep(orb_r - aa * 1.4, orb_r + aa * 1.4, dist)
            if orb_mask > 0.001:
                u = nx / orb_r
                v = ny / orb_r
                rr = u * u + v * v
                z = math.sqrt(max(0.0, 1.0 - rr))

                # Swirled aurora chromatic field (cyan -> sapphire -> violet -> warm pearl)
                angle = math.atan2(v, u)
                wave1 = 0.5 + 0.5 * math.sin(angle * 2.0 + u * 2.1 - v * 1.7 + 0.6)
                wave2 = 0.5 + 0.5 * math.cos(angle * 1.0 - v * 2.4 - u * 1.2)

                or_r = mix(46.0, 178.0, wave1 * 0.7 + wave2 * 0.3)
                or_g = mix(168.0, 118.0, wave1 * 0.45) + wave2 * 52.0
                or_b = mix(255.0, 248.0, wave2 * 0.5)

                # Core brightness & Fresnel rim
                fresnel = (1.0 - z) ** 2.1
                spec_d = math.hypot(u + 0.34, v + 0.38)
                spec = math.exp(-((spec_d / 0.32) ** 2)) * 0.85
                sub_d = math.hypot(u - 0.28, v - 0.30)
                sub = math.exp(-((sub_d / 0.45) ** 2)) * 0.35

                or_r = or_r * (0.48 + 0.52 * z) + fresnel * 145.0 + spec * 215.0 + sub * 80.0
                or_g = or_g * (0.48 + 0.52 * z) + fresnel * 205.0 + spec * 235.0 + sub * 115.0
                or_b = or_b * (0.55 + 0.45 * z) + fresnel * 255.0 + spec * 255.0 + sub * 165.0

                r = mix(r, or_r, orb_mask)
                g = mix(g, or_g, orb_mask)
                b = mix(b, or_b, orb_mask)

            # Fine inner tile rim highlight (glass bevel)
            bevel = math.exp(-(((d_sq + 0.008) / 0.006) ** 2)) * (0.28 + 0.30 * clamp01(-ny * 2.2))
            r += bevel * 200.0
            g += bevel * 215.0
            b += bevel * 245.0

            buf[idx] = int(clamp01(r / 255.0) * 255.0 + 0.5)
            buf[idx + 1] = int(clamp01(g / 255.0) * 255.0 + 0.5)
            buf[idx + 2] = int(clamp01(b / 255.0) * 255.0 + 0.5)
            buf[idx + 3] = int(mask * 255.0 + 0.5)

    return encode_png_rgba(size, size, bytes(buf))


def render_tray_icon(size: int) -> bytes:
    """Render a crisp monochrome white template icon (concentric aura ring + core)."""
    buf = bytearray(size * size * 4)
    aa = 1.4 / size
    for y in range(size):
        ny = (y + 0.5) / size - 0.5
        for x in range(size):
            nx = (x + 0.5) / size - 0.5
            idx = (y * size + x) * 4
            dist = math.hypot(nx, ny)

            # Outer ring
            outer_r = 0.37
            ring_w = 0.075
            ring_alpha = 1.0 - smoothstep(ring_w - aa, ring_w + aa, abs(dist - outer_r))

            # Inner core dot
            core_r = 0.145
            core_alpha = 1.0 - smoothstep(core_r - aa, core_r + aa, dist)

            alpha = max(ring_alpha, core_alpha)
            if alpha > 0.001:
                buf[idx] = 255
                buf[idx + 1] = 255
                buf[idx + 2] = 255
                buf[idx + 3] = int(clamp01(alpha) * 255.0 + 0.5)

    return encode_png_rgba(size, size, bytes(buf))


def build_ico(images: list[tuple[int, bytes]]) -> bytes:
    """Build a valid Windows ICO file containing PNG-encoded frames."""
    count = len(images)
    header = struct.pack("<HHH", 0, 1, count)
    offset = 6 + 16 * count
    entries = bytearray()
    payload = bytearray()
    for dim, png_bytes in images:
        w = 0 if dim >= 256 else dim
        h = 0 if dim >= 256 else dim
        entries += struct.pack(
            "<BBBBHHII",
            w,
            h,
            0,  # color palette
            0,  # reserved
            1,  # color planes
            32,  # bits per pixel
            len(png_bytes),
            offset,
        )
        payload += png_bytes
        offset += len(png_bytes)
    return header + bytes(entries) + bytes(payload)


def build_icns(chunks: list[tuple[bytes, bytes]]) -> bytes:
    """Build a valid macOS ICNS container using PNG-backed OSType entries."""
    body = bytearray()
    for ostype, png_bytes in chunks:
        assert len(ostype) == 4
        body += ostype + struct.pack(">I", 8 + len(png_bytes)) + png_bytes
    total_len = 8 + len(body)
    return b"icns" + struct.pack(">I", total_len) + bytes(body)


def main() -> None:
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)

    print("Rendering AURA app icons...")
    sizes = {16: None, 32: None, 48: None, 128: None, 256: None, 512: None, 1024: None}
    for s in sizes:
        sizes[s] = render_app_icon(s)

    (ICONS_DIR / "32x32.png").write_bytes(sizes[32])
    (ICONS_DIR / "128x128.png").write_bytes(sizes[128])
    (ICONS_DIR / "128x128@2x.png").write_bytes(sizes[256])
    (ICONS_DIR / "icon.png").write_bytes(sizes[1024])
    (PUBLIC_DIR / "aura-icon.png").write_bytes(sizes[128])

    tray_png = render_tray_icon(44)
    (ICONS_DIR / "tray-icon.png").write_bytes(tray_png)

    ico_bytes = build_ico([(16, sizes[16]), (32, sizes[32]), (48, sizes[48]), (256, sizes[256])])
    (ICONS_DIR / "icon.ico").write_bytes(ico_bytes)

    icns_bytes = build_icns([
        (b"ic07", sizes[128]),
        (b"ic08", sizes[256]),
        (b"ic09", sizes[512]),
        (b"ic10", sizes[1024]),
    ])
    (ICONS_DIR / "icon.icns").write_bytes(icns_bytes)

    print("Generated icons in", ICONS_DIR)
    for p in sorted(ICONS_DIR.iterdir()):
        print(f"  {p.name:20s} {p.stat().st_size:8d} bytes")


if __name__ == "__main__":
    main()
