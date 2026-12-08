import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { listParts } from '../src/service/parts.js';
import {
  modelUrls,
  registerDetailedModel,
  createDetailedStock,
  createDetailedBoard,
  createDetailedM2Cover,
  createDetailedCPU,
  createDetailedMemory,
  createDetailedCooler,
  createDetailedAirCoolerRotors,
  createDetailedFan,
  createDetailedAioPump,
  createDetailedAioRadiator,
  createDetailedAioPreview,
  createDetailedCase,
  createDetailedPanel,
  createDetailedCaseFan,
  createDetailedGpuRotors,
} from '../../web/src/three/detailed-models.js';
import {
  resolveBoardAnchors,
  resolveCaseAnchors,
  resolveGpuAnchors,
  resolvePsuMount,
} from '../../web/src/three/hardware-anchors.js';

const REPO_ROOT = new URL('../../', import.meta.url);
const MANIFEST = JSON.parse(fs.readFileSync(new URL('assets/manifest.json', REPO_ROOT), 'utf8'));
const ALL_PARTS = listParts();

async function loadGeometry(relPath) {
  const bytes = fs.readFileSync(new URL(relPath, REPO_ROOT));
  const loader = new GLTFLoader();
  // Node verifies actual GLB geometry and material/UV contracts. Browser QA
  // separately exercises real KTX2 transcoding on the active WebGL renderer.
  loader.register((parser) => {
    const texture = () => Promise.resolve(new THREE.Texture());
    parser.loadTexture = texture;
    return { name: 'KHR_texture_basisu', loadTexture: texture };
  });
  return (
    await loader.parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      '',
    )
  ).scene;
}

for (const part of ALL_PARTS) {
  const entry = MANIFEST.find((e) => e.category === part.category && e.sku === part.sku);
  registerDetailedModel(part.id, await loadGeometry(`assets/${entry.model.path}`));
}

const bounds = (model) => new THREE.Box3().setFromObject(model);
const near = (actual, expected, tolerance = 0.25) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} should be near ${expected}`);

test('all 27 delivered KTX2 GLBs produce bounded, batched models with independent instance resources', () => {
  assert.equal(ALL_PARTS.length, 27);
  for (const part of ALL_PARTS) {
    const a = createDetailedStock(part);
    const b = createDetailedStock(part);
    assert.ok(a && b, part.id);
    let count = 0;
    a.traverse((o) => {
      if (o.isMesh) {
        count++;
        assert.ok(o.geometry.attributes.position.array.every(Number.isFinite));
      }
    });
    assert.ok(count > 0 && count <= 48, `${part.id}: ${count} draws`);
    const size = bounds(a).getSize(new THREE.Vector3());
    assert.ok(size.length() < 1000 && size.length() > 10, `${part.id}: millimetre units`);
    const first = (root) => {
      let mesh;
      root.traverse((o) => {
        if (o.isMesh) mesh ??= o;
      });
      return mesh;
    };
    assert.notEqual(first(a).geometry, first(b).geometry);
    assert.notEqual(first(a).material, first(b).material);
  }
});

test('CPU sits on its contacts; SSD matches M.2 2280; standing DIMM retains its key notch', () => {
  const cpu = bounds(createDetailedCPU());
  near(cpu.min.y, 0);
  near(cpu.max.y + 4.6, 8.51);
  const cpuSize = cpu.getSize(new THREE.Vector3());
  near(cpuSize.x, 40, 0.5);
  near(cpuSize.z, 40, 0.5);

  const ssd = bounds(createDetailedStock({ id: 'ssd-1', category: 'storage' }));
  const ssdSize = ssd.getSize(new THREE.Vector3());
  near(ssdSize.x, 80, 0.5);
  near(ssdSize.z, 22, 0.5);

  const memory = createDetailedMemory();
  memory.updateMatrixWorld(true);
  const hits = (z) =>
    new THREE.Raycaster(new THREE.Vector3(30, 2, z), new THREE.Vector3(-1, 0, 0)).intersectObject(
      memory,
      true,
    );
  assert.equal(hits(7).length, 0, 'socket key goes through the DIMM notch');
  assert.ok(hits(3.45).length > 0, 'solid PCB beside the notch');
  near(bounds(memory).min.y, 0);
  near(bounds(memory).max.y, 44);
});

test('ARCTIC 360 AIO splits into calibrated pump block, 3-fan radiator assembly, and unified preview', () => {
  const pump = createDetailedAioPump();
  assert.ok(pump?.group && pump.rotor && pump.rgbMat);
  const pumpBox = bounds(pump.group);
  near(pumpBox.min.y, 0, 0.5);

  const rad = createDetailedAioRadiator();
  assert.ok(rad?.group);
  assert.equal(rad.radFans.length, 3);
  for (const fan of rad.radFans) {
    assert.equal(fan.spinAxis, 'z');
    assert.ok(fan.rotor && fan.rgbMat);
  }
  const radSize = bounds(rad.group).getSize(new THREE.Vector3());
  assert.ok(radSize.x > 390 && radSize.x < 405, `radiator length: ${radSize.x}`);
  assert.ok(radSize.y > 118 && radSize.y < 124, `radiator width: ${radSize.y}`);
  assert.ok(radSize.z > 50 && radSize.z < 56, `radiator+fans thickness: ${radSize.z}`);

  const preview = createDetailedAioPreview();
  assert.ok(preview?.children.length > 0);
});

test('socket cover, lever and A2/B2 clips remain movable after material batching', () => {
  const board = createDetailedBoard();
  const before = bounds(board.cover).getCenter(new THREE.Vector3());
  board.cover.rotation.x = -1.9;
  assert.ok(bounds(board.cover).getCenter(new THREE.Vector3()).distanceTo(before) > 20);
  near(board.lever.position.x, 38);
  assert.deepEqual(
    board.latches.map((pair) => Math.round(pair[0].position.x)),
    [71, 90],
  );
  near(board.gpuLatch.position.x, 13.0);
  assert.ok(createDetailedM2Cover()?.children.length > 0, 'real ROG M.2 heatsink cover extracted');
  assert.equal(createDetailedGpuRotors()?.length, 3, 'real MSI 4090 triple curved rotors');
  for (const [kind, idx] of [
    ['front', 0],
    ['front', 1],
    ['rear', 0],
    ['top', 0],
  ]) {
    const fan = createDetailedCaseFan(kind, idx);
    assert.ok(fan?.rotor && fan.group.children.length >= 2, `real Lian Li ${kind} fan`);
  }
  for (const child of [board.cover, board.lever, board.gpuLatch, ...board.latches.flat()])
    assert.equal(child.parent, board.group);
});

test('raised front fan clears DDR5 while cooler and GPU stay inside the open case envelope', () => {
  const cpuTop = 8.51,
    boardY = 43;
  const fan = createDetailedFan(0);
  fan.position.set(75, cpuTop + 53, -62);
  const ram = createDetailedMemory();
  ram.position.set(75, 7, -62);
  assert.ok(bounds(fan).min.y > bounds(ram).max.y + 1);
  assert.ok(bounds(fan).max.y + boardY < 232, 'front fan below closed glass');
  const cooler = createDetailedCooler(false);
  cooler.position.y = cpuTop + boardY;
  assert.ok(bounds(cooler).max.y < 232);
  const gpu = createDetailedStock({ category: 'gpu' });
  gpu.rotation.x = Math.PI / 2;
  gpu.position.set(48 - 104, 6 + 77 + boardY, 23.5 - 63);
  const gb = bounds(gpu),
    cb = bounds(createDetailedCase({ standoffs: false, slotCovers: false }));
  assert.ok(gb.min.x >= cb.min.x - 1, 'I/O bracket meets the rear, not outside the frame');
  assert.ok(gb.max.y < 232 && gb.max.x < cb.max.x);
  const panel = bounds(createDetailedPanel());
  assert.ok(panel.getSize(new THREE.Vector3()).y < 5, 'detached panel lies flat');
  assert.ok(createDetailedFan(1).userData.clips.children.length === 2, 'independent wire clips');
});

test('every hardware GLB embeds KTX2 PBR textures and UVs without added attribution', () => {
  for (const entry of MANIFEST) {
    const bytes = fs.readFileSync(new URL(`assets/${entry.model.path}`, REPO_ROOT));
    const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
    assert.equal(gltf.asset.copyright, undefined);
    assert.ok(
      gltf.extensionsUsed?.includes('KHR_texture_basisu'),
      `${entry.sku}: must use KHR_texture_basisu`,
    );
    assert.ok(
      gltf.extensionsUsed?.includes('KHR_mesh_quantization'),
      `${entry.sku}: must use KHR_mesh_quantization`,
    );
    assert.ok(gltf.images?.length > 0, `${entry.sku}: must embed KTX2 textures`);
    assert.ok(gltf.images.every((image) => image.bufferView !== undefined));
    const part = ALL_PARTS.find((p) => p.category === entry.category && p.sku === entry.sku);
    let textured = 0;
    createDetailedStock(part).traverse((o) => {
      if (!o.isMesh || !o.material.map) return;
      textured++;
      assert.ok(o.geometry.attributes.uv, `${entry.sku}: textured geometry needs UVs`);
    });
    assert.ok(textured > 0, `${entry.sku}: must have textured meshes`);
  }
});

test('new instances own textures so disposing one cannot release another', () => {
  const texture = (model) => {
    let value;
    model.traverse((o) => {
      value ??= o.material?.map;
    });
    return value;
  };
  const a = texture(createDetailedStock({ category: 'psu' }));
  const b = texture(createDetailedStock({ category: 'psu' }));
  assert.ok(a && b);
  assert.notEqual(a, b);
});

test('DIMM axis conversion preserves front-face winding relative to outward normals', () => {
  let aligned = 0,
    reversed = 0;
  createDetailedMemory().traverse((o) => {
    if (!o.isMesh || !o.material.map) return;
    const { position, normal } = o.geometry.attributes;
    for (let i = 0; i < position.count; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(position, i);
      const b = new THREE.Vector3().fromBufferAttribute(position, i + 1).sub(a);
      const c = new THREE.Vector3().fromBufferAttribute(position, i + 2).sub(a);
      const face = b.cross(c);
      if (face.lengthSq() < 1e-10) continue;
      const outward = new THREE.Vector3().fromBufferAttribute(normal, i);
      if (face.dot(outward) > 0) aligned++;
      else reversed++;
    }
  });
  assert.ok(aligned > 100, 'checks textured DIMM triangles');
  assert.ok(aligned > reversed * 10, `${aligned} outward / ${reversed} reversed`);
});

test('motherboard solid surfaces remain opaque after integration', () => {
  const board = createDetailedBoard().group;
  board.traverse((object) => {
    if (!object.isMesh) return;
    assert.equal(
      object.material.transparent,
      false,
      `${object.material.name}: solid board must not alpha blend`,
    );
    assert.equal(object.material.opacity, 1, `${object.material.name}: solid board opacity`);
  });
});

test('motherboard PCB stays closed beneath the adapted installation interfaces', () => {
  const board = createDetailedBoard().group;
  board.updateMatrixWorld(true);
  const pcb = [];
  board.traverse((object) => {
    if (object.isMesh && object.material.name === '01') pcb.push(object);
  });
  assert.ok(pcb.length > 0, 'checks the imported PCB, not the replacement socket');
  for (const [x, z] of [
    [0, -62],
    [75, -62],
    [-40, 7],
    [12, 30],
    [-80, 100],
  ]) {
    const hits = new THREE.Raycaster(
      new THREE.Vector3(x, 100, z),
      new THREE.Vector3(0, -1, 0),
    ).intersectObjects(pcb);
    assert.ok(hits.length > 0, `PCB is see-through at ${x}, ${z}`);
  }
});

test('anchor-driven assembly aligns curated cross-form-factor builds (Mini-ITX + 240 AIO + compact GPU/PSU)', () => {
  const byId = (id) => ALL_PARTS.find((p) => p.id === id);

  // 1. Mini-ITX board has 2 DIMM latches & 4 mounting screws; 240 AIO has 2 radiator fans
  const itxPart = byId('board-a620i-wifi');
  const itxBoard = createDetailedBoard(itxPart, { allLatches: true });
  assert.equal(itxBoard.latches.length, 2, 'Mini-ITX board exposes 2 DIMM latches');
  assert.equal(resolveBoardAnchors(itxPart).screwCoords.length, 4, 'Mini-ITX uses 4 standoffs');

  const aio240 = createDetailedAioRadiator(byId('cooler-aio-240'));
  assert.equal(aio240.radFans.length, 2, '240mm AIO includes 2 instanced 120mm fans');

  // 2. Unified air cooler exposes built-in spinning rotors
  const freezerRotors = createDetailedAirCoolerRotors(byId('cooler-freezer36'));
  assert.equal(freezerRotors.length, 2, 'ARCTIC Freezer 36 exposes dual spinning rotors');

  // 3. GPU anchor solver snaps every curated GPU onto every board PCIe slot & aligns rear bracket
  for (const mbId of [
    'board-a5',
    'board-msi-b650-edge',
    'board-b650m-pro-rs',
    'board-a620i-wifi',
  ]) {
    const ba = resolveBoardAnchors(byId(mbId));
    for (const gpuId of ['gpu-dual', 'gpu-4070-white', 'gpu-4080s-expert', 'gpu-7900xtx']) {
      const ga = resolveGpuAnchors(byId(gpuId), ba);
      assert.ok(ga.seatedPosition.every(Number.isFinite));
      assert.ok(ga.visualWrapY > 40 && ga.visualWrapY < 100);
    }
  }
  assert.equal(createDetailedGpuRotors(byId('gpu-4080s-expert')).length, 2);

  // 4. PSU anchor solver aligns 140mm..180mm PSUs rear-flush inside every curated case
  for (const caseId of ['case-air', 'case-north', 'case-4000d-white', 'case-meshify2-mini']) {
    const ca = resolveCaseAnchors(byId(caseId));
    const psu140 = resolvePsuMount(byId('psu-msi-a850gl'), ca);
    const psu180 = resolvePsuMount(byId('psu-750'), ca);
    near(psu140.x - psu140.lengthMm / 2, ca.psuRearX, 0.1);
    near(psu180.x - psu180.lengthMm / 2, ca.psuRearX, 0.1);
  }
});

test('assets/manifest.json matches all 27 single-file KTX2 GLBs on disk', () => {
  const assetsDir = new URL('assets/', REPO_ROOT);
  assert.equal(MANIFEST.length, 27);
  for (const entry of MANIFEST) {
    assert.equal(entry.interactive, true);
    assert.equal(entry.interface, undefined, `${entry.sku}: must be merged into model.glb`);
    assert.ok(
      entry.anchors && Object.keys(entry.anchors).length > 0,
      `${entry.sku}: anchors present`,
    );
    const fileUrl = new URL(entry.model.path, assetsDir);
    const bytes = fs.readFileSync(fileUrl);
    assert.equal(bytes.length, entry.model.bytes, entry.model.path);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.model.sha256);
  }
  assert.equal(Object.keys(modelUrls).length, 9);
});
