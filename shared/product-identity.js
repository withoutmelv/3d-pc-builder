// Display identities come from the delivered assets, not the legacy demo IDs.
export const productIdentity = Object.freeze({
  'cpu-a5': {
    sku: 'amd-ryzen-7-9800x3d',
    name: 'AMD Ryzen 7 9800X3D',
    brand: 'AMD',
    summary: 'AM5 / Ryzen 7 / 9800X3D',
  },
  'board-a5': {
    sku: 'asus-rog-strix-b850f',
    name: 'ROG STRIX B850-F GAMING WIFI',
    brand: 'ASUS ROG',
    summary: 'AM5 / DDR5 / ATX',
  },
  'ram-d5': {
    sku: 'corsair-vengeance-rgb-ddr5',
    name: 'CORSAIR VENGEANCE RGB DDR5',
    brand: 'CORSAIR',
    summary: 'DDR5 / RGB / 双条套装',
  },
  'gpu-dual': {
    sku: 'msi-rtx-4090-ventus-3x',
    name: 'MSI GeForce RTX 4090 VENTUS 3X 24G OC',
    brand: 'MSI',
    summary: 'RTX 4090 / 24GB / 三风扇',
  },
  'ssd-1': {
    sku: 'samsung-990-evo-1tb',
    name: 'Samsung 990 EVO 1TB',
    brand: 'SAMSUNG',
    summary: '990 EVO / 1TB / M.2 NVMe',
  },
  'cooler-air': {
    sku: 'thermalright-ps120se',
    name: 'Thermalright Phantom Spirit 120 SE',
    brand: 'Thermalright',
    summary: '双塔 / 双风扇 / 120 SE',
  },
  'cooler-aio': {
    sku: 'arctic-liquid-freezer-iii-360',
    name: 'ARCTIC Liquid Freezer III 360 A-RGB',
    brand: 'ARCTIC',
    summary: '360 一体水冷 / A-RGB',
  },
  'psu-750': {
    sku: 'corsair-rm1000x-shift',
    name: 'CORSAIR RM1000x SHIFT',
    brand: 'CORSAIR',
    summary: 'RM1000x SHIFT / 侧置接口 / 全模组',
  },
  'case-air': {
    sku: 'lianli-lancool-216',
    name: 'LIAN LI LANCOOL 216X',
    brand: 'LIAN LI',
    summary: 'LANCOOL 216X / 黑色无光版',
  },
});
export const withProductIdentity = (part) =>
  productIdentity[part.id]
    ? {
        ...part,
        ...productIdentity[part.id],
        description: `${productIdentity[part.id].name} 参考建模。`,
      }
    : part;
