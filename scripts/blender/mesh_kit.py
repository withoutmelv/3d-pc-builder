#!/usr/bin/env python3
"""
Reusable Blender 5.2+ hard-surface modeling & zero-bleed UV kit for 3D PC Builder assets.

Encodes the multi-angle hardware modeling primitives that prevent concave bay bridging,
z-fighting on stacked components, and top-photo pixel leakage onto side walls/chamfers:
  - Exact constrained 2D concave cap triangulation via `tessellate_polygon`
  - Explicit per-face UV tagging (`face -> tag`) separating flat photo caps from material swatches
  - Clamped miter-bisector CNC micro-chamfer extrusion with optional hidden-seam edge skipping
  - Standard glTF 2.0 Principled BSDF + packed ORM + glTF Occlusion + OpenGL Normal wiring
"""

import math
import os

import bmesh
import bpy
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

MM = 0.001  # Blender uses metres; 1 mm = 0.001 m


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_bsdf_input(bsdf, name: str, value):
    sock = bsdf.inputs.get(name)
    if sock is not None:
        sock.default_value = value


def create_pbr_material(name: str, tex_dir: str):
    """Create a glTF-2.0-ready Principled BSDF material backed by basecolor/orm/normal PNGs."""
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (520, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (180, 0)
    set_bsdf_input(bsdf, "Metallic", 1.0)
    set_bsdf_input(bsdf, "Roughness", 1.0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tex_bc = nt.nodes.new("ShaderNodeTexImage")
    tex_bc.location = (-360, 260)
    img_bc = bpy.data.images.load(os.path.join(tex_dir, "basecolor.png"))
    img_bc.colorspace_settings.name = "sRGB"
    tex_bc.image = img_bc
    nt.links.new(tex_bc.outputs["Color"], bsdf.inputs["Base Color"])

    tex_orm = nt.nodes.new("ShaderNodeTexImage")
    tex_orm.location = (-360, -20)
    img_orm = bpy.data.images.load(os.path.join(tex_dir, "orm.png"))
    img_orm.colorspace_settings.name = "Non-Color"
    tex_orm.image = img_orm

    sep = nt.nodes.new("ShaderNodeSeparateColor")
    sep.location = (-80, -20)
    nt.links.new(tex_orm.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    gltf_group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
    gltf_group.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    ao_node = nt.nodes.new("ShaderNodeGroup")
    ao_node.node_tree = gltf_group
    ao_node.location = (180, -260)
    nt.links.new(sep.outputs["Red"], ao_node.inputs["Occlusion"])

    tex_nrm = nt.nodes.new("ShaderNodeTexImage")
    tex_nrm.location = (-360, -320)
    img_nrm = bpy.data.images.load(os.path.join(tex_dir, "normal.png"))
    img_nrm.colorspace_settings.name = "Non-Color"
    tex_nrm.image = img_nrm

    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.location = (-80, -320)
    nrm_map.inputs["Strength"].default_value = 1.0
    nt.links.new(tex_nrm.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def rect_ccw(x0: float, x1: float, y0: float, y1: float) -> list[tuple[float, float]]:
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def rounded_rect_ccw(
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    r: float,
    arc_segs: int = 4,
) -> list[tuple[float, float]]:
    """CCW rounded rectangle polygon in mm."""
    pts = []
    corners = [
        (x1 - r, y0 + r, -0.5 * math.pi, 0.0),
        (x1 - r, y1 - r, 0.0, 0.5 * math.pi),
        (x0 + r, y1 - r, 0.5 * math.pi, math.pi),
        (x0 + r, y0 + r, math.pi, 1.5 * math.pi),
    ]
    for cx, cy, a0, a1 in corners:
        for i in range(arc_segs + 1):
            ang = a0 + (a1 - a0) * (i / arc_segs)
            pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
    return pts


def inset_polygon_ccw(pts_2d, dist: float) -> list[tuple[float, float]]:
    """Inset a simple CCW 2D polygon inward by `dist` mm along clamped miter bisectors."""
    n = len(pts_2d)
    out = []
    for i in range(n):
        p_prev = pts_2d[(i - 1) % n]
        p_cur = pts_2d[i]
        p_next = pts_2d[(i + 1) % n]
        e1x, e1y = p_cur[0] - p_prev[0], p_cur[1] - p_prev[1]
        e2x, e2y = p_next[0] - p_cur[0], p_next[1] - p_cur[1]
        l1 = max(math.hypot(e1x, e1y), 1e-6)
        l2 = max(math.hypot(e2x, e2y), 1e-6)
        n1x, n1y = -e1y / l1, e1x / l1
        n2x, n2y = -e2y / l2, e2x / l2
        bx, by = n1x + n2x, n1y + n2y
        bl = math.hypot(bx, by)
        if bl < 1e-5:
            out.append((p_cur[0] + n1x * dist, p_cur[1] + n1y * dist))
        else:
            bx /= bl
            by /= bl
            denom = max(bx * n1x + by * n1y, 0.5)
            step = min(dist / denom, dist * 1.6)
            out.append((p_cur[0] + bx * step, p_cur[1] + by * step))
    return out


def add_cap_tessellated(bm, verts, pts_2d, flip: bool = False):
    """Exact constrained 2D concave polygon triangulation (never bridges across concave bays)."""
    poly = [Vector((x, y, 0.0)) for (x, y) in pts_2d]
    tris = tessellate_polygon([poly])
    faces = []
    for i0, i1, i2 in tris:
        tri_v = (verts[i0], verts[i2], verts[i1]) if flip else (verts[i0], verts[i1], verts[i2])
        p0, p1, p2 = pts_2d[i0], pts_2d[i1], pts_2d[i2]
        area2 = abs((p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1]))
        if area2 < 1e-6:
            continue
        try:
            faces.append(bm.faces.new(tri_v))
        except ValueError:
            pass
    return faces


def add_extruded_polygon_tagged(
    bm,
    pts_2d,
    z0_mm: float,
    z1_mm: float,
    side_tag: str,
    top_tag: str = "front",
    bot_tag: str = "back",
    cap_bottom: bool = True,
    cap_top: bool = True,
    micro_chamfer_mm: float = 0.0,
    skip_edge_fn=None,
) -> dict:
    """
    Extrude a 2D CCW polygon cleanly from z0_mm to z1_mm with optional tiny CNC top chamfer.
    Each face is explicitly tagged in a dict (face -> uv_tag) so side walls and bevels
    strictly map to dedicated swatches instead of leaking top-photo pixels.
    """
    tags = {}
    n = len(pts_2d)
    z0 = z0_mm * MM
    z_wall_top = (z1_mm - micro_chamfer_mm) * MM
    z1 = z1_mm * MM

    v_bot = [bm.verts.new((x * MM, y * MM, z0)) for (x, y) in pts_2d]
    v_mid = [bm.verts.new((x * MM, y * MM, z_wall_top)) for (x, y) in pts_2d]

    for i in range(n):
        j = (i + 1) % n
        if skip_edge_fn and skip_edge_fn(pts_2d[i], pts_2d[j]):
            continue
        f = bm.faces.new((v_bot[i], v_bot[j], v_mid[j], v_mid[i]))
        tags[f] = side_tag

    if micro_chamfer_mm > 0.0:
        inset_pts = inset_polygon_ccw(pts_2d, micro_chamfer_mm)
        v_top = [bm.verts.new((x * MM, y * MM, z1)) for (x, y) in inset_pts]
        for i in range(n):
            j = (i + 1) % n
            if skip_edge_fn and skip_edge_fn(pts_2d[i], pts_2d[j]):
                continue
            f = bm.faces.new((v_mid[i], v_mid[j], v_top[j], v_top[i]))
            tags[f] = side_tag
        cap_verts, cap_pts = v_top, inset_pts
    else:
        cap_verts, cap_pts = v_mid, pts_2d

    if cap_top:
        for f in add_cap_tessellated(bm, cap_verts, cap_pts, flip=False):
            tags[f] = top_tag
    if cap_bottom:
        for f in add_cap_tessellated(bm, v_bot, pts_2d, flip=True):
            tags[f] = bot_tag

    return tags


def assign_swatch_quad_uv(
    face,
    uv_layer,
    u0: float,
    u1: float,
    v0: float,
    v1: float,
    z_along_u: bool = True,
):
    """Map a quad face cleanly onto a safe dedicated swatch rectangle with non-zero UV area."""
    loops = list(face.loops)
    zs = [l.vert.co.z for l in loops]
    z_min, z_max = min(zs), max(zs)
    z_span = z_max - z_min

    if z_span < 1e-6:
        xs = [l.vert.co.x for l in loops]
        ys = [l.vert.co.y for l in loops]
        x0, x1 = min(xs), max(xs)
        y0, y1 = min(ys), max(ys)
        xs_span = max(x1 - x0, 1e-9)
        ys_span = max(y1 - y0, 1e-9)
        for l, x, y in zip(loops, xs, ys):
            tx = (x - x0) / xs_span
            ty = (y - y0) / ys_span
            l[uv_layer].uv = (u0 + tx * (u1 - u0), v0 + ty * (v1 - v0))
        return

    nrm = face.normal
    tx, ty = -nrm.y, nrm.x
    tl = math.hypot(tx, ty)
    if tl > 1e-6:
        tx /= tl
        ty /= tl
    else:
        tx, ty = 1.0, 0.0
    hs = [l.vert.co.x * tx + l.vert.co.y * ty for l in loops]
    h_min, h_max = min(hs), max(hs)
    h_span = max(h_max - h_min, 1e-9)

    for l, z, h in zip(loops, zs, hs):
        tz = (z - z_min) / z_span
        th = (h - h_min) / h_span
        if z_along_u:
            l[uv_layer].uv = (u0 + tz * (u1 - u0), v0 + th * (v1 - v0))
        else:
            l[uv_layer].uv = (u0 + th * (u1 - u0), v0 + tz * (v1 - v0))


def make_object_from_bm(name: str, bm, mat, z_shift_mm: float = 0.0):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if z_shift_mm != 0.0:
        for v in bm.verts:
            v.co.z += z_shift_mm * MM
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def export_raw_glb(out_path: str):
    """Export current Blender scene as an uncompressed glTF 2.0 .glb ready for QA and KTX2 packing."""
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_apply=True,
    )
