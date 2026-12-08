/**
 * Offline lossless GLB baker for 3D PC Builder (Phase 1 calibrated single-file pipeline).
 *
 * Reads untouched source GLBs directly from final-assets/ and legacy interactive
 * sub-parts from git HEAD (when needed), producing calibrated, single-file glTF 2.0 GLBs
 * under assets/<category>/<sku>/model.glb with:
 *   - Byte-for-byte preserved KHR_texture_basisu (KTX2) textures
 *   - Compact KHR_mesh_quantization vertex buffers
 *   - Intact ROG B850-F heatsinks, PCIe armor, DIMM slots, and separable real ROG M.2 cover
 *   - Real Lian Li LANCOOL 216 textured PCIE_BRACKET_01..07 and factory OEM PBR case fans
 *   - Split real MSI RTX 4090 curved Torx 4.0 fan rotors (gpu_Rotor_1/2/3)
 *   - Harmonized PBR material tone on all retained untextured hardware interfaces
 *
 * Usage:
 *   node scripts/bake-part-models.mjs [--dry-run]
 */
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ATX_SCREW_COORDS, BOARD_ANCHORS, CASE_ANCHORS } from '../web/src/three/hardware-anchors.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ASSETS = path.join(ROOT, 'assets');
export const FINAL_ASSETS = path.join(ROOT, 'final-assets');
const DRY_RUN = process.argv.includes('--dry-run');
const ONLY_ARG = process.argv.find((a) => a.startsWith('--only='));
const ONLY_SET = ONLY_ARG ? new Set(ONLY_ARG.slice(7).split(',').filter(Boolean)) : null;
const PBR_DIR_ARG = process.argv.find((a) => a.startsWith('--pbr-dir='));
const PBR_DIR = PBR_DIR_ARG ? path.resolve(PBR_DIR_ARG.slice(10)) : null;
export const KTX2_MAGIC = Buffer.from([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);

export const mm = new THREE.Matrix4().makeScale(1000, 1000, 1000);
export const metres = new THREE.Matrix4().makeScale(0.001, 0.001, 0.001);
export const matrix = (rows) => new THREE.Matrix4().set(...rows.flat(), 0, 0, 0, 1);

const RAW_SOURCES = {
  case: {
    sku: 'lianli-lancool-216',
    name: 'Lian Li LANCOOL 216',
    source:
      'models/low/01_PC核心部件/01_机箱_PCCase/PCCase__Lian_Li_LANCOOL_216_EATX_Mid_Tower_Black_Tempered_Glass_Side_Pan__676a1bbbf8064d997f462ac5__主体__low.glb',
    legacyGitPath: 'assets/case/case.glb',
    extraFans: {
      front160:
        'models/low/01_PC核心部件/07_机箱风扇_CaseFan/CaseFan__Lian_Li_Lancool_216_Black_160mm_OEM_Fan_ARGB__68f1da2a03d71ea4b215bdcf__主体__low.glb',
      rear140:
        'models/low/01_PC核心部件/07_机箱风扇_CaseFan/CaseFan__Lian_Li_Lancool_216_OEM_140mm_Fan_Black__693e35fba6eb751a8e9cdc24__主体__low.glb',
      top120:
        'models/low/01_PC核心部件/07_机箱风扇_CaseFan/CaseFan__Lian_Li_Uni_Fan_SL-Infinity_120mm_ARGB_PWM_120mm_Black__65482c88477e815da41f2b58__主体__low.glb',
    },
  },
  motherboard: {
    sku: 'asus-rog-strix-b850f',
    name: 'ASUS ROG STRIX B850-F GAMING WIFI',
    source:
      'models/low/01_PC核心部件/03_主板_Motherboard/Motherboard__ASUS_ROG_STRIX_B850-F_GAMING_WIFI__67b67021be516afe5c60bf60__主体__low.glb',
    legacyGitPath: 'assets/motherboard/motherboard.glb',
  },
  cooler: {
    sku: 'thermalright-ps120se',
    name: 'Thermalright Phantom Spirit 120 SE',
    source:
      'models/low/01_PC核心部件/04_CPU散热器_CPUCooler/CPUCooler__Thermalright_Phantom_Spirit_120_SE_Air_154mm_Black_Silver__65482c94477e815da41f39d8__主体__low.glb',
    legacyGitPath: 'assets/cooler/cooler.glb',
  },
  'cooler-aio': {
    category: 'cooler',
    sku: 'arctic-liquid-freezer-iii-360',
    name: 'ARCTIC Liquid Freezer III 360 A-RGB',
    source:
      'models/low/01_PC核心部件/04_CPU散热器_CPUCooler/CPUCooler__ARCTIC_Liquid_Freezer_III_360_A-RGB_48.82_CFM_Water_360mm_Black__673e9274515e13731358dacd__冷排__low.glb',
    pumpSource:
      'models/low/01_PC核心部件/04_CPU散热器_CPUCooler/CPUCooler__ARCTIC_Liquid_Freezer_III_360_A-RGB_48.82_CFM_Water_360mm_Black__673e9274515e13731358dacd__冷头__low.glb',
    fanSource:
      'models/low/01_PC核心部件/07_机箱风扇_CaseFan/CaseFan__ARCTIC_P12_Pro_120mm_A-RGB_PWM_Black_3-Pack__68cb88be9b67bc35527a96ab__主体__low.glb',
    legacyGitPath: null,
  },
  memory: {
    sku: 'corsair-vengeance-rgb-ddr5',
    name: 'Corsair Vengeance RGB DDR5',
    source:
      'models/low/01_PC核心部件/05_内存_RAM/RAM__Corsair_Vengeance_RGB_Black_DDR5-5200_CL40_32GB_(2x16GB)__676a1bc8f8064d997f466bac__主体__low.glb',
    legacyGitPath: 'assets/ram/ram.glb',
  },
  gpu: {
    sku: 'msi-rtx-4090-ventus-3x',
    name: 'MSI GeForce RTX 4090 VENTUS 3X 24G OC',
    source:
      'models/low/01_PC核心部件/02_显卡_GPU/GPU__MSI_GeForce_RTX_4090_VENTUS_3X_24G_OC_GDDR6X__65482cdb477e815da41f8960__主体__low.glb',
    legacyGitPath: 'assets/gpu/gpu.glb',
  },
  psu: {
    sku: 'corsair-rm1000x-shift',
    name: 'Corsair RM1000x SHIFT 1000W',
    source:
      'models/low/01_PC核心部件/06_电源_PSU/PSU__Corsair_RM1000x_SHIFT_Side_Interface_1000W_Fully_Modular_80+_Gol__63f4f8ef1b94e1d0bd491e45__主体__low.glb',
    legacyGitPath: null,
  },
};

export function hasAncestor(object, name) {
  for (let node = object; node; node = node.parent) {
    if (node.name === name || node.userData.name === name) return true;
  }
  return false;
}

export function parseGlbChunks(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('Not a valid GLB file');
  const jsonLen = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== 0x4e4f534a) throw new Error('Missing JSON chunk');
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binOff = 20 + jsonLen;
  let bin = Buffer.alloc(0);
  if (binOff + 8 <= buf.length) {
    const binLen = buf.readUInt32LE(binOff);
    if (buf.readUInt32LE(binOff + 4) !== 0x004e4942) throw new Error('Unexpected BIN chunk');
    bin = buf.subarray(binOff + 8, binOff + 8 + binLen);
  }
  return { gltf, bin };
}

async function loadGlbBuffer(raw, label = '') {
  const { gltf, bin } = parseGlbChunks(raw);
  const loader = new GLTFLoader();
  loader.register((parser) => {
    const texture = () => Promise.resolve(new THREE.Texture());
    parser.loadTexture = texture;
    return { name: 'KHR_texture_basisu', loadTexture: texture };
  });
  const parsed = await loader.parseAsync(
    raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
    '',
  );
  parsed.scene.updateMatrixWorld(true);
  return { label, scene: parsed.scene, gltf, bin, associations: parsed.parser?.associations ?? new Map() };
}

export async function loadGlbFile(filePath, label = filePath) {
  return loadGlbBuffer(fs.readFileSync(filePath), label);
}

export async function loadGitGlb(gitPath) {
  const buf = execSync(`git show HEAD:${gitPath}`, { cwd: ROOT, maxBuffer: 25 * 1024 * 1024 });
  return loadGlbBuffer(buf, `git:${gitPath}`);
}

export function expandToFloatAttributes(geometry) {
  const out = geometry.clone();
  for (const [key, attr] of Object.entries(out.attributes)) {
    if (attr.array instanceof Float32Array) continue;
    const values = new Float32Array(attr.count * attr.itemSize);
    for (let i = 0; i < attr.count; i++) {
      for (let j = 0; j < attr.itemSize; j++) {
        values[i * attr.itemSize + j] = attr.getComponent(i, j);
      }
    }
    out.setAttribute(key, new THREE.BufferAttribute(values, attr.itemSize));
  }
  return out;
}

export function filterAndCompactGeometry(geometry, keep) {
  const pos = geometry.attributes.position;
  const idx = geometry.index;
  const triCount = (idx ? idx.count : pos.count) / 3;
  const keptIndices = [];
  const p = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3;
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    p.set(
      (pos.getX(i0) + pos.getX(i1) + pos.getX(i2)) / 3,
      (pos.getY(i0) + pos.getY(i1) + pos.getY(i2)) / 3,
      (pos.getZ(i0) + pos.getZ(i1) + pos.getZ(i2)) / 3,
    );
    if (!keep || keep(p)) keptIndices.push(i0, i1, i2);
  }
  if (keptIndices.length === 0) return null;

  const remap = new Int32Array(pos.count).fill(-1);
  const usedVerts = [];
  const newIndices = new Uint32Array(keptIndices.length);
  for (let i = 0; i < keptIndices.length; i++) {
    const oldIdx = keptIndices[i];
    let mapped = remap[oldIdx];
    if (mapped === -1) {
      mapped = usedVerts.length;
      remap[oldIdx] = mapped;
      usedVerts.push(oldIdx);
    }
    newIndices[i] = mapped;
  }

  const compacted = new THREE.BufferGeometry();
  for (const [key, attr] of Object.entries(geometry.attributes)) {
    const itemSize = attr.itemSize;
    const arr = new Float32Array(usedVerts.length * itemSize);
    for (let i = 0; i < usedVerts.length; i++) {
      const oldIdx = usedVerts[i];
      for (let j = 0; j < itemSize; j++) arr[i * itemSize + j] = attr.array[oldIdx * itemSize + j];
    }
    compacted.setAttribute(key, new THREE.BufferAttribute(arr, itemSize));
  }
  const indexArray =
    usedVerts.length <= 65535 ? new Uint16Array(newIndices) : new Uint32Array(newIndices);
  compacted.setIndex(new THREE.BufferAttribute(indexArray, 1));
  return compacted;
}

/**
 * Harmonizes legacy untextured interface materials so they match the darker,
 * realistic PBR response of the KTX2-textured hardware bodies.
 */
function harmonizeLegacyMaterial(mat) {
  const m = structuredClone(mat);
  const pbr = (m.pbrMetallicRoughness ??= {});
  const name = (m.name || '').toLowerCase();
  if (/gold|contact/.test(name)) {
    pbr.baseColorFactor = [0.64, 0.44, 0.13, 1];
    pbr.metallicFactor = 0.86;
    pbr.roughnessFactor = 0.28;
  } else if (/steel|nickel|silver/.test(name)) {
    pbr.baseColorFactor = [0.36, 0.39, 0.43, 1];
    pbr.metallicFactor = 0.86;
    pbr.roughnessFactor = 0.32;
  } else if (/graphite|polymer|black|dark|rubber|connector|socket/.test(name)) {
    pbr.baseColorFactor = [0.025, 0.03, 0.036, 1];
    pbr.metallicFactor = /dark/.test(name) ? 0.52 : 0.08;
    pbr.roughnessFactor = /rubber/.test(name) ? 0.78 : 0.48;
  } else if (/silkscreen/.test(name)) {
    pbr.baseColorFactor = [0.32, 0.34, 0.36, 1];
    pbr.metallicFactor = 0.12;
    pbr.roughnessFactor = 0.58;
  }
  return m;
}

function collectMaterialExtensions(material, outSet) {
  if (!material || typeof material !== 'object') return;
  if (material.extensions) {
    for (const k of Object.keys(material.extensions)) outSet.add(k);
  }
  for (const val of Object.values(material)) {
    if (val && typeof val === 'object') collectMaterialExtensions(val, outSet);
  }
}

function remapMaterialTextures(material, remapTexIdx) {
  const clone = structuredClone(material);
  function visit(obj) {
    if (!obj || typeof obj !== 'object') return;
    if (typeof obj.index === 'number' && 'index' in obj) {
      obj.index = remapTexIdx(obj.index);
    }
    for (const [k, v] of Object.entries(obj)) {
      if (k !== 'index' && v && typeof v === 'object') visit(v);
    }
  }
  visit(clone);
  return clone;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Finds connected triangle islands of `mesh` (in `bakedTransform` mm space) whose
 * bounding box lies within `boundsPredicate(islandBox)`. Returns a `Set` of triangle indices.
 */
function selectConnectedIslands(object, bakedTransform, boundsPredicate) {
  const geo = expandToFloatAttributes(object.geometry);
  geo.applyMatrix4(bakedTransform);
  const pos = geo.attributes.position;
  const idx = geo.index;
  const nTri = (idx ? idx.count : pos.count) / 3;

  const parent = new Int32Array(nTri);
  for (let i = 0; i < nTri; i++) parent[i] = i;
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a, b) => {
    a = find(a);
    b = find(b);
    if (a !== b) parent[a] = b;
  };

  const vMap = new Map();
  for (let t = 0; t < nTri; t++) {
    for (let j = 0; j < 3; j++) {
      const vi = idx ? idx.getX(t * 3 + j) : t * 3 + j;
      const key = `${Math.round(pos.getX(vi) * 2)},${Math.round(pos.getY(vi) * 2)},${Math.round(pos.getZ(vi) * 2)}`;
      const prev = vMap.get(key);
      if (prev !== undefined) union(t, prev);
      else vMap.set(key, t);
    }
  }

  const boxes = new Map();
  const p = new THREE.Vector3();
  for (let t = 0; t < nTri; t++) {
    const r = find(t);
    let box = boxes.get(r);
    if (!box) {
      box = new THREE.Box3();
      boxes.set(r, box);
    }
    for (let j = 0; j < 3; j++) {
      const vi = idx ? idx.getX(t * 3 + j) : t * 3 + j;
      p.fromBufferAttribute(pos, vi);
      box.expandByPoint(p);
    }
  }

  const selectedRoots = new Set();
  for (const [r, box] of boxes.entries()) {
    if (boundsPredicate(box)) selectedRoots.add(r);
  }
  const triSet = new Set();
  for (let t = 0; t < nTri; t++) {
    if (selectedRoots.has(find(t))) triSet.add(t);
  }
  geo.dispose();
  return triSet;
}

function filterByTriangleSet(geometry, triSet, include = true) {
  const pos = geometry.attributes.position;
  const idx = geometry.index;
  const nTri = (idx ? idx.count : pos.count) / 3;
  let tIdx = 0;
  return filterAndCompactGeometry(geometry, () => {
    const match = triSet.has(tIdx++);
    return include ? match : !match;
  });
}

function resolveMaterialIndex(bundle, object) {
  const meshAssoc = bundle.associations.get(object);
  if (meshAssoc?.meshes !== undefined && meshAssoc?.primitives !== undefined) {
    return bundle.gltf.meshes[meshAssoc.meshes]?.primitives[meshAssoc.primitives]?.material;
  }
  return bundle.associations.get(object.material)?.materials;
}

/**
 * Builds a multi-source GLB serializer supporting:
 *   - Multiple source bundles (e.g., main case + 3 factory Lian Li OEM fan GLBs + legacy interfaces)
 *   - Byte-for-byte preserved KTX2 images per source bundle
 *   - Shared mesh instancing via `instanceKey` (e.g., 2x 160mm front fans & 3x 120mm top fans share mesh data!)
 */
export function buildGlb(parts, bundlesByTag) {
  const binChunks = [];
  let binLength = 0;
  const bufferViews = [];
  const accessors = [];
  const images = [];
  const samplers = [];
  const textures = [];
  const materials = [];
  const meshes = [];
  const nodes = [];
  const extensionsUsed = new Set(['KHR_mesh_quantization']);
  const extensionsRequired = new Set(['KHR_mesh_quantization']);

  function appendBufferView(bytes, target, byteStride) {
    const buf = Buffer.isBuffer(bytes)
      ? bytes
      : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const pad = (4 - (binLength % 4)) % 4;
    if (pad) {
      binChunks.push(Buffer.alloc(pad));
      binLength += pad;
    }
    const bv = { buffer: 0, byteOffset: binLength, byteLength: buf.length };
    if (target !== undefined) bv.target = target;
    if (byteStride !== undefined) bv.byteStride = byteStride;
    binChunks.push(buf);
    binLength += buf.length;
    const idx = bufferViews.length;
    bufferViews.push(bv);
    return idx;
  }

  const samplerMap = new Map();
  const imageMap = new Map();
  const textureMap = new Map();
  const matMap = new Map();

  function getSampler(tag, oldIdx) {
    if (oldIdx === undefined) return undefined;
    const key = `${tag}:${oldIdx}`;
    if (samplerMap.has(key)) return samplerMap.get(key);
    const newIdx = samplers.length;
    samplers.push(structuredClone(bundlesByTag[tag].gltf.samplers[oldIdx]));
    samplerMap.set(key, newIdx);
    return newIdx;
  }

  function getImage(tag, oldIdx) {
    const key = `${tag}:${oldIdx}`;
    if (imageMap.has(key)) return imageMap.get(key);
    const bundle = bundlesByTag[tag];
    const oldImg = bundle.gltf.images[oldIdx];
    const oldBv = bundle.gltf.bufferViews[oldImg.bufferView];
    const offset = oldBv.byteOffset || 0;
    const slice = bundle.bin.subarray(offset, offset + oldBv.byteLength);
    const newBvIdx = appendBufferView(slice);
    const newImg = structuredClone(oldImg);
    newImg.bufferView = newBvIdx;
    const newIdx = images.length;
    images.push(newImg);
    imageMap.set(key, newIdx);
    return newIdx;
  }

  function getTexture(tag, oldIdx) {
    const key = `${tag}:${oldIdx}`;
    if (textureMap.has(key)) return textureMap.get(key);
    const oldTex = bundlesByTag[tag].gltf.textures[oldIdx];
    const newTex = structuredClone(oldTex);
    if (newTex.sampler !== undefined) newTex.sampler = getSampler(tag, newTex.sampler);
    if (newTex.source !== undefined) newTex.source = getImage(tag, newTex.source);
    if (newTex.extensions?.KHR_texture_basisu) {
      newTex.extensions.KHR_texture_basisu.source = getImage(
        tag,
        newTex.extensions.KHR_texture_basisu.source,
      );
      extensionsUsed.add('KHR_texture_basisu');
      extensionsRequired.add('KHR_texture_basisu');
    }
    const newIdx = textures.length;
    textures.push(newTex);
    textureMap.set(key, newIdx);
    return newIdx;
  }

  function getMaterial(tag, oldMatIdx, harmonize = false) {
    const key = `${tag}:${oldMatIdx}:${harmonize ? 1 : 0}`;
    if (matMap.has(key)) return matMap.get(key);
    const rawMat = bundlesByTag[tag].gltf.materials[oldMatIdx];
    let newMat = remapMaterialTextures(rawMat, (ti) => getTexture(tag, ti));
    if (harmonize) newMat = harmonizeLegacyMaterial(newMat);
    collectMaterialExtensions(newMat, extensionsUsed);
    if (newMat.extensions?.KHR_texture_transform) extensionsRequired.add('KHR_texture_transform');
    const newIdx = materials.length;
    materials.push(newMat);
    matMap.set(key, newIdx);
    return newIdx;
  }

  // Group parts by logical node name (preserving insertion order)
  const byName = new Map();
  for (const part of parts) {
    if (!byName.has(part.name)) byName.set(part.name, []);
    byName.get(part.name).push(part);
  }

  // Cache baked mesh entries by instanceKey to deduplicate identical fans/standoffs
  const sharedMeshes = new Map();

  for (const [nodeName, groupParts] of byName.entries()) {
    const first = groupParts[0];
    if (first.instanceKey && sharedMeshes.has(first.instanceKey)) {
      const cached = sharedMeshes.get(first.instanceKey);
      const node = { name: nodeName, mesh: cached.meshIdx };
      // Combine node's own placement matrix with cached quantization center/scale
      const mPlacement = first.nodeMatrix || new THREE.Matrix4();
      const mQuant = new THREE.Matrix4().compose(
        cached.center,
        new THREE.Quaternion(),
        new THREE.Vector3(cached.scale, cached.scale, cached.scale),
      );
      const combined = new THREE.Matrix4().multiplyMatrices(mPlacement, mQuant);
      const pos = new THREE.Vector3(),
        quat = new THREE.Quaternion(),
        scl = new THREE.Vector3();
      combined.decompose(pos, quat, scl);
      node.translation = [pos.x, pos.y, pos.z];
      node.rotation = [quat.x, quat.y, quat.z, quat.w];
      node.scale = [scl.x, scl.y, scl.z];
      nodes.push(node);
      groupParts.forEach((p) => p.geometry?.dispose());
      continue;
    }

    const box = new THREE.Box3();
    for (const part of groupParts) {
      part.geometry.computeBoundingBox();
      box.union(part.geometry.boundingBox);
    }
    const center = box.getCenter(new THREE.Vector3());
    const halfSize = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const scale = Math.max(halfSize.x, halfSize.y, halfSize.z, 1e-6);

    const primitives = [];
    for (const part of groupParts) {
      const geo = part.geometry;
      const matIdx =
        part.materialIndex === undefined
          ? undefined
          : getMaterial(part.sourceTag, part.materialIndex, part.harmonize);
      const count = geo.attributes.position.count;
      const attributes = {};

      // POSITION: SHORT normalized
      const posAttr = geo.attributes.position;
      const posBuf = new Int16Array(count * 4);
      let minX = 32767,
        minY = 32767,
        minZ = 32767;
      let maxX = -32767,
        maxY = -32767,
        maxZ = -32767;
      for (let i = 0; i < count; i++) {
        const qx = clamp(Math.round(((posAttr.getX(i) - center.x) / scale) * 32767), -32767, 32767);
        const qy = clamp(Math.round(((posAttr.getY(i) - center.y) / scale) * 32767), -32767, 32767);
        const qz = clamp(Math.round(((posAttr.getZ(i) - center.z) / scale) * 32767), -32767, 32767);
        posBuf[i * 4] = qx;
        posBuf[i * 4 + 1] = qy;
        posBuf[i * 4 + 2] = qz;
        if (qx < minX) minX = qx;
        if (qy < minY) minY = qy;
        if (qz < minZ) minZ = qz;
        if (qx > maxX) maxX = qx;
        if (qy > maxY) maxY = qy;
        if (qz > maxZ) maxZ = qz;
      }
      const posBv = appendBufferView(posBuf, 34962, 8);
      attributes.POSITION = accessors.length;
      accessors.push({
        bufferView: posBv,
        componentType: 5122,
        normalized: true,
        count,
        type: 'VEC3',
        min: [minX, minY, minZ],
        max: [maxX, maxY, maxZ],
      });

      // NORMAL: BYTE normalized
      if (geo.attributes.normal) {
        const nAttr = geo.attributes.normal;
        const nBuf = new Int8Array(count * 4);
        for (let i = 0; i < count; i++) {
          const nx = nAttr.getX(i),
            ny = nAttr.getY(i),
            nz = nAttr.getZ(i);
          const len = Math.hypot(nx, ny, nz) || 1;
          nBuf[i * 4] = clamp(Math.round((nx / len) * 127), -127, 127);
          nBuf[i * 4 + 1] = clamp(Math.round((ny / len) * 127), -127, 127);
          nBuf[i * 4 + 2] = clamp(Math.round((nz / len) * 127), -127, 127);
        }
        const nBv = appendBufferView(nBuf, 34962, 4);
        attributes.NORMAL = accessors.length;
        accessors.push({ bufferView: nBv, componentType: 5120, normalized: true, count, type: 'VEC3' });
      }

      // TANGENT: BYTE normalized
      if (geo.attributes.tangent) {
        const tAttr = geo.attributes.tangent;
        const tBuf = new Int8Array(count * 4);
        for (let i = 0; i < count; i++) {
          const tx = tAttr.getX(i),
            ty = tAttr.getY(i),
            tz = tAttr.getZ(i),
            tw = tAttr.getW(i);
          const len = Math.hypot(tx, ty, tz) || 1;
          tBuf[i * 4] = clamp(Math.round((tx / len) * 127), -127, 127);
          tBuf[i * 4 + 1] = clamp(Math.round((ty / len) * 127), -127, 127);
          tBuf[i * 4 + 2] = clamp(Math.round((tz / len) * 127), -127, 127);
          tBuf[i * 4 + 3] = tw < 0 ? -127 : 127;
        }
        const tBv = appendBufferView(tBuf, 34962, 4);
        attributes.TANGENT = accessors.length;
        accessors.push({ bufferView: tBv, componentType: 5120, normalized: true, count, type: 'VEC4' });
      }

      // TEXCOORD_0 / TEXCOORD_1
      for (const [threeKey, gltfKey] of [
        ['uv', 'TEXCOORD_0'],
        ['uv1', 'TEXCOORD_1'],
      ]) {
        const uvAttr = geo.attributes[threeKey];
        if (!uvAttr) continue;
        let inUnit = true;
        for (let i = 0; i < uvAttr.array.length; i++) {
          const v = uvAttr.array[i];
          if (v < 0 || v > 1) {
            inUnit = false;
            break;
          }
        }
        if (inUnit) {
          const uvBuf = new Uint16Array(count * 2);
          for (let i = 0; i < count * 2; i++) uvBuf[i] = clamp(Math.round(uvAttr.array[i] * 65535), 0, 65535);
          const uvBv = appendBufferView(uvBuf, 34962, 4);
          attributes[gltfKey] = accessors.length;
          accessors.push({ bufferView: uvBv, componentType: 5123, normalized: true, count, type: 'VEC2' });
        } else {
          const uvBuf = new Float32Array(uvAttr.array);
          const uvBv = appendBufferView(uvBuf, 34962, 8);
          attributes[gltfKey] = accessors.length;
          accessors.push({ bufferView: uvBv, componentType: 5126, count, type: 'VEC2' });
        }
      }

      // COLOR_0
      if (geo.attributes.color) {
        const cAttr = geo.attributes.color;
        const cBv = appendBufferView(new Float32Array(cAttr.array), 34962, cAttr.itemSize * 4);
        attributes.COLOR_0 = accessors.length;
        accessors.push({
          bufferView: cBv,
          componentType: 5126,
          count,
          type: cAttr.itemSize === 4 ? 'VEC4' : 'VEC3',
        });
      }

      // Indices
      const idxAttr = geo.index;
      const useUint32 = count > 65535;
      const idxBuf = useUint32 ? new Uint32Array(idxAttr.array) : new Uint16Array(idxAttr.array);
      const idxBv = appendBufferView(idxBuf, 34963);
      const idxAccessor = accessors.length;
      accessors.push({
        bufferView: idxBv,
        componentType: useUint32 ? 5125 : 5123,
        count: idxAttr.count,
        type: 'SCALAR',
      });

      const primitive = { attributes, indices: idxAccessor };
      if (matIdx !== undefined) primitive.material = matIdx;
      primitives.push(primitive);
      geo.dispose();
    }

    const meshIdx = meshes.length;
    meshes.push({ name: nodeName, primitives });
    if (first.instanceKey) {
      sharedMeshes.set(first.instanceKey, { meshIdx, center: center.clone(), scale });
    }

    const mPlacement = first.nodeMatrix || new THREE.Matrix4();
    const mQuant = new THREE.Matrix4().compose(
      center,
      new THREE.Quaternion(),
      new THREE.Vector3(scale, scale, scale),
    );
    const combined = new THREE.Matrix4().multiplyMatrices(mPlacement, mQuant);
    const pos = new THREE.Vector3(),
      quat = new THREE.Quaternion(),
      scl = new THREE.Vector3();
    combined.decompose(pos, quat, scl);
    const node = {
      name: nodeName,
      mesh: meshIdx,
      translation: [pos.x, pos.y, pos.z],
      scale: [scl.x, scl.y, scl.z],
    };
    if (Math.abs(quat.x) > 1e-6 || Math.abs(quat.y) > 1e-6 || Math.abs(quat.z) > 1e-6) {
      node.rotation = [quat.x, quat.y, quat.z, quat.w];
    }
    nodes.push(node);
  }

  const binPad = (4 - (binLength % 4)) % 4;
  if (binPad) {
    binChunks.push(Buffer.alloc(binPad));
    binLength += binPad;
  }
  const binBuffer = Buffer.concat(binChunks, binLength);

  const gltf = {
    asset: { version: '2.0', generator: '3d-pc-builder bake-part-models' },
    extensionsUsed: [...extensionsUsed].sort(),
    extensionsRequired: [...extensionsRequired].sort(),
    scene: 0,
    scenes: [{ name: 'Scene', nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binLength }],
  };
  if (textures.length) gltf.textures = textures;
  if (images.length) gltf.images = images;
  if (samplers.length) gltf.samplers = samplers;

  const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonBuffer = jsonPad ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonRaw;
  const totalLength = 12 + 8 + jsonBuffer.length + 8 + binBuffer.length;

  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuffer.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBuffer.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);

  return Buffer.concat([header, jsonHeader, jsonBuffer, binHeader, binBuffer]);
}

export function makeCollector(parts) {
  const physical = (o) =>
    !/bounding|buonding|bbox|^bb$/i.test(o.material.name) && o.material.opacity > 0;

  function add(bundle, sourceTag, select, transform, name, opts = {}) {
    if (!bundle) return;
    const { keep = null, harmonize = false, instanceKey = null, nodeMatrix = null, triFilter = null } = opts;
    bundle.scene.traverse((object) => {
      if (!object.isMesh || !select(object)) return;
      let geometry = expandToFloatAttributes(object.geometry);
      const bakedTransform = new THREE.Matrix4().multiplyMatrices(transform, object.matrixWorld);
      geometry.applyMatrix4(bakedTransform);

      if (bakedTransform.determinant() < 0) {
        const index = geometry.index;
        const count = index ? index.count : geometry.attributes.position.count;
        const flipped = new Uint32Array(count);
        for (let i = 0; i < count; i += 3) {
          flipped[i] = index ? index.getX(i) : i;
          flipped[i + 1] = index ? index.getX(i + 2) : i + 2;
          flipped[i + 2] = index ? index.getX(i + 1) : i + 1;
        }
        geometry.setIndex(new THREE.BufferAttribute(flipped, 1));
        const tangent = geometry.attributes.tangent;
        if (tangent) {
          for (let i = 0; i < tangent.count; i++) tangent.setW(i, -tangent.getW(i));
        }
      }

      let compacted;
      if (triFilter) {
        compacted = triFilter(geometry, object, bakedTransform);
      } else {
        compacted = filterAndCompactGeometry(geometry, keep);
      }
      geometry.dispose();
      if (!compacted) return;

      compacted.applyMatrix4(metres);
      const matIndex = resolveMaterialIndex(bundle, object);
      parts.push({
        name: name || object.name,
        geometry: compacted,
        sourceTag,
        materialIndex: matIndex,
        harmonize,
        instanceKey,
        nodeMatrix,
      });
    });
  }

  return { physical, add };
}

/**
 * Computes upright case-space placement matrix (in metres) from a chassisHolder-space
 * target coordinate [cx, cy, cz] (mm) and euler rotation (for instanced PBR fans).
 * Note: caseMatrix maps upright case (ux, uy, uz) -> chassisHolder (uz, -ux+117.5, -uy+245.75).
 * Inverse maps chassisHolder (cx, cy, cz) -> upright case (117.5 - cy, 245.75 - cz, cx).
 */
function chassisToUprightMatrix(cx, cy, cz, euler = [0, 0, 0], uniformScale = 1) {
  const ux = (117.5 - cy) / 1000;
  const uy = (245.75 - cz) / 1000;
  const uz = cx / 1000;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(ux, uy, uz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...euler)),
    new THREE.Vector3(uniformScale, uniformScale, uniformScale),
  );
}

async function bakeCategory(category) {
  const spec = RAW_SOURCES[category];
  const srcPath = path.join(FINAL_ASSETS, spec.source);
  const srcData = await loadGlbFile(srcPath, `src:${category}`);
  const legData = spec.legacyGitPath ? await loadGitGlb(spec.legacyGitPath) : null;
  const bundles = { source: srcData };
  if (legData) bundles.legacy = legData;

  const parts = [];
  const { physical, add } = makeCollector(parts);

  if (category === 'case') {
    const pose = matrix([
      [1000, 0, 0, 0],
      [0, 1000, 0, 245],
      [0, 0, 1000, 0],
    ]);
    // 1. Main static chassis (keep real LANCOOL 216 body & rear PCIe frame)
    add(
      srcData,
      'source',
      (o) => physical(o) && hasAncestor(o, 'STATIC_CHASSIS') && !hasAncestor(o, 'SIDE_PANEL_WINDOW'),
      pose,
    );
    add(srcData, 'source', (o) => o.name === 'hoz', pose);

    // 2. Tempered glass side panel — preserve BOTH matte black metal frame & glass pane cleanly!
    add(
      srcData,
      'source',
      (o) => o.name === 'SIDE_PANEL_WINDOW018',
      pose,
      'case_Side_Glass_Pane',
    );
    add(
      srcData,
      'source',
      (o) => o.name === 'SIDE_PANEL_WINDOW018_1',
      pose,
      'case_Side_Glass_Frame',
    );

    // 3. Real textured Lian Li PCIE_BRACKET_01..07 instead of untextured legacy rectangles!
    for (let i = 1; i <= 7; i++) {
      const bracketName = `PCIE_BRACKET_0${i}`;
      add(srcData, 'source', (o) => o.name === bracketName, pose, `case_Slot_Cover_${i}`);
    }

    // 4. Calibrated brass standoffs aligned to LANCOOL 216's real MOTHERBOARD anchor
    // Reuse a single standoff mesh instanced at all 9 exact ATX standoff positions!
    const standoffSrcBox = new THREE.Box3();
    legData.scene.traverse((o) => {
      if (o.isMesh && hasAncestor(o, 'case_Standoff_0_0')) {
        const g = expandToFloatAttributes(o.geometry).applyMatrix4(
          new THREE.Matrix4().multiplyMatrices(mm, o.matrixWorld),
        );
        g.computeBoundingBox();
        standoffSrcBox.union(g.boundingBox);
        g.dispose();
      }
    });
    const stCtr = standoffSrcBox.getCenter(new THREE.Vector3());
    const stCenterLocal = new THREE.Matrix4()
      .makeTranslation(-stCtr.x, -stCtr.y, -stCtr.z)
      .multiply(mm);
    ATX_SCREW_COORDS.forEach(([sx, sz], i) => {
      const row = Math.floor(i / 3);
      const col = i % 3;
      const cx = CASE_ANCHORS.boardMount.x + sx;
      const cy = CASE_ANCHORS.boardMount.y - 4.0;
      const cz = CASE_ANCHORS.boardMount.z + sz;
      add(legData, 'legacy', (o) => hasAncestor(o, 'case_Standoff_0_0'), stCenterLocal, `case_Standoff_${row}_${col}`, {
        harmonize: true,
        instanceKey: 'case_standoff',
        nodeMatrix: chassisToUprightMatrix(cx, cy, cz, [0, 0, 0], 1),
      });
    });

    // 5. Real factory Lian Li OEM PBR Case Fans (shared mesh instancing = minimal size!)
    const front160 = await loadGlbFile(path.join(FINAL_ASSETS, spec.extraFans.front160), 'fan160');
    const rear140 = await loadGlbFile(path.join(FINAL_ASSETS, spec.extraFans.rear140), 'fan140');
    const top120 = await loadGlbFile(path.join(FINAL_ASSETS, spec.extraFans.top120), 'fan120');
    bundles.fan160 = front160;
    bundles.fan140 = rear140;
    bundles.fan120 = top120;

    // 5a. 2x Front 160mm Lian Li LANCOOL 216 OEM ARGB fans (scaled 160/170 to fit bezel cleanly; intake +Z faces front)
    CASE_ANCHORS.frontFans.forEach((f, idx) => {
      const nm = chassisToUprightMatrix(f.x, f.y, f.z, [0, 0, 0], 160 / 170);
      add(
        front160,
        'fan160',
        (o) => physical(o) && !hasAncestor(o, 'SPINNING_FAN_BLADES_01') && !/RGB_CIRCLE/i.test(o.name),
        mm,
        `case_Front_Fan_${idx + 1}`,
        { instanceKey: 'fan160_frame', nodeMatrix: nm },
      );
      add(
        front160,
        'fan160',
        (o) => physical(o) && hasAncestor(o, 'SPINNING_FAN_BLADES_01'),
        mm,
        `case_Front_Rotor_${idx + 1}`,
        { instanceKey: 'fan160_rotor', nodeMatrix: nm },
      );
      add(
        front160,
        'fan160',
        (o) => /RGB_CIRCLE/i.test(o.name),
        mm,
        `case_Front_Rgb_${idx + 1}`,
        { instanceKey: 'fan160_rgb', nodeMatrix: nm },
      );
    });

    // 5b. 1x Rear 140mm Lian Li LANCOOL 216 OEM Black fan (intake faces inside +Z, exhaust faces rear -Z)
    {
      const f = CASE_ANCHORS.rearFan;
      const nm = chassisToUprightMatrix(f.x, f.y, f.z, [0, 0, 0], 1);
      add(
        rear140,
        'fan140',
        (o) => physical(o) && !hasAncestor(o, 'SPINNING_FAN_BLADES_01'),
        mm,
        'case_Rear_Fan',
        { instanceKey: 'fan140_frame', nodeMatrix: nm },
      );
      add(
        rear140,
        'fan140',
        (o) => physical(o) && hasAncestor(o, 'SPINNING_FAN_BLADES_01'),
        mm,
        'case_Rear_Rotor',
        { instanceKey: 'fan140_rotor', nodeMatrix: nm },
      );
    }

    // 5c. 3x Top 120mm Lian Li UNI FAN SL-Infinity ARGB Black fans (intake faces down -Y, exhaust faces up +Y -> rotX = +PI/2)
    CASE_ANCHORS.topFans.forEach((f, idx) => {
      const nm = chassisToUprightMatrix(f.x, f.y, f.z, [Math.PI / 2, 0, 0], 1);
      add(
        top120,
        'fan120',
        (o) => physical(o) && !hasAncestor(o, 'SPINNING_FAN_BLADES_01') && !/RGB_/i.test(o.name),
        mm,
        `case_Top_Fan_${idx + 1}`,
        { instanceKey: 'fan120_frame', nodeMatrix: nm },
      );
      add(
        top120,
        'fan120',
        (o) => physical(o) && hasAncestor(o, 'SPINNING_FAN_BLADES_01'),
        mm,
        `case_Top_Rotor_${idx + 1}`,
        { instanceKey: 'fan120_rotor', nodeMatrix: nm },
      );
      add(
        top120,
        'fan120',
        (o) => /RGB_/i.test(o.name),
        mm,
        `case_Top_Rgb_${idx + 1}`,
        { instanceKey: 'fan120_rgb', nodeMatrix: nm },
      );
    });
  } else if (category === 'motherboard') {
    const pose = matrix([
      [0, 0, 1000, 6.25],
      [-1000, 0, 0, 1.59],
      [0, -1000, 0, 0],
    ]);

    // 1. Keep full closed PCB slab (01) and I/O shroud (03) 100% UNTOUCHED!
    add(srcData, 'source', (o) => physical(o) && (hasAncestor(o, '01') || hasAncestor(o, '03')), pose);

    // 2. Keep 02 (real ROG silver-armored PCIe x16 slot, real 4x DDR5 DIMM slots, power headers, SMDs)
    //    SURGICALLY cutting ONLY the AM5 socket footprint (for movable load plate/lever) and the
    //    inner M.2 bay under the removable ROG M.2 heatsink!
    const keepBoardComponents = (p) => {
      if (p.y < 2.2) return true;
      // Cut ONLY the AM5 socket footprint so interactive AM5 socket + lever + cover sit cleanly
      if (p.x > -24 && p.x < 42 && p.z > -98.5 && p.z < -21.5) return false;
      return true;
    };
    add(srcData, 'source', (o) => physical(o) && hasAncestor(o, '02'), pose, undefined, {
      keep: keepBoardComponents,
    });

    // 3. On 04 (heatsinks & armor): separate ONLY the 2 real ROG M.2 primary heatsink islands
    //    (min=[-76, 2.3, -2.4] max=[33.6, 29.7, 19.9]) into movable `M2_Cover_1`, keeping VRM,
    //    I/O armor, and chipset armor 100% intact with zero broken cutouts!
    const isPrimaryM2Island = (box) =>
      box.min.x >= -79 && box.max.x <= 36 && box.min.z >= -4.5 && box.max.z <= 21.5 && box.max.y <= 32;

    add(srcData, 'source', (o) => physical(o) && hasAncestor(o, '04'), pose, undefined, {
      triFilter: (geo, obj, bakedTransform) => {
        const m2Tris = selectConnectedIslands(obj, bakedTransform, isPrimaryM2Island);
        return filterByTriangleSet(geo, m2Tris, false);
      },
    });
    add(srcData, 'source', (o) => physical(o) && hasAncestor(o, '04'), pose, 'M2_Cover_1', {
      triFilter: (geo, obj, bakedTransform) => {
        const m2Tris = selectConnectedIslands(obj, bakedTransform, isPrimaryM2Island);
        return filterByTriangleSet(geo, m2Tris, true);
      },
    });

    // 4. Retain ONLY the interactive hardware interfaces from legacy motherboard (harmonized PBR!):
    //    - AM5 Socket, Backplate, LoadPlate, Lever, Cooler Brackets (at calibrated [7, y, -62])
    for (const name of [
      'AM5_Socket',
      'AM5_Backplate',
      'Socket_LoadPlate',
      'Socket_Lever',
      'Cooler_Bracket_Upper',
      'Cooler_Bracket_Lower',
      'M2_Socket_1',
      'M2_Q_Latch_1',
    ]) {
      add(legData, 'legacy', (o) => hasAncestor(o, name), mm, name, { harmonize: true });
    }

    //    - PCIe_Latch_1 translated cleanly to the exact right end of ROG's real PCIE_X16_01!
    //      Legacy PCIe_Latch_1 was at x=[29..44], pivot x=34, z=30 -> shift to pivot x=13.0, z=30.6!
    const pcieLatchShift = new THREE.Matrix4()
      .makeTranslation(BOARD_ANCHORS.pcie1LatchPivot[0] - 34, 0.5, BOARD_ANCHORS.pcie1LatchPivot[2] - 30)
      .multiply(mm);
    add(legData, 'legacy', (o) => hasAncestor(o, 'PCIe_Latch_1'), pcieLatchShift, 'PCIe_Latch_1', {
      harmonize: true,
    });

    //    - 4x DIMM_Clip_A1..B2 shifted onto the exact bottom end of ROG B850-F's real DIMM_01..04!
    //      Legacy clips were at x=[65, 75, 85, 95], z=8 -> ROG slots are at BOARD_ANCHORS.dimmX, z=4.5!
    const slotNames = ['A1', 'A2', 'B1', 'B2'];
    const legacyDimmX = [65, 75, 85, 95];
    slotNames.forEach((slot, idx) => {
      const dx = BOARD_ANCHORS.dimmX[idx] - legacyDimmX[idx];
      const dz = BOARD_ANCHORS.dimmClipZ - 8;
      const clipShift = new THREE.Matrix4().makeTranslation(dx, 0, dz).multiply(mm);
      add(legData, 'legacy', (o) => hasAncestor(o, `DIMM_Clip_${slot}`), clipShift, `DIMM_Clip_${slot}`, {
        harmonize: true,
      });
    });
  } else if (category === 'cooler') {
    const pose = matrix([
      [0, 1000, 0, 2.73],
      [-1000, 0, 0, 80.55],
      [0, 0, 1000, 22.78],
    ]);
    add(srcData, 'source', (o) => hasAncestor(o, '3'), pose, 'cooler_Heatsink', {
      keep: (p) => p.y > 6,
    });
    for (const index of [1, 2]) {
      const selected = (o) =>
        hasAncestor(o, String(index)) || hasAncestor(o, `SPINNING_FAN_BLADES_0${index}`);
      const meshes = new THREE.Group();
      srcData.scene.traverse((o) => {
        if (o.isMesh && selected(o)) {
          const m = new THREE.Mesh(o.geometry, o.material);
          m.applyMatrix4(o.matrixWorld);
          meshes.add(m);
        }
      });
      const bounds = new THREE.Box3().setFromObject(meshes, true);
      const size = bounds.getSize(new THREE.Vector3()).multiplyScalar(1000);
      const center = bounds.getCenter(new THREE.Vector3()).multiplyScalar(1000);
      const fit = matrix([
        [0, (120 / size.y) * 1000, 0, (-center.y * 120) / size.y],
        [(-120 / size.x) * 1000, 0, 0, 91 + (center.x * 120) / size.x],
        [
          0,
          0,
          (25.85 / size.z) * 1000,
          (index === 1 ? 68.43 : 0.42) - (center.z * 25.85) / size.z,
        ],
      ]);
      add(srcData, 'source', (o) => hasAncestor(o, String(index)), fit, `cooler_Fan_${index}`);
      add(
        srcData,
        'source',
        (o) => hasAncestor(o, `SPINNING_FAN_BLADES_0${index}`),
        fit,
        `cooler_Rotor_${index}`,
      );
    }
    for (const name of [
      'cooler_Coldplate',
      'cooler_Crossbar',
      'cooler_AM5_Rail_1',
      'cooler_AM5_Rail_-1',
      ...[1, -1].flatMap((i) => [`cooler_Spacer_${i}_27`, `cooler_Spacer_${i}_-27`]),
      ...[1, 2].flatMap((i) => [`cooler_Wire_Clip_${i}_L`, `cooler_Wire_Clip_${i}_R`]),
    ]) {
      add(legData, 'legacy', (o) => hasAncestor(o, name), mm, name, { harmonize: true });
    }
  } else if (category === 'memory') {
    const pose = matrix([
      [0, (-135 / 137.95) * 1000, 0, -0.01],
      [0, 0, 1000, 0],
      [(44 / 44.71) * 1000, 0, 0, 17.31],
    ]);
    add(srcData, 'source', physical, pose, 'ram_Body', { keep: (p) => p.z < 14.5 });
    add(legData, 'legacy', () => true, mm, 'ram_Contacts', {
      keep: (p) => p.z >= 14.5,
      harmonize: true,
    });
  } else if (category === 'gpu') {
    const pose = matrix([
      [0, 0, 1000, 0],
      [0, -1000, 0, -7],
      [1000, 0, 0, 10],
    ]);
    // 1. Main GPU shroud, backplate, heatsink, I/O bracket, 12VHPWR connector
    add(
      srcData,
      'source',
      (o) => physical(o) && !hasAncestor(o, '6PCB_Connector') && !hasAncestor(o, '3Fan_Blade_1'),
      pose,
    );
    // 2. Split real MSI RTX 4090 curved Torx 4.0 fan blades into 3 independent spin-ready rotors!
    const rotorPreds = [
      ['gpu_Rotor_1', (p) => p.x < -51],
      ['gpu_Rotor_2', (p) => p.x >= -51 && p.x <= 51],
      ['gpu_Rotor_3', (p) => p.x > 51],
    ];
    for (const [rotorName, pred] of rotorPreds) {
      add(srcData, 'source', (o) => physical(o) && hasAncestor(o, '3Fan_Blade_1'), pose, rotorName, {
        keep: pred,
      });
    }
    // 3. Real MSI PCB gold fingers (textured MsiUvs024 strip, aligned with ROG PCIE_X16_01!)
    add(
      srcData,
      'source',
      (o) => physical(o) && hasAncestor(o, '6PCB_Connector') && o.name === 'MsiUvs024',
      pose,
      'gpu_PCB_gold',
    );
  } else if (category === 'cooler-aio') {
    const pumpData = await loadGlbFile(path.join(FINAL_ASSETS, spec.pumpSource), 'aioPump');
    const fanData = await loadGlbFile(path.join(FINAL_ASSETS, spec.fanSource), 'aioFan');
    bundles.aioPump = pumpData;
    bundles.aioFan = fanData;

    const nonHelper = (o) =>
      physical(o) &&
      !/^(?:CPU_BLOCK_MOUNT|CPU_BLOCK_PORT|RADIATOR_BBOX|RADIATOR_CASE_FAN|RADIATOR_PORT)/i.test(
        o.name,
      );

    // 1. Real 360mm ARCTIC Radiator: length along X (398mm), width along Z (120mm), thickness along Y (28mm: y=[25..53]mm)
    //    Tube barbs at x=+188.7mm pointing down (-Y). Pure right-handed rotation + thickness scale (28/38).
    const radScaleY = 28 / 38;
    const radPose = matrix([
      [0, 1000, 0, 0],
      [0, 0, 1000 * radScaleY, 39],
      [1000, 0, 0, 0],
    ]);
    add(srcData, 'source', nonHelper, radPose, 'aio_Radiator');

    // 2. 3x instanced ARCTIC P12 Pro 120mm A-RGB fans flush below radiator (y=[0..25]mm, intake -Y, exhaust +Y)
    [-120, 0, 120].forEach((fx, idx) => {
      const nm = new THREE.Matrix4().compose(
        new THREE.Vector3(fx / 1000, 12.5 / 1000, 0),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)),
        new THREE.Vector3(1, 1, 1),
      );
      add(
        fanData,
        'aioFan',
        (o) =>
          nonHelper(o) &&
          !hasAncestor(o, 'SPINNING_FAN_BLADES') &&
          !/SPINNING_FAN_BLADES|RGB_CIRCLE_AREA|RGB_EMISSIVE/i.test(o.name),
        mm,
        `aio_Fan_${idx + 1}`,
        { instanceKey: 'arctic_p12_frame', nodeMatrix: nm },
      );
      add(
        fanData,
        'aioFan',
        (o) => nonHelper(o) && /SPINNING_FAN_BLADES/i.test(o.name),
        mm,
        `aio_Rotor_${idx + 1}`,
        { instanceKey: 'arctic_p12_rotor', nodeMatrix: nm },
      );
      add(
        fanData,
        'aioFan',
        (o) => nonHelper(o) && /RGB_CIRCLE_AREA|RGB_EMISSIVE/i.test(o.name),
        mm,
        `aio_Rgb_${idx + 1}`,
        { instanceKey: 'arctic_p12_rgb', nodeMatrix: nm },
      );
    });

    // 3. Real ARCTIC Liquid Freezer III Pump Block (coldplate at y=0, coolant ports toward +X, placed at z=+128mm for clean preview)
    const pumpPose = matrix([
      [0, -1000, 0, -1.6],
      [-1000, 0, 0, 35.5],
      [0, 0, -1000, 128],
    ]);
    add(
      pumpData,
      'aioPump',
      (o) => nonHelper(o) && !/SPINNING_FAN_BLADES|RGB_EMISSIVE/i.test(o.name),
      pumpPose,
      'aio_Pump',
    );
    add(
      pumpData,
      'aioPump',
      (o) => nonHelper(o) && /SPINNING_FAN_BLADES/i.test(o.name),
      pumpPose,
      'aio_Pump_Rotor',
    );
    add(
      pumpData,
      'aioPump',
      (o) => nonHelper(o) && /RGB_EMISSIVE/i.test(o.name),
      pumpPose,
      'aio_Pump_Rgb',
    );
  } else if (category === 'psu') {
    const pose = matrix([
      [1000, 0, 0, 2.18],
      [0, 1000, 0, -1.34],
      [0, 0, 1000, -7.25],
    ]);
    add(srcData, 'source', physical, pose);
  }

  const baked = buildGlb(parts, bundles);
  // Verify valid GLB & KTX2 headers
  const { gltf, bin } = parseGlbChunks(baked);
  if (gltf.asset?.copyright !== undefined) throw new Error(`${category}: unexpected copyright`);
  for (const img of gltf.images || []) {
    if (img.mimeType === 'image/ktx2') {
      const bv = gltf.bufferViews[img.bufferView];
      if (!bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + 12).equals(KTX2_MAGIC)) {
        throw new Error(`${category}: invalid KTX2 header in "${img.name}"`);
      }
    }
  }
  return {
    baked,
    nodes: gltf.nodes.length,
    images: (gltf.images || []).length,
    sha256: crypto.createHash('sha256').update(baked).digest('hex'),
  };
}

/**
 * Re-packs a Blender-exported raw PBR GLB (with PNG maps) into the project's
 * unified single-file KTX2 + KHR_mesh_quantization format using pre-encoded
 * basecolor.ktx2, orm.ktx2, and normal.ktx2 maps.
 *
 * Supports both:
 *   - Single-atlas mode: `ktx2Dir/basecolor.ktx2` + `orm.ktx2` + `normal.ktx2`
 *   - Multi-material mode: `ktx2Dir/<BlenderMaterialName>/{basecolor,orm,normal}.ktx2`
 *     (unmapped materials pass through their Blender PBR scalars cleanly).
 */
export async function bakeBlenderPbr(rawGlbPath, ktx2Dir, materialName) {
  const rawBundle = await loadGlbFile(rawGlbPath, rawGlbPath);
  const singleAtlas = fs.existsSync(path.join(ktx2Dir, 'basecolor.ktx2'));

  function readKtx2Triplet(dir) {
    const ktxBase = fs.readFileSync(path.join(dir, 'basecolor.ktx2'));
    const ktxOrm = fs.readFileSync(path.join(dir, 'orm.ktx2'));
    const ktxNrm = fs.readFileSync(path.join(dir, 'normal.ktx2'));
    for (const [label, buf] of [
      ['basecolor', ktxBase],
      ['orm', ktxOrm],
      ['normal', ktxNrm],
    ]) {
      if (!buf.subarray(0, 12).equals(KTX2_MAGIC)) {
        throw new Error(`Invalid KTX2 magic in ${dir}/${label}.ktx2`);
      }
    }
    return { ktxBase, ktxOrm, ktxNrm };
  }

  const binChunks = [];
  let binOffset = 0;
  const bufferViews = [];
  const images = [];
  const textures = [];
  const materials = [];

  function pushBin(buf) {
    const pad = (4 - (binOffset % 4)) % 4;
    if (pad) {
      binChunks.push(Buffer.alloc(pad));
      binOffset += pad;
    }
    const bvIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: binOffset, byteLength: buf.length });
    binChunks.push(buf);
    binOffset += buf.length;
    return bvIdx;
  }

  function addKtx2Material(matLabel, dir) {
    const { ktxBase, ktxOrm, ktxNrm } = readKtx2Triplet(dir);
    const imgBase = images.length;
    images.push({ name: `${matLabel}_BaseColor`, mimeType: 'image/ktx2', bufferView: pushBin(ktxBase) });
    const imgOrm = images.length;
    images.push({ name: `${matLabel}_ORM`, mimeType: 'image/ktx2', bufferView: pushBin(ktxOrm) });
    const imgNrm = images.length;
    images.push({ name: `${matLabel}_Normal`, mimeType: 'image/ktx2', bufferView: pushBin(ktxNrm) });

    const texBase = textures.length;
    textures.push({ sampler: 0, extensions: { KHR_texture_basisu: { source: imgBase } } });
    const texOrm = textures.length;
    textures.push({ sampler: 0, extensions: { KHR_texture_basisu: { source: imgOrm } } });
    const texNrm = textures.length;
    textures.push({ sampler: 0, extensions: { KHR_texture_basisu: { source: imgNrm } } });

    const matIdx = materials.length;
    materials.push({
      name: matLabel,
      pbrMetallicRoughness: {
        baseColorTexture: { index: texBase },
        metallicRoughnessTexture: { index: texOrm },
      },
      occlusionTexture: { index: texOrm, strength: 1.0 },
      normalTexture: { index: texNrm, scale: 1.0 },
    });
    return matIdx;
  }

  const matIndexByRawName = new Map();
  if (singleAtlas) {
    addKtx2Material(materialName, ktx2Dir);
  } else {
    for (const rawMat of rawBundle.gltf.materials || []) {
      const mName = rawMat.name || materialName;
      const subDir = path.join(ktx2Dir, mName);
      if (fs.existsSync(path.join(subDir, 'basecolor.ktx2'))) {
        matIndexByRawName.set(mName, addKtx2Material(mName, subDir));
      } else {
        const cleanMat = structuredClone(rawMat);
        if (cleanMat.pbrMetallicRoughness) {
          delete cleanMat.pbrMetallicRoughness.baseColorTexture;
          delete cleanMat.pbrMetallicRoughness.metallicRoughnessTexture;
        }
        delete cleanMat.normalTexture;
        delete cleanMat.occlusionTexture;
        delete cleanMat.emissiveTexture;
        matIndexByRawName.set(mName, materials.length);
        materials.push(cleanMat);
      }
    }
    if (materials.length === 0) {
      throw new Error(`No KTX2 textures found under ${ktx2Dir}`);
    }
  }

  const synthGltf = {
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    bufferViews,
    images,
    textures,
    materials,
  };
  const synthBin = Buffer.concat(binChunks);

  const parts = [];
  rawBundle.scene.traverse((obj) => {
    if (!obj.isMesh) return;
    const geo = expandToFloatAttributes(obj.geometry);
    geo.applyMatrix4(obj.matrixWorld);
    const compacted = filterAndCompactGeometry(geo, null);
    geo.dispose();
    if (!compacted) return;
    let materialIndex = 0;
    if (!singleAtlas) {
      const rawIdx = resolveMaterialIndex(rawBundle, obj);
      const rawName = rawBundle.gltf.materials?.[rawIdx]?.name || materialName;
      materialIndex = matIndexByRawName.get(rawName) ?? 0;
    }
    parts.push({
      name: obj.name,
      geometry: compacted,
      sourceTag: 'pbr',
      materialIndex,
      harmonize: false,
    });
  });

  const baked = buildGlb(parts, { pbr: { gltf: synthGltf, bin: synthBin } });
  const { gltf } = parseGlbChunks(baked);
  return {
    baked,
    nodes: gltf.nodes.length,
    images: (gltf.images || []).length,
    sha256: crypto.createHash('sha256').update(baked).digest('hex'),
  };
}

async function main() {
  const manifestPath = path.join(ASSETS, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  const targets = ['case', 'motherboard', 'cooler', 'cooler-aio', 'memory', 'gpu', 'psu'].filter(
    (k) => !ONLY_SET || ONLY_SET.has(k),
  );

  for (const key of targets) {
    const spec = RAW_SOURCES[key];
    const cat = spec.category || key;
    let entry = manifest.find((e) => e.category === cat && e.sku === spec.sku);
    if (!entry) {
      entry = {
        category: cat,
        sku: spec.sku,
        name: spec.name,
        interactive: true,
        model: { path: `${cat}/${spec.sku}/model.glb`, bytes: 0, sha256: '' },
        baked: true,
      };
      manifest.push(entry);
    }
    const targetPath = path.join(ASSETS, entry.model.path);
    const { baked, nodes, images, sha256 } = await bakeCategory(key);
    console.log(
      `${key.padEnd(12)} | ${(baked.length / 1024 / 1024).toFixed(2)} MB | nodes=${String(nodes).padStart(3)} | ktx2=${String(images).padStart(2)} | sha256=${sha256.slice(0, 12)}`,
    );
    if (!DRY_RUN) {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, baked);
      entry.model.bytes = baked.length;
      entry.model.sha256 = sha256;
      entry.model.source = `final-assets/${spec.source}`;
      entry.baked = true;
    }
  }

  // Optional Blender PBR KTX2 bake for CPU & M.2 SSD when --pbr-dir is passed
  if (PBR_DIR) {
    for (const [key, cat, sku, rawFile, subDir, matName] of [
      ['cpu', 'cpu', 'amd-ryzen-7-9800x3d', 'cpu_raw.glb', 'cpu', 'M_CPU_9800X3D_PBR'],
      ['storage', 'storage', 'samsung-990-evo-1tb', 'ssd_raw.glb', 'ssd', 'M_SSD_990EVO_PBR'],
    ]) {
      if (ONLY_SET && !ONLY_SET.has(key)) continue;
      const entry = manifest.find((e) => e.category === cat && e.sku === sku);
      const targetPath = path.join(ASSETS, entry.model.path);
      const { baked, nodes, images, sha256 } = await bakeBlenderPbr(
        path.join(PBR_DIR, rawFile),
        path.join(PBR_DIR, subDir),
        matName,
      );
      console.log(
        `${key.padEnd(12)} | ${(baked.length / 1024 / 1024).toFixed(2)} MB | nodes=${String(nodes).padStart(3)} | ktx2=${String(images).padStart(2)} | sha256=${sha256.slice(0, 12)}`,
      );
      if (!DRY_RUN) {
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, baked);
        entry.model.bytes = baked.length;
        entry.model.sha256 = sha256;
        entry.model.source = 'scripts/blender/build_cpu_ssd_glb.py';
        entry.baked = true;
      }
    }
  }

  if (!DRY_RUN) {
    for (const entry of manifest) {
      const p = path.join(ASSETS, entry.model.path);
      const data = fs.readFileSync(p);
      entry.model.bytes = data.length;
      entry.model.sha256 = crypto.createHash('sha256').update(data).digest('hex');
    }
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    console.log('\nUpdated assets/manifest.json.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
