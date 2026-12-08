#!/usr/bin/env node
/**
 * Generic anchor-extracting batch baker for `final-assets/` PC core hardware SKUs.
 *
 * Reads the curated SKU list in `scripts/curated-final-assets.mjs`, automatically:
 *   1. Extracts real mounting anchors from each source GLB's semantic helper meshes
 *      (MOTHERBOARD, PSU, SIDE_PANEL_WINDOW, PCIE_BRACKET_*, CASE_FAN_*, MOBO_BOUNDING_BOX,
 *       CPU_AM5/COOLER_MOUNT, DIMM_01..04, PCIE_X16_01, PCIE_CONNECTOR, RAM_MODULE_PINS,
 *       CPU_BLOCK_MOUNT/PORT, RADIATOR_BBOX/CASE_FAN/PORT, PSU_BBOX).
 *   2. Strips all helper/bounding-box meshes & normalizes canonical pose, units (m), and pivots.
 *   3. Standardizes interactive nodes (case glass/brackets/standoffs/OEM fans, motherboard AM5
 *      socket/clips/M.2 latch, GPU spinning rotors, AIO pump + radiator + instanced fans).
 *   4. Preserves embedded KTX2 textures byte-for-byte with KHR_mesh_quantization.
 *   5. Writes calibrated GLBs to `assets/<category>/<sku>/model.glb`, populates unified `anchors`
 *      on ALL entries in `assets/manifest.json` (including baseline 9 SKUs), and syncs `parts.json`.
 *
 * Usage:
 *   node scripts/bake-final-assets-batch.mjs [--only=sku1,sku2] [--dry-run]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  ASSETS,
  FINAL_ASSETS,
  KTX2_MAGIC,
  ROOT,
  buildGlb,
  expandToFloatAttributes,
  hasAncestor,
  loadGitGlb,
  loadGlbFile,
  makeCollector,
  matrix,
  mm,
  parseGlbChunks,
} from './bake-part-models.mjs';
import { CURATED_FINAL_ASSETS, FAN_DONORS } from './curated-final-assets.mjs';
import {
  ATX_SCREW_COORDS,
  BOARD_ANCHORS,
  CASE_ANCHORS,
  GPU_ANCHORS,
} from '../web/src/three/hardware-anchors.js';

const DRY_RUN = process.argv.includes('--dry-run');
const ONLY_ARG = process.argv.find((a) => a.startsWith('--only='));
const ONLY_SET = ONLY_ARG ? new Set(ONLY_ARG.slice(7).split(',').filter(Boolean)) : null;

const PARTS_PATH = path.join(ROOT, 'server', 'src', 'data', 'parts.json');
const MANIFEST_PATH = path.join(ASSETS, 'manifest.json');

const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;
const rVec = (v) => v.map(round1);

const HELPER_MAT_RE = /bounding|buonding|buongding|bouding|bbox|^bb$|^bc\d+$/i;
const HELPER_NODE_RE =
  /^(?:MOBO_BOUNDING_BOX|COOLER_MOUNT|CPU_AM5|DIMM_0\d|PCIE_X16_|PCIE_X1_|PCIE_CONNECTOR|RAM_MODULE_PINS|MODULE_BBOX|PSU_BBOX|PSU(?:_?\d+)?$|MOTHERBOARD(?:_?\d+)?$|CASE_FAN_|CASE_RADIATOR|RADIATOR_BBOX|RADIATOR_CASE_FAN|RADIATOR_PORT|CPU_BLOCK_MOUNT|CPU_BLOCK_PORT|RGB_BOX_|FAN_BBOX|FAN_BOX|through\d*$|bc\d+$)/i;

function isHelperMesh(o) {
  if (!o.isMesh) return false;
  const matName = o.material?.name || '';
  if (HELPER_MAT_RE.test(matName) || (o.material?.opacity ?? 1) <= 0) return true;
  if (HELPER_NODE_RE.test(o.name || '')) return true;
  return false;
}

function isPhysicalMesh(o) {
  return o.isMesh && !isHelperMesh(o);
}

function extractSourceHash(relPath) {
  const base = path.basename(relPath).replace(/__(low|high)\.glb$/, '');
  const segs = base.split('__');
  return segs[2] || '';
}

function getTransformedBox(object, transformMat = mm) {
  const geo = expandToFloatAttributes(object.geometry);
  geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(transformMat, object.matrixWorld));
  geo.computeBoundingBox();
  const box = geo.boundingBox ? geo.boundingBox.clone() : new THREE.Box3();
  geo.dispose();
  return box;
}

function collectBoxes(scene, predicate, transformMat = mm) {
  const out = [];
  scene.traverse((o) => {
    if (!o.isMesh || !predicate(o)) return;
    const box = getTransformedBox(o, transformMat);
    if (!box.isEmpty()) {
      out.push({
        object: o,
        name: o.name || '',
        matName: o.material?.name || '',
        box,
        center: box.getCenter(new THREE.Vector3()),
        size: box.getSize(new THREE.Vector3()),
      });
    }
  });
  return out;
}

function physicalBounds(scene, extraExclude = () => false, transformMat = mm) {
  const box = new THREE.Box3();
  scene.traverse((o) => {
    if (!isPhysicalMesh(o) || extraExclude(o)) return;
    const b = getTransformedBox(o, transformMat);
    if (!b.isEmpty()) box.union(b);
  });
  return box;
}

function uprightCaseToChassis(ux, uy, uz, halfW, halfH) {
  return [uz, -ux + halfW, -uy + halfH];
}

function chassisToUprightMatrix(cx, cy, cz, halfW, halfH, euler = [0, 0, 0], scale = [1, 1, 1]) {
  const ux = (halfW - cy) / 1000;
  const uy = (halfH - cz) / 1000;
  const uz = cx / 1000;
  const scl = Array.isArray(scale) ? scale : [scale, scale, scale];
  return new THREE.Matrix4().compose(
    new THREE.Vector3(ux, uy, uz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...euler)),
    new THREE.Vector3(...scl),
  );
}

// Memoized donor assets (legacy interactive hardware + OEM fans)
const donorCache = new Map();
async function getFanDonor(key) {
  if (!donorCache.has(`fan:${key}`)) {
    const bundle = await loadGlbFile(path.join(FINAL_ASSETS, FAN_DONORS[key]), `fan:${key}`);
    const box = physicalBounds(bundle.scene);
    donorCache.set(`fan:${key}`, {
      bundle,
      center: box.getCenter(new THREE.Vector3()),
      size: box.getSize(new THREE.Vector3()),
    });
  }
  return donorCache.get(`fan:${key}`);
}

async function getLegacyDonor(gitPath) {
  if (!donorCache.has(`git:${gitPath}`)) {
    donorCache.set(`git:${gitPath}`, await loadGitGlb(gitPath));
  }
  return donorCache.get(`git:${gitPath}`);
}

// ============================================================================
// 1. GENERIC CASE BAKER (Anchor extraction + Glass + PCIe Brackets + Fans)
// ============================================================================
async function bakeCuratedCase(spec) {
  const srcData = await loadGlbFile(path.join(FINAL_ASSETS, spec.source), `src:${spec.sku}`);
  const legCase = await getLegacyDonor('assets/case/case.glb');
  const fanTheme = spec.fanTheme || 'black';
  const fan120 = await getFanDonor(fanTheme === 'white' ? 'white120' : 'black120');
  const fan140 = await getFanDonor(fanTheme === 'white' ? 'white120' : 'black140');

  const bundles = { source: srcData, legacy: legCase, fan120: fan120.bundle, fan140: fan140.bundle };
  const parts = [];
  const { add } = makeCollector(parts);

  // Exclude opaque inner helper slabs if clearly named OPA only when bounding box matches
  const isSideGlass = (o) =>
    /side_panel_window/i.test(o.name || '') || /side_panel_window/i.test(o.material?.name || '');
  const isPcieBracket = (o) => /^PCIE_BRACKET_0?(\d+)/i.test(o.name || '');

  const rawPhysBox = physicalBounds(srcData.scene);
  const rawCtr = rawPhysBox.getCenter(new THREE.Vector3());
  const rawSize = rawPhysBox.getSize(new THREE.Vector3());
  const halfW = rawSize.x / 2;
  const halfH = rawSize.y / 2;

  // Normalize upright case: centered in X/Z around 0, feet resting flush on y=0
  const pose = matrix([
    [1000, 0, 0, -rawCtr.x],
    [0, 1000, 0, -rawPhysBox.min.y],
    [0, 0, 1000, -rawCtr.z],
  ]);

  // 1. Static chassis body (excluding glass panel, PCIe brackets, and helper boxes)
  add(
    srcData,
    'source',
    (o) => isPhysicalMesh(o) && !isSideGlass(o) && !isPcieBracket(o),
    pose,
  );

  // 2. Tempered glass side panel (split into pane & frame by thickness or material name)
  const glassMeshes = collectBoxes(srcData.scene, isSideGlass, pose);
  const glassBox = new THREE.Box3();
  for (const g of glassMeshes) {
    glassBox.union(g.box);
    const isFrame = /pad|frame/i.test(g.matName) || (glassMeshes.length > 1 && g.size.x > 4.5);
    add(
      srcData,
      'source',
      (o) => o === g.object,
      pose,
      isFrame ? 'case_Side_Glass_Frame' : 'case_Side_Glass_Pane',
    );
  }
  const glassCtr = glassBox.isEmpty()
    ? new THREE.Vector3(-halfW, halfH, 0)
    : glassBox.getCenter(new THREE.Vector3());
  const panelPivotChassis = uprightCaseToChassis(glassCtr.x, glassCtr.y, glassCtr.z, halfW, halfH);

  // 3. Removable horizontal PCIe slot brackets (slots 1..7, ignore vertical 8/9)
  const bracketItems = collectBoxes(srcData.scene, isPcieBracket, pose)
    .map((b) => {
      const m = b.name.match(/^PCIE_BRACKET_0?([1-9])(?:$|00|_)/i);
      return { ...b, slotNum: m ? Number(m[1]) : 99 };
    })
    .filter((b) => b.slotNum >= 1 && b.slotNum <= 7 && b.size.x > 60)
    .sort((a, b) => a.slotNum - b.slotNum);

  const slotCoversMeta = [];
  for (const br of bracketItems) {
    const nodeName = `case_Slot_Cover_${br.slotNum}`;
    add(srcData, 'source', (o) => o === br.object, pose, nodeName);
    const chCtr = uprightCaseToChassis(br.center.x, br.center.y, br.center.z, halfW, halfH);
    const chMaxY = -br.box.min.x + halfW; // top tab height in chassisHolder +Y
    slotCoversMeta.push({
      slotNum: br.slotNum,
      name: nodeName,
      chassisPos: chCtr,
      topTabY: chMaxY,
    });
  }

  // Group primary GPU PCIe brackets (slots 2+3 and slot 4, or slots 1+2 and 3 on 4-slot mATX cases)
  const slotCoverGroups = [];
  const hasSlot = (n) => slotCoversMeta.find((s) => s.slotNum === n);
  if (hasSlot(2) && hasSlot(3)) {
    slotCoverGroups.push({
      names: ['case_Slot_Cover_2', 'case_Slot_Cover_3'],
      screwZ: round1((hasSlot(2).chassisPos[2] + hasSlot(3).chassisPos[2]) / 2),
      screwX: round1(hasSlot(2).chassisPos[0]),
      screwY: round1(hasSlot(2).topTabY - 1.4),
    });
    if (hasSlot(4)) {
      slotCoverGroups.push({
        names: ['case_Slot_Cover_4'],
        screwZ: round1(hasSlot(4).chassisPos[2]),
        screwX: round1(hasSlot(4).chassisPos[0]),
        screwY: round1(hasSlot(4).topTabY - 1.4),
      });
    }
  } else if (slotCoversMeta.length >= 2) {
    slotCoverGroups.push({
      names: [slotCoversMeta[0].name, slotCoversMeta[1].name],
      screwZ: round1((slotCoversMeta[0].chassisPos[2] + slotCoversMeta[1].chassisPos[2]) / 2),
      screwX: round1(slotCoversMeta[0].chassisPos[0]),
      screwY: round1(slotCoversMeta[0].topTabY - 1.4),
    });
  }

  // 4. Extract MOTHERBOARD mount anchor & place calibrated brass standoffs
  const moboBoxes = collectBoxes(srcData.scene, (o) => /^MOTHERBOARD/i.test(o.name || ''), pose);
  const moboCtr = moboBoxes[0]?.center || new THREE.Vector3(halfW - 35, halfH + 35, -75);
  const mbChassis = uprightCaseToChassis(moboCtr.x, moboCtr.y, moboCtr.z, halfW, halfH);
  const boardMount = { x: round1(mbChassis[0]), y: round1(mbChassis[1]), z: round1(mbChassis[2]) };

  const standoffSrcBox = new THREE.Box3();
  legCase.scene.traverse((o) => {
    if (o.isMesh && hasAncestor(o, 'case_Standoff_0_0')) {
      standoffSrcBox.union(getTransformedBox(o, mm));
    }
  });
  const stCtr = standoffSrcBox.getCenter(new THREE.Vector3());
  const stCenterLocal = new THREE.Matrix4()
    .makeTranslation(-stCtr.x, -stCtr.y, -stCtr.z)
    .multiply(mm);
  ATX_SCREW_COORDS.forEach(([sx, sz], i) => {
    const row = Math.floor(i / 3);
    const col = i % 3;
    add(
      legCase,
      'legacy',
      (o) => hasAncestor(o, 'case_Standoff_0_0'),
      stCenterLocal,
      `case_Standoff_${row}_${col}`,
      {
        harmonize: true,
        instanceKey: 'case_standoff',
        nodeMatrix: chassisToUprightMatrix(
          boardMount.x + sx,
          boardMount.y - 4.0,
          boardMount.z + sz,
          halfW,
          halfH,
        ),
      },
    );
  });

  // 5. Extract PSU mount anchor from PSU helper box (min.z = rear mounting plane!)
  const psuBoxes = collectBoxes(srcData.scene, (o) => /^PSU(?:_?\d+)?$/i.test(o.name || ''), pose);
  const psuBox = psuBoxes[0]?.box;
  const psuRearX = psuBox ? round1(psuBox.min.z) : round1(-rawSize.z / 2 + 8);
  const psuCtrChassis = psuBox
    ? uprightCaseToChassis(
        psuBoxes[0].center.x,
        psuBoxes[0].center.y,
        psuBox.min.z + 90,
        halfW,
        halfH,
      )
    : [psuRearX + 90, round1(halfW), round1(halfH - 52)];
  // Note: createDetailedStock translates PSU +75 mm along chassisHolder +Y, so psuMount.y = psuCenterY - 75
  const psuCenterY = round1(psuCtrChassis[1]);
  const psuMount = {
    x: round1(psuCtrChassis[0]),
    y: round1(psuCenterY - 75),
    z: round1(psuCtrChassis[2]),
  };
  const psuScrewCoords = [
    [round1(psuCenterY - 68), round1(psuMount.z - 36)],
    [round1(psuCenterY + 68), round1(psuMount.z - 36)],
    [round1(psuCenterY - 68), round1(psuMount.z + 36)],
    [round1(psuCenterY + 68), round1(psuMount.z + 36)],
  ];

  // Helper for placing instanced OEM fans cleanly from donor
  function addInstancedFan(donorKey, donorObj, prefix, idx, chPos, euler, scaleVec) {
    const c = donorObj.center;
    const centerMat = new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z).multiply(mm);
    const nm = chassisToUprightMatrix(chPos[0], chPos[1], chPos[2], halfW, halfH, euler, scaleVec);
    const suffix = idx !== null ? `_${idx + 1}` : '';
    const isBlade = (o) => isPhysicalMesh(o) && /SPINNING_FAN_BLADES/i.test(o.name || '');
    const isRgb = (o) => /RGB_CIRCLE_AREA|RGB_EMISSIVE/i.test(o.name || '');
    const isFrame = (o) => isPhysicalMesh(o) && !isBlade(o) && !isRgb(o);

    add(donorObj.bundle, donorKey, isFrame, centerMat, `${prefix}_Fan${suffix}`, {
      instanceKey: `${donorKey}_frame`,
      nodeMatrix: nm,
    });
    add(donorObj.bundle, donorKey, isBlade, centerMat, `${prefix}_Rotor${suffix}`, {
      instanceKey: `${donorKey}_rotor`,
      nodeMatrix: nm,
    });
    add(donorObj.bundle, donorKey, isRgb, centerMat, `${prefix}_Rgb${suffix}`, {
      instanceKey: `${donorKey}_rgb`,
      nodeMatrix: nm,
    });
  }

  // 6. Auto-populate OEM Front, Rear, and Top Fans from CASE_FAN_* helper boxes
  const frontHelpers = collectBoxes(srcData.scene, (o) => /^CASE_FAN_FRONT/i.test(o.name || ''), pose);
  const frontFans = [];
  if (frontHelpers[0]) {
    const fb = frontHelpers[0];
    const spanY = fb.size.y;
    const count = spanY >= 350 ? 3 : 2;
    const pitch = Math.min(122, spanY / count);
    const use140 = count === 2 && fb.size.x >= 138;
    const donorKey = use140 ? 'fan140' : 'fan120';
    const donorObj = use140 ? fan140 : fan120;
    const scaleVec =
      use140 && fanTheme === 'white' ? [140 / 120, 140 / 120, 1] : [1, 1, 1];
    for (let i = 0; i < count; i++) {
      const uy = fb.center.y + (i - (count - 1) / 2) * pitch;
      const chPos = uprightCaseToChassis(fb.center.x, uy, fb.center.z, halfW, halfH);
      frontFans.push({ x: round1(chPos[0]), y: round1(chPos[1]), z: round1(chPos[2]) });
      addInstancedFan(donorKey, donorObj, 'case_Front', i, chPos, [0, 0, 0], scaleVec);
    }
  }

  const rearHelpers = collectBoxes(srcData.scene, (o) => /^CASE_FAN_REAR/i.test(o.name || ''), pose);
  let rearFan = null;
  if (rearHelpers[0]) {
    const rb = rearHelpers[0];
    const chPos = uprightCaseToChassis(rb.center.x, rb.center.y, rb.center.z, halfW, halfH);
    rearFan = { x: round1(chPos[0]), y: round1(chPos[1]), z: round1(chPos[2]) };
    addInstancedFan('fan120', fan120, 'case_Rear', null, chPos, [0, 0, 0], [1, 1, 1]);
  }

  const topHelpers = collectBoxes(srcData.scene, (o) => /^CASE_FAN_TOP/i.test(o.name || ''), pose);
  const topFans = [];
  let aioRadiator = { x: -15, y: round1(halfW + 15), z: round1(-halfH + 22) };
  if (topHelpers[0]) {
    const tb = topHelpers[0];
    const spanZ = tb.size.z;
    const count = spanZ >= 355 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const uz = tb.center.z + (i - (count - 1) / 2) * 120;
      const chPos = uprightCaseToChassis(tb.center.x, tb.center.y, uz, halfW, halfH);
      topFans.push({ x: round1(chPos[0]), y: round1(chPos[1]), z: round1(chPos[2]) });
      addInstancedFan('fan120', fan120, 'case_Top', i, chPos, [Math.PI / 2, 0, 0], [1, 1, 1]);
    }
    const radCh = uprightCaseToChassis(tb.center.x, tb.center.y + 4, tb.center.z, halfW, halfH);
    aioRadiator = { x: round1(radCh[0]), y: round1(radCh[1]), z: round1(radCh[2]) };
  }

  const rigY = round1(halfH + 1.25);
  const rigZ = round1(-halfW);
  const boardThicknessHalf = 2.3;
  const boardInstalledWorld = [
    round1(boardMount.x),
    round1(rigY - boardMount.z),
    round1(rigZ + boardMount.y + boardThicknessHalf),
  ];

  const anchors = {
    dimensionsMm: [round1(rawSize.x), round1(rawSize.y), round1(rawSize.z)],
    halfW: round2(halfW),
    halfH: round2(halfH),
    rigPosition: [0, rigY, rigZ],
    boardMount,
    boardThicknessHalf,
    boardInstalledWorld,
    psuMount,
    psuRearX,
    psuScrewCoords,
    frontFans,
    rearFan,
    topFans,
    aioRadiator,
    slotCoverGroups,
    panelPivot: {
      x: 0,
      y: round1(panelPivotChassis[1]),
      z: round1(panelPivotChassis[2]),
    },
    glassRearX: round1(-rawSize.z / 2 + 12),
    powerButton: [round1(rawSize.z / 2 - 42), round1(rawSize.x * 0.78), round1(-halfH + 0.6)],
  };

  const baked = buildGlb(parts, bundles);
  return { baked, anchors, dimensions: anchors.dimensionsMm };
}

// ============================================================================
// 2. GENERIC MOTHERBOARD BAKER (ATX/mATX/ITX via MOBO_BOUNDING_BOX + AM5 Socket)
// ============================================================================
async function bakeCuratedMotherboard(spec) {
  const srcData = await loadGlbFile(path.join(FINAL_ASSETS, spec.source), `src:${spec.sku}`);
  const legBoard = await getLegacyDonor('assets/motherboard/motherboard.glb');
  const bundles = { source: srcData, legacy: legBoard };
  const parts = [];
  const { add } = makeCollector(parts);

  // Align every motherboard using its universal 304.8 x 243.8 mm MOBO_BOUNDING_BOX reference plane
  const moboBoxes = collectBoxes(srcData.scene, (o) => /^MOBO_BOUNDING_BOX/i.test(o.name || ''), mm);
  const refCtr = moboBoxes[0]?.center || physicalBounds(srcData.scene).getCenter(new THREE.Vector3());

  // Rotate vertical raw board (-X components, +Y top, +Z right) -> flat boardRoot (+Y up, -Z top, +X right)
  const pose = matrix([
    [0, 0, 1000, -refCtr.z],
    [-1000, 0, 0, refCtr.x + 1.6],
    [0, -1000, 0, refCtr.y],
  ]);

  const physBox = physicalBounds(srcData.scene, () => false, pose);
  const physSize = physBox.getSize(new THREE.Vector3());

  // Extract real CPU/COOLER_MOUNT, DIMM_01..04, and PCIE_X16_01 anchors in boardRoot mm space
  const cpuBoxes = collectBoxes(
    srcData.scene,
    (o) => /^(?:CPU_AM5|COOLER_MOUNT|CPU\d*$)/i.test(o.name || ''),
    pose,
  );
  const cpuRef =
    cpuBoxes.find((b) => /^CPU_AM5/i.test(b.name)) ||
    cpuBoxes.find((b) => /^COOLER_MOUNT/i.test(b.name)) ||
    cpuBoxes[0];
  const cpuX = round1(cpuRef ? cpuRef.center.x : 7);
  const cpuZ = round1(cpuRef ? cpuRef.center.z : -62);

  const dimmBoxes = collectBoxes(srcData.scene, (o) => /^DIMM_0\d/i.test(o.name || ''), pose).sort(
    (a, b) => a.center.x - b.center.x,
  );
  const dimmX = dimmBoxes.length
    ? dimmBoxes.map((b) => round1(b.center.x))
    : [61.8, 70.9, 80.2, 89.8];
  const dimmZ = round1(dimmBoxes[0]?.center.z ?? -67.3);
  const dimmClipZ = round1((dimmBoxes[0]?.box.max.z ?? 3.5) + 1.2);

  const pcieBoxes = collectBoxes(srcData.scene, (o) => /^PCIE_X16_01/i.test(o.name || ''), pose);
  const pcieBox = pcieBoxes[0];
  const pcie1CenterX = round1(pcieBox ? pcieBox.center.x : -34.3);
  const pcie1CenterZ = round1(pcieBox ? pcieBox.center.z : 30.6);
  const pcie1LatchPivot = [
    round1((pcieBox ? pcieBox.box.max.x : 10.2) + 2.8),
    4.5,
    pcie1CenterZ,
  ];

  // Keep solid PCB untouched below y=2.2; surgically open only the AM5 socket footprint above y=2.2
  const keepBoardGeom = (p) => {
    if (p.y < 2.2) return true;
    if (p.x > cpuX - 28 && p.x < cpuX + 32 && p.z > cpuZ - 35 && p.z < cpuZ + 38) return false;
    return true;
  };
  add(srcData, 'source', isPhysicalMesh, pose, undefined, { keep: keepBoardGeom });

  // Inject harmonized interactive AM5 socket, load plate, lever, cooler brackets at exact (cpuX, cpuZ)
  const cpuShift = new THREE.Matrix4().makeTranslation(cpuX - 7, 0, cpuZ - -62).multiply(mm);
  for (const name of [
    'AM5_Socket',
    'AM5_Backplate',
    'Socket_LoadPlate',
    'Socket_Lever',
    'Cooler_Bracket_Upper',
    'Cooler_Bracket_Lower',
  ]) {
    add(legBoard, 'legacy', (o) => hasAncestor(o, name), cpuShift, name, { harmonize: true });
  }

  // Place primary M.2 socket & Q-Latch cleanly between CPU and PCIe slot 1
  const m2Z = round1(Math.min(pcie1CenterZ - 18, Math.max(cpuZ + 52, (cpuZ + pcie1CenterZ) * 0.5 + 16)));
  const m2MouthX = round1(Math.min(dimmX[0] - 28, cpuX + 12));
  const m2Shift = new THREE.Matrix4().makeTranslation(m2MouthX - 16, 0, m2Z - 7).multiply(mm);
  for (const name of ['M2_Socket_1', 'M2_Q_Latch_1']) {
    add(legBoard, 'legacy', (o) => hasAncestor(o, name), m2Shift, name, { harmonize: true });
  }

  // Inject PCIe_Latch_1 at real PCIE_X16_01 tail
  const pcieLatchShift = new THREE.Matrix4()
    .makeTranslation(pcie1LatchPivot[0] - 34, 0.5, pcie1LatchPivot[2] - 30)
    .multiply(mm);
  add(legBoard, 'legacy', (o) => hasAncestor(o, 'PCIe_Latch_1'), pcieLatchShift, 'PCIe_Latch_1', {
    harmonize: true,
  });

  // Inject 2 or 4 DIMM_Clip_* latches at the board's exact real DIMM_01..0N ends
  const slotNames = dimmX.length === 2 ? ['A2', 'B2'] : ['A1', 'A2', 'B1', 'B2'];
  const legacyClipX = dimmX.length === 2 ? [75, 95] : [65, 75, 85, 95];
  slotNames.forEach((slot, idx) => {
    const dx = dimmX[idx] - legacyClipX[idx];
    const dz = dimmClipZ - 8;
    const clipShift = new THREE.Matrix4().makeTranslation(dx, 0, dz).multiply(mm);
    add(
      legBoard,
      'legacy',
      (o) => hasAncestor(o, `DIMM_Clip_${slot}`),
      clipShift,
      `DIMM_Clip_${slot}`,
      { harmonize: true },
    );
  });

  // Filter ATX_SCREW_COORDS to holes actually present on this board's PCB footprint (9 ATX / 6 mATX / 4 ITX)
  const screwCoords = ATX_SCREW_COORDS.filter(
    ([sx, sz]) =>
      sx >= physBox.min.x - 4 &&
      sx <= physBox.max.x + 4 &&
      sz >= physBox.min.z - 4 &&
      sz <= physBox.max.z + 4,
  );

  const rightEdge = round1(physBox.max.x - 6);
  const topEdge = round1(physBox.min.z + 7);
  const botEdge = round1(physBox.max.z - 6);
  const leftX = round1(physBox.min.x + 44);

  const anchors = {
    formFactor: spec.specs.formFactor,
    cpu: [cpuX, 4.6, cpuZ],
    cpuTopY: 8.51,
    socketCoverPivot: [cpuX, 5, round1(cpuZ - 34)],
    socketLeverPivot: [round1(cpuX + 31), 4, round1(cpuZ - 33)],
    coolerMountZ: [round1(cpuZ - 45), round1(cpuZ + 45)],
    dimmX,
    dimmZ,
    dimmClipZ,
    dimmSlotCount: dimmX.length,
    pcie1CenterX,
    pcie1CenterZ,
    pcie1LatchPivot,
    m2SlotMouth: [m2MouthX, 3.0, m2Z],
    m2QLatch: [round1(m2MouthX - 78), 3.6, m2Z],
    m2CoverOrigin: [round1(m2MouthX - 37), 8.0, m2Z],
    hasM2Cover: false,
    screwCoords,
    powerPorts: {
      atx24: [rightEdge, 19.5, round1(dimmZ)],
      cpuEps8: [round1(cpuX - 56), 13.8, topEdge],
      frontPower: [round1(rightEdge - 6), 9.8, botEdge],
      usbC: [rightEdge, 9.2, round1(dimmZ + 36)],
      usb3: [rightEdge, 11.4, round1(dimmZ + 58)],
      hdAudio: [leftX, 9.8, botEdge],
      cpuFanHeader: [round1(Math.min(rightEdge - 10, cpuX + 55)), 11.2, topEdge],
      aioPumpHeader: [round1(Math.min(rightEdge - 22, cpuX + 43)), 11.2, topEdge],
    },
  };

  const baked = buildGlb(parts, bundles);
  return {
    baked,
    anchors,
    dimensions: [round1(physSize.z), round1(physSize.x), round1(physSize.y)],
  };
}

// ============================================================================
// 3. GENERIC COOLER BAKER (Air Cooler + Paired AIO Coldblock/Radiator/Fans)
// ============================================================================
async function bakeCuratedCooler(spec) {
  if (spec.coolerKind === 'aio') {
    return bakeCuratedAio(spec);
  }
  const srcData = await loadGlbFile(path.join(FINAL_ASSETS, spec.source), `src:${spec.sku}`);
  const legCooler = await getLegacyDonor('assets/cooler/cooler.glb');
  const bundles = { source: srcData, legacy: legCooler };
  const parts = [];
  const { add } = makeCollector(parts);

  // Extract CPU_BLOCK_MOUNT coldplate center in raw mm space
  const mountBoxes = collectBoxes(srcData.scene, (o) => /^CPU_BLOCK_MOUNT/i.test(o.name || ''), mm);
  const rawPhys = physicalBounds(srcData.scene);
  const mc = mountBoxes[0]?.center || new THREE.Vector3(rawPhys.max.x, rawPhys.getCenter(new THREE.Vector3()).y, rawPhys.getCenter(new THREE.Vector3()).z);

  // Rotate raw cooler (+X coldplate, -X top, Y width, Z airflow depth) -> canonical cooler GLB space
  // matching thermalright-ps120se (coldplate at y=0, top at +Y, fans along Z; runtime applies rotY +PI/2)
  const pose = matrix([
    [0, 1000, 0, -mc.y],
    [-1000, 0, 0, mc.x],
    [0, 0, 1000, -mc.z],
  ]);

  const bladeMeshes = collectBoxes(
    srcData.scene,
    (o) => isPhysicalMesh(o) && /SPINNING_FAN_BLADES/i.test(o.name || ''),
    pose,
  ).sort((a, b) => a.center.z - b.center.z);

  add(
    srcData,
    'source',
    (o) => isPhysicalMesh(o) && !/SPINNING_FAN_BLADES/i.test(o.name || ''),
    pose,
    'cooler_Heatsink',
  );
  bladeMeshes.forEach((b, idx) => {
    add(srcData, 'source', (o) => o === b.object, pose, `cooler_Rotor_${idx + 1}`);
  });

  // Include harmonized AM5 mounting rails & spacers so bench/in-case mounting animation matches!
  for (const name of [
    'cooler_AM5_Rail_1',
    'cooler_AM5_Rail_-1',
    ...[1, -1].flatMap((i) => [`cooler_Spacer_${i}_27`, `cooler_Spacer_${i}_-27`]),
  ]) {
    add(legCooler, 'legacy', (o) => hasAncestor(o, name), mm, name, { harmonize: true });
  }

  const bakedBox = physicalBounds(srcData.scene, () => false, pose);
  const sz = bakedBox.getSize(new THREE.Vector3());
  const anchors = {
    type: 'air',
    hasDetachableFans: false,
    rotorCount: bladeMeshes.length,
    heightMm: round1(sz.y),
  };

  const baked = buildGlb(parts, bundles);
  return {
    baked,
    anchors,
    dimensions: [round1(sz.x), round1(sz.y), round1(sz.z)],
  };
}

async function bakeCuratedAio(spec) {
  const radData = await loadGlbFile(path.join(FINAL_ASSETS, spec.source), `rad:${spec.sku}`);
  const pumpData = await loadGlbFile(path.join(FINAL_ASSETS, spec.pumpSource), `pump:${spec.sku}`);
  const fanDonor = await getFanDonor(spec.fanDonor || 'black120');
  const bundles = { rad: radData, pump: pumpData, fan: fanDonor.bundle };
  const parts = [];
  const { add } = makeCollector(parts);

  // 1. Radiator: align length along +X, width along Z (120mm), thickness along +Y (y=[25..53]mm, 28mm tall)
  const radBoxRaw = collectBoxes(radData.scene, (o) => /^RADIATOR_BBOX/i.test(o.name || ''), mm)[0];
  const radPhysRaw = physicalBounds(radData.scene);
  const rCtr = radBoxRaw?.center || radPhysRaw.getCenter(new THREE.Vector3());
  const rThick = Math.max(20, radBoxRaw?.size.z || radPhysRaw.getSize(new THREE.Vector3()).z || 28);
  const targetThick = 28;
  const radScaleY = targetThick / rThick;

  // Map raw (X=120 width, Y=length, Z=thickness) -> (X=length, Y=thickness in [25..53], Z=width)
  const radPose = matrix([
    [0, 1000, 0, -rCtr.y],
    [0, 0, 1000 * radScaleY, 25 + targetThick / 2 - rCtr.z * radScaleY],
    [1000, 0, 0, -rCtr.x],
  ]);

  add(radData, 'rad', isPhysicalMesh, radPose, 'aio_Radiator');

  // Extract radiator coolant ports in chassisHolder space (aioRadChassisMatrix maps (x,y,z) -> (x, z, -y + 34))
  const radPortBoxes = collectBoxes(radData.scene, (o) => /^RADIATOR_PORT/i.test(o.name || ''), radPose);
  const radPhysBaked = physicalBounds(radData.scene, () => false, radPose);
  const radLen = radPhysBaked.getSize(new THREE.Vector3()).x;
  const radiatorPorts =
    radPortBoxes.length >= 2
      ? radPortBoxes.slice(0, 2).map((p) => [round1(p.center.x), round1(p.center.z), round1(34 - p.center.y)])
      : [
          [round1(radLen / 2 - 12), -12, 18],
          [round1(radLen / 2 - 12), 12, 18],
        ];

  // 2. Attach 2x (240mm) or 3x (360mm) instanced 120mm fans flush below radiator (y=[0..25]mm)
  const fanCount = spec.radiatorSize === 240 ? 2 : 3;
  const fanOffsets = fanCount === 2 ? [-60, 60] : [-120, 0, 120];
  const fc = fanDonor.center;
  const fanCenterMat = new THREE.Matrix4().makeTranslation(-fc.x, -fc.y, -fc.z).multiply(mm);
  fanOffsets.forEach((fx, idx) => {
    const nm = new THREE.Matrix4().compose(
      new THREE.Vector3(fx / 1000, 12.5 / 1000, 0),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)),
      new THREE.Vector3(1, 1, 1),
    );
    add(
      fanDonor.bundle,
      'fan',
      (o) => isPhysicalMesh(o) && !/SPINNING_FAN_BLADES|RGB_CIRCLE_AREA|RGB_EMISSIVE/i.test(o.name || ''),
      fanCenterMat,
      `aio_Fan_${idx + 1}`,
      { instanceKey: 'aio_fan_frame', nodeMatrix: nm },
    );
    add(
      fanDonor.bundle,
      'fan',
      (o) => isPhysicalMesh(o) && /SPINNING_FAN_BLADES/i.test(o.name || ''),
      fanCenterMat,
      `aio_Rotor_${idx + 1}`,
      { instanceKey: 'aio_fan_rotor', nodeMatrix: nm },
    );
    add(
      fanDonor.bundle,
      'fan',
      (o) => /RGB_CIRCLE_AREA|RGB_EMISSIVE/i.test(o.name || ''),
      fanCenterMat,
      `aio_Rgb_${idx + 1}`,
      { instanceKey: 'aio_fan_rgb', nodeMatrix: nm },
    );
  });

  // 3. Pump block: rotate so CPU_BLOCK_MOUNT sits at y=0 (coldplate down), offset z=+128mm for preview
  const mountBox = collectBoxes(pumpData.scene, (o) => /^CPU_BLOCK_MOUNT/i.test(o.name || ''), mm)[0];
  const pumpPhysRaw = physicalBounds(pumpData.scene);
  const pm = mountBox?.center || new THREE.Vector3(pumpPhysRaw.max.x, 0, 0);

  const pumpPose = matrix([
    [0, -1000, 0, pm.y],
    [-1000, 0, 0, pm.x],
    [0, 0, -1000, 128 + pm.z],
  ]);

  const isPumpRotor = (o) => isPhysicalMesh(o) && /SPINNING_FAN_BLADES/i.test(o.name || '');
  const isPumpRgb = (o) => /RGB_EMISSIVE/i.test(o.name || '');

  add(pumpData, 'pump', (o) => isPhysicalMesh(o) && !isPumpRotor(o) && !isPumpRgb(o), pumpPose, 'aio_Pump');
  add(pumpData, 'pump', isPumpRotor, pumpPose, 'aio_Pump_Rotor');
  add(pumpData, 'pump', isPumpRgb, pumpPose, 'aio_Pump_Rgb');

  const pumpPortBoxes = collectBoxes(pumpData.scene, (o) => /^CPU_BLOCK_PORT/i.test(o.name || ''), pumpPose);
  const pumpPorts =
    pumpPortBoxes.length >= 2
      ? pumpPortBoxes.slice(0, 2).map((p) => [round1(p.center.x), round1(p.center.y), round1(p.center.z - 128)])
      : [
          [42, 40, 8],
          [42, 40, -12],
        ];

  const anchors = {
    type: 'aio',
    radiatorSize: spec.radiatorSize || 360,
    fanCount,
    pumpPorts,
    radiatorPorts,
  };

  const baked = buildGlb(parts, bundles);
  return {
    baked,
    anchors,
    dimensions: [round1(radLen), 53, 120],
  };
}

// ============================================================================
// 4. GENERIC MEMORY BAKER (Auto-aligned via RAM_MODULE_PINS)
// ============================================================================
async function bakeCuratedMemory(spec) {
  const srcData = await loadGlbFile(path.join(FINAL_ASSETS, spec.source), `src:${spec.sku}`);
  const legRam = await getLegacyDonor('assets/ram/ram.glb');
  const bundles = { source: srcData, legacy: legRam };
  const parts = [];
  const { add } = makeCollector(parts);

  // Align RAM_MODULE_PINS to match canonical flat DIMM space (length=135 along X, height along Z, pins at maxZ=+20.505)
  const pinBoxes = collectBoxes(srcData.scene, (o) => /^RAM_MODULE_PINS/i.test(o.name || ''), mm);
  const rawPhys = physicalBounds(srcData.scene);
  const rawCtr = rawPhys.getCenter(new THREE.Vector3());
  const pinMaxX = pinBoxes[0] ? pinBoxes[0].box.max.x : rawPhys.max.x;
  const pinCtrY = pinBoxes[0] ? pinBoxes[0].center.y : rawCtr.y;
  const pinCtrZ = pinBoxes[0] ? pinBoxes[0].center.z : rawCtr.z;
  const rawLenY = Math.max(120, rawPhys.getSize(new THREE.Vector3()).y);
  const lenScale = 135 / rawLenY;

  // Map raw (X=height pins@+X, Y=length, Z=thickness) -> flat baked (X=-Y, Y=+Z, Z=+X with pins at +20.505)
  const pose = matrix([
    [0, -lenScale * 1000, 0, pinCtrY * lenScale],
    [0, 0, 1000, -pinCtrZ],
    [1000, 0, 0, 20.505 - pinMaxX],
  ]);

  add(srcData, 'source', isPhysicalMesh, pose, 'ram_Body', { keep: (p) => p.z < 14.5 });
  add(legRam, 'legacy', () => true, mm, 'ram_Contacts', { keep: (p) => p.z >= 14.5, harmonize: true });

  const bakedBox = physicalBounds(srcData.scene, () => false, pose);
  const heightMm = round1(20.505 - bakedBox.min.z);
  const thickMm = round1(bakedBox.getSize(new THREE.Vector3()).y);

  const anchors = {
    heightMm,
    thicknessMm: thickMm,
    hasRgb: Boolean(spec.hasRgb),
  };

  const baked = buildGlb(parts, bundles);
  return {
    baked,
    anchors,
    dimensions: [135, heightMm, Math.max(6, thickMm)],
  };
}

// ============================================================================
// 5. GENERIC GPU BAKER (Auto-aligned via PCIE_CONNECTOR + SPINNING_FAN_BLADES)
// ============================================================================
async function bakeCuratedGpu(spec) {
  const srcData = await loadGlbFile(path.join(FINAL_ASSETS, spec.source), `src:${spec.sku}`);
  const bundles = { source: srcData };
  const parts = [];
  const { add } = makeCollector(parts);

  // Canonical GPU pose matching msi-rtx-4090-ventus-3x:
  // gx = +rawZ (length, bracket@-X), gy = -rawY (thickness, fans@+Y), gz = +rawX (height, fingers@+Z)
  const rawPhys = physicalBounds(srcData.scene);
  const rawCtr = rawPhys.getCenter(new THREE.Vector3());
  const pose = matrix([
    [0, 0, 1000, -rawCtr.z],
    [0, -1000, 0, rawCtr.y],
    [1000, 0, 0, -rawCtr.x],
  ]);

  const bladeMeshes = collectBoxes(
    srcData.scene,
    (o) => isPhysicalMesh(o) && /SPINNING_FAN_BLADES/i.test(o.name || ''),
    pose,
  ).sort((a, b) => a.center.x - b.center.x);

  add(
    srcData,
    'source',
    (o) => isPhysicalMesh(o) && !/SPINNING_FAN_BLADES/i.test(o.name || ''),
    pose,
    'gpu_Body',
  );
  bladeMeshes.forEach((b, idx) => {
    add(srcData, 'source', (o) => o === b.object, pose, `gpu_Rotor_${idx + 1}`);
  });

  // Compute exact PCIe gold-finger center & physical bounds in baked GPU space
  const pcieBoxes = collectBoxes(srcData.scene, (o) => /^PCIE_CONNECTOR/i.test(o.name || ''), pose);
  const bakedPhys = physicalBounds(srcData.scene, () => false, pose);
  const bakedSize = bakedPhys.getSize(new THREE.Vector3());
  const fingerCtr = pcieBoxes[0]?.center || new THREE.Vector3(-bakedSize.x * 0.22, 0, bakedPhys.max.z - 6);
  const fingerMaxZ = pcieBoxes[0] ? pcieBoxes[0].box.max.z : bakedPhys.max.z;

  // In runtime: createDetailedStock applies yOffset = +37.5 in baked GPU space, then gpuVisualWrap rotates X +PI/2
  // at position.y = visualWrapY. Under rotX(+PI/2): (gx, gy + 37.5, gz) -> board (gx, visualWrapY - gz, gy + 37.5).
  // Wait: to keep ALL GPUs seating cleanly with fingers at board y=4.0 and PCB at board pcie1CenterZ:
  //   seatX = board.pcie1CenterX - fingerCtr.x
  //   seatZ = board.pcie1CenterZ - (fingerCtr.y + 37.5)
  //   visualWrapY = fingerMaxZ + 4.0  (so fingerMaxZ lands at board y = 4.0!)
  const visualWrapY = round1(fingerMaxZ);
  const topEdgeY = round1(visualWrapY - bakedPhys.min.z);

  const anchors = {
    pcieFingerCenter: [round1(fingerCtr.x), round1(fingerCtr.y + 37.5), round1(fingerMaxZ)],
    visualWrapY,
    bracketMinX: round1(bakedPhys.min.x),
    topEdgeY,
    lengthMm: round1(bakedSize.x),
    thicknessMm: round1(bakedSize.y),
    heightMm: round1(bakedSize.z),
    rotorCount: bladeMeshes.length,
    powerOffsetFromFinger: [round1(bakedPhys.max.x * 0.45 - fingerCtr.x), round1(topEdgeY - 4), 10],
  };

  const baked = buildGlb(parts, bundles);
  return {
    baked,
    anchors,
    dimensions: [round1(bakedSize.x), round1(bakedSize.y), round1(bakedSize.z)],
  };
}

// ============================================================================
// 6. GENERIC PSU BAKER (Auto-centered via PSU_BBOX)
// ============================================================================
async function bakeCuratedPsu(spec) {
  const srcData = await loadGlbFile(path.join(FINAL_ASSETS, spec.source), `src:${spec.sku}`);
  const bundles = { source: srcData };
  const parts = [];
  const { add } = makeCollector(parts);

  const bbox = collectBoxes(srcData.scene, (o) => /^PSU_BBOX/i.test(o.name || ''), mm)[0];
  const rawPhys = physicalBounds(srcData.scene);
  const ctr = bbox?.center || rawPhys.getCenter(new THREE.Vector3());
  const sz = bbox?.size || rawPhys.getSize(new THREE.Vector3());

  // Center PSU cleanly at (0,0,0) in raw orientation (X=150 width, Y=86 height, Z=length)
  const pose = matrix([
    [1000, 0, 0, -ctr.x],
    [0, 1000, 0, -ctr.y],
    [0, 0, 1000, -ctr.z],
  ]);

  add(srcData, 'source', isPhysicalMesh, pose);

  const anchors = {
    widthMm: round1(sz.x),
    heightMm: round1(sz.y),
    lengthMm: round1(sz.z),
  };

  const baked = buildGlb(parts, bundles);
  return {
    baked,
    anchors,
    dimensions: [round1(sz.x), round1(sz.y), round1(sz.z)],
  };
}

// Canonical calibrated anchors for the 9 existing hand-tuned baseline SKUs (zero regressions!)
function getBaselineAnchors(category, sku) {
  if (category === 'case' && sku === 'lianli-lancool-216') {
    return {
      dimensionsMm: [235, 491.5, 480.9],
      halfW: 117.5,
      halfH: 245.75,
      rigPosition: [0, 247, -117],
      boardMount: CASE_ANCHORS.boardMount,
      boardThicknessHalf: CASE_ANCHORS.boardThicknessHalf,
      boardInstalledWorld: [...CASE_ANCHORS.boardInstalledWorld],
      psuMount: CASE_ANCHORS.psuMount,
      psuRearX: -231.7,
      psuScrewCoords: CASE_ANCHORS.psuScrewCoords.map((p) => [...p]),
      frontFans: CASE_ANCHORS.frontFans.map((f) => ({ ...f })),
      rearFan: { ...CASE_ANCHORS.rearFan },
      topFans: CASE_ANCHORS.topFans.map((f) => ({ ...f })),
      aioRadiator: { ...CASE_ANCHORS.aioRadiator },
      slotCoverGroups: CASE_ANCHORS.slotCoverGroups.map((g) => ({
        names: [...g.names],
        screwZ: g.screwZ,
        screwX: -222,
        screwY: 149.4,
      })),
      panelPivot: { ...CASE_ANCHORS.panelPivot },
      glassRearX: -232.3,
      powerButton: [...CASE_ANCHORS.powerButton],
    };
  }
  if (category === 'motherboard' && sku === 'asus-rog-strix-b850f') {
    return {
      formFactor: 'ATX',
      cpu: [...BOARD_ANCHORS.cpu],
      cpuTopY: BOARD_ANCHORS.cpuTopY,
      socketCoverPivot: [...BOARD_ANCHORS.socketCoverPivot],
      socketLeverPivot: [...BOARD_ANCHORS.socketLeverPivot],
      coolerMountZ: [...BOARD_ANCHORS.coolerMountZ],
      dimmX: [...BOARD_ANCHORS.dimmX],
      dimmZ: BOARD_ANCHORS.dimmZ,
      dimmClipZ: BOARD_ANCHORS.dimmClipZ,
      dimmSlotCount: 4,
      pcie1CenterX: -34.3,
      pcie1CenterZ: BOARD_ANCHORS.pcie1CenterZ,
      pcie1LatchPivot: [...BOARD_ANCHORS.pcie1LatchPivot],
      m2SlotMouth: [...BOARD_ANCHORS.m2SlotMouth],
      m2QLatch: [...BOARD_ANCHORS.m2QLatch],
      m2CoverOrigin: [...BOARD_ANCHORS.m2CoverOrigin],
      hasM2Cover: true,
      screwCoords: ATX_SCREW_COORDS.map((p) => [...p]),
      powerPorts: Object.fromEntries(
        Object.entries(BOARD_ANCHORS.powerPorts).map(([k, v]) => [k, [...v]]),
      ),
    };
  }
  if (category === 'gpu' && sku === 'msi-rtx-4090-ventus-3x') {
    return {
      // Exact calibrated match: seatX = -34.3 - (-70.1) = 35.8, seatZ = 30.6 - 6.9 = 23.7!
      pcieFingerCenter: [-70.1, 6.9, 77.0],
      visualWrapY: GPU_ANCHORS.visualWrapY,
      bracketMinX: -168.9,
      topEdgeY: 126.8,
      lengthMm: 329.2,
      thicknessMm: 62.8,
      heightMm: 158.0,
      rotorCount: 3,
      seatedPositionOverride: [...GPU_ANCHORS.seatedPosition],
      bracketThumbscrewsOverride: GPU_ANCHORS.bracketThumbscrews.map((p) => [...p]),
      power12vhpwrOverride: [...GPU_ANCHORS.power12vhpwr],
    };
  }
  if (category === 'cooler' && sku === 'thermalright-ps120se') {
    return { type: 'air', hasDetachableFans: true, rotorCount: 2, heightMm: 154 };
  }
  if (category === 'cooler' && sku === 'arctic-liquid-freezer-iii-360') {
    return {
      type: 'aio',
      radiatorSize: 360,
      fanCount: 3,
      pumpPorts: [
        [56, 44, 4],
        [56, 44, -18.5],
      ],
      radiatorPorts: [
        [188, -11.5, 18],
        [188, 11.5, 18],
      ],
    };
  }
  if (category === 'memory' && sku === 'corsair-vengeance-rgb-ddr5') {
    return { heightMm: 44, thicknessMm: 6.5, hasRgb: true };
  }
  if (category === 'psu' && sku === 'corsair-rm1000x-shift') {
    return { widthMm: 150, heightMm: 86, lengthMm: 180 };
  }
  if (category === 'cpu') {
    return { widthMm: 40, heightMm: 3.91, depthMm: 40 };
  }
  if (category === 'storage') {
    return { lengthMm: 80, widthMm: 22, heightMm: 2.18 };
  }
  return {};
}

async function bakeSpec(spec) {
  switch (spec.category) {
    case 'case':
      return bakeCuratedCase(spec);
    case 'motherboard':
      return bakeCuratedMotherboard(spec);
    case 'cooler':
      return bakeCuratedCooler(spec);
    case 'memory':
      return bakeCuratedMemory(spec);
    case 'gpu':
      return bakeCuratedGpu(spec);
    case 'psu':
      return bakeCuratedPsu(spec);
    default:
      throw new Error(`Unsupported category for final-assets batch baker: ${spec.category}`);
  }
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const partsJson = JSON.parse(fs.readFileSync(PARTS_PATH, 'utf8'));

  // 1. Ensure all existing baseline entries have canonical anchors & sourceHash
  for (const entry of manifest) {
    if (!entry.anchors || Object.keys(entry.anchors).length === 0) {
      entry.anchors = getBaselineAnchors(entry.category, entry.sku);
    }
    if (!entry.model.sourceHash && entry.model.source?.startsWith('final-assets/')) {
      entry.model.sourceHash = extractSourceHash(entry.model.source);
    }
  }

  // 2. Bake each curated final-assets SKU
  const targets = CURATED_FINAL_ASSETS.filter(
    (s) => !ONLY_SET || ONLY_SET.has(s.sku) || ONLY_SET.has(s.id) || ONLY_SET.has(s.category),
  );

  for (const spec of targets) {
    const { baked, anchors, dimensions } = await bakeSpec(spec);
    const { gltf, bin } = parseGlbChunks(baked);

    // Quick KTX2 header verification
    for (const img of gltf.images || []) {
      if (img.mimeType === 'image/ktx2') {
        const bv = gltf.bufferViews[img.bufferView];
        if (!bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + 12).equals(KTX2_MAGIC)) {
          throw new Error(`${spec.sku}: corrupt KTX2 header in ${img.name}`);
        }
      }
    }

    const sha256 = crypto.createHash('sha256').update(baked).digest('hex');
    const relPath = `${spec.category}/${spec.sku}/model.glb`;
    const sourceHash = extractSourceHash(spec.source);
    console.log(
      `OK  ${spec.category.padEnd(11)} ${spec.sku.padEnd(32)} ${(baked.length / 1024 / 1024).toFixed(2)} MB | nodes=${String(gltf.nodes.length).padStart(2)} | ktx2=${String((gltf.images || []).length).padStart(2)} | dims=${dimensions.join('x')} mm${DRY_RUN ? ' [DRY]' : ''}`,
    );

    if (DRY_RUN) continue;

    const targetPath = path.join(ASSETS, relPath);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, baked);

    // Upsert manifest entry
    let mEntry = manifest.find((e) => e.category === spec.category && e.sku === spec.sku);
    const modelMeta = {
      path: relPath,
      bytes: baked.length,
      sha256,
      source: `final-assets/${spec.source}`,
      sourceHash,
    };
    if (!mEntry) {
      mEntry = {
        category: spec.category,
        sku: spec.sku,
        name: spec.name,
        interactive: true,
        model: modelMeta,
        anchors,
        baked: true,
      };
      manifest.push(mEntry);
    } else {
      mEntry.name = spec.name;
      mEntry.model = modelMeta;
      mEntry.anchors = anchors;
      mEntry.baked = true;
    }

    // Upsert parts.json entry
    const modelKey =
      spec.category === 'cooler' && spec.coolerKind === 'aio' ? 'coolerAio' : spec.category;
    const partRecord = {
      id: spec.id,
      sku: spec.sku,
      category: spec.category,
      name: spec.name,
      brand: spec.brand,
      description: `${spec.name} 校准 3D 模型。`,
      price: null,
      specs: spec.specs,
      dimensions,
      modelKey,
      color: spec.color,
      summary: spec.summary,
    };
    const pIdx = partsJson.findIndex((p) => p.id === spec.id || (p.category === spec.category && p.sku === spec.sku));
    if (pIdx >= 0) partsJson[pIdx] = partRecord;
    else partsJson.push(partRecord);
  }

  if (!DRY_RUN) {
    // Re-sync bytes/sha256 for every manifest entry
    for (const entry of manifest) {
      const full = path.join(ASSETS, entry.model.path);
      const data = fs.readFileSync(full);
      entry.model.bytes = data.length;
      entry.model.sha256 = crypto.createHash('sha256').update(data).digest('hex');
    }
    fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');
    fs.writeFileSync(PARTS_PATH, JSON.stringify(partsJson, null, 2) + '\n');
    console.log(
      `\nSynced ${manifest.length} SKUs in assets/manifest.json & ${partsJson.length} parts in server/src/data/parts.json.`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
