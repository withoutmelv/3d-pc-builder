// Modular dependency-aware director & sub-phase animation curves for Interactive + Cinematic Studio.

export const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));

export const span = (t, start, end) => clamp((t - start) / Math.max(1e-6, end - start), 0, 1);

export const easeOutCubic = (t) => 1 - (1 - clamp(t)) ** 3;

export const easeInOutCubic = (t) => {
  const x = clamp(t);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};

export const easeOutQuint = (t) => 1 - (1 - clamp(t)) ** 5;

export const easeOutBack = (t, overshoot = 1.1) => {
  const c = clamp(t);
  if (c === 0 || c === 1) return c;
  const x = c - 1;
  return 1 + (overshoot + 1) * x * x * x + overshoot * x * x;
};

export const lerp = (a, b, t) => a + (b - a) * t;

export const lerpVec3 = (a, b, t) => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];

export const MODULE_DEFS = Object.freeze({
  unbox: { id: 'unbox', label: '开箱', duration: 2.5 },
  board: { id: 'board', label: '主板', category: 'motherboard', duration: 2.6 },
  cpu: { id: 'cpu', label: 'CPU', category: 'cpu', duration: 3.1 },
  memory: { id: 'memory', label: '内存', category: 'memory', duration: 2.7 },
  storage: { id: 'storage', label: '固态', category: 'storage', duration: 3.1 },
  cooler: { id: 'cooler', label: '散热', category: 'cooler', duration: 4.6 },
  psu: { id: 'psu', label: '电源', category: 'psu', duration: 2.2 },
  gpu: { id: 'gpu', label: '显卡', category: 'gpu', duration: 3.2 },
  cables: { id: 'cables', label: '走线', duration: 3.2 },
  enclosure: { id: 'enclosure', label: '封箱', category: 'case', duration: 2.1 },
  power: { id: 'power', label: '点亮', duration: 3.0 },
});

export const CATEGORY_MODULE = Object.freeze({
  motherboard: 'board',
  cpu: 'cpu',
  memory: 'memory',
  storage: 'storage',
  cooler: 'cooler',
  psu: 'psu',
  gpu: 'gpu',
  case: 'enclosure',
});

export function getWorkflowOrder(workflow = 'bench', _isAio = false) {
  if (workflow === 'incase') {
    return [
      'unbox',
      'psu',
      'board',
      'cpu',
      'storage',
      'memory',
      'cables',
      'cooler',
      'gpu',
      'power',
      'enclosure',
    ];
  }
  // Bench workflow: pre-assemble CPU, M.2 SSD (before DIMMs), and RAM on the ESD mat;
  // seat PSU & board into the case; connect unobstructed EPS/24-pin/front I/O cables before
  // dual-tower/360 AIO cooler & RTX 4090; POST-test open-case before sealing tempered glass.
  return [
    'unbox',
    'cpu',
    'storage',
    'memory',
    'psu',
    'board',
    'cables',
    'cooler',
    'gpu',
    'power',
    'enclosure',
  ];
}

// Pure sub-phase mechanical evaluators for each module progress p in [0..1]
export function sampleUnboxPhases(p) {
  return {
    flapOpen: easeInOutCubic(span(p, 0.05, 0.46)),
    boxVanish: easeInOutCubic(span(p, 0.42, 0.78)),
    stageSpread: easeOutBack(span(p, 0.4, 1.0), 0.75),
  };
}

const BOARD_SCREW_RANK = [1, 5, 3, 7, 0, 8, 4, 6, 2];

export function sampleBoardPhases(p) {
  return {
    standoffsIn: easeOutCubic(span(p, 0.0, 0.26)),
    ioShieldIn: easeOutCubic(span(p, 0.08, 0.32)),
    boardFlight: easeInOutCubic(span(p, 0.22, 0.68)),
    // Center-out diagonal cross fastening order (index 4 center -> corners -> edges)
    screws: BOARD_SCREW_RANK.map((rank) =>
      easeOutCubic(span(p, 0.66 + rank * 0.026, 0.78 + rank * 0.026)),
    ),
  };
}

export function sampleCpuPhases(p) {
  // Strictly ordered AM5 socket mechanics:
  // 1) Lever unhooks & lifts FIRST (0.00..0.18)
  // 2) Load plate (with plastic PnP cover still attached) flips open (0.15..0.33)
  // 3) CPU descends onto socket (0.33..0.58)
  // 4) Load plate closes FIRST (0.58..0.74)
  // 5) Lever presses down & locks (0.74..0.90)
  // 6) Plastic PnP cover pops off cleanly on lock (0.84..1.00)
  const leverOpen = easeInOutCubic(span(p, 0.0, 0.18)) * (1 - easeInOutCubic(span(p, 0.74, 0.9)));
  const coverOpen = easeInOutCubic(span(p, 0.15, 0.33)) * (1 - easeInOutCubic(span(p, 0.58, 0.74)));
  const cpuSeat = easeOutQuint(span(p, 0.33, 0.58));
  const pnpCoverPop = easeOutBack(span(p, 0.84, 1.0), 0.9);
  return { leverOpen, coverOpen, cpuSeat, pnpCoverPop };
}

export function sampleMemoryPhases(p, stickSlots = [1, 3]) {
  // stickSlots: [1, 3] for 2x kit (A2, B2) or [0, 1, 2, 3] for 4x kit (A1, A2, B1, B2)
  const count = stickSlots.length;
  const slotSlide = [0, 0, 0, 0];
  const slotPress = [0, 0, 0, 0];
  const latchOpen = [0, 0, 0, 0];

  stickSlots.forEach((slotIdx, order) => {
    const offset = (order / Math.max(1, count)) * 0.38;
    // Two-stage insertion: guide slide into notch -> firm click press down while latch snaps shut!
    const slide = easeOutCubic(span(p, 0.12 + offset, 0.44 + offset));
    const press = easeOutQuint(span(p, 0.46 + offset, 0.62 + offset));
    const open =
      easeOutCubic(span(p, 0.0 + offset * 0.4, 0.14 + offset * 0.4)) *
      (1 - easeInOutCubic(span(p, 0.5 + offset, 0.62 + offset)));
    slotSlide[slotIdx] = slide;
    slotPress[slotIdx] = press;
    latchOpen[slotIdx] = open;
  });

  return { slotSlide, slotPress, latchOpen };
}

export function sampleStoragePhases(p) {
  // 1) Unscrew & lift M.2 heatsink armor (0.00..0.24)
  // 2) Slide SSD from left-front INTO right-side (+X) gold socket at +16 deg upward angle (0.24..0.48)
  // 3) Press SSD flat & rotate Q-Latch 90 deg at x=-62 (0.48..0.66)
  // 4) Peel blue protective film off M.2 armor thermal pad (0.66..0.78)
  // 5) Lower M.2 heatsink armor & tighten captive screws (0.78..1.00)
  const armorRemoved =
    easeInOutCubic(span(p, 0.06, 0.24)) * (1 - easeInOutCubic(span(p, 0.78, 0.94)));
  const armorScrewsLoose = easeOutCubic(span(p, 0.0, 0.1)) * (1 - easeOutCubic(span(p, 0.9, 1.0)));
  const ssdInsert = easeOutCubic(span(p, 0.24, 0.48));
  const ssdFlat = easeInOutCubic(span(p, 0.48, 0.64));
  const qLatchLock = easeOutBack(span(p, 0.58, 0.7), 0.9);
  const thermalFilmPeeled = easeInOutCubic(span(p, 0.66, 0.78));
  return {
    armorRemoved,
    armorScrewsLoose,
    ssdInsert,
    ssdFlat,
    qLatchLock,
    thermalFilmPeeled,
  };
}

const AIO_NUT_RANK = [0, 2, 3, 1]; // Diagonal cross order: TL -> BR -> TR -> BL

export function sampleCoolerPhases(p, isAio = false) {
  if (isAio) {
    // 360 AIO sequence:
    // 1) Unscrew & lift AMD stock plastic brackets (0.00..0.14)
    // 2) Install 4 AM5 standoffs (0.12..0.24)
    // 3) Bolt 360mm top radiator BEFORE applying thermal paste (0.22..0.44)
    // 4) Bring pump block into view (0.40..0.52) & visibly peel coldplate film (0.50..0.62)
    // 5) Apply thermal paste bead onto CPU (0.60..0.72)
    // 6) Seat pump block onto CPU (0.71..0.82)
    // 7) Tighten 4 thumb-nuts in diagonal cross order (0.81..0.92)
    // 8) Plug AIO_PUMP & radiator CPU_FAN leads (0.90..1.00)
    const stockBracketsRemoved = easeInOutCubic(span(p, 0.0, 0.14));
    const mountHardwareIn = easeOutCubic(span(p, 0.12, 0.24));
    const radiatorIn = easeOutQuint(span(p, 0.22, 0.44));
    const pumpHover = easeOutCubic(span(p, 0.4, 0.52));
    const filmPeel = easeInOutCubic(span(p, 0.5, 0.62));
    const syringeIn = easeOutCubic(span(p, 0.6, 0.65)) * (1 - easeInOutCubic(span(p, 0.68, 0.72)));
    const pasteBead = easeOutBack(span(p, 0.64, 0.69), 0.7);
    const pumpIn = easeOutQuint(span(p, 0.71, 0.82));
    const thumbNuts = AIO_NUT_RANK.map((rank) =>
      easeOutCubic(span(p, 0.81 + rank * 0.025, 0.87 + rank * 0.025)),
    );
    const aioCableIn = easeInOutCubic(span(p, 0.9, 1.0));
    return {
      stockBracketsRemoved,
      mountHardwareIn,
      radiatorIn,
      pumpHover,
      filmPeel,
      syringeIn,
      pasteBead,
      pumpIn,
      thumbNuts,
      aioCableIn,
    };
  }

  // Dual-Tower Air Cooler sequence:
  // 1) Mount 3x top exhaust fans FIRST while upper chamber is clear (0.00..0.18)
  // 2) Unscrew & lift AMD stock plastic brackets (0.14..0.25)
  // 3) Install AM5 metal mounting rails (0.23..0.33)
  // 4) Apply thermal paste bead onto CPU (0.31..0.43)
  // 5) Bring bare heatsink tower into view (0.41..0.50) & visibly peel coldplate film (0.48..0.60)
  // 6) Seat bare heatsink tower onto mounting rails (0.59..0.68)
  // 7) Tighten left/right crossbar screws in 2 alternating passes (0.67..0.81)
  // 8) Lower dual 120mm fans, snap wire clips & plug CPU_FAN lead (0.81..1.00)
  const topFansIn = [0, 1, 2].map((i) => easeOutCubic(span(p, i * 0.04, 0.1 + i * 0.04)));
  const stockBracketsRemoved = easeInOutCubic(span(p, 0.14, 0.25));
  const mountHardwareIn = easeOutCubic(span(p, 0.23, 0.33));
  const syringeIn = easeOutCubic(span(p, 0.31, 0.36)) * (1 - easeInOutCubic(span(p, 0.39, 0.43)));
  const pasteBead = easeOutBack(span(p, 0.35, 0.4), 0.7);
  const bareTowerHover = easeOutCubic(span(p, 0.41, 0.5));
  const filmPeel = easeInOutCubic(span(p, 0.48, 0.6));
  const bareTowerIn = easeOutQuint(span(p, 0.59, 0.68));
  const towerScrews = [
    0.5 * easeOutCubic(span(p, 0.67, 0.71)) + 0.5 * easeOutCubic(span(p, 0.74, 0.78)),
    0.5 * easeOutCubic(span(p, 0.7, 0.74)) + 0.5 * easeOutCubic(span(p, 0.77, 0.81)),
  ];
  const fansIn = [0, 1].map((i) => easeOutQuint(span(p, 0.81 + i * 0.04, 0.89 + i * 0.04)));
  const wireClipsLocked = easeInOutCubic(span(p, 0.91, 0.95));
  const fanCableIn = easeInOutCubic(span(p, 0.94, 1.0));
  return {
    topFansIn,
    stockBracketsRemoved,
    mountHardwareIn,
    syringeIn,
    pasteBead,
    bareTowerHover,
    filmPeel,
    bareTowerIn,
    towerScrews,
    fansIn,
    wireClipsLocked,
    fanCableIn,
  };
}

export function samplePsuPhases(p) {
  // Enters from back cable chamber (-Y), never through front metal PSU shroud!
  const psuSlide = easeOutQuint(span(p, 0.0, 0.68));
  const screws = [0, 1, 2, 3].map((i) => easeOutCubic(span(p, 0.64 + i * 0.06, 0.82 + i * 0.06)));
  return { psuSlide, screws };
}

export function sampleGpuPhases(p) {
  // 1) Loosen thumbscrews & pull slot covers INWARD (+X) then lift away (0.00..0.22)
  // 2) PCIe latch stays open until card reaches full seat, then snaps shut (0.05..0.65)
  // 3) GPU glides into PCIe x16 (0.20..0.64)
  // 4) Dual knurled bracket thumbscrews spin tight (0.64..0.81)
  // 5) 16-pin 12VHPWR power lead plugs into GPU once PSU cables are active (0.80..1.00)
  const coversUnscrew = easeOutCubic(span(p, 0.0, 0.09));
  const coversInward = easeInOutCubic(span(p, 0.07, 0.22));
  const gpuSeat = easeOutQuint(span(p, 0.2, 0.64));
  const latchOpen = easeOutCubic(span(p, 0.05, 0.18)) * (1 - easeOutBack(span(p, 0.58, 0.65), 1.2));
  const bracketScrews = [easeOutCubic(span(p, 0.64, 0.76)), easeOutCubic(span(p, 0.69, 0.81))];
  const powerPlug = easeInOutCubic(span(p, 0.8, 1.0));
  return {
    coversUnscrew,
    coversInward,
    gpuSeat,
    latchOpen,
    bracketScrew: bracketScrews[0],
    bracketScrews,
    powerPlug,
  };
}

export function sampleCablesPhases(p, hasGpu = true) {
  // Core motherboard power & front I/O connected BEFORE top cooler/rad & GPU obstruct edges:
  // 1) Top-left CPU EPS 8-pin FIRST
  // 2) Right-edge 24-pin ATX
  // 3) Bottom/right Front Panel POWER SW, USB-C, USB 3.0 & HD Audio
  // 4) GPU 12VHPWR (if GPU was installed prior to cables)
  return {
    cpuEps: easeInOutCubic(span(p, 0.0, 0.3)),
    atx24: easeInOutCubic(span(p, 0.2, 0.52)),
    frontPower: easeInOutCubic(span(p, 0.44, 0.68)),
    usbC: easeInOutCubic(span(p, 0.5, 0.72)),
    usb3: easeInOutCubic(span(p, 0.56, 0.78)),
    hdAudio: easeInOutCubic(span(p, 0.62, 0.84)),
    gpuPcie: hasGpu ? easeInOutCubic(span(p, 0.76, 1.0)) : 0,
  };
}

export function sampleEnclosurePhases(p) {
  // Final sealing after open-case POST: tempered glass approaches, slides on rail, dual thumbscrews lock
  const glassApproach = easeOutCubic(span(p, 0.0, 0.34));
  const glassSlideLatch = easeInOutCubic(span(p, 0.3, 0.78));
  const thumbscrews = [0, 1].map((i) => easeOutCubic(span(p, 0.76 + i * 0.06, 0.94 + i * 0.06)));
  return { glassApproach, glassSlideLatch, thumbscrews };
}

export function samplePowerPhases(p) {
  const buttonPress = easeOutCubic(span(p, 0.06, 0.2)) * (1 - easeOutCubic(span(p, 0.2, 0.36)));
  const powered = easeInOutCubic(span(p, 0.18, 0.62));
  const studioDarkness = easeInOutCubic(span(p, 0.18, 0.75));
  const rgbWave = easeOutCubic(span(p, 0.22, 0.88));
  const fanSpeed = easeInOutCubic(span(p, 0.2, 0.82));
  return { buttonPress, powered, studioDarkness, rgbWave, fanSpeed };
}

export function createStudioDirector({ initialWorkflow = 'bench', isAio = false } = {}) {
  let workflow = initialWorkflow;
  let aioMode = isAio;

  const progress = Object.fromEntries(Object.keys(MODULE_DEFS).map((k) => [k, 0]));
  let activeTask = null; // { id, target: 0 | 1 }
  let queue = [];
  let autoPlaying = true;
  let focusedModule = 'unbox';

  function prerequisitesForInstall(id) {
    const req = [];
    if (id !== 'unbox') req.push('unbox');
    if (id === 'cooler') req.push('cpu', 'board');
    if (id === 'gpu') req.push('board');
    if (id === 'cables') req.push('psu', 'board');
    if (id === 'power') req.push('psu', 'board', 'cables');
    return req;
  }

  function prerequisitesForOpenAccess(id) {
    // Accessing interior hardware requires power off & glass panel open (sealing glass after POST does not cut power)
    const interior =
      id === 'psu' ||
      id === 'gpu' ||
      id === 'cables' ||
      id === 'board' ||
      id === 'cooler' ||
      (progress.board > 0.5 && ['cpu', 'memory', 'storage'].includes(id));
    const steps = [];
    if (interior && progress.power > 0.01) steps.push({ id: 'power', target: 0 });
    if (interior && progress.enclosure > 0.01) steps.push({ id: 'enclosure', target: 0 });
    // Clear obstructing hardware before installing DIMMs under dual-tower air cooler or M.2 under RTX 4090
    if (id === 'memory' && !aioMode && progress.cooler > 0.01) {
      steps.push({ id: 'cooler', target: 0 });
    }
    if (id === 'storage' && progress.gpu > 0.01) {
      steps.push({ id: 'gpu', target: 0 });
    }
    return steps;
  }

  function dependentsForRemove(id) {
    const rem = [];
    const interior =
      id !== 'power' &&
      id !== 'enclosure' &&
      (id === 'board' ||
        id === 'psu' ||
        id === 'gpu' ||
        id === 'cables' ||
        id === 'cooler' ||
        (progress.board > 0.5 && ['cpu', 'memory', 'storage'].includes(id)));
    if (interior && progress.power > 0.01) rem.push('power');
    if (interior && progress.enclosure > 0.01) rem.push('enclosure');

    if (id === 'psu' && progress.cables > 0.01) rem.push('cables');
    if (id === 'cpu' && progress.cooler > 0.01) rem.push('cooler');
    if (id === 'memory' && !aioMode && progress.cooler > 0.01) rem.push('cooler');
    if (id === 'storage' && progress.gpu > 0.01) rem.push('gpu');
    if (id === 'board') {
      if (progress.gpu > 0.01) rem.push('gpu');
      if (progress.cooler > 0.01) rem.push('cooler');
      if (progress.cables > 0.01) rem.push('cables');
    }
    if (id === 'unbox') {
      for (const k of [
        'enclosure',
        'power',
        'gpu',
        'cooler',
        'cables',
        'board',
        'psu',
        'memory',
        'storage',
        'cpu',
      ]) {
        if (progress[k] > 0.01) rem.push(k);
      }
    }
    return rem;
  }

  function buildInstallPlan(id) {
    const plan = [];
    const seen = new Set();
    for (const step of prerequisitesForOpenAccess(id)) {
      const key = `${step.id}:${step.target}`;
      if (!seen.has(key)) {
        seen.add(key);
        plan.push(step);
      }
    }
    function visit(modId) {
      for (const req of prerequisitesForInstall(modId)) visit(req);
      if (progress[modId] < 0.999 && !seen.has(`${modId}:1`)) {
        seen.add(`${modId}:1`);
        plan.push({ id: modId, target: 1 });
      }
    }
    visit(id);
    return plan;
  }

  function buildRemovePlan(id) {
    const plan = [];
    const seen = new Set();
    for (const dep of dependentsForRemove(id)) {
      if (!seen.has(`${dep}:0`)) {
        seen.add(`${dep}:0`);
        plan.push({ id: dep, target: 0 });
      }
    }
    if (progress[id] > 0.001 && !seen.has(`${id}:0`)) {
      plan.push({ id, target: 0 });
    }
    return plan;
  }

  function enqueuePlan(steps, keepAuto = false) {
    autoPlaying = keepAuto;
    queue = [...steps];
    activeTask = queue.shift() || null;
    if (activeTask) focusedModule = activeTask.id;
  }

  function refreshAutoQueue() {
    const order = getWorkflowOrder(workflow, aioMode);
    const remaining = order.filter((id) => progress[id] < 0.999).map((id) => ({ id, target: 1 }));
    if (remaining.length === 0) {
      // Replay from beginning!
      for (const k of Object.keys(progress)) progress[k] = 0;
      enqueuePlan(
        order.map((id) => ({ id, target: 1 })),
        true,
      );
    } else {
      enqueuePlan(remaining, true);
    }
  }

  // Start initial auto-play plan
  refreshAutoQueue();

  return {
    get progress() {
      return progress;
    },
    get workflow() {
      return workflow;
    },
    get isAio() {
      return aioMode;
    },
    get playing() {
      return Boolean(activeTask);
    },
    get autoPlaying() {
      return autoPlaying && Boolean(activeTask);
    },
    get activeModule() {
      return activeTask?.id || focusedModule;
    },
    get activeTarget() {
      return activeTask?.target ?? 1;
    },
    getOrder() {
      return getWorkflowOrder(workflow, aioMode);
    },
    setAioMode(nextAio) {
      const bool = Boolean(nextAio);
      if (aioMode === bool) return;
      aioMode = bool;
      // If AIO is chosen while cooler was mounted on bench without board in case, adjust cleanly
      if (aioMode && progress.cooler > 0 && progress.board < 0.99) {
        progress.board = 1;
      }
      if (autoPlaying && activeTask) {
        refreshAutoQueue();
      }
    },
    setWorkflow(nextWorkflow) {
      if (nextWorkflow !== 'bench' && nextWorkflow !== 'incase') return;
      workflow = nextWorkflow;
      // If only unboxed so far and idle/playing early, re-sync auto queue cleanly
      const coreStarted = ['cpu', 'memory', 'storage', 'cooler', 'board', 'psu'].some(
        (k) => progress[k] > 0.05,
      );
      if (!coreStarted && progress.unbox > 0.5) {
        if (autoPlaying) refreshAutoQueue();
      }
    },
    play() {
      refreshAutoQueue();
    },
    pause() {
      autoPlaying = false;
      activeTask = null;
      queue = [];
    },
    togglePlay() {
      if (activeTask) this.pause();
      else this.play();
    },
    installModule(id) {
      if (!MODULE_DEFS[id]) return;
      focusedModule = id;
      const plan = buildInstallPlan(id);
      if (plan.length) enqueuePlan(plan, false);
    },
    reinstallModule(id) {
      if (!MODULE_DEFS[id]) return;
      focusedModule = id;
      const plan = [...buildRemovePlan(id), ...buildInstallPlan(id).filter((s) => s.target === 1)];
      if (!plan.some((s) => s.id === id && s.target === 1)) {
        plan.push({ id, target: 1 });
      }
      if (plan.length) enqueuePlan(plan, false);
    },
    removeModule(id) {
      if (!MODULE_DEFS[id]) return;
      focusedModule = id;
      const plan = buildRemovePlan(id);
      if (plan.length) enqueuePlan(plan, false);
    },
    toggleModule(id) {
      if (!MODULE_DEFS[id]) return;
      if (progress[id] > 0.6) this.removeModule(id);
      else this.installModule(id);
    },
    focusOnly(id) {
      if (MODULE_DEFS[id]) focusedModule = id;
    },
    stepForward() {
      const order = getWorkflowOrder(workflow, aioMode);
      const next = order.find((id) => progress[id] < 0.999);
      if (next) this.installModule(next);
    },
    stepBackward() {
      const order = getWorkflowOrder(workflow, aioMode);
      for (let i = order.length - 1; i >= 0; i--) {
        if (progress[order[i]] > 0.001) {
          this.removeModule(order[i]);
          return;
        }
      }
    },
    resetAll(startPlaying = false) {
      for (const k of Object.keys(progress)) progress[k] = 0;
      activeTask = null;
      queue = [];
      focusedModule = 'unbox';
      autoPlaying = false;
      if (startPlaying) this.play();
    },
    completeUpTo(id) {
      const order = getWorkflowOrder(workflow, aioMode);
      const idx = order.indexOf(id);
      if (idx === -1) return;
      activeTask = null;
      queue = [];
      autoPlaying = false;
      order.forEach((modId, i) => {
        progress[modId] = i < idx ? 1 : 0;
      });
      this.installModule(id);
    },
    tick(delta) {
      const completedEvents = [];
      let startedId = null;
      if (activeTask) {
        const { id, target } = activeTask;
        const speed = (target === 0 ? 1.65 : 1.0) / MODULE_DEFS[id].duration;
        const prev = progress[id];
        if (target === 1) {
          progress[id] = Math.min(1, prev + delta * speed);
          if (prev === 0 && progress[id] > 0) startedId = id;
          if (progress[id] >= 1) {
            completedEvents.push({ id, target: 1 });
            activeTask = queue.shift() || null;
            if (activeTask) focusedModule = activeTask.id;
            else autoPlaying = false;
          }
        } else {
          progress[id] = Math.max(0, prev - delta * speed);
          if (progress[id] <= 0) {
            completedEvents.push({ id, target: 0 });
            activeTask = queue.shift() || null;
            if (activeTask) focusedModule = activeTask.id;
            else autoPlaying = false;
          }
        }
      }

      const order = getWorkflowOrder(workflow, aioMode);
      const totalProgress = order.reduce((acc, k) => acc + progress[k], 0) / order.length;

      return {
        progress: { ...progress },
        totalProgress,
        activeModule: activeTask?.id || focusedModule,
        animatingModule: activeTask?.id || null,
        animatingTarget: activeTask?.target ?? null,
        playing: Boolean(activeTask),
        autoPlaying: autoPlaying && Boolean(activeTask),
        startedId,
        completedEvents,
      };
    },
  };
}
