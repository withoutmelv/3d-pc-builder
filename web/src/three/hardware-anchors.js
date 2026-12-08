/**
 * Single source of truth for calibrated hardware mounting anchors (millimetres).
 *
 * Every coordinate here is measured directly from the real GLB bounding boxes of:
 *   - Case:        Lian Li LANCOOL 216 (chassisHolder space, right-side-down)
 *   - Motherboard: ASUS ROG STRIX B850-F GAMING WIFI (boardRoot local space)
 *   - GPU:         MSI GeForce RTX 4090 VENTUS 3X 24G OC
 *   - PSU:         Corsair RM1000x SHIFT 1000W
 *
 * Coordinates are shared by runtime assembly (studio-stage, studio-models,
 * studio-props, detailed-models, power-cables) so parts align with <0.5 mm error.
 */

export const PC_RIG_WORLD = Object.freeze({
  position: [0, 247, -117],
  rotationX: Math.PI / 2,
});

// Standard 9-point ATX mounting grid on 244 x 305 mm board (boardRoot local X, Z)
export const ATX_SCREW_COORDS = Object.freeze([
  [-112, -146],
  [8, -146],
  [114, -146],
  [-112, -12],
  [8, -12],
  [114, -12],
  [-112, 142],
  [8, 142],
  [114, 142],
]);

// Center-out diagonal fastening rank for ATX_SCREW_COORDS (0 = center anchor, then diagonal corners, then edges)
export const ATX_SCREW_DIAGONAL_RANK = Object.freeze([1, 5, 3, 7, 0, 8, 4, 6, 2]);
export const MATX_SCREW_COUNT = 6;

// LANCOOL 216 anchors in chassisHolder space (after caseMatrix: right-side down, rear = -X, glass = +Y, top = -Z)
export const CASE_ANCHORS = Object.freeze({
  // Measured directly from STATIC_CHASSIS/MOTHERBOARD: ctr=[-93.6, 36.9, -38.4]
  boardMount: Object.freeze({ x: -93.6, y: 36.9, z: -38.4 }),
  boardThicknessHalf: 2.3,

  // Derived world-space pose of boardRoot when seated on the 9 standoffs inside upright pcRig
  // world = [x, PC_RIG_WORLD.position[1] - z, PC_RIG_WORLD.position[2] + y + halfPcb]
  boardInstalledWorld: Object.freeze([-93.6, 285.4, -77.8]),

  // Measured from STATIC_CHASSIS/PSU and rear case plate (x=-233.7)
  psuMount: Object.freeze({ x: -141.7, y: 43.7, z: 180.3 }),
  psuScrewCoords: Object.freeze([
    [50, 143],
    [188, 143],
    [50, 216],
    [188, 216],
  ]),

  // Measured from STATIC_CHASSIS/CASE_FAN_FRONT1, CASE_FAN_REAR, CASE_FAN_TOP
  frontFans: Object.freeze([
    { x: 187.5, y: 117.5, z: 67.0 },
    { x: 187.5, y: 117.5, z: -113.0 },
  ]),
  rearFan: Object.freeze({ x: -217.8, y: 157.6, z: -129.4 }),
  topFans: Object.freeze([
    { x: -137.1, y: 142.4, z: -222.3 },
    { x: -17.1, y: 142.4, z: -222.3 },
    { x: 102.9, y: 142.4, z: -222.3 },
  ]),
  aioRadiator: Object.freeze({ x: -17.1, y: 142.4, z: -226.0 }),

  // Real LANCOOL 216 PCIE_BRACKET_02 & 03 + 04 align with the 3-slot RTX 4090 (chassis Z = [-14.4 .. +48.4])
  // Two paired cover removal groups: pair 0 = brackets 2+3 (Z ctr +9.1), pair 1 = bracket 4 (Z ctr +36.8)
  slotCoverGroups: Object.freeze([
    { names: ['case_Slot_Cover_2', 'case_Slot_Cover_3'], screwZ: 9.1 },
    { names: ['case_Slot_Cover_4'], screwZ: 36.8 },
  ]),

  // Measured from SIDE_PANEL_WINDOW018: y=236.5, ctr=[-18.1, 236.5, -57.6]
  panelPivot: Object.freeze({ x: 0, y: 236.5, z: -55 }),
  powerButton: Object.freeze([195, 190, -245.2]),
});

// ASUS ROG STRIX B850-F GAMING WIFI anchors in boardRoot local space (mm)
export const BOARD_ANCHORS = Object.freeze({
  cpu: Object.freeze([7, 4.6, -62]),
  cpuTopY: 8.51,
  socketCoverPivot: Object.freeze([7, 5, -96]),
  socketLeverPivot: Object.freeze([38, 4, -95]),
  coolerMountZ: Object.freeze([-107, -17]),

  // Measured directly from ROG B850-F DIMM_01..04: x=[61.75, 70.85, 80.15, 89.75], z ctr=-67.3
  dimmX: Object.freeze([61.75, 70.85, 80.15, 89.75]),
  dimmZ: -67.3,
  dimmClipZ: 4.5,

  // Measured directly from ROG B850-F PCIE_X16_01: x=[-78.8 .. 10.2], z=[26.2 .. 35.0] (ctr 30.6)
  pcie1CenterZ: 30.6,
  pcie1LatchPivot: Object.freeze([13.0, 4.5, 30.6]),

  // Measured directly from ROG B850-F M2_Socket_1, M2_Q_Latch_1, and M2_Cover_1
  m2SlotMouth: Object.freeze([16.0, 3.0, 7.0]),
  m2QLatch: Object.freeze([-62.0, 3.6, 7.0]),
  m2CoverOrigin: Object.freeze([-21.2, 8.0, 7.6]),

  // Measured directly from ROG B850-F 02_1 header housings
  powerPorts: Object.freeze({
    atx24: [116.5, 19.5, -69.7],
    cpuEps8: [-51.8, 13.8, -146.7],
    frontPower: [111.4, 9.8, 149.0],
    usbC: [116.2, 9.2, -33.8],
    usb3: [115.8, 11.4, -11.8],
    hdAudio: [-79.0, 9.8, 149.4],
    cpuFanHeader: [65.6, 11.2, -147.1],
    aioPumpHeader: [54.0, 11.2, -147.1],
  }),
});

// MSI GeForce RTX 4090 VENTUS 3X calibrated seating & rotor anchors
export const GPU_ANCHORS = Object.freeze({
  // GPU gold finger [-114.6..-25.6] seats dead-center in ROG PCIE_X16_01 [-78.8..+10.2] -> dx = +35.8
  // GPU PCB plane gy=6.9 lands at ROG PCIe z=30.6 -> dz = 30.6 - 6.9 = 23.7
  // GPU left bracket x=-168.9 + 35.8 = -133.1 -> in chassis x = -93.6 - 133.1 = -226.7 (inside PCIE_BRACKET [-228.2..-215.1]!)
  seatedPosition: Object.freeze([35.8, 4.0, 23.7]),
  visualWrapY: 77,
  // Measured directly from Attacher_Body001 top mounting tab (y=106.21) screw notches at z=40.0 & z=61.5
  bracketThumbscrew: Object.freeze([-128.5, 104.8, 40.0]),
  bracketThumbscrews: Object.freeze([
    [-128.5, 104.8, 40.0],
    [-128.5, 104.8, 61.5],
  ]),
  // Derived from Connector_F [54.1, 11.6, -42.2] through visualWrap + seatedPosition
  power12vhpwr: Object.freeze([89.9, 126.8, 35.5]),
  rotorCenters: Object.freeze([
    [-104.8, 50.0, 5.2],
    [0.1, 50.4, 5.2],
    [105.1, 50.4, 5.2],
  ]),
});

export function resolveCaseAnchors(part) {
  const a = part?.anchors || {};
  const halfW = a.halfW ?? 117.5;
  const halfH = a.halfH ?? 245.75;
  const rigPosition = a.rigPosition || [0, halfH + 1.25, -halfW];
  const boardMount = a.boardMount || CASE_ANCHORS.boardMount;
  const boardThicknessHalf = a.boardThicknessHalf ?? CASE_ANCHORS.boardThicknessHalf;
  const boardInstalledWorld = a.boardInstalledWorld || [
    boardMount.x,
    rigPosition[1] - boardMount.z,
    rigPosition[2] + boardMount.y + boardThicknessHalf,
  ];
  const psuMount = a.psuMount || CASE_ANCHORS.psuMount;
  const psuRearX = a.psuRearX ?? -231.7;
  const psuScrewCoords = a.psuScrewCoords || CASE_ANCHORS.psuScrewCoords;
  const slotCoverGroups =
    a.slotCoverGroups ||
    CASE_ANCHORS.slotCoverGroups.map((g) => ({
      ...g,
      screwX: -222,
      screwY: 149.4,
    }));
  return {
    dimensionsMm: a.dimensionsMm || [235, 491.5, 480.9],
    halfW,
    halfH,
    rigPosition,
    boardMount,
    boardThicknessHalf,
    boardInstalledWorld,
    psuMount,
    psuRearX,
    psuScrewCoords,
    frontFans: a.frontFans || CASE_ANCHORS.frontFans,
    rearFan: a.rearFan !== undefined ? a.rearFan : CASE_ANCHORS.rearFan,
    topFans: a.topFans || CASE_ANCHORS.topFans,
    aioRadiator: a.aioRadiator || CASE_ANCHORS.aioRadiator,
    slotCoverGroups,
    panelPivot: a.panelPivot || CASE_ANCHORS.panelPivot,
    glassRearX: a.glassRearX ?? -232.3,
    powerButton: a.powerButton || CASE_ANCHORS.powerButton,
  };
}

export function resolveBoardAnchors(part) {
  const a = part?.anchors || {};
  const dimmX = a.dimmX || BOARD_ANCHORS.dimmX;
  return {
    formFactor: a.formFactor || part?.specs?.formFactor || 'ATX',
    cpu: a.cpu || BOARD_ANCHORS.cpu,
    cpuTopY: a.cpuTopY ?? BOARD_ANCHORS.cpuTopY,
    socketCoverPivot: a.socketCoverPivot || BOARD_ANCHORS.socketCoverPivot,
    socketLeverPivot: a.socketLeverPivot || BOARD_ANCHORS.socketLeverPivot,
    coolerMountZ: a.coolerMountZ || BOARD_ANCHORS.coolerMountZ,
    dimmX,
    dimmZ: a.dimmZ ?? BOARD_ANCHORS.dimmZ,
    dimmClipZ: a.dimmClipZ ?? BOARD_ANCHORS.dimmClipZ,
    dimmSlotCount: a.dimmSlotCount ?? dimmX.length,
    pcie1CenterX: a.pcie1CenterX ?? -34.3,
    pcie1CenterZ: a.pcie1CenterZ ?? BOARD_ANCHORS.pcie1CenterZ,
    pcie1LatchPivot: a.pcie1LatchPivot || BOARD_ANCHORS.pcie1LatchPivot,
    m2SlotMouth: a.m2SlotMouth || BOARD_ANCHORS.m2SlotMouth,
    m2QLatch: a.m2QLatch || BOARD_ANCHORS.m2QLatch,
    m2CoverOrigin: a.m2CoverOrigin || BOARD_ANCHORS.m2CoverOrigin,
    hasM2Cover: a.hasM2Cover !== undefined ? Boolean(a.hasM2Cover) : true,
    screwCoords: a.screwCoords || ATX_SCREW_COORDS,
    powerPorts: { ...BOARD_ANCHORS.powerPorts, ...(a.powerPorts || {}) },
  };
}

export function resolveGpuAnchors(gpuPart, boardAnchors = BOARD_ANCHORS) {
  const g = gpuPart?.anchors || {};
  const pcieX = boardAnchors.pcie1CenterX ?? -34.3;
  const pcieZ = boardAnchors.pcie1CenterZ ?? 30.6;
  const [fx, fy, fz] = g.pcieFingerCenter || [-70.1, 6.9, 77.0];

  const isBaselineBoard = Math.abs(pcieX - -34.3) < 0.5 && Math.abs(pcieZ - 30.6) < 0.5;
  const seatX =
    g.seatedPositionOverride && isBaselineBoard ? g.seatedPositionOverride[0] : pcieX - fx;
  const seatY = g.seatedPositionOverride && isBaselineBoard ? g.seatedPositionOverride[1] : 4.0;
  const seatZ =
    g.seatedPositionOverride && isBaselineBoard ? g.seatedPositionOverride[2] : pcieZ - fy;
  const visualWrapY = g.visualWrapY ?? fz;

  const topY = g.topEdgeY ?? 126.8;
  const brX = seatX + (g.bracketMinX ?? -168.9) + 4.6;
  const dzFromBaseline = pcieZ - 30.6;
  const bracketThumbscrews = g.bracketThumbscrewsOverride
    ? g.bracketThumbscrewsOverride.map(([x, y, z]) => [x, y, z + dzFromBaseline])
    : [
        [brX, Math.min(108, topY - 14), pcieZ + 9.4],
        [brX, Math.min(108, topY - 14), pcieZ + 30.9],
      ];

  const dxFromBaseline = pcieX - -34.3;
  const power12vhpwr = g.power12vhpwrOverride
    ? [
        g.power12vhpwrOverride[0] + dxFromBaseline,
        g.power12vhpwrOverride[1],
        g.power12vhpwrOverride[2] + dzFromBaseline,
      ]
    : [
        pcieX + (g.powerOffsetFromFinger?.[0] ?? 120),
        g.powerOffsetFromFinger?.[1] ?? topY,
        pcieZ + (g.powerOffsetFromFinger?.[2] ?? 10),
      ];

  return {
    seatedPosition: [seatX, seatY, seatZ],
    visualWrapY,
    bracketThumbscrews,
    power12vhpwr,
    rotorCount: g.rotorCount ?? 3,
    lengthMm: g.lengthMm ?? gpuPart?.specs?.length ?? 322,
  };
}

export function resolvePsuMount(psuPart, caseAnchors = CASE_ANCHORS) {
  const len = psuPart?.anchors?.lengthMm ?? psuPart?.dimensions?.[2] ?? 180;
  const rearX = caseAnchors.psuRearX ?? -231.7;
  const base = caseAnchors.psuMount || CASE_ANCHORS.psuMount;
  return {
    x: rearX + len / 2,
    y: base.y,
    z: base.z,
    lengthMm: len,
    rearX,
  };
}

export function resolveCoolerAnchors(part) {
  const a = part?.anchors || {};
  const isAio = a.type === 'aio' || part?.specs?.type === 'aio' || part?.id === 'cooler-aio';
  if (isAio) {
    return {
      type: 'aio',
      radiatorSize: a.radiatorSize ?? part?.specs?.radiator ?? 360,
      fanCount: a.fanCount ?? (part?.specs?.radiator === 240 ? 2 : 3),
      pumpPorts: a.pumpPorts || [
        [56, 44, 4],
        [56, 44, -18.5],
      ],
      radiatorPorts: a.radiatorPorts || [
        [188, -11.5, 18],
        [188, 11.5, 18],
      ],
    };
  }
  return {
    type: 'air',
    hasDetachableFans: a.hasDetachableFans !== undefined ? Boolean(a.hasDetachableFans) : true,
    rotorCount: a.rotorCount ?? 2,
    heightMm: a.heightMm ?? part?.specs?.height ?? 154,
  };
}

export function resolveMemoryAnchors(part) {
  const a = part?.anchors || {};
  return {
    heightMm: a.heightMm ?? part?.dimensions?.[1] ?? 44,
    thicknessMm: a.thicknessMm ?? part?.dimensions?.[2] ?? 6.5,
    hasRgb:
      a.hasRgb !== undefined
        ? Boolean(a.hasRgb)
        : part?.specs?.hasRgb !== undefined
          ? Boolean(part.specs.hasRgb)
          : true,
  };
}
