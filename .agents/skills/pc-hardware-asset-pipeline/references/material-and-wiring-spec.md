# Material Calibration, UASTC Encoding & Project Wiring Spec

Reference tables for [`pc-hardware-asset-pipeline`](../SKILL.md).

## 1. Studio PBR Harmonization Targets

Existing `final-assets/` SKUs in `3d-pc-builder` use matte-satin PBR response (mean Roughness `~0.50–0.65`, restrained highlight ceilings). Match these targets so newly built assets blend seamlessly beside the case, motherboard, GPU, cooler, RAM, and PSU:

| Surface | Delit Target Luma (0–255) | Highlight Knee / Ceiling | Roughness (`G`) | Metallic (`B`) | AO (`R`) |
| :------ | :------------------------ | :----------------------- | :-------------- | :------------- | :------- |
| Sandblasted / brushed nickel IHS | `172` | `178 / 196` | `0.40–0.48` (bevel `0.45`) | `0.78–0.80` | `0.98` |
| Laser-etched metal markings | keep native dark ink | — | `0.68` | `0.12` | `0.90` |
| Gold LGA pads / M-key / PCIe fingers | `186` | `178–184 / 204–208` | `0.32–0.34` | `0.86` | `1.00` |
| Matte dark PCB solder mask | native | `125–130 / 168–172` | `0.55–0.58` | `0.02–0.03` | `0.95` |
| Exposed FR-4 fiberglass cut edge | `RGB [180, 170, 134]` | — | `0.62` | `0.02` | `0.94` |
| Silicon IC epoxy package (NAND / controller) | `44` | `130 / 172` | `0.66` | `0.02` | `0.92` |
| Matte black thermal label / sticker | `24–25` | `196–200 / 225–228` | `0.60–0.62` (ink `0.54`) | `0.02–0.03` | `0.96–0.98` |
| SMD passives / solder fillets | native | `135 / 170` | `0.46–0.52` | `0.14–0.36` | `0.95` |

- **Normal map strength (`height_to_normal_gl`)**: `0.55–0.65` (OpenGL `+Y` up). Avoid `>1.0`, which causes plastic sparkle on fine text/silkscreen under studio key lighting.
- **No specular baking**: Always run `delight_region_gradient` across broad flat metal, IC epoxy, and stickers before exporting `basecolor.png`.

## 2. UASTC Swatch Guard & KTX2 Encoding Rules

- **Atlas resolution**: Power-of-two (`2048×1024` for 2-sided rectangular/square parts like CPU/SSD; `2048×2048` for larger multi-face parts).
- **Guard padding**: Keep at least `12–16 px` of solid margin between photo tiles and dedicated side-wall swatch bands, with coordinates divisible by 4 (UASTC 4×4 block boundaries) so GPU block compression and mipmap downsampling never bleed photo pixels into swatch UVs.
- **UV inset**: Sample swatches at least `4–8 px` inside the swatch rectangle (`u0..u1`, `v0..v1`) with non-zero quad UV area (`assign_swatch_quad_uv`).
- **KTX2 encoder defaults** (handled automatically by `npm run asset:pack` / `asset:build`):
  - `basecolor.ktx2`: `basisu -ktx2 -uastc -uastc_level 2 -uastc_rdo_l 0.8 -mipmap -srgb`
  - `orm.ktx2`: `basisu -ktx2 -uastc -uastc_level 2 -uastc_rdo_l 0.5 -mipmap -linear`
  - `normal.ktx2`: `basisu -ktx2 -uastc -uastc_level 2 -uastc_rdo_l 0.4 -mipmap -linear`
- **Multi-material Blender GLBs**: Place per-material PNG triplets in `<tex-dir>/<BlenderMaterialName>/{basecolor,orm,normal}.png`; `asset:pack` encodes each folder and maps it by material name while preserving untextured Blender PBR materials.

## 3. Project Wiring Checklist (Adding a New SKU)

1. **Unified GLB & Manifest**: Run `npm run asset:pack` to emit `assets/<category>/<sku>/model.glb` and upsert `assets/manifest.json`.
2. **Part Catalog ([`server/src/data/parts.json`](../../../server/src/data/parts.json))**: Add the part record with matching `category`, `sku`, `id`, `name`, `brand`, `dimensions` (mm), `specs`, and `modelKey`.
3. **Validator Contract ([`scripts/validate-assets.mjs`](../../../scripts/validate-assets.mjs))**: Register required interactive node names under `REQUIRED_NODES_BY_KEY['<category>/<sku>']`.
4. **3D Workbench Loader ([`web/src/three/detailed-models.js`](../../../web/src/three/detailed-models.js))**: Register the GLB URL in `modelUrls` (and builder helper if the new SKU introduces a new `modelKey` or assembly behavior).
5. **Interactive Node Contracts by Category**:
   - `cpu`: `CPU_IHS`, `CPU_Substrate`
   - `storage`: `ssd_Body_pcb`, `ssd_Body_gold`
   - `memory`: `ram_Body`, `ram_Contacts`
   - `gpu`: `gpu_Rotor_1`, `gpu_Rotor_2`, `gpu_Rotor_3`, `gpu_PCB_gold`
   - `cooler` (air): `cooler_Heatsink`, `cooler_Coldplate`, `cooler_Crossbar`, `cooler_Fan_1/2`, `cooler_Rotor_1/2`, `cooler_AM5_Rail_1/-1`, `cooler_Wire_Clip_*`
   - `cooler` (AIO): `aio_Radiator`, `aio_Fan_1..3`, `aio_Rotor_1..3`, `aio_Rgb_1..3`, `aio_Pump`, `aio_Pump_Rotor`, `aio_Pump_Rgb`
   - `motherboard`: `AM5_Socket`, `Socket_LoadPlate`, `Socket_Lever`, `Cooler_Bracket_Upper/Lower`, `PCIe_Latch_1`, `M2_Socket_1`, `M2_Q_Latch_1`, `M2_Cover_1`, `DIMM_Clip_A1/A2/B1/B2`
   - `case`: `case_Side_Glass_Pane/Frame`, `case_Slot_Cover_1..7`, `case_Standoff_0_0..2_2`, `case_Front/Rear/Top_Fan_*`, `case_Front/Rear/Top_Rotor_*`
   - `psu`: body meshes only (no mandatory animated sub-nodes)
