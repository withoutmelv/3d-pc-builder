import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createAdaptiveQuality, renderPixelRatio } from './render-quality.js';
import {
  MODULE_DEFS,
  CATEGORY_MODULE,
  clamp,
  lerp,
  lerpVec3,
  createStudioDirector,
  sampleUnboxPhases,
  sampleBoardPhases,
  sampleCpuPhases,
  sampleMemoryPhases,
  sampleStoragePhases,
  sampleCoolerPhases,
  samplePsuPhases,
  sampleGpuPhases,
  sampleCablesPhases,
  sampleEnclosurePhases,
  samplePowerPhases,
} from './studio-timeline.js';
import {
  createM3Screw,
  createThumbscrew,
  createStudioStandoff,
  createStudioCase,
  createStudioBoard,
  createStudioAirCooler,
  createStudioAioCooler,
  createStudioGpu,
  createCPU,
  createMemory,
  createStockModel,
  createPasteTube,
} from './studio-models.js';
import {
  createStudioEnvironment,
  createKraftKitBox,
  createCombedSleevedCables,
  createStudioRgbAndFans,
} from './studio-props.js';
import { compatibilityChecks } from '../../../shared/compatibility.js';
import {
  ATX_SCREW_COORDS,
  resolveBoardAnchors,
  resolveCaseAnchors,
  resolveCoolerAnchors,
  resolveGpuAnchors,
  resolveMemoryAnchors,
  resolvePsuMount,
} from './hardware-anchors.js';

function disposeObjectResources(root) {
  if (!root) return;
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  root.traverse((obj) => {
    if (obj.geometry) geometries.add(obj.geometry);
    if (!obj.material) return;
    for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (!mat) continue;
      materials.add(mat);
      for (const val of Object.values(mat)) {
        if (val?.isTexture) textures.add(val);
      }
    }
  });
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  textures.forEach((t) => t.dispose());
}

export function createStudioStage(
  element,
  { onStateChange, audio, assetRenderer, initialParts = {} } = {},
) {
  const scene = new THREE.Scene();
  const renderer = assetRenderer || new THREE.WebGLRenderer({ antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.domElement.style.touchAction = 'none';
  element.appendChild(renderer.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envTarget = pmrem.fromScene(roomEnv, 0.04);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = 0.55;
  roomEnv.dispose();
  pmrem.dispose();

  const studioEnv = createStudioEnvironment(scene);
  const kitBox = createKraftKitBox();
  kitBox.root.rotation.y = -0.32;
  scene.add(kitBox.root);

  const camera = new THREE.PerspectiveCamera(38, 1, 4, 12000);
  camera.position.set(520, 400, 790);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 110;
  controls.maxDistance = 2500;
  controls.maxPolarAngle = Math.PI * 0.502;
  controls.target.set(0, 175, 0);

  let cameraFollow = true;
  let userOrbiting = false;
  let cameraBlend = 1;

  controls.addEventListener('start', () => {
    userOrbiting = true;
    emitState(true);
  });

  // Live anchor state driven by whichever SKUs are currently equipped
  const activeParts = { ...initialParts };
  let activeCaseAnchors = resolveCaseAnchors(activeParts.case);
  let activeBoardAnchors = resolveBoardAnchors(activeParts.motherboard);
  let activeCoolerAnchors = resolveCoolerAnchors(activeParts.cooler);
  let activeGpuAnchors = resolveGpuAnchors(activeParts.gpu, activeBoardAnchors);
  let activeMemoryAnchors = resolveMemoryAnchors(activeParts.memory);
  let activePsuMount = resolvePsuMount(activeParts.psu, activeCaseAnchors);

  const director = createStudioDirector({
    initialWorkflow: 'bench',
    isAio: activeCoolerAnchors.type === 'aio',
  });

  // Upright PC Chassis Rig positioned so active case feet rest flush at world y=0
  const pcRig = new THREE.Group();
  pcRig.position.set(...activeCaseAnchors.rigPosition);
  pcRig.rotation.x = Math.PI / 2;
  scene.add(pcRig);

  const chassisHolder = new THREE.Group();
  pcRig.add(chassisHolder);

  let caseBundle = createStudioCase(activeParts.case);
  chassisHolder.add(caseBundle.chassis);

  const panelHolder = new THREE.Group();
  chassisHolder.add(panelHolder);
  panelHolder.add(caseBundle.panel);

  // Two rear knurled thumbscrews on the tempered glass side panel rear frame
  const glassThumbscrews = [-212, 104].map((z) => {
    const pivot = new THREE.Group();
    pivot.rotation.z = Math.PI / 2;
    const screw = createThumbscrew();
    pivot.add(screw);
    pivot.userData = { targetZ: z, screw };
    chassisHolder.add(pivot);
    return pivot;
  });

  const standoffs = ATX_SCREW_COORDS.map(() => {
    const s = createStudioStandoff();
    chassisHolder.add(s);
    return s;
  });

  caseBundle.slotCovers.forEach((c) => chassisHolder.add(c));
  caseBundle.slotCoverScrews.forEach((s) => {
    chassisHolder.add(s);
  });

  // Board root lives in world space so it transitions seamlessly from flat Studio Bench Mat to Upright Case!
  const boardRoot = new THREE.Group();
  scene.add(boardRoot);

  let boardBundle = createStudioBoard(activeParts.motherboard);
  boardRoot.add(boardBundle.group);
  boardBundle.stockBrackets.forEach((b) => boardRoot.add(b));
  boardRoot.add(boardBundle.m2Armor, boardBundle.qLatch);
  chassisHolder.add(boardBundle.ioShield);

  const boardScrews = ATX_SCREW_COORDS.map(() => {
    const s = createM3Screw();
    boardRoot.add(s);
    return s;
  });

  // CPU
  const cpuHolder = new THREE.Group();
  boardRoot.add(cpuHolder);
  let cpuMesh = createCPU(activeParts.cpu);
  cpuHolder.add(cpuMesh);

  // Thermal paste syringe & bead (nozzle tip is at local y = -12)
  const pasteSyringe = createPasteTube();
  boardRoot.add(pasteSyringe);
  const pasteBead = new THREE.Mesh(
    new THREE.SphereGeometry(5.2, 20, 14),
    new THREE.MeshStandardMaterial({ color: '#aeb3ba', roughness: 0.45, metalness: 0.18 }),
  );
  pasteBead.position.set(
    activeBoardAnchors.cpu[0],
    activeBoardAnchors.cpuTopY + 0.19,
    activeBoardAnchors.cpu[2],
  );
  boardRoot.add(pasteBead);

  // Air & AIO cooler assemblies (only build active cooler on demand so dynamic loading never requires unused SKUs!)
  let airCooler = null;
  let aioCooler = null;

  function mountAirCooler(part, boardPart) {
    if (airCooler) {
      boardRoot.remove(airCooler.root);
      airCooler.rails.forEach((r) => boardRoot.remove(r));
      disposeObjectResources(airCooler.root);
      airCooler.rails.forEach(disposeObjectResources);
      airCooler = null;
    }
    airCooler = createStudioAirCooler(part, boardPart);
    airCooler.rails.forEach((r) => boardRoot.add(r));
    boardRoot.add(airCooler.root);
    airCooler.fans.forEach((f) => airCooler.towerGroup.add(f));
  }

  function mountAioCooler(part, boardPart) {
    if (aioCooler) {
      aioCooler.standoffs.forEach((s) => {
        boardRoot.remove(s);
        disposeObjectResources(s);
      });
      boardRoot.remove(aioCooler.pumpGroup, aioCooler.aioCablesGroup);
      chassisHolder.remove(aioCooler.radiatorGroup, aioCooler.tubesGroup);
      disposeObjectResources(aioCooler.pumpGroup);
      disposeObjectResources(aioCooler.aioCablesGroup);
      disposeObjectResources(aioCooler.radiatorGroup);
      disposeObjectResources(aioCooler.tubesGroup);
      aioCooler = null;
    }
    aioCooler = createStudioAioCooler(part, boardPart);
    aioCooler.standoffs.forEach((s) => boardRoot.add(s));
    boardRoot.add(aioCooler.pumpGroup, aioCooler.aioCablesGroup);
    chassisHolder.add(aioCooler.radiatorGroup, aioCooler.tubesGroup);
  }

  if (activeCoolerAnchors.type === 'aio') {
    mountAioCooler(activeParts.cooler, activeParts.motherboard);
  } else {
    mountAirCooler(activeParts.cooler, activeParts.motherboard);
  }

  // Up to 4 DIMM slot holders (2 active on Mini-ITX, 4 on ATX/mATX)
  const ramHolders = [0, 1, 2, 3].map(() => {
    const h = new THREE.Group();
    boardRoot.add(h);
    return h;
  });
  let ramMeshes = ramHolders.map((h) => {
    const m = createMemory(activeParts.memory);
    h.add(m);
    return m;
  });
  function computeActiveRamSlots(memPart, boardAnchors) {
    const slotCount = boardAnchors.dimmX.length;
    if (slotCount <= 2) return [0, 1];
    return memPart?.specs?.sticks === 4 ? [0, 1, 2, 3] : [1, 3];
  }
  let ramStickSlots = computeActiveRamSlots(activeParts.memory, activeBoardAnchors);
  let ramHasRgb = activeMemoryAnchors.hasRgb;

  // M.2 Storage with gold-contact pivot at +X mouth
  const ssdPivot = new THREE.Group();
  boardRoot.add(ssdPivot);
  let ssdMesh = createStockModel(
    activeParts.storage || { id: 'ssd-1', category: 'storage', color: '#3e464d', specs: {} },
  );
  ssdMesh.position.set(-40, 0, 0);
  ssdPivot.add(ssdMesh);

  // GPU + knurled bracket thumbscrews
  const gpuHolder = new THREE.Group();
  const gpuVisualWrap = new THREE.Group();
  gpuVisualWrap.rotation.x = Math.PI / 2;
  gpuVisualWrap.position.y = activeGpuAnchors.visualWrapY;
  gpuHolder.add(gpuVisualWrap);
  boardRoot.add(gpuHolder);
  let gpuBundle = createStudioGpu(activeParts.gpu, activeParts.motherboard);
  gpuVisualWrap.add(gpuBundle.body);

  const gpuThumbscrews = [0, 1].map(() => {
    const s = createThumbscrew();
    boardRoot.add(s);
    return s;
  });

  // PSU + 4 rear hex screws
  const psuHolder = new THREE.Group();
  chassisHolder.add(psuHolder);
  let psuMesh = createStockModel(
    activeParts.psu || {
      id: 'psu-750',
      category: 'psu',
      color: '#282d34',
      specs: { wattage: 1000 },
      dimensions: [150, 86, 180],
    },
  );
  psuHolder.add(psuMesh);

  const psuScrews = [0, 1, 2, 3].map((i) => {
    const [y, z] = activeCaseAnchors.psuScrewCoords[i] || [50, 143];
    const pivot = new THREE.Group();
    pivot.rotation.z = Math.PI / 2;
    const screw = createM3Screw();
    pivot.add(screw);
    pivot.position.set(activeCaseAnchors.psuRearX, y, z);
    pivot.userData.screw = screw;
    chassisHolder.add(pivot);
    return pivot;
  });

  // Combed sleeved cables & ARGB + spinning case fans
  const combedCables = createCombedSleevedCables(boardRoot, activeBoardAnchors);
  combedCables.setGpuPort(gpuBundle.powerPort);

  const rgbSystem = createStudioRgbAndFans({
    chassis: chassisHolder,
    boardGroup: boardRoot,
    ramHolders,
    casePart: activeParts.case,
    boardPart: activeParts.motherboard,
    ramHeightMm: activeMemoryAnchors.heightMm,
  });

  // Interactive Studio Tray (displays uninstalled components around the stage so user can click ANY part directly in 3D!)
  const trayGroup = new THREE.Group();
  scene.add(trayGroup);
  const trayItems = {};

  function rebuildTrayProxies(partsMap = {}) {
    for (const key of Object.keys(trayItems)) {
      trayGroup.remove(trayItems[key]);
      disposeObjectResources(trayItems[key]);
      delete trayItems[key];
    }
    const isAio = resolveCoolerAnchors(partsMap.cooler).type === 'aio';
    const defs = [
      {
        id: 'cpu',
        pos: [-645, 14, -45],
        rot: [0, 0.15, 0],
        scale: 1.2,
        build: () => createCPU(partsMap.cpu),
      },
      {
        id: 'memory',
        pos: [-655, 8, 95],
        rot: [0, 0, Math.PI / 2],
        scale: 1.0,
        build: () => {
          const g = new THREE.Group();
          const count = partsMap.memory?.specs?.sticks === 4 ? 4 : 2;
          for (let i = 0; i < count; i++) {
            const m = createMemory(partsMap.memory);
            m.position.x = (i - (count - 1) / 2) * 14;
            g.add(m);
          }
          return g;
        },
      },
      {
        id: 'storage',
        pos: [-645, 10, 225],
        rot: [0, 0.12, 0],
        scale: 1.15,
        build: () =>
          createStockModel(
            partsMap.storage || { id: 'ssd-1', category: 'storage', color: '#3e464d', specs: {} },
          ),
      },
      {
        id: 'cooler',
        pos: [-435, 12, -195],
        rot: [0, -0.25, 0],
        scale: isAio ? 0.78 : 0.88,
        build: () =>
          isAio
            ? createStockModel(partsMap.cooler)
            : createStockModel(
                partsMap.cooler || { id: 'cooler-air', category: 'cooler', specs: { type: 'air' } },
              ),
      },
      {
        id: 'gpu',
        pos: [435, 12, 85],
        rot: [0, -0.35, 0],
        scale: 0.9,
        build: () => createStudioGpu(partsMap.gpu, partsMap.motherboard).body,
      },
      {
        id: 'psu',
        pos: [435, 6, -155],
        rot: [0, -0.45, 0],
        scale: 0.92,
        build: () =>
          createStockModel(
            partsMap.psu || {
              id: 'psu-750',
              category: 'psu',
              color: '#282d34',
              specs: { wattage: 1000 },
              dimensions: [150, 86, 180],
            },
          ),
      },
    ];

    for (const d of defs) {
      const wrap = new THREE.Group();
      const mesh = d.build();
      if (!mesh) continue;
      mesh.scale.setScalar(d.scale);
      const box = new THREE.Box3().setFromObject(mesh);
      if (!box.isEmpty()) mesh.position.y -= box.min.y;
      wrap.add(mesh);
      wrap.userData = { basePos: d.pos, baseRot: d.rot, moduleId: d.id };
      trayGroup.add(wrap);
      trayItems[d.id] = wrap;
    }
  }
  rebuildTrayProxies(activeParts);

  // Hardware hot-swap & live compatibility tracking
  const appliedIds = Object.fromEntries(
    Object.entries(activeParts)
      .filter(([, p]) => p?.id)
      .map(([cat, p]) => [cat, p.id]),
  );
  let activeConflicts = new Set(
    compatibilityChecks(activeParts)
      .filter((c) => c.status === 'conflict')
      .map((c) => c.code),
  );
  function updateParts(partsMap = {}) {
    let changedCategory = null;
    const hadParts = Object.keys(appliedIds).length > 0;
    let boardChanged = false;
    let caseChanged = false;

    for (const [cat, part] of Object.entries(partsMap)) {
      if (part) activeParts[cat] = part;
    }
    activeConflicts = new Set(
      compatibilityChecks(activeParts)
        .filter((c) => c.status === 'conflict')
        .map((c) => c.code),
    );

    for (const [cat, part] of Object.entries(partsMap)) {
      if (!part || appliedIds[cat] === part.id) continue;
      if (hadParts) changedCategory = cat;
      appliedIds[cat] = part.id;

      if (cat === 'case') {
        caseChanged = true;
        activeCaseAnchors = resolveCaseAnchors(part);
        activePsuMount = resolvePsuMount(activeParts.psu, activeCaseAnchors);

        chassisHolder.remove(caseBundle.chassis);
        panelHolder.remove(caseBundle.panel);
        caseBundle.slotCovers.forEach((c) => chassisHolder.remove(c));
        caseBundle.slotCoverScrews.forEach((s) => chassisHolder.remove(s));
        disposeObjectResources(caseBundle.chassis);
        disposeObjectResources(caseBundle.panel);
        caseBundle.slotCovers.forEach(disposeObjectResources);
        caseBundle.slotCoverScrews.forEach(disposeObjectResources);

        caseBundle = createStudioCase(part);
        chassisHolder.add(caseBundle.chassis);
        panelHolder.add(caseBundle.panel);
        caseBundle.slotCovers.forEach((c) => chassisHolder.add(c));
        caseBundle.slotCoverScrews.forEach((s) => chassisHolder.add(s));
        rgbSystem.setCasePart(part);
      } else if (cat === 'motherboard') {
        boardChanged = true;
        activeBoardAnchors = resolveBoardAnchors(part);
        activeGpuAnchors = resolveGpuAnchors(activeParts.gpu, activeBoardAnchors);

        boardRoot.remove(boardBundle.group, boardBundle.m2Armor, boardBundle.qLatch);
        boardBundle.stockBrackets.forEach((b) => boardRoot.remove(b));
        chassisHolder.remove(boardBundle.ioShield);
        disposeObjectResources(boardBundle.group);
        disposeObjectResources(boardBundle.m2Armor);
        disposeObjectResources(boardBundle.qLatch);
        disposeObjectResources(boardBundle.ioShield);
        boardBundle.stockBrackets.forEach(disposeObjectResources);

        boardBundle = createStudioBoard(part);
        boardRoot.add(boardBundle.group, boardBundle.m2Armor, boardBundle.qLatch);
        boardBundle.stockBrackets.forEach((b) => boardRoot.add(b));
        chassisHolder.add(boardBundle.ioShield);

        pasteBead.position.set(
          activeBoardAnchors.cpu[0],
          activeBoardAnchors.cpuTopY + 0.19,
          activeBoardAnchors.cpu[2],
        );
        ramStickSlots = computeActiveRamSlots(activeParts.memory, activeBoardAnchors);
        combedCables.setBoardAnchors(activeBoardAnchors);
        combedCables.setGpuPort(activeGpuAnchors.power12vhpwr);
        rgbSystem.setBoardAnchors(activeBoardAnchors);
        gpuVisualWrap.position.y = activeGpuAnchors.visualWrapY;
      } else if (cat === 'cpu') {
        cpuHolder.remove(cpuMesh);
        disposeObjectResources(cpuMesh);
        cpuMesh = createCPU(part);
        cpuHolder.add(cpuMesh);
      } else if (cat === 'cooler') {
        activeCoolerAnchors = resolveCoolerAnchors(part);
        const isAio = activeCoolerAnchors.type === 'aio';
        director.setAioMode(isAio);
        if (isAio) {
          mountAioCooler(part, activeParts.motherboard);
        } else {
          mountAirCooler(part, activeParts.motherboard);
        }
      } else if (cat === 'memory') {
        activeMemoryAnchors = resolveMemoryAnchors(part);
        ramMeshes.forEach((m, i) => {
          ramHolders[i].remove(m);
          disposeObjectResources(m);
        });
        ramMeshes = ramHolders.map((h) => {
          const m = createMemory(part);
          h.add(m);
          return m;
        });
        ramStickSlots = computeActiveRamSlots(part, activeBoardAnchors);
        ramHasRgb = activeMemoryAnchors.hasRgb;
        rgbSystem.setRamHeight(activeMemoryAnchors.heightMm);
      } else if (cat === 'storage') {
        ssdPivot.remove(ssdMesh);
        disposeObjectResources(ssdMesh);
        ssdMesh = createStockModel(part);
        ssdMesh.position.set(-40, 0, 0);
        ssdPivot.add(ssdMesh);
      } else if (cat === 'gpu') {
        gpuVisualWrap.remove(gpuBundle.body);
        disposeObjectResources(gpuBundle.body);
        gpuBundle = createStudioGpu(part, activeParts.motherboard);
        activeGpuAnchors = gpuBundle.anchors;
        gpuVisualWrap.position.y = activeGpuAnchors.visualWrapY;
        gpuVisualWrap.add(gpuBundle.body);
        combedCables.setGpuPort(gpuBundle.powerPort);
      } else if (cat === 'psu') {
        activePsuMount = resolvePsuMount(part, activeCaseAnchors);
        psuHolder.remove(psuMesh);
        disposeObjectResources(psuMesh);
        psuMesh = createStockModel(part);
        psuHolder.add(psuMesh);
      }
    }

    // Re-sync cooler mount rails/cables when motherboard CPU socket coordinates changed
    if (boardChanged) {
      if (activeCoolerAnchors.type === 'aio') {
        mountAioCooler(activeParts.cooler, activeParts.motherboard);
      } else {
        mountAirCooler(activeParts.cooler, activeParts.motherboard);
      }
    }
    if (caseChanged) {
      pcRig.position.set(...activeCaseAnchors.rigPosition);
    }

    rebuildTrayProxies(activeParts);
    return changedCategory;
  }

  // Dynamic local-to-world camera framing for every module (adapts to Bench vs In-Case & active anchors!)
  function computeDesiredCamera(modId, prog, clock) {
    const rigY = activeCaseAnchors.rigPosition[1];
    if (prog.unbox < 0.45 || modId === 'unbox') {
      if (prog.unbox < 0.5) {
        return { camera: [520, 400, 790], target: [0, 175, 0], fov: 39 };
      }
      const inBench = prog.board < 0.2;
      return inBench
        ? { camera: [-90, 560, 1180], target: [-150, 195, 10], fov: 40 }
        : { camera: [60, 390, 1160], target: [0, rigY, -20], fov: 40 };
    }

    boardRoot.updateMatrixWorld(true);
    const onBench = prog.board < 0.5;
    const toWorld = (lx, ly, lz) => boardRoot.localToWorld(new THREE.Vector3(lx, ly, lz));
    const [cpuX, , cpuZ] = activeBoardAnchors.cpu;
    const dimmMidX =
      (activeBoardAnchors.dimmX[0] +
        activeBoardAnchors.dimmX[activeBoardAnchors.dimmX.length - 1]) /
      2;

    if (modId === 'board') {
      return { camera: [185, 380, 690], target: [-120, rigY + 25, -10], fov: 39 };
    }
    if (modId === 'cpu') {
      const tgt = toWorld(cpuX, 8, cpuZ);
      const cam = onBench
        ? toWorld(cpuX + 88, 215, cpuZ + 154)
        : toWorld(cpuX + 131, 255, cpuZ - 43);
      return { camera: [cam.x, Math.max(80, cam.y), cam.z], target: tgt.toArray(), fov: 34 };
    }
    if (modId === 'memory') {
      const tgt = toWorld(dimmMidX, 22, activeBoardAnchors.dimmZ + 12);
      const cam = onBench
        ? toWorld(dimmMidX + 135, 215, activeBoardAnchors.dimmZ + 160)
        : toWorld(dimmMidX + 155, 255, activeBoardAnchors.dimmZ - 15);
      return { camera: [cam.x, Math.max(80, cam.y), cam.z], target: tgt.toArray(), fov: 34 };
    }
    if (modId === 'storage') {
      const [m2x, , m2z] = activeBoardAnchors.m2CoverOrigin;
      const tgt = toWorld(m2x, 6, m2z);
      const cam = onBench ? toWorld(m2x + 88, 195, m2z + 138) : toWorld(m2x + 148, 245, m2z - 10);
      return { camera: [cam.x, Math.max(80, cam.y), cam.z], target: tgt.toArray(), fov: 33 };
    }
    if (modId === 'cooler') {
      if (
        (director.isAio && prog.cooler > 0.2 && prog.cooler < 0.46) ||
        (!director.isAio && prog.cooler > 0.01 && prog.cooler < 0.19)
      ) {
        return { camera: [285, rigY + 118, 610], target: [-15, rigY + 128, -45], fov: 38 };
      }
      const tgt = toWorld(cpuX + 5, 42, cpuZ + 10);
      const cam = onBench
        ? toWorld(cpuX + 188, 275, cpuZ + 217)
        : toWorld(cpuX + 238, 335, cpuZ - 33);
      return { camera: [cam.x, Math.max(90, cam.y), cam.z], target: tgt.toArray(), fov: 36 };
    }
    if (modId === 'psu') {
      return { camera: [-445, 225, 515], target: [-145, 88, -65], fov: 38 };
    }
    if (modId === 'gpu') {
      return { camera: [215, rigY + 18, 435], target: [-58, rigY + 15, -12], fov: 38 };
    }
    if (modId === 'cables') {
      return { camera: [185, rigY + 58, 435], target: [-22, rigY + 55, -32], fov: 37 };
    }
    if (modId === 'enclosure') {
      if (prog.enclosure > 0.92 && prog.power > 0.5) {
        const sway = Math.sin(clock * 0.45) * 44;
        const lift = Math.cos(clock * 0.32) * 12;
        return { camera: [415 + sway, rigY + 31 + lift, 715], target: [0, rigY + 3, -6], fov: 38 };
      }
      return { camera: [365, rigY + 78, 710], target: [0, rigY + 13, 5], fov: 39 };
    }
    if (modId === 'power') {
      if (prog.power > 0.01 && prog.power < 0.38) {
        const [pbx, pby, pbz] = activeCaseAnchors.powerButton;
        const btnWorld = [pbx, rigY - pbz, activeCaseAnchors.rigPosition[2] + pby];
        return {
          camera: [btnWorld[0] + 53, btnWorld[1] + 80, btnWorld[2] + 105],
          target: btnWorld,
          fov: 30,
        };
      }
      const sway = prog.power > 0.8 ? Math.sin(clock * 0.45) * 44 : 0;
      const lift = prog.power > 0.8 ? Math.cos(clock * 0.32) * 12 : 0;
      return { camera: [415 + sway, rigY + 31 + lift, 715], target: [0, rigY + 3, -6], fov: 38 };
    }
    return { camera: [390, rigY + 38, 735], target: [0, rigY + 3, -6], fov: 38 };
  }

  let liveClock = 0;

  function applyScene(prog, delta) {
    const isAio = director.isAio;
    const unbox = sampleUnboxPhases(prog.unbox);

    // 0: Shipping kit box & stage reveal
    kitBox.setState(unbox.flapOpen, unbox.boxVanish);
    const unpacked = prog.unbox >= 0.4;

    const [rigX, rigY, rigZ] = activeCaseAnchors.rigPosition;
    pcRig.visible = unpacked;
    if (unpacked) {
      const s = lerp(0.38, 1, clamp(unbox.stageSpread, 0, 1.06));
      pcRig.scale.setScalar(s);
      pcRig.position.set(
        rigX,
        lerp(165, rigY, unbox.stageSpread),
        lerp(0, rigZ, unbox.stageSpread),
      );
    }

    // Interactive Studio Tray proxies (each visible while unpacked AND its module progress === 0)
    trayGroup.visible = unpacked;
    if (unpacked) {
      for (const [id, wrap] of Object.entries(trayItems)) {
        const modP = prog[id] ?? 0;
        wrap.visible = modP < 0.02;
        if (wrap.visible) {
          const { basePos, baseRot } = wrap.userData;
          const pos = lerpVec3([0, 140, 0], basePos, clamp(unbox.stageSpread, 0, 1.05));
          wrap.position.set(pos[0], pos[1], pos[2]);
          wrap.rotation.set(...baseRot);
          wrap.scale.setScalar(clamp(unbox.stageSpread, 0.01, 1));
        }
      }
    }

    // 1: Board Bench-to-Case Continuous Trajectory aligned to active Case MOTHERBOARD anchor
    const boardPh = sampleBoardPhases(prog.board);
    const [bInstX, bInstY, bInstZ] = activeCaseAnchors.boardInstalledWorld;
    boardRoot.visible = unpacked;
    if (unpacked) {
      const bf = boardPh.boardFlight;
      if (bf <= 0.001) {
        const bPos = lerpVec3([0, 120, 0], [-430, 2.5, 75], clamp(unbox.stageSpread, 0, 1.04));
        boardRoot.position.set(...bPos);
        boardRoot.rotation.set(0, 0, 0);
      } else if (bf < 0.48) {
        const u = bf / 0.48;
        const smooth = u * u * (3 - 2 * u);
        boardRoot.position.set(
          lerp(-430, bInstX, smooth),
          lerp(2.5, bInstY, smooth),
          lerp(75, 235, smooth),
        );
        boardRoot.rotation.set((Math.PI / 2) * smooth, 0, 0);
      } else {
        const u = (bf - 0.48) / 0.52;
        const smooth = 1 - (1 - u) ** 3;
        boardRoot.position.set(bInstX, bInstY, lerp(235, bInstZ, smooth));
        boardRoot.rotation.set(Math.PI / 2, 0, 0);
      }
    }

    const activeScrews = activeBoardAnchors.screwCoords || ATX_SCREW_COORDS;
    standoffs.forEach((s, i) => {
      const coord = activeScrews[i];
      s.visible = Boolean(coord) && unpacked && boardPh.standoffsIn > 0.01;
      if (!coord) return;
      const [sx, sz] = coord;
      s.position.set(
        activeCaseAnchors.boardMount.x + sx,
        lerp(78, activeCaseAnchors.boardMount.y - 7.0, boardPh.standoffsIn),
        activeCaseAnchors.boardMount.z + sz,
      );
      s.rotation.y = (1 - boardPh.standoffsIn) * Math.PI * 4;
    });

    boardBundle.ioShield.visible = !boardBundle.integratedIO && boardPh.ioShieldIn > 0.01;
    boardBundle.ioShield.position.set(
      lerp(activeCaseAnchors.psuRearX + 46, activeCaseAnchors.psuRearX + 3, boardPh.ioShieldIn),
      42,
      -120,
    );

    boardScrews.forEach((screw, i) => {
      const coord = activeScrews[i];
      const sp = boardPh.screws[i] ?? 0;
      screw.visible = Boolean(coord) && sp > 0.01;
      if (!coord) return;
      const [sx, sz] = coord;
      screw.position.set(sx, lerp(38, 0.2, sp), sz);
      screw.rotation.y = sp * Math.PI * 6;
    });

    // 2: CPU Socket Ordered Mechanics
    const cpuPh = sampleCpuPhases(prog.cpu);
    const [cpuX, cpuY, cpuZ] = activeBoardAnchors.cpu;
    boardBundle.cover.visible = !boardBundle.isAm4;
    boardBundle.cover.position.set(...activeBoardAnchors.socketCoverPivot);
    boardBundle.cover.rotation.set(-1.85 * cpuPh.coverOpen, 0, 0);
    boardBundle.lever.position.set(...activeBoardAnchors.socketLeverPivot);
    boardBundle.lever.rotation.set(-1.12 * cpuPh.leverOpen, 0, 0);
    if (boardBundle.pnpCover) {
      const pop = cpuPh.pnpCoverPop;
      boardBundle.pnpCover.visible = !boardBundle.isAm4 && pop < 0.98;
      boardBundle.pnpCover.position.set(0, lerp(2.2, 54, pop), lerp(34, 48, pop));
      boardBundle.pnpCover.rotation.x = pop * 0.48;
    }

    cpuHolder.visible = prog.cpu > 0.01 && cpuPh.cpuSeat > 0.005;
    cpuHolder.position.set(cpuX, lerp(88, cpuY, cpuPh.cpuSeat), cpuZ);

    // 3: Memory aligned to active motherboard's real DIMM_01..0N (2-slot ITX or 4-slot ATX/mATX)
    const memPh = sampleMemoryPhases(prog.memory, ramStickSlots);
    boardBundle.latches.forEach((pair, slotIdx) => {
      const openAmt = memPh.latchOpen[slotIdx] ?? 0;
      pair.forEach((latch) => {
        latch.rotation.x = openAmt * 0.48;
      });
    });
    ramHolders.forEach((holder, slotIdx) => {
      const dimmX = activeBoardAnchors.dimmX[slotIdx];
      const activeSlot = dimmX !== undefined && ramStickSlots.includes(slotIdx);
      const slide = memPh.slotSlide[slotIdx] ?? 0;
      const press = memPh.slotPress[slotIdx] ?? 0;
      holder.visible = activeSlot && slide > 0.005;
      if (holder.visible) {
        const yGuide = lerp(112, 15, slide);
        const yFinal = lerp(yGuide, 7, press);
        holder.position.set(dimmX, yFinal, activeBoardAnchors.dimmZ);
      }
    });

    // 4: M.2 Storage (handles both boards with detachable M.2 armor and direct Q-Latch boards!)
    const stPh = sampleStoragePhases(prog.storage);
    const m2Armor = boardBundle.m2Armor;
    const [m2x, m2y, m2z] = activeBoardAnchors.m2CoverOrigin;
    m2Armor.visible = boardBundle.hasM2Cover && unpacked && stPh.armorRemoved < 0.96;
    if (boardBundle.hasM2Cover) {
      m2Armor.position.set(m2x, lerp(m2y, 54, stPh.armorRemoved), lerp(m2z, 28, stPh.armorRemoved));
      m2Armor.rotation.x = stPh.armorRemoved * 0.35;
      const leftBaseY = m2Armor.userData.screwLeftBaseY ?? 0.15;
      const rightBaseY = m2Armor.userData.screwRightBaseY ?? 0.15;
      m2Armor.userData.screwLeft.position.y = lerp(leftBaseY, leftBaseY + 8, stPh.armorScrewsLoose);
      m2Armor.userData.screwLeft.rotation.y = -stPh.armorScrewsLoose * Math.PI * 5;
      m2Armor.userData.screwRight.position.y = lerp(
        rightBaseY,
        rightBaseY + 8,
        stPh.armorScrewsLoose,
      );
      m2Armor.userData.screwRight.rotation.y = -stPh.armorScrewsLoose * Math.PI * 5;
      m2Armor.userData.peelFilm.visible = stPh.thermalFilmPeeled < 0.98 && stPh.armorRemoved > 0.12;
      m2Armor.userData.peelFilm.position.set(
        lerp(0, 42, stPh.thermalFilmPeeled),
        (m2Armor.userData.peelFilmBaseY ?? -3.5) - stPh.thermalFilmPeeled * 12,
        (m2Armor.userData.peelFilmBaseZ ?? 0) + stPh.thermalFilmPeeled * 18,
      );
    }

    const [mx, my, mz] = activeBoardAnchors.m2SlotMouth;
    ssdPivot.visible = stPh.ssdInsert > 0.01;
    if (ssdPivot.visible) {
      const tilt = (1 - stPh.ssdFlat) * 0.28;
      ssdPivot.position.set(lerp(mx - 34, mx, stPh.ssdInsert), lerp(14.5, my, stPh.ssdInsert), mz);
      ssdPivot.rotation.set(0, 0, -tilt);
    }
    boardBundle.qLatch.position.set(...activeBoardAnchors.m2QLatch);
    boardBundle.qLatch.rotation.y = lerp(-Math.PI / 2, 0, stPh.qLatchLock);

    // 5: Cooler (Air Tower or 240/360 AIO Liquid Cooler aligned to active CPU & Case Radiator anchor!)
    const coolPh = sampleCoolerPhases(prog.cooler, isAio);

    boardBundle.stockBrackets.forEach((bracket, idx) => {
      const rem = coolPh.stockBracketsRemoved;
      bracket.visible = unpacked && rem < 0.96;
      const baseZ = activeBoardAnchors.coolerMountZ[idx];
      bracket.position.set(cpuX, lerp(2.8, 46, rem), baseZ);
      const screwBase = bracket.userData?.screwBaseY ?? 6.95;
      const screwLift = clamp(rem * 2.2);
      bracket.userData?.screws?.forEach((s) => {
        s.position.y = lerp(screwBase, screwBase + 9, screwLift);
        s.rotation.y = -screwLift * Math.PI * 5;
      });
    });

    pasteSyringe.visible = coolPh.syringeIn > 0.01;
    if (pasteSyringe.visible) {
      pasteSyringe.rotation.set(0.2, 0, -0.16);
      pasteSyringe.position.set(
        lerp(cpuX + 15, cpuX + 1.9, coolPh.syringeIn),
        lerp(78, 20.5, coolPh.syringeIn),
        lerp(cpuZ - 16, cpuZ + 2.4, coolPh.syringeIn),
      );
    }
    const coolerSeated = isAio ? coolPh.pumpIn > 0.88 : coolPh.bareTowerIn > 0.88;
    pasteBead.visible = coolPh.pasteBead > 0.01 && !coolerSeated;
    const bScale = Math.max(0.001, coolPh.pasteBead);
    pasteBead.scale.set(bScale, bScale * 0.28, bScale);

    if (isAio && aioCooler) {
      if (airCooler) {
        airCooler.root.visible = false;
        airCooler.rails.forEach((r) => (r.visible = false));
      }

      aioCooler.standoffs.forEach((s, idx) => {
        s.visible = coolPh.mountHardwareIn > 0.01;
        const [dx, dz] = [
          [-27, -45],
          [27, -45],
          [-27, 45],
          [27, 45],
        ][idx];
        s.position.set(cpuX + dx, lerp(36, 2.35, coolPh.mountHardwareIn), cpuZ + dz);
        s.rotation.y = (1 - coolPh.mountHardwareIn) * Math.PI * 4;
      });

      aioCooler.radiatorGroup.visible = coolPh.radiatorIn > 0.01;
      const { x: rx, y: ry, z: rz } = activeCaseAnchors.aioRadiator;
      const radY = lerp(ry + 68, ry, coolPh.radiatorIn);
      const radZ = lerp(rz + 42, rz, coolPh.radiatorIn);
      aioCooler.radiatorGroup.position.set(rx, radY, radZ);

      const hoverFactor = coolPh.pumpHover * (1 - coolPh.pumpIn);
      aioCooler.pumpGroup.visible = coolPh.pumpHover > 0.01;
      const pumpX = lerp(cpuX, cpuX + 57, hoverFactor);
      const pumpY = lerp(
        lerp(148, 74, coolPh.pumpHover),
        activeBoardAnchors.cpuTopY,
        coolPh.pumpIn,
      );
      aioCooler.pumpGroup.position.set(pumpX, pumpY, cpuZ);
      aioCooler.pumpGroup.rotation.set(0, 0, 0.36 * hoverFactor);
      aioCooler.peelFilm.visible = coolPh.pumpHover > 0.01 && coolPh.filmPeel < 0.96;
      aioCooler.peelFilm.position.set(lerp(0, 44, coolPh.filmPeel), -0.3 - coolPh.filmPeel * 12, 0);

      aioCooler.thumbNuts.forEach((nut, idx) => {
        const np = coolPh.thumbNuts[idx];
        nut.visible = coolPh.pumpIn > 0.7 && np > 0.01;
        nut.position.y = lerp(24, 2.25, np);
        nut.rotation.y = np * Math.PI * 6;
      });

      aioCooler.updateAioCables(coolPh.aioCableIn);

      if (aioCooler.pumpGroup.visible && aioCooler.radiatorGroup.visible && prog.board > 0.9) {
        chassisHolder.updateMatrixWorld(true);
        const pumpWorld = boardRoot.localToWorld(new THREE.Vector3(pumpX, pumpY, cpuZ));
        const pumpInChassis = chassisHolder.worldToLocal(pumpWorld);
        aioCooler.updateTubes(pumpInChassis.toArray(), [rx, radY, radZ], true);
      } else {
        aioCooler.updateTubes([0, 0, 0], [0, 0, 0], false);
      }
    } else if (airCooler) {
      if (aioCooler) {
        aioCooler.pumpGroup.visible = false;
        aioCooler.radiatorGroup.visible = false;
        aioCooler.tubesGroup.visible = false;
        aioCooler.aioCablesGroup.visible = false;
        aioCooler.standoffs.forEach((s) => (s.visible = false));
      }

      airCooler.rails.forEach((r, idx) => {
        r.visible = coolPh.mountHardwareIn > 0.01;
        r.position.set(
          cpuX,
          lerp(44, activeBoardAnchors.cpuTopY, coolPh.mountHardwareIn),
          activeBoardAnchors.coolerMountZ[idx],
        );
        const screwBase = r.userData?.screwBaseY ?? 7.35;
        const screwIn = clamp((coolPh.mountHardwareIn - 0.35) / 0.65);
        r.userData?.screws?.forEach((s) => {
          s.position.y = lerp(screwBase + 10, screwBase, screwIn);
          s.rotation.y = screwIn * Math.PI * 6;
        });
      });

      const towerHover = coolPh.bareTowerHover * (1 - coolPh.bareTowerIn);
      airCooler.root.visible = coolPh.bareTowerHover > 0.01;
      const towerY = lerp(
        lerp(174, 74, coolPh.bareTowerHover),
        activeBoardAnchors.cpuTopY,
        coolPh.bareTowerIn,
      );
      airCooler.towerGroup.position.set(cpuX, towerY, cpuZ);
      airCooler.towerGroup.rotation.set(0, 0, 0.13 * towerHover);
      airCooler.peelFilm.visible = coolPh.bareTowerHover > 0.01 && coolPh.filmPeel < 0.96;
      airCooler.peelFilm.position.set(lerp(0, 48, coolPh.filmPeel), -0.4 - coolPh.filmPeel * 10, 0);

      airCooler.mountScrews.forEach((s, idx) => {
        const sp = coolPh.towerScrews[idx];
        s.position.set(0, lerp(28, 12.35, sp), idx === 0 ? -44 : 44);
        s.rotation.y = sp * Math.PI * 8;
      });

      airCooler.fans.forEach((fan, idx) => {
        const fp = coolPh.fansIn[idx];
        fan.visible = fp > 0.01;
        const targetX = idx === 0 ? 68 : 0;
        const targetY = idx === 0 ? 45 : 31;
        fan.position.set(targetX, lerp(targetY + 115, targetY, fp), 0);
        if (fan.userData?.clips) {
          for (const hinge of fan.userData.clips.children) {
            const openAngle = (-Math.sign(hinge.position.z) * Math.PI) / 3;
            hinge.rotation.y = lerp(openAngle, 0, coolPh.wireClipsLocked);
          }
        }
      });

      const fc = coolPh.fanCableIn;
      airCooler.fanCable.visible = fc > 0.01;
      airCooler.fanPlug.visible = fc > 0.04;
      if (airCooler.fanCable.visible) {
        const count = Math.floor((fc * airCooler.fanCable.userData.totalIndices) / 3) * 3;
        airCooler.fanCable.geometry.setDrawRange(0, count);
        airCooler.fanPlug.position.copy(airCooler.cableCurve.getPointAt(Math.max(0.02, fc)));
      }
    }

    // 6: PSU slides rear-flush against active case's rear PSU plate (works for 140..180mm PSUs!)
    const psuPh = samplePsuPhases(prog.psu);
    psuHolder.visible = psuPh.psuSlide > 0.005;
    psuHolder.position.set(
      activePsuMount.x,
      lerp(-145, activePsuMount.y, psuPh.psuSlide),
      activePsuMount.z,
    );

    psuScrews.forEach((pivot, i) => {
      const sp = psuPh.screws[i];
      pivot.visible = psuPh.psuSlide > 0.8 && sp > 0.01;
      const [sy, sz] = activeCaseAnchors.psuScrewCoords[i] || [50, 143];
      pivot.position.set(
        lerp(activeCaseAnchors.psuRearX - 22, activeCaseAnchors.psuRearX, sp),
        sy,
        sz,
      );
      pivot.userData.screw.rotation.y = sp * Math.PI * 6;
    });

    // 7: GPU — active case slot covers pull inward, GPU snaps dead-center into active board's PCIE_X16_01
    const gpuPh = sampleGpuPhases(prog.gpu);
    caseBundle.slotCovers.forEach((cover, i) => {
      cover.visible = unpacked && gpuPh.coversInward < 0.96;
      const [ix, iy, iz] = cover.userData.installedPos || [-222, 26, 9 + i * 28];
      const inX = lerp(ix, ix + 45, gpuPh.coversInward);
      const liftY = lerp(iy, iy + 95, Math.max(0, (gpuPh.coversInward - 0.35) / 0.65));
      cover.position.set(inX, liftY, iz);
    });
    caseBundle.slotCoverScrews.forEach((s, i) => {
      s.visible = unpacked && gpuPh.coversInward < 0.25;
      const grp = activeCaseAnchors.slotCoverGroups[i];
      const sx = grp?.screwX ?? activeCaseAnchors.psuRearX + 10;
      const sy = grp?.screwY ?? 149.4;
      const sz = grp?.screwZ ?? 9 + i * 28;
      s.position.set(sx, lerp(sy, sy + 22.6, gpuPh.coversUnscrew), sz);
      s.rotation.y = -gpuPh.coversUnscrew * Math.PI * 6;
    });

    boardBundle.gpuLatch.position.set(...activeBoardAnchors.pcie1LatchPivot);
    boardBundle.gpuLatch.rotation.z = -0.9 * clamp(gpuPh.latchOpen, 0, 1.15);

    const [gx, gy, gz] = activeGpuAnchors.seatedPosition;
    gpuHolder.visible = gpuPh.gpuSeat > 0.005;
    gpuHolder.position.set(gx, lerp(185, gy, gpuPh.gpuSeat), gz);

    gpuThumbscrews.forEach((screw, i) => {
      const sp = gpuPh.bracketScrews[i];
      const [tx, ty, tz] =
        activeGpuAnchors.bracketThumbscrews[i] || activeGpuAnchors.bracketThumbscrews[0];
      screw.visible = sp > 0.01;
      screw.position.set(tx, lerp(ty + 28, ty, sp), tz);
      screw.rotation.y = sp * Math.PI * 6;
    });

    // 8: Combed Sleeved Power Cables + Front Panel I/O
    const cabPh = sampleCablesPhases(prog.cables, prog.gpu > 0.5);
    const gpuCableProg =
      prog.psu > 0.9 && prog.cables > 0.01 && prog.gpu > 0.5
        ? prog.cables >= 0.99
          ? gpuPh.powerPlug
          : Math.min(cabPh.gpuPcie, gpuPh.powerPlug)
        : 0;
    combedCables.update(
      cabPh.atx24,
      cabPh.cpuEps,
      gpuCableProg,
      cabPh.frontPower,
      cabPh.usbC,
      cabPh.usb3,
      cabPh.hdAudio,
    );

    // 9: Top Case PBR Fans + Tempered Glass Seal aligned to active case anchors
    rgbSystem.topFans.forEach((fan, i) => {
      if (isAio) {
        fan.group.visible = false;
      } else {
        const fp = coolPh.topFansIn[i] ?? 0;
        fan.group.visible = fp > 0.01;
        const target = fan.group.userData.installedPos;
        fan.group.position.set(target.x, target.y, lerp(target.z + 68, target.z, fp));
      }
    });
    rgbSystem.frontFans.forEach((f) => (f.group.visible = unpacked));
    if (rgbSystem.rearFan) rgbSystem.rearFan.group.visible = unpacked;

    const encPh = sampleEnclosurePhases(prog.enclosure);
    panelHolder.visible = encPh.glassApproach > 0.005;
    panelHolder.position.set(
      lerp(-34, 0, encPh.glassSlideLatch),
      lerp(
        activeCaseAnchors.panelPivot.y + 46,
        activeCaseAnchors.panelPivot.y,
        encPh.glassApproach,
      ),
      activeCaseAnchors.panelPivot.z,
    );
    glassThumbscrews.forEach((pivot, i) => {
      const tp = encPh.thumbscrews[i];
      pivot.visible = tp > 0.01;
      const gX = activeCaseAnchors.glassRearX;
      const gY = activeCaseAnchors.panelPivot.y - 1.0;
      const gZ = activeCaseAnchors.panelPivot.z + (i === 0 ? -150 : 150);
      pivot.position.set(lerp(gX - 24, gX, tp), gY, gZ);
      pivot.userData.screw.rotation.y = tp * Math.PI * 5;
    });

    // 10: Open-Case POST Power Button -> Verified Electrical & Compatibility Gating + Q-Code LED!
    const powPh = samplePowerPhases(prog.power);
    const hasPower = prog.board > 0.9 && prog.psu > 0.9 && prog.cables > 0.9;
    const cpuOk = prog.cpu > 0.9 && !activeConflicts.has('CPU_SOCKET');
    const ramOk = prog.memory > 0.9 && !activeConflicts.has('MEMORY_TYPE');
    const coolerOk = prog.cooler > 0.9;
    const bootReady = hasPower && cpuOk && ramOk && coolerOk;
    const postCode = !cpuOk ? '00' : !ramOk ? 'C5' : !coolerOk ? 'F2' : 'A0';
    const darkness = hasPower ? powPh.studioDarkness * (bootReady ? 1 : 0.25) : 0;

    studioEnv.setDarkness(darkness);
    renderer.toneMappingExposure = lerp(1.12, 1.25, darkness);

    rgbSystem.update({
      delta,
      clock: liveClock,
      rgbWave: powPh.rgbWave,
      powered: powPh.powered,
      fanSpeed: powPh.fanSpeed,
      buttonPress: powPh.buttonPress,
      ramHasRgb,
      aioCooler: isAio ? aioCooler : null,
      airCooler: !isAio ? airCooler : null,
      gpuRotors: prog.gpu > 0.5 && gpuCableProg > 0.8 ? gpuBundle.rotors : [],
      hasPower,
      bootReady,
      postCode,
    });
  }

  function easeStep(t) {
    const x = clamp(t);
    return x * x * (3 - 2 * x);
  }

  // Direct 3D Viewport Raycast Interaction (click parts on tray, bench, or inside case!)
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let pointerDownPos = null;
  let hoveredModule = null;

  function buildPickList() {
    const prog = director.progress;
    if (prog.unbox < 0.4) {
      return [{ obj: kitBox.root, mod: 'unbox', label: '点击开箱' }];
    }
    const list = [];
    // Tray items (install on click!)
    for (const [id, wrap] of Object.entries(trayItems)) {
      if (wrap.visible) {
        list.push({ obj: wrap, mod: id, label: `安装${MODULE_DEFS[id].label}` });
      }
    }
    // Power button on top of case (always clickable once unpacked!)
    list.push({
      obj: rgbSystem.powerBtnGroup,
      mod: 'power',
      label: prog.power > 0.5 ? '关闭电源' : '按下开机键',
    });
    // Glass side panel (click to open/close when installed)
    if (panelHolder.visible && prog.enclosure > 0.5) {
      list.push({ obj: panelHolder, mod: 'enclosure', label: '拆下玻璃侧板' });
    }
    // Motherboard on bench -> click to mount into case!
    if (prog.board < 0.2) {
      list.push({ obj: boardBundle.group, mod: 'board', label: '主板装入机箱' });
    } else if (prog.enclosure < 0.2) {
      // Installed parts inside open case -> click to remove / toggle!
      if (prog.gpu > 0.8) list.push({ obj: gpuHolder, mod: 'gpu', label: '拆下显卡' });
      if (prog.cooler > 0.8) {
        const coolerObj = director.isAio ? aioCooler?.pumpGroup : airCooler?.root;
        if (coolerObj) {
          list.push({ obj: coolerObj, mod: 'cooler', label: '拆下散热器' });
        }
      }
      if (prog.memory > 0.8) {
        ramHolders.forEach((h) => {
          if (h.visible) list.push({ obj: h, mod: 'memory', label: '拆下内存' });
        });
      }
      if (prog.storage > 0.8) {
        list.push({
          obj: boardBundle.hasM2Cover ? boardBundle.m2Armor : ssdPivot,
          mod: 'storage',
          label: '拆下固态',
        });
      }
      if (prog.cpu > 0.8 && prog.cooler < 0.1) {
        list.push({ obj: cpuHolder, mod: 'cpu', label: '取出 CPU' });
      }
      if (prog.psu > 0.8) list.push({ obj: psuHolder, mod: 'psu', label: '拆下电源' });
    }
    if (prog.board < 0.2) {
      // Installed parts on flat bench can also be clicked to remove!
      if (prog.cooler > 0.8 && !director.isAio && airCooler) {
        list.push({ obj: airCooler.root, mod: 'cooler', label: '拆下散热器' });
      }
      if (prog.memory > 0.8) {
        ramHolders.forEach((h) => {
          if (h.visible) list.push({ obj: h, mod: 'memory', label: '拆下内存' });
        });
      }
      if (prog.storage > 0.8) {
        list.push({
          obj: boardBundle.hasM2Cover ? boardBundle.m2Armor : ssdPivot,
          mod: 'storage',
          label: '拆下固态',
        });
      }
      if (prog.cpu > 0.8 && prog.cooler < 0.1) {
        list.push({ obj: cpuHolder, mod: 'cpu', label: '取出 CPU' });
      }
    }
    return list;
  }

  function pickAtClient(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);

    const candidates = buildPickList();
    let best = null;
    for (const entry of candidates) {
      entry.obj.updateWorldMatrix(true, true);
      const hit = raycaster.intersectObject(entry.obj, true)[0];
      if (hit && (!best || hit.distance < best.distance)) {
        best = { ...entry, distance: hit.distance };
      }
    }
    return best;
  }

  function onPointerMove(e) {
    const hit = pickAtClient(e.clientX, e.clientY);
    const nextLabel = hit?.label || '';
    renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
    if (hoveredModule !== nextLabel) {
      hoveredModule = nextLabel;
      onStateChange?.({ hoverHint: nextLabel });
    }
  }

  function onPointerDown(e) {
    if (e.button !== 0) return;
    pointerDownPos = { x: e.clientX, y: e.clientY };
  }

  function onPointerUp(e) {
    if (!pointerDownPos || e.button !== 0) return;
    const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    pointerDownPos = null;
    if (moved > 6) return; // Dragged to orbit, not a click!
    const hit = pickAtClient(e.clientX, e.clientY);
    if (!hit) return;
    if (cameraFollow) {
      userOrbiting = false;
      cameraBlend = 0.22;
    }
    director.toggleModule(hit.mod);
    emitState(true);
  }

  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);

  let lastUiSig = '';
  function emitState(force = false) {
    const prog = director.progress;
    const order = director.getOrder();
    const hasPower = prog.board > 0.9 && prog.psu > 0.9 && prog.cables > 0.9;
    const bootReady =
      hasPower &&
      prog.cpu > 0.9 &&
      !activeConflicts.has('CPU_SOCKET') &&
      prog.memory > 0.9 &&
      !activeConflicts.has('MEMORY_TYPE') &&
      prog.cooler > 0.9;
    const sig = [
      director.playing,
      director.autoPlaying,
      director.activeModule,
      director.workflow,
      director.isAio,
      cameraFollow,
      userOrbiting,
      bootReady,
      ...order.map((k) => Math.round(prog[k] * 50)),
    ].join('|');
    if (!force && sig === lastUiSig) return;
    lastUiSig = sig;
    onStateChange?.({
      playing: director.playing,
      autoPlaying: director.autoPlaying,
      activeModule: director.activeModule,
      workflow: director.workflow,
      isAio: director.isAio,
      cameraFollow,
      userOrbiting,
      order,
      progress: { ...prog },
      totalProgress: order.reduce((s, k) => s + prog[k], 0) / order.length,
      darkMode: bootReady && prog.power > 0.45,
      powered: hasPower && prog.power > 0.5,
      bootFault: hasPower && !bootReady && prog.power > 0.5,
    });
  }

  function playCueForModule(id, target) {
    if (target === 0) {
      audio?.play('pick');
      return;
    }
    const map = {
      unbox: 'burst',
      board: 'screw',
      cpu: 'latch',
      memory: 'latch',
      storage: 'place',
      cooler: 'install',
      psu: 'place',
      gpu: 'install',
      cables: 'cable',
      enclosure: 'install',
      power: 'power',
    };
    audio?.play(map[id] || 'place');
  }

  // Adaptive quality + resize
  const quality = createAdaptiveQuality();
  let viewportWidth = 1;
  let viewportHeight = 1;
  function applyQuality() {
    renderer.setPixelRatio(
      renderPixelRatio(viewportWidth, viewportHeight, window.devicePixelRatio, quality.profile),
    );
    if (renderer.shadowMap.enabled !== quality.profile.shadows) {
      renderer.shadowMap.enabled = quality.profile.shadows;
    }
  }
  function resize() {
    const { width, height } = element.getBoundingClientRect();
    if (!width || !height) return;
    viewportWidth = width;
    viewportHeight = height;
    applyQuality();
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(element);
  resize();

  let disposed = false;
  let frameId = 0;
  let prevRaf = 0;

  function loop(now = 0) {
    if (disposed) return;
    frameId = requestAnimationFrame(loop);
    const delta = prevRaf ? Math.min((now - prevRaf) / 1000, 0.05) : 0.016;
    prevRaf = now;
    if (document.hidden) {
      quality.sample(now, false);
      return;
    }
    if (quality.sample(now, true)) applyQuality();

    liveClock += delta;
    const tickRes = director.tick(delta);
    if (tickRes.startedId) {
      playCueForModule(tickRes.startedId, tickRes.animatingTarget ?? 1);
    }
    for (const done of tickRes.completedEvents) {
      if (done.target === 1 && ['board', 'cooler', 'gpu', 'enclosure'].includes(done.id)) {
        audio?.play('screw');
      }
    }

    applyScene(tickRes.progress, delta);

    if (cameraFollow && !userOrbiting) {
      const shot = computeDesiredCamera(tickRes.activeModule, tickRes.progress, liveClock);
      const desiredPos = new THREE.Vector3(...shot.camera);
      const desiredTarget = new THREE.Vector3(...shot.target);
      const alpha = cameraBlend >= 0.99 ? 1 - Math.exp(-delta * 6.5) : 1 - Math.exp(-delta * 5.2);
      cameraBlend = Math.min(1, cameraBlend + delta * 1.4);
      camera.position.lerp(desiredPos, alpha);
      controls.target.lerp(desiredTarget, alpha);
      if (Math.abs(camera.fov - shot.fov) > 0.02) {
        camera.fov = lerp(camera.fov, shot.fov, alpha);
        camera.updateProjectionMatrix();
      }
    }

    controls.update();
    emitState();
    renderer.render(scene, camera);
  }

  applyScene(director.progress, 0.016);
  emitState(true);
  frameId = requestAnimationFrame(loop);

  return {
    play() {
      if (cameraFollow) {
        userOrbiting = false;
        cameraBlend = 0.25;
      }
      director.play();
      emitState(true);
    },
    pause() {
      director.pause();
      emitState(true);
    },
    togglePlay() {
      if (director.playing) this.pause();
      else this.play();
    },
    stepForward() {
      if (cameraFollow) {
        userOrbiting = false;
        cameraBlend = 0.22;
      }
      director.stepForward();
      emitState(true);
    },
    stepBackward() {
      if (cameraFollow) {
        userOrbiting = false;
        cameraBlend = 0.22;
      }
      director.stepBackward();
      emitState(true);
    },
    toggleModule(id) {
      if (cameraFollow) {
        userOrbiting = false;
        cameraBlend = 0.22;
      }
      director.toggleModule(id);
      emitState(true);
    },
    installModule(id) {
      if (cameraFollow) {
        userOrbiting = false;
        cameraBlend = 0.22;
      }
      director.installModule(id);
      emitState(true);
    },
    removeModule(id) {
      if (cameraFollow) {
        userOrbiting = false;
        cameraBlend = 0.22;
      }
      director.removeModule(id);
      emitState(true);
    },
    setWorkflow(mode) {
      const wasFinished = director.getOrder().every((k) => director.progress[k] > 0.98);
      director.setWorkflow(mode);
      if (wasFinished) {
        for (const k of Object.keys(director.progress)) {
          director.progress[k] = k === 'unbox' ? 1 : 0;
        }
        if (cameraFollow) {
          userOrbiting = false;
          cameraBlend = 0.22;
        }
        director.play();
      } else if (
        mode === 'bench' &&
        director.progress.board > 0.5 &&
        director.progress.cpu < 0.1 &&
        director.progress.gpu < 0.1
      ) {
        director.removeModule('board');
      } else if (mode === 'incase' && director.autoPlaying) {
        director.play();
      }
      emitState(true);
    },
    setCameraFollow(enabled) {
      cameraFollow = Boolean(enabled);
      if (cameraFollow) {
        userOrbiting = false;
        cameraBlend = 0.22;
      }
      emitState(true);
    },
    focusCategory(category) {
      const modId = CATEGORY_MODULE[category];
      if (!modId) return;
      if (cameraFollow) {
        userOrbiting = false;
        cameraBlend = 0.22;
      }
      if (director.progress[modId] < 0.99) {
        director.installModule(modId);
      } else {
        director.reinstallModule(modId);
      }
      emitState(true);
    },
    togglePower() {
      if (cameraFollow) {
        userOrbiting = false;
        cameraBlend = 0.22;
      }
      director.toggleModule('power');
      emitState(true);
    },
    resetAll(startPlaying = false) {
      userOrbiting = false;
      cameraBlend = 0.25;
      director.resetAll(startPlaying);
      emitState(true);
    },
    resetCamera() {
      userOrbiting = false;
      cameraBlend = 0.22;
      emitState(true);
    },
    updateParts,
    screenshot() {
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL('image/png');
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frameId);
      observer.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      disposeObjectResources(scene);
      envTarget.dispose();
      studioEnv.key.shadow.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
