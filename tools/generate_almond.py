from __future__ import annotations

import argparse
import base64
import hashlib
import io
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

PAPER = np.array([244.0, 241.0, 234.0], dtype=np.float32) / 255.0
APRICOT_GLAZE = np.array([234.0, 202.0, 174.0], dtype=np.float32) / 255.0
WARM_TERRACOTTA = np.array([204.0, 134.0, 98.0], dtype=np.float32) / 255.0


def grade_vangogh_warm_pastel(
    pil_img: Image.Image,
    chroma_keep: float = 0.42,
    lift: float = 0.40,
    sharpen_pct: int = 115,
    grain_sigma: float = 0.0045,
) -> np.ndarray:
    img = pil_img.convert("RGB")
    if sharpen_pct > 0:
        img = img.filter(ImageFilter.UnsharpMask(radius=1.1, percent=sharpen_pct, threshold=3))

    arr = np.asarray(img, dtype=np.float32) / 255.0
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
    warm_neutral = np.stack([luminance * 1.028, luminance * 0.992, luminance * 0.928], axis=-1)

    cyan_w = np.clip(((0.45 * g + 0.55 * b) - r) * 2.2, 0.0, 1.0)[..., None]
    shifted = np.stack(
        [
            np.clip(r * 1.06 + 0.16 * g + 0.12 * b, 0.0, 1.0),
            np.clip(r * 0.08 + g * 0.92 + 0.05 * b, 0.0, 1.0),
            np.clip(r * 0.06 + g * 0.10 + b * 0.74, 0.0, 1.0),
        ],
        axis=-1,
    )
    arr_warm = arr * (1.0 - 0.72 * cyan_w) + shifted * (0.72 * cyan_w)

    blossom_w = np.clip((luminance - 0.58) / 0.28, 0.0, 1.0)
    branch_w = np.clip((0.36 - luminance) / 0.24, 0.0, 1.0)
    eff_chroma = np.clip(chroma_keep + 0.12 * blossom_w + 0.06 * branch_w, 0.0, 0.72)[..., None]
    desat = warm_neutral * (1.0 - eff_chroma) + arr_warm * eff_chroma
    desat = np.power(np.clip(desat, 0.0, 1.0), 0.85)

    sky_w = np.clip(1.0 - blossom_w * 0.75 - branch_w * 0.55, 0.0, 1.0)[..., None]
    desat = desat * (1.0 - 0.28 * sky_w) + APRICOT_GLAZE * (0.28 * sky_w)
    eff_lift = lift * (1.0 - 0.30 * blossom_w - 0.22 * branch_w)[..., None]
    graded = desat * (1.0 - eff_lift) + PAPER * eff_lift

    warm_accent = np.clip((r - b) * 2.2 + 0.15 * blossom_w, 0.0, 1.0)[..., None]
    graded = graded * (1.0 - 0.08 * warm_accent) + WARM_TERRACOTTA * (0.08 * warm_accent)
    if grain_sigma > 0:
        rng = np.random.default_rng(1890)
        noise = rng.normal(0.0, grain_sigma, size=graded.shape).astype(np.float32)
        graded = np.clip(graded + noise, 0.0, 1.0)
    return graded


def encode_webp(rgba: Image.Image, quality: int) -> bytes:
    buffer = io.BytesIO()
    rgba.save(buffer, format="WEBP", quality=quality, method=6)
    return buffer.getvalue()


def sample_topright_composited_rgb(rgba: Image.Image) -> tuple[np.ndarray, str]:
    arr = np.asarray(rgba, dtype=np.float32) / 255.0
    alpha = arr[:42, -160:, 3:4]
    composited = arr[:42, -160:, :3] * alpha + PAPER * (1.0 - alpha)
    mean = composited.mean(axis=(0, 1))
    target = np.clip(mean * 0.80 + (PAPER * 0.72 + APRICOT_GLAZE * 0.28) * 0.20, 0.0, 1.0)
    rgb255 = (target * 255.0).round().astype(int)
    hex_str = "#{:02X}{:02X}{:02X}".format(int(rgb255[0]), int(rgb255[1]), int(rgb255[2]))
    return target.astype(np.float32), hex_str


def blend_topright_bar_blur_and_sky(
    rgba: Image.Image,
    overlay_sky: np.ndarray,
    wco_w: int = 150,
    bar_w: int = 460,
    bar_h: int = 40,
    wco_feather: int = 114,
    bar_feather: int = 98,
    blur_radius: float = 11.0,
) -> Image.Image:
    height, width = rgba.size[1], rgba.size[0]
    arr = np.asarray(rgba, dtype=np.float32) / 255.0
    rgb_pil = Image.fromarray((arr[..., :3] * 255.0).round().astype(np.uint8), mode="RGB")
    blurred_rgb = np.asarray(rgb_pil.filter(ImageFilter.GaussianBlur(radius=blur_radius)), dtype=np.float32) / 255.0
    mist_rgb = blurred_rgb * 0.45 + overlay_sky * 0.55
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)

    bx = np.maximum(0.0, (width - min(bar_w, width)) - xx)
    by = np.maximum(0.0, yy - bar_h)
    bdist = np.sqrt((bx / 1.15) ** 2 + by ** 2)
    bt = np.clip(bdist / float(bar_feather), 0.0, 1.0)
    bw = np.power(0.5 * (1.0 + np.cos(np.pi * bt)), 1.25)

    wx = np.maximum(0.0, (width - min(wco_w, width)) - xx)
    wy = np.maximum(0.0, yy - bar_h)
    wdist = np.sqrt((wx / 1.10) ** 2 + wy ** 2)
    wt = np.clip(wdist / float(wco_feather), 0.0, 1.0)
    ww = np.power(0.5 * (1.0 + np.cos(np.pi * wt)), 1.20)

    rgb = arr[..., :3]
    alpha = arr[..., 3]
    rgb1 = rgb * (1.0 - 0.84 * bw[..., None]) + mist_rgb * (0.84 * bw[..., None])
    alpha1 = alpha * (1.0 - 0.35 * bw) + np.maximum(alpha, 0.72) * (0.35 * bw)
    new_rgb = rgb1 * (1.0 - ww[..., None]) + overlay_sky * ww[..., None]
    new_alpha = alpha1 * (1.0 - ww) + ww

    out = np.dstack([
        (new_rgb * 255.0).round().astype(np.uint8),
        (new_alpha * 255.0).round().astype(np.uint8),
    ])
    return Image.fromarray(out, mode="RGBA")


def build_home_full_canopy(src: Image.Image) -> Image.Image:
    width, height = 1600, 900
    src_width, src_height = src.size
    crop = src.crop((0, 0, src_width, int(src_height * 0.80)))
    crop = crop.resize((width, height), Image.Resampling.LANCZOS)
    rgb = grade_vangogh_warm_pastel(crop, chroma_keep=0.38, lift=0.44, sharpen_pct=110, grain_sigma=0.0045)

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
    alpha = np.clip(0.68 * top_breath * v_fade * center_clear * bottom_guard, 0.0, 0.72)

    rgba = np.dstack([
        (rgb * 255.0).round().astype(np.uint8),
        (alpha * 255.0).round().astype(np.uint8),
    ])
    return Image.fromarray(rgba, mode="RGBA")


def make_asymmetric_top_corner_raw(
    src_crop: Image.Image,
    side: str,
    cw: int,
    ch: int,
    peak_alpha: float = 0.72,
) -> Image.Image:
    tile = src_crop.resize((cw, ch), Image.Resampling.LANCZOS)
    rgb = grade_vangogh_warm_pastel(tile, chroma_keep=0.44, lift=0.36, sharpen_pct=120, grain_sigma=0.0042)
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
    alpha = np.clip(peak_alpha * top_ease * fade * guard_x * guard_y, 0.0, 0.74)
    rgba = np.dstack([
        (rgb * 255.0).round().astype(np.uint8),
        (alpha * 255.0).round().astype(np.uint8),
    ])
    return Image.fromarray(rgba, mode="RGBA")


def build_seigaiha_corner_svg(width: int, height: int, side: str) -> str:
    if side == "bl":
        petals = """
    <g fill="#FDFBF6" stroke="#9B7E68" stroke-opacity="0.34" stroke-width="0.78">
      <path d="M 118,162 C 125,158 130,168 122,174 C 117,177 112,172 113,166 C 114,164 116,163 118,162 Z"/>
      <path d="M 278,196 C 285,191 293,195 289,202 C 286,207 278,205 276,199 C 276,197 277,196 278,196 Z"/>
      <path d="M 392,218 C 398,214 405,218 401,225 C 398,229 391,227 390,222 C 390,220 391,219 392,218 Z"/>
      <path d="M 62,118 C 68,115 73,122 68,128 C 64,130 59,127 60,121 C 60,119 61,118 62,118 Z"/>
      <path d="M 206,144 C 211,141 216,147 212,152 C 209,155 204,152 204,147 C 204,145 205,144 206,144 Z"/>
    </g>
    <g fill="#C97A57" fill-opacity="0.46">
      <circle cx="121" cy="168" r="1.15"/>
      <circle cx="283" cy="199" r="1.1"/>
      <circle cx="396" cy="222" r="1.0"/>
      <circle cx="209" cy="148" r="0.95"/>
    </g>"""
        svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">
  <defs>
    <radialGradient id="wmL" cx="14%" cy="100%" rx="84%" ry="92%" gradientUnits="objectBoundingBox">
      <stop offset="0%" stop-color="#D8BFA8" stop-opacity="0.20"/>
      <stop offset="40%" stop-color="#E6D7C5" stop-opacity="0.10"/>
      <stop offset="74%" stop-color="#EFE8DC" stop-opacity="0.03"/>
      <stop offset="100%" stop-color="#F4F1EA" stop-opacity="0"/>
    </radialGradient>
    <pattern id="sgL" width="38" height="19" patternUnits="userSpaceOnUse">
      <g fill="none" stroke="#8E7462" stroke-width="0.92">
        <circle cx="0" cy="19" r="17.2" stroke-opacity="0.36"/>
        <circle cx="0" cy="19" r="12.1" stroke-opacity="0.25"/>
        <circle cx="0" cy="19" r="7.0" stroke-opacity="0.16"/>
        <circle cx="38" cy="19" r="17.2" stroke-opacity="0.36"/>
        <circle cx="38" cy="19" r="12.1" stroke-opacity="0.25"/>
        <circle cx="38" cy="19" r="7.0" stroke-opacity="0.16"/>
        <circle cx="19" cy="9.5" r="17.2" stroke-opacity="0.36"/>
        <circle cx="19" cy="9.5" r="12.1" stroke-opacity="0.25"/>
        <circle cx="19" cy="9.5" r="7.0" stroke-opacity="0.16"/>
      </g>
    </pattern>
    <radialGradient id="mkL" cx="12%" cy="100%" rx="84%" ry="92%" gradientUnits="objectBoundingBox">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="1"/>
      <stop offset="48%" stop-color="#FFFFFF" stop-opacity="0.80"/>
      <stop offset="76%" stop-color="#FFFFFF" stop-opacity="0.26"/>
      <stop offset="94%" stop-color="#FFFFFF" stop-opacity="0.04"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="topGuardL" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#000000" stop-opacity="1"/>
      <stop offset="16%" stop-color="#000000" stop-opacity="0"/>
    </linearGradient>
    <mask id="mL">
      <rect width="{width}" height="{height}" fill="url(#mkL)"/>
      <rect width="{width}" height="{height}" fill="url(#topGuardL)"/>
    </mask>
  </defs>
  <rect width="{width}" height="{height}" fill="url(#wmL)"/>
  <rect width="{width}" height="{height}" fill="url(#sgL)" mask="url(#mL)"/>{petals}
</svg>"""
    else:
        if width >= 500:
            petals = """
    <g fill="#FDFBF6" stroke="#9B7E68" stroke-opacity="0.34" stroke-width="0.78">
      <path d="M 522,162 C 515,158 510,168 518,174 C 523,177 528,172 527,166 C 526,164 524,163 522,162 Z"/>
      <path d="M 362,196 C 355,191 347,195 351,202 C 354,207 362,205 364,199 C 364,197 363,196 362,196 Z"/>
      <path d="M 248,218 C 242,214 235,218 239,225 C 242,229 249,227 250,222 C 250,220 249,219 248,218 Z"/>
      <path d="M 578,120 C 572,117 567,124 572,130 C 576,132 581,129 580,123 C 580,121 579,120 578,120 Z"/>
      <path d="M 434,148 C 429,145 424,151 428,156 C 431,159 436,156 436,151 C 436,149 435,148 434,148 Z"/>
    </g>
    <g fill="#C97A57" fill-opacity="0.46">
      <circle cx="519" cy="168" r="1.15"/>
      <circle cx="357" cy="199" r="1.1"/>
      <circle cx="244" cy="222" r="1.0"/>
      <circle cx="431" cy="152" r="0.95"/>
    </g>"""
            mist_cx, mist_rx = "86%", "84%"
            mask_cx, mask_rx = "88%", "84%"
        else:
            petals = """
    <g fill="#FDFBF6" stroke="#9B7E68" stroke-opacity="0.34" stroke-width="0.78">
      <path d="M 262,166 C 255,162 250,172 258,178 C 263,181 268,176 267,170 C 266,168 264,167 262,166 Z"/>
      <path d="M 196,198 C 190,193 183,197 187,204 C 190,209 197,206 198,201 C 198,199 197,198 196,198 Z"/>
      <path d="M 304,132 C 299,129 294,136 299,141 C 303,143 307,140 306,135 C 306,133 305,132 304,132 Z"/>
    </g>
    <g fill="#C97A57" fill-opacity="0.46">
      <circle cx="259" cy="172" r="1.15"/>
      <circle cx="192" cy="201" r="1.05"/>
    </g>"""
            mist_cx, mist_rx = "100%", "92%"
            mask_cx, mask_rx = "100%", "90%"
        svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">
  <defs>
    <radialGradient id="wmR" cx="{mist_cx}" cy="100%" rx="{mist_rx}" ry="92%" gradientUnits="objectBoundingBox">
      <stop offset="0%" stop-color="#D8BFA8" stop-opacity="0.20"/>
      <stop offset="40%" stop-color="#E6D7C5" stop-opacity="0.10"/>
      <stop offset="74%" stop-color="#EFE8DC" stop-opacity="0.03"/>
      <stop offset="100%" stop-color="#F4F1EA" stop-opacity="0"/>
    </radialGradient>
    <pattern id="sgR" width="38" height="19" patternUnits="userSpaceOnUse">
      <g fill="none" stroke="#8E7462" stroke-width="0.92">
        <circle cx="0" cy="19" r="17.2" stroke-opacity="0.36"/>
        <circle cx="0" cy="19" r="12.1" stroke-opacity="0.25"/>
        <circle cx="0" cy="19" r="7.0" stroke-opacity="0.16"/>
        <circle cx="38" cy="19" r="17.2" stroke-opacity="0.36"/>
        <circle cx="38" cy="19" r="12.1" stroke-opacity="0.25"/>
        <circle cx="38" cy="19" r="7.0" stroke-opacity="0.16"/>
        <circle cx="19" cy="9.5" r="17.2" stroke-opacity="0.36"/>
        <circle cx="19" cy="9.5" r="12.1" stroke-opacity="0.25"/>
        <circle cx="19" cy="9.5" r="7.0" stroke-opacity="0.16"/>
      </g>
    </pattern>
    <radialGradient id="mkR" cx="{mask_cx}" cy="100%" rx="{mask_rx}" ry="90%" gradientUnits="objectBoundingBox">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="1"/>
      <stop offset="46%" stop-color="#FFFFFF" stop-opacity="0.78"/>
      <stop offset="75%" stop-color="#FFFFFF" stop-opacity="0.25"/>
      <stop offset="94%" stop-color="#FFFFFF" stop-opacity="0.04"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="topGuardR" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#000000" stop-opacity="1"/>
      <stop offset="16%" stop-color="#000000" stop-opacity="0"/>
    </linearGradient>
    <mask id="mR">
      <rect width="{width}" height="{height}" fill="url(#mkR)"/>
      <rect width="{width}" height="{height}" fill="url(#topGuardR)"/>
    </mask>
  </defs>
  <rect width="{width}" height="{height}" fill="url(#wmR)"/>
  <rect width="{width}" height="{height}" fill="url(#sgR)" mask="url(#mR)"/>{petals}
</svg>"""
    ET.fromstring(svg)
    return svg


def make_plugin_chat_svg(tl: bytes, tr: bytes, bl: bytes, br: bytes) -> bytes:
    tl_b64 = base64.b64encode(tl).decode("ascii")
    tr_b64 = base64.b64encode(tr).decode("ascii")
    bl_b64 = base64.b64encode(bl).decode("ascii")
    br_b64 = base64.b64encode(br).decode("ascii")
    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
  <svg x="0%" y="0%" width="40%" height="36%" viewBox="0 0 640 320" preserveAspectRatio="xMinYMin meet">
    <image href="data:image/webp;base64,{tl_b64}" x="0" y="0" width="640" height="320"/>
  </svg>
  <svg x="64%" y="0%" width="36%" height="42%" viewBox="0 0 540 380" preserveAspectRatio="xMaxYMin meet">
    <image href="data:image/webp;base64,{tr_b64}" x="0" y="0" width="540" height="380"/>
  </svg>
  <svg x="0%" y="72%" width="38%" height="28%" viewBox="0 0 580 250" preserveAspectRatio="xMinYMax meet">
    <image href="data:image/svg+xml;base64,{bl_b64}" x="0" y="0" width="580" height="250"/>
  </svg>
  <svg x="74%" y="74%" width="26%" height="26%" viewBox="0 0 360 230" preserveAspectRatio="xMaxYMax meet">
    <image href="data:image/svg+xml;base64,{br_b64}" x="0" y="0" width="360" height="230"/>
  </svg>
</svg>
"""
    ET.fromstring(svg)
    if len(svg.encode("utf-8")) > 512 * 1024:
        raise ValueError("Generated chat SVG exceeds the 512 KiB asset limit")
    return svg.encode("utf-8")


def build_almond_assets(src: Image.Image) -> tuple[dict[str, bytes], str]:
    src_width, src_height = src.size
    home_raw = build_home_full_canopy(src)
    tl_crop = src.crop((0, 0, int(src_width * 0.78), int(src_height * 0.48)))
    tr_crop = src.crop((int(src_width * 0.34), 0, src_width, int(src_height * 0.54)))
    tr_wide_crop = src.crop((int(src_width * 0.18), 0, src_width, int(src_height * 0.54)))
    tl_rgba = make_asymmetric_top_corner_raw(tl_crop, "tl", 640, 320, peak_alpha=0.72)
    tr_raw = make_asymmetric_top_corner_raw(tr_crop, "tr", 540, 380, peak_alpha=0.72)
    tr_wide_raw = make_asymmetric_top_corner_raw(tr_wide_crop, "tr", 720, 380, peak_alpha=0.72)

    sky_home, _ = sample_topright_composited_rgb(home_raw)
    sky_tile, _ = sample_topright_composited_rgb(tr_raw)
    overlay_sky = (sky_home * 0.5 + sky_tile * 0.5).astype(np.float32)
    rgb255 = (overlay_sky * 255.0).round().astype(int)
    overlay_hex = "#{:02X}{:02X}{:02X}".format(int(rgb255[0]), int(rgb255[1]), int(rgb255[2]))

    home_rgba = blend_topright_bar_blur_and_sky(
        home_raw, overlay_sky, wco_w=154, bar_w=470, bar_h=42, wco_feather=118, bar_feather=104
    )
    tr_rgba = blend_topright_bar_blur_and_sky(tr_raw, overlay_sky)
    tr_wide_rgba = blend_topright_bar_blur_and_sky(
        tr_wide_raw, overlay_sky, bar_w=540, bar_feather=102
    )

    official_home = encode_webp(home_rgba, 84)
    home = encode_webp(home_rgba.resize((1120, 630), Image.Resampling.LANCZOS), 68)
    tl = encode_webp(tl_rgba, 70)
    tr = encode_webp(tr_rgba, 70)
    tr_wide = encode_webp(tr_wide_rgba, 70)
    bl = build_seigaiha_corner_svg(580, 250, "bl").encode("utf-8")
    br = build_seigaiha_corner_svg(360, 230, "br").encode("utf-8")
    br_wide = build_seigaiha_corner_svg(640, 250, "br").encode("utf-8")
    chat = make_plugin_chat_svg(tl, tr, bl, br)
    assets = {
        "official-home.webp": official_home,
        "official-chat.svg": chat,
        "home.webp": home,
        "top-left.webp": tl,
        "top-right.webp": tr,
        "top-right-wide.webp": tr_wide,
        "bottom-left.svg": bl,
        "bottom-right.svg": br,
        "bottom-right-wide.svg": br_wide,
    }
    return assets, overlay_hex


def write_assets(assets: dict[str, bytes], output_dir: Path) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)
    for name, raw in assets.items():
        (output_dir / name).write_bytes(raw)


def print_summary(assets: dict[str, bytes], overlay_hex: str) -> None:
    print(f"overlay_hex={overlay_hex}")
    for name, raw in assets.items():
        print(f"{name}: {len(raw)} bytes sha256={hashlib.sha256(raw).hexdigest()}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generate the Almond Blossom official and canvas assets.")
    parser.add_argument("--source", required=True, type=Path, help="Source Almond Blossom image (JPEG or PNG).")
    parser.add_argument("--out", required=True, type=Path, help="Directory that receives the nine generated assets.")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    with Image.open(args.source) as source:
        assets, overlay_hex = build_almond_assets(source)
    write_assets(assets, args.out)
    print_summary(assets, overlay_hex)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
