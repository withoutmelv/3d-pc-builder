import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ASSET_CATEGORIES,
  ASSET_CATEGORY_BY_DIR,
  ASSET_CATEGORY_MAP,
} from '../../../shared/asset-catalog.js';
import { AppError } from '../errors/index.js';
import { listParts } from './parts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ASSETS_DIR = path.join(ROOT, 'assets');
const FINAL_ASSETS_DIR = path.join(ROOT, 'final-assets');

const MULTI_WORD_BRANDS = [
  'Lian Li',
  'Fractal Design',
  'Cooler Master',
  'be quiet!',
  'In Win',
  'Super Flower',
  'ASUS ROG',
  'Asus ROG',
  'ROG',
  'Thermal Grizzly',
  'Lian-Li',
];

function extractBrand(displayName) {
  const lower = displayName.toLowerCase();
  for (const b of MULTI_WORD_BRANDS) {
    const bl = b.toLowerCase();
    if (lower === bl || lower.startsWith(`${bl} `) || lower.startsWith(`${bl}-`)) {
      return b === 'Asus ROG' || b === 'ROG' ? 'ASUS ROG' : b === 'Lian-Li' ? 'Lian Li' : b;
    }
  }
  const first = displayName.split(/\s+/)[0] || '';
  if (/^asus$/i.test(first)) return 'ASUS';
  if (/^gigabyte$/i.test(first)) return 'GIGABYTE';
  if (/^corsair$/i.test(first)) return 'CORSAIR';
  if (/^asrock$/i.test(first)) return 'ASRock';
  if (/^msi$/i.test(first)) return 'MSI';
  if (/^nzxt$/i.test(first)) return 'NZXT';
  if (/^amd$/i.test(first)) return 'AMD';
  if (/^intel$/i.test(first)) return 'Intel';
  if (/^nvidia$/i.test(first)) return 'NVIDIA';
  return first || 'GENERIC';
}

function extractSourceHash(sourcePath) {
  if (!sourcePath) return '';
  const base = path.basename(sourcePath).replace(/__(low|high)\.glb$/, '');
  const segs = base.split('__');
  return segs[2] || '';
}

function loadStudioAssets() {
  const manifestPath = path.join(ASSETS_DIR, 'manifest.json');
  const calibratedBySku = new Map();
  const promotedHashes = new Set();
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    for (const entry of manifest) {
      calibratedBySku.set(`${entry.category}:${entry.sku}`, entry);
      const sh = entry.model?.sourceHash || extractSourceHash(entry.model?.source);
      if (sh) promotedHashes.add(sh);
    }
  }

  const parts = listParts();
  const records = [];
  for (const part of parts) {
    const catMeta = ASSET_CATEGORY_MAP[part.category];
    if (!catMeta) continue;
    const calibrated = calibratedBySku.get(`${part.category}:${part.sku}`) || null;
    const lowPath = calibrated?.model?.path
      ? path.resolve(ASSETS_DIR, calibrated.model.path)
      : null;

    const publicRecord = {
      id: part.id,
      partId: part.id,
      category: part.category,
      brand: part.brand,
      name: part.name,
      sku: part.sku || part.id,
      role: '主体',
      dimensions: part.dimensions || null,
      hasGlb: Boolean(lowPath),
      hasHigh: false,
      lowBytes: calibrated?.model?.bytes ?? null,
      highBytes: null,
    };

    const searchText = [
      publicRecord.name,
      publicRecord.brand,
      publicRecord.sku,
      part.summary || '',
      catMeta.label,
    ]
      .join(' ')
      .toLowerCase();

    records.push({
      public: publicRecord,
      searchText,
      sortRank: calibrated ? 0 : 1,
      lowPath,
      highPath: null,
      lowSha256: calibrated?.model?.sha256 || null,
      highSha256: null,
      rootDir: ASSETS_DIR,
    });
  }
  return { records, promotedHashes };
}

function loadCoreFinalAssets(promotedHashes = new Set()) {
  const manifestPath = path.join(FINAL_ASSETS_DIR, 'MODEL_MANIFEST.json');
  if (!fs.existsSync(manifestPath)) return [];

  const rawEntries = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const paired = new Map();

  for (const entry of rawEntries) {
    if (!entry?.path || (entry.quality !== 'low' && entry.quality !== 'high')) continue;
    const segsPath = entry.path.split('/');
    // Only include the 6 PC core build directories matching our 8 build categories
    if (!ASSET_CATEGORY_BY_DIR[segsPath[3]]) continue;

    const canonicalKey = entry.path
      .replace(/^models\/(low|high)\//, '')
      .replace(/__(low|high)\.glb$/, '');
    let bucket = paired.get(canonicalKey);
    if (!bucket) {
      bucket = { canonicalKey, low: null, high: null };
      paired.set(canonicalKey, bucket);
    }
    bucket[entry.quality] = entry;
  }

  const records = [];
  for (const bucket of paired.values()) {
    const primary = bucket.low || bucket.high;
    if (!primary) continue;
    const segsPath = primary.path.split('/');
    const catMeta = ASSET_CATEGORY_BY_DIR[segsPath[3]];
    if (!catMeta) continue;

    const fileBase = (segsPath[4] || '').replace(/__(low|high)\.glb$/, '');
    const fileParts = fileBase.split('__');
    const rawProduct = fileParts[1] || fileBase;
    const sourceHash = fileParts[2] || '';
    if (sourceHash && promotedHashes.has(sourceHash)) continue;
    const role = fileParts.length >= 4 ? fileParts.slice(3).join(' · ') : '主体';

    const displayName = rawProduct.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    const brand = extractBrand(displayName);
    const id = `fa-${crypto.createHash('sha1').update(bucket.canonicalKey).digest('hex').slice(0, 12)}`;

    const lowPath = bucket.low ? path.resolve(FINAL_ASSETS_DIR, bucket.low.path) : null;
    const highPath = bucket.high ? path.resolve(FINAL_ASSETS_DIR, bucket.high.path) : null;

    const publicRecord = {
      id,
      partId: null,
      category: catMeta.id,
      brand,
      name: displayName,
      sku: sourceHash || id,
      role,
      dimensions: null,
      hasGlb: true,
      hasHigh: Boolean(highPath),
      lowBytes: bucket.low?.bytes ?? null,
      highBytes: bucket.high?.bytes ?? null,
    };

    const searchText = [displayName, brand, sourceHash, role, catMeta.label, catMeta.id]
      .join(' ')
      .toLowerCase();

    records.push({
      public: publicRecord,
      searchText,
      sortRank: role === '主体' ? 2 : 3,
      lowPath,
      highPath,
      lowSha256: bucket.low?.sha256 || null,
      highSha256: bucket.high?.sha256 || null,
      rootDir: FINAL_ASSETS_DIR,
    });
  }

  records.sort((a, b) => {
    if (a.sortRank !== b.sortRank) return a.sortRank - b.sortRank;
    return a.public.name.localeCompare(b.public.name, 'en');
  });

  return records;
}

const { records: STUDIO_RECORDS, promotedHashes: PROMOTED_HASHES } = loadStudioAssets();
const ALL_RECORDS = [...STUDIO_RECORDS, ...loadCoreFinalAssets(PROMOTED_HASHES)];
const RECORD_BY_ID = new Map(ALL_RECORDS.map((r) => [r.public.id, r]));

function matchesQuery(record, tokens) {
  if (tokens.length === 0) return true;
  for (const t of tokens) {
    if (!record.searchText.includes(t)) return false;
  }
  return true;
}

export function queryAssets({ category = 'all', q = '', page = 1, pageSize = 48 } = {}) {
  const safePageSize = Math.min(Math.max(Number(pageSize) || 48, 1), 100);
  const tokens = String(q || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const categoryCounts = Object.fromEntries(ASSET_CATEGORIES.map((c) => [c.id, 0]));
  let totalAll = 0;
  const matched = [];

  for (const rec of ALL_RECORDS) {
    if (!matchesQuery(rec, tokens)) continue;
    const item = rec.public;
    totalAll += 1;
    categoryCounts[item.category] = (categoryCounts[item.category] || 0) + 1;

    if (category !== 'all' && item.category !== category) continue;
    matched.push(item);
  }

  const total = matched.length;
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.min(Math.max(Number(page) || 1, 1), totalPages);
  const start = (safePage - 1) * safePageSize;
  const items = matched.slice(start, start + safePageSize);

  return {
    items,
    total,
    totalAll,
    page: safePage,
    pageSize: safePageSize,
    totalPages,
    categories: ASSET_CATEGORIES.map((c) => ({
      id: c.id,
      label: c.label,
      count: categoryCounts[c.id] || 0,
    })),
  };
}

export function getAsset(id) {
  const rec = RECORD_BY_ID.get(id);
  if (!rec) throw new AppError('ASSET_NOT_FOUND');
  return rec.public;
}

export function getAssetModelFile(id, quality = 'low') {
  const rec = RECORD_BY_ID.get(id);
  if (!rec) throw new AppError('ASSET_NOT_FOUND');

  const chosenQuality = quality === 'high' && rec.highPath ? 'high' : 'low';
  const targetPath = chosenQuality === 'high' ? rec.highPath : rec.lowPath;
  if (!targetPath) throw new AppError('ASSET_NOT_FOUND', '该资产无独立 GLB 文件');

  const rel = path.relative(rec.rootDir, targetPath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new AppError('ASSET_NOT_FOUND');
  }
  if (!fs.existsSync(targetPath)) {
    throw new AppError('ASSET_NOT_FOUND', '模型文件不存在');
  }
  const stat = fs.statSync(targetPath);
  const sha = chosenQuality === 'high' ? rec.highSha256 : rec.lowSha256;

  return {
    filePath: targetPath,
    size: stat.size,
    etag: sha ? `"${sha.slice(0, 24)}"` : `"${stat.size}-${Math.trunc(stat.mtimeMs)}"`,
    contentType: 'model/gltf-binary',
    quality: chosenQuality,
  };
}
