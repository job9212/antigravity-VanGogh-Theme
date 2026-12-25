from __future__ import annotations

import argparse
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

from generate_almond import (
    PAPER as PAPER_LIGHT,
    blend_topright_bar_blur_and_sky,
    build_almond_assets,
    encode_webp,
    make_plugin_chat_svg,
    print_summary,
    write_assets,
)

NIGHT_DARK = np.array([16.0, 20.0, 23.0], dtype=np.float32) / 255.0
WHEAT_CREAM_GLAZE = np.array([239.0, 229.0, 206.0], dtype=np.float32) / 255.0
WHEAT_GOLD = np.array([202.0, 166.0, 102.0], dtype=np.float32) / 255.0
STARRY_MIDNIGHT_GLAZE = np.array([22.0, 32.0, 46.0], dtype=np.float32) / 255.0


def sample_topright_composited_rgb(
    rgba: Image.Image,
    base_bg: np.ndarray,
    glaze_tint: np.ndarray,
    glaze_weight: float = 0.18,
) -> tuple[np.ndarray, str]:
    arr = np.asarray(rgba, dtype=np.float32) / 255.0
    alpha = arr[:42, -160:, 3:4]
    composited = arr[:42, -160:, :3] * alpha + base_bg * (1.0 - alpha)
    mean = composited.mean(axis=(0, 1))
    target = np.clip(mean * (1.0 - glaze_weight) + glaze_tint * glaze_weight, 0.0, 1.0)
    rgb255 = (target * 255.0).round().astype(int)
    hex_str = "#{:02X}{:02X}{:02X}".format(int(rgb255[0]), int(rgb255[1]), int(rgb255[2]))
    return target.astype(np.float32), hex_str


def build_home_rgba(rgb: np.ndarray, peak_alpha: float = 0.68) -> Image.Image:
    height, width = rgb.shape[:2]
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    yn = yy / (height - 1)
    xn = xx / (width - 1)
    t_top = np.clip(yn / 0.04, 0.0, 1.0)
    top_breath = 0.86 + 0.14 * (0.5 * (1.0 - np.cos(np.pi * t_top)))
    t_v = np.clip((yn - 0.34) / (0.84 - 0.34), 0.0, 1.0)
    v_fade = np.power(0.5 * (1.0 + np.cos(np.pi * t_v)), 1.06)
    dx = (xn - 0.56) / 0.24
    dy = (yn - 0.44) / 0.18
    center_clear = 1.0 - 0.22 * np.exp(-2.0 * (dx * dx + dy * dy))
    bottom_guard = np.clip((0.88 - yn) / 0.06, 0.0, 1.0)
    alpha = np.clip(peak_alpha * top_breath * v_fade * center_clear * bottom_guard, 0.0, peak_alpha + 0.04)
    rgba = np.dstack([
        (rgb * 255.0).round().astype(np.uint8),
        (alpha * 255.0).round().astype(np.uint8),
    ])
    return Image.fromarray(rgba, mode="RGBA")


def build_corner_rgba(rgb: np.ndarray, side: str, peak_alpha: float = 0.72) -> Image.Image:
    ch, cw = rgb.shape[:2]
    yy, xx = np.mgrid[0:ch, 0:cw].astype(np.float32)
    xn = xx / (cw - 1)
    yn = yy / (ch - 1)
    dx = xn if side == "tl" else (1.0 - xn)
    dy = yn

    if side == "tl":
        s = np.power(dx / 0.98, 1.32) + np.power(dy / 0.94, 1.24)
        t = np.clip((s - 0.14) / (1.02 - 0.14), 0.0, 1.0)
        fade = np.power(0.5 * (1.0 + np.cos(np.pi * t)), 1.35)
        guard_x = np.clip((1.0 - dx) / 0.24, 0.0, 1.0)
        guard_y = np.clip((1.0 - dy) / 0.22, 0.0, 1.0)
    else:
        s = np.power(dx / 0.99, 1.15) + np.power(dy / 0.99, 1.15)
        t = np.clip((s - 0.06) / (1.00 - 0.06), 0.0, 1.0)
        fade = np.power(0.5 * (1.0 + np.cos(np.pi * t)), 1.48)
        guard_x = np.clip((1.0 - dx) / 0.28, 0.0, 1.0)
        guard_y = np.clip((1.0 - dy) / 0.28, 0.0, 1.0)

    top_ease = 0.88 + 0.12 * np.clip(yn / 0.08, 0.0, 1.0)
    alpha = np.clip(peak_alpha * top_ease * fade * guard_x * guard_y, 0.0, peak_alpha + 0.03)
    rgba = np.dstack([
        (rgb * 255.0).round().astype(np.uint8),
        (alpha * 255.0).round().astype(np.uint8),
    ])
    return Image.fromarray(rgba, mode="RGBA")


def grade_wheatfield_pastel(
    pil_img: Image.Image,
    chroma_keep: float = 0.42,
    lift: float = 0.44,
    sharpen_pct: int = 112,
    grain_sigma: float = 0.0042,
) -> np.ndarray:
    img = pil_img.convert("RGB")
    if sharpen_pct > 0:
        img = img.filter(ImageFilter.UnsharpMask(radius=1.1, percent=sharpen_pct, threshold=3))
    arr = np.asarray(img, dtype=np.float32) / 255.0
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
    warm_neutral = np.stack([luminance * 1.022, luminance * 0.996, luminance * 0.935], axis=-1)

    blue_w = np.clip((b - r) * 2.0, 0.0, 1.0)[..., None]
    warmed = np.stack(
        [
            np.clip(r * 1.05 + 0.12 * g + 0.12 * b, 0.0, 1.0),
            np.clip(r * 0.06 + g * 0.96 + 0.04 * b, 0.0, 1.0),
            np.clip(r * 0.05 + g * 0.08 + b * 0.80, 0.0, 1.0),
        ],
        axis=-1,
    )
    arr_w = arr * (1.0 - 0.56 * blue_w) + warmed * (0.56 * blue_w)
    cloud_w = np.clip((luminance - 0.62) / 0.28, 0.0, 1.0)
    cypress_w = np.clip((0.38 - luminance) / 0.26, 0.0, 1.0)
    eff_chroma = np.clip(chroma_keep + 0.12 * cypress_w + 0.06 * cloud_w, 0.0, 0.70)[..., None]
    desat = warm_neutral * (1.0 - eff_chroma) + arr_w * eff_chroma
    desat = np.power(np.clip(desat, 0.0, 1.0), 0.84)

    glaze_w = np.clip(1.0 - cloud_w * 0.55 - cypress_w * 0.45, 0.0, 1.0)[..., None]
    desat = desat * (1.0 - 0.24 * glaze_w) + WHEAT_CREAM_GLAZE * (0.24 * glaze_w)
    eff_lift = lift * (1.0 - 0.26 * cypress_w - 0.22 * cloud_w)[..., None]
    graded = desat * (1.0 - eff_lift) + PAPER_LIGHT * eff_lift
    gold_w = np.clip((r - b) * 1.8, 0.0, 1.0)[..., None]
    graded = graded * (1.0 - 0.07 * gold_w) + WHEAT_GOLD * (0.07 * gold_w)

    if grain_sigma > 0:
        rng = np.random.default_rng(1889)
        noise = rng.normal(0.0, grain_sigma, size=graded.shape).astype(np.float32)
        graded = np.clip(graded + noise, 0.0, 1.0)
    return graded


def build_wheat_bottom_svg(width: int, height: int, side: str) -> str:
    is_left = side == "bl"
    if is_left:
        cx_m, rx_m = "14%", "84%"
        cx_k, rx_k = "12%", "84%"
        stalks = """
    <g fill="none" stroke="#8C7752" stroke-linecap="round">
      <!-- Graceful wind-bent Provençal wheat stalks -->
      <path d="M 74,250 C 82,202 106,162 142,134" stroke-width="1.0" stroke-opacity="0.34"/>
      <path d="M 156,250 C 166,214 192,186 226,166" stroke-width="0.95" stroke-opacity="0.30"/>
      <path d="M 248,250 C 260,224 286,204 318,192" stroke-width="0.9" stroke-opacity="0.26"/>
      <path d="M 342,250 C 354,232 376,220 404,214" stroke-width="0.85" stroke-opacity="0.22"/>
      <!-- Slender swaying blades -->
      <path d="M 96,250 C 102,226 118,208 134,198" stroke-width="0.75" stroke-opacity="0.24"/>
      <path d="M 192,250 C 202,232 218,220 238,214" stroke-width="0.7" stroke-opacity="0.20"/>
    </g>
    <g fill="#C6A468" fill-opacity="0.36" stroke="#8C7752" stroke-opacity="0.32" stroke-width="0.65">
      <!-- Wheat ear grains along top curves -->
      <ellipse cx="122" cy="151" rx="5.2" ry="2.1" transform="rotate(-38 122 151)"/>
      <ellipse cx="131" cy="143" rx="5.0" ry="2.0" transform="rotate(-35 131 143)"/>
      <ellipse cx="140" cy="136" rx="4.6" ry="1.9" transform="rotate(-32 140 136)"/>
      <ellipse cx="128" cy="154" rx="4.8" ry="1.9" transform="rotate(-14 128 154)"/>
      <ellipse cx="137" cy="147" rx="4.5" ry="1.8" transform="rotate(-12 137 147)"/>

      <ellipse cx="206" cy="179" rx="4.8" ry="1.9" transform="rotate(-30 206 179)"/>
      <ellipse cx="216" cy="172" rx="4.6" ry="1.8" transform="rotate(-27 216 172)"/>
      <ellipse cx="225" cy="167" rx="4.2" ry="1.7" transform="rotate(-24 225 167)"/>
      <ellipse cx="212" cy="182" rx="4.4" ry="1.7" transform="rotate(-8 212 182)"/>

      <ellipse cx="300" cy="199" rx="4.4" ry="1.7" transform="rotate(-22 300 199)"/>
      <ellipse cx="310" cy="195" rx="4.1" ry="1.6" transform="rotate(-18 310 195)"/>
      <ellipse cx="319" cy="192" rx="3.8" ry="1.5" transform="rotate(-14 319 192)"/>
    </g>"""
    else:
        wide = width >= 500
        cx_m, rx_m = ("86%", "84%") if wide else ("100%", "92%")
        cx_k, rx_k = ("88%", "84%") if wide else ("100%", "90%")
        ox = width
        if wide:
            stalks = f"""
    <g fill="none" stroke="#8C7752" stroke-linecap="round">
      <path d="M {ox-74},250 C {ox-82},202 {ox-106},162 {ox-142},134" stroke-width="1.0" stroke-opacity="0.34"/>
      <path d="M {ox-158},250 C {ox-168},214 {ox-194},186 {ox-228},166" stroke-width="0.95" stroke-opacity="0.30"/>
      <path d="M {ox-254},250 C {ox-266},224 {ox-292},204 {ox-324},192" stroke-width="0.9" stroke-opacity="0.26"/>
      <path d="M {ox-356},250 C {ox-368},232 {ox-390},220 {ox-418},214" stroke-width="0.85" stroke-opacity="0.22"/>
    </g>
    <g fill="#C6A468" fill-opacity="0.36" stroke="#8C7752" stroke-opacity="0.32" stroke-width="0.65">
      <ellipse cx="{ox-122}" cy="151" rx="5.2" ry="2.1" transform="rotate(38 {ox-122} 151)"/>
      <ellipse cx="{ox-131}" cy="143" rx="5.0" ry="2.0" transform="rotate(35 {ox-131} 143)"/>
      <ellipse cx="{ox-140}" cy="136" rx="4.6" ry="1.9" transform="rotate(32 {ox-140} 136)"/>
      <ellipse cx="{ox-208}" cy="179" rx="4.8" ry="1.9" transform="rotate(30 {ox-208} 179)"/>
      <ellipse cx="{ox-218}" cy="172" rx="4.6" ry="1.8" transform="rotate(27 {ox-218} 172)"/>
      <ellipse cx="{ox-306}" cy="199" rx="4.4" ry="1.7" transform="rotate(22 {ox-306} 199)"/>
      <ellipse cx="{ox-316}" cy="195" rx="4.1" ry="1.6" transform="rotate(18 {ox-316} 195)"/>
    </g>"""
        else:
            stalks = f"""
    <g fill="none" stroke="#8C7752" stroke-linecap="round">
      <path d="M {ox-62},230 C {ox-70},188 {ox-92},154 {ox-124},130" stroke-width="1.0" stroke-opacity="0.34"/>
      <path d="M {ox-132},230 C {ox-142},198 {ox-166},174 {ox-196},158" stroke-width="0.92" stroke-opacity="0.28"/>
      <path d="M {ox-204},230 C {ox-214},210 {ox-234},196 {ox-258},188" stroke-width="0.85" stroke-opacity="0.22"/>
    </g>
    <g fill="#C6A468" fill-opacity="0.36" stroke="#8C7752" stroke-opacity="0.32" stroke-width="0.65">
      <ellipse cx="{ox-106}" cy="144" rx="4.9" ry="2.0" transform="rotate(36 {ox-106} 144)"/>
      <ellipse cx="{ox-115}" cy="137" rx="4.6" ry="1.9" transform="rotate(32 {ox-115} 137)"/>
      <ellipse cx="{ox-124}" cy="131" rx="4.3" ry="1.8" transform="rotate(28 {ox-124} 131)"/>
      <ellipse cx="{ox-178}" cy="168" rx="4.5" ry="1.8" transform="rotate(26 {ox-178} 168)"/>
      <ellipse cx="{ox-188}" cy="162" rx="4.2" ry="1.7" transform="rotate(22 {ox-188} 162)"/>
    </g>"""

    uid = f"wf_{side}_{width}"
    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">
  <defs>
    <radialGradient id="m_{uid}" cx="{cx_m}" cy="100%" rx="{rx_m}" ry="92%" gradientUnits="objectBoundingBox">
      <stop offset="0%" stop-color="#D6C79F" stop-opacity="0.22"/>
      <stop offset="42%" stop-color="#E5DCC2" stop-opacity="0.11"/>
      <stop offset="76%" stop-color="#EFEAD8" stop-opacity="0.03"/>
      <stop offset="100%" stop-color="#F4F1EA" stop-opacity="0"/>
    </radialGradient>
    <!-- Fixed-scale swirling Provençal wind-wave engraving pattern (48x18) -->
    <pattern id="p_{uid}" width="48" height="18" patternUnits="userSpaceOnUse">
      <g fill="none" stroke="#8E7B56" stroke-linecap="round">
        <path d="M 0,9 C 12,2 24,2 36,9 C 42,12.5 45,12.5 48,9" stroke-width="0.92" stroke-opacity="0.34"/>
        <path d="M 0,14.5 C 12,7.5 24,7.5 36,14.5 C 42,18 45,18 48,14.5" stroke-width="0.78" stroke-opacity="0.22"/>
        <path d="M -24,18 C -12,11 0,11 12,18" stroke-width="0.68" stroke-opacity="0.15"/>
        <path d="M 24,18 C 36,11 48,11 60,18" stroke-width="0.68" stroke-opacity="0.15"/>
      </g>
    </pattern>
    <radialGradient id="k_{uid}" cx="{cx_k}" cy="100%" rx="{rx_k}" ry="90%" gradientUnits="objectBoundingBox">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="1"/>
      <stop offset="46%" stop-color="#FFFFFF" stop-opacity="0.78"/>
      <stop offset="76%" stop-color="#FFFFFF" stop-opacity="0.24"/>
      <stop offset="94%" stop-color="#FFFFFF" stop-opacity="0.04"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="tg_{uid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#000000" stop-opacity="1"/>
      <stop offset="16%" stop-color="#000000" stop-opacity="0"/>
    </linearGradient>
    <mask id="mk_{uid}">
      <rect width="{width}" height="{height}" fill="url(#k_{uid})"/>
      <rect width="{width}" height="{height}" fill="url(#tg_{uid})"/>
    </mask>
  </defs>
  <rect width="{width}" height="{height}" fill="url(#m_{uid})"/>
  <rect width="{width}" height="{height}" fill="url(#p_{uid})" mask="url(#mk_{uid})"/>{stalks}
</svg>"""
    ET.fromstring(svg)
    return svg


def grade_starrynight_midnight(
    pil_img: Image.Image,
    chroma_keep: float = 0.68,
    dark_sink: float = 0.22,
    sharpen_pct: int = 126,
    grain_sigma: float = 0.004,
) -> np.ndarray:
    img = pil_img.convert("RGB")
    if sharpen_pct > 0:
        img = img.filter(ImageFilter.UnsharpMask(radius=1.1, percent=sharpen_pct, threshold=3))
    arr = np.asarray(img, dtype=np.float32) / 255.0
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
    night_neutral = np.stack([luminance * 0.86, luminance * 0.96, luminance * 1.12], axis=-1)

    star_w = np.clip((r - b) * 2.1 + np.clip((luminance - 0.52) * 1.8, 0.0, 1.0) * 0.45, 0.0, 1.0)
    eff_chroma = np.clip(chroma_keep + 0.14 * star_w, 0.0, 0.86)[..., None]
    desat = night_neutral * (1.0 - eff_chroma) + arr * eff_chroma
    darkened = np.power(np.clip(desat, 0.0, 1.0), 1.06) * 0.76
    amber = np.array([0.88, 0.70, 0.38], dtype=np.float32)
    amber_glow = amber * np.clip(luminance[..., None] * 0.88, 0.0, 0.85)
    darkened = darkened * (1.0 - 0.22 * star_w[..., None]) + amber_glow * (0.22 * star_w[..., None])
    eff_sink = dark_sink * (1.0 - 0.42 * star_w)[..., None]
    graded = darkened * (1.0 - eff_sink) + NIGHT_DARK * eff_sink
    graded = np.clip(graded, 0.0, 0.76)

    if grain_sigma > 0:
        rng = np.random.default_rng(188906)
        noise = rng.normal(0.0, grain_sigma, size=graded.shape).astype(np.float32)
        graded = np.clip(graded + noise, 0.0, 1.0)
    return graded


def build_starry_bottom_svg(width: int, height: int, side: str) -> str:
    is_left = side == "bl"
    if is_left:
        cx_m, rx_m = "14%", "84%"
        cx_k, rx_k = "12%", "84%"
        stars = """
    <g fill="none" stroke="#89A8C6" stroke-linecap="round">
      <circle cx="94" cy="176" r="14" stroke-opacity="0.22" stroke-width="0.75" stroke-dasharray="16 8"/>
      <circle cx="94" cy="176" r="24" stroke-opacity="0.12" stroke-width="0.65" stroke-dasharray="10 12"/>
      <circle cx="246" cy="204" r="11" stroke-opacity="0.20" stroke-width="0.7" stroke-dasharray="12 8"/>
      <circle cx="378" cy="222" r="9" stroke-opacity="0.16" stroke-width="0.65" stroke-dasharray="9 7"/>
    </g>
    <g fill="#E6C37B">
      <circle cx="94" cy="176" r="2.2" fill-opacity="0.66"/>
      <circle cx="94" cy="176" r="5.5" fill-opacity="0.14"/>
      <circle cx="246" cy="204" r="1.9" fill-opacity="0.58"/>
      <circle cx="246" cy="204" r="4.8" fill-opacity="0.12"/>
      <circle cx="378" cy="222" r="1.5" fill-opacity="0.48"/>
      <circle cx="164" cy="146" r="1.3" fill-opacity="0.44"/>
      <circle cx="48" cy="126" r="1.4" fill-opacity="0.46"/>
      <circle cx="312" cy="186" r="1.1" fill-opacity="0.38"/>
    </g>"""
    else:
        wide = width >= 500
        cx_m, rx_m = ("86%", "84%") if wide else ("100%", "92%")
        cx_k, rx_k = ("88%", "84%") if wide else ("100%", "90%")
        ox = width
        if wide:
            stars = f"""
    <g fill="none" stroke="#89A8C6" stroke-linecap="round">
      <circle cx="{ox-98}" cy="174" r="14" stroke-opacity="0.22" stroke-width="0.75" stroke-dasharray="16 8"/>
      <circle cx="{ox-98}" cy="174" r="24" stroke-opacity="0.12" stroke-width="0.65" stroke-dasharray="10 12"/>
      <circle cx="{ox-254}" cy="202" r="11" stroke-opacity="0.20" stroke-width="0.7" stroke-dasharray="12 8"/>
      <circle cx="{ox-392}" cy="222" r="9" stroke-opacity="0.16" stroke-width="0.65" stroke-dasharray="9 7"/>
    </g>
    <g fill="#E6C37B">
      <circle cx="{ox-98}" cy="174" r="2.2" fill-opacity="0.66"/>
      <circle cx="{ox-98}" cy="174" r="5.5" fill-opacity="0.14"/>
      <circle cx="{ox-254}" cy="202" r="1.9" fill-opacity="0.58"/>
      <circle cx="{ox-254}" cy="202" r="4.8" fill-opacity="0.12"/>
      <circle cx="{ox-392}" cy="222" r="1.5" fill-opacity="0.48"/>
      <circle cx="{ox-172}" cy="144" r="1.3" fill-opacity="0.44"/>
      <circle cx="{ox-52}" cy="124" r="1.4" fill-opacity="0.46"/>
    </g>"""
        else:
            stars = f"""
    <g fill="none" stroke="#89A8C6" stroke-linecap="round">
      <circle cx="{ox-88}" cy="166" r="13" stroke-opacity="0.22" stroke-width="0.75" stroke-dasharray="15 8"/>
      <circle cx="{ox-88}" cy="166" r="22" stroke-opacity="0.12" stroke-width="0.65" stroke-dasharray="9 11"/>
      <circle cx="{ox-188}" cy="198" r="10" stroke-opacity="0.18" stroke-width="0.68" stroke-dasharray="11 8"/>
    </g>
    <g fill="#E6C37B">
      <circle cx="{ox-88}" cy="166" r="2.1" fill-opacity="0.64"/>
      <circle cx="{ox-88}" cy="166" r="5.2" fill-opacity="0.14"/>
      <circle cx="{ox-188}" cy="198" r="1.7" fill-opacity="0.54"/>
      <circle cx="{ox-50}" cy="124" r="1.3" fill-opacity="0.42"/>
      <circle cx="{ox-142}" cy="152" r="1.1" fill-opacity="0.38"/>
    </g>"""

    uid = f"sn_{side}_{width}"
    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">
  <defs>
    <radialGradient id="m_{uid}" cx="{cx_m}" cy="100%" rx="{rx_m}" ry="92%" gradientUnits="objectBoundingBox">
      <stop offset="0%" stop-color="#2A466B" stop-opacity="0.34"/>
      <stop offset="44%" stop-color="#1D314C" stop-opacity="0.17"/>
      <stop offset="76%" stop-color="#141F30" stop-opacity="0.05"/>
      <stop offset="100%" stop-color="#101417" stop-opacity="0"/>
    </radialGradient>
    <!-- Fixed-scale concentric star-trail swirl lattice (44x22) -->
    <pattern id="p_{uid}" width="44" height="22" patternUnits="userSpaceOnUse">
      <g fill="none" stroke="#7E9EC0" stroke-width="0.88">
        <circle cx="0" cy="22" r="20.0" stroke-opacity="0.28"/>
        <circle cx="0" cy="22" r="13.8" stroke-opacity="0.18" stroke-dasharray="14 6"/>
        <circle cx="0" cy="22" r="7.8" stroke-opacity="0.12"/>
        <circle cx="44" cy="22" r="20.0" stroke-opacity="0.28"/>
        <circle cx="44" cy="22" r="13.8" stroke-opacity="0.18" stroke-dasharray="14 6"/>
        <circle cx="44" cy="22" r="7.8" stroke-opacity="0.12"/>
        <circle cx="22" cy="11" r="20.0" stroke-opacity="0.28"/>
        <circle cx="22" cy="11" r="13.8" stroke-opacity="0.18" stroke-dasharray="14 6"/>
        <circle cx="22" cy="11" r="7.8" stroke-opacity="0.12"/>
      </g>
    </pattern>
    <radialGradient id="k_{uid}" cx="{cx_k}" cy="100%" rx="{rx_k}" ry="90%" gradientUnits="objectBoundingBox">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="1"/>
      <stop offset="46%" stop-color="#FFFFFF" stop-opacity="0.78"/>
      <stop offset="76%" stop-color="#FFFFFF" stop-opacity="0.24"/>
      <stop offset="94%" stop-color="#FFFFFF" stop-opacity="0.04"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="tg_{uid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#000000" stop-opacity="1"/>
      <stop offset="16%" stop-color="#000000" stop-opacity="0"/>
    </linearGradient>
    <mask id="mk_{uid}">
      <rect width="{width}" height="{height}" fill="url(#k_{uid})"/>
      <rect width="{width}" height="{height}" fill="url(#tg_{uid})"/>
    </mask>
  </defs>
  <rect width="{width}" height="{height}" fill="url(#m_{uid})"/>
  <rect width="{width}" height="{height}" fill="url(#p_{uid})" mask="url(#mk_{uid})"/>{stars}
</svg>"""
    ET.fromstring(svg)
    return svg


def finish_raster_assets(
    home_raw: Image.Image,
    tr_raw: Image.Image,
    tr_wide_raw: Image.Image,
    tl_rgba: Image.Image,
    overlay_sky: np.ndarray,
) -> tuple[bytes, bytes, bytes, bytes, bytes]:
    home_rgba = blend_topright_bar_blur_and_sky(
        home_raw, overlay_sky, wco_w=154, bar_w=470, bar_h=42, wco_feather=118, bar_feather=104
    )
    tr_rgba = blend_topright_bar_blur_and_sky(tr_raw, overlay_sky)
    tr_wide_rgba = blend_topright_bar_blur_and_sky(
        tr_wide_raw, overlay_sky, bar_w=540, bar_feather=102
    )
    official_home = encode_webp(home_rgba, 82)
    home = encode_webp(home_rgba.resize((1120, 630), Image.Resampling.LANCZOS), 68)
    tl = encode_webp(tl_rgba, 70)
    tr = encode_webp(tr_rgba, 70)
    tr_wide = encode_webp(tr_wide_rgba, 70)
    return official_home, home, tl, tr, tr_wide


def build_wheatfield_assets(src: Image.Image) -> tuple[dict[str, bytes], str]:
    sw, sh = src.size
    home_crop = src.crop((0, 0, sw, int(sh * 0.72))).resize((1600, 900), Image.Resampling.LANCZOS)
    home_raw = build_home_rgba(grade_wheatfield_pastel(home_crop, chroma_keep=0.40, lift=0.46), peak_alpha=0.66)
    tl_crop = src.crop((0, 0, int(sw * 0.68), int(sh * 0.48))).resize((640, 320), Image.Resampling.LANCZOS)
    tl_rgba = build_corner_rgba(grade_wheatfield_pastel(tl_crop, chroma_keep=0.44, lift=0.38), "tl", peak_alpha=0.70)
    tr_crop = src.crop((int(sw * 0.42), 0, sw, int(sh * 0.56))).resize((540, 380), Image.Resampling.LANCZOS)
    tr_wide_crop = src.crop((int(sw * 0.24), 0, sw, int(sh * 0.56))).resize((720, 380), Image.Resampling.LANCZOS)
    tr_raw = build_corner_rgba(grade_wheatfield_pastel(tr_crop, chroma_keep=0.44, lift=0.38), "tr", peak_alpha=0.70)
    tr_wide_raw = build_corner_rgba(grade_wheatfield_pastel(tr_wide_crop, chroma_keep=0.44, lift=0.38), "tr", peak_alpha=0.70)

    glaze = PAPER_LIGHT * 0.76 + WHEAT_CREAM_GLAZE * 0.24
    sky_home, _ = sample_topright_composited_rgb(home_raw, PAPER_LIGHT, glaze, 0.20)
    sky_tile, _ = sample_topright_composited_rgb(tr_raw, PAPER_LIGHT, glaze, 0.20)
    overlay_sky = (sky_home * 0.5 + sky_tile * 0.5).astype(np.float32)
    rgb255 = (overlay_sky * 255.0).round().astype(int)
    overlay_hex = "#{:02X}{:02X}{:02X}".format(int(rgb255[0]), int(rgb255[1]), int(rgb255[2]))
    official_home, home, tl, tr, tr_wide = finish_raster_assets(home_raw, tr_raw, tr_wide_raw, tl_rgba, overlay_sky)

    bl = build_wheat_bottom_svg(580, 250, "bl").encode("utf-8")
    br = build_wheat_bottom_svg(360, 230, "br").encode("utf-8")
    br_wide = build_wheat_bottom_svg(640, 250, "br").encode("utf-8")
    chat = make_plugin_chat_svg(tl, tr, bl, br)
    return {
        "official-home.webp": official_home,
        "official-chat.svg": chat,
        "home.webp": home,
        "top-left.webp": tl,
        "top-right.webp": tr,
        "top-right-wide.webp": tr_wide,
        "bottom-left.svg": bl,
        "bottom-right.svg": br,
        "bottom-right-wide.svg": br_wide,
    }, overlay_hex


def build_starrynight_assets(src: Image.Image) -> tuple[dict[str, bytes], str]:
    sw, sh = src.size
    home_crop = src.crop((0, 0, sw, int(sh * 0.74))).resize((1600, 900), Image.Resampling.LANCZOS)
    home_raw = build_home_rgba(grade_starrynight_midnight(home_crop, chroma_keep=0.68, dark_sink=0.22), peak_alpha=0.72)
    tl_crop = src.crop((0, 0, int(sw * 0.64), int(sh * 0.48))).resize((640, 320), Image.Resampling.LANCZOS)
    tl_rgba = build_corner_rgba(grade_starrynight_midnight(tl_crop, chroma_keep=0.70, dark_sink=0.18), "tl", peak_alpha=0.76)
    tr_crop = src.crop((int(sw * 0.46), 0, sw, int(sh * 0.52))).resize((540, 380), Image.Resampling.LANCZOS)
    tr_wide_crop = src.crop((int(sw * 0.28), 0, sw, int(sh * 0.52))).resize((720, 380), Image.Resampling.LANCZOS)
    tr_raw = build_corner_rgba(grade_starrynight_midnight(tr_crop, chroma_keep=0.70, dark_sink=0.18), "tr", peak_alpha=0.76)
    tr_wide_raw = build_corner_rgba(grade_starrynight_midnight(tr_wide_crop, chroma_keep=0.70, dark_sink=0.18), "tr", peak_alpha=0.76)

    glaze = NIGHT_DARK * 0.40 + STARRY_MIDNIGHT_GLAZE * 0.60
    sky_home, _ = sample_topright_composited_rgb(home_raw, NIGHT_DARK, glaze, 0.22)
    sky_tile, _ = sample_topright_composited_rgb(tr_raw, NIGHT_DARK, glaze, 0.22)
    overlay_sky = (sky_home * 0.5 + sky_tile * 0.5).astype(np.float32)
    rgb255 = (overlay_sky * 255.0).round().astype(int)
    overlay_hex = "#{:02X}{:02X}{:02X}".format(int(rgb255[0]), int(rgb255[1]), int(rgb255[2]))
    official_home, home, tl, tr, tr_wide = finish_raster_assets(home_raw, tr_raw, tr_wide_raw, tl_rgba, overlay_sky)

    bl = build_starry_bottom_svg(580, 250, "bl").encode("utf-8")
    br = build_starry_bottom_svg(360, 230, "br").encode("utf-8")
    br_wide = build_starry_bottom_svg(640, 250, "br").encode("utf-8")
    chat = make_plugin_chat_svg(tl, tr, bl, br)
    return {
        "official-home.webp": official_home,
        "official-chat.svg": chat,
        "home.webp": home,
        "top-left.webp": tl,
        "top-right.webp": tr,
        "top-right-wide.webp": tr_wide,
        "bottom-left.svg": bl,
        "bottom-right.svg": br,
        "bottom-right-wide.svg": br_wide,
    }, overlay_hex


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generate all three Van Gogh theme asset sets.")
    parser.add_argument(
        "--source",
        required=True,
        type=Path,
        help="Directory containing almond.jpg, wheatfield_cypresses.jpg, and starry_night.jpg.",
    )
    parser.add_argument("--out", required=True, type=Path, help="Theme root; normally use themes.")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    builders = [
        ("almond-blossom", "almond.jpg", build_almond_assets),
        ("wheatfield-cypresses", "wheatfield_cypresses.jpg", build_wheatfield_assets),
        ("starry-night", "starry_night.jpg", build_starrynight_assets),
    ]
    for theme_id, filename, builder in builders:
        with Image.open(args.source / filename) as source:
            assets, overlay_hex = builder(source)
        write_assets(assets, args.out / theme_id / "assets")
        print(f"[{theme_id}]")
        print_summary(assets, overlay_hex)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
