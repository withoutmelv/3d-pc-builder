#!/usr/bin/env python3
"""
Headless Blender 5.2+ QA gate & UV-bleed pixel auditor for 3D PC Builder raw GLBs.

Runs inside Blender (no external Python packages required):
  1. Imports an uncompressed Blender-exported raw `.glb`
  2. Executes `.agents/skills/blender-asset-qa/scripts/qa_check.py` (z-fighting, detached islands,
     normals, degenerate faces, scale, UV bounds/area)
  3. Verifies required interactive node names & optional real-world glTF bounding-box dimensions (mm)
  4. Optional UV swatch isolation & basecolor pixel-leak audit on side walls, bevels, and flanges

Usage:
    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python scripts/blender/qa_audit_glb.py -- \
        --glb /tmp/cpu_raw.glb \
        --required-nodes CPU_IHS,CPU_Substrate \
        --expect-mm 40.0x3.91x40.0 --tol-mm 0.5 \
        --basecolor /tmp/cpu/basecolor.png \
        --uv-rule "obj=CPU_IHS,min_luma=95,exclude_max_z_mm=3.20"
"""

import argparse
import json
import os
import sys

import bpy
from mathutils import Vector

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
QA_SCRIPT_DIR = os.path.join(REPO_ROOT, ".agents", "skills", "blender-asset-qa", "scripts")


def parse_rule(spec: str) -> dict:
    """Parse key=value comma-separated rule string into typed dict."""
    rule = {}
    for token in spec.split(","):
        token = token.strip()
        if not token:
            continue
        if "=" not in token:
            raise ValueError(f"Invalid --uv-rule token (expected key=value): {token}")
        k, v = token.split("=", 1)
        k, v = k.strip(), v.strip()
        if k == "obj":
            rule[k] = v
        else:
            rule[k] = float(v)
    if "obj" not in rule:
        raise ValueError(f"--uv-rule must specify obj=<MeshName>: {spec}")
    return rule


def sample_image_rgb255(pixels_flat, width: int, height: int, u: float, v: float) -> tuple[float, float, float]:
    """Sample Blender Image.pixels (bottom-to-top RGBA float) at OpenGL UV (u, v)."""
    col = max(0, min(width - 1, int(round(u * (width - 1)))))
    row = max(0, min(height - 1, int(round(v * (height - 1)))))
    idx = (row * width + col) * 4
    return (
        pixels_flat[idx] * 255.0,
        pixels_flat[idx + 1] * 255.0,
        pixels_flat[idx + 2] * 255.0,
    )


def world_bbox_gltf_mm(mesh_objects) -> tuple[float, float, float]:
    """Return bounding box size in glTF Y-up millimetres: (X, Y_up=Blender_Z, Z=Blender_Y)."""
    mins = [float("inf")] * 3
    maxs = [float("-inf")] * 3
    for ob in mesh_objects:
        for corner in ob.bound_box:
            w = ob.matrix_world @ Vector(corner)
            for i in range(3):
                mins[i] = min(mins[i], w[i])
                maxs[i] = max(maxs[i], w[i])
    dx = (maxs[0] - mins[0]) * 1000.0
    dy_gltf = (maxs[2] - mins[2]) * 1000.0
    dz_gltf = (maxs[1] - mins[1]) * 1000.0
    return (dx, dy_gltf, dz_gltf)


def audit_uv_rules(mesh_map: dict, rules: list[dict], basecolor_path: str | None) -> list[dict]:
    """Check face centroid UVs against swatch bounds and/or basecolor pixel luminance/chroma."""
    img = None
    pixels = None
    w = h = 0
    if basecolor_path:
        img = bpy.data.images.load(basecolor_path)
        w, h = img.size[0], img.size[1]
        pixels = list(img.pixels)

    reports = []
    for rule in rules:
        obj_name = rule["obj"]
        ob = mesh_map.get(obj_name)
        if ob is None:
            reports.append(
                {
                    "obj": obj_name,
                    "pass": False,
                    "error": f"UV audit target object '{obj_name}' not found",
                }
            )
            continue

        me = ob.data
        uv_layer = me.uv_layers.active
        if uv_layer is None:
            reports.append({"obj": obj_name, "pass": False, "error": "Missing active UV layer"})
            continue

        uv_data = uv_layer.data
        checked = 0
        violations = []
        mat_w = ob.matrix_world
        nrm_mat = mat_w.to_3x3().inverted_safe().transposed()

        for poly in me.polygons:
            center_w = mat_w @ poly.center
            z_mm = center_w.z * 1000.0
            nrm_w = (nrm_mat @ poly.normal).normalized()

            if "max_abs_nz" in rule and abs(nrm_w.z) > rule["max_abs_nz"]:
                continue
            if "min_abs_nz" in rule and abs(nrm_w.z) < rule["min_abs_nz"]:
                continue
            if "min_z_mm" in rule and z_mm < rule["min_z_mm"]:
                continue
            if "max_z_mm" in rule and z_mm > rule["max_z_mm"]:
                continue

            u_avg = sum(uv_data[li].uv.x for li in poly.loop_indices) / len(poly.loop_indices)
            v_avg = sum(uv_data[li].uv.y for li in poly.loop_indices) / len(poly.loop_indices)
            checked += 1

            bad_reason = None
            if "u_min" in rule and u_avg < rule["u_min"]:
                bad_reason = f"u={u_avg:.4f} < {rule['u_min']}"
            elif "u_max" in rule and u_avg > rule["u_max"]:
                bad_reason = f"u={u_avg:.4f} > {rule['u_max']}"
            elif "v_min" in rule and v_avg < rule["v_min"]:
                bad_reason = f"v={v_avg:.4f} < {rule['v_min']}"
            elif "v_max" in rule and v_avg > rule["v_max"]:
                bad_reason = f"v={v_avg:.4f} > {rule['v_max']}"

            if bad_reason is None and ("min_luma" in rule or "max_luma" in rule or "max_b_minus_r" in rule):
                if pixels is None:
                    raise ValueError(f"Pixel-based --uv-rule requires --basecolor: {rule}")
                r, g, b = sample_image_rgb255(pixels, w, h, u_avg, v_avg)
                luma = 0.299 * r + 0.587 * g + 0.114 * b
                if "min_luma" in rule and luma < rule["min_luma"]:
                    bad_reason = f"luma={luma:.1f} < {rule['min_luma']} (rgb=[{r:.0f},{g:.0f},{b:.0f}])"
                elif "max_luma" in rule and luma > rule["max_luma"]:
                    bad_reason = f"luma={luma:.1f} > {rule['max_luma']} (rgb=[{r:.0f},{g:.0f},{b:.0f}])"
                elif "max_b_minus_r" in rule and (b - r) > rule["max_b_minus_r"]:
                    bad_reason = f"b-r={b - r:.1f} > {rule['max_b_minus_r']} (rgb=[{r:.0f},{g:.0f},{b:.0f}])"

            if bad_reason is not None:
                violations.append(
                    {
                        "poly": poly.index,
                        "z_mm": round(z_mm, 3),
                        "nz": round(nrm_w.z, 3),
                        "uv": [round(u_avg, 4), round(v_avg, 4)],
                        "reason": bad_reason,
                    }
                )

        reports.append(
            {
                "obj": obj_name,
                "checked_faces": checked,
                "bad_faces": len(violations),
                "pass": len(violations) == 0 and checked > 0,
                "samples": violations[:5],
            }
        )

    if img is not None:
        bpy.data.images.remove(img)
    return reports


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--glb", required=True, help="Path to Blender-exported raw GLB")
    parser.add_argument("--profile", default="game", choices=("game", "render", "print", "roblox"))
    parser.add_argument("--eps", type=float, default=0.001)
    parser.add_argument("--max-tris", type=int, default=300000)
    parser.add_argument("--required-nodes", default="", help="Comma-separated required mesh names")
    parser.add_argument("--expect-mm", default="", help="Expected glTF WxHxD dimensions in mm (e.g. 40x3.91x40)")
    parser.add_argument("--tol-mm", type=float, default=1.0, help="Tolerance per axis in mm")
    parser.add_argument("--basecolor", default="", help="Optional basecolor.png for UV pixel-leak checks")
    parser.add_argument("--uv-rule", action="append", default=[], help="Repeatable UV/pixel audit rule")
    args = parser.parse_args(argv)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(args.glb))

    mesh_objects = [ob for ob in bpy.context.scene.objects if ob.type == "MESH"]
    mesh_map = {ob.name: ob for ob in mesh_objects}

    errors = []
    if not mesh_objects:
        errors.append("No mesh objects imported from GLB")

    # 1. Run standard blender-asset-qa checks
    sys.path.insert(0, QA_SCRIPT_DIR)
    import qa_check  # noqa: E402

    qa_res = qa_check.run(
        objects=[ob.name for ob in mesh_objects],
        profile=args.profile,
        eps=args.eps,
        max_tris=args.max_tris,
    )
    if not qa_res["pass"]:
        errors.extend(qa_res["errors"])

    # 2. Required interactive nodes contract
    req_nodes = [n.strip() for n in args.required_nodes.split(",") if n.strip()]
    for req in req_nodes:
        if req not in mesh_map:
            errors.append(f"Missing required mesh node '{req}' (found: {sorted(mesh_map.keys())})")

    # 3. Bounding box real-world dimensions in glTF Y-up mm
    dims_mm = world_bbox_gltf_mm(mesh_objects) if mesh_objects else (0.0, 0.0, 0.0)
    if args.expect_mm:
        exp = [float(x) for x in args.expect_mm.lower().split("x")]
        if len(exp) != 3:
            raise ValueError(f"--expect-mm must have 3 dimensions WxHxD, got: {args.expect_mm}")
        for axis_name, actual, expected in zip(("X", "Y", "Z"), dims_mm, exp):
            if abs(actual - expected) > args.tol_mm:
                errors.append(
                    f"Dimension {axis_name} out of tolerance: actual={actual:.2f} mm, expected={expected:.2f} +/- {args.tol_mm:.2f} mm"
                )

    # 4. Optional UV swatch isolation & basecolor pixel-leak audit
    rules = [parse_rule(r) for r in args.uv_rule]
    uv_reports = audit_uv_rules(mesh_map, rules, args.basecolor or None) if rules else []
    for rep in uv_reports:
        if not rep["pass"]:
            detail = rep.get("error") or f"{rep['bad_faces']} bad faces (samples: {rep['samples']})"
            errors.append(f"UV audit failed on {rep['obj']}: {detail}")

    summary = {
        "glb": os.path.abspath(args.glb),
        "pass": len(errors) == 0,
        "meshes": sorted(mesh_map.keys()),
        "dims_gltf_mm": [round(v, 2) for v in dims_mm],
        "qa_warnings": qa_res.get("warnings", []),
        "uv_audit": uv_reports,
        "errors": errors,
    }
    print("QA_AUDIT_JSON:" + json.dumps(summary, ensure_ascii=False))
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
