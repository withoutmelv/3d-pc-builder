import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { modelUrls, registerDetailedModel } from '../../web/src/three/detailed-models.js';
import {
  getWorkflowOrder,
  createStudioDirector,
  sampleBoardPhases,
  sampleCpuPhases,
  sampleMemoryPhases,
  sampleStoragePhases,
  sampleCoolerPhases,
  sampleGpuPhases,
  sampleCablesPhases,
} from '../../web/src/three/studio-timeline.js';
import {
  createStudioCase,
  createStudioBoard,
  createStudioAirCooler,
  createStudioAioCooler,
  createStudioGpu,
  createThumbscrew,
} from '../../web/src/three/studio-models.js';
import {
  createStudioEnvironment,
  createKraftKitBox,
  createCombedSleevedCables,
  createStudioRgbAndFans,
} from '../../web/src/three/studio-props.js';

const REPO_ROOT = new URL('../../', import.meta.url);

async function loadGeometry(relPath) {
  const bytes = fs.readFileSync(new URL(relPath, REPO_ROOT));
  const loader = new GLTFLoader();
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

for (const [key, url] of Object.entries(modelUrls)) {
  registerDetailedModel(key, await loadGeometry(url));
}

function advanceUntilIdle(director, maxSeconds = 80) {
  let elapsed = 0;
  while (director.playing && elapsed < maxSeconds) {
    director.tick(0.05);
    elapsed += 0.05;
  }
  assert.equal(director.playing, false, 'director settled within time budget');
}

test('both workflows follow mainstream obstruction-free build order and open-case POST before glass seal', () => {
  for (const isAio of [false, true]) {
    const bench = getWorkflowOrder('bench', isAio);
    assert.ok(bench.indexOf('cpu') < bench.indexOf('storage'));
    assert.ok(bench.indexOf('storage') < bench.indexOf('memory'), 'M.2 mounts before DIMMs');
    assert.ok(bench.indexOf('memory') < bench.indexOf('board'), 'core parts pre-assemble on bench');
    assert.ok(bench.indexOf('psu') < bench.indexOf('board'), 'PSU enters before board/cables');
    assert.ok(
      bench.indexOf('board') < bench.indexOf('cables'),
      'core cables plug after board mounts',
    );
    assert.ok(
      bench.indexOf('cables') < bench.indexOf('cooler'),
      'CPU EPS & front I/O connect before dual-tower/360 AIO obstructs board edges',
    );
    assert.ok(
      bench.indexOf('cooler') < bench.indexOf('gpu'),
      'GPU mounts after core cables and cooler',
    );
    assert.ok(
      bench.indexOf('power') < bench.indexOf('enclosure'),
      'open-case POST runs before sealing tempered glass',
    );
  }

  const incase = getWorkflowOrder('incase', false);
  assert.equal(incase[0], 'unbox');
  assert.ok(incase.indexOf('psu') < incase.indexOf('board'));
  assert.ok(incase.indexOf('board') < incase.indexOf('cpu'));
  assert.ok(incase.indexOf('storage') < incase.indexOf('memory'));
  assert.ok(incase.indexOf('cables') < incase.indexOf('cooler'));
  assert.ok(incase.indexOf('cooler') < incase.indexOf('gpu'));
  assert.ok(incase.indexOf('power') < incase.indexOf('enclosure'));
});

test('interactive director enforces power prerequisites, cooler/GPU clearance, and live glass sealing', () => {
  const director = createStudioDirector({ initialWorkflow: 'bench', isAio: false });
  director.pause();

  // Power-on pulls in required electrical path (unbox -> psu -> board -> cables)
  director.installModule('power');
  advanceUntilIdle(director);
  assert.equal(director.progress.psu, 1);
  assert.equal(director.progress.board, 1);
  assert.equal(director.progress.cables, 1);
  assert.equal(director.progress.power, 1);

  // Finish remaining steps via auto-play
  director.play();
  advanceUntilIdle(director);
  for (const val of Object.values(director.progress)) {
    assert.equal(val, 1);
  }

  // Sealing or opening tempered glass does NOT cut power by itself
  director.removeModule('enclosure');
  advanceUntilIdle(director);
  assert.equal(director.progress.enclosure, 0);
  assert.equal(director.progress.power, 1);
  director.installModule('enclosure');
  advanceUntilIdle(director);
  assert.equal(director.progress.enclosure, 1);
  assert.equal(director.progress.power, 1);

  // Removing GPU unplugs its own 12VHPWR lead without tearing out motherboard cables
  director.removeModule('gpu');
  advanceUntilIdle(director);
  assert.equal(director.progress.power, 0);
  assert.equal(director.progress.enclosure, 0);
  assert.equal(director.progress.gpu, 0);
  assert.equal(director.progress.cables, 1);

  // Removing memory under dual-tower air cooler removes obstructing air cooler first
  director.removeModule('memory');
  advanceUntilIdle(director);
  assert.equal(director.progress.cooler, 0);
  assert.equal(director.progress.memory, 0);
  assert.equal(director.progress.cpu, 1, 'unrelated installed CPU remains intact');

  // Re-install GPU and verify removing M.2 storage clears obstructing GPU first
  director.installModule('gpu');
  advanceUntilIdle(director);
  director.reinstallModule('gpu');
  advanceUntilIdle(director);
  assert.equal(director.progress.gpu, 1);
  director.removeModule('storage');
  advanceUntilIdle(director);
  assert.equal(director.progress.gpu, 0);
  assert.equal(director.progress.storage, 0);
});

test('mechanical sub-phases enforce diagonal screws, AM5 PnP cap pop, visible film peel, radiator-before-paste, and alternating tower screws', () => {
  // 1. Board: center-out diagonal screw tightening (center [4] leads corners [0,8], which lead edges [5])
  const midBoard = sampleBoardPhases(0.75);
  assert.ok(midBoard.screws[4] > midBoard.screws[0]);
  assert.ok(midBoard.screws[0] > midBoard.screws[5]);

  // 2. CPU: lever -> cover -> seat -> cover -> lever -> PnP plastic cover pop
  const earlyOpen = sampleCpuPhases(0.12);
  assert.ok(earlyOpen.leverOpen > 0.65 && earlyOpen.coverOpen < 0.05);
  const lateClose = sampleCpuPhases(0.76);
  assert.ok(lateClose.coverOpen < 0.02 && lateClose.leverOpen > 0.85);
  assert.equal(sampleCpuPhases(0.7).pnpCoverPop, 0, 'PnP cover stays on load plate until lock');
  assert.equal(sampleCpuPhases(1.0).pnpCoverPop, 1, 'PnP cover pops off cleanly on lever lock');

  // 3. Memory: 2x kit populates A2/B2; 4x kit populates all 4
  assert.deepEqual(sampleMemoryPhases(1.0, [1, 3]).slotPress, [0, 1, 0, 1]);
  assert.deepEqual(sampleMemoryPhases(1.0, [0, 1, 2, 3]).slotPress, [1, 1, 1, 1]);

  // 4. Storage: M.2 heatsink armor lifts before SSD inserts, then returns over SSD
  assert.ok(sampleStoragePhases(0.24).armorRemoved > 0.95);
  assert.equal(sampleStoragePhases(0.24).ssdInsert, 0);
  assert.equal(sampleStoragePhases(1.0).armorRemoved, 0);
  assert.equal(sampleStoragePhases(1.0).ssdFlat, 1);

  // 5. Dual-Tower Air Cooler: top fans mount FIRST, film peels WHILE visible, crossbar screws alternate in 2 passes, fans last
  const earlyAir = sampleCoolerPhases(0.18, false);
  assert.ok(
    earlyAir.topFansIn.every((v) => v > 0.99),
    'top fans install before dual-tower',
  );
  const peelAir = sampleCoolerPhases(0.54, false);
  assert.equal(peelAir.bareTowerHover, 1, 'bare tower is visible during film peel');
  assert.ok(peelAir.filmPeel > 0.3 && peelAir.filmPeel < 0.7);
  const pass1Air = sampleCoolerPhases(0.71, false);
  assert.ok(pass1Air.towerScrews[0] > 0.45 && pass1Air.towerScrews[0] < 0.55);
  assert.ok(pass1Air.towerScrews[1] < 0.35);
  const midAir = sampleCoolerPhases(0.74, false);
  assert.ok(midAir.towerScrews[0] > 0.45 && midAir.towerScrews[0] < 0.55);
  assert.ok(midAir.towerScrews[1] > 0.45 && midAir.towerScrews[1] < 0.55);
  assert.equal(midAir.fansIn[0], 0);
  assert.ok(sampleCoolerPhases(1.0, false).fansIn.every((v) => v === 1));

  // 6. 360 AIO: radiator bolts in BEFORE thermal paste; film peels WHILE pump is visible; diagonal thumb-nuts; AIO cables plug in
  const radDone = sampleCoolerPhases(0.45, true);
  assert.equal(radDone.radiatorIn, 1);
  assert.equal(radDone.pasteBead, 0, 'thermal paste applies after top radiator is bolted in');
  const peelAio = sampleCoolerPhases(0.56, true);
  assert.equal(peelAio.pumpHover, 1, 'AIO pump block is visible during film peel');
  assert.ok(peelAio.filmPeel > 0.3 && peelAio.filmPeel < 0.7);
  const nutsMid = sampleCoolerPhases(0.86, true);
  assert.ok(nutsMid.thumbNuts[0] > nutsMid.thumbNuts[1]);
  assert.ok(nutsMid.thumbNuts[3] > nutsMid.thumbNuts[2]);
  assert.equal(sampleCoolerPhases(1.0, true).aioCableIn, 1);

  // 7. GPU: PCIe latch stays open while seating, snaps shut on seat, dual bracket screws, 12VHPWR plug last
  assert.ok(sampleGpuPhases(0.42).latchOpen > 0.95);
  assert.ok(sampleGpuPhases(0.7).latchOpen < 0.05);
  assert.equal(sampleGpuPhases(1.0).bracketScrews.length, 2);
  assert.ok(sampleGpuPhases(1.0).bracketScrews.every((v) => v === 1));
  assert.equal(sampleGpuPhases(0.75).powerPlug, 0);
  assert.equal(sampleGpuPhases(1.0).powerPlug, 1);

  // 8. Cables: CPU EPS connects first, followed by 24-pin and front I/O
  const earlyCables = sampleCablesPhases(0.22, false);
  assert.ok(earlyCables.cpuEps > earlyCables.atx24);
  assert.equal(earlyCables.frontPower, 0);
  const doneCables = sampleCablesPhases(1.0, false);
  assert.equal(doneCables.usbC, 1);
  assert.equal(doneCables.usb3, 1);
  assert.equal(doneCables.hdAudio, 1);
});

test('studio models & props assemble 100% KTX2 GLBs including ARCTIC 360 AIO and gate spin/RGB on real power state', () => {
  const scene = new THREE.Scene();
  const chassis = new THREE.Group();
  const boardRoot = new THREE.Group();
  scene.add(chassis, boardRoot);

  const env = createStudioEnvironment(scene);
  const box = createKraftKitBox();
  const studioCase = createStudioCase();
  chassis.add(studioCase.chassis, studioCase.panel);

  const boardA5 = createStudioBoard({ id: 'board-a5' });
  assert.equal(boardA5.integratedIO, true);
  assert.equal(boardA5.pnpCover.visible, true);
  assert.ok(boardA5.m2Armor.userData.screwLeft);
  assert.ok(boardA5.m2Armor.userData.screwRight);
  assert.ok(boardA5.m2Armor.userData.peelFilm);
  assert.equal(boardA5.stockBrackets.length, 2);

  const air = createStudioAirCooler();
  const aio = createStudioAioCooler();
  const gpu = createStudioGpu({ id: 'gpu-dual', category: 'gpu', specs: { length: 322 } });
  const thumb = createThumbscrew();
  scene.add(box.root, boardA5.group, air.root, aio.pumpGroup, aio.aioCablesGroup, gpu.body, thumb);
  chassis.add(aio.radiatorGroup, aio.tubesGroup);

  aio.updateTubes([-97, 51, -125], [-17.1, 142.4, -226], true);
  aio.updateAioCables(1);
  assert.equal(aio.tubesGroup.visible, true);
  assert.equal(aio.aioCablesGroup.visible, true);
  assert.equal(aio.radFans.length, 3);
  assert.ok(aio.pumpRotor, 'ARCTIC 360 AIO pump includes VRM fan rotor');

  // Verify real ARCTIC 360 AIO radiator+fans stay within LANCOOL 216 vertical (Z) clearance
  const radBox = new THREE.Box3().setFromObject(aio.radiatorGroup);
  const radSize = radBox.getSize(new THREE.Vector3());
  assert.ok(radSize.x > 360 && radSize.x < 420, '360mm radiator length along X');
  assert.ok(radSize.y > 100 && radSize.y < 130, '120mm radiator width along Y');
  assert.ok(radSize.z > 35 && radSize.z < 58, 'radiator+fans thickness stays compact along Z');

  const ramHolders = [0, 1, 2, 3].map(() => {
    const g = new THREE.Group();
    boardRoot.add(g);
    return g;
  });
  const cables = createCombedSleevedCables(boardRoot);
  cables.setGpuPort(gpu.powerPort);
  cables.update(1, 1, 1, 1, 1, 1, 1);

  const rgb = createStudioRgbAndFans({ chassis, boardGroup: boardRoot, ramHolders });
  assert.equal(rgb.topFans.length, 3);
  assert.equal(rgb.frontFans.length, 2);
  assert.ok(rgb.rearFan);
  env.setDarkness(1);

  // Without electrical power (hasPower: false), no fans spin and no RGB lights activate
  rgb.update({
    delta: 0.05,
    clock: 1.5,
    rgbWave: 1,
    powered: 1,
    fanSpeed: 1,
    buttonPress: 0.5,
    ramHasRgb: true,
    aioCooler: aio,
    airCooler: air,
    gpuRotors: gpu.rotors,
    hasPower: false,
    bootReady: false,
    postCode: '00',
  });
  assert.equal(aio.radFans[0].rotor.rotation.z, 0, 'AIO fans stay stopped without PSU/cables');
  assert.equal(aio.pumpRotor.rotation.y, 0, 'AIO pump VRM rotor stays stopped without power');
  assert.equal(air.fans[0].userData.rotor.rotation.x, 0);
  assert.equal(gpu.rotors[0].rotation.y, 0);
  assert.equal(rgb.ramLightBars[0].visible, false);

  // Powered but POST failed (e.g. missing/incompatible CPU) suppresses celebratory RGB
  rgb.update({
    delta: 0.05,
    clock: 1.5,
    rgbWave: 1,
    powered: 1,
    fanSpeed: 1,
    buttonPress: 0,
    ramHasRgb: true,
    aioCooler: aio,
    airCooler: air,
    gpuRotors: gpu.rotors,
    hasPower: true,
    bootReady: false,
    postCode: '00',
  });
  assert.equal(rgb.ramLightBars[0].visible, false);

  // Valid power + clean POST spins all fans (including ARCTIC radiator & pump VRM fans) and illuminates RGB
  rgb.update({
    delta: 0.05,
    clock: 1.5,
    rgbWave: 1,
    powered: 1,
    fanSpeed: 1,
    buttonPress: 0.5,
    ramHasRgb: true,
    aioCooler: aio,
    airCooler: air,
    gpuRotors: gpu.rotors,
    hasPower: true,
    bootReady: true,
    postCode: 'A0',
  });

  assert.ok(aio.radFans[0].rotor.rotation.z !== 0, '360 AIO radiator fans spin');
  assert.ok(aio.pumpRotor.rotation.y !== 0, '360 AIO pump VRM fan spins');
  assert.ok(air.fans[0].userData.rotor.rotation.x !== 0, 'CPU air cooler fan rotors spin');
  assert.equal(gpu.rotors.length, 3);
  assert.ok(gpu.rotors[0].rotation.y !== 0, 'GPU triple fans spin');
  assert.equal(rgb.ramLightBars[0].visible, true);

  scene.traverse((obj) => {
    if (!obj.isMesh) return;
    const pos = obj.geometry.attributes.position;
    assert.ok(pos && pos.count > 0);
    for (const v of pos.array) assert.ok(Number.isFinite(v));
  });
});
