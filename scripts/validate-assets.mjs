/**
 * Validates all calibrated hardware SKU GLB assets under assets/<category>/<sku>/model.glb
 * against assets/manifest.json, the unified KTX2 + quantization standard, and interactive node contracts.
 *
 * Usage:
 *   npm run validate:assets
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'assets');
const KTX2_MAGIC = Buffer.from([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);

const REQUIRED_NODES_BY_KEY = {
  'case/lianli-lancool-216': [
    'case_Side_Glass_Pane',
    'case_Side_Glass_Frame',
    ...Array.from({ length: 7 }, (_, i) => `case_Slot_Cover_${i + 1}`),
    ...Array.from({ length: 9 }, (_, i) => `case_Standoff_${Math.floor(i / 3)}_${i % 3}`),
    'case_Front_Fan_1',
    'case_Front_Rotor_1',
    'case_Front_Fan_2',
    'case_Front_Rotor_2',
    'case_Rear_Fan',
    'case_Rear_Rotor',
    'case_Top_Fan_1',
    'case_Top_Rotor_1',
    'case_Top_Fan_2',
    'case_Top_Rotor_2',
    'case_Top_Fan_3',
    'case_Top_Rotor_3',
  ],
  'motherboard/asus-rog-strix-b850f': [
    'AM5_Socket',
    'Socket_LoadPlate',
    'Socket_Lever',
    'Cooler_Bracket_Upper',
    'Cooler_Bracket_Lower',
    'PCIe_Latch_1',
    'M2_Socket_1',
    'M2_Q_Latch_1',
    'M2_Cover_1',
    ...['A1', 'A2', 'B1', 'B2'].map((s) => `DIMM_Clip_${s}`),
  ],
  'cpu/amd-ryzen-7-9800x3d': ['CPU_IHS', 'CPU_Substrate'],
  'cooler/thermalright-ps120se': [
    'cooler_Heatsink',
    'cooler_Coldplate',
    'cooler_Crossbar',
    'cooler_Fan_1',
    'cooler_Rotor_1',
    'cooler_Fan_2',
    'cooler_Rotor_2',
    'cooler_AM5_Rail_1',
    'cooler_AM5_Rail_-1',
    'cooler_Wire_Clip_1_L',
    'cooler_Wire_Clip_1_R',
    'cooler_Wire_Clip_2_L',
    'cooler_Wire_Clip_2_R',
  ],
  'cooler/arctic-liquid-freezer-iii-360': [
    'aio_Radiator',
    'aio_Fan_1',
    'aio_Rotor_1',
    'aio_Rgb_1',
    'aio_Fan_2',
    'aio_Rotor_2',
    'aio_Rgb_2',
    'aio_Fan_3',
    'aio_Rotor_3',
    'aio_Rgb_3',
    'aio_Pump',
    'aio_Pump_Rotor',
    'aio_Pump_Rgb',
  ],
  'memory/corsair-vengeance-rgb-ddr5': ['ram_Body', 'ram_Contacts'],
  'gpu/msi-rtx-4090-ventus-3x': ['gpu_Rotor_1', 'gpu_Rotor_2', 'gpu_Rotor_3', 'gpu_PCB_gold'],
  'storage/samsung-990-evo-1tb': ['ssd_Body_pcb', 'ssd_Body_gold'],
  'psu/corsair-rm1000x-shift': [],
};

// Category-level node & anchor contracts so arbitrary newly baked final-assets SKUs are validated uniformly
const REQUIRED_ANCHORS_BY_CATEGORY = {
  case: ['dimensionsMm', 'halfW', 'halfH', 'rigPosition', 'boardMount', 'boardInstalledWorld', 'psuMount', 'psuRearX', 'panelPivot'],
  motherboard: ['formFactor', 'cpu', 'cpuTopY', 'dimmX', 'pcie1CenterX', 'pcie1CenterZ', 'screwCoords', 'powerPorts'],
  cpu: ['widthMm', 'heightMm', 'depthMm'],
  cooler: ['type'],
  memory: ['heightMm', 'thicknessMm'],
  gpu: ['pcieFingerCenter', 'visualWrapY', 'lengthMm'],
  storage: ['lengthMm', 'widthMm'],
  psu: ['widthMm', 'heightMm', 'lengthMm'],
};

function requiredNodesForEntry(entry) {
  const key = `${entry.category}/${entry.sku}`;
  if (REQUIRED_NODES_BY_KEY[key]) return REQUIRED_NODES_BY_KEY[key];
  switch (entry.category) {
    case 'case':
      return ['case_Side_Glass_Pane', 'case_Standoff_0_0', 'case_Front_Fan_1', 'case_Front_Rotor_1'];
    case 'motherboard':
      return ['AM5_Socket', 'Socket_LoadPlate', 'Socket_Lever', 'Cooler_Bracket_Upper', 'Cooler_Bracket_Lower', 'PCIe_Latch_1', 'M2_Socket_1', 'M2_Q_Latch_1', 'DIMM_Clip_A2', 'DIMM_Clip_B2'];
    case 'cpu':
      return ['CPU_IHS', 'CPU_Substrate'];
    case 'cooler':
      return entry.anchors?.type === 'aio'
        ? ['aio_Radiator', 'aio_Fan_1', 'aio_Rotor_1', 'aio_Pump']
        : ['cooler_Heatsink', 'cooler_AM5_Rail_1', 'cooler_AM5_Rail_-1'];
    case 'memory':
      return ['ram_Body', 'ram_Contacts'];
    case 'gpu':
      return ['gpu_Body'];
    case 'storage':
      return ['ssd_Body_pcb', 'ssd_Body_gold'];
    case 'psu':
      return [];
    default:
      return [];
  }
}
function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.DS_Store') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkFiles(full));
    else results.push(full);
  }
  return results;
}

function parseGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('Invalid GLB magic');
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binOff = 20 + jsonLen;
  const bin =
    binOff + 8 <= buf.length
      ? buf.subarray(binOff + 8, binOff + 8 + buf.readUInt32LE(binOff))
      : Buffer.alloc(0);
  return { gltf, bin };
}

async function main() {
  const manifestPath = path.join(ASSETS, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const errors = [];
  const expectedFiles = new Set([manifestPath]);
  let totalBytes = 0;

  for (const entry of manifest) {
    const rel = entry.model?.path;
    const full = path.join(ASSETS, rel);
    expectedFiles.add(full);

    if (!fs.existsSync(full)) {
      errors.push(`${entry.category}/${entry.sku}: missing file ${rel}`);
      continue;
    }

    const buf = fs.readFileSync(full);
    totalBytes += buf.length;
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    if (buf.length !== entry.model.bytes) {
      errors.push(
        `${entry.category}/${entry.sku}: bytes mismatch (actual=${buf.length}, manifest=${entry.model.bytes})`,
      );
    }
    if (sha256 !== entry.model.sha256) {
      errors.push(`${entry.category}/${entry.sku}: sha256 mismatch`);
    }

    const { gltf, bin } = parseGlb(buf);

    // 1. Unified format enforcement: every SKU must use KHR_mesh_quantization + KHR_texture_basisu
    const extReq = new Set(gltf.extensionsRequired || []);
    if (!extReq.has('KHR_mesh_quantization')) {
      errors.push(`${entry.category}/${entry.sku}: missing required KHR_mesh_quantization`);
    }
    if (!extReq.has('KHR_texture_basisu')) {
      errors.push(`${entry.category}/${entry.sku}: missing required KHR_texture_basisu`);
    }

    // 2. Self-contained images + valid KTX2 magic + no third-party copyright
    if (gltf.asset?.copyright !== undefined) {
      errors.push(`${entry.category}/${entry.sku}: unexpected asset.copyright`);
    }
    let ktx2Count = 0;
    for (const img of gltf.images || []) {
      if (img.uri) errors.push(`${entry.category}/${entry.sku}: external image URI "${img.uri}"`);
      if (img.mimeType === 'image/ktx2') {
        ktx2Count += 1;
        const bv = gltf.bufferViews[img.bufferView];
        const magic = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + 12);
        if (!magic.equals(KTX2_MAGIC)) {
          errors.push(`${entry.category}/${entry.sku}: corrupt KTX2 header in "${img.name}"`);
        }
      }
    }
    if (ktx2Count === 0) {
      errors.push(`${entry.category}/${entry.sku}: expected embedded KTX2 textures (found 0)`);
    }

    // 3. Parse via Three.js GLTFLoader & verify finite geometry + required interactive nodes
    const loader = new GLTFLoader();
    loader.register((parser) => {
      const tex = () => Promise.resolve(new THREE.Texture());
      parser.loadTexture = tex;
      return { name: 'KHR_texture_basisu', loadTexture: tex };
    });
    const parsed = await loader.parseAsync(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      '',
    );
    parsed.scene.updateMatrixWorld(true);

    const nodeNames = new Set();
    let tris = 0;
    let meshCount = 0;
    parsed.scene.traverse((obj) => {
      if (obj.name) nodeNames.add(obj.name);
      if (obj.isMesh) {
        meshCount += 1;
        const geo = obj.geometry;
        tris += (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
        if (/bounding|buonding|bbox|^bb$/i.test(obj.material?.name || '')) {
          errors.push(`${entry.category}/${entry.sku}: uncleaned helper mesh "${obj.name}"`);
        }
      }
    });

    const box = new THREE.Box3().setFromObject(parsed.scene);
    const sizeMm = box.getSize(new THREE.Vector3()).multiplyScalar(1000);
    if (meshCount === 0 || !Number.isFinite(sizeMm.x) || sizeMm.length() <= 0) {
      errors.push(`${entry.category}/${entry.sku}: empty or non-finite geometry`);
    }

    const contractKey = `${entry.category}/${entry.sku}`;
    for (const req of requiredNodesForEntry(entry)) {
      if (!nodeNames.has(req)) {
        errors.push(`${contractKey}: missing required node "${req}"`);
      }
    }
    for (const reqAnchor of REQUIRED_ANCHORS_BY_CATEGORY[entry.category] || []) {
      if (entry.anchors?.[reqAnchor] === undefined) {
        errors.push(`${contractKey}: missing required anchor "${reqAnchor}" in manifest.json`);
      }
    }

    console.log(
      `OK  ${entry.category.padEnd(11)} ${entry.sku.padEnd(31)} ${(buf.length / 1024 / 1024).toFixed(2)} MB | ${String(Math.round(tris)).padStart(6)} tris | ${String(ktx2Count).padStart(2)} ktx2 | ${sizeMm.x.toFixed(1)} x ${sizeMm.y.toFixed(1)} x ${sizeMm.z.toFixed(1)} mm`,
    );
  }

  // 4. Verify zero stray/orphaned files under assets/
  for (const file of walkFiles(ASSETS)) {
    if (!expectedFiles.has(file)) {
      errors.push(`Stray unindexed file under assets/: ${path.relative(ROOT, file)}`);
    }
  }

  // 5. Verify server/src/data/parts.json matches assets/manifest.json 1-to-1 (zero procedural SKUs!)
  const partsJson = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'server/src/data/parts.json'), 'utf8'),
  );
  const manifestKeys = new Set(manifest.map((e) => `${e.category}/${e.sku}`));
  for (const p of partsJson) {
    const key = `${p.category}/${p.sku}`;
    if (!manifestKeys.has(key)) {
      errors.push(`parts.json entry "${p.id}" (${key}) has no matching KTX2 GLB in assets/manifest.json`);
    }
  }

  console.log(
    `\nValidated ${manifest.length} unified KTX2 SKU assets (${(totalBytes / 1024 / 1024).toFixed(2)} MB total).`,
  );

  if (errors.length) {
    console.error('\nValidation FAILED:');
    for (const err of errors) console.error('  - ' + err);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
