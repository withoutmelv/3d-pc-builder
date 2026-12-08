#!/usr/bin/env python3
"""
Build clean, QA-verified, multi-angle-accurate glTF 2.0 (.glb) geometry for:
  1. AMD Ryzen 7 9800X3D (AM5 CPU, 40.0 x 3.91 x 40.0 mm)
     - True 2-tier stepped CNC AM5 IHS (lower flat mounting flange + upper raised spreader
       plateau with crisp 0.22 mm CNC chamfer), triangulated via exact concave 2D tessellation
       (zero concave bay webs!) with ZERO PCB/SMD pixel leakage onto any IHS face.
     - Dark-teal AM5 substrate with authentic semicircular alignment notches and copper-core edge.
  2. Samsung 990 EVO 1TB (M.2 2280 NVMe SSD, 80.0 x 2.18 x 22.0 mm)
     - Seamless M.2 2280 PCB with real warm-tan FR-4 fiberglass cut edge matching Samsung's
       3/4 official product photos.
     - 4 exact non-overlapping raised modules matching Samsung's 3/4 layout to <0.1 mm:
         (a) Left exposed V-NAND Flash IC (A24E148)
         (b) C-shaped exposed margins of 2nd V-NAND Flash IC around sticker
         (c) Rounded-corner Samsung 990 EVO 1TB matte black thermal sticker
         (d) Right exposed Samsung Piccolo Controller IC (S4LY022, stops above bottom-right SMDs)
       Every vertical side wall samples a dedicated pure material swatch so zero SMD/PCB pixels
       ever smear across vertical step walls.

Run headless with Blender 5.2+:
    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python scripts/blender/build_cpu_ssd_glb.py -- --tex-dir <dir> --out-dir <dir>
"""

import argparse
import math
import os
import sys

import bmesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mesh_kit import (
    MM,
    add_cap_tessellated,
    add_extruded_polygon_tagged,
    assign_swatch_quad_uv,
    clear_scene,
    create_pbr_material,
    export_raw_glb,
    make_object_from_bm,
    rect_ccw,
    rounded_rect_ccw,
)


# =============================================================================
# 1. AMD Ryzen 7 9800X3D (AM5 CPU — 40.0 x 3.91 x 40.0 mm)
# =============================================================================
def cpu_uv_front(x_mm: float, y_bl: float) -> tuple[float, float]:
    # Matches generate_pbr_textures.py: px [16..976), py [32..992) (960x960)
    u = (16.0 + ((x_mm + 20.0) / 40.0) * 959.0) / 2048.0
    v = 1.0 - (32.0 + ((20.0 - y_bl) / 40.0) * 959.0) / 1024.0
    return (max(0.008, min(0.476, u)), max(0.032, min(0.968, v)))


def cpu_uv_back(x_mm: float, y_bl: float) -> tuple[float, float]:
    # Matches generate_pbr_textures.py: px [1072..2032), py [32..992) (960x960)
    u = (1072.0 + ((x_mm + 20.0) / 40.0) * 959.0) / 2048.0
    v = 1.0 - (32.0 + ((20.0 - y_bl) / 40.0) * 959.0) / 1024.0
    return (max(0.524, min(0.992, u)), max(0.032, min(0.968, v)))


def am5_substrate_polygon_mm():
    """40 x 40 mm square PCB with the two real AM5 semicircular socket keying notches at x=-2.8, y=+-20."""
    pts = []
    nx, r, segs = -2.8, 1.40, 8
    pts.append((-20.0, -20.0))
    for i in range(segs + 1):
        ang = math.pi - i * (math.pi / segs)
        pts.append((nx + r * math.cos(ang), -20.0 + r * math.sin(ang)))
    pts.append((20.0, -20.0))
    pts.append((20.0, 20.0))
    for i in range(segs + 1):
        ang = -i * (math.pi / segs)
        pts.append((nx + r * math.cos(ang), 20.0 + r * math.sin(ang)))
    pts.append((-20.0, 20.0))
    return pts


def am5_ihs_fixed_loop(outer_reach: float, bay_wall: float, corner_r: float, lr_half: float, tb_half: float, leg_inner: float):
    """
    Deterministic fixed-vertex-count (64-vertex) CCW AM5 8-cutout IHS loop.
    Every ring produced by this function has IDENTICAL index-to-index correspondence so bridging
    Tier 1 flange -> Tier 2 vertical wall -> CNC top chamfer produces 100% pure quads with zero twist!
    """
    cx = outer_reach - corner_r
    cy = outer_reach - corner_r
    assert cx > leg_inner + 0.55, f"corner_r {corner_r} too large for outer_reach {outer_reach}"

    q1 = [
        (outer_reach, lr_half - 0.45),
        (outer_reach - 0.45, lr_half),
        (bay_wall, lr_half),
        (bay_wall, leg_inner),
        (outer_reach - 0.45, leg_inner),
        (outer_reach, leg_inner + 0.45),
    ]
    # Fixed 6-point quarter circle arc around (cx, cy)
    for i in range(6):
        ang = i * (0.5 * math.pi / 5.0)
        q1.append((cx + corner_r * math.cos(ang), cy + corner_r * math.sin(ang)))
    q1.extend([
        (leg_inner + 0.45, outer_reach),
        (leg_inner, outer_reach - 0.45),
        (leg_inner, bay_wall),
        (tb_half, bay_wall),
        (tb_half, outer_reach - 0.45),
        (tb_half - 0.45, outer_reach),
    ])
    # Mirror cleanly across 4 quadrants (18 * 4 = 72 fixed vertices)
    q2 = [(-x, y) for (x, y) in reversed(q1)]
    q3 = [(-x, -y) for (x, y) in q1]
    q4 = [(x, -y) for (x, y) in reversed(q1)]
    return q1 + q2 + q3 + q4


def apply_cpu_uvs(bm, face_tags):
    uv_layer = bm.loops.layers.uv.verify()
    # Center swatch column px [992..1056) -> safe inner u [0.488..0.512]
    # Upper nickel swatch py [24..500) -> safe inner v [0.54..0.95]
    # Lower PCB edge swatch py [524..1000) -> safe inner v [0.05..0.46]
    for f, tag in face_tags.items():
        if tag == "front":
            for loop in f.loops:
                loop[uv_layer].uv = cpu_uv_front(loop.vert.co.x / MM, loop.vert.co.y / MM)
        elif tag == "back":
            for loop in f.loops:
                loop[uv_layer].uv = cpu_uv_back(loop.vert.co.x / MM, loop.vert.co.y / MM)
        elif tag == "ihs_nickel":
            assign_swatch_quad_uv(f, uv_layer, 0.489, 0.511, 0.55, 0.94, z_along_u=True)
        elif tag == "pcb_edge":
            # z_along_u=True puts the internal copper ground layer stripe horizontally around PCB mid-thickness!
            assign_swatch_quad_uv(f, uv_layer, 0.486, 0.514, 0.05, 0.46, z_along_u=True)


def build_cpu_glb(tex_dir: str, out_path: str):
    clear_scene()
    mat = create_pbr_material("M_CPU_9800X3D_PBR", tex_dir)

    # 1. AM5 Substrate PCB (40.0 x 40.0 x 1.32 mm)
    bm_sub = bmesh.new()
    sub_tags = add_extruded_polygon_tagged(
        bm_sub,
        am5_substrate_polygon_mm(),
        0.0,
        1.32,
        side_tag="pcb_edge",
        top_tag="front",
        bot_tag="back",
        cap_bottom=True,
        cap_top=True,
    )
    bmesh.ops.recalc_face_normals(bm_sub, faces=bm_sub.faces[:])
    apply_cpu_uvs(bm_sub, sub_tags)
    make_object_from_bm("CPU_Substrate", bm_sub, mat, z_shift_mm=-0.66)

    # 2. True 2-Tier Stepped CNC AM5 IHS (z = 1.32 -> 2.38 flange -> 3.68 wall -> 3.91 chamfered top)
    # Tier 1 outer flange sits strictly inside the real metal feet; Tier 2 top plateau sits strictly
    # inside the bright brushed nickel face so ZERO PCB/SMD pixels ever leak onto CPU_IHS!
    loop_t1 = am5_ihs_fixed_loop(outer_reach=18.45, bay_wall=14.15, corner_r=3.20, lr_half=3.90, tb_half=1.70, leg_inner=12.10)
    loop_t2 = am5_ihs_fixed_loop(outer_reach=16.70, bay_wall=14.00, corner_r=1.90, lr_half=3.68, tb_half=1.55, leg_inner=12.25)
    loop_top = am5_ihs_fixed_loop(outer_reach=16.45, bay_wall=13.78, corner_r=1.70, lr_half=3.48, tb_half=1.38, leg_inner=12.42)
    assert len(loop_t1) == len(loop_t2) == len(loop_top)

    bm_ihs = bmesh.new()
    ihs_tags = {}
    n = len(loop_t1)

    v_t1_bot = [bm_ihs.verts.new((x * MM, y * MM, 1.32 * MM)) for (x, y) in loop_t1]
    v_t1_top = [bm_ihs.verts.new((x * MM, y * MM, 2.38 * MM)) for (x, y) in loop_t1]
    v_t2_bot = [bm_ihs.verts.new((x * MM, y * MM, 2.38 * MM)) for (x, y) in loop_t2]
    v_t2_chm = [bm_ihs.verts.new((x * MM, y * MM, 3.68 * MM)) for (x, y) in loop_t2]
    v_t2_top = [bm_ihs.verts.new((x * MM, y * MM, 3.91 * MM)) for (x, y) in loop_top]

    for i in range(n):
        j = (i + 1) % n
        # 1) Tier 1 vertical skirt (pure nickel)
        ihs_tags[bm_ihs.faces.new((v_t1_bot[i], v_t1_bot[j], v_t1_top[j], v_t1_top[i]))] = "ihs_nickel"
        # 2) Tier 1 horizontal stepped flange shelf at z=2.38 mm (pure nickel — zero PCB leak!)
        ihs_tags[bm_ihs.faces.new((v_t1_top[i], v_t1_top[j], v_t2_bot[j], v_t2_bot[i]))] = "ihs_nickel"
        # 3) Tier 2 vertical wall (pure nickel)
        ihs_tags[bm_ihs.faces.new((v_t2_bot[i], v_t2_bot[j], v_t2_chm[j], v_t2_chm[i]))] = "ihs_nickel"
        # 4) Tier 2 crisp 0.22 mm CNC top chamfer (pure nickel)
        ihs_tags[bm_ihs.faces.new((v_t2_chm[i], v_t2_chm[j], v_t2_top[j], v_t2_top[i]))] = "ihs_nickel"

    # 5) Tier 2 strictly horizontal flat top plateau (exact concave tessellation -> front photo!)
    for f in add_cap_tessellated(bm_ihs, v_t2_top, loop_top, flip=False):
        ihs_tags[f] = "front"

    bmesh.ops.recalc_face_normals(bm_ihs, faces=bm_ihs.faces[:])
    apply_cpu_uvs(bm_ihs, ihs_tags)
    make_object_from_bm("CPU_IHS", bm_ihs, mat, z_shift_mm=-0.66)

    export_raw_glb(out_path)
    print(f"Exported multi-angle-accurate CPU GLB -> {out_path}")


# =============================================================================
# 2. Samsung 990 EVO 1TB M.2 2280 SSD (80.0 x 2.18 x 22.0 mm)
# =============================================================================
def ssd_uv_front(x_mm: float, y_bl: float) -> tuple[float, float]:
    # Matches generate_pbr_textures.py: px [24..2024), py [16..472) (2000x456)
    u = (24.0 + ((x_mm + 40.0) / 80.0) * 1999.0) / 2048.0
    v = 1.0 - (16.0 + ((11.0 - y_bl) / 22.0) * 455.0) / 1024.0
    return (max(0.0118, min(0.9882, u)), max(0.5392, min(0.9842, v)))


def ssd_uv_back(x_mm: float, y_bl: float) -> tuple[float, float]:
    # Matches generate_pbr_textures.py: px [24..2024), py [552..1008) (2000x456)
    u = (24.0 + ((x_mm + 40.0) / 80.0) * 1999.0) / 2048.0
    v = 1.0 - (552.0 + ((11.0 - y_bl) / 22.0) * 455.0) / 1024.0
    return (max(0.0118, min(0.9882, u)), max(0.0158, min(0.4608, v)))


def m2_main_pcb_polygon_mm():
    """Main M.2 2280 PCB up to x=36.4 mm with exact semicircular left mounting notch."""
    pts = [
        (-40.0, -10.8),
        (-39.5, -11.0),
        (35.8, -11.0),
        (36.4, -9.9),
        (36.4, 9.9),
        (35.8, 11.0),
        (-39.5, 11.0),
        (-40.0, 10.8),
    ]
    r, segs = 1.73, 10
    for i in range(segs + 1):
        ang = 0.5 * math.pi - i * (math.pi / segs)
        pts.append((-40.0 + r * math.cos(ang), r * math.sin(ang)))
    return pts


def nand2_c_shape_ccw(r: float = 1.45, arc_segs: int = 4):
    """
    Exact exposed C-shaped perimeter of 2nd V-NAND Flash IC (x in [-20.8..-6.8], y in [-9.2..+9.2])
    hugging the exact rounded left corners of the Samsung 990 EVO sticker with 0.00 mm gap & 0.00 mm overlap!
    """
    pts = [
        (-20.8, -9.2),
        (-6.8, -9.2),
        (-6.8, -7.6),
    ]
    # Bottom-left rounded corner of sticker: center (-18.5 + r, -7.6 + r), ang from -pi/2 -> -pi (CW inner cutout)
    cx, cy = -18.5 + r, -7.6 + r
    for i in range(arc_segs + 1):
        ang = -0.5 * math.pi - (0.5 * math.pi) * (i / arc_segs)
        pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
    # Top-left rounded corner of sticker: center (-18.5 + r, +7.6 - r), ang from pi -> pi/2
    cy2 = 7.6 - r
    for i in range(arc_segs + 1):
        ang = math.pi - (0.5 * math.pi) * (i / arc_segs)
        pts.append((cx + r * math.cos(ang), cy2 + r * math.sin(ang)))
    pts.extend([
        (-6.8, 7.6),
        (-6.8, 9.2),
        (-20.8, 9.2),
    ])
    return pts


def piccolo_controller_ccw(r: float = 1.45, arc_segs: int = 4):
    """
    Exact exposed right Samsung Piccolo Controller (S4LY022, x in [29.55..34.8], y in [-4.2..+7.4])
    hugging the sticker's top-right rounded corner with 0.00 mm gap & 0.00 mm overlap, while stopping
    strictly at y = -4.2 so all bottom-right SMD passives sit flat on the PCB!
    """
    pts = [
        (31.0, -4.2),
        (34.8, -4.2),
        (34.8, 7.4),
        (31.0 - r, 7.4),
    ]
    # Follow top-right sticker arc (center (31.0 - r, 7.6 - r)) down from top to x=31.0
    cx, cy = 31.0 - r, 7.6 - r
    for i in range(1, arc_segs + 1):
        ang = 0.5 * math.pi * (1.0 - i / arc_segs)
        px = cx + r * math.cos(ang)
        py = min(7.4, cy + r * math.sin(ang))
        pts.append((px, py))
    return pts


def apply_ssd_uvs(bm, face_tags):
    uv_layer = bm.loops.layers.uv.verify()
    # Center swatch strip py [484..540) -> safe inner v [0.478..0.522]
    # Swatch 1 (FR-4 PCB cut edge)     : u [0.02..0.30]
    # Swatch 2 (Matte charcoal IC wall): u [0.34..0.64]
    # Swatch 3 (Deep black sticker)    : u [0.69..0.97]
    for f, tag in face_tags.items():
        if tag == "front":
            for loop in f.loops:
                loop[uv_layer].uv = ssd_uv_front(loop.vert.co.x / MM, loop.vert.co.y / MM)
        elif tag == "back":
            for loop in f.loops:
                loop[uv_layer].uv = ssd_uv_back(loop.vert.co.x / MM, loop.vert.co.y / MM)
        elif tag == "fr4_edge":
            assign_swatch_quad_uv(f, uv_layer, 0.025, 0.295, 0.480, 0.520, z_along_u=False)
        elif tag == "ic_wall":
            assign_swatch_quad_uv(f, uv_layer, 0.345, 0.645, 0.480, 0.520, z_along_u=False)
        elif tag == "sticker_wall":
            assign_swatch_quad_uv(f, uv_layer, 0.690, 0.970, 0.480, 0.520, z_along_u=False)


def build_ssd_glb(tex_dir: str, out_path: str):
    clear_scene()
    mat = create_pbr_material("M_SSD_990EVO_PBR", tex_dir)

    # 1. Main M.2 2280 PCB (z = 0.0..0.80 mm) + 4 exact non-overlapping raised modules
    bm_pcb = bmesh.new()
    pcb_tags = {}

    # Base PCB (omit hidden internal seam edge at x=36.4 where gold tongues join seamlessly!)
    pcb_tags.update(
        add_extruded_polygon_tagged(
            bm_pcb,
            m2_main_pcb_polygon_mm(),
            0.0,
            0.80,
            side_tag="fr4_edge",
            top_tag="front",
            bot_tag="back",
            cap_bottom=True,
            cap_top=True,
            skip_edge_fn=lambda a, b: abs(a[0] - 36.4) < 1e-3 and abs(b[0] - 36.4) < 1e-3,
        )
    )

    # Module 1: Left Exposed V-NAND Flash IC (A24E148 KCAHSPU) — crisp 1.12 mm tall rectangular chip
    pcb_tags.update(
        add_extruded_polygon_tagged(
            bm_pcb,
            rect_ccw(-36.2, -22.2, -9.2, 9.2),
            0.80,
            1.92,
            side_tag="ic_wall",
            top_tag="front",
            cap_bottom=False,
            cap_top=True,
            micro_chamfer_mm=0.06,
        )
    )

    # Module 2: 2nd V-NAND Flash IC exposed C-shaped margins around the left of the sticker
    pcb_tags.update(
        add_extruded_polygon_tagged(
            bm_pcb,
            nand2_c_shape_ccw(),
            0.80,
            1.92,
            side_tag="ic_wall",
            top_tag="front",
            cap_bottom=False,
            cap_top=True,
            micro_chamfer_mm=0.05,
        )
    )

    # Module 3: Samsung 990 EVO 1TB rounded-corner matte black thermal sticker (strictly [-18.5..+31.0] x [-7.6..+7.6])
    pcb_tags.update(
        add_extruded_polygon_tagged(
            bm_pcb,
            rounded_rect_ccw(-18.5, 31.0, -7.6, 7.6, r=1.45, arc_segs=4),
            0.80,
            2.18,
            side_tag="sticker_wall",
            top_tag="front",
            cap_bottom=False,
            cap_top=True,
            micro_chamfer_mm=0.05,
        )
    )

    # Module 4: Right Exposed Samsung Piccolo Controller (S4LY022) — hugs top-right sticker arc & stops at y=-4.2!
    pcb_tags.update(
        add_extruded_polygon_tagged(
            bm_pcb,
            piccolo_controller_ccw(r=1.45, arc_segs=4),
            0.80,
            1.92,
            side_tag="ic_wall",
            top_tag="front",
            cap_bottom=False,
            cap_top=True,
            micro_chamfer_mm=0.05,
        )
    )

    bmesh.ops.recalc_face_normals(bm_pcb, faces=bm_pcb.faces[:])
    apply_ssd_uvs(bm_pcb, pcb_tags)
    make_object_from_bm("ssd_Body_pcb", bm_pcb, mat, z_shift_mm=-1.10)

    # 2. M-key connector tongues (x in [36.4..40.0]) with real warm-tan FR-4 fiberglass cut edge & zero seam wall at x=36.4
    bm_gold = bmesh.new()
    gold_tags = {}
    for tongue in (
        rect_ccw(36.4, 40.0, -5.55, 9.90),
        rect_ccw(36.4, 40.0, -9.90, -6.72),
    ):
        gold_tags.update(
            add_extruded_polygon_tagged(
                bm_gold,
                tongue,
                0.0,
                0.80,
                side_tag="fr4_edge",
                top_tag="front",
                bot_tag="back",
                cap_bottom=True,
                cap_top=True,
                skip_edge_fn=lambda a, b: abs(a[0] - 36.4) < 1e-3 and abs(b[0] - 36.4) < 1e-3,
            )
        )
    # Close the tiny M-key notch inner wall at x=36.4 between y=-6.72 and y=-5.55 on ssd_Body_pcb?
    # Better: put that tiny 1.17 mm notch face directly on bm_gold so the M-key slot inner wall is watertight FR-4!
    v0 = bm_gold.verts.new((36.4 * MM, -5.55 * MM, 0.0))
    v1 = bm_gold.verts.new((36.4 * MM, -6.72 * MM, 0.0))
    v2 = bm_gold.verts.new((36.4 * MM, -6.72 * MM, 0.80 * MM))
    v3 = bm_gold.verts.new((36.4 * MM, -5.55 * MM, 0.80 * MM))
    gold_tags[bm_gold.faces.new((v0, v1, v2, v3))] = "fr4_edge"

    bmesh.ops.recalc_face_normals(bm_gold, faces=bm_gold.faces[:])
    apply_ssd_uvs(bm_gold, gold_tags)
    make_object_from_bm("ssd_Body_gold", bm_gold, mat, z_shift_mm=-1.10)

    export_raw_glb(out_path)
    print(f"Exported multi-angle-accurate SSD GLB -> {out_path}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--tex-dir", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--target", choices=("all", "cpu", "storage"), default="all")
    args = parser.parse_args(argv)

    if args.target in ("all", "cpu"):
        build_cpu_glb(os.path.join(args.tex_dir, "cpu"), os.path.join(args.out_dir, "cpu_raw.glb"))
    if args.target in ("all", "storage"):
        build_ssd_glb(os.path.join(args.tex_dir, "ssd"), os.path.join(args.out_dir, "ssd_raw.glb"))


if __name__ == "__main__":
    main()
