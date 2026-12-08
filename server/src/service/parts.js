import { withProductIdentity } from '../../../shared/product-identity.js';
import { existsSync, readFileSync } from 'node:fs';
import { AppError } from '../errors/index.js';
export const categories = [
  'case',
  'motherboard',
  'cpu',
  'cooler',
  'memory',
  'gpu',
  'storage',
  'psu',
];

const manifestUrl = new URL('../../../assets/manifest.json', import.meta.url);
const manifestByKey = new Map();
if (existsSync(manifestUrl)) {
  const manifest = JSON.parse(readFileSync(manifestUrl, 'utf8'));
  for (const entry of manifest) {
    manifestByKey.set(`${entry.category}:${entry.sku}`, entry);
  }
}

const parts = JSON.parse(readFileSync(new URL('../data/parts.json', import.meta.url), 'utf8')).map(
  (raw) => {
    const part = withProductIdentity(raw);
    const entry = manifestByKey.get(`${part.category}:${part.sku}`);
    if (!entry) return part;
    const rev = entry.model?.sha256 ? entry.model.sha256.slice(0, 10) : '1';
    return {
      ...part,
      modelUrl: `/api/assets/${encodeURIComponent(part.id)}/model?quality=low&v=${rev}`,
      modelBytes: entry.model?.bytes ?? null,
      modelSha256: entry.model?.sha256 ?? null,
      anchors: entry.anchors || {},
    };
  },
);
export function listParts({ category, q = '' } = {}) {
  return parts.filter(
    (p) =>
      (!category || p.category === category) &&
      `${p.name} ${p.brand} ${p.sku || ''} ${p.summary}`.toLowerCase().includes(q.toLowerCase()),
  );
}
export function getPart(id) {
  const part = parts.find((p) => p.id === id);
  if (!part) throw new AppError('PART_NOT_FOUND');
  return part;
}
export function resolveSelection(selection) {
  return Object.fromEntries(
    Object.entries(selection).map(([category, id]) => {
      const part = getPart(id);
      if (part.category !== category)
        throw new AppError('VALIDATION_ERROR', '配件类别与安装位置不匹配');
      return [category, part];
    }),
  );
}
