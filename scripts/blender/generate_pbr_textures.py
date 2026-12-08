#!/usr/bin/env python3
"""
Build delit, studio-harmonized 2K PBR texture maps (sRGB BaseColor, Linear ORM,
Linear OpenGL Normal) derived from real official product photographs for:
  1. AMD Ryzen 7 9800X3D (AM5 CPU) — rectified & delit from 2dimage/cpu/amd-ryzen-7-9800x3d-02.jpg
  2. Samsung 990 EVO 1TB (M.2 2280 SSD) — rectified & delit from official Samsung front/back PNGs
     with FR-4 fiberglass cut-edge & IC epoxy side-wall swatches sampled from 2dimage/stroage/ 3/4 views.

Clean UASTC-block-aligned swatch architecture (2048 x 1024, OpenGL UV v=0 bottom, v=1 top):
  - CPU (2048 x 1024):
      Front tile  : px [16..976),   py [32..992)  -> 960x960 (u [0.0078125..0.4765625], v [0.03125..0.96875])
      Back tile   : px [1072..2032),py [32..992)  -> 960x960 (u [0.5234375..0.9921875], v [0.03125..0.96875])
      Center swatch column px [992..1056) (64px wide, >=16px guard from both tiles):
        Upper [40..480)  : Pure sandblasted nickel metal (for ALL CPU_IHS walls, flange & chamfer)
        Lower [544..984) : Dark-teal AM5 PCB cut edge with realistic thin copper mid-plane stripe
  - SSD (2048 x 1024):
      Front tile  : px [24..2024), py [16..472)  -> 2000x456 (u [0.01171875..0.98828125], v [0.5390625..0.984375])
      Back tile   : px [24..2024), py [552..1008)-> 2000x456 (u [0.01171875..0.98828125], v [0.015625..0.4609375])
      Center swatch strip py [484..540) (56px tall, >=12px guard from both tiles):
        px [32..640)   : Warm tan FR-4 fiberglass PCB cut edge (from Samsung 3/4 views)
        px [688..1344) : Matte charcoal silicon IC epoxy side wall (V-NAND & Piccolo controller)
        px [1392..2016): Deep matte black Samsung thermal sticker side wall

Usage:
    /opt/anaconda3/bin/python3 scripts/blender/generate_pbr_textures.py \
        --sources-dir 2dimage \
        --out-dir <output-dir> \
        [--target all|cpu|storage]
"""

import argparse
import os
import sys
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pbr_kit import (
    delight_region_gradient,
    dilate_into_mask,
    extract_photo_rect,
    fill_tile_with_bleed,
    gaussian_blur_f32,
    soft_compress_highlights,
    write_pbr_maps,
)

W, H = 2048, 1024


def build_cpu_pbr(sources_dir: str, out_dir: str) -> None:
    # Prefer workspace 2dimage/cpu/amd-ryzen-7-9800x3d-02.jpg if present
    src_candidates = [
        os.path.join(sources_dir, "cpu", "amd-ryzen-7-9800x3d-02.jpg"),
        os.path.join(sources_dir, "amd-ryzen-7-9800x3d-02.jpg"),
        os.path.join(sources_dir, "git-cpu-ref.jpg"),
    ]
    src_path = next((p for p in src_candidates if os.path.exists(p)), src_candidates[-1])
    raw = np.array(Image.open(src_path).convert("RGB"))
    _, rw, _ = raw.shape
    non_white = (raw[:, :, 0] < 245) | (raw[:, :, 1] < 245) | (raw[:, :, 2] < 245)

    TILE = 960

    def extract_square(x_start: int, x_end: int, flip_x: bool = False) -> np.ndarray:
        sub = non_white[:, x_start:x_end]
        ys, xs = np.where(sub)
        bx0, bx1 = xs.min() + x_start, xs.max() + x_start
        by0, by1 = ys.min(), ys.max()
        crop = raw[by0 : by1 + 1, bx0 : bx1 + 1].copy()
        if flip_x:
            crop = crop[:, ::-1, :].copy()

        r = crop[:, :, 0].astype(np.float32)
        g = crop[:, :, 1].astype(np.float32)
        b = crop[:, :, 2].astype(np.float32)
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        sat = (np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)) / (
            np.maximum(np.maximum(r, g), b) + 1e-5
        )
        ch, cw, _ = crop.shape
        yy, xx = np.mgrid[0:ch, 0:cw]
        x_mm_c = (xx / (cw - 1.0) - 0.5) * 40.0
        z_mm_c = (yy / (ch - 1.0) - 0.5) * 40.0
        in_notch = np.hypot(x_mm_c - (-2.8), np.abs(z_mm_c) - 20.0) < 1.95
        near_border = (
            (yy < int(ch * 0.065))
            | (yy > int(ch * 0.935))
            | (xx < int(cw * 0.03))
            | (xx > int(cw * 0.97))
        )
        bg_white = (near_border & (lum > 185) & (sat < 0.14)) | (
            in_notch & (lum > 110) & (sat < 0.18)
        )
        cleaned = dilate_into_mask(crop, ~bg_white, iters=36)
        return np.array(Image.fromarray(cleaned, mode="RGB").resize((TILE, TILE), Image.LANCZOS))

    front_raw = extract_square(0, rw // 2, flip_x=False).astype(np.float32)
    back_raw = extract_square(rw // 2, rw, flip_x=True).astype(np.float32)

    coords = (np.arange(TILE, dtype=np.float32) / (TILE - 1.0) - 0.5) * 40.0
    xx_mm, zz_mm = np.meshgrid(coords, coords)
    ax, az = np.abs(xx_mm), np.abs(zz_mm)

    in_core = (ax <= 14.3) & (az <= 14.3)
    in_tb_tab = (ax <= 1.9) & (az <= 18.7)
    in_lr_lobe = (az <= 4.1) & (ax <= 18.7)
    in_corners = (ax <= 18.7) & (az <= 18.7) & ((ax >= 11.9) | (az >= 11.9))
    bay_tb = (ax > 1.9) & (ax < 11.9) & (az > 14.3)
    bay_lr = (az > 4.1) & (az < 11.9) & (ax > 14.3)
    outer_r = np.hypot(np.maximum(ax - 15.5, 0.0), np.maximum(az - 15.5, 0.0))
    ihs_poly = (in_core | in_tb_tab | in_lr_lobe | in_corners) & (~bay_tb) & (~bay_lr) & (outer_r <= 3.25)

    fr0, fg0, fb0 = front_raw[:, :, 0], front_raw[:, :, 1], front_raw[:, :, 2]
    flum0 = (0.299 * fr0 + 0.587 * fg0 + 0.114 * fb0) / 255.0
    is_teal_pcb = (fb0 > fr0 + 8.0) & (flum0 < 0.34)
    ihs_mask = ihs_poly & (~is_teal_pcb)

    bevel_zone = ihs_mask & ((ax > 16.2) | (az > 16.2) | (outer_r > 1.55))
    flat_ihs = ihs_mask & (~bevel_zone)
    etch_mask = flat_ihs & (flum0 < 0.48) & (ax < 14.2) & (az < 14.2)
    clean_flat_metal = flat_ihs & (~etch_mask) & (flum0 > 0.55)

    # ---------- 1. DELIGHT FRONT CPU PHOTO ----------
    front_delit = front_raw.copy()
    nickel_rgb = np.median(front_raw[clean_flat_metal], axis=0)
    nickel_lum = float(0.299 * nickel_rgb[0] + 0.587 * nickel_rgb[1] + 0.114 * nickel_rgb[2])
    target_nickel_lum = 172.0
    target_nickel_rgb = nickel_rgb * (target_nickel_lum / max(nickel_lum, 1.0))

    front_delit = delight_region_gradient(
        front_delit,
        region_mask=flat_ihs,
        sample_mask=clean_flat_metal,
        target_lum=target_nickel_lum,
        blur_radius=46.0,
        strength=0.92,
    )

    flum_blur_med = gaussian_blur_f32(flum0 * 255.0, radius=10.0)
    micro_grain = np.clip((flum0 * 255.0 - flum_blur_med) * 0.45, -14.0, 14.0)
    bevel_soft = gaussian_blur_f32(bevel_zone.astype(np.float32), radius=4.5) * ihs_mask.astype(np.float32)
    uniform_bevel = np.clip(target_nickel_rgb[None, None, :] * 0.97 + micro_grain[:, :, None], 0, 255)
    front_delit = front_delit * (1.0 - bevel_soft[:, :, None]) + uniform_bevel * bevel_soft[:, :, None]

    gold_tri = (xx_mm < -15.5) & (zz_mm < -15.5) & (fr0 > 135) & (fg0 > 125) & (fr0 - fb0 > 35)
    smd_bay = (~ihs_mask) & ((bay_lr) | ((az > 14.3) & (zz_mm > 0) & (ax > 2.2) & (ax < 11.6)))
    front_delit = soft_compress_highlights(front_delit, flat_ihs & (~etch_mask), knee=178.0, ceiling=196.0)
    front_delit = soft_compress_highlights(front_delit, smd_bay, knee=135.0, ceiling=170.0)
    front_delit = soft_compress_highlights(front_delit, (~ihs_mask) & (~smd_bay) & (~gold_tri), knee=125.0, ceiling=168.0)

    # ---------- 2. DELIGHT BACK LGA 1718 PHOTO ----------
    br0, bg0, bb0 = back_raw[:, :, 0], back_raw[:, :, 1], back_raw[:, :, 2]
    blum0 = (0.299 * br0 + 0.587 * bg0 + 0.114 * bb0) / 255.0
    gold_score = np.clip(((br0 - bb0) - 25.0) / 55.0, 0.0, 1.0) * np.clip((blum0 - 0.34) / 0.28, 0.0, 1.0)
    back_gold_mask = gold_score > 0.35

    back_delit = delight_region_gradient(
        back_raw,
        region_mask=back_gold_mask,
        sample_mask=back_gold_mask,
        target_lum=186.0,
        blur_radius=55.0,
        strength=0.80,
    )
    back_delit = soft_compress_highlights(back_delit, back_gold_mask, knee=184.0, ceiling=208.0)
    back_delit = soft_compress_highlights(back_delit, ~back_gold_mask, knee=110.0, ceiling=145.0)

    front_rgb = np.clip(front_delit, 0, 255).astype(np.uint8)
    back_rgb = np.clip(back_delit, 0, 255).astype(np.uint8)

    # Sample authentic matte dark-teal PCB color from top-right bare corner
    pcb_swatch = front_rgb[28:68, 845:915].reshape(-1, 3)
    pcb_edge_color = np.median(pcb_swatch, axis=0).astype(np.float32) * 0.85

    base = np.zeros((H, W, 3), dtype=np.uint8)
    base[:, :] = np.clip(pcb_edge_color, 0, 255).astype(np.uint8)
    fill_tile_with_bleed(base, front_rgb, 16, 32, pad=12)
    fill_tile_with_bleed(base, back_rgb, 1072, 32, pad=12)

    # ---------- 3. UNIFIED STUDIO ORM + SUBTLE NORMAL MAP ----------
    ao = np.full((H, W), 0.96, dtype=np.float32)
    rough = np.full((H, W), 0.56, dtype=np.float32)
    metal = np.full((H, W), 0.02, dtype=np.float32)
    height = np.full((H, W), 0.50, dtype=np.float32)

    flum_d = (0.299 * front_delit[:, :, 0] + 0.587 * front_delit[:, :, 1] + 0.114 * front_delit[:, :, 2]) / 255.0
    fdetail = flum_d - gaussian_blur_f32(flum_d, radius=3.5)

    f_ao = np.full((TILE, TILE), 0.95, dtype=np.float32)
    f_rough = np.full((TILE, TILE), 0.56, dtype=np.float32)
    f_metal = np.full((TILE, TILE), 0.02, dtype=np.float32)
    f_height = np.full((TILE, TILE), 0.48, dtype=np.float32)

    ihs_blur = gaussian_blur_f32(ihs_mask.astype(np.float32), radius=8.0)
    f_ao = np.clip(0.96 - ((~ihs_mask) * ihs_blur) * 0.24, 0.72, 1.0)

    f_metal[ihs_mask] = 0.80
    f_rough[ihs_mask] = np.clip(0.43 - fdetail[ihs_mask] * 0.35, 0.38, 0.50)
    f_ao[ihs_mask] = 0.98
    f_height[ihs_mask] = np.clip(0.62 + fdetail[ihs_mask] * 0.25, 0.54, 0.70)

    f_metal[bevel_zone] = 0.78
    f_rough[bevel_zone] = 0.45

    f_metal[etch_mask] = 0.12
    f_rough[etch_mask] = 0.68
    f_ao[etch_mask] = 0.90
    f_height[etch_mask] = 0.54

    f_metal[gold_tri] = 0.86
    f_rough[gold_tri] = 0.34
    f_ao[gold_tri] = 1.0
    f_height[gold_tri] = 0.51

    smd_active = smd_bay & (flum_d > 0.22)
    f_metal[smd_active] = 0.14
    f_rough[smd_active] = 0.52
    f_height[smd_active] = np.clip(0.54 + fdetail[smd_active] * 0.22, 0.49, 0.60)

    b_metal = 0.02 + gold_score * 0.84
    b_rough = 0.58 - gold_score * 0.24
    b_ao = 0.88 + gold_score * 0.12
    b_height = 0.48 + gold_score * 0.14

    fill_tile_with_bleed(ao, f_ao, 16, 32, pad=12)
    fill_tile_with_bleed(rough, f_rough, 16, 32, pad=12)
    fill_tile_with_bleed(metal, f_metal, 16, 32, pad=12)
    fill_tile_with_bleed(height, f_height, 16, 32, pad=12)

    fill_tile_with_bleed(ao, b_ao, 1072, 32, pad=12)
    fill_tile_with_bleed(rough, b_rough, 1072, 32, pad=12)
    fill_tile_with_bleed(metal, b_metal, 1072, 32, pad=12)
    fill_tile_with_bleed(height, b_height, 1072, 32, pad=12)

    # ---------- 4. DEDICATED CENTER SWATCH COLUMN px [992..1056) (64px wide, zero bleed!) ----------
    rng = np.random.default_rng(42)

    # Upper swatch py [24..500): 100% pure sandblasted nickel metal (for ALL CPU_IHS side walls, flange & chamfer)
    sw_h = 500 - 24
    sw_w = 1056 - 992
    # Subtle fine sandblast grain (deterministic, smooth)
    grain_n = rng.normal(0.0, 2.2, size=(sw_h, sw_w, 1)).astype(np.float32)
    nickel_sw = np.clip(target_nickel_rgb[None, None, :] * 0.98 + grain_n, 0, 255).astype(np.uint8)
    base[24:500, 992:1056] = nickel_sw
    ao[24:500, 992:1056] = 0.98
    rough[24:500, 992:1056] = np.clip(0.44 + grain_n[:, :, 0] * 0.004, 0.40, 0.48)
    metal[24:500, 992:1056] = 0.80
    height[24:500, 992:1056] = 0.56 + grain_n[:, :, 0] * 0.004

    # Lower swatch py [524..1000): Authentic dark-teal AM5 PCB cut edge with subtle internal copper ground layer
    pcb_h = 1000 - 524
    pcb_sw = np.broadcast_to(pcb_edge_color[None, None, :], (pcb_h, sw_w, 3)).copy()
    pcb_metal = np.full((pcb_h, sw_w), 0.03, dtype=np.float32)
    pcb_rough = np.full((pcb_h, sw_w), 0.56, dtype=np.float32)
    # Thin metallic copper ground-plane layer along middle of substrate edge (x in [1021..1027))
    cu_rgb = np.array([152.0, 128.0, 86.0], dtype=np.float32)
    pcb_sw[:, 29:35] = cu_rgb
    pcb_metal[:, 29:35] = 0.65
    pcb_rough[:, 29:35] = 0.42
    # Subtle second ground layer hairline
    pcb_sw[:, 18:21] = pcb_edge_color * 0.7 + cu_rgb * 0.3
    pcb_sw[:, 43:46] = pcb_edge_color * 0.7 + cu_rgb * 0.3

    base[524:1000, 992:1056] = np.clip(pcb_sw, 0, 255).astype(np.uint8)
    ao[524:1000, 992:1056] = 0.95
    rough[524:1000, 992:1056] = pcb_rough
    metal[524:1000, 992:1056] = pcb_metal
    height[524:1000, 992:1056] = 0.50

    cpu_dir = os.path.join(out_dir, "cpu")
    write_pbr_maps(cpu_dir, base, ao, rough, metal, height, normal_strength=0.65)
    print(f"CPU delit real-photo PBR saved -> {cpu_dir} ({W}x{H})")


def build_ssd_pbr(sources_dir: str, out_dir: str) -> None:
    TW, TH = 2000, 456

    def resolve_ssd_source(candidates: list[str]) -> str:
        for rel in candidates:
            full = os.path.join(sources_dir, rel)
            if os.path.exists(full):
                return full
        raise FileNotFoundError(
            f"None of SSD source images found under {sources_dir}: {candidates}"
        )

    front_path = resolve_ssd_source(
        [
            "samsung-990evo-front.png",
            os.path.join("stroage", "cn-990-evo-nvme-m2-ssd-mz-v9e1t0bw-539446624.jpeg"),
            os.path.join("storage", "cn-990-evo-nvme-m2-ssd-mz-v9e1t0bw-539446624.jpeg"),
            "cn-990-evo-nvme-m2-ssd-mz-v9e1t0bw-539446624.jpeg",
        ]
    )
    back_path = resolve_ssd_source(
        [
            "samsung-990evo-back.png",
            os.path.join("stroage", "cn-990-evo-nvme-m2-ssd-mz-v9e1t0bw-539446609.jpeg"),
            os.path.join("storage", "cn-990-evo-nvme-m2-ssd-mz-v9e1t0bw-539446609.jpeg"),
            "cn-990-evo-nvme-m2-ssd-mz-v9e1t0bw-539446609.jpeg",
        ]
    )

    front_raw = extract_photo_rect(front_path, (TW, TH), flip_x=False, dilate_iters=24).astype(np.float32)
    back_raw = extract_photo_rect(back_path, (TW, TH), flip_x=True, dilate_iters=24).astype(np.float32)

    x_mm = (np.arange(TW, dtype=np.float32) / (TW - 1.0) - 0.5) * 80.0
    z_mm = (np.arange(TH, dtype=np.float32) / (TH - 1.0) - 0.5) * 22.0
    xx, zz = np.meshgrid(x_mm, z_mm)

    in_nand1 = (xx >= -36.2) & (xx <= -22.2) & (np.abs(zz) <= 9.2)
    in_nand2 = (xx >= -20.8) & (xx <= -6.8) & (np.abs(zz) <= 9.2)
    in_ctrl = (xx >= 28.5) & (xx <= 34.8) & (zz >= -7.4) & (zz <= 4.3)
    in_label = (xx >= -18.5) & (xx <= 31.0) & (np.abs(zz) <= 7.6)
    in_ic_exposed = (in_nand1 | in_nand2 | in_ctrl) & (~in_label)

    fr0, fg0, fb0 = front_raw[:, :, 0], front_raw[:, :, 1], front_raw[:, :, 2]
    flum0 = 0.299 * fr0 + 0.587 * fg0 + 0.114 * fb0
    gold_front = (
        np.clip(((fr0 - fb0) - 32.0) / 55.0, 0.0, 1.0)
        * np.clip((flum0 / 255.0 - 0.30) / 0.25, 0.0, 1.0)
        * ((xx > 34.0) | (xx < -34.0))
    )
    gold_f_mask = gold_front > 0.30

    # ---------- 1. DELIGHT FRONT SAMSUNG 990 EVO PHOTO ----------
    front_delit = front_raw.copy()
    for ic_region in (in_nand1, in_nand2 & (~in_label), in_ctrl & (~in_label)):
        ic_bg = ic_region & (flum0 < 85.0)
        front_delit = delight_region_gradient(
            front_delit,
            region_mask=ic_region,
            sample_mask=ic_bg,
            target_lum=44.0,
            blur_radius=42.0,
            strength=0.90,
        )

    label_bg = in_label & (flum0 < 52.0)
    front_delit = delight_region_gradient(
        front_delit,
        region_mask=in_label,
        sample_mask=label_bg,
        target_lum=24.0,
        blur_radius=45.0,
        strength=0.85,
    )
    front_delit = soft_compress_highlights(front_delit, in_label, knee=200.0, ceiling=228.0)

    pcb_and_smd = (~in_label) & (~in_ic_exposed) & (~gold_f_mask)
    front_delit = soft_compress_highlights(front_delit, pcb_and_smd, knee=130.0, ceiling=172.0)
    front_delit = soft_compress_highlights(front_delit, gold_f_mask, knee=178.0, ceiling=204.0)

    # ---------- 2. DELIGHT BACK SAMSUNG 990 EVO PHOTO ----------
    br0, bg0, bb0 = back_raw[:, :, 0], back_raw[:, :, 1], back_raw[:, :, 2]
    blum0 = 0.299 * br0 + 0.587 * bg0 + 0.114 * bb0
    in_back_label = (xx >= -33.2) & (xx <= 11.6) & (np.abs(zz) <= 8.6)
    gold_back = (
        np.clip(((br0 - bb0) - 32.0) / 55.0, 0.0, 1.0)
        * np.clip((blum0 / 255.0 - 0.30) / 0.25, 0.0, 1.0)
        * ((xx > 34.0) | (xx < -34.0))
    )
    gold_b_mask = gold_back > 0.30

    back_delit = back_raw.copy()
    back_label_bg = in_back_label & (blum0 < 55.0)
    back_delit = delight_region_gradient(
        back_delit,
        region_mask=in_back_label,
        sample_mask=back_label_bg,
        target_lum=25.0,
        blur_radius=45.0,
        strength=0.80,
    )
    back_delit = soft_compress_highlights(back_delit, ~gold_b_mask, knee=196.0, ceiling=225.0)
    back_delit = soft_compress_highlights(back_delit, gold_b_mask, knee=178.0, ceiling=204.0)

    front_rgb = np.clip(front_delit, 0, 255).astype(np.uint8)
    back_rgb = np.clip(back_delit, 0, 255).astype(np.uint8)

    base = np.zeros((H, W, 3), dtype=np.uint8)
    base[:, :] = np.array([24, 26, 29], dtype=np.uint8)
    fill_tile_with_bleed(base, front_rgb, 24, 16, pad=12)
    fill_tile_with_bleed(base, back_rgb, 24, 552, pad=12)

    # ---------- 3. UNIFIED STUDIO ORM + SUBTLE NORMAL MAP ----------
    ao = np.full((H, W), 0.96, dtype=np.float32)
    rough = np.full((H, W), 0.56, dtype=np.float32)
    metal = np.full((H, W), 0.02, dtype=np.float32)
    height = np.full((H, W), 0.50, dtype=np.float32)

    flum_d = (0.299 * front_delit[:, :, 0] + 0.587 * front_delit[:, :, 1] + 0.114 * front_delit[:, :, 2]) / 255.0
    fdetail = flum_d - gaussian_blur_f32(flum_d, radius=3.5)

    f_ao = np.full((TH, TW), 0.96, dtype=np.float32)
    f_rough = np.full((TH, TW), 0.55, dtype=np.float32)
    f_metal = np.full((TH, TW), 0.02, dtype=np.float32)
    f_height = np.clip(0.49 + fdetail * 0.25, 0.42, 0.58)

    f_rough[in_ic_exposed] = 0.66
    f_metal[in_ic_exposed] = 0.02
    f_height[in_ic_exposed] = np.clip(0.55 + fdetail[in_ic_exposed] * 0.35, 0.48, 0.62)

    f_rough[in_label] = 0.62
    f_metal[in_label] = 0.02
    f_ao[in_label] = 0.98
    f_height[in_label] = 0.58
    label_ink = in_label & (flum_d > 0.24)
    f_rough[label_ink] = 0.54

    f_metal = np.maximum(f_metal, gold_front * 0.86)
    f_rough = f_rough * (1.0 - gold_front) + 0.32 * gold_front
    f_height = f_height * (1.0 - gold_front) + (0.58 + fdetail * 0.25) * gold_front

    smd_pad = pcb_and_smd & (flum_d > 0.42)
    f_metal[smd_pad] = 0.36
    f_rough[smd_pad] = 0.46
    f_height[smd_pad] = np.clip(0.54 + fdetail[smd_pad] * 0.22, 0.48, 0.60)

    blum_d = (0.299 * back_delit[:, :, 0] + 0.587 * back_delit[:, :, 1] + 0.114 * back_delit[:, :, 2]) / 255.0
    bdetail = blum_d - gaussian_blur_f32(blum_d, radius=3.5)

    b_ao = np.full((TH, TW), 0.96, dtype=np.float32)
    b_rough = np.full((TH, TW), 0.56, dtype=np.float32)
    b_metal = np.full((TH, TW), 0.02, dtype=np.float32)
    b_height = np.clip(0.49 + bdetail * 0.28, 0.43, 0.56)

    b_rough[in_back_label] = 0.60
    b_metal[in_back_label] = 0.03
    b_height[in_back_label] = 0.53
    back_ink = in_back_label & (blum_d > 0.28)
    b_rough[back_ink] = 0.54

    b_metal = np.maximum(b_metal, gold_back * 0.86)
    b_rough = b_rough * (1.0 - gold_back) + 0.32 * gold_back
    b_height = b_height * (1.0 - gold_back) + (0.58 + bdetail * 0.25) * gold_back

    fill_tile_with_bleed(ao, f_ao, 24, 16, pad=12)
    fill_tile_with_bleed(rough, f_rough, 24, 16, pad=12)
    fill_tile_with_bleed(metal, f_metal, 24, 16, pad=12)
    fill_tile_with_bleed(height, f_height, 24, 16, pad=12)

    fill_tile_with_bleed(ao, b_ao, 24, 552, pad=12)
    fill_tile_with_bleed(rough, b_rough, 24, 552, pad=12)
    fill_tile_with_bleed(metal, b_metal, 24, 552, pad=12)
    fill_tile_with_bleed(height, b_height, 24, 552, pad=12)

    # ---------- 4. DEDICATED CENTER SWATCH STRIP py [484..540) (56px tall, 12px guard from both tiles) ----------
    rng = np.random.default_rng(99)
    sh = 540 - 484

    # Swatch 1 px [24..648): Warm tan FR-4 fiberglass PCB cut edge (sampled from Samsung 610/611 3/4 views)
    fr4_w = 648 - 24
    fr4_base = np.array([180.0, 170.0, 134.0], dtype=np.float32)
    fr4_noise = rng.normal(0.0, 3.0, size=(sh, fr4_w, 1)).astype(np.float32)
    # Subtle horizontal fiberglass ply bands across PCB thickness
    ply = (np.sin(np.linspace(0, 6.0 * np.pi, sh)) * 5.0)[:, None, None].astype(np.float32)
    base[484:540, 24:648] = np.clip(fr4_base[None, None, :] + ply + fr4_noise, 0, 255).astype(np.uint8)
    ao[484:540, 24:648] = 0.94
    rough[484:540, 24:648] = 0.62
    metal[484:540, 24:648] = 0.02
    height[484:540, 24:648] = 0.50

    # Swatch 2 px [680..1352): Matte charcoal silicon IC epoxy side wall (V-NAND & Piccolo controller)
    ic_w = 1352 - 680
    ic_base = np.array([38.0, 40.0, 43.0], dtype=np.float32)
    ic_noise = rng.normal(0.0, 2.2, size=(sh, ic_w, 1)).astype(np.float32)
    base[484:540, 680:1352] = np.clip(ic_base[None, None, :] + ic_noise, 0, 255).astype(np.uint8)
    ao[484:540, 680:1352] = 0.92
    rough[484:540, 680:1352] = 0.66
    metal[484:540, 680:1352] = 0.02
    height[484:540, 680:1352] = 0.52 + ic_noise[:, :, 0] * 0.005

    # Swatch 3 px [1384..2024): Deep matte black Samsung thermal sticker edge
    st_w = 2024 - 1384
    base[484:540, 1384:2024] = np.array([22, 24, 27], dtype=np.uint8)
    ao[484:540, 1384:2024] = 0.96
    rough[484:540, 1384:2024] = 0.62
    metal[484:540, 1384:2024] = 0.02
    height[484:540, 1384:2024] = 0.54

    ssd_dir = os.path.join(out_dir, "ssd")
    write_pbr_maps(ssd_dir, base, ao, rough, metal, height, normal_strength=0.60)
    print(f"SSD delit real-photo PBR saved -> {ssd_dir} ({W}x{H})")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--sources-dir", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--target", choices=("all", "cpu", "storage"), default="all")
    args = parser.parse_args()
    if args.target in ("all", "cpu"):
        build_cpu_pbr(args.sources_dir, args.out_dir)
    if args.target in ("all", "storage"):
        build_ssd_pbr(args.sources_dir, args.out_dir)


if __name__ == "__main__":
    main()
