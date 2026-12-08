#!/usr/bin/env python3
"""
Reusable real-photo PBR texture processing kit for 3D PC Builder hardware assets.

Provides delit albedo normalization, highlight knee compression, border dilation,
UASTC-safe tile bleed padding, studio-calibrated OpenGL normal map generation,
and deterministic side-wall/cut-edge swatch synthesis.

Designed to run under standard Python 3 with numpy + Pillow (not Blender's embedded Python).
"""

import os
import numpy as np
from PIL import Image, ImageFilter


def dilate_into_mask(rgb: np.ndarray, valid_mask: np.ndarray, iters: int = 18) -> np.ndarray:
    """Propagate valid foreground RGB outward into masked/background pixels to prevent mip fringe."""
    out = rgb.astype(np.float32).copy()
    mask = valid_mask.copy()
    for _ in range(iters):
        if mask.all():
            break
        acc = np.zeros_like(out)
        cnt = np.zeros(mask.shape, dtype=np.float32)
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)):
            w = 1.0 if (dy == 0 or dx == 0) else 0.707
            shifted_m = np.roll(np.roll(mask, dy, axis=0), dx, axis=1)
            if dy > 0:
                shifted_m[:dy, :] = False
            elif dy < 0:
                shifted_m[dy:, :] = False
            if dx > 0:
                shifted_m[:, :dx] = False
            elif dx < 0:
                shifted_m[:, dx:] = False
            shifted_rgb = np.roll(np.roll(out, dy, axis=0), dx, axis=1)
            acc += shifted_rgb * (shifted_m[:, :, None] * w)
            cnt += shifted_m * w
        fill = (~mask) & (cnt > 0)
        if not fill.any():
            break
        out[fill] = acc[fill] / cnt[fill, None]
        mask[fill] = True
    return np.clip(out, 0, 255).astype(np.uint8)


def gaussian_blur_f32(arr: np.ndarray, radius: float) -> np.ndarray:
    """Fast Pillow Gaussian blur preserving float32 dynamic range."""
    lo = float(arr.min())
    hi = float(arr.max())
    if hi - lo < 1e-6:
        return arr.copy()
    u8 = np.clip((arr - lo) / (hi - lo) * 255.0, 0, 255).astype(np.uint8)
    blurred = np.array(
        Image.fromarray(u8, mode="L").filter(ImageFilter.GaussianBlur(radius=radius)),
        dtype=np.float32,
    )
    return blurred / 255.0 * (hi - lo) + lo


def luminance_f32(rgb: np.ndarray) -> np.ndarray:
    """Rec.601 luma in the same scale as input (0..255 or 0..1)."""
    return 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]


def soft_compress_highlights(
    rgb: np.ndarray,
    mask: np.ndarray,
    knee: float,
    ceiling: float,
) -> np.ndarray:
    """Smoothly roll off baked studio specular highlights above `knee` toward `ceiling`."""
    out = rgb.astype(np.float32).copy()
    lum = luminance_f32(out)
    over = mask & (lum > knee)
    if not over.any():
        return out
    excess = lum[over] - knee
    span = max(ceiling - knee, 1.0)
    target_lum = knee + span * (1.0 - np.exp(-excess / span))
    scale = target_lum / np.maximum(lum[over], 1e-4)
    out[over] = out[over] * scale[:, None]
    return np.clip(out, 0, 255)


def delight_region_gradient(
    rgb: np.ndarray,
    region_mask: np.ndarray,
    sample_mask: np.ndarray,
    target_lum: float,
    blur_radius: float = 48.0,
    strength: float = 0.85,
) -> np.ndarray:
    """
    Flatten low-frequency directional studio lighting gradients across a material region
    while preserving printed markings, laser etching, and micro-grain.
    """
    out = rgb.astype(np.float32).copy()
    if not sample_mask.any():
        return out
    lum = luminance_f32(out)
    med = float(np.median(lum[sample_mask]))
    clean_lum = np.where(sample_mask, lum, med)
    illum = gaussian_blur_f32(clean_lum, radius=blur_radius)
    gain = np.clip(target_lum / np.maximum(illum, 12.0), 0.68, 1.45)
    eff_gain = 1.0 + (gain - 1.0) * strength
    out[region_mask] = out[region_mask] * eff_gain[region_mask, None]
    return np.clip(out, 0, 255)


def height_to_normal_gl(height: np.ndarray, strength: float = 0.65) -> np.ndarray:
    """Convert scalar height field [0..1] into an OpenGL (+Y up) tangent-space normal map."""
    p = np.pad(height.astype(np.float32), 1, mode="edge")
    gx = (
        (p[:-2, 2:] + 2.0 * p[1:-1, 2:] + p[2:, 2:])
        - (p[:-2, :-2] + 2.0 * p[1:-1, :-2] + p[2:, :-2])
    ) * 0.25
    gy = (
        (p[2:, :-2] + 2.0 * p[2:, 1:-1] + p[2:, 2:])
        - (p[:-2, :-2] + 2.0 * p[:-2, 1:-1] + p[:-2, 2:])
    ) * 0.25
    nx = -gx * strength
    ny = gy * strength
    nz = np.ones_like(nx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.stack(
        [
            (nx * inv_len * 0.5 + 0.5) * 255.0,
            (ny * inv_len * 0.5 + 0.5) * 255.0,
            (nz * inv_len * 0.5 + 0.5) * 255.0,
        ],
        axis=-1,
    )
    return np.clip(rgb, 0, 255).astype(np.uint8)


def fill_tile_with_bleed(
    canvas: np.ndarray,
    tile: np.ndarray,
    x0: int,
    y0: int,
    pad: int = 12,
) -> None:
    """Blit `tile` into `canvas` at (x0, y0) and extrude border pixels outward by `pad` px."""
    th, tw = tile.shape[:2]
    canvas[y0 : y0 + th, x0 : x0 + tw] = tile
    for i in range(1, pad + 1):
        if y0 - i >= 0:
            canvas[y0 - i, x0 : x0 + tw] = tile[0, :]
        if y0 + th - 1 + i < canvas.shape[0]:
            canvas[y0 + th - 1 + i, x0 : x0 + tw] = tile[-1, :]
    yt0 = max(0, y0 - pad)
    yt1 = min(canvas.shape[0], y0 + th + pad)
    for i in range(1, pad + 1):
        if x0 - i >= 0:
            canvas[yt0:yt1, x0 - i] = canvas[yt0:yt1, x0]
        if x0 + tw - 1 + i < canvas.shape[1]:
            canvas[yt0:yt1, x0 + tw - 1 + i] = canvas[yt0:yt1, x0 + tw - 1]


def extract_photo_rect(
    image_path: str,
    target_size: tuple[int, int],
    *,
    flip_x: bool = False,
    white_thresh: int = 245,
    dilate_iters: int = 24,
) -> np.ndarray:
    """
    Crop an RGBA cutout or white-background RGB product photo tightly to its foreground
    bounding box, dilate border pixels to remove white/alpha halos, and resize with Lanczos.
    """
    im_pil = Image.open(image_path)
    if im_pil.mode in ("RGBA", "LA") or "transparency" in im_pil.info:
        rgba = np.array(im_pil.convert("RGBA"))
        alpha_fg = rgba[:, :, 3] > 20
        ys, xs = np.where(alpha_fg)
        crop = rgba[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1].copy()
        if flip_x:
            crop = crop[:, ::-1, :].copy()
        valid = crop[:, :, 3] > 240
        dilated = dilate_into_mask(crop[:, :, :3], valid, iters=dilate_iters)
    else:
        rgb = np.array(im_pil.convert("RGB"))
        non_white = (
            (rgb[:, :, 0] < white_thresh)
            | (rgb[:, :, 1] < white_thresh)
            | (rgb[:, :, 2] < white_thresh)
        )
        ys, xs = np.where(non_white)
        crop = rgb[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1].copy()
        if flip_x:
            crop = crop[:, ::-1, :].copy()
        r, g, b = crop[:, :, 0].astype(np.float32), crop[:, :, 1].astype(np.float32), crop[:, :, 2].astype(np.float32)
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        mx = np.maximum(np.maximum(r, g), b)
        sat = (mx - np.minimum(np.minimum(r, g), b)) / (mx + 1e-5)
        bg_white = (lum > white_thresh - 10) & (sat < 0.08)
        dilated = dilate_into_mask(crop, ~bg_white, iters=dilate_iters)

    tw, th = target_size
    return np.array(Image.fromarray(dilated, mode="RGB").resize((tw, th), Image.LANCZOS))


def paint_swatch_rect(
    base: np.ndarray,
    ao: np.ndarray,
    rough: np.ndarray,
    metal: np.ndarray,
    height: np.ndarray,
    *,
    x0: int,
    x1: int,
    y0: int,
    y1: int,
    rgb: tuple[float, float, float] | np.ndarray,
    ao_val: float = 0.96,
    rough_val: float = 0.56,
    metal_val: float = 0.02,
    height_val: float = 0.50,
    grain_std: float = 0.0,
    seed: int = 0,
) -> None:
    """
    Fill a dedicated UASTC-block-aligned swatch rectangle (keep >=12-16 px guard from photo tiles)
    for zero-bleed side walls, flanges, chamfers, and cut edges.
    """
    sh, sw = y1 - y0, x1 - x0
    base_rgb = np.asarray(rgb, dtype=np.float32)[None, None, :]
    if grain_std > 0.0:
        rng = np.random.default_rng(seed)
        noise = rng.normal(0.0, grain_std, size=(sh, sw, 1)).astype(np.float32)
        base[y0:y1, x0:x1] = np.clip(base_rgb + noise, 0, 255).astype(np.uint8)
        rough[y0:y1, x0:x1] = np.clip(rough_val + noise[:, :, 0] * 0.004, 0.05, 0.98)
        height[y0:y1, x0:x1] = np.clip(height_val + noise[:, :, 0] * 0.004, 0.0, 1.0)
    else:
        base[y0:y1, x0:x1] = np.clip(base_rgb, 0, 255).astype(np.uint8)
        rough[y0:y1, x0:x1] = rough_val
        height[y0:y1, x0:x1] = height_val
    ao[y0:y1, x0:x1] = ao_val
    metal[y0:y1, x0:x1] = metal_val


def write_pbr_maps(
    out_dir: str,
    base_rgb: np.ndarray,
    ao: np.ndarray,
    rough: np.ndarray,
    metal: np.ndarray,
    height: np.ndarray,
    *,
    normal_strength: float = 0.62,
) -> tuple[str, str, str]:
    """Save standard sRGB basecolor.png, linear ORM orm.png, and OpenGL normal.png."""
    os.makedirs(out_dir, exist_ok=True)
    orm = np.stack(
        [
            np.clip(ao * 255.0, 0, 255),
            np.clip(rough * 255.0, 0, 255),
            np.clip(metal * 255.0, 0, 255),
        ],
        axis=-1,
    ).astype(np.uint8)
    normal = height_to_normal_gl(height, strength=normal_strength)

    bc_path = os.path.join(out_dir, "basecolor.png")
    orm_path = os.path.join(out_dir, "orm.png")
    nrm_path = os.path.join(out_dir, "normal.png")
    Image.fromarray(np.clip(base_rgb, 0, 255).astype(np.uint8), mode="RGB").save(bc_path)
    Image.fromarray(orm, mode="RGB").save(orm_path)
    Image.fromarray(normal, mode="RGB").save(nrm_path)
    return bc_path, orm_path, nrm_path
