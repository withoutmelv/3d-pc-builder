import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../src/app.js';
import { listParts } from '../src/service/parts.js';
import { availableStock, isStockAvailable } from '../../shared/stock-catalogue.js';
import { ASSET_CATEGORY_IDS } from '../../shared/asset-catalog.js';
import {
  BACKPACK_CATEGORIES,
  buildBackpackSections,
  formatSpecLine,
  partSku,
} from '../../shared/backpack.js';

const manifest = JSON.parse(
  readFileSync(new URL('../../assets/manifest.json', import.meta.url), 'utf8'),
);

test('all catalogue parts match calibrated KTX2 GLB manifest entries 1-to-1', () => {
  const parts = listParts();
  const skus = new Set();

  assert.equal(parts.length, 27);
  assert.equal(manifest.length, 27);

  for (const part of parts) {
    const sku = partSku(part);
    assert.ok(sku && typeof sku === 'string', `${part.id} should have a non-empty sku`);
    assert.equal(skus.has(sku), false, `duplicate sku: ${sku}`);
    assert.equal(isStockAvailable(part), true, `${part.id} must be calibrated stock`);
    skus.add(sku);
  }

  for (const entry of manifest) {
    const matched = parts.find((p) => p.category === entry.category && p.sku === entry.sku);
    assert.ok(matched, `manifest SKU ${entry.category}/${entry.sku} should exist in parts`);
    assert.equal(isStockAvailable(matched), true);
  }
});

test('buildBackpackSections groups all SKUs by component category, supports filters, and tracks conflicts', () => {
  const parts = listParts();
  const all = buildBackpackSections(parts, {
    category: 'all',
    selection: availableStock,
  });

  assert.equal(all.totalSkus, parts.length);
  assert.equal(all.visibleCount, parts.length);
  assert.deepEqual(
    all.sections.map((s) => s.category),
    BACKPACK_CATEGORIES,
  );
  for (const section of all.sections) {
    assert.ok(section.items.length >= 1, `${section.category} should have at least one SKU`);
    assert.equal(
      section.items.filter((i) => i.equipped).length,
      1,
      `${section.category} should mark its equipped SKU`,
    );
  }

  const coolers = buildBackpackSections(parts, {
    category: 'cooler',
    selection: { ...availableStock, cooler: 'cooler-aio' },
  });
  assert.equal(coolers.sections.length, 1);
  assert.equal(coolers.sections[0].category, 'cooler');
  assert.equal(coolers.sections[0].items.length, 5);
  assert.equal(coolers.sections[0].items.find((i) => i.id === 'cooler-aio').equipped, true);

  const skuSearch = buildBackpackSections(parts, {
    category: 'all',
    query: 'asus-rog-strix-b850f',
    selection: availableStock,
  });
  assert.equal(skuSearch.visibleCount, 1);
  assert.equal(skuSearch.sections[0].items[0].id, 'board-a5');

  assert.equal(formatSpecLine({ summary: 'AM5 / DDR5 / ATX' }), 'AM5 · DDR5 · ATX');
});

test('assets API exposes only the 8 core PC build categories with unified catalog and GLB streams', async () => {
  const app = createApp();
  try {
    await app.ready();

    // 1. Unified catalog contains only the 8 core PC build categories (no peripherals/monitors/desks/fans)
    assert.deepEqual(ASSET_CATEGORY_IDS, BACKPACK_CATEGORIES);
    const allRes = await app.inject({ method: 'GET', url: '/api/assets?page=1&pageSize=24' });
    assert.equal(allRes.statusCode, 200);
    const allData = allRes.json().data;
    assert.equal(allData.items.length, 24);
    assert.ok(allData.total > 2000 && allData.total < 2500, 'should include only core PC parts');
    assert.deepEqual(
      allData.categories.map((c) => c.id),
      BACKPACK_CATEGORIES,
    );

    // Non-build categories must be rejected
    for (const excluded of ['keyboard', 'monitor', 'desk', 'fan', 'accessory']) {
      const bad = await app.inject({ method: 'GET', url: `/api/assets?category=${excluded}` });
      assert.equal(bad.statusCode, 400);
    }

    // 2. Every workbench SKU (including baseline + newly curated final-assets SKUs) streams a valid GLB + ETag 304
    for (const id of [
      'cpu-a5',
      'ssd-1',
      'cooler-aio',
      'gpu-dual',
      'case-4000d-white',
      'board-a620i-wifi',
      'cooler-aio-240',
      'gpu-4070-white',
    ]) {
      const studioGlb = await app.inject({
        method: 'GET',
        url: `/api/assets/${id}/model?quality=low&v=1`,
      });
      assert.equal(studioGlb.statusCode, 200, `${id} should serve model.glb`);
      assert.equal(studioGlb.headers['content-type'], 'model/gltf-binary');
      assert.ok(studioGlb.headers.etag);
      assert.equal(studioGlb.rawPayload.subarray(0, 4).toString('utf8'), 'glTF');

      const notModified = await app.inject({
        method: 'GET',
        url: `/api/assets/${id}/model`,
        headers: { 'if-none-match': studioGlb.headers.etag },
      });
      assert.equal(notModified.statusCode, 304);
    }

    // 2b. Promoted curated final-assets SKUs must be deduplicated (no duplicate fa-* entry)
    const northRes = await app.inject({
      method: 'GET',
      url: '/api/assets?category=case&q=63fb74161b94e1d0bd4a970c',
    });
    assert.equal(northRes.statusCode, 200);
    assert.equal(
      northRes.json().data.total,
      0,
      'promoted Fractal North hash removed from raw final-assets list',
    );

    // 3. Final-assets core GPU low & high GLB streaming
    const gpuRes = await app.inject({
      method: 'GET',
      url: '/api/assets?category=gpu&q=Acer&page=1&pageSize=12',
    });
    assert.equal(gpuRes.statusCode, 200);
    const gpuItems = gpuRes.json().data.items;
    assert.ok(gpuItems.length > 0, 'should return final-assets GPUs');
    const sampleFinal = gpuItems.find((i) => i.hasHigh);
    assert.ok(sampleFinal, 'should include a final-assets GPU with high precision');

    const detailRes = await app.inject({ method: 'GET', url: `/api/assets/${sampleFinal.id}` });
    assert.equal(detailRes.statusCode, 200);
    assert.equal(detailRes.json().data.id, sampleFinal.id);

    const lowGlb = await app.inject({
      method: 'GET',
      url: `/api/assets/${sampleFinal.id}/model?quality=low`,
    });
    assert.equal(lowGlb.statusCode, 200);
    assert.equal(lowGlb.rawPayload.subarray(0, 4).toString('utf8'), 'glTF');
    assert.equal(lowGlb.rawPayload.length, sampleFinal.lowBytes);

    const highGlb = await app.inject({
      method: 'GET',
      url: `/api/assets/${sampleFinal.id}/model?quality=high`,
    });
    assert.equal(highGlb.statusCode, 200);
    assert.equal(highGlb.rawPayload.subarray(0, 4).toString('utf8'), 'glTF');
    assert.equal(highGlb.rawPayload.length, sampleFinal.highBytes);

    // 4. Unknown IDs & invalid query params
    const unknown = await app.inject({ method: 'GET', url: '/api/assets/does-not-exist/model' });
    assert.equal(unknown.statusCode, 404);
    assert.equal(unknown.json().code, 'ASSET_NOT_FOUND');

    const badQuality = await app.inject({
      method: 'GET',
      url: `/api/assets/${sampleFinal.id}/model?quality=ultra`,
    });
    assert.equal(badQuality.statusCode, 400);
    assert.equal(badQuality.json().code, 'VALIDATION_ERROR');
  } finally {
    await app.close();
  }
});
