import * as THREE from 'three';
import { createDetailedCaseFan } from './detailed-models.js';
import {
  BOARD_ANCHORS,
  GPU_ANCHORS,
  resolveBoardAnchors,
  resolveCaseAnchors,
} from './hardware-anchors.js';
import { getBraidedSleeveBump } from './pbr-textures.js';

function makeCanvasTexture(width, height, drawFn, srgb = true) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return null;
  drawFn(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createStudioEnvironment(scene) {
  const dayBg = new THREE.Color('#ddd8cf');
  const nightBg = new THREE.Color('#0a0c13');
  const dayFloor = new THREE.Color('#d5cfc5');
  const nightFloor = new THREE.Color('#0d1018');

  scene.background = dayBg.clone();
  scene.fog = new THREE.Fog('#ddd8cf', 2400, 6200);

  const group = new THREE.Group();
  scene.add(group);

  const floorMat = new THREE.MeshStandardMaterial({
    color: dayFloor.clone(),
    roughness: 0.9,
    metalness: 0.04,
  });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(4400, 64), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  group.add(floor);

  const shadowTex = makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      const grad = ctx.createRadialGradient(w / 2, h / 2, 12, w / 2, h / 2, w / 2);
      grad.addColorStop(0, 'rgba(18, 18, 22, 0.42)');
      grad.addColorStop(0.48, 'rgba(18, 18, 22, 0.16)');
      grad.addColorStop(1, 'rgba(18, 18, 22, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    },
    false,
  );
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(880, 640),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      color: '#000000',
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    }),
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0, 0.6, 0);
  group.add(contactShadow);

  const hemi = new THREE.HemisphereLight('#fffdf9', '#aba498', 1.85);
  scene.add(hemi);

  const key = new THREE.DirectionalLight('#fff8ee', 2.85);
  key.position.set(560, 1180, 760);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, {
    left: -960,
    right: 760,
    top: 860,
    bottom: -520,
    near: 120,
    far: 3000,
  });
  key.shadow.bias = -0.0003;
  key.shadow.normalBias = 0.6;
  key.shadow.radius = 3.5;
  scene.add(key);

  const fill = new THREE.DirectionalLight('#dce5f2', 1.15);
  fill.position.set(-780, 620, 520);
  scene.add(fill);

  const rim = new THREE.DirectionalLight('#f4efe6', 0.95);
  rim.position.set(-280, 780, -760);
  scene.add(rim);

  function setDarkness(darkness) {
    const d = THREE.MathUtils.clamp(darkness, 0, 1);
    scene.background.lerpColors(dayBg, nightBg, d);
    scene.fog.color.copy(scene.background);
    floorMat.color.lerpColors(dayFloor, nightFloor, d);
    floorMat.roughness = THREE.MathUtils.lerp(0.9, 0.42, d);
    floorMat.metalness = THREE.MathUtils.lerp(0.04, 0.22, d);
    hemi.intensity = THREE.MathUtils.lerp(1.85, 0.22, d);
    key.intensity = THREE.MathUtils.lerp(2.85, 0.3, d);
    fill.intensity = THREE.MathUtils.lerp(1.15, 0.18, d);
    rim.intensity = THREE.MathUtils.lerp(0.95, 0.45, d);
    contactShadow.material.opacity = THREE.MathUtils.lerp(0.65, 0.85, d);
    scene.environmentIntensity = THREE.MathUtils.lerp(0.55, 0.16, d);
  }

  return { group, key, setDarkness };
}

export function createKraftKitBox() {
  const root = new THREE.Group();
  const W = 520;
  const H = 350;
  const D = 390;
  const wall = 5;

  const frontTex = makeCanvasTexture(1024, 680, (ctx, w, h) => {
    ctx.fillStyle = '#c59b6d';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(92, 62, 32, 0.045)';
    for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);

    ctx.fillStyle = '#1f1b17';
    ctx.fillRect(68, 86, 440, 6);
    ctx.font = '800 84px system-ui, -apple-system, sans-serif';
    ctx.fillText('PC BUILD', 68, 178);
    ctx.fillText('KIT', 68, 266);
    ctx.fillRect(68, 294, 440, 5);

    ctx.font = '600 22px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#332b23';
    ctx.fillText('8 PRECISION COMPONENTS  ·  STUDIO EDITION', 68, 338);

    ctx.fillStyle = '#f4f1ea';
    ctx.fillRect(690, 78, 264, 168);
    ctx.fillStyle = '#1b1917';
    ctx.fillRect(690, 78, 264, 28);
    ctx.fillStyle = '#f4f1ea';
    ctx.font = '700 15px monospace';
    ctx.fillText('PRIORITY STUDIO KIT', 706, 97);
    ctx.fillStyle = '#1b1917';
    ctx.font = '800 32px system-ui, sans-serif';
    ctx.fillText('ATX-01', 708, 146);
    for (let x = 708; x < 932; x += 7) {
      ctx.fillRect(x, 168, (x * 13) % 5 === 0 ? 4 : 2, 56);
    }

    ctx.strokeStyle = '#2d251d';
    ctx.lineWidth = 3;
    ctx.strokeRect(816, 548, 56, 56);
    ctx.strokeRect(886, 548, 56, 56);
    ctx.font = '700 18px system-ui, sans-serif';
    ctx.fillStyle = '#2d251d';
    ctx.fillText('↑↑', 832, 583);
    ctx.fillText('⌘', 904, 583);
  });

  const kraftMat = new THREE.MeshStandardMaterial({
    color: '#c59b6d',
    roughness: 0.86,
    metalness: 0.02,
  });
  const kraftInnerMat = new THREE.MeshStandardMaterial({
    color: '#ad8457',
    roughness: 0.92,
    metalness: 0.01,
  });
  const frontMat = frontTex
    ? new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.84, metalness: 0.02 })
    : kraftMat;
  const tapeMat = new THREE.MeshStandardMaterial({
    color: '#d9bc93',
    roughness: 0.65,
    metalness: 0.02,
  });

  const bottom = new THREE.Mesh(new THREE.BoxGeometry(W, wall, D), kraftInnerMat);
  bottom.position.y = wall / 2;
  bottom.castShadow = true;
  bottom.receiveShadow = true;
  root.add(bottom);

  const front = new THREE.Mesh(new THREE.BoxGeometry(W, H, wall), frontMat);
  front.position.set(0, H / 2, D / 2 - wall / 2);
  front.castShadow = true;
  front.receiveShadow = true;
  root.add(front);

  const back = new THREE.Mesh(new THREE.BoxGeometry(W, H, wall), kraftMat);
  back.position.set(0, H / 2, -D / 2 + wall / 2);
  back.castShadow = true;
  back.receiveShadow = true;
  root.add(back);

  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(wall, H, D - wall * 2), kraftMat);
    panel.position.set(side * (W / 2 - wall / 2), H / 2, 0);
    panel.castShadow = true;
    panel.receiveShadow = true;
    root.add(panel);
  }

  const flapDepth = D / 2;
  const flapFront = new THREE.Group();
  flapFront.position.set(0, H, D / 2 - wall / 2);
  const flapFrontMesh = new THREE.Mesh(new THREE.BoxGeometry(W, wall, flapDepth), kraftMat);
  flapFrontMesh.position.set(0, 0, -flapDepth / 2);
  flapFrontMesh.castShadow = true;
  const tapeFront = new THREE.Mesh(new THREE.BoxGeometry(58, 1.2, 26), tapeMat);
  tapeFront.position.set(0, wall / 2 + 0.6, -flapDepth + 13);
  flapFront.add(flapFrontMesh, tapeFront);
  root.add(flapFront);

  const flapBack = new THREE.Group();
  flapBack.position.set(0, H, -D / 2 + wall / 2);
  const flapBackMesh = new THREE.Mesh(new THREE.BoxGeometry(W, wall, flapDepth), kraftMat);
  flapBackMesh.position.set(0, 0, flapDepth / 2);
  flapBackMesh.castShadow = true;
  const tapeBack = new THREE.Mesh(new THREE.BoxGeometry(58, 1.2, 26), tapeMat);
  tapeBack.position.set(0, wall / 2 + 0.6, flapDepth - 13);
  flapBack.add(flapBackMesh, tapeBack);
  root.add(flapBack);

  const sideFlapWidth = D * 0.34;
  const sideFlaps = [-1, 1].map((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * (W / 2 - wall / 2), H - 2, 0);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sideFlapWidth, wall, D - 12), kraftInnerMat);
    mesh.position.set((-side * sideFlapWidth) / 2, 0, 0);
    pivot.add(mesh);
    root.add(pivot);
    return { pivot, side };
  });

  function setState(flapOpen, vanish) {
    root.visible = vanish < 0.995;
    if (!root.visible) return;
    const angle = flapOpen * Math.PI * 0.72;
    flapFront.rotation.x = angle;
    flapBack.rotation.x = -angle;
    for (const { pivot, side } of sideFlaps) {
      pivot.rotation.z = -side * Math.max(0, flapOpen - 0.15) * Math.PI * 0.68;
    }
    const scale = Math.max(0.001, 1 - vanish * 0.92);
    root.scale.setScalar(scale);
    root.position.y = -vanish * 210;
  }

  return { root, setState };
}

function buildCombedRibbon({
  strands,
  spacing,
  radius,
  axis,
  curvePoints,
  combFractions,
  darkMat,
  lightMat,
  combMat,
  grommetMat,
  plugWidth: customPlugWidth = null,
  plugHeight = 11,
  plugDepth = 8.5,
  showGrommet = false,
}) {
  const group = new THREE.Group();
  let baseCurve = null;
  const strandMeshes = [];
  const combs = [];
  const upVec = new THREE.Vector3(0, 1, 0);

  const plugWidth = customPlugWidth ?? strands * spacing + 4;
  const plug = new THREE.Mesh(
    axis === 'z'
      ? new THREE.BoxGeometry(plugDepth, plugHeight, plugWidth)
      : new THREE.BoxGeometry(plugWidth, plugHeight, plugDepth),
    combMat,
  );

  // Optional pass-through grommet (disabled when cable routes directly through real case cutouts)
  const grommet = showGrommet
    ? new THREE.Mesh(
        axis === 'z'
          ? new THREE.BoxGeometry(6, 12, plugWidth + 8)
          : new THREE.BoxGeometry(plugWidth + 8, 12, 6),
        grommetMat,
      )
    : null;

  function rebuildGeometry(ptsInput) {
    while (strandMeshes.length) {
      const m = strandMeshes.pop();
      group.remove(m);
      m.geometry.dispose();
    }
    while (combs.length) {
      const c = combs.pop();
      group.remove(c.mesh);
      c.mesh.geometry.dispose();
    }
    baseCurve = new THREE.CatmullRomCurve3(ptsInput.map((p) => new THREE.Vector3(...p)));

    for (let i = 0; i < strands; i++) {
      const offsetVal = (i - (strands - 1) / 2) * spacing;
      const offset =
        axis === 'z' ? new THREE.Vector3(0, 0, offsetVal) : new THREE.Vector3(offsetVal, 0, 0);
      const pts = ptsInput.map((p) => new THREE.Vector3(...p).add(offset));
      const curve = new THREE.CatmullRomCurve3(pts);
      const geo = new THREE.TubeGeometry(curve, 48, radius, 7, false);
      const isLight = strands > 2 && (i % 2 === 1 || i === Math.floor(strands / 2));
      const mesh = new THREE.Mesh(geo, isLight ? lightMat : darkMat);
      mesh.castShadow = true;
      mesh.userData.totalIndices = geo.index.count;
      group.add(mesh);
      strandMeshes.push(mesh);
    }

    for (const u of combFractions) {
      const pos = baseCurve.getPointAt(u);
      const tangent = baseCurve.getTangentAt(u);
      const width = strands * spacing + radius * 3;
      const combGeo =
        axis === 'z'
          ? new THREE.BoxGeometry(radius * 3.6, 5.2, width)
          : new THREE.BoxGeometry(width, 5.2, radius * 3.6);
      const comb = new THREE.Mesh(combGeo, combMat);
      comb.position.copy(pos);
      comb.quaternion.setFromUnitVectors(upVec, tangent);
      group.add(comb);
      combs.push({ mesh: comb, u });
    }

    if (grommet) {
      const originPt = baseCurve.getPointAt(0.02);
      const originTan = baseCurve.getTangentAt(0.02);
      grommet.position.copy(originPt);
      grommet.quaternion.setFromUnitVectors(upVec, originTan);
    }
  }

  rebuildGeometry(curvePoints);
  if (grommet) group.add(grommet);
  group.add(plug);

  function setProgress(progress) {
    const p = THREE.MathUtils.clamp(progress, 0, 1);
    group.visible = p > 0.005;
    if (!group.visible) return;
    for (const mesh of strandMeshes) {
      const count = Math.floor((p * mesh.userData.totalIndices) / 3) * 3;
      mesh.geometry.setDrawRange(0, count);
    }
    for (const { mesh, u } of combs) {
      mesh.visible = p >= u;
    }
    const uTip = Math.max(0.02, p);
    const tip = baseCurve.getPointAt(uTip);
    const tangent = baseCurve.getTangentAt(uTip);
    plug.position.copy(tip);
    plug.quaternion.setFromUnitVectors(upVec, tangent);
    plug.visible = p > 0.04;
    if (grommet) grommet.visible = p > 0.02;
  }

  return { group, setProgress, rebuildGeometry };
}

export function createCombedSleevedCables(boardGroup, initialBoardAnchors = BOARD_ANCHORS) {
  const root = new THREE.Group();
  boardGroup.add(root);

  const braidBump = getBraidedSleeveBump(22, 3);
  const darkMat = new THREE.MeshStandardMaterial({
    color: '#191d24',
    roughness: 0.82,
    metalness: 0.05,
    ...(braidBump ? { bumpMap: braidBump, bumpScale: 0.24 } : {}),
  });
  const lightMat = new THREE.MeshStandardMaterial({
    color: '#c8cfd9',
    roughness: 0.76,
    metalness: 0.05,
    ...(braidBump ? { bumpMap: braidBump, bumpScale: 0.24 } : {}),
  });
  const combMat = new THREE.MeshStandardMaterial({
    color: '#12151b',
    roughness: 0.44,
    metalness: 0.24,
  });
  const grommetMat = new THREE.MeshStandardMaterial({
    color: '#15181d',
    roughness: 0.9,
    metalness: 0.04,
  });

  const makeAtx24Pts = ([p24x, p24y, p24z]) => [
    [Math.max(166, p24x + 48), -12, p24z],
    [Math.max(162, p24x + 44), 16, p24z],
    [p24x + 30, 36, p24z],
    [p24x + 6, 36, p24z],
    [p24x, p24y + 9, p24z],
    [p24x, p24y, p24z],
  ];
  const makeEpsPts = ([ex, ey, ez]) => [
    [ex - 4, -14, ez - 39],
    [ex - 2, 10, ez - 35],
    [ex, 22, ez - 15],
    [ex, ey + 7, ez],
    [ex, ey, ez],
  ];
  const makeGpuPoints = ([gx, gy, gz]) => [
    [gx, 22, 182],
    [gx, 26, 166],
    [gx, 86, 148],
    [gx, gy + 34, 114],
    [gx, gy + 30, gz + 24],
    [gx, gy + 12, gz],
    [gx, gy, gz],
  ];
  const makeFrontPowerPts = ([fx, fy, fz]) => [
    [fx, 16, Math.max(180, fz + 31)],
    [fx, 16, fz + 17],
    [fx, 19, fz + 7],
    [fx, fy + 7, fz],
    [fx, fy, fz],
  ];
  const makeUsbCPts = ([ucx, ucy, ucz]) => [
    [Math.max(166, ucx + 48), -12, ucz],
    [Math.max(160, ucx + 42), 12, ucz],
    [ucx + 24, 22, ucz],
    [ucx, ucy + 8, ucz],
    [ucx, ucy, ucz],
  ];
  const makeUsb3Pts = ([u3x, u3y, u3z]) => [
    [Math.max(166, u3x + 48), -12, u3z],
    [Math.max(160, u3x + 42), 14, u3z],
    [u3x + 24, 26, u3z],
    [u3x, u3y + 9, u3z],
    [u3x, u3y, u3z],
  ];
  const makeHdAudioPts = ([ax, ay, az]) => [
    [ax + 10, 14, Math.max(180, az + 31)],
    [ax + 8, 14, az + 17],
    [ax, 18, az + 7],
    [ax, ay + 7, az],
    [ax, ay, az],
  ];

  const ports = initialBoardAnchors?.powerPorts || BOARD_ANCHORS.powerPorts;

  const atx24 = buildCombedRibbon({
    strands: 12,
    spacing: 4.0,
    radius: 1.5,
    axis: 'z',
    plugWidth: 52,
    plugHeight: 12,
    plugDepth: 10.5,
    curvePoints: makeAtx24Pts(ports.atx24),
    combFractions: [0.32, 0.64],
    darkMat,
    lightMat,
    combMat,
    grommetMat,
  });
  root.add(atx24.group);

  const cpuEps = buildCombedRibbon({
    strands: 4,
    spacing: 3.8,
    radius: 1.45,
    axis: 'x',
    plugWidth: 17.6,
    plugHeight: 11,
    plugDepth: 9.8,
    curvePoints: makeEpsPts(ports.cpuEps8),
    combFractions: [0.58],
    darkMat,
    lightMat,
    combMat,
    grommetMat,
  });
  root.add(cpuEps.group);

  const gpuPcie = buildCombedRibbon({
    strands: 6,
    spacing: 2.8,
    radius: 1.35,
    axis: 'x',
    plugWidth: 19.2,
    plugHeight: 11,
    plugDepth: 8.5,
    curvePoints: makeGpuPoints(GPU_ANCHORS.power12vhpwr),
    combFractions: [0.36, 0.58, 0.78],
    darkMat,
    lightMat,
    combMat,
    grommetMat,
  });
  root.add(gpuPcie.group);

  const frontPower = buildCombedRibbon({
    strands: 2,
    spacing: 2.4,
    radius: 0.95,
    axis: 'x',
    plugWidth: 10,
    plugHeight: 8,
    plugDepth: 5.2,
    curvePoints: makeFrontPowerPts(ports.frontPower),
    combFractions: [],
    darkMat,
    lightMat,
    combMat,
    grommetMat,
  });
  root.add(frontPower.group);

  const usbC = buildCombedRibbon({
    strands: 2,
    spacing: 2.8,
    radius: 1.25,
    axis: 'z',
    plugWidth: 12.2,
    plugHeight: 9,
    plugDepth: 5.4,
    curvePoints: makeUsbCPts(ports.usbC),
    combFractions: [],
    darkMat,
    lightMat: darkMat,
    combMat,
    grommetMat,
  });
  root.add(usbC.group);

  const usb3 = buildCombedRibbon({
    strands: 2,
    spacing: 5.4,
    radius: 2.0,
    axis: 'z',
    plugWidth: 24.5,
    plugHeight: 11,
    plugDepth: 8.4,
    curvePoints: makeUsb3Pts(ports.usb3),
    combFractions: [],
    darkMat,
    lightMat: darkMat,
    combMat,
    grommetMat,
  });
  root.add(usb3.group);

  const hdAudio = buildCombedRibbon({
    strands: 3,
    spacing: 2.2,
    radius: 0.9,
    axis: 'x',
    plugWidth: 10.4,
    plugHeight: 8,
    plugDepth: 5.2,
    curvePoints: makeHdAudioPts(ports.hdAudio),
    combFractions: [],
    darkMat,
    lightMat: darkMat,
    combMat,
    grommetMat,
  });
  root.add(hdAudio.group);

  let lastBoardKey = '';
  function setBoardAnchors(boardAnchors) {
    const p = boardAnchors?.powerPorts || BOARD_ANCHORS.powerPorts;
    const key = JSON.stringify(p);
    if (key === lastBoardKey) return;
    lastBoardKey = key;
    atx24.rebuildGeometry(makeAtx24Pts(p.atx24));
    cpuEps.rebuildGeometry(makeEpsPts(p.cpuEps8));
    frontPower.rebuildGeometry(makeFrontPowerPts(p.frontPower));
    usbC.rebuildGeometry(makeUsbCPts(p.usbC));
    usb3.rebuildGeometry(makeUsb3Pts(p.usb3));
    hdAudio.rebuildGeometry(makeHdAudioPts(p.hdAudio));
  }

  let lastGpuKey = GPU_ANCHORS.power12vhpwr.map((v) => Math.round(v)).join(',');
  function setGpuPort(port) {
    const key = port.map((v) => Math.round(v)).join(',');
    if (key === lastGpuKey) return;
    lastGpuKey = key;
    gpuPcie.rebuildGeometry(makeGpuPoints(port));
  }

  function update(
    p24,
    pCpu,
    pGpu,
    pFront = p24,
    pUsbC = pFront,
    pUsb3 = pFront,
    pHdAudio = pFront,
  ) {
    atx24.setProgress(p24);
    cpuEps.setProgress(pCpu);
    gpuPcie.setProgress(pGpu);
    frontPower.setProgress(pFront);
    usbC.setProgress(pUsbC);
    usb3.setProgress(pUsb3);
    hdAudio.setProgress(pHdAudio);
  }

  return { root, update, setGpuPort, setBoardAnchors };
}

export function createStudioRgbAndFans({
  chassis,
  boardGroup,
  ramHolders = [],
  casePart = null,
  boardPart = null,
  ramHeightMm = 44,
}) {
  const cyan = new THREE.Color('#18e8ff');
  const violet = new THREE.Color('#9a32ff');
  const magenta = new THREE.Color('#ff2e96');
  const offColor = new THREE.Color('#1c2026');

  const topFans = [];
  const frontFans = [];
  let rearFan = null;

  function disposeFanEntry(fan) {
    if (!fan?.group) return;
    chassis.remove(fan.group);
    fan.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          Object.values(m).forEach((v) => v?.isTexture && v.dispose());
          m.dispose();
        });
      }
    });
  }

  function populateCaseFans(nextCasePart) {
    while (topFans.length) disposeFanEntry(topFans.pop());
    while (frontFans.length) disposeFanEntry(frontFans.pop());
    if (rearFan) {
      disposeFanEntry(rearFan);
      rearFan = null;
    }
    const ca = resolveCaseAnchors(nextCasePart);
    ca.topFans.forEach((_, idx) => {
      const fan = createDetailedCaseFan('top', idx, nextCasePart);
      if (!fan) return;
      fan.group.userData.installedPos = fan.installedPos.clone();
      chassis.add(fan.group);
      topFans.push(fan);
    });
    ca.frontFans.forEach((_, idx) => {
      const fan = createDetailedCaseFan('front', idx, nextCasePart);
      if (!fan) return;
      chassis.add(fan.group);
      frontFans.push(fan);
    });
    if (ca.rearFan) {
      rearFan = createDetailedCaseFan('rear', 0, nextCasePart);
      if (rearFan) chassis.add(rearFan.group);
    }
  }

  populateCaseFans(casePart);

  // 3. Flush RAM diffuser glow strips parented directly onto each RAM stick holder!
  const ramLightMats = [0, 1, 2, 3].map(
    () => new THREE.MeshBasicMaterial({ color: cyan.clone(), transparent: true, opacity: 0 }),
  );
  const ramLightBars = [0, 1, 2, 3].map((i) => {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.0, 122), ramLightMats[i]);
    bar.position.set(0, ramHeightMm - 0.8, 3.4);
    if (ramHolders[i]) ramHolders[i].add(bar);
    else boardGroup.add(bar);
    return bar;
  });

  function setRamHeight(heightMm = 44) {
    for (const bar of ramLightBars) {
      bar.position.y = Math.max(24, heightMm - 0.8);
    }
  }

  // 4. Motherboard two-digit Diagnostic Post-Code LED ("A0" normal / "0d" missing hardware) + VRM glow
  let currentPostCode = '';
  const debugCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (debugCanvas) {
    debugCanvas.width = 128;
    debugCanvas.height = 64;
  }
  const debugTex = debugCanvas ? new THREE.CanvasTexture(debugCanvas) : null;
  if (debugTex) debugTex.colorSpace = THREE.SRGBColorSpace;

  function drawPostCode(code, ok) {
    if (!debugCanvas || code === currentPostCode) return;
    currentPostCode = code;
    const ctx = debugCanvas.getContext?.('2d');
    if (!ctx) return;
    ctx.fillStyle = '#12080a';
    ctx.fillRect(0, 0, 128, 64);
    ctx.strokeStyle = '#2d1a1f';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 124, 60);
    ctx.fillStyle = ok ? '#ff3b30' : '#ff9f0a';
    ctx.shadowColor = ok ? '#ff2d20' : '#ff9f0a';
    ctx.shadowBlur = 10;
    ctx.font = '700 42px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(code, 64, 34);
    debugTex.needsUpdate = true;
  }
  drawPostCode('A0', true);

  const debugMat = new THREE.MeshBasicMaterial({
    map: debugTex,
    color: '#ffffff',
    transparent: true,
    opacity: 0,
  });
  const debugHousing = new THREE.Mesh(
    new THREE.BoxGeometry(16, 4.2, 10),
    new THREE.MeshStandardMaterial({ color: '#14171c', roughness: 0.55, metalness: 0.2 }),
  );
  const initialBa = resolveBoardAnchors(boardPart);
  debugHousing.position.set(
    Math.min(104, (initialBa.powerPorts?.atx24?.[0] ?? 116) - 12),
    4.5,
    (initialBa.powerPorts?.cpuEps8?.[2] ?? -146) + 12,
  );
  const debugScreen = new THREE.Mesh(new THREE.PlaneGeometry(13.5, 7.6), debugMat);
  debugScreen.rotation.x = -Math.PI / 2;
  debugScreen.position.set(0, 2.25, 0);
  debugHousing.add(debugScreen);
  boardGroup.add(debugHousing);

  // 5. Flush Top Power Button Assembly aligned to active case's top powerButton anchor
  const initialCa = resolveCaseAnchors(casePart);
  const powerBtnGroup = new THREE.Group();
  powerBtnGroup.position.set(...initialCa.powerButton);
  powerBtnGroup.rotation.x = -Math.PI / 2;
  const bezel = new THREE.Mesh(
    new THREE.CylinderGeometry(13.5, 14.5, 1.8, 36),
    new THREE.MeshStandardMaterial({ color: '#b7bcc4', metalness: 0.85, roughness: 0.24 }),
  );
  const btnCap = new THREE.Group();
  const capMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(10.4, 10.4, 2.6, 36),
    new THREE.MeshStandardMaterial({ color: '#cfd4dc', metalness: 0.88, roughness: 0.2 }),
  );
  const powerRingMat = new THREE.MeshBasicMaterial({
    color: '#3cf0ff',
    transparent: true,
    opacity: 0.18,
  });
  const powerLedRing = new THREE.Mesh(new THREE.TorusGeometry(11.4, 0.8, 8, 36), powerRingMat);
  powerLedRing.rotation.x = Math.PI / 2;
  powerLedRing.position.y = 1.05;
  const iconRing = new THREE.Mesh(
    new THREE.RingGeometry(3.9, 4.8, 28, 1, Math.PI * 0.72, Math.PI * 1.56),
    new THREE.MeshBasicMaterial({ color: '#39414d', side: THREE.DoubleSide }),
  );
  iconRing.rotation.x = -Math.PI / 2;
  iconRing.position.y = 1.35;
  const iconStem = new THREE.Mesh(
    new THREE.PlaneGeometry(1.0, 4.8),
    new THREE.MeshBasicMaterial({ color: '#39414d', side: THREE.DoubleSide }),
  );
  iconStem.rotation.x = -Math.PI / 2;
  iconStem.position.set(0, 1.36, -3.3);
  btnCap.add(capMesh, iconRing, iconStem);
  powerBtnGroup.add(bezel, powerLedRing, btnCap);
  chassis.add(powerBtnGroup);

  // 6. Interior Chassis Point Lights (decay=0 bounded falloff)
  const cyanPoint = new THREE.PointLight('#00e5ff', 0, 380, 0);
  cyanPoint.position.set(55, 145, -105);
  chassis.add(cyanPoint);

  const violetPoint = new THREE.PointLight('#a635ff', 0, 380, 0);
  violetPoint.position.set(-65, 145, 25);
  chassis.add(violetPoint);

  const magentaPoint = new THREE.PointLight('#ff2e96', 0, 320, 0);
  magentaPoint.position.set(95, 125, 65);
  chassis.add(magentaPoint);

  const amber = new THREE.Color('#ff9f0a');
  let spinAngle = 0;

  function update({
    delta,
    clock,
    rgbWave,
    powered,
    fanSpeed,
    buttonPress,
    ramHasRgb = true,
    aioCooler = null,
    airCooler = null,
    gpuRotors = [],
    hasPower = true,
    bootReady = true,
    postCode = null,
  }) {
    const effectivePowered = hasPower ? powered : 0;
    const effectiveFanSpeed = hasPower ? fanSpeed * (bootReady ? 1 : 0.35) : 0;
    const effectiveRgb = hasPower && bootReady ? rgbWave : 0;
    const faultGlow = hasPower && !bootReady ? effectivePowered : 0;
    spinAngle += delta * effectiveFanSpeed * 24;

    const code = postCode ?? (bootReady ? 'A0' : '0d');
    drawPostCode(code, bootReady);

    const activeCaseFans = [
      ...(aioCooler ? aioCooler.radFans : topFans),
      ...frontFans,
      ...(rearFan ? [rearFan] : []),
    ];
    activeCaseFans.forEach((fan, idx) => {
      const spin = spinAngle * (idx % 2 === 0 ? 1 : -1) + idx * 0.7;
      if (fan.spinAxis === 'x') fan.rotor.rotation.x = spin;
      else if (fan.spinAxis === 'z') fan.rotor.rotation.z = spin;
      else fan.rotor.rotation.y = spin;

      const phase = clock * 1.8 - idx * 0.55;
      const mix = (Math.sin(phase) + 1) * 0.5;
      if (fan.rgbMat) {
        fan.rgbMat.color.lerpColors(cyan, magenta, mix * 0.72);
        fan.rgbMat.opacity = effectiveRgb * 0.82;
      }
      if (fan.ringMat) {
        fan.ringMat.color.lerpColors(cyan, magenta, mix * 0.75);
        fan.ringMat.opacity = effectiveRgb * 0.96;
      }
      if (fan.coreGlowMat) {
        fan.coreGlowMat.color.lerpColors(violet, cyan, mix);
        fan.coreGlowMat.opacity = effectiveRgb * 0.88;
      }
      if (fan.bladeMat) {
        fan.bladeMat.color.lerpColors(
          new THREE.Color('#dce4f0'),
          new THREE.Color('#8cecff'),
          effectiveRgb * 0.65,
        );
      }
    });

    // Spin CPU Air Cooler fans (both clip-on fans and built-in tower rotors) around their airflow X axis!
    if (airCooler) {
      airCooler.fans.forEach((fan, idx) => {
        const rotor = fan.userData?.rotor;
        if (rotor) rotor.rotation.x = spinAngle * 1.1 + idx * 1.2;
      });
      (airCooler.towerRotors || []).forEach((rotor, idx) => {
        rotor.rotation.x = spinAngle * 1.1 + idx * 1.2;
      });
    }

    // Spin all 3 GPU fans!
    gpuRotors.forEach((rotor, idx) => {
      rotor.rotation.y = -spinAngle * 1.15 + idx * 0.9;
    });

    // AIO Pump VRM Fan & ARGB Ring (only on AIO cooler!)
    if (aioCooler) {
      if (aioCooler.pumpRotor) {
        aioCooler.pumpRotor.rotation.y = spinAngle * 1.2;
      }
      const mix = (Math.sin(clock * 1.6) + 1) * 0.5;
      aioCooler.outerRingMat.color.lerpColors(cyan, magenta, mix * 0.65);
      aioCooler.outerRingMat.opacity = effectiveRgb * 0.98;
      aioCooler.innerRingMat.color.lerpColors(violet, cyan, mix);
      aioCooler.innerRingMat.opacity = effectiveRgb * 0.92;
    }

    // RAM top diffuser glow (only on RGB DDR5 kits!)
    ramLightBars.forEach((bar, i) => {
      bar.visible = ramHasRgb && effectiveRgb > 0.01;
      const phase = clock * 2.2 - i * 0.45;
      const mix = (Math.sin(phase) + 1) * 0.5;
      ramLightMats[i].color.lerpColors(cyan, magenta, mix);
      ramLightMats[i].opacity = ramHasRgb ? effectiveRgb * 0.94 : 0;
    });

    debugMat.opacity = effectivePowered * 0.98;

    btnCap.position.y = -buttonPress * 2.1;
    powerRingMat.opacity = 0.16 + effectivePowered * 0.84;
    powerRingMat.color.lerpColors(
      offColor,
      faultGlow > 0.05 ? amber : cyan,
      Math.max(hasPower ? buttonPress : 0, effectivePowered),
    );

    cyanPoint.intensity = effectiveRgb * 3.4;
    violetPoint.intensity = effectiveRgb * 3.1;
    magentaPoint.intensity = effectiveRgb * 2.4;
  }

  function setCasePart(nextCasePart) {
    populateCaseFans(nextCasePart);
    const ca = resolveCaseAnchors(nextCasePart);
    powerBtnGroup.position.set(...ca.powerButton);
  }

  function setBoardAnchors(boardAnchors) {
    debugHousing.position.set(
      Math.min(104, (boardAnchors?.powerPorts?.atx24?.[0] ?? 116) - 12),
      4.5,
      (boardAnchors?.powerPorts?.cpuEps8?.[2] ?? -146) + 12,
    );
  }

  return {
    topFans,
    frontFans,
    get rearFan() {
      return rearFan;
    },
    ramLightBars,
    powerBtnGroup,
    setCasePart,
    setBoardAnchors,
    setRamHeight,
    update,
  };
}
