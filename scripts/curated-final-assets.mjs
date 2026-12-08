/**
 * Curated representative batch of 18 PC core hardware SKUs promoted from `final-assets/`
 * into `assets/<category>/<sku>/model.glb`, joining the 9 baseline SKUs (27 total).
 *
 * Covers every `final-assets` PC build category with varied form factors, sizes, and colors:
 *   - 3 new Cases (Fractal North Wood/Mesh, Corsair 4000D White, Meshify 2 Mini Micro-ATX)
 *   - 3 new Motherboards (MSI MPG B650 EDGE Silver ATX, ASRock B650M mATX, ASRock A620AI Mini-ITX)
 *   - 3 new Coolers (ARCTIC Freezer 36 Air, ARCTIC Liquid Freezer III 240 AIO, NZXT Kraken Elite 360 AIO)
 *   - 3 new Memory kits (Kingston FURY Beast Black, T-Force Delta RGB Black, Crucial Pro White)
 *   - 3 new GPUs (ASUS Dual RTX 4070 White, MSI RTX 4080 SUPER EXPERT, ASRock RX 7900 XTX Phantom)
 *   - 3 new PSUs (MSI MAG A850GL 140mm, ASUS ROG STRIX 850G White 160mm, be quiet! Dark Power 14 175mm)
 */

export const FAN_DONORS = Object.freeze({
  black120:
    'models/low/01_PC核心部件/07_机箱风扇_CaseFan/CaseFan__ARCTIC_P12_Pro_120mm_A-RGB_PWM_Black_3-Pack__68cb88be9b67bc35527a96ab__主体__low.glb',
  white120:
    'models/low/01_PC核心部件/07_机箱风扇_CaseFan/CaseFan__ARCTIC_P12_120mm_White_PWM_PST_A-RGB_Pack_of_3__67ccd7239828cd258b716cf5__主体__low.glb',
  black140:
    'models/low/01_PC核心部件/07_机箱风扇_CaseFan/CaseFan__ARCTIC_P14_140mm_Black_1-Pack__676a1bbaf8064d997f4625ee__主体__low.glb',
});

export const CURATED_FINAL_ASSETS = Object.freeze([
  // ======================= CASES (3 new -> 4 total) =======================
  {
    id: 'case-north',
    category: 'case',
    sku: 'fractal-design-north',
    name: 'Fractal Design North',
    brand: 'Fractal Design',
    color: '#2b2520',
    summary: 'North 核桃木格栅 / ATX 中塔',
    fanTheme: 'black',
    source:
      'models/low/01_PC核心部件/01_机箱_PCCase/PCCase__Fractal_Design_North_ATX_Mid_Tower_Black_Tempered_Glass_Side_Pan__63fb74161b94e1d0bd4a970c__主体__low.glb',
    specs: {
      formFactors: ['ATX', 'mATX', 'Mini-ITX'],
      maxGpuLength: 355,
      maxCoolerHeight: 170,
      psuFormFactors: ['ATX'],
      maxPsuLength: 255,
      maxBoardWidth: 244,
      maxTopRadiator: 240,
    },
  },
  {
    id: 'case-4000d-white',
    category: 'case',
    sku: 'corsair-4000d-airflow-white',
    name: 'CORSAIR 4000D AIRFLOW White',
    brand: 'CORSAIR',
    color: '#e5e8ec',
    summary: '4000D 白色风道 / ATX 中塔',
    fanTheme: 'white',
    source:
      'models/low/01_PC核心部件/01_机箱_PCCase/PCCase__Corsair_4000D_AIRFLOW_Tempered_Glass_Mid-Tower_ATX_Case_-_White__5fbafbbe7564d160669a1637__主体__low.glb',
    specs: {
      formFactors: ['ATX', 'mATX', 'Mini-ITX'],
      maxGpuLength: 360,
      maxCoolerHeight: 170,
      psuFormFactors: ['ATX'],
      maxPsuLength: 220,
      maxBoardWidth: 277,
      maxTopRadiator: 280,
    },
  },
  {
    id: 'case-meshify2-mini',
    category: 'case',
    sku: 'fractal-design-meshify-2-mini',
    name: 'Fractal Design Meshify 2 Mini',
    brand: 'Fractal Design',
    color: '#23262b',
    summary: 'Meshify 2 Mini / mATX 紧凑塔',
    fanTheme: 'black',
    source:
      'models/low/01_PC核心部件/01_机箱_PCCase/PCCase__Fractal_Design_Meshify_2_Mini_Micro_ATX_Mid_Tower_Black_with_Tin__6380438d7da097865a924d44__主体__low.glb',
    specs: {
      formFactors: ['mATX', 'Mini-ITX'],
      maxGpuLength: 331,
      maxCoolerHeight: 167,
      psuFormFactors: ['ATX'],
      maxPsuLength: 200,
      maxBoardWidth: 244,
      maxTopRadiator: 240,
    },
  },

  // ======================= MOTHERBOARDS (3 new -> 4 total) =======================
  {
    id: 'board-msi-b650-edge',
    category: 'motherboard',
    sku: 'msi-mpg-b650-edge-wifi',
    name: 'MSI MPG B650 EDGE WIFI',
    brand: 'MSI',
    color: '#cfd5dd',
    summary: 'AM5 / DDR5 / 银白 ATX',
    source:
      'models/low/01_PC核心部件/03_主板_Motherboard/Motherboard__MSI_B650_MPG_EDGE_WIFI_AM5_DDR5_ATX__65482cc8477e815da41f7051__主体__low.glb',
    specs: {
      socket: 'AM5',
      memoryType: 'DDR5',
      formFactor: 'ATX',
      storageInterfaces: ['M.2 NVMe'],
      chipset: 'B650',
    },
  },
  {
    id: 'board-b650m-pro-rs',
    category: 'motherboard',
    sku: 'asrock-b650m-pro-rs',
    name: 'ASRock B650M Pro RS',
    brand: 'ASRock',
    color: '#8f969f',
    summary: 'AM5 / DDR5 / mATX',
    source:
      'models/low/01_PC核心部件/03_主板_Motherboard/Motherboard__ASROCK_B650M_PRO_RS_AM5_DDR5_MICRO-ATX__67b6700ebe516afe5c605616__主体__low.glb',
    specs: {
      socket: 'AM5',
      memoryType: 'DDR5',
      formFactor: 'mATX',
      storageInterfaces: ['M.2 NVMe'],
      chipset: 'B650',
    },
  },
  {
    id: 'board-a620i-wifi',
    category: 'motherboard',
    sku: 'asrock-a620ai-wifi',
    name: 'ASRock A620AI WiFi',
    brand: 'ASRock',
    color: '#252930',
    summary: 'AM5 / DDR5 / Mini-ITX',
    source:
      'models/low/01_PC核心部件/03_主板_Motherboard/Motherboard__ASROCK_A620AI_WIFI_AM5_DDR5_MINI_ITX__688ec90e3ebf909c29b7c3ca__主体__low.glb',
    specs: {
      socket: 'AM5',
      memoryType: 'DDR5',
      formFactor: 'Mini-ITX',
      storageInterfaces: ['M.2 NVMe'],
      chipset: 'A620',
    },
  },

  // ======================= COOLERS (3 new -> 5 total: 2 Air + 3 AIO) =======================
  {
    id: 'cooler-freezer36',
    category: 'cooler',
    sku: 'arctic-freezer-36-black',
    name: 'ARCTIC Freezer 36 Black',
    brand: 'ARCTIC',
    color: '#20242a',
    summary: '单塔 / 双风扇推拉 / 159mm',
    coolerKind: 'air',
    source:
      'models/low/01_PC核心部件/04_CPU散热器_CPUCooler/CPUCooler__ARCTIC_Freezer_36_(Black)_CPU_Cooler__68af52a1d830121cb4dea71c__主体__low.glb',
    specs: {
      height: 159,
      type: 'air',
      sockets: ['AM4', 'AM5'],
    },
  },
  {
    id: 'cooler-aio-240',
    category: 'cooler',
    sku: 'arctic-liquid-freezer-iii-pro-240',
    name: 'ARCTIC Liquid Freezer III Pro 240',
    brand: 'ARCTIC',
    color: '#1b1f26',
    summary: '240 一体水冷 / 紧凑兼容',
    coolerKind: 'aio',
    radiatorSize: 240,
    fanDonor: 'black120',
    source:
      'models/low/01_PC核心部件/04_CPU散热器_CPUCooler/CPUCooler__ARCTIC_Liquid_Freezer_III_Pro_240mm_Black__688ec7893ebf909c29b72979__冷排__low.glb',
    pumpSource:
      'models/low/01_PC核心部件/04_CPU散热器_CPUCooler/CPUCooler__ARCTIC_Liquid_Freezer_III_Pro_240mm_Black__688ec7893ebf909c29b72979__冷头__low.glb',
    specs: {
      height: 68.5,
      type: 'aio',
      radiator: 240,
      sockets: ['AM4', 'AM5'],
    },
  },
  {
    id: 'cooler-kraken-elite-360',
    category: 'cooler',
    sku: 'nzxt-kraken-elite-360',
    name: 'NZXT Kraken Elite 360',
    brand: 'NZXT',
    color: '#181b20',
    summary: '360 一体水冷 / 圆形 LCD 冷头',
    coolerKind: 'aio',
    radiatorSize: 360,
    fanDonor: 'black120',
    source:
      'models/low/01_PC核心部件/04_CPU散热器_CPUCooler/CPUCooler__NZXT_Kraken_Elite_360_Black_(2024)__67b669b6e8135f6fdee9963c__冷排__low.glb',
    pumpSource:
      'models/low/01_PC核心部件/04_CPU散热器_CPUCooler/CPUCooler__NZXT_Kraken_Elite_360_Black_(2024)__67b669b6e8135f6fdee9963c__冷头__low.glb',
    specs: {
      height: 65,
      type: 'aio',
      radiator: 360,
      sockets: ['AM4', 'AM5'],
    },
  },

  // ======================= MEMORY (3 new -> 4 total) =======================
  {
    id: 'ram-fury-beast',
    category: 'memory',
    sku: 'kingston-fury-beast-ddr5',
    name: 'Kingston FURY Beast DDR5',
    brand: 'Kingston',
    color: '#22262c',
    summary: 'DDR5-6000 / 32GB / 无光矮马甲',
    hasRgb: false,
    source:
      'models/low/01_PC核心部件/05_内存_RAM/RAM__Kingston_FURY_Beast_32GB_(2x16GB)_6000MHz_DDR5_CL40_DIMM_(Kit_of__6333117e113be9429703a3be__主体__low.glb',
    specs: {
      memoryType: 'DDR5',
      capacity: '32GB (2 × 16GB)',
      hasRgb: false,
    },
  },
  {
    id: 'ram-tforce-delta',
    category: 'memory',
    sku: 'teamgroup-tforce-delta-rgb-ddr5',
    name: 'TEAMGROUP T-Force Delta RGB DDR5',
    brand: 'TEAMGROUP',
    color: '#1e232a',
    summary: 'DDR5 / 32GB / 广角 RGB',
    hasRgb: true,
    source:
      'models/low/01_PC核心部件/05_内存_RAM/RAM__TEAMGROUP_T-Force_Delta_RGB_Black_DDR5-5200_CL40_16GB_(1x16GB)__67cba691e8d3aa2721efd7c8__主体__low.glb',
    specs: {
      memoryType: 'DDR5',
      capacity: '32GB (2 × 16GB)',
      hasRgb: true,
    },
  },
  {
    id: 'ram-crucial-pro-white',
    category: 'memory',
    sku: 'crucial-pro-ddr5-white',
    name: 'Crucial Pro DDR5 White',
    brand: 'Crucial',
    color: '#e2e6eb',
    summary: 'DDR5-6400 / 32GB / 白色无光',
    hasRgb: false,
    source:
      'models/low/01_PC核心部件/05_内存_RAM/RAM__Crucial_Pro_32GB_(16GBx2)_DDR5-6400_CL32_White__699773f4acb5f3785af0504c__主体__low.glb',
    specs: {
      memoryType: 'DDR5',
      capacity: '32GB (2 × 16GB)',
      hasRgb: false,
    },
  },

  // ======================= GPUS (3 new -> 4 total) =======================
  {
    id: 'gpu-4070-white',
    category: 'gpu',
    sku: 'asus-dual-rtx-4070-white',
    name: 'ASUS Dual GeForce RTX 4070 White',
    brand: 'ASUS',
    color: '#e5e9ef',
    summary: 'RTX 4070 / 12GB / 白色双风扇短卡',
    source:
      'models/low/01_PC核心部件/02_显卡_GPU/GPU__ASUS_Dual_GeForce_RTXTM_4070_EVO_White_Edition_12GB_GDDR6X__6806be26f891575aac590817__主体__low.glb',
    specs: {
      length: 253,
      vram: '12GB',
    },
  },
  {
    id: 'gpu-4080s-expert',
    category: 'gpu',
    sku: 'msi-rtx-4080-super-expert',
    name: 'MSI GeForce RTX 4080 SUPER EXPERT',
    brand: 'MSI',
    color: '#9fa6ae',
    summary: 'RTX 4080 SUPER / 16GB / 压铸铝双面推拉',
    source:
      'models/low/01_PC核心部件/02_显卡_GPU/GPU__MSI_GeForce_RTX_4080_SUPER_EXPERT_16GB_GDDR6X__65d2aa5813d76ec615c9017d__主体__low.glb',
    specs: {
      length: 312,
      vram: '16GB',
    },
  },
  {
    id: 'gpu-7900xtx',
    category: 'gpu',
    sku: 'asrock-rx-7900-xtx-phantom',
    name: 'ASRock Phantom Gaming RX 7900 XTX',
    brand: 'ASRock',
    color: '#252a32',
    summary: 'RX 7900 XTX / 24GB / 三风扇 RGB',
    source:
      'models/low/01_PC核心部件/02_显卡_GPU/GPU__ASRock_Phantom_Gaming_OC_Radeon_RX_7900_XTX_24GB_GDDR6__676a1bd9f8064d997f46b831__主体__low.glb',
    specs: {
      length: 330,
      vram: '24GB',
    },
  },

  // ======================= PSUS (3 new -> 4 total) =======================
  {
    id: 'psu-msi-a850gl',
    category: 'psu',
    sku: 'msi-mag-a850gl-850w',
    name: 'MSI MAG A850GL PCIE5 850W',
    brand: 'MSI',
    color: '#22272e',
    summary: '850W / 金牌全模组 / 140mm 短机身',
    source:
      'models/low/01_PC核心部件/06_电源_PSU/PSU__MSI_MAG_A850GL_PCIE5_850W_Fully_Modular_80+_Gold_Certified__676a1bd3f8064d997f46a0f2__主体__low.glb',
    specs: {
      wattage: 850,
      formFactor: 'ATX',
    },
  },
  {
    id: 'psu-rog-850g-white',
    category: 'psu',
    sku: 'asus-rog-strix-850g-white',
    name: 'ASUS ROG STRIX 850G White',
    brand: 'ASUS ROG',
    color: '#e5e9ef',
    summary: '850W / 白色全模组 / 160mm',
    source:
      'models/low/01_PC核心部件/06_电源_PSU/PSU__Asus_ROG-STRIX-850G-GUNDAM-EDITION_White_850W_Fully_Modular_80+__67cba6b7e8d3aa2721f0d806__主体__low.glb',
    specs: {
      wattage: 850,
      formFactor: 'ATX',
    },
  },
  {
    id: 'psu-bequiet-dp14',
    category: 'psu',
    sku: 'bequiet-dark-power-14-1000w',
    name: 'be quiet! Dark Power 14 1000W',
    brand: 'be quiet!',
    color: '#1b1e23',
    summary: '1000W / 钛金旗舰 / 175mm',
    source:
      'models/low/01_PC核心部件/06_电源_PSU/PSU__be_quiet!_DARK_POWER_14_1000W__69f94f43836166868c4cd66f__主体__low.glb',
    specs: {
      wattage: 1000,
      formFactor: 'ATX',
    },
  },
]);
