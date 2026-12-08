import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { checkBuild, evaluateParts } from '../src/service/compatibility.js';
import { resolveSelection } from '../src/service/parts.js';

const complete = {
  case: 'case-air',
  motherboard: 'board-a5',
  cpu: 'cpu-a5',
  cooler: 'cooler-air',
  memory: 'ram-d5',
  gpu: 'gpu-dual',
  storage: 'ssd-1',
  psu: 'psu-750',
};

const call = async (app, method, url, payload) => {
  const response = await app.inject({ method, url, payload });
  return { status: response.statusCode, ...response.json() };
};

async function withApp(fn) {
  const app = createApp();
  try {
    await fn(app);
  } finally {
    await app.close();
  }
}

test('complete air and AIO builds pass five compatibility checks and detect conflicts independently', () => {
  for (const cooler of ['cooler-air', 'cooler-aio']) {
    const ok = checkBuild({ ...complete, cooler });
    assert.equal(ok.conflicts, 0);
    assert.equal(ok.unchecked, 0);
    assert.equal(ok.count, 8);
    assert.equal(ok.total, null);
    assert.equal(ok.checks.length, 5);
  }

  const base = resolveSelection(complete);
  for (const [override, code] of [
    [{ cpu: { ...base.cpu, specs: { socket: 'AM4' } } }, 'CPU_SOCKET'],
    [{ memory: { ...base.memory, specs: { memoryType: 'DDR4' } } }, 'MEMORY_TYPE'],
    [
      {
        case: { ...base.case, specs: { ...base.case.specs, formFactors: ['ITX'] } },
      },
      'BOARD_SIZE',
    ],
  ]) {
    const res = evaluateParts({ ...base, ...override });
    assert.equal(res.checks.find((c) => c.code === code).status, 'conflict');
  }

  const missing = evaluateParts({
    cpu: { price: 1, specs: {} },
    motherboard: { price: 1, specs: { socket: 'AM5' } },
  });
  assert.equal(missing.checks[0].status, 'unchecked');
});

test('catalogue exposes 27 unified SKUs with anchors/modelUrl, filters categories and keywords, and rejects invalid queries', () =>
  withApp(async (app) => {
    const all = await call(app, 'GET', '/api/parts');
    assert.equal(all.status, 200);
    assert.equal(all.data.length, 27);
    assert.ok(all.data.every((p) => p.modelUrl?.startsWith('/api/assets/') && p.anchors));

    // Cross-SKU compatibility: mATX/ITX boards fit Meshify 2 Mini; ATX board conflicts
    const itxOk = checkBuild({
      ...complete,
      case: 'case-meshify2-mini',
      motherboard: 'board-a620i-wifi',
      cooler: 'cooler-aio-240',
      gpu: 'gpu-4070-white',
      memory: 'ram-crucial-pro-white',
      psu: 'psu-msi-a850gl',
    });
    assert.equal(itxOk.conflicts, 0);
    const atxConflict = checkBuild({ ...complete, case: 'case-meshify2-mini' });
    assert.equal(atxConflict.checks.find((c) => c.code === 'BOARD_SIZE').status, 'conflict');

    const r = await call(app, 'GET', '/api/parts?category=cooler&q=ARCTIC');
    assert.equal(r.status, 200);
    assert.ok(r.data.some((p) => p.id === 'cooler-aio'));
    assert.ok(
      r.data.every(
        (p) =>
          p.category === 'cooler' &&
          `${p.name} ${p.brand} ${p.summary}`.toLowerCase().includes('arctic'),
      ),
    );
    const invalid = await call(app, 'GET', '/api/parts?category=invalid');
    assert.equal(invalid.status, 400);
    const route = await call(app, 'GET', '/api/unknown');
    assert.equal(route.status, 404);
    assert.equal(route.code, 'ROUTE_NOT_FOUND');
    const removedBuilds = await call(app, 'GET', '/api/builds');
    assert.equal(removedBuilds.status, 404);
    assert.equal(removedBuilds.code, 'ROUTE_NOT_FOUND');
  }));

test('production static server serves only workbench and backpack routes', async () => {
  const app = createApp({ serveWeb: true });
  try {
    await app.ready();
    for (const url of ['/', '/workbench', '/backpack']) {
      const res = await app.inject({ method: 'GET', url });
      assert.equal(res.statusCode, 200);
      assert.match(res.headers['content-type'], /text\/html/);
    }
    const buildsPage = await app.inject({ method: 'GET', url: '/builds' });
    assert.equal(buildsPage.statusCode, 404);
    const response = await call(app, 'GET', '/api/unknown');
    assert.equal(response.status, 404);
    assert.equal(response.code, 'ROUTE_NOT_FOUND');
  } finally {
    await app.close();
  }
});
