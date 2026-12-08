import * as THREE from 'three';
import {
  createDetailedAirCoolerRotors,
  createDetailedAioPreview,
  createDetailedAioPump,
  createDetailedAioRadiator,
  createDetailedBoard,
  createDetailedCase,
  createDetailedCooler,
  createDetailedCPU,
  createDetailedFan,
  createDetailedGpuRotors,
  createDetailedM2Cover,
  createDetailedMemory,
  createDetailedMount,
  createDetailedPanel,
  createDetailedSlotCover,
  createDetailedStock,
} from './detailed-models.js';
import {
  resolveBoardAnchors,
  resolveCaseAnchors,
  resolveCoolerAnchors,
  resolveGpuAnchors,
} from './hardware-anchors.js';
import { getBraidedSleeveBump, getBrushedMetalBump } from './pbr-textures.js';

export function createM3Screw() {
  const group = new THREE.Group();
  const brushed = getBrushedMetalBump(1, 1);
  const shaftMat = new THREE.MeshStandardMaterial({
    color: '#5a6068',
    metalness: 0.82,
    roughness: 0.34,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: '#7e8690',
    metalness: 0.88,
    roughness: 0.28,
    ...(brushed ? { bumpMap: brushed, bumpScale: 0.06 } : {}),
  });
  const slotMat = new THREE.MeshStandardMaterial({
    color: '#1b1f25',
    metalness: 0.45,
    roughness: 0.65,
  });

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 5.5, 10), shaftMat);
  shaft.position.y = -0.5;
  const washer = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 0.7, 16), headMat);
  washer.position.y = 2.5;
  const head = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3.1, 1.8, 16), headMat);
  head.position.y = 3.6;
  const slotA = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.35, 0.7), slotMat);
  slotA.position.y = 4.55;
  const slotB = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.35, 3.6), slotMat);
  slotB.position.y = 4.55;

  group.add(shaft, washer, head, slotA, slotB);
  return group;
}

export function createThumbscrew() {
  const group = new THREE.Group();
  const barrelMat = new THREE.MeshStandardMaterial({
    color: '#272b32',
    metalness: 0.72,
    roughness: 0.32,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: '#aeb5bf',
    metalness: 0.88,
    roughness: 0.22,
  });
  const grooveMat = new THREE.MeshStandardMaterial({
    color: '#181b20',
    metalness: 0.5,
    roughness: 0.6,
  });

  const thread = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 6, 10), capMat);
  thread.position.y = -1.5;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 1.6, 18), barrelMat);
  collar.position.y = 2.2;
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.2, 5.6, 20), barrelMat);
  barrel.position.y = 5.8;
  const topBevel = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5.1, 0.9, 20), capMat);
  topBevel.position.y = 9.0;
  const slot = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.6, 1.1), grooveMat);
  slot.position.y = 9.35;

  group.add(thread, collar, barrel, topBevel, slot);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const flute = new THREE.Mesh(new THREE.BoxGeometry(0.65, 5.2, 0.65), capMat);
    flute.position.set(Math.cos(a) * 5.2, 5.8, Math.sin(a) * 5.2);
    flute.rotation.y = -a;
    group.add(flute);
  }
  return group;
}

export function createStudioStandoff() {
  const group = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({
    color: '#c9a659',
    metalness: 0.82,
    roughness: 0.28,
  });
  const hex = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 6.2, 6), brass);
  hex.position.y = 3.1;
  const thread = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 3, 10), brass);
  thread.position.y = -1.4;
  group.add(hex, thread);
  return group;
}

export function createPasteTube() {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: '#d4dce4',
    roughness: 0.36,
    metalness: 0.14,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: '#2c3440',
    roughness: 0.48,
    metalness: 0.2,
  });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 54, 18), bodyMat);
  barrel.position.y = 38;
  const flange = new THREE.Mesh(new THREE.BoxGeometry(22, 2.2, 11), accentMat);
  flange.position.y = 65;
  const plunger = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 3.8, 22, 14), accentMat);
  plunger.position.y = 76;
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 4.4, 14, 14), bodyMat);
  tip.position.y = 5;
  group.add(barrel, flange, plunger, tip);
  return group;
}

export function createIOShield() {
  const group = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({
    color: '#aeb5bd',
    metalness: 0.8,
    roughness: 0.34,
  });
  const plate = new THREE.Mesh(new THREE.BoxGeometry(2.2, 46, 158), steel);
  group.add(plate);
  return group;
}

export function createProtectiveFilm(width = 48, depth = 48) {
  const group = new THREE.Group();
  const filmMat = new THREE.MeshStandardMaterial({
    color: '#4bbad4',
    transparent: true,
    opacity: 0.68,
    roughness: 0.14,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), filmMat);
  sheet.rotation.x = Math.PI / 2;
  const tabMat = new THREE.MeshStandardMaterial({
    color: '#e04f3e',
    roughness: 0.35,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const tab = new THREE.Mesh(new THREE.PlaneGeometry(18, 9), tabMat);
  tab.rotation.x = Math.PI / 2;
  tab.position.set(width / 2 + 7, 1.5, 0);
  tab.rotation.z = 0.25;
  group.add(sheet, tab);
  return group;
}

export function createStudioCase(part = null) {
  const anchors = resolveCaseAnchors(part);
  // Exclude static case fans so animated rotors never overlap static fan meshes
  const chassis = createDetailedCase({ part, standoffs: false, slotCovers: false, fans: false });
  const panel = createDetailedPanel(part) || new THREE.Group();
  panel.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const mat = obj.material;
    const isWindow =
      obj.userData.isGlassPane ||
      mat.transparent ||
      mat.opacity < 0.95 ||
      /glass|window/i.test(mat.name || '');
    if (isWindow) {
      obj.material = new THREE.MeshPhysicalMaterial({
        color: '#a8b8c6',
        transparent: true,
        opacity: 0.16,
        roughness: 0.05,
        metalness: 0.12,
        reflectivity: 0.92,
        depthWrite: false,
      });
      obj.castShadow = false;
    }
  });
  const slotCovers = anchors.slotCoverGroups
    .map((_, i) => createDetailedSlotCover(i, part))
    .filter(Boolean);
  const slotCoverScrews = slotCovers.map(() => createThumbscrew());
  return { chassis, panel, slotCovers, slotCoverScrews, anchors };
}

export function createStudioBoard(part = null) {
  const board = createDetailedBoard(part, { allLatches: true });
  const anchors = board?.anchors || resolveBoardAnchors(part);
  const integratedIO = true;

  // AM5 LGA plastic PnP protective cover snapped onto the metal load plate (pops off on lever lock)
  const pnpCover = new THREE.Group();
  const pnpMat = new THREE.MeshStandardMaterial({
    color: '#17191e',
    roughness: 0.52,
    metalness: 0.08,
  });
  const pnpPlate = new THREE.Mesh(new THREE.BoxGeometry(45, 2.2, 45), pnpMat);
  const pnpLip = new THREE.Mesh(new THREE.BoxGeometry(49, 1.4, 8), pnpMat);
  pnpLip.position.set(0, 0.8, 22);
  const pnpWarnMat = new THREE.MeshBasicMaterial({ color: '#e5a93c' });
  const pnpMark = new THREE.Mesh(new THREE.BoxGeometry(7, 0.4, 7), pnpWarnMat);
  pnpMark.position.set(-14, 1.2, 14);
  pnpMark.rotation.y = Math.PI / 4;
  pnpCover.add(pnpPlate, pnpLip, pnpMark);
  pnpCover.position.set(0, 2.2, 34);
  board.cover.add(pnpCover);

  // Detachable AMD stock plastic brackets aligned to the board's exact CPU cooler mounts
  const stockBrackets = anchors.coolerMountZ.map((z, idx) => {
    const bracket = createDetailedMount(true, part) || new THREE.Group();
    bracket.position.set(anchors.cpu[0], 2.8, z);
    if (idx === 1) bracket.rotation.y = Math.PI;
    const screws = [-27, 27].map((dx) => {
      const s = createM3Screw();
      s.position.set(dx, 6.95, 0);
      bracket.add(s);
      return s;
    });
    bracket.userData.screws = screws;
    bracket.userData.screwBaseY = 6.95;
    return bracket;
  });

  // Real textured M.2 heatsink cover when present on the motherboard GLB
  const realCover = createDetailedM2Cover(part);
  const hasM2Cover = Boolean(realCover);
  const m2Armor = new THREE.Group();
  if (realCover) {
    realCover.position.set(0, 0, 0);
    m2Armor.add(realCover);
  }
  const screwLeft = createM3Screw();
  screwLeft.scale.setScalar(0.78);
  screwLeft.position.set(-48, 0.15, 0);
  const screwRight = createM3Screw();
  screwRight.scale.setScalar(0.78);
  screwRight.position.set(48, 0.15, 0);
  const m2PeelFilm = createProtectiveFilm(82, 18);
  m2PeelFilm.position.set(0, -3.5, 0);
  m2Armor.add(screwLeft, screwRight, m2PeelFilm);
  m2Armor.userData = {
    screwLeft,
    screwRight,
    screwLeftBaseY: 0.15,
    screwRightBaseY: 0.15,
    peelFilm: m2PeelFilm,
    peelFilmBaseY: -3.5,
    peelFilmBaseZ: 0,
  };
  m2Armor.position.set(...anchors.m2CoverOrigin);

  // Tool-less M.2 Q-Latch rotating lock at tail end of M.2 slot
  const qLatch = new THREE.Group();
  const qBase = new THREE.Mesh(
    new THREE.CylinderGeometry(3.4, 3.6, 3.4, 16),
    new THREE.MeshStandardMaterial({ color: '#2b3038', roughness: 0.48, metalness: 0.2 }),
  );
  const qTab = new THREE.Mesh(
    new THREE.BoxGeometry(6.8, 1.6, 3.2),
    new THREE.MeshStandardMaterial({ color: '#a8b0bc', metalness: 0.72, roughness: 0.3 }),
  );
  qTab.position.set(2.2, 2.2, 0);
  qLatch.add(qBase, qTab);
  qLatch.position.set(...anchors.m2QLatch);

  return {
    ...board,
    anchors,
    hasM2Cover,
    integratedIO,
    isAm4: false,
    isMatx: anchors.formFactor === 'mATX',
    isItx: anchors.formFactor === 'Mini-ITX',
    pnpCover,
    stockBrackets,
    m2Armor,
    qLatch,
    ioShield: createIOShield(),
  };
}

export function createStudioAirCooler(part = null, boardPart = null) {
  const coolerAnchors = resolveCoolerAnchors(part);
  const boardAnchors = resolveBoardAnchors(boardPart);
  const [cpuX, , cpuZ] = boardAnchors.cpu;

  const root = new THREE.Group();
  const rails = boardAnchors.coolerMountZ.map((z) => {
    const rail = createDetailedMount(false, part) || new THREE.Group();
    rail.position.set(cpuX, boardAnchors.cpuTopY, z);
    const screws = [-27, 27].map((dx) => {
      const s = createM3Screw();
      s.position.set(dx, 7.35, 0);
      rail.add(s);
      return s;
    });
    rail.userData.screws = screws;
    rail.userData.screwBaseY = 7.35;
    return rail;
  });

  const towerGroup = new THREE.Group();
  const heatsink = createDetailedCooler(false, part);
  if (heatsink) towerGroup.add(heatsink);

  const peelFilm = createProtectiveFilm(48, 48);
  peelFilm.position.set(0, -0.4, 0);
  towerGroup.add(peelFilm);

  const mountScrews = [-44, 44].map((z) => {
    const s = createM3Screw();
    s.position.set(0, 12.35, z);
    towerGroup.add(s);
    return s;
  });

  let fans = [];
  let towerRotors = [];
  if (coolerAnchors.hasDetachableFans) {
    fans = [0, 1].map((idx) => createDetailedFan(idx, { splitRotor: true, part })).filter(Boolean);
  } else {
    towerRotors = createDetailedAirCoolerRotors(part);
    towerRotors.forEach((r) => towerGroup.add(r));
  }

  const [hx, hy, hz] = boardAnchors.powerPorts.cpuFanHeader;
  const relX = hx - cpuX;
  const relY = hy - boardAnchors.cpuTopY;
  const relZ = hz - cpuZ;
  const cableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(Math.min(58, Math.max(24, relX * 0.7)), 52, -48),
    new THREE.Vector3(relX, 34, relZ * 0.8),
    new THREE.Vector3(relX, 14, relZ),
    new THREE.Vector3(relX, relY + 2.0, relZ),
  ]);
  const braid = getBraidedSleeveBump(14, 2);
  const cableGeo = new THREE.TubeGeometry(cableCurve, 24, 1.15, 6, false);
  const fanCable = new THREE.Mesh(
    cableGeo,
    new THREE.MeshStandardMaterial({
      color: '#171a20',
      roughness: 0.78,
      ...(braid ? { bumpMap: braid, bumpScale: 0.16 } : {}),
    }),
  );
  fanCable.userData.totalIndices = cableGeo.index.count;
  const fanPlug = new THREE.Mesh(
    new THREE.BoxGeometry(10.5, 6.2, 4.2),
    new THREE.MeshStandardMaterial({ color: '#1b2028', roughness: 0.5 }),
  );
  towerGroup.add(fanCable, fanPlug);

  root.add(towerGroup);

  return {
    kind: 'air',
    anchors: coolerAnchors,
    root,
    rails,
    towerGroup,
    towerRotors,
    peelFilm,
    mountScrews,
    fans,
    fanCable,
    fanPlug,
    cableCurve,
  };
}

export function createStudioAioCooler(part = null, boardPart = null) {
  const effectivePart = part || { id: 'cooler-aio', category: 'cooler', specs: { type: 'aio' } };
  const coolerAnchors = resolveCoolerAnchors(effectivePart);
  const boardAnchors = resolveBoardAnchors(boardPart);
  const [cpuX, , cpuZ] = boardAnchors.cpu;

  // 1. AM5 standoffs + thumb-nuts aligned to board CPU mounting holes
  const standoffs = [
    [-27, -45],
    [27, -45],
    [-27, 45],
    [27, 45],
  ].map(([dx, dz]) => {
    const s = createStudioStandoff();
    s.position.set(cpuX + dx, 2.35, cpuZ + dz);
    return s;
  });

  // 2. Real KTX2 AIO Pump Block
  const pumpGroup = new THREE.Group();
  const realPump = createDetailedAioPump(effectivePart);
  const outerRingMat =
    realPump?.rgbMat ||
    new THREE.MeshBasicMaterial({ color: '#18e8ff', transparent: true, opacity: 0 });
  const innerRingMat = new THREE.MeshBasicMaterial({
    color: '#c23cff',
    transparent: true,
    opacity: 0,
  });
  const pumpRotor = realPump?.rotor || null;
  if (realPump?.group) {
    pumpGroup.add(realPump.group);
  }

  const thumbNuts = [
    [-27, -45],
    [27, -45],
    [-27, 45],
    [27, 45],
  ].map(([dx, dz]) => {
    const nut = createThumbscrew();
    nut.scale.setScalar(0.68);
    nut.position.set(dx, 2.25, dz);
    pumpGroup.add(nut);
    return nut;
  });

  const peelFilm = createProtectiveFilm(50, 50);
  peelFilm.position.set(0, -0.3, 0);
  pumpGroup.add(peelFilm);

  // 3. Real KTX2 AIO Radiator + 2x/3x 120mm Fans
  const realRad = createDetailedAioRadiator(effectivePart);
  const radiatorGroup = realRad?.group || new THREE.Group();
  const radFans = realRad?.radFans || [];

  // 4. Dynamic braided coolant tubes bridging the SKU's real pump ports & radiator barbs
  const tubesGroup = new THREE.Group();
  const tubeBraid = getBraidedSleeveBump(24, 4);
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: '#191d24',
    roughness: 0.82,
    metalness: 0.06,
    ...(tubeBraid ? { bumpMap: tubeBraid, bumpScale: 0.28 } : {}),
  });
  const tubeMeshes = [0, 1].map(() => {
    const m = new THREE.Mesh(new THREE.BufferGeometry(), sleeveMat);
    m.castShadow = true;
    tubesGroup.add(m);
    return m;
  });
  let lastTubeSig = '';

  function updateTubes(pumpPosInChassis, radPosInChassis, visible) {
    tubesGroup.visible = visible;
    if (!visible) return;
    const sig = [...pumpPosInChassis, ...radPosInChassis].map((v) => v.toFixed(1)).join(',');
    if (sig === lastTubeSig) return;
    lastTubeSig = sig;
    const pPorts = coolerAnchors.pumpPorts;
    const rPorts = coolerAnchors.radiatorPorts;
    [0, 1].forEach((idx) => {
      const pp = pPorts[idx] || [48, 42, idx === 0 ? 6 : -14];
      const rp = rPorts[idx] || [160, idx === 0 ? -12 : 12, 18];
      const start = new THREE.Vector3(
        pumpPosInChassis[0] + pp[0],
        pumpPosInChassis[1] + pp[1],
        pumpPosInChassis[2] + pp[2],
      );
      const end = new THREE.Vector3(
        radPosInChassis[0] + rp[0],
        radPosInChassis[1] + rp[1],
        radPosInChassis[2] + rp[2],
      );
      const mid1 = new THREE.Vector3(
        start.x + 34,
        start.y + 48 + idx * 10,
        start.z * 0.65 + end.z * 0.35,
      );
      const mid2 = new THREE.Vector3(
        end.x - 30,
        end.y + 32 + idx * 8,
        start.z * 0.25 + end.z * 0.75 + 22,
      );
      const curve = new THREE.CatmullRomCurve3([start, mid1, mid2, end]);
      tubeMeshes[idx].geometry.dispose();
      tubeMeshes[idx].geometry = new THREE.TubeGeometry(curve, 36, 5.4, 10, false);
    });
  }

  // 5. Dynamic braided AIO_PUMP + Radiator CPU_FAN PWM leads
  const aioCablesGroup = new THREE.Group();
  const cableBraid = getBraidedSleeveBump(14, 2);
  const aioCableMat = new THREE.MeshStandardMaterial({
    color: '#161920',
    roughness: 0.78,
    ...(cableBraid ? { bumpMap: cableBraid, bumpScale: 0.16 } : {}),
  });
  const aioPlugMat = new THREE.MeshStandardMaterial({ color: '#1b2028', roughness: 0.5 });

  const [apx, apy, apz] = boardAnchors.powerPorts.aioPumpHeader;
  const pumpCableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(cpuX + 17, 22, cpuZ - 30),
    new THREE.Vector3((cpuX + apx) * 0.5 + 8, 20, (cpuZ + apz) * 0.5 - 12),
    new THREE.Vector3(apx, 18, apz),
    new THREE.Vector3(apx, apy + 1.5, apz),
  ]);
  const pumpCableGeo = new THREE.TubeGeometry(pumpCableCurve, 24, 1.1, 6, false);
  const pumpCableMesh = new THREE.Mesh(pumpCableGeo, aioCableMat);
  pumpCableMesh.userData.totalIndices = pumpCableGeo.index.count;
  const pumpCablePlug = new THREE.Mesh(new THREE.BoxGeometry(10.5, 6.0, 4.2), aioPlugMat);

  const [cfx, cfy, cfz] = boardAnchors.powerPorts.cpuFanHeader;
  const radFanCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(cfx + 10, -10, cfz - 18),
    new THREE.Vector3(cfx + 6, 16, cfz - 14),
    new THREE.Vector3(cfx, 18, cfz),
    new THREE.Vector3(cfx, cfy + 1.5, cfz),
  ]);
  const radFanGeo = new THREE.TubeGeometry(radFanCurve, 24, 1.15, 6, false);
  const radFanMesh = new THREE.Mesh(radFanGeo, aioCableMat);
  radFanMesh.userData.totalIndices = radFanGeo.index.count;
  const radFanPlug = new THREE.Mesh(new THREE.BoxGeometry(10.5, 6.0, 4.2), aioPlugMat);

  aioCablesGroup.add(pumpCableMesh, pumpCablePlug, radFanMesh, radFanPlug);

  function updateAioCables(progress) {
    const p = THREE.MathUtils.clamp(progress, 0, 1);
    aioCablesGroup.visible = p > 0.01;
    if (!aioCablesGroup.visible) return;
    const pairs = [
      [pumpCableMesh, pumpCablePlug, pumpCableCurve],
      [radFanMesh, radFanPlug, radFanCurve],
    ];
    for (const [mesh, plug, curve] of pairs) {
      const count = Math.floor((p * mesh.userData.totalIndices) / 3) * 3;
      mesh.geometry.setDrawRange(0, count);
      plug.visible = p > 0.04;
      plug.position.copy(curve.getPointAt(Math.max(0.02, p)));
    }
  }

  return {
    kind: 'aio',
    anchors: coolerAnchors,
    standoffs,
    pumpGroup,
    pumpRotor,
    thumbNuts,
    peelFilm,
    outerRingMat,
    innerRingMat,
    radiatorGroup,
    radFans,
    tubesGroup,
    updateTubes,
    aioCablesGroup,
    updateAioCables,
  };
}

export function createStudioGpu(part = null, boardPart = null) {
  const effective = {
    id: 'gpu-dual',
    category: 'gpu',
    ...part,
  };
  const boardAnchors = resolveBoardAnchors(boardPart);
  const gpuAnchors = resolveGpuAnchors(effective, boardAnchors);
  const body = createDetailedStock({ ...effective, excludeBlades: true });
  const rotors = createDetailedGpuRotors(effective) || [];
  for (const r of rotors) body.add(r);
  return { body, rotors, powerPort: [...gpuAnchors.power12vhpwr], anchors: gpuAnchors };
}

export const createCPU = (part = null) => createDetailedCPU(part);
export const createMemory = (part = null) => createDetailedMemory(part);
export const createStockModel = (part) => createDetailedStock(part);
export { createDetailedAioPreview };
