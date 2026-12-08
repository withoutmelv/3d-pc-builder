---
name: pc-hardware-asset-pipeline
description: >-
  End-to-end real-photo to unified KTX2 PBR 3D hardware asset pipeline for this 3d-pc-builder repo.
  Use when adding a new PC hardware SKU 3D model from real product photos (CPU, M.2 SSD, RAM, GPU,
  cooler, motherboard, PSU, case), fixing baked specular glare / side-wall UV bleed / low-angle
  geometry defects on an existing asset, or packing a Blender raw .glb + PBR maps into
  KHR_mesh_quantization + KHR_texture_basisu and wiring it into manifest.json and the workbench.
---

# PC Hardware 3D Asset Pipeline (`3d-pc-builder`)

Build real-photo, multi-angle-accurate, studio-harmonized PBR `.glb` hardware assets that match the existing KTX2 SKUs under `assets/<category>/<sku>/model.glb`.

Consult [`references/material-and-wiring-spec.md`](references/material-and-wiring-spec.md) when choosing studio roughness/luma calibration values, UASTC swatch layouts, or registering a brand-new SKU in the app.

## Pipeline Steps

### 1. Gather Multi-Angle References
Collect orthographic **front**, **back**, and at least two **3/4 or side-edge** real product photos (e.g. under `2dimage/<category>/`). Record exact real-world dimensions in mm, stepped tier heights, cutouts/notches, cut-edge material (e.g. copper-core teal substrate vs warm-tan FR-4 fiberglass), and which small components (SMDs, capacitors, pins) sit flat on the PCB versus raised IC packages or stickers.

**Done when:** Every raised tier, notch, and side-edge material is measured from both top/bottom and 3/4 side views.

### 2. Generate Delit Studio PBR Maps + Guarded Swatches
Write or extend a Python 3 script (run via `/opt/anaconda3/bin/python3`, since Blender's embedded Python lacks Pillow) importing [`scripts/blender/pbr_kit.py`](../../../scripts/blender/pbr_kit.py). See [`scripts/blender/generate_pbr_textures.py`](../../../scripts/blender/generate_pbr_textures.py) as the reference implementation.

- Rectify and border-dilate cutouts with `extract_photo_rect` / `dilate_into_mask` to eliminate white/alpha halos.
- Remove directional studio lamp gradients and specular glare with `delight_region_gradient` and `soft_compress_highlights` so BaseColor carries flat, neutral albedo while real-time Three.js lighting drives highlights.
- Calibrate ORM (`R=AO`, `G=Roughness`, `B=Metallic`) to the repo's studio matte-satin response and bake OpenGL normals (`height_to_normal_gl`, strength `0.55–0.65`) via `write_pbr_maps`.
- Reserve dedicated swatch bands (`paint_swatch_rect`) separated by `>=12–16 px` guard margins aligned to 4×4 UASTC blocks for every non-top material (metal flanges/chamfers, PCB cut edge, IC epoxy walls, sticker walls). Keep photo tile border bleed (`fill_tile_with_bleed`) strictly outside swatch bands.

**Done when:** `basecolor.png`, `orm.png`, and `normal.png` are generated with delit albedo, studio-calibrated roughness, and zero tile bleed into swatch bands.

### 3. Build Concave-Safe Stepped Geometry in Blender 5.2+
Write or extend a headless Blender script importing [`scripts/blender/mesh_kit.py`](../../../scripts/blender/mesh_kit.py). See [`scripts/blender/build_cpu_ssd_glb.py`](../../../scripts/blender/build_cpu_ssd_glb.py) as the reference implementation.

- Model real-world dimensions in metres (`MM = 0.001`) with exact interactive node names required by the workbench (see `REQUIRED_NODES_BY_KEY` in [`scripts/validate-assets.mjs`](../../../scripts/validate-assets.mjs)).
- Triangulate every concave 2D cap (cutouts, keying notches, C-shaped IC footprints) with `add_cap_tessellated` (`mathutils.geometry.tessellate_polygon`), avoiding `BEAUTY` ngon triangulation that bridges across concave bays.
- Partition stacked stepped components into non-overlapping 2D footprints (or explicit fixed-vertex-count multi-tier loops like `am5_ihs_fixed_loop`) so sub-millimetre steps have zero coplanar overlap and pass z-fighting QA at `eps=0.001`.
- Use explicit `face -> uv_tag` dictionaries (`add_extruded_polygon_tagged`, `assign_swatch_quad_uv`): map strictly horizontal photo caps to the front/back photo tiles, and map every vertical wall, flange shelf, chamfer, and notch interior to its dedicated pure swatch. Omit hidden internal seam edges (`skip_edge_fn`) where adjacent parts meet.
- Export an uncompressed raw `.glb` (`export_raw_glb`) for QA before KTX2 encoding (Blender's glTF importer cannot read `KHR_texture_basisu`).

**Done when:** Raw `.glb` exports cleanly with exact required mesh node names, zero concave bay webs, and swatch-isolated non-top UVs.

### 4. Run Automated QA, KTX2 Encode, and Unified Pack
Run the single-command pipeline CLI ([`scripts/build-pbr-asset.mjs`](../../../scripts/build-pbr-asset.mjs)):

- **Pack any new Blender SKU:**
  ```bash
  npm run asset:pack -- \
    --category <cat> --sku <sku> --name "<Display Name>" \
    --raw-glb <raw.glb> --tex-dir <pbr_png_dir> \
    --required-nodes <NodeA,NodeB> --expect-mm <WxHxD> --tol-mm 0.5 \
    --uv-rule "obj=<SideWallObj>,max_abs_nz=0.85,v_min=<sw_v0>,v_max=<sw_v1>"
  ```
- **Rebuild built-in CPU / M.2 SSD end-to-end:**
  ```bash
  npm run asset:build -- --target all|cpu|storage [--sources-dir 2dimage] [--dry-run]
  ```

This runs [`scripts/blender/qa_audit_glb.py`](../../../scripts/blender/qa_audit_glb.py) (`blender-asset-qa` `qa_check.py` + required nodes + mm bbox + UV/basecolor pixel-leak audit), encodes UASTC KTX2 + mipmaps via `basisu`, packs `KHR_mesh_quantization` + `KHR_texture_basisu` into `assets/<category>/<sku>/model.glb`, syncs `assets/manifest.json`, and runs `npm run validate:assets`.

**Done when:** `QA_AUDIT_JSON` reports `"pass": true` with `0` errors and `0` bad UV faces, and `npm run validate:assets` passes for every SKU.

### 5. Wire New SKU into the App (New SKUs Only)
When introducing a brand-new SKU (not replacing an existing one), update the wiring files listed in [`references/material-and-wiring-spec.md`](references/material-and-wiring-spec.md#project-wiring-checklist) (`server/src/data/parts.json`, `web/src/three/detailed-models.js`, `scripts/validate-assets.mjs`, and workbench anchors if new fitment geometry is needed).

**Done when:** `npm run validate:assets`, `npm test`, `npm run build`, and `npm run format:check` all pass.

### 6. Live Multi-Angle Browser Verification
Start the production server (`npm run build && PORT=3199 npm start`) and inspect the asset in `/backpack` using the browser subagent from **four mandatory angles**:
1. Hero top 3/4 view (material harmony and albedo tone next to peer SKUs)
2. Low-grazing side view (stepped tiers, flanges, chamfers, zero side-wall pixel smear)
3. Opposite/rotated low-grazing side view (notches, PCB cut edge, connectors, SMDs staying flat)
4. Underside view (forward-reading back markings, pads/gold contacts, clean alignment)

Check that the browser has `0` console errors and `0` failed asset requests, then stop the temporary server.

**Done when:** All four views look clean and accurate against the reference photos with zero console or network errors.
