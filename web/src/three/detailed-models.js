import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  resolveBoardAnchors,
  resolveCaseAnchors,
  resolveCoolerAnchors,
  resolveGpuAnchors,
} from './hardware-anchors.js';

// Default baseline SKU IDs per category for fallback lookups and backwards-compatible test calls.
export const DEFAULT_PART_ID_BY_CATEGORY = Object.freeze({
  case: 'case-air',
  motherboard: 'board-a5',
  cpu: 'cpu-a5',
  cooler: 'cooler-air',
  coolerAio: 'cooler-aio',
  memory: 'ram-d5',
  gpu: 'gpu-dual',
  storage: 'ssd-1',
  psu: 'psu-750',
});

// Relative manifest paths for Node-based tests (never statically bundled by Vite).
export const modelUrls = Object.freeze({
  motherboard: 'assets/motherboard/asus-rog-strix-b850f/model.glb',
  cpu: 'assets/cpu/amd-ryzen-7-9800x3d/model.glb',
  memory: 'assets/memory/corsair-vengeance-rgb-ddr5/model.glb',
  storage: 'assets/storage/samsung-990-evo-1tb/model.glb',
  gpu: 'assets/gpu/msi-rtx-4090-ventus-3x/model.glb',
  cooler: 'assets/cooler/thermalright-ps120se/model.glb',
  coolerAio: 'assets/cooler/arctic-liquid-freezer-iii-360/model.glb',
  psu: 'assets/psu/corsair-rm1000x-shift/model.glb',
  case: 'assets/case/lianli-lancool-216/model.glb',
});

const sources = new Map();
const pendingLoads = new Map();
const loaderByRenderer = new WeakMap();

export function getAssetModelUrl(part) {
  if (!part) return null;
  if (part.modelUrl) return part.modelUrl;
  const id = part.id || DEFAULT_PART_ID_BY_CATEGORY[part.modelKey || part.category];
  if (!id) return null;
  return `/api/assets/${encodeURIComponent(id)}/model?quality=low`;
}

export function sourceKeyForPart(part, fallbackCategory = null) {
  if (typeof part === 'string') return part;
  if (part?.id && sources.has(part.id)) return part.id;
  const cat = part?.category || fallbackCategory;
  if (cat === 'cooler' && (part?.id === 'cooler-aio' || part?.specs?.type === 'aio')) {
    if (sources.has(part?.id)) return part.id;
    if (sources.has('cooler-aio')) return 'cooler-aio';
    return 'coolerAio';
  }
  const defId = DEFAULT_PART_ID_BY_CATEGORY[cat];
  if (defId && sources.has(defId)) return defId;
  return cat;
}

export function registerDetailedModel(key, scene) {
  scene.updateMatrixWorld(true);
  // Expand quantized integer attributes once on load so downstream baking and transforms stay float32.
  scene.traverse((object) => {
    if (!object.isMesh) return;
    for (const [attrKey, attribute] of Object.entries(object.geometry.attributes)) {
      if (attribute.array instanceof Float32Array) continue;
      const values = new Float32Array(attribute.count * attribute.itemSize);
      for (let i = 0; i < attribute.count; i++)
        for (let j = 0; j < attribute.itemSize; j++)
          values[i * attribute.itemSize + j] = attribute.getComponent(i, j);
      object.geometry.setAttribute(attrKey, new THREE.BufferAttribute(values, attribute.itemSize));
    }
  });
  sources.set(key, scene);
  // Also register default category alias when loading a baseline part ID (or vice versa)
  for (const [cat, defId] of Object.entries(DEFAULT_PART_ID_BY_CATEGORY)) {
    if (key === defId && !sources.has(cat)) sources.set(cat, scene);
    if (key === cat && !sources.has(defId)) sources.set(defId, scene);
  }
}

async function getSharedLoader(renderer) {
  let entry = loaderByRenderer.get(renderer);
  if (!entry) {
    const { createFinalAssetLoader } = await import('./final-texture-loader.js');
    entry = createFinalAssetLoader(renderer);
    loaderByRenderer.set(renderer, entry);
  }
  return entry;
}

export function disposeSharedLoader(renderer) {
  const entry = loaderByRenderer.get(renderer);
  if (entry) {
    entry.textures?.dispose?.();
    loaderByRenderer.delete(renderer);
  }
}

/**
 * Dynamically loads ONLY the currently needed hardware SKU GLBs via `/api/assets/:id/model`
 * with in-memory scene caching and in-flight request deduplication.
 */
export async function loadPartModels(renderer, partsInput = null) {
  const partsList = Array.isArray(partsInput)
    ? partsInput.filter(Boolean)
    : partsInput && typeof partsInput === 'object'
      ? Object.values(partsInput).filter(Boolean)
      : Object.entries(DEFAULT_PART_ID_BY_CATEGORY).map(([cat, id]) => ({
          id,
          category: cat === 'coolerAio' ? 'cooler' : cat,
        }));

  const missing = partsList.filter((part) => part?.id && !sources.has(part.id));
  if (missing.length === 0) return;

  const { loader } = await getSharedLoader(renderer);

  await Promise.all(
    missing.map((part) => {
      const key = part.id;
      if (pendingLoads.has(key)) return pendingLoads.get(key);
      const url = getAssetModelUrl(part);
      const task = loader
        .loadAsync(url)
        .then((gltf) => {
          registerDetailedModel(key, gltf.scene);
        })
        .finally(() => {
          pendingLoads.delete(key);
        });
      pendingLoads.set(key, task);
      return task;
    }),
  );
}

export const loadDetailedModels = (renderer, partsMap) => loadPartModels(renderer, partsMap);

export const hasDetailedModels = (partsMap = null) => {
  if (partsMap && typeof partsMap === 'object') {
    return Object.values(partsMap)
      .filter(Boolean)
      .every((p) => sources.has(sourceKeyForPart(p)));
  }
  return Object.keys(modelUrls).every((k) => sources.has(k));
};

const mm = new THREE.Matrix4().makeScale(1000, 1000, 1000);
const transform = (rotation = [0, 0, 0], position = [0, 0, 0]) =>
  new THREE.Matrix4()
    .compose(
      new THREE.Vector3(...position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
      new THREE.Vector3(1, 1, 1),
    )
    .multiply(mm);

const matches = (object, name) => {
  for (let node = object; node; node = node.parent) if (node.name === name) return true;
  return false;
};

// Bake static geometry by material, never the interactive parent transforms.
// Each instance owns its resources so disposal cannot destroy another part.
function bake(key, matrix = mm, include = null, exclude = []) {
  const scene = sources.get(key);
  if (!scene) return null;
  const group = new THREE.Group(),
    batches = new Map();
  scene.traverse((object) => {
    if (
      !object.isMesh ||
      (include && !include.some((n) => matches(object, n))) ||
      exclude.some((n) => matches(object, n))
    )
      return;
    const source = object.material;
    let geometry = object.geometry
      .clone()
      .applyMatrix4(new THREE.Matrix4().multiplyMatrices(matrix, object.matrixWorld));
    if (geometry.index) {
      const expanded = geometry.toNonIndexed();
      geometry.dispose();
      geometry = expanded;
    }
    const textured = Object.values(source).some((value) => value?.isTexture);
    for (const attrKey of Object.keys(geometry.attributes))
      if (
        ![
          'position',
          'normal',
          ...(textured ? ['uv', 'uv1', 'tangent'] : []),
          ...(source.vertexColors ? ['color'] : []),
        ].includes(attrKey)
      )
        geometry.deleteAttribute(attrKey);
    const batchKey = source.uuid + Object.keys(geometry.attributes).sort().join(',');
    if (!batches.has(batchKey)) {
      const material = source.clone();
      for (const [property, value] of Object.entries(material))
        if (value?.isTexture) material[property] = value.clone();
      batches.set(batchKey, { material, geometries: [] });
    }
    batches.get(batchKey).geometries.push(geometry);
  });
  for (const { material, geometries } of batches.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
    geometries.forEach((g) => g.dispose());
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.userData.detailedModel = key;
  return group;
}

function pivot(key, name, position) {
  const group = bake(
    key,
    new THREE.Matrix4().makeTranslation(...position.map((v) => -v)).multiply(mm),
    [name],
  );
  if (!group) return new THREE.Group();
  group.position.set(...position);
  return group;
}

function hasNamedNode(key, name) {
  const scene = sources.get(key);
  if (!scene) return false;
  let found = false;
  scene.traverse((o) => {
    if (o.name === name) found = true;
  });
  return found;
}

export function getCaseMatrix(part = null) {
  const { halfW, halfH } = resolveCaseAnchors(part);
  return new THREE.Matrix4().set(0, 0, 1000, 0, -1000, 0, 0, halfW, 0, -1000, 0, halfH, 0, 0, 0, 1);
}

export function createDetailedBoard(part = null, { allLatches = false } = {}) {
  const key = sourceKeyForPart(part, 'motherboard');
  if (!sources.has(key)) return null;
  const anchors = resolveBoardAnchors(part);
  const slotCount = anchors.dimmX.length;
  const dimmClips =
    slotCount === 2
      ? ['DIMM_Clip_A2', 'DIMM_Clip_B2']
      : allLatches
        ? ['DIMM_Clip_A1', 'DIMM_Clip_A2', 'DIMM_Clip_B1', 'DIMM_Clip_B2']
        : ['DIMM_Clip_A2', 'DIMM_Clip_B2'];

  const moving = ['Socket_LoadPlate', 'Socket_Lever', 'PCIe_Latch_1', ...dimmClips];
  const group = bake(key, mm, null, [
    ...moving,
    'Cooler_Bracket_Upper',
    'Cooler_Bracket_Lower',
    'M2_Cover_1',
    'M2_Q_Latch_1',
  ]);
  group.userData.partId = part?.id;

  const cover = pivot(key, moving[0], anchors.socketCoverPivot);
  const lever = pivot(key, moving[1], anchors.socketLeverPivot);
  const gpuLatch = pivot(key, moving[2], anchors.pcie1LatchPivot);
  const latchCoords =
    slotCount === 2
      ? anchors.dimmX
      : allLatches
        ? anchors.dimmX
        : [anchors.dimmX[1], anchors.dimmX[3]];
  const latches = latchCoords.map((x, i) => [pivot(key, moving[3 + i], [x, 4, anchors.dimmClipZ])]);
  group.add(cover, lever, gpuLatch, ...latches.flat());
  return { group, cover, lever, gpuLatch, latches, anchors };
}

export function createDetailedM2Cover(part = null) {
  const key = sourceKeyForPart(part, 'motherboard');
  if (!sources.has(key)) return null;
  const anchors = resolveBoardAnchors(part);
  if (!anchors.hasM2Cover || !hasNamedNode(key, 'M2_Cover_1')) return null;
  const origin = anchors.m2CoverOrigin;
  const group = bake(
    key,
    new THREE.Matrix4().makeTranslation(-origin[0], -origin[1], -origin[2]).multiply(mm),
    ['M2_Cover_1'],
  );
  if (!group?.children.length) return null;
  group.position.set(...origin);
  return group;
}

export function createDetailedCPU(part = null) {
  const key = sourceKeyForPart(part, 'cpu');
  return bake(key, transform([0, 0, 0], [0, 0.66, 0]));
}

export function createDetailedMemory(part = null) {
  const key = sourceKeyForPart(part, 'memory');
  // Original DIMM lies flat; stand it on the gold-contact edge along the board's Z axis.
  return bake(key, transform([Math.PI / 2, 0, Math.PI / 2], [0, 20.505, 3.45]));
}

const coolerRotation = [0, Math.PI / 2, 0];

export function createDetailedCooler(includeFans = true, part = null) {
  const key = sourceKeyForPart(part, 'cooler');
  if (!sources.has(key)) return null;
  const anchors = resolveCoolerAnchors(part);
  if (!anchors.hasDetachableFans) {
    const exclude = [
      'cooler_AM5_Rail_1',
      'cooler_AM5_Rail_-1',
      'cooler_Spacer_1_27',
      'cooler_Spacer_1_-27',
      'cooler_Spacer_-1_27',
      'cooler_Spacer_-1_-27',
    ];
    if (!includeFans) {
      for (let i = 1; i <= Math.max(2, anchors.rotorCount); i++) exclude.push(`cooler_Rotor_${i}`);
    }
    return bake(key, transform(coolerRotation), null, exclude);
  }
  return bake(
    key,
    transform(coolerRotation),
    includeFans
      ? [
          'cooler_Heatsink',
          'cooler_Coldplate',
          'cooler_Crossbar',
          'cooler_Fan_1',
          'cooler_Rotor_1',
          'cooler_Fan_2',
          'cooler_Rotor_2',
          'cooler_Wire_Clip_1_L',
          'cooler_Wire_Clip_1_R',
          'cooler_Wire_Clip_2_L',
          'cooler_Wire_Clip_2_R',
        ]
      : ['cooler_Heatsink', 'cooler_Coldplate', 'cooler_Crossbar'],
  );
}

export function createDetailedAirCoolerRotors(part = null) {
  const key = sourceKeyForPart(part, 'cooler');
  if (!sources.has(key)) return [];
  const anchors = resolveCoolerAnchors(part);
  const rotors = [];
  const mat = transform(coolerRotation);
  for (let i = 1; i <= Math.max(2, anchors.rotorCount); i++) {
    const raw = bake(key, mat, [`cooler_Rotor_${i}`]);
    if (!raw?.children.length) continue;
    const rb = new THREE.Box3().setFromObject(raw);
    const center = rb.getCenter(new THREE.Vector3());
    const rotor = new THREE.Group();
    rotor.position.copy(center);
    raw.position.sub(center);
    rotor.add(raw);
    rotors.push(rotor);
  }
  return rotors;
}

export function createDetailedFan(index = 0, { splitRotor = false, part = null } = {}) {
  const key = sourceKeyForPart(part, 'cooler');
  if (!sources.has(key)) return null;
  const anchors = resolveCoolerAnchors(part);
  if (!anchors.hasDetachableFans) return null;
  const offset = index === 0 ? 68 : 0;
  const mat = transform(coolerRotation, [-offset, -31, 0]);
  const group = bake(
    key,
    mat,
    splitRotor
      ? [`cooler_Fan_${index + 1}`]
      : [`cooler_Fan_${index + 1}`, `cooler_Rotor_${index + 1}`],
  );
  if (!group?.children.length) return null;
  if (splitRotor) {
    const rotorRaw = bake(key, mat, [`cooler_Rotor_${index + 1}`]);
    const rb = new THREE.Box3().setFromObject(rotorRaw);
    if (!rb.isEmpty()) {
      const center = rb.getCenter(new THREE.Vector3());
      const rotor = new THREE.Group();
      rotor.position.copy(center);
      rotorRaw.position.sub(center);
      rotor.add(rotorRaw);
      group.add(rotor);
      group.userData.rotor = rotor;
    } else {
      group.add(rotorRaw);
    }
  }
  const clips = new THREE.Group();
  for (const [i, side] of ['L', 'R'].entries()) {
    const z = i === 0 ? 60.5 : -60.5;
    const hinge = bake(key, new THREE.Matrix4().makeTranslation(0, 0, -z).multiply(mat), [
      `cooler_Wire_Clip_${index + 1}_${side}`,
    ]);
    hinge.position.z = z;
    clips.add(hinge);
  }
  group.add(clips);
  group.userData.clips = clips;
  return group;
}

// Calibrated AIO Pump Block (coldplate seated at y=0, ports facing +X)
export function createDetailedAioPump(part = null) {
  const key = sourceKeyForPart(
    part || { id: 'cooler-aio', category: 'cooler', specs: { type: 'aio' } },
    'coolerAio',
  );
  if (!sources.has(key)) return null;
  const pumpMat = new THREE.Matrix4().makeTranslation(0, 0, -128).multiply(mm);
  const group = bake(key, pumpMat, ['aio_Pump']);
  if (!group?.children.length) return null;

  let rotor = null;
  const rotorRaw = bake(key, pumpMat, ['aio_Pump_Rotor']);
  if (rotorRaw?.children.length) {
    const rb = new THREE.Box3().setFromObject(rotorRaw);
    const center = rb.getCenter(new THREE.Vector3());
    rotor = new THREE.Group();
    rotor.position.copy(center);
    rotorRaw.position.sub(center);
    rotor.add(rotorRaw);
    group.add(rotor);
  }

  let rgbMat = null;
  const rgbRaw = bake(key, pumpMat, ['aio_Pump_Rgb']);
  if (rgbRaw?.children.length) {
    rgbMat = new THREE.MeshBasicMaterial({
      color: '#18e8ff',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
    });
    rgbRaw.traverse((o) => {
      if (o.isMesh) {
        o.material?.dispose?.();
        o.material = rgbMat;
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    group.add(rgbRaw);
  }

  return { group, rotor, rgbMat };
}

// Calibrated AIO Radiator + 2x/3x Fans in chassisHolder space
const aioRadChassisMatrix = new THREE.Matrix4().set(
  1000,
  0,
  0,
  0,
  0,
  0,
  1000,
  0,
  0,
  -1000,
  0,
  34,
  0,
  0,
  0,
  1,
);

export function createDetailedAioRadiator(part = null) {
  const effectivePart = part || { id: 'cooler-aio', category: 'cooler', specs: { type: 'aio' } };
  const key = sourceKeyForPart(effectivePart, 'coolerAio');
  if (!sources.has(key)) return null;
  const anchors = resolveCoolerAnchors(effectivePart);
  const group = bake(key, aioRadChassisMatrix, ['aio_Radiator']);
  if (!group?.children.length) return null;

  const radFans = [];
  for (let idx = 1; idx <= anchors.fanCount; idx++) {
    const frameRaw = bake(key, aioRadChassisMatrix, [`aio_Fan_${idx}`]);
    const rotorRaw = bake(key, aioRadChassisMatrix, [`aio_Rotor_${idx}`]);
    if (!frameRaw?.children.length || !rotorRaw?.children.length) continue;

    const fb = new THREE.Box3().setFromObject(frameRaw);
    const center = fb.getCenter(new THREE.Vector3());
    const fanGroup = new THREE.Group();
    fanGroup.position.copy(center);
    frameRaw.position.sub(center);
    fanGroup.add(frameRaw);

    const rb = new THREE.Box3().setFromObject(rotorRaw);
    const rotorCenter = rb.getCenter(new THREE.Vector3());
    const rotor = new THREE.Group();
    rotor.position.copy(rotorCenter).sub(center);
    rotorRaw.position.sub(rotorCenter);
    rotor.add(rotorRaw);
    fanGroup.add(rotor);

    let rgbMat = null;
    const rgbRaw = bake(key, aioRadChassisMatrix, [`aio_Rgb_${idx}`]);
    if (rgbRaw?.children.length) {
      rgbRaw.position.sub(center);
      rgbMat = new THREE.MeshBasicMaterial({
        color: '#18e8ff',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
      });
      rgbRaw.traverse((o) => {
        if (o.isMesh) {
          o.material?.dispose?.();
          o.material = rgbMat;
          o.castShadow = false;
          o.receiveShadow = false;
        }
      });
      fanGroup.add(rgbRaw);
    }

    group.add(fanGroup);
    radFans.push({ group: fanGroup, rotor, rgbMat, spinAxis: 'z' });
  }

  return { group, radFans };
}

export function createDetailedAioPreview(part = null) {
  const key = sourceKeyForPart(
    part || { id: 'cooler-aio', category: 'cooler', specs: { type: 'aio' } },
    'coolerAio',
  );
  if (!sources.has(key)) return null;
  return bake(key, mm);
}

export function createDetailedCase({
  part = null,
  standoffs = true,
  slotCovers = true,
  fans = true,
} = {}) {
  const key = sourceKeyForPart(part, 'case');
  if (!sources.has(key)) return null;
  const anchors = resolveCaseAnchors(part);
  const cMat = getCaseMatrix(part);
  const exclude = [
    'case_Side_Glass',
    'case_Side_Glass_Pane',
    'case_Side_Glass_Frame',
    'case_Lead_POWER_SW',
    'case_Lead_USB3',
    'case_Lead_USB_C',
    'case_Lead_HD_AUDIO',
    'case_Top_Fan_1',
    'case_Top_Fan_2',
    'case_Top_Fan_3',
    'case_Top_Rotor_1',
    'case_Top_Rotor_2',
    'case_Top_Rotor_3',
    'case_Top_Rgb_1',
    'case_Top_Rgb_2',
    'case_Top_Rgb_3',
  ];
  if (!fans) {
    exclude.push(
      'case_Front_Fan_1',
      'case_Front_Fan_2',
      'case_Front_Fan_3',
      'case_Front_Rotor_1',
      'case_Front_Rotor_2',
      'case_Front_Rotor_3',
      'case_Front_Rgb_1',
      'case_Front_Rgb_2',
      'case_Front_Rgb_3',
      'case_Rear_Fan',
      'case_Rear_Rotor',
      'case_Rear_Rgb',
    );
  }
  if (!standoffs) {
    for (let row = 0; row < 3; row++)
      for (let col = 0; col < 3; col++) exclude.push(`case_Standoff_${row}_${col}`);
  }
  if (!slotCovers) {
    for (const grp of anchors.slotCoverGroups) exclude.push(...grp.names);
  }
  return bake(key, cMat, null, exclude);
}

export function createDetailedPanel(part = null) {
  const key = sourceKeyForPart(part, 'case');
  if (!sources.has(key)) return null;
  const anchors = resolveCaseAnchors(part);
  const { y, z } = anchors.panelPivot;
  const panelMat = new THREE.Matrix4().makeTranslation(0, -y, -z).multiply(getCaseMatrix(part));
  const frame = bake(key, panelMat, ['case_Side_Glass_Frame']);
  const pane = bake(key, panelMat, ['case_Side_Glass_Pane']);
  if (!frame?.children.length && !pane?.children.length) return new THREE.Group();
  const group = new THREE.Group();
  if (frame?.children.length) {
    frame.name = 'case_Side_Glass_Frame';
    group.add(frame);
  }
  if (pane?.children.length) {
    pane.name = 'case_Side_Glass_Pane';
    pane.traverse((o) => {
      if (o.isMesh) o.userData.isGlassPane = true;
    });
    group.add(pane);
  }
  return group;
}

export function createDetailedCaseFan(kind, index = 0, part = null) {
  const key = sourceKeyForPart(part, 'case');
  if (!sources.has(key)) return null;
  const cMat = getCaseMatrix(part);
  const cfg =
    kind === 'front'
      ? {
          frame: `case_Front_Fan_${index + 1}`,
          rotor: `case_Front_Rotor_${index + 1}`,
          rgb: `case_Front_Rgb_${index + 1}`,
          spinAxis: 'x',
        }
      : kind === 'rear'
        ? { frame: 'case_Rear_Fan', rotor: 'case_Rear_Rotor', rgb: 'case_Rear_Rgb', spinAxis: 'x' }
        : {
            frame: `case_Top_Fan_${index + 1}`,
            rotor: `case_Top_Rotor_${index + 1}`,
            rgb: `case_Top_Rgb_${index + 1}`,
            spinAxis: 'z',
          };

  const frameRaw = bake(key, cMat, [cfg.frame]);
  const rotorRaw = bake(key, cMat, [cfg.rotor]);
  if (!frameRaw?.children.length || !rotorRaw?.children.length) return null;

  const fullBounds = new THREE.Box3().setFromObject(frameRaw);
  const center = fullBounds.getCenter(new THREE.Vector3());

  const group = new THREE.Group();
  group.position.copy(center);
  frameRaw.position.sub(center);
  group.add(frameRaw);

  const rotorBounds = new THREE.Box3().setFromObject(rotorRaw);
  const rotorCenter = rotorBounds.getCenter(new THREE.Vector3());
  const rotor = new THREE.Group();
  rotor.position.copy(rotorCenter).sub(center);
  rotorRaw.position.sub(rotorCenter);
  rotor.add(rotorRaw);
  group.add(rotor);

  let rgbMat = null;
  if (cfg.rgb) {
    const rgbRaw = bake(key, cMat, [cfg.rgb]);
    if (rgbRaw?.children.length) {
      rgbRaw.position.sub(center);
      rgbMat = new THREE.MeshBasicMaterial({
        color: '#18e8ff',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
      });
      rgbRaw.traverse((o) => {
        if (o.isMesh) {
          o.material?.dispose?.();
          o.material = rgbMat;
          o.castShadow = false;
          o.receiveShadow = false;
        }
      });
      group.add(rgbRaw);
    }
  }

  return { group, rotor, rgbMat, spinAxis: cfg.spinAxis, installedPos: center.clone() };
}

export function createDetailedGpuRotors(part = null) {
  const key = sourceKeyForPart(part, 'gpu');
  if (!sources.has(key)) return [];
  const anchors = resolveGpuAnchors(part);
  const gpuMat = transform([0, 0, 0], [0, 37.5, 0]);
  const rotors = [];
  for (let idx = 1; idx <= Math.max(3, anchors.rotorCount); idx++) {
    const raw = bake(key, gpuMat, [`gpu_Rotor_${idx}`]);
    if (!raw?.children.length) continue;
    const rb = new THREE.Box3().setFromObject(raw);
    const center = rb.getCenter(new THREE.Vector3());
    const pivotGroup = new THREE.Group();
    pivotGroup.position.copy(center);
    raw.position.sub(center);
    pivotGroup.add(raw);
    rotors.push(pivotGroup);
  }
  return rotors;
}

export function createDetailedStock(part) {
  if (!part) return null;
  switch (part.category) {
    case 'motherboard':
      return createDetailedBoard(part)?.group;
    case 'cpu':
      return createDetailedCPU(part);
    case 'memory':
      return createDetailedMemory(part);
    case 'cooler':
      return part.id === 'cooler-aio' || part.specs?.type === 'aio'
        ? createDetailedAioPreview(part)
        : createDetailedCooler(true, part);
    case 'case':
      return createDetailedCase({ part });
    case 'storage':
      return bake(sourceKeyForPart(part, 'storage'), transform([0, 0, 0], [0, 1.1, 0]));
    case 'gpu': {
      const key = sourceKeyForPart(part, 'gpu');
      return bake(
        key,
        transform([0, 0, 0], [0, 37.5, 0]),
        null,
        part.excludeBlades ? ['gpu_Fan_Blades', 'gpu_Rotor_1', 'gpu_Rotor_2', 'gpu_Rotor_3'] : [],
      );
    }
    case 'psu':
      return bake(
        sourceKeyForPart(part, 'psu'),
        new THREE.Matrix4().set(0, 0, 1000, 0, -1000, 0, 0, 75, 0, -1000, 0, 0, 0, 0, 0, 1),
      );
    default:
      return null;
  }
}

export function createDetailedSlotCover(index = 0, part = null) {
  const key = sourceKeyForPart(part, 'case');
  if (!sources.has(key)) return null;
  const anchors = resolveCaseAnchors(part);
  const spec = anchors.slotCoverGroups[index];
  if (!spec) return null;
  const group = bake(key, getCaseMatrix(part), spec.names);
  if (!group?.children.length) return null;
  const bounds = new THREE.Box3().setFromObject(group);
  const center = bounds.getCenter(new THREE.Vector3());
  for (const mesh of group.children) mesh.geometry.translate(-center.x, -bounds.min.y, -center.z);
  group.userData.installedPos = [center.x, bounds.min.y, center.z];
  return group;
}

export function createDetailedMount(stock = false, part = null) {
  if (stock) {
    const key = sourceKeyForPart(part, 'motherboard');
    if (!sources.has(key)) return null;
    const anchors = resolveBoardAnchors(part);
    const excluded = [
      'Cooler_Bracket_Upper_1',
      'Cooler_Bracket_Upper_2',
      'Cooler_Bracket_Upper_3',
      'Cooler_Bracket_Upper_4',
    ];
    sources.get(key).traverse((object) => {
      if (object.name.startsWith('Bracket_Screw_Upper')) excluded.push(object.name);
    });
    const [cx, , cz] = anchors.cpu;
    return bake(
      key,
      new THREE.Matrix4().makeTranslation(-cx, -1, -(cz - 48)).multiply(mm),
      ['Cooler_Bracket_Upper'],
      excluded,
    );
  }
  const key = sourceKeyForPart(part, 'cooler');
  if (!sources.has(key)) return null;
  return bake(key, transform(coolerRotation, [0, 0, 45]), [
    'cooler_AM5_Rail_1',
    'cooler_Spacer_1_27',
    'cooler_Spacer_1_-27',
  ]);
}
