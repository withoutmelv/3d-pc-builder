// Core PC build asset categories and formatting helpers.

export const ASSET_CATEGORIES = Object.freeze([
  { id: 'case', label: '机箱', dirName: '01_机箱_PCCase' },
  { id: 'motherboard', label: '主板', dirName: '03_主板_Motherboard' },
  { id: 'cpu', label: '处理器', dirName: null },
  { id: 'cooler', label: '散热器', dirName: '04_CPU散热器_CPUCooler' },
  { id: 'memory', label: '内存', dirName: '05_内存_RAM' },
  { id: 'gpu', label: '显卡', dirName: '02_显卡_GPU' },
  { id: 'storage', label: '存储', dirName: null },
  { id: 'psu', label: '电源', dirName: '06_电源_PSU' },
]);

export const ASSET_CATEGORY_MAP = Object.freeze(
  Object.fromEntries(ASSET_CATEGORIES.map((c) => [c.id, c])),
);

export const ASSET_CATEGORY_BY_DIR = Object.freeze(
  Object.fromEntries(ASSET_CATEGORIES.filter((c) => c.dirName).map((c) => [c.dirName, c])),
);

export const ASSET_CATEGORY_IDS = Object.freeze(ASSET_CATEGORIES.map((c) => c.id));

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 1 : 2)} MB`;
}

export function formatTriangleCount(tris) {
  if (!Number.isFinite(tris) || tris <= 0) return '';
  if (tris >= 1_000_000) return `${(tris / 1_000_000).toFixed(2)}M tris`;
  if (tris >= 1_000) return `${(tris / 1_000).toFixed(1)}k tris`;
  return `${tris} tris`;
}

export function formatDimensionsMm(sizeMm) {
  if (!Array.isArray(sizeMm) || sizeMm.length !== 3) return '';
  const vals = sizeMm.map((v) => Math.round(v));
  if (vals.some((v) => !Number.isFinite(v) || v <= 0)) return '';
  return `${vals[0]} × ${vals[1]} × ${vals[2]} mm`;
}
